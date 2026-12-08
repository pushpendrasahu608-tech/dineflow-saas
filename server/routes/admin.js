import express from 'express';
import { db, slugify } from '../db.js';
import { broadcastEvent } from '../utils/sse.js';
import { generateTableQRCodes } from '../utils/qr.js';

const router = express.Router();

function getBaseUrl(req) {
  return `${req.protocol}://${req.get('host')}`;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function addDaysIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

router.get('/overview', (req, res) => {
  const restaurants = db.prepare(`
    SELECT r.*,
      (SELECT COUNT(*) FROM menu_items m WHERE m.restaurant_id = r.id) AS menu_count,
      (SELECT COUNT(*) FROM orders o WHERE o.restaurant_id = r.id) AS order_count,
      (SELECT COALESCE(SUM(o.subtotal), 0) FROM orders o WHERE o.restaurant_id = r.id) AS total_sales,
      (SELECT COALESCE(SUM(o.commission_amount), 0) FROM orders o WHERE o.restaurant_id = r.id) AS total_commission,
      (SELECT COALESCE(SUM(p.amount), 0) FROM payouts p WHERE p.restaurant_id = r.id AND p.status = 'pending') AS pending_payout
    FROM restaurants r
    ORDER BY r.id DESC
  `).all();

  const stats = db.prepare(`
    SELECT
      COUNT(*) AS total_orders,
      COALESCE(SUM(subtotal), 0) AS global_revenue,
      COALESCE(SUM(CASE WHEN payment_method = 'upi' THEN subtotal ELSE 0 END), 0) AS upi_revenue,
      COALESCE(SUM(commission_amount), 0) AS platform_commission
    FROM orders
  `).get();

  const subRev = db.prepare(`
    SELECT COALESCE(SUM(ABS(amount)), 0) AS subscription_revenue
    FROM wallet_transactions
    WHERE type = 'auto_debit_subscription'
  `).get().subscription_revenue;

  const pendingPayouts = db.prepare(`
    SELECT p.*, r.name AS restaurant_name, r.slug AS restaurant_slug, r.bank_account, o.order_code
    FROM payouts p
    JOIN restaurants r ON r.id = p.restaurant_id
    LEFT JOIN orders o ON o.id = p.order_id
    ORDER BY CASE WHEN p.status = 'pending' THEN 0 ELSE 1 END, p.id DESC
    LIMIT 50
  `).all();

  const recentTransactions = db.prepare(`
    SELECT t.*, r.name AS restaurant_name, r.slug AS restaurant_slug
    FROM wallet_transactions t
    JOIN restaurants r ON r.id = t.restaurant_id
    ORDER BY t.id DESC
    LIMIT 60
  `).all();

  const activeSubscriptions = restaurants.filter((r) => r.status === 'active').length;
  const readOnlyCount = restaurants.filter((r) => r.status === 'read_only').length;
  const totalWalletFloat = round2(restaurants.reduce((sum, r) => sum + Math.max(0, r.wallet_balance), 0));
  const pendingPayoutsTotal = round2(
    pendingPayouts.filter((p) => p.status === 'pending').reduce((sum, p) => sum + p.amount, 0)
  );

  const settingsRows = db.prepare('SELECT key, value FROM platform_settings').all();
  const platformSettings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));

  res.json({
    kpis: {
      totalRestaurants: restaurants.length,
      activeSubscriptions,
      readOnlyCount,
      totalOrders: stats.total_orders,
      globalRevenue: round2(stats.global_revenue),
      upiRevenue: round2(stats.upi_revenue),
      platformCommission: round2(stats.platform_commission),
      subscriptionRevenue: round2(subRev),
      totalWalletFloat,
      pendingPayoutsTotal
    },
    platformSettings,
    restaurants,
    pendingPayouts,
    recentTransactions
  });
});

router.put('/settings', (req, res) => {
  const { admin_upi_id = '', admin_upi_name = '' } = req.body;
  if (!admin_upi_id.trim()) {
    return res.status(400).json({ error: 'Please enter a valid Master Admin UPI ID (e.g. yourname@okaxis).' });
  }
  const upsert = db.prepare('INSERT INTO platform_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  upsert.run('admin_upi_id', admin_upi_id.trim());
  upsert.run('admin_upi_name', (admin_upi_name || 'DineFlow SaaS').trim());
  broadcastEvent('all', 'restaurant_updated', { settingsUpdated: true });
  res.json({
    platformSettings: {
      admin_upi_id: admin_upi_id.trim(),
      admin_upi_name: (admin_upi_name || 'DineFlow SaaS').trim()
    }
  });
});

router.post('/restaurants', async (req, res) => {
  try {
    const {
      name,
      owner_name = '',
      owner_phone,
      cuisine = 'Multi-Cuisine',
      slug: rawSlug,
      commission_rate = 10,
      monthly_fee = 999,
      initial_coins = 0,
      payout_mode = 'wallet',
      bank_account = '',
      upi_id = '',
      table_count = 6,
      menu_items = []
    } = req.body;

    if (!name || !owner_phone) {
      return res.status(400).json({ error: 'Restaurant name and owner phone are required.' });
    }

    let slug = slugify(rawSlug || name);
    const existing = db.prepare('SELECT id FROM restaurants WHERE slug = ?').get(slug);
    if (existing) {
      slug = `${slug}${Math.floor(100 + Math.random() * 900)}`;
    }
    const subdomain = `${slug}.dineflow.app`;
    const coins = round2(Number(initial_coins) || 0);
    const status = coins < 0 ? 'read_only' : 'active';
    const nextBilling = addDaysIso(30);

    const result = db.prepare(`
      INSERT INTO restaurants (
        name, slug, subdomain, owner_name, owner_phone, cuisine,
        commission_rate, monthly_fee, wallet_balance, payout_mode, bank_account, upi_id,
        status, table_count, next_billing_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      name.trim(),
      slug,
      subdomain,
      owner_name.trim(),
      owner_phone.trim(),
      cuisine.trim() || 'Multi-Cuisine',
      Math.max(0, Math.min(50, Number(commission_rate) || 10)),
      Math.max(0, Number(monthly_fee) || 999),
      coins,
      payout_mode === 'bank' ? 'bank' : 'wallet',
      bank_account.trim(),
      upi_id.trim(),
      status,
      Math.max(1, Math.min(50, Number(table_count) || 6)),
      nextBilling
    );

    const restaurantId = Number(result.lastInsertRowid);

    if (coins !== 0) {
      db.prepare(`
        INSERT INTO wallet_transactions (restaurant_id, type, amount, balance_after, reference_id, note)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        restaurantId,
        coins > 0 ? 'admin_credit' : 'admin_debit',
        coins,
        coins,
        `INIT-${Date.now().toString().slice(-6)}`,
        'Initial wallet coin allocation during onboarding'
      );
    }

    const insertMenu = db.prepare(`
      INSERT INTO menu_items (restaurant_id, name, category, price, description, is_veg, in_stock)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const itemsToInsert = Array.isArray(menu_items) && menu_items.length > 0
      ? menu_items
      : [
          { name: 'Signature House Special', category: 'Mains', price: 299, description: 'Chef special dish prepared fresh to order', is_veg: 1 },
          { name: 'Classic Masala Lemonade', category: 'Beverages', price: 99, description: 'Chilled spiced lime cooler', is_veg: 1 }
        ];

    for (const item of itemsToInsert) {
      if (!item || !item.name) continue;
      insertMenu.run(
        restaurantId,
        String(item.name).trim(),
        String(item.category || 'Main Course').trim(),
        Math.max(1, Number(item.price) || 100),
        String(item.description || '').trim(),
        item.is_veg === false || item.is_veg === 0 || String(item.is_veg).toLowerCase() === 'false' ? 0 : 1,
        item.in_stock === false || item.in_stock === 0 ? 0 : 1
      );
    }

    const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId);
    const qrCodes = await generateTableQRCodes(restaurant, getBaseUrl(req));

    broadcastEvent('all', 'restaurant_created', { restaurant });
    res.status(201).json({ restaurant, qrCodes });
  } catch (err) {
    console.error('Create restaurant error:', err);
    res.status(500).json({ error: err.message || 'Failed to create restaurant' });
  }
});

router.patch('/restaurants/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Restaurant not found' });

  const {
    commission_rate = existing.commission_rate,
    monthly_fee = existing.monthly_fee,
    payout_mode = existing.payout_mode,
    bank_account = existing.bank_account,
    table_count = existing.table_count,
    status = existing.status
  } = req.body;

  db.prepare(`
    UPDATE restaurants
    SET commission_rate = ?, monthly_fee = ?, payout_mode = ?, bank_account = ?, table_count = ?, status = ?
    WHERE id = ?
  `).run(
    Math.max(0, Math.min(50, Number(commission_rate))),
    Math.max(0, Number(monthly_fee)),
    payout_mode === 'bank' ? 'bank' : 'wallet',
    String(bank_account || ''),
    Math.max(1, Math.min(50, Number(table_count))),
    status === 'read_only' ? 'read_only' : 'active',
    id
  );

  const updated = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(id);
  broadcastEvent(`restaurant:${updated.slug}`, 'restaurant_updated', { restaurant: updated });
  broadcastEvent('admin', 'restaurant_updated', { restaurant: updated });
  res.json({ restaurant: updated });
});

router.post('/restaurants/:id/wallet', (req, res) => {
  const id = Number(req.params.id);
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(id);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

  const rawAmount = Number(req.body.amount);
  const action = req.body.action === 'debit' ? 'debit' : 'credit';
  const note = String(req.body.note || '').trim();

  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return res.status(400).json({ error: 'Please provide a positive coin amount.' });
  }

  const delta = action === 'debit' ? -round2(rawAmount) : round2(rawAmount);
  const newBalance = round2(restaurant.wallet_balance + delta);
  const newStatus = newBalance < 0 ? 'read_only' : 'active';

  db.prepare('UPDATE restaurants SET wallet_balance = ?, status = ? WHERE id = ?')
    .run(newBalance, newStatus, id);

  const ref = `${action === 'credit' ? 'CR' : 'DR'}-${Date.now().toString().slice(-6)}`;
  db.prepare(`
    INSERT INTO wallet_transactions (restaurant_id, type, amount, balance_after, reference_id, note)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    id,
    action === 'credit' ? 'admin_credit' : 'admin_debit',
    delta,
    newBalance,
    ref,
    note || (action === 'credit' ? 'Admin virtual coin wallet top-up' : 'Admin manual wallet adjustment')
  );

  const updated = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(id);
  broadcastEvent(`restaurant:${updated.slug}`, 'wallet_updated', { restaurant: updated });
  broadcastEvent('admin', 'wallet_updated', { restaurant: updated });
  res.json({
    restaurant: updated,
    reactivated: restaurant.status === 'read_only' && newStatus === 'active',
    switchedToReadOnly: restaurant.status === 'active' && newStatus === 'read_only'
  });
});

function runAutoDebitForRestaurant(restaurant) {
  const fee = round2(restaurant.monthly_fee);
  const newBalance = round2(restaurant.wallet_balance - fee);
  const newStatus = newBalance < 0 ? 'read_only' : 'active';
  const nextBilling = addDaysIso(30);

  db.prepare(`
    UPDATE restaurants
    SET wallet_balance = ?, status = ?, next_billing_date = ?
    WHERE id = ?
  `).run(newBalance, newStatus, nextBilling, restaurant.id);

  const ref = `SUB-${new Date().toISOString().slice(0, 7)}-${restaurant.id}`;
  const note = newBalance < 0
    ? `Monthly subscription ₹${fee} auto-debited. Balance negative (₹${newBalance}) -> Switched to Read-Only mode.`
    : `Monthly subscription ₹${fee} auto-debited from virtual coin wallet.`;

  db.prepare(`
    INSERT INTO wallet_transactions (restaurant_id, type, amount, balance_after, reference_id, note)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(restaurant.id, 'auto_debit_subscription', -fee, newBalance, ref, note);

  const updated = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurant.id);
  broadcastEvent(`restaurant:${updated.slug}`, 'wallet_updated', { restaurant: updated });
  broadcastEvent('admin', 'wallet_updated', { restaurant: updated });
  return {
    restaurant: updated,
    debited: fee,
    switchedToReadOnly: newBalance < 0
  };
}

router.post('/restaurants/:id/auto-debit', (req, res) => {
  const id = Number(req.params.id);
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(id);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

  const outcome = runAutoDebitForRestaurant(restaurant);
  res.json(outcome);
});

router.post('/auto-debit-all', (req, res) => {
  const restaurants = db.prepare('SELECT * FROM restaurants').all();
  const results = restaurants.map((r) => runAutoDebitForRestaurant(r));
  res.json({
    processed: results.length,
    switchedToReadOnly: results.filter((r) => r.switchedToReadOnly).length,
    results
  });
});

router.post('/payouts/:id/settle', (req, res) => {
  const id = Number(req.params.id);
  const payout = db.prepare('SELECT * FROM payouts WHERE id = ?').get(id);
  if (!payout) return res.status(404).json({ error: 'Payout not found' });
  if (payout.status === 'settled') return res.status(400).json({ error: 'Payout already settled' });

  const utr = String(req.body.utr_number || `UTR${Date.now().toString().slice(-10)}`);
  db.prepare(`
    UPDATE payouts SET status = 'settled', utr_number = ?, settled_at = datetime('now')
    WHERE id = ?
  `).run(utr, id);

  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(payout.restaurant_id);
  db.prepare(`
    INSERT INTO wallet_transactions (restaurant_id, type, amount, balance_after, reference_id, note)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    payout.restaurant_id,
    'bank_payout_settled',
    0,
    restaurant.wallet_balance,
    utr,
    `Bank payout of ₹${payout.amount.toFixed(2)} settled to ${restaurant.bank_account || 'registered bank'} (${utr})`
  );

  broadcastEvent(`restaurant:${restaurant.slug}`, 'wallet_updated', { restaurant });
  broadcastEvent('admin', 'wallet_updated', { restaurant });
  res.json({ ok: true, utr_number: utr });
});

router.get('/restaurants/:id/qrs', async (req, res) => {
  const id = Number(req.params.id);
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(id);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

  const qrCodes = await generateTableQRCodes(restaurant, getBaseUrl(req));
  res.json({ restaurant, qrCodes });
});

export default router;

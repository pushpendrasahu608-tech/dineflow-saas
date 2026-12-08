import express from 'express';
import { db } from '../db.js';
import { broadcastEvent } from '../utils/sse.js';
import { generateTableQRCodes } from '../utils/qr.js';

const router = express.Router();

function getBaseUrl(req) {
  return `${req.protocol}://${req.get('host')}`;
}

function getRestaurantBySlug(slug) {
  return db.prepare('SELECT * FROM restaurants WHERE slug = ?').get(slug);
}

function ensureActive(restaurant, res) {
  if (restaurant.status === 'read_only') {
    res.status(403).json({
      error: 'Account is currently paused (Read-Only mode). Please contact Master Admin to activate your subscription.',
      readOnly: true
    });
    return false;
  }
  return true;
}

router.get('/:slug/dashboard', async (req, res) => {
  const restaurant = getRestaurantBySlug(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

  const orders = db.prepare(`
    SELECT * FROM orders
    WHERE restaurant_id = ?
    ORDER BY id DESC
    LIMIT 100
  `).all(restaurant.id).map((o) => ({
    ...o,
    items: JSON.parse(o.items_json || '[]')
  }));

  const menu = db.prepare(`
    SELECT * FROM menu_items
    WHERE restaurant_id = ?
    ORDER BY category ASC, name ASC
  `).all(restaurant.id);

  const transactions = db.prepare(`
    SELECT * FROM wallet_transactions
    WHERE restaurant_id = ?
    ORDER BY id DESC
    LIMIT 100
  `).all(restaurant.id);

  const payouts = db.prepare(`
    SELECT p.*, o.order_code
    FROM payouts p
    LEFT JOIN orders o ON o.id = p.order_id
    WHERE p.restaurant_id = ?
    ORDER BY p.id DESC
    LIMIT 50
  `).all(restaurant.id);

  const dailySales = db.prepare(`
    SELECT
      substr(created_at, 1, 10) AS sale_date,
      COUNT(*) AS order_count,
      COALESCE(SUM(subtotal), 0) AS gross_sales,
      COALESCE(SUM(CASE WHEN payment_method = 'upi' THEN subtotal ELSE 0 END), 0) AS upi_sales,
      COALESCE(SUM(CASE WHEN payment_method = 'counter' THEN subtotal ELSE 0 END), 0) AS counter_sales,
      COALESCE(SUM(commission_amount), 0) AS commission_deducted,
      COALESCE(SUM(vendor_net), 0) AS net_earnings
    FROM orders
    WHERE restaurant_id = ?
    GROUP BY substr(created_at, 1, 10)
    ORDER BY sale_date DESC
    LIMIT 30
  `).all(restaurant.id);

  const qrCodes = await generateTableQRCodes(restaurant, getBaseUrl(req));
  const settingsRows = db.prepare('SELECT key, value FROM platform_settings').all();
  const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));

  let daysRemaining = 30;
  if (restaurant.next_billing_date) {
    const diffMs = new Date(restaurant.next_billing_date).getTime() - Date.now();
    daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  }

  res.json({
    restaurant,
    daysRemaining,
    adminUpi: {
      upi_id: settings.admin_upi_id || 'dineflow.admin@okaxis',
      upi_name: settings.admin_upi_name || 'DineFlow SaaS'
    },
    orders,
    menu,
    transactions,
    payouts,
    dailySales,
    qrCodes
  });
});

router.patch('/:slug/orders/:orderId/status', (req, res) => {
  const restaurant = getRestaurantBySlug(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (!ensureActive(restaurant, res)) return;

  const orderId = Number(req.params.orderId);
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND restaurant_id = ?').get(orderId, restaurant.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const allowed = ['new', 'preparing', 'ready', 'completed', 'rejected'];
  const nextStatus = req.body.status;
  if (!allowed.includes(nextStatus)) {
    return res.status(400).json({ error: 'Invalid order status' });
  }

  let paymentStatus = order.payment_status;
  if (nextStatus === 'completed' && order.payment_method === 'counter') {
    paymentStatus = 'collected';
  }

  db.prepare(`
    UPDATE orders
    SET status = ?, payment_status = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(nextStatus, paymentStatus, orderId);

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  const parsed = { ...updated, items: JSON.parse(updated.items_json || '[]') };

  broadcastEvent(`restaurant:${restaurant.slug}`, 'order_updated', { order: parsed });
  broadcastEvent(`order:${parsed.order_code}`, 'order_updated', { order: parsed });
  res.json({ order: parsed });
});

router.patch('/:slug/orders/:orderId/payment', (req, res) => {
  const restaurant = getRestaurantBySlug(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (!ensureActive(restaurant, res)) return;

  const orderId = Number(req.params.orderId);
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND restaurant_id = ?').get(orderId, restaurant.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const nextPaymentStatus = req.body.payment_status;
  if (!['paid', 'failed', 'collected'].includes(nextPaymentStatus)) {
    return res.status(400).json({ error: 'Invalid payment status' });
  }

  const wasAlreadyPaid = order.payment_status === 'paid';
  db.prepare(`UPDATE orders SET payment_status = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(nextPaymentStatus, orderId);

  // Run UPI settlement only when vendor verifies payment as 'paid' for the first time
  if (order.payment_method === 'upi' && nextPaymentStatus === 'paid' && !wasAlreadyPaid) {
    const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
    const vendorNet = round2(order.vendor_net);
    const commissionAmount = round2(order.commission_amount);
    if (restaurant.payout_mode === 'wallet') {
      const updatedWallet = round2(restaurant.wallet_balance + vendorNet);
      db.prepare('UPDATE restaurants SET wallet_balance = ? WHERE id = ?')
        .run(updatedWallet, restaurant.id);
      db.prepare(`
        INSERT INTO wallet_transactions (restaurant_id, type, amount, balance_after, reference_id, note)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        restaurant.id,
        'upi_order_credit',
        vendorNet,
        updatedWallet,
        order.order_code,
        `UPI ₹${order.subtotal.toFixed(2)} verified (${order.upi_ref || 'UPI'}) -> ${order.commission_rate}% comm (₹${commissionAmount.toFixed(2)}) -> ₹${vendorNet.toFixed(2)} credited`
      );
    } else {
      db.prepare(`INSERT INTO payouts (restaurant_id, order_id, amount, status) VALUES (?, ?, ?, 'pending')`)
        .run(restaurant.id, orderId, vendorNet);
      db.prepare(`
        INSERT INTO wallet_transactions (restaurant_id, type, amount, balance_after, reference_id, note)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        restaurant.id,
        'bank_payout_queued',
        0,
        restaurant.wallet_balance,
        order.order_code,
        `UPI ₹${order.subtotal.toFixed(2)} verified -> ${order.commission_rate}% comm (₹${commissionAmount.toFixed(2)}) -> ₹${vendorNet.toFixed(2)} queued for bank payout`
      );
    }
  }

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  const parsed = { ...updated, items: JSON.parse(updated.items_json || '[]') };
  const updatedRestaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurant.id);

  broadcastEvent(`restaurant:${restaurant.slug}`, 'order_updated', { order: parsed, restaurant: updatedRestaurant });
  broadcastEvent(`order:${parsed.order_code}`, 'order_updated', { order: parsed });
  broadcastEvent('admin', 'wallet_updated', { restaurant: updatedRestaurant });
  res.json({ order: parsed });
});

router.post('/:slug/menu', (req, res) => {
  const restaurant = getRestaurantBySlug(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (!ensureActive(restaurant, res)) return;

  const { name, category = 'Main Course', price, description = '', image_url = '', is_veg = true, in_stock = true } = req.body;
  if (!name || !Number.isFinite(Number(price)) || Number(price) <= 0) {
    return res.status(400).json({ error: 'Dish name and valid price are required.' });
  }

  const info = db.prepare(`
    INSERT INTO menu_items (restaurant_id, name, category, price, description, image_url, is_veg, in_stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    restaurant.id,
    String(name).trim(),
    String(category).trim() || 'Main Course',
    Number(price),
    String(description).trim(),
    String(image_url || '').trim(),
    is_veg ? 1 : 0,
    in_stock ? 1 : 0
  );

  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(Number(info.lastInsertRowid));
  broadcastEvent(`restaurant:${restaurant.slug}`, 'menu_updated', { item });
  res.status(201).json({ item });
});

router.put('/:slug/menu/:itemId', (req, res) => {
  const restaurant = getRestaurantBySlug(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (!ensureActive(restaurant, res)) return;

  const itemId = Number(req.params.itemId);
  const existing = db.prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?').get(itemId, restaurant.id);
  if (!existing) return res.status(404).json({ error: 'Menu item not found' });

  const {
    name = existing.name,
    category = existing.category,
    price = existing.price,
    description = existing.description,
    image_url = existing.image_url || '',
    is_veg = Boolean(existing.is_veg),
    in_stock = Boolean(existing.in_stock)
  } = req.body;

  db.prepare(`
    UPDATE menu_items
    SET name = ?, category = ?, price = ?, description = ?, image_url = ?, is_veg = ?, in_stock = ?
    WHERE id = ?
  `).run(
    String(name).trim(),
    String(category).trim(),
    Math.max(1, Number(price)),
    String(description).trim(),
    String(image_url || '').trim(),
    is_veg ? 1 : 0,
    in_stock ? 1 : 0,
    itemId
  );

  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(itemId);
  broadcastEvent(`restaurant:${restaurant.slug}`, 'menu_updated', { item });
  res.json({ item });
});

router.patch('/:slug/menu/:itemId/stock', (req, res) => {
  const restaurant = getRestaurantBySlug(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (!ensureActive(restaurant, res)) return;

  const itemId = Number(req.params.itemId);
  const existing = db.prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?').get(itemId, restaurant.id);
  if (!existing) return res.status(404).json({ error: 'Menu item not found' });

  const nextStock = req.body.in_stock !== undefined ? (req.body.in_stock ? 1 : 0) : (existing.in_stock ? 0 : 1);
  db.prepare('UPDATE menu_items SET in_stock = ? WHERE id = ?').run(nextStock, itemId);

  const item = db.prepare('SELECT * FROM menu_items WHERE id = ?').get(itemId);
  broadcastEvent(`restaurant:${restaurant.slug}`, 'menu_updated', { item });
  res.json({ item });
});

router.delete('/:slug/menu/:itemId', (req, res) => {
  const restaurant = getRestaurantBySlug(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (!ensureActive(restaurant, res)) return;

  const itemId = Number(req.params.itemId);
  const resDel = db.prepare('DELETE FROM menu_items WHERE id = ? AND restaurant_id = ?').run(itemId, restaurant.id);
  if (resDel.changes === 0) return res.status(404).json({ error: 'Menu item not found' });

  broadcastEvent(`restaurant:${restaurant.slug}`, 'menu_updated', { deletedId: itemId });
  res.json({ ok: true });
});

router.patch('/:slug/storefront', (req, res) => {
  const restaurant = getRestaurantBySlug(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });
  if (!ensureActive(restaurant, res)) return;

  const {
    name = restaurant.name,
    cuisine = restaurant.cuisine,
    theme_color = restaurant.theme_color || '#f59e0b',
    tagline = restaurant.tagline || '',
    logo_url = restaurant.logo_url || '',
    banner_url = restaurant.banner_url || '',
    upi_id = restaurant.upi_id || '',
    upi_qr_url = restaurant.upi_qr_url || '',
    table_count = restaurant.table_count,
    geo_enabled = Boolean(restaurant.geo_enabled),
    geo_lat = restaurant.geo_lat,
    geo_lng = restaurant.geo_lng,
    geo_radius_m = restaurant.geo_radius_m || 150,
    order_pin = restaurant.order_pin || ''
  } = req.body;

  db.prepare(`
    UPDATE restaurants
    SET name = ?, cuisine = ?, theme_color = ?, tagline = ?, logo_url = ?, banner_url = ?,
        upi_id = ?, upi_qr_url = ?, table_count = ?,
        geo_enabled = ?, geo_lat = ?, geo_lng = ?, geo_radius_m = ?, order_pin = ?
    WHERE id = ?
  `).run(
    String(name).trim() || restaurant.name,
    String(cuisine).trim() || restaurant.cuisine,
    String(theme_color).trim() || '#f59e0b',
    String(tagline).trim(),
    String(logo_url).trim(),
    String(banner_url).trim(),
    String(upi_id).trim(),
    String(upi_qr_url).trim(),
    Math.max(1, Math.min(50, Number(table_count) || restaurant.table_count)),
    geo_enabled ? 1 : 0,
    geo_lat !== undefined && geo_lat !== null && geo_lat !== '' ? Number(geo_lat) : null,
    geo_lng !== undefined && geo_lng !== null && geo_lng !== '' ? Number(geo_lng) : null,
    Math.max(30, Math.min(2000, Number(geo_radius_m) || 150)),
    String(order_pin || '').trim().slice(0, 8),
    restaurant.id
  );

  const updated = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurant.id);
  broadcastEvent(`restaurant:${updated.slug}`, 'restaurant_updated', { restaurant: updated });
  broadcastEvent('admin', 'restaurant_updated', { restaurant: updated });
  res.json({ restaurant: updated });
});

export default router;

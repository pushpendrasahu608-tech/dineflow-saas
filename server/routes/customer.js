import express from 'express';
import QRCode from 'qrcode';
import { db } from '../db.js';
import { broadcastEvent } from '../utils/sse.js';

const router = express.Router();

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

router.get('/upi-qr', async (req, res) => {
  try {
    const pa = String(req.query.pa || '').trim();
    if (!pa) return res.status(400).json({ error: 'UPI ID required' });
    // Minimal universal UPI QR URI (literal '@', no fake pn= or am= override)
    // so PhonePe / GPay / Paytm fetch the real verified bank name and scan cleanly!
    const safePa = pa.replace(/[^a-zA-Z0-9._@-]/g, '');
    const upiUri = `upi://pay?pa=${safePa}&cu=INR`;
    const qrDataUrl = await QRCode.toDataURL(upiUri, { width: 280, margin: 2, errorCorrectionLevel: 'M' });
    res.json({ qrDataUrl, upiUri });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/:slug', (req, res) => {
  const restaurant = db.prepare(`
    SELECT id, name, slug, subdomain, cuisine, commission_rate, payout_mode, status, table_count,
           wallet_balance, theme_color, tagline, logo_url, banner_url, upi_id, upi_qr_url,
           geo_enabled, geo_lat, geo_lng, geo_radius_m, order_pin
    FROM restaurants
    WHERE slug = ?
  `).get(req.params.slug);

  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

  const menu = db.prepare(`
    SELECT id, name, category, price, description, image_url, is_veg, in_stock
    FROM menu_items
    WHERE restaurant_id = ?
    ORDER BY category ASC, name ASC
  `).all(restaurant.id);

  const settingsRows = db.prepare('SELECT key, value FROM platform_settings').all();
  const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));

  res.json({
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      subdomain: restaurant.subdomain,
      cuisine: restaurant.cuisine,
      commission_rate: restaurant.commission_rate,
      payout_mode: restaurant.payout_mode,
      status: restaurant.status,
      table_count: restaurant.table_count,
      theme_color: restaurant.theme_color,
      tagline: restaurant.tagline,
      logo_url: restaurant.logo_url,
      banner_url: restaurant.banner_url,
      upi_id: restaurant.upi_id,
      upi_qr_url: restaurant.upi_qr_url,
      geo_enabled: Boolean(restaurant.geo_enabled && restaurant.geo_lat != null && restaurant.geo_lng != null),
      geo_radius_m: restaurant.geo_radius_m || 150,
      pin_required: Boolean(restaurant.order_pin && restaurant.order_pin.trim()),
      readOnly: restaurant.status === 'read_only'
    },
    platformUpi: {
      upi_id: settings.admin_upi_id || 'dineflow.admin@okaxis',
      upi_name: settings.admin_upi_name || 'DineFlow SaaS Platform'
    },
    menu
  });
});

router.post('/:slug/orders', (req, res) => {
  const restaurant = db.prepare('SELECT * FROM restaurants WHERE slug = ?').get(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

  if (restaurant.status === 'read_only') {
    return res.status(403).json({
      error: `${restaurant.name} is currently paused (Read-Only mode) and not accepting online orders.`,
      readOnly: true
    });
  }

  const {
    table_number = '1',
    customer_name,
    customer_whatsapp,
    items,
    payment_method = 'upi',
    upi_vpa = '',
    customer_lat = null,
    customer_lng = null,
    order_pin = ''
  } = req.body;

  // Anti-Fake-Order Check 1: Dine-In Table PIN (if enabled by restaurant)
  if (restaurant.order_pin && restaurant.order_pin.trim()) {
    if (String(order_pin || '').trim() !== restaurant.order_pin.trim()) {
      return res.status(403).json({
        error: 'Invalid Dine-In Table PIN. Please ask the restaurant staff or check the table stand for today’s PIN.'
      });
    }
  }

  // Anti-Fake-Order Check 2: GPS Geofence (if enabled by restaurant)
  if (restaurant.geo_enabled && restaurant.geo_lat != null && restaurant.geo_lng != null) {
    if (customer_lat == null || customer_lng == null || !Number.isFinite(Number(customer_lat)) || !Number.isFinite(Number(customer_lng))) {
      return res.status(403).json({
        error: 'Location permission is required to confirm you are dining inside the restaurant.'
      });
    }
    const dist = haversineMeters(
      Number(restaurant.geo_lat),
      Number(restaurant.geo_lng),
      Number(customer_lat),
      Number(customer_lng)
    );
    const maxRadius = Math.max(30, Number(restaurant.geo_radius_m) || 150);
    if (dist > maxRadius) {
      return res.status(403).json({
        error: `Ordering is only allowed inside ${restaurant.name} (within ${maxRadius}m). You appear to be ${dist}m away.`
      });
    }
  }

  if (!customer_name || !customer_whatsapp) {
    return res.status(400).json({ error: 'Customer name and WhatsApp number are required.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Your cart is empty.' });
  }

  const normalizedItems = [];
  let subtotal = 0;

  for (const cartItem of items) {
    const dbItem = db.prepare('SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?')
      .get(Number(cartItem.id), restaurant.id);
    if (!dbItem) {
      return res.status(400).json({ error: `Item #${cartItem.id} not found on menu.` });
    }
    if (!dbItem.in_stock) {
      return res.status(400).json({ error: `"${dbItem.name}" is currently out of stock.` });
    }
    const qty = Math.max(1, Math.min(50, Number(cartItem.qty) || 1));
    subtotal += dbItem.price * qty;
    normalizedItems.push({
      id: dbItem.id,
      name: dbItem.name,
      price: dbItem.price,
      qty,
      is_veg: Boolean(dbItem.is_veg)
    });
  }

  subtotal = round2(subtotal);
  const isUpi = payment_method === 'upi';
  const commissionRate = isUpi ? restaurant.commission_rate : 0;
  const commissionAmount = isUpi ? round2((subtotal * commissionRate) / 100) : 0;
  const vendorNet = round2(subtotal - commissionAmount);
  const upiRef = isUpi ? String(upi_vpa || '').trim() || 'Awaiting UTR' : null;
  const paymentStatus = isUpi ? 'pending_verification' : 'pay_at_counter';
  const orderCode = `ORD-${restaurant.slug.slice(0, 2).toUpperCase()}${Math.floor(1000 + Math.random() * 9000)}`;

  const orderInfo = db.prepare(`
    INSERT INTO orders (
      order_code, restaurant_id, table_number, customer_name, customer_whatsapp,
      items_json, subtotal, commission_rate, commission_amount, vendor_net,
      payment_method, payment_status, upi_ref, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')
  `).run(
    orderCode,
    restaurant.id,
    String(table_number).trim() || '1',
    String(customer_name).trim(),
    String(customer_whatsapp).trim(),
    JSON.stringify(normalizedItems),
    subtotal,
    commissionRate,
    commissionAmount,
    vendorNet,
    isUpi ? 'upi' : 'counter',
    paymentStatus,
    upiRef
  );

  const orderId = Number(orderInfo.lastInsertRowid);

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  const parsedOrder = { ...order, items: normalizedItems };
  const updatedRestaurant = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurant.id);

  broadcastEvent(`restaurant:${restaurant.slug}`, 'new_order', {
    order: parsedOrder,
    restaurant: updatedRestaurant
  });
  broadcastEvent('admin', 'new_order', {
    order: parsedOrder,
    restaurant: updatedRestaurant
  });

  res.status(201).json({
    order: parsedOrder,
    settlement: isUpi
      ? {
          status: 'pending_verification',
          amount: subtotal,
          commissionRate,
          commissionAmount,
          vendorNet,
          payoutMode: restaurant.payout_mode,
          upiRef
        }
      : {
          mode: 'pay_at_counter',
          amountDue: subtotal
        }
  });
});

router.get('/:slug/orders/:orderCode', (req, res) => {
  const restaurant = db.prepare('SELECT id, name, slug FROM restaurants WHERE slug = ?').get(req.params.slug);
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found' });

  const order = db.prepare('SELECT * FROM orders WHERE restaurant_id = ? AND order_code = ?')
    .get(restaurant.id, req.params.orderCode);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  res.json({
    order: { ...order, items: JSON.parse(order.items_json || '[]') },
    restaurant
  });
});

export default router;

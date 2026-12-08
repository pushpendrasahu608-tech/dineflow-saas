import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, 'dineflow.sqlite');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS restaurants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      subdomain TEXT UNIQUE NOT NULL,
      owner_name TEXT DEFAULT '',
      owner_phone TEXT NOT NULL,
      cuisine TEXT DEFAULT 'Multi-Cuisine',
      commission_rate REAL NOT NULL DEFAULT 10.0,
      monthly_fee REAL NOT NULL DEFAULT 999.0,
      wallet_balance REAL NOT NULL DEFAULT 0.0,
      payout_mode TEXT NOT NULL DEFAULT 'wallet',
      bank_account TEXT DEFAULT '',
      upi_id TEXT DEFAULT '',
      upi_qr_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      table_count INTEGER NOT NULL DEFAULT 8,
      theme_color TEXT NOT NULL DEFAULT '#f59e0b',
      tagline TEXT DEFAULT 'Freshly prepared & served hot to your table',
      logo_url TEXT DEFAULT '',
      banner_url TEXT DEFAULT '',
      geo_enabled INTEGER NOT NULL DEFAULT 0,
      geo_lat REAL,
      geo_lng REAL,
      geo_radius_m INTEGER NOT NULL DEFAULT 150,
      order_pin TEXT DEFAULT '',
      next_billing_date TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Main Course',
      price REAL NOT NULL,
      description TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      is_veg INTEGER NOT NULL DEFAULT 1,
      in_stock INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT UNIQUE NOT NULL,
      restaurant_id INTEGER NOT NULL,
      table_number TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_whatsapp TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      commission_rate REAL NOT NULL DEFAULT 0,
      commission_amount REAL NOT NULL DEFAULT 0,
      vendor_net REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      upi_ref TEXT,
      status TEXT NOT NULL DEFAULT 'new',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      reference_id TEXT,
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      restaurant_id INTEGER NOT NULL,
      order_id INTEGER,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      utr_number TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      settled_at TEXT,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Safe migration for existing databases
  try { db.exec("ALTER TABLE restaurants ADD COLUMN upi_id TEXT DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE restaurants ADD COLUMN upi_qr_url TEXT DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE restaurants ADD COLUMN banner_url TEXT DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE restaurants ADD COLUMN geo_enabled INTEGER NOT NULL DEFAULT 0"); } catch {}
  try { db.exec("ALTER TABLE restaurants ADD COLUMN geo_lat REAL"); } catch {}
  try { db.exec("ALTER TABLE restaurants ADD COLUMN geo_lng REAL"); } catch {}
  try { db.exec("ALTER TABLE restaurants ADD COLUMN geo_radius_m INTEGER NOT NULL DEFAULT 150"); } catch {}
  try { db.exec("ALTER TABLE restaurants ADD COLUMN order_pin TEXT DEFAULT ''"); } catch {}
  try { db.exec("ALTER TABLE menu_items ADD COLUMN image_url TEXT DEFAULT ''"); } catch {}

  db.prepare("INSERT OR IGNORE INTO platform_settings (key, value) VALUES ('admin_upi_id', 'dineflow.admin@okaxis')").run();
  db.prepare("INSERT OR IGNORE INTO platform_settings (key, value) VALUES ('admin_upi_name', 'DineFlow SaaS Platform')").run();
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 32) || `rest${Date.now().toString().slice(-4)}`;
}

function addDaysIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM restaurants').get().c;
  if (count > 0) return;

  const insertRestaurant = db.prepare(`
    INSERT INTO restaurants (
      name, slug, subdomain, owner_name, owner_phone, cuisine,
      commission_rate, monthly_fee, wallet_balance, payout_mode, bank_account,
      status, table_count, next_billing_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertMenu = db.prepare(`
    INSERT INTO menu_items (restaurant_id, name, category, price, description, is_veg, in_stock)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const insertTx = db.prepare(`
    INSERT INTO wallet_transactions (restaurant_id, type, amount, balance_after, reference_id, note)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertOrder = db.prepare(`
    INSERT INTO orders (
      order_code, restaurant_id, table_number, customer_name, customer_whatsapp,
      items_json, subtotal, commission_rate, commission_amount, vendor_net,
      payment_method, payment_status, upi_ref, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPayout = db.prepare(`
    INSERT INTO payouts (restaurant_id, order_id, amount, status, utr_number)
    VALUES (?, ?, ?, ?, ?)
  `);

  // 1. Spice Villa (Active, Wallet Payout Mode)
  const r1 = insertRestaurant.run(
    'Spice Villa', 'spicevilla', 'spicevilla.dineflow.app', 'Rajesh Sharma', '+91 98765 43210',
    'North Indian & Mughlai', 10, 999, 2450, 'wallet', 'HDFC •••• 4821',
    'active', 10, addDaysIso(18)
  ).lastInsertRowid;

  const r1Menu = [
    ['Paneer Tikka Masala', 'Main Course', 320, 'Char-grilled cottage cheese simmered in rich spiced tomato gravy', 1, 1],
    ['Butter Chicken', 'Main Course', 380, 'Tender tandoori chicken in velvety makhani sauce', 0, 1],
    ['Dal Makhani', 'Main Course', 260, 'Slow-cooked black lentils finished with cream & butter', 1, 1],
    ['Garlic Butter Naan', 'Breads', 75, 'Crisp clay-oven flatbread brushed with roasted garlic butter', 1, 1],
    ['Hyderabadi Dum Biryani', 'Rice & Biryani', 340, 'Fragrant basmati rice layered with saffron & aromatic spices', 0, 1],
    ['Crispy Corn Chilli Pepper', 'Starters', 210, 'Golden sweet corn tossed with bell peppers & cracked pepper', 1, 1],
    ['Mango Lassi', 'Beverages', 120, 'Chilled Alphonso mango yogurt smoothie', 1, 1],
    ['Gulab Jamun (2 pcs)', 'Desserts', 110, 'Warm khoya dumplings steeped in cardamom rose syrup', 1, 0]
  ];
  for (const item of r1Menu) insertMenu.run(r1, ...item);

  insertTx.run(r1, 'admin_credit', 3000, 3000, 'TOPUP-1001', 'Initial virtual coin wallet credit');
  insertTx.run(r1, 'auto_debit_subscription', -999, 2001, 'SUB-2026-11', 'Monthly SaaS subscription auto-debit');
  insertTx.run(r1, 'upi_order_credit', 449, 2450, 'ORD-SV101', 'UPI order net credit after 10% platform commission');

  insertOrder.run(
    'ORD-SV101', r1, '4', 'Aarav Mehta', '+91 98111 22334',
    JSON.stringify([
      { name: 'Paneer Tikka Masala', price: 320, qty: 1 },
      { name: 'Garlic Butter Naan', price: 75, qty: 2 },
      { name: 'Mango Lassi', price: 120, qty: 1 }
    ]),
    590, 10, 59, 531, 'upi', 'paid', 'UPI4098123491', 'preparing'
  );
  insertOrder.run(
    'ORD-SV102', r1, '7', 'Priya Verma', '+91 99220 33445',
    JSON.stringify([
      { name: 'Hyderabadi Dum Biryani', price: 340, qty: 1 },
      { name: 'Crispy Corn Chilli Pepper', price: 210, qty: 1 }
    ]),
    550, 0, 0, 550, 'counter', 'pay_at_counter', null, 'new'
  );

  // 2. Urban Tandoor & Grill (Active, Bank Payout Mode)
  const r2 = insertRestaurant.run(
    'Urban Tandoor & Grill', 'urbantandoor', 'urbantandoor.dineflow.app', 'Vikram Malhotra', '+91 98201 77889',
    'Tandoor & Kebabs', 8, 1499, 1200, 'bank', 'ICICI •••• 9034',
    'active', 8, addDaysIso(5)
  ).lastInsertRowid;

  const r2Menu = [
    ['Tandoori Platter (Non-Veg)', 'Starters', 580, 'Assorted chicken tikka, seekh kebab & malai tangdi', 0, 1],
    ['Achari Mushroom Tikka', 'Starters', 270, 'Button mushrooms marinated in tangy pickle spices', 1, 1],
    ['Mutton Rogan Josh', 'Main Course', 460, 'Kashmiri style slow-braised lamb curry', 0, 1],
    ['Laccha Paratha', 'Breads', 65, 'Flaky multi-layered whole wheat flatbread', 1, 1],
    ['Mint Mojito', 'Beverages', 140, 'Refreshing lime, crushed mint & sparkling soda', 1, 1]
  ];
  for (const item of r2Menu) insertMenu.run(r2, ...item);

  insertTx.run(r2, 'admin_credit', 2699, 2699, 'TOPUP-1002', 'Admin coin wallet top-up');
  insertTx.run(r2, 'auto_debit_subscription', -1499, 1200, 'SUB-2026-11', 'Monthly SaaS subscription auto-debit');

  const o2 = insertOrder.run(
    'ORD-UT201', r2, '2', 'Neha Kapoor', '+91 97654 11223',
    JSON.stringify([
      { name: 'Tandoori Platter (Non-Veg)', price: 580, qty: 1 },
      { name: 'Mint Mojito', price: 140, qty: 2 }
    ]),
    860, 8, 68.8, 791.2, 'upi', 'paid', 'UPI7788234109', 'ready'
  ).lastInsertRowid;

  insertPayout.run(r2, o2, 791.2, 'pending', null);
  insertTx.run(r2, 'bank_payout_queued', 0, 1200, 'ORD-UT201', '₹791.20 queued for bank transfer (8% commission ₹68.80 deducted)');

  // 3. Bistro Mocha Cafe (Read-Only due to negative wallet balance after auto-debit)
  const r3 = insertRestaurant.run(
    'Bistro Mocha Cafe', 'bistromocha', 'bistromocha.dineflow.app', 'Ananya Nair', '+91 98450 66778',
    'Cafe & Artisan Bakery', 12, 799, -350, 'wallet', 'SBI •••• 3110',
    'read_only', 6, addDaysIso(-2)
  ).lastInsertRowid;

  const r3Menu = [
    ['Hazelnut Cold Brew', 'Coffee', 190, '18-hour steeped arabica over ice with roasted hazelnut', 1, 1],
    ['Avocado Sourdough Toast', 'All-Day Breakfast', 280, 'Smashed Hass avocado, poached cherry tomatoes & microgreens', 1, 1],
    ['Truffle Mushroom Pasta', 'Mains', 340, 'Creamy tagliatelle with wild mushrooms & white truffle oil', 1, 1],
    ['Belgian Dark Chocolate Waffle', 'Desserts', 220, 'Crisp waffle drizzled with warm 70% dark chocolate ganache', 1, 1]
  ];
  for (const item of r3Menu) insertMenu.run(r3, ...item);

  insertTx.run(r3, 'admin_credit', 449, 449, 'TOPUP-1003', 'Opening coin balance');
  insertTx.run(r3, 'auto_debit_subscription', -799, -350, 'SUB-2026-12', 'Auto-debit subscription pushed balance below 0 -> Read-Only mode enabled');
}

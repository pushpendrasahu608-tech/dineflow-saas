import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, initDatabase } from './db.js';
import { addSseClient } from './utils/sse.js';
import adminRoutes from './routes/admin.js';
import vendorRoutes from './routes/vendor.js';
import customerRoutes from './routes/customer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
initDatabase();

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Subdomain detection helper (supports <slug>.localhost:3001 or <slug>.dineflow.app)
app.get('/api/resolve-host', (req, res) => {
  const host = (req.hostname || '').toLowerCase();
  const parts = host.split('.');
  let detectedSlug = null;
  if (parts.length >= 2 && parts[0] !== 'www' && parts[0] !== 'localhost') {
    const match = db.prepare('SELECT slug, name, subdomain FROM restaurants WHERE slug = ?').get(parts[0]);
    if (match) detectedSlug = match.slug;
  }
  res.json({ host, detectedSlug });
});

// Public directory of restaurants for the platform switcher
app.get('/api/restaurants', (req, res) => {
  const rows = db.prepare(`
    SELECT id, name, slug, subdomain, cuisine, status, wallet_balance, commission_rate, monthly_fee, payout_mode, table_count
    FROM restaurants
    ORDER BY id ASC
  `).all();
  res.json({ restaurants: rows });
});

// Real-time Server-Sent Events endpoints
app.get('/api/events/admin', (req, res) => addSseClient(res, 'admin'));
app.get('/api/events/restaurant/:slug', (req, res) => addSseClient(res, `restaurant:${req.params.slug}`));
app.get('/api/events/order/:orderCode', (req, res) => addSseClient(res, `order:${req.params.orderCode}`));

// API routes
app.use('/api/admin', adminRoutes);
app.use('/api/vendor', vendorRoutes);
app.use('/api/customer', customerRoutes);

// Dynamic PWA Manifests so Master Admin & each Vendor Portal install as separate standalone Mobile Apps!
app.get('/api/manifest/admin.webmanifest', (req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json');
  res.json({
    name: 'DineFlow Master Admin',
    short_name: 'DineFlow Admin',
    start_url: '/admin',
    scope: '/admin',
    display: 'standalone',
    background_color: '#0f172a',
    theme_color: '#0f172a',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }]
  });
});

app.get('/api/manifest/vendor/:slug.webmanifest', (req, res) => {
  const r = db.prepare('SELECT name, slug, theme_color FROM restaurants WHERE slug = ?').get(req.params.slug);
  res.setHeader('Content-Type', 'application/manifest+json');
  res.json({
    name: r ? `${r.name} — Vendor & KOT` : 'DineFlow Vendor Portal',
    short_name: r ? r.name.slice(0, 14) : 'Vendor KOT',
    start_url: `/vendor/${req.params.slug}`,
    scope: `/vendor/${req.params.slug}`,
    display: 'standalone',
    background_color: '#0f172a',
    theme_color: r?.theme_color || '#f59e0b',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }]
  });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'DineFlow Multi-Restaurant SaaS', ts: new Date().toISOString() });
});

// Serve built frontend in production
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`DineFlow SaaS server running on http://localhost:${PORT}`);
});

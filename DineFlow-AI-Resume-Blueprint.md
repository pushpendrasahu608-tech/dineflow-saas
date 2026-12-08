# DineFlow — Multi-Restaurant SaaS Platform (AI Resume & Restore Blueprint)

> **Instructions for AI Assistant:** The user uploaded this blueprint (and/or `DineFlow-Complete-Backup.zip`) to resume work on their **DineFlow Multi-Restaurant SaaS Platform** from the exact current state. Read the specification and restore steps below and continue directly from here.

---

## 1. Platform Overview & Business Model
- **Name:** DineFlow Multi-Restaurant SaaS Platform
- **Business Model:** Pure **Monthly Subscription + Virtual Coin Wallet** (1 Coin = ₹1). Platform Commission UI is removed from Master Admin (`commission_rate` defaults to `0`).
- **3 Completely Isolated Experiences (Synced in Real-Time via Central SQLite + SSE):**
  1. **Master Admin App (`/admin`)** — Installable PWA (`DineFlow Master Admin`). Controlled ONLY by the platform owner.
  2. **Vendor & Kitchen Portal App (`/vendor/:slug`)** — Installable PWA per restaurant (`<Name> — Vendor & KOT`). Isolated from Master Admin (no links back to `/admin`).
  3. **Customer Ordering Web App (`/r/:slug?table=N`)** — No-download mobile-first web app opened via Table QR scan. Isolated from Admin and Vendor portals.

---

## 2. Tech Stack & Architecture
- **Backend:** Node.js (v22+/v26+ with built-in `node:sqlite` `DatabaseSync`), Express 4, CORS, `qrcode` (PNG data URL generator), Server-Sent Events (`SSE`) for real-time sync across all clients.
- **Database:** Local SQLite file at `server/data/dineflow.sqlite` (WAL mode, foreign keys ON). No dummy/demo seed data (`seedIfEmpty()` disabled — only real restaurants & transactions).
- **Frontend:** React 19 + Vite 6 + Tailwind CSS v4 (`@tailwindcss/vite`) + `lucide-react` icons, built to `client/dist/` and served directly by Express on port `3001`.
- **PWA / Mobile Apps:**
  - Service worker at `client/public/sw.js` + app icon `client/public/icon.svg`.
  - Dynamic manifests: `/api/manifest/admin.webmanifest` and `/api/manifest/vendor/:slug.webmanifest`.
- **Live Internet Access:** Served locally on `http://localhost:3001` and exposed globally via `cloudflared.exe tunnel --url http://localhost:3001` (Cloudflare Quick Tunnel) or deployable to Render / Railway / VPS.

---

## 3. Database Schema (`server/db.js`)
1. **`platform_settings`**: `key` (PK), `value`
   - Stores `admin_upi_id` (e.g., `6260839095-4@ybl`) and `admin_upi_name` (e.g., `pushpendra`).
2. **`restaurants`**:
   - `id`, `name`, `slug` (UNIQUE), `subdomain` (`<slug>.dineflow.app`), `owner_name`, `owner_phone`, `cuisine`
   - `commission_rate` (default `0`), `monthly_fee` (default `399`), `wallet_balance`, `payout_mode`, `bank_account`
   - `upi_id` (restaurant's own UPI ID), `upi_qr_url` (restaurant's uploaded UPI QR photo)
   - `status` (`'active'` | `'read_only'`), `table_count`, `theme_color`, `tagline`, `logo_url`, `banner_url`
   - `geo_enabled`, `geo_lat`, `geo_lng`, `geo_radius_m` (default `150`m), `order_pin` (optional 4-digit daily dine-in PIN)
   - `next_billing_date`, `created_at`
3. **`menu_items`**:
   - `id`, `restaurant_id`, `name`, `category`, `price`, `description`, `image_url` (compressed photo data URL or link), `is_veg`, `in_stock`, `created_at`
4. **`orders`**:
   - `id`, `order_code`, `restaurant_id`, `table_number`, `customer_name`, `customer_whatsapp`, `items_json`
   - `subtotal`, `commission_rate`, `commission_amount`, `vendor_net`
   - `payment_method` (`'upi'` | `'counter'`), `payment_status` (`'pending_verification'` | `'paid'` | `'failed'` | `'pay_at_counter'` | `'collected'`), `upi_ref`
   - `status` (`'new'` | `'preparing'` | `'ready'` | `'completed'`), `created_at`, `updated_at`
5. **`wallet_transactions`**: `id`, `restaurant_id`, `type`, `amount`, `balance_after`, `reference_id`, `note`, `created_at`
6. **`payouts`**: `id`, `restaurant_id`, `order_id`, `amount`, `status`, `utr_number`, `created_at`, `settled_at`

---

## 4. Key Implemented Features
### Master Admin Panel (`client/src/pages/AdminDashboard.jsx` + `server/routes/admin.js`)
- KPIs: Registered Restaurants (Active / Read-Only), Total Restaurant Sales, Total Wallet Coins, Subscription Revenue.
- **Master Admin Business UPI ID** settings bar (saved in `platform_settings` and displayed to vendors for subscription renewals).
- **Add New Restaurant** form: Name, Subdomain preview, Owner Phone, Owner Name, Monthly Subscription Fee, Initial Wallet Coins, Optional Restaurant UPI ID, Table Count, and CSV/JSON Menu Upload.
- Per-restaurant controls: **+ Credit Coins**, **- Manual Debit**, **Stop / Pause** & **Activate Portal** (1-click manual override to Read-Only / Active), **Auto-Debit Subscription**, **Table QRs**, **Copy Vendor Link**, **WhatsApp Link**, and new-tab **Vendor Portal** / **Customer App** launchers.
- **Wallet & Subscription Ledger** tab.

### Vendor Portal & Kitchen App (`client/src/pages/VendorPortal.jsx` + `server/routes/vendor.js`)
- **Subscription Countdown & Expiry Reminder Banner:** Always shows remaining days & Admin Renewal UPI ID + Copy button; turns amber warning when ≤ 7 days left; turns red lock banner when expired/paused.
- **Live KOT Board:** Real-time SSE new orders + 5-second polling fallback + auto-unlocked loud double Web Audio kitchen bell + mobile vibration + 1-click flow (`Accept` → `Mark Ready` → `Complete`) + **`✕ Reject`** button for fake orders.
- **UPI Payment Verification:** UPI orders arrive as `⚠ UPI Pending` with customer's UTR/ref and two buttons: **`✓ Payment Success`** and **`✕ Payment Failed`**.
- **Menu Management:** Full CRUD + instant **In Stock / Out of Stock** toggle + **Dish Photo Upload** (auto-compressed on-device via Canvas).
- **Customize Web App:** Customize Display Name, Cuisine, Tagline, Theme Color, **Upload Logo Photo**, **Upload Cover Banner Photo**, **Total Dining Tables**, **Restaurant UPI ID**, **Upload Restaurant UPI QR Photo**, and **Anti-Fake Order Protection (GPS Geofence 50m–300m + Daily 4-Digit Dine-In Table PIN)**, with Live Mobile Preview.
- **Table QRs Tab:** Printable QR codes for all tables (Table 1..N).

### Customer Web App (`client/src/pages/CustomerApp.jsx` + `server/routes/customer.js`)
- Branded header with restaurant's Cover Banner Photo, Logo, Tagline, Theme Color, and Table # badge.
- Search, Veg-only filter, Category pills, Dish Photos, Out-of-Stock badges, Smart Cart drawer.
- Anti-Fake Order checks at checkout: enforces GPS Geofence distance (Haversine meters) and/or 4-Digit Dine-In PIN if enabled by the restaurant.
- Checkout: Name + WhatsApp Number + **Pay via UPI** (Copy UPI ID + Direct Google Pay / PhonePe / Paytm / Any UPI App buttons without `pn=` override + Scannable Universal UPI QR `upi://pay?pa=<id>&cu=INR` + Download QR + 12-digit UTR input) OR **Pay in Cash** (*"I will pay in Cash at counter"*).
- Live real-time Order Status & Payment Verification Tracker via SSE.

---

## 5. Quick Restore & Run Commands (Windows PowerShell)
```powershell
# 1. Unzip DineFlow-Complete-Backup.zip into a folder, e.g. C:\dineflow-saas
cd C:\dineflow-saas

# 2. Install backend & frontend dependencies
npm.cmd install
cd client; npm.cmd install; npm.cmd run build; cd ..

# 3. Start the server on http://localhost:3001
node server/index.js

# 4. (Optional) Expose to mobile/internet with Cloudflare Quick Tunnel
.\cloudflared.exe tunnel --url http://localhost:3001
```

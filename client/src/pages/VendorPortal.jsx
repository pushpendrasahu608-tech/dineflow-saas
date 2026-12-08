import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  ChefHat,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Edit3,
  ExternalLink,
  Lock,
  Palette,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  Volume2,
  Wallet,
  X
} from 'lucide-react';
import { navigate } from '../App.jsx';
import { apiRequest, compressImageFile, formatINR, playKotAlertSound, unlockKotAudio } from '../lib/api.js';

const THEME_PRESETS = [
  { name: 'Saffron Amber', hex: '#f59e0b' },
  { name: 'Emerald Leaf', hex: '#10b981' },
  { name: 'Tandoori Rose', hex: '#e11d48' },
  { name: 'Royal Indigo', hex: '#4f46e5' },
  { name: 'Espresso Dark', hex: '#1e293b' },
  { name: 'Plum Spice', hex: '#9333ea' }
];

export default function VendorPortal({ slug }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('kot'); // kot | menu | wallet | storefront | qrs
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundRef = useRef(true);
  const lastMaxOrderIdRef = useRef(null);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  // Menu form modal
  const [menuModal, setMenuModal] = useState(null); // null | { mode: 'add'|'edit', item }
  const [dishForm, setDishForm] = useState({
    name: '',
    category: 'Main Course',
    price: '',
    description: '',
    image_url: '',
    is_veg: true,
    in_stock: true
  });

  // Storefront customization form
  const [brandForm, setBrandForm] = useState({
    name: '',
    cuisine: '',
    theme_color: '#f59e0b',
    tagline: '',
    logo_url: '',
    banner_url: '',
    upi_id: '',
    upi_qr_url: '',
    table_count: 6,
    geo_enabled: false,
    geo_lat: '',
    geo_lng: '',
    geo_radius_m: 150,
    order_pin: ''
  });

  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchDashboard = useCallback(async (checkNewOrders = false) => {
    try {
      const res = await apiRequest(`/api/vendor/${slug}/dashboard`);
      const incomingOrders = res.orders || [];
      const maxId = incomingOrders.reduce((m, o) => Math.max(m, o.id || 0), 0);
      if (checkNewOrders && lastMaxOrderIdRef.current !== null && maxId > lastMaxOrderIdRef.current) {
        const newest = incomingOrders.find((o) => o.id === maxId);
        if (soundRef.current) playKotAlertSound();
        showToast(
          `🔔 New Order ${newest?.order_code || ''} from Table #${newest?.table_number || ''}!`,
          'info'
        );
      }
      lastMaxOrderIdRef.current = maxId;
      setData(res);
      setBrandForm((prev) =>
        prev.name
          ? prev
          : {
              name: res.restaurant.name || '',
              cuisine: res.restaurant.cuisine || '',
              theme_color: res.restaurant.theme_color || '#f59e0b',
              tagline: res.restaurant.tagline || '',
              logo_url: res.restaurant.logo_url || '',
              banner_url: res.restaurant.banner_url || '',
              upi_id: res.restaurant.upi_id || '',
              upi_qr_url: res.restaurant.upi_qr_url || '',
              table_count: res.restaurant.table_count || 6,
              geo_enabled: Boolean(res.restaurant.geo_enabled),
              geo_lat: res.restaurant.geo_lat ?? '',
              geo_lng: res.restaurant.geo_lng ?? '',
              geo_radius_m: res.restaurant.geo_radius_m || 150,
              order_pin: res.restaurant.order_pin || ''
            }
      );
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  // Unlock browser AudioContext automatically on the very first touch/click anywhere
  useEffect(() => {
    const unlock = () => unlockKotAudio();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
  }, []);

  useEffect(() => {
    fetchDashboard(false);
    const es = new EventSource(`/api/events/restaurant/${slug}`);
    es.addEventListener('new_order', (e) => {
      if (soundRef.current) playKotAlertSound();
      try {
        const parsed = JSON.parse(e.data);
        if (parsed.order?.id) lastMaxOrderIdRef.current = Math.max(lastMaxOrderIdRef.current || 0, parsed.order.id);
        showToast(`🔔 New Order ${parsed.order?.order_code} from Table #${parsed.order?.table_number}!`, 'info');
      } catch {
        showToast('🔔 New KOT order received!', 'info');
      }
      fetchDashboard(false);
    });
    es.addEventListener('order_updated', () => fetchDashboard(false));
    es.addEventListener('wallet_updated', () => fetchDashboard(false));
    es.addEventListener('menu_updated', () => fetchDashboard(false));
    es.addEventListener('restaurant_updated', () => fetchDashboard(false));

    // Reliable 5-second polling fallback so bell ALWAYS rings even if mobile browser suspends SSE
    const poll = setInterval(() => fetchDashboard(true), 5000);
    return () => {
      es.close();
      clearInterval(poll);
    };
  }, [slug, fetchDashboard]);

  const restaurant = data?.restaurant;
  const isReadOnly = restaurant ? restaurant.status === 'read_only' : false;

  const updateOrderStatus = async (orderId, nextStatus) => {
    setBusy(true);
    try {
      await apiRequest(`/api/vendor/${slug}/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      fetchDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const updatePaymentStatus = async (orderId, paymentStatus) => {
    setBusy(true);
    try {
      await apiRequest(`/api/vendor/${slug}/orders/${orderId}/payment`, {
        method: 'PATCH',
        body: JSON.stringify({ payment_status: paymentStatus })
      });
      showToast(
        paymentStatus === 'paid'
          ? 'Payment verified as SUCCESS (UPI Paid)!'
          : 'Payment marked as FAILED.',
        paymentStatus === 'paid' ? 'success' : 'error'
      );
      fetchDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openAddDish = () => {
    setDishForm({ name: '', category: 'Main Course', price: '', description: '', image_url: '', is_veg: true, in_stock: true });
    setMenuModal({ mode: 'add' });
  };

  const openEditDish = (item) => {
    setDishForm({
      name: item.name,
      category: item.category,
      price: String(item.price),
      description: item.description || '',
      image_url: item.image_url || '',
      is_veg: Boolean(item.is_veg),
      in_stock: Boolean(item.in_stock)
    });
    setMenuModal({ mode: 'edit', item });
  };

  const handleDishPhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 480);
      setDishForm((f) => ({ ...f, image_url: dataUrl }));
      showToast('Dish photo ready!');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleUpiQrUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 520);
      setBrandForm((f) => ({ ...f, upi_qr_url: dataUrl }));
      showToast('UPI Payment QR uploaded! Click Save & Publish.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 320);
      setBrandForm((f) => ({ ...f, logo_url: dataUrl }));
      showToast('Restaurant logo ready! Click Save & Publish.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleBannerUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 900);
      setBrandForm((f) => ({ ...f, banner_url: dataUrl }));
      showToast('Cover banner photo ready! Click Save & Publish.');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveDish = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (menuModal.mode === 'add') {
        await apiRequest(`/api/vendor/${slug}/menu`, {
          method: 'POST',
          body: JSON.stringify({ ...dishForm, price: Number(dishForm.price) })
        });
        showToast(`Added "${dishForm.name}" to menu.`);
      } else {
        await apiRequest(`/api/vendor/${slug}/menu/${menuModal.item.id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...dishForm, price: Number(dishForm.price) })
        });
        showToast(`Updated "${dishForm.name}".`);
      }
      setMenuModal(null);
      fetchDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleStock = async (item) => {
    try {
      await apiRequest(`/api/vendor/${slug}/menu/${item.id}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ in_stock: !item.in_stock })
      });
      fetchDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const deleteDish = async (item) => {
    if (!window.confirm(`Delete "${item.name}" from menu?`)) return;
    try {
      await apiRequest(`/api/vendor/${slug}/menu/${item.id}`, { method: 'DELETE' });
      showToast(`Deleted "${item.name}".`);
      fetchDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      showToast('GPS location is not supported by this browser.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBrandForm((f) => ({
          ...f,
          geo_enabled: true,
          geo_lat: Number(pos.coords.latitude.toFixed(6)),
          geo_lng: Number(pos.coords.longitude.toFixed(6))
        }));
        showToast('Restaurant GPS location captured! Click Save & Publish.');
      },
      (err) => showToast(`Location error: ${err.message}`, 'error'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveStorefront = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest(`/api/vendor/${slug}/storefront`, {
        method: 'PATCH',
        body: JSON.stringify(brandForm)
      });
      showToast('Storefront customization saved! Customer Web App updated live.');
      fetchDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500">Loading Vendor Portal...</div>;
  }

  if (!restaurant) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center">
        <h2 className="text-xl font-bold">Restaurant not found</h2>
        <button onClick={() => navigate('/')} className="mt-4 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm cursor-pointer">
          Go Home
        </button>
      </div>
    );
  }

  const orders = data.orders || [];
  const activeOrders = orders.filter((o) => o.status !== 'completed');
  const completedOrders = orders.filter((o) => o.status === 'completed');
  const pendingPayoutSum = (data.payouts || [])
    .filter((p) => p.status === 'pending')
    .reduce((sum, p) => sum + p.amount, 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-30 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ChefHat className="w-5 h-5 text-amber-400" />
                <h1 className="font-bold text-base sm:text-lg leading-tight">{restaurant.name}</h1>
                {isReadOnly && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-400/30">
                    READ-ONLY
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 font-mono">{restaurant.subdomain} • Kitchen &amp; Vendor Portal</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-xs">
              <Coins className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-slate-300">Wallet:</span>
              <strong className={restaurant.wallet_balance < 0 ? 'text-rose-400' : 'text-emerald-400'}>
                {formatINR(restaurant.wallet_balance)}
              </strong>
            </div>

            <button
              onClick={() => {
                setSoundEnabled((s) => !s);
                if (!soundEnabled) playKotAlertSound();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition ${
                soundEnabled ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' : 'bg-white/10 text-slate-400'
              }`}
              title="Toggle KOT Audio Alert"
            >
              {soundEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundEnabled ? 'KOT Sound On' : 'Muted'}</span>
            </button>

            <button
              onClick={() => navigate(`/r/${restaurant.slug}?table=1`)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer"
            >
              Customer App
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Read-Only Lock Banner */}
      {isReadOnly && (
        <div className="bg-rose-600 text-white px-4 py-3 no-print">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-medium">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                <strong>Subscription Expired / Paused (Read-Only):</strong> Pay{' '}
                <strong>{formatINR(restaurant.monthly_fee)}</strong> to renew your 1-month subscription. Admin UPI ID:{' '}
                <strong className="font-mono bg-black/25 px-2 py-0.5 rounded">{data?.adminUpi?.upi_id}</strong>
              </span>
            </div>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(data?.adminUpi?.upi_id || '');
                showToast(`Copied Admin UPI ID: ${data?.adminUpi?.upi_id}`);
              }}
              className="px-3 py-1 rounded-lg bg-white text-rose-700 font-bold text-xs cursor-pointer"
            >
              Copy Admin UPI ID
            </button>
          </div>
        </div>
      )}

      {/* Subscription Countdown & Expiry Reminder Banner */}
      {!isReadOnly && data?.daysRemaining !== undefined && (
        <div
          className={`px-4 py-2.5 no-print border-b ${
            data.daysRemaining <= 7
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 shrink-0" />
              {data.daysRemaining <= 7 ? (
                <span>
                  <strong>⚠ Subscription Expiring Soon:</strong> Only{' '}
                  <strong>{Math.max(0, data.daysRemaining)} day(s)</strong> left (ends {restaurant.next_billing_date}). Pay{' '}
                  <strong>{formatINR(restaurant.monthly_fee)}</strong> to Admin UPI:{' '}
                  <strong className="font-mono bg-white px-2 py-0.5 rounded border border-amber-300">
                    {data?.adminUpi?.upi_id}
                  </strong>
                </span>
              ) : (
                <span>
                  <strong>Subscription Active:</strong> {data.daysRemaining} days remaining (Renews on{' '}
                  <strong>{restaurant.next_billing_date}</strong> • Plan: {formatINR(restaurant.monthly_fee)}/month) • Renewal UPI:{' '}
                  <strong className="font-mono">{data?.adminUpi?.upi_id}</strong>
                </span>
              )}
            </div>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(data?.adminUpi?.upi_id || '');
                showToast(`Copied Admin Renewal UPI: ${data?.adminUpi?.upi_id}`);
              }}
              className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-800 font-bold text-[11px] cursor-pointer hover:bg-slate-100"
            >
              Copy Renewal UPI
            </button>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm no-print">
          <div
            className={`px-4 py-3 rounded-xl shadow-xl text-sm font-medium flex items-center gap-2 ${
              toast.type === 'error'
                ? 'bg-rose-600 text-white'
                : toast.type === 'info'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-900 text-white'
            }`}
          >
            <span>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="opacity-70 cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-slate-200 no-print">
          {[
            { id: 'kot', label: `Live KOT (${activeOrders.length})`, icon: ShoppingBag },
            { id: 'menu', label: `Menu (${(data.menu || []).length})`, icon: UtensilsCrossed },
            { id: 'wallet', label: 'Wallet & Ledger', icon: Wallet },
            { id: 'storefront', label: 'Customize Web App', icon: Palette },
            { id: 'qrs', label: 'Table QRs', icon: QrCode }
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition ${
                  active ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
          <button
            onClick={playKotAlertSound}
            className="ml-auto inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" /> Test Bell
          </button>
        </div>

        {/* TAB 1: LIVE KOT & ORDERS BOARD */}
        {tab === 'kot' && (
          <div className="space-y-6 no-print">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {[
                { key: 'new', title: 'New Orders', badge: 'bg-rose-100 text-rose-700', next: 'preparing', nextLabel: 'Accept Order', nextBtn: 'bg-amber-500 hover:bg-amber-600 text-white' },
                { key: 'preparing', title: 'Preparing in Kitchen', badge: 'bg-amber-100 text-amber-800', next: 'ready', nextLabel: 'Mark Ready', nextBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white' },
                { key: 'ready', title: 'Ready to Serve', badge: 'bg-emerald-100 text-emerald-700', next: 'completed', nextLabel: 'Complete Order', nextBtn: 'bg-slate-900 hover:bg-slate-800 text-white' }
              ].map((col) => {
                const colOrders = orders.filter((o) => o.status === col.key);
                return (
                  <div key={col.key} className="bg-slate-100/80 rounded-2xl p-4 border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-sm text-slate-800">{col.title}</h3>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${col.badge}`}>
                        {colOrders.length}
                      </span>
                    </div>

                    {colOrders.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-400">
                        No orders in this stage
                      </div>
                    ) : (
                      colOrders.map((order) => (
                        <div key={order.id} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white text-xs font-extrabold">
                                  Table #{order.table_number}
                                </span>
                                <span className="font-mono text-xs font-bold text-slate-500">{order.order_code}</span>
                              </div>
                              <div className="text-xs text-slate-600 mt-1">
                                <strong>{order.customer_name}</strong> • {order.customer_whatsapp}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                order.payment_status === 'paid' || order.payment_status === 'collected'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : order.payment_status === 'failed'
                                  ? 'bg-rose-100 text-rose-700'
                                  : order.payment_status === 'pending_verification'
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {order.payment_status === 'paid'
                                ? '✓ UPI Paid'
                                : order.payment_status === 'failed'
                                ? '✕ Payment Failed'
                                : order.payment_status === 'pending_verification'
                                ? '⚠ UPI Pending'
                                : order.payment_status === 'collected'
                                ? '✓ Cash Paid'
                                : 'Pay @ Counter'}
                            </span>
                          </div>

                          {order.payment_method === 'upi' && order.payment_status === 'pending_verification' && (
                            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 space-y-2">
                              <div className="text-[11px] text-amber-900">
                                <strong>Verify UPI Receipt:</strong> Ref/UTR:{' '}
                                <span className="font-mono font-bold">{order.upi_ref || 'Not entered'}</span>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  disabled={isReadOnly || busy}
                                  onClick={() => updatePaymentStatus(order.id, 'paid')}
                                  className="py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-40"
                                >
                                  ✓ Payment Success
                                </button>
                                <button
                                  disabled={isReadOnly || busy}
                                  onClick={() => updatePaymentStatus(order.id, 'failed')}
                                  className="py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-40"
                                >
                                  ✕ Payment Failed
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="border-t border-b border-slate-100 py-2 space-y-1">
                            {order.items.map((it, idx) => (
                              <div key={idx} className="flex items-center justify-between text-xs">
                                <span className="text-slate-800 font-medium">
                                  <strong className="text-slate-950">{it.qty}×</strong> {it.name}
                                </span>
                                <span className="text-slate-500">{formatINR(it.price * it.qty)}</span>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-500 flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {order.created_at?.slice(11, 16) || 'Now'}
                            </span>
                            <span className="font-extrabold text-sm text-slate-900">{formatINR(order.subtotal)}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              disabled={isReadOnly || busy}
                              onClick={() => updateOrderStatus(order.id, col.next)}
                              className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${col.nextBtn}`}
                            >
                              {col.nextLabel} →
                            </button>
                            {col.key === 'new' && (
                              <button
                                disabled={isReadOnly || busy}
                                onClick={() => updateOrderStatus(order.id, 'rejected')}
                                className="px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer disabled:opacity-40"
                                title="Reject Fake / Invalid Order"
                              >
                                ✕ Reject
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
            </div>

            {/* Completed Orders */}
            {completedOrders.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h3 className="font-bold text-sm text-slate-800 mb-3 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Completed Orders ({completedOrders.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3">Order</th>
                        <th className="py-2 pr-3">Table</th>
                        <th className="py-2 pr-3">Customer</th>
                        <th className="py-2 pr-3">Payment</th>
                        <th className="py-2 pr-3 text-right">Subtotal</th>
                        <th className="py-2 text-right">Vendor Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {completedOrders.slice(0, 15).map((o) => (
                        <tr key={o.id}>
                          <td className="py-2 pr-3 font-mono font-semibold">{o.order_code}</td>
                          <td className="py-2 pr-3">Table #{o.table_number}</td>
                          <td className="py-2 pr-3">{o.customer_name}</td>
                          <td className="py-2 pr-3 uppercase font-semibold text-slate-600">{o.payment_method} ({o.payment_status})</td>
                          <td className="py-2 pr-3 text-right font-semibold">{formatINR(o.subtotal)}</td>
                          <td className="py-2 text-right font-bold text-emerald-700">{formatINR(o.vendor_net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: MENU MANAGEMENT (CRUD + OUT OF STOCK TOGGLE) */}
        {tab === 'menu' && (
          <div className="space-y-4 no-print">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Menu Management</h2>
                <p className="text-xs text-slate-500">Add, edit, delete dishes or toggle Out-of-Stock instantaneously.</p>
              </div>
              <button
                disabled={isReadOnly}
                onClick={openAddDish}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                <Plus className="w-4 h-4" /> Add New Dish
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(data.menu || []).map((item) => (
                <div
                  key={item.id}
                  className={`bg-white rounded-2xl border p-4 flex flex-col justify-between transition ${
                    item.in_stock ? 'border-slate-200' : 'border-rose-200 bg-rose-50/40'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {item.image_url && (
                          <img
                            src={item.image_url}
                            alt={item.name}
                            className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{item.category}</span>
                          <h3 className="font-bold text-base text-slate-900 flex items-center gap-1.5">
                            <span className={`w-2.5 h-2.5 rounded-full inline-block shrink-0 ${item.is_veg ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                            <span className="truncate">{item.name}</span>
                          </h3>
                        </div>
                      </div>
                      <div className="font-extrabold text-base text-slate-900 shrink-0">{formatINR(item.price)}</div>
                    </div>
                    {item.description && <p className="text-xs text-slate-500 mt-1.5">{item.description}</p>}
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      disabled={isReadOnly}
                      onClick={() => toggleStock(item)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition disabled:opacity-40 ${
                        item.in_stock
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-rose-600 text-white hover:bg-rose-700'
                      }`}
                    >
                      {item.in_stock ? '● In Stock' : '✕ Out of Stock'}
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        disabled={isReadOnly}
                        onClick={() => openEditDish(item)}
                        className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer disabled:opacity-40"
                        title="Edit Dish"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        disabled={isReadOnly}
                        onClick={() => deleteDish(item)}
                        className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer disabled:opacity-40"
                        title="Delete Dish"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: WALLET STATUS, PAYOUTS & DAILY SALES LEDGER */}
        {tab === 'wallet' && (
          <div className="space-y-6 no-print">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Virtual Coin Wallet</div>
                <div className={`text-2xl font-extrabold mt-1 ${restaurant.wallet_balance < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {formatINR(restaurant.wallet_balance)}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">1 Coin = ₹1</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Monthly Auto-Debit Fee</div>
                <div className="text-2xl font-extrabold mt-1">{formatINR(restaurant.monthly_fee)}</div>
                <div className="text-[11px] text-slate-400 mt-1">Next billing: {restaurant.next_billing_date}</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Pending Bank Payouts</div>
                <div className="text-2xl font-extrabold mt-1 text-indigo-600">{formatINR(pendingPayoutSum)}</div>
                <div className="text-[11px] text-slate-400 mt-1">Mode: {restaurant.payout_mode.toUpperCase()}</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">Platform Commission</div>
                <div className="text-2xl font-extrabold mt-1 text-amber-600">{restaurant.commission_rate}%</div>
                <div className="text-[11px] text-slate-400 mt-1">Auto-deducted on UPI orders</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Daily Sales Ledger */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h3 className="font-bold text-sm mb-3">Daily Sales Ledger</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-2">Date</th>
                        <th className="py-2 pr-2">Orders</th>
                        <th className="py-2 pr-2 text-right">UPI</th>
                        <th className="py-2 pr-2 text-right">Counter</th>
                        <th className="py-2 pr-2 text-right">Comm.</th>
                        <th className="py-2 text-right">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(data.dailySales || []).length === 0 ? (
                        <tr><td colSpan="6" className="py-4 text-center text-slate-400">No sales yet</td></tr>
                      ) : (
                        data.dailySales.map((d) => (
                          <tr key={d.sale_date}>
                            <td className="py-2 pr-2 font-mono">{d.sale_date}</td>
                            <td className="py-2 pr-2 font-semibold">{d.order_count}</td>
                            <td className="py-2 pr-2 text-right">{formatINR(d.upi_sales)}</td>
                            <td className="py-2 pr-2 text-right">{formatINR(d.counter_sales)}</td>
                            <td className="py-2 pr-2 text-right text-rose-600">-{formatINR(d.commission_deducted)}</td>
                            <td className="py-2 text-right font-bold text-emerald-700">{formatINR(d.net_earnings)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Wallet & Auto-Debit History */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5">
                <h3 className="font-bold text-sm mb-3">Wallet, Auto-Debit &amp; Commission History</h3>
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {(data.transactions || []).map((tx) => (
                    <div key={tx.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-start justify-between gap-3">
                      <div className="text-xs">
                        <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-600">
                          {tx.type}
                        </span>
                        <p className="text-slate-700 mt-1">{tx.note}</p>
                        <p className="text-[10px] text-slate-400 mt-0.5">{tx.created_at}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`text-xs font-extrabold ${tx.amount > 0 ? 'text-emerald-600' : tx.amount < 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                          {tx.amount > 0 ? `+${formatINR(tx.amount)}` : tx.amount < 0 ? formatINR(tx.amount) : 'Bank'}
                        </div>
                        <div className="text-[10px] text-slate-400">Bal: {formatINR(tx.balance_after)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CUSTOMIZE CUSTOMER ORDERING WEB APP */}
        {tab === 'storefront' && (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 no-print">
            <form onSubmit={handleSaveStorefront} className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <Palette className="w-5 h-5 text-amber-500" />
                  Customize Your Customer Ordering Web App
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Changes reflect immediately on <span className="font-mono font-semibold">{restaurant.subdomain}</span> for all customers scanning your Table QRs.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Display Name</label>
                  <input
                    value={brandForm.name}
                    onChange={(e) => setBrandForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Cuisine Subtitle</label>
                  <input
                    value={brandForm.cuisine}
                    onChange={(e) => setBrandForm((f) => ({ ...f, cuisine: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Welcome Banner Tagline</label>
                <input
                  value={brandForm.tagline}
                  onChange={(e) => setBrandForm((f) => ({ ...f, tagline: e.target.value }))}
                  placeholder="Freshly prepared & served hot to your table"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Brand Theme Color</label>
                <div className="flex flex-wrap items-center gap-2">
                  {THEME_PRESETS.map((preset) => (
                    <button
                      type="button"
                      key={preset.hex}
                      onClick={() => setBrandForm((f) => ({ ...f, theme_color: preset.hex }))}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer ${
                        brandForm.theme_color === preset.hex ? 'border-slate-900 ring-2 ring-slate-900/20' : 'border-slate-200'
                      }`}
                    >
                      <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: preset.hex }} />
                      {preset.name}
                    </button>
                  ))}
                  <input
                    type="color"
                    value={brandForm.theme_color}
                    onChange={(e) => setBrandForm((f) => ({ ...f, theme_color: e.target.value }))}
                    className="w-9 h-9 rounded-lg border border-slate-300 cursor-pointer"
                    title="Pick custom color"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Restaurant Logo Photo</label>
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap">
                      Upload Logo
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                    <input
                      value={brandForm.logo_url?.startsWith('data:') ? '' : brandForm.logo_url}
                      onChange={(e) => setBrandForm((f) => ({ ...f, logo_url: e.target.value }))}
                      placeholder="or paste URL..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  {brandForm.logo_url && (
                    <button type="button" onClick={() => setBrandForm((f) => ({ ...f, logo_url: '' }))} className="text-[11px] text-rose-600 font-semibold cursor-pointer">
                      Remove Logo
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Storefront Cover Banner Photo</label>
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap">
                      Upload Cover
                      <input type="file" accept="image/*" onChange={handleBannerUpload} className="hidden" />
                    </label>
                    {brandForm.banner_url && (
                      <button type="button" onClick={() => setBrandForm((f) => ({ ...f, banner_url: '' }))} className="text-[11px] text-rose-600 font-semibold cursor-pointer">
                        Remove Cover
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Total Dining Tables</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={brandForm.table_count}
                    onChange={(e) => setBrandForm((f) => ({ ...f, table_count: Number(e.target.value) }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>

              {/* Restaurant's Own UPI ID & Payment QR Code */}
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4 space-y-3">
                <div className="text-xs font-bold text-emerald-900">
                  Your Restaurant UPI ID &amp; Payment QR (Customer Checkout)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-emerald-900 mb-1">Your UPI ID (GPay / PhonePe / Paytm)</label>
                    <input
                      value={brandForm.upi_id}
                      onChange={(e) => setBrandForm((f) => ({ ...f, upi_id: e.target.value }))}
                      placeholder="e.g. yourrestaurant@ybl"
                      className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-emerald-900 mb-1">Upload Your UPI QR Image</label>
                    <label className="flex items-center justify-center gap-2 w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">
                      Choose QR Photo from Gallery
                      <input type="file" accept="image/*" onChange={handleUpiQrUpload} className="hidden" />
                    </label>
                  </div>
                </div>
                {brandForm.upi_qr_url && (
                  <div className="flex items-center gap-3 pt-1">
                    <img src={brandForm.upi_qr_url} alt="UPI QR" className="w-20 h-20 rounded-xl object-contain bg-white border border-emerald-200 p-1" />
                    <button
                      type="button"
                      onClick={() => setBrandForm((f) => ({ ...f, upi_qr_url: '' }))}
                      className="text-xs text-rose-600 font-semibold cursor-pointer"
                    >
                      Remove QR Image
                    </button>
                  </div>
                )}
              </div>

              {/* Anti-Fake-Order Protection (GPS Geofencing + Dine-In PIN) */}
              <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200 p-4 space-y-3">
                <div className="text-xs font-bold text-indigo-950">
                  Anti-Fake Order Protection (Stop Home / Fake QR Orders)
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-indigo-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={brandForm.geo_enabled}
                    onChange={(e) => setBrandForm((f) => ({ ...f, geo_enabled: e.target.checked }))}
                  />
                  Enable GPS Location Check (Customers must be physically inside restaurant)
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <button
                    type="button"
                    onClick={handleCaptureGps}
                    className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Set Restaurant GPS Now
                  </button>
                  <div>
                    <label className="block text-[10px] font-semibold text-indigo-900 mb-1">Allowed Radius</label>
                    <select
                      value={brandForm.geo_radius_m}
                      onChange={(e) => setBrandForm((f) => ({ ...f, geo_radius_m: Number(e.target.value) }))}
                      className="w-full px-2.5 py-2 rounded-xl border border-indigo-300 bg-white text-xs"
                    >
                      <option value={50}>50 meters (Strict)</option>
                      <option value={100}>100 meters</option>
                      <option value={150}>150 meters (Recommended)</option>
                      <option value={300}>300 meters</option>
                    </select>
                  </div>
                  <div className="text-[11px] font-mono text-indigo-800 bg-white px-2.5 py-2 rounded-xl border border-indigo-200 truncate">
                    {brandForm.geo_lat && brandForm.geo_lng
                      ? `${brandForm.geo_lat}, ${brandForm.geo_lng}`
                      : 'GPS not set yet'}
                  </div>
                </div>

                <div className="pt-2 border-t border-indigo-200/70 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-indigo-900 mb-1">
                      Daily 4-Digit Dine-In Table PIN (Optional)
                    </label>
                    <input
                      value={brandForm.order_pin}
                      onChange={(e) => setBrandForm((f) => ({ ...f, order_pin: e.target.value.replace(/[^0-9]/g, '').slice(0, 6) }))}
                      placeholder="Leave empty to disable PIN"
                      className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white text-sm font-mono tracking-widest"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setBrandForm((f) => ({ ...f, order_pin: String(Math.floor(1000 + Math.random() * 9000)) }))
                    }
                    className="px-3 py-2 rounded-xl bg-white border border-indigo-300 hover:bg-indigo-100 text-indigo-900 text-xs font-bold cursor-pointer"
                  >
                    Generate New 4-Digit PIN
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isReadOnly || busy}
                className="px-6 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold cursor-pointer disabled:opacity-40"
              >
                Save &amp; Publish to Web App
              </button>
            </form>

            {/* Live Mobile Preview */}
            <div className="lg:col-span-2 flex justify-center">
              <div className="w-full max-w-[320px] rounded-[2rem] border-8 border-slate-900 bg-slate-50 shadow-2xl overflow-hidden">
                <div
                  className="p-5 text-white relative bg-cover bg-center"
                  style={{
                    backgroundColor: brandForm.theme_color,
                    backgroundImage: brandForm.banner_url
                      ? `linear-gradient(rgba(15,23,42,0.62), rgba(15,23,42,0.78)), url(${brandForm.banner_url})`
                      : undefined
                  }}
                >
                  <div className="flex items-center justify-between text-[10px] opacity-90 mb-2">
                    <span className="font-mono">{restaurant.subdomain}</span>
                    <span className="px-2 py-0.5 rounded-full bg-black/25 font-bold">Table #4</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    {brandForm.logo_url && (
                      <img src={brandForm.logo_url} alt="logo" className="w-10 h-10 rounded-xl object-cover bg-white/20" />
                    )}
                    <div>
                      <div className="font-extrabold text-lg leading-tight">{brandForm.name || restaurant.name}</div>
                      <div className="text-xs opacity-90">{brandForm.cuisine}</div>
                    </div>
                  </div>
                  {brandForm.tagline && (
                    <p className="text-[11px] mt-3 bg-black/15 rounded-lg px-2.5 py-1.5">{brandForm.tagline}</p>
                  )}
                </div>
                <div className="p-4 space-y-2.5">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Live Mobile Preview</div>
                  {(data.menu || []).slice(0, 3).map((m) => (
                    <div key={m.id} className="bg-white p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-bold text-slate-900">{m.name}</div>
                        <div className="text-[11px] text-slate-500">{formatINR(m.price)}</div>
                      </div>
                      <span
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-white"
                        style={{ backgroundColor: brandForm.theme_color }}
                      >
                        + Add
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: TABLE QRs */}
        {tab === 'qrs' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between no-print">
              <div>
                <h2 className="text-lg font-bold">Table QR Codes</h2>
                <p className="text-xs text-slate-500">Print and place on each dining table for instant mobile ordering.</p>
              </div>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Print All QRs
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {(data.qrCodes || []).map((qr) => (
                <div key={qr.tableNumber} className="bg-white rounded-2xl border border-slate-200 p-4 text-center flex flex-col items-center">
                  <div className="text-xs font-bold text-amber-600 uppercase">{restaurant.name}</div>
                  <div className="text-lg font-extrabold">Table #{qr.tableNumber}</div>
                  <img src={qr.qrDataUrl} alt={`Table ${qr.tableNumber}`} className="w-40 h-40 my-3 rounded-xl border border-slate-100" />
                  <button
                    onClick={() => navigate(`/r/${restaurant.slug}?table=${qr.tableNumber}`)}
                    className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer no-print"
                  >
                    Open Table #{qr.tableNumber} Menu
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* ADD / EDIT DISH MODAL */}
      {menuModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <form onSubmit={handleSaveDish} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">{menuModal.mode === 'add' ? 'Add New Dish' : 'Edit Dish'}</h3>
              <button type="button" onClick={() => setMenuModal(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Dish Name *</label>
              <input
                required
                value={dishForm.name}
                onChange={(e) => setDishForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <input
                  value={dishForm.category}
                  onChange={(e) => setDishForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Price (₹) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={dishForm.price}
                  onChange={(e) => setDishForm((f) => ({ ...f, price: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
              <textarea
                rows="2"
                value={dishForm.description}
                onChange={(e) => setDishForm((f) => ({ ...f, description: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Dish Photo (Upload from Phone or Paste URL)</label>
              <div className="flex items-center gap-2">
                <label className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap">
                  Upload Photo
                  <input type="file" accept="image/*" onChange={handleDishPhotoUpload} className="hidden" />
                </label>
                <input
                  value={dishForm.image_url?.startsWith('data:') ? '' : dishForm.image_url}
                  onChange={(e) => setDishForm((f) => ({ ...f, image_url: e.target.value }))}
                  placeholder="or paste image URL..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              {dishForm.image_url && (
                <div className="flex items-center gap-3 pt-1">
                  <img src={dishForm.image_url} alt="Preview" className="w-16 h-16 rounded-xl object-cover border border-slate-200" />
                  <button
                    type="button"
                    onClick={() => setDishForm((f) => ({ ...f, image_url: '' }))}
                    className="text-xs text-rose-600 font-semibold cursor-pointer"
                  >
                    Remove Photo
                  </button>
                </div>
              )}
            </div>
            <div className="flex items-center gap-4 text-xs font-semibold">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dishForm.is_veg}
                  onChange={(e) => setDishForm((f) => ({ ...f, is_veg: e.target.checked }))}
                />
                Vegetarian
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dishForm.in_stock}
                  onChange={(e) => setDishForm((f) => ({ ...f, in_stock: e.target.checked }))}
                />
                In Stock
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMenuModal(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer">
                Save Dish
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

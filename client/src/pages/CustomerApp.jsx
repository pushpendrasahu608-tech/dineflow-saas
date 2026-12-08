import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Lock,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Smartphone,
  Store,
  X,
  ArrowLeft,
  Sparkles
} from 'lucide-react';
import { navigate } from '../App.jsx';
import { apiRequest, formatINR } from '../lib/api.js';

export default function CustomerApp({ slug, table = '1' }) {
  const [restaurant, setRestaurant] = useState(null);
  const [platformUpi, setPlatformUpi] = useState({ upi_id: 'dineflow.admin@okaxis', upi_name: 'DineFlow SaaS' });
  const [menu, setMenu] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [vegOnly, setVegOnly] = useState(false);

  // Smart Cart
  const [cart, setCart] = useState({}); // { [itemId]: qty }
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('upi'); // upi | counter
  const [upiVpa, setUpiVpa] = useState('');
  const [orderPin, setOrderPin] = useState('');
  const [geoCoords, setGeoCoords] = useState(null);
  const [geoStatus, setGeoStatus] = useState(''); // '' | 'checking' | 'ok' | 'error'
  const [dynamicUpiQr, setDynamicUpiQr] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState('');

  // Live Order Tracker
  const [placedOrder, setPlacedOrder] = useState(null);
  const [settlementInfo, setSettlementInfo] = useState(null);

  const loadMenu = useCallback(async () => {
    try {
      const res = await apiRequest(`/api/customer/${slug}`);
      setRestaurant(res.restaurant);
      if (res.platformUpi) setPlatformUpi(res.platformUpi);
      setMenu(res.menu || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadMenu();
    const es = new EventSource(`/api/events/restaurant/${slug}`);
    es.addEventListener('menu_updated', loadMenu);
    es.addEventListener('restaurant_updated', loadMenu);
    es.addEventListener('wallet_updated', loadMenu);
    return () => es.close();
  }, [slug, loadMenu]);

  // Real-time order status listener after placing an order
  useEffect(() => {
    if (!placedOrder?.order_code) return;
    const es = new EventSource(`/api/events/order/${placedOrder.order_code}`);
    es.addEventListener('order_updated', (e) => {
      try {
        const parsed = JSON.parse(e.data);
        if (parsed.order) setPlacedOrder(parsed.order);
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [placedOrder?.order_code]);

  const categories = useMemo(() => {
    const set = new Set(menu.map((m) => m.category));
    return ['All', ...Array.from(set)];
  }, [menu]);

  const filteredMenu = useMemo(() => {
    return menu.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (vegOnly && !item.is_veg) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!item.name.toLowerCase().includes(q) && !(item.description || '').toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [menu, selectedCategory, vegOnly, search]);

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([id, qty]) => {
        const item = menu.find((m) => m.id === Number(id));
        return item ? { ...item, qty } : null;
      })
      .filter(Boolean);
  }, [cart, menu]);

  const cartCount = cartItems.reduce((sum, i) => sum + i.qty, 0);
  const cartTotal = cartItems.reduce((sum, i) => sum + i.price * i.qty, 0);

  // Auto-generate scannable UPI QR whenever checkout opens with UPI selected
  useEffect(() => {
    if (!checkoutOpen || paymentMethod !== 'upi' || !restaurant) return;
    if (restaurant.upi_qr_url) {
      setDynamicUpiQr(restaurant.upi_qr_url);
      return;
    }
    const pa = restaurant.upi_id || platformUpi.upi_id;
    const pn = restaurant.upi_id ? restaurant.name : platformUpi.upi_name;
    if (!pa) return;
    fetch(`/api/customer/upi-qr?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&am=${cartTotal}`)
      .then((r) => r.json())
      .then((d) => { if (d.qrDataUrl) setDynamicUpiQr(d.qrDataUrl); })
      .catch(() => {});
  }, [checkoutOpen, paymentMethod, restaurant, platformUpi, cartTotal]);

  // Auto-request customer GPS when checkout opens if restaurant enabled GPS Geofencing
  const requestCustomerLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGeoStatus('error');
      return;
    }
    setGeoStatus('checking');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeoStatus('ok');
      },
      () => setGeoStatus('error'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, []);

  useEffect(() => {
    if (checkoutOpen && restaurant?.geo_enabled && !geoCoords) {
      requestCustomerLocation();
    }
  }, [checkoutOpen, restaurant?.geo_enabled, geoCoords, requestCustomerLocation]);

  const updateQty = (itemId, delta) => {
    setCart((prev) => {
      const next = (prev[itemId] || 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  };

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    setCheckoutErr('');
    setSubmitting(true);
    try {
      const res = await apiRequest(`/api/customer/${slug}/orders`, {
        method: 'POST',
        body: JSON.stringify({
          table_number: table,
          customer_name: customerName,
          customer_whatsapp: customerWhatsapp,
          payment_method: paymentMethod,
          upi_vpa: upiVpa,
          order_pin: orderPin,
          customer_lat: geoCoords?.lat ?? null,
          customer_lng: geoCoords?.lng ?? null,
          items: cartItems.map((i) => ({ id: i.id, qty: i.qty }))
        })
      });
      setPlacedOrder(res.order);
      setSettlementInfo(res.settlement);
      setCart({});
      setCheckoutOpen(false);
    } catch (err) {
      setCheckoutErr(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-slate-500">Opening menu...</div>;
  }

  if (error || !restaurant) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center">
        <h2 className="text-xl font-bold text-slate-900">Menu Unavailable</h2>
        <p className="text-sm text-slate-500 mt-1">{error || 'Restaurant not found'}</p>
        <button onClick={() => navigate('/')} className="mt-4 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm cursor-pointer">
          Back to Directory
        </button>
      </div>
    );
  }

  const accent = restaurant.theme_color || '#f59e0b';
  const commissionPreview = Math.round(((cartTotal * restaurant.commission_rate) / 100) * 100) / 100;

  // LIVE ORDER TRACKER VIEW
  if (placedOrder) {
    const steps = [
      { key: 'new', label: 'Order Placed', desc: 'Sent to kitchen KOT board' },
      { key: 'preparing', label: 'Preparing', desc: 'Chef is cooking your order' },
      { key: 'ready', label: 'Ready to Serve', desc: `Heading to Table #${placedOrder.table_number}` },
      { key: 'completed', label: 'Served & Completed', desc: 'Enjoy your meal!' }
    ];
    const currentIdx = steps.findIndex((s) => s.key === placedOrder.status);

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center px-4 py-8">
        <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden">
          <div className="p-6 text-white text-center" style={{ backgroundColor: accent }}>
            <CheckCircle2 className="w-12 h-12 mx-auto mb-2" />
            <h2 className="text-xl font-extrabold">Order Confirmed!</h2>
            <p className="text-xs opacity-90 mt-1">
              {restaurant.name} • Table #{placedOrder.table_number}
            </p>
            <div className="mt-3 inline-block px-3 py-1 rounded-full bg-black/25 font-mono text-xs font-bold">
              {placedOrder.order_code}
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Live Progress */}
            <div className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Live Kitchen Status</div>
              {steps.map((s, idx) => {
                const done = idx <= currentIdx;
                return (
                  <div key={s.key} className="flex items-start gap-3">
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                        done ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {done ? '✓' : idx + 1}
                    </div>
                    <div>
                      <div className={`text-sm font-bold ${done ? 'text-slate-900' : 'text-slate-400'}`}>{s.label}</div>
                      <div className="text-xs text-slate-500">{s.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Receipt */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
              <div className="font-bold text-slate-800 mb-1">Order Summary</div>
              {placedOrder.items.map((it, idx) => (
                <div key={idx} className="flex justify-between text-slate-600">
                  <span>{it.qty}× {it.name}</span>
                  <span className="font-semibold text-slate-900">{formatINR(it.price * it.qty)}</span>
                </div>
              ))}
              <div className="border-t border-slate-200 pt-2 flex justify-between font-extrabold text-sm text-slate-900">
                <span>Total</span>
                <span>{formatINR(placedOrder.subtotal)}</span>
              </div>
              <div className="text-[11px] text-slate-500 pt-1">
                {placedOrder.payment_method === 'upi' ? (
                  placedOrder.payment_status === 'paid' ? (
                    <span className="text-emerald-700 font-bold">
                      ✓ UPI Payment Verified &amp; Success ({placedOrder.upi_ref})
                    </span>
                  ) : placedOrder.payment_status === 'failed' ? (
                    <span className="text-rose-600 font-bold">
                      ✕ UPI Payment Marked Failed — please check with counter
                    </span>
                  ) : (
                    <span className="text-amber-700 font-bold">
                      ⏳ UPI Payment Pending Verification ({placedOrder.upi_ref || 'Awaiting confirmation'})
                    </span>
                  )
                ) : (
                  <span className="text-amber-700 font-semibold">
                    Pay at Counter ({formatINR(placedOrder.subtotal)} due)
                  </span>
                )}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => setPlacedOrder(null)}
                className="flex-1 py-3 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                Order More Items
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-28">
      {/* Branded Mobile Header */}
      <header
        className="text-white shadow-md bg-cover bg-center"
        style={{
          backgroundColor: accent,
          backgroundImage: restaurant.banner_url
            ? `linear-gradient(rgba(15,23,42,0.58), rgba(15,23,42,0.78)), url(${restaurant.banner_url})`
            : undefined
        }}
      >
        <div className="max-w-2xl mx-auto px-4 pt-4 pb-5">
          <div className="flex items-center justify-between text-xs mb-3">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/20 font-semibold">
              Dine-In Digital Menu
            </span>
            <span className="px-3 py-1 rounded-full bg-black/25 font-bold">
              Table #{table}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {restaurant.logo_url ? (
              <img src={restaurant.logo_url} alt={restaurant.name} className="w-12 h-12 rounded-2xl object-cover bg-white/20" />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-black/20 flex items-center justify-center">
                <ChefHat className="w-6 h-6 text-white" />
              </div>
            )}
            <div>
              <h1 className="text-2xl font-extrabold leading-tight">{restaurant.name}</h1>
              <p className="text-xs opacity-90">{restaurant.cuisine} • <span className="font-mono">{restaurant.subdomain}</span></p>
            </div>
          </div>

          {restaurant.tagline && (
            <div className="mt-3 text-xs bg-black/15 rounded-xl px-3 py-2 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{restaurant.tagline}</span>
            </div>
          )}
        </div>
      </header>

      {/* Read-Only Notice */}
      {restaurant.readOnly && (
        <div className="max-w-2xl mx-auto px-4 mt-4">
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 flex items-start gap-3 text-rose-800">
            <Lock className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            <div className="text-xs leading-relaxed">
              <strong className="block text-sm">Menu is Currently Read-Only</strong>
              This restaurant&apos;s ordering portal is temporarily paused due to a negative subscription wallet balance. You can browse dishes below, and ordering will resume automatically once topped up.
            </div>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="max-w-2xl mx-auto px-4 pt-4 space-y-3 sticky top-0 z-20 bg-slate-50/95 backdrop-blur-xs pb-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>
          <button
            onClick={() => setVegOnly((v) => !v)}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
              vegOnly ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            ● Veg Only
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Menu List */}
      <main className="max-w-2xl mx-auto px-4 space-y-3 mt-1">
        {filteredMenu.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-400">
            No dishes match your filter.
          </div>
        ) : (
          filteredMenu.map((item) => {
            const qty = cart[item.id] || 0;
            const outOfStock = !item.in_stock;
            return (
              <div
                key={item.id}
                className={`bg-white rounded-2xl border p-4 flex items-center justify-between gap-4 transition ${
                  outOfStock ? 'border-slate-200 opacity-60' : 'border-slate-200 shadow-2xs'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {item.image_url && (
                    <img
                      src={item.image_url}
                      alt={item.name}
                      className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-3 h-3 rounded-xs border flex items-center justify-center shrink-0 ${
                          item.is_veg ? 'border-emerald-600' : 'border-rose-600'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${item.is_veg ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">{item.category}</span>
                      {outOfStock && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[10px] font-bold">
                          OUT OF STOCK
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-base text-slate-900 mt-0.5">{item.name}</h3>
                    {item.description && <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{item.description}</p>}
                    <div className="font-extrabold text-sm text-slate-900 mt-2">{formatINR(item.price)}</div>
                  </div>
                </div>

                <div className="shrink-0">
                  {outOfStock || restaurant.readOnly ? (
                    <button
                      disabled
                      className="px-3.5 py-2 rounded-xl bg-slate-100 text-slate-400 text-xs font-bold cursor-not-allowed"
                    >
                      {outOfStock ? 'Unavailable' : 'Read-Only'}
                    </button>
                  ) : qty === 0 ? (
                    <button
                      onClick={() => updateQty(item.id, 1)}
                      className="px-4 py-2 rounded-xl text-white text-xs font-bold shadow-xs cursor-pointer hover:brightness-105 transition"
                      style={{ backgroundColor: accent }}
                    >
                      + Add
                    </button>
                  ) : (
                    <div
                      className="inline-flex items-center rounded-xl text-white font-bold text-xs overflow-hidden shadow-xs"
                      style={{ backgroundColor: accent }}
                    >
                      <button onClick={() => updateQty(item.id, -1)} className="px-2.5 py-2 hover:bg-black/15 cursor-pointer">
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2.5">{qty}</span>
                      <button onClick={() => updateQty(item.id, 1)} className="px-2.5 py-2 hover:bg-black/15 cursor-pointer">
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </main>

      {/* Floating Bottom Cart Bar */}
      {cartCount > 0 && !restaurant.readOnly && (
        <div className="fixed bottom-4 inset-x-0 px-4 z-30">
          <div className="max-w-2xl mx-auto">
            <button
              onClick={() => setCheckoutOpen(true)}
              className="w-full py-3.5 px-5 rounded-2xl text-white shadow-xl flex items-center justify-between cursor-pointer hover:brightness-105 transition"
              style={{ backgroundColor: accent }}
            >
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="w-5 h-5" />
                <div className="text-left">
                  <div className="text-xs font-bold">{cartCount} item{cartCount > 1 ? 's' : ''} in cart</div>
                  <div className="text-[11px] opacity-90">Table #{table}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 font-extrabold text-base">
                <span>{formatINR(cartTotal)}</span>
                <span className="text-xs bg-black/20 px-2.5 py-1 rounded-lg">Checkout →</span>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* SMART CART & CHECKOUT MODAL */}
      {checkoutOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handlePlaceOrder}
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 max-h-[92vh] overflow-y-auto space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-lg">Checkout • Table #{table}</h3>
                <p className="text-xs text-slate-500">{restaurant.name}</p>
              </div>
              <button type="button" onClick={() => setCheckoutOpen(false)} className="p-2 rounded-full bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Cart Items */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2">
              {cartItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">{item.qty}× {item.name}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{formatINR(item.price * item.qty)}</span>
                    <button type="button" onClick={() => updateQty(item.id, -1)} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => updateQty(item.id, 1)} className="text-slate-400 hover:text-emerald-600 cursor-pointer">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              <div className="border-t border-slate-200 pt-2 flex justify-between font-extrabold text-sm">
                <span>Grand Total</span>
                <span>{formatINR(cartTotal)}</span>
              </div>
            </div>

            {/* Customer Details */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Your Name *</label>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Rohan Sharma"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp Number *</label>
                <input
                  required
                  type="tel"
                  value={customerWhatsapp}
                  onChange={(e) => setCustomerWhatsapp(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              {restaurant.pin_required && (
                <div>
                  <label className="block text-xs font-semibold text-indigo-800 mb-1">
                    Dine-In Table PIN * (Ask staff / check table stand)
                  </label>
                  <input
                    required
                    value={orderPin}
                    onChange={(e) => setOrderPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                    placeholder="Enter 4-digit PIN"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-indigo-300 bg-indigo-50/40 text-sm font-mono tracking-widest"
                  />
                </div>
              )}

              {restaurant.geo_enabled && (
                <div className="rounded-xl p-2.5 text-xs flex items-center justify-between gap-2 bg-slate-100 border border-slate-200">
                  <span>
                    {geoStatus === 'ok'
                      ? '✓ Location verified (Dine-in check active)'
                      : geoStatus === 'checking'
                      ? 'Checking your location...'
                      : '⚠ Location needed to confirm you are inside restaurant'}
                  </span>
                  {geoStatus !== 'ok' && (
                    <button
                      type="button"
                      onClick={requestCustomerLocation}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Allow GPS
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Payment Options */}
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700">Choose Payment Method</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('upi')}
                  className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer ${
                    paymentMethod === 'upi' ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <Smartphone className="w-5 h-5 text-emerald-600 mb-1" />
                  <div className="font-bold text-xs text-slate-900">Pay via UPI</div>
                  <div className="text-[10px] text-slate-500">GPay • PhonePe • Paytm</div>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('counter')}
                  className={`p-3 rounded-2xl border-2 text-left transition cursor-pointer ${
                    paymentMethod === 'counter' ? 'border-amber-500 bg-amber-50' : 'border-slate-200 bg-white'
                  }`}
                >
                  <Store className="w-5 h-5 text-amber-600 mb-1" />
                  <div className="font-bold text-xs text-slate-900">Pay in Cash</div>
                  <div className="text-[10px] text-slate-500">I will pay in Cash at counter</div>
                </button>
              </div>

              {paymentMethod === 'upi' && (() => {
                const activeUpiId = restaurant.upi_id || platformUpi.upi_id;
                const safePa = String(activeUpiId || '').replace(/[^a-zA-Z0-9._@-]/g, '');
                const params = `pa=${safePa}&am=${cartTotal.toFixed(2)}&cu=INR`;
                const qrSrc = restaurant.upi_qr_url || dynamicUpiQr;
                return (
                <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-emerald-900">
                      {restaurant.upi_id ? `Pay To ${restaurant.name}:` : 'Pay To UPI ID:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeUpiId);
                        setCopiedUpi(true);
                        setTimeout(() => setCopiedUpi(false), 2000);
                      }}
                      className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      {copiedUpi ? '✓ Copied!' : 'Copy UPI ID'}
                    </button>
                  </div>
                  <div className="font-mono font-bold text-xs text-emerald-900 bg-white px-3 py-2 rounded-lg border border-emerald-200 text-center select-all">
                    {activeUpiId}
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-emerald-900">Pay Directly via UPI App (Business UPI):</div>
                    <div className="grid grid-cols-3 gap-2">
                      <a
                        href={`tez://upi/pay?${params}`}
                        className="py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-center text-xs font-bold text-slate-800"
                      >
                        Google Pay
                      </a>
                      <a
                        href={`phonepe://pay?${params}`}
                        className="py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-center text-xs font-bold text-white"
                      >
                        PhonePe
                      </a>
                      <a
                        href={`paytmmp://pay?${params}`}
                        className="py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-center text-xs font-bold text-white"
                      >
                        Paytm
                      </a>
                    </div>
                    <a
                      href={`upi://pay?${params}`}
                      className="block w-full text-center py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      Open Any UPI App ({formatINR(cartTotal)})
                    </a>
                  </div>
                  {qrSrc && (
                    <div className="flex flex-col items-center bg-white rounded-xl p-3 border border-emerald-200 space-y-2">
                      <img src={qrSrc} alt="UPI Payment QR" className="w-44 h-44 object-contain" />
                      <span className="text-[11px] font-semibold text-slate-700">
                        Or Scan QR to pay {formatINR(cartTotal)}
                      </span>
                      <a
                        href={qrSrc}
                        download={`${restaurant.slug}-upi-qr.png`}
                        className="w-full text-center py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold"
                      >
                        Download QR (Gallery Scan)
                      </a>
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-semibold text-emerald-900 mb-1">
                      Enter 12-Digit UPI UTR / Ref No. (After Paying)
                    </label>
                    <input
                      value={upiVpa}
                      onChange={(e) => setUpiVpa(e.target.value)}
                      placeholder="e.g. 434129876512"
                      className="w-full px-3 py-2 rounded-lg border border-emerald-300 bg-white text-xs font-mono"
                    />
                  </div>
                </div>
                );
              })()}
            </div>

            {checkoutErr && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {checkoutErr}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 rounded-2xl text-white font-extrabold text-sm shadow-lg cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: accent }}
            >
              {submitting
                ? 'Processing...'
                : paymentMethod === 'upi'
                ? `Place UPI Order (${formatINR(cartTotal)} — Pending Verification)`
                : `Confirm Order — Pay ${formatINR(cartTotal)} in Cash`}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

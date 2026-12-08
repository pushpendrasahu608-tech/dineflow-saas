import React, { useEffect, useState, useCallback } from 'react';
import {
  Building2,
  Coins,
  IndianRupee,
  Percent,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Upload,
  Lock,
  CheckCircle2,
  ExternalLink,
  ChefHat,
  Smartphone,
  Wallet,
  CreditCard,
  Printer,
  Copy,
  Check,
  X,
  Zap,
  ArrowLeft
} from 'lucide-react';
import { navigate } from '../App.jsx';
import { apiRequest, formatINR, parseUploadedMenuFile } from '../lib/api.js';

const SAMPLE_MENU = [
  { name: 'Paneer Lababdar', category: 'Main Course', price: 310, is_veg: true, description: 'Creamy spiced tomato & cashew gravy' },
  { name: 'Chicken Tikka Biryani', category: 'Rice & Biryani', price: 360, is_veg: false, description: 'Chargrilled chicken layered with fragrant basmati' },
  { name: 'Butter Garlic Naan', category: 'Breads', price: 70, is_veg: true, description: 'Soft tandoori flatbread brushed with garlic butter' },
  { name: 'Fresh Lime Soda', category: 'Beverages', price: 90, is_veg: true, description: 'Sweet & salted chilled sparkling lime cooler' }
];

export default function AdminDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('restaurants'); // restaurants | onboarding | ledger
  const [toast, setToast] = useState(null);

  // Coin modal state
  const [coinModal, setCoinModal] = useState(null); // { restaurant, action }
  const [coinAmount, setCoinAmount] = useState('1000');
  const [coinNote, setCoinNote] = useState('');
  const [busy, setBusy] = useState(false);

  // QR Modal state
  const [qrModal, setQrModal] = useState(null); // { restaurant, qrCodes }
  const [copiedUrl, setCopiedUrl] = useState('');

  // Platform UPI settings
  const [upiSettings, setUpiSettings] = useState({
    admin_upi_id: 'dineflow.admin@okaxis',
    admin_upi_name: 'DineFlow SaaS Platform'
  });

  // Onboarding form state
  const [form, setForm] = useState({
    name: '',
    owner_name: '',
    owner_phone: '',
    cuisine: 'North Indian & Chinese',
    slug: '',
    commission_rate: '0',
    monthly_fee: '399',
    initial_coins: '399',
    payout_mode: 'wallet',
    bank_account: '',
    upi_id: '',
    table_count: '6'
  });
  const [uploadedMenu, setUploadedMenu] = useState([]);
  const [menuFileName, setMenuFileName] = useState('');

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4500);
  };

  const fetchOverview = useCallback(async () => {
    try {
      const res = await apiRequest('/api/admin/overview');
      setData(res);
      if (res.platformSettings) {
        setUpiSettings({
          admin_upi_id: res.platformSettings.admin_upi_id || 'dineflow.admin@okaxis',
          admin_upi_name: res.platformSettings.admin_upi_name || 'DineFlow SaaS Platform'
        });
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSavePlatformUpi = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(upiSettings)
      });
      showToast(`Master Admin UPI ID saved: ${upiSettings.admin_upi_id}`);
      fetchOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    fetchOverview();
    const es = new EventSource('/api/events/admin');
    es.addEventListener('new_order', fetchOverview);
    es.addEventListener('wallet_updated', fetchOverview);
    es.addEventListener('restaurant_created', fetchOverview);
    es.addEventListener('restaurant_updated', fetchOverview);
    return () => es.close();
  }, [fetchOverview]);

  const handleCoinSubmit = async (e) => {
    e.preventDefault();
    if (!coinModal) return;
    setBusy(true);
    try {
      const res = await apiRequest(`/api/admin/restaurants/${coinModal.restaurant.id}/wallet`, {
        method: 'POST',
        body: JSON.stringify({
          action: coinModal.action,
          amount: Number(coinAmount),
          note: coinNote
        })
      });
      let msg = `${coinModal.action === 'credit' ? 'Credited' : 'Debited'} ${formatINR(coinAmount)} (${coinAmount} coins) for ${coinModal.restaurant.name}.`;
      if (res.reactivated) msg += ' Account reactivated from Read-Only!';
      if (res.switchedToReadOnly) msg += ' Balance negative -> Switched to Read-Only!';
      showToast(msg);
      setCoinModal(null);
      setCoinNote('');
      fetchOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (restaurant) => {
    const nextStatus = restaurant.status === 'read_only' ? 'active' : 'read_only';
    setBusy(true);
    try {
      await apiRequest(`/api/admin/restaurants/${restaurant.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      showToast(
        nextStatus === 'read_only'
          ? `${restaurant.name} paused (Read-Only). Online orders & vendor edits are now stopped.`
          : `${restaurant.name} activated! Ordering & vendor portal resumed.`,
        nextStatus === 'read_only' ? 'warning' : 'success'
      );
      fetchOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSingleAutoDebit = async (restaurant) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/admin/restaurants/${restaurant.id}/auto-debit`, {
        method: 'POST'
      });
      showToast(
        res.switchedToReadOnly
          ? `Auto-debited ${formatINR(res.debited)} from ${restaurant.name}. Balance fell below ₹0 -> Read-Only Mode enabled!`
          : `Auto-debited ${formatINR(res.debited)} monthly subscription from ${restaurant.name}.`,
        res.switchedToReadOnly ? 'warning' : 'success'
      );
      fetchOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoDebitAll = async () => {
    setBusy(true);
    try {
      const res = await apiRequest('/api/admin/auto-debit-all', { method: 'POST' });
      showToast(
        `Processed monthly auto-debit for ${res.processed} restaurants. ${res.switchedToReadOnly} in Read-Only mode.`,
        res.switchedToReadOnly > 0 ? 'warning' : 'success'
      );
      fetchOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSettlePayout = async (payout) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/admin/payouts/${payout.id}/settle`, { method: 'POST', body: JSON.stringify({}) });
      showToast(`Settled ${formatINR(payout.amount)} to ${payout.restaurant_name} (UTR: ${res.utr_number})`);
      fetchOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openQrModal = async (restaurant) => {
    try {
      const res = await apiRequest(`/api/admin/restaurants/${restaurant.id}/qrs`);
      setQrModal(res);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleMenuFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMenuFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const items = parseUploadedMenuFile(String(reader.result || ''), file.name);
        setUploadedMenu(items);
        showToast(`Parsed ${items.length} menu items from ${file.name}`);
      } catch (err) {
        showToast(`Failed to parse menu file: ${err.message}`, 'error');
      }
    };
    reader.readAsText(file);
  };

  const downloadSampleCsv = () => {
    const csv = [
      'name,category,price,is_veg,description',
      'Paneer Butter Masala,Main Course,320,true,Rich creamy tomato gravy',
      'Chicken Dum Biryani,Rice & Biryani,360,false,Slow-cooked saffron basmati rice',
      'Garlic Naan,Breads,75,true,Tandoori flatbread with roasted garlic',
      'Cold Coffee,Beverages,140,true,Chilled espresso blended with cream'
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-menu.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateRestaurant = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/api/admin/restaurants', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          commission_rate: Number(form.commission_rate),
          monthly_fee: Number(form.monthly_fee),
          initial_coins: Number(form.initial_coins),
          table_count: Number(form.table_count),
          menu_items: uploadedMenu
        })
      });
      showToast(`Provisioned ${res.restaurant.name} at ${res.restaurant.subdomain} with ${res.qrCodes.length} Table QRs!`);
      setForm({
        name: '',
        owner_name: '',
        owner_phone: '',
        cuisine: 'North Indian & Chinese',
        slug: '',
        commission_rate: '10',
        monthly_fee: '999',
        initial_coins: '2000',
        payout_mode: 'wallet',
        bank_account: '',
        upi_id: '',
        table_count: '6'
      });
      setUploadedMenu([]);
      setMenuFileName('');
      setTab('restaurants');
      setQrModal(res);
      fetchOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyText = (text) => {
    navigator.clipboard?.writeText(text);
    setCopiedUrl(text);
    setTimeout(() => setCopiedUrl(''), 2000);
  };

  const kpis = data?.kpis;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-30 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/')}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/15 transition cursor-pointer"
              title="Back to Home"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-amber-400" />
              <div>
                <h1 className="font-bold text-base leading-none">Master Admin Panel</h1>
                <p className="text-[11px] text-slate-400 mt-0.5">Superadmin Control • Virtual Coin Wallet & Commission Engine</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleAutoDebitAll}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <Zap className="w-3.5 h-3.5" />
              Run Monthly Auto-Debit (All)
            </button>
            <button
              onClick={() => setTab('onboarding')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Restaurant
            </button>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md no-print">
          <div
            className={`px-4 py-3 rounded-xl shadow-xl border text-sm font-medium flex items-center gap-2.5 ${
              toast.type === 'error'
                ? 'bg-rose-600 text-white border-rose-500'
                : toast.type === 'warning'
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-slate-900 text-white border-slate-700'
            }`}
          >
            <span>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
        {/* KPI Strip */}
        {kpis && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 no-print">
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Registered Restaurants</span>
                <Building2 className="w-4 h-4 text-slate-400" />
              </div>
              <div className="text-2xl font-extrabold mt-2">{kpis.totalRestaurants}</div>
              <div className="text-xs mt-1.5 flex items-center gap-2">
                <span className="text-emerald-600 font-semibold">{kpis.activeSubscriptions} Active</span>
                <span className="text-slate-300">•</span>
                <span className="text-rose-600 font-semibold">{kpis.readOnlyCount} Read-Only</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Total Restaurant Sales</span>
                <TrendingUp className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-extrabold mt-2">{formatINR(kpis.globalRevenue)}</div>
              <div className="text-xs text-slate-500 mt-1.5">
                {kpis.totalOrders} orders • UPI: <strong className="text-slate-700">{formatINR(kpis.upiRevenue)}</strong>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Total Wallet Coins</span>
                <Coins className="w-4 h-4 text-amber-500" />
              </div>
              <div className="text-2xl font-extrabold mt-2 text-amber-600">
                {formatINR(kpis.totalWalletFloat)}
              </div>
              <div className="text-xs text-slate-500 mt-1.5">
                Active restaurant coin balances
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Subscription Revenue</span>
                <Wallet className="w-4 h-4 text-indigo-500" />
              </div>
              <div className="text-2xl font-extrabold mt-2 text-indigo-600">
                {formatINR(kpis.subscriptionRevenue)}
              </div>
              <div className="text-xs text-slate-500 mt-1.5">
                Collected via monthly auto-debit
              </div>
            </div>
          </div>
        )}

        {/* Platform Master UPI Settings Bar */}
        <form
          onSubmit={handleSavePlatformUpi}
          className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row md:items-end gap-3 no-print"
        >
          <div className="flex-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-emerald-700 mb-1">
              Master Admin Business UPI ID (जहाँ कस्टमर का UPI पेमेंट आएगा)
            </label>
            <input
              required
              value={upiSettings.admin_upi_id}
              onChange={(e) => setUpiSettings((s) => ({ ...s, admin_upi_id: e.target.value }))}
              placeholder="e.g. yourbusiness@okaxis or 9876543210@ybl"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-400"
            />
          </div>
          <div className="md:w-64">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Business / Payee Name
            </label>
            <input
              value={upiSettings.admin_upi_name}
              onChange={(e) => setUpiSettings((s) => ({ ...s, admin_upi_name: e.target.value }))}
              placeholder="DineFlow SaaS Platform"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-400"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            Save Admin UPI ID
          </button>
        </form>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3 no-print overflow-x-auto">
          {[
            { id: 'restaurants', label: 'Restaurants & Subscriptions', icon: Building2 },
            { id: 'onboarding', label: 'Add New Restaurant', icon: Plus },
            { id: 'ledger', label: 'Wallet & Subscription Ledger', icon: IndianRupee }
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
          <button
            onClick={fetchOverview}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {/* TAB 1: RESTAURANTS & VIRTUAL COIN WALLETS */}
        {tab === 'restaurants' && (
          <div className="space-y-4 no-print">
            {loading ? (
              <div className="p-10 text-center text-slate-400">Loading platform data...</div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {(data?.restaurants || []).map((r) => {
                  const isReadOnly = r.status === 'read_only';
                  return (
                    <div
                      key={r.id}
                      className={`bg-white rounded-2xl border p-5 shadow-xs transition ${
                        isReadOnly ? 'border-rose-300 bg-rose-50/30' : 'border-slate-200'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        {/* Left Info */}
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-bold text-slate-900">{r.name}</h3>
                            {isReadOnly ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                <Lock className="w-3 h-3" /> Paused / Read-Only
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3" /> Active Subscription
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-md text-xs font-mono bg-slate-100 text-slate-700">
                              {r.subdomain}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                            <span>Owner: <strong className="text-slate-700">{r.owner_name || 'N/A'}</strong> ({r.owner_phone})</span>
                            <span>Payout: <strong className="text-slate-700 uppercase">{r.payout_mode}</strong> {r.bank_account ? `(${r.bank_account})` : ''}</span>
                            <span>Tables: <strong className="text-slate-700">{r.table_count}</strong> • Menu: <strong className="text-slate-700">{r.menu_count} dishes</strong></span>
                            <span>Next Billing: <strong className="text-slate-700">{r.next_billing_date}</strong></span>
                          </div>
                        </div>

                        {/* Center Metrics */}
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-center min-w-[115px]">
                            <div className="text-[10px] uppercase font-semibold text-slate-400">Wallet Coins</div>
                            <div className={`text-base font-extrabold ${r.wallet_balance < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              {formatINR(r.wallet_balance)}
                            </div>
                          </div>
                          <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-center">
                            <div className="text-[10px] uppercase font-semibold text-slate-400">Fee / Mo</div>
                            <div className="text-sm font-bold text-slate-800">{formatINR(r.monthly_fee)}</div>
                          </div>
                          <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-center">
                            <div className="text-[10px] uppercase font-semibold text-slate-400">Sales</div>
                            <div className="text-sm font-bold text-slate-800">{formatINR(r.total_sales)}</div>
                          </div>
                        </div>
                      </div>

                      {/* Actions Row */}
                      <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => {
                            setCoinModal({ restaurant: r, action: 'credit' });
                            setCoinAmount('1500');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer transition"
                        >
                          <Coins className="w-3.5 h-3.5" />
                          + Credit Coins
                        </button>
                        <button
                          onClick={() => {
                            setCoinModal({ restaurant: r, action: 'debit' });
                            setCoinAmount('500');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition"
                        >
                          - Manual Debit
                        </button>
                        <button
                          onClick={() => handleToggleStatus(r)}
                          disabled={busy}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                            isReadOnly
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-rose-600 hover:bg-rose-700 text-white'
                          }`}
                        >
                          {isReadOnly ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          {isReadOnly ? 'Activate Portal' : 'Stop / Pause'}
                        </button>
                        <button
                          onClick={() => handleSingleAutoDebit(r)}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer transition"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          Auto-Debit ({formatINR(r.monthly_fee)})
                        </button>
                        <button
                          onClick={() => openQrModal(r)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer transition"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          Table QRs ({r.table_count})
                        </button>
                        <button
                          onClick={() => {
                            const url = `${window.location.origin}/vendor/${r.slug}`;
                            copyText(url);
                            showToast(`Copied Vendor Portal link for ${r.name}!`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-semibold cursor-pointer transition"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy Vendor Link
                        </button>
                        <a
                          href={`https://wa.me/${String(r.owner_phone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                            `Welcome to DineFlow! Here are your links for ${r.name}:\n\nVendor & Kitchen Portal: ${window.location.origin}/vendor/${r.slug}\nCustomer Menu (Table 1): ${window.location.origin}/r/${r.slug}?table=1`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold transition"
                        >
                          WhatsApp Link
                        </a>

                        <div className="ml-auto flex items-center gap-2">
                          <button
                            onClick={() => window.open(`/vendor/${r.slug}`, '_blank')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer transition"
                          >
                            <ChefHat className="w-3.5 h-3.5 text-amber-400" />
                            Vendor Portal
                          </button>
                          <button
                            onClick={() => window.open(`/r/${r.slug}?table=1`, '_blank')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer transition"
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            Customer App
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: ADD NEW RESTAURANT ONBOARDING */}
        {tab === 'onboarding' && (
          <form onSubmit={handleCreateRestaurant} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-6 no-print">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Onboard New Restaurant Portal</h2>
              <p className="text-sm text-slate-500 mt-0.5">
                Automatically provisions a dedicated subdomain, initializes the Virtual Coin Wallet, uploads the menu, and generates printable Table QR codes.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Restaurant Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    const autoSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 28);
                    setForm((f) => ({ ...f, name, slug: autoSlug }));
                  }}
                  placeholder="e.g. Royal Curry House"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Dedicated Sub-domain</label>
                <div className="flex items-center rounded-xl border border-slate-300 overflow-hidden bg-slate-50">
                  <input
                    value={form.slug}
                    onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '') }))}
                    placeholder="royalcurry"
                    className="w-full px-3 py-2.5 text-sm bg-white focus:outline-none font-mono"
                  />
                  <span className="px-2.5 text-xs font-mono text-slate-500 whitespace-nowrap">.dineflow.app</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Phone *</label>
                <input
                  required
                  value={form.owner_phone}
                  onChange={(e) => setForm((f) => ({ ...f, owner_phone: e.target.value }))}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Name</label>
                <input
                  value={form.owner_name}
                  onChange={(e) => setForm((f) => ({ ...f, owner_name: e.target.value }))}
                  placeholder="e.g. Karan Singh"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Monthly Subscription Fee (₹ / Coins)</label>
                <input
                  type="number"
                  min="0"
                  value={form.monthly_fee}
                  onChange={(e) => setForm((f) => ({ ...f, monthly_fee: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Wallet Coins (1 Coin = ₹1)</label>
                <input
                  type="number"
                  value={form.initial_coins}
                  onChange={(e) => setForm((f) => ({ ...f, initial_coins: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Restaurant Owner UPI ID (Optional)</label>
                <input
                  value={form.upi_id}
                  onChange={(e) => setForm((f) => ({ ...f, upi_id: e.target.value }))}
                  placeholder="e.g. restaurant@ybl"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Number of Tables (for QR Generator)</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={form.table_count}
                  onChange={(e) => setForm((f) => ({ ...f, table_count: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
            </div>

            {/* Menu Upload Section */}
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                    <Upload className="w-4 h-4 text-amber-600" />
                    Upload Restaurant Menu (CSV or JSON)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Columns: <code className="bg-white px-1.5 py-0.5 rounded border">name,category,price,is_veg,description</code>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={downloadSampleCsv}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Download CSV Template
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedMenu(SAMPLE_MENU);
                      setMenuFileName('sample-starter-menu.json');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-semibold hover:bg-amber-200 cursor-pointer"
                  >
                    Load 4 Starter Dishes
                  </button>
                  <label className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer">
                    Choose File
                    <input type="file" accept=".csv,.json,.txt" onChange={handleMenuFileUpload} className="hidden" />
                  </label>
                </div>
              </div>

              {uploadedMenu.length > 0 && (
                <div className="mt-4 bg-white rounded-xl border border-slate-200 p-3">
                  <div className="text-xs font-semibold text-emerald-700 mb-2">
                    ✓ {uploadedMenu.length} dishes ready from {menuFileName}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                    {uploadedMenu.map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50">
                        <div>
                          <span className={`inline-block w-2 h-2 rounded-full mr-1.5 ${item.is_veg ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                          <span className="font-semibold text-slate-800">{item.name}</span>
                          <span className="text-slate-400 ml-1">({item.category})</span>
                        </div>
                        <span className="font-bold text-slate-900">{formatINR(item.price)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setTab('restaurants')}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm shadow-sm cursor-pointer disabled:opacity-50"
              >
                <QrCode className="w-4 h-4" />
                Provision Subdomain & Generate Table QRs
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: COMMISSION LEDGER & BANK PAYOUTS */}
        {tab === 'ledger' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 no-print">
            {/* Pending & Settled Bank Payouts */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <h3 className="font-bold text-base flex items-center gap-2 mb-4">
                <CreditCard className="w-4 h-4 text-indigo-600" />
                Restaurant Bank Payouts
              </h3>
              <div className="space-y-3 max-h-[520px] overflow-y-auto">
                {(data?.pendingPayouts || []).length === 0 ? (
                  <p className="text-xs text-slate-400">No bank payouts recorded yet.</p>
                ) : (
                  data.pendingPayouts.map((p) => (
                    <div key={p.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-slate-900">{p.restaurant_name}</span>
                        <span className="font-extrabold text-sm text-indigo-700">{formatINR(p.amount)}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        Order: <span className="font-mono">{p.order_code || `#${p.order_id}`}</span> • {p.bank_account || 'Bank A/C'}
                      </div>
                      {p.status === 'pending' ? (
                        <button
                          onClick={() => handleSettlePayout(p)}
                          disabled={busy}
                          className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Mark Bank Transfer Settled
                        </button>
                      ) : (
                        <div className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                          ✓ Settled • UTR: {p.utr_number}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Global Wallet & Commission Transactions */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
              <h3 className="font-bold text-base flex items-center gap-2 mb-4">
                <Wallet className="w-4 h-4 text-amber-600" />
                Real-Time Global Wallet & Commission Ledger
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase">
                      <th className="py-2.5 pr-3">Restaurant</th>
                      <th className="py-2.5 pr-3">Event</th>
                      <th className="py-2.5 pr-3">Details</th>
                      <th className="py-2.5 pr-3 text-right">Wallet Δ</th>
                      <th className="py-2.5 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data?.recentTransactions || []).map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3 font-semibold text-slate-900 whitespace-nowrap">{tx.restaurant_name}</td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px]">
                            {tx.type}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600 max-w-xs">{tx.note}</td>
                        <td className={`py-2.5 pr-3 text-right font-bold whitespace-nowrap ${
                          tx.amount > 0 ? 'text-emerald-600' : tx.amount < 0 ? 'text-rose-600' : 'text-slate-400'
                        }`}>
                          {tx.amount > 0 ? `+${formatINR(tx.amount)}` : tx.amount < 0 ? formatINR(tx.amount) : '—'}
                        </td>
                        <td className={`py-2.5 text-right font-bold whitespace-nowrap ${
                          tx.balance_after < 0 ? 'text-rose-600' : 'text-slate-900'
                        }`}>
                          {formatINR(tx.balance_after)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* COIN CREDIT / DEBIT MODAL */}
      {coinModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <form onSubmit={handleCoinSubmit} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">
                {coinModal.action === 'credit' ? 'Credit Virtual Coins' : 'Manual Wallet Debit'}
              </h3>
              <button type="button" onClick={() => setCoinModal(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Restaurant: <strong className="text-slate-800">{coinModal.restaurant.name}</strong> • Current Balance:{' '}
              <strong className={coinModal.restaurant.wallet_balance < 0 ? 'text-rose-600' : 'text-emerald-600'}>
                {formatINR(coinModal.restaurant.wallet_balance)}
              </strong>{' '}
              (1 Coin = ₹1)
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Coins Amount (₹)</label>
              <input
                type="number"
                required
                min="1"
                value={coinAmount}
                onChange={(e) => setCoinAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reference / Note</label>
              <input
                value={coinNote}
                onChange={(e) => setCoinNote(e.target.value)}
                placeholder="e.g. Monthly wallet recharge via NEFT"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCoinModal(null)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`px-5 py-2 rounded-xl text-white text-xs font-bold cursor-pointer ${
                  coinModal.action === 'credit' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                Confirm {coinModal.action === 'credit' ? 'Credit' : 'Debit'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* INSTANT TABLE QR & SUBDOMAIN GENERATOR MODAL */}
      {qrModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 no-print">
              <div>
                <h3 className="font-bold text-xl text-slate-900">{qrModal.restaurant.name} — Table QR Codes</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Provisioned Subdomain: <span className="font-mono font-semibold text-amber-700">{qrModal.restaurant.subdomain}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print QR Cards
                </button>
                <button
                  onClick={() => setQrModal(null)}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 mt-5">
              {qrModal.qrCodes.map((qr) => (
                <div key={qr.tableNumber} className="rounded-2xl border border-slate-200 p-4 text-center bg-slate-50/50 flex flex-col items-center">
                  <div className="text-xs font-bold uppercase tracking-wider text-amber-600">{qrModal.restaurant.name}</div>
                  <div className="text-lg font-extrabold text-slate-900 mt-0.5">Table #{qr.tableNumber}</div>
                  <img src={qr.qrDataUrl} alt={`Table ${qr.tableNumber} QR`} className="w-44 h-44 my-3 rounded-xl border border-slate-200 bg-white p-1" />
                  <div className="text-[11px] text-slate-500 mb-3">Scan to browse menu &amp; order instantly</div>
                  <div className="flex items-center gap-1.5 w-full no-print">
                    <button
                      onClick={() => copyText(qr.orderUrl)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedUrl === qr.orderUrl ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      {copiedUrl === qr.orderUrl ? 'Copied' : 'Copy URL'}
                    </button>
                    <button
                      onClick={() => {
                        window.open(`/r/${qrModal.restaurant.slug}?table=${qr.tableNumber}`, '_blank');
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[11px] font-bold text-slate-950 cursor-pointer"
                    >
                      Open Menu
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

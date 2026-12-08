import React, { useEffect, useState } from 'react';
import HomePage from './pages/HomePage.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import VendorPortal from './pages/VendorPortal.jsx';
import CustomerApp from './pages/CustomerApp.jsx';

export function navigate(to) {
  window.history.pushState({}, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function parseRoute(pathname, search) {
  const params = new URLSearchParams(search);
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return { view: 'admin' };
  }
  const vendorMatch = pathname.match(/^\/vendor\/([^/]+)/);
  if (vendorMatch) {
    return { view: 'vendor', slug: decodeURIComponent(vendorMatch[1]) };
  }
  const customerMatch = pathname.match(/^\/r\/([^/]+)/);
  if (customerMatch) {
    return {
      view: 'customer',
      slug: decodeURIComponent(customerMatch[1]),
      table: params.get('table') || '1'
    };
  }
  return { view: 'home' };
}

export default function App() {
  const [loc, setLoc] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search
  }));
  const [subdomainSlug, setSubdomainSlug] = useState(null);

  useEffect(() => {
    const onPop = () => {
      setLoc({ pathname: window.location.pathname, search: window.location.search });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    fetch('/api/resolve-host')
      .then((r) => r.json())
      .then((d) => {
        if (d.detectedSlug) setSubdomainSlug(d.detectedSlug);
      })
      .catch(() => {});
  }, []);

  const route = parseRoute(loc.pathname, loc.search);

  useEffect(() => {
    const link = document.getElementById('pwa-manifest');
    if (!link) return;
    if (route.view === 'vendor' && route.slug) {
      link.setAttribute('href', `/api/manifest/vendor/${encodeURIComponent(route.slug)}.webmanifest`);
      document.title = `${route.slug} — Vendor & KOT App`;
    } else if (route.view === 'admin') {
      link.setAttribute('href', '/api/manifest/admin.webmanifest');
      document.title = 'DineFlow Master Admin App';
    }
  }, [route.view, route.slug]);

  if (route.view === 'home' && subdomainSlug) {
    const table = new URLSearchParams(loc.search).get('table') || '1';
    return <CustomerApp slug={subdomainSlug} table={table} />;
  }

  if (route.view === 'admin') return <AdminDashboard />;
  if (route.view === 'vendor') return <VendorPortal slug={route.slug} />;
  if (route.view === 'customer') return <CustomerApp slug={route.slug} table={route.table} />;
  return <HomePage />;
}

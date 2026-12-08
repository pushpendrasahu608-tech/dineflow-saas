import React, { useEffect, useState } from 'react';
import {
  Building2,
  QrCode,
  Smartphone,
  Lock,
  CheckCircle2,
  Sparkles,
  UtensilsCrossed
} from 'lucide-react';
import { navigate } from '../App.jsx';
import { apiRequest } from '../lib/api.js';

export default function HomePage() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest('/api/restaurants')
      .then((d) => setRestaurants(d.restaurants || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-white">
      <header className="border-b border-white/10 bg-slate-950/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow-lg shadow-orange-500/25">
              <Sparkles className="w-5 h-5 text-slate-950" />
            </div>
            <div>
              <div className="font-extrabold tracking-tight text-lg leading-none">DineFlow</div>
              <div className="text-[11px] text-amber-300/80 font-medium mt-0.5">Smart QR Dining Platform</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
            <QrCode className="w-3.5 h-3.5" /> Live Digital Menus
          </span>
        </div>
      </header>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-8">
        <div className="max-w-2xl">
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
            Scan, Browse &amp; Order{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-orange-400 to-amber-200">
              Directly From Your Table
            </span>
          </h1>
          <p className="mt-3 text-slate-300 text-sm sm:text-base leading-relaxed">
            Select your restaurant below or scan the QR code placed on your dining table for instant contactless ordering.
          </p>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
        <div className="flex items-center gap-2 mb-5">
          <Building2 className="w-5 h-5 text-amber-400" />
          <h2 className="text-lg font-bold">Partner Restaurants</h2>
        </div>

        {loading ? (
          <div className="text-slate-400 text-sm py-8">Loading restaurants...</div>
        ) : restaurants.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center text-slate-400 text-sm">
            No restaurants published yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {restaurants.map((r) => {
              const isReadOnly = r.status === 'read_only';
              return (
                <div
                  key={r.id}
                  className="rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-xs p-5 flex flex-col justify-between hover:border-amber-400/40 transition shadow-lg"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-amber-400/15 text-amber-300 flex items-center justify-center shrink-0">
                          <UtensilsCrossed className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="font-bold text-base text-white">{r.name}</h3>
                          <p className="text-xs text-slate-400">{r.cuisine}</p>
                        </div>
                      </div>
                      {isReadOnly ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                          <Lock className="w-3 h-3" /> Closed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" /> Open
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => navigate(`/r/${r.slug}?table=1`)}
                    className="w-full mt-5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-105 text-xs font-bold text-slate-950 flex items-center justify-center gap-1.5 transition cursor-pointer shadow-md shadow-orange-500/15"
                  >
                    <Smartphone className="w-4 h-4" />
                    Open Digital Menu
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

// API client helpers, currency formatting, menu CSV/JSON parser, and Web Audio KOT alert chime

export async function apiRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function formatINR(amount) {
  const num = Number(amount) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  })}`;
}

let sharedAudioCtx = null;

export function unlockKotAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume();
    }
    return sharedAudioCtx.state === 'running';
  } catch {
    return false;
  }
}

export function playKotAlertSound() {
  try {
    if (navigator.vibrate) {
      navigator.vibrate([250, 120, 250, 120, 400]);
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume();
    }
    const ctx = sharedAudioCtx;
    // Play a loud, unmistakable double kitchen bell chime
    const pattern = [
      { freq: 987.77, start: 0.0, dur: 0.28 },   // B5
      { freq: 1318.51, start: 0.14, dur: 0.35 }, // E6
      { freq: 1567.98, start: 0.28, dur: 0.45 }, // G6
      { freq: 987.77, start: 0.65, dur: 0.28 },  // Repeat B5
      { freq: 1318.51, start: 0.79, dur: 0.35 }, // Repeat E6
      { freq: 1567.98, start: 0.93, dur: 0.5 }   // Repeat G6
    ];
    pattern.forEach(({ freq, start, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.45, ctx.currentTime + start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + dur + 0.05);
    });
  } catch {
    // Ignore audio errors
  }
}

export function parseUploadedMenuFile(text, filename = '') {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (filename.toLowerCase().endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed) ? parsed : parsed.items || parsed.menu || [];
    return list
      .filter((i) => i && i.name)
      .map((i) => ({
        name: String(i.name).trim(),
        category: String(i.category || 'Main Course').trim(),
        price: Number(i.price) || 100,
        description: String(i.description || '').trim(),
        is_veg: i.is_veg === undefined ? true : Boolean(i.is_veg)
      }));
  }

  // CSV format: name,category,price,is_veg,description
  const lines = trimmed.split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) return [];
  const startIdx = lines[0].toLowerCase().includes('name') ? 1 : 0;
  const items = [];
  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (!cols[0]) continue;
    items.push({
      name: cols[0],
      category: cols[1] || 'Main Course',
      price: Number(cols[2]) || 150,
      is_veg: cols[3] ? !['0', 'false', 'non-veg', 'nonveg', 'no'].includes(cols[3].toLowerCase()) : true,
      description: cols.slice(4).join(', ')
    });
  }
  return items;
}

export function compressImageFile(file, maxSize = 480) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

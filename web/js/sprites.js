// Procedural vector art for every vessel, drawn in world units with the
// waterline at y = 0 and the bow pointing right (+x). Ships are cached in
// offscreen canvases per class and pixel scale; the U-boat and aircraft
// are drawn live because they animate.

const cache = new Map();

function lin(ctx, y0, y1, stops) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  return g;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// --- ship designs ----------------------------------------------------------

const MERCHANT = { top: ['#3a3f47', '#23262c'], boot: ['#7d2f26', '#4b1813'], deck: '#8a7558', house: ['#f1ead8', '#c9bfa6'], trim: '#5b5145' };
const NAVY = { top: ['#a9b4bd', '#76828c'], boot: ['#5c2a28', '#2f1615'], deck: '#6b6a64', house: ['#b9c3cb', '#8b98a3'], trim: '#55606a', dazzle: '#4e5a66' };

const DESIGNS = {
  coaster: { pal: { ...MERCHANT, top: ['#4a5a4b', '#2b352c'] }, free: 7, sheer: 4, rake: 9, stern: 'cruiser',
    parts: [['house', -0.32, 0.2, 11, 2], ['funnel', -0.3, 0.06, 9, '#2b2b2b', '#c8a03a'], ['mast', 0.28, 20], ['mast', -0.05, 16], ['hatch', 0.1, 0.18], ['boat', -0.38, 0.08]] },
  freighter: { pal: MERCHANT, free: 9, sheer: 5, rake: 12, stern: 'cruiser',
    parts: [['hatch', 0.3, 0.12], ['hatch', 0.13, 0.12], ['house', -0.05, 0.16, 15, 3], ['funnel', -0.06, 0.06, 13, '#1f1f1f', '#c23b2b'], ['hatch', -0.25, 0.12], ['mast', 0.36, 26], ['crane', 0.2, 18], ['mast', -0.2, 24], ['crane', -0.32, 16], ['house', -0.43, 0.08, 6, 1], ['boat', -0.04, 0.1]] },
  reefer: { pal: { ...MERCHANT, top: ['#e8e5dc', '#b7b2a6'], boot: ['#3d6e4f', '#21402c'] }, free: 9, sheer: 5, rake: 13, stern: 'cruiser',
    parts: [['hatch', 0.3, 0.12], ['house', -0.08, 0.26, 16, 3], ['funnel', -0.1, 0.07, 12, '#e8e5dc', '#2e6db3'], ['mast', 0.34, 24], ['mast', -0.32, 20], ['crane', 0.2, 14], ['boat', -0.1, 0.12]] },
  tanker: { pal: { ...MERCHANT, top: ['#4b4440', '#2a2522'] }, free: 6, sheer: 3, rake: 10, stern: 'cruiser',
    parts: [['pipe', 0, 0.7], ['house', 0.12, 0.1, 10, 2], ['house', -0.38, 0.16, 11, 2], ['funnel', -0.4, 0.07, 12, '#2a2a2a', '#e0b33b'], ['mast', 0.36, 18], ['mast', 0.12, 20], ['catwalk', -0.3, 0.42], ['boat', -0.38, 0.1]] },
  liner: { pal: { ...MERCHANT, top: ['#2f3238', '#1b1d22'], house: ['#f7f4ec', '#d6d0c2'] }, free: 13, sheer: 6, rake: 16, stern: 'cruiser',
    parts: [['house', 0.02, 0.56, 9, 3, 'tier'], ['house', 0.0, 0.44, 8, 2, 'tier'], ['house', 0.18, 0.08, 7, 1], ['funnel', 0.08, 0.07, 16, '#d9c79a', '#1a1a1a'], ['funnel', -0.1, 0.07, 16, '#d9c79a', '#1a1a1a'], ['mast', 0.38, 30], ['mast', -0.36, 26], ['boat', 0.02, 0.4], ['portholes']] },
  trawler: { pal: { ...NAVY, top: ['#7f8a93', '#55606a'] }, free: 8, sheer: 7, rake: 6, stern: 'round',
    parts: [['house', -0.05, 0.28, 12, 2], ['funnel', -0.18, 0.08, 9, '#55606a', '#3c444b'], ['mast', 0.18, 22], ['gun', 0.36, 1], ['dcrack', -0.42]] },
  corvette: { pal: NAVY, free: 7, sheer: 8, rake: 9, stern: 'round', dazzle: true,
    parts: [['house', 0.08, 0.2, 13, 3], ['funnel', -0.06, 0.08, 11, '#7c8790', '#3c444b'], ['mast', 0.1, 26], ['gun', 0.33, 1], ['gun', -0.3, 0.6], ['dcrack', -0.44], ['kgun', -0.36]] },
  destroyer: { pal: NAVY, free: 6, sheer: 6, rake: 12, stern: 'transom', dazzle: true,
    parts: [['house', 0.18, 0.12, 12, 3], ['funnel', 0.05, 0.06, 12, '#7c8790', '#2b2f33'], ['funnel', -0.08, 0.06, 11, '#7c8790', '#2b2f33'], ['mast', 0.14, 30], ['gun', 0.36, 1.1], ['gun', 0.28, 1], ['gun', -0.3, 1], ['gun', -0.38, 1], ['tubes', -0.18], ['dcrack', -0.46], ['kgun', -0.4]] },
  frigate: { pal: { ...NAVY, top: ['#8d99a3', '#64717b'] }, free: 7, sheer: 7, rake: 11, stern: 'transom', dazzle: true,
    parts: [['house', 0.12, 0.22, 13, 3], ['funnel', -0.06, 0.07, 10, '#7c8790', '#2b2f33'], ['mast', 0.1, 32, 'radar'], ['hedgehog', 0.3], ['gun', 0.38, 1], ['gun', -0.3, 0.8], ['dcrack', -0.46], ['kgun', -0.38]] },
  launch: { pal: { ...NAVY, top: ['#8c969e', '#5c666e'], boot: ['#5c666e', '#3a4147'] }, free: 4, sheer: 4, rake: 6, stern: 'transom',
    parts: [['house', 0.05, 0.3, 6, 2], ['mast', 0.05, 12], ['gun', 0.32, 0.6], ['gun', -0.3, 0.5], ['dcrack', -0.42]] },
};

function hullPath(ctx, L, free, draft, sheer, rake, stern) {
  const h = L / 2;
  ctx.beginPath();
  ctx.moveTo(-h + (stern === 'transom' ? 0 : 6), -free - sheer * 0.4);
  // sheer line from stern to bow
  ctx.quadraticCurveTo(0, -free + 1, h + rake * 0.3, -free - sheer);
  // bow, raked
  ctx.lineTo(h, 0);
  ctx.quadraticCurveTo(h - rake * 0.4, draft * 0.8, h - rake * 1.2, draft);
  ctx.lineTo(-h + 10, draft);
  if (stern === 'cruiser') {
    ctx.quadraticCurveTo(-h - 2, draft * 0.6, -h - 3, -2);
    ctx.lineTo(-h + 6, -free - sheer * 0.4);
  } else if (stern === 'round') {
    ctx.quadraticCurveTo(-h - 4, draft * 0.2, -h + 2, -free - sheer * 0.4);
  } else {
    ctx.lineTo(-h + 2, draft * 0.3);
    ctx.lineTo(-h, -free - sheer * 0.4);
  }
  ctx.closePath();
}

function drawShipBody(ctx, cls, c, night) {
  const d = DESIGNS[cls];
  const L = c.len, pal = d.pal, h = L / 2;
  const free = d.free, draft = c.draft;
  // hull
  hullPath(ctx, L, free, draft, d.sheer, d.rake, d.stern);
  ctx.fillStyle = lin(ctx, -free - d.sheer, 0, pal.top);
  ctx.fill();
  ctx.save();
  hullPath(ctx, L, free, draft, d.sheer, d.rake, d.stern);
  ctx.clip();
  // boot topping / antifouling below the waterline
  ctx.fillStyle = lin(ctx, -1, draft, pal.boot);
  ctx.fillRect(-h - 10, -1.2, L + 30, draft + 4);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(-h - 10, -1.6, L + 30, 0.8);
  if (d.dazzle) {
    ctx.fillStyle = pal.dazzle;
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < 5; i++) {
      const x = -h + (i + 0.3) * L / 5;
      ctx.beginPath();
      ctx.moveTo(x, -free - 8);
      ctx.lineTo(x + L * 0.08, -free - 8);
      ctx.lineTo(x - L * 0.03, -1);
      ctx.lineTo(x - L * 0.1, -1);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // rust streaks and plating
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 0.35;
  for (let x = -h + 8; x < h - 4; x += 9) { ctx.beginPath(); ctx.moveTo(x, -free); ctx.lineTo(x, -1.5); ctx.stroke(); }
  if (!d.dazzle && cls !== 'reefer') {
    ctx.strokeStyle = 'rgba(140,70,40,0.35)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 8; i++) { const x = -h + 10 + ((i * 37) % (L - 20)); ctx.beginPath(); ctx.moveTo(x, -free + 1); ctx.lineTo(x + 0.6, -free + 4 + (i % 3) * 1.5); ctx.stroke(); }
  }
  ctx.restore();
  // deck edge highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-h + 6, -free - d.sheer * 0.4);
  ctx.quadraticCurveTo(0, -free + 1, h + d.rake * 0.3, -free - d.sheer);
  ctx.stroke();
  // anchor and hawse pipe
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.arc(h - d.rake * 0.1 - 6, -free + 2, 1.1, 0, 7); ctx.fill();

  const deckY = (fx) => -free - (fx > 0 ? d.sheer * fx * fx * 4 : 0) + 1;
  const lit = night ? '#ffd98a' : 'rgba(30,40,50,0.75)';
  for (const p of d.parts) {
    const kind = p[0];
    const x = p[1] * L;
    const y0 = deckY(p[1]);
    if (kind === 'house') {
      const w = p[2] * L, tiers = p[4], hh = p[3] / tiers;
      ctx.fillStyle = lin(ctx, y0 - hh * tiers, y0, pal.house);
      for (let t = 0; t < tiers; t++) {
        const tw = w * (1 - t * 0.14);
        roundRect(ctx, x - tw / 2, y0 - hh * (t + 1), tw, hh + 0.3, 0.8);
        ctx.fill();
        // windows
        ctx.fillStyle = lit;
        const n = Math.max(2, Math.floor(tw / 3.2));
        for (let i = 0; i < n; i++) {
          if (night && (i * 7 + t * 3) % 5 === 0) continue;
          ctx.fillRect(x - tw / 2 + 1.5 + i * (tw - 3) / n, y0 - hh * (t + 1) + hh * 0.35, Math.max(0.8, (tw - 3) / n * 0.55), hh * 0.3);
        }
        ctx.fillStyle = lin(ctx, y0 - hh * tiers, y0, pal.house);
      }
      // bridge wings
      ctx.fillStyle = pal.trim;
      ctx.fillRect(x - w / 2 - 1.5, y0 - hh * tiers - 0.6, w + 3, 0.9);
    } else if (kind === 'funnel') {
      // the funnel stands on whatever house is under it
      const w = p[2] * L, hh = p[3];
      const base = y0 - houseUnder(d, p[1], L);
      const top = base - hh;
      ctx.fillStyle = lin(ctx, top, base, [p[4], shade(p[4], -0.3)]);
      ctx.beginPath();
      ctx.moveTo(x - w / 2, base + 0.5);
      ctx.lineTo(x - w / 2 - 1.2, top);
      ctx.lineTo(x + w / 2 - 0.4, top);
      ctx.lineTo(x + w / 2, base + 0.5);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x - w / 2 - 0.6, top + 0.5, 0.7, hh - 1);
      ctx.fillStyle = p[5];
      ctx.fillRect(x - w / 2 - 1.0, top + 1.6, w + 0.4, Math.max(1.2, hh * 0.18));
      ctx.fillStyle = '#111';
      ctx.fillRect(x - w / 2 - 1.2, top - 0.4, w + 0.8, 1.2);
    } else if (kind === 'mast') {
      const hh = p[2];
      ctx.strokeStyle = '#3a3a3a';
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y0 - hh); ctx.stroke();
      ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(x - 3, y0 - hh * 0.7); ctx.lineTo(x + 3, y0 - hh * 0.7); ctx.stroke();
      // rigging
      ctx.strokeStyle = 'rgba(40,40,40,0.5)';
      ctx.lineWidth = 0.25;
      ctx.beginPath(); ctx.moveTo(x, y0 - hh); ctx.lineTo(x + L * 0.12, y0 + 1); ctx.moveTo(x, y0 - hh); ctx.lineTo(x - L * 0.12, y0 + 1); ctx.stroke();
      if (p[3] === 'radar') {
        ctx.fillStyle = '#2b2f33';
        ctx.fillRect(x - 3, y0 - hh - 1.4, 6, 1.4);
        ctx.beginPath(); ctx.arc(x, y0 - hh * 0.85, 1.8, 0, 7); ctx.fill();
      }
      if (night) { ctx.fillStyle = '#fff5c0'; ctx.beginPath(); ctx.arc(x, y0 - hh, 0.9, 0, 7); ctx.fill(); }
    } else if (kind === 'crane') {
      ctx.strokeStyle = '#4a4036';
      ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x - p[2] * 0.4, y0 - p[2]); ctx.stroke();
    } else if (kind === 'hatch') {
      const w = p[2] * L;
      ctx.fillStyle = pal.deck;
      ctx.fillRect(x - w / 2, y0 - 2.6, w, 2.8);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let i = 1; i < 4; i++) ctx.fillRect(x - w / 2 + i * w / 4, y0 - 2.6, 0.3, 2.6);
    } else if (kind === 'boat') {
      const w = p[2] * L;
      ctx.fillStyle = '#e9e3d4';
      roundRect(ctx, x - w / 2, y0 - houseUnder(d, p[1], L) - 2.2, w, 2, 1);
      ctx.fill();
      ctx.strokeStyle = '#555'; ctx.lineWidth = 0.3;
      ctx.beginPath(); ctx.moveTo(x - w / 2, y0 - houseUnder(d, p[1], L)); ctx.lineTo(x - w / 2, y0 - houseUnder(d, p[1], L) - 3); ctx.stroke();
    } else if (kind === 'pipe') {
      ctx.strokeStyle = 'rgba(70,60,50,0.9)';
      ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(-L * 0.35, y0 - 1); ctx.lineTo(L * 0.4, y0 - 1); ctx.stroke();
    } else if (kind === 'catwalk') {
      ctx.strokeStyle = '#5a5048';
      ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(L * p[1], y0 - 5); ctx.lineTo(L * p[2], y0 - 4); ctx.stroke();
    } else if (kind === 'gun') {
      const s = p[2];
      ctx.fillStyle = '#5d6770';
      roundRect(ctx, x - 3 * s, y0 - 3.4 * s, 6 * s, 3.4 * s, 1.2 * s);
      ctx.fill();
      ctx.strokeStyle = '#3a4248';
      ctx.lineWidth = 0.9 * s;
      const dir = x > 0 ? 1 : -1;
      ctx.beginPath(); ctx.moveTo(x, y0 - 2.4 * s); ctx.lineTo(x + dir * 7 * s, y0 - 3.4 * s); ctx.stroke();
    } else if (kind === 'dcrack') {
      ctx.fillStyle = '#3a3f44';
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(x + i * 2.4, y0 - 1.6, 1.1, 1.5, 0, 0, 7); ctx.fill(); }
    } else if (kind === 'kgun') {
      ctx.strokeStyle = '#3a3f44';
      ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x + 1.5, y0 - 3.5); ctx.stroke();
    } else if (kind === 'tubes') {
      ctx.fillStyle = '#4c555c';
      ctx.fillRect(x - 5, y0 - 2.2, 10, 1.6);
    } else if (kind === 'hedgehog') {
      ctx.fillStyle = '#4c555c';
      ctx.fillRect(x - 3, y0 - 2, 6, 2);
      ctx.strokeStyle = '#2c3135';
      ctx.lineWidth = 0.4;
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(x - 2.5 + i, y0 - 2); ctx.lineTo(x - 1.5 + i, y0 - 4.5); ctx.stroke(); }
    } else if (kind === 'portholes') {
      ctx.fillStyle = night ? '#ffd98a' : 'rgba(230,230,220,0.6)';
      for (let i = 0; i < 26; i++) { const px = -h + 18 + i * (L - 36) / 26; ctx.beginPath(); ctx.arc(px, -free * 0.55, 0.55, 0, 7); ctx.fill(); }
    }
  }
  // name-less merchants get a small ensign staff at the stern
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 0.4;
  ctx.beginPath(); ctx.moveTo(-h + 4, deckY(-0.5)); ctx.lineTo(-h + 3, deckY(-0.5) - 6); ctx.stroke();
}

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const t = f < 0 ? 0 : 255, p = Math.abs(f);
  r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

// Height of the deckhouse at relative position fx (0 if none).
function houseUnder(d, fx, L) {
  let h = 0;
  for (const q of d.parts) {
    if (q[0] !== 'house') continue;
    const half = q[2] / 2;
    if (fx >= q[1] - half - 0.01 && fx <= q[1] + half + 0.01) h = Math.max(h, q[3]);
  }
  return h;
}

// Returns {canvas, ox, oy, k}: a cached sprite of class cls at pixel scale k.
export function shipSprite(cls, c, k, night) {
  const kq = Math.max(0.5, Math.round(k * 4) / 4);
  const key = cls + '|' + kq + '|' + (night ? 1 : 0);
  let s = cache.get(key);
  if (s) return s;
  const pad = 6;
  const w = (c.len + 30 + pad * 2), top = c.height + 22, bottom = c.draft + 4;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * kq);
  cv.height = Math.ceil((top + bottom) * kq);
  const ctx = cv.getContext('2d');
  ctx.scale(kq, kq);
  ctx.translate(w / 2, top);
  drawShipBody(ctx, cls, c, night);
  s = { canvas: cv, ox: w / 2, oy: top, k: kq, w, h: top + bottom };
  if (cache.size > 160) cache.clear();
  cache.set(key, s);
  return s;
}

// Exposed for wrecks and silhouettes.
export function funnelTops(cls, c) {
  const d = DESIGNS[cls];
  return d.parts.filter((p) => p[0] === 'funnel').map((p) => ({ x: p[1] * c.len, y: -d.free - houseUnder(d, p[1], c.len) - p[3] }));
}

export function bridgePos(cls, c) {
  const d = DESIGNS[cls];
  const h = d.parts.find((q) => q[0] === 'house');
  return { x: (h ? h[1] : 0) * c.len, y: -d.free - (h ? h[3] : 4) };
}

// --- U-boat ------------------------------------------------------------------

export function drawSub(ctx, o) {
  const L = 64, R = 6.2;
  const hull = o.color || '#5f6b73';
  const t = o.time || 0;
  // pressure hull with a chrome sheen
  const g = ctx.createLinearGradient(0, -R, 0, R);
  g.addColorStop(0, shade(hull, 0.45));
  g.addColorStop(0.28, shade(hull, 0.12));
  g.addColorStop(0.5, hull);
  g.addColorStop(0.85, shade(hull, -0.45));
  g.addColorStop(1, shade(hull, -0.6));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(L / 2 + 2, 0.5);
  ctx.bezierCurveTo(L / 2, -R * 1.05, L / 4, -R, 0, -R);
  ctx.lineTo(-L / 4, -R * 0.95);
  ctx.bezierCurveTo(-L / 2 + 4, -R * 0.8, -L / 2 - 2, -1.5, -L / 2 - 3, 0);
  ctx.bezierCurveTo(-L / 2 - 2, 2, -L / 2 + 6, R * 0.95, -L / 4, R);
  ctx.lineTo(L / 4, R);
  ctx.bezierCurveTo(L / 2 - 2, R, L / 2 + 3, 3, L / 2 + 2, 0.5);
  ctx.fill();
  // deck casing
  ctx.fillStyle = shade(hull, -0.2);
  ctx.beginPath();
  ctx.moveTo(L / 2, -R * 0.55);
  ctx.lineTo(-L / 2 + 4, -R * 0.75);
  ctx.lineTo(-L / 2 + 6, -R - 0.4);
  ctx.lineTo(L / 2 - 8, -R - 0.6);
  ctx.closePath();
  ctx.fill();
  // highlight streak
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(-L / 2 + 6, -R * 0.45); ctx.quadraticCurveTo(0, -R * 0.62, L / 2 - 3, -R * 0.35); ctx.stroke();
  // limber holes
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  for (let i = 0; i < 12; i++) ctx.fillRect(-L / 2 + 10 + i * 3.6, -R * 0.35, 1.5, 0.8);
  // periscope / snorkel, then the conning tower
  const ph = 2 + (o.scopeH || 0) * 16;
  ctx.strokeStyle = '#2a2f33';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(3, -R - 8); ctx.lineTo(3, -R - 8 - ph); ctx.lineTo(4.6, -R - 8 - ph); ctx.stroke();
  ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(-1, -R - 8); ctx.lineTo(-1, -R - 12); ctx.stroke();
  const tg = ctx.createLinearGradient(0, -R - 9, 0, -R);
  tg.addColorStop(0, shade(hull, 0.35));
  tg.addColorStop(1, shade(hull, -0.25));
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(-9, -R + 0.5);
  ctx.lineTo(-7, -R - 8);
  ctx.lineTo(6, -R - 8.6);
  ctx.quadraticCurveTo(10, -R - 7, 10, -R + 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = 'bold 3.2px sans-serif';
  // keep the hull number readable when the boat is drawn mirrored
  const mirrored = ctx.getTransform().a < 0;
  ctx.save();
  ctx.translate(0, -R - 3);
  if (mirrored) ctx.scale(-1, 1);
  ctx.textAlign = 'center';
  ctx.fillText(o.label || 'U-7', mirrored ? -0.5 : 0.5, 0);
  ctx.restore();
  // flak platform rail
  ctx.strokeStyle = shade(hull, -0.3);
  ctx.lineWidth = 0.4;
  ctx.beginPath(); ctx.moveTo(-9, -R - 2.4); ctx.lineTo(-14, -R - 2.2); ctx.lineTo(-14, -R); ctx.stroke();
  // deck gun
  ctx.fillStyle = shade(hull, -0.25);
  ctx.fillRect(14, -R - 3, 4, 2.6);
  ctx.strokeStyle = shade(hull, -0.4);
  ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(16, -R - 2.2); ctx.lineTo(23, -R - 3.6 - (o.gunElev || 0) * 3); ctx.stroke();
  // bow planes and stern planes
  ctx.fillStyle = shade(hull, -0.35);
  ctx.save(); ctx.translate(L / 2 - 6, 1.5); ctx.rotate((o.pitch || 0) * 2); ctx.fillRect(-2, -0.4, 6, 0.9); ctx.restore();
  ctx.fillRect(-L / 2 - 1, -0.4, 5, 0.9);
  // rudder and screw
  ctx.fillStyle = shade(hull, -0.4);
  ctx.beginPath(); ctx.moveTo(-L / 2 - 1, -1); ctx.lineTo(-L / 2 - 6, -3.5); ctx.lineTo(-L / 2 - 6, 3.5); ctx.lineTo(-L / 2 - 1, 1); ctx.fill();
  const blade = Math.sin(t * (6 + Math.abs(o.speed || 0) * 0.8));
  ctx.fillStyle = '#b08a4a';
  ctx.beginPath(); ctx.ellipse(-L / 2 - 4, 0, 0.9, 3.2 * Math.abs(blade) + 0.4, 0, 0, 7); ctx.fill();
  // damage scorch
  if (o.hull < 60) {
    ctx.fillStyle = 'rgba(20,10,5,' + ((60 - o.hull) / 100) + ')';
    ctx.beginPath(); ctx.ellipse(-8, 1, 10, 3, 0.1, 0, 7); ctx.ellipse(18, 0, 6, 2.5, -0.2, 0, 7); ctx.fill();
  }
  // navigation light when surfaced at night
  if (o.light) {
    ctx.fillStyle = '#9fffb0';
    ctx.beginPath(); ctx.arc(6, -R - 8.6, 0.8, 0, 7); ctx.fill();
  }
}

// --- aircraft ----------------------------------------------------------------

export function drawPlane(ctx, type, t) {
  if (type === 'blimp') {
    const g = ctx.createLinearGradient(0, -14, 0, 14);
    g.addColorStop(0, '#d9dde0'); g.addColorStop(0.5, '#a9b1b7'); g.addColorStop(1, '#6d767c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, 52, 13, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.15)'; ctx.lineWidth = 0.5;
    for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.ellipse(i * 12, 0, 1, 12.5 - Math.abs(i) * 1.5, 0, 0, 7); ctx.stroke(); }
    ctx.fillStyle = '#7d878e';
    ctx.beginPath(); ctx.moveTo(-44, -3); ctx.lineTo(-58, -15); ctx.lineTo(-54, 0); ctx.lineTo(-58, 15); ctx.lineTo(-44, 3); ctx.fill();
    ctx.fillStyle = '#3e464c';
    roundRect(ctx, -8, 12, 18, 5, 2); ctx.fill();
    ctx.fillStyle = '#b5d6e8'; ctx.fillRect(4, 13, 4, 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.4;
    const b = Math.abs(Math.sin(t * 30)) * 3 + 0.5;
    ctx.beginPath(); ctx.ellipse(-10, 14.5, 0.5, b, 0, 0, 7); ctx.stroke();
    return;
  }
  const big = type === 'bomber';
  const L = big ? 34 : 30;
  // fuselage / hull
  const g = ctx.createLinearGradient(0, -4, 0, 4);
  g.addColorStop(0, big ? '#8e9a8c' : '#c7cdd1'); g.addColorStop(1, big ? '#4f5a4c' : '#7d878e');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(L / 2, 0);
  ctx.quadraticCurveTo(L / 2 - 2, -3.5, L / 4, -3.6);
  ctx.lineTo(-L / 2, -1.6);
  ctx.lineTo(-L / 2 - 1, 0.5);
  ctx.lineTo(L / 4, big ? 2.8 : 4.2);
  ctx.quadraticCurveTo(L / 2 - 1, 3, L / 2, 0);
  ctx.fill();
  // tail
  ctx.beginPath(); ctx.moveTo(-L / 2 + 3, -1.6); ctx.lineTo(-L / 2 - 1, -8); ctx.lineTo(-L / 2 - 3, -8); ctx.lineTo(-L / 2 - 1, -1); ctx.fill();
  // wing (seen edge-on) and engine nacelles
  ctx.fillStyle = big ? '#5f6b5c' : '#9aa3a9';
  ctx.fillRect(-3, big ? -1 : -5.2, 14, 1.4);
  ctx.fillStyle = '#3a3f44';
  roundRect(ctx, 4, big ? -1.8 : -6, 8, 2.6, 1.2); ctx.fill();
  if (!big) { ctx.strokeStyle = '#555'; ctx.lineWidth = 0.4; ctx.beginPath(); ctx.moveTo(6, -4); ctx.lineTo(10, 3); ctx.stroke(); }
  // canopy
  ctx.fillStyle = 'rgba(170,210,230,0.9)';
  ctx.beginPath(); ctx.ellipse(L / 2 - 6, -2.6, 3, 1.4, 0, Math.PI, 0); ctx.fill();
  // propeller disc
  ctx.strokeStyle = 'rgba(30,30,30,0.6)'; ctx.lineWidth = 0.5;
  const p = Math.abs(Math.sin(t * 40)) * 3 + 1;
  ctx.beginPath(); ctx.ellipse(12.4, big ? -0.5 : -4.7, 0.5, p, 0, 0, 7); ctx.stroke();
  // roundel-free recognition stripe
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillRect(-8, -1.6, 1.2, 3.2);
}

// --- small things -----------------------------------------------------------

export function drawDiver(ctx, t, dir) {
  ctx.save();
  ctx.scale(dir, 1);
  ctx.strokeStyle = '#e8d6a8';
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.6;
  // body
  ctx.fillStyle = '#1d2c3a';
  ctx.beginPath(); ctx.ellipse(0, 0, 5, 1.8, 0, 0, 7); ctx.fill();
  // tank
  ctx.fillStyle = '#d9a43a';
  ctx.fillRect(-3.4, -3.1, 5.4, 1.5);
  // head + mask
  ctx.fillStyle = '#1d2c3a';
  ctx.beginPath(); ctx.arc(6, -0.4, 1.8, 0, 7); ctx.fill();
  ctx.fillStyle = '#9fe6ff';
  ctx.fillRect(6.4, -1.2, 1.4, 1);
  // kicking legs with fins
  const k = Math.sin(t * 6) * 1.8;
  ctx.strokeStyle = '#1d2c3a';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-4.5, 0); ctx.lineTo(-9, k); ctx.moveTo(-4.5, 0.4); ctx.lineTo(-9, -k + 0.6); ctx.stroke();
  ctx.fillStyle = '#ffcc33';
  ctx.beginPath(); ctx.ellipse(-10, k, 1.6, 0.6, 0.3, 0, 7); ctx.ellipse(-10, -k + 0.6, 1.6, 0.6, -0.3, 0, 7); ctx.fill();
  // arm
  ctx.strokeStyle = '#1d2c3a';
  ctx.beginPath(); ctx.moveTo(3, 0.6); ctx.lineTo(7.5, 1.6 + Math.sin(t * 3) * 0.6); ctx.stroke();
  ctx.restore();
}

export function drawMine(ctx, m, anchorY, t) {
  ctx.strokeStyle = 'rgba(60,60,55,0.8)';
  ctx.lineWidth = 0.6;
  ctx.setLineDash([1.2, 1]);
  ctx.beginPath(); ctx.moveTo(0, 6); ctx.quadraticCurveTo(Math.sin(t) * 3, (anchorY - m.y) / 2, 0, anchorY - m.y); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#2a2d2b';
  ctx.fillRect(-4, anchorY - m.y - 2, 8, 3);
  const g = ctx.createRadialGradient(-2, -2, 1, 0, 0, 7);
  g.addColorStop(0, '#6e736c'); g.addColorStop(1, '#232623');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
  ctx.strokeStyle = '#3d403b'; ctx.lineWidth = 1.1;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 5.5, Math.sin(a) * 5.5); ctx.lineTo(Math.cos(a) * 8.5, Math.sin(a) * 8.5); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,80,60,' + (0.4 + 0.4 * Math.sin(t * 3)) + ')';
  ctx.beginPath(); ctx.arc(0, -6.8, 0.9, 0, 7); ctx.fill();
}

export function drawCharge(ctx, c) {
  ctx.save();
  ctx.rotate(c.spin);
  if (c.kind === 'dc') {
    ctx.fillStyle = '#2e3236';
    roundRect(ctx, -2.6, -3.4, 5.2, 6.8, 1.2); ctx.fill();
    ctx.fillStyle = '#5a6066';
    ctx.fillRect(-2.6, -1, 5.2, 0.8); ctx.fillRect(-2.6, 1.2, 5.2, 0.8);
  } else if (c.kind === 'bomb') {
    ctx.fillStyle = '#3b3f2e';
    ctx.beginPath(); ctx.ellipse(0, 0, 2.6, 5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#2a2d22';
    ctx.fillRect(-2.6, -6.5, 5.2, 1.2);
  } else {
    ctx.fillStyle = '#383c40';
    ctx.beginPath(); ctx.ellipse(0, 0, 1.4, 3, 0, 0, 7); ctx.fill();
  }
  ctx.restore();
}

export function drawTorpedo(ctx, t) {
  ctx.fillStyle = '#7f8b93';
  ctx.beginPath();
  ctx.moveTo(6, 0);
  ctx.quadraticCurveTo(6, -1.1, 3, -1.1);
  ctx.lineTo(-6, -1.1);
  ctx.lineTo(-6, 1.1);
  ctx.lineTo(3, 1.1);
  ctx.quadraticCurveTo(6, 1.1, 6, 0);
  ctx.fill();
  ctx.fillStyle = '#c33';
  ctx.fillRect(4, -1.1, 1, 2.2);
  ctx.fillStyle = '#b08a4a';
  ctx.beginPath(); ctx.ellipse(-6.8, 0, 0.5, 1.6 * Math.abs(Math.sin(t * 40)) + 0.3, 0, 0, 7); ctx.fill();
}

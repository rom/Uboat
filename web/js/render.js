// Canvas renderer: sky, sea, seabed, vessels, particles, lighting,
// weather, the periscope view and the HUD. Reads the World; never changes it.

import { THEATRES, SHIPS } from './levels.js';
import { t as tr, N_, locale } from './i18n.js';
import { waveY, PERI_MIN, PERI_MAX, FIRE_MAX, TEST_DEPTH, TORP_RANGE, TORP_SPEED, TORP_CLIMB, runDepth, rng } from './world.js';
import { shipSprite, drawSub, drawPlane, drawDiver, drawMine, drawCharge, drawTorpedo, funnelTops, bridgePos, shade } from './sprites.js';

const BASE_H = 540;   // world units visible vertically on a wide screen
const MIN_W = 700;    // ... and at least this many horizontally

export const PALETTES = {
  classic:      { name: N_('Classic'),        hud: '#7fe0ff', accent: '#ffd166', danger: '#ff4d5e', good: '#7dff9b' },
  nightvision:  { name: N_('Night vision'),   hud: '#8dff8d', accent: '#d4ff7a', danger: '#ffe14d', good: '#8dff8d', grade: ['color', '#1d6b1d', 0.62] },
  amber:        { name: N_('Amber CRT'),      hud: '#ffb347', accent: '#ffd88a', danger: '#ff5a3c', good: '#ffe08a', grade: ['color', '#8a5a1a', 0.4] },
  arctic:       { name: N_('Arctic'),         hud: '#bfe9ff', accent: '#ffffff', danger: '#ff6b81', good: '#9cf6d8', grade: ['soft-light', '#5aa0d8', 0.35] },
  noir:         { name: N_('Film noir'),      hud: '#f2f2f2', accent: '#ffffff', danger: '#ff3030', good: '#d0d0d0', grade: ['saturation', '#808080', 1] },
  highcontrast: { name: N_('High contrast'),  hud: '#ffffff', accent: '#ffff00', danger: '#ff2a2a', good: '#00ff66', outline: true },
  colorblind:   { name: N_('Colour-blind safe'), hud: '#56b4e9', accent: '#f0e442', danger: '#e69f00', good: '#009e73' },
};

const QUALITY = {
  low:    { maxPx: 1280 * 720, particles: 500, light: 0.25, rays: 2, snow: 60 },
  medium: { maxPx: 1920 * 1080, particles: 1200, light: 0.35, rays: 4, snow: 120 },
  high:   { maxPx: 2560 * 1440, particles: 2200, light: 0.5, rays: 6, snow: 200 },
  ultra:  { maxPx: 3840 * 2160, particles: 3500, light: 0.5, rays: 7, snow: 280 },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dec = (v) => v.toFixed(1).replace('.', locale() === 'sv-SE' ? ',' : '.');
const lerp = (a, b, t) => a + (b - a) * t;

function mix(c1, c2, t) {
  const a = parseInt(c1.slice(1), 16), b = parseInt(c2.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Sky and light by time of day and weather.
function atmosphere(lv) {
  const T = {
    dawn:  { top: '#1f2b5c', mid: '#8a6aa0', hor: '#ffb487', sun: '#ffd6a0', sunY: -40, sunX: 0.15, amb: 0.78 },
    day:   { top: '#3b7fc4', mid: '#7fb6e0', hor: '#d6ecf5', sun: '#fff6dc', sunY: -210, sunX: 0.7, amb: 1 },
    dusk:  { top: '#17184a', mid: '#a1456a', hor: '#ffae5e', sun: '#ffb070', sunY: -30, sunX: 0.82, amb: 0.7 },
    night: { top: '#01030a', mid: '#06102a', hor: '#132849', sun: '#e8f0ff', sunY: -200, sunX: 0.25, amb: 0.32, moon: true },
  }[lv.time];
  const a = { ...T };
  const w = lv.weather;
  if (w === 'overcast' || w === 'rain' || w === 'storm' || w === 'snow' || w === 'fog') {
    const grey = lv.time === 'night' ? '#0b0f16' : w === 'storm' ? '#4a535c' : w === 'fog' ? '#b9c2c6' : '#8d979e';
    const k = w === 'storm' ? 0.85 : w === 'fog' ? 0.8 : 0.6;
    a.top = mix(a.top, grey, k); a.mid = mix(a.mid, grey, k); a.hor = mix(a.hor, mix(grey, '#ffffff', 0.15), k);
    a.amb *= w === 'storm' ? 0.65 : 0.85;
    a.hideSun = w !== 'overcast' || lv.time === 'night' ? true : false;
  }
  a.night = lv.time === 'night';
  a.dark = lv.time === 'night' ? 0.62 : lv.time === 'dusk' ? 0.22 : lv.time === 'dawn' ? 0.15 : 0;
  if (w === 'storm') a.dark += 0.12;
  return a;
}

export class Renderer {
  constructor(canvas, settings) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.settings = settings;
    this.parts = [];
    this.cam = { x: 0, y: -200, zoom: 1, tx: 0 };
    this.shake = 0;
    this.flash = 0;
    this.time = 0;
    this.lightning = 0;
    this.nextLightning = 6;
    this.messages = [];
    this.light = document.createElement('canvas');
    this.lctx = this.light.getContext('2d');
    this.world = null;
    this.onThunder = null;
    this.pingFlash = 0;
    this.hitFlash = 0;
    this.resize(canvas.clientWidth || 800, canvas.clientHeight || 450, window.devicePixelRatio || 1);
  }

  get q() { return QUALITY[this.settings.quality] || QUALITY.high; }
  get pal() {
    const p = { ...(PALETTES[this.settings.palette] || PALETTES.classic) };
    if (this.settings.hudColor) p.hud = this.settings.hudColor;
    return p;
  }

  resize(cssW, cssH, dpr) {
    let w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
    const max = this.q.maxPx;
    if (w * h > max) { const k = Math.sqrt(max / (w * h)); w = Math.round(w * k); h = Math.round(h * k); }
    this.cv.width = w;
    this.cv.height = h;
    this.W = w; this.H = h;
    this.S = Math.min(h / BASE_H, w / MIN_W);
    this.viewW = w / this.S;
    this.viewH = h / this.S;
    // HUD unit: grows with the screen, readable on phones, large on TVs.
    const cssMin = Math.min(cssW / 1.6, cssH);
    this.u = clamp(cssMin / 820, 0.62, 2.8) * (w / cssW) * (this.settings.hudScale || 1);
    const lk = this.q.light;
    this.light.width = Math.max(1, Math.round(w * lk));
    this.light.height = Math.max(1, Math.round(h * lk));
  }

  setWorld(world) {
    this.world = world;
    this.parts = [];
    this.atm = atmosphere(world.lv);
    const th = THEATRES[world.lv.theatre];
    let water = th.water;
    if (this.atm.night) water = water.map((c) => shade(c, -0.55));
    else if (world.lv.time === 'dusk' || world.lv.weather === 'storm') water = water.map((c) => shade(c, -0.25));
    this.water = water;
    this.theatre = th;
    const r = rng(world.lv.width + world.levelIndex * 31);
    // decorations, generated per level
    this.clouds = [];
    const cloudy = { clear: 4, overcast: 10, rain: 12, storm: 14, fog: 5, snow: 10 }[world.lv.weather];
    for (let i = 0; i < cloudy; i++) this.clouds.push({ x: r() * 4000, y: r.range(-250, -150), s: r.range(0.6, 1.6), p: r.range(0.1, 0.35), seed: Math.floor(r() * 1e6) });
    this.stars = [];
    for (let i = 0; i < 220; i++) this.stars.push({ x: r(), y: r() * 0.9, s: r.range(0.3, 1.3), tw: r() * 6 });
    this.snowf = [];
    for (let i = 0; i < 300; i++) this.snowf.push({ x: r(), y: r(), s: r.range(0.5, 2), v: r.range(0.4, 1) });
    this.motes = [];
    for (let i = 0; i < 160; i++) this.motes.push({ x: r(), y: r(), s: r.range(0.3, 1.2), d: r.range(0.3, 1) });
    this.kelp = [];
    for (let x = 30; x < world.W; x += r.range(25, 90)) if (r() < 0.55) this.kelp.push({ x, h: r.range(20, 70), c: r() < 0.5 ? '#2f6b3c' : '#4c7a2c', p: r() * 6 });
    this.rocks = [];
    for (let x = 0; x < world.W; x += r.range(40, 140)) this.rocks.push({ x, w: r.range(10, 40), h: r.range(5, 18), c: r.range(-0.2, 0.15) });
    this.fish = [];
    for (let i = 0; i < 7; i++) {
      const n = Math.floor(r.range(6, 16)), x = r() * world.W, y = r.range(60, world.lv.seabed - 50);
      const school = { x, y, dir: r() < 0.5 ? -1 : 1, members: [] , c: r.pick(['#c9d8e0', '#e6c36a', '#9fc4d8']) };
      for (let k = 0; k < n; k++) school.members.push({ dx: r.range(-30, 30), dy: r.range(-12, 12), p: r() * 6 });
      this.fish.push(school);
    }
    this.coast = [];
    if (world.lv.theatre === 'kattegat' || world.lv.theatre === 'northsea' || world.lv.theatre === 'southern') {
      for (let x = 0; x < world.W * 0.5 + 2000; x += r.range(60, 160)) this.coast.push({ x, h: r() < 0.25 ? r.range(10, 32) : r.range(0, 6) });
    }
    this.cam.x = clamp(world.sub.x - this.viewW / 2, 0, Math.max(0, world.W - this.viewW));
    this.cam.y = -this.viewH * 0.4;
    this.messages = [];
  }

  // --- events from the world ----------------------------------------------

  handle(e) {
    const w = this.world;
    switch (e.t) {
      case 'explode': this.explosion(e.x, e.y, e.r, e.kind); break;
      case 'splash': this.splash(e.x, e.size || 1); break;
      case 'launch':
        for (let i = 0; i < 14; i++) this.add({ x: e.x, y: e.y, vx: e.dir * (20 + Math.random() * 40), vy: (Math.random() - 0.5) * 12, life: 1.2, size: 1 + Math.random() * 2, type: 'bubble' });
        this.shake = Math.max(this.shake, 0.15);
        break;
      case 'gun': case 'enemyGun':
        this.add({ x: e.x + (e.dir || 0) * 12, y: e.y - 2, vx: 0, vy: -4, life: 0.18, size: 9, type: 'flash' });
        for (let i = 0; i < 6; i++) this.add({ x: e.x, y: e.y - 2, vx: (Math.random() - 0.5) * 18 + (e.dir || 0) * 12, vy: -6 - Math.random() * 6, life: 1.6, size: 4, type: 'smoke', grow: 6 });
        if (e.t === 'gun') this.shake = Math.max(this.shake, 0.12);
        break;
      case 'sunk':
        this.flash = Math.max(this.flash, 0.35);
        for (let i = 0; i < 30; i++) this.add({ x: e.x + (Math.random() - 0.5) * e.len * 0.8, y: -4, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 50, life: 2 + Math.random(), size: 1.5, type: 'debris', grav: 60, rot: Math.random() * 6 });
        break;
      case 'subHit': this.shake = Math.max(this.shake, Math.min(1.2, e.dmg / 25)); this.hitFlash = Math.min(1, this.hitFlash + e.dmg / 40); break;
      case 'nearMiss': this.shake = Math.max(this.shake, e.f * 0.6); break;
      case 'subLost':
        this.shake = 1.5;
        for (let i = 0; i < 80; i++) this.add({ x: e.x + (Math.random() - 0.5) * 50, y: e.y, vx: (Math.random() - 0.5) * 60, vy: -Math.random() * 50, life: 3 + Math.random() * 2, size: 1 + Math.random() * 3, type: 'bubble' });
        break;
      case 'diver':
        for (let i = 0; i < 12; i++) this.add({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, life: 0.8, size: 2, type: 'spark', color: this.pal.good });
        break;
      case 'surface': this.splash(e.x, 1.4); break;
      case 'dive': for (let i = 0; i < 20; i++) this.add({ x: e.x + (Math.random() - 0.5) * 60, y: 2, vx: 0, vy: 6, life: 1.5, size: 2, type: 'bubble' }); break;
      case 'decoy': break;
      case 'ping': if (w && Math.abs(e.x - w.sub.x) < 900) this.pingFlash = 1; break;
      case 'dud': this.add({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.3, size: 6, type: 'flash' }); break;
      case 'planeDown': for (let i = 0; i < 10; i++) this.add({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40, life: 1, size: 3, type: 'fire' }); break;
      case 'settle': for (let i = 0; i < 30; i++) this.add({ x: e.x + (Math.random() - 0.5) * 80, y: e.y, vx: (Math.random() - 0.5) * 20, vy: -Math.random() * 6, life: 3, size: 6, type: 'silt', grow: 6 }); break;
      case 'msg': this.messages.push({ text: e.text, params: e.params, kind: e.kind, t: 0 }); if (this.messages.length > 5) this.messages.shift(); break;
      default:
    }
  }

  add(p) {
    if (this.parts.length >= this.q.particles) {
      if (p.type === 'bubble' || p.type === 'foam' || p.type === 'smoke') return;
      this.parts.shift();
    }
    p.age = 0;
    this.parts.push(p);
  }

  explosion(x, y, r, kind) {
    const under = y > 2;
    const big = r / 50;
    this.shake = Math.max(this.shake, Math.min(1.3, big * (kind === 'sub' ? 1.5 : 0.6)));
    if (kind === 'dc' || kind === 'bomb' || kind === 'mine' || kind === 'hh') this.flash = Math.max(this.flash, 0.15 * big);
    else this.flash = Math.max(this.flash, 0.25 * big);
    if (under) {
      this.add({ x, y, vx: 0, vy: 0, life: 0.7, size: r * 0.9, type: 'shock' });
      this.add({ x, y, vx: 0, vy: 0, life: 0.25, size: r * 0.6, type: 'flash' });
      const n = Math.round(25 * big);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = Math.random() * r * 1.2;
        this.add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 10, life: 1.5 + Math.random() * 2, size: 1 + Math.random() * 3.5, type: 'bubble' });
      }
      // a dome and a spout when it is near the surface
      if (y < r * 1.6) this.spout(x, (1 - y / (r * 1.6)) * big * 1.4);
    } else {
      this.add({ x, y, vx: 0, vy: 0, life: 0.3, size: r * 0.8, type: 'flash' });
      const n = Math.round(30 * big);
      for (let i = 0; i < n; i++) {
        const a = -Math.random() * Math.PI, s = Math.random() * r * 1.3;
        this.add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.6 + Math.random() * 0.7, size: 3 + Math.random() * r * 0.15, type: 'fire', grow: 4, drag: 2 });
      }
      for (let i = 0; i < n * 0.7; i++) {
        this.add({ x: x + (Math.random() - 0.5) * r * 0.5, y: y - Math.random() * 10, vx: (Math.random() - 0.5) * 20, vy: -8 - Math.random() * 20, life: 3 + Math.random() * 3, size: 6 + Math.random() * 6, type: 'smoke', grow: 10 });
      }
      if (y > -40) this.spout(x, big);
    }
    if (kind === 'torpedo' || kind === 'tanker') {
      this.spout(x, big * 1.6);
      for (let i = 0; i < 18 * big; i++) this.add({ x: x + (Math.random() - 0.5) * 20, y: -2, vx: (Math.random() - 0.5) * 50, vy: -40 - Math.random() * 60, life: 1 + Math.random(), size: 2, type: 'debris', grav: 70, rot: Math.random() * 6 });
    }
  }

  spout(x, k) {
    const n = Math.round(40 * k);
    for (let i = 0; i < n; i++) {
      this.add({ x: x + (Math.random() - 0.5) * 18 * k, y: -1, vx: (Math.random() - 0.5) * 26 * k, vy: -(30 + Math.random() * 90) * k, life: 1.4 + Math.random() * 0.8, size: 2 + Math.random() * 4 * k, type: 'spray', grav: 90 });
    }
  }

  splash(x, k) {
    for (let i = 0; i < 14 * k; i++) this.add({ x: x + (Math.random() - 0.5) * 8 * k, y: -1, vx: (Math.random() - 0.5) * 30 * k, vy: -(15 + Math.random() * 40) * k, life: 0.9, size: 1.5 + Math.random() * 2 * k, type: 'spray', grav: 90 });
  }

  // --- per-frame emitters and physics ---------------------------------------

  emitters(dt) {
    const w = this.world;
    const t = this.time;
    const rate = dt * 60;
    for (const sh of w.ships) {
      const c = sh.c;
      if (sh.state === 'sail') {
        // funnel smoke
        if (Math.random() < 0.25 * rate) {
          for (const f of funnelTops(sh.cls, c)) {
            this.add({ x: sh.x + f.x * sh.flip, y: sh.y + f.y, vx: -sh.dir * sh.speed * 0.4 + 4, vy: -6, life: 3.5, size: 2.5, type: 'smoke', grow: 5, color: c.kind === 'escort' ? '#6f7377' : '#3d3a38' });
          }
        }
        // bow wave and wake
        if (Math.random() < 0.6 * rate) {
          const bx = sh.x + sh.dir * c.len * 0.48;
          this.add({ x: bx, y: waveY(bx, t, w.sea) - 1, vx: sh.dir * 8 + (Math.random() - 0.5) * 6, vy: -4 - Math.random() * 6 * (sh.speed / 30), life: 0.6, size: 1.5, type: 'spray', grav: 40 });
          const sx = sh.x - sh.dir * c.len * 0.48;
          this.add({ x: sx, y: waveY(sx, t, w.sea), vx: -sh.dir * 4, vy: 0, life: 4, size: 3 + sh.speed / 15, type: 'foam' });
        }
      }
      if (sh.fire > 0.05 && sh.y < 6) {
        if (Math.random() < sh.fire * 0.9 * rate) {
          const fx = sh.x + (Math.random() - 0.5) * c.len * 0.7;
          this.add({ x: fx, y: sh.y - 6 - Math.random() * 6, vx: (Math.random() - 0.5) * 6, vy: -12 - Math.random() * 10, life: 0.6 + Math.random() * 0.4, size: 3 + Math.random() * 4, type: 'fire', grow: 3, drag: 1 });
          this.add({ x: fx, y: sh.y - 10, vx: (Math.random() - 0.5) * 6 + 3, vy: -10 - Math.random() * 6, life: 4 + Math.random() * 2, size: 5, type: 'smoke', grow: 9, color: '#1c1a19' });
        }
      }
      if (sh.state === 'sinking' && Math.random() < 0.5 * rate) {
        this.add({ x: sh.x + (Math.random() - 0.5) * c.len, y: sh.y + Math.random() * c.draft, vx: 0, vy: -10, life: 2.5, size: 1 + Math.random() * 3, type: 'bubble' });
      }
    }
    // torpedo bubble trails and surface wake
    for (const tp of w.torps) {
      if (Math.random() < 0.9 * rate) this.add({ x: tp.x - tp.dir * 7, y: tp.y + (Math.random() - 0.5) * 2, vx: -tp.dir * 6, vy: -3 - Math.random() * 4, life: 1.3, size: 0.6 + Math.random(), type: 'bubble' });
      if (tp.y < 14 && Math.random() < 0.7 * rate) this.add({ x: tp.x - tp.dir * 10, y: waveY(tp.x, t, w.sea), vx: 0, vy: 0, life: 3, size: 1.8, type: 'foam' });
    }
    const s = w.sub;
    if (s.alive) {
      const sp = Math.abs(s.vx);
      if (s.y > 3 && Math.random() < (0.15 + sp / 60) * rate) this.add({ x: s.x - s.flip * 35, y: s.y + (Math.random() - 0.5) * 3, vx: -s.facing * 10, vy: -3 - Math.random() * 5, life: 1.5, size: 0.6 + Math.random() * 1.3, type: 'bubble' });
      if (s.y <= 3 && Math.random() < (0.3 + sp / 40) * rate) {
        this.add({ x: s.x - s.facing * 32, y: waveY(s.x, t, w.sea), vx: -s.facing * 3, vy: 0, life: 3, size: 2.5, type: 'foam' });
        this.add({ x: s.x + s.facing * 32, y: -1, vx: s.facing * 6, vy: -4 - sp * 0.15, life: 0.5, size: 1.2, type: 'spray', grav: 40 });
      }
      if (s.scopeH > 0.4 && s.y > 3 && sp > 6 && Math.random() < 0.6 * rate) this.add({ x: s.x + 3 * s.flip, y: -0.5, vx: -s.facing * 5, vy: -3, life: 0.6, size: 1, type: 'spray', grav: 30 });
      if (s.hull < 40 && Math.random() < (0.5 - s.hull / 100) * rate) this.add({ x: s.x + (Math.random() - 0.5) * 40, y: s.y - 6, vx: 0, vy: -8, life: 1.5, size: 1, type: 'bubble' });
    }
    for (const d of w.decoys) if (Math.random() < 0.8 * rate) this.add({ x: d.x + (Math.random() - 0.5) * 6, y: d.y, vx: (Math.random() - 0.5) * 10, vy: -8 - Math.random() * 8, life: 2, size: 1 + Math.random() * 2, type: 'bubble' });
    for (const d of w.divers) if (Math.random() < 0.06 * rate) this.add({ x: d.x + d.dir * 7, y: d.y - 2, vx: 0, vy: -6, life: 2, size: 0.8, type: 'bubble' });
    for (const p of w.planes) {
      if (p.state === 'down' && Math.random() < 0.8 * rate) {
        this.add({ x: p.x, y: p.y, vx: 0, vy: -3, life: 2.5, size: 4, type: 'smoke', grow: 6, color: '#222' });
        this.add({ x: p.x, y: p.y, vx: 0, vy: -3, life: 0.4, size: 3, type: 'fire' });
      }
    }
    for (const c of w.charges) if (!c.air && Math.random() < 0.3 * rate) this.add({ x: c.x, y: c.y - 3, vx: 0, vy: -5, life: 1, size: 0.7, type: 'bubble' });
  }

  stepParticles(dt) {
    const w = this.world;
    const t = this.time;
    for (const p of this.parts) {
      p.age += dt;
      if (p.drag) { p.vx *= 1 - p.drag * dt; p.vy *= 1 - p.drag * dt; }
      if (p.grav) p.vy += p.grav * dt;
      if (p.type === 'bubble') {
        p.vy = Math.max(p.vy - 30 * dt, -18 - p.size * 4);
        p.vx *= 1 - dt;
        p.x += Math.sin(p.age * 5 + p.size) * 0.3;
        if (p.y < waveY(p.x, t, w.sea) + 1) p.age = 99;
      } else if (p.type === 'smoke') {
        p.vx += 3 * dt; // wind
      } else if (p.type === 'spray' || p.type === 'debris') {
        if (p.vy > 0 && p.y > waveY(p.x, t, w.sea) + 1) {
          if (p.type === 'debris') { p.grav = 0; p.vy = 3; p.vx *= 0.3; p.type = 'flotsam'; p.life = 6; p.age = 0; }
          else p.age = 99;
        }
      } else if (p.type === 'foam' || p.type === 'flotsam') {
        p.y = waveY(p.x, t, w.sea) + (p.type === 'flotsam' ? 0.5 : 0);
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.grow) p.size += p.grow * dt;
    }
    this.parts = this.parts.filter((p) => p.age < p.life);
  }

  // --- main draw ---------------------------------------------------------------

  draw(dt, opts = {}) {
    const w = this.world;
    if (!w) return;
    this.time += dt;
    const ctx = this.ctx;
    const s = w.sub;
    if (!opts.paused) {
      this.emitters(dt);
      this.stepParticles(dt);
      this.shake = Math.max(0, this.shake - dt * 2.2);
      this.flash = Math.max(0, this.flash - dt * 2.5);
      this.pingFlash = Math.max(0, this.pingFlash - dt * 1.5);
      this.hitFlash = Math.max(0, this.hitFlash - dt * 1.8);
      for (const m of this.messages) m.t += dt;
      this.messages = this.messages.filter((m) => m.t < (m.kind === 'title' ? 4.5 : 3.6));
      if (w.lv.weather === 'storm') {
        this.nextLightning -= dt;
        this.lightning = Math.max(0, this.lightning - dt * 3);
        if (this.nextLightning <= 0) {
          this.lightning = 1;
          this.lightningX = Math.random();
          this.nextLightning = 5 + Math.random() * 10;
          if (this.onThunder) this.onThunder();
        }
      }
    }

    // camera
    const scope = s.scopeH > 0.02 && s.scope && !opts.attract;
    const zoom = scope ? 1 + s.scopeH * 1.7 : 1;
    this.cam.zoom = zoom;
    const vw = this.viewW / zoom, vh = this.viewH / zoom;
    let tx, ty;
    if (scope) {
      const tgt = w.target;
      tx = (tgt ? tgt.x : s.x + s.facing * 300) - vw / 2;
      ty = -vh * 0.47 + 4;
      this.cam.x = lerp(this.cam.x, tx, Math.min(1, dt * 4));
      this.cam.y = ty;
    } else {
      this.cam.tx = lerp(this.cam.tx, s.facing * this.viewW * 0.16, Math.min(1, dt * 1.2));
      tx = s.x - vw / 2 + this.cam.tx;
      const maxY = Math.max(w.lv.seabed + 110 - vh, -vh * 0.4);
      ty = clamp(s.y - vh * 0.5, -vh * 0.42, maxY);
      this.cam.x = lerp(this.cam.x, tx, Math.min(1, dt * 5));
      this.cam.y = lerp(this.cam.y, ty, Math.min(1, dt * 3));
    }
    this.cam.x = clamp(this.cam.x, -60, Math.max(-60, w.W + 60 - vw));
    const k = this.S * zoom;
    const shakeAmt = this.settings.reduceMotion ? 0 : this.shake * (this.settings.shake ?? 1) * 6 * this.S;
    const sx = (Math.random() - 0.5) * shakeAmt, sy = (Math.random() - 0.5) * shakeAmt;
    const view = { x0: this.cam.x, y0: this.cam.y, x1: this.cam.x + vw, y1: this.cam.y + vh, k };
    this.view = view;
    const toWorld = () => ctx.setTransform(k, 0, 0, k, -this.cam.x * k + sx, -this.cam.y * k + sy);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawSky(ctx, view);
    toWorld();
    this.drawFarAbove(ctx, view);
    this.drawUnderwater(ctx, view);
    this.drawSeabed(ctx, view);
    this.drawUnderObjects(ctx, view);
    this.drawShips(ctx, view);
    this.drawSurface(ctx, view);
    this.drawParticles(ctx, view, false);
    this.drawPlanes(ctx, view);
    this.drawParticles(ctx, view, true);
    if (!scope && !opts.attract) this.drawAttackAids(ctx, view);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawDepthShade(ctx, view, toWorld);
    this.drawLighting(ctx, view);
    this.drawWeather(ctx, view);
    if (scope) this.drawScopeSea(ctx, view);
    this.drawGrade(ctx);
    if (scope) this.drawPeriscope(ctx);
    this.drawPost(ctx);
    if (!opts.attract && !opts.noHud) this.drawHud(ctx, scope, opts.paused);
  }

  drawSky(ctx, v) {
    const a = this.atm;
    const k = v.k;
    const horizonPx = (0 - v.y0) * k;
    const topPx = (-280 - v.y0) * k;
    const g = ctx.createLinearGradient(0, topPx, 0, horizonPx);
    g.addColorStop(0, a.top);
    g.addColorStop(0.6, a.mid);
    g.addColorStop(1, a.hor);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, Math.max(0, horizonPx + 4));
    if (horizonPx < 0) return;
    // stars and aurora
    if (a.night && this.world.lv.weather !== 'storm' && this.world.lv.weather !== 'fog') {
      for (const st of this.stars) {
        const y = topPx + st.y * (horizonPx - topPx) * 0.95;
        const x = ((st.x * this.W * 1.3 - v.x0 * k * 0.02) % this.W + this.W) % this.W;
        ctx.globalAlpha = (0.5 + 0.5 * Math.sin(this.time * 2 + st.tw)) * (1 - st.y * 0.7);
        ctx.fillStyle = '#e8eeff';
        ctx.fillRect(x, y, st.s * this.u, st.s * this.u);
      }
      ctx.globalAlpha = 1;
      if (this.world.lv.theatre === 'arctic') {
        ctx.globalCompositeOperation = 'lighter';
        for (let b = 0; b < 3; b++) {
          ctx.beginPath();
          for (let i = 0; i <= 40; i++) {
            const x = (i / 40) * this.W;
            const y = topPx + (horizonPx - topPx) * (0.25 + b * 0.08) + Math.sin(i * 0.4 + this.time * 0.3 + b) * 30 * this.u;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.lineTo(this.W, horizonPx * 0.2); ctx.lineTo(0, horizonPx * 0.2);
          const ag = ctx.createLinearGradient(0, topPx, 0, horizonPx);
          ag.addColorStop(0, 'rgba(60,255,160,0)');
          ag.addColorStop(0.35, `rgba(${b === 1 ? '140,80,255' : '60,255,160'},0.12)`);
          ag.addColorStop(0.6, 'rgba(60,255,160,0)');
          ctx.fillStyle = ag;
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    // sun or moon (fixed in the sky, slight parallax)
    if (!a.hideSun) {
      const sx = this.W * a.sunX - v.x0 * k * 0.01;
      const sy = (a.sunY - v.y0) * k;
      const r = (a.moon ? 14 : 22) * k;
      const glow = ctx.createRadialGradient(sx, sy, r * 0.3, sx, sy, r * 7);
      glow.addColorStop(0, rgba(a.sun, a.moon ? 0.35 : 0.6));
      glow.addColorStop(1, rgba(a.sun, 0));
      ctx.fillStyle = glow;
      ctx.fillRect(sx - r * 7, sy - r * 7, r * 14, r * 14);
      ctx.fillStyle = a.sun;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
      if (a.moon) {
        ctx.fillStyle = 'rgba(150,160,190,0.35)';
        ctx.beginPath(); ctx.arc(sx - r * 0.3, sy - r * 0.2, r * 0.25, 0, 7); ctx.arc(sx + r * 0.35, sy + r * 0.3, r * 0.18, 0, 7); ctx.fill();
      }
    }
    // clouds
    for (const c of this.clouds) {
      const cw = 260 * c.s * k;
      const x = (((c.x - v.x0 * c.p) * k) % (this.W + cw * 2) + this.W + cw * 2) % (this.W + cw * 2) - cw;
      const y = (c.y - v.y0) * k;
      this.cloud(ctx, x, y, cw, c.seed);
    }
    if (this.lightning > 0) {
      ctx.fillStyle = `rgba(220,230,255,${this.lightning * 0.5})`;
      ctx.fillRect(0, 0, this.W, horizonPx);
      if (this.lightning > 0.7) {
        ctx.strokeStyle = `rgba(255,255,255,${this.lightning})`;
        ctx.lineWidth = 2 * this.u;
        ctx.beginPath();
        let x = this.lightningX * this.W, y = topPx + 30;
        ctx.moveTo(x, y);
        const r = rng(Math.floor(this.lightningX * 1e6));
        while (y < horizonPx) { x += (r() - 0.5) * 60 * this.u; y += r() * 40 * this.u; ctx.lineTo(x, y); }
        ctx.stroke();
      }
    }
  }

  cloud(ctx, x, y, w, seed) {
    const a = this.atm;
    const r = rng(seed);
    const dark = this.world.lv.weather === 'storm' || a.night;
    const base = a.night ? '#1a2234' : dark ? '#5d666e' : this.world.lv.time === 'dusk' ? '#ffb38a' : this.world.lv.time === 'dawn' ? '#f4c6b0' : '#ffffff';
    for (let i = 0; i < 9; i++) {
      const cx = x + r() * w, cy = y + (r() - 0.5) * w * 0.12, rr = w * (0.12 + r() * 0.16);
      const g = ctx.createRadialGradient(cx, cy - rr * 0.3, rr * 0.1, cx, cy, rr);
      g.addColorStop(0, rgba(base, dark ? 0.75 : 0.85));
      g.addColorStop(1, rgba(base, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    }
  }

  drawFarAbove(ctx, v) {
    // distant coastline with a lighthouse or two
    if (this.coast.length) {
      const p = 0.35;
      ctx.fillStyle = this.atm.night ? '#070b14' : mix(this.atm.hor, '#2d3d44', 0.45);
      ctx.beginPath();
      const off = v.x0 * (1 - p);
      ctx.moveTo(v.x0, 0);
      for (const c of this.coast) {
        const x = c.x + off;
        if (x < v.x0 - 200 || x > v.x1 + 200) continue;
        ctx.lineTo(x, -c.h - 3);
      }
      ctx.lineTo(v.x1, 0);
      ctx.fill();
    }
    // horizon haze line
    const hg = ctx.createLinearGradient(0, -30, 0, 0);
    hg.addColorStop(0, rgba(this.atm.hor, 0));
    hg.addColorStop(1, rgba(this.atm.hor, 0.5));
    ctx.fillStyle = hg;
    ctx.fillRect(v.x0, -30, v.x1 - v.x0, 30);
    // star shells
    for (const f of this.world.flares) {
      ctx.fillStyle = '#fffbe0';
      ctx.beginPath(); ctx.arc(f.x, f.y, 2.2, 0, 7); ctx.fill();
      const g = ctx.createRadialGradient(f.x, f.y, 1, f.x, f.y, 40);
      g.addColorStop(0, 'rgba(255,250,210,0.8)'); g.addColorStop(1, 'rgba(255,250,210,0)');
      ctx.fillStyle = g;
      ctx.fillRect(f.x - 40, f.y - 40, 80, 80);
      ctx.strokeStyle = 'rgba(200,200,200,0.4)'; ctx.lineWidth = 0.4;
      ctx.beginPath(); ctx.moveTo(f.x, f.y - 2); ctx.lineTo(f.x, f.y - 14); ctx.stroke();
    }
  }

  wavePath(ctx, v, close) {
    const w = this.world, t = this.time;
    const step = Math.max(2, 6 / Math.max(1, v.k / this.S));
    ctx.beginPath();
    ctx.moveTo(v.x0 - 10, close);
    for (let x = Math.floor(v.x0 / step) * step - step; x <= v.x1 + step; x += step) ctx.lineTo(x, waveY(x, t, w.sea));
    ctx.lineTo(v.x1 + 10, close);
    ctx.closePath();
  }

  drawUnderwater(ctx, v) {
    const w = this.world;
    const bottom = Math.max(v.y1, w.lv.seabed + 150);
    const g = ctx.createLinearGradient(0, 0, 0, Math.max(500, w.lv.seabed + 100));
    g.addColorStop(0, this.water[0]);
    g.addColorStop(0.45, this.water[1]);
    g.addColorStop(1, this.water[2]);
    ctx.fillStyle = g;
    this.wavePath(ctx, v, bottom);
    ctx.fill();
    // light shafts
    if (!this.atm.night && v.y0 < 300) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const n = this.q.rays;
      for (let i = 0; i < n; i++) {
        const span = (v.x1 - v.x0);
        const x = v.x0 + ((i / n) * span + Math.sin(this.time * 0.15 + i * 1.7) * 60 - v.x0 * 0.15 % span + span) % span;
        const wd = 25 + (i % 3) * 18;
        const rg = ctx.createLinearGradient(0, 0, 0, 260);
        const al = 0.07 * this.atm.amb * (0.6 + 0.4 * Math.sin(this.time * 0.5 + i));
        rg.addColorStop(0, `rgba(200,240,255,${al})`);
        rg.addColorStop(1, 'rgba(200,240,255,0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.moveTo(x, 0); ctx.lineTo(x + wd, 0); ctx.lineTo(x + wd * 2.2 + 70, 260); ctx.lineTo(x + 70, 260);
        ctx.fill();
      }
      // caustic shimmer under the surface
      ctx.strokeStyle = `rgba(220,250,255,${0.08 * this.atm.amb})`;
      ctx.lineWidth = 0.8;
      for (let j = 0; j < 3; j++) {
        ctx.beginPath();
        for (let x = Math.floor(v.x0 / 8) * 8; x < v.x1; x += 8) {
          const y = 6 + j * 7 + Math.sin(x * 0.05 + this.time * 2 + j) * 2 + Math.sin(x * 0.13 - this.time * 1.4) * 1.5;
          if (x === Math.floor(v.x0 / 8) * 8) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    // thermocline
    if (w.lv.thermo && w.lv.thermo > v.y0 && w.lv.thermo < v.y1) {
      const tg = ctx.createLinearGradient(0, w.lv.thermo - 12, 0, w.lv.thermo + 12);
      tg.addColorStop(0, 'rgba(120,200,255,0)');
      tg.addColorStop(0.5, 'rgba(120,200,255,0.07)');
      tg.addColorStop(1, 'rgba(120,200,255,0)');
      ctx.fillStyle = tg;
      ctx.fillRect(v.x0, w.lv.thermo - 12, v.x1 - v.x0, 24);
      ctx.strokeStyle = 'rgba(140,210,255,0.12)';
      ctx.setLineDash([6, 8]);
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      for (let x = Math.floor(v.x0 / 10) * 10; x < v.x1; x += 10) {
        const y = w.lv.thermo + Math.sin(x * 0.01 + this.time * 0.4) * 3;
        if (x === Math.floor(v.x0 / 10) * 10) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // marine snow (parallax)
    ctx.fillStyle = 'rgba(220,235,240,0.35)';
    const span = v.x1 - v.x0, hs = v.y1 - Math.max(0, v.y0);
    if (hs > 0) {
      for (const m of this.motes) {
        const x = v.x0 + (((m.x * span - v.x0 * (m.d - 1) * 0.3 + this.time * 2 * m.d) % span) + span) % span;
        const y = Math.max(0, v.y0) + (((m.y * hs + this.time * 3 * m.d) % hs) + hs) % hs;
        ctx.fillRect(x, y, m.s, m.s);
      }
    }
    // fish
    for (const sc of this.fish) {
      sc.x += sc.dir * 6 * (1 / 60);
      if (sc.x < 50 || sc.x > w.W - 50) sc.dir = -sc.dir;
      if (sc.x < v.x0 - 60 || sc.x > v.x1 + 60) continue;
      ctx.fillStyle = sc.c;
      ctx.globalAlpha = 0.65;
      for (const f of sc.members) {
        const fx = sc.x + f.dx + Math.sin(this.time + f.p) * 4, fy = sc.y + f.dy + Math.cos(this.time * 0.8 + f.p) * 3;
        ctx.beginPath();
        ctx.ellipse(fx, fy, 3, 1.1, 0, 0, 7);
        ctx.moveTo(fx - sc.dir * 2.8, fy); ctx.lineTo(fx - sc.dir * 5, fy - 1.5); ctx.lineTo(fx - sc.dir * 5, fy + 1.5);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  drawSeabed(ctx, v) {
    const w = this.world;
    const x0 = Math.floor(v.x0 / 40) * 40 - 40, x1 = v.x1 + 40;
    if (w.lv.seabed - 80 > v.y1) return;
    // far ridge
    ctx.fillStyle = rgba(shade(this.water[2], 0.05), 0.8);
    ctx.beginPath();
    ctx.moveTo(v.x0, v.y1 + 10);
    for (let x = v.x0 - 20; x <= v.x1 + 20; x += 30) ctx.lineTo(x, w.seabed(x * 0.6 + v.x0 * 0.4) - 40 + Math.sin(x * 0.01) * 20);
    ctx.lineTo(v.x1 + 20, v.y1 + 10);
    ctx.fill();
    // wrecks rest on the bottom
    for (const sh of w.wrecks) {
      if (sh.x + sh.c.len < v.x0 || sh.x - sh.c.len > v.x1) continue;
      this.blitShip(ctx, sh, 0.35, true);
    }
    // ground
    const sand = this.theatre === THEATRES.southern ? '#b59a6a' : this.theatre === THEATRES.arctic ? '#6d7a80' : '#6d6450';
    const g = ctx.createLinearGradient(0, w.lv.seabed - 70, 0, w.lv.seabed + 120);
    g.addColorStop(0, shade(sand, this.atm.night ? -0.6 : -0.25));
    g.addColorStop(1, shade(sand, -0.8));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0, v.y1 + 50);
    for (let x = x0; x <= x1; x += 10) ctx.lineTo(x, w.seabed(x));
    ctx.lineTo(x1, v.y1 + 50);
    ctx.fill();
    ctx.strokeStyle = rgba(shade(sand, 0.2), 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 10) { if (x === x0) ctx.moveTo(x, w.seabed(x)); else ctx.lineTo(x, w.seabed(x)); }
    ctx.stroke();
    for (const r of this.rocks) {
      if (r.x < v.x0 - 50 || r.x > v.x1 + 50) continue;
      const y = w.seabed(r.x);
      ctx.fillStyle = shade('#4a4f52', r.c - (this.atm.night ? 0.5 : 0));
      ctx.beginPath(); ctx.ellipse(r.x, y + 2, r.w / 2, r.h, 0, Math.PI, 0); ctx.fill();
    }
    // kelp
    ctx.lineCap = 'round';
    for (const k of this.kelp) {
      if (k.x < v.x0 - 30 || k.x > v.x1 + 30) continue;
      const y = w.seabed(k.x);
      ctx.strokeStyle = this.atm.night ? shade(k.c, -0.5) : k.c;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(k.x, y);
      const sw = Math.sin(this.time * 0.8 + k.p) * 8;
      ctx.bezierCurveTo(k.x + sw, y - k.h * 0.33, k.x - sw, y - k.h * 0.66, k.x + sw * 0.6, y - k.h);
      ctx.stroke();
    }
  }

  drawUnderObjects(ctx, v) {
    const w = this.world;
    const t = this.time;
    for (const m of w.mines) {
      if (m.x < v.x0 - 30 || m.x > v.x1 + 30) continue;
      ctx.save(); ctx.translate(m.x + Math.sin(m.phase * 0.6) * 1.5, m.y); drawMine(ctx, m, m.anchor, m.phase); ctx.restore();
    }
    for (const d of w.divers) {
      if (d.x < v.x0 - 30 || d.x > v.x1 + 30) continue;
      const g = ctx.createRadialGradient(d.x, d.y, 2, d.x, d.y, 18);
      g.addColorStop(0, rgba(this.pal.good, 0.25)); g.addColorStop(1, rgba(this.pal.good, 0));
      ctx.fillStyle = g;
      ctx.fillRect(d.x - 18, d.y - 18, 36, 36);
      ctx.save(); ctx.translate(d.x, d.y); drawDiver(ctx, t + d.phase, d.dir); ctx.restore();
    }
    for (const d of w.decoys) {
      ctx.fillStyle = `rgba(200,240,255,${0.5 * (1 - d.t / d.life)})`;
      ctx.beginPath(); ctx.arc(d.x, d.y, 3 + d.t * 1.5, 0, 7); ctx.fill();
    }
    for (const tp of w.torps) {
      ctx.save(); ctx.translate(tp.x, tp.y); ctx.scale(tp.dir, 1); drawTorpedo(ctx, t); ctx.restore();
    }
    for (const c of w.charges) {
      ctx.save(); ctx.translate(c.x, c.y); drawCharge(ctx, c); ctx.restore();
    }
    const s = w.sub;
    if (s.alive || w.state === 'dying') {
      ctx.save();
      const bob = s.y < 3 ? waveY(s.x, t, w.sea) * 0.8 : 0;
      ctx.translate(s.x, s.y + bob + (s.alive ? 0 : w.stateT * 12));
      ctx.rotate(s.pitch * s.flip + (s.alive ? 0 : w.stateT * 0.12));
      ctx.scale(s.flip || 0.02, 1);
      if (s.invuln > 0 && Math.floor(t * 10) % 2 === 0) ctx.globalAlpha = 0.5;
      // a soft rim light so the boat reads in dark water
      const rim = ctx.createRadialGradient(0, -3, 6, 0, -3, 46);
      rim.addColorStop(0, rgba(this.settings.subColor || '#9fb4c2', 0.18));
      rim.addColorStop(1, rgba(this.settings.subColor || '#9fb4c2', 0));
      ctx.fillStyle = rim;
      ctx.fillRect(-46, -49, 92, 92);
      drawSub(ctx, { color: this.settings.subColor || '#5f6b73', scopeH: s.scopeH, time: t, speed: s.vx, pitch: s.pitch, hull: s.hull, light: this.atm.night && s.y < 3, label: 'U-' + (w.levelIndex + 1) });
      ctx.restore();
    }
  }

  // tinted returns the sprite darkened (for sinking hulls and wrecks). The
  // tint is applied on a scratch canvas: source-atop on the main canvas
  // would darken the sky and water behind the sprite's box too.
  tinted(sp, darkness) {
    if (darkness <= 0) return sp.canvas;
    const c = this.tintCanvas || (this.tintCanvas = document.createElement('canvas'));
    if (c.width < sp.canvas.width || c.height < sp.canvas.height) {
      c.width = Math.max(c.width, sp.canvas.width);
      c.height = Math.max(c.height, sp.canvas.height);
    }
    const t = c.getContext('2d');
    t.globalCompositeOperation = 'copy';
    t.drawImage(sp.canvas, 0, 0);
    t.globalCompositeOperation = 'source-atop';
    t.fillStyle = `rgba(5,20,28,${darkness})`;
    t.fillRect(0, 0, sp.canvas.width, sp.canvas.height);
    t.globalCompositeOperation = 'source-over';
    return c;
  }

  blitShip(ctx, sh, darkness, wreck) {
    const sp = shipSprite(sh.cls, sh.c, this.view.k, this.atm.night && !wreck);
    const img = this.tinted(sp, darkness);
    const iw = sp.canvas.width, ih = sp.canvas.height;
    ctx.save();
    const w = this.world;
    const wave = sh.state === 'sail' ? waveY(sh.x, this.time, w.sea) * 0.7 : 0;
    const slope = sh.state === 'sail' ? (waveY(sh.x + 20, this.time, w.sea) - waveY(sh.x - 20, this.time, w.sea)) / 40 * 0.5 : 0;
    ctx.translate(sh.x, sh.y + wave);
    ctx.rotate(sh.tilt + slope + (wreck ? 0.06 * sh.sinkDir : sh.roll));
    ctx.scale(Math.abs(sh.flip) < 0.05 ? 0.05 * Math.sign(sh.flip || 1) : sh.flip, 1);
    if (sh.broken && sh.state !== 'sail') {
      // broken back: draw two halves with a gap and opposite tilt
      const gap = Math.min(10, sh.sinkT * 2);
      for (const half of [-1, 1]) {
        ctx.save();
        ctx.translate(half * gap, 0);
        ctx.rotate(half * Math.min(0.2, sh.sinkT * 0.02));
        ctx.beginPath();
        ctx.rect(half < 0 ? -sp.ox : 0, -sp.oy, sp.ox, sp.h);
        ctx.clip();
        ctx.drawImage(img, 0, 0, iw, ih, -sp.ox, -sp.oy, sp.w, sp.h);
        ctx.restore();
      }
    } else {
      ctx.drawImage(img, 0, 0, iw, ih, -sp.ox, -sp.oy, sp.w, sp.h);
    }
    ctx.restore();
  }

  drawShips(ctx, v) {
    const w = this.world;
    for (const sh of w.ships) {
      if (sh.x + sh.c.len < v.x0 || sh.x - sh.c.len > v.x1) continue;
      this.blitShip(ctx, sh, sh.state === 'sinking' ? Math.min(0.6, sh.y / 80) : 0, false);
      // target highlight
      if (sh === w.target && sh.state === 'sail' && this.settings.showTarget !== false) {
        ctx.strokeStyle = rgba(this.pal.accent, 0.55 + 0.25 * Math.sin(this.time * 6));
        ctx.lineWidth = 1 / (v.k / this.S);
        const hw = sh.c.len / 2 + 6, top = -sh.c.height - 6;
        ctx.beginPath();
        for (const [cx, cy, dx, dy] of [[-hw, top, 1, 1], [hw, top, -1, 1], [-hw, sh.c.draft + 4, 1, -1], [hw, sh.c.draft + 4, -1, -1]]) {
          ctx.moveTo(sh.x + cx + dx * 8, cy); ctx.lineTo(sh.x + cx, cy); ctx.lineTo(sh.x + cx, cy + dy * 8);
        }
        ctx.stroke();
      }
    }
  }

  drawSurface(ctx, v) {
    const w = this.world;
    // translucent water in front of hulls, so the submerged part looks wet
    const g = ctx.createLinearGradient(0, -6, 0, 30);
    g.addColorStop(0, rgba(this.water[0], 0.55));
    g.addColorStop(1, rgba(this.water[0], 0.0));
    ctx.fillStyle = g;
    this.wavePath(ctx, v, 30);
    ctx.fill();
    // ice floes
    for (const f of w.ice) {
      if (f.x + f.w < v.x0 || f.x > v.x1) continue;
      const y = waveY(f.x + f.w / 2, this.time, w.sea) * 0.4;
      const ig = ctx.createLinearGradient(0, y - 4, 0, y + f.h);
      ig.addColorStop(0, '#f4fbff'); ig.addColorStop(0.3, '#cfe6f2'); ig.addColorStop(1, 'rgba(120,180,210,0.6)');
      ctx.fillStyle = ig;
      const r = rng(Math.floor(f.seed * 1e6));
      ctx.beginPath();
      ctx.moveTo(f.x, y);
      for (let i = 1; i < 8; i++) ctx.lineTo(f.x + (f.w * i) / 8, y - 2 - r() * 3);
      ctx.lineTo(f.x + f.w, y);
      for (let i = 7; i > 0; i--) ctx.lineTo(f.x + (f.w * i) / 8, y + f.h * (0.6 + r() * 0.5));
      ctx.closePath();
      ctx.fill();
    }
    // surface line with a foam highlight
    const t = this.time;
    const step = Math.max(2, 6 / Math.max(1, v.k / this.S));
    ctx.beginPath();
    for (let x = Math.floor(v.x0 / step) * step - step; x <= v.x1 + step; x += step) {
      const y = waveY(x, t, w.sea);
      if (x < v.x0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(mix(this.water[0], '#ffffff', 0.6), this.atm.night ? 0.35 : 0.7);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // whitecaps in rough weather
    if (w.sea > 0.55) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let x = Math.floor(v.x0 / 37) * 37; x < v.x1; x += 37) {
        const y = waveY(x, t, w.sea), y2 = waveY(x + 3, t, w.sea);
        if (y < y2 - 0.25 * w.sea) { ctx.beginPath(); ctx.ellipse(x, y, 5 * w.sea, 1, 0, 0, 7); ctx.fill(); }
      }
    }
    // sun / moon glitter path
    if (!this.atm.hideSun) {
      ctx.fillStyle = rgba(this.atm.sun, 0.35);
      const cx = v.x0 + (v.x1 - v.x0) * this.atm.sunX;
      for (let i = 0; i < 40; i++) {
        const x = cx + Math.sin(i * 12.9 + Math.floor(t * 3 + i)) * 90;
        ctx.fillRect(x, waveY(x, t, w.sea) + 1 + (i % 4), 4 + (i % 3) * 2, 0.6);
      }
    }
  }

  drawPlanes(ctx, v) {
    const w = this.world;
    for (const p of w.planes) {
      if (p.x < v.x0 - 80 || p.x > v.x1 + 80) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot || 0);
      ctx.scale(Math.abs(p.flip) < 0.05 ? 0.05 : p.flip, 1);
      drawPlane(ctx, p.type, this.time);
      ctx.restore();
      if (p.mode === 'attack' && Math.floor(this.time * 4) % 2 === 0) {
        ctx.fillStyle = rgba(this.pal.danger, 0.9);
        ctx.beginPath(); ctx.arc(p.x, p.y - 12, 1.6, 0, 7); ctx.fill();
      }
    }
    for (const sh of w.shells) {
      ctx.fillStyle = sh.own ? '#ffe9a0' : '#ffb080';
      ctx.fillRect(sh.x - 1, sh.y - 1, 2, 2);
      ctx.strokeStyle = sh.own ? 'rgba(255,233,160,0.4)' : 'rgba(255,176,128,0.4)';
      ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(sh.x - sh.vx * 0.03, sh.y - sh.vy * 0.03); ctx.stroke();
    }
  }

  drawParticles(ctx, v, additive) {
    for (const p of this.parts) {
      if (p.x < v.x0 - 50 || p.x > v.x1 + 50 || p.y < v.y0 - 50 || p.y > v.y1 + 50) continue;
      const f = p.age / p.life;
      const isAdd = p.type === 'fire' || p.type === 'flash' || p.type === 'spark';
      if (isAdd !== additive) continue;
      switch (p.type) {
        case 'bubble':
          ctx.strokeStyle = `rgba(210,240,255,${0.6 * (1 - f)})`;
          ctx.lineWidth = 0.4;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.stroke();
          ctx.fillStyle = `rgba(255,255,255,${0.5 * (1 - f)})`;
          ctx.fillRect(p.x - p.size * 0.4, p.y - p.size * 0.5, p.size * 0.35, p.size * 0.35);
          break;
        case 'smoke': {
          const c = p.color || '#555a5e';
          ctx.fillStyle = rgba(this.atm.night ? shade(c, -0.5) : c, 0.38 * (1 - f) * Math.min(1, p.age * 4));
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
          break;
        }
        case 'fire': {
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          g.addColorStop(0, `rgba(255,240,180,${0.9 * (1 - f)})`);
          g.addColorStop(0.4, `rgba(255,140,40,${0.7 * (1 - f)})`);
          g.addColorStop(1, 'rgba(200,40,10,0)');
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = g;
          ctx.fillRect(p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
          ctx.globalCompositeOperation = 'source-over';
          break;
        }
        case 'flash': {
          const r = p.size * (0.6 + f);
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
          g.addColorStop(0, `rgba(255,255,240,${1 - f})`);
          g.addColorStop(1, 'rgba(255,220,150,0)');
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = g;
          ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
          ctx.globalCompositeOperation = 'source-over';
          break;
        }
        case 'spark':
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = rgba(p.color || '#ffffff', 1 - f);
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
          ctx.globalCompositeOperation = 'source-over';
          break;
        case 'shock':
          ctx.strokeStyle = `rgba(230,250,255,${0.7 * (1 - f)})`;
          ctx.lineWidth = 2.5 * (1 - f) + 0.3;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.2 + f), 0, 7); ctx.stroke();
          break;
        case 'spray':
          ctx.fillStyle = `rgba(235,248,255,${0.85 * (1 - f * f)})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - f * 0.3), 0, 7); ctx.fill();
          break;
        case 'foam':
          ctx.fillStyle = `rgba(240,250,255,${0.5 * (1 - f)})`;
          ctx.beginPath(); ctx.ellipse(p.x, p.y, p.size * (1 + f * 2), 0.9, 0, 0, 7); ctx.fill();
          break;
        case 'debris': case 'flotsam':
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate((p.rot || 0) + p.age * 3);
          ctx.fillStyle = p.type === 'flotsam' ? `rgba(60,45,30,${1 - f})` : '#3a3029';
          ctx.fillRect(-p.size, -p.size * 0.4, p.size * 2, p.size * 0.8);
          ctx.restore();
          break;
        case 'silt':
          ctx.fillStyle = `rgba(120,110,90,${0.25 * (1 - f)})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
          break;
        default:
      }
    }
  }

  // Dashed torpedo track and solution colouring (aim assist).
  drawAttackAids(ctx, v) {
    const w = this.world, s = w.sub;
    if (!s.alive || s.y > FIRE_MAX || this.settings.aimAid === false) return;
    const assist = w.diff.assist;
    const y0 = Math.max(2.5, s.y + 2);
    const y = runDepth(w.target);
    const x0 = s.x + s.facing * 36;
    const len = TORP_RANGE;
    const climbX = Math.abs(y0 - y) / TORP_CLIMB * TORP_SPEED;
    const sol = w.target ? w.solution(w.target) : null;
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.lineDashOffset = -this.time * 20;
    ctx.lineWidth = 0.8 / (v.k / this.S);
    let col = rgba(this.pal.hud, 0.35);
    if (assist >= 1 && sol) col = sol.hit ? rgba(this.pal.good, 0.6) : rgba(this.pal.danger, 0.45);
    ctx.strokeStyle = col;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + s.facing * climbX, y); ctx.lineTo(x0 + s.facing * len, y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = rgba(this.pal.hud, 0.35);
    for (let i = 1; i <= 4; i++) {
      const x = x0 + s.facing * len * i / 4;
      ctx.beginPath(); ctx.moveTo(x, y - 2); ctx.lineTo(x, y + 2); ctx.stroke();
    }
    if (assist >= 2 && sol && sol.t > 0) {
      // ghost of the target where the torpedo will meet it
      const tg = w.target;
      const gx = tg.x + tg.dir * tg.speed * sol.t;
      ctx.strokeStyle = sol.hit ? rgba(this.pal.good, 0.7) : rgba(this.pal.danger, 0.6);
      ctx.setLineDash([2, 3]);
      ctx.strokeRect(gx - tg.c.len / 2, -tg.c.height * 0.5, tg.c.len, tg.c.height * 0.5 + tg.c.draft);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  drawDepthShade(ctx, v, toWorld) {
    // gradual darkness with depth; the deep is dark but never black
    const k = v.k;
    const top = (0 - v.y0) * k;
    const g = ctx.createLinearGradient(0, top, 0, (520 - v.y0) * k);
    g.addColorStop(0, 'rgba(0,8,16,0)');
    g.addColorStop(1, `rgba(0,8,16,${this.atm.night ? 0.35 : 0.45})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.max(0, top), this.W, this.H);
    void toWorld;
  }

  // Night and dusk: a darkness mask with holes for every light source.
  drawLighting(ctx, v) {
    const dark = this.atm.dark - this.lightning * 0.5;
    if (dark <= 0.02) return;
    const w = this.world;
    const L = this.lctx, lk = this.light.width / this.W;
    const k = v.k * lk;
    const X = (x) => (x - v.x0) * k, Y = (y) => (y - v.y0) * k;
    L.globalCompositeOperation = 'source-over';
    L.clearRect(0, 0, this.light.width, this.light.height);
    L.fillStyle = `rgba(2,6,18,${dark})`;
    L.fillRect(0, 0, this.light.width, this.light.height);
    L.globalCompositeOperation = 'destination-out';
    const hole = (x, y, r, a = 1) => {
      const g = L.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), r * k);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      L.fillStyle = g;
      L.fillRect(X(x) - r * k, Y(y) - r * k, r * 2 * k, r * 2 * k);
    };
    for (const f of w.flares) hole(f.x, f.y, 420, 0.9);
    for (const p of this.parts) if ((p.type === 'fire' && p.size > 4) || p.type === 'flash') hole(p.x, p.y, p.size * 6, 0.5);
    for (const sh of w.ships) {
      if (sh.fire > 0.2 && sh.y < 10) hole(sh.x, -10, sh.c.len * 1.2, 0.6 * sh.fire);
      if (sh.escort && sh.state === 'sail' && this.atm.night) {
        // searchlight beam
        const b = bridgePos(sh.cls, sh.c);
        const bx = sh.x + b.x * sh.flip, by = b.y;
        const tx = w.beamX(sh);
        const grad = L.createLinearGradient(X(bx), Y(by), X(tx), Y(0));
        grad.addColorStop(0, 'rgba(0,0,0,0.9)');
        grad.addColorStop(1, 'rgba(0,0,0,0.5)');
        L.fillStyle = grad;
        L.beginPath(); L.moveTo(X(bx), Y(by)); L.lineTo(X(tx - 40), Y(2)); L.lineTo(X(tx + 40), Y(2)); L.closePath(); L.fill();
        hole(tx, 0, 60, 0.8);
      }
    }
    const s = w.sub;
    if (s.alive) hole(s.x, s.y, 70, 0.55);
    for (const d of w.divers) hole(d.x, d.y, 28, 0.5);
    if (this.atm.moon && !this.atm.hideSun) hole(v.x0 + (v.x1 - v.x0) * this.atm.sunX, 0, 260, 0.35);
    ctx.drawImage(this.light, 0, 0, this.W, this.H);
    // searchlight glow on top
    if (this.atm.night) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const sh of w.ships) {
        if (!sh.escort || sh.state !== 'sail') continue;
        const b = bridgePos(sh.cls, sh.c);
        const bx = (sh.x + b.x * sh.flip - v.x0) * v.k, by = (b.y - v.y0) * v.k;
        const tx = (w.beamX(sh) - v.x0) * v.k, ty = (0 - v.y0) * v.k;
        const g = ctx.createLinearGradient(bx, by, tx, ty);
        g.addColorStop(0, 'rgba(255,250,220,0.22)');
        g.addColorStop(1, 'rgba(255,250,220,0.05)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx - 40 * v.k, ty); ctx.lineTo(tx + 40 * v.k, ty); ctx.fill();
      }
      ctx.restore();
    }
  }

  drawWeather(ctx, v) {
    const w = this.world, lv = w.lv;
    const horizon = (0 - v.y0) * v.k;
    if (lv.weather === 'rain' || lv.weather === 'storm') {
      ctx.strokeStyle = 'rgba(200,215,230,0.35)';
      ctx.lineWidth = Math.max(1, this.u * 0.8);
      ctx.beginPath();
      const n = lv.weather === 'storm' ? 220 : 130;
      for (let i = 0; i < n; i++) {
        const x = ((i * 97.3 + this.time * 900) % (this.W + 200)) - 100;
        const y = ((i * 57.1 + this.time * 1500 * (0.8 + (i % 5) * 0.1)) % (this.H + 40)) - 20;
        if (y > horizon + 10) continue;
        ctx.moveTo(x, y); ctx.lineTo(x - 8 * this.u, y + 26 * this.u);
      }
      ctx.stroke();
    }
    if (lv.weather === 'snow') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      const n = Math.min(this.snowf.length, this.q.snow);
      for (let i = 0; i < n; i++) {
        const f = this.snowf[i];
        const x = ((f.x * this.W + Math.sin(this.time + i) * 30 - v.x0 * v.k * 0.3 * f.v) % this.W + this.W) % this.W;
        const y = ((f.y * this.H + this.time * 60 * f.v * this.u) % this.H);
        if (y > horizon + 4) continue;
        ctx.beginPath(); ctx.arc(x, y, f.s * this.u * 1.3, 0, 7); ctx.fill();
      }
    }
    if (lv.weather === 'fog') {
      for (let b = 0; b < 3; b++) {
        const y = horizon - (60 + b * 50) * v.k + Math.sin(this.time * 0.2 + b) * 10;
        const g = ctx.createLinearGradient(0, y - 80 * v.k, 0, y + 120 * v.k);
        g.addColorStop(0, 'rgba(200,210,214,0)');
        g.addColorStop(0.5, 'rgba(200,210,214,0.45)');
        g.addColorStop(1, 'rgba(200,210,214,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, y - 80 * v.k, this.W, 200 * v.k);
      }
      // underwater haze too
      ctx.fillStyle = 'rgba(150,170,175,0.1)';
      ctx.fillRect(0, horizon, this.W, this.H);
    }
  }

  drawGrade(ctx) {
    const p = this.pal;
    if (!p.grade) return;
    ctx.save();
    ctx.globalCompositeOperation = p.grade[0];
    ctx.globalAlpha = p.grade[2];
    ctx.fillStyle = p.grade[1];
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.restore();
  }

  drawPost(ctx) {
    // explosion flash and hit flash
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,245,220,${this.flash * 0.35})`;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    if (this.hitFlash > 0) {
      const g = ctx.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.3, this.W / 2, this.H / 2, this.H);
      g.addColorStop(0, 'rgba(255,0,0,0)');
      g.addColorStop(1, rgba(this.pal.danger, this.hitFlash * 0.45));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    // vignette
    const vg = ctx.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.45, this.W / 2, this.H / 2, Math.hypot(this.W, this.H) * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, this.W, this.H);
    if (this.settings.crt) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      const step = Math.max(2, Math.round(this.H / 360));
      for (let y = 0; y < this.H; y += step * 2) ctx.fillRect(0, y, this.W, step);
    }
  }

  // --- periscope ------------------------------------------------------------------

  // Through the periscope you see the sea surface, not a cross-section:
  // paint the water in front of the horizon in perspective.
  drawScopeSea(ctx, v) {
    const w = this.world, t = this.time, k = v.k;
    const X = (x) => (x - v.x0) * k, Y = (y) => (y - v.y0) * k;
    const top = Y(0);
    const g = ctx.createLinearGradient(0, top, 0, this.H);
    g.addColorStop(0, mix(this.water[0], this.atm.hor, 0.45));
    g.addColorStop(0.25, this.water[0]);
    g.addColorStop(1, shade(this.water[1], -0.2));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, this.H);
    for (let x = v.x0 - 4; x <= v.x1 + 4; x += 2) ctx.lineTo(X(x), Y(waveY(x, t, w.sea) + 2.5));
    ctx.lineTo(this.W, this.H);
    ctx.fill();
    // wave crests, denser and smaller towards the horizon
    ctx.strokeStyle = this.atm.night ? 'rgba(160,190,220,0.12)' : 'rgba(255,255,255,0.22)';
    for (let i = 1; i < 26; i++) {
      const f = i / 26, y = top + Math.pow(f, 1.8) * (this.H - top);
      ctx.lineWidth = Math.max(1, f * 3 * this.u);
      ctx.beginPath();
      const ph = t * (0.6 + f) + i * 1.7;
      for (let x = 0; x <= this.W; x += 24 * this.u) {
        const yy = y + Math.sin(x / (60 * this.u * (0.4 + f)) + ph) * f * 6 * this.u * (0.4 + w.sea);
        if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.globalAlpha = 0.4 + f * 0.6;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // foam where hulls meet the water
    for (const sh of w.ships) {
      if (sh.state !== 'sail') continue;
      const x0 = X(sh.x - sh.c.len / 2), x1 = X(sh.x + sh.c.len / 2);
      if (x1 < 0 || x0 > this.W) continue;
      ctx.fillStyle = 'rgba(240,250,255,0.55)';
      ctx.beginPath(); ctx.ellipse((x0 + x1) / 2, top + 3 * k, (x1 - x0) / 2, 2.5 * k, 0, 0, 7); ctx.fill();
    }
  }


  drawPeriscope(ctx) {
    const w = this.world, s = w.sub, u = this.u, p = this.pal;
    const a = s.scopeH;
    const cx = this.W / 2, cy = this.H * 0.47;
    const R = Math.min(this.W, this.H) * 0.46 * (0.7 + a * 0.3);
    ctx.save();
    // mask outside the lens
    ctx.fillStyle = `rgba(4,6,8,${0.94 * a})`;
    ctx.beginPath();
    ctx.rect(0, 0, this.W, this.H);
    ctx.arc(cx, cy, R, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    // lens edge
    const lg = ctx.createRadialGradient(cx, cy, R * 0.82, cx, cy, R);
    lg.addColorStop(0, 'rgba(0,0,0,0)');
    lg.addColorStop(1, 'rgba(0,0,0,0.75)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(40,46,52,0.95)';
    ctx.lineWidth = 10 * u;
    ctx.beginPath(); ctx.arc(cx, cy, R + 4 * u, 0, 7); ctx.stroke();
    // water washing over the lens in a seaway
    const wash = Math.max(0, Math.sin(this.time * 1.3) * w.sea - 0.45);
    if (wash > 0) {
      ctx.fillStyle = rgba(this.water[0], Math.min(0.7, wash * 1.5));
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
    }
    // reticle
    ctx.strokeStyle = rgba('#000000', 0.75);
    ctx.lineWidth = 1.6 * u;
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
    for (let i = -8; i <= 8; i++) {
      if (!i) continue;
      const x = cx + (i * R) / 9, l = (i % 2 ? 6 : 12) * u;
      ctx.moveTo(x, cy - l); ctx.lineTo(x, cy + l);
    }
    for (let i = -4; i <= 4; i++) {
      if (!i) continue;
      const y = cy + (i * R) / 5;
      ctx.moveTo(cx - 8 * u, y); ctx.lineTo(cx + 8 * u, y);
    }
    ctx.stroke();
    ctx.restore();

    // data panel
    const tg = w.target;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textBaseline = 'top';
    const fs = 18 * u;
    const col = p.hud;
    const lx = Math.max(16 * u, cx - R - 290 * u), ty = cy - R * 0.45;
    ctx.font = `600 ${fs}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillStyle = col;
    const lines = [];
    const bearing = tg ? (tg.x >= s.x ? 90 : 270) : (s.facing > 0 ? 90 : 270);
    if (tg) {
      const cls = tg.known ? tr(tg.c.name).toUpperCase() : tr('UNKNOWN');
      lines.push([tr('TARGET'), cls]);
      if (tg.known) lines.push([tr('TONNAGE'), tg.escort ? '-' : tg.c.tons.toLocaleString(locale()) + ' t']);
      lines.push([tr('DRAUGHT'), tg.known ? tg.c.draft + ' m' : '?']);
      lines.push([tr('RANGE'), Math.round(Math.abs(tg.x - s.x)) + ' m']);
      lines.push([tr('SPEED'), Math.round(tg.speed / 2) + ' ' + tr('kn')]);
      lines.push([tr('COURSE'), (tg.dir > 0 ? '090' : '270')]);
      lines.push([tr('BEARING'), String(bearing).padStart(3, '0')]);
    } else lines.push([tr('TARGET'), tr('NONE')]);
    lines.push([tr('DEPTH'), Math.round(s.y) + ' m']);
    lines.push([tr('TORP SET'), runDepth(tg).toFixed(0) + ' m']);
    lines.forEach(([k, v], i) => {
      ctx.globalAlpha = a * 0.7;
      ctx.fillText(k, lx, ty + i * fs * 1.5);
      ctx.globalAlpha = a;
      ctx.fillText(v, lx + 120 * u, ty + i * fs * 1.5);
    });
    // fire solution
    const sol = tg ? w.solution(tg) : null;
    if (sol) {
      const assist = w.diff.assist;
      let txt, c2;
      if (sol.tooClose) { txt = tr('TOO CLOSE - TORPEDO STILL CLIMBING'); c2 = p.danger; }
      else if (!sol.depthOk) { txt = tr('RUNS UNDER THE HULL'); c2 = p.danger; }
      else if (sol.blocked) { txt = tr('BLOCKED BY {name}', { name: sol.blocked.known ? tr(sol.blocked.c.name).toUpperCase() : tr('CONTACT') }); c2 = p.danger; }
      else if (!sol.inRange) { txt = sol.t > 0 ? tr('OUT OF RANGE') : tr('NO SOLUTION'); c2 = p.accent; }
      else if (assist >= 1) { txt = tr('SOLUTION  {n} s  - FIRE!', { n: dec(sol.t) }); c2 = p.good; }
      else { txt = tr('RUN TIME {n} s', { n: dec(sol.t) }); c2 = p.hud; }
      ctx.font = `700 ${fs * 1.2}px ui-monospace, Menlo, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = c2;
      ctx.fillText(txt, cx, cy + R * 0.62);
    }
    ctx.textAlign = 'center';
    ctx.font = `500 ${fs * 0.75}px system-ui, sans-serif`;
    ctx.fillStyle = rgba(col, 0.75);
    ctx.fillText(tg ? tr('◀ ▶ change target  ·  FIRE launches  ·  SCOPE lowers') : tr('No target ahead  ·  lower the scope to turn'), cx, cy + R * 0.78);
    ctx.restore();
  }

  // --- HUD ---------------------------------------------------------------------------

  panel(ctx, x, y, w, h) {
    const u = this.u;
    ctx.fillStyle = 'rgba(6,16,24,0.55)';
    ctx.beginPath();
    const r = 10 * u;
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.fill();
    ctx.strokeStyle = rgba(this.pal.hud, 0.25);
    ctx.lineWidth = Math.max(1, u);
    ctx.stroke();
  }

  bar(ctx, x, y, w, h, f, col, label, value) {
    const u = this.u;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, y, w, h);
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, shade(col, -0.25)); g.addColorStop(1, col);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w * clamp(f, 0, 1), h);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(x, y, w * clamp(f, 0, 1), h * 0.35);
    if (label) {
      ctx.fillStyle = rgba(this.pal.hud, 0.85);
      ctx.font = `600 ${12 * u}px system-ui, sans-serif`;
      ctx.textBaseline = 'bottom';
      ctx.textAlign = 'left';
      ctx.fillText(label, x, y - 3 * u);
      ctx.textAlign = 'right';
      ctx.fillText(value, x + w, y - 3 * u);
    }
  }

  drawHud(ctx, scope, paused) {
    const w = this.world, s = w.sub, u = this.u, p = this.pal;
    const W = this.W, H = this.H;
    const m = 14 * u;
    const mono = 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace';
    const sans = 'system-ui, "Segoe UI", Roboto, sans-serif';
    ctx.save();
    ctx.textBaseline = 'top';
    if (p.outline) { ctx.shadowColor = '#000'; ctx.shadowBlur = 3 * u; }

    // score / level / quota
    const pw = 250 * u;
    this.panel(ctx, m, m, pw, 96 * u);
    ctx.fillStyle = p.hud;
    ctx.font = `700 ${30 * u}px ${mono}`;
    ctx.textAlign = 'left';
    ctx.fillText(w.score.toLocaleString(locale()).padStart(9, ' '), m + 12 * u, m + 10 * u);
    ctx.font = `600 ${12 * u}px ${sans}`;
    ctx.fillStyle = rgba(p.hud, 0.75);
    ctx.fillText(`${tr('LEVEL {n}', { n: w.levelIndex + 1 })} · ${tr(w.lv.name).toUpperCase()}`, m + 12 * u, m + 46 * u);
    this.bar(ctx, m + 12 * u, m + 80 * u, pw - 24 * u, 7 * u, w.stats.tonnage / w.quota, p.accent, tr('QUOTA'), `${w.stats.tonnage.toLocaleString(locale())} / ${w.quota.toLocaleString(locale())} t`);

    // right: lives, torpedoes, decoys, gun (the language flags are here while paused)
    const rw = 230 * u, rx = W - m - rw;
    ctx.save();
    if (paused) ctx.globalAlpha = 0;
    this.panel(ctx, rx, m, rw, 96 * u);
    for (let i = 0; i < Math.min(w.lives, 6); i++) {
      ctx.save();
      ctx.translate(rx + rw - 24 * u - i * 30 * u, m + 20 * u);
      ctx.scale(0.36 * u, 0.36 * u);
      drawSub(ctx, { color: this.settings.subColor || '#8fa3b0', scopeH: 0, time: 0, hull: 100 });
      ctx.restore();
    }
    ctx.font = `700 ${22 * u}px ${mono}`;
    ctx.fillStyle = s.torps ? p.hud : p.danger;
    ctx.textAlign = 'left';
    ctx.fillText(String(s.torps).padStart(2, '0'), rx + 12 * u, m + 40 * u);
    ctx.font = `600 ${11 * u}px ${sans}`;
    ctx.fillStyle = rgba(p.hud, 0.7);
    ctx.fillText(tr('TORPEDOES'), rx + 12 * u, m + 66 * u);
    for (let i = 0; i < 4; i++) {
      const x = rx + 56 * u + i * 18 * u, y = m + 44 * u;
      ctx.fillStyle = i < s.tubes ? p.good : 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, y, 13 * u, 6 * u);
      if (i === s.tubes && s.tubes < 4 && s.torps > s.tubes) {
        ctx.fillStyle = rgba(p.accent, 0.8);
        ctx.fillRect(x, y, 13 * u * (s.reload / 3.2), 6 * u);
      }
    }
    ctx.fillStyle = rgba(p.hud, 0.85);
    ctx.font = `600 ${12 * u}px ${sans}`;
    ctx.fillText(tr('DECOYS {n}', { n: s.decoys }), rx + 140 * u, m + 46 * u);
    ctx.fillText(tr('GUN {n}', { n: s.gunAmmo }), rx + 140 * u, m + 66 * u);
    if (s.divers) {
      ctx.fillStyle = p.good;
      ctx.fillText(tr('DIVERS {n}/6', { n: s.divers }), rx + 12 * u, m + 80 * u);
    }
    ctx.restore();

    // sonar strip: a cross-section of the whole level
    const sw = Math.min(W - pw - rw - 6 * m, 520 * u), sh = 62 * u;
    if (sw > 120 * u) {
      const sx = (W - sw) / 2, sy = m;
      this.panel(ctx, sx, sy, sw, sh);
      const fx = (x) => sx + 6 * u + (clamp(x, 0, w.W) / w.W) * (sw - 12 * u);
      const maxD = w.lv.seabed + 80;
      const top = sy + 12 * u, bh = sh - 18 * u;
      const fy = (y) => top + (clamp(y, -200, maxD) + 0) / maxD * bh;
      ctx.strokeStyle = rgba(p.hud, 0.35);
      ctx.lineWidth = Math.max(1, u);
      ctx.beginPath(); ctx.moveTo(fx(0), fy(0)); ctx.lineTo(fx(w.W), fy(0)); ctx.stroke();
      ctx.beginPath();
      for (let x = 0; x <= w.W; x += 80) { if (!x) ctx.moveTo(fx(x), fy(w.seabed(x))); else ctx.lineTo(fx(x), fy(w.seabed(x))); }
      ctx.stroke();
      if (w.lv.thermo) { ctx.setLineDash([3 * u, 4 * u]); ctx.beginPath(); ctx.moveTo(fx(0), fy(w.lv.thermo)); ctx.lineTo(fx(w.W), fy(w.lv.thermo)); ctx.stroke(); ctx.setLineDash([]); }
      // viewport
      ctx.strokeStyle = rgba(p.hud, 0.5);
      ctx.strokeRect(fx(this.view.x0), top - 6 * u, fx(this.view.x1) - fx(this.view.x0), bh + 8 * u);
      for (const sp of w.ships) {
        if (sp.state !== 'sail') continue;
        const aware = sp.escort ? sp.ai.aware : 0;
        ctx.fillStyle = sp.escort ? (aware >= 1 ? p.danger : aware > 0.4 ? p.accent : '#c8d2da') : '#ffffff';
        const lw = Math.max(3 * u, (sp.c.len / w.W) * (sw - 12 * u));
        ctx.fillRect(fx(sp.x) - lw / 2, fy(0) - 4 * u, lw, sp.escort ? 3 * u : 4 * u);
      }
      for (const pl of w.planes) { ctx.fillStyle = pl.mode === 'attack' ? p.danger : '#c8d2da'; ctx.fillRect(fx(pl.x) - 2 * u, top - 4 * u, 4 * u, 2 * u); }
      for (const d of w.divers) { ctx.fillStyle = p.good; ctx.fillRect(fx(d.x) - 1.5 * u, fy(d.y) - 1.5 * u, 3 * u, 3 * u); }
      if (s.alive) {
        ctx.fillStyle = p.accent;
        ctx.beginPath(); ctx.arc(fx(s.x), fy(s.y), 3.5 * u, 0, 7); ctx.fill();
      }
      if (this.pingFlash > 0) {
        ctx.strokeStyle = rgba(p.danger, this.pingFlash);
        ctx.strokeRect(sx, sy, sw, sh);
      }
    }

    // depth gauge (left)
    const gx = m, gy = m + 112 * u, gh = Math.min(H - m - 132 * u - gy, 380 * u), gw = 46 * u;
    if (gh > 100 * u && !scope) {
      this.panel(ctx, gx, gy, gw + 40 * u, gh + 30 * u);
      const maxD = Math.max(w.lv.seabed + 60, TEST_DEPTH + 40);
      const dy = (d) => gy + 14 * u + (clamp(d, 0, maxD) / maxD) * gh;
      const bx = gx + 12 * u;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(bx, dy(0), 10 * u, gh);
      ctx.fillStyle = rgba(p.good, 0.35);
      ctx.fillRect(bx, dy(PERI_MIN), 10 * u, dy(PERI_MAX) - dy(PERI_MIN));
      ctx.fillStyle = rgba(p.accent, 0.15);
      ctx.fillRect(bx, dy(0), 10 * u, dy(FIRE_MAX) - dy(0));
      if (w.lv.thermo) { ctx.fillStyle = rgba('#7fd4ff', 0.6); ctx.fillRect(bx - 3 * u, dy(w.lv.thermo), 16 * u, 2 * u); }
      ctx.fillStyle = rgba(p.danger, 0.55);
      ctx.fillRect(bx, dy(TEST_DEPTH), 10 * u, gh - (dy(TEST_DEPTH) - dy(0)));
      ctx.fillStyle = '#8a7a5a';
      const bed = w.seabed(s.x);
      ctx.fillRect(bx - 3 * u, dy(bed), 16 * u, 3 * u);
      // needle
      const ny = dy(s.y);
      ctx.fillStyle = p.hud;
      ctx.beginPath(); ctx.moveTo(bx + 12 * u, ny); ctx.lineTo(bx + 20 * u, ny - 5 * u); ctx.lineTo(bx + 20 * u, ny + 5 * u); ctx.fill();
      ctx.font = `700 ${13 * u}px ${mono}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.round(s.y) + 'm', bx + 22 * u, clamp(ny, gy + 14 * u, gy + gh + 8 * u));
      ctx.font = `600 ${10 * u}px ${sans}`;
      ctx.fillStyle = rgba(p.hud, 0.6);
      ctx.textBaseline = 'top';
      ctx.fillText(tr('DEPTH'), gx + 8 * u, gy + gh + 16 * u);
    }

    // bottom left: hull, battery, speed
    const bw = 260 * u, by = H - m - 92 * u;
    this.panel(ctx, m, by, bw, 92 * u);
    this.bar(ctx, m + 12 * u, by + 26 * u, bw - 24 * u, 8 * u, s.hull / 100, s.hull > 50 ? p.good : s.hull > 25 ? p.accent : p.danger, tr('HULL'), Math.round(s.hull) + '%');
    this.bar(ctx, m + 12 * u, by + 58 * u, bw - 24 * u, 8 * u, s.battery / 100, s.battery > 30 ? p.hud : p.danger, s.y < 3 ? tr('BATTERY ⚡ CHARGING') : tr('BATTERY'), Math.round(s.battery) + '%');
    ctx.font = `600 ${12 * u}px ${sans}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = rgba(p.hud, 0.85);
    const status = [s.y < 3 ? tr('SURFACED') : s.scope ? tr('PERISCOPE') : s.y <= PERI_MAX ? tr('PERISCOPE DEPTH') : tr('SUBMERGED')];
    if (s.silent) status.push(tr('SILENT'));
    if (w.lv.thermo && s.y > w.lv.thermo) status.push(tr('BELOW LAYER'));
    ctx.fillText(`${Math.round(Math.abs(s.vx) / 2)} ${tr('KN')} · ${status.join(' · ')}`, m + 12 * u, by + 72 * u);

    // detection meter
    const dw = 240 * u, dx = W / 2 - dw / 2, dyy = H - m - 44 * u;
    this.panel(ctx, dx, dyy, dw, 44 * u);
    const al = w.alert;
    const acol = al >= 0.99 ? p.danger : al > 0.4 ? p.accent : p.good;
    ctx.fillStyle = acol;
    ctx.font = `700 ${13 * u}px ${sans}`;
    ctx.textAlign = 'center';
    ctx.fillText(al >= 0.99 ? '● ' + tr('DETECTED') : al > 0.4 ? '◐ ' + tr('SUSPICIOUS') : '○ ' + tr('UNDETECTED'), W / 2, dyy + 6 * u);
    this.bar(ctx, dx + 14 * u, dyy + 28 * u, dw - 28 * u, 6 * u, al, acol);

    // target box (bottom right)
    const tg = w.target;
    if (tg && !scope) {
      const tw = 250 * u, tx = W - m - tw, ty = H - m - 92 * u;
      this.panel(ctx, tx, ty, tw, 92 * u);
      ctx.textAlign = 'left';
      ctx.fillStyle = p.hud;
      ctx.font = `700 ${14 * u}px ${sans}`;
      ctx.fillText(tg.known ? tr(tg.c.name).toUpperCase() : tr('UNIDENTIFIED CONTACT'), tx + 12 * u, ty + 10 * u);
      ctx.font = `600 ${12 * u}px ${mono}`;
      ctx.fillStyle = rgba(p.hud, 0.8);
      const info = [tr('RANGE {n} m', { n: Math.round(Math.abs(tg.x - s.x)) }), tr('DRAUGHT {n}', { n: tg.known ? tg.c.draft + ' m' : '?' }), tr('TORP {n} m', { n: runDepth(tg).toFixed(0) })];
      ctx.fillText(info.join('  '), tx + 12 * u, ty + 34 * u);
      const sol = w.solution(tg);
      let txt = tr('PERISCOPE TO IDENTIFY'), c2 = rgba(p.hud, 0.6);
      if (s.y > FIRE_MAX) { txt = tr('TOO DEEP TO FIRE'); c2 = p.danger; }
      else if (sol) {
        if (w.diff.assist >= 1 || tg.known) {
          if (sol.tooClose) { txt = tr('TOO CLOSE: TORPEDO STILL CLIMBING'); c2 = p.danger; }
          else if (!sol.depthOk) { txt = tr('TORPEDO RUNS UNDER HULL'); c2 = p.danger; }
          else if (sol.blocked) { txt = tr('ANOTHER HULL IN THE WAY'); c2 = p.danger; }
          else if (!sol.inRange) { txt = tr('OUT OF TORPEDO RANGE'); c2 = p.accent; }
          else { txt = w.diff.assist >= 1 ? tr('IN PARAMETERS · {n} s', { n: dec(sol.t) }) : tr('RUN {n} s', { n: dec(sol.t) }); c2 = w.diff.assist >= 1 ? p.good : p.hud; }
        }
      }
      ctx.font = `700 ${13 * u}px ${sans}`;
      ctx.fillStyle = c2;
      ctx.fillText(txt, tx + 12 * u, ty + 60 * u);
    }

    // messages
    ctx.textAlign = 'center';
    let my = H * 0.2;
    for (const msg of this.messages) {
      const params = {};
      for (const [k, v] of Object.entries(msg.params)) params[k] = typeof v === 'number' ? v.toLocaleString(locale()) : tr(v);
      const text = tr(msg.text, params);
      const a = Math.min(1, msg.t * 4, (msg.kind === 'title' ? 4.5 : 3.6) - msg.t);
      ctx.globalAlpha = clamp(a, 0, 1);
      if (msg.kind === 'title') {
        ctx.font = `800 ${34 * u}px ${sans}`;
        ctx.fillStyle = p.accent;
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 8 * u;
        ctx.fillText(text, W / 2, my);
        my += 48 * u;
      } else {
        ctx.font = `700 ${17 * u}px ${sans}`;
        ctx.fillStyle = msg.kind === 'danger' ? p.danger : msg.kind === 'good' ? p.good : msg.kind === 'warn' ? p.accent : p.hud;
        ctx.shadowColor = 'rgba(0,0,0,0.7)';
        ctx.shadowBlur = 6 * u;
        ctx.fillText(text, W / 2, my);
        my += 26 * u;
      }
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
}

// The game simulation. No DOM here: rendering, audio and input live in
// other modules, and node tests drive this one directly.
//
// Coordinates: x grows to the right (0..level width), y is depth and grows
// downwards; the sea surface is y = 0, the sky is negative. One unit is
// one metre on the HUD.

import { SHIPS, PLANES, LEVELS, levelQuota } from './levels.js';
import { N_ } from './i18n.js';

export const PERI_MIN = 6;     // periscope can be raised between these depths
export const PERI_MAX = 18;
export const FIRE_MAX = 40;    // deepest depth the tubes can fire from
export const TEST_DEPTH = 400; // below this the hull starts to give
export const SUB_LEN = 64;
export const TORP_SPEED = 135;
export const TORP_RANGE = 1150;
export const TORP_CLIMB = 38;  // vertical speed while settling to running depth
export const TORP_DEFAULT_DEPTH = 4;

// Running depth the torpedo computer sets for a target: just under the keel
// line of an identified ship, a shallow default otherwise.
export function runDepth(target) {
  if (target && target.known && target.state === 'sail') return Math.max(2.5, Math.min(12, target.c.draft - 2.5));
  return TORP_DEFAULT_DEPTH;
}

// Small deterministic PRNG (mulberry32).
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + f() * (hi - lo);
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.gauss = () => (f() + f() + f() + f() - 2) / 0.58;
  return f;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

// Visibility factor by time of day and weather (1 = clear day).
export function visibility(lv) {
  let v = { dawn: 0.75, day: 1, dusk: 0.7, night: 0.38 }[lv.time] ?? 1;
  v *= { clear: 1, overcast: 0.9, rain: 0.7, storm: 0.6, fog: 0.32, snow: 0.6 }[lv.weather] ?? 1;
  return v;
}

// Sea state wave height at x (used for bobbing; the renderer uses the same).
export function waveY(x, t, sea) {
  const a = 1.2 + sea * 5.5;
  return a * (0.55 * Math.sin(x * 0.012 + t * 1.3) + 0.3 * Math.sin(x * 0.031 - t * 1.9) + 0.15 * Math.sin(x * 0.07 + t * 2.7));
}

let nextId = 1;

export class World {
  constructor(opts) {
    this.levelIndex = opts.level;
    this.lv = LEVELS[opts.level];
    this.diff = opts.diff;
    this.lives = opts.lives;
    this.score = opts.score || 0;
    this.rand = rng(opts.seed ?? (Date.now() & 0xffffffff));
    this.events = [];
    this.time = 0;
    this.state = 'play'; // play | dying | complete | failed | gameover
    this.stateT = 0;
    const lv = this.lv;
    this.W = lv.width;
    this.sea = lv.sea;
    this.vis = visibility(lv);
    this.quota = levelQuota(lv);
    this.stats = { tonnage: 0, ships: 0, escorts: 0, planes: 0, divers: 0, torpsFired: 0, torpsHit: 0, lost: 0 };
    this.levelScore = 0;
    this.alert = 0;

    this.buildTerrain();
    this.ships = [];
    this.planes = [];
    this.torps = [];
    this.charges = [];
    this.shells = [];
    this.mines = [];
    this.divers = [];
    this.decoys = [];
    this.ice = [];
    this.flares = [];
    this.wrecks = [];

    this.waveIndex = 0;
    this.waveTimer = 4;
    this.planeTimer = lv.planes ? lv.planes.every * 0.6 / this.diff.enemySpeed : Infinity;
    this.hunterTimer = lv.hunters ? 25 : Infinity;
    this.diversSpawned = 0;
    this.diverTimer = 0;

    this.placeMines();
    this.placeIce();
    for (let i = 0; i < Math.min(3, lv.divers); i++) this.spawnDiver();
    this.sub = this.newSub(this.W * 0.5, 60, 1);
    this.sub.torps = opts.torpedoes ?? this.diff.torpedoes;
    this.msg(N_('Level {n}: {name}'), 'title', { n: opts.level + 1, name: lv.name });
  }

  emit(e) { this.events.push(e); }
  /** A message for the HUD, which translates the text and the names in params. */
  msg(text, kind = 'info', params = {}) {
    // the same message twice within 1.5 s is noise
    this.lastMsg = this.lastMsg || {};
    const key = text + JSON.stringify(params);
    if (this.lastMsg[key] && this.time - this.lastMsg[key] < 1.5) return;
    this.lastMsg[key] = this.time;
    this.emit({ t: 'msg', text, params, kind });
  }

  addScore(points) {
    const p = Math.round(points * this.diff.scoreMul);
    this.score += p;
    this.levelScore += p;
    return p;
  }

  // --- level construction ------------------------------------------------

  buildTerrain() {
    const n = Math.ceil(this.W / 40) + 2;
    const base = this.lv.seabed;
    this.bed = new Float32Array(n);
    const r = this.rand;
    let h = base, v = 0;
    for (let i = 0; i < n; i++) {
      v += r.range(-6, 6) - (h - base) * 0.04;
      v *= 0.85;
      h += v;
      this.bed[i] = clamp(h, base - 70, base + 90);
    }
    // a few rock spires
    for (let k = 0; k < Math.floor(this.W / 1500); k++) {
      const c = Math.floor(r.range(4, n - 4)), hh = r.range(30, 80);
      for (let j = -3; j <= 3; j++) this.bed[c + j] -= hh * Math.cos((j / 3.5) * Math.PI * 0.5);
    }
  }

  seabed(x) {
    const f = clamp(x, 0, this.W) / 40;
    const i = Math.floor(f), t = f - i;
    const a = this.bed[i], b = this.bed[Math.min(i + 1, this.bed.length - 1)];
    return a + (b - a) * t;
  }

  placeMines() {
    const n = this.lv.mines || 0;
    for (let i = 0; i < n; i++) {
      const x = this.rand.range(this.W * 0.12, this.W * 0.88);
      if (Math.abs(x - this.W * 0.5) < 160) continue; // keep the start clear
      const bed = this.seabed(x);
      const y = clamp(this.rand.range(35, 190), 30, bed - 40);
      this.mines.push({ id: nextId++, x, y, anchor: bed, phase: this.rand() * 6 });
    }
  }

  placeIce() {
    const f = this.lv.ice || 0;
    if (!f) return;
    let x = this.rand.range(0, 200);
    while (x < this.W) {
      const w = this.rand.range(60, 260);
      if (this.rand() < f * 1.6 && Math.abs(x + w / 2 - this.W * 0.5) > 200) {
        this.ice.push({ x, w, h: this.rand.range(4, 9), seed: this.rand() });
      }
      x += w + this.rand.range(40, 240);
    }
  }

  underIce(x, pad = 0) {
    for (const f of this.ice) if (x > f.x - pad && x < f.x + f.w + pad) return f;
    return null;
  }

  newSub(x, y, facing) {
    return {
      x, y, vx: 0, vy: 0, facing, flip: facing, flipping: 0, pitch: 0,
      hull: 100, battery: 100, torps: this.diff.torpedoes, tubes: 4, reload: 0,
      gunCd: 0, gunAmmo: 60, decoys: this.diff.decoys, decoyCd: 0, silent: false,
      scope: false, scopeH: 0, divers: 0, invuln: 3, alive: true, noise: 0,
      crushT: 0, leak: 0,
    };
  }

  spawnDiver() {
    if (this.diversSpawned >= this.lv.divers * 2) return;
    const x = this.rand.range(150, this.W - 150);
    const bed = this.seabed(x);
    this.divers.push({ id: nextId++, x, y: this.rand.range(40, Math.max(60, bed - 40)), dir: this.rand() < 0.5 ? -1 : 1, phase: this.rand() * 6, alive: true });
    this.diversSpawned++;
  }

  makeShip(cls, x, dir, extra = {}) {
    const c = SHIPS[cls];
    return {
      id: nextId++, cls, c, x, y: 0, dir, flip: dir, speed: c.speed, baseSpeed: c.speed,
      hp: c.hp, state: 'sail', sinkT: 0, tilt: 0, roll: 0, sinkDir: 1, fire: 0, smoke: this.rand() * 10,
      escort: c.kind === 'escort', known: false, damaged: 0, wave: -1,
      ai: c.kind === 'escort' ? {
        mode: 'escort', aware: 0, lkp: null, pingT: this.rand.range(0.5, 3), drop: 0, dropCd: 0, pattern: 0,
        reloadT: 0, turnT: 0, gunCd: 2, searchT: 0, hhCd: 0, flareCd: 0, offset: 0, zig: this.rand() * 6, beam: this.rand() * 6,
      } : { zig: this.rand() * 6, alarm: 0 },
      ...extra,
    };
  }

  spawnWave() {
    const w = this.lv.waves[this.waveIndex];
    const dir = this.waveIndex % 2 === 0 ? (this.rand() < 0.5 ? 1 : -1) : -this.lastDir || 1;
    this.lastDir = dir;
    // Convoys appear just beyond sight of the boat (or at the map edge),
    // so the hunt starts quickly.
    const sx = this.sub ? this.sub.x : this.W / 2;
    const start = dir > 0 ? Math.max(-120, sx - 1150) : Math.min(this.W + 120, sx + 1150);
    let speed = Infinity;
    for (const s of w.ships) speed = Math.min(speed, SHIPS[s].speed);
    speed *= (0.9 + this.diff.enemySpeed * 0.1) * 1.35;
    const convoy = { id: nextId++, dir, speed, x: start, ships: [], escorts: [], alarm: 0 };
    let off = 0;
    for (const s of w.ships) {
      const len = SHIPS[s].len;
      const sh = this.makeShip(s, start - dir * (off + len / 2), dir, { convoy, wave: this.waveIndex });
      sh.slot = off + len / 2;
      sh.speed = speed;
      off += len + this.rand.range(50, 90);
      convoy.ships.push(sh);
      this.ships.push(sh);
    }
    convoy.length = off;
    (w.escorts || []).forEach((e, i) => {
      // first escort leads, second trails, then they alternate.
      const offset = i % 2 === 0 ? -(SHIPS[e].len / 2 + 140 + i * 60) : off + 60 + i * 30;
      const sh = this.makeShip(e, start - dir * offset, dir, { convoy, wave: this.waveIndex });
      sh.ai.offset = offset;
      sh.speed = speed;
      sh.ai.pingT += 4; // a moment of grace while the convoy forms up
      convoy.escorts.push(sh);
      this.ships.push(sh);
    });
    this.waveIndex++;
    this.waveTimer = 48;
    this.msg(dir > 0 ? N_('Convoy approaching from the west') : N_('Convoy approaching from the east'), 'warn');
    this.emit({ t: 'convoy', dir });
  }

  spawnHunter(cls) {
    const dir = this.sub.x > this.W / 2 ? 1 : -1;
    const x = dir > 0 ? -150 : this.W + 150;
    const sh = this.makeShip(cls, x, dir, { hunter: true });
    sh.ai.mode = 'hunt';
    sh.ai.aware = 0.25;
    sh.speed = SHIPS[cls].speed * 0.7 * this.diff.enemySpeed;
    this.ships.push(sh);
    this.msg(N_('Hunter group detected: {name}'), 'danger', { name: SHIPS[cls].name });
  }

  spawnPlane() {
    const p = this.lv.planes;
    const c = PLANES[p.type];
    const dir = this.rand() < 0.5 ? 1 : -1;
    this.planes.push({
      id: nextId++, type: p.type, c, x: dir > 0 ? -200 : this.W + 200, y: this.rand.range(-190, -140), dir, flip: dir,
      speed: c.speed * this.diff.enemySpeed, hp: c.hp, mode: 'patrol', bombs: c.bombs, target: null, state: 'fly', t: 0, turns: p.type === 'blimp' ? 1 : 0,
    });
    this.emit({ t: 'plane' });
  }

  // --- main step -----------------------------------------------------------

  step(dt, input) {
    this.time += dt;
    this.stateT += dt;
    const s = this.sub;

    if (this.state === 'play') {
      this.waveTimer -= dt;
      const afloat = this.ships.filter((x) => !x.escort && x.state === 'sail' && x.wave === this.waveIndex - 1).length;
      if (this.waveIndex < this.lv.waves.length && (this.waveTimer <= 0 || (this.waveIndex > 0 && afloat === 0 && this.waveTimer < 40))) {
        this.spawnWave();
      }
      this.planeTimer -= dt;
      if (this.planeTimer <= 0 && this.lv.planes) {
        this.spawnPlane();
        this.planeTimer = (this.lv.planes.every / this.diff.enemySpeed) * this.rand.range(0.8, 1.2);
      }
      this.hunterTimer -= dt;
      if (this.hunterTimer <= 0 && this.lv.hunters) {
        for (const h of this.lv.hunters) this.spawnHunter(h);
        this.hunterTimer = Infinity;
      }
      this.diverTimer -= dt;
      if (this.diverTimer <= 0) {
        this.diverTimer = 12;
        if (this.divers.filter((d) => d.alive).length < 3) this.spawnDiver();
      }
    }

    if (s.alive) this.stepSub(dt, this.state === 'play' || this.state === 'complete' ? input : null);
    this.stepShips(dt);
    this.stepPlanes(dt);
    this.stepTorps(dt);
    this.stepCharges(dt);
    this.stepShells(dt);
    this.stepMisc(dt);
    this.updateAlert(dt);
    this.checkLevel();
  }

  stepSub(dt, inp) {
    const s = this.sub;
    const lv = this.lv;
    inp = inp || {};
    s.invuln = Math.max(0, s.invuln - dt);
    const surfaced = s.y < 3;
    const batt = s.battery > 0 || surfaced;
    let vmax = surfaced ? 64 : batt ? 48 : 9;
    if (s.silent) vmax = Math.min(vmax, 20);
    if (s.scope) vmax = Math.min(vmax, 26);

    // turning: Uridium style flip
    let want = 0;
    if (inp.left) want -= 1;
    if (inp.right) want += 1;
    if (s.flipping > 0) {
      s.flipping = Math.max(0, s.flipping - dt);
      s.flip = s.facing * Math.cos((s.flipping / 0.5) * Math.PI);
      s.vx = approach(s.vx, 0, 60 * dt);
    } else if (want !== 0 && want !== s.facing && !s.scope) {
      s.facing = want;
      s.flipping = 0.5;
      this.emit({ t: 'turn' });
    } else if (want !== 0 && !s.scope) {
      s.vx = approach(s.vx, want * vmax, 34 * dt);
    } else {
      s.vx = approach(s.vx, s.scope ? s.facing * Math.min(Math.abs(s.vx), vmax) : 0, 14 * dt);
    }
    if (s.flipping === 0) s.flip = s.facing;
    if (Math.abs(s.vx) > vmax) s.vx = approach(s.vx, Math.sign(s.vx) * vmax, 40 * dt);

    // depth
    let dv = 0;
    if (inp.up) dv -= 1;
    if (inp.down) dv += 1;
    const climb = batt ? 20 : 8;
    if (dv) s.vy = approach(s.vy, dv * (dv < 0 ? climb : 24), 30 * dt);
    else s.vy = approach(s.vy, s.battery <= 0 && !surfaced ? -4 : 0, 22 * dt); // flat battery: blow tanks, rise slowly
    s.pitch = approach(s.pitch, clamp(s.vy / 60, -0.22, 0.22) * (Math.abs(s.vx) > 4 ? 1 : 0.4), dt * 0.8);

    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.x < 40) { s.x = 40; s.vx = Math.max(0, s.vx); }
    if (s.x > this.W - 40) { s.x = this.W - 40; s.vx = Math.min(0, s.vx); }

    // surface and ice
    const floe = this.underIce(s.x, SUB_LEN / 2);
    const ceiling = floe ? floe.h + 12 : 0;
    if (s.y < ceiling) {
      if (floe && s.vy < -6) {
        this.emit({ t: 'bump', x: s.x, y: s.y });
        this.damageSub(Math.min(10, -s.vy * 0.25), 'ice');
        if (!s.iceMsgT || this.time - s.iceMsgT > 4) { this.msg(N_('Ice above! Cannot surface here'), 'warn'); s.iceMsgT = this.time; }
      }
      s.y = ceiling;
      s.vy = Math.max(0, s.vy);
    }
    if (s.y <= 0) {
      s.y = 0;
      if (!s.wasSurfaced) {
        s.wasSurfaced = true;
        this.emit({ t: 'surface', x: s.x });
        if (s.divers > 0) {
          const p = this.addScore(s.divers * 500);
          this.stats.divers += s.divers;
          this.msg(s.divers === 1 ? N_('1 diver delivered +{p}') : N_('{n} divers delivered +{p}'), 'good', { n: s.divers, p });
          this.emit({ t: 'divers', n: s.divers });
          s.divers = 0;
        }
      }
    } else if (s.y > 6 && s.wasSurfaced) {
      s.wasSurfaced = false;
      this.emit({ t: 'dive', x: s.x });
    }

    // seabed
    const bed = this.seabed(s.x) - 9;
    if (s.y > bed) {
      if (s.vy > 10) {
        this.emit({ t: 'bump', x: s.x, y: bed });
        this.damageSub((s.vy - 8) * 0.6, 'seabed');
      }
      s.y = bed;
      s.vy = Math.min(0, s.vy);
    }

    // test depth
    if (s.y > TEST_DEPTH) {
      s.crushT += dt;
      this.damageSub((2 + (s.y - TEST_DEPTH) * 0.08) * dt, 'depth', true);
      if (s.crushT > 0.9) { s.crushT = 0; this.emit({ t: 'creak' }); }
    }

    // battery
    const sf = Math.abs(s.vx) / 48;
    if (s.y < 3) s.battery = Math.min(100, s.battery + 7 * dt);
    else s.battery = Math.max(0, s.battery - (0.1 + 0.85 * sf * sf) * this.diff.battery * dt);
    if (s.battery <= 0 && !s.battMsg) { s.battMsg = true; this.msg(N_('Battery flat! Surface to recharge'), 'danger'); }
    if (s.battery > 10) s.battMsg = false;

    // noise for hydrophones
    s.noise = clamp(sf * sf * (s.silent ? 0.25 : 1) + (s.y < 3 ? 0.4 : 0), 0, 1.2);

    // periscope
    const scopeOk = s.y >= PERI_MIN - 1 && s.y <= PERI_MAX + 1;
    if (inp.scope) {
      if (s.scope) s.scope = false;
      else if (scopeOk) { s.scope = true; this.emit({ t: 'scope', up: true }); }
      else this.msg(s.y < PERI_MIN ? N_('Periscope: too shallow') : N_('Periscope: come up to {n} m'), 'warn', { n: PERI_MAX });
    }
    if (s.scope && !scopeOk) { s.scope = false; this.emit({ t: 'scope', up: false }); }
    s.scopeH = approach(s.scopeH, s.scope ? 1 : 0, dt * 2.5);
    if (s.scope) {
      if (inp.left || inp.right) {
        if (!s.cycleHeld) this.cycleTarget(inp.left ? -1 : 1);
        s.cycleHeld = true;
      } else s.cycleHeld = false;
      if (!this.target || this.target.state !== 'sail' || (this.target.x - s.x) * s.facing < -this.target.c.len / 2) this.cycleTarget(0);
      if (this.target) this.target.known = true;
    } else {
      this.target = this.autoTarget();
    }

    if (inp.silent) {
      s.silent = !s.silent;
      this.msg(s.silent ? N_('Silent running') : N_('Silent running off'), 'info');
    }

    // torpedoes: 4 bow tubes, reloaded one at a time
    if (s.tubes < 4 && s.torps > s.tubes) {
      s.reload += dt;
      if (s.reload >= 3.2) { s.reload = 0; s.tubes++; this.emit({ t: 'reloaded' }); }
    }
    if (inp.fire) this.fireTorpedo();

    s.gunCd = Math.max(0, s.gunCd - dt);
    if (inp.gun) this.fireGun();

    s.decoyCd = Math.max(0, s.decoyCd - dt);
    if (inp.decoy) {
      if (s.decoys > 0 && s.decoyCd <= 0 && s.y > 4) {
        s.decoys--;
        s.decoyCd = 2;
        this.decoys.push({ x: s.x - s.facing * 30, y: s.y, t: 0, life: 11 });
        this.emit({ t: 'decoy', x: s.x, y: s.y });
        this.msg(N_('Decoy released'), 'info');
      } else if (s.decoys <= 0) this.msg(N_('No decoys left'), 'warn');
    }

    if (s.hull < 35) s.leak += dt;
  }

  // Ship the HUD and the periscope lock onto when not chosen explicitly:
  // the nearest afloat ship ahead.
  autoTarget() {
    const s = this.sub;
    let best = null, bd = 1e9;
    for (const sh of this.ships) {
      if (sh.state !== 'sail') continue;
      const d = (sh.x - s.x) * s.facing;
      if (d > -sh.c.len / 2 && d < bd && d < 1600) { bd = d; best = sh; }
    }
    return best;
  }

  cycleTarget(step) {
    const s = this.sub;
    // only ships ahead: the periscope looks along the boat's heading
    const list = this.ships.filter((sh) => sh.state === 'sail' && (sh.x - s.x) * s.facing > -sh.c.len / 2 && Math.abs(sh.x - s.x) < 1600)
      .sort((a, b) => (a.x - b.x) * s.facing);
    if (!list.length) { this.target = null; return; }
    let i = list.indexOf(this.target);
    if (i < 0) {
      this.target = this.autoTarget() || list[0];
      return;
    }
    i = (i + step + list.length) % list.length;
    this.target = list[i];
    if (step) this.emit({ t: 'click' });
  }

  fireTorpedo() {
    const s = this.sub;
    if (s.flipping > 0) return;
    if (s.y > FIRE_MAX) { this.msg(N_('Too deep to fire - come up to {n} m'), 'warn', { n: FIRE_MAX }); this.emit({ t: 'denied' }); return; }
    if (s.torps <= 0) { this.msg(N_('No torpedoes left'), 'warn'); this.emit({ t: 'denied' }); return; }
    if (s.tubes <= 0) { this.msg(N_('Tubes reloading'), 'warn'); this.emit({ t: 'denied' }); return; }
    s.torps--;
    s.tubes--;
    this.stats.torpsFired++;
    const y = Math.max(2.5, s.y + 2);
    const t = { id: nextId++, x: s.x + s.facing * (SUB_LEN / 2 + 4), y, depth: runDepth(this.target), dir: s.facing, vx: s.facing * TORP_SPEED + s.vx * 0.5, run: 0, phase: this.rand() * 6, dud: this.rand() < this.diff.dud, alive: true };
    this.torps.push(t);
    this.emit({ t: 'launch', x: t.x, y: t.y, dir: t.dir });
    // a torpedo wake near escorts gives the boat away
    for (const sh of this.ships) {
      if (sh.escort && sh.state === 'sail' && Math.abs(sh.x - s.x) < 650 * this.vis + 150) {
        this.raiseAwareness(sh, 0.35 * this.diff.detect, s.x, s.y, 140);
      }
    }
  }

  fireGun() {
    const s = this.sub;
    if (s.y > 2.5) { if (!this.gunMsgT || this.time - this.gunMsgT > 3) { this.msg(N_('Deck gun: surface first'), 'warn'); this.gunMsgT = this.time; } return; }
    if (s.gunCd > 0 || s.flipping > 0) return;
    if (s.gunAmmo <= 0) { this.msg(N_('Out of gun ammunition'), 'warn'); s.gunCd = 1; return; }
    s.gunAmmo--;
    s.gunCd = 0.55;
    // aim at the nearest target ahead (planes preferred when close)
    const gx = s.x + s.facing * 10, gy = -9;
    let target = null, td = 1e9;
    for (const p of this.planes) {
      const d = (p.x - s.x) * s.facing;
      if (p.state === 'fly' && d > -60 && d < 700 && d < td) { td = d; target = { x: p.x + p.dir * p.speed * 0.6, y: p.y }; }
    }
    if (!target) {
      for (const sh of this.ships) {
        const d = (sh.x - s.x) * s.facing;
        if (sh.state === 'sail' && d > 20 && d < 900 && d < td) { td = d; target = { x: sh.x, y: -sh.c.height * 0.3 }; }
      }
    }
    const speed = 340;
    let vx, vy;
    if (target) {
      const dx = target.x - gx, dy = target.y - gy;
      const t = Math.max(0.25, Math.abs(dx) / (speed * 0.9));
      vx = dx / t;
      vy = (dy - 0.5 * 120 * t * t) / t;
      const k = Math.hypot(vx, vy) / speed;
      if (k > 1.6) { vx /= k / 1.6; vy /= k / 1.6; }
    } else {
      vx = s.facing * speed * 0.92;
      vy = -speed * 0.38;
    }
    const err = 1 + this.rand.gauss() * 0.04;
    this.shells.push({ x: gx, y: gy, vx: vx * err, vy: vy * err, own: true, life: 6 });
    this.emit({ t: 'gun', x: gx, y: gy, dir: s.facing });
    for (const sh of this.ships) {
      if (sh.escort && sh.state === 'sail' && Math.abs(sh.x - s.x) < 1400) this.raiseAwareness(sh, 0.5, s.x, 0, 60);
    }
  }

  // Torpedo-data computer: will a torpedo fired now hit ship sh?
  // Returns {hit, t, inRange, tooClose, blocked, depth, range}.
  solution(sh) {
    const s = this.sub;
    if (!sh || sh.state !== 'sail') return null;
    const y0 = Math.max(2.5, s.y + 2);
    const depth = runDepth(sh === this.target ? sh : null);
    const dir = s.facing;
    const x0 = s.x + dir * (SUB_LEN / 2 + 4);
    const v = dir * TORP_SPEED + s.vx * 0.5;
    const yAt = (t) => (y0 > depth ? Math.max(depth, y0 - TORP_CLIMB * t) : Math.min(depth, y0 + TORP_CLIMB * t));
    // time the torpedo is under the hull of ship o: [enter, leave]
    const window = (o) => {
      const rel = v - o.dir * o.speed;
      const near = o.x - dir * (o.c.len / 2), far = o.x + dir * (o.c.len / 2);
      return [(near - x0) / rel, (far - x0) / rel];
    };
    // first time in [a, b] the torpedo is shallow enough for draught d
    const hitTime = (a, b, d) => {
      if (b <= 0) return -1;
      a = Math.max(0, a);
      if (yAt(a) <= d + 1) return a;
      if (y0 > depth && depth <= d + 1) {
        const tc = (y0 - (d + 1)) / TORP_CLIMB;
        if (tc <= b) return tc;
      }
      return -1;
    };
    const [a, b] = window(sh);
    const t = hitTime(a, b, sh.c.draft);
    const res = { t: t >= 0 ? t : a, depth, hit: false, inRange: false, tooClose: false, blocked: null, range: Math.abs(sh.x - s.x), depthOk: true };
    if (b <= 0) return res;
    if (t < 0) { res.tooClose = depth <= sh.c.draft + 1; res.depthOk = depth <= sh.c.draft + 1; return res; }
    res.inRange = Math.abs(v * t) <= TORP_RANGE;
    res.hit = res.inRange && s.y <= FIRE_MAX;
    for (const o of this.ships) {
      if (o === sh || o.state !== 'sail') continue;
      const [oa, ob] = window(o);
      const ot = hitTime(oa, ob, o.c.draft);
      if (ot >= 0 && ot < t) { res.blocked = o; res.hit = false; break; }
    }
    return res;
  }

  // --- enemies -------------------------------------------------------------

  raiseAwareness(sh, amount, x, y, err) {
    const a = sh.ai;
    const before = a.aware;
    a.aware = Math.min(1.4, a.aware + amount);
    if (a.aware >= 1) {
      const acc = this.diff.accuracy;
      a.lkp = { x: x + this.rand.gauss() * err / acc, y: Math.max(8, y + this.rand.gauss() * err * 0.5 / acc), t: this.time };
      if (a.mode !== 'attack') {
        a.mode = 'attack';
        a.pattern = 0;
        if (before < 1) {
          this.emit({ t: 'alarm', x: sh.x });
          if (!this.alarmMsgT || this.time - this.alarmMsgT > 8) { this.msg(N_('{name} has detected you!'), 'danger', { name: sh.c.name }); this.alarmMsgT = this.time; }
          if (sh.convoy) sh.convoy.alarm = Math.max(sh.convoy.alarm, 1);
          // call the others
          for (const o of this.ships) {
            if (o !== sh && o.escort && o.state === 'sail' && Math.abs(o.x - sh.x) < 1800 && o.ai.aware < 0.9) {
              o.ai.aware = 0.9;
              o.ai.lkp = { ...a.lkp };
              o.ai.mode = 'search';
              o.ai.searchT = 0;
            }
          }
        }
      }
    }
  }

  stepShips(dt) {
    const s = this.sub;
    const es = this.diff.enemySpeed;
    for (const sh of this.ships) {
      if (sh.state === 'sail') {
        if (sh.escort) this.escortAI(sh, dt);
        else {
          const cv = sh.convoy;
          let v = cv ? cv.speed : sh.baseSpeed;
          if (cv && cv.alarm > 0) v *= 1.25; // convoy scatters and makes revolutions
          if (sh.damaged) v *= 0.5;
          sh.speed = approach(sh.speed, v, dt * 3);
          sh.ai.zig += dt * (cv && cv.alarm ? 0.6 : 0.2);
          sh.x += sh.dir * sh.speed * dt + (cv && cv.alarm ? Math.sin(sh.ai.zig) * 4 * dt : 0);
          if ((sh.dir > 0 && sh.x > this.W + 260) || (sh.dir < 0 && sh.x < -260)) {
            sh.state = 'escaped';
            this.stats.lost += sh.c.tons;
            this.msg(N_('{name} escaped ({tons} t)'), 'warn', { name: sh.c.name, tons: sh.c.tons });
          }
        }
        if (sh.damaged) sh.fire = Math.min(1, sh.fire + dt * 0.3);
        // collision with the boat
        if (s.alive && s.invuln <= 0 && s.y < sh.c.draft + 9 && Math.abs(s.x - sh.x) < sh.c.len / 2 + SUB_LEN / 2 - 6) {
          if (!sh.rammedT || this.time - sh.rammedT > 2) {
            sh.rammedT = this.time;
            const ram = sh.c.rams && s.y < 6;
            this.emit({ t: 'collide', x: s.x, y: s.y });
            this.damageSub(ram ? 55 : 18, ram ? 'rammed' : 'collision');
            if (ram) this.msg(N_('Rammed!'), 'danger');
            s.vy = 18;
          }
        }
        sh.roll = Math.sin(this.time * 0.9 + sh.id) * 0.012 * (0.5 + this.sea);
      } else if (sh.state === 'sinking') {
        sh.sinkT += dt;
        const bed = this.seabed(sh.x);
        const k = Math.min(1, sh.sinkT / 6);
        sh.tilt = approach(sh.tilt, sh.sinkDir * (sh.c.len > 110 ? 0.42 : 0.3) * k, dt * 0.08);
        sh.y += (2 + sh.sinkT * 2.2) * dt;
        sh.x += sh.dir * sh.speed * dt;
        sh.speed = approach(sh.speed, 0, dt * 3);
        sh.fire = Math.max(0, sh.fire - dt * (sh.y > 10 ? 0.6 : 0.05));
        if (sh.y > bed - sh.c.draft * 0.5) {
          sh.state = 'wreck';
          sh.y = bed - sh.c.draft * 0.5;
          this.wrecks.push(sh);
          this.emit({ t: 'settle', x: sh.x, y: sh.y });
        }
      }
    }
    this.ships = this.ships.filter((sh) => sh.state === 'sail' || sh.state === 'sinking');
    // convoy anchors (where the escorts keep station)
    const seen = new Set();
    for (const sh of this.ships) {
      const cv = sh.convoy;
      if (!cv || seen.has(cv)) continue;
      seen.add(cv);
      cv.x += cv.dir * cv.speed * (cv.alarm ? 1.25 : 1) * dt;
      cv.alarm = Math.max(0, cv.alarm - dt / 60);
    }
    void es;
  }

  escortAI(sh, dt) {
    const a = sh.ai, c = sh.c, s = this.sub, d = this.diff;
    const lv = this.lv;
    a.dropCd -= dt;
    a.gunCd -= dt;
    a.hhCd -= dt;
    a.flareCd -= dt;
    a.beam += dt * 0.7;
    const vmax = c.speed * d.enemySpeed * (sh.damaged ? 0.6 : 1);

    // --- detection ---
    if (s.alive && this.state === 'play') {
      const dx = Math.abs(s.x - sh.x);
      const dist = Math.hypot(dx, s.y * 1.2);
      const below = lv.thermo && s.y > lv.thermo;
      const weather = lv.weather === 'storm' ? 0.65 : lv.weather === 'rain' ? 0.85 : 1;
      let range = c.sonar * d.detect * weather * (below ? 0.45 : 1) * (s.silent ? 0.75 : 1);
      // decoys mask the boat
      let decoy = null;
      for (const dc of this.decoys) if (Math.abs(dc.x - sh.x) < c.sonar * 1.2 && (!decoy || Math.abs(dc.x - sh.x) < Math.abs(decoy.x - sh.x))) decoy = dc;
      a.pingT -= dt;
      if (a.pingT <= 0) {
        a.pingT = a.mode === 'escort' ? 3.6 : 2.2;
        this.emit({ t: 'ping', x: sh.x, d: dx });
        if (decoy && this.rand() < 0.8) {
          this.raiseAwareness(sh, 0.7, decoy.x, decoy.y, 30);
        } else if (dist < range) {
          this.raiseAwareness(sh, (1 - dist / range) * 0.85 + 0.12, s.x, s.y, 40 + dist * 0.06);
          if (dist < range * 0.8) this.emit({ t: 'pinged' });
        }
      }
      // hydrophones
      const hr = range * 1.25;
      if (dist < hr && s.noise > 0.05 && !decoy) {
        a.aware += s.noise * dt * 0.35 * (1 - dist / hr) * d.detect;
        if (a.aware >= 1) this.raiseAwareness(sh, 0, s.x, s.y, 70);
      }
      // eyes
      const flareLit = this.flares.some((f) => Math.abs(f.x - s.x) < 320);
      const vis = Math.min(1, this.vis + (flareLit ? 0.6 : 0));
      if (s.y < 3) {
        if (dx < 950 * vis) this.raiseAwareness(sh, dt * 1.3 * d.detect, s.x, s.y, 20);
      } else if (s.scopeH > 0.5 && dx < (260 + Math.abs(s.vx) * 6) * vis) {
        this.raiseAwareness(sh, dt * 0.55 * d.detect, s.x, s.y, 30);
      }
      if (lv.time === 'night' && s.y < 3 && Math.abs(this.beamX(sh) - s.x) < 40 && dx < 700) {
        this.raiseAwareness(sh, dt * 3, s.x, s.y, 10);
      }
    }
    if (a.mode === 'escort' || a.mode === 'hunt') a.aware = Math.max(0, a.aware - dt * 0.035);
    else a.aware = Math.max(0, a.aware - dt * 0.05);

    // --- movement ---
    let targetX, speed;
    if (a.mode === 'escort' && sh.convoy) {
      const cv = sh.convoy;
      a.zig += dt * 0.25;
      targetX = cv.x - cv.dir * a.offset + Math.sin(a.zig) * 90;
      speed = cv.speed;
      if (a.aware > 0.55) { a.mode = 'search'; a.searchT = 0; a.lkp = a.lkp || { x: s.x, y: 60 }; }
    } else if (a.mode === 'hunt' || (a.mode === 'escort' && !sh.convoy)) {
      // sweep the level from end to end
      targetX = sh.dir > 0 ? this.W - 100 : 100;
      if (Math.abs(sh.x - targetX) < 40) sh.dir = -sh.dir;
      speed = vmax * 0.55;
      if (a.aware > 0.55) { a.mode = 'search'; a.searchT = 0; a.lkp = a.lkp || { x: s.x, y: 60 }; }
    } else if (a.mode === 'search') {
      a.searchT += dt;
      const l = a.lkp || { x: sh.x, y: 50 };
      targetX = l.x + Math.sin(a.searchT * 0.5) * 220;
      speed = vmax * 0.6;
      if (a.searchT > 30 && a.aware < 0.4) a.mode = sh.hunter ? 'hunt' : 'escort';
    } else { // attack
      const l = a.lkp;
      if (!l) { a.mode = 'search'; return; }
      speed = vmax;
      const ahead = (l.x - sh.x) * sh.dir;
      if (a.pattern > 0 || (Math.abs(sh.x - l.x) < 26 && a.reloadT <= 0)) {
        // drop a pattern along the track
        if (a.pattern === 0) { a.pattern = c.charges; }
        targetX = sh.x + sh.dir * 100;
        if (a.dropCd <= 0) {
          a.dropCd = 0.32;
          a.pattern--;
          this.dropCharge(sh, l);
          if (a.pattern === 0) { a.reloadT = 7 / d.enemySpeed; a.runOn = 1.6; }
        }
      } else if (a.runOn > 0) {
        a.runOn -= dt;
        targetX = sh.x + sh.dir * 100;
      } else {
        targetX = l.x;
        // hedgehog: thrown ahead while the target is still in front
        if (c.hedgehog && a.hhCd <= 0 && ahead > 140 && ahead < 230) {
          a.hhCd = 11 / d.enemySpeed;
          this.fireHedgehog(sh, l);
        }
      }
      a.reloadT -= dt;
      if (a.aware < 0.45) { a.mode = 'search'; a.searchT = 0; }
      // star shells at night
      if (lv.time === 'night' && a.flareCd <= 0 && Math.abs(l.x - sh.x) < 700) {
        a.flareCd = 14;
        this.flares.push({ x: l.x + this.rand.range(-120, 120), y: -260, vy: 30, t: 0, life: 9 });
        this.emit({ t: 'flare' });
      }
    }

    // turn towards the target (slow down while turning)
    const wantDir = targetX > sh.x + 30 ? 1 : targetX < sh.x - 30 ? -1 : sh.dir;
    if (wantDir !== sh.dir && a.turnT <= 0) a.turnT = 1.4;
    if (a.turnT > 0) {
      a.turnT -= dt;
      sh.speed = approach(sh.speed, vmax * 0.25, dt * 25);
      if (a.turnT <= 0.7 && sh.dir !== wantDir) sh.dir = wantDir;
    } else {
      sh.speed = approach(sh.speed, Math.min(vmax, Math.max(speed, Math.abs(targetX - sh.x) * 0.5)), dt * 12);
    }
    sh.flip = approach(sh.flip, sh.dir, dt * 1.6);
    sh.x += sh.dir * sh.speed * dt;
    sh.x = clamp(sh.x, -400, this.W + 400);

    // deck guns at a surfaced boat
    if (s.alive && s.y < 3 && a.aware >= 1 && a.gunCd <= 0 && Math.abs(s.x - sh.x) < 900 && this.state === 'play') {
      a.gunCd = (2.6 / c.gun) / d.enemySpeed;
      const gx = sh.x, gy = -c.height * 0.5;
      const lead = s.vx * Math.abs(s.x - sh.x) / 300;
      const tx = s.x + lead + this.rand.gauss() * (50 / d.accuracy);
      const t = Math.max(0.4, Math.abs(tx - gx) / 300);
      this.shells.push({ x: gx, y: gy, vx: (tx - gx) / t, vy: (0 - gy - 0.5 * 120 * t * t) / t, own: false, life: 6 });
      this.emit({ t: 'enemyGun', x: gx, y: gy });
    }
  }

  beamX(sh) { return sh.x + sh.dir * (220 + Math.sin(sh.ai.beam) * 200); }

  dropCharge(sh, l) {
    const d = this.diff;
    const side = this.rand() < 0.5 ? -1 : 1;
    const setDepth = clamp(l.y + this.rand.gauss() * (28 / d.accuracy), 15, 600);
    this.charges.push({ id: nextId++, kind: 'dc', x: sh.x - sh.dir * sh.c.len * 0.45, y: -3, vx: side * this.rand.range(0, 25), vy: 0, setDepth, r: 78, dmg: 55, spin: this.rand() * 6 });
    this.emit({ t: 'dcDrop', x: sh.x });
  }

  fireHedgehog(sh, l) {
    for (let i = 0; i < 16; i++) {
      const tx = l.x + this.rand.range(-46, 46);
      const t = 1.6;
      this.charges.push({ id: nextId++, kind: 'hh', x: sh.x + sh.dir * sh.c.len * 0.3, y: -sh.c.height * 0.4, vx: (tx - sh.x) / t, vy: -95 + this.rand.range(-10, 10), air: true, r: 20, dmg: 40, contact: true, spin: this.rand() * 6 });
    }
    this.emit({ t: 'hedgehog', x: sh.x });
    this.msg(N_('Hedgehog salvo!'), 'danger');
  }

  stepPlanes(dt) {
    const s = this.sub, d = this.diff;
    for (const p of this.planes) {
      p.t += dt;
      if (p.state === 'down') {
        p.vy = (p.vy || 0) + 60 * dt;
        p.y += p.vy * dt;
        p.x += p.dir * p.speed * 0.6 * dt;
        p.rot = (p.rot || 0) + dt * 0.8 * p.dir;
        if (p.y > 0) {
          p.state = 'gone';
          this.emit({ t: 'splash', x: p.x, size: 2 });
          this.emit({ t: 'explode', x: p.x, y: 0, r: 30, kind: 'plane' });
        }
        continue;
      }
      // detection
      if (s.alive && this.state === 'play' && p.mode === 'patrol') {
        const dx = Math.abs(s.x - p.x);
        const seen = (s.y < 3 && (dx < 650 * this.vis || dx < p.c.radar)) || (s.scopeH > 0.5 && dx < 200 * this.vis);
        if (seen && this.rand() < dt * 2.5 * d.detect) {
          p.mode = 'attack';
          p.target = { x: s.x, y: s.y };
          this.emit({ t: 'planeAlarm' });
          this.msg(N_('Aircraft attacking!'), 'danger');
          for (const sh of this.ships) if (sh.escort && sh.state === 'sail' && Math.abs(sh.x - s.x) < 2200) this.raiseAwareness(sh, 0.8, s.x, s.y, 80);
        }
      }
      let alt = -160;
      if (p.mode === 'attack') {
        const tx = s.alive ? s.x : p.target.x;
        const want = tx > p.x ? 1 : -1;
        if (want !== p.dir && Math.abs(tx - p.x) > 180 && p.type !== 'blimp') { p.dir = want; }
        alt = -70;
        if (Math.abs(tx - p.x) < 24 && p.bombs > 0 && (p.dropCd || 0) <= 0) {
          p.bombs--;
          p.dropCd = 0.35;
          const set = clamp((s.alive ? s.y : 20) + this.rand.gauss() * 18 / d.accuracy, 8, 90);
          this.charges.push({ id: nextId++, kind: 'bomb', x: p.x, y: p.y, vx: p.dir * p.speed * 0.6, vy: 10, air: true, setDepth: set, r: 62, dmg: 48, spin: 0 });
          this.emit({ t: 'bombDrop', x: p.x });
          if (p.bombs === 0) p.mode = 'leave';
        }
        p.dropCd = (p.dropCd || 0) - dt;
      }
      if (p.mode === 'leave') alt = -200;
      p.y = approach(p.y, alt + Math.sin(p.t * 0.8) * 8, dt * 40);
      p.flip = approach(p.flip, p.dir, dt * 2);
      p.x += p.dir * p.speed * dt;
      if (p.x < -300 || p.x > this.W + 300) {
        if (p.turns > 0) { p.turns--; p.dir = -p.dir; }
        else p.state = 'gone';
      }
    }
    this.planes = this.planes.filter((p) => p.state !== 'gone');
  }

  stepTorps(dt) {
    const storm = this.lv.weather === 'storm' ? 1 : 0;
    for (const t of this.torps) {
      if (!t.alive) continue;
      t.x += t.vx * dt;
      t.run += Math.abs(t.vx) * dt;
      t.phase += dt * 3;
      t.y = approachV(t.y, t.depth, TORP_CLIMB * dt);
      if (storm && Math.abs(t.y - t.depth) < 1) t.y = Math.max(0.5, t.y + Math.sin(t.phase) * 2.5 * dt);
      if (t.run > TORP_RANGE) {
        t.alive = false;
        this.emit({ t: 'torpEnd', x: t.x, y: t.y });
        continue;
      }
      // ships
      for (const sh of this.ships) {
        if (sh.state !== 'sail' || t.y > sh.c.draft + 1) continue;
        if (Math.abs(t.x - sh.x) < sh.c.len / 2) {
          t.alive = false;
          if (t.dud) {
            this.emit({ t: 'dud', x: t.x, y: t.y });
            this.msg(N_('Dud! The torpedo failed to explode'), 'warn');
            if (sh.escort) this.raiseAwareness(sh, 0.6, this.sub.x, this.sub.y, 120);
          } else this.torpedoHit(sh, t);
          break;
        }
      }
      if (!t.alive) continue;
      for (const m of this.mines) {
        if (Math.hypot(m.x - t.x, m.y - t.y) < 14) { t.alive = false; this.mineExplode(m); break; }
      }
      if (!t.alive) continue;
      for (const f of this.ice) {
        if (t.y < f.h + 2 && t.x > f.x && t.x < f.x + f.w) { t.alive = false; this.emit({ t: 'explode', x: t.x, y: t.y, r: 40, kind: 'torpedo' }); break; }
      }
      if (t.y > this.seabed(t.x) - 3) { t.alive = false; this.emit({ t: 'explode', x: t.x, y: t.y, r: 40, kind: 'torpedo' }); }
    }
    this.torps = this.torps.filter((t) => t.alive);
  }

  torpedoHit(sh, t) {
    this.stats.torpsHit++;
    sh.hp -= 1;
    sh.known = true;
    this.emit({ t: 'explode', x: t.x, y: Math.min(t.y, sh.c.draft * 0.6), r: 46 + sh.c.len * 0.1, kind: 'torpedo', ship: sh.id });
    this.emit({ t: 'hit', x: t.x });
    if (sh.convoy) sh.convoy.alarm = 1;
    for (const o of this.ships) {
      if (o.escort && o.state === 'sail' && Math.abs(o.x - sh.x) < 1400) this.raiseAwareness(o, 0.55 * this.diff.detect, this.sub.x, this.sub.y, 260);
    }
    if (sh.hp <= 0) this.sink(sh, t.x);
    else {
      sh.damaged = 1;
      sh.fire = 0.6;
      this.msg(N_('{name} hit! Still afloat'), 'good', { name: sh.c.name });
    }
  }

  sink(sh, hitX) {
    sh.state = 'sinking';
    sh.sinkT = 0;
    sh.fire = 1;
    sh.sinkDir = hitX > sh.x ? 1 : -1; // the damaged end goes down first
    if (sh.c.len > 140 && this.rand() < 0.6) sh.broken = true;
    let pts;
    if (sh.escort) {
      this.stats.escorts++;
      pts = this.addScore(sh.c.points);
    } else {
      this.stats.ships++;
      this.stats.tonnage += sh.c.tons;
      pts = this.addScore(sh.c.tons);
    }
    this.emit({ t: 'sunk', x: sh.x, ship: sh.id, cls: sh.cls, burns: !!sh.c.burns, len: sh.c.len });
    this.msg(sh.escort ? N_('{name} sunk! +{p}') : N_('{name} sunk! {tons} t +{p}'), 'good', { name: sh.c.name, tons: sh.c.tons, p: pts });
    if (sh.c.burns) this.emit({ t: 'explode', x: sh.x, y: -10, r: 90, kind: 'tanker' });
  }

  stepCharges(dt) {
    const s = this.sub;
    for (const c of this.charges) {
      if (c.done) continue;
      c.spin += dt * 3;
      if (c.air) {
        c.vy += 120 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        if (c.y >= 0) {
          c.air = false;
          c.vx *= 0.15;
          c.vy = Math.min(c.vy * 0.3, 30);
          this.emit({ t: 'splash', x: c.x, size: c.kind === 'hh' ? 0.4 : 1 });
        }
        continue;
      }
      // sinking: depth charges sink fast, hedgehog bombs faster
      const sink = c.kind === 'hh' ? 55 : c.kind === 'bomb' ? 40 : 34;
      c.vy = approach(c.vy, sink, dt * 60);
      c.vx = approach(c.vx, 0, dt * 20);
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      const bed = this.seabed(c.x);
      const dSub = Math.hypot(s.x - c.x, (s.y - c.y) * 1.5);
      if (c.contact) {
        if (s.alive && Math.abs(s.x - c.x) < SUB_LEN / 2 + 6 && Math.abs(s.y - c.y) < 10) this.blast(c);
        else if (c.y > bed) { c.done = true; this.emit({ t: 'thud', x: c.x, y: bed }); }
        continue;
      }
      if (c.y >= c.setDepth || c.y >= bed - 2 || (s.alive && dSub < 16)) this.blast(c);
      for (const m of this.mines) if (!c.done && Math.hypot(m.x - c.x, m.y - c.y) < 20) this.blast(c);
    }
    this.charges = this.charges.filter((c) => !c.done);
  }

  blast(c) {
    c.done = true;
    const s = this.sub;
    this.emit({ t: 'explode', x: c.x, y: c.y, r: c.r, kind: c.kind });
    if (s.alive) {
      const d = Math.hypot(s.x - c.x, (s.y - c.y) * 1.25) - 12;
      if (d < c.r) {
        const f = Math.pow(1 - Math.max(0, d) / c.r, 1.3);
        this.damageSub(c.dmg * f, c.kind);
        s.vy += (s.y > c.y ? 1 : -1) * 30 * f;
        s.vx += Math.sign(s.x - c.x || 1) * 25 * f;
      } else if (d < c.r * 2.2) this.emit({ t: 'nearMiss', f: 1 - d / (c.r * 2.2) });
    }
    for (const m of this.mines) {
      if (Math.hypot(m.x - c.x, m.y - c.y) < c.r * 0.7) this.mineExplode(m);
    }
    for (const dv of this.divers) {
      if (dv.alive && Math.hypot(dv.x - c.x, dv.y - c.y) < c.r * 0.6) { dv.alive = false; }
    }
  }

  mineExplode(m) {
    if (m.gone) return;
    m.gone = true;
    this.emit({ t: 'explode', x: m.x, y: m.y, r: 70, kind: 'mine' });
    const s = this.sub;
    const d = Math.hypot(s.x - m.x, s.y - m.y) - 10;
    if (s.alive && d < 70) this.damageSub(60 * Math.pow(1 - Math.max(0, d) / 70, 1.2), 'mine');
    // chain reaction
    for (const o of this.mines) if (!o.gone && Math.hypot(o.x - m.x, o.y - m.y) < 55) setTimeoutLike(this, 0.25, () => this.mineExplode(o));
  }

  stepShells(dt) {
    const s = this.sub;
    for (const sh of this.shells) {
      sh.vy += 120 * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.life -= dt;
      if (sh.own) {
        for (const p of this.planes) {
          if (p.state === 'fly' && Math.abs(p.x - sh.x) < (p.type === 'blimp' ? 55 : 24) && Math.abs(p.y - sh.y) < (p.type === 'blimp' ? 18 : 10)) {
            sh.life = 0;
            p.hp--;
            this.emit({ t: 'explode', x: sh.x, y: sh.y, r: 14, kind: 'flak' });
            if (p.hp <= 0) {
              p.state = 'down';
              this.stats.planes++;
              const pts = this.addScore(p.c.points);
              this.msg(N_('{name} shot down! +{p}'), 'good', { name: p.c.name, p: pts });
              this.emit({ t: 'planeDown', x: p.x, y: p.y });
            }
          }
        }
        if (sh.life > 0 && sh.y > -60) {
          for (const sp of this.ships) {
            if (sp.state === 'sail' && Math.abs(sp.x - sh.x) < sp.c.len / 2 && sh.y > -sp.c.height && sh.y < 2) {
              sh.life = 0;
              sp.known = true;
              sp.gunDmg = (sp.gunDmg || 0) + (sp.c.small ? 0.5 : sp.escort ? 0.25 : 0.1);
              this.emit({ t: 'explode', x: sh.x, y: sh.y, r: 16, kind: 'shell' });
              if (sp.escort) this.raiseAwareness(sp, 1, this.sub.x, 0, 30);
              if (sp.gunDmg >= 1) {
                sp.gunDmg = 0;
                sp.hp--;
                if (sp.hp <= 0) this.sink(sp, sh.x);
                else { sp.damaged = 1; sp.fire = 0.5; }
              }
              break;
            }
          }
        }
      } else if (s.alive && Math.abs(s.x - sh.x) < SUB_LEN / 2 && sh.y > -10 && sh.y < 6) {
        sh.life = 0;
        this.emit({ t: 'explode', x: sh.x, y: sh.y, r: 18, kind: 'shell' });
        this.damageSub(9, 'gunfire');
      }
      if (sh.life > 0 && sh.y > 0) {
        sh.life = 0;
        this.emit({ t: 'splash', x: sh.x, size: 0.6 });
      }
    }
    this.shells = this.shells.filter((x) => x.life > 0);
  }

  stepMisc(dt) {
    const s = this.sub;
    // timers from mine chains
    if (this.timers) {
      for (const t of this.timers) { t.t -= dt; if (t.t <= 0) t.f(); }
      this.timers = this.timers.filter((t) => t.t > 0);
    }
    this.mines = this.mines.filter((m) => !m.gone);
    for (const m of this.mines) {
      m.phase += dt;
      if (s.alive && s.invuln <= 0 && Math.hypot(s.x - m.x, s.y - m.y) < 22) this.mineExplode(m);
    }
    for (const d of this.decoys) d.t += dt;
    this.decoys = this.decoys.filter((d) => d.t < d.life);
    for (const f of this.flares) { f.t += dt; f.y = Math.min(-40, f.y + f.vy * dt); }
    this.flares = this.flares.filter((f) => f.t < f.life);
    for (const d of this.divers) {
      if (!d.alive) continue;
      d.phase += dt;
      d.x += d.dir * 8 * dt;
      d.y += Math.sin(d.phase * 0.7) * 3 * dt;
      if (d.x < 80 || d.x > this.W - 80 || this.rand() < dt * 0.05) d.dir = -d.dir;
      if (s.alive && Math.abs(s.x - d.x) < SUB_LEN / 2 + 6 && Math.abs(s.y - d.y) < 16) {
        if (s.divers < 6) {
          d.alive = false;
          s.divers++;
          const p = this.addScore(250);
          this.emit({ t: 'diver', x: d.x, y: d.y });
          this.msg(s.divers === 6 ? N_('Diver rescued +{p} - boat is full, surface!') : N_('Diver rescued +{p}'), 'good', { p });
        }
      }
    }
    this.divers = this.divers.filter((d) => d.alive);
  }

  updateAlert(dt) {
    let a = 0;
    for (const sh of this.ships) if (sh.escort && sh.state === 'sail') a = Math.max(a, Math.min(1, sh.ai.aware));
    for (const p of this.planes) if (p.mode === 'attack') a = 1;
    this.alert = approach(this.alert, a, dt * 2);
  }

  damageSub(amount, cause, quiet) {
    const s = this.sub;
    if (!s.alive || s.invuln > 0 || this.state !== 'play') return;
    const dmg = amount * this.diff.damage;
    s.hull -= dmg;
    if (!quiet) this.emit({ t: 'subHit', dmg, cause });
    if (s.hull <= 0) {
      s.hull = 0;
      s.alive = false;
      this.lives--;
      this.state = 'dying';
      this.stateT = 0;
      this.emit({ t: 'subLost', x: s.x, y: s.y, cause });
      this.emit({ t: 'explode', x: s.x, y: s.y, r: 80, kind: 'sub' });
      this.msg({ depth: N_('Crushed by the deep'), rammed: N_('Rammed and sunk'), mine: N_('Struck a mine'), seabed: N_('Wrecked on the seabed') }[cause] || N_('Boat lost!'), 'danger');
    }
  }

  respawn() {
    const old = this.sub;
    // safest spot: the end of the level farthest from aware escorts
    let left = 0, right = 0;
    for (const sh of this.ships) if (sh.escort) { if (sh.x < this.W / 2) left++; else right++; }
    const x = left <= right ? this.W * 0.12 : this.W * 0.88;
    const s = this.newSub(x, 80, x < this.W / 2 ? 1 : -1);
    s.torps = Math.max(old.torps, 6);
    s.decoys = Math.max(old.decoys, 1);
    s.invuln = 4;
    this.sub = s;
    for (const sh of this.ships) if (sh.escort) { sh.ai.aware = Math.min(sh.ai.aware, 0.2); sh.ai.mode = sh.hunter ? 'hunt' : (sh.convoy ? 'escort' : 'hunt'); sh.ai.pattern = 0; }
    this.charges = this.charges.filter((c) => c.air);
    this.state = 'play';
    this.stateT = 0;
    this.msg(N_('New boat on station'), 'info');
  }

  checkLevel() {
    if (this.state === 'dying' && this.stateT > 3.2) {
      if (this.lives > 0) this.respawn();
      else { this.state = 'gameover'; this.stateT = 0; this.emit({ t: 'gameover' }); }
    }
    if (this.state !== 'play') return;
    if (this.stats.tonnage >= this.quota) {
      this.state = 'complete';
      this.stateT = 0;
      this.computeBonus();
      this.emit({ t: 'complete' });
      this.msg(N_('Patrol quota met! Return to base'), 'title');
      return;
    }
    if (this.waveIndex >= this.lv.waves.length) {
      const left = this.ships.some((sh) => !sh.escort && sh.state === 'sail');
      const sinking = this.ships.some((sh) => sh.state === 'sinking' && !sh.escort);
      if (!left && !sinking) {
        this.state = 'failed';
        this.stateT = 0;
        this.lives--;
        this.emit({ t: 'failed' });
        this.msg(N_('The convoy got away. Quota not met'), 'danger');
      }
    }
  }

  computeBonus() {
    const s = this.sub;
    const b = {
      torpedoes: s.torps * 150,
      hull: Math.round(s.hull) * 25,
      divers: s.divers * 500,
      time: Math.max(0, Math.round((420 - this.time) * 15)),
    };
    this.stats.divers += s.divers;
    s.divers = 0;
    let total = 0;
    for (const k in b) total += b[k];
    b.total = this.addScore(total);
    this.bonus = b;
  }
}

function approachV(v, target, step) { return v < target ? Math.min(target, v + step) : Math.max(target, v - step); }

function setTimeoutLike(world, t, f) {
  (world.timers || (world.timers = [])).push({ t, f });
}

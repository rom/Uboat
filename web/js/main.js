// Boot, screens, game flow and the main loop.

import { World } from './world.js';
import { LEVELS, DIFFICULTIES, difficulty, levelQuota, THEATRES, TIMES, WEATHERS } from './levels.js';
import { Renderer, PALETTES } from './render.js';
import { Input, setupTouch } from './input.js';
import { Audio } from './audio.js';
import { api } from './api.js';
import { ACTIONS, DEFAULT_KEYS, loadSettings, saveSettings, keyLabel } from './settings.js';
import { t as tr, locale, onLang, pickLang, setLang } from './i18n.js';
import { mountFlags, showFlags } from './flags.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
const settings = loadSettings();
const input = new Input(settings);
const audio = new Audio();
const canvas = $('#game');
const renderer = new Renderer(canvas, settings);

let cfg = {
  title: 'Undervattensbåt', difficulties: DIFFICULTIES.map((d) => d.id), defaultDifficulty: 'normal',
  levels: LEVELS.length, scoresPerTable: 10, maxNameLength: 14, allowLevelSelect: true, startLives: 0, touchControls: 'auto', music: true, version: '',
};

// --- state ------------------------------------------------------------------
let mode = 'title';          // title | brief | play | paused | done | over
let world = null;            // current World (also the attract mode demo)
let game = null;             // { diff, level, score, lives, token, start }
let screenStack = [];
let lastScoresDiff = null;

function diffId() { return settings.difficulty || cfg.defaultDifficulty; }

// --- screens -----------------------------------------------------------------
function show(id, push = true) {
  const cur = $('.screen.active');
  if (cur && push && cur.id !== id) screenStack.push(cur.id);
  for (const s of $$('[data-screen]')) s.classList.toggle('active', s.id === id);
  if (id) {
    const first = $(`#${id} .primary`) || $(`#${id} button`);
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 30);
  }
  updateChrome();
}
function hideScreens() { for (const s of $$('[data-screen]')) s.classList.remove('active'); updateChrome(); }
function back() {
  const prev = screenStack.pop();
  if (prev) show(prev, false);
  else if (mode === 'paused') show('pause', false);
  else show('title', false);
}

function updateChrome() {
  const playing = mode === 'play';
  const touchOn = settings.touch === 'on' || (settings.touch === 'auto' && cfg.touchControls !== 'off' && (cfg.touchControls === 'on' || matchMedia('(pointer: coarse)').matches));
  $('#touch').hidden = !(playing && touchOn);
  $('#pause-btn').hidden = !(playing && touchOn);
  showFlags(!playing);
}

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('on'), 2200);
}

const reason = (err) => (err instanceof TypeError ? tr('no contact with the server') : tr(err.message));

/** After a language change: fills the open screen again and keeps the focus. */
function refreshScreen() {
  const at = focusables().indexOf(document.activeElement);
  const id = $('.screen.active')?.id;
  const fill = { difficulty: buildDifficulty, levels: buildLevels, scores: () => buildScores(), settings: buildSettings, brief: fillBrief, done: fillDone, over: fillOver }[id];
  if (binding) { input.onKeyCapture = null; binding = null; }
  refreshTitle();
  if (fill) fill();
  if (at >= 0) focusables()[at]?.focus({ preventScroll: true });
}

// --- title and menus -------------------------------------------------------------
function refreshTitle() {
  const d = difficulty(diffId());
  $('#diff-label').textContent = tr(d.name);
  $('#btn-levels').hidden = !cfg.allowLevelSelect;
  $('#btn-fs').hidden = framed || !document.documentElement.requestFullscreen;
  $('#arcade-hint').hidden = !framed;
  $('#version').textContent = cfg.version ? 'v' + cfg.version : '';
  const k = settings.keys;
  const touchOnly = window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
  if (touchOnly) $('#title-hint').textContent = tr('Touch: left stick steers and dives · buttons fire, raise the periscope and use the gun');
  else $('#title-hint').textContent = tr('{move} steer · {fire} torpedo · {scope} periscope · {gun} gun · {pause} pause', {
    move: `${keyLabel(k.left[0])}${keyLabel(k.right[0])}${keyLabel(k.up[0])}${keyLabel(k.down[0])}`,
    fire: keyLabel(k.fire[0]), scope: keyLabel(k.scope[0]), gun: keyLabel(k.gun[0]), pause: keyLabel(k.pause[0]),
  });
}

function buildDifficulty() {
  const box = $('#diff-cards');
  box.innerHTML = '';
  DIFFICULTIES.forEach((d, i) => {
    const b = document.createElement('button');
    b.className = d.id === diffId() ? 'sel' : '';
    b.innerHTML = `<span>${tr(d.name)}</span><span class="pips">${'●'.repeat(i + 1)}${'○'.repeat(5 - i)}</span><small>${d.lives === 1 ? tr('1 boat') : tr('{n} boats', { n: d.lives })} · ${tr('{n} torpedoes', { n: d.torpedoes })} · ${tr('score ×{n}', { n: d.scoreMul.toLocaleString(locale()) })}</small>`;
    b.addEventListener('click', () => {
      settings.difficulty = d.id;
      saveSettings(settings);
      audio.select();
      refreshTitle();
      back();
    });
    box.appendChild(b);
  });
}

function buildLevels() {
  const grid = $('#level-grid');
  grid.innerHTML = '';
  const reached = settings.reached[diffId()] || 1;
  $('#levels-sub').textContent = tr('{difficulty}: levels you have reached are open.', { difficulty: tr(difficulty(diffId()).name) });
  LEVELS.forEach((lv, i) => {
    const b = document.createElement('button');
    const open = i + 1 <= reached;
    b.disabled = !open;
    b.innerHTML = `<span class="n">${String(i + 1).padStart(2, '0')} · ${tr(lv.op)}</span><span>${open ? tr(lv.name) : tr('Locked')}</span><small>${tr(THEATRES[lv.theatre].name)} · ${tr(TIMES[lv.time])} · ${tr(WEATHERS[lv.weather])}</small>`;
    b.addEventListener('click', () => { audio.select(); newGame(i); });
    grid.appendChild(b);
  });
}

async function buildScores(d) {
  d = d || lastScoresDiff || diffId();
  lastScoresDiff = d;
  const tabs = $('#score-tabs');
  tabs.innerHTML = '';
  for (const x of DIFFICULTIES) {
    const b = document.createElement('button');
    b.textContent = tr(x.name);
    b.className = x.id === d ? 'on' : '';
    b.addEventListener('click', () => buildScores(x.id));
    tabs.appendChild(b);
  }
  const body = $('#score-body');
  body.innerHTML = `<tr><td colspan="6">${tr('Loading…')}</td></tr>`;
  try {
    const r = await api.scores(d);
    body.innerHTML = '';
    if (!r.entries.length) body.innerHTML = `<tr><td colspan="6">${tr('No scores yet. Be the first!')}</td></tr>`;
    r.entries.forEach((e, i) => {
      const row = document.createElement('tr');
      if (game && game.lastRank === i + 1 && game.diff.id === d) row.className = 'me';
      const cells = [i + 1, e.name, e.score.toLocaleString(locale()), e.level, e.tonnage.toLocaleString(locale()), new Date(e.date).toLocaleDateString(locale())];
      for (const c of cells) { const td = document.createElement('td'); td.textContent = c; row.appendChild(td); }
      body.appendChild(row);
    });
  } catch (err) {
    body.innerHTML = '';
    const row = document.createElement('tr'), td = document.createElement('td');
    td.colSpan = 6; td.textContent = tr('High scores unavailable: {error}', { error: reason(err) });
    row.appendChild(td); body.appendChild(row);
  }
}

// --- settings screen -----------------------------------------------------------------
let binding = null;
function buildSettings() {
  const t = $('#binds');
  t.innerHTML = '';
  for (const a of ACTIONS) {
    const row = document.createElement('tr');
    const td = document.createElement('td');
    td.textContent = tr(a.name);
    row.appendChild(td);
    for (let slot = 0; slot < 2; slot++) {
      const c = document.createElement('td');
      const b = document.createElement('button');
      b.textContent = keyLabel(settings.keys[a.id][slot]);
      b.addEventListener('click', () => startBind(a.id, slot, b));
      c.appendChild(b);
      row.appendChild(c);
    }
    t.appendChild(row);
  }
  const pal = $('#set-palette');
  pal.innerHTML = '';
  for (const [id, p] of Object.entries(PALETTES)) { const o = document.createElement('option'); o.value = id; o.textContent = tr(p.name); pal.appendChild(o); }
  pal.value = settings.palette;
  $('#set-subcolor').value = settings.subColor;
  $('#set-hudcolor').value = settings.hudColor || (PALETTES[settings.palette] || PALETTES.classic).hud;
  $('#set-quality').value = settings.quality;
  $('#set-hudscale').value = settings.hudScale;
  $('#set-shake').value = settings.shake;
  $('#set-crt').checked = settings.crt;
  $('#set-motion').checked = settings.reduceMotion;
  $('#set-aim').checked = settings.aimAid;
  $('#set-volume').value = settings.volume;
  $('#set-sfx').checked = settings.sfx;
  $('#set-music').checked = settings.music ?? cfg.music;
  $('#set-touch').value = settings.touch;
  $('#set-vibrate').checked = settings.vibrate;
  $('#pad-status').textContent = input.padConnected ? tr('Gamepad connected.') : tr('No gamepad detected (press a button to wake it).');
}

function startBind(action, slot, btn) {
  if (binding) binding.btn.classList.remove('wait');
  binding = { action, slot, btn };
  btn.classList.add('wait');
  btn.textContent = tr('press key…');
  input.onKeyCapture = (code) => {
    input.onKeyCapture = null;
    btn.classList.remove('wait');
    if (code !== 'Delete' && code !== 'Backspace') {
      // a key belongs to one action only
      for (const a of ACTIONS) settings.keys[a.id] = settings.keys[a.id].map((c) => (c === code ? '' : c));
      settings.keys[action][slot] = code;
    } else settings.keys[action][slot] = '';
    binding = null;
    saveSettings(settings);
    buildSettings();
    refreshTitle();
    audio.click();
  };
}

function applySettings() {
  const p = { ...(PALETTES[settings.palette] || PALETTES.classic) };
  if (settings.hudColor) p.hud = settings.hudColor;
  const r = document.documentElement.style;
  r.setProperty('--hud', p.hud);
  r.setProperty('--accent', p.accent);
  r.setProperty('--danger', p.danger);
  r.setProperty('--good', p.good);
  document.documentElement.classList.toggle('reduce-motion', !!settings.reduceMotion);
  audio.setVolume(settings.volume);
  audio.setEnabled(settings.sfx);
  audio.setMusic(settings.music ?? cfg.music);
  resize();
  updateChrome();
}

function wireSettings() {
  for (const b of $$('#set-tabs button')) {
    b.addEventListener('click', () => {
      for (const x of $$('#set-tabs button')) x.classList.toggle('on', x === b);
      for (const p of $$('#settings [data-pane]')) p.hidden = p.dataset.pane !== b.dataset.tab;
    });
  }
  const bind = (sel, key, conv = (v) => v, prop = 'value') => {
    $(sel).addEventListener('input', (e) => { settings[key] = conv(e.target[prop]); saveSettings(settings); applySettings(); });
  };
  bind('#set-palette', 'palette');
  bind('#set-subcolor', 'subColor');
  bind('#set-hudcolor', 'hudColor');
  bind('#set-quality', 'quality');
  bind('#set-hudscale', 'hudScale', Number);
  bind('#set-shake', 'shake', Number);
  bind('#set-crt', 'crt', Boolean, 'checked');
  bind('#set-motion', 'reduceMotion', Boolean, 'checked');
  bind('#set-aim', 'aimAid', Boolean, 'checked');
  bind('#set-volume', 'volume', Number);
  bind('#set-sfx', 'sfx', Boolean, 'checked');
  bind('#set-music', 'music', Boolean, 'checked');
  bind('#set-touch', 'touch');
  bind('#set-vibrate', 'vibrate', Boolean, 'checked');
}

// --- game flow -------------------------------------------------------------------------
async function newGame(level = 0) {
  audio.unlock();
  const d = difficulty(diffId());
  game = { diff: d, level, score: 0, lives: cfg.startLives || d.lives, token: null, stats: { tonnage: 0, ships: 0 }, startLevel: level + 1 };
  screenStack = [];
  try { game.token = (await api.startRun(d.id, level + 1)).token; } catch (e) { game.token = null; toast(tr('Offline: scores will not be saved')); }
  briefing();
}

function briefing() {
  mode = 'brief';
  game.levelStartScore = game.score;
  game.levelStartLives = game.lives;
  fillBrief();
  // show the level's sea behind the briefing
  world = new World({ level: game.level, diff: game.diff, lives: game.lives, score: game.score });
  world.events.length = 0;
  renderer.setWorld(world);
  show('brief', false);
}

function fillBrief() {
  const lv = LEVELS[game.level];
  $('#brief-op').textContent = tr('Operation {name} · Level {n} of {of}', { name: tr(lv.op), n: game.level + 1, of: LEVELS.length });
  $('#brief-title').textContent = tr(lv.name);
  const tags = [tr(THEATRES[lv.theatre].name), tr(TIMES[lv.time]), tr(WEATHERS[lv.weather])];
  if (lv.thermo) tags.push(tr('layer {n} m', { n: lv.thermo }));
  if (lv.mines) tags.push(tr('minefield'));
  if (lv.ice) tags.push(tr('pack ice'));
  if (lv.planes) tags.push(tr('aircraft'));
  if (lv.hunters) tags.push(tr('hunter group'));
  $('#brief-tags').innerHTML = '';
  for (const t of tags) { const s = document.createElement('span'); s.textContent = t; $('#brief-tags').appendChild(s); }
  $('#brief-text').textContent = tr(lv.brief);
  const facts = [[tr('Quota'), levelQuota(lv).toLocaleString(locale()) + ' t'], [tr('Convoys'), lv.waves.length], [tr('Seabed'), '≈' + lv.seabed + ' m'], [tr('Boats left'), game.lives], [tr('Difficulty'), tr(game.diff.name)], [tr('Score'), game.score.toLocaleString(locale())]];
  $('#brief-facts').innerHTML = '';
  for (const [k, v] of facts) {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    $('#brief-facts').append(dt, dd);
  }
}

function launch() {
  mode = 'play';
  hideScreens();
  input.consume();
  audio.klaxon();
  canvas.focus();
}

function pause() {
  if (mode !== 'play') return;
  mode = 'paused';
  screenStack = [];
  show('pause', false);
}
function resume() { mode = 'play'; screenStack = []; hideScreens(); input.consume(); }

function levelDone() {
  mode = 'done';
  const w = world;
  game.score = w.score;
  game.lives = w.lives;
  game.stats.tonnage += w.stats.tonnage;
  game.stats.ships += w.stats.ships;
  const reached = Math.min(LEVELS.length, game.level + 2);
  if ((settings.reached[game.diff.id] || 1) < reached) { settings.reached[game.diff.id] = reached; saveSettings(settings); }
  fillDone();
  show('done', false);
}

function fillDone() {
  const w = world;
  $('#done-title').textContent = tr(w.lv.name);
  const b = w.bonus || {};
  const mul = game.diff.scoreMul;
  const rows = [
    [tr('Ships sunk'), `${w.stats.ships} · ${w.stats.tonnage.toLocaleString(locale())} t`],
    [tr('Escorts sunk'), w.stats.escorts], [tr('Aircraft downed'), w.stats.planes], [tr('Divers rescued'), w.stats.divers],
    [tr('Torpedo hits'), `${w.stats.torpsHit} / ${w.stats.torpsFired}`],
    [tr('Torpedoes left bonus'), Math.round(b.torpedoes * mul).toLocaleString(locale())], [tr('Hull bonus'), Math.round(b.hull * mul).toLocaleString(locale())],
    [tr('Divers aboard bonus'), Math.round(b.divers * mul).toLocaleString(locale())], [tr('Speed bonus'), Math.round(b.time * mul).toLocaleString(locale())],
  ];
  const t = $('#done-table');
  t.innerHTML = '';
  for (const [k, v] of rows) { const row = t.insertRow(); row.insertCell().textContent = k; row.insertCell().textContent = v; }
  const total = t.insertRow(); total.className = 'total'; total.insertCell().textContent = tr('Score'); total.insertCell().textContent = w.score.toLocaleString(locale());
  const last = game.level + 1 >= LEVELS.length;
  $('#done-op').textContent = last ? tr('Campaign complete!') : tr('Patrol complete');
  $('#done [data-go=next]').textContent = last ? tr('Finish') : tr('Next patrol');
}

function nextLevel() {
  if (game.level + 1 >= LEVELS.length) { gameOver(true); return; }
  game.level++;
  briefing();
}

function retryAfterFail() {
  game.score = world.score;
  game.lives = world.lives;
  if (game.lives <= 0) { gameOver(false); return; }
  toast(tr('Quota missed. Try the patrol again.'));
  briefing();
}

async function gameOver(victory) {
  mode = 'over';
  const w = world;
  game.score = w.score;
  game.victory = victory;
  game.final = { tonnage: game.stats.tonnage + (victory ? 0 : w.stats.tonnage), ships: game.stats.ships + (victory ? 0 : w.stats.ships) };
  fillOver();
  victory ? audio.fanfare() : audio.dirge();
  let qualifies = false;
  try {
    const r = await api.scores(game.diff.id);
    qualifies = game.score > 0 && (r.entries.length < r.size || game.score > r.entries[r.entries.length - 1].score);
  } catch { qualifies = false; }
  $('#name-entry').hidden = !qualifies || !game.token;
  $('#btn-submit').hidden = !qualifies || !game.token;
  if (qualifies && game.token) {
    const inp = $('#name-input');
    inp.maxLength = cfg.maxNameLength;
    inp.value = settings.name || '';
    show('over', false);
    setTimeout(() => inp.focus(), 60);
  } else {
    show('over', false);
    submitScore(settings.name || 'Captain', true);
  }
}

function fillOver() {
  $('#over-title').textContent = game.victory ? tr('Campaign complete') : tr('Boat lost');
  $('#over-score').textContent = game.score.toLocaleString(locale());
  $('#over-stats').textContent = tr('{difficulty} · reached level {n} · {tons} t sunk', { difficulty: tr(game.diff.name), n: game.level + 1, tons: game.final.tonnage.toLocaleString(locale()) });
}

async function submitScore(name, quiet) {
  if (!game || !game.token) return;
  const token = game.token;
  game.token = null;
  try {
    const r = await api.submit({
      token, name: name || 'Captain', score: game.score, level: game.level + 1,
      tonnage: game.final.tonnage, ships: game.final.ships, difficulty: game.diff.id,
    });
    game.lastRank = r.rank;
    if (!quiet) {
      toast(r.rank ? tr('Saved — rank {n}!', { n: r.rank }) : tr('Score saved'));
      show('scores', false);
      buildScores(game.diff.id);
    }
  } catch (e) {
    if (!quiet) toast(tr('Could not save: {error}', { error: reason(e) }));
  }
}

function buildNameKeys() {
  const box = $('#name-keys');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ0123456789-_.'.split('');
  for (const ch of chars) {
    const b = document.createElement('button');
    b.textContent = ch;
    b.addEventListener('click', () => { const i = $('#name-input'); if (i.value.length < i.maxLength) i.value += ch; });
    box.appendChild(b);
  }
  const sp = document.createElement('button'); sp.textContent = '␣'; sp.addEventListener('click', () => { const i = $('#name-input'); if (i.value.length < i.maxLength) i.value += ' '; });
  const del = document.createElement('button'); del.textContent = '⌫'; del.className = 'wide'; del.addEventListener('click', () => { const i = $('#name-input'); i.value = i.value.slice(0, -1); });
  const ok = document.createElement('button'); ok.textContent = 'OK'; ok.className = 'wide'; ok.addEventListener('click', () => $('#btn-submit').click());
  box.append(sp, del, ok);
}

// --- actions from buttons ------------------------------------------------------------------
const actions = {
  play: () => newGame(0),
  difficulty: () => { buildDifficulty(); show('difficulty'); },
  levels: () => { buildLevels(); show('levels'); },
  scores: () => { show('scores'); buildScores(diffId()); },
  settings: () => { buildSettings(); show('settings'); },
  help: () => show('help'),
  back,
  fullscreen: () => { const d = document.documentElement; (document.fullscreenElement ? document.exitFullscreen() : d.requestFullscreen({ navigationUI: 'hide' })).catch(() => {}); },
  launch,
  resume,
  restart: () => { game.score = game.levelStartScore; game.lives = game.levelStartLives; briefing(); },
  quit: () => { gameOver(false); },
  next: nextLevel,
  submit: () => {
    const name = $('#name-input').value.trim() || 'Captain';
    settings.name = name;
    saveSettings(settings);
    submitScore(name, false);
  },
  title: () => toTitle(),
  'reset-keys': () => { settings.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); saveSettings(settings); buildSettings(); refreshTitle(); },
  'hud-reset': () => { settings.hudColor = ''; saveSettings(settings); buildSettings(); applySettings(); },
};

function toTitle() {
  mode = 'title';
  game = null;
  screenStack = [];
  startAttract();
  refreshTitle();
  show('title', false);
}

// --- attract mode: a calm sea with a convoy passing --------------------------------------
function startAttract() {
  const lvl = [0, 4, 8, 12, 16, 20, 6][Math.floor(Math.random() * 7)];
  world = new World({ level: lvl, diff: difficulty('supereasy'), lives: 9, seed: Date.now() & 0xffff });
  world.sub.y = 90;
  world.sub.invuln = 1e9;
  world.attract = true;
  world.waveTimer = 0.5;
  renderer.setWorld(world);
}

// --- events -> sound ---------------------------------------------------------------------------
function onEvent(e) {
  renderer.handle(e);
  if (world.attract && e.t !== 'ping' && e.t !== 'explode') return;
  const near = (x) => Math.abs(x - world.sub.x) < 1400;
  switch (e.t) {
    case 'ping': if (!world.attract || Math.random() < 0.3) audio.ping(Math.abs(e.x - world.sub.x)); break;
    case 'launch': audio.launch(); break;
    case 'explode':
      if (world.attract) break;
      if (e.kind === 'dc' || e.kind === 'bomb' || e.kind === 'mine') audio.depthCharge(near(e.x) ? 1 : 0.4);
      else if (e.kind === 'hh') audio.explosion(0.4, true);
      else if (e.kind === 'shell' || e.kind === 'flak') audio.explosion(0.3, false);
      else audio.explosion(e.r / 50, e.y > 3);
      break;
    case 'gun': audio.gun(); break;
    case 'enemyGun': audio.enemyGun(); break;
    case 'splash': if (near(e.x)) audio.splash(); break;
    case 'sunk': audio.sunk(); vibrate([40, 30, 80]); break;
    case 'creak': audio.creak(); break;
    case 'alarm': case 'planeAlarm': audio.alarm(); break;
    case 'subHit': vibrate(Math.min(200, e.dmg * 6)); break;
    case 'diver': audio.diver(); break;
    case 'divers': audio.fanfare(); break;
    case 'denied': audio.denied(); break;
    case 'reloaded': audio.reload(); break;
    case 'dud': audio.dud(); break;
    case 'surface': audio.surface(); break;
    case 'dive': audio.klaxon(); audio.bubbles(); break;
    case 'decoy': audio.bubbles(); break;
    case 'click': audio.click(); break;
    case 'scope': audio.click(); break;
    case 'plane': audio.plane(); break;
    case 'complete': audio.fanfare(); break;
    case 'subLost': audio.explosion(2, true); break;
    default:
  }
}

function vibrate(p) { if (settings.vibrate && navigator.vibrate) navigator.vibrate(p); }
renderer.onThunder = () => audio.thunder();

// --- menu navigation with keys and gamepad ---------------------------------------------------
function focusables() {
  const scr = $('.screen.active');
  if (!scr) return [];
  return $$('button, select, input', scr).filter((el) => !el.disabled && el.offsetParent !== null && !el.closest('[hidden]'));
}

function moveFocus(dx, dy) {
  const els = focusables();
  if (!els.length) return;
  const cur = document.activeElement;
  if (!els.includes(cur)) { els[0].focus(); return; }
  if (cur.tagName === 'INPUT' && cur.type === 'range' && dx) {
    cur.value = Number(cur.value) + dx * Number(cur.step || 1);
    cur.dispatchEvent(new Event('input'));
    return;
  }
  if (cur.tagName === 'SELECT' && dx) {
    cur.selectedIndex = Math.max(0, Math.min(cur.options.length - 1, cur.selectedIndex + dx));
    cur.dispatchEvent(new Event('input'));
    return;
  }
  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let best = null, bd = Infinity;
  for (const el of els) {
    if (el === cur) continue;
    const q = el.getBoundingClientRect();
    const ex = q.left + q.width / 2, ey = q.top + q.height / 2;
    const ddx = ex - cx, ddy = ey - cy;
    const along = dx ? ddx * dx : ddy * dy;
    if (along <= 2) continue;
    const across = dx ? Math.abs(ddy) : Math.abs(ddx);
    const d = along + across * 2.5;
    if (d < bd) { bd = d; best = el; }
  }
  if (!best && dy) { // wrap vertically
    const i = els.indexOf(cur);
    best = els[(i + dy + els.length) % els.length];
  }
  if (best) { best.focus({ preventScroll: false }); best.scrollIntoView({ block: 'nearest' }); audio.click(); }
}

function activate() {
  const el = document.activeElement;
  if (!el) return;
  if (el.tagName === 'BUTTON') el.click();
  else if (el.type === 'checkbox') { el.checked = !el.checked; el.dispatchEvent(new Event('input')); }
}

function menuKey(code, acts, e) {
  if (mode === 'play') {
    if (acts.includes('pause')) { pause(); return; }
    if (acts.includes('mute')) { settings.sfx = !settings.sfx; saveSettings(settings); applySettings(); toast(settings.sfx ? tr('Sound on') : tr('Sound off')); }
    return;
  }
  if (binding) return;
  const inText = document.activeElement && document.activeElement.id === 'name-input';
  if (inText) {
    if (code === 'Enter') { e.preventDefault(); $('#btn-submit').click(); }
    else if (code === 'ArrowDown' || code === 'Escape') { e.preventDefault(); moveFocus(0, 1); }
    return;
  }
  if (code === 'Escape' || code === 'Backspace' || (acts.includes('pause') && code !== 'Escape')) {
    if (mode === 'paused' && $('.screen.active')?.id === 'pause') resume();
    else if (mode === 'brief') launch();
    else if ($('.screen.active')?.id !== 'title' && $('.screen.active')?.id !== 'over' && $('.screen.active')?.id !== 'done') back();
    e.preventDefault();
    return;
  }
  if (code === 'Enter' || code === 'Space') {
    if (document.activeElement && ['BUTTON', 'INPUT'].includes(document.activeElement.tagName)) {
      if (document.activeElement.tagName !== 'BUTTON') { e.preventDefault(); activate(); }
      return; // the browser clicks focused buttons itself
    }
    e.preventDefault();
    activate();
    return;
  }
  const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[code] ||
    (acts.includes('up') ? [0, -1] : acts.includes('down') ? [0, 1] : acts.includes('left') ? [-1, 0] : acts.includes('right') ? [1, 0] : null);
  if (dir) { e.preventDefault(); moveFocus(dir[0], dir[1]); }
}
input.onAny = (code, acts, e) => { audio.unlock(); menuKey(code, acts, e); };

function padMenu(nav) {
  if (mode === 'play') { if (nav.pause) pause(); return; }
  if (nav.up) moveFocus(0, -1);
  if (nav.down) moveFocus(0, 1);
  if (nav.left) moveFocus(-1, 0);
  if (nav.right) moveFocus(1, 0);
  if (nav.fire) { audio.unlock(); activate(); }
  if (nav.scope) { if (mode === 'paused' && $('.screen.active')?.id === 'pause') resume(); else if ($('.screen.active')?.id !== 'title') back(); }
  if (nav.pause) { if (mode === 'paused') resume(); else if (mode === 'brief') launch(); }
}

// --- main loop -------------------------------------------------------------------------------------
const STEP = 1 / 60;
let acc = 0, last = performance.now();

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const nav = input.pollPad();
  padMenu(nav);
  const running = mode === 'play' || mode === 'title' || mode === 'brief';
  if (world && running) {
    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 6) {
      let inp = {};
      if (mode === 'play') { inp = input.state(); input.consume(); }
      else if (world.attract) inp = attractPilot();
      world.step(STEP, mode === 'brief' ? {} : inp);
      for (const e of world.events) onEvent(e);
      world.events.length = 0;
      acc -= STEP;
      steps++;
      if (mode === 'play') checkFlow();
      if (mode !== 'play' && mode !== 'title' && mode !== 'brief') break;
    }
    if (mode === 'brief') { world.sub.vx = 0; world.sub.vy = 0; }
  } else acc = 0;
  if (world) {
    const s = world.sub;
    audio.tension = mode === 'play' ? world.alert : 0;
    audio.engineLevel(mode === 'play' ? Math.abs(s.vx) / 64 : 0, s.y < 3);
    renderer.draw(dt, { paused: !running, attract: mode === 'title' || mode === 'brief', noHud: mode !== 'play' && mode !== 'paused' });
  }
  requestAnimationFrame(frame);
}

function attractPilot() {
  // the demo boat drifts at depth and turns to face the action
  const s = world.sub;
  if (world.state !== 'play' && world.state !== 'complete') startAttract();
  const ship = world.ships.find((sh) => !sh.escort);
  const inp = {};
  if (ship) {
    const want = ship.x > s.x ? 1 : -1;
    if (Math.abs(ship.x - s.x) > 500) inp[want > 0 ? 'right' : 'left'] = true;
  }
  if (s.y < 70) inp.down = true;
  if (world.time > 140) startAttract();
  return inp;
}

function checkFlow() {
  const w = world;
  if (w.state === 'complete' && w.stateT > 3.5) levelDone();
  else if (w.state === 'failed' && w.stateT > 3) retryAfterFail();
  else if (w.state === 'gameover' && w.stateT > 1.5) gameOver(false);
}

// --- sizing ----------------------------------------------------------------------------------------
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  renderer.resize(w, h, window.devicePixelRatio || 1);
}

setLang(pickLang(settings.lang));
mountFlags((code) => { settings.lang = code; saveSettings(settings); });
onLang(refreshScreen);

// --- boot --------------------------------------------------------------------------------------------
async function boot() {
  try { cfg = { ...cfg, ...(await api.config()) }; } catch { /* offline: built-in defaults */ }
  document.title = cfg.title;
  if (!settings.difficulty || !cfg.difficulties.includes(settings.difficulty)) settings.difficulty = '';
  for (const b of $$('[data-go]')) b.addEventListener('click', () => { audio.unlock(); audio.select(); const f = actions[b.dataset.go]; if (f) f(); });
  $('#pause-btn').addEventListener('click', pause);
  wireSettings();
  buildNameKeys();
  setupTouch($('#touch'), input);
  applySettings();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('blur', () => { if (!framed) pause(); });
  window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
  // ?debug exposes the live state to automated tests (read and poke).
  if (new URLSearchParams(location.search).has('debug')) window.uboatDebug = { get world() { return world; }, get mode() { return mode; }, newGame, renderer };
  startAttract();
  refreshTitle();
  show('title', false);
  requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
}

boot();

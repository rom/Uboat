// Player settings, kept in localStorage.

export const ACTIONS = [
  { id: 'left', name: 'Ahead / turn west' },
  { id: 'right', name: 'Ahead / turn east' },
  { id: 'up', name: 'Rise' },
  { id: 'down', name: 'Dive' },
  { id: 'fire', name: 'Fire torpedo' },
  { id: 'scope', name: 'Periscope up / down' },
  { id: 'gun', name: 'Deck gun (surfaced)' },
  { id: 'decoy', name: 'Release decoy' },
  { id: 'silent', name: 'Silent running' },
  { id: 'pause', name: 'Pause / menu' },
  { id: 'mute', name: 'Sound on / off' },
];

export const DEFAULT_KEYS = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  fire: ['Space', 'ControlRight'],
  scope: ['KeyQ', 'KeyE'],
  gun: ['KeyF', 'KeyG'],
  decoy: ['KeyR', 'KeyX'],
  silent: ['KeyC', 'ShiftLeft'],
  pause: ['KeyP', 'Escape'],
  mute: ['KeyM', ''],
};

export const DEFAULTS = {
  version: 2,
  name: '',
  difficulty: '',
  keys: DEFAULT_KEYS,
  volume: 0.8,
  sfx: true,
  music: null, // null = server default
  palette: 'classic',
  subColor: '#5f6b73',
  hudColor: '',
  quality: 'high',
  crt: false,
  shake: 1,
  hudScale: 1,
  reduceMotion: false,
  aimAid: true,
  touch: 'auto',
  vibrate: true,
  reached: {}, // difficulty -> highest level reached (1-based)
};

const KEY = 'undervattensbat.settings';

export function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { s = {}; }
  const out = { ...DEFAULTS, ...s };
  out.keys = { ...DEFAULT_KEYS, ...(s.keys || {}) };
  for (const a of ACTIONS) if (!Array.isArray(out.keys[a.id])) out.keys[a.id] = DEFAULT_KEYS[a.id];
  out.reached = { ...(s.reached || {}) };
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches && s.reduceMotion === undefined) out.reduceMotion = true;
  return out;
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

export function keyLabel(code) {
  if (!code) return '—';
  const map = { Space: 'Space', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', AltLeft: 'L Alt', AltRight: 'R Alt', Enter: 'Enter', Tab: 'Tab', Backspace: '⌫' };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}

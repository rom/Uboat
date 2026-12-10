// Keyboard (rebindable), gamepad and touch input, merged into one state.
// Edge-triggered actions (fire, scope, ...) are reported once per press.

const EDGE = ['fire', 'scope', 'gun', 'decoy', 'silent', 'pause', 'mute'];

export class Input {
  constructor(settings) {
    this.settings = settings;
    this.down = new Set();     // physical key codes held
    this.held = {};            // action -> bool (touch / pad)
    this.pressed = {};         // action -> pending edge
    this.padPrev = {};
    this.enabled = true;
    this.onKeyCapture = null;  // settings screen key binder
    this.onAny = null;         // menu navigation callback(action)
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => { this.down.clear(); this.held = {}; });
  }

  actionsFor(code) {
    const out = [];
    for (const [a, codes] of Object.entries(this.settings.keys)) if (codes.includes(code)) out.push(a);
    return out;
  }

  key(e, isDown) {
    if (this.onKeyCapture && isDown) {
      e.preventDefault();
      this.onKeyCapture(e.code);
      return;
    }
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    const acts = this.actionsFor(e.code);
    if (isDown) {
      if (!this.down.has(e.code)) for (const a of acts) this.pressed[a] = true;
      this.down.add(e.code);
      if (this.onAny) this.onAny(e.code, acts, e);
    } else this.down.delete(e.code);
    // Keep the page from scrolling; leave browser shortcuts alone.
    if (acts.length && !e.ctrlKey && !e.metaKey && e.code !== 'Escape') e.preventDefault();
  }

  isHeld(a) {
    if (this.held[a]) return true;
    for (const c of this.settings.keys[a] || []) if (c && this.down.has(c)) return true;
    return false;
  }

  press(a) { this.pressed[a] = true; }

  // Gamepad: standard mapping. A fire, B scope, X gun, Y decoy, LB/RB silent,
  // Start pause, Back mute. Returns menu navigation edges too.
  pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const nav = {};
    let pad = null;
    for (const p of pads) if (p && p.connected) { pad = p; break; }
    const now = {};
    if (pad) {
      const b = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
      const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
      const dz = 0.35;
      now.left = b(14) || ax < -dz;
      now.right = b(15) || ax > dz;
      now.up = b(12) || ay < -dz;
      now.down = b(13) || ay > dz;
      now.fire = b(0) || b(7);
      now.scope = b(1);
      now.gun = b(2) || b(6);
      now.decoy = b(3);
      now.silent = b(4) || b(5);
      now.pause = b(9);
      now.mute = b(8) && !b(9);
      this.padConnected = true;
    } else this.padConnected = false;
    for (const a of Object.keys(now)) {
      if (now[a] && !this.padPrev[a]) { if (EDGE.includes(a)) this.pressed[a] = true; nav[a] = true; }
    }
    for (const a of ['left', 'right', 'up', 'down']) this.held['pad_' + a] = now[a];
    this.padPrev = now;
    return nav;
  }

  // State for one simulation step.
  state() {
    const s = {};
    for (const a of ['left', 'right', 'up', 'down']) s[a] = this.isHeld(a) || !!this.held['pad_' + a];
    for (const a of EDGE) { s[a] = !!this.pressed[a]; }
    return s;
  }

  consume() { this.pressed = {}; }
}

// On-screen controls: a virtual stick on the left, buttons on the right.
export function setupTouch(root, input) {
  const stick = root.querySelector('.stick');
  const knob = root.querySelector('.knob');
  let sid = null, cx = 0, cy = 0;
  const setDir = (dx, dy) => {
    const r = stick.clientWidth / 2;
    const m = Math.hypot(dx, dy);
    const k = m > r ? r / m : 1;
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    const t = r * 0.35;
    input.held.left = dx < -t; input.held.right = dx > t;
    input.held.up = dy < -t; input.held.down = dy > t;
  };
  stick.addEventListener('pointerdown', (e) => {
    sid = e.pointerId;
    stick.setPointerCapture(sid);
    const r = stick.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    setDir(e.clientX - cx, e.clientY - cy);
    e.preventDefault();
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === sid) setDir(e.clientX - cx, e.clientY - cy); });
  const end = (e) => { if (e.pointerId === sid) { sid = null; setDir(0, 0); } };
  stick.addEventListener('pointerup', end);
  stick.addEventListener('pointercancel', end);
  for (const btn of root.querySelectorAll('[data-act]')) {
    const a = btn.dataset.act;
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('on');
      input.press(a);
      if (input.settings.vibrate && navigator.vibrate) navigator.vibrate(12);
    });
    const up = () => btn.classList.remove('on');
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
  }
}

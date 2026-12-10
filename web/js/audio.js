// All sound is synthesised with WebAudio: no audio files to download.

export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.musicOn = true;
    this.volume = 0.8;
    this.tension = 0;
  }

  // Must be called from a user gesture (browser autoplay rules).
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(c.destination);
    this.sfxBus = c.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus = c.createGain();
    this.musicBus.gain.value = this.musicOn ? 0.35 : 0;
    this.musicBus.connect(this.master);
    // a long, dark reverb for the "underwater" feel
    this.verb = c.createConvolver();
    this.verb.buffer = this.impulse(2.8, 2.2);
    const vg = c.createGain(); vg.gain.value = 0.35;
    this.verb.connect(vg).connect(this.master);
    this.noiseBuf = this.makeNoise();
    // engine hum
    this.engine = c.createOscillator();
    this.engine.type = 'sawtooth';
    this.engine.frequency.value = 42;
    const ef = c.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 160;
    this.engineGain = c.createGain(); this.engineGain.gain.value = 0;
    this.engine.connect(ef).connect(this.engineGain).connect(this.sfxBus);
    this.engine.start();
    this.startMusic();
  }

  impulse(sec, decay) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
    }
    return b;
  }

  makeNoise() {
    const c = this.ctx, n = c.sampleRate * 2;
    const b = c.createBuffer(1, n, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }
  setMusic(on) { this.musicOn = on; if (this.musicBus) this.musicBus.gain.setTargetAtTime(on ? 0.35 : 0, this.ctx.currentTime, 0.3); }
  setEnabled(on) { this.enabled = on; if (this.sfxBus) this.sfxBus.gain.value = on ? 1 : 0; }

  ok() { return this.ctx && this.enabled; }

  env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  tone(type, f0, f1, dur, vol, { verb = 0.3, delay = 0, at = 0 } = {}) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    this.env(g, t, 0.005, vol, dur);
    o.connect(g).connect(this.sfxBus);
    if (verb) { const s = c.createGain(); s.gain.value = verb; g.connect(s).connect(this.verb); }
    if (delay) {
      const dl = c.createDelay(2); dl.delayTime.value = delay;
      const fb = c.createGain(); fb.gain.value = 0.35;
      g.connect(dl).connect(fb).connect(dl);
      fb.connect(this.sfxBus);
    }
    o.start(t); o.stop(t + dur + 0.05);
  }

  noise(dur, vol, { type = 'lowpass', f0 = 1000, f1 = 200, q = 0.8, verb = 0.3, at = 0, attack = 0.005 } = {}) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    this.env(g, t, attack, vol, dur);
    s.connect(f).connect(g).connect(this.sfxBus);
    if (verb) { const v = c.createGain(); v.gain.value = verb; g.connect(v).connect(this.verb); }
    s.start(t, Math.random()); s.stop(t + dur + attack + 0.1);
  }

  // --- effects -------------------------------------------------------------------
  ping(dist) {
    const v = Math.max(0.03, 0.25 * (1 - Math.min(1, dist / 1200)));
    this.tone('sine', 1320, 1300, 1.2, v, { verb: 0.7, delay: 0.38 });
  }
  launch() { this.noise(0.6, 0.5, { f0: 900, f1: 120, verb: 0.4 }); this.tone('sine', 90, 40, 0.3, 0.5, { verb: 0.2 }); }
  explosion(big = 1, under = false) {
    this.noise(1.6 * big, 0.9, { f0: under ? 600 : 2400, f1: 60, verb: 0.6, attack: 0.002 });
    this.tone('sine', under ? 70 : 110, 28, 1.4 * big, 0.9, { verb: 0.4 });
  }
  depthCharge(f = 1) {
    this.noise(2.4, 0.9 * f, { f0: 380, f1: 40, verb: 0.8, attack: 0.01 });
    this.tone('sine', 55, 22, 2.2, 1.0 * f, { verb: 0.5 });
  }
  gun() { this.noise(0.25, 0.6, { type: 'bandpass', f0: 1800, f1: 300, q: 0.6, verb: 0.3 }); this.tone('square', 160, 60, 0.12, 0.25, { verb: 0 }); }
  enemyGun() { this.noise(0.3, 0.25, { type: 'bandpass', f0: 900, f1: 200, q: 0.6, verb: 0.5 }); }
  splash() { this.noise(0.4, 0.2, { type: 'highpass', f0: 2500, f1: 800, verb: 0.2 }); }
  creak() { this.tone('sawtooth', 90 + Math.random() * 40, 60, 0.9, 0.12, { verb: 0.8 }); this.noise(0.8, 0.12, { type: 'bandpass', f0: 300, f1: 120, q: 8, verb: 0.7 }); }
  sunk() { for (let i = 0; i < 4; i++) this.tone('sawtooth', 140 - i * 20, 50, 1.6, 0.08, { verb: 0.9, at: 0.4 + i * 0.5 }); this.noise(4, 0.25, { f0: 400, f1: 60, verb: 0.8, at: 0.3, attack: 0.5 }); }
  alarm() { for (let i = 0; i < 3; i++) { this.tone('square', 520, 520, 0.18, 0.12, { verb: 0.2, at: i * 0.42 }); this.tone('square', 390, 390, 0.18, 0.12, { verb: 0.2, at: i * 0.42 + 0.2 }); } }
  klaxon() { for (let i = 0; i < 2; i++) this.tone('sawtooth', 300, 330, 0.5, 0.14, { verb: 0.4, at: i * 0.6 }); }
  click() { this.tone('square', 900, 700, 0.04, 0.08, { verb: 0 }); }
  select() { this.tone('triangle', 660, 990, 0.12, 0.14, { verb: 0.2 }); }
  denied() { this.tone('square', 140, 110, 0.18, 0.12, { verb: 0 }); }
  reload() { this.noise(0.12, 0.2, { type: 'bandpass', f0: 2200, f1: 1400, q: 4, verb: 0.2 }); }
  diver() { [880, 1108, 1320].forEach((f, i) => this.tone('sine', f, f, 0.25, 0.14, { verb: 0.4, at: i * 0.07 })); }
  bubbles() { for (let i = 0; i < 6; i++) this.tone('sine', 300 + Math.random() * 500, 900 + Math.random() * 600, 0.08, 0.05, { verb: 0.5, at: i * 0.06 }); }
  surface() { this.noise(1.2, 0.35, { type: 'highpass', f0: 600, f1: 2000, verb: 0.3, attack: 0.1 }); }
  thunder() { this.noise(3, 0.5, { f0: 300, f1: 40, verb: 0.7, attack: 0.05, at: 0.3 + Math.random() * 0.8 }); }
  plane() { this.tone('sawtooth', 70, 80, 3, 0.05, { verb: 0.3 }); }
  dud() { this.tone('square', 600, 580, 0.06, 0.2, { verb: 0.6 }); this.tone('square', 420, 400, 0.08, 0.15, { verb: 0.6, at: 0.08 }); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.35, 0.18, { verb: 0.4, at: i * 0.14 })); }
  dirge() { [392, 349, 311, 262].forEach((f, i) => this.tone('triangle', f, f * 0.98, 0.6, 0.16, { verb: 0.6, at: i * 0.35 })); }

  engineLevel(speedFrac, surfaced) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(this.enabled ? 0.02 + speedFrac * (surfaced ? 0.1 : 0.05) : 0, t, 0.2);
    this.engine.frequency.setTargetAtTime((surfaced ? 48 : 34) + speedFrac * 26, t, 0.3);
  }

  // --- music: a slow, moody minor progression; tension adds a pulse ----------
  startMusic() {
    const c = this.ctx;
    const chords = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]]; // Am F G Em
    let step = 0;
    let next = c.currentTime + 0.2;
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const pad = (notes, t, dur) => {
      for (const n of notes) {
        for (const det of [-6, 6]) {
          const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
          o.type = 'sawtooth'; o.frequency.value = mtof(n); o.detune.value = det;
          f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(900, t + dur / 2); f.frequency.linearRampToValueAtTime(400, t + dur);
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.03, t + 1.2); g.gain.linearRampToValueAtTime(0.0001, t + dur);
          o.connect(f).connect(g).connect(this.musicBus);
          const s = c.createGain(); s.gain.value = 0.6; g.connect(s).connect(this.verb);
          o.start(t); o.stop(t + dur + 0.1);
        }
      }
      const b = c.createOscillator(), bg = c.createGain();
      b.type = 'sine'; b.frequency.value = mtof(notes[0] - 24);
      bg.gain.setValueAtTime(0.0001, t); bg.gain.linearRampToValueAtTime(0.12, t + 0.5); bg.gain.linearRampToValueAtTime(0.0001, t + dur);
      b.connect(bg).connect(this.musicBus);
      b.start(t); b.stop(t + dur + 0.1);
    };
    const pulse = (t, n) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle'; o.frequency.value = mtof(n - 12);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08 * this.tension, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g).connect(this.musicBus);
      o.start(t); o.stop(t + 0.3);
    };
    const bar = 6.4;
    const tick = () => {
      while (next < c.currentTime + 1.5) {
        const ch = chords[step % chords.length];
        pad(ch, next, bar + 0.6);
        if (this.tension > 0.2) for (let i = 0; i < 16; i++) pulse(next + i * bar / 16, ch[i % 3 === 0 ? 0 : 2]);
        next += bar;
        step++;
      }
      this.musicTimer = setTimeout(tick, 500);
    };
    tick();
  }
}

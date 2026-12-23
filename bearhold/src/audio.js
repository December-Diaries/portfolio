// Tiny procedural sound engine — no audio files, just Web Audio synthesis.
// Everything is guarded so the game still runs if audio is unavailable.

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// A looping open-world tune: warm pads, soft bass, plucked arpeggios and a
// hummable lead over a 16-bar D-major progression.
const MUSIC_CHORDS = {
  D: { root: 38, notes: [50, 54, 57], pluck: [62, 66, 69, 66] },
  A: { root: 45, notes: [45, 49, 52], pluck: [57, 61, 64, 61] },
  Bm: { root: 47, notes: [47, 50, 54], pluck: [59, 62, 66, 62] },
  G: { root: 43, notes: [43, 47, 50], pluck: [55, 59, 62, 59] },
};
const MUSIC_BARS = [
  'D', 'A', 'Bm', 'G', 'D', 'A', 'G', 'A',
  'Bm', 'G', 'D', 'A', 'Bm', 'G', 'A', 'D',
];
const MUSIC_MELODY = [
  [78, 81, 83, 81, 78, 76, 74, null],
  [76, 81, 85, 83, 81, 78, 76, null],
  [74, 78, 83, 81, 78, null, 76, null],
  [71, 74, 79, 78, 76, 74, 71, null],
  [78, 81, 83, 81, 78, 76, 74, null],
  [76, 81, 85, 83, 81, null, 88, null],
  [79, 81, 83, 81, 79, 76, 74, null],
  [76, 78, 81, 78, 76, null, null, null],
  [83, 81, 78, 74, 76, 78, 81, null],
  [79, 78, 76, 74, 71, 74, 76, null],
  [78, 81, 86, 86, 83, 81, 78, null],
  [85, 83, 81, 79, 81, 78, 76, null],
  [74, 78, 83, 81, 78, 76, 74, null],
  [71, 74, 79, 81, 83, 81, 79, null],
  [76, 81, 85, 88, 85, 81, 76, null],
  [78, 81, 83, 86, 83, 81, 78, null],
];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.muted = false;
    this.ambientStarted = false;
    this.zombieCooldown = 0;

    // background music state
    this.musicStarted = false;
    this.musicTimer = null;
    this.musicGain = null;
    this.musicBpm = 92;
    this.musicStep = 0;
    this.nextNoteTime = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      this.master.connect(this.ctx.destination);
      this.noiseBuf = this._makeNoise();
    } catch {
      this.ctx = null;
    }
  }

  _makeNoise() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  startAmbient() {
    if (!this.ctx || this.ambientStarted) return;
    this.ambientStarted = true;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 360;
      filter.Q.value = 0.6;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.032;
      // slow breathing wind
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 0.07;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 130;
      lfo.connect(lfoGain).connect(filter.frequency);
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      lfo.start();
    } catch { /* ignore */ }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.04);
    }
  }

  // ------------------------------------------------------------------ music

  startMusic() {
    if (!this.ctx || this.musicStarted) return;
    this.musicStarted = true;
    try {
      const ctx = this.ctx;
      this.musicGain = ctx.createGain();
      this.musicGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      this.musicGain.gain.exponentialRampToValueAtTime(0.62, ctx.currentTime + 2.4);
      this.musicGain.connect(this.master);

      // soft echo for an open-air, wandering feel
      const send = ctx.createGain();
      send.gain.value = 0.45;
      const delay = ctx.createDelay(1.2);
      delay.delayTime.value = 0.33;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.24;
      const wet = ctx.createGain();
      wet.gain.value = 0.17;
      this.musicGain.connect(send);
      send.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(wet);
      wet.connect(this.master);

      this.musicStep = 0;
      this.nextNoteTime = ctx.currentTime + 0.15;
      this.musicTimer = setInterval(() => this._musicTick(), 60);
      this._musicTick();
    } catch {
      this.musicStarted = false;
      this.musicGain = null;
    }
  }

  duckMusic(mult = 1) {
    if (!this.ctx || !this.musicGain) return;
    try {
      this.musicGain.gain.setTargetAtTime(0.62 * mult, this.ctx.currentTime, 0.18);
    } catch { /* ignore */ }
  }

  _musicEighth() {
    return 60 / this.musicBpm / 2;
  }

  _musicTone(midi, time, dur, {
    type = 'triangle', gain = 0.04, attack = 0.02, release = 0.15, detune = 0,
  } = {}) {
    if (!this.ctx || !this.musicGain) return;
    try {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(midiToFreq(midi), time);
      if (detune) osc.detune.setValueAtTime(detune, time);
      const end = time + Math.max(dur, attack + release + 0.04);
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), time + attack);
      g.gain.setValueAtTime(gain, end - release);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(g).connect(this.musicGain);
      osc.start(time);
      osc.stop(end + 0.05);
    } catch { /* ignore */ }
  }

  _musicKick(time, gain = 0.05) {
    if (!this.ctx || !this.musicGain) return;
    try {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(108, time);
      osc.frequency.exponentialRampToValueAtTime(44, time + 0.16);
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(gain, time + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.2);
      osc.connect(g).connect(this.musicGain);
      osc.start(time);
      osc.stop(time + 0.24);
    } catch { /* ignore */ }
  }

  _musicShaker(time, dur = 0.05, gain = 0.007) {
    if (!this.ctx || !this.musicGain || !this.noiseBuf) return;
    try {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 6200;
      filter.Q.value = 0.7;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(gain, time + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      src.connect(filter).connect(g).connect(this.musicGain);
      src.start(time, Math.random() * 0.8, dur + 0.03);
    } catch { /* ignore */ }
  }

  _scheduleMusicStep(step, t) {
    const eighth = this._musicEighth();
    const bar = Math.floor(step / 8) % MUSIC_BARS.length;
    const slot = step % 8;
    const chord = MUSIC_CHORDS[MUSIC_BARS[bar]];
    if (!chord) return;

    if (slot === 0) {
      const barDur = eighth * 8;
      chord.notes.forEach((n, i) => {
        this._musicTone(n, t, barDur * 0.96, {
          type: 'triangle', gain: 0.015, attack: 0.22, release: 0.35, detune: i % 2 ? 5 : -5,
        });
      });
      this._musicTone(chord.root, t, eighth * 1.8, { type: 'triangle', gain: 0.07, attack: 0.02, release: 0.2 });
      this._musicKick(t, 0.05);
    }
    if (slot === 4) {
      this._musicTone(chord.root, t, eighth * 1.8, { type: 'triangle', gain: 0.055, attack: 0.02, release: 0.2 });
      this._musicKick(t, 0.042);
    }
    if (slot === 2 || slot === 4 || slot === 6) {
      const idx = slot === 2 ? 0 : slot === 4 ? 1 : 3;
      this._musicTone(chord.pluck[idx], t, eighth * 1.3, { type: 'sine', gain: 0.022, attack: 0.012, release: 0.2 });
    }
    const note = MUSIC_MELODY[bar] ? MUSIC_MELODY[bar][slot] : null;
    if (note != null) {
      this._musicTone(note, t, eighth * 1.75, { type: 'triangle', gain: 0.044, attack: 0.022, release: 0.16 });
      this._musicTone(note, t + 0.01, eighth * 1.5, { type: 'sine', gain: 0.011, attack: 0.03, release: 0.15, detune: 7 });
    }
    if (slot % 2 === 1) this._musicShaker(t, 0.05, slot === 3 || slot === 7 ? 0.0085 : 0.006);
  }

  _musicTick() {
    if (!this.ctx || !this.musicGain) return;
    const ctx = this.ctx;
    if (ctx.state !== 'running') {
      this.nextNoteTime = ctx.currentTime + 0.12;
      return;
    }
    if (this.nextNoteTime < ctx.currentTime - 0.4) {
      this.nextNoteTime = ctx.currentTime + 0.08;
    }
    const horizon = ctx.currentTime + 0.3;
    let guard = 0;
    while (this.nextNoteTime < horizon && guard < 16) {
      this._scheduleMusicStep(this.musicStep, this.nextNoteTime);
      this.musicStep = (this.musicStep + 1) % (16 * 8);
      this.nextNoteTime += this._musicEighth();
      guard++;
    }
  }

  _tone({ freq = 440, freqEnd = null, type = 'sine', dur = 0.15, gain = 0.1, delay = 0, attack = 0.008 }) {
    if (!this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g).connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch { /* ignore */ }
  }

  _noise({ dur = 0.12, gain = 0.08, type = 'bandpass', freq = 1000, freqEnd = null, q = 0.9, delay = 0, attack = 0.005 }) {
    if (!this.ctx || !this.noiseBuf) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = type;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(Math.max(30, freq), t0);
      if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter).connect(g).connect(this.master);
      src.start(t0, Math.random() * Math.max(0, 1.8 - dur), dur + 0.05);
    } catch { /* ignore */ }
  }

  // ------------------------------------------------------------------ sfx

  click() {
    this._tone({ freq: 740, freqEnd: 980, type: 'triangle', dur: 0.06, gain: 0.045 });
  }

  attack(formId) {
    const pitch = formId === 'grizzly' ? 0.75
      : formId === 'black' ? 1.35
        : formId === 'panda' ? 0.95
          : formId === 'sloth' ? 0.82
            : 1.05;
    this._noise({ dur: 0.13, gain: 0.085, type: 'bandpass', freq: 1500 * pitch, freqEnd: 380 * pitch, q: 1.2 });
    this._tone({ freq: 120 * pitch, freqEnd: 58 * pitch, type: 'sine', dur: 0.14, gain: 0.09 });
  }

  hit() {
    this._tone({ freq: 190, freqEnd: 70, type: 'square', dur: 0.075, gain: 0.045 });
    this._noise({ dur: 0.05, gain: 0.045, type: 'highpass', freq: 1400 });
  }

  slam() {
    this._tone({ freq: 82, freqEnd: 28, type: 'sine', dur: 0.65, gain: 0.34 });
    this._tone({ freq: 140, freqEnd: 45, type: 'triangle', dur: 0.3, gain: 0.12 });
    this._noise({ dur: 0.45, gain: 0.22, type: 'lowpass', freq: 420, freqEnd: 120, q: 0.6 });
  }

  roar() {
    const notes = [1318, 1568, 1976, 2637];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.34, gain: 0.045, delay: i * 0.055 }));
    this._noise({ dur: 0.5, gain: 0.075, type: 'highpass', freq: 2600, q: 0.5 });
    this._tone({ freq: 196, freqEnd: 130, type: 'sine', dur: 0.5, gain: 0.1 });
  }

  dash() {
    this._noise({ dur: 0.22, gain: 0.11, type: 'bandpass', freq: 380, freqEnd: 2400, q: 1.5 });
    this._tone({ freq: 520, freqEnd: 170, type: 'sine', dur: 0.2, gain: 0.06 });
  }

  form(kind) {
    if (kind === 'grizzly') {
      this._tone({ freq: 105, freqEnd: 52, type: 'sawtooth', dur: 0.42, gain: 0.075 });
      this._tone({ freq: 70, freqEnd: 40, type: 'sine', dur: 0.5, gain: 0.15 });
      this._noise({ dur: 0.32, gain: 0.08, type: 'lowpass', freq: 520, q: 0.7 });
    } else if (kind === 'polar') {
      [784, 1047, 1568, 2093].forEach((f, i) => {
        this._tone({ freq: f, type: 'triangle', dur: 0.26, gain: 0.038, delay: i * 0.045 });
        this._tone({ freq: f * 2, type: 'sine', dur: 0.16, gain: 0.016, delay: i * 0.045 + 0.02 });
      });
      this._noise({ dur: 0.34, gain: 0.045, type: 'bandpass', freq: 3400, q: 0.7 });
    } else if (kind === 'panda') {
      [587, 740, 880, 1175].forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 0.32, gain: 0.045, delay: i * 0.055 }));
      this._noise({ dur: 0.4, gain: 0.055, type: 'bandpass', freq: 1600, freqEnd: 900, q: 0.8 });
    } else if (kind === 'sloth') {
      this._tone({ freq: 196, freqEnd: 110, type: 'sine', dur: 0.55, gain: 0.09, attack: 0.06 });
      this._tone({ freq: 293, freqEnd: 165, type: 'triangle', dur: 0.5, gain: 0.035, delay: 0.05 });
      this._noise({ dur: 0.45, gain: 0.04, type: 'lowpass', freq: 720, q: 0.6 });
    } else {
      this._noise({ dur: 0.24, gain: 0.075, type: 'bandpass', freq: 1800, freqEnd: 300, q: 1.4 });
      this._tone({ freq: 480, freqEnd: 210, type: 'sine', dur: 0.22, gain: 0.055 });
    }
  }

  hurt() {
    this._noise({ dur: 0.12, gain: 0.1, type: 'lowpass', freq: 520, q: 0.7 });
    this._tone({ freq: 128, freqEnd: 68, type: 'sine', dur: 0.14, gain: 0.11 });
  }

  zombie() {
    const base = 80 + Math.random() * 40;
    this._tone({ freq: base, freqEnd: base * 0.62, type: 'sawtooth', dur: 0.55, gain: 0.028, attack: 0.08 });
    this._tone({ freq: base * 1.52, freqEnd: base * 0.9, type: 'triangle', dur: 0.4, gain: 0.012, attack: 0.12 });
  }

  save() {
    const notes = [659, 880, 1319];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.4, gain: 0.052, delay: i * 0.075 }));
    this._tone({ freq: 329, type: 'sine', dur: 0.6, gain: 0.04 });
  }

  infect() {
    this._tone({ freq: 150, freqEnd: 48, type: 'sawtooth', dur: 0.55, gain: 0.085 });
    this._noise({ dur: 0.42, gain: 0.09, type: 'lowpass', freq: 380, q: 0.8 });
  }

  reward() {
    [523, 659, 784, 1047].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.42, gain: 0.06, delay: i * 0.1 }));
  }

  dayStart() {
    this._tone({ freq: 98, type: 'sine', dur: 1.1, gain: 0.11, attack: 0.15 });
    this._tone({ freq: 147, type: 'sine', dur: 1.1, gain: 0.055, attack: 0.2 });
    this._noise({ dur: 0.9, gain: 0.03, type: 'lowpass', freq: 300, q: 0.5, attack: 0.2 });
  }

  dawn() {
    [196, 247, 294, 392].forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 1.2, gain: 0.05, delay: i * 0.09, attack: 0.1 }));
    this._tone({ freq: 784, type: 'triangle', dur: 0.8, gain: 0.03, delay: 0.25 });
  }

  victory() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => {
      this._tone({ freq: f, type: 'triangle', dur: 0.8, gain: 0.06, delay: i * 0.13 });
      this._tone({ freq: f / 2, type: 'sine', dur: 0.9, gain: 0.04, delay: i * 0.13 });
    });
  }

  defeat() {
    [330, 277, 220, 165].forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 0.75, gain: 0.075, delay: i * 0.22 }));
    this._noise({ dur: 1.2, gain: 0.05, type: 'lowpass', freq: 260, q: 0.6, attack: 0.1 });
  }

  bamboo() {
    this._noise({ dur: 0.5, gain: 0.07, type: 'bandpass', freq: 2200, freqEnd: 900, q: 0.8 });
    [392, 523, 659, 784].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.4, gain: 0.045, delay: i * 0.06 }));
  }

  drowsy() {
    [330, 294, 247, 196].forEach((f, i) => this._tone({ freq: f, freqEnd: f * 0.86, type: 'sine', dur: 0.55, gain: 0.055, delay: i * 0.09, attack: 0.04 }));
    this._noise({ dur: 0.7, gain: 0.035, type: 'lowpass', freq: 520, q: 0.5, attack: 0.12 });
  }

  combo() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => {
      this._tone({ freq: f, type: 'triangle', dur: 0.28, gain: 0.055, delay: i * 0.045 });
      this._tone({ freq: f * 1.5, type: 'sine', dur: 0.22, gain: 0.02, delay: i * 0.045 + 0.015 });
    });
    this._noise({ dur: 0.36, gain: 0.06, type: 'bandpass', freq: 2600, freqEnd: 4200, q: 1.1 });
  }

  harpoon() {
    this._tone({ freq: 240, freqEnd: 90, type: 'square', dur: 0.12, gain: 0.055 });
    this._noise({ dur: 0.34, gain: 0.11, type: 'bandpass', freq: 2600, freqEnd: 520, q: 1.6 });
    this._tone({ freq: 96, freqEnd: 46, type: 'sine', dur: 0.3, gain: 0.13, delay: 0.14 });
  }

  shot() {
    this._noise({ dur: 0.11, gain: 0.07, type: 'bandpass', freq: 1900, freqEnd: 600, q: 1.4 });
    this._tone({ freq: 420, freqEnd: 170, type: 'triangle', dur: 0.1, gain: 0.045 });
  }

  hunter() {
    const base = 220 + Math.random() * 30;
    this._tone({ freq: base, freqEnd: base * 1.25, type: 'sawtooth', dur: 0.32, gain: 0.02, attack: 0.05 });
    this._tone({ freq: base * 1.5, type: 'sine', dur: 0.28, gain: 0.016, delay: 0.08 });
  }

  unlock() {
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => {
      this._tone({ freq: f, type: 'triangle', dur: 0.5, gain: 0.055, delay: i * 0.085 });
    });
    this._tone({ freq: 262, type: 'sine', dur: 0.9, gain: 0.05 });
  }

  // ------------------------------------------------------------------ new

  hunterAim() {
    this._tone({ freq: 880, freqEnd: 1240, type: 'triangle', dur: 0.14, gain: 0.028, attack: 0.01 });
  }

  snare() {
    this._noise({ dur: 0.22, gain: 0.07, type: 'bandpass', freq: 1500, freqEnd: 700, q: 1.4 });
    this._tone({ freq: 320, freqEnd: 150, type: 'triangle', dur: 0.18, gain: 0.04 });
  }

  hunterHorn() {
    this._tone({ freq: 196, type: 'sawtooth', dur: 0.55, gain: 0.035, attack: 0.08 });
    this._tone({ freq: 294, type: 'sawtooth', dur: 0.55, gain: 0.03, attack: 0.09, delay: 0.03 });
    this._tone({ freq: 392, type: 'triangle', dur: 0.5, gain: 0.025, attack: 0.1, delay: 0.12 });
    this._noise({ dur: 0.55, gain: 0.03, type: 'bandpass', freq: 900, q: 0.8, attack: 0.1 });
  }

  zombieHowl() {
    this._tone({ freq: 118, freqEnd: 66, type: 'sawtooth', dur: 0.85, gain: 0.055, attack: 0.12 });
    this._tone({ freq: 176, freqEnd: 104, type: 'triangle', dur: 0.7, gain: 0.035, attack: 0.16, delay: 0.06 });
    this._noise({ dur: 0.8, gain: 0.045, type: 'lowpass', freq: 360, q: 0.7, attack: 0.15 });
  }

  bossEntry() {
    // Low cinematic braam with a dissonant shimmer.
    this._tone({ freq: 55, freqEnd: 48, type: 'sawtooth', dur: 1.9, gain: 0.11, attack: 0.22 });
    this._tone({ freq: 82.4, freqEnd: 70, type: 'sawtooth', dur: 1.9, gain: 0.075, attack: 0.28 });
    this._tone({ freq: 58, type: 'triangle', dur: 1.8, gain: 0.07, attack: 0.3 });
    this._tone({ freq: 311, freqEnd: 277, type: 'sine', dur: 1.5, gain: 0.028, attack: 0.35 });
    this._tone({ freq: 466, freqEnd: 415, type: 'sine', dur: 1.3, gain: 0.02, attack: 0.4 });
    this._noise({ dur: 1.4, gain: 0.07, type: 'lowpass', freq: 420, freqEnd: 160, q: 0.6, attack: 0.25 });
  }

  bossShriek() {
    this._tone({ freq: 420, freqEnd: 880, type: 'sawtooth', dur: 0.55, gain: 0.075, attack: 0.03 });
    this._tone({ freq: 880, freqEnd: 330, type: 'sawtooth', dur: 0.7, gain: 0.055, attack: 0.04, delay: 0.18 });
    this._tone({ freq: 1320, freqEnd: 660, type: 'triangle', dur: 0.6, gain: 0.03, attack: 0.05, delay: 0.08 });
    this._tone({ freq: 72, freqEnd: 40, type: 'sine', dur: 0.8, gain: 0.14, attack: 0.02 });
    this._noise({ dur: 0.7, gain: 0.09, type: 'bandpass', freq: 2400, freqEnd: 900, q: 1.1 });
  }

  wolfHowl() {
    this._tone({ freq: 330, freqEnd: 520, type: 'sawtooth', dur: 0.55, gain: 0.055, attack: 0.08 });
    this._tone({ freq: 495, freqEnd: 780, type: 'triangle', dur: 0.6, gain: 0.045, attack: 0.09, delay: 0.04 });
    this._tone({ freq: 165, freqEnd: 98, type: 'sine', dur: 0.75, gain: 0.08, attack: 0.05 });
    this._noise({ dur: 0.5, gain: 0.03, type: 'bandpass', freq: 700, freqEnd: 1500, q: 1.2, attack: 0.06 });
  }

  boarDash() {
    this._noise({ dur: 0.3, gain: 0.09, type: 'lowpass', freq: 900, freqEnd: 240, q: 0.9, attack: 0.01 });
    this._tone({ freq: 150, freqEnd: 70, type: 'sawtooth', dur: 0.28, gain: 0.07 });
  }

  elkSweep() {
    this._tone({ freq: 210, freqEnd: 82, type: 'triangle', dur: 0.34, gain: 0.09 });
    this._noise({ dur: 0.24, gain: 0.075, type: 'bandpass', freq: 1100, freqEnd: 300, q: 1.0 });
  }

  frostBolt() {
    this._tone({ freq: 880, freqEnd: 1760, type: 'triangle', dur: 0.18, gain: 0.045 });
    this._noise({ dur: 0.16, gain: 0.045, type: 'highpass', freq: 2200, freqEnd: 1200 });
  }

  hunterBossEntry() {
    // Galloping hooves, a brassy cavalry fanfare and a minigun spin-up whine.
    for (let i = 0; i < 5; i++) {
      this._tone({ freq: 88, freqEnd: 42, type: 'sine', dur: 0.1, gain: 0.11, delay: i * 0.165, attack: 0.008 });
      this._noise({ dur: 0.055, gain: 0.045, type: 'lowpass', freq: 320, q: 0.7, delay: i * 0.165 });
    }
    this._noise({ dur: 0.09, gain: 0.13, type: 'highpass', freq: 2200, freqEnd: 900, delay: 0.06 });
    [196, 247, 294, 392].forEach((f, i) => {
      this._tone({ freq: f, type: 'sawtooth', dur: 0.55, gain: 0.06, delay: 0.16 + i * 0.125, attack: 0.04 });
      this._tone({ freq: f * 1.5, type: 'triangle', dur: 0.5, gain: 0.03, delay: 0.16 + i * 0.125, attack: 0.04 });
    });
    this._tone({ freq: 180, freqEnd: 880, type: 'sawtooth', dur: 0.9, gain: 0.055, delay: 0.68, attack: 0.1 });
    this._tone({ freq: 360, freqEnd: 1760, type: 'triangle', dur: 0.8, gain: 0.032, delay: 0.72, attack: 0.12 });
    this._noise({ dur: 1.0, gain: 0.05, type: 'bandpass', freq: 1600, freqEnd: 3400, q: 1.2, delay: 0.7, attack: 0.15 });
  }

  minigunSpin() {
    this._tone({ freq: 170, freqEnd: 760, type: 'sawtooth', dur: 0.62, gain: 0.05, attack: 0.08 });
    this._tone({ freq: 340, freqEnd: 1520, type: 'triangle', dur: 0.58, gain: 0.028, attack: 0.1, delay: 0.02 });
    this._noise({ dur: 0.55, gain: 0.032, type: 'bandpass', freq: 1400, freqEnd: 3000, q: 1.1, attack: 0.1 });
  }

  minigunShot() {
    this._noise({ dur: 0.045, gain: 0.055, type: 'bandpass', freq: 1700 + Math.random() * 500, freqEnd: 600, q: 1.1 });
    this._tone({ freq: 155, freqEnd: 76, type: 'square', dur: 0.05, gain: 0.04 });
  }

  bossThrow() {
    this._tone({ freq: 165, freqEnd: 72, type: 'sawtooth', dur: 0.34, gain: 0.085, attack: 0.02 });
    this._noise({ dur: 0.42, gain: 0.095, type: 'bandpass', freq: 420, freqEnd: 1900, q: 1.0 });
    this._tone({ freq: 96, freqEnd: 46, type: 'sine', dur: 0.35, gain: 0.11, delay: 0.05 });
  }

  bossDown() {
    this._tone({ freq: 96, freqEnd: 32, type: 'sine', dur: 0.9, gain: 0.18 });
    [392, 330, 262, 196].forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.7, gain: 0.05, delay: i * 0.13 }));
    [1047, 1319, 1568].forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 0.6, gain: 0.024, delay: 0.25 + i * 0.09 }));
    this._noise({ dur: 0.9, gain: 0.08, type: 'lowpass', freq: 520, freqEnd: 120, q: 0.6 });
  }

  heartbeat() {
    this._tone({ freq: 62, freqEnd: 42, type: 'sine', dur: 0.13, gain: 0.085, attack: 0.012 });
    this._tone({ freq: 56, freqEnd: 38, type: 'sine', dur: 0.12, gain: 0.055, attack: 0.012, delay: 0.15 });
  }
}

// Move sounds, made with the Web Audio API so there are no sound files and no licences to track.
// Browsers only start audio after a click or key press, so the first sound after loading the page may stay silent.
const KEY = 'tabiya.sound.v1';
let settings = { on: true, volume: 0.6 };
try { settings = { ...settings, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* storage unavailable */ }
const listeners = new Set();

export const getSound = () => settings;
export function setSound(patch) {
  settings = { ...settings, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ }
  listeners.forEach((f) => f(settings));
}
export const subscribeSound = (f) => { listeners.add(f); return () => listeners.delete(f); };

let ctx, noise;
function audio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return ctx;
}

// A short filtered burst of noise: the "tap" of a piece on a wooden board.
function tick(c, when, gain, { dur = 0.05, low = 900, high = 4200 } = {}) {
  const src = c.createBufferSource(); src.buffer = noise;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = low;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = high;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, when); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  src.connect(hp).connect(lp).connect(g).connect(c.destination);
  src.start(when, Math.random() * 0.1, dur + 0.02);
}
// A short tone with a quick fade, optionally gliding down in pitch for a "thump".
function tone(c, when, freq, dur, gain, { type = 'sine', glide = 0 } = {}) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, when);
  if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * glide), when + dur);
  g.gain.setValueAtTime(gain, when); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  o.connect(g).connect(c.destination);
  o.start(when); o.stop(when + dur + 0.02);
}

const SOUNDS = {
  move:    (c, t, v) => { tick(c, t, 0.55 * v); tone(c, t, 150, 0.08, 0.5 * v, { glide: 0.6 }); },
  capture: (c, t, v) => { tick(c, t, 0.95 * v, { dur: 0.08, low: 600 }); tone(c, t, 110, 0.13, 0.8 * v, { glide: 0.5 }); tick(c, t + 0.05, 0.5 * v); },
  castle:  (c, t, v) => { SOUNDS.move(c, t, v); SOUNDS.move(c, t + 0.13, v); },
  check:   (c, t, v) => { SOUNDS.move(c, t, v); tone(c, t + 0.07, 880, 0.18, 0.22 * v, { type: 'triangle' }); },
  promote: (c, t, v) => { SOUNDS.move(c, t, v); [523, 659, 784].forEach((f, i) => tone(c, t + 0.07 + i * 0.07, f, 0.14, 0.2 * v, { type: 'triangle' })); },
  end:     (c, t, v) => { [392, 494, 587].forEach((f) => tone(c, t + 0.05, f, 0.7, 0.18 * v)); },
  correct: (c, t, v) => { tone(c, t, 659, 0.12, 0.25 * v); tone(c, t + 0.1, 988, 0.22, 0.25 * v); },
  wrong:   (c, t, v) => { tone(c, t, 160, 0.24, 0.22 * v, { type: 'sawtooth', glide: 0.7 }); },
};

export function play(name) {
  if (!settings.on || settings.volume <= 0) return;
  const c = audio();
  if (!c || !SOUNDS[name]) return;
  SOUNDS[name](c, c.currentTime + 0.01, settings.volume);
}

// Pick a sound from a move written in SAN.
export function playMove(san) {
  if (!san) return;
  play(san.includes('#') ? 'end' : san.includes('=') ? 'promote' : san.includes('+') ? 'check' : san.startsWith('O-O') ? 'castle' : san.includes('x') ? 'capture' : 'move');
}

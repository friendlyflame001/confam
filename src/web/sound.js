/** Small synthesised sounds. Nothing plays until the visitor turns them on. */
let ctx = null, on = false;
export function sound(v) { on = v; if (on) { ctx ??= new (window.AudioContext ?? window.webkitAudioContext)(); void ctx.resume(); } return on; }
function tone(type, from, to, len, vol, at = 0) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .008); g.gain.exponentialRampToValueAtTime(.0001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len);
}
function hiss(len, vol, from, to) {
  const t = ctx.currentTime, b = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = "bandpass"; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + len * .35); g.gain.linearRampToValueAtTime(.0001, t + len); s.connect(f).connect(g).connect(ctx.destination); s.start(t);
}
const KIT = {
  no: () => { tone("triangle", 170, 48, .2, .5); hiss(.07, .2, 900, 300); },
  coins: () => { for (let i = 0; i < 7; i++) tone("sine", 1900 + Math.random() * 1400, 1700 + Math.random() * 900, .16, .1, i * .07); },
  cloth: () => hiss(.7, .18, 500, 1700),
  parcel: () => tone("sine", 120, 40, .35, .6),
  hijack: () => { tone("sawtooth", 330, 55, .8, .13); tone("sawtooth", 334, 58, .8, .13); },
  stolen: () => { tone("square", 440, 110, .5, .1); tone("square", 330, 82, .7, .1, .18); },
  tick: () => tone("sine", 900, 700, .03, .06),
  good: () => { tone("sine", 660, 660, .14, .14); tone("sine", 990, 990, .3, .14, .1); },
};
export const hear = (name) => { if (on && ctx?.state === "running") KIT[name](); };

// 音效與語音提示(躺著時不一定看得清楚螢幕)
let ctx = null, wind = null, muted = false;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = Object.assign(ctx.createBufferSource(), { buffer: buf, loop: true });
    const filter = Object.assign(ctx.createBiquadFilter(), { type: 'bandpass' });
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(ctx.destination); src.start();
    wind = { filter, gain };
    if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
export function setMuted(m) { muted = m; if (m) { setWind(0); window.speechSynthesis?.cancel(); } }

export function setWind(kmh) {
  if (!wind) return;
  wind.gain.gain.setTargetAtTime(muted ? 0 : Math.min(0.09, (kmh / 60) ** 2 * 0.15), ctx.currentTime, 0.2);
  wind.filter.frequency.setTargetAtTime(300 + kmh * 18, ctx.currentTime, 0.2);
}
export function beep(freq, len = 0.15, delay = 0, vol = 0.18) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len);
}
export const fanfare = () => [523, 659, 784, 1047].forEach((f, i) => beep(f, i === 3 ? 0.6 : 0.18, i * 0.14));
export function say(text) {
  if (muted || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: 'zh-TW', rate: 1.1 }));
}

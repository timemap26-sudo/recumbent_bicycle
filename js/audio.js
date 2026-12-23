// 音效與語音提示(躺著時不一定看得清楚螢幕)
let ctx = null, muted = false;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}
export function setMuted(m) { muted = m; if (m) window.speechSynthesis?.cancel(); }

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

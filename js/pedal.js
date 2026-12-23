// 踩踏偵測:把「會隨雙腳來回擺動的訊號」轉成迴轉數 (rpm)。純運算,不碰 DOM。

const MIN_HALF = 0.13;   // 半圈最短秒數,約 230 rpm
const STOP_AFTER = 1.8;  // 這麼久沒換腳就視為停下

/** 每換一次腳呼叫 stroke(),由間隔時間推算 rpm。 */
export class StrokeMeter {
  constructor() { this.reset(); }
  reset() { this.last = -1; this.halves = []; }
  stroke(t) {
    const gap = t - this.last;
    if (this.last >= 0 && gap < MIN_HALF) return;
    if (this.last < 0 || gap > STOP_AFTER) this.halves = [];
    else {
      this.halves.push(gap);
      if (this.halves.length > 2) this.halves.shift();
    }
    this.last = t;
  }
  rpm(t) {
    if (!this.halves.length) return 0;
    const since = t - this.last;
    if (since > STOP_AFTER) return 0;
    const avg = this.halves.reduce((a, b) => a + b, 0) / this.halves.length;
    // 超過預期時間還沒換腳,代表變慢了,立刻往下修
    return 30 / Math.max(avg, since / 1.4);
  }
}

/**
 * 多頻道訊號 → rpm。
 * 自動挑擺動最大的頻道(不管鏡頭從側面還是腳前方拍),以遲滯門檻數來回次數。
 */
export class CadenceTracker {
  constructor(minAmp) { this.minAmp = minAmp; this.meter = new StrokeMeter(); this.reset(); }
  reset() {
    this.t = -1; this.ch = 0; this.side = 0; this.peak = 0;
    this.smooth = null; this.mean = null; this.vari = null;
    this.meter.reset();
  }
  push(t, v) {
    if (this.t >= 0 && t - this.t > 1) this.reset();
    if (!this.smooth || this.smooth.length !== v.length) {
      this.smooth = v.slice(); this.mean = v.slice(); this.vari = v.map(() => 0); this.t = t;
      return;
    }
    const dt = t - this.t;
    if (dt <= 0) return;
    this.t = t;
    const aS = 1 - Math.exp(-dt / 0.045), aM = 1 - Math.exp(-dt / 1.6), aV = 1 - Math.exp(-dt / 1.2);
    let best = 0;
    for (let i = 0; i < v.length; i++) {
      this.smooth[i] += (v[i] - this.smooth[i]) * aS;
      this.mean[i] += (this.smooth[i] - this.mean[i]) * aM;
      const d = this.smooth[i] - this.mean[i];
      this.vari[i] += (d * d - this.vari[i]) * aV;
      if (this.vari[i] > this.vari[best]) best = i;
    }
    if (this.vari[best] > this.vari[this.ch] * 1.8) { this.ch = best; this.side = 0; }
    const s = this.smooth[this.ch] - this.mean[this.ch];
    const gate = Math.max(this.minAmp, Math.sqrt(this.vari[this.ch]) * 0.5);
    const side = s > gate ? 1 : s < -gate ? -1 : 0;
    if (side && side !== this.side) {
      if (this.side) this.meter.stroke(t);
      this.side = side;
    }
  }
  rpm(t) { return this.meter.rpm(t); }
}

// MediaPipe Pose 的關節編號
const L = { sh: 11, hip: 23, knee: 25, ank: 27 }, R = { sh: 12, hip: 24, knee: 26, ank: 28 };

/** 至少看得到一隻膝蓋、一側髖部,才算抓到腿 */
export function legsVisible(lm) {
  const vis = (i) => lm[i].visibility ?? 1;
  return Math.max(vis(L.knee), vis(R.knee)) > 0.5 && Math.max(vis(L.hip), vis(R.hip)) > 0.4;
}

/** 身長尺度(像素),用來讓遠近不影響判斷 */
export function bodyScale(lm) {
  const dist = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  return Math.max(
    dist(L.sh, L.hip), dist(R.sh, R.hip),
    dist(L.hip, L.knee) + dist(L.knee, L.ank), dist(R.hip, R.knee) + dist(R.knee, R.ank));
}

/** 左右腳的相對位置(主要)+ 雙腳一起動的量(次要),都以髖部為原點,消掉鏡頭晃動 */
export function legSignal(lm, scale) {
  const hx = (lm[L.hip].x + lm[R.hip].x) / 2, hy = (lm[L.hip].y + lm[R.hip].y) / 2;
  const out = [];
  for (const j of ['knee', 'ank']) {
    const a = lm[L[j]], b = lm[R[j]];
    out.push((a.x - b.x) / scale, (a.y - b.y) / scale,
      0.7 * ((a.x + b.x) / 2 - hx) / scale, 0.7 * ((a.y + b.y) / 2 - hy) / scale);
  }
  return out;
}

// 鏡頭 → 每位玩家的踩踏 rpm。影像只在本機處理，不會上傳。
import { CadenceTracker, legSignal, bodyScale, legsVisible } from './pedal.js';

const FRAME = 480, SQ = 320;            // 工作畫面長邊、送進骨架模型的方形邊長
const GX = 6, GY = 4, CELL = 8;         // 動態感應的格子
const BONES = [[11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]];

let assets = null;
/** 下載 AI 模型(約 20 MB,之後由 service worker 快取) */
export function loadAssets(onProgress = () => {}) {
  if (assets) return assets;
  assets = (async () => {
    const files = [
      ['vendor/vision_wasm_internal.wasm', 13793926],
      ['vendor/pose_landmarker_lite.task', 5777746],
    ];
    const total = files.reduce((s, f) => s + f[1], 0);
    let got = 0;
    const [wasm, model] = await Promise.all(files.map(async ([url]) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`下載失敗 ${url}`);
      const parts = [], reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        onProgress(Math.min(1, got / total));
      }
      return new Blob(parts, { type: url.endsWith('wasm') ? 'application/wasm' : 'application/octet-stream' });
    }));
    const lib = await import('../vendor/vision_bundle.js');
    return {
      lib, model: new Uint8Array(await model.arrayBuffer()),
      fileset: {
        wasmLoaderPath: new URL('../vendor/vision_wasm_internal.js', import.meta.url).href,
        wasmBinaryPath: URL.createObjectURL(wasm),
      },
    };
  })();
  assets.catch(() => { assets = null; });
  return assets;
}

const makeCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

class PlayerSensor {
  constructor() {
    this.sq = makeCanvas(SQ, SQ); this.sqx = this.sq.getContext('2d');
    this.small = makeCanvas(GX * CELL, GY * CELL);
    this.smallx = this.small.getContext('2d', { willReadFrequently: true });
    this.pose = new CadenceTracker(0.045);
    this.motion = new CadenceTracker(0.012);
    this.landmarker = null;
    this.rot = 0; this.miss = 0; this.scale = 0; this.seenAt = -9; this.lm = null; this.gap = 0.05;
  }

  /** 沒抓到骨架時的備援:看畫面各區塊明暗的規律變化 */
  sampleMotion(frame, r, t) {
    this.smallx.drawImage(frame, r.x, r.y, r.w, r.h, 0, 0, this.small.width, this.small.height);
    const px = this.smallx.getImageData(0, 0, this.small.width, this.small.height).data;
    const cells = new Array(GX * GY).fill(0);
    for (let y = 0, i = 0; y < GY * CELL; y++) for (let x = 0; x < GX * CELL; x++, i += 4) {
      cells[((y / CELL) | 0) * GX + ((x / CELL) | 0)] += (px[i] + px[i + 1] * 2 + px[i + 2]) / 4;
    }
    const avg = cells.reduce((a, b) => a + b, 0) / cells.length;
    const k = 1 / (CELL * CELL * 255);
    this.motion.push(t, cells.map((c) => (c - avg) * k)); // 扣掉整體亮度，避開自動曝光
  }

  /** 躺著時人在畫面裡可能是橫的，找不到人就把畫面轉 90° 再試 */
  samplePose(frame, r, t, stamp) {
    const a = this.rot * Math.PI / 2, k = SQ / Math.max(r.w, r.h), c = this.sqx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#000'; c.fillRect(0, 0, SQ, SQ);
    c.translate(SQ / 2, SQ / 2); c.rotate(a); c.scale(k, k);
    c.drawImage(frame, r.x, r.y, r.w, r.h, -r.w / 2, -r.h / 2, r.w, r.h);
    const found = this.landmarker.detectForVideo(this.sq, stamp).landmarks[0];
    const cos = Math.cos(-a), sin = Math.sin(-a);
    const lm = found && found.map((p) => {
      const x = (p.x - 0.5) * SQ / k, y = (p.y - 0.5) * SQ / k;
      return { x: x * cos - y * sin + r.x + r.w / 2, y: x * sin + y * cos + r.y + r.h / 2, visibility: p.visibility };
    });
    if (!lm || !legsVisible(lm)) {
      if (++this.miss >= 6) { this.miss = 0; this.rot = (this.rot + 1) % 4; this.lm = null; }
      return;
    }
    this.miss = 0; this.lm = lm;
    if (t - this.seenAt > 1) this.scale = 0;
    else this.gap += (t - this.seenAt - this.gap) * 0.15;
    this.seenAt = t;
    const s = bodyScale(lm);
    this.scale = this.scale ? this.scale + (s - this.scale) * (s > this.scale ? 0.2 : 0.02) : s;
    this.pose.push(t, legSignal(lm, this.scale));
  }

  read(t) {
    if (t - this.seenAt > 0.8) return { rpm: this.motion.rpm(t), mode: 'motion' };
    // 機器太慢、骨架每秒不到 7 次時會漏數踩踏,改信取樣較密的動態感應
    return { rpm: (this.gap > 0.14 ? this.motion : this.pose).rpm(t), mode: 'pose' };
  }
}

export class Vision {
  constructor(preview) {
    this.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
    this.video.setAttribute('playsinline', '');
    this.preview = preview; this.pctx = preview.getContext('2d');
    this.frame = makeCanvas(FRAME, FRAME); this.fctx = this.frame.getContext('2d');
    this.sensors = []; this.facing = 'user'; this.turn = 0; this.busyUntil = 0; this.lastVideo = -1; this.lastRun = 0;
    this.cost = 0; this.stream = null; this.ai = 'off'; this.session = 0;
  }
  get active() { return !!this.stream; }

  async start(players) {
    const session = ++this.session;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocamera');
    this.setPlayers(players);
    await this.openCamera(session);
  }
  async openCamera(session = this.session) {
    this.stopStream();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: this.facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    if (session !== this.session) { stream.getTracks().forEach((t) => t.stop()); return; } // 使用者已離開
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
  }
  async flip() {
    this.facing = this.facing === 'user' ? 'environment' : 'user';
    await this.openCamera();
  }
  setPlayers(n) {
    this.sensors.splice(n).forEach((s) => s.landmarker?.close());
    while (this.sensors.length < n) this.sensors.push(new PlayerSensor());
  }

  /** 骨架模型在背景載入；失敗時仍可用動態感應 */
  async startAI(onProgress) {
    this.ai = 'loading';
    try {
      const { lib, model, fileset } = await loadAssets(onProgress);
      for (const s of this.sensors) {
        if (s.landmarker) continue;
        const make = (delegate) => lib.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetBuffer: model.slice(), delegate },
          runningMode: 'VIDEO', numPoses: 1,
          minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4,
        });
        const lmk = await make('GPU').catch(() => make('CPU'));
        if (this.sensors.includes(s)) s.landmarker = lmk; else lmk.close();
      }
      this.ai = 'on';
    } catch (e) { console.warn('pose model unavailable', e); this.ai = 'failed'; }
  }

  stopStream() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null; this.video.srcObject = null; this.lastVideo = -1;
  }
  stop() { this.session++; this.stopStream(); }

  region(i) { const w = this.frame.width / this.sensors.length; return { x: i * w, y: 0, w, h: this.frame.height }; }

  /** 每個動畫影格呼叫一次;now 為 performance.now() */
  tick(now) {
    const v = this.video;
    if (!this.stream || v.readyState < 2 || !v.videoWidth) return;
    if (v.currentTime === this.lastVideo || now < this.busyUntil || now - this.lastRun < 25) return;
    this.lastVideo = v.currentTime; this.lastRun = now;
    const k = FRAME / Math.max(v.videoWidth, v.videoHeight);
    const w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    if (this.frame.width !== w || this.frame.height !== h) { this.frame.width = w; this.frame.height = h; }
    this.fctx.setTransform(this.facing === 'user' ? -1 : 1, 0, 0, 1, this.facing === 'user' ? w : 0, 0);
    this.fctx.drawImage(v, 0, 0, w, h);

    const t = now / 1000;
    this.sensors.forEach((s, i) => s.sampleMotion(this.frame, this.region(i), t));
    this.turn = (this.turn + 1) % this.sensors.length; // 兩人時輪流辨識
    const s = this.sensors[this.turn];
    if (s.landmarker) {
      const t0 = performance.now();
      try { s.samplePose(this.frame, this.region(this.turn), t, now); }
      catch (e) { console.warn('pose failed', e); s.landmarker = null; this.ai = 'failed'; }
      this.cost += (performance.now() - t0 - this.cost) * 0.1;
      if (this.cost > 30) this.busyUntil = performance.now() + this.cost * 0.6; // 慢的機器留時間給畫面
    }
    this.draw(t);
  }

  draw(t) {
    const { width: w, height: h } = this.frame, c = this.pctx;
    if (this.preview.width !== w || this.preview.height !== h) { this.preview.width = w; this.preview.height = h; }
    c.drawImage(this.frame, 0, 0);
    c.lineWidth = 6; c.lineCap = 'round';
    this.sensors.forEach((s, i) => {
      if (i) { c.fillStyle = '#fff'; c.fillRect(this.region(i).x - 1, 0, 2, h); }
      if (!s.lm || t - s.seenAt > 0.5) return;
      c.strokeStyle = i ? '#36c5f0' : '#ff5a36'; c.fillStyle = '#fff';
      for (const [a, b] of BONES) {
        c.beginPath(); c.moveTo(s.lm[a].x, s.lm[a].y); c.lineTo(s.lm[b].x, s.lm[b].y); c.stroke();
      }
      for (const j of [25, 26, 27, 28]) { c.beginPath(); c.arc(s.lm[j].x, s.lm[j].y, 5, 0, 7); c.fill(); }
    });
  }

  read(i, now) { return this.stream && this.sensors[i] ? this.sensors[i].read(now / 1000) : { rpm: 0, mode: 'off' }; }
}

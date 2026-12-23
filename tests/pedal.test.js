import test from 'node:test';
import assert from 'node:assert/strict';
import { CadenceTracker, StrokeMeter, legSignal, bodyScale } from '../js/pedal.js';
import { Rider, ranking, formatTime } from '../js/race.js';

// 合成躺著踩踏的骨架。view: 'side' 側拍(腳踝畫圓)/ 'front' 腳前方拍(膝蓋上下)
function pose(phase, view, amp, noise, shake = 0) {
  const n = () => (Math.random() - 0.5) * 2 * noise;
  const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0.9 }));
  const set = (i, x, y) => { lm[i].x = x + n() + shake; lm[i].y = y + n() + shake; };
  [0, Math.PI].forEach((off, k) => {
    const p = phase + off, dx = k * 20;
    if (view === 'side') {
      set(11 + k, 100, 300 + dx / 4); set(23 + k, 220, 300 + dx / 4);
      set(25 + k, 300 + 0.5 * amp * Math.cos(p), 230 + 0.6 * amp * Math.sin(p));
      set(27 + k, 380 + amp * Math.cos(p), 250 + amp * Math.sin(p));
    } else {
      set(11 + k, 200 + dx * 3, 100); set(23 + k, 210 + dx * 2, 200);
      set(25 + k, 205 + dx * 3, 230 + amp * Math.sin(p));
      set(27 + k, 205 + dx * 3, 300 + amp * Math.sin(p));
    }
  });
  return lm;
}
function run({ rpm, view = 'side', amp = 40, noise = 2, fps = 30, secs = 8, shakeAmp = 0 }) {
  const tr = new CadenceTracker(0.045), seen = [];
  let t = 0, ph = 0;
  for (; t < secs; t += 1 / fps) {
    ph += (rpm / 60) * 2 * Math.PI / fps;
    const lm = pose(ph, view, amp, noise, shakeAmp * Math.sin(t * 9));
    tr.push(t, legSignal(lm, bodyScale(lm)));
    if (t > 5) seen.push(tr.rpm(t));
  }
  return { tr, t, avg: seen.reduce((a, b) => a + b, 0) / seen.length };
}

for (const view of ['side', 'front']) for (const rpm of [30, 60, 90, 130, 170]) for (const fps of [15, 30]) {
  test(`${view} ${rpm} rpm @${fps}fps`, () => {
    const { avg } = run({ rpm, view, fps });
    assert.ok(Math.abs(avg - rpm) < rpm * 0.12, `量到 ${avg.toFixed(1)}`);
  });
}
test('靜止只有雜訊時不會前進', () => assert.equal(run({ rpm: 0, noise: 3 }).avg, 0));
test('鏡頭晃動不算踩踏', () => assert.equal(run({ rpm: 0, noise: 1, shakeAmp: 30 }).avg, 0));
test('停腳後兩秒內歸零', () => {
  const { tr, t } = run({ rpm: 90 });
  assert.ok(tr.rpm(t) > 70); assert.equal(tr.rpm(t + 2), 0);
});
test('手點踏板', () => {
  const m = new StrokeMeter();
  for (let t = 0; t <= 3; t += 0.5) m.stroke(t);
  assert.equal(Math.round(m.rpm(3)), 60);
});
test('60 rpm 約 24 km/h,並記錄完賽時間', () => {
  const r = new Rider({ kind: 'me' }), race = { t: 0, dist: 100, leadHuman: 0 };
  while (r.finish === null && race.t < 60) { race.t += 1 / 60; r.step(1 / 60, race, 60); }
  assert.ok(Math.abs(r.kmh - 24) < 0.5); assert.ok(r.finish > 14 && r.finish < 18);
});
test('名次', () => {
  const mk = (n, finish, d, left = false) => ({ n, finish, d, left });
  assert.deepEqual(ranking([mk('a', null, 50), mk('b', 12, 100), mk('c', 10, 100), mk('d', null, 80, true)]).map((x) => x.n), ['c', 'b', 'a', 'd']);
  assert.equal(formatTime(75.5), '1:15.50');
});

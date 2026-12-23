import { World } from './world.js';
import { Vision, loadAssets } from './vision.js';
import { StrokeMeter } from './pedal.js';
import { Rider, LEVELS, ranking, formatTime } from './race.js';
import { Room, cleanCode } from './net.js';
import * as snd from './audio.js';

const $ = (id) => document.getElementById(id);
const COLORS = ['#ff5a36', '#1e9bd0', '#8a5bd6', '#2f9e6e'];
const AI_NAMES = ['阿輪', '小風', '鐵腿嬸'];
const RPM_READY = 20, READY_SECS = 2.5;

// ---------- 儲存 ----------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('rb.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('rb.' + k, JSON.stringify(v)); } catch { /* 無痕模式 */ } },
};
const cfg = {
  mode: 'ai', net: 'host', dist: store.get('dist', 500), level: store.get('level', 'normal'), need: 2,
  gain: store.get('gain', 1), sound: store.get('sound', true), name: store.get('name', ''),
};

let world;
try { world = new World($('gl')); }
catch (e) { console.error(e); document.body.textContent = '這個瀏覽器無法顯示 3D 畫面，請改用較新的 iPad Safari。'; throw e; }

const preview = document.createElement('canvas');
const vision = new Vision(preview);
let screen = 'home', room = null, riders = [], mine = [], race = null, tapMode = false, tapMeters = [], ready = [], runId = 0;
let demo = null, rematch = null, wake = null;

// ---------- 畫面切換 ----------
function show(name) {
  screen = name;
  for (const id of ['home', 'setup', 'ready', 'hud', 'results']) $(id).hidden = id !== name;
  $('tap').hidden = !(tapMode && (name === 'ready' || name === 'hud'));
  document.body.classList.toggle('tapping', !$('tap').hidden);
  document.body.classList.toggle('duo', cfg.mode === 'duo');
  if (name === 'ready') $('stage').prepend(preview); else if (name === 'hud' && !tapMode) $('pip').append(preview); else preview.remove();
  keepAwake(name === 'ready' || name === 'hud' || name === 'results');
}
async function keepAwake(on) {
  if (!on) { wake?.release?.().catch(() => {}); wake = null; return; }
  if (wake || !navigator.wakeLock || document.hidden) return;
  try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } catch { /* 低電量模式 */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (screen !== 'home' && screen !== 'setup') keepAwake(true);
  if (vision.active) vision.video.play().catch(() => {});
});
addEventListener('pointerdown', snd.unlock); addEventListener('pointerup', snd.unlock);
addEventListener('resize', () => world.resize());

function goHome() {
  runId++; rematch = null; race = null;
  room?.close(); room = null;
  vision.stop(); snd.setWind(0); tapMode = false;
  const here = new URL(location.href);
  if (here.searchParams.has('room')) { here.searchParams.delete('room'); history.replaceState(null, '', here); }
  demo = new Rider({ id: 9, name: '', color: COLORS[0], kind: 'ai', level: 'normal' });
  demo.d = 30; demo.v = 6;
  world.setRiders([demo], Infinity, [demo]);
  show('home');
}

// ---------- 設定頁 ----------
function pick(group, value, key = 'v') { group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[key] === String(value)))); }
function openSetup(mode) {
  cfg.mode = mode;
  if (mode === 'free') { toReady(); return; }
  const joining = mode === 'net' && cfg.net === 'join';
  $('setupTitle').textContent = { ai: '跟電腦比賽', duo: '雙人同機', net: '連線比賽' }[mode];
  $('netTabs').hidden = $('fName').hidden = mode !== 'net';
  $('fCode').hidden = !joining; $('fDist').hidden = joining;
  $('fNeed').hidden = mode !== 'net' || joining; $('fLevel').hidden = mode !== 'ai';
  $('setupError').textContent = ''; $('setupGo').disabled = false;
  $('setupGo').textContent = mode !== 'net' ? '下一步' : joining ? '加入' : '開房間';
  pick($('netTabs'), cfg.net, 'net'); pick($('dist'), cfg.dist); pick($('level'), cfg.level); pick($('need'), cfg.need);
  $('name').value = cfg.name;
  show('setup');
}
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => openSetup(b.dataset.mode)));
document.querySelectorAll('[data-go=home]').forEach((b) => b.addEventListener('click', goHome));
$('netTabs').addEventListener('click', (e) => { const v = e.target.dataset.net; if (v) { cfg.name = $('name').value; cfg.net = v; openSetup('net'); } });
for (const key of ['dist', 'level', 'need']) $(key).addEventListener('click', (e) => {
  const v = e.target.dataset.v; if (!v) return;
  cfg[key] = key === 'level' ? v : Number(v); if (key !== 'need') store.set(key, cfg[key]);
  pick($(key), v);
});
$('code').addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });
$('setupGo').addEventListener('click', async () => {
  if (cfg.mode !== 'net') { toReady(); return; }
  cfg.name = $('name').value.trim(); store.set('name', cfg.name);
  const code = cleanCode($('code').value), joining = cfg.net === 'join';
  if (joining && code.length !== 5) { $('setupError').textContent = '房間代碼是 5 個英文字母或數字。'; return; }
  $('setupGo').disabled = true; $('setupGo').textContent = '連線中…'; $('setupError').textContent = '';
  const mineRun = ++runId;
  const alive = (fn) => (...a) => { if (mineRun === netRun) fn(...a); };
  const r = new Room({ room: alive(onRoom), start: alive(beginRace), state: alive(onState), lobby: alive(() => toReady()), closed: alive(onClosed) });
  netRun = mineRun;
  try {
    if (joining) await r.join(code, cfg.name); else await r.host(cfg.name, cfg.dist, cfg.need);
    if (mineRun !== runId) { r.close(); return; }
    room = r; toReady();
  } catch (e) {
    r.close();
    if (mineRun !== runId) return;
    openSetup('net');
    if (joining) $('code').value = code;
    $('setupError').textContent = {
      'peer-unavailable': '找不到這個房間，請確認代碼。', full: '房間已經滿了。', racing: '這個房間正在比賽，等他們比完再加入。',
      timeout: '連不到對方。兩台 iPad 改用同一個 Wi-Fi 再試一次。',
    }[e.message] || '連線失敗，請檢查網路後再試一次。';
  }
});
let netRun = -1;

// ---------- 連線事件 ----------
function onRoom(r) { if (room === r && screen === 'ready') buildMeters(); }
function onState(list) {
  for (const m of list) {
    const r = riders.find((x) => x.id === m.id && x.kind === 'remote');
    if (!r) continue;
    if (m.left) { r.left = true; continue; }
    r.netD = m.d; r.netV = m.v; r.rpm = m.rpm; r.top = Math.max(r.top, m.v * 3.6);
    if (m.f !== null && r.finish === null) { r.finish = m.f; if (screen === 'results') renderResults(); }
  }
  if (screen === 'results') renderResults();
}
function onClosed() {
  if (!room) return;
  goHome(); cfg.net = 'join'; openSetup('net');
  $('setupError').textContent = '房主離開了，連線已結束。';
}

// ---------- 準備 ----------
async function toReady() {
  const run = room ? runId : ++runId;
  rematch = null; race = null;
  const n = cfg.mode === 'duo' ? 2 : 1;
  ready = Array(n).fill(0); lastHint = '';
  $('roomBar').hidden = !room; $('roomCode').textContent = room?.code ?? '';
  $('useTap').hidden = tapMode;
  buildMeters(); buildTap(n); show('ready');
  if (tapMode || vision.active) return;
  $('stageMsg').textContent = '正在打開鏡頭…';
  try {
    await vision.start(n);
    if (run !== runId || tapMode) { vision.stop(); return; }
    $('stageMsg').textContent = '';
    vision.startAI((p) => { aiProgress = p; });
  } catch (e) {
    if (run !== runId || tapMode) return;
    vision.stop();
    $('stageMsg').textContent = e.name === 'NotAllowedError'
      ? '沒有鏡頭權限。請到 iPad「設定 › App › Safari › 相機」選「允許」，再重新整理這一頁。'
      : '打不開鏡頭。確認沒有其他 App 正在使用相機，或先改用手點踏板。';
  }
}
let aiProgress = 0, lastHint = '';
function buildMeters() {
  const list = room ? room.players.map((p) => ({ name: p.id === room.me ? `${p.name}（你）` : p.name, color: COLORS[p.id], id: p.id }))
    : cfg.mode === 'duo' ? [{ name: '左邊車手', color: COLORS[0] }, { name: '右邊車手', color: COLORS[1] }] : [{ name: '你', color: COLORS[0] }];
  $('meters').replaceChildren(...list.map((p) => {
    const el = Object.assign(document.createElement('div'), { className: 'meter' });
    el.style.setProperty('--c', p.color);
    el.innerHTML = '<i></i><div><b></b><span></span></div>';
    el.querySelector('b').textContent = p.name;
    return el;
  }));
  $('hostStart').hidden = !(room?.isHost && room.players.length >= 2);
}
function readRpm(i, now) {
  if (tapMode) return { rpm: tapMeters[i].rpm(now / 1000), mode: 'tap' };
  return vision.read(i, now);
}
function hint(text, speak = false) {
  if (text === lastHint) return;
  lastHint = text; $('readyHint').textContent = text;
  if (speak) snd.say(text);
}
function tickReady(now, dt) {
  const els = $('meters').children;
  ready.forEach((p, i) => {
    const { rpm, mode } = readRpm(i, now);
    ready[i] = p >= 1 ? 1 : Math.max(0, Math.min(1, p + (rpm > RPM_READY ? dt / READY_SECS : -dt / 4)));
    const el = els[room ? room.players.findIndex((q) => q.id === room.me) : i];
    if (!el) return;
    el.style.setProperty('--p', ready[i]);
    el.querySelector('span').textContent = ready[i] >= 1 ? '準備好了'
      : rpm > 5 ? `${Math.round(rpm)} 轉/分` : mode === 'pose' ? '看到腿了' : mode === 'motion' ? '找腿中' : '';
  });
  if (room) {
    room.players.forEach((p, i) => {
      if (p.id === room.me || !els[i]) return;
      els[i].style.setProperty('--p', p.ready ? 1 : 0); els[i].querySelector('span').textContent = p.ready ? '準備好了' : '等待中';
    });
    room.setReady(ready[0] >= 1);
  }
  const all = ready.every((p) => p >= 1);
  if (!all && !tapMode && vision.active && vision.ai === 'loading') { hint(`正在載入腿部辨識 ${Math.round(aiProgress * 100)}%，可以先躺好`); return; }
  if (!all) { hint(tapMode ? '左右輪流點踏板' : vision.active ? '躺好，雙腳在空中踩踏板' : '', !tapMode); return; }
  if (!room) { beginRace(); return; }
  const lack = room.need - room.players.length;
  if (lack > 0) hint(`還差 ${lack} 人，把房間代碼告訴朋友`);
  else if (room.players.every((p) => p.ready)) { hint('全員到齊'); if (room.isHost) room.start(); }
  else hint('等其他人準備好');
}
$('readyBack').addEventListener('click', goHome);
$('hostStart').addEventListener('click', () => room?.start());
$('flip').addEventListener('click', () => vision.active && vision.flip().catch(() => { $('stageMsg').textContent = '無法切換鏡頭，請返回後再試一次。'; }));
$('useTap').addEventListener('click', () => { tapMode = true; vision.stop(); $('stageMsg').textContent = ''; $('useTap').hidden = true; show('ready'); preview.remove(); });
$('share').addEventListener('click', async () => {
  const url = new URL(location.href); url.searchParams.set('room', room.code);
  try {
    if (navigator.share) await navigator.share({ title: '躺著騎', text: `來比躺車！房間代碼 ${room.code}`, url: url.href });
    else { await navigator.clipboard.writeText(url.href); $('share').textContent = '已複製'; setTimeout(() => { $('share').textContent = '分享連結'; }, 1500); }
  } catch { /* 使用者取消 */ }
});

// ---------- 手點踏板 / 鍵盤 ----------
function buildTap(n) {
  tapMeters = Array.from({ length: n }, () => Object.assign(new StrokeMeter(), { foot: null }));
  $('tap').replaceChildren(...tapMeters.map((_, i) => {
    const box = document.createElement('div');
    for (const foot of ['左', '右']) {
      const b = Object.assign(document.createElement('button'), { textContent: foot });
      b.style.setProperty('--c', room ? COLORS[room.me] : COLORS[i]); b.setAttribute('aria-label', `${foot}腳踏板`);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.classList.add('on'); press(i, foot); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => b.classList.remove('on'));
      box.append(b);
    }
    return box;
  }));
}
function press(i, foot) {
  const m = tapMeters[i];
  if (!m || m.foot === foot) return; // 要左右輪流才算
  m.foot = foot; m.stroke(performance.now() / 1000);
}
const KEYS = { KeyA: [0, '左'], KeyD: [0, '右'], ArrowLeft: [1, '左'], ArrowRight: [1, '右'] };
addEventListener('keydown', (e) => {
  const k = KEYS[e.code];
  if (k && tapMode && !e.repeat) press(tapMeters.length === 1 ? 0 : k[0], k[1]);
});

// ---------- 比賽 ----------
function beginRace() {
  if (screen === 'hud') return;
  const dist = cfg.mode === 'free' ? Infinity : room ? room.dist : cfg.dist;
  if (room) riders = room.players.map((p) => new Rider({ id: p.id, name: p.name, color: COLORS[p.id], kind: p.id === room.me ? 'me' : 'remote' }));
  else if (cfg.mode === 'duo') riders = [0, 1].map((i) => new Rider({ id: i, name: i ? '右邊車手' : '左邊車手', color: COLORS[i], kind: 'me' }));
  else {
    const me = new Rider({ id: 0, name: '你', color: COLORS[0], kind: 'me' });
    riders = cfg.mode === 'free' ? [me] : [me, ...AI_NAMES.map((name, i) => new Rider({ id: i + 1, name, color: COLORS[i + 1], kind: 'ai', level: cfg.level }))];
    if (riders.length > 1) riders.splice(0, 2, riders[1], riders[0]); // 自己騎中間
  }
  mine = riders.filter((r) => r.kind === 'me');
  world.setRiders(riders, dist, mine);
  race = { t: 0, dist, count: 3.99, beeped: 4, leadHuman: 0, half: false, last: false, msgUntil: 0, sent: 0, endAt: null };
  $('track').hidden = dist === Infinity;
  $('track').querySelectorAll('.dot').forEach((d) => d.remove());
  riders.forEach((r) => {
    r.dot = Object.assign(document.createElement('div'), { className: r.kind === 'me' ? 'dot me' : 'dot' });
    r.dot.style.setProperty('--c', r.color); $('track').append(r.dot);
  });
  $('panels').replaceChildren(...mine.map((r) => {
    const el = Object.assign(document.createElement('div'), { className: 'panel' });
    el.style.setProperty('--c', r.color);
    el.innerHTML = '<div class="place"></div><div class="left"></div><div class="speed"><b>0</b><small>km/h</small><p></p></div>';
    r.ui = { place: el.querySelector('.place'), left: el.querySelector('.left'), speed: el.querySelector('b'), rpm: el.querySelector('p') };
    if (riders.length === 1) r.ui.place.hidden = true;
    return el;
  }));
  $('quit').textContent = cfg.mode === 'free' ? '結束' : '離開';
  snd.say('預備'); show('hud');
}
function big(text, words = false, secs = 0) {
  $('big').className = words ? 'words' : ''; $('big').textContent = text;
  race.msgUntil = secs ? race.t + secs : 0;
}
function tickRace(now, dt) {
  if (race.count > 0) {
    race.count -= dt;
    const c = Math.ceil(race.count);
    if (c < race.beeped && c > 0) { race.beeped = c; big(String(c)); snd.beep(440, 0.2); }
    if (race.count <= 0) { big('出發！', true, 1.2); snd.beep(880, 0.6); }
    updateHud(now); return;
  }
  race.t += dt;
  race.leadHuman = Math.max(...mine.map((r) => r.d));
  riders.forEach((r) => r.step(dt, race, r.kind === 'me' ? readRpm(mine.indexOf(r), now).rpm : 0, cfg.gain));
  const lead = Math.max(...mine.map((r) => r.d)), left = race.dist - lead;
  if (race.msgUntil && race.t > race.msgUntil) big('');
  if (race.dist < Infinity) {
    if (!race.half && lead > race.dist / 2) {
      race.half = true; const p = ranking(riders).indexOf(mine[0]) + 1;
      big('過半了', true, 1.5); snd.say(mine.length > 1 ? '過半了，加油' : `過半了，現在第${p}名`);
    } else if (!race.last && left < 100 && left > 0) { race.last = true; big('最後 100 公尺', true, 1.8); snd.say('最後一百公尺，衝刺'); }
  }
  snd.setWind(Math.max(...mine.map((r) => r.kmh)));
  if (room && now - race.sent > 100) { race.sent = now; room.report(mine[0], riders); }
  mine.forEach((r) => { if (r.finish !== null && !r.told) { r.told = true; snd.fanfare(); if (mine.length === 1) big('完賽！', true, 3); } });
  // 自己(雙人時為兩人)完賽後再滑行兩秒；雙人時最多等後面的人 30 秒
  const done = mine.filter((r) => r.finish !== null);
  if (done.length === mine.length) race.endAt ??= race.t + 2;
  else if (done.length) race.limit ??= race.t + 30;
  if (race.t > (race.endAt ?? race.limit ?? Infinity)) { finishRace(); return; }
  updateHud(now);
}
function updateHud(now) {
  if (now - (race.hudAt ?? 0) < 80) return;
  race.hudAt = now;
  const order = ranking(riders);
  for (const r of riders) { r.dot.style.left = `${Math.min(100, (r.d / race.dist) * 100)}%`; r.dot.hidden = r.left; }
  for (const r of mine) {
    r.ui.speed.textContent = Math.round(r.kmh);
    r.ui.rpm.textContent = `踩踏 ${Math.round(r.rpm)} 轉/分`;
    r.ui.left.textContent = race.dist === Infinity ? `${formatTime(race.t).slice(0, -3)}  ${(r.d / 1000).toFixed(2)} km` : `剩 ${Math.max(0, Math.ceil(race.dist - r.d))} m`;
    const p = order.indexOf(r) + 1;
    if (r.shown !== p) { r.shown = p; r.ui.place.innerHTML = `第 <b>${p}</b> 名`; }
  }
}
$('quit').addEventListener('click', () => { if (cfg.mode === 'free' && race?.t > 3) finishRace(); else goHome(); });

function finishRace() {
  snd.setWind(0);
  if (cfg.mode === 'free') $('resTitle').textContent = '騎完了';
  else if (cfg.mode === 'duo') {
    const [a, b] = ranking(riders);
    $('resTitle').textContent = a.finish === b.finish ? '平手！' : `${a.name}獲勝！`; snd.say($('resTitle').textContent);
  } else {
    const r = mine[0], key = `best.${race.dist}`, old = store.get(key, null);
    race.record = old === null || r.finish < old;
    if (race.record) store.set(key, r.finish);
    race.oldBest = old;
    snd.say(`你是第${ranking(riders).indexOf(r) + 1}名`);
  }
  rematch = room ? null : { rested: false, p: 0, at: performance.now() };
  $('again').textContent = cfg.mode === 'free' ? '再騎一次' : '再比一次'; $('again').hidden = !!room && !room.isHost;
  $('resHint').textContent = room ? (room.isHost ? '' : '等房主開下一場。') : '不用起身:先停下來休息，想再來一次就踩 3 秒。';
  show('results'); renderResults();
}
function renderResults() {
  if (!race) return;
  const order = ranking(riders);
  if (cfg.mode === 'ai' || cfg.mode === 'net') $('resTitle').textContent = `第 ${order.indexOf(mine[0]) + 1} 名`;
  $('resSub').textContent = cfg.mode === 'free' ? '' : cfg.mode === 'duo' ? `${race.dist} 公尺`
    : `${race.dist} 公尺，${race.record ? (race.oldBest === null ? '第一筆紀錄' : '打破自己的紀錄') : `個人最佳 ${formatTime(race.oldBest)}`}`;
  $('resList').replaceChildren(...order.map((r, i) => {
    const li = document.createElement('li'); li.style.setProperty('--c', r.color); li.className = r.kind === 'me' && mine.length === 1 ? 'me' : '';
    const el = (tag, text = '') => Object.assign(document.createElement(tag), { textContent: text });
    const value = cfg.mode === 'free' ? `${(r.d / 1000).toFixed(2)} km，最快 ${Math.round(r.top)} km/h`
      : r.finish !== null ? formatTime(r.finish) : r.left ? '離線' : `騎到 ${Math.floor(Math.min(r.d, race.dist))} m`;
    li.append(el('b', String(i + 1)), el('i'), document.createTextNode(r.name), el('span', value));
    return li;
  }));
}
function tickResults(now, dt) {
  race.t += dt; // 讓其他車手騎完
  const before = riders.filter((r) => r.finish !== null).length;
  riders.forEach((r) => { if (r.kind !== 'me') r.step(dt, race); else { r.approach(0, dt); r.d += r.v * dt; } });
  if (room && now - race.sent > 100) { race.sent = now; room.report(mine[0], riders); }
  if (cfg.mode === 'ai' && (riders.filter((r) => r.finish !== null).length !== before || now - (race.resAt ?? 0) > 500)) { race.resAt = now; renderResults(); }
  if (!rematch || tapMode) return;
  const rpm = Math.max(...mine.map((_, i) => readRpm(i, now).rpm));
  if (!rematch.rested) { if (now - rematch.at > 2500 && rpm < 5) rematch.rested = true; return; }
  rematch.p = rpm > 30 ? rematch.p + dt : Math.max(0, rematch.p - dt);
  if (rematch.p > 3) beginRace();
}
$('again').addEventListener('click', () => { if (room) room.backToLobby(); else toReady(); });
$('resHome').addEventListener('click', goHome);

// ---------- 說明與設定 ----------
$('openHelp').addEventListener('click', () => $('help').showModal());
const showGain = () => { $('gainOut').textContent = `${cfg.gain.toFixed(1)} 倍`; };
$('openSettings').addEventListener('click', () => { $('gain').value = cfg.gain; $('sound').checked = cfg.sound; showGain(); $('settings').showModal(); });
$('gain').addEventListener('input', (e) => { cfg.gain = Number(e.target.value); store.set('gain', cfg.gain); showGain(); });
$('sound').addEventListener('change', (e) => { cfg.sound = e.target.checked; store.set('sound', cfg.sound); snd.setMuted(!cfg.sound); });
snd.setMuted(!cfg.sound);

// ---------- 主迴圈 ----------
let prev = performance.now();
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(), dt = Math.min(0.1, (now - prev) / 1000); prev = now;
  if (screen === 'ready' || screen === 'hud' || screen === 'results') vision.tick(now);
  if (screen === 'home' || screen === 'setup') {
    demo.step(dt, { t: now / 1000, dist: Infinity, leadHuman: demo.d });
    world.render([demo], now / 1000, dt, true);
    return;
  }
  if (screen === 'ready') { tickReady(now, dt); return; } // 準備畫面蓋滿整頁，不必畫 3D
  if (screen === 'hud') tickRace(now, dt); else if (screen === 'results') tickResults(now, dt);
  if (race) world.render(mine, now / 1000, dt);
}
goHomeKeepingLink();
frame();

function goHomeKeepingLink() {
  const code = cleanCode(new URLSearchParams(location.search).get('room'));
  goHome();
  if (code) { cfg.net = 'join'; openSetup('net'); $('code').value = code; }
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.__game = { vision, world, cfg, loadAssets, get state() { return { screen, riders, race, ready, room }; } }; // 除錯用

// 連線比賽:WebRTC(PeerJS 公用伺服器只負責配對)。房主當中繼，最多 4 人。
const PREFIX = 'tm26-recumbent-', ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const num = (x, max) => (Number.isFinite(x) ? Math.min(max, Math.max(0, x)) : 0);
const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 10) || '車手';
export const cleanCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

function loadPeer() {
  if (window.Peer) return Promise.resolve();
  return new Promise((ok, bad) => {
    const s = Object.assign(document.createElement('script'), { src: 'vendor/peerjs.min.js', onload: ok, onerror: () => bad(new Error('network')) });
    document.head.append(s);
  });
}
function peerOptions() {
  // 可用 ?peer=host:port 指定自架的 PeerServer
  const own = new URLSearchParams(location.search).get('peer');
  if (!own) return {};
  const [host, port] = own.split(':');
  return { host, port: Number(port) || 443, path: '/', secure: !/^(localhost|127\.)/.test(host) };
}

/** 事件:room(room)、start()、state(list)、lobby()、closed(reason) */
export class Room {
  constructor(on) { this.on = on; this.conns = new Map(); this.players = []; this.racing = false; this.dead = false; }

  async open(id) {
    await loadPeer();
    if (this.dead) throw new Error('closed');
    this.peer = id ? new Peer(id, peerOptions()) : new Peer(peerOptions());
    await new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(new Error('network')), 12000);
      this.peer.once('open', () => { clearTimeout(timer); ok(); });
      this.peer.once('error', (e) => { clearTimeout(timer); bad(new Error(e.type || 'network')); });
    });
    this.peer.on('disconnected', () => { if (!this.dead) this.peer.reconnect(); }); // 只影響配對，不影響進行中的比賽
  }

  async host(name, dist, need) {
    this.isHost = true; this.dist = dist; this.need = need; this.me = 0;
    for (let tries = 0; ; tries++) {
      this.code = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => ABC[b % ABC.length]).join('');
      try { await this.open(PREFIX + this.code); break; }
      catch (e) { this.peer?.destroy(); if (e.message !== 'unavailable-id' || tries > 3) throw e; }
    }
    this.players = [{ id: 0, name: cleanName(name), ready: false }];
    this.peer.on('connection', (c) => this.accept(c));
    this.peer.on('error', (e) => console.warn(e));
    this.on.room(this);
  }

  accept(c) {
    c.on('data', (m) => {
      if (!m || typeof m !== 'object') return;
      let p = this.conns.get(c);
      if (m.t === 'hello' && !p) {
        const reason = this.racing ? 'racing' : this.players.length >= this.need ? 'full' : null;
        if (reason) { c.send({ t: 'no', reason }); setTimeout(() => c.close(), 500); return; }
        const id = [1, 2, 3].find((i) => !this.players.some((q) => q.id === i));
        p = { id, name: cleanName(m.name), ready: false };
        this.conns.set(c, p); this.players.push(p); this.sync();
      } else if (p && m.t === 'ready') { p.ready = !!m.r; this.sync(); }
      else if (p && m.t === 's') this.on.state([this.parse(p.id, m)]), p.last = m;
    });
    const gone = () => {
      const p = this.conns.get(c);
      if (!p) return;
      this.conns.delete(c);
      this.players = this.players.filter((q) => q !== p);
      this.on.state([{ id: p.id, left: true }]);
      this.sync();
    };
    c.on('close', gone); c.on('error', gone);
    this.watch(c, gone);
  }
  /** iPad 被鎖定或斷網時不一定會有 close 事件 */
  watch(c, gone) {
    const pc = c.peerConnection;
    pc?.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed') gone(); });
  }

  async join(code, name) {
    this.code = code;
    await this.open();
    const c = this.hostConn = this.peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    await new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(new Error('timeout')), 15000);
      const fail = (e) => { clearTimeout(timer); bad(new Error(e.type || 'network')); };
      this.peer.on('error', fail); c.on('error', fail);
      c.on('open', () => c.send({ t: 'hello', name }));
      c.on('data', (m) => {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'no') { clearTimeout(timer); bad(new Error(m.reason === 'racing' ? 'racing' : 'full')); return; }
        if (m.t === 'room' && Array.isArray(m.players)) {
          this.me = num(m.you, 3); this.dist = num(m.dist, 10000) || 500; this.need = num(m.need, 4);
          this.players = m.players.slice(0, 4).map((p) => ({ id: num(p.id, 3), name: cleanName(p.name), ready: !!p.ready }));
          clearTimeout(timer); ok(); this.on.room(this);
        } else if (m.t === 'start') { this.racing = true; this.on.start(); }
        else if (m.t === 'lobby') { this.racing = false; this.on.lobby(); }
        else if (m.t === 's' && Array.isArray(m.p)) {
          this.on.state(m.p.slice(0, 4).filter((x) => x && x.id !== this.me).map((x) => (x.left ? { id: x.id, left: true } : this.parse(x.id, x))));
        }
      });
      const gone = () => { if (!this.dead) { this.close(); this.on.closed(); } };
      c.on('close', gone); this.watch(c, gone);
    });
  }

  parse(id, m) {
    return { id, d: num(m.d, 1e5), v: num(m.v, 40), rpm: num(m.rpm, 300), f: Number.isFinite(m.f) ? num(m.f, 36000) : null };
  }
  sync() {
    for (const [c, p] of this.conns) c.send({ t: 'room', you: p.id, dist: this.dist, need: this.need, players: this.players.map(({ id, name, ready }) => ({ id, name, ready })) });
    this.on.room(this);
  }
  cast(m) { for (const c of this.conns.keys()) if (c.open) c.send(m); }

  setReady(r) {
    const mine = this.players.find((p) => p.id === this.me);
    if (!mine || mine.ready === r) return;
    mine.ready = r;
    if (this.isHost) this.sync(); else this.hostConn.send({ t: 'ready', r });
  }
  start() { this.racing = true; this.cast({ t: 'start' }); this.on.start(); }
  backToLobby() {
    this.racing = false; this.players.forEach((p) => { p.ready = false; p.last = null; });
    this.cast({ t: 'lobby' }); this.sync(); this.on.lobby();
  }
  /** 約每 0.1 秒回報一次自己的狀態 */
  report(r, all) {
    const pack = (x) => ({ d: +x.d.toFixed(2), v: +x.v.toFixed(2), rpm: Math.round(x.rpm), f: x.finish });
    if (!this.isHost) { if (this.hostConn.open) this.hostConn.send({ t: 's', ...pack(r) }); return; }
    this.cast({ t: 's', p: all.map((x) => (x.left ? { id: x.id, left: true } : { id: x.id, ...pack(x) })) });
  }
  close() { this.dead = true; this.peer?.destroy(); }
}

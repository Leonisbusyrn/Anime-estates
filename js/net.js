// Peer-to-peer rooms. The host's browser runs the game; friends connect directly to it.
// Uses PeerJS (WebRTC). Add ?local to the URL to use a BroadcastChannel instead (same-browser testing).

const PREFIX = 'anime-estates-v1-';
const LOCAL = new URLSearchParams(location.search).has('local');
// ?server=host:port points at a self-hosted PeerJS server (used for testing).
const SRV = new URLSearchParams(location.search).get('server');
const OPTS = SRV ? { host: SRV.split(':')[0], port: +SRV.split(':')[1] || 9000, path: '/', secure: false, debug: 0 } : { debug: 0 };
const FATAL = ['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id', 'browser-incompatible', 'ssl-unavailable'];

class Emitter {
  constructor() { this.h = {}; }
  on(e, f) { (this.h[e] ||= []).push(f); return this; }
  emit(e, ...a) { (this.h[e] || []).forEach(f => f(...a)); }
}

// ---------------- Host ----------------
export class Host extends Emitter {
  constructor(code) { super(); this.code = code; this.conns = new Map(); this.seen = new Map(); }

  start() {
    clearInterval(this.sweep); clearInterval(this.watch);
    if (LOCAL) {
      this.bc = new BroadcastChannel(PREFIX + this.code);
      this.bc.onmessage = e => { const m = e.data; if (m.to === 'host') this.recv(m.from, m.msg, null); };
      setTimeout(() => { this.online(true); this.emit('open'); }, 0);
    } else {
      this.startPeer();
      // Phones pause background pages, which drops the room from the matchmaking server.
      // Keep checking and bring it back as soon as possible.
      this.watch = setInterval(() => this.check(), 4000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) this.check(); });
      window.addEventListener('online', () => this.check());
    }
    this.sweep = setInterval(() => {
      const now = Date.now();
      for (const [cid, t] of this.seen) if (now - t > 20000) this.drop(cid);
    }, 5000);
    return this;
  }

  startPeer() {
    this.lastStart = Date.now();
    try { this.peer?.destroy(); } catch { }
    const peer = this.peer = new Peer(PREFIX + this.code, OPTS);
    peer.on('open', () => { if (peer === this.peer) { this.online(true); this.emit('open'); } });
    peer.on('error', err => { if (peer === this.peer) { if (FATAL.includes(err.type)) this.online(false); this.emit('error', err); } });
    peer.on('disconnected', () => { if (peer === this.peer) { this.online(false); try { peer.reconnect(); } catch { } } });
    peer.on('close', () => { if (peer === this.peer) this.online(false); });
    peer.on('connection', conn => {
      conn.on('data', msg => this.recv(msg?.cid, msg, conn));
      conn.on('close', () => { for (const [cid, c] of this.conns) if (c === conn) this.drop(cid); });
    });
  }

  check() {
    const p = this.peer;
    if (!p || this.closed) return;
    if (p.destroyed) { if (Date.now() - this.lastStart > 3500) this.startPeer(); }
    else if (p.disconnected) { this.online(false); try { p.reconnect(); } catch { } }
  }

  online(v) { if (this.isOnline !== v) { this.isOnline = v; this.emit('online', v); } }

  recv(cid, msg, conn) {
    if (!cid || typeof cid !== 'string' || !msg) return;
    this.seen.set(cid, Date.now());
    if (msg.t === 'hello') {
      if (conn) { const old = this.conns.get(cid); if (old && old !== conn) try { old.close(); } catch { } this.conns.set(cid, conn); }
      else this.conns.set(cid, true);
      this.emit('hello', cid, String(msg.name || ''));
    } else if (msg.t === 'act') this.emit('act', cid, msg.a || {});
    else if (msg.t === 'ping' && !this.conns.has(cid)) { if (conn) this.conns.set(cid, conn); this.sendTo(cid, { t: 'rehello' }); }
  }

  drop(cid) {
    this.seen.delete(cid);
    if (!this.conns.has(cid)) return;
    this.conns.delete(cid);
    this.emit('gone', cid);
  }

  sendTo(cid, msg) {
    if (LOCAL) return this.bc.postMessage({ to: cid, from: 'host', msg });
    const c = this.conns.get(cid);
    if (c && c.open) try { c.send(msg); } catch { }
  }

  broadcast(msg) {
    if (LOCAL) return this.bc.postMessage({ to: '*', from: 'host', msg });
    for (const c of this.conns.values()) if (c.open) try { c.send(msg); } catch { }
  }

  close() {
    this.closed = true;
    this.broadcast({ t: 'closed' });
    clearInterval(this.sweep); clearInterval(this.watch);
    setTimeout(() => { try { this.peer?.destroy(); this.bc?.close(); } catch { } }, 300);
  }
}

// ---------------- Client ----------------
export class Client extends Emitter {
  constructor(code, cid, name) { super(); Object.assign(this, { code, cid, name }); this.alive = true; this.tries = 0; }

  start() {
    if (LOCAL) {
      this.bc = new BroadcastChannel(PREFIX + this.code);
      this.bc.onmessage = e => { const m = e.data; if (m.to === this.cid || m.to === '*') this.recv(m.msg); };
      this.send({ t: 'hello', name: this.name });
      this.timer = setInterval(() => this.send({ t: 'ping' }), 4000);
      return this;
    }
    this.makePeer();
    this.timer = setInterval(() => this.send({ t: 'ping' }), 4000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.alive && !this.conn?.open) this.retry('Reconnecting…', 0); });
    return this;
  }

  makePeer() {
    try { this.peer?.destroy(); } catch { }
    const peer = this.peer = new Peer(OPTS);
    peer.on('open', () => { if (peer === this.peer && !this.conn?.open) this.connect(); });
    peer.on('disconnected', () => { if (peer === this.peer && this.alive) try { peer.reconnect(); } catch { } });
    peer.on('error', err => {
      if (peer !== this.peer || !this.alive) return;
      if (err.type === 'peer-unavailable') this.retry(`Can't find room ${this.code} right now. Ask the host to open the game on their screen. Still trying…`);
      else this.retry('Connection problem (' + err.type + '). Retrying…');
    });
  }

  connect() {
    if (!this.alive) return;
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
    this.conn = conn;
    clearTimeout(this.ot);
    this.ot = setTimeout(() => { if (this.conn === conn && !conn.open) { try { conn.close(); } catch { } this.retry('Still connecting to the room…'); } }, 12000);
    conn.on('open', () => { clearTimeout(this.ot); this.tries = 0; this.emit('status', ''); this.send({ t: 'hello', name: this.name }); });
    conn.on('data', msg => this.recv(msg));
    conn.on('close', () => { if (this.conn === conn) this.retry('Lost connection. Reconnecting…'); });
  }

  retry(why, delay = 3000) {
    if (!this.alive) return;
    if (++this.tries > 100) { this.emit('fatal', 'Could not reach the room. Check the code, or ask the host to make a new room.'); return; }
    this.emit('status', why);
    clearTimeout(this.rt);
    this.rt = setTimeout(() => {
      if (!this.alive) return;
      if (this.peer.destroyed) this.makePeer();           // reconnects on 'open'
      else if (this.peer.disconnected) this.peer.reconnect();
      else this.connect();
    }, delay);
  }

  recv(msg) {
    if (!msg) return;
    if (msg.t === 'state') this.emit('state', msg.s, msg.me);
    else if (msg.t === 'err') this.emit('err', msg.msg);
    else if (msg.t === 'rehello') this.send({ t: 'hello', name: this.name });
    else if (msg.t === 'closed') { this.alive = false; this.emit('fatal', 'The host closed the room.'); }
  }

  send(msg) {
    msg.cid = this.cid;
    if (LOCAL) return this.bc.postMessage({ to: 'host', from: this.cid, msg });
    if (this.conn?.open) try { this.conn.send(msg); } catch { }
  }

  act(a) { this.send({ t: 'act', a }); }

  close() { this.alive = false; clearInterval(this.timer); try { this.peer?.destroy(); this.bc?.close(); } catch { } }
}

export const newCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');

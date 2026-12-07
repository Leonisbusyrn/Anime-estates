// Peer-to-peer rooms. The host's browser runs the game; friends connect directly to it.
// Uses PeerJS (WebRTC). Add ?local to the URL to use a BroadcastChannel instead (same-browser testing).

const PREFIX = 'anime-estates-v1-';
const LOCAL = new URLSearchParams(location.search).has('local');

class Emitter {
  constructor() { this.h = {}; }
  on(e, f) { (this.h[e] ||= []).push(f); return this; }
  emit(e, ...a) { (this.h[e] || []).forEach(f => f(...a)); }
}

// ---------------- Host ----------------
export class Host extends Emitter {
  constructor(code) { super(); this.code = code; this.conns = new Map(); this.seen = new Map(); }

  start() {
    clearInterval(this.sweep);
    if (LOCAL) {
      this.bc = new BroadcastChannel(PREFIX + this.code);
      this.bc.onmessage = e => { const m = e.data; if (m.to === 'host') this.recv(m.from, m.msg, null); };
      setTimeout(() => this.emit('open'), 0);
    } else {
      this.peer = new Peer(PREFIX + this.code, { debug: 0 });
      this.peer.on('open', () => this.emit('open'));
      this.peer.on('error', err => this.emit('error', err));
      this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch { } });
      this.peer.on('connection', conn => {
        conn.on('data', msg => this.recv(msg?.cid, msg, conn));
        conn.on('close', () => { for (const [cid, c] of this.conns) if (c === conn) this.drop(cid); });
      });
    }
    this.sweep = setInterval(() => {
      const now = Date.now();
      for (const [cid, t] of this.seen) if (now - t > 15000) this.drop(cid);
    }, 5000);
    return this;
  }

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
    this.broadcast({ t: 'closed' });
    clearInterval(this.sweep);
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
    this.peer = new Peer({ debug: 0 });
    this.peer.on('open', () => this.connect());
    this.peer.on('error', err => {
      if (err.type === 'peer-unavailable') this.retry('Room not found. Waiting for the host…');
      else if (this.alive) this.emit('status', 'Connection problem: ' + err.type);
    });
    this.timer = setInterval(() => this.send({ t: 'ping' }), 4000);
    return this;
  }

  connect() {
    if (!this.alive) return;
    const conn = this.peer.connect(PREFIX + this.code, { reliable: true });
    this.conn = conn;
    conn.on('open', () => { this.tries = 0; this.emit('status', ''); this.send({ t: 'hello', name: this.name }); });
    conn.on('data', msg => this.recv(msg));
    conn.on('close', () => { if (this.conn === conn) this.retry('Lost connection. Reconnecting…'); });
  }

  retry(why) {
    if (!this.alive) return;
    if (++this.tries > 20) { this.emit('fatal', 'Could not reach the room. The host may have closed it.'); return; }
    this.emit('status', why);
    clearTimeout(this.rt);
    this.rt = setTimeout(() => { if (this.peer.disconnected) this.peer.reconnect(); this.connect(); }, 3000);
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

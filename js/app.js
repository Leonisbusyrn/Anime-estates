import { BOARD, GROUPS, GROUP_SQUARES, COLORS, TOKENS, TOKEN_LABEL } from './data.js';
import * as E from './engine.js';
import { Host, Client, newCode } from './net.js';

{
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US');
const store = {
  get(k, a = localStorage) { try { return JSON.parse(a.getItem(k)); } catch { return null; } },
  set(k, v, a = localStorage) { try { a.setItem(k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem(k); } catch { } },
};
const params = new URLSearchParams(location.search);
const LOCAL = params.has('local');
const EXTRA = (LOCAL ? '&local' : '') + (params.get('server') ? '&server=' + encodeURIComponent(params.get('server')) : '');
const INK = { brown: '#fff', sky: '#1b1d2a', pink: '#fff', orange: '#1b1d2a', red: '#fff', yellow: '#1b1d2a', green: '#fff', navy: '#fff' };

let cid = store.get('ae-cid', sessionStorage);
if (!cid) { cid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store.set('ae-cid', cid, sessionStorage); }

let S = null, ME = null, net = null, isHost = false, ROOM = '';
let H = null; // host-only: { s, map }
let modal = null, overShown = false, lastRoll = 0;

// ---------------- helpers ----------------
const disc = (p, cls = '') => {
  const c = COLORS[p.color] || COLORS.white;
  return `<span class="disc ${cls}" style="--c:${c.fill};--i:${c.ink}"><svg><use href="#t-${p.token}"/></svg></span>`;
};
const pname = id => S.players.find(p => p.id === id)?.name || 'Someone';
const me = () => S?.players.find(p => p.id === ME);
const sqColor = i => { const q = BOARD[i]; return q.group ? GROUPS[q.group].color : q.type === 'rail' ? '#2b2b3a' : '#9aa0ad'; };
const sqInk = i => { const q = BOARD[i]; return q.group ? INK[q.group] : '#fff'; };
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); }
function status(msg) { $('status').textContent = msg; $('status').hidden = !msg; }
function inviteLink() { return `${location.origin}${location.pathname}?room=${ROOM}${EXTRA}`; }
async function copyLink() {
  try { await navigator.clipboard.writeText(inviteLink()); toast('Invite link copied. Send it to your friends!'); }
  catch { prompt('Copy this link:', inviteLink()); }
}
function setNet(on) {
  for (const el of document.querySelectorAll('.net')) {
    el.hidden = !isHost;
    el.classList.toggle('off', !on);
    el.textContent = on ? 'Room online' : 'Room offline, reconnecting…';
  }
}
function show(id) { for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== id; }

// ---------------- host ----------------
function startHost(code, name, saved) {
  isHost = true; ROOM = code; ME = saved ? saved.s.hostId : cid;
  const h = new Host(code);
  net = h;
  H = { s: saved ? saved.s : E.newRoom(cid), map: new Map([[cid, ME]]) };
  if (!saved) E.join(H.s, cid, name);
  else for (const p of H.s.players) if (p.id !== ME) p.connected = false;
  h.on('open', () => { status(''); commit(); });
  h.on('error', err => {
    if (err.type === 'unavailable-id') status('Reclaiming your room… this can take up to a minute.');
    else if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(err.type)) status('Your room lost its connection. Reconnecting…');
    else if (err.type === 'browser-incompatible') status('This browser cannot host online games. Try Chrome or Safari.');
    else if (err.type !== 'peer-unavailable') status('Connection problem: ' + err.type);
  });
  h.on('online', on => { setNet(on); if (on) status(''); });
  h.on('hello', (c, nm) => {
    try {
      const p = E.join(H.s, c, nm);
      if (p) { H.map.set(c, p.id); E.setConnected(H.s, p.id, true); }
      else h.sendTo(c, { t: 'err', msg: 'The game already started, so you are watching.' });
    } catch (e) { h.sendTo(c, { t: 'err', msg: e.message }); }
    commit();
  });
  h.on('act', (c, a) => hostAct(H.map.get(c), a, msg => h.sendTo(c, { t: 'err', msg })));
  h.on('gone', c => { const pid = H.map.get(c); if (pid && pid !== ME && E.setConnected(H.s, pid, false)) commit(); });
  h.start();
  history.replaceState(null, '', `?room=${code}${EXTRA}`);
  status('Opening your room…');
}

function hostAct(pid, a, onErr) {
  if (!pid) return onErr('You are watching this game.');
  try {
    if (a.t === 'again') {
      if (pid !== H.s.hostId || H.s.phase !== 'over') throw new Error('Only the host can start a new game.');
      const old = H.s, s = E.newRoom(old.hostId);
      s.settings = old.settings;
      for (const p of old.players) if (p.connected) { const np = E.join(s, p.id, p.name); np.color = p.color; np.token = p.token; }
      H.s = s;
    } else E.apply(H.s, pid, a);
  } catch (e) { onErr(e.message); }
  commit();
}

function commit() {
  const s = H.s; s.v++;
  store.set('ae-host', { code: ROOM, s, at: Date.now() });
  for (const c of net.conns.keys()) net.sendTo(c, { t: 'state', s, me: H.map.get(c) ?? null });
  onState(structuredClone(s), ME);
}

// ---------------- client ----------------
function startClient(code, name) {
  isHost = false; ROOM = code;
  const c = new Client(code, cid, name);
  net = c;
  c.on('state', (s, meId) => { status(''); onState(s, meId); });
  c.on('err', m => toast(m));
  c.on('status', m => status(m));
  c.on('fatal', m => { status(''); c.close(); goHome(m); });
  c.start();
  history.replaceState(null, '', `?room=${code}${EXTRA}`);
  status(`Connecting to room ${code}…`);
}

function dispatch(a) {
  if (isHost) hostAct(ME, a, toast);
  else net.act(a);
}

function goHome(err) {
  net = null; S = null; H = null; isHost = false; overShown = false; closeModal();
  history.replaceState(null, '', location.pathname + (LOCAL ? '?local' : ''));
  setupHome(); $('homeErr').textContent = err || '';
  show('home');
}

// ---------------- home ----------------
function setupHome() {
  const room = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
  $('nameIn').value = store.get('ae-name') || '';
  $('joinBox').hidden = !room; $('createBox').hidden = !!room;
  $('joinCodeLbl').textContent = room;
  const saved = store.get('ae-host');
  const ok = saved && Date.now() - saved.at < 12 * 3600e3 && saved.s?.phase !== 'over';
  $('resumeBtn').hidden = !ok;
  if (ok) {
    $('resumeBtn').textContent = `Resume your room ${saved.code}`;
    if (room === saved.code) { $('joinBox').hidden = true; $('resumeBtn').className = 'btn big primary'; }
  }
}
$('homeForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('nameIn').value.trim();
  if (!name) return ($('homeErr').textContent = 'Type your name first.');
  store.set('ae-name', name);
  const go = e.submitter?.dataset.go || ($('joinBox').hidden ? 'create' : 'join');
  if (go === 'create') { store.del('ae-host'); startHost(newCode(), name); }
  else if (go === 'join') startClient(new URLSearchParams(location.search).get('room').toUpperCase(), name);
  else {
    const code = $('codeIn').value.trim().toUpperCase();
    if (code.length < 4) return ($('homeErr').textContent = 'Enter the room code your friend sent you.');
    startClient(code, name);
  }
});
$('resumeBtn').addEventListener('click', () => {
  const saved = store.get('ae-host');
  if (saved) startHost(saved.code, '', saved);
});

// ---------------- render ----------------
function onState(s, meId) {
  S = s; ME = meId;
  setNet(isHost ? net.isOnline !== false : true);
  if (S.phase === 'lobby') { overShown = false; show('lobby'); renderLobby(); }
  else { show('game'); renderGame(); }
  if (S.phase === 'over' && !overShown) { overShown = true; openModal({ k: 'over' }); }
  else if (modal && modal.k !== 'trade') renderModal();
}

function renderLobby() {
  $('lobCode').textContent = ROOM;
  $('lobLink').textContent = inviteLink();
  $('hostTip').hidden = !isHost;
  const host = S.hostId;
  const rows = S.players.map(p => `<li>${disc(p)}<span class="nm">${esc(p.name)}</span>
      ${p.id === ME ? '<span class="badge">You</span>' : ''}${p.id === host ? '<span class="badge">Host</span>' : ''}
      ${isHost && p.id !== host ? `<button class="btn small" data-kick="${esc(p.id)}">Remove</button>` : ''}</li>`);
  while (rows.length < 4) rows.push('<li class="empty">Waiting for a player…</li>');
  $('lobPlayers').innerHTML = rows.join('');
  const m = me();
  $('pickColor').innerHTML = Object.entries(COLORS).map(([k, c]) => {
    const taken = S.players.some(p => p.color === k && p.id !== ME);
    return `<button class="pick" style="background:${c.fill}" title="${c.label}" aria-label="${c.label}" aria-pressed="${m?.color === k}" ${taken || !m ? 'disabled' : ''} data-color="${k}"></button>`;
  }).join('');
  $('pickToken').innerHTML = TOKENS.map(t => {
    const taken = S.players.some(p => p.token === t && p.id !== ME);
    return `<button class="pick" title="${TOKEN_LABEL[t]}" aria-label="${TOKEN_LABEL[t]}" aria-pressed="${m?.token === t}" ${taken || !m ? 'disabled' : ''} data-token="${t}"><svg><use href="#t-${t}"/></svg></button>`;
  }).join('');
  const st = S.settings;
  if (!$('hostSettings').contains(document.activeElement)) {
    $('hostSettings').innerHTML = isHost ? `<h2>Settings</h2><div class="settings">
      <div><label for="sRounds">Round limit</label><input id="sRounds" type="number" min="5" max="200" value="${st.rounds}"></div>
      <div><label for="sCash">Starting cash</label><select id="sCash">${[1000, 1500, 2000, 2500].map(v => `<option ${v === st.startCash ? 'selected' : ''} value="${v}">$${v}</option>`).join('')}</select></div>
      <div><label for="sJail">Max turns in Jail</label><select id="sJail">${[1, 2, 3].map(v => `<option ${v === st.jailTurns ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <label class="toggle"><input type="checkbox" id="sAuc" ${st.auctions ? 'checked' : ''}> Auctions</label></div>` : '';
  }
  $('lobFoot').innerHTML = (isHost
    ? `<button class="btn big primary" data-start ${S.players.length < 2 ? 'disabled' : ''}>${S.players.length < 2 ? 'Waiting for at least 1 friend…' : 'Start the game'}</button>`
    : `<p class="hint">${m ? 'Waiting for the host to start the game.' : 'The room is full, so you are watching.'}</p>`)
    + `<button class="btn ghost" data-leave>${isHost ? 'Close room' : 'Leave room'}</button>`;
  $('rulesList').innerHTML = rulesHtml(st);
}
function rulesHtml(st) {
  return [
    `Everyone starts with <b>${money(st.startCash)}</b>.`,
    `Pass GO: collect <b>$200</b>, and the bank adds <b>$25</b> to the Parking pot.`,
    `Land on <b>Parking</b> to win the whole pot.`,
    `The game ends after <b>${st.rounds} rounds</b>. Richest player (cash + properties + buildings) wins. Everyone gets the same number of turns.`,
    st.auctions ? `Skip a property and it goes to <b>auction</b> for everyone.` : `Skipped properties stay with the bank.`,
    `Jail: roll doubles, pay $50 or use a card. After <b>${st.jailTurns} failed ${st.jailTurns > 1 ? 'tries' : 'try'}</b> you pay $50 and move.`,
    `Own a whole anime group to double rent and build houses (evenly).`,
  ].map(r => `<li>${r}</li>`).join('');
}
$('lobby').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.color) dispatch({ t: 'pick', color: b.dataset.color });
  else if (b.dataset.token) dispatch({ t: 'pick', token: b.dataset.token });
  else if (b.dataset.kick) dispatch({ t: 'kick', id: b.dataset.kick });
  else if ('start' in b.dataset) dispatch({ t: 'start' });
  else if ('leave' in b.dataset) leaveRoom();
  else if (b.id === 'copyLink') copyLink();
});
$('lobby').addEventListener('change', e => {
  const v = { rounds: $('sRounds')?.value, startCash: $('sCash')?.value, jailTurns: $('sJail')?.value, auctions: $('sAuc')?.checked };
  if (e.target.closest('#hostSettings')) { dispatch({ t: 'settings', settings: v }); e.target.blur(); }
});
function leaveRoom() {
  if (isHost) {
    if (!confirm('Close the room for everyone?')) return;
    net.close(); store.del('ae-host');
  } else net.close();
  goHome();
}

// ---------------- board ----------------
const cells = [];
function cellPos(i) {
  if (i <= 10) return { r: 11, c: 11 - i, side: 'b' };
  if (i <= 20) return { r: 11 - (i - 10), c: 1, side: 'l' };
  if (i <= 30) return { r: 1, c: 1 + (i - 20), side: 't' };
  return { r: 1 + (i - 30), c: 11, side: 'r' };
}
function buildBoard() {
  const board = $('board');
  BOARD.forEach((q, i) => {
    const { r, c, side } = cellPos(i);
    const el = document.createElement('div');
    const corner = i % 10 === 0;
    el.className = `cell ${corner ? 'corner' : side}`;
    el.style.gridArea = `${r} / ${c}`;
    el.dataset.i = i;
    let inner = '';
    if (corner) {
      inner = {
        go: `<span class="big">GO</span><span class="nm">Collect $200</span>`,
        jail: `<span class="big">JAIL</span><span class="nm">Just visiting</span>`,
        parking: `<span class="nm">Parking</span><span class="potv" id="cellPot">$0</span>`,
        gotojail: `<span class="nm">Go to</span><span class="big">JAIL</span>`,
      }[q.type];
    } else if (q.group) inner = `<div class="band" style="background:${GROUPS[q.group].color}"></div><span class="nm">${q.name}</span><span class="pr">$${q.price}</span>`;
    else if (q.type === 'rail') inner = `<span class="ic">⛵︎</span><span class="nm">${q.name}</span><span class="pr">$200</span>`;
    else if (q.type === 'util') inner = `<span class="ic">ϟ</span><span class="nm">${q.name}</span><span class="pr">$150</span>`;
    else if (q.type === 'chance') inner = `<span class="ic" style="color:var(--sun)">?</span><span class="nm">Plot Twist</span>`;
    else if (q.type === 'chest') inner = `<span class="ic" style="color:#2f6bff">★</span><span class="nm">Guild Fund</span>`;
    else if (q.type === 'tax') inner = `<span class="nm">${q.name}</span><span class="pr">Pay $${q.amount}</span>`;
    if (q.price) inner += '<div class="own"></div>';
    el.innerHTML = inner;
    board.insertBefore(el, $('tokens'));
    cells[i] = el;
  });
  board.addEventListener('click', e => { const c = e.target.closest('.cell'); if (c && BOARD[c.dataset.i].price) openModal({ k: 'prop', i: +c.dataset.i }); });
}
buildBoard();

function renderBoard() {
  BOARD.forEach((q, i) => {
    if (!q.price) return;
    const el = cells[i], pr = S.props[i];
    const owner = pr && S.players.find(p => p.id === pr.owner);
    el.querySelector('.own').style.setProperty('--oc', owner ? COLORS[owner.color].fill : 'transparent');
    el.querySelector('.own').style.borderWidth = owner ? '' : '0';
    el.classList.toggle('mort', !!pr?.mort);
    const band = el.querySelector('.band');
    if (band) band.innerHTML = !pr?.houses ? '' : pr.houses === 5 ? '<i class="hotel"></i>' : '<i class="house"></i>'.repeat(pr.houses);
    el.title = `${q.name}${owner ? ' · owned by ' + owner.name : ''}`;
  });
  $('cellPot').textContent = money(S.pot);
  placeTokens();
}

// tokens
const tokEls = {}, shownPos = {}, anims = {};
function placeTokens() {
  const live = new Set();
  for (const p of S.players) {
    if (p.bankrupt) continue;
    live.add(p.id);
    if (!tokEls[p.id]) {
      const el = document.createElement('div'); el.className = 'tok'; $('tokens').appendChild(el); tokEls[p.id] = el;
      shownPos[p.id] = p.pos;
    }
    tokEls[p.id].innerHTML = disc(p);
    tokEls[p.id].classList.toggle('cur', S.phase === 'play' && E.current(S).id === p.id);
    if (shownPos[p.id] !== p.pos && !anims[p.id]) {
      anims[p.id] = setInterval(() => {
        const q = S.players.find(x => x.id === p.id);
        const cur = shownPos[p.id];
        if (!q || cur === q.pos) { clearInterval(anims[p.id]); delete anims[p.id]; return; }
        const d = (q.pos - cur + 40) % 40;
        shownPos[p.id] = d > 12 || (q.inJail && q.pos === 10) ? q.pos : (cur + 1) % 40;
        layoutTokens();
      }, 150);
    }
  }
  for (const id of Object.keys(tokEls)) if (!live.has(id)) { tokEls[id].remove(); delete tokEls[id]; }
  layoutTokens();
}
function layoutTokens() {
  const groups = {};
  for (const id of Object.keys(tokEls)) (groups[shownPos[id]] ||= []).push(id);
  for (const [pos, ids] of Object.entries(groups)) {
    const c = cells[pos], w = tokEls[ids[0]].offsetWidth;
    const cx = c.offsetLeft + c.offsetWidth / 2, cy = c.offsetTop + c.offsetHeight / 2;
    const off = Math.min(c.offsetWidth, c.offsetHeight) * 0.22;
    ids.forEach((id, k) => {
      const dx = ids.length === 1 ? 0 : (k % 2 ? off : -off), dy = ids.length <= 2 ? 0 : (k < 2 ? -off : off);
      tokEls[id].style.transform = `translate(${cx + dx - w / 2}px, ${cy + dy - w / 2}px)`;
    });
  }
}
const narrow = matchMedia('(max-width: 600px)');
function placeActions() { (narrow.matches ? $('below') : $('center')).append($('cardShow'), $('actions')); }
narrow.addEventListener('change', placeActions); placeActions();
const ro = new ResizeObserver(() => layoutTokens());
ro.observe($('board'));

// ---------------- game ----------------
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
function dieHtml(n) { return PIPS[n].map(k => `<i style="grid-area:${Math.ceil(k / 3)}/${(k - 1) % 3 + 1}"></i>`).join(''); }

function renderGame() {
  $('gCode').textContent = ROOM;
  $('gRound').textContent = `${Math.min(S.round, S.settings.rounds)} / ${S.settings.rounds}`;
  $('gPot').textContent = money(S.pot);
  renderBoard();
  const cur = E.current(S);
  $('turnLbl').innerHTML = S.phase === 'over' ? '<span style="padding-left:10px">Game over</span>' : `${disc(cur)}<span>${cur.id === ME ? 'Your turn' : esc(cur.name) + "'s turn"}</span>`;
  const dice = $('dice'); const ds = dice.children;
  ds[0].innerHTML = dieHtml(S.dice[0]); ds[1].innerHTML = dieHtml(S.dice[1]);
  if (S.rollN && S.rollN !== lastRoll) { if (lastRoll) { dice.classList.remove('roll'); void dice.offsetWidth; dice.classList.add('roll'); } lastRoll = S.rollN; }
  const cs = $('cardShow');
  cs.hidden = !S.card;
  if (S.card) cs.innerHTML = `<b>${S.card.deck === 'chance' ? 'Plot Twist' : 'Guild Fund'}</b>${esc(S.card.text)}`;
  $('actions').innerHTML = actionsHtml();
  renderPlayers();
  renderTradeNote();
  const log = $('log');
  log.innerHTML = S.log.slice(-40).map(l => `<li>${esc(l)}</li>`).join('');
  log.scrollTop = log.scrollHeight;
  const m = me();
  $('tradeBtn').disabled = !m || m.bankrupt || S.phase !== 'play' || !!S.trade;
  $('hostTools').innerHTML = (isHost ? `<button class="btn small danger" data-close>Close room</button>` +
    S.players.filter(p => !p.connected && !p.bankrupt && S.phase === 'play').map(p => `<button class="btn small" data-remove="${esc(p.id)}">Remove ${esc(p.name)} (offline)</button>`).join('') : '')
    + (m && !m.bankrupt && S.phase === 'play' ? `<button class="btn small ghost" data-giveup>Give up</button>` : '');
}

function actionsHtml() {
  if (S.phase !== 'play') return isHost ? `<button class="btn primary" data-a="again">Play again</button>` : '';
  const m = me(), cur = E.current(S), mine = m && cur.id === m.id;
  const out = [];
  if (S.auction) {
    const a = S.auction, q = BOARD[a.sq];
    out.push(`<div class="msg">Auction: ${esc(q.name)} (worth $${q.price})<br>${a.leader ? `Top bid ${money(a.bid)} by ${esc(pname(a.leader))}` : 'No bids yet'}</div>`);
    if (m && a.active.includes(m.id)) {
      if (a.leader === m.id) out.push(`<div class="msg">You are winning. Waiting for others…</div>`);
      else {
        out.push(`<div class="bidrow">${[10, 50, 100].map(d => `<button class="btn gold" data-bid="${a.bid + d}" ${a.bid + d > m.cash ? 'disabled' : ''}>Bid ${money(a.bid + d)}</button>`).join('')}</div>`);
        out.push(`<div class="bidrow"><input id="bidIn" type="number" inputmode="numeric" min="${a.bid + 1}" placeholder="Custom bid" aria-label="Custom bid"><button class="btn" data-bidin>Bid</button><button class="btn" data-a="pass">Pass</button></div>`);
      }
    } else out.push(`<div class="msg">Waiting for: ${a.active.map(id => esc(pname(id))).join(', ')}</div>`);
    return out.join('');
  }
  if (m && m.cash < 0 && !m.bankrupt) {
    out.push(`<div class="msg warn">You owe ${money(-m.cash)}. Tap your properties to sell houses or mortgage, or trade.</div><button class="btn danger" data-a="bankrupt">Declare bankruptcy</button>`);
    return out.join('');
  }
  if (!mine) {
    const debtor = S.players.find(p => p.cash < 0 && !p.bankrupt);
    out.push(`<div class="msg">${debtor ? `${esc(debtor.name)} is raising money…` : `Waiting for ${esc(cur.name)}${cur.connected ? '' : ' (offline)'}…`}</div>`);
    return out.join('');
  }
  if (S.step === 'roll') {
    if (m.inJail) {
      out.push(`<div class="msg">You are in Jail (try ${m.jailTries + 1} of ${S.settings.jailTurns}).</div>`);
      out.push(`<button class="btn gold" data-a="payJail" ${m.cash < 50 ? 'disabled' : ''}>Pay $50</button>`);
      if (m.cards) out.push(`<button class="btn gold" data-a="useCard">Use free card</button>`);
      out.push(`<button class="btn primary" data-a="roll">Roll for doubles</button>`);
    } else out.push(`<button class="btn primary big" data-a="roll">${S.doubles ? 'Doubles! Roll again' : 'Roll the dice'}</button>`);
  } else if (S.step === 'buy') {
    const q = BOARD[S.pending];
    out.push(`<div class="msg">${esc(q.name)} is for sale.</div>`);
    out.push(`<button class="btn green" data-a="buy" ${m.cash < q.price ? 'disabled' : ''}>Buy for $${q.price}</button>`);
    out.push(`<button class="btn" data-a="skip">${S.settings.auctions ? 'Auction it' : 'Skip'}</button>`);
    out.push(`<button class="btn small ghost" data-prop="${S.pending}" style="color:var(--ink);background:#fff">Details</button>`);
  } else if (S.step === 'done') out.push(`<button class="btn primary big" data-a="end">End turn</button>`);
  return out.join('');
}
$('actions').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.a === 'bankrupt' && !confirm('Declare bankruptcy? Your properties go to whoever you owe.')) return;
  if (b.dataset.a) dispatch({ t: b.dataset.a });
  else if (b.dataset.bid) dispatch({ t: 'bid', amount: +b.dataset.bid });
  else if ('bidin' in b.dataset) { const v = +$('bidIn').value; if (v) dispatch({ t: 'bid', amount: v }); }
  else if (b.dataset.prop) openModal({ k: 'prop', i: +b.dataset.prop });
});
$('actions').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'bidIn') { const v = +e.target.value; if (v) dispatch({ t: 'bid', amount: v }); } });

function renderPlayers() {
  const cur = E.current(S);
  $('players').innerHTML = S.players.map(p => {
    const props = BOARD.map((q, i) => i).filter(i => S.props[i]?.owner === p.id);
    const badges = [p.id === ME && 'You', p.id === S.hostId && 'Host', !p.connected && 'Offline', p.inJail && 'In Jail', p.bankrupt && 'Bankrupt'].filter(Boolean);
    return `<div class="pl ${S.phase === 'play' && cur.id === p.id ? 'cur' : ''} ${p.bankrupt ? 'out' : ''}">
      ${disc(p)}<span class="nm">${esc(p.name)} ${badges.map(b => `<span class="badge">${b}</span>`).join(' ')}</span>
      <span class="cash ${p.cash < 0 ? 'neg' : ''}">${money(p.cash)}</span>
      <span class="meta">Worth ${money(E.netWorth(S, p))}${p.cards ? ` · ${p.cards} free-jail card${p.cards > 1 ? 's' : ''}` : ''}</span>
      ${props.length ? `<div class="props">${props.map(i => `<button class="pchip ${S.props[i].mort ? 'm' : ''}" style="--pc:${sqColor(i)};--pi:${sqInk(i)}" data-prop="${i}" title="${BOARD[i].name}">${BOARD[i].name}${S.props[i].houses ? ' ' + (S.props[i].houses === 5 ? 'H' : '•'.repeat(S.props[i].houses)) : ''}</button>`).join('')}</div>` : ''}
    </div>`;
  }).join('');
}
$('players').addEventListener('click', e => { const b = e.target.closest('[data-prop]'); if (b) openModal({ k: 'prop', i: +b.dataset.prop }); });

function tradeSummary(side) {
  const parts = side.props.map(i => BOARD[i].name);
  if (side.cash) parts.push(money(side.cash));
  if (side.cards) parts.push(`${side.cards} free-jail card${side.cards > 1 ? 's' : ''}`);
  return parts.length ? parts.map(esc).join(', ') : 'nothing';
}
function renderTradeNote() {
  const t = S.trade, el = $('tradeNote');
  if (!t || S.phase !== 'play') return (el.innerHTML = '');
  const body = `<b>${esc(pname(t.from))}</b> gives ${tradeSummary(t.give)}<br><b>${esc(pname(t.to))}</b> gives ${tradeSummary(t.get)}`;
  let btns = '';
  if (t.to === ME) btns = `<div class="mbtns"><button class="btn green" data-ta="yes">Accept</button><button class="btn" data-ta="no">Decline</button></div>`;
  else if (t.from === ME) btns = `<div class="mbtns"><button class="btn" data-ta="no">Cancel offer</button></div>`;
  el.innerHTML = `<div class="trade-note"><b>Trade offer</b><div>${body}</div>${btns}</div>`;
  if (t.to === ME && modal?.k !== 'trade') toast(`${pname(t.from)} sent you a trade offer.`);
}
$('tradeNote').addEventListener('click', e => { const b = e.target.closest('[data-ta]'); if (b) dispatch({ t: 'tradeAnswer', yes: b.dataset.ta === 'yes' }); });
$('tradeBtn').addEventListener('click', () => openModal({ k: 'trade' }));
$('gCopy').addEventListener('click', copyLink);
$('hostTools').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if ('close' in b.dataset) leaveRoom();
  else if (b.dataset.remove && confirm('Remove this offline player? Their properties go back to the bank.')) dispatch({ t: 'remove', id: b.dataset.remove });
  else if ('giveup' in b.dataset && confirm('Give up? You will be out of the game.')) dispatch({ t: 'bankrupt', force: true });
});

// ---------------- modals ----------------
function openModal(m) { modal = m; $('modal').hidden = false; renderModal(); }
function closeModal() { modal = null; $('modal').hidden = true; }
$('modalX').addEventListener('click', closeModal);
$('modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal) closeModal(); });

function renderModal() {
  if (!modal || !S) return;
  const body = $('modalBody');
  if (modal.k === 'prop') body.innerHTML = propHtml(modal.i);
  else if (modal.k === 'trade') body.innerHTML = tradeHtml();
  else if (modal.k === 'over') body.innerHTML = overHtml();
}

function propHtml(i) {
  const q = BOARD[i], pr = S.props[i], owner = pr && S.players.find(p => p.id === pr.owner);
  const sub = q.group ? GROUPS[q.group].name : q.type === 'rail' ? 'Ride' : 'Power source';
  let rows = '';
  if (q.group) {
    const full = owner && E.ownsGroup(S, owner.id, q.group);
    const h = pr?.houses || 0;
    const lab = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];
    rows = `<tr class="${pr && !h && !full ? 'on' : ''}"><td>Rent</td><td>$${q.rent[0]}</td></tr><tr class="${pr && !h && full ? 'on' : ''}"><td>Whole group owned</td><td>$${q.rent[0] * 2}</td></tr>`
      + q.rent.slice(1).map((r, k) => `<tr class="${h === k + 1 ? 'on' : ''}"><td>${lab[k + 1]}</td><td>$${r}</td></tr>`).join('')
      + `<tr><td>House cost</td><td>$${GROUPS[q.group].house} each</td></tr>`;
  } else if (q.type === 'rail') rows = [1, 2, 3, 4].map(n => `<tr><td>Owner has ${n} ride${n > 1 ? 's' : ''}</td><td>$${25 * 2 ** (n - 1)}</td></tr>`).join('');
  else rows = `<tr><td>Owner has 1 power source</td><td>4 × dice</td></tr><tr><td>Owner has both</td><td>10 × dice</td></tr>`;
  rows += `<tr><td>Mortgage value</td><td>$${q.price / 2}</td></tr>`;
  let btns = '';
  if (owner && owner.id === ME && S.phase === 'play' && !owner.bankrupt) {
    const b = [];
    if (q.group) {
      b.push(`<button class="btn green" data-m="build" ${pr.houses >= 5 ? 'disabled' : ''}>${pr.houses >= 4 ? 'Build hotel' : 'Build house'} ($${GROUPS[q.group].house})</button>`);
      if (pr.houses) b.push(`<button class="btn" data-m="sell">Sell ${pr.houses === 5 ? 'hotel' : 'house'} (+$${GROUPS[q.group].house / 2})</button>`);
    }
    b.push(pr.mort ? `<button class="btn gold" data-m="unmortgage">Unmortgage ($${Math.ceil(q.price / 2 * 1.1)})</button>` : `<button class="btn" data-m="mortgage">Mortgage (+$${q.price / 2})</button>`);
    btns = `<div class="mbtns">${b.join('')}</div>`;
  }
  return `<div class="phead" style="--pc:${sqColor(i)};--pi:${sqInk(i)}"><p>${esc(sub)}</p><h2>${esc(q.name)}</h2><p>Price $${q.price}</p></div>
    <p><b>Owner:</b> ${owner ? esc(owner.name) + (pr.mort ? ' (mortgaged)' : '') : 'Bank (for sale)'}</p>
    <table class="rent">${rows}</table>${btns}`;
}

function tradeHtml() {
  const m = me();
  if (!m) return '<p>You are watching.</p>';
  const others = S.players.filter(p => p !== m && !p.bankrupt);
  if (!others.length) return '<p>Nobody to trade with.</p>';
  const to = others.find(p => p.id === modal.to) || others[0]; modal.to = to.id;
  const list = (p, side) => {
    const ids = BOARD.map((q, i) => i).filter(i => S.props[i]?.owner === p.id);
    const items = ids.map(i => {
      const g = BOARD[i].group, locked = g && GROUP_SQUARES[g].some(j => S.props[j]?.houses);
      return `<label class="chk"><input type="checkbox" data-side="${side}" value="${i}" ${locked ? 'disabled' : ''}><i style="--pc:${sqColor(i)}"></i>${esc(BOARD[i].name)}${S.props[i].mort ? ' (M)' : ''}${locked ? ' (has houses)' : ''}</label>`;
    }).join('') || '<p class="hint">No properties.</p>';
    return `${items}<label class="chk" style="margin-top:6px">Cash</label><input type="number" min="0" max="${Math.max(0, p.cash)}" value="0" data-cash="${side}" inputmode="numeric">
      ${p.cards ? `<label class="chk"><input type="checkbox" data-cards="${side}"> Free-jail card</label>` : ''}`;
  };
  return `<h2>Propose a trade</h2>
    <label for="tradeTo" style="margin-top:12px">Trade with</label>
    <select id="tradeTo">${others.map(p => `<option value="${esc(p.id)}" ${p === to ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    <div class="tgrid"><div class="tcol"><h3>You give</h3>${list(m, 'give')}</div><div class="tcol"><h3>${esc(to.name)} gives</h3>${list(to, 'get')}</div></div>
    <button class="btn big primary" id="sendTrade">Send offer</button>`;
}

function overHtml() {
  const r = S.ranking || [];
  const top = S.players.find(p => p.id === r[0]?.id);
  return `<h2>${top ? esc(top.name) + ' wins!' : 'Game over'}</h2><p class="hint">${esc(S.log.at(-1))}</p>
    <ol class="rank">${r.map(x => { const p = S.players.find(q => q.id === x.id); return `<li>${disc(p, 'sm')}${esc(p.name)}<span class="w">${p.bankrupt ? 'Bankrupt' : money(x.worth)}</span></li>`; }).join('')}</ol>
    <div class="mbtns">${isHost ? '<button class="btn primary" data-again>Play again with this room</button>' : '<p class="hint">The host can start a new game for this room.</p>'}<button class="btn" data-home>Leave</button></div>`;
}

$('modalBody').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.m) dispatch({ t: b.dataset.m, sq: modal.i });
  else if ('again' in b.dataset) { closeModal(); dispatch({ t: 'again' }); }
  else if ('home' in b.dataset) { closeModal(); leaveRoom(); }
  else if (b.id === 'sendTrade') {
    const side = s => ({
      props: [...document.querySelectorAll(`input[data-side="${s}"]:checked`)].map(x => +x.value),
      cash: +(document.querySelector(`input[data-cash="${s}"]`)?.value || 0),
      cards: document.querySelector(`input[data-cards="${s}"]`)?.checked ? 1 : 0,
    });
    dispatch({ t: 'trade', to: modal.to, give: side('give'), get: side('get') });
    closeModal();
  }
});
$('modalBody').addEventListener('change', e => { if (e.target.id === 'tradeTo') { modal.to = e.target.value; renderModal(); } });

window.addEventListener('beforeunload', e => { if (isHost && S && S.phase !== 'lobby') { e.preventDefault(); e.returnValue = ''; } });

// ---------------- boot ----------------
if (typeof Peer === 'undefined' && !LOCAL) $('homeErr').textContent = 'Could not load the connection library. Check your internet and reload.';
setupHome();
show('home');
}

// Game rules. The host runs these; clients only render the resulting state.
import { BOARD, GROUP_SQUARES, CHANCE, CHEST, COLORS, TOKENS, GROUPS } from './data.js';

export const SALARY = 200, GO_TAX = 25, JAIL_FINE = 50, MAX_PLAYERS = 4, JAIL = 10;

const rnd = n => Math.floor(Math.random() * n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const fail = m => { throw new Error(m); };

export function newRoom(hostId) {
  return {
    phase: 'lobby', hostId, players: [], props: {},
    settings: { rounds: 50, auctions: true, jailTurns: 2, startCash: 1500 },
    log: [], v: 0, pot: 0, round: 1, turn: 0, step: 'roll', dice: [1, 1],
    doubles: 0, extra: false, pending: null, auction: null, trade: null, card: null, cardN: 0,
  };
}

const log = (s, msg) => { s.log.push(msg); if (s.log.length > 80) s.log.shift(); };
export const player = (s, id) => s.players.find(p => p.id === id);
export const current = s => s.players[s.turn];
const alive = s => s.players.filter(p => !p.bankrupt);

// ---------- lobby ----------
export function join(s, id, name) {
  name = String(name || '').trim().slice(0, 16) || 'Player';
  const existing = player(s, id) || (s.phase !== 'lobby' && s.players.find(p => !p.connected && p.name.toLowerCase() === name.toLowerCase()));
  if (existing) { if (!existing.connected) log(s, `${existing.name} reconnected.`); existing.connected = true; return existing; }
  if (s.phase !== 'lobby') return null; // spectator
  if (s.players.length >= MAX_PLAYERS) fail('This room is full (4 players).');
  const color = Object.keys(COLORS).find(c => !s.players.some(p => p.color === c));
  const token = TOKENS.find(t => !s.players.some(p => p.token === t));
  const p = { id, name, color, token, cash: 0, pos: 0, inJail: false, jailTries: 0, cards: 0, bankrupt: false, connected: true, debtTo: null };
  s.players.push(p);
  log(s, `${name} joined the room.`);
  return p;
}

export function setConnected(s, id, on) {
  const p = player(s, id);
  if (!p || p.connected === on) return false;
  p.connected = on;
  if (s.phase === 'lobby' && !on && id !== s.hostId) { s.players = s.players.filter(x => x !== p); log(s, `${p.name} left.`); }
  else log(s, `${p.name} ${on ? 'reconnected' : 'disconnected'}.`);
  return true;
}

// ---------- helpers ----------
export const ownerOf = (s, i) => s.props[i]?.owner ?? null;
export const ownsGroup = (s, id, g) => GROUP_SQUARES[g].every(i => ownerOf(s, i) === id);
const groupHasBuildings = (s, g) => GROUP_SQUARES[g].some(i => (s.props[i]?.houses || 0) > 0);
const countOwned = (s, id, type) => BOARD.reduce((n, sq, i) => n + (sq.type === type && ownerOf(s, i) === id ? 1 : 0), 0);

export function rentFor(s, i, diceTotal, mult = 1) {
  const sq = BOARD[i], pr = s.props[i];
  if (!pr || pr.mort) return 0;
  if (sq.type === 'prop') {
    if (pr.houses > 0) return sq.rent[pr.houses];
    return sq.rent[0] * (ownsGroup(s, pr.owner, sq.group) ? 2 : 1);
  }
  if (sq.type === 'rail') return 25 * 2 ** (countOwned(s, pr.owner, 'rail') - 1) * mult;
  if (sq.type === 'util') return diceTotal * (mult > 1 || countOwned(s, pr.owner, 'util') === 2 ? 10 : 4);
  return 0;
}

export function netWorth(s, p) {
  let w = p.cash;
  for (const [i, pr] of Object.entries(s.props)) {
    if (pr.owner !== p.id) continue;
    const sq = BOARD[i];
    w += pr.mort ? sq.price / 2 : sq.price;
    if (sq.group) w += pr.houses * GROUPS[sq.group].house;
  }
  return w;
}

function pay(s, p, to, amt, why) {
  p.cash -= amt;
  if (to) to.cash += amt;
  if (p.cash < 0) p.debtTo = to ? to.id : null;
  log(s, `${p.name} paid $${amt}${to ? ' to ' + to.name : ''}${why ? ' (' + why + ')' : ''}.`);
}
const gain = (s, p, amt, why) => { p.cash += amt; log(s, `${p.name} got $${amt}${why ? ' (' + why + ')' : ''}.`); };
const clearDebt = p => { if (p.cash >= 0) p.debtTo = null; };

function passGo(s, p) {
  p.cash += SALARY;
  s.pot += GO_TAX;
  log(s, `${p.name} passed GO: +$${SALARY} salary. The bank added $${GO_TAX} to the Parking pot.`);
}

function goJail(s, p) {
  p.pos = JAIL; p.inJail = true; p.jailTries = 0; s.extra = false;
  log(s, `${p.name} went to Jail.`);
}

function moveBy(s, p, n) {
  const to = (p.pos + n) % 40;
  if (p.pos + n >= 40) passGo(s, p);
  p.pos = to;
  land(s, p, n);
}
function moveTo(s, p, to, mult = 1) {
  if (to < p.pos || to === 0) passGo(s, p);
  p.pos = to;
  land(s, p, s.dice[0] + s.dice[1], mult);
}

function land(s, p, diceTotal, mult = 1) {
  const sq = BOARD[p.pos];
  log(s, `${p.name} landed on ${sq.name}.`);
  if (sq.price) {
    const pr = s.props[p.pos];
    if (!pr) { s.pending = p.pos; s.step = 'buy'; return; }
    if (pr.owner === p.id || pr.mort) return;
    const owner = player(s, pr.owner);
    pay(s, p, owner, rentFor(s, p.pos, diceTotal, mult), 'rent for ' + sq.name);
    return;
  }
  switch (sq.type) {
    case 'tax': pay(s, p, null, sq.amount, sq.name); break;
    case 'gotojail': goJail(s, p); break;
    case 'parking':
      if (s.pot > 0) { gain(s, p, s.pot, 'Parking pot'); s.pot = 0; }
      else log(s, 'The Parking pot is empty.');
      break;
    case 'chance': case 'chest': drawCard(s, p, sq.type); break;
  }
}

function drawCard(s, p, deck) {
  const d = s.decks[deck];
  const idx = d.shift(); d.push(idx);
  const c = (deck === 'chance' ? CHANCE : CHEST)[idx];
  s.card = { deck, text: c.text, who: p.id }; s.cardN++;
  log(s, `${p.name} drew: "${c.text}"`);
  switch (c.k) {
    case 'adv': moveTo(s, p, c.to); break;
    case 'near': {
      let i = p.pos; do { i = (i + 1) % 40; } while (BOARD[i].type !== c.kind);
      moveTo(s, p, i, 2);
      break;
    }
    case 'back': p.pos = (p.pos + 37) % 40; land(s, p, s.dice[0] + s.dice[1]); break;
    case 'jail': goJail(s, p); break;
    case 'gain': gain(s, p, c.n); break;
    case 'pay': pay(s, p, null, c.n); break;
    case 'free': p.cards++; break;
    case 'repairs': {
      let cost = 0;
      for (const pr of Object.values(s.props)) if (pr.owner === p.id) cost += pr.houses === 5 ? c.ht : pr.houses * c.h;
      if (cost) pay(s, p, null, cost, 'repairs'); else log(s, 'No buildings to repair.');
      break;
    }
    case 'payEach': for (const o of alive(s)) if (o !== p) pay(s, p, o, c.n); break;
    case 'getEach': for (const o of alive(s)) if (o !== p) pay(s, o, p, c.n, 'birthday'); break;
  }
}

function settle(s) {
  // after a move resolves: decide whether the player rolls again
  if (s.step === 'buy' || s.auction) return;
  const p = current(s);
  s.step = (!p.bankrupt && !p.inJail && s.extra) ? 'roll' : 'done';
}

function nextTurn(s) {
  s.doubles = 0; s.extra = false; s.pending = null; s.card = null;
  const n = s.players.length;
  let i = s.turn;
  do {
    i = (i + 1) % n;
    if (i === 0) s.round++;
  } while (s.players[i].bankrupt);
  s.turn = i;
  if (s.round > s.settings.rounds) return endGame(s, `Round limit of ${s.settings.rounds} reached.`);
  s.step = 'roll';
}

function endGame(s, why) {
  s.phase = 'over';
  s.ranking = [...s.players].sort((a, b) => (a.bankrupt - b.bankrupt) || netWorth(s, b) - netWorth(s, a))
    .map(p => ({ id: p.id, worth: p.bankrupt ? 0 : netWorth(s, p) }));
  log(s, `Game over. ${why}`);
}

function bankrupt(s, p) {
  // sell buildings to the bank at half price
  for (const [i, pr] of Object.entries(s.props)) {
    if (pr.owner !== p.id) continue;
    const sq = BOARD[i];
    if (pr.houses) { p.cash += pr.houses * GROUPS[sq.group].house / 2; pr.houses = 0; }
  }
  const creditor = p.debtTo ? player(s, p.debtTo) : null;
  for (const [i, pr] of Object.entries(s.props)) {
    if (pr.owner !== p.id) continue;
    if (creditor && !creditor.bankrupt) pr.owner = creditor.id; else delete s.props[i];
  }
  if (creditor && p.cash < 0) creditor.cash -= Math.min(-p.cash, Math.max(creditor.cash, 0));
  else if (creditor && p.cash > 0) creditor.cash += p.cash;
  if (creditor) creditor.cards += p.cards;
  p.cash = 0; p.cards = 0; p.bankrupt = true; p.debtTo = null; p.inJail = false;
  if (s.trade && (s.trade.from === p.id || s.trade.to === p.id)) s.trade = null;
  if (s.auction) s.auction.active = s.auction.active.filter(x => x !== p.id);
  log(s, `${p.name} is bankrupt${creditor ? '. Their assets go to ' + creditor.name : ''}.`);
  if (alive(s).length <= 1) return endGame(s, `${alive(s)[0]?.name || 'Nobody'} is the last one standing.`);
  if (current(s) === p) { s.auction = null; nextTurn(s); }
  else if (s.auction) checkAuction(s);
}

function checkAuction(s) {
  const a = s.auction;
  const done = a.active.length === 0 || (a.active.length === 1 && a.leader === a.active[0]);
  if (!done) return;
  s.auction = null;
  if (a.leader) {
    const w = player(s, a.leader);
    w.cash -= a.bid;
    s.props[a.sq] = { owner: w.id, houses: 0, mort: false };
    log(s, `${w.name} won ${BOARD[a.sq].name} at auction for $${a.bid}.`);
  } else log(s, `Nobody bid on ${BOARD[a.sq].name}.`);
  settle(s);
}

// ---------- actions ----------
export function apply(s, id, a) {
  const p = player(s, id);
  if (!p) fail('You are watching this game, not playing.');
  const isHost = id === s.hostId;
  const myTurn = s.phase === 'play' && current(s) === p;
  const need = (c, m) => { if (!c) fail(m); };

  if (s.phase === 'lobby') {
    switch (a.t) {
      case 'pick':
        if (a.color && COLORS[a.color]) { need(!s.players.some(o => o !== p && o.color === a.color), 'That color is taken.'); p.color = a.color; }
        if (a.token && TOKENS.includes(a.token)) { need(!s.players.some(o => o !== p && o.token === a.token), 'That token is taken.'); p.token = a.token; }
        return;
      case 'settings': {
        need(isHost, 'Only the host can change settings.');
        const st = s.settings, v = a.settings || {};
        if (v.rounds) st.rounds = Math.max(5, Math.min(200, Math.round(+v.rounds) || 50));
        if ('auctions' in v) st.auctions = !!v.auctions;
        if (v.jailTurns) st.jailTurns = [1, 2, 3].includes(+v.jailTurns) ? +v.jailTurns : 2;
        if (v.startCash) st.startCash = Math.max(500, Math.min(5000, Math.round(+v.startCash) || 1500));
        return;
      }
      case 'kick': {
        need(isHost && a.id !== s.hostId, 'Only the host can remove players.');
        const k = player(s, a.id); if (k) { s.players = s.players.filter(x => x !== k); log(s, `${k.name} was removed.`); }
        return;
      }
      case 'start':
        need(isHost, 'Only the host can start.');
        need(s.players.length >= 2, 'You need at least 2 players.');
        shuffle(s.players);
        for (const q of s.players) Object.assign(q, { cash: s.settings.startCash, pos: 0, inJail: false, jailTries: 0, cards: 0, bankrupt: false, debtTo: null });
        s.decks = { chance: shuffle(CHANCE.map((_, i) => i)), chest: shuffle(CHEST.map((_, i) => i)) };
        Object.assign(s, { phase: 'play', turn: 0, round: 1, step: 'roll', pot: 0, props: {}, doubles: 0, extra: false });
        log(s, `Game started! Turn order: ${s.players.map(q => q.name).join(', ')}.`);
        return;
    }
    fail('The game has not started yet.');
  }
  need(s.phase === 'play', 'The game is over.');
  need(!p.bankrupt, 'You are bankrupt.');

  switch (a.t) {
    case 'roll': {
      need(myTurn && s.step === 'roll' && !s.auction, 'You cannot roll now.');
      need(p.cash >= 0, 'Raise money first: you are in debt.');
      const d = [1 + rnd(6), 1 + rnd(6)], dbl = d[0] === d[1], tot = d[0] + d[1];
      s.dice = d; s.card = null; s.rollN = (s.rollN || 0) + 1;
      log(s, `${p.name} rolled ${d[0]} + ${d[1]}${dbl ? ' (doubles)' : ''}.`);
      if (p.inJail) {
        if (dbl) { p.inJail = false; s.extra = false; log(s, `${p.name} rolled out of Jail.`); moveBy(s, p, tot); }
        else if (++p.jailTries >= s.settings.jailTurns) {
          p.inJail = false; s.extra = false;
          pay(s, p, null, JAIL_FINE, 'jail fine');
          moveBy(s, p, tot);
        } else { log(s, `${p.name} stays in Jail.`); s.step = 'done'; return; }
      } else {
        s.extra = dbl;
        if (dbl && ++s.doubles === 3) { log(s, 'Three doubles in a row!'); goJail(s, p); s.step = 'done'; return; }
        moveBy(s, p, tot);
      }
      settle(s); return;
    }
    case 'payJail':
      need(myTurn && s.step === 'roll' && p.inJail, 'You are not in Jail.');
      need(p.cash >= JAIL_FINE, 'Not enough cash.');
      pay(s, p, null, JAIL_FINE, 'left Jail'); p.inJail = false; p.jailTries = 0; return;
    case 'useCard':
      need(myTurn && s.step === 'roll' && p.inJail && p.cards > 0, 'You cannot use a card now.');
      p.cards--; p.inJail = false; p.jailTries = 0; log(s, `${p.name} used a Get Out of Jail Free card.`); return;
    case 'buy': {
      need(myTurn && s.step === 'buy', 'Nothing to buy.');
      const sq = BOARD[s.pending];
      need(p.cash >= sq.price, 'Not enough cash.');
      p.cash -= sq.price;
      s.props[s.pending] = { owner: p.id, houses: 0, mort: false };
      log(s, `${p.name} bought ${sq.name} for $${sq.price}.`);
      s.pending = null; s.step = 'x'; settle(s); return;
    }
    case 'skip': {
      need(myTurn && s.step === 'buy', 'Nothing to skip.');
      const sq = s.pending; s.pending = null; s.step = 'x';
      if (s.settings.auctions) {
        s.auction = { sq, bid: 0, leader: null, active: alive(s).map(q => q.id) };
        log(s, `${BOARD[sq].name} goes to auction.`);
        return;
      }
      log(s, `${p.name} did not buy ${BOARD[sq].name}.`);
      settle(s); return;
    }
    case 'bid': {
      const au = s.auction;
      need(au && au.active.includes(p.id), 'You are not in this auction.');
      const amt = Math.round(+a.amount);
      need(amt > au.bid, `Bid more than $${au.bid}.`);
      need(amt <= p.cash, 'You do not have that much cash.');
      au.bid = amt; au.leader = p.id;
      log(s, `${p.name} bids $${amt}.`); checkAuction(s); return;
    }
    case 'pass': {
      const au = s.auction;
      need(au && au.active.includes(p.id), 'You are not in this auction.');
      need(au.leader !== p.id, 'You are the highest bidder.');
      au.active = au.active.filter(x => x !== p.id);
      log(s, `${p.name} passes.`);
      checkAuction(s); return;
    }
    case 'end':
      need(myTurn && s.step === 'done' && !s.auction, 'You cannot end your turn yet.');
      need(p.cash >= 0, 'You are in debt: sell or mortgage, or declare bankruptcy.');
      nextTurn(s); return;
    case 'bankrupt':
      need(p.cash < 0 || a.force, 'You are not in debt.');
      bankrupt(s, p); return;
    case 'build': case 'sell': case 'mortgage': case 'unmortgage':
      need(!s.auction, 'Wait for the auction to finish.');
      return manage(s, p, a.t, +a.sq);
    case 'trade': {
      need(!s.trade, 'Another trade is waiting for an answer.');
      const to = player(s, a.to);
      need(to && to !== p && !to.bankrupt, 'Pick a player to trade with.');
      const t = { from: p.id, to: to.id, give: cleanSide(a.give), get: cleanSide(a.get) };
      need(t.give.cash || t.give.props.length || t.give.cards || t.get.cash || t.get.props.length || t.get.cards, 'The trade is empty.');
      checkTrade(s, t);
      s.trade = t;
      log(s, `${p.name} offered a trade to ${to.name}.`); return;
    }
    case 'tradeAnswer': {
      const t = s.trade;
      need(t && (t.to === p.id || (t.from === p.id && !a.yes)), 'No trade for you.');
      s.trade = null;
      if (!a.yes) { log(s, `Trade ${t.from === p.id ? 'cancelled' : 'declined'}.`); return; }
      checkTrade(s, t);
      const A = player(s, t.from), B = player(s, t.to);
      const move = (x, y, side) => {
        x.cash -= side.cash; y.cash += side.cash; x.cards -= side.cards; y.cards += side.cards;
        for (const i of side.props) s.props[i].owner = y.id;
      };
      move(A, B, t.give); move(B, A, t.get); clearDebt(A); clearDebt(B);
      log(s, `${B.name} accepted the trade with ${A.name}.`); return;
    }
    case 'remove': {
      need(isHost, 'Only the host can remove players.');
      const k = player(s, a.id);
      need(k && !k.connected && !k.bankrupt, 'You can only remove a disconnected player.');
      k.debtTo = null; bankrupt(s, k); return;
    }
  }
  fail('Unknown action.');
}

function cleanSide(x = {}) {
  return {
    cash: Math.max(0, Math.round(+x.cash) || 0),
    cards: Math.max(0, Math.round(+x.cards) || 0),
    props: [...new Set((x.props || []).map(Number))].filter(i => BOARD[i]?.price),
  };
}
function checkTrade(s, t) {
  const A = player(s, t.from), B = player(s, t.to);
  for (const [who, side] of [[A, t.give], [B, t.get]]) {
    if (side.cash > Math.max(who.cash, 0)) fail(`${who.name} does not have $${side.cash}.`);
    if (side.cards > who.cards) fail(`${who.name} does not have that many cards.`);
    for (const i of side.props) {
      if (ownerOf(s, i) !== who.id) fail(`${who.name} does not own ${BOARD[i].name}.`);
      if (BOARD[i].group && groupHasBuildings(s, BOARD[i].group)) fail(`Sell the houses in the ${GROUPS[BOARD[i].group].name} group before trading.`);
    }
  }
}

function manage(s, p, t, i) {
  const sq = BOARD[i], pr = s.props[i];
  if (!pr || pr.owner !== p.id) fail('You do not own that.');
  const g = sq.group, cost = g ? GROUPS[g].house : 0, sqs = g ? GROUP_SQUARES[g] : [i];
  const h = j => s.props[j]?.houses || 0;
  if (t === 'build') {
    if (!g) fail('You cannot build here.');
    if (!ownsGroup(s, p.id, g)) fail('Own the whole color group first.');
    if (sqs.some(j => s.props[j].mort)) fail('Unmortgage the group first.');
    if (pr.houses >= 5) fail('Already has a hotel.');
    if (pr.houses > Math.min(...sqs.map(h))) fail('Build evenly across the group.');
    if (p.cash < cost) fail('Not enough cash.');
    p.cash -= cost; pr.houses++;
    log(s, `${p.name} built a ${pr.houses === 5 ? 'hotel' : 'house'} on ${sq.name}.`);
  } else if (t === 'sell') {
    if (!pr.houses) fail('No buildings to sell.');
    if (pr.houses < Math.max(...sqs.map(h))) fail('Sell evenly across the group.');
    pr.houses--; p.cash += cost / 2;
    log(s, `${p.name} sold a building on ${sq.name} for $${cost / 2}.`);
  } else if (t === 'mortgage') {
    if (pr.mort) fail('Already mortgaged.');
    if (g && groupHasBuildings(s, g)) fail('Sell the buildings in this group first.');
    pr.mort = true; p.cash += sq.price / 2;
    log(s, `${p.name} mortgaged ${sq.name} for $${sq.price / 2}.`);
  } else {
    if (!pr.mort) fail('Not mortgaged.');
    const c = Math.ceil(sq.price / 2 * 1.1);
    if (p.cash < c) fail(`You need $${c}.`);
    pr.mort = false; p.cash -= c;
    log(s, `${p.name} unmortgaged ${sq.name} for $${c}.`);
  }
  clearDebt(p);
}

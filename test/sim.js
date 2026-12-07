// Plays random bot games to catch rule-engine crashes and stuck states.
import { newRoom, join, apply, current } from '../js/engine.js';
import { BOARD } from '../js/data.js';

const pick = a => a[Math.floor(Math.random() * a.length)];
let games = 0, turnsTotal = 0, overByRounds = 0, overByBankrupt = 0, rejected = 0;
const N = +process.argv[2] || 300;

for (let g = 0; g < N; g++) {
  const s = newRoom('h');
  const n = 2 + (g % 3);
  for (let i = 0; i < n; i++) join(s, i ? 'p' + i : 'h', 'Bot' + i);
  apply(s, 'h', { t: 'settings', settings: { auctions: g % 2 === 0, rounds: +process.argv[3] || 50 } });
  apply(s, 'h', { t: 'start' });
  let steps = 0;
  while (s.phase === 'play') {
    if (++steps > 20000) throw new Error('stuck: ' + JSON.stringify({ step: s.step, auction: s.auction, turn: s.turn }));
    const try_ = (id, a) => { try { apply(s, id, a); return true; } catch (e) { rejected++; return false; } };
    if (s.auction) {
      const id = pick(s.auction.active);
      const p = s.players.find(x => x.id === id);
      if (p.id !== s.auction.leader && Math.random() < 0.5 && p.cash > s.auction.bid + 10) try_(id, { t: 'bid', amount: s.auction.bid + 10 });
      else if (!try_(id, { t: 'pass' })) try_(id, { t: 'bid', amount: s.auction.bid + 1 });
      continue;
    }
    if (s.trade) { try_(s.trade.to, { t: 'tradeAnswer', yes: Math.random() < 0.5 }); continue; }
    const p = current(s);
    // any indebted player fixes debt first
    const debtor = s.players.find(x => !x.bankrupt && x.cash < 0);
    if (debtor) {
      const mine = Object.entries(s.props).filter(([, pr]) => pr.owner === debtor.id);
      let ok = false;
      for (const [i] of mine) if (try_(debtor.id, { t: 'sell', sq: i })) { ok = true; break; }
      if (!ok) for (const [i] of mine) if (try_(debtor.id, { t: 'mortgage', sq: i })) { ok = true; break; }
      if (!ok) try_(debtor.id, { t: 'bankrupt' });
      continue;
    }
    if (s.step === 'roll') {
      if (p.inJail && Math.random() < 0.3) try_(p.id, { t: p.cards ? 'useCard' : 'payJail' });
      try_(p.id, { t: 'roll' });
    } else if (s.step === 'buy') {
      if (!(Math.random() < 0.7 && try_(p.id, { t: 'buy' }))) try_(p.id, { t: 'skip' });
    } else if (s.step === 'done') {
      const mine = Object.keys(s.props).filter(i => s.props[i].owner === p.id);
      if (mine.length && Math.random() < 0.5) { const i = pick(mine); try_(p.id, { t: pick(['build', 'build', 'unmortgage']), sq: i }); }
      if (Math.random() < 0.05) {
        const o = pick(s.players.filter(x => x !== p && !x.bankrupt));
        const theirs = Object.keys(s.props).filter(i => s.props[i].owner === o.id);
        try_(p.id, { t: 'trade', to: o.id, give: { cash: 50 }, get: { props: theirs.slice(0, 1) } });
        continue;
      }
      try_(p.id, { t: 'end' });
    } else throw new Error('bad step ' + s.step);
    // invariants
    for (const [i, pr] of Object.entries(s.props)) {
      if (!BOARD[i].price) throw new Error('owned non-property');
      if (pr.houses < 0 || pr.houses > 5) throw new Error('houses out of range');
      if (s.players.find(x => x.id === pr.owner)?.bankrupt) throw new Error('bankrupt owner');
    }
  }
  games++; turnsTotal += s.round;
  if (/Round limit/.test(s.log.at(-1))) overByRounds++; else overByBankrupt++;
}
console.log({ games, avgRounds: (turnsTotal / games).toFixed(1), overByRounds, overByBankrupt, rejected });

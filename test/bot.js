/* A player made of rules. It may only read state and call Game.act.*, exactly
   like the interface, and it leans on one strand at a time so each path has to
   stand on its own.  CLI: node test/bot.js [seeds] [strand|all] [pressure] */
'use strict';

/** @returns {{ s: object, marks: object, acts: number }} */
function play(G, launch, strand, limit, opts = {}) {
  const { Game, D, Eco, Fleet, Jobs, World, Paths, Story, Battle, U } = G, A = Game.act;
  const s = opts.state || Game.newGame(launch), ties = {}, marks = { 1: null, 2: null, 3: null, 4: null, storm: null }, tally = {};
  let acts = 0, idle = 0;
  const call = (name, ...a) => { const r = A[name](s, ...a); acts++; tally[name + (r.ok ? '' : '!')] = (tally[name + (r.ok ? '' : '!')] || 0) + 1; return r; };
  const gun = x => Fleet.stats(s, x).guns, hull = x => x.hp / Fleet.stats(s, x).hp, busy = x => x.leg || x.busy > 0;

  function answer() {
    for (let guard = 0; s.pending.length && guard < 400; guard++) {
      const p = s.pending[0];
      if (p.kind === 'over') return;
      if (p.kind === 'act') call('dismiss');
      else if (p.kind === 'charter') call('adopt', p.options.find(c => D.CHARTERS[c].strand === strand) || p.options[0]);
      else if (p.kind === 'ending') call('finish', Story.endings(s).find(e => e.open).def.id);
      else if (p.kind === 'battle') {
        const b = p.battle;
        if (b.over) call('battle', 'leave');
        else {
          const x = Battle.lead(s, b), weak = b.them.hp > gun(x) * 5 && hull(x) < 0.5;
          const f = Battle.hailOdds(s, b);
          call('battle', weak ? (f > 0.4 ? ['hail'] : ['evade', 'run']) : Battle.advise(s, b));
        }
      } else if (p.result) call('choose', 0);
      else {
        // the likeliest option that is open, but an explorer after relics will reach for one
        const v = World.vignetteDef(p.def), hunting = strand === 'explore' && s.story.act === 2;
        const worth = c => World.chances(s, c, p.ctx) - (c.ok.fx?.battle ? 0.5 : 0) + (hunting && c.ok.fx?.give?.RELIC ? 0.7 : 0);
        const can = v.choices.map((c, i) => ({ i, v: World.locked(s, c, p.ctx) ? -9 : worth(c) })), best = can.reduce((a, b) => b.v > a.v ? b : a);
        if (best.v === -9) throw new Error('No choice open in ' + p.def);
        call('choose', best.i);
      }
    }
  }
  const ports = (from, max) => { const d = U.hops(s.systems, [from]); return s.ports.filter(id => Eco.port(s, id) && s.systems[id >> 4].known >= 1 && d[id >> 4] >= 0 && d[id >> 4] <= max && s.systems[id >> 4].fray < 70).map(id => ({ id, d: d[id >> 4] })).sort((a, b) => a.d - b.d); };
  const time = (x, to) => { const p = Fleet.plan(s, x, to); return p ? p : { ticks: 9999, cost: 9999, risk: 1 }; };
  const goes = (x, to) => x.at === to ? false : call('go', x.id, to).ok;
  const mine = x => s.flags['bot' + x.id];

  function upkeep(x) {
    if (x.at < 0 || !Eco.port(s, x.at)) return;
    if (x.data > 0) call('sellData', x.id);
    if (strand === 'explore' && s.story.act < 3) for (const g of Object.keys(x.cargo)) if (!Jobs.active(s).some(j => j.good === g)) call('sell', x.id, g, x.cargo[g]); // samples
    if (hull(x) < 0.75 && s.credits > Fleet.repairCost(s, x) + 60) call('repair', x.id);
  }
  function grow() {
    for (const id of (strand === 'explore' ? ['array', 'charts', 'breadth', 'deepear', 'weft'].filter(n => D.NODES[n]) : []).concat(Object.keys(D.NODES).filter(n => D.NODES[n].strand === strand), Object.keys(D.NODES)).filter((n, i, a) => a.indexOf(n) === i)) {
      if (s.story.act === 4 && !Story.raised(s)) break; // the Lattice wants it more
      if (Paths.canLearn(s, id).ok) { call('learn', id); break; }
    }
    const spare = s.credits - 700, want = strand === 'combat' ? ['lancer', 'corvette'] : strand === 'explore' ? ['surveyor', 'pathfinder'] : ['superhauler', 'freighter', 'courier'];
    if (s.ships.length < (strand === 'trade' ? 7 : 4)) for (const h of want) {
      if (Paths.rank(s, D.HULLS[h].rank[0]) < D.HULLS[h].rank[1] || spare < Fleet.price(s, h)) continue;
      const yard = s.ships.map(x => x.at).find(at => at >= 0 && Fleet.hasYard(s, at)) ?? s.ports.find(id => Fleet.hasYard(s, id));
      if (yard !== undefined && call('buyShip', yard, h).ok) break;
    }
    for (const x of s.ships) if (!busy(x) && x.at >= 0 && Fleet.hasYard(s, x.at) && x.mods.length < D.HULLS[x.hull].slots) {
      const m = (strand === 'combat' ? ['lance', 'lattice', 'medbay', 'flak'] : strand === 'explore' ? ['array', 'torch', 'lattice'] : ['racks', 'torch', 'lattice']).find(k => !x.mods.includes(k) && s.credits > D.MODULES[k].cost + 500);
      if (m) call('fit', x.id, m);
    }
  }

  /** Carry something somewhere for money. */
  function trade(x) {
    // finish what is aboard first
    for (const g of Object.keys(x.cargo)) {
      const n = x.cargo[g];
      const j = Jobs.active(s).find(o => o.good === g && (o.kind === 'haul' || o.kind === 'relief'));
      if (j) { if (goes(x, j.target)) return true; continue; }
      if (g === 'RELIC' && s.story.act >= 3) continue;
      if (Eco.port(s, x.at) && !Eco.bought(x, g, x.at) && mine(x) !== undefined && mine(x) === x.at) { call('sell', x.id, g, n); continue; }
      if (Eco.port(s, x.at) && (!x.src[g] || mine(x) === undefined)) call('sell', x.id, g, n);
    }
    const pax = x.pax[0]; if (pax && goes(x, pax.to)) return true;
    const near = ports(x.sys, 7);
    if (!near.length) return false;
    const room = Fleet.free(s, x), held = Fleet.used(x) > 0 && mine(x) !== undefined && mine(x) !== x.at;
    if (held && goes(x, mine(x))) return true;
    // contracts: only with a source in reach and enough hold
    if (Jobs.active(s).length < Jobs.slots(s)) {
      const free = s.ships.filter(o => !busy(o)).length;
      const pick = Jobs.offers(s).filter(j => (j.kind === 'haul' || j.kind === 'relief') && j.need <= Fleet.stats(s, x).cargo && near.some(p => p.id === j.target))
        .map(j => { const src = near.filter(p => p.id !== j.target && D.PORTS[Eco.port(s, p.id).kind].makes[j.good] && Eco.port(s, p.id).stock[j.good] >= j.need)[0]; if (!src) return null; const t = time(x, src.id).ticks + 60 + Math.abs(src.d) * 24, cost = Eco.quote(s, src.id, j.good, j.need, 'buy'); return { j, t, src, v: (Jobs.worth(s, j) - cost) / t, cost }; })
        .filter(o => o && o.cost < s.credits * 0.8 && o.v > 0.4 && Jobs.allowance(s, o.j, false) > 1.15 * o.t).sort((a, b) => b.v - a.v)[0];
      if (pick && free && !s.flags['job' + x.id] && call('acceptJob', pick.j.id, false).ok) s.flags['job' + x.id] = pick.j.id;
      const ride = Jobs.offers(s).find(j => j.kind === 'passage' && j.from === x.at && x.pax.length < Fleet.stats(s, x).berths);
      if (ride) { call('acceptJob', ride.id, false); if (goes(x, ride.target)) return true; }
    }
    const taken = new Set(s.ships.filter(o => o !== x).map(o => s.flags['job' + o.id]));
    const own = Jobs.active(s).find(j => j.id === s.flags['job' + x.id]);
    const job = own || Jobs.active(s).find(j => (j.kind === 'haul' || j.kind === 'relief') && !taken.has(j.id) && j.need - j.done <= Fleet.stats(s, x).cargo);
    if (job) {
      s.flags['job' + x.id] = job.id;
      const src = near.filter(p => p.id !== job.target && Eco.port(s, p.id).stock[job.good] >= job.need - job.done + 1)[0];
      if (src) {
        if (x.at === src.id) { for (const g of Object.keys(x.cargo)) if (g !== job.good) call('sell', x.id, g, x.cargo[g]); const r = call('buy', x.id, job.good, Math.min(room, job.need - job.done)); if (r.ok && goes(x, job.target)) { s.flags['bot' + x.id] = job.target; return true; } }
        else if (goes(x, src.id)) return true;
      }
    }
    delete s.flags['job' + x.id];
    if (s.story.act === 3 && strand === 'trade' && Eco.port(s, x.at) && s.stats.works < 8) for (const w of D.WORK_IDS) if (!Eco.port(s, x.at).works.includes(w)) { const c = Eco.workCost(s, w); if (s.credits > c.credits * 1.5 && (x.cargo.ALLOY || 0) >= c.alloy) { call('build', x.id, w); break; } }
    // the best round trip in reach
    let best = null;
    const starts = near.slice(0, 9), ends = near.slice(0, 16);
    for (const a of starts) { const ta = x.at === a.id ? { ticks: 0, cost: 0 } : time(x, a.id); for (const b of ends) {
      if (a.id === b.id) continue;
      const t = Eco.bestTrade(s, a.id, b.id, room, { purse: s.credits });
      if (!t) continue;
      const leg = Math.abs(a.d - b.d) * 24 + 26, v = (t.profit - ta.cost) / (ta.ticks + leg) * (Eco.port(s, b.id).trades ? 1 : 1.25);
      if (!best || v > best.v) best = { a: a.id, b: b.id, t, v };
    } }
    if (!best) return false;
    if (x.at !== best.a) return goes(x, best.a);
    if (strand !== 'explore' && s.ships.length > 1 && s.ships.filter(o => o.order && o.order.kind === 'loop').length < Math.min(2, s.ships.length - 1) && !Object.keys(x.cargo).length) {
      const back = Eco.bestTrade(s, best.b, best.a, room);
      if (call('order', x.id, { kind: 'loop', stops: [{ body: best.a, buy: best.t.good }, { body: best.b, buy: back ? back.good : null }], i: 0, trips: 0, profit: 0 }).ok) return true;
    }
    call('buy', x.id, best.t.good, best.t.n);
    s.flags['bot' + x.id] = best.b;
    return goes(x, best.b);
  }
  /** Read, land, look. */
  function explore(x) {
    if (x.at >= 0) {
      const b = Eco.body(s, x.at);
      if (!b.scan) return call('survey', x.id, x.at).ok;
      const i = b.sites.findIndex(o => !o.done && o.kind !== 'nest');
      if (i >= 0 && hull(x) > 0.4) return call('land', x.id, x.at, i).ok;
      if (b.life && !s.pets.some(p => p.seed === b.life.seed)) call('befriend', x.id);
    }
    if (Jobs.active(s).length < Jobs.slots(s)) { const j = Jobs.offers(s).find(o => o.kind === 'survey' || o.kind === 'recover'); if (j) call('acceptJob', j.id, false); }
    const here = s.systems[x.sys];
    const next = here.bodies.find(b => !b.scan) || here.bodies.find(b => b.sites.some(o => !o.done && o.kind !== 'nest'));
    if (next && next.id !== x.at) return goes(x, next.id);
    const taken = new Set(s.ships.filter(o => o !== x && o.dest >= 0).map(o => o.dest >> 4)), d = U.hops(s.systems, [x.sys]);
    if (x.data > 250 || hull(x) < 0.45) { const p = ports(x.sys, 12).find(o => o.id !== x.at); if (p && x.data) return goes(x, p.id); }
    const jobs = Jobs.active(s).map(j => Jobs.where(j));
    let best = null;
    for (const y of s.systems) {
      if (y.known < 1 || d[y.id] < 1 || taken.has(y.id) || y.fray >= 40 || !y.bodies.some(b => !b.scan || b.sites.some(o => !o.done && o.kind !== 'nest'))) continue;
      const v = d[y.id] - (y.wonder ? 5 : 0) - (jobs.includes(y.id) ? 4 : 0) - (s.systems.some(o => o.sector === y.sector && o.known >= 2) ? 0 : 2) + y.danger * 3;
      if (!best || v < best.v) best = { v, y };
    }
    return best ? goes(x, (best.y.bodies.find(b => !b.scan) || best.y.bodies[0]).id) : false;
  }
  /** When the Fray is a few lanes out, put a Bastion at home. Any strand would. */
  function fortify(x) {
    const home = s.systems[s.home], b = home.bodies.find(o => Eco.port(s, o.id)), c = Eco.workCost(s, 'bastion');
    if (!b || !s.fray.next || World.warded(s, s.home) || s.credits < c.credits + 200 || Fleet.stats(s, x).cargo < c.alloy) return false;
    const d = U.hops(s.systems, s.systems.filter(y => y.fray >= 30).map(y => y.id));
    if (d[s.home] < 0 || d[s.home] > 4 || s.ships.some(o => o !== x && s.flags['fort' + o.id])) return false;
    s.flags['fort' + x.id] = 1;
    if ((x.cargo.ALLOY || 0) >= c.alloy) { if (x.at !== b.id) return goes(x, b.id); const r = call('build', x.id, 'bastion'); delete s.flags['fort' + x.id]; return r.ok; }
    const src = ports(x.sys, 12).find(p => Eco.port(s, p.id).stock.ALLOY > c.alloy + 2);
    if (!src) { delete s.flags['fort' + x.id]; return false; }
    if (x.at !== src.id) return goes(x, src.id);
    for (const g of Object.keys(x.cargo)) call('sell', x.id, g, x.cargo[g]);
    return call('buy', x.id, 'ALLOY', c.alloy).ok && goes(x, b.id);
  }
  /** Find trouble. Bring a repair bill. */
  function fight(x) {
    if (hull(x) < 0.6) { if (Eco.port(s, x.at) && s.credits < Fleet.repairCost(s, x) + 60) return trade(x); const p = ports(x.sys, 9)[0]; if (p && p.id !== x.at) return goes(x, p.id); if (hull(x) < 0.45) return trade(x); }
    const can = f => D.FOES[f].hp * D.FOES[f].guns < Fleet.stats(s, x).hp * gun(x) * 1.5;
    const foe = s.crafts.find(c => c.kind === 'pirate' && c.sys === x.sys && !c.leg && c.foe && can(c.foe));
    if (foe) return call('engage', x.id, foe.id).ok;
    if (Jobs.active(s).length < Jobs.slots(s)) { const j = Jobs.offers(s).find(o => (o.kind === 'bounty' && can((s.crafts.find(c => c.id === o.craft) || { foe: 'selvage' }).foe)) || (o.kind === 'purge' && gun(x) >= 14)); if (j) call('acceptJob', j.id, false); }
    const d = U.hops(s.systems, [x.sys]);
    let best = null;
    const see = (sys, body, w) => { if (d[sys] < 0 || s.systems[sys].known < 1) return; const v = d[sys] - w; if (!best || v < best.v) best = { v, sys, body }; };
    for (const j of Jobs.active(s)) if (j.kind === 'bounty') see(j.target, -1, 5);
    for (const y of s.systems) if (y.fray >= 30 && gun(x) >= 13) { const b = y.bodies.find(o => o.sites.some(q => q.kind === 'nest' && !q.done)); if (b && (y.fray <= 70 || can('weaver'))) see(y.id, b.id, y.id === s.home ? 40 : 3); }
    for (const c of s.crafts) if (c.kind === 'pirate' && !c.leg && c.foe && can(c.foe)) see(c.sys, -1, 0);
    if (!best) { const y = s.systems.filter(o => o.known >= 1 && d[o.id] > 0 && d[o.id] < 7 && o.bodies.length).sort((a, b) => b.danger / d[b.id] - a.danger / d[a.id])[0]; if (y) see(y.id, -1, 0); }
    if (!best) return trade(x);
    const y = s.systems[best.sys];
    if (best.sys === x.sys && best.body >= 0) {
      const b = Eco.body(s, best.body), i = b.sites.findIndex(o => o.kind === 'nest' && !o.done);
      return b.scan ? call('land', x.id, b.id, i).ok : call('survey', x.id, b.id).ok;
    }
    if (best.sys === x.sys) return trade(x);
    return y.bodies.length ? goes(x, (best.body >= 0 ? Eco.body(s, best.body) : y.bodies.find(b => Eco.port(s, b.id)) || y.bodies[0]).id) : false;
  }
  /** Act 4: three pieces, then the storm. */
  function bridge(x, i) {
    const st = s.story, at = s.systems[st.lattice], here = at.bodies[0].id;
    if (s.insight > 0 && !st.storm && st.pieces.explore < 100) call('contribute', x.id, 'insight');
    for (const g of ['ALLOY', 'TECH', 'RELIC', 'CLOTH']) if (x.sys === st.lattice && !x.leg && x.cargo[g] && (st.storm || !Story.raised(s))) call('contribute', x.id, g);
    if (Story.raised(s) && !st.storm) {
      if (s.ships.filter(o => gun(o) >= 12).every(o => o.sys === st.lattice && !o.leg) || s.t - (s.flags.raised || 0) > 900) { if (s.ships.every(o => hull(o) > 0.6 || o.hp > 60) || s.t - s.flags.raised > 900) return call('raise').ok; }
      if (hull(x) < 0.7 && s.credits > 300) { const p = ports(x.sys, 12)[0]; if (p && p.id !== x.at) return goes(x, p.id); }
      return x.sys === st.lattice ? false : goes(x, here);
    }
    if (st.storm && s.insight > 0 && st.storm.hold < 86) call('contribute', x.id, 'insight');
    if (st.storm && gun(x) >= 12) return x.sys === st.lattice ? false : goes(x, here);
    if (strand === 'explore' && x.hull !== 'corvette') return explore(x);
    if (strand === 'combat' && !st.storm) return fight(x);
    // carry parts
    if (['ALLOY', 'TECH', 'CLOTH', 'RELIC'].some(g => (x.cargo[g] || 0) >= Fleet.stats(s, x).cargo * 0.4)) return goes(x, here);
    const need = st.pieces.trade < 100 ? 'ALLOY' : st.pieces.combat < 100 ? 'CLOTH' : 'ALLOY', d = ports(st.lattice, 14).filter(p => Eco.port(s, p.id).stock[need] > 12);
    const src = d[0]; if (!src || s.credits < 250) return trade(x);
    if (x.at !== src.id) return goes(x, src.id);
    for (const g of Object.keys(x.cargo)) if (g !== need) call('sell', x.id, g, x.cargo[g]);
    call('buy', x.id, need, Math.min(Fleet.free(s, x), Eco.maxBuy(s, x, need)));
    return goes(x, here);
  }
  /** The tutorial, step by step, as Ode asks. */
  function wake() {
    const st = Story.step(s), x = s.ships[0];
    if (!st || (busy(x) && st.id !== 'done')) return;
    const at = st.at ? st.at(s) : -1;
    if (st.id === 'wake') call('look');
    else if (st.id === 'buy') call('buy', x.id, 'ORE', Eco.maxBuy(s, x, 'ORE'));
    else if (st.id === 'sell') call('sell', x.id, 'ORE', x.cargo.ORE);
    else if (st.id === 'job') call('acceptJob', Jobs.offers(s)[0].id, false);
    else if (st.id === 'deliver') { const j = Jobs.active(s)[0], farm = s.systems[s.home].bodies.find(b => b.port && b.port.kind === 'farm').id; if (!j) return; if ((x.cargo.FOOD || 0) >= j.need) goes(x, j.target); else if (x.at !== farm) goes(x, farm); else call('buy', x.id, 'FOOD', j.need); }
    else if (st.id === 'survey') call('survey', x.id, at);
    else if (st.id === 'land') call('land', x.id, at, Eco.body(s, at).sites.findIndex(o => !o.done));
    else if (st.id === 'loop') { const h = s.systems[s.home].bodies, a = h.find(b => b.port && b.port.kind === 'mine').id, b = h.find(o => o.port && o.port.kind === 'capital').id; call('order', x.id, { kind: 'loop', stops: [{ body: a, buy: 'ORE' }, { body: b, buy: null }], i: 0, trips: 0, profit: 0 }); }
    else if (st.id === 'done') { call('skip'); }
    else if (at >= 0) goes(x, at);
  }

  /** Nobody is ever truly stuck: a favour from the Guild, or a free reading. */
  function scrape(x) {
    if (s.credits < 120 && call('borrow').ok) return true;
    if (s.credits > 400) return false;
    for (const g of Object.keys(x.cargo)) if (Eco.port(s, x.at)) call('sell', x.id, g, x.cargo[g]);
    return explore(x);
  }
  /** Trade, act 3: put up eight Works. */
  function build(x) {
    const at = x.at, p = Eco.port(s, at);
    if (s.stats.works >= 8 || s.credits < 5000) return false;
    const w = D.WORK_IDS.slice().sort((a, b) => D.WORKS[a].alloy - D.WORKS[b].alloy);
    if (p && (x.cargo.ALLOY || 0) >= 6) { const k = w.find(o => !p.works.includes(o) && Eco.workCost(s, o).alloy <= x.cargo.ALLOY); if (k && call('build', x.id, k).ok) return true; const q = ports(x.sys, 5).find(o => o.id !== at); if (q) return goes(x, q.id); }
    const src = ports(x.sys, 9).find(o => Eco.port(s, o.id).stock.ALLOY > 24);
    if (!src) return false;
    if (at !== src.id) return goes(x, src.id);
    for (const g of Object.keys(x.cargo)) call('sell', x.id, g, x.cargo[g]);
    return call('buy', x.id, 'ALLOY', Math.min(Fleet.free(s, x), Eco.maxBuy(s, x, 'ALLOY'), 40)).ok && false;
  }
  /** Explore, act 3: weave two lanes. */
  function weave() {
    if (!Paths.mod(s, 'weaveLanes') || s.stats.woven >= 2 || s.credits < 3000) return;
    for (const a of s.systems) for (const b of s.systems) if (a.id < b.id && a.known >= 2 && b.known >= 2 && !a.links.includes(b.id) && Fleet.weaveCost(s, a.id, b.id).ok) { call('weave', a.id, b.id); return; }
  }
  const own = { trade, explore, combat: fight }[strand];
  while (!s.over && s.t < limit) {
    answer();
    if (s.over) break;
    if (s.story.act === 0) wake();
    else if (strand !== 'idle') {
      if (!s.flags.botFree) { s.flags.botFree = 1; for (const x of s.ships) if (x.order) call('order', x.id, null); }
      if (s.t % 12 === 0) { grow(); if (strand === 'explore') weave(); }
      if (strand === 'explore' && s.story.act === 4 && s.ships.length < 7 && s.credits > 6000 && s.ships.filter(o => o.hull === 'corvette').length < 2) { const y = s.ports.find(id => Fleet.hasYard(s, id)); if (y !== undefined) call('buyShip', y, 'corvette'); }
      s.ships.slice().forEach((x, i) => {
        if (s.pending.length || s.over || !s.ships.includes(x) || busy(x) || (x.order && !(s.story.act === 4 && x.order.kind === 'loop' && Story.raised(s)))) return;
        upkeep(x);
        if (x.sys === s.story.lattice && s.story.storm) return void bridge(x, i);
        if (s.story.act >= 2 && fortify(x)) return;
        if (strand === 'trade' && s.story.act === 3 && x === s.ships.find(o => !o.order) && build(x)) return;
        if (s.story.act === 4 ? !bridge(x, i) && !Story.raised(s) && !trade(x) && !scrape(x) : !own(x) && !s.pending.length && !trade(x) && !scrape(x)) idle++;
      });
    }
    for (const a of [1, 2, 3, 4]) if (s.story.act >= a && marks[a] === null) marks[a] = s.t;
    for (const k of s.story.knots) if (ties[k] === undefined) ties[k] = s.t;
    if (s.story.storm && marks.storm === null) marks.storm = s.t;
    if (opts.each) opts.each(s);
    if (!s.pending.length && !Game.tick(s)) break;
  }
  return { s, marks, ties, acts, idle, tally };
}
module.exports = { play };

if (require.main === module) {
  const G = require('./load.js').load(), n = +process.argv[2] || 3, which = process.argv[3] || 'all', pressure = process.argv[4] || 'standard';
  for (const strand of which === 'all' ? ['trade', 'explore', 'combat', 'idle'] : [which]) for (let i = 0; i < n; i++) {
    const arch = { trade: 'courier', explore: 'cartographer', combat: 'warden', idle: 'courier' }[strand], t0 = Date.now();
    const r = play(G, { seed: 'bot-' + i, archetype: arch, pressure, home: i % 3 === 2 ? 'wild' : 'sol' }, strand, +process.env.LIMIT || 12000), s = r.s;
    console.log(strand.padEnd(8), 'seed', i, '| acts', [1, 2, 3, 4, 'storm'].map(k => r.marks[k] ?? '-').join(' '), '| end', s.t, s.over ? (s.over.won ? 'WON ' : 'lost ') + s.over.cause : 'UNFINISHED in act ' + s.story.act + ' ' + s.story.knots.join(','),
      '| cr', Math.round(s.credits), 'ships', s.ships.length, 'lost', s.stats.shipsLost, 'jobs', s.stats.jobsKept + '/' + s.stats.jobsBroken, 'fights', s.stats.battles, 'surveyed', s.stats.surveyed, 'fray', G.Fray.held(s), 'idle', r.idle, 'bad', G.Game.validate(s).slice(0, 2).join(';'), (Date.now() - t0) + 'ms');
    if (process.env.TALLY) console.log('   ', JSON.stringify(r.tally));
    if (process.env.WHY) console.log('   ', Object.entries(r.ties).map(e => e.join('@')).join(' '));
    if (process.env.WHY && !(s.over && s.over.won)) console.log('   ', JSON.stringify(G.Story.knots(s).map(k => [k.id, Math.round(G.Story.progress(s, k)) + '/' + k.goal])), JSON.stringify(s.story.pieces));
  }
}

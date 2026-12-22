/* The headless suite: rules of the simulation that must hold whatever is tuned.
   Each part runs in its own process, eight at a time; the parent prints them in
   order and exits 1 if anything failed.
   CLI: node test/smoke.js            everything
        node test/smoke.js soak:1     one part, in this process */
'use strict';
const os = require('os'), { spawn } = require('child_process');
const { load } = require('./load.js'), { play } = require('./bot.js'), { read, realm, some, closed, scripts, tables } = require('./content.js');

const out = [];
const section = name => out.push({ name, lines: [] });
const assert = (ok, what, detail) => { out[out.length - 1].lines.push({ ok: !!ok, what, detail: ok ? '' : detail || '' }); return !!ok; };
const note = what => out[out.length - 1].lines.push({ what });

const clone = o => JSON.parse(JSON.stringify(o));
const SHAPES = ['spiral', 'ring', 'clusters', 'disc'], PATHS = { trade: 'courier', explore: 'cartographer', combat: 'warden', idle: 'courier' };
/** A run past the tutorial with no Fray and nothing waiting for an answer. */
function calm(G, o) { const s = G.Game.newGame(Object.assign({ mode: 'free', tutorial: false, fray: false }, o)); s.pending = []; return s; }
/** Fly there on the real clock. Anything that stops to ask a question is waved past. */
function fly(G, s, x, to) { if (x.at === to) return true; if (!G.Game.act.go(s, x.id, to).ok) return false; for (let n = 0; x.at !== to && n < 600 && !s.over; n++) { s.pending = []; G.Game.tick(s); } s.pending = []; return x.at === to; }
const empty = x => { x.cargo = {}; x.basis = {}; x.src = {}; };
const say = (...a) => a.join(' ');

// ----------------------------------------------------------------- 1. markets
function markets() {
  section('1. Buying then selling at one market never nets credits');
  const G = load(), { Game, D, Eco, Paths, World } = G, KEYS = ['spread', 'sell', 'depth', 'reciprocal', 'shortageSense'];
  // Each perk that touches a price, alone; then every perk in the game at once.
  const kits = [{ name: 'no perks' }];
  for (const [table, slot] of [['NODES', 'nodes'], ['CHARTERS', 'charters'], ['CONDITIONS', 'conditions'], ['ARCHETYPES', 'archetype']]) for (const id of Object.keys(D[table])) if (KEYS.some(k => D[table][id].mods[k])) kits.push({ name: D[table][id].name, [slot]: slot === 'archetype' ? id : [id] });
  kits.push({ name: 'haggler', trait: 'haggler' }, { name: 'everything at once', nodes: Object.keys(D.NODES), charters: Object.keys(D.CHARTERS), archetype: 'envoy', trait: 'haggler' });
  const tally = () => ({ n: 0, up: 0, best: -Infinity, how: '' }), whole = tally(), parts = tally(), topped = tally();
  const mark = (t, net, how) => { t.n++; if (net > 0) t.up++; if (net > t.best) { t.best = net; t.how = how(); } };
  for (let k = 0; k < 3; k++) for (const kit of kits) {
    const s = calm(G, { seed: 'market-' + k, archetype: kit.archetype || 'courier', conditions: kit.conditions || [] }), x = s.ships[0];
    s.nodes = kit.nodes || []; s.charters = kit.charters || []; Paths.touch(s); x.captain.trait = kit.trait || 'worrier'; s.credits = 1e7;
    for (const f of D.FACTION_IDS) s.rep[f] = 100;
    const docks = s.ports.filter((id, i) => !World.closed(s, id) && i % 5 === k);
    for (const at of docks) for (const g of D.GOOD_IDS) for (const full of [0.03, 0.12, 0.5, 0.9]) {
      const p = Eco.port(s, at), next = s.systems[at >> 4].bodies.find(b => b.id !== at && Eco.port(s, b.id)), stock = p.cap[g] * full; p.mood = 100;
      for (const q of [1, 7, 60]) for (const way of [whole, parts, topped]) {
        if (way === topped && !next) continue;
        empty(x); p.stock[g] = stock; x.at = at; x.sys = at >> 4;
        const was = s.credits; if (!Eco.buy(s, x, g, q).ok) continue;
        const n = x.cargo[g];
        if (way === topped) { next.port.stock[g] = next.port.cap[g] * 0.5; x.at = next.id; const ok = Eco.buy(s, x, g, 1).ok; x.at = at; if (!ok) continue; } // time stands still, so only the rule is on trial
        const honest = way === topped ? Eco.quote(s, at, g, 1, 'sell', x) - x.src[g][next.id][1] : 0; // the outside unit may pay: that is trade
        if (way === parts) for (let i = 0; i < 3; i++) Eco.sell(s, x, g, Math.ceil(n / 3)); else Eco.sell(s, x, g, 999);
        mark(way, Math.floor(s.credits - was - Math.max(0, honest)), () => say('seed market-' + k + ',', kit.name + ':', n, g, 'at', p.name, '(body ' + at + ',', Math.round(full * 100) + '% full)', way === topped ? 'plus 1 at ' + next.port.name + ' (body ' + next.id + ')' : ''));
      }
    }
  }
  assert(whole.n > 9000 && !whole.up, 'buy and sell straight back', whole.up + ' of ' + whole.n + ' gained, best +' + whole.best + ', ' + whole.how);
  assert(parts.n > 9000 && !parts.up, 'buy once and sell back in three parts', parts.up + ' of ' + parts.n + ' gained, best +' + parts.best + ', ' + parts.how);
  assert(topped.n > 5000 && !topped.up, 'buy, add one more unit from the port next door, and sell back: only that unit can pay', topped.up + ' of ' + topped.n + ' gained, best +' + topped.best + ', ' + topped.how);
  note(kits.length + ' sets of perks, ' + (whole.n + parts.n + topped.n) + ' round trips; best result straight back ' + whole.best + ', in parts ' + parts.best);
}

// -------------------------------------------------------------------- 2. soak
/** Nobody plays and the Fray is off, so this is the economy alone. Scenes are waved past, not answered. */
function soak(i) {
  section('2. Left alone, the galaxy neither starves nor pins its prices');
  const G = load(), { Game, D, Eco } = G, [size, home, shape] = [['medium', 'sol', 'spiral'], ['small', 'wild', 'ring'], ['large', 'sol', 'clusters'], ['medium', 'wild', 'disc']][i];
  const s = calm(G, { size, home, shape, seed: 'soak-' + i }), bad = [], top = { sad: 0, bare: 0, pinned: 0 }, sum = { bare: 0, n: 0 }; let low = 9, high = 0, mood = 99;
  while (s.t < 12000) {
    s.pending = []; Game.tick(s);
    if (s.t % 250) continue;
    bad.push(...Game.validate(s).map(m => 't ' + s.t + ': ' + m));
    const mean = {}, c = { sad: 0, bare: 0, eats: 0, pinned: 0, mood: 0 };
    for (const id of s.ports) {
      const p = Eco.body(s, id).port; c.mood += p.mood; if (p.mood < 25) c.sad++;
      for (const g of D.GOOD_IDS) { const f = Eco.fill(p, g); mean[g] = (mean[g] || 0) + Eco.price(s, id, g) / D.GOODS[g].base / s.ports.length; if (f < 0.03 || f > 0.96) c.pinned++; if (D.PORTS[p.kind].eats[g] && D.GOODS[g].cls !== 'rare') { c.eats++; if (f < 0.05) c.bare++; } }
    }
    top.sad = Math.max(top.sad, c.sad / s.ports.length); top.bare = Math.max(top.bare, c.bare / c.eats); top.pinned = Math.max(top.pinned, c.pinned / s.ports.length / D.GOOD_IDS.length);
    sum.bare += c.bare / c.eats; sum.n++; mood = Math.min(mood, c.mood / s.ports.length); low = Math.min(low, ...Object.values(mean)); high = Math.max(high, ...Object.values(mean));
  }
  const pc = v => (v * 100).toFixed(1) + '%', who = size + ' ' + shape + ' ' + home;
  assert(!bad.length, who + ': 12,000 ticks and every sample a valid run', some(bad));
  assert(mood > 40 && top.sad < 0.08, who + ': ports stay content', 'mean mood fell to ' + mood.toFixed(0) + ', unhappy ports reached ' + pc(top.sad));
  assert(sum.bare / sum.n < 0.05 && top.bare < 0.25, who + ': shelves of what people live on stay stocked', 'empty: ' + pc(sum.bare / sum.n) + ' on average, ' + pc(top.bare) + ' at worst');
  assert(top.pinned < 0.03 && low > D.TUNE.priceLo * D.TUNE.priceHi * 1.25 && high < D.TUNE.priceHi * 0.9, who + ': prices stay off their limits', pc(top.pinned) + ' pinned, mean multipliers ' + low.toFixed(2) + ' to ' + high.toFixed(2));
  note(say(who + ':', 'lowest mean mood', mood.toFixed(0) + ',', 'empty shelves', pc(sum.bare / sum.n) + ',', 'pinned prices', pc(top.pinned) + ',', 'mean price', low.toFixed(2), 'to', high.toFixed(2), 'of base'));
}

// ------------------------------------------------------------------- 3. lanes
function lanes(home) {
  section('3. The lane graph is whole, looped and open, and every start can trade');
  const G = load(), { Game, Gen, D, U, Eco, Story, Fleet } = G, split = [], tree = [], ends = [], links = [], poor = [], stuck = [], loss = []; let n = 0, worst = 0, least = 9, taught = 0;
  for (const shape of SHAPES) for (const size of Object.keys(D.SIZES)) for (let i = 0; i < (size === 'vast' ? 2 : 4); i++) {
    const launch = { seed: 'lanes-' + i, shape, size, home }, g = Gen.build(Object.assign({}, Game.DEFAULTS, launch)), who = say(shape, size, home, 'lanes-' + i), N = g.systems.length; n++;
    if (U.hops(g.systems, [g.home]).some(d => d < 0)) split.push(who);
    const loops = g.lanes.length - N + 1, dead = g.systems.filter(y => y.links.length < 2).length / N; worst = Math.max(worst, dead); least = Math.min(least, loops / N);
    if (loops < N * 0.25) tree.push(who + ' ' + loops); if (dead > 0.15) ends.push(who + ' ' + (dead * 100).toFixed(0) + '%');
    if (g.lanes.length !== new Set(g.lanes.map(l => Math.min(l.a, l.b) + '-' + Math.max(l.a, l.b))).size || g.lanes.length * 2 !== g.systems.reduce((t, y) => t + y.links.length, 0) || g.systems.some(y => y.links.some(o => o === y.id || !g.systems[o].links.includes(y.id)))) links.push(who);
  }
  assert(!split.length, home + ': every system can be reached from home', some(split));
  assert(!tree.length, home + ': there is always another way round (a loop for every four systems at least)', some(tree));
  assert(!ends.length, home + ': dead ends stay under 15% of systems', some(ends));
  assert(!links.length, home + ': lanes run both ways, once, and never to themselves', some(links));
  // The first money in the game: ore from the mine to the capital, then a second route beyond it.
  for (let i = 0; i < 24; i++) {
    const arch = D.ARCHETYPE_IDS[i % 5], launch = { seed: 'start-' + i, home, shape: SHAPES[i % 4], size: Object.keys(D.SIZES)[(i >> 2) % 3], archetype: arch, pressure: Object.keys(D.PRESSURES)[i % 3] };
    const s = Game.newGame(launch), who = say(launch.seed, launch.shape, launch.size, arch, launch.pressure), hold = Fleet.stats(s, s.ships[0]).cargo, y = s.systems[s.home];
    const mine = Story.STEPS.find(k => k.id === 'belt').at(s), capital = Story.STEPS.find(k => k.id === 'sell').at(s), ore = Eco.bestTrade(s, mine, capital, hold, { only: 'ORE', purse: s.credits });
    if (!y.links.length || !ore || ore.n < 5) poor.push(who + ': no profit in the first ore run');
    const near = U.hops(s.systems, [s.home]), ports = s.ports.filter(id => near[id >> 4] <= 4 && s.systems[id >> 4].known >= 1);
    if (!ports.some(a => ports.some(b => a !== b && (a >> 4 !== s.home || b >> 4 !== s.home) && (Eco.bestTrade(s, a, b, hold, { purse: s.credits }) || { profit: 0 }).profit > 40))) poor.push(who + ': nothing worth carrying past home');
    const r = play(G, launch, 'idle', 1200, { each: q => { if (q.story.act) q.over = q.over || { won: true, cause: 'taught', t: q.t }; } }).s; // the bot plays the tutorial, then stops
    if (!r.story.act || r.stats.jobsKept < 1) stuck.push(who + ': still at "' + (Story.step(r) || {}).id + '" after ' + r.t + ' ticks, holding ' + JSON.stringify(r.ships[0].cargo)); else { taught++; if (r.stats.profit <= 0) loss.push(who); } // the ore is all it has sold
  }
  assert(!poor.length, home + ': the first ore run can pay, and so can something beyond home', some(poor));
  assert(!stuck.length, home + ': doing what the tutorial says finishes it from every start', some(stuck));
  assert(!loss.length, home + ': filling the hold with ore, as it asks, sells for more than it cost', loss.length + ' of ' + taught + ' sold at a loss: ' + some(loss));
  note(say(home + ':', n, 'galaxies, dead ends at most', (worst * 100).toFixed(1) + '%,', 'loops at least', least.toFixed(2), 'a system;', taught, 'tutorials finished'));
}

// --------------------------------------------------------------- 4. contracts
function contracts() {
  section('4. Contracts credit cargo delivered, once, and never a sale');
  const G = load(), { Game, D, Eco, Fleet, Jobs } = G, A = Game.act, split = [], sold = [], paid = [], twin = [], shelf = []; let boards = 0, tried = 0, gained = 0;
  for (let k = 0; k < 8; k++) {
    // Two orders for one good at one dock. The board never writes such a pair, so write it here.
    const s = calm(G, { seed: 'order-' + k }), x = s.ships[0], docks = s.systems[s.home].bodies.filter(b => Eco.port(s, b.id)).map(b => b.id), dock = docks.find(id => id !== x.at), g = D.GOOD_IDS[k];
    s.jobs = []; empty(x);
    const pair = [0, 1].map(i => Jobs.offer(s, { kind: 'haul', good: g, from: dock, target: dock, need: 6, pay: 200 + i, title: 'Order ' + i, brief: '' }));
    for (const j of pair) A.acceptJob(s, j.id, false);
    Fleet.load(s, x, g, 9);
    const was = s.credits; fly(G, s, x, dock);
    const done = pair.reduce((t, j) => t + j.done, 0), left = x.cargo[g] || 0, pay = Jobs.worth(s, pair[0]);
    if (done !== 9 || left || pair.filter(j => j.state === 'kept').length !== 1) split.push(say('seed order-' + k + ':', '9', g, 'credited as', done, 'with', left, 'still aboard'));
    if (s.credits > was + pay) paid.push('seed order-' + k + ': paid ' + Math.round(s.credits - was) + ' for a ' + pay + ' contract');
    const open = pair.find(j => j.state === 'active'), before = open && open.done;
    if (open) { Eco.port(s, dock).stock[g] = Eco.port(s, dock).cap[g] * 0.6; const r = A.buy(s, x.id, g, 3); if (!r.ok || !A.sell(s, x.id, g, 3).ok || open.done !== before || open.state !== 'active') sold.push('seed order-' + k + ': ' + open.done + ' credited after a sale, was ' + before); }
    const c = s.credits; for (const j of pair) if (j.state === 'kept') { A.acceptJob(s, j.id, false); Jobs.deliver(s, x); } if (s.credits !== c) paid.push('seed order-' + k + ': a kept contract paid again');
  }
  assert(!split.length, 'nine crates carried to two orders of six fill nine places, not twelve', some(split));
  assert(!sold.length, 'selling at the dock moves no contract', some(sold));
  assert(!paid.length, 'a contract pays once', some(paid));
  for (let k = 0; k < 6; k++) {
    const s = calm(G, { seed: 'board-' + k }); for (const y of s.systems) y.known = 2;
    for (const y of s.systems.slice(0, 20)) y.fray = y.bodies.some(b => !b.port) ? 40 : 0; for (const y of s.systems) if (y.fray) y.bodies.find(b => !b.port).sites.push({ kind: 'nest', name: 'x', done: false });
    for (let i = 0; i < 300; i++) for (const kind of Object.keys(Jobs.KINDS)) Jobs.write(s, s.ports[(i * 7 + k) % s.ports.length], kind);
    const by = {}; for (const j of Jobs.offers(s)) { if (j.kind === 'passage') continue; const key = (j.good ? 'cargo ' + j.good : j.kind) + ' for ' + (j.kind === 'bounty' ? 'craft ' + j.craft : j.target); by[key] = (by[key] || 0) + 1; boards++; }
    for (const key in by) if (by[key] > 1) twin.push('seed board-' + k + ': ' + by[key] + ' offers of ' + key);
  }
  assert(boards > 300 && !twin.length, 'no two offers can be met by the same act', boards + ' offers; ' + some(twin));
  // Goods lifted off the buyer's own shelf and handed straight back have not been delivered anywhere.
  for (let k = 0; k < 8; k++) {
    const from = calm(G, { seed: 'shelf-' + k });
    for (const o of Jobs.offers(from).filter(j => j.good)) {
      const s = clone(from), x = s.ships[0], j = Jobs.byId(s, o.id); empty(x);
      if (!fly(G, s, x, j.target) || j.state !== 'offer') continue;
      const c = s.credits, t = s.t; if (!A.buy(s, x.id, j.good, j.need).ok || !A.acceptJob(s, j.id, true).ok) continue;
      tried++; if (s.credits > c) gained++;
      if (j.done) shelf.push(say('seed shelf-' + k, '"' + j.title + '":', j.done, 'of', j.need, 'credited in', s.t - t, 'ticks, net', Math.round(s.credits - c)));
    }
  }
  assert(tried > 5 && !shelf.length, 'goods bought from the buyer do not fill the buyer\'s order', shelf.length + ' of ' + tried + ' filled that way, ' + gained + ' at a profit: ' + some(shelf, 3));
  // Splitting work up must not multiply what it earns.
  const again = [];
  for (let k = 0; k < 6; k++) {
    const s = calm(G, { seed: 'twice-' + k }), x = s.ships[0], y = s.systems[s.home], b = y.bodies.find(o => !o.port && !o.scan), dock = y.bodies.find(o => o.port && o.id !== b.id).id;
    const second = Fleet.create(s, 'sparrow', b.id, 'Second', 0); x.at = b.id; x.sys = s.home; const was = s.stats.surveyed;
    A.survey(s, x.id, b.id); A.survey(s, second.id, b.id); for (let i = 0; i < 400 && (x.busy || second.busy); i++) { Game.tick(s); s.pending = []; }
    if (s.stats.surveyed !== was + 1) again.push('seed twice-' + k + ': two ships at ' + b.name + ' counted as ' + (s.stats.surveyed - was) + ' surveys');
    const learn = step => { const q = JSON.parse(JSON.stringify(s)), z = q.ships[0]; empty(z); z.at = dock; z.visit = 0; const g = 'TECH', port = Eco.port(q, dock); port.stock[g] = 0; const n = Fleet.load(q, z, g, 12), xp = q.xp.trade; for (let i = 0; i < 12; i += step) A.sell(q, z.id, g, step); return q.xp.trade - xp; };
    const whole = learn(12), crumbs = learn(1); if (!(whole > 0) || crumbs > whole * 1.05) again.push('seed twice-' + k + ': 12 sold together taught ' + whole.toFixed(1) + ', one at a time ' + crumbs.toFixed(1));
  }
  assert(!again.length, 'two ships cannot survey one world twice, and selling by the crate teaches no more', some(again));
}

// ------------------------------------------------------------------ 5. replay
/** The bot keeps its notes in flags. They are not actions, so a replay does not have them. */
const print = (G, s) => { const c = clone(s); for (const k of Object.keys(c.flags)) if (/^(bot\d*|botFree|job\d+|fort\d+)$/.test(k)) delete c.flags[k]; return G.Game.hash(c); };
/** store.js in the same world as a simulation, with a pretend localStorage. */
function storeFor(G) { const g = realm(G), box = {}; g.localStorage = { getItem: k => (k in box ? box[k] : null), setItem: (k, v) => { box[k] = String(v); }, removeItem: k => { delete box[k]; } }; return g.eval('(() => {' + read('js/store.js') + '\nreturn Store; })()'); }
function replay(strand) {
  section('5. The same seed and the same actions give the same run, and so does a save');
  const G = load(), fresh = load(), launch = { seed: 'tape-' + strand, archetype: PATHS[strand], home: strand === 'explore' ? 'wild' : 'sol' }, half = 1700, end = 3600;
  G.Game.record(true);
  const s = play(G, launch, strand, half).s, store = storeFor(fresh); store.saveRun(s);
  const copy = store.loadRun(); play(G, launch, strand, end, { state: s });
  const log = clone(G.Game.recorded()); G.Game.record(false);
  assert(log.length > 100 && s.t > half, strand + ': the recording holds a real run', log.length + ' actions to tick ' + s.t);
  const again = fresh.Game.replay(launch, log, s.t);
  assert(again.t === s.t && print(fresh, again) === print(G, s), strand + ': replayed from the seed and ' + log.length + ' actions, tick ' + s.t + ' is identical', 'tick ' + again.t + ' hash ' + print(fresh, again) + ', wanted tick ' + s.t + ' hash ' + print(G, s));
  if (!assert(copy, strand + ': the save at tick ' + half + ' loads', G.Game.validate(s).join('; '))) return;
  play(fresh, launch, strand, end, { state: copy });
  assert(copy.t === s.t && fresh.Game.hash(copy) === G.Game.hash(s), strand + ': saved at tick ' + half + ', loaded and played on, it is identical', 'tick ' + copy.t + ' of ' + s.t);
}
/** store.js refuses a save that fails Game.validate, so no legal action may leave a run in that state. */
function saves() {
  section('5. The same seed and the same actions give the same run, and so does a save');
  const G = load(), { Game, D, Fleet, Jobs } = G, store = storeFor(G), lost = [];
  // A run file may come from anybody. Each of these is one change to a good one.
  const good = play(G, { seed: 'file' }, 'trade', 900).s, wrong = [], X = '"><img src=x onerror="alert(1)">', edit = (what, f) => { const q = clone(good); f(q); if (store.unpack(JSON.stringify(q))) wrong.push(what); };
  assert(store.unpack(store.pack(good)) && print(G, store.unpack(store.pack(good))) === print(G, good), 'a run written to a file and read back is the same run');
  edit('a tag in the news', q => { q.news[0].text += '<b>'; }); edit('a tag as a kind of news', q => { q.news[0].kind = X; }); edit('a tag as a person\'s id', q => { Object.values(q.npcs)[0].id += X; }); edit('a tag where a number belongs', q => { q.crafts[0].hue = X; }); edit('an attribute', q => { q.news[0].tone = 'bad" onclick="alert(1)'; }); edit('a tag in a key', q => { q.flags[X] = 1; });
  edit('an unknown star', q => { q.systems[3].star = 'Z'; }); edit('an unknown port', q => { q.systems[q.home].bodies.find(b => b.port).port.kind = 'zoo'; }); edit('an unknown contract', q => { q.jobs[0].kind = 'zoo'; }); edit('an unknown temper', q => { q.fray.temper = 'zoo'; }); edit('an inherited name', q => { q.systems[3].owner = 'constructor'; });
  for (const text of ['', 'null', '[]', '{}', '7', '{"v":4,"cut']) if (store.unpack(text)) wrong.push(text);
  assert(!wrong.length, 'a run file with markup, an unknown id or missing parts is refused', some(wrong));
  const named = Game.newGame({ seed: 'n', shipName: ' <i>"Duck"</i> ' }); assert(!Game.validate(named).length && named.ships[0].name, 'whatever a player calls the ship, the run can be saved and opened', named.ships[0].name);
  for (const id of Object.keys(D.CHARTERS)) {
    const s = calm(G, { seed: 'papers', archetype: 'courier' }), x = s.ships[0];
    empty(x); Fleet.load(s, x, 'ORE', 999); for (const j of Jobs.offers(s).filter(o => o.kind !== 'passage').slice(0, Jobs.slots(s))) Game.act.acceptJob(s, j.id, false);
    s.pending = [{ kind: 'charter', options: [id], why: '' }];
    if (Game.validate(s).length || !Game.act.adopt(s, id).ok) { lost.push(id + ' could not be tried: ' + Game.validate(s)); continue; }
    store.saveRun(s); if (!store.loadRun()) lost.push(D.CHARTERS[id].name + ' (' + Game.validate(s).join('; ') + ')');
  }
  assert(!lost.length, 'with a full hold and a full list of contracts, signing any charter leaves a save that loads', 'refused after signing ' + some(lost));
}

// -------------------------------------------------------------------- 8. Fray
function fray() {
  section('8. The Fray wakes when the first act has run its time, not at a date');
  const G = load(), { Game, D, Fray } = G, wrong = [], early = [], gaps = new Set();
  for (const pressure of ['standard', 'severe']) for (const idle of [0, 700, D.TUNE.frayWake + 900]) {
    const s = Game.newGame({ seed: 'patience', pressure }), quiet = () => { s.pending = []; Game.tick(s); }, woke = () => s.systems[s.fray.origin].fray >= 30; // a stray thread may drift in sooner; a nest may not
    while (s.t < idle) quiet();
    if (Fray.awake(s) || woke()) early.push(pressure + ' after ' + idle + ' ticks of tutorial');
    s.pending = []; Game.act.skip(s);
    const from = s.story.actStart; while (!woke() && s.t < from + 4000) quiet();
    const want = Math.round(D.TUNE.frayWake * (1 + (D.PRESSURES[pressure].mods.frayStart || 0)));
    if (pressure === 'standard') gaps.add(s.t - from);
    if (from !== idle || s.t - from !== want) wrong.push(pressure + ': act began at ' + from + ', Fray woke ' + (s.t - from) + ' later, wanted ' + want);
  }
  assert(!early.length, 'it never wakes during the tutorial, however long that takes', some(early));
  assert(!wrong.length && gaps.size === 1, 'its delay counts from the start of the act', some(wrong));
}

// ---------------------------------------------------------------- 11. launches
function launches() {
  section('11. Every way to begin a run, and every share code, starts a valid one');
  const G = load(), { Game, D } = G, store = storeFor(G), bad = [], codes = [], CON = Object.keys(D.CONDITIONS); let n = 0;
  const all = []; for (const mode of ['campaign', 'free', 'daily']) for (const archetype of D.ARCHETYPE_IDS) for (const pressure of Object.keys(D.PRESSURES)) all.push({ mode, archetype, pressure });
  all.push(...CON.map(c => ({ conditions: [c] })), ...Object.keys(D.SIZES).map(size => ({ size })), ...SHAPES.map(shape => ({ shape })));
  for (const o of all) {
    const l = Object.assign({}, Game.DEFAULTS, { seed: o.mode === 'daily' ? 'day-2026-12-' + (10 + n % 20) : 'go_' + n + '-x', size: 'small', shape: SHAPES[n % 4], home: n % 2 ? 'wild' : 'sol', fray: o.mode !== 'free' || n % 3 > 0, tutorial: n % 2 > 0, conditions: [0, 3, 6].slice(0, n % 4).map(i => CON[(n + i) % CON.length]) }, o), who = JSON.stringify(o); n++;
    const code = store.code(l), back = store.decode(' ' + code + '\n');
    if (!back || Object.keys(back).some(k => JSON.stringify(back[k]) !== JSON.stringify(l[k])) || store.code(Object.assign({}, l, back)) !== code) codes.push(code);
    try {
      const s = Game.newGame(l), twin = Game.newGame(Object.assign({}, Game.DEFAULTS, { tutorial: l.tutorial }, back)), first = Game.validate(s);
      if (first.length) bad.push(who + ': ' + first[0]);
      if (Game.hash(s) !== Game.hash(twin)) codes.push(code + ' builds a different run');
      for (let i = 0; i < 150; i++) { s.pending = []; if (!Game.tick(s)) { bad.push(who + ': stops at tick ' + s.t); break; } }
      if (Game.validate(s).length) bad.push(who + ' by tick 150: ' + Game.validate(s)[0]);
    } catch (e) { bad.push(who + ': ' + e.message); }
  }
  assert(!bad.length, n + ' launches: every mode, archetype and pressure, every condition, size and shape', some(bad));
  assert(!codes.length, 'each one survives its share code and builds the identical run', some(codes));
  const junk = ['', 'x', 'orchard', 'a b.campaign.courier.standard.medium.spiral.sol.fray', 'a.campaign.pirate.standard.medium.spiral.sol.fray', 'a.campaign.courier.standard.huge.spiral.sol.fray', '<b>.free.courier.standard.medium.disc.sol.calm', 'a.toString.courier.standard.medium.disc.sol.calm', 'a.free.toString.standard.medium.disc.sol.calm'].filter(t => store.decode(t));
  assert(!junk.length, 'nonsense is refused, not half read', some(junk));
}

// ---------------------------------------------------------------- 7, 12. bots
/** One whole run by the rule-based player, with its board and its state watched as it goes. */
function bot(strand, i) {
  const G = load(), { Game, D, Eco, Fleet, Jobs } = G, w = { strand, i, offers: 0, lost: [], bad: [] }, launch = { seed: 'bot-' + i, archetype: PATHS[strand], home: i % 3 === 2 ? 'wild' : 'sol' }; let last = 0;
  const reach = (s, to) => s.ships.some(x => Fleet.plan(s, x, to));
  const why = (s, j) => {
    const y = s.systems[Jobs.where(j)];
    if (j.good) {
      const ports = s.ports.filter(id => id !== j.target && Eco.port(s, id) && s.systems[id >> 4].known >= 1 && reach(s, id));
      return !Eco.port(s, j.target) ? 'the buyer is shut' : !reach(s, j.target) ? 'no charted way to the buyer' : !ports.some(id => D.PORTS[Eco.port(s, id).kind].makes[j.good]) ? 'nobody in reach makes ' + j.good : ports.reduce((t, id) => t + Math.floor(Eco.port(s, id).stock[j.good]), 0) < j.need ? 'too little ' + j.good + ' in reach' : '';
    }
    if (!y.bodies.length) return 'no world there to fly to';
    if (!reach(s, j.kind === 'passage' || j.kind === 'recover' ? j.target : y.bodies[0].id)) return 'no charted way there';
    if (j.kind === 'passage') return Eco.port(s, j.target) ? '' : 'the port is shut';
    if (j.kind === 'survey') return y.bodies.filter(b => !b.scan).length >= j.need ? '' : 'too few worlds left to read';
    if (j.kind === 'recover') return Eco.body(s, j.target).sites.some(o => !o.done) ? '' : 'nothing left to find';
    if (j.kind === 'bounty') return s.crafts.some(c => c.id === j.craft && c.sys === j.target) ? '' : 'the outlaw is not there';
    return y.bodies.some(b => b.sites.some(o => o.kind === 'nest' && !o.done)) ? '' : 'there is no nest';
  };
  const r = play(G, launch, strand, strand === 'idle' ? 20000 : 12000, { each: s => {
    for (const j of s.jobs) if (j.id > last && j.made === s.t) { w.offers++; const no = why(s, j); if (no) w.lost.push({ goods: !!j.good, kind: j.kind + ', ' + no, text: say(strand, 'seed bot-' + i, 'tick', s.t + ',', j.kind, '"' + j.title + '":', no) }); }
    last = s.nextId - 1; if (s.t % 50 === 0 && w.bad.length < 5) w.bad.push(...Game.validate(s).map(m => say(strand, 'seed bot-' + i, 'tick', s.t + ':', m)));
  } }), s = r.s;
  return Object.assign(w, { t: s.t, won: !!(s.over && s.over.won), end: s.over ? (s.over.won ? 'won' : 'lost ' + s.over.cause) : 'unfinished' });
}
/** What this gate does not prove: that the game is fun, fair or well paced; that a
 *  person would win as often, since the bot reads exact prices and never tires; that
 *  every charter, module or ending is worth taking; that Guided and Severe are
 *  tuned; or anything about the interface. A few fixed seeds also cannot measure a
 *  win rate closely. It proves only that each path can carry a run to its end, that
 *  doing nothing cannot, and that nobody gets stuck on the way. */
const SEEDS = 8, IDLE = 5, WINS = 3;
function gate(runs) {
  section('7. Every contract offered could be kept from where the player stood');
  const lost = runs.flatMap(r => r.lost), offers = runs.reduce((t, r) => t + r.offers, 0), cargo = lost.filter(o => o.goods).map(o => o.text), other = lost.filter(o => !o.goods).map(o => o.text);
  const kinds = goods => { const c = {}; for (const o of lost) if (o.goods === goods) c[o.kind] = (c[o.kind] || 0) + 1; return Object.entries(c).map(e => e[1] + ' ' + e[0]).join('; '); };
  assert(offers > 3000 && !cargo.length, 'every order for goods has a maker, enough stock and a charted route', kinds(true) + '\n          ' + some(cargo, 3));
  assert(!other.length, 'every other contract points somewhere with a charted route and something to do', kinds(false) + '\n          ' + some(other, 3));
  note(offers + ' contracts checked on the tick they were written, in ' + runs.length + ' runs');
  section('12. Each path can win, and doing nothing cannot');
  for (const k of Object.keys(PATHS)) {
    const mine = runs.filter(r => r.strand === k), won = mine.filter(r => r.won).length, line = mine.map(r => (r.won ? 'won' : r.end) + ' @' + r.t).join(', ');
    if (k === 'idle') assert(mine.every(r => /^lost/.test(r.end)), k.padEnd(8) + won + ' of ' + mine.length + ' won, none may: ' + line, 'a run nobody plays must lose');
    else assert(won >= WINS, k.padEnd(8) + won + ' of ' + mine.length + ' won, needs ' + WINS + ': ' + line, 'too few wins');
  }
  const bad = runs.flatMap(r => r.bad); assert(!bad.length, 'no run was ever in an invalid state', some(bad));
}

// -------------------------------------------------------------------- running
const kit = { section, assert, note };
const PARTS = { markets, soak: i => soak(+i), lanes, contracts, replay, saves, closed: () => closed(kit), fray, tables: () => tables(kit), scripts: () => scripts(kit), launches };
const LIST = ['markets', 'soak:0', 'soak:1', 'soak:2', 'soak:3', 'lanes:sol', 'lanes:wild', 'contracts', 'replay:trade', 'replay:explore', 'replay:combat', 'saves', 'closed', 'fray', 'tables', 'scripts', 'launches'];
const BOTS = Object.keys(PATHS).flatMap(k => Array.from({ length: k === 'idle' ? IDLE : SEEDS }, (_, i) => 'bot:' + k + ':' + i));

function show(sections) {
  const all = new Map(); let bad = 0, n = 0;
  for (const s of sections) all.set(s.name, (all.get(s.name) || []).concat(s.lines));
  for (const [name, lines] of [...all].sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10))) {
    console.log('\n' + name);
    for (const l of lines) { if (l.ok === undefined) { console.log('        ' + l.what); continue; } n++; if (!l.ok) bad++; console.log((l.ok ? '  ok    ' : '  FAIL  ') + l.what + (l.ok ? '' : '\n          ' + l.detail)); }
  }
  return { bad, n };
}
/** Run one part in a child process and hand back what it found. A crash is a failure, never a silence. */
const child = part => new Promise(done => {
  const p = spawn(process.execPath, [__filename, part, '--json'], { stdio: ['ignore', 'pipe', 'pipe'] }); let text = '', err = '';
  p.stdout.on('data', d => { text += d; }); p.stderr.on('data', d => { err += d; });
  p.on('close', code => { try { done(JSON.parse(text)); } catch { done({ crash: part + ' ended with code ' + code + ': ' + (err || text).trim().split('\n').slice(0, 6).join(' | ') }); } });
});
async function main() {
  const t0 = Date.now(), queue = BOTS.concat(LIST), got = {};
  await Promise.all(Array.from({ length: Math.min(8, os.cpus().length) }, async () => { while (queue.length) { const part = queue.shift(); got[part] = await child(part); } }));
  const parts = [...LIST, ...BOTS].map(k => got[k]), crashes = parts.filter(r => r.crash);
  gate(BOTS.map(k => got[k]).filter(r => !r.crash));
  if (crashes.length) { section('99. Parts that crashed'); for (const r of crashes) assert(false, r.crash); }
  const { bad, n } = show(LIST.filter(k => !got[k].crash).flatMap(k => got[k]).concat(out));
  console.log('\n' + (bad ? 'SMOKE FAILED: ' + bad + ' of ' + n + ' checks failed' : 'SMOKE PASSED: ' + n + ' checks') + ' in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  process.exitCode = bad ? 1 : 0;
}
const only = process.argv[2];
if (!only) main();
else {
  const [name, a, b] = only.split(':');
  const r = name === 'bot' ? bot(a, +b) : (PARTS[name](a), out);
  if (process.argv[3] === '--json') process.stdout.write(JSON.stringify(r)); else if (name === 'bot') console.log(r); else process.exitCode = show(out).bad ? 1 : 0;
}

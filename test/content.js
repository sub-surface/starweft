/* The parts of smoke.js that read the game instead of playing it: source rules,
   the script manifest, and the integrity of every table and template. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), inspector = require('inspector');
const { ROOT, SIM, manifest, load } = require('./load.js'), { play } = require('./bot.js');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const some = (list, n = 4) => list.slice(0, n).join('; ') + (list.length > n ? '; and ' + (list.length - n) + ' more' : '');
/** The global object of the context a simulation was loaded into. */
const realm = G => G.Game.tick.constructor('return this')();

/** Source with comments, strings and regexes blanked, so a window in a story is not a window. */
function bare(src) {
  let out = '', i = 0;
  while (i < src.length) {
    const c = src[i], two = src.slice(i, i + 2);
    if (two === '//') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (two === '/*') { i = src.indexOf('*/', i) + 2; continue; }
    if (c === '\'' || c === '"' || c === '`' || (c === '/' && /(^|[(,=:[!&|?{};+\-*%~^<>]|\breturn)$/.test(out.trimEnd().slice(-8)))) {
      let j = i + 1, set = false;
      for (; j < src.length && (src[j] !== c || set); j++) { if (src[j] === '\\') j++; else if (c === '/' && src[j] === '[') set = true; else if (src[j] === ']') set = false; }
      out += '""'; i = j + 1; continue;
    }
    out += c; i++;
  }
  return out;
}

// ------------------------------------------------------------ 6. a closed world
function closed({ section, assert, note }) {
  section('6. The simulation is closed: no clock, no dice but its own, no browser');
  const banned = /\b(Math\s*\.\s*random|Date|performance|crypto|window|document|navigator|localStorage|sessionStorage|setTimeout|setInterval|requestAnimationFrame|fetch|require|process|globalThis)\b/g, found = [];
  for (const f of SIM) for (const m of bare(read(f)).matchAll(banned)) found.push(f + ' uses ' + m[1]);
  assert(!found.length, 'no simulation file names a clock, a die or a browser object', some(found));
  // The words could be spelled some other way, so take the things themselves away and play.
  const G = load(), g = realm(G);
  g.Math.random = () => { throw new Error('Math.random was called'); };
  g.Date = new Proxy(function () {}, { construct() { throw new Error('new Date was called'); }, get() { throw new Error('Date was read'); }, apply() { throw new Error('Date was called'); } });
  let trouble = '', t = 0;
  try { for (const strand of ['trade', 'explore', 'combat']) t += play(G, { seed: 'closed' }, strand, 1500).s.t; } catch (e) { trouble = e.stack.split('\n').slice(0, 3).join(' '); }
  assert(!trouble && t > 3000, 'three runs play with Math.random and Date rigged to throw', trouble || 'only ' + t + ' ticks');
  const seen = ['window', 'document', 'localStorage', 'performance'].filter(k => g[k] !== undefined);
  assert(!seen.length, 'those runs had no window, document, storage or timer to use', seen.join(', '));
  note(SIM.length + ' files read, ' + t + ' ticks played');
}

// ------------------------------------------------------------- 10. the manifest
function scripts({ section, assert }) {
  section('10. index.html is the one manifest, and one file is one module');
  const list = manifest(), files = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f), html = read('index.html');
  const wrong = files.filter(f => list.filter(x => x === f).length !== 1).concat(list.filter(f => !files.includes(f)));
  assert(!wrong.length, 'every js file is loaded exactly once', some(wrong));
  assert((html.match(/<script\b/g) || []).length === list.length, 'index.html has no other script, inline or remote');
  assert(list.slice(0, SIM.length).join() === SIM.join(), 'the simulation loads first, in the order test/load.js uses', list.slice(0, SIM.length).join(' '));
  // Ask the engine what each file declares. This does not care how the source is laid out.
  const talk = new inspector.Session(), names = {}, odd = []; let id = 0;
  talk.connect();
  talk.on('Runtime.executionContextCreated', m => { id = m.params.context.id; });
  talk.post('Runtime.enable');
  for (const f of files) {
    const ctx = vm.createContext({}), before = Object.keys(ctx).join();
    try { vm.runInContext(read(f), ctx, { filename: f }); } catch (e) { if (e.name === 'SyntaxError') odd.push(f + ': ' + e.message); } // names exist even when the file needs its neighbours to run
    talk.post('Runtime.globalLexicalScopeNames', { executionContextId: id }, (e, r) => { names[f] = e ? [] : r.names; });
    const n = names[f], extra = Object.keys(ctx).join() !== before;
    if (n.length !== 1 || extra || !new RegExp('\\bconst\\s+' + n[0] + '\\s*=').test(bare(read(f)))) odd.push(f + ' declares ' + (n.join(', ') || 'nothing') + (extra ? ' and leaks a global' : ''));
  }
  talk.disconnect();
  assert(!odd.length, 'every js file declares exactly one top-level const and leaks nothing', some(odd));
  assert(SIM.map(f => names[f][0]).join() === Object.keys(load()).join(), 'test/load.js exports each of those modules');
}

// ------------------------------------------------------------- 9. the words
/** What each call site passes. A token outside this list would be deleted from the sentence without a word. */
const VARS = ['SYS', 'BODY', 'PORT', 'SHIP', 'CAPTAIN', 'WHO', 'FACTION', 'GOOD', 'FRAY', 'PET', 'SECTOR'];
const LINE_VARS = { greet: ['NAME'], greetFriend: ['NAME'], greetFoe: ['NAME'], gossipPrice: ['GOOD', 'PORT', 'SYS'], gossipDanger: ['SYS'], gossipFray: ['SYS', 'FRAY'], gossipSite: ['BODY', 'SYS'], pet: ['PET', 'FOOD'] };
const NEWS_VARS = { recovered: ['SYS', 'PORT'], silent: ['SYS', 'PORT'], hauler: ['GOOD', 'PORT', 'SYS'], patrolWin: ['SYS', 'NAME', 'FACTION'], raid: ['SYS', 'NAME', 'GOOD', 'FACTION'], whale: ['SYS'], idle: ['SYS', 'PORT', 'NAME'], flipped: ['SYS', 'FACTION'], founded: ['SYS', 'PORT'] };
const JOBS = ['haul', 'relief', 'passage', 'survey', 'recover', 'bounty', 'purge'], STRANDS = ['trade', 'explore', 'combat'];

/** Every string in a table, with the path to it. */
function* strings(o, at) { if (typeof o === 'string') yield [at, o]; else if (o && typeof o === 'object') for (const k of Object.keys(o)) yield* strings(o[k], at + '.' + k); }

function tables({ section, assert, note }) {
  section('9. Content integrity: every id exists, every line can be said, every choice resolves');
  const G = load(), { D, Atlas, Stories, Game, Paths, Fray, Battle, Jobs, Story } = G, bad = [];
  const all = manifest().map(f => bare(read(f)).length && read(f)).join('\n'), sim = SIM.map(read).join('\n');
  const is = (table, id, where) => { if (!(Array.isArray(table) ? table.includes(id) : Object.prototype.hasOwnProperty.call(table, id))) bad.push(where + ' names ' + id); };
  const keys = (table, o, where) => { for (const k of Object.keys(o || {})) is(table, k, where); };
  const each = (table, fn) => { for (const [id, d] of Object.entries(table)) fn(d, id); };
  // --- rules
  each(D.GOODS, (d, id) => (d.illegal || []).forEach(f => is(D.FACTIONS, f, 'good ' + id)));
  each(D.HULLS, (d, id) => { is(STRANDS, d.line, 'hull ' + id); is(STRANDS, d.rank[0], 'hull ' + id); });
  each(D.MODULES, (d, id) => is(STRANDS, d.strand, 'module ' + id));
  each(D.PORTS, (d, id) => { keys(D.GOODS, d.makes, 'port ' + id); keys(D.GOODS, d.eats, 'port ' + id); is(Atlas.NAMES.port, id, 'port names'); });
  each(D.FACTIONS, (d, id) => d.likes.forEach(g => is(D.GOODS, g, 'faction ' + id)));
  each(D.BODIES, (d, id) => d.goods.forEach(g => is(D.GOODS, g, 'body ' + id)));
  each(D.ARCHETYPES, (d, id) => { is(STRANDS, d.strand, 'archetype ' + id); is(D.HULLS, d.hull, 'archetype ' + id); keys(D.GOODS, d.cargo, 'archetype ' + id); });
  each(D.NODES, (d, id) => is(STRANDS, d.strand, 'node ' + id));
  each(D.CHARTERS, (d, id) => is(STRANDS.concat('any'), d.strand, 'charter ' + id));
  for (const k of D.KNOTS) { is(Game.STATS, k.stat, 'knot ' + k.id); is(STRANDS, k.strand, 'knot ' + k.id); if (!D.ACTS[k.act]) bad.push('knot ' + k.id + ' names act ' + k.act); }
  for (const a of D.ACTS) { const n = D.KNOTS.filter(k => k.act === a.id).length; if (a.need > n) bad.push('act ' + a.id + ' needs ' + a.need + ' knots of ' + n); }
  for (const k of D.LEVEL_STATS) is(Game.STATS, k, 'LEVEL_STATS');
  // --- the world
  const epochs = Atlas.EPOCHS.map(e => e.id), cast = Atlas.CAST.map(c => c.id), sysTraits = Atlas.SYS_TRAITS.map(t => t.id), bodyTraits = Atlas.BODY_TRAITS.map(t => t.id);
  for (const f of Atlas.FRAGMENTS) is(epochs, f.epoch, 'fragment ' + f.id);
  for (const c of Atlas.CAST) is(D.FACTIONS, c.faction, 'cast ' + c.id);
  for (const y of Atlas.STARS) { is(D.STARS, y.star, 'star ' + y.name); if (y.star2) is(D.STARS, y.star2, 'star ' + y.name); }
  for (const t of Atlas.SYS_TRAITS) { (t.stars || []).forEach(k => is(D.STARS, k, 'trait ' + t.id)); if (t.fx && t.fx.site) is(Atlas.SITES, t.fx.site, 'trait ' + t.id); }
  for (const t of Atlas.BODY_TRAITS) t.types.forEach(k => is(D.BODIES, k, 'trait ' + t.id));
  each(Atlas.SITES, (d, id) => d.types.forEach(k => is(D.BODIES, k, 'site ' + id)));
  for (const b of Atlas.SOL.bodies) { is(D.BODIES, b.type, b.name); if (b.trait) is(bodyTraits, b.trait, b.name); if (b.port) is(D.PORTS, b.port.kind, b.name); b.sites.forEach(x => is(Atlas.SITES, x.kind, b.name)); }
  // --- the stories
  const events = Stories.EVENTS.map(e => e.id), scenes = Stories.VIGNETTES.concat(Object.values(Stories.LETTERS)), set = new Set();
  for (const e of Stories.EVENTS) {
    if (!/^(galaxy|sector|sys(:(empty|danger|giant|border))?|port(:(unhappy|happy))?)$/.test(e.target)) is(D.PORTS, e.target.replace('port:', ''), 'event ' + e.id);
    keys(D.GOODS, e.fx.eq, 'event ' + e.id); if (e.fx.job) is(JOBS, e.fx.job, 'event ' + e.id); if (e.strand) is(STRANDS.concat('any'), e.strand, 'event ' + e.id);
    if (e.fx.spawn) is(['hauler', 'patrol', 'pirate', 'pilgrim', 'colonist', 'captain', 'whale', 'frayling'], e.fx.spawn.kind, 'event ' + e.id);
    if (e.fx.onEnd) is(['nova', 'found', 'flip', 'boom', 'calm'], e.fx.onEnd, 'event ' + e.id);
  }
  for (const v of scenes) {
    is(cast.concat('captain', 'contact', 'drifter', 'pirate', 'pilgrim', 'child', 'keeper'), v.who, 'scene ' + v.id);
    if (v.where.startsWith('site:')) is(Atlas.SITES, v.where.slice(5), 'scene ' + v.id); else is(['arrive', 'lane', 'port', 'orbit', 'letter'], v.where, 'scene ' + v.id);
    if (!v.choices.some(c => !c.need && !(c.ok.fx && (c.ok.fx.take || c.ok.fx.credits < 0)))) bad.push('scene ' + v.id + ' has no free choice, so it could stop the clock for good');
    for (const c of v.choices) {
      if ((c.odds !== undefined) !== !!c.bad) bad.push('scene ' + v.id + ': odds and a bad outcome go together');
      if (c.skill) is(STRANDS, c.skill, 'scene ' + v.id);
      if (c.need) { keys(D.FACTIONS, c.need.rep, 'scene ' + v.id); if (c.need.hull) is(D.HULLS, c.need.hull, 'scene ' + v.id); }
      for (const o of [c.ok, c.bad]) if (o && o.fx) {
        const w = 'scene ' + v.id; keys(D.GOODS, o.fx.give, w); keys(D.GOODS, o.fx.take, w); keys(D.FACTIONS, o.fx.rep, w); keys(STRANDS, o.fx.xp, w);
        if (o.fx.battle) is(D.FOES, o.fx.battle, w); if (o.fx.job) is(JOBS, o.fx.job, w); if (o.fx.event) is(events, o.fx.event, w); if (o.fx.flag) set.add(o.fx.flag);
      }
    }
  }
  for (const [name, list] of Object.entries({ event: events, scene: scenes.map(v => v.id), knot: D.KNOTS.map(k => k.id), fragment: Atlas.FRAGMENTS.map(f => f.id), cast, 'system trait': sysTraits, 'world trait': bodyTraits })) if (new Set(list).size !== list.length) bad.push('two of one ' + name + ' id');
  for (const k of Object.keys(Atlas.SITES)) if (k !== 'nest' && !scenes.some(v => v.where === 'site:' + k)) bad.push('nothing can happen at a ' + k);
  for (const m of read('js/stories.js').matchAll(/\bsince\(\s*\w+\s*,\s*'(\w+)'/g)) if (!set.has(m[1])) bad.push('a scene waits for the flag ' + m[1] + ', which nothing sets');
  each(Stories.LINES, (pool, topic) => { for (const k of Object.keys(pool)) if (k !== 'any' && !D.FACTIONS[k] && !new RegExp('\\b' + k + '\\b').test(sim)) bad.push('lines ' + topic + ' has an unknown voice ' + k); if (!(pool.any || []).length) bad.push('lines ' + topic + ' has no common line'); });
  for (const st of Story.STEPS) is(Stories.TUTORIAL_LINES, st.id, 'tutorial');
  for (const e of Stories.ENDINGS) { is(STRANDS, e.need, 'ending ' + e.id); for (const k of STRANDS) is(e.text, k, 'ending ' + e.id); }
  assert(!bad.length, 'every id named in a table exists', some(bad, 8));
  // A modifier is an id too: granting one that no code reads is a promise nobody keeps.
  const dead = [], uses = new Set([...all.matchAll(/\b(?:mod\(\s*[\w.]+\s*,|m\()\s*'(\w+)'/g)].map(m => m[1]));
  for (const t of ['NODES', 'CHARTERS', 'CONDITIONS', 'PRESSURES', 'ARCHETYPES']) each(D[t], (d, id) => { for (const k of Object.keys(d.mods)) if (!uses.has(k)) dead.push(d.name + ' (' + t + '.' + id + ') grants ' + k); });
  assert(!dead.length, 'every modifier a perk grants is read by some rule', some(dead));

  // --- the text itself. `icon` fields hold real glyphs on purpose; nothing else may.
  const said = [], every = [...Object.entries({ D, Atlas, Stories, 'Paths.INFO': Paths.INFO, 'Fray.TEMPERS': Fray.TEMPERS, 'Battle.COMMANDS': Battle.COMMANDS, 'Jobs.KINDS': Jobs.KINDS, 'Story.STEPS': Story.STEPS, 'Story.PIECES': Story.PIECES })].flatMap(([n, o]) => [...strings(o, n)]);
  for (const [at, text] of every) if (!at.endsWith('.icon') && /[^\x20-\x7e\n]/.test(text)) said.push(at);
  assert(!said.length, 'every player-facing string in the tables is ASCII', some(said));
  const raw = manifest().filter(f => /[^\x00-\x7e]/.test(read(f).replace(/\bicon:\s*(['"])(?:(?!\1).)*\1/g, '')));
  assert(!raw.length, 'every source file is ASCII outside its icon fields', some(raw));
  const holes = [], check = (at, text, allow) => { for (const m of text.matchAll(/\{(\w*)\}?/g)) if (!m[0].endsWith('}') || !allow.includes(m[1])) holes.push(at + ' ' + m[0]); };
  for (const [at, text] of every) {
    const p = at.split('.');
    check(at, text, p[0] !== 'Stories' ? (at.startsWith('Atlas.NAMES.port') ? ['B'] : []) : p[1] === 'LINES' ? LINE_VARS[p[2]] || [] : p[1] === 'NEWS' ? NEWS_VARS[p[2]] || [] : p[1] === 'TUTORIAL_LINES' ? [] : VARS);
  }
  assert(!holes.length, 'every {TOKEN} in a template is one its call site fills', some(holes));
  note(every.length + ' strings, ' + events.length + ' events, ' + scenes.length + ' scenes');
  said.length = 0;
  return enact({ assert, note });
}

/** Say every scene out loud in a real run, take every choice both ways, and start and finish every event. */
function enact({ assert, note }) {
  const G = load(), { D, Stories, Game, World, Fleet, Eco, U, Atlas } = G, blank = [], stuck = [], broken = []; let n = 0;
  const fill = U.fill;
  U.fill = (text, vars) => { for (const m of text.matchAll(/\{(\w+)\}/g)) if (!vars[m[1]]) blank.push(m[0] + ' in "' + text.slice(0, 50) + '"'); return fill(text, vars); };
  const base = Game.newGame({ mode: 'free', tutorial: false, seed: 'stage', conditions: ['fatPurse'] }); base.pending = []; base.story.act = 2;
  const spot = where => {
    const kind = where.startsWith('site:') ? where.slice(5) : '', y = base.systems.find(o => o.id === base.home), port = y.bodies.find(b => b.port), dig = y.bodies.find(b => !b.port) || port;
    return kind ? { body: dig.id, site: 0, kind } : { body: where === 'port' ? port.id : where === 'orbit' ? dig.id : -1, site: -1 };
  };
  for (const v of Stories.VIGNETTES.concat(Object.values(Stories.LETTERS))) v.choices.forEach((c, i) => {
    const seen = new Set();
    for (let go = 0; go < 80 && seen.size < (c.bad ? 2 : 1); go++) {
      const s = JSON.parse(JSON.stringify(base)), x = s.ships[0], at = spot(v.where), need = Object.assign({}, c.need), fx = c.ok.fx || {};
      s.rng = U.hash(v.id + i + go); s.credits = 5000; s.t = 3000;
      if (at.kind) Eco.body(s, at.body).sites = [{ kind: at.kind, name: Atlas.SITES[at.kind].name, done: false }];
      if (at.body >= 0) x.at = x.dest = at.body;
      x.cargo = {}; for (const g of Object.keys(fx.take || {})) Fleet.load(s, x, g, fx.take[g]);
      for (const f of Object.keys(need.rep || {})) s.rep[f] = 100;
      if (need.hull) x.hull = need.hull; if (need.guns) x.hull = 'corvette'; if (need.pet) World.befriend(s, G.Gen.critter(s));
      const ctx = { sys: x.sys, body: at.body, ship: x.id, npc: null, site: at.site };
      World.present(s, v, ctx);
      const vars = World.vars(s, ctx); for (const t of [v.title, v.text, c.label]) U.fill(t, vars); // as scenes.js does
      const r = Game.act.choose(s, i), p = s.pending[0];
      if (!r.ok) { stuck.push(v.id + ' choice ' + i + ': ' + r.msg); break; }
      if (!p.result || !p.result.text) { stuck.push(v.id + ' choice ' + i + ' says nothing'); break; }
      seen.add(p.result.good); n++;
      Game.act.choose(s, 0);
      if (s.pending[0] === p) stuck.push(v.id + ' choice ' + i + ' never closes');
      if (go === 0) { s.pending = []; for (let k = 0; k < 12; k++) { s.pending = []; Game.tick(s); } }
      const no = Game.validate(s); if (no.length) broken.push(v.id + ' choice ' + i + ': ' + no[0]);
    }
    if (c.bad && seen.size === 1) stuck.push(v.id + ' choice ' + i + ' only ever goes one way');
  });
  assert(!stuck.length, 'every choice in every scene can be taken, both ways, and closes (' + n + ' tries)', some(stuck));
  for (const e of Stories.EVENTS) {
    const s = JSON.parse(JSON.stringify(base)), kind = e.target.startsWith('port:') ? e.target.slice(5) : '';
    const body = e.target.startsWith('port') ? s.ports.find(id => !D.PORTS[kind] || Eco.port(s, id).kind === kind) : -1, sys = body >= 0 ? body >> 4 : s.systems.find(y => y.id !== s.home && y.bodies.length && !y.bodies.some(b => b.port)).id;
    if (body === undefined || !World.begin(s, e.id, sys, body)) { broken.push('event ' + e.id + ' cannot begin'); continue; }
    U.fill(e.body, World.vars(s, { sys, body, ship: -1, npc: null, site: -1 })); // as panels.js does
    s.events[0].until = s.t + 20;
    for (let k = 0; k < 30; k++) { s.pending = []; Game.tick(s); }
    if (s.events.some(o => o.def === e.id && o.from === base.t)) broken.push('event ' + e.id + ' never ends');
    const no = Game.validate(s); if (no.length) broken.push('event ' + e.id + ': ' + no[0]);
  }
  assert(!broken.length, 'every scene and event leaves a valid run behind it', some(broken));
  assert(!blank.length, 'no line was spoken with a {TOKEN} missing or empty', some([...new Set(blank)]));
  U.fill = fill;
}

module.exports = { read, realm, some, closed, scripts, tables };

/* STARWEFT npc.js - everyone else. Haulers that really move goods, pirates that
   really wait in lanes, patrols that hunt them, whales, and people who remember
   you. The galaxy runs whether or not you are looking. DOM-free. */
// @ts-check

const Npc = (() => {
  const SPEED = {
    hauler: 0.9,
    patrol: 1.25,
    pirate: 1.1,
    pilgrim: 0.8,
    colonist: 0.8,
    captain: 1.15,
    whale: 0.4,
    frayling: 0.55,
  };
  const REGULARS = 10;

  // -------------------------------------------------------------------- people
  /** @param {State} s @param {string} id @returns {Npc | null} */
  function get(s, id) {
    return s.npcs[id] || null;
  }
  /** Whoever answers the dock radio at a settlement. Invented on first contact,
   *  always the same person for the same world.
   *  @param {State} s @param {number} body @returns {Npc} */
  function contact(s, body) {
    const id = 'c' + body;
    if (s.npcs[id]) return s.npcs[id];
    const r = U.stream(Eco.body(s, body).seed ^ 0x51ab),
      N = Atlas.NAMES;
    return (s.npcs[id] = make(id, U.pick(r, N.first) + ' ' + U.pick(r, N.last), 'contact', s.systems[body >> 4].owner, body, r));
  }
  /** @param {string} id @param {string} name @param {NpcRole} role @param {FactionId} faction @param {number} home @param {Rng} r @returns {Npc} */
  function make(id, name, role, faction, home, r) {
    return {
      id,
      name,
      pronoun: U.pick(r, /** @type {Array<Npc['pronoun']>} */ (['she', 'he', 'they'])),
      role,
      faction,
      trait: U.pick(r, Atlas.NAMES.traits).id,
      seed: Math.floor(U.rnd(r) * 4294967296),
      bond: 0,
      met: 0,
      alive: true,
      home,
      craft: -1,
      memory: [],
    };
  }
  /** @param {State} s @param {Npc} n @param {number} by @param {string} [why] @returns {void} */
  function bond(s, n, by, why) {
    n.bond = U.clamp(n.bond + by, -100, 100);
    if (why) {
      n.memory.push({ t: s.t, text: why });
      if (n.memory.length > 6) n.memory.shift();
    }
  }
  /** @param {State} s @param {Npc | null} n @param {LineTopic} topic @param {Record<string, string>} [vars] @returns {string} */
  function line(s, n, topic, vars = {}) {
    const pool = Stories.LINES[topic],
      own = n ? (pool[n.trait] || []).concat(pool[n.faction] || []) : [];
    const from = own.length && U.chance(s, 0.6) ? own : pool.any;
    return U.fill(U.pick(s, from), vars);
  }

  /** A conversation. Gossip is always true, and always about somewhere real.
   *  @param {State} s @param {Npc} n @param {number} sys where it happens @returns {Result} */
  function talk(s, n, sys) {
    const first = n.met === 0,
      fresh = first || s.t - n.met > 70,
      charm = 1 + Math.max(0, ...s.ships.filter(x => x.sys === sys && !x.leg).map(x => Fleet.stats(s, x).charm));
    const hello = line(s, n, n.bond >= 25 ? 'greetFriend' : n.bond <= -20 ? 'greetFoe' : 'greet', { NAME: n.name });
    n.met = s.t || 1;
    if (!fresh) return { ok: true, say: { npc: n.id, text: line(s, n, 'bye', { NAME: n.name }) } };
    bond(s, n, 3 * charm, first ? 'You introduced yourself.' : undefined);
    return {
      ok: true,
      say: {
        npc: n.id,
        text: hello + ' ' + gossip(s, n, sys, s.systems[sys].bodies.some(b => b.port?.works.includes('teahouse')) ? 6 : 1),
      },
    };
  }
  /** @param {State} s @param {Npc} n @param {number} sys @param {number} tries over tea, people keep going until they think of something @returns {string} */
  function gossip(s, n, sys, tries) {
    let news = '';
    const d = U.hops(s.systems, [sys]),
      near = s.ports.filter(id => {
        const p = Eco.port(s, id);
        return p && d[id >> 4] <= 5 && d[id >> 4] >= 1 && s.systems[id >> 4].known >= 1;
      });
    const roll = U.rnd(s);
    if (roll < 0.45 && near.length) {
      // Name the best price around for something this place makes.
      let best = null;
      for (const id of near)
        for (const g of D.GOOD_IDS) {
          if (D.GOODS[g].cls === 'rare') continue;
          const m = Eco.curve(Eco.fill(/** @type {Port} */ (Eco.port(s, id)), g));
          if (!best || m > best.m) best = { id, g, m };
        }
      if (best) {
        const p = /** @type {Port} */ (Eco.port(s, best.id));
        Eco.note(s, p, best.id);
        news = line(s, n, 'gossipPrice', {
          GOOD: D.GOODS[best.g].name.toLowerCase(),
          PORT: p.name,
          SYS: s.systems[best.id >> 4].name,
        });
      }
    } else if (roll < 0.62) {
      const c = s.crafts.find(x => x.kind === 'pirate' && d[x.sys] >= 0 && d[x.sys] <= 4);
      if (c) {
        s.systems[c.sys].known = /** @type {Sys['known']} */ (Math.max(1, s.systems[c.sys].known));
        news = line(s, n, 'gossipDanger', { SYS: s.systems[c.sys].name });
      }
    } else if (roll < 0.76 && s.fray.on && s.fray.next) {
      s.fray.next.told = true;
      news = line(s, n, 'gossipFray', { SYS: s.systems[s.fray.next.to].name, FRAY: s.fray.name });
    } else {
      const spot = s.systems
        .filter(y => d[y.id] >= 1 && d[y.id] <= 4 && y.known <= 2)
        .flatMap(y => y.bodies.filter(b => !b.scan && b.sites.some(x => !x.done)))[0];
      if (spot) {
        const y = s.systems[spot.id >> 4];
        if (!y.known) y.known = 1;
        news = line(s, n, 'gossipSite', { BODY: spot.name, SYS: y.name });
      }
    }
    return news || (tries > 1 ? gossip(s, n, sys, tries - 1) : line(s, n, 'gossipNothing'));
  }
  /** Sound the horn. Anyone in the system may answer. @param {State} s @param {Ship} ship @returns {Result} */
  function honk(s, ship) {
    Game.signal({ cue: 'honk' });
    const c = s.crafts.find(x => x.sys === ship.sys && !x.leg && x.kind !== 'frayling');
    if (!c) return { ok: true, msg: 'Honk.' };
    if (c.kind === 'whale') {
      Game.signal({ cue: 'whale' });
      return { ok: true, msg: 'The whale considers this. The whale honks back.' };
    }
    const n = c.npc ? s.npcs[c.npc] : null;
    if (n && s.t - (s.seen['honk' + n.id] ?? -999) > 200) {
      s.seen['honk' + n.id] = s.t;
      bond(s, n, 1);
    }
    return { ok: true, msg: c.name + ': "' + line(s, n, 'honk') + '"' };
  }

  // ------------------------------------------------------------------- traffic
  /** Ports within a hauler's horizon of a system. The lane graph changes only
   *  when somebody weaves or founds, so this is cached per galaxy.
   *  @type {WeakMap<Sys[], Map<string, number[]>>} */
  const nearCache = new WeakMap();
  /** @param {State} s @param {number} sys @returns {number[]} */
  function nearPorts(s, sys) {
    let m = nearCache.get(s.systems);
    if (!m) nearCache.set(s.systems, (m = new Map()));
    const key = sys + ':' + s.ports.length + ':' + s.lanes.length;
    let list = m.get(key);
    if (!list) {
      const d = U.hops(s.systems, [sys]);
      m.set(key, (list = s.ports.filter(id => d[id >> 4] >= 0 && d[id >> 4] <= 5)));
    }
    return list;
  }
  /** @param {State} s @param {CraftKind} kind @param {number} sys @param {Partial<Craft>} [more] @returns {Craft} */
  function spawn(s, kind, sys, more = {}) {
    /** @type {Craft} */
    const c = Object.assign(
      {
        id: s.nextId++,
        kind,
        faction: s.systems[sys].owner,
        name: kind === 'whale' ? 'A whale' : U.pick(s, Atlas.NAMES.craft),
        npc: null,
        foe: null,
        sys,
        leg: null,
        path: [],
        dest: -1,
        wait: U.int(s, 2, 30),
        good: null,
        n: 0,
        hp: 1,
        hue: U.int(s, 0, 359),
      },
      more,
    );
    s.crafts.push(c);
    return c;
  }
  /** Distance from the player's concerns; most of the galaxy's life happens near them.
   *  @param {State} s @returns {Int32Array} */
  function interest(s) {
    return U.hops(s.systems, [...new Set([s.home, ...s.ships.map(x => x.sys)])]);
  }

  /** @param {State} s @returns {void} */
  function populate(s) {
    const d = interest(s),
      T = D.TUNE,
      count = /** @type {Partial<Record<CraftKind, number>>} */ ({});
    for (const c of s.crafts) count[c.kind] = (count[c.kind] || 0) + 1;
    const live = s.ports.filter(id => Eco.port(s, id));
    if (!live.length) return;
    const want = Math.min(T.craftMax, 12 + live.length * T.craft);
    const near = /** @param {number} sys */ sys => (d[sys] < 0 ? 0.1 : d[sys] <= 7 ? 1.6 : 0.6);
    const some = () => /** @type {number} */ (U.weighted(s, live, id => near(id >> 4)));
    for (let i = 0; i < 4 && (count.hauler || 0) + i < want * 0.72; i++) {
      const at = some();
      spawn(s, 'hauler', at >> 4, { dest: at });
    }
    if ((count.patrol || 0) < want * 0.13) {
      const at = U.weighted(
        s,
        live,
        id =>
          ({ vigil: 3, helix: 1.4, mariners: 1.2, synod: 0.6, farspun: 0.6, free: 0.25, severed: 0 })[s.systems[id >> 4].owner] *
          near(id >> 4),
      );
      if (at) spawn(s, 'patrol', at >> 4, { dest: at });
    }
    if ((count.pilgrim || 0) < want * 0.09) {
      const at = some();
      spawn(s, 'pilgrim', at >> 4, { dest: at, faction: 'synod' });
    }
    if ((count.whale || 0) < 1 + s.systems.length / 120 && U.chance(s, 0.1))
      spawn(
        s,
        'whale',
        (U.weighted(s, s.systems, y => 1 + 12 * (Atlas.SYS_TRAITS.find(t => t.id === y.trait)?.fx.whales || 0)) || s.systems[0])
          .id,
      );
    if (s.story.act === 0) return;
    const menace = s.systems.reduce((t, y) => t + World.danger(s, y.id), 0);
    const cap =
      (2 + menace * 0.14) *
      Math.max(0.2, 1 + Paths.mod(s, 'pirates')) *
      Math.min(1, 0.35 + (s.t - s.story.actStart) / 900 + s.story.act * 0.15);
    if ((count.pirate || 0) < cap && s.t % T.pirateEvery < 10) {
      const lair = U.weighted(s, s.systems, y =>
        y.id === s.home || World.warded(s, y.id) || d[y.id] <= 0
          ? 0
          : Math.pow(World.danger(s, y.id), 1.4) * (d[y.id] <= 6 ? 2.2 : 0.5),
      );
      if (lair) {
        const age = U.clamp(Paths.totalRank(s) / 9 + s.t / 9000, 0, 1),
          foe = /** @type {FoeId} */ (
            U.chance(s, age * 0.3) ? 'privateer' : U.chance(s, 0.15 + age * 0.6) ? 'raider' : 'corsair'
          );
        spawn(s, 'pirate', lair.id, { faction: 'severed', foe, hue: 8, wait: U.int(s, 60, 200) });
      }
    }
  }

  /** @param {State} s @param {Craft} c @param {number} dest body @returns {void} */
  function send(s, c, dest) {
    const path = U.route(s.systems, c.sys, dest >> 4, null);
    if (!path) {
      c.wait = 40;
      return;
    }
    c.dest = dest; c.path = path.slice(1);
    step(s, c);
  }
  /** @param {State} s @param {Craft} c @returns {void} */
  function step(s, c) {
    const next = c.path.shift();
    if (next === undefined) {
      c.leg = null; c.wait = U.int(s, 10, 36);
      return;
    }
    const a = s.systems[c.sys],
      b = s.systems[next];
    c.leg = {
      kind: 'lane',
      from: c.sys,
      to: next,
      t: 0,
      dur: Math.max(4, Math.round(U.dist(a, b) / (SPEED[c.kind] * World.speed(s, c.sys, next)))),
    };
    if (c.kind === 'hauler') {
      const l = Fleet.lane(s, c.sys, next);
      if (l) l.flow = Math.min(60, l.flow + 1);
    }
  }
  /** @param {State} s @param {Craft} c @returns {void} */
  function decide(s, c) {
    const near = nearPorts(s, c.sys),
      sys = s.systems[c.sys];
    if (c.kind === 'hauler' || c.kind === 'captain') {
      if (c.good && c.dest >= 0 && c.dest >> 4 === c.sys) {
        const p = Eco.port(s, c.dest);
        if (p) {
          p.stock[c.good] = Math.min(p.cap[c.good], p.stock[c.good] + c.n);
          if (sys.known >= 2 && U.chance(s, 0.03))
            News.say(s, 'hauler', 'good', { GOOD: D.GOODS[c.good].name.toLowerCase(), PORT: p.name, SYS: sys.name }, c.sys);
        }
        c.good = null; c.n = 0;
      }
      const here = sys.bodies.filter(b => Eco.port(s, b.id));
      if (here.length && near.length) {
        const from = U.pick(s, here).id;
        let best = null,
          to = -1;
        for (let i = 0; i < 9; i++) {
          const q = U.pick(s, near);
          if (q === from || s.systems[q >> 4].fray > 50) continue;
          const t = Eco.bestTrade(s, from, q, 24);
          if (t && (!best || t.profit > best.profit)) {
            best = t;
            to = q;
          }
        }
        if (best && best.profit > 20) {
          const p = /** @type {Port} */ (Eco.port(s, from));
          p.stock[best.good] = Math.max(0, p.stock[best.good] - best.n);
          c.good = best.good; c.n = best.n;
          send(s, c, to);
          return;
        }
      }
      if (near.length) send(s, c, U.pick(s, near));
      else c.wait = 50;
      return;
    }
    if (c.kind === 'patrol') {
      const prey = s.crafts.find(x => x.kind === 'pirate' && !x.npc && x.sys === c.sys && !x.leg); // wanted outlaws are yours to find
      if (prey) {
        if (U.chance(s, 0.4)) {
          remove(s, prey);
          if (sys.known >= 2)
            News.say(s, 'patrolWin', 'good', { SYS: sys.name, NAME: prey.name, FACTION: D.FACTIONS[c.faction].name }, c.sys);
        } else if (U.chance(s, 0.25)) {
          remove(s, c);
          return;
        }
        c.wait = 20;
        return;
      }
    }
    if (c.kind === 'pirate') {
      const prey = s.crafts.find(x => (x.kind === 'hauler' || x.kind === 'captain') && x.sys === c.sys && !x.leg && x.good);
      if (prey && prey.good && U.chance(s, 0.5)) {
        const lost = D.GOODS[prey.good].name.toLowerCase();
        prey.good = null;
        prey.n = 0;
        prey.wait = 30;
        if (sys.known >= 2 && U.chance(s, 0.4))
          News.say(s, 'raid', 'bad', { SYS: sys.name, NAME: prey.name, GOOD: lost, FACTION: D.FACTIONS.severed.name }, c.sys);
      }
      if (c.npc) {
        c.wait = 120;
        return;
      } // a wanted outlaw keeps to its haunt
      const lanes = sys.links.filter(n => n !== s.home && !World.warded(s, n) && s.systems[n].fray < 60);
      const next = U.weighted(s, lanes, n => 0.05 + World.danger(s, n));
      if (next === null || next === undefined || U.chance(s, 0.3)) {
        c.wait = U.int(s, 60, 160);
        return;
      }
      c.path = [next]; c.dest = -1;
      step(s, c);
      return;
    }
    if (c.kind === 'colonist') {
      if (World.doomed(s, c.sys)) {
        c.path = [U.pick(s, sys.links)];
        step(s, c);
      } else World.settle(s, c); // nobody unpacks under a dying star
      return;
    }
    if (c.kind === 'whale') {
      if (sys.known >= 2 && U.chance(s, 0.12)) News.say(s, 'whale', 'good', { SYS: sys.name }, c.sys);
      for (const b of sys.bodies) if (b.port) b.port.mood = Math.min(100, b.port.mood + 3);
      if (s.ships.some(x => x.sys === c.sys && !x.leg) && s.t - (s.seen['whale' + c.id] ?? -9999) > 600) {
        s.seen['whale' + c.id] = s.t;
        Paths.gain(s, 'explore', 6);
        Game.signal({
          cue: 'whale',
          tone: 'good',
          toast: 'A whale passes through ' + sys.name + ', in no hurry at all.',
          at: c.sys,
        });
      }
    }
    if (c.kind === 'frayling' && Fray.awake(s) && U.chance(s, 0.3)) sys.fray = Math.max(sys.fray, Math.min(60, sys.fray + 3));
    // wanderers: pilgrims, patrols, whales, loose thread
    if (c.kind === 'whale' || c.kind === 'frayling') {
      c.path = [U.pick(s, sys.links)]; c.dest = -1;
      step(s, c);
      return;
    }
    const pool = c.kind === 'patrol' ? near.filter(id => s.systems[id >> 4].owner === c.faction) : near;
    if (pool.length) send(s, c, U.pick(s, pool));
    else c.wait = 60;
  }
  /** @param {State} s @param {Craft} c @returns {void} */
  function remove(s, c) {
    const i = s.crafts.indexOf(c);
    if (i >= 0) s.crafts.splice(i, 1);
    if (c.npc && s.npcs[c.npc]) s.npcs[c.npc].craft = -1;
  }

  /** @param {State} s @returns {void} */
  function tick(s) {
    if (s.t % 10 === 0) populate(s);
    for (const c of s.crafts.slice()) {
      if (c.leg) {
        if (++c.leg.t < c.leg.dur) continue;
        c.sys = c.leg.to; c.leg = null;
        if (c.path.length) step(s, c);
        else c.wait = c.kind === 'pirate' ? U.int(s, 70, 200) : U.int(s, 8, 34);
        continue;
      }
      if (c.until && s.t > c.until) {
        remove(s, c);
        continue;
      } // came for the event, and it is over
      if (c.wait > 0) {
        c.wait--;
        continue;
      }
      decide(s, c);
    }
    if (s.t % 90 === 0 && s.story.act > 0 && U.chance(s, 0.5)) {
      const known = s.systems.filter(y => y.known >= 2 && y.bodies.some(b => Eco.port(s, b.id)));
      if (known.length) {
        const y = U.pick(s, known),
          b = y.bodies.filter(o => o.port);
        News.say(s, 'idle', 'odd', { SYS: y.name, PORT: b[0].port?.name || y.name, NAME: U.pick(s, Atlas.NAMES.first) }, y.id);
      }
    }
  }

  /** The cast, and ten captains you will keep running into. @param {State} s @returns {void} */
  function begin(s) {
    for (const c of Atlas.CAST) {
      const n = make(c.id, c.name, 'cast', c.faction, s.home, s);
      n.pronoun = c.pronoun;
      n.trait = 'storyteller';
      s.npcs[c.id] = n;
    }
    const d = U.hops(s.systems, [s.home]),
      near = s.ports.filter(id => d[id >> 4] >= 1 && d[id >> 4] <= 7);
    for (let i = 0; i < REGULARS && near.length; i++) {
      const at = U.pick(s, near),
        id = 'r' + i;
      const n = make(
        id,
        U.pick(s, Atlas.NAMES.first) + ' ' + U.pick(s, Atlas.NAMES.last),
        'captain',
        s.systems[at >> 4].owner,
        at,
        s,
      );
      n.craft = spawn(s, 'captain', at >> 4, { npc: id, dest: at, faction: n.faction }).id;
      s.npcs[id] = n;
    }
    for (let i = 0; i < 14; i++) populate(s);
  }

  return { get, contact, make, bond, line, talk, honk, nearPorts, spawn, remove, interest, tick, begin };
})();

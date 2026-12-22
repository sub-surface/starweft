/* STARWEFT game.js - a run: how it starts, how it ticks, and the only doorway
   through which the player can change it. DOM-free, storage-free. */
// @ts-check

const Game = (() => {
  /** @type {((x: Signal) => void) | null} */ let hook = null;
  /** @param {((x: Signal) => void) | null} fn @returns {void} */
  function on(fn) {
    hook = fn;
  }
  /** @param {Signal} x @returns {void} the simulation speaks; nobody has to be listening */
  function signal(x) {
    if (hook) hook(x);
  }

  /** @type {Launch} */
  const DEFAULTS = {
    mode: 'campaign',
    seed: 'orchard',
    archetype: 'courier',
    pressure: 'standard',
    size: 'medium',
    shape: 'spiral',
    home: 'sol',
    conditions: [],
    fray: true,
    tutorial: true,
    shipName: '',
    hue: 38,
  };
  const STATS = /** @type {StatKey[]} */ ([
    'profit',
    'sold',
    'loopTrips',
    'jobsKept',
    'jobsBroken',
    'portsTraded',
    'happyPorts',
    'joyPorts',
    'works',
    'relieved',
    'surveyed',
    'charted',
    'landings',
    'relics',
    'wonders',
    'sectors',
    'fragments',
    'woven',
    'battles',
    'bounties',
    'purged',
    'cleansed',
    'weavers',
    'safeSystems',
    'shipsLost',
  ]);

  /** @param {Partial<Launch>} [opts] @returns {State} */
  function newGame(opts = {}) {
    const launch = /** @type {Launch} */ (Object.assign({}, DEFAULTS, opts));
    launch.conditions = [...new Set(launch.conditions)].filter(c => D.CONDITIONS[c]).slice(0, 3);
    launch.shipName = tidy(launch.shipName, 24);
    const g = Gen.build(launch),
      arch = D.ARCHETYPES[launch.archetype];
    /** @type {State} */
    const s = {
      v: D.VERSION,
      launch,
      rng: U.hash('run:' + launch.seed),
      t: 0,
      nextId: 1,
      credits: 0,
      slack: 0,
      insight: 0,
      score: 0,
      streak: 0,
      home: g.home,
      sectors: g.sectors,
      systems: g.systems,
      lanes: g.lanes,
      ports: g.ports,
      ships: [],
      crafts: [],
      npcs: {},
      jobs: [],
      events: [],
      news: [],
      rep: { free: 0, helix: 5, mariners: 10, vigil: 0, synod: 0, severed: -15, farspun: -5 },
      xp: { trade: 0, explore: 0, combat: 0 },
      nodes: [],
      charters: [],
      stats: /** @type {State['stats']} */ (Object.fromEntries(STATS.map(k => [k, 0]))),
      flags: {},
      seen: {},
      pets: [],
      pet: -1,
      fray: { on: launch.fray, name: '', temper: 'methodical', origin: 0, wake: 1e9, next: null, woken: false, peak: 0 },
      story: {
        act: 0,
        step: 0,
        actStart: 0,
        knots: [],
        base: {},
        lattice: g.lattice,
        pieces: { trade: 0, explore: 0, combat: 0 },
        storm: null,
        ending: null,
      },
      pending: [],
      tapestry: [],
      over: null,
    };
    s.credits = Math.max(150, arch.credits + Paths.mod(s, 'startCredits'));
    s.slack = Math.max(0, D.PRESSURES[launch.pressure].slack + Paths.mod(s, 'slack'));
    s.xp[arch.strand] = 15;
    const home = s.systems[s.home],
      dock = home.bodies.find(b => b.port?.kind === 'capital') || home.bodies[0];
    const ship = Fleet.create(s, arch.hull, dock.id, launch.shipName || undefined, launch.hue);
    for (const g2 of /** @type {GoodId[]} */ (Object.keys(arch.cargo))) Fleet.load(s, ship, g2, arch.cargo[g2] || 0);
    if (Paths.mod(s, 'mood'))
      for (const id of s.ports) {
        const p = Eco.port(s, id);
        if (p) p.mood = U.clamp(p.mood + Paths.mod(s, 'mood'), 0, 100);
      }
    Fleet.chart(s, s.home, true);
    for (const n of home.links) for (const m of s.systems[n].links) if (s.systems[m].known === 0) s.systems[m].known = 1;
    s.stats.sectors = 1;
    if (dock.port) Eco.note(s, dock.port, dock.id);
    Npc.begin(s);
    Fray.begin(s);
    Story.begin(s);
    return s;
  }

  /** One tick. The clock never runs while somebody is waiting for an answer.
   *  @param {State} s @returns {boolean} whether time passed */
  function tick(s) {
    if (s.over || s.pending.length) return false;
    s.t++;
    Eco.tick(s);
    Fleet.tick(s);
    Npc.tick(s);
    if (s.over) return true;
    Fray.tick(s);
    if (s.over) return true;
    World.tick(s);
    Jobs.tick(s);
    Story.tick(s);
    return true;
  }

  // ------------------------------------------------------------------ actions
  /** @type {null | Array<[number, string, unknown[]]>} */ let tape = null;
  /** Keep a record of every action, for replays. @param {boolean} yes @returns {void} */
  function record(yes) {
    tape = yes ? [] : null;
  }
  /** @returns {Array<[number, string, unknown[]]>} */
  function recorded() {
    return tape ? tape.slice() : [];
  }

  /** @param {State} s @param {number} id @param {(x: Ship) => Result} f @returns {Result} */
  function withShip(s, id, f) {
    const x = Fleet.byId(s, id);
    return x ? f(x) : { ok: false, msg: 'That ship is gone.' };
  }
  /** Travelling by hand ends whatever the ship was told to do before.
   *  @param {State} s @param {Ship} x @param {Order | null} order @param {number} to @returns {Result} */
  function errand(s, x, order, to) {
    if (x.at === to && !x.leg) {
      x.order = null;
      return order?.kind === 'land' ? Fleet.land(s, x, order.site) : Fleet.survey(s, x);
    }
    const was = x.order;
    x.order = null;
    const r = Fleet.go(s, x, to);
    x.order = r.ok ? order : was;
    return r;
  }
  /** @param {string} str @param {number} n @returns {string} */
  function tidy(str, n) {
    return String(str)
      .replace(/[<>&"]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n);
  }

  /** Answers to a question may be given while one is waiting; everything else waits. */
  const ANSWERS = new Set(['choose', 'battle', 'adopt', 'dismiss', 'finish', 'carryOn']);
  const verbs = {
    // ships
    go: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {number} */ to) =>
      withShip(s, ship, x => {
        const was = x.order;
        x.order = null;
        const r = Fleet.go(s, x, to);
        if (!r.ok) x.order = was;
        return r;
      }),
    survey: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {number} */ body) =>
      withShip(s, ship, x => errand(s, x, { kind: 'scan', body }, body)),
    land: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {number} */ body, /** @type {number} */ site) =>
      withShip(s, ship, x => errand(s, x, { kind: 'land', body, site }, body)),
    order: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {Order | null} */ order) =>
      withShip(s, ship, x => Fleet.setOrder(s, x, order)),
    buyShip: (/** @type {State} */ s, /** @type {number} */ at, /** @type {HullId} */ hull) => Fleet.buy(s, at, hull),
    scrap: (/** @type {State} */ s, /** @type {number} */ ship) => withShip(s, ship, x => Fleet.scrap(s, x)),
    repair: (/** @type {State} */ s, /** @type {number} */ ship) => withShip(s, ship, x => Fleet.repair(s, x)),
    fit: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {ModuleId} */ m) =>
      withShip(s, ship, x => Fleet.fit(s, x, m)),
    unfit: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {ModuleId} */ m) =>
      withShip(s, ship, x => Fleet.unfit(s, x, m)),
    rename: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {string} */ name, /** @type {number} */ hue) =>
      withShip(s, ship, x => {
        const n = tidy(name, 24);
        if (n) x.name = n;
        if (hue >= 0) x.hue = hue % 360;
        return { ok: true, msg: 'Painted on both sides: ' + x.name + '.' };
      }),
    honk: (/** @type {State} */ s, /** @type {number} */ ship) => withShip(s, ship, x => Npc.honk(s, x)),
    engage: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {number} */ craft) =>
      withShip(s, ship, x => {
        const c = s.crafts.find(o => o.id === craft);
        if (!c || !c.foe || c.sys !== x.sys || c.leg || x.leg?.kind === 'lane')
          return { ok: false, msg: 'Get into the same system first.' };
        if (s.t - (s.seen['wary' + c.id] ?? -999) < 40)
          return { ok: false, msg: c.name + ' is watching for you now. Give it a while.' };
        return Battle.start(s, x, { craft: c, why: 'You find ' + c.name + ' before ' + c.name + ' finds you.' });
      }),
    // trade
    buy: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {GoodId} */ g, /** @type {number} */ n) =>
      withShip(s, ship, x => Eco.buy(s, x, g, n)),
    sell: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {GoodId} */ g, /** @type {number} */ n) =>
      withShip(s, ship, x => Eco.sell(s, x, g, n)),
    sellData: (/** @type {State} */ s, /** @type {number} */ ship) => withShip(s, ship, x => Eco.sellData(s, x)),
    build: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {WorkId} */ w) =>
      withShip(s, ship, x => Eco.build(s, x, w)),
    acceptJob: (/** @type {State} */ s, /** @type {number} */ id, /** @type {boolean} */ pledged) =>
      Jobs.accept(s, id, !!pledged),
    abandonJob: (/** @type {State} */ s, /** @type {number} */ id) => Jobs.abandon(s, id),
    // people and answers
    talk: (/** @type {State} */ s, /** @type {string} */ npc, /** @type {number} */ sys) => {
      const dock = /^c(\d+)$/.exec(npc),
        n = dock && Eco.port(s, +dock[1]) ? Npc.contact(s, +dock[1]) : Npc.get(s, npc);
      return n ? Npc.talk(s, n, sys) : { ok: false, msg: 'Nobody by that name.' };
    },
    choose: (/** @type {State} */ s, /** @type {number} */ i) => World.choose(s, i),
    battle: (/** @type {State} */ s, /** @type {CommandId[] | 'auto' | 'leave'} */ cmds) =>
      cmds === 'leave' ? Battle.leave(s) : Battle.act(s, cmds),
    adopt: (/** @type {State} */ s, /** @type {string} */ id) => {
      const p = s.pending[0];
      if (p?.kind !== 'charter' || !p.options.includes(id)) return { ok: false, msg: 'That charter is not on the table.' };
      s.pending.shift();
      Paths.adopt(s, id);
      return { ok: true, msg: 'Signed: ' + D.CHARTERS[id].name + '.' };
    },
    dismiss: (/** @type {State} */ s) => {
      if (s.pending[0]?.kind !== 'act') return { ok: false, msg: 'That needs an answer.' };
      s.pending.shift();
      return { ok: true };
    },
    finish: (/** @type {State} */ s, /** @type {string} */ id) => Story.finish(s, id),
    carryOn: (/** @type {State} */ s) => Story.carryOn(s),
    // growth and the large works
    learn: (/** @type {State} */ s, /** @type {string} */ id) => Paths.learn(s, id),
    weave: (/** @type {State} */ s, /** @type {number} */ a, /** @type {number} */ b) => Fleet.weave(s, a, b),
    contribute: (/** @type {State} */ s, /** @type {number} */ ship, /** @type {GoodId | 'insight'} */ what) =>
      Story.contribute(s, Fleet.byId(s, ship) || null, what),
    borrow: (/** @type {State} */ s) => {
      if (s.credits >= 250) return { ok: false, msg: 'The Guild helps people who need it. You are not there yet.' };
      if (s.slack < 1)
        return {
          ok: false,
          msg: 'The Guild has no more slack to give. Survey a world and sell the reading: that costs nothing.',
        };
      s.slack--;
      s.credits += 700;
      News.add(
        s,
        'you',
        'odd',
        'The Guild quietly covers you. ' + (s.slack ? U.plural(s.slack, 'favour') + ' left.' : 'That was the last favour.'),
      );
      return { ok: true, msg: '+700 credits, and a look.' };
    },
    raise: (/** @type {State} */ s) => Story.raise(s),
    // small pleasures
    look: (/** @type {State} */ s) => {
      s.flags.looked = s.t || 1;
      return { ok: true };
    },
    skip: (/** @type {State} */ s) => Story.skip(s),
    nameWorld: (/** @type {State} */ s, /** @type {number} */ body, /** @type {string} */ name) => {
      const b = Eco.body(s, body),
        n = tidy(name, 22);
      if (!b.scan || b.port || b.named || b.id >> 4 === s.home)
        return { ok: false, msg: 'You can name an empty world once, after surveying it.' };
      if (!n) return { ok: false, msg: 'It needs a name.' };
      b.name = n; b.named = true;
      News.add(s, 'you', 'good', 'The charts now say ' + n + '.', b.id >> 4);
      return { ok: true, msg: 'The charts now say ' + n + '.' };
    },
    befriend: (/** @type {State} */ s, /** @type {number} */ ship) =>
      withShip(s, ship, x => {
        const c = x.at >= 0 ? Eco.body(s, x.at) : null;
        if (!c?.life || !c.scan) return { ok: false, msg: 'Nobody here to say hello to.' };
        if (s.pets.some(p => p.seed === c.life?.seed)) return { ok: false, msg: c.life.name + ' is already aboard.' };
        if (!Object.values(x.cargo).some(n => n > 0) && !x.data)
          return { ok: false, msg: c.life.name + ' wants to see what is in the hold first. Bring any cargo.' };
        World.befriend(s, c.life);
        return { ok: true, msg: c.life.name + ' comes aboard. It is ' + c.life.mood + '.' };
      }),
    favourite: (/** @type {State} */ s, /** @type {number} */ i) => {
      if (!s.pets[i]) return { ok: false, msg: 'No such creature.' };
      s.pet = i;
      return { ok: true, msg: s.pets[i].name + ' takes the good cushion.' };
    },
    pet: (/** @type {State} */ s) => {
      const p = s.pets[s.pet];
      if (!p) return { ok: false, msg: 'There is nobody to pet yet. Survey a living world.' };
      s.flags.petted = (s.flags.petted || 0) + 1;
      signal({ cue: 'pet' });
      return {
        ok: true,
        msg: U.fill(U.pick(s, Stories.LINES.pet.any || Object.values(Stories.LINES.pet)[0]), { PET: p.name, FOOD: p.food }),
      };
    },
  };
  /** @typedef {typeof verbs} Verbs */
  /** @typedef {{ [K in keyof Verbs]: Verbs[K] extends (s: State, ...a: infer A) => unknown ? (s: State, ...a: A) => Result : never }} Acts */
  /** Every player mutation, and nothing else. */
  const act = /** @type {Acts} */ (
    /** @type {unknown} */ (
      Object.fromEntries(
        Object.entries(verbs).map(([name, fn]) => [
          name,
          (/** @type {State} */ s, /** @type {unknown[]} */ ...a) => {
            if (s.over && name !== 'carryOn') return { ok: false, msg: 'This thread has ended.' };
            if (s.pending.length && !ANSWERS.has(name)) return { ok: false, msg: 'Somebody is waiting for an answer first.' };
            if (tape) tape.push([s.t, name, JSON.parse(JSON.stringify(a))]);
            const r = /** @type {(...x: unknown[]) => Result} */ (/** @type {unknown} */ (fn))(s, ...a);
            if (r.ok) Story.check(s);
            return r;
          },
        ]),
      )
    )
  );

  /** Play a recording back. @param {Partial<Launch>} launch @param {Array<[number, string, unknown[]]>} log @param {number} until @returns {State} */
  function replay(launch, log, until) {
    const s = newGame(launch);
    let i = 0;
    for (;;) {
      while (i < log.length && log[i][0] === s.t) {
        const [, name, a] = log[i++];
        /** @type {any} */ (act)[name](s, ...a);
      }
      if (s.t >= until || !tick(s)) return s;
    }
  }
  /** A fingerprint of the entire run. @param {State} s @returns {number} */
  function hash(s) {
    return U.hash(JSON.stringify(s));
  }

  /** Everything a run is made of. @type {Record<keyof State, 1>} */
  const PARTS = {
    v: 1,
    launch: 1,
    rng: 1,
    t: 1,
    nextId: 1,
    credits: 1,
    slack: 1,
    insight: 1,
    score: 1,
    streak: 1,
    home: 1,
    sectors: 1,
    systems: 1,
    lanes: 1,
    ports: 1,
    ships: 1,
    crafts: 1,
    npcs: 1,
    jobs: 1,
    events: 1,
    news: 1,
    rep: 1,
    xp: 1,
    nodes: 1,
    charters: 1,
    stats: 1,
    flags: 1,
    seen: 1,
    pets: 1,
    pet: 1,
    fray: 1,
    story: 1,
    pending: 1,
    tapestry: 1,
    over: 1,
  };
  /** a tag, or a quote mark with an equals sign after it, which could close an attribute and open another */
  const MARKUP = /<|"[^]*=/;
  /** State holds words, never HTML: this is what keeps a file from a stranger out of the page.
   *  @param {any} o @param {string} key @param {string[]} bad @returns {void} */
  function markup(o, key, bad) {
    if (typeof o === 'string') {
      if (MARKUP.test(o)) bad.push('markup in ' + key);
    } else if (Array.isArray(o)) for (const v of o) markup(v, key, bad);
    else if (o && typeof o === 'object')
      for (const k of Object.keys(o)) {
        if (MARKUP.test(k)) bad.push('markup in a key of ' + key);
        markup(o[k], k, bad);
      }
  }
  /** Every id must be in its table. @param {State} s @param {string[]} bad @returns {void} */
  function strangers(s, bad) {
    /** @param {object} table @param {string | null | undefined} id @param {string} what @returns {void} */
    const known = (table, id, what) => {
      if (id && !Object.hasOwn(table, id)) bad.push('no such ' + what + ': ' + id);
    };
    known(Fray.TEMPERS, s.fray.temper, 'temper');
    for (const y of s.systems) {
      known(D.STARS, y.star, 'star');
      known(D.STARS, y.star2, 'star');
      known(D.FACTIONS, y.owner, 'faction');
      for (const b of y.bodies) {
        known(D.BODIES, b.type, 'kind of world');
        if (b.port) known(D.PORTS, b.port.kind, 'kind of port');
        for (const o of b.sites) known(Atlas.SITES, o.kind, 'site');
      }
    }
    for (const j of s.jobs) {
      known(Jobs.KINDS, j.kind, 'contract');
      known(Paths.INFO, j.strand, 'strand');
      known(D.FACTIONS, j.faction, 'faction');
      known(D.GOODS, j.good, 'good');
    }
    for (const c of s.crafts) known(D.GOODS, c.good, 'good');
    for (const x of s.ships)
      if (x.order?.kind === 'loop') for (const o of x.order.stops) known(D.GOODS, o.buy, 'good');
    for (const x of [...s.ships, ...s.crafts]) if (x.leg && !/^(lane|hop)$/.test(x.leg.kind)) bad.push('no such leg: ' + x.leg.kind);
    for (const o of s.events) if (!World.eventDef(o.def)) bad.push('no such event: ' + o.def);
    for (const p of s.pending) if (!/^(vignette|battle|charter|act|ending|over)$/.test(p.kind)) bad.push('nothing answers ' + p.kind);
  }
  /** Things that must always be true. Diagnosis only; repairs nothing.
   *  @param {State} s @returns {string[]} */
  function validate(s) {
    /** @type {string[]} */ const bad = [];
    for (const k of Object.keys(PARTS)) if (/** @type {any} */ (s)[k] === undefined) bad.push('no ' + k);
    if (bad.length) return bad;
    markup(s, '', bad);
    strangers(s, bad);
    if (bad.length) return bad;
    /** @param {unknown} v @param {string} what @returns {void} */
    const num = (v, what) => {
      if (typeof v !== 'number' || !Number.isFinite(v)) bad.push(what + ' is ' + v);
    };
    num(s.credits, 'credits');
    if (s.credits < 0) bad.push('credits below zero');
    num(s.rng, 'rng');
    for (const k of STATS) num(s.stats[k], 'stat ' + k);
    for (const y of s.systems) {
      num(y.danger, y.name + ' danger');
      num(y.fray, y.name + ' fray');
      if (y.fray < 0 || y.fray > 100) bad.push(y.name + ' fray out of range');
      for (const n of y.links) if (!s.systems[n].links.includes(y.id)) bad.push('one-way lane ' + y.id + '-' + n);
      y.bodies.forEach((b, i) => {
        if (b.id !== y.id * 16 + i) bad.push('body id ' + b.id);
        if (b.port)
          for (const g of D.GOOD_IDS) {
            const n = b.port.stock[g];
            num(n, b.port.name + ' ' + g);
            if (n < -1e-6 || n > b.port.cap[g] + 1e-6) bad.push(b.port.name + ' ' + g + ' stock ' + n + ' of ' + b.port.cap[g]);
          }
      });
    }
    for (const x of s.ships) {
      const st = Fleet.stats(s, x),
        at = x.at >= 0 ? x.at >> 4 : x.sys;
      num(x.hp, x.name + ' hull');
      if (Fleet.used(x) > st.cargo) bad.push(x.name + ' overloaded: ' + Fleet.used(x) + ' of ' + st.cargo);
      for (const g of D.GOOD_IDS) if ((x.cargo[g] || 0) < 0) bad.push(x.name + ' negative ' + g);
      if (at !== x.sys) bad.push(x.name + ' is in two places');
      if (x.pax.length > st.berths) bad.push(x.name + ' has too many passengers');
      if (x.hp <= 0) bad.push(x.name + ' flies with no hull');
      for (const p of x.pax) if (!s.jobs.some(j => j.id === p.job && j.state === 'active')) bad.push('stowaway on ' + x.name);
    }
    if (!s.over && !s.ships.length) bad.push('no ships and no ending');
    return bad;
  }

  return { DEFAULTS, STATS, on, signal, newGame, tick, act, record, recorded, replay, hash, validate };
})();

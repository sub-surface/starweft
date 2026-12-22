/* STARWEFT fleet.js - the player's ships: what they are, where they are going,
   and the standing orders that let them get on with it. DOM-free. */
// @ts-check

const Fleet = (() => {
  /** @typedef {{ cargo: number, speed: number, hp: number, guns: number, shield: number, survey: number, berths: number, escape: number, mend: number, hide: number, charm: number, fuel: number }} ShipStats */

  /** @param {State} s @param {number} id @returns {Ship | undefined} */
  function byId(s, id) {
    return s.ships.find(x => x.id === id);
  }
  /** Everything a ship can do, from hull, fittings and the modifier pipeline.
   *  @param {State} s @param {{ hull: HullId, mods: ModuleId[], captain?: Captain }} ship @returns {ShipStats} */
  function stats(s, ship) {
    const h = D.HULLS[ship.hull],
      a = { cargo: 0, speedPct: 0, hp: 0, guns: 0, shield: 0, survey: 0, berths: 0, escape: 0, mend: 0, hide: 0, charm: 0 };
    for (const m of ship.mods)
      for (const k of /** @type {Array<keyof typeof a>} */ (Object.keys(D.MODULES[m].add))) a[k] += D.MODULES[m].add[k] || 0;
    const t = ship.captain?.trait,
      m = /** @param {ModKey} k */ k => Paths.mod(s, k);
    return {
      cargo: Math.max(4, Math.round((h.cargo + a.cargo) * (1 + m('cargo')))),
      speed: h.speed * (1 + a.speedPct + m('speed') + (t === 'pathminder' ? 0.08 : 0)),
      hp: Math.max(10, Math.round((h.hp + a.hp) * (1 + m('hull')))),
      guns: Math.round((h.guns + a.guns) * (1 + m('guns') + (t === 'gunner' ? 0.15 : 0))),
      shield: Math.round((h.shield + a.shield) * (1 + m('shield'))),
      survey: (h.survey + a.survey) * (1 + m('survey') + (t === 'nightowl' ? 0.15 : 0)),
      berths: h.berths + a.berths,
      escape: a.escape + (t === 'worrier' ? 0.15 : 0),
      mend: a.mend + (t === 'tinkerer' ? 0.5 : 0),
      hide: a.hide,
      charm: a.charm + (t === 'storyteller' ? 0.5 : 0),
      fuel: h.fuel,
    };
  }
  /** @param {Ship} ship @returns {number} */
  function used(ship) {
    let n = 0;
    for (const g of /** @type {GoodId[]} */ (Object.keys(ship.cargo))) n += ship.cargo[g] || 0;
    return n;
  }
  /** @param {State} s @param {Ship} ship @returns {number} */
  function free(s, ship) {
    return Math.max(0, stats(s, ship).cargo - used(ship));
  }
  /** @param {State} s @param {Ship} ship @returns {boolean} an escort worth the name */
  function armed(s, ship) {
    return stats(s, ship).guns >= 12;
  }
  /** @param {State} s @param {Ship} ship @param {GoodId} g @param {number} n @returns {number} how many fit */
  function load(s, ship, g, n) {
    if (g === 'RELIC') makeRoom(s, ship, n);
    const fit = Math.min(n, free(s, ship));
    if (fit > 0) {
      const had = ship.cargo[g] || 0;
      ship.basis[g] = ((ship.basis[g] || 0) * had) / (had + fit);
      ship.cargo[g] = had + fit;
    }
    return fit;
  }

  /** Put cargo off, the cheapest first, and what contracts are waiting for last of all.
   *  @param {State} s @param {Ship} ship @param {number} n @param {boolean} [all] even promised goods and relics @returns {string} what went */
  function shed(s, ship, n, all) {
    const promised = Jobs.active(s).map(j => j.good),
      out = [];
    const last = /** @param {GoodId} g */ g => (g === 'RELIC' || promised.includes(g) ? 1 : 0);
    const ids = /** @type {GoodId[]} */ (Object.keys(ship.cargo))
      .filter(g => all || !last(g))
      .sort((a, b) => last(a) - last(b) || D.GOODS[a].base - D.GOODS[b].base);
    for (const g of ids) {
      const k = Math.min(n, ship.cargo[g] || 0);
      if (k <= 0) break;
      Eco.drop(ship, g, k);
      n -= k;
      out.push(k + ' ' + D.GOODS[g].name);
    }
    return out.join(' and ');
  }
  /** Nobody leaves a relic behind for a crate of gas. @param {State} s @param {Ship} ship @param {number} n @returns {void} */
  function makeRoom(s, ship, n) {
    const out = shed(s, ship, n - free(s, ship));
    if (out) Game.signal({ toast: ship.name + ' leaves ' + out + ' to make room for a relic.' });
  }
  /** A new rule may have made every hold smaller. @param {State} s @returns {void} */
  function trim(s) {
    for (const x of s.ships) {
      const st = stats(s, x),
        out = shed(s, x, used(x) - st.cargo, true);
      x.hp = Math.min(x.hp, st.hp);
      if (out) News.add(s, 'you', 'odd', x.name + ' has less room now, and left ' + out + ' behind.', x.sys);
    }
  }

  // -------------------------------------------------------------------- making
  /** @param {State} s @returns {Captain} */
  function captain(s) {
    const N = Atlas.NAMES;
    return {
      name: U.pick(s, N.first) + ' ' + U.pick(s, N.last),
      seed: Math.floor(U.rnd(s) * 4294967296),
      trait: U.pick(s, N.traits).id,
      pronoun: U.pick(s, /** @type {Array<Captain['pronoun']>} */ (['she', 'he', 'they'])),
    };
  }
  /** @param {State} s @param {HullId} hull @param {number} at @param {string} [name] @param {number} [hue] @returns {Ship} */
  function create(s, hull, at, name, hue) {
    const taken = new Set(s.ships.map(x => x.name));
    const pool = Atlas.NAMES.ships.filter(n => !taken.has(n));
    /** @type {Ship} */
    const ship = {
      id: s.nextId++,
      name: name || (pool.length ? U.pick(s, pool) : 'Thread ' + s.nextId),
      hull,
      hue: hue ?? s.launch.hue,
      captain: captain(s),
      sys: at >> 4,
      at,
      leg: null,
      path: [],
      dest: at,
      cargo: {},
      basis: {},
      src: {},
      pax: [],
      data: 0,
      hp: 0,
      mods: [],
      order: null,
      busy: 0,
      task: null,
      born: s.t,
      trips: 0,
      visit: 0,
      earned: 0,
      wins: 0,
    };
    ship.hp = stats(s, ship).hp;
    s.ships.push(ship);
    return ship;
  }
  /** @param {State} s @param {number} at @returns {boolean} */
  function hasYard(s, at) {
    return !!Eco.port(s, at)?.works.includes('yard');
  }
  /** @param {State} s @param {HullId} h @returns {number} */
  function price(s, h) {
    return Math.round(D.HULLS[h].cost * (1 + Paths.mod(s, 'shipCost')));
  }
  const MAX = 14;
  /** @param {State} s @param {number} at @param {HullId} hull @returns {Result} */
  function buy(s, at, hull) {
    const h = D.HULLS[hull],
      cost = price(s, hull);
    if (!hasYard(s, at)) return { ok: false, msg: 'No shipyard here.' };
    if (Paths.rank(s, h.rank[0]) < h.rank[1])
      return { ok: false, msg: 'Needs ' + Paths.INFO[h.rank[0]].name + ' rank ' + h.rank[1] + '.' };
    if (s.ships.length >= MAX) return { ok: false, msg: 'Fourteen ships is as many as you can hold in mind.' };
    if (s.credits < cost) return { ok: false, msg: 'Needs ' + U.fmt(cost) + ' credits.' };
    s.credits -= cost;
    const ship = create(s, hull, at);
    News.add(s, 'you', 'good', ship.name + ' joins the fleet, ' + ship.captain.name + ' at the helm.', at >> 4);
    Game.signal({ cue: 'build' });
    return { ok: true, msg: ship.name + ' is yours.' };
  }
  /** @param {State} s @param {Ship} ship @returns {Result} */
  function scrap(s, ship) {
    if (s.ships.length < 2) return { ok: false, msg: 'Not your last ship.' };
    if (!hasYard(s, ship.at)) return { ok: false, msg: 'Needs a shipyard.' };
    if (ship.pax.length) return { ok: false, msg: 'There are passengers aboard.' };
    const back = Math.round(D.HULLS[ship.hull].cost * 0.5 * (0.4 + (0.6 * ship.hp) / stats(s, ship).hp));
    s.credits += back;
    s.ships.splice(s.ships.indexOf(ship), 1);
    return { ok: true, msg: ship.name + ' sold for ' + U.fmt(back) + '. ' + ship.captain.name + ' waves from the dock.' };
  }
  /** @param {State} s @param {Ship} ship @param {ModuleId} m @returns {Result} */
  function fit(s, ship, m) {
    if (!hasYard(s, ship.at)) return { ok: false, msg: 'Needs a shipyard.' };
    if (ship.mods.includes(m)) return { ok: false, msg: 'Already fitted.' };
    if (ship.mods.length >= D.HULLS[ship.hull].slots) return { ok: false, msg: 'No free slot.' };
    if (s.credits < D.MODULES[m].cost) return { ok: false, msg: 'Needs ' + U.fmt(D.MODULES[m].cost) + ' credits.' };
    s.credits -= D.MODULES[m].cost;
    const was = stats(s, ship).hp;
    ship.mods.push(m);
    ship.hp += stats(s, ship).hp - was;
    return { ok: true, msg: D.MODULES[m].name + ' fitted.' };
  }
  /** @param {State} s @param {Ship} ship @param {ModuleId} m @returns {Result} */
  function unfit(s, ship, m) {
    const i = ship.mods.indexOf(m);
    if (i < 0) return { ok: false, msg: 'Not fitted.' };
    if (!hasYard(s, ship.at)) return { ok: false, msg: 'Needs a shipyard.' };
    ship.mods.splice(i, 1);
    const st = stats(s, ship);
    if (used(ship) > st.cargo || ship.pax.length > st.berths) {
      ship.mods.splice(i, 0, m);
      return { ok: false, msg: 'Empty the hold first.' };
    }
    ship.hp = Math.min(ship.hp, st.hp);
    s.credits += Math.round(D.MODULES[m].cost * 0.5);
    return { ok: true, msg: D.MODULES[m].name + ' removed.' };
  }
  /** @param {State} s @param {Ship} ship @returns {number} */
  function repairCost(s, ship) {
    const missing = stats(s, ship).hp - ship.hp;
    return Math.ceil(missing * 5 * (hasYard(s, ship.at) ? 0.6 : 1) * Math.max(0.2, 1 + Paths.mod(s, 'repair')));
  }
  /** @param {State} s @param {Ship} ship @returns {Result} */
  function repair(s, ship) {
    if (!Eco.port(s, ship.at)) return { ok: false, msg: 'Nobody here to mend it.' };
    const full = stats(s, ship).hp,
      cost = repairCost(s, ship);
    if (cost <= 0) return { ok: false, msg: 'Nothing to mend.' };
    const pay = Math.min(cost, s.credits);
    if (pay <= 0) return { ok: false, msg: 'Not enough credits.' };
    ship.hp = pay === cost ? full : ship.hp + ((full - ship.hp) * pay) / cost;
    s.credits -= pay;
    return { ok: true, msg: 'Mended for ' + U.fmt(pay) + '.' };
  }

  // -------------------------------------------------------------------- moving
  /** @param {State} s @param {number} a @param {number} b @returns {Lane | undefined} */
  function lane(s, a, b) {
    return s.lanes.find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  }
  /** @param {State} s @param {Ship} ship @param {number} a @param {number} b @returns {number} ticks to fly one lane */
  function laneTicks(s, ship, a, b) {
    const l = lane(s, a, b),
      empty = used(ship) === 0;
    let v = stats(s, ship).speed * World.speed(s, a, b);
    if (Paths.mod(s, 'backhaul')) v *= empty ? 1.6 : 0.9;
    if (Paths.mod(s, 'breadcrumbs')) v *= l?.crumbs ? 1.43 : 0.87;
    return Math.max(3, Math.round((l ? l.len : U.dist(s.systems[a], s.systems[b])) / v));
  }
  /** @param {State} s @param {Ship} ship @param {number} from -1 = the system's edge @param {number} to @returns {number} */
  function hopTicks(s, ship, from, to) {
    const [lo, hi] = D.TUNE.hopTicks,
      b = Eco.body(s, to);
    const span = from < 0 ? U.clamp(1 - b.orbit / 11, 0, 1) : U.clamp(Math.abs(Eco.body(s, from).orbit - b.orbit) / 8, 0, 1);
    return Math.max(2, Math.round(U.lerp(lo, hi, span) / stats(s, ship).speed));
  }
  /** What a trip would involve. @param {State} s @param {Ship} ship @param {number} to @returns {{ ticks: number, cost: number, path: number[], risk: number } | null} */
  function plan(s, ship, to) {
    const start = ship.leg?.kind === 'lane' ? ship.leg.to : ship.sys,
      goal = to >> 4;
    const path = U.route(s.systems, start, goal, y => y.known >= 1);
    if (!path) return null;
    let ticks = ship.leg?.kind === 'lane' ? ship.leg.dur - ship.leg.t : 0,
      cost = 0,
      calm = 1;
    for (let i = 1; i < path.length; i++) {
      ticks += laneTicks(s, ship, path[i - 1], path[i]);
      cost += fuelCost(s, ship, path[i - 1], path[i]);
      calm *= 1 - interceptChance(s, ship, path[i]);
    }
    ticks += hopTicks(s, ship, path.length === 1 && ship.at >= 0 ? ship.at : -1, to);
    return { ticks, cost: Math.round(cost), path, risk: 1 - calm };
  }
  /** @param {State} s @param {Ship} ship @param {number} a @param {number} b @returns {number} */
  function fuelCost(s, ship, a, b) {
    const l = lane(s, a, b);
    let c = (l ? l.len : 0) * stats(s, ship).fuel * D.TUNE.fuelCost;
    if (Paths.mod(s, 'livingCargo') && ship.pax.length) c *= 2;
    if (Paths.mod(s, 'longWatch') && armed(s, ship)) c *= 2;
    return c;
  }
  /** @param {State} s @param {Ship} ship @param {number} to @returns {Result} */
  function go(s, ship, to) {
    const target = s.systems[to >> 4],
      b = target?.bodies[to & 15];
    if (!b) return { ok: false, msg: 'Nowhere by that name.' };
    if (target.known < 1) return { ok: false, msg: 'Nobody has charted a way there.' };
    if (ship.at === to && !ship.leg) return { ok: false, msg: 'Already there.' };
    if (ship.task === 'hold') return { ok: false, msg: ship.name + ' is held up for ' + U.plural(ship.busy, 'tick') + '.' };
    const path = U.route(s.systems, ship.leg?.kind === 'lane' ? ship.leg.to : ship.sys, target.id, y => y.known >= 1);
    if (!path) return { ok: false, msg: 'No charted lane reaches it.' };
    ship.dest = to;
    ship.path = path;
    ship.busy = 0;
    ship.task = null;
    if (!ship.leg) depart(s, ship);
    Game.signal({ cue: 'depart' });
    return { ok: true, msg: ship.name + ' is under way.' };
  }
  /** Start the next leg toward `dest`. @param {State} s @param {Ship} ship @returns {void} */
  function depart(s, ship) {
    const goal = ship.dest >> 4;
    if (ship.sys === goal) {
      if (ship.at === ship.dest) {
        ship.path = [];
        return;
      }
      ship.leg = { kind: 'hop', from: ship.at, to: ship.dest, t: 0, dur: hopTicks(s, ship, ship.at, ship.dest) };
      ship.at = -1;
      ship.path = [];
      return;
    }
    const path = U.route(s.systems, ship.sys, goal, y => y.known >= 1);
    if (!path) {
      ship.dest = ship.at >= 0 ? ship.at : (s.systems[ship.sys].bodies[0]?.id ?? ship.dest);
      ship.path = [];
      return;
    }
    const next = path[1],
      l = lane(s, ship.sys, next);
    s.credits = Math.max(0, s.credits - Math.round(fuelCost(s, ship, ship.sys, next))); // when broke, the Guild's tab covers it
    ship.leg = { kind: 'lane', from: ship.sys, to: next, t: 0, dur: laneTicks(s, ship, ship.sys, next) };
    if (l) {
      l.flow = Math.min(60, l.flow + 6);
      l.crumbs = true;
    }
    ship.at = -1;
    ship.path = path;
  }

  /** Everything that might stop this ship as it enters a system, and how likely each is.
   *  @param {State} s @param {Ship} ship @param {number} sys @returns {Array<{ who: 'fray' | 'pirate' | 'law', p: number }>} */
  function hostiles(s, ship, sys) {
    const y = s.systems[sys],
      /** @type {ReturnType<typeof hostiles>} */ out = [];
    if (s.story.act === 0) return out;
    if (y.fray >= 35 && !World.warded(s, sys)) out.push({ who: 'fray', p: y.fray / 210 });
    if (threat(s, sys) && !guarded(s, sys) && !(Paths.mod(s, 'livingCargo') && ship.pax.length))
      out.push({ who: 'pirate', p: D.TUNE.intercept });
    if (D.GOODS.SHINE.illegal?.includes(y.owner) && (ship.cargo.SHINE || 0) > 0 && !stats(s, ship).hide)
      out.push({ who: 'law', p: 0.28 });
    return out;
  }
  /** Chance that something hostile stops this ship as it enters a system.
   *  @param {State} s @param {Ship} ship @param {number} sys @returns {number} */
  function interceptChance(s, ship, sys) {
    const p = 1 - hostiles(s, ship, sys).reduce((t, o) => t * (1 - o.p), 1);
    return U.clamp(Paths.mod(s, 'quietWake') ? p * (used(ship) ? 1.2 : 0) : p, 0, 0.9);
  }
  /** @param {State} s @param {number} sys @returns {Craft | undefined} a pirate lying in wait */
  function threat(s, sys) {
    return s.crafts.find(c => c.kind === 'pirate' && c.sys === sys && !c.leg);
  }
  /** @param {State} s @param {number} sys @returns {boolean} */
  function guarded(s, sys) {
    if (World.warded(s, sys)) return true;
    const watch = Paths.mod(s, 'longWatch');
    return s.ships.some(
      x =>
        x.at >= 0 &&
        armed(s, x) &&
        ((x.order?.kind === 'patrol' && x.sys === sys) || (watch && (x.sys === sys || s.systems[sys].links.includes(x.sys)))),
    );
  }

  // ------------------------------------------------------------------- arrival
  /** @param {State} s @param {Ship} ship @param {number} sys @returns {void} */
  function enter(s, ship, sys) {
    ship.sys = sys;
    ship.leg = null;
    chart(s, sys);
    const y = s.systems[sys],
      manual = !ship.order || ship.order.kind === 'scan' || ship.order.kind === 'land';
    if (U.chance(s, interceptChance(s, ship, sys))) {
      const who = U.weighted(s, hostiles(s, ship, sys), o => o.p)?.who,
        pirate = who === 'pirate' && threat(s, sys);
      if (pirate) Battle.start(s, ship, { craft: pirate, why: pirate.name + ' slides out of the glare and paints you.' });
      else if (who === 'law')
        Battle.start(s, ship, { foe: 'cutter', faction: y.owner, why: 'A cutter hails: "Open your hold, please. All of it."' });
      else
        Battle.start(s, ship, {
          foe: y.fray > 75 && U.chance(s, 0.4) ? 'weaver' : 'frayling',
          why: 'Loose thread, drifting. Then it notices you.',
        });
    } else if (manual && s.story.act > 0)
      World.maybe(s, U.chance(s, 0.35) ? 'lane' : 'arrive', { sys, body: -1, ship: ship.id, npc: null, site: -1 }, 0.17);
  }
  /** Mark a system visited and its neighbours detected.
   *  @param {State} s @param {number} sys @param {boolean} [quiet] @returns {void} */
  function chart(s, sys, quiet) {
    const y = s.systems[sys];
    for (const nb of y.links) if (s.systems[nb].known === 0) s.systems[nb].known = 1;
    if (y.known >= 2) return;
    y.known = 2;
    if (quiet) return;
    const first = !s.systems.some(o => o.sector === y.sector && o.known >= 2 && o.id !== sys);
    Paths.stat(s, 'charted');
    if (first) Paths.stat(s, 'sectors');
    const bonus = Paths.mod(s, 'surveyXp');
    if (bonus) s.credits += 60;
    Paths.gain(s, 'explore', (first ? 12 : 5) * (1 + bonus));
    s.score += first ? 40 : 10;
    Paths.stitch(s, 'explore', s.sectors[y.sector].hue, first ? 5 : 2);
    if (first)
      News.add(
        s,
        'you',
        'good',
        'First light in ' +
          s.sectors[y.sector].name + '. ' + (Atlas.SECTORS.find(k => k.id === s.sectors[y.sector].kind)?.blurb || ''),
        sys,
      );
    Game.signal({ cue: 'discover', at: sys });
  }
  /** @param {State} s @param {Ship} ship @returns {void} */
  function dock(s, ship) {
    ship.leg = null;
    ship.at = ship.dest;
    ship.path = [];
    ship.trips++;
    ship.visit = 0;
    const b = Eco.body(s, ship.at),
      p = Eco.port(s, ship.at);
    if (p) {
      Eco.note(s, p, ship.at);
      if (Paths.mod(s, 'mutualSpares')) ship.hp = stats(s, ship).hp;
      Jobs.arrive(s, ship);
    }
    const o = ship.order;
    if ((o?.kind === 'scan' || o?.kind === 'land') && o.body === ship.at)
      run(s, ship); // if something is holding the ship, the order keeps
    else if (o?.kind === 'loop') loopStop(s, ship, o);
    else if (!o) {
      Game.signal({ cue: 'arrive', at: ship.sys });
      if (p && s.story.act > 0) World.maybe(s, 'port', { sys: ship.sys, body: b.id, ship: ship.id, npc: null, site: -1 }, 0.16);
    }
  }

  // ------------------------------------------------------------------ surveying
  /** @param {State} s @param {Ship} ship @returns {number} */
  function surveyTicks(s, ship) {
    return Math.max(3, Math.round(D.TUNE.surveyTicks / stats(s, ship).survey));
  }
  /** @param {State} s @param {Ship} ship @returns {Result} */
  function survey(s, ship) {
    if (ship.at < 0) return { ok: false, msg: 'Reach a world first.' };
    if (Eco.body(s, ship.at).scan) return { ok: false, msg: 'Already surveyed.' };
    if (ship.busy) return { ok: false, msg: ship.name + ' is busy.' };
    const other = s.ships.find(x => x !== ship && x.at === ship.at && x.task === 'survey');
    if (other) return { ok: false, msg: other.name + ' is already reading it.' };
    ship.task = 'survey';
    ship.busy = surveyTicks(s, ship);
    Game.signal({ cue: 'survey' });
    return { ok: true, msg: 'Surveying ' + Eco.body(s, ship.at).name + '.' };
  }
  /** @param {State} s @param {Ship} ship @returns {void} */
  function surveyed(s, ship) {
    const b = Eco.body(s, ship.at),
      y = s.systems[ship.sys];
    if (b.scan) return; // somebody published it while you were reading
    b.scan = 1;
    const trait = Atlas.BODY_TRAITS.find(t => t.id === b.trait),
      sysTrait = Atlas.SYS_TRAITS.find(t => t.id === y.trait);
    const n = Math.round(
      (D.TUNE.dataBase + (trait?.data || 0) + (b.life ? 8 : 0) + y.danger * 14 + (y.wonder ? 40 : 0)) *
        (1 + (sysTrait?.fx.data || 0) + World.data(s, ship.sys)),
    );
    ship.data += n;
    Paths.stat(s, 'surveyed');
    const bonus = Paths.mod(s, 'surveyXp');
    Paths.gain(s, 'explore', 5 * (1 + bonus) + (b.life ? 3 : 0));
    s.score += 6;
    let extra = '';
    if (Paths.mod(s, 'firstFruits')) {
      const g = U.pick(s, D.BODIES[b.type].goods),
        got = load(s, ship, g === 'RELIC' ? 'CRYSTAL' : g, 6 * Paths.mod(s, 'firstFruits'));
      if (got) extra = ' Brought home ' + got + ' ' + D.GOODS[g === 'RELIC' ? 'CRYSTAL' : g].name + '.';
    }
    Paths.stitch(s, 'explore', 188 + (b.life ? -60 : 0), 1 + n / 14);
    if (s.stats.surveyed % 20 === 0) {
      const t = World.fragment(s);
      if (t) extra += ' The readings add up to something: "' + t + '".';
    }
    if (y.bodies.every(o => o.scan) && y.known < 3) {
      y.known = 3;
      Paths.gain(s, 'explore', 6);
      s.score += 20;
      if (y.wonder) {
        Paths.stat(s, 'wonders');
        s.insight++;
        s.score += 200;
        Paths.gain(s, 'explore', 25);
        News.add(s, 'you', 'good', y.name + ' surveyed. ' + y.note + ' +1 insight.', y.id);
        World.fragment(s);
      }
    }
    if (y.fray > 0) {
      // to read a place properly is to remind it what it is
      Fray.ebb(s, y, D.TUNE.surveyEbb);
      extra += ' The Fray here loosens to ' + Math.round(y.fray) + '%.';
    }
    Jobs.surveyed(s, y.id);
    Story.surveyed(s, y.id);
    const found = b.sites.filter(x => !x.done).length;
    if (!ship.order)
      Game.signal({
        cue: found || b.life ? 'discover' : 'survey',
        tone: 'good',
        toast:
          b.name + ': ' + n + ' data' + (b.life ? ', a creature called the ' + b.life.name : '') +
          (found ? ', ' + U.plural(found, 'site') + ' to explore' : '') + '.' + extra,
        at: y.id,
      });
    if (!ship.order && s.story.act > 0 && b.type !== 'belt' && b.type !== 'station')
      World.maybe(s, 'orbit', { sys: y.id, body: b.id, ship: ship.id, npc: null, site: -1 }, b.life ? 0.3 : 0.07);
  }
  /** @param {State} s @param {Ship} ship @param {number} site @returns {Result} */
  function land(s, ship, site) {
    if (ship.at < 0) return { ok: false, msg: 'Reach the world first.' };
    const b = Eco.body(s, ship.at),
      x = b.sites[site];
    if (!b.scan) return { ok: false, msg: 'Survey it before you put boots down.' };
    if (!x || x.done) return { ok: false, msg: 'Nothing left to find there.' };
    if (x.kind === 'nest')
      return Battle.start(s, ship, {
        foe: s.systems[ship.sys].fray > 70 ? 'weaver' : 'frayling',
        nest: true,
        why: 'The nest turns, all its loose ends at once.',
      });
    return World.expedition(s, ship, b, site);
  }

  // ------------------------------------------------------------ standing orders
  /** @param {State} s @param {Ship} ship @param {Order | null} order @returns {Result} */
  function setOrder(s, ship, order) {
    if (order?.kind === 'loop') {
      if (order.stops.length < 2) return { ok: false, msg: 'A loop needs two ports.' };
      for (const x of order.stops) if (!Eco.port(s, x.body)) return { ok: false, msg: 'Every stop needs an open market.' };
      if (!Paths.mod(s, 'loops') && s.ships.some(o => o !== ship && o.order?.kind === 'loop'))
        return { ok: false, msg: 'One ship may loop until you learn Standing Orders.' };
    }
    if (order?.kind === 'survey' && !Paths.mod(s, 'autoSurvey'))
      return { ok: false, msg: 'Learn Wandering Orders in the Astrolabe first.' };
    if (order?.kind === 'patrol') {
      if (!Paths.mod(s, 'patrol')) return { ok: false, msg: 'Learn Night Watch in the Astrolabe first.' };
      if (!armed(s, ship)) return { ok: false, msg: 'Needs at least 12 guns.' };
    }
    ship.order = order;
    if (order && !ship.leg) run(s, ship);
    return { ok: true, msg: order ? 'Orders understood.' : ship.name + ' awaits orders.' };
  }
  /** Decide what an idle ship with standing orders does next. @param {State} s @param {Ship} ship @returns {void} */
  function run(s, ship) {
    const o = ship.order;
    if (!o || ship.leg || ship.busy || ship.at < 0) return;
    if (o.kind === 'loop') {
      if (ship.at === o.stops[o.i].body) loopStop(s, ship, o);
      else go(s, ship, o.stops[o.i].body);
    } else if (o.kind === 'scan') {
      if (ship.at === o.body) {
        ship.order = null;
        const r = survey(s, ship);
        if (!r.ok) Game.signal({ toast: ship.name + ': ' + r.msg, at: ship.sys });
      } else go(s, ship, o.body);
    } else if (o.kind === 'land') {
      if (ship.at === o.body) {
        ship.order = null;
        land(s, ship, o.site);
      } else go(s, ship, o.body);
    } else if (o.kind === 'patrol') {
      const y = s.systems[o.sys];
      if (ship.sys !== o.sys) {
        if (y.bodies.length) go(s, ship, (y.bodies.find(b => b.port) || y.bodies[0]).id);
        return;
      }
      const foe = threat(s, o.sys);
      if (foe && ship.hp > stats(s, ship).hp * 0.45) {
        Battle.start(s, ship, { craft: foe, why: ship.name + ' finds ' + foe.name + ' on its watch.' });
        if (!s.ships.includes(ship)) return;
      } else if (s.t % 40 === 0) y.danger = Math.max(0, Math.round((y.danger - 0.01) * 1000) / 1000);
      if (ship.hp < stats(s, ship).hp * 0.6 && Eco.port(s, ship.at) && s.credits > 200) repair(s, ship);
    } else if (o.kind === 'survey') wander(s, ship);
  }
  /** @param {State} s @param {Ship} ship @returns {void} */
  function wander(s, ship) {
    if (ship.data > 0 && Eco.port(s, ship.at)) {
      sellQuiet(s, ship);
    }
    if (ship.hp < stats(s, ship).hp * 0.5 && Eco.port(s, ship.at) && s.credits > 100) repair(s, ship);
    const here = s.systems[ship.sys].bodies; // two surveyors never read the same world
    const open = /** @param {WorldBody} b */ b =>
      !b.scan &&
      !s.ships.some(
        x => x !== ship && (x.leg ? x.dest === b.id && x.order?.kind === 'survey' : x.at === b.id && x.task === 'survey'),
      );
    if (open(Eco.body(s, ship.at))) {
      survey(s, ship);
      return;
    }
    const next = here
      .filter(open)
      .sort((a, b) => Math.abs(a.orbit - Eco.body(s, ship.at).orbit) - Math.abs(b.orbit - Eco.body(s, ship.at).orbit))[0];
    if (next) {
      go(s, ship, next.id);
      return;
    }
    const d = U.hops(s.systems, [ship.sys]);
    let best = -1,
      score = Infinity;
    const selling = ship.data >= 160 || ship.hp < stats(s, ship).hp * 0.5;
    for (const y of s.systems) {
      if (y.known < 1 || d[y.id] < 1 || y.fray >= 35) continue;
      if (selling ? !y.bodies.some(b => Eco.port(s, b.id)) || y.known < 2 : y.known >= 3 || !y.bodies.some(open)) continue;
      const v = d[y.id] + (threat(s, y.id) ? 3 : 0);
      if (v < score) {
        score = v;
        best = y.id;
      }
    }
    if (best < 0 && s.systems.some(y => y.known >= 1 && y.fray < 35 && d[y.id] >= 0 && y.bodies.some(b => !b.scan))) {
      ship.busy = 30;
      ship.task = 'hold';
      return;
    } // others are on the last of it
    if (best < 0) {
      ship.order = null;
      News.add(s, 'you', 'good', ship.name + ' has run out of unknown sky within reach.');
      return;
    }
    const y = s.systems[best];
    const to = (selling ? y.bodies.find(b => Eco.port(s, b.id)) : null) || y.bodies.find(open) || y.bodies[0];
    if (!go(s, ship, to.id).ok) ship.order = null;
  }
  /** @param {State} s @param {Ship} ship @returns {void} */
  function sellQuiet(s, ship) {
    Eco.sellData(s, ship);
  }
  /** One stop on a loop: sell what was carried here, buy what pays next.
   *  @param {State} s @param {Ship} ship @param {Extract<Order, { kind: 'loop' }>} o @returns {void} */
  function loopStop(s, ship, o) {
    const at = ship.at,
      next = (o.i + 1) % o.stops.length,
      stop = o.stops[o.i],
      to = o.stops[next].body;
    if (at !== stop.body) {
      go(s, ship, stop.body);
      return;
    }
    if (!Eco.port(s, at) || !Eco.port(s, to) || World.closed(s, at)) {
      o.paused = 'a market on this loop has closed';
      ship.busy = 30;
      ship.task = 'hold';
      return;
    }
    const before = s.credits;
    let sold = 0;
    for (const g of /** @type {GoodId[]} */ (Object.keys(ship.cargo))) {
      const n = Eco.bought(ship, g) - Eco.bought(ship, g, at); // never sells gifts, or goods back to their own shelf
      if (n > 0 && Eco.sell(s, ship, g, n).ok) sold += n;
    }
    if (ship.data) sellQuiet(s, ship);
    if (sold) {
      o.trips++;
      Paths.stat(s, 'loopTrips');
      if (s.t % 3 === 0) Game.signal({ cue: 'sell' });
    }
    const smart = Paths.mod(s, 'smartLoop');
    /** @param {number} from @param {number} dest @param {GoodId | null} want @returns {{ good: GoodId, n: number, profit: number } | null} */
    const cargo = (from, dest, want) =>
      smart || want ? Eco.bestTrade(s, from, dest, free(s, ship), { only: smart ? null : want, purse: s.credits, ship }) : null;
    const best = cargo(at, to, stop.buy),
      then = o.stops[next],
      after = o.stops[(next + 1) % o.stops.length];
    const fuel = plan(s, ship, to)?.cost || 0,
      ahead = cargo(to, after.body, then.buy)?.profit || 0;
    const pays = (best?.profit || 0) + ahead * 0.8 > fuel * 2 + 12; // never burn fuel for nothing
    if (best && pays) Eco.buy(s, ship, best.good, best.n);
    if (ship.hp < stats(s, ship).hp * 0.6 && s.credits > 300) repair(s, ship);
    o.profit += s.credits - before;
    o.i = next;
    delete o.paused;
    if (!pays) {
      // neither leg pays just now: let the markets breathe
      o.paused = 'waiting for a better margin';
      ship.busy = 24;
      ship.task = 'hold';
      o.i = (next + o.stops.length - 1) % o.stops.length;
      return;
    }
    go(s, ship, to);
  }

  // ---------------------------------------------------------------------- tick
  /** @param {State} s @returns {void} */
  function tick(s) {
    for (const ship of s.ships.slice()) {
      if (s.pending.length && !ship.leg) continue;
      const st = ship.hp < 1 || s.t % 6 === 0 ? stats(s, ship) : null;
      if (st?.mend && ship.hp < st.hp) ship.hp = Math.min(st.hp, ship.hp + st.mend);
      if (ship.leg) {
        ship.leg.t++;
        if (ship.leg.t < ship.leg.dur) continue;
        if (ship.leg.kind === 'hop') {
          const to = ship.leg.to;
          ship.leg = null;
          ship.at = to;
          if (ship.dest === to) dock(s, ship);
          else depart(s, ship);
        } else {
          enter(s, ship, ship.leg.to);
          if (s.ships.includes(ship) && !ship.leg) depart(s, ship);
        }
      } else if (ship.busy > 0) {
        if (--ship.busy === 0) {
          const task = ship.task;
          ship.task = null;
          if (task === 'survey') surveyed(s, ship);
          run(s, ship);
        }
      } else if (ship.order) run(s, ship);
    }
  }

  /** Weftlines: tie two visited systems together for good.
   *  @param {State} s @param {number} a @param {number} b @returns {{ ok: boolean, cost: number, why: string }} */
  function weaveCost(s, a, b) {
    const A = s.systems[a],
      B = s.systems[b],
      len = A && B ? U.dist(A, B) : 0,
      cost = Math.round(900 + len * 55);
    const why = !Paths.mod(s, 'weaveLanes')
      ? 'Learn Weftlines on the Astrolabe first.'
      : !A || !B || a === b
        ? 'Choose two systems.'
        : A.known < 2 || B.known < 2
          ? 'Visit both ends first.'
          : A.links.includes(b)
            ? 'They are already joined.'
            : len > D.TUNE.spacing * 5
              ? 'Too far for one lane.'
              : s.credits < cost
                ? 'Needs ' + U.fmt(cost) + ' credits.'
                : '';
    return { ok: !why, cost, why };
  }
  /** @param {State} s @param {number} a @param {number} b @returns {Result} */
  function weave(s, a, b) {
    const c = weaveCost(s, a, b);
    if (!c.ok) return { ok: false, msg: c.why };
    s.credits -= c.cost;
    s.systems[a].links.push(b);
    s.systems[b].links.push(a);
    s.lanes.push({ a, b, len: Math.round(U.dist(s.systems[a], s.systems[b]) * 10) / 10, woven: true, flow: 0 });
    Paths.stat(s, 'woven');
    Paths.gain(s, 'explore', 20);
    Paths.stitch(s, 'explore', 188, 8);
    s.score += 80;
    News.add(
      s,
      'you',
      'good',
      'A new lane: ' + s.systems[a].name + ' to ' + s.systems[b].name + '. It was not there this morning.',
      a,
    );
    Game.signal({ cue: 'build', at: a });
    return { ok: true, msg: 'Woven: ' + s.systems[a].name + ' to ' + s.systems[b].name + '.' };
  }

  /** A ship is gone. Everything aboard goes with it, except the people.
   *  @param {State} s @param {Ship} ship @param {string} how @returns {void} */
  function lose(s, ship, how) {
    const i = s.ships.indexOf(ship);
    if (i < 0) return;
    s.ships.splice(i, 1);
    Paths.stat(s, 'shipsLost');
    Jobs.shipLost(s, ship);
    News.add(
      s,
      'you',
      'bad',
      ship.name + ' was lost: ' + how + ' ' + ship.captain.name + ' and the crew made the pods.',
      ship.sys,
    );
    Game.signal({ cue: 'lose', tone: 'bad', toast: ship.name + ' is lost. The crew are safe.' });
    if (s.ships.length) {
      Story.letter(s, 'firstLoss');
      return;
    }
    if (s.slack > 0) {
      s.slack--;
      const home = s.systems[s.home].bodies.find(b => Eco.port(s, b.id)) || s.systems[s.home].bodies[0];
      const loan = create(s, 'sparrow', home.id);
      s.credits = Math.max(s.credits, 300);
      News.add(
        s,
        'you',
        'odd',
        'The Guild lends you ' +
          loan.name + '. ' + (s.slack ? U.plural(s.slack, 'loan') + ' left.' : 'There will not be another.'),
        s.home,
      );
      Story.letter(s, 'firstLoss');
    } else Story.end(s, false, 'slack', { SHIP: ship.name });
  }

  return {
    byId,
    stats,
    used,
    free,
    armed,
    load,
    trim,
    captain,
    create,
    hasYard,
    price,
    buy,
    scrap,
    fit,
    unfit,
    repairCost,
    repair,
    lane,
    laneTicks,
    plan,
    go,
    interceptChance,
    threat,
    guarded,
    chart,
    surveyTicks,
    survey,
    land,
    setOrder,
    weaveCost,
    weave,
    tick,
    lose,
    MAX,
  };
})();

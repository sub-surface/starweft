/* STARWEFT story.js - the shape of a run. The Wake (tutorial), three acts of
   knots, the Lattice, the storm and the endings. DOM-free. */
// @ts-check

const Story = (() => {
  /** @typedef {{ id: string, title: string, goal: string, done: (s: State) => boolean, enter?: (s: State) => void, at?: (s: State) => number }} Step */
  /** @param {State} s @param {PortKindId} kind @returns {number} */
  function homePort(s, kind) {
    return s.systems[s.home].bodies.find(b => b.port?.kind === kind)?.id ?? s.home * 16;
  }
  /** @param {State} s @returns {number} the home world with something to find */
  function digSite(s) {
    return (
      s.systems[s.home].bodies.find(b => !b.port && b.sites.some(x => x.kind === 'ruin'))?.id ??
      s.systems[s.home].bodies.find(b => b.sites.length)?.id ??
      0
    );
  }

  /** Act 0. Every step is true of the world, not of which button was pressed,
   *  so doing things out of order only makes it shorter.
   *  @type {Step[]} */
  const STEPS = [
    {
      id: 'wake',
      title: 'Look at home',
      goal: 'Open the home system',
      done: s => !!s.flags.looked || s.ships.some(x => x.trips > 0),
      at: s => homePort(s, 'capital'),
    },
    {
      id: 'belt',
      title: 'Go to the Belt',
      goal: 'Send your ship to the mine',
      done: s => s.stats.sold > 0 || s.ships.some(x => x.at === homePort(s, 'mine') || (x.cargo.ORE || 0) > 0),
      at: s => homePort(s, 'mine'),
    },
    {
      id: 'buy',
      title: 'Fill the hold',
      goal: 'Buy ore',
      done: s =>
        s.stats.sold > 0 ||
        s.ships.some(x => (x.cargo.ORE || 0) >= Math.min(5, (x.cargo.ORE || 0) + Fleet.free(s, x)) && !!x.cargo.ORE),
      at: s => homePort(s, 'mine'),
    },
    {
      id: 'home',
      title: 'Bring it home',
      goal: 'Fly the ore to the capital',
      done: s => s.stats.sold > 0 || s.ships.some(x => x.at === homePort(s, 'capital') && (x.cargo.ORE || 0) > 0),
      at: s => homePort(s, 'capital'),
    },
    { id: 'sell', title: 'Sell it', goal: 'Sell the ore', done: s => s.stats.sold > 0, at: s => homePort(s, 'capital') },
    {
      id: 'job',
      title: 'Make a promise',
      goal: 'Accept a contract',
      done: s => Jobs.active(s).length > 0 || s.stats.jobsKept > 0,
      enter: s => stageJob(s),
    },
    {
      id: 'deliver',
      title: 'Keep it',
      goal: 'Buy food at the farm and deliver it',
      done: s => s.stats.jobsKept > 0,
      at: s => Jobs.active(s)[0]?.target ?? homePort(s, 'farm'),
    },
    {
      id: 'survey',
      title: 'Read a world',
      goal: 'Fly to the marked world and survey it',
      done: s => Eco.body(s, digSite(s)).scan === 1,
      at: digSite,
    },
    { id: 'land', title: 'Boots on the ground', goal: 'Land at the site', done: s => s.stats.landings > 0, at: digSite },
    {
      id: 'fight',
      title: 'Company',
      goal: 'Answer what they mean to do',
      done: s => !!s.flags.fought && !s.pending.length,
      enter: s => {
        s.flags.fought = s.t || 1;
        Battle.start(s, s.ships[0], { foe: 'corsair', why: 'A hull with no name pulls out from behind the moon.' });
      },
    },
    {
      id: 'loop',
      title: 'Let it run itself',
      goal: 'Set the ore run as a standing loop',
      done: s => s.ships.some(x => x.order?.kind === 'loop'),
    },
    {
      id: 'charter',
      title: 'Bend a rule',
      goal: 'Choose a charter',
      done: s => s.charters.length > 0,
      enter: s => Paths.draft(s, 'The Guild keeps a drawer of charters nobody has asked for in a century.'),
    },
    { id: 'done', title: 'The recording ends', goal: 'Begin', done: () => false },
  ];
  /** @param {State} s @returns {void} */
  function stageJob(s) {
    if (Jobs.offers(s).length || Jobs.active(s).length) return;
    const to = homePort(s, 'mine'),
      p = Eco.port(s, to);
    Jobs.offer(s, {
      kind: 'haul',
      good: 'FOOD',
      from: to,
      target: to,
      need: 6,
      hops: 0,
      pay: 260,
      ttl: s.t + 1e6,
      title: 'Supper for ' + (p?.name || 'the Belt'),
      brief: 'Six crates of food. The miners have been eating the emergency biscuits, and it is not an emergency.',
    });
  }
  /** @param {State} s @returns {Step | null} */
  function step(s) {
    return s.story.act === 0 ? STEPS[s.story.step] || null : null;
  }

  // --------------------------------------------------------------------- acts
  /** @param {State} s @param {number} act @returns {void} */
  function beginAct(s, act) {
    s.story.act = act;
    s.story.step = 0;
    s.story.actStart = s.t;
    s.story.knots = [];
    s.story.base = Object.assign({}, s.stats);
    if (s.launch.mode !== 'daily') s.pending.push({ kind: 'act', act });
    if (act === 1 || act === 5) Fray.arm(s);
    if (act === 2) Fray.hurry(s);
    if (act >= 1 && act <= 3 && s.launch.mode === 'campaign') letter(s, /** @type {'act1'} */ ('act' + act));
    if (act === 4) {
      const y = s.systems[s.story.lattice];
      if (y.known < 2) Fleet.chart(s, y.id, true);
      letter(s, 'lattice', y.id);
    }
    if (act > 1 && act < 5) Paths.draft(s, 'The work has outgrown your old papers.');
    else if (!s.charters.length) Paths.draft(s, 'The Guild keeps a drawer of charters nobody has asked for in a century.');
    if (act === 1 || act === 5) for (let i = 0; i < 12; i++) Jobs.restock(s);
    Game.signal({ cue: 'knot' });
  }
  /** What is left of a wave reaches the bridge. @param {State} s @param {FoeId} foe @param {number} share 0..1 of it still standing @returns {void} */
  function struck(s, foe, share) {
    const st = s.story.storm;
    if (!st) return;
    st.hold -= (foe === 'selvage' ? 20 : 12) * share;
    News.add(
      s,
      'fray',
      'bad',
      D.FOES[foe].name + ' struck the Lattice' + (share < 1 ? ', what was left of it.' : ' with nobody in the way.'),
      s.story.lattice,
    );
    Game.signal({ cue: 'hit', tone: 'bad', toast: D.FOES[foe].name + ' strikes the Lattice.' });
  }
  /** Leave the tutorial, wherever it is, in a fair state. @param {State} s @returns {Result} */
  function skip(s) {
    if (s.story.act !== 0) return { ok: false, msg: 'Already under way.' };
    for (const j of s.jobs) if (j.state === 'active' || j.state === 'offer') j.state = 'gone';
    beginAct(s, 1);
    return { ok: true, msg: 'Good luck, Seven.' };
  }
  /** Where a knot starts counting. An act counts from its own first day. Free Play has every
   *  knot at once, so a later one on the same count begins where the earlier ones end.
   *  @param {State} s @param {KnotDef} k @returns {number} */
  function start(s, k) {
    if (k.total || D.LEVEL_STATS.includes(k.stat)) return 0;
    if (s.story.act !== 5) return s.story.base[k.stat] || 0;
    return D.KNOTS.reduce((t, o) => (o.stat === k.stat && o.act < k.act && !o.total ? t + o.goal : t), 0);
  }
  /** @param {State} s @param {KnotDef} k @returns {number} progress toward a knot, 0..goal */
  function progress(s, k) {
    return U.clamp(s.stats[k.stat] - start(s, k), 0, k.goal);
  }
  /** The knots on the table: this act's in a campaign, all of them in Free Play.
   *  @param {State} s @returns {KnotDef[]} */
  function knots(s) {
    return s.story.act === 5 ? D.KNOTS : D.KNOTS.filter(k => k.act === s.story.act);
  }
  /** @param {State} s @returns {void} */
  function tie(s) {
    for (const k of knots(s)) {
      if (s.story.knots.includes(k.id) || progress(s, k) < k.goal) continue;
      s.story.knots.push(k.id);
      s.insight++;
      s.score += 150 * k.act;
      Paths.stitch(s, k.strand, Paths.INFO[k.strand].hue, 9);
      News.add(s, 'you', 'good', 'Knot tied: ' + k.name + '. +1 insight.');
      Game.signal({ cue: 'knot', tone: 'good', toast: 'Knot tied: ' + k.name });
    }
    const act = D.ACTS[s.story.act];
    if (act.need && s.story.knots.length >= act.need) beginAct(s, s.story.act + 1);
  }

  // ------------------------------------------------------------- the Lattice
  /** @type {Record<Strand, { name: string, desc: string, goods: GoodId[], also: string }>} */
  const PIECES = {
    trade: {
      name: 'The Span',
      desc: 'What you have carried.',
      goods: ['ALLOY', 'TECH'],
      also: 'Alloy and tech, delivered here.',
    },
    explore: {
      name: 'The Pattern',
      desc: 'What you have learned.',
      goods: ['RELIC'],
      also: 'Relics delivered here, insight from anywhere, and every world surveyed.',
    },
    combat: {
      name: 'The Watch',
      desc: 'What you have kept safe.',
      goods: ['CLOTH'],
      also: 'Cloth for the pickets here, and every fight won or nest cleared anywhere.',
    },
  };
  /** Put work into the bridge. What one piece cannot use, the neediest other
   *  piece takes at 60%, so any kind of run can finish all three.
   *  @param {State} s @param {Strand} k @param {number} n @returns {void} */
  function give(s, k, n) {
    if (s.story.act !== 4) return;
    if (s.story.storm) {
      s.story.storm.hold = Math.min(100, s.story.storm.hold + n * 0.3);
      return;
    }
    const p = s.story.pieces,
      room = D.BRIDGE.need - p[k],
      put = Math.min(room, n);
    p[k] = Math.round((p[k] + put) * 10) / 10;
    let rest = (n - put) * 0.6;
    for (const o of Paths.STRANDS.slice().sort((a, b) => p[a] - p[b])) {
      const add = Math.min(rest, D.BRIDGE.need - p[o]);
      p[o] = Math.round((p[o] + add) * 10) / 10;
      rest -= add;
    }
    if (raised(s) && !s.flags.raised) {
      s.flags.raised = s.t;
      Game.signal({ cue: 'knot', tone: 'good', toast: 'All three pieces are ready. Raise the bridge when you are.' });
    }
  }
  /** @param {State} s @returns {boolean} */
  function raised(s) {
    return Paths.STRANDS.every(k => s.story.pieces[k] >= D.BRIDGE.need);
  }
  /** Hand over cargo or insight at the Lattice.
   *  @param {State} s @param {Ship | null} ship @param {GoodId | 'insight'} what @returns {Result} */
  function contribute(s, ship, what) {
    if (s.story.act !== 4) return { ok: false, msg: 'There is nothing to build yet.' };
    if (what === 'insight') {
      if (s.insight < 1) return { ok: false, msg: 'You have no insight to spare.' };
      s.insight--;
      give(s, 'explore', D.BRIDGE.insight);
      return { ok: true, msg: 'You explain what you know. They write it down.' };
    }
    const k = Paths.STRANDS.find(o => PIECES[o].goods.includes(what));
    if (!k) return { ok: false, msg: 'The bridge has no use for that.' };
    if (!ship || ship.sys !== s.story.lattice || ship.leg) return { ok: false, msg: 'Bring it to the Lattice.' };
    const n = ship.cargo[what] || 0,
      per = D.BRIDGE[/** @type {'ALLOY'} */ (what)];
    if (!n) return { ok: false, msg: 'None aboard ' + ship.name + '.' };
    const left = s.story.storm
      ? Infinity
      : D.BRIDGE.need -
        s.story.pieces[k] + Paths.STRANDS.reduce((t, o) => t + (o === k ? 0 : D.BRIDGE.need - s.story.pieces[o]), 0) / 0.6;
    const take = Math.min(n, Math.ceil(left / per));
    if (take <= 0) return { ok: false, msg: 'The bridge has all it needs.' };
    Eco.drop(ship, what, take);
    give(s, k, take * per);
    Paths.gain(s, k, Math.min(20, take * per * 0.25));
    s.score += Math.round(take * per);
    Game.signal({ cue: 'build' });
    return { ok: true, msg: take + ' ' + D.GOODS[what].name + ' worked into ' + PIECES[k].name + '.' };
  }
  /** Everyone who will come if you call. @param {State} s @returns {string[]} */
  function allies(s) {
    const out = D.FACTION_IDS.filter(f => f !== 'free' && s.rep[f] >= 25).map(f => D.FACTIONS[f].name);
    for (const n of Object.values(s.npcs)) if (n.alive && n.role !== 'crew' && n.bond >= 35) out.push(n.name);
    if (s.flags.stance_hold) out.push('The Vigil patrols you asked for');
    if (s.flags.stance_listen) out.push('Eleven boxes of sealed archive');
    if (s.flags.stance_leave) out.push('A lifeboat at every port');
    if (s.stats.happyPorts >= 4) out.push(U.plural(s.stats.happyPorts, 'grateful port'));
    return out;
  }
  /** Share of the storm being held off, and why. @param {State} s @returns {{ guns: number, friends: number, works: number }} */
  function shelter(s) {
    const guns = s.ships.filter(x => x.sys === s.story.lattice && !x.leg).reduce((t, x) => t + Fleet.stats(s, x).guns, 0);
    return {
      guns: Math.min(0.42, guns / 160),
      friends: Math.min(0.35, allies(s).length * 0.05),
      works: Math.min(0.15, s.stats.works * 0.02),
    };
  }
  const STORM = 480,
    WAVES = [0.18, 0.45, 0.72, 0.92];
  /** @param {State} s @returns {Result} begin the storm, on your terms */
  function raise(s) {
    if (s.story.act !== 4 || s.story.storm) return { ok: false, msg: 'Not now.' };
    if (!raised(s)) return { ok: false, msg: 'The bridge needs all three pieces.' };
    s.story.storm = { from: s.t, until: s.t + STORM, hold: 100 };
    s.flags.waves = 0;
    letter(s, 'storm', s.story.lattice);
    News.add(s, 'fray', 'bad', 'The bridge is up, and everything loose in the galaxy has turned to look at it.', s.story.lattice);
    Game.signal({ cue: 'alarm', at: s.story.lattice });
    return { ok: true, msg: 'The bridge is raised. Hold it.' };
  }
  /** @param {State} s @returns {void} */
  function storm(s) {
    const st = s.story.storm;
    if (!st) return;
    const h = shelter(s);
    st.hold -= 0.19 * (1 - h.guns - h.friends - h.works) * (1 + Paths.mod(s, 'fraySpeed') * 0.4);
    const w = s.flags.waves || 0;
    if (w < WAVES.length && s.t >= st.from + STORM * WAVES[w]) {
      s.flags.waves = w + 1;
      const last = w === WAVES.length - 1,
        foe = /** @type {FoeId} */ (last ? 'selvage' : w ? 'weaver' : 'frayling');
      const here = s.ships
        .filter(x => x.sys === s.story.lattice && !x.leg)
        .sort((a, b) => Fleet.stats(s, b).guns - Fleet.stats(s, a).guns)[0];
      if (here && Fleet.stats(s, here).guns >= 12)
        Battle.start(s, here, {
          foe,
          wave: true,
          why: last ? 'The edge of the cloth arrives, folding as it comes.' : 'It comes down the lane in one piece.',
        });
      else struck(s, foe, 1);
    }
    if (st.hold <= 0) {
      end(s, false, 'storm', {});
      return;
    }
    if (s.t < st.until) return;
    s.story.storm = null;
    for (const y of s.systems) if (y.fray) Fray.ebb(s, y, 40);
    s.score += 1500 + Math.round(st.hold * 10);
    s.pending.push({ kind: 'ending' });
    News.add(s, 'you', 'good', 'The storm has passed. The bridge is standing.', s.story.lattice);
    Game.signal({ cue: 'win' });
  }

  // ------------------------------------------------------------------ endings
  /** Endings open to this run. @param {State} s @returns {Array<{ def: EndingDef, open: boolean }>} */
  function endings(s) {
    const lean = Paths.dominant(s);
    return Stories.ENDINGS.map(def => ({ def, open: def.need === lean || Paths.rank(s, def.need) >= 3 }));
  }
  /** @param {State} s @param {string} id @returns {Result} */
  function finish(s, id) {
    if (s.pending[0]?.kind !== 'ending') return { ok: false, msg: 'Not yet.' };
    const e = endings(s).find(x => x.def.id === id);
    if (!e || !e.open) return { ok: false, msg: 'You do not know how to do that.' };
    s.pending.shift();
    s.story.ending = e.def.id;
    s.score += 1000;
    const text = U.fill(
      e.def.text[Paths.dominant(s)] + '\n\n' + e.def.after,
      World.vars(s, { sys: s.story.lattice, body: -1, ship: s.ships[0]?.id ?? -1, npc: null, site: -1 }),
    );
    close(s, true, e.def.id, text);
    return { ok: true };
  }
  /** @param {State} s @param {boolean} won @param {string} cause @param {string} text @returns {void} */
  function close(s, won, cause, text) {
    s.over = { won, cause, text, t: s.t };
    s.pending = [{ kind: 'over' }];
    Game.signal({ cue: won ? 'win' : 'lose' });
  }
  /** @param {State} s @param {boolean} won @param {'home' | 'slack' | 'storm' | 'daily'} cause @param {Record<string, string>} vars @returns {void} */
  function end(s, won, cause, vars) {
    if (s.over) return;
    const home = s.systems[s.home],
      base = World.vars(s, {
        sys: s.home,
        body: home.bodies.find(b => b.port)?.id ?? -1,
        ship: s.ships[0]?.id ?? -1,
        npc: null,
        site: -1,
      });
    close(s, won, cause, U.fill(U.pick(s, Stories.DEATHS[cause]), Object.assign(base, vars)));
  }
  /** Keep playing after an ending. @param {State} s @returns {Result} */
  function carryOn(s) {
    if (!s.over || !s.over.won || s.launch.mode === 'daily') return { ok: false, msg: 'This thread is finished.' };
    s.over = null;
    s.pending = [];
    beginAct(s, 5);
    s.flags.carried = 1;
    for (const k of knots(s)) if (progress(s, k) >= k.goal && !s.story.knots.includes(k.id)) s.story.knots.push(k.id); // already done, already paid for
    return { ok: true };
  }
  /** The number on the wall. Credits count, a little. @param {State} s @returns {number} */
  function score(s) {
    return Math.max(
      0,
      Math.round(
        (s.score + s.credits / 25) *
          Math.max(
            0.3,
            D.PRESSURES[s.launch.pressure].score + s.launch.conditions.reduce((t, c) => t + D.CONDITIONS[c].score, 0),
          ),
      ),
    );
  }

  // -------------------------------------------------------------------- hooks
  /** @param {State} s @param {keyof typeof Stories.LETTERS} key @param {number} [sys] @returns {void} each letter comes once */
  function letter(s, key, sys = s.home) {
    const v = Stories.LETTERS[key];
    if (!v || s.seen[v.id] !== undefined || s.launch.mode === 'daily' || s.story.act === 0) return;
    const body = s.systems[sys].bodies.find(b => b.port)?.id ?? -1;
    World.present(s, v, { sys, body, ship: s.ships[0]?.id ?? -1, npc: null, site: -1 });
  }
  /** @param {State} s @param {number} _sys @returns {void} */
  function surveyed(s, _sys) {
    give(s, 'explore', D.BRIDGE.survey);
  }
  /** @param {State} s @param {Battle} b @returns {void} */
  function defeated(s, b) {
    if (s.story.storm && b.sys === s.story.lattice)
      s.story.storm.hold = Math.min(100, s.story.storm.hold + (b.foe === 'selvage' ? 25 : 12));
    else give(s, 'combat', b.nest ? D.BRIDGE.purge : 6);
  }

  /** Advance anything that is now true. Safe to call at any moment.
   *  @param {State} s @returns {void} */
  function check(s) {
    if (s.over) return;
    if (s.story.act === 0) {
      for (let st = step(s); st && !s.pending.length; st = step(s)) {
        if ((st.id === 'job' || st.id === 'deliver') && s.stats.jobsKept === 0) stageJob(s);
        if (!st.done(s)) return;
        s.story.step++;
        step(s)?.enter?.(s);
        Game.signal({ cue: 'knot' });
      }
      return;
    }
    if (s.story.act !== 4 && !s.pending.length) tie(s);
  }
  /** @param {State} s @returns {void} */
  function tick(s) {
    if (s.story.act === 4) storm(s);
    if (s.story.act === 0 && (s.t > D.TUNE.wakeTicks || s.stats.profit > D.TUNE.wakeProfit)) {
      skip(s);
      Game.signal({ toast: 'The recording clicks off. You plainly know the way from here.', tone: 'good' });
    }
    if (s.launch.mode === 'daily' && s.t >= D.TUNE.dailyTicks) end(s, true, 'daily', {});
    check(s);
  }
  /** @param {State} s @returns {void} */
  function begin(s) {
    if (s.launch.mode === 'campaign' && s.launch.tutorial) {
      s.story.act = 0;
      const mine = Eco.port(s, homePort(s, 'mine')),
        capital = Eco.port(s, homePort(s, 'capital')); // the first trade anyone makes here must pay
      if (mine && capital) {
        mine.stock.ORE = Math.round(mine.cap.ORE * 0.92);
        capital.stock.ORE = Math.round(capital.cap.ORE * 0.08);
      }
      return;
    }
    beginAct(s, s.launch.mode === 'campaign' ? 1 : 5);
    if (s.story.act === 5) s.story.base = {};
  }

  return {
    STEPS,
    PIECES,
    STORM,
    step,
    beginAct,
    skip,
    progress,
    knots,
    give,
    raised,
    contribute,
    allies,
    shelter,
    struck,
    raise,
    endings,
    finish,
    end,
    carryOn,
    score,
    letter,
    surveyed,
    defeated,
    check,
    tick,
    begin,
  };
})();

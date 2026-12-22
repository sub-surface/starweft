/* STARWEFT battle.js - short, readable fights. The foe always shows its intent;
   you spend a few orders answering it. Everything but a hail is certain, and the
   forecast the UI shows is the same arithmetic that resolves the round. DOM-free. */
// @ts-check

const Battle = (() => {
  /** @type {Record<CommandId, { name: string, icon: string, desc: string }>} */
  const COMMANDS = {
    fire: { name: 'Fire', icon: '✶', desc: 'Every gun you have, once.' },
    brace: { name: 'Brace', icon: '⬢', desc: 'Raise the shield before they answer.' },
    evade: { name: 'Evade', icon: '↝', desc: 'Halve what is coming. Boarders miss entirely.' },
    patch: { name: 'Patch', icon: '✚', desc: 'Mend 14% of your hull. Three times per fight.' },
    jettison: { name: 'Jettison', icon: '▽', desc: 'Drop a third of the hold. Thieves may take it and go; the Fray chases it.' },
    hail: { name: 'Hail', icon: '◌', desc: 'Talk. Works better on people you have hurt, or helped.' },
    run: { name: 'Run', icon: '➤', desc: 'Open the distance. At 100% you are away.' },
  };
  const COMMAND_IDS = /** @type {CommandId[]} */ (Object.keys(COMMANDS));

  /** @param {State} s @param {Battle} b @returns {Ship} the ship in the fight */
  function lead(s, b) {
    return /** @type {Ship} */ (s.ships.find(x => x.id === b.ships[0]));
  }
  /** Lead guns plus 60% of every armed friend in the system. @param {State} s @param {Battle} b @returns {number} */
  function guns(s, b) {
    return Math.round(
      b.ships.reduce((t, id, i) => {
        const x = Fleet.byId(s, id);
        return x ? t + Fleet.stats(s, x).guns * (i ? 0.6 : 1) : t;
      }, 0),
    );
  }
  /** @param {State} s @param {Battle} b @returns {number} */
  function orders(s, b) {
    return 2 + Paths.mod(s, 'orders') + (b.round === 1 && Paths.mod(s, 'firstLight') ? 2 : 0);
  }

  /** @param {State} s @param {Battle} b @returns {void} choose and announce the next move */
  function intend(s, b) {
    const def = D.FOES[b.foe],
      t = b.them;
    if (t.charged) {
      t.intent = 'heavy'; t.n = Math.round(t.guns * 2.3);
      return;
    }
    const hold = Fleet.used(lead(s, b));
    const pick =
      U.weighted(s, /** @type {IntentId[]} */ (Object.keys(def.intents)), k => {
        const w = def.intents[k] || 0;
        if (k === 'board') return hold >= 4 ? w : 0;
        if (k === 'mend') return t.hp < t.max * 0.7 ? w : 0;
        if (k === 'flee') return t.hp < t.max * 0.35 ? w * 3 : 0;
        if (k === 'call') return b.round > 1 && t.guns < def.guns * 1.6 ? w : 0;
        return w;
      }) || 'fire';
    t.intent = pick;
    t.n =
      pick === 'fire'
        ? Math.round(t.guns * U.range(s, 0.85, 1.15))
        : pick === 'heavy'
          ? Math.round(t.guns * 2.3)
          : pick === 'board'
            ? Math.max(2, Math.round(hold * 0.3))
            : pick === 'guard'
              ? Math.round(8 + def.shield * 0.6)
              : pick === 'mend'
                ? Math.round(t.max * 0.13)
                : pick === 'call'
                  ? Math.round(def.guns * 0.3)
                  : 0;
  }

  /** @param {State} s @param {Ship} ship
   *  @param {{ craft?: Craft, foe?: FoeId, faction?: FactionId, nest?: boolean, wave?: boolean, why: string }} o @returns {Result} */
  function start(s, ship, o) {
    if (s.pending.some(p => p.kind === 'battle')) return { ok: false, msg: 'One fight at a time.' };
    const foe = o.craft?.foe || o.foe || 'corsair',
      def = D.FOES[foe],
      npc = o.craft?.npc || null;
    const grow = 1 + Math.min(0.5, Paths.totalRank(s) * 0.03) + (npc ? 0.15 : 0),
      st = Fleet.stats(s, ship);
    const friends = s.ships.filter(x => x !== ship && x.sys === ship.sys && x.at >= 0 && Fleet.armed(s, x)).slice(0, 2);
    const hp = Math.round(def.hp * grow);
    /** @type {Battle} */
    const b = {
      foe,
      name: npc ? s.npcs[npc].name : o.craft ? o.craft.name : def.name,
      npc,
      craft: o.craft ? o.craft.id : -1,
      faction: o.faction || o.craft?.faction || (def.kind === 'pirate' ? 'severed' : 'free'),
      sys: ship.sys,
      ships: [ship.id, ...friends.map(x => x.id)],
      why: o.why,
      round: 1,
      me: { shield: Math.round(st.shield * (Paths.mod(s, 'firstLight') ? 0.5 : 1)), escape: 0, patches: 0, hails: 0 },
      them: {
        hp,
        max: hp,
        shield: Math.round(def.shield * grow),
        guns: Math.round(def.guns * grow),
        intent: 'fire',
        n: 0,
        charged: false,
      },
      log: [o.why],
      over: null,
      loot: [],
      nest: o.nest,
      wave: o.wave,
    };
    if (npc) b.log.push(b.name + ': "' + Npc.line(s, s.npcs[npc], 'fightStart') + '"');
    intend(s, b);
    if (ship.order && ship.order.kind !== 'scan' && ship.order.kind !== 'land') {
      // ships on standing orders handle it themselves
      while (!b.over) round(s, b, advise(s, b));
      close(s, b);
      if (b.over !== 'lost')
        News.add(
          s,
          'you',
          b.over === 'won' ? 'good' : 'odd',
          ship.name +
            { won: ' fought off ', fled: ' slipped away from ', truce: ' talked its way past ', gone: ' bought off ' }[
              b.over || 'gone'
            ] +
            b.name + ' at ' + s.systems[b.sys].name + '.',
          b.sys,
        );
      return { ok: true };
    }
    s.pending.push({ kind: 'battle', battle: b });
    Game.signal({ cue: 'alarm', at: ship.sys });
    return { ok: true };
  }

  /** Damage that will land this round after `evades` evasions and `shield`.
   *  @param {Battle} b @param {number} evades @param {boolean} baited @returns {number} */
  function incoming(b, evades, baited) {
    const t = b.them;
    if (baited) return 0;
    const raw =
      t.intent === 'fire' ? t.n : t.intent === 'heavy' && t.charged ? t.n : t.intent === 'board' ? Math.round(t.guns * 0.4) : 0;
    return Math.round(raw * Math.pow(0.5, evades));
  }
  /** @param {State} s @param {Battle} b @returns {number} odds that a hail lands */
  function hailOdds(s, b) {
    const def = D.FOES[b.foe],
      hurt = 1 - b.them.hp / b.them.max;
    if (def.kind === 'fray') return 0;
    if (def.kind === 'law') return 1;
    if (Paths.mod(s, 'openHand') && hurt > 0.5) return 1;
    return U.clamp(
      0.12 + hurt * 0.5 + s.rep.severed / 160 - b.me.hails * 0.08 + (lead(s, b).captain.trait === 'haggler' ? 0.15 : 0),
      0.03,
      0.95,
    );
  }
  /** @param {State} s @param {Battle} b @returns {number} */
  function escapeStep(s, b) {
    const st = Fleet.stats(s, lead(s, b));
    return Math.round(U.clamp(((34 * st.speed) / D.FOES[b.foe].speed) * (1 + st.escape), 15, 100));
  }
  /** What this set of orders will do. Pure. @param {State} s @param {Battle} b @param {CommandId[]} cmds
   *  @returns {{ deal: number, take: number, shield: number, hull: number, escape: number, hail: number }} */
  function forecast(s, b, cmds) {
    const ship = lead(s, b),
      st = Fleet.stats(s, ship),
      g = guns(s, b),
      foe = b.them.hp + b.them.shield;
    let shield = b.me.shield,
      hull = ship.hp,
      patches = b.me.patches,
      escape = b.me.escape,
      deal = 0,
      evades = 0,
      baited = false,
      over = false;
    for (const c of cmds.slice(0, orders(s, b))) {
      if (c === 'fire') {
        deal += g;
        over = deal >= foe;
      } else if (c === 'brace') shield += Math.round(6 + st.shield * 0.45);
      else if (c === 'evade') evades++;
      else if (c === 'patch' && patches < 3) {
        patches++;
        hull = Math.min(st.hp, hull + st.hp * 0.14);
      } else if (c === 'run') {
        escape = Math.min(100, escape + escapeStep(s, b));
        over = escape >= 100;
      } else if (c === 'jettison') {
        const o = toss(s, b);
        over = o.end;
        baited = baited || o.baited;
      } else if (c === 'hail') over = hailOdds(s, b) >= 1;
      if (over) break;
    }
    const take = over ? 0 : incoming(b, evades, baited),
      left = hull - Math.max(0, take - shield);
    return {
      deal,
      take,
      shield: Math.max(0, shield - take),
      hull: left > 0 ? Math.max(1, Math.round(left)) : Math.floor(left),
      escape,
      hail: cmds.includes('hail') ? hailOdds(s, b) : 0,
    };
  }
  /** What a third of the hold, the best of it first, would do if it went over the side. Pure.
   *  @param {State} s @param {Battle} b @returns {{ drops: Array<[GoodId, number]>, end: boolean, baited: boolean }} */
  function toss(s, b) {
    const ship = lead(s, b),
      def = D.FOES[b.foe],
      /** @type {Array<[GoodId, number]>} */ drops = [];
    if (def.kind === 'law' && ship.cargo.SHINE) return { drops: [['SHINE', ship.cargo.SHINE]], end: true, baited: false };
    let left = Math.max(1, Math.ceil(Fleet.used(ship) / 3)),
      worth = 0;
    for (const g of /** @type {GoodId[]} */ (Object.keys(ship.cargo)).sort((x, y) => D.GOODS[y].base - D.GOODS[x].base)) {
      const n = Math.min(left, ship.cargo[g] || 0);
      if (n <= 0) break;
      drops.push([g, n]);
      worth += n * D.GOODS[g].base;
      left -= n;
    }
    return {
      drops,
      end: def.kind === 'pirate' && drops.length > 0 && worth >= def.loot * 0.45,
      baited: def.kind !== 'law' && drops.length > 0,
    };
  }

  /** @param {State} s @param {Battle} b @param {CommandId[]} cmds @returns {void} play one round */
  function round(s, b, cmds) {
    const ship = lead(s, b),
      st = Fleet.stats(s, ship),
      def = D.FOES[b.foe],
      t = b.them,
      g = guns(s, b);
    let evades = 0,
      dealt = 0,
      baited = false;
    const say = /** @param {string} x */ x => {
      b.log.push(x);
      if (b.log.length > 9) b.log.shift();
    };
    for (const c of cmds.slice(0, orders(s, b))) {
      if (b.over) break;
      if (c === 'fire') {
        const through = Math.max(0, g - t.shield);
        t.shield = Math.max(0, t.shield - g);
        t.hp -= through;
        dealt += g;
        say('You fire for ' + g + (through < g ? ' (' + (g - through) + ' on the shield)' : '') + '.');
        if (t.hp <= 0) b.over = 'won';
      } else if (c === 'brace') {
        const up = Math.round(6 + st.shield * 0.45);
        b.me.shield += up;
        say('Shields up, +' + up + '.');
      } else if (c === 'evade') {
        evades++;
      } else if (c === 'patch') {
        if (b.me.patches >= 3) {
          say('Nothing left to patch with.');
          continue;
        }
        b.me.patches++;
        const up = Math.min(st.hp - ship.hp, st.hp * 0.14);
        ship.hp += up;
        say('The crew patch ' + Math.round(up) + ' hull.');
      } else if (c === 'run') {
        b.me.escape += escapeStep(s, b);
        if (b.me.escape >= 100) {
          b.over = 'fled';
          say('Clear. The dark closes behind you.');
        }
      } else if (c === 'jettison') {
        const o = toss(s, b);
        if (!o.drops.length) {
          say('There is nothing to drop.');
          continue;
        }
        for (const [g, n] of o.drops) Eco.drop(ship, g, n);
        baited = baited || o.baited;
        if (def.kind === 'law') {
          if (o.end) b.over = 'truce';
          say(
            o.end ? 'The evidence twinkles away. The cutter sighs and moves on.' : 'The cutter writes down the littering, too.',
          );
        } else if (def.kind === 'fray') say('The Fray unravels your cargo instead.');
        else if (o.end) {
          b.over = 'gone';
          say('They stop to collect it. You do not wait to be thanked.');
        } else say('They swerve for the crates, laughing. It buys a moment.');
      } else if (c === 'hail') {
        b.me.hails++;
        if (def.kind === 'law') {
          const fine = Math.round(Math.max(40, s.credits * 0.08));
          s.credits = Math.max(0, s.credits - fine);
          if (ship.cargo.SHINE) Eco.drop(ship, 'SHINE', ship.cargo.SHINE);
          b.over = 'truce';
          say('A fine of ' + U.fmt(fine) + ', a stern look, and no shine.');
        } else if (U.chance(s, hailOdds(s, b))) {
          b.over = 'truce';
          say('"Fine. Go on. We never saw you."');
          if (Paths.mod(s, 'openHand')) World.rep(s, 'severed', 4);
          if (b.npc) Npc.bond(s, s.npcs[b.npc], 12, 'You talked instead of shooting.');
        } else say(def.kind === 'fray' ? 'It has no radio. It has no mouth.' : '"No."');
      }
    }
    if (!b.over) {
      // The answer.
      if (t.intent === 'heavy' && !t.charged) {
        if (dealt >= t.max * 0.32) say(b.name + ' loses the charge under your fire.');
        else {
          t.charged = true;
          say(b.name + ' is charging something heavy.');
        }
      } else {
        const hit = incoming(b, evades, baited),
          soaked = Math.min(b.me.shield, hit);
        if (hit > 0) {
          b.me.shield -= soaked;
          ship.hp -= hit - soaked;
          say(b.name + ' hits for ' + hit + (soaked ? ' (' + soaked + ' on your shield)' : '') + '.');
        } else if ((t.intent === 'fire' || t.intent === 'heavy') && baited) say(b.name + ' misses its moment.');
        if (t.intent === 'heavy') t.charged = false;
        if (t.intent === 'board' && !evades && !baited) {
          let n = t.n;
          for (const id of /** @type {GoodId[]} */ (Object.keys(ship.cargo))) {
            const k = Math.min(n, ship.cargo[id] || 0);
            Eco.drop(ship, id, k);
            n -= k;
            if (n <= 0) break;
          }
          say('Boarders make off with ' + (t.n - n) + ' cargo.');
        } else if (t.intent === 'board') say('The boarders grab at nothing.');
        if (t.intent === 'guard') {
          t.shield += t.n;
          say(b.name + ' raises its shield by ' + t.n + '.');
        }
        if (t.intent === 'mend') {
          t.hp = Math.min(t.max, t.hp + t.n);
          say(b.name + ' knits itself back together, +' + t.n + '.');
        }
        if (t.intent === 'call') {
          t.guns += t.n;
          say('Another shape joins ' + b.name + '.');
        }
        if (t.intent === 'flee') {
          b.over = 'gone';
          say(b.name + ' breaks off.');
        }
      }
      if (ship.hp <= 0) {
        ship.hp = 0;
        b.over = 'lost';
      } else if (!b.over && b.round >= 16) {
        b.over = 'gone';
        say('Both ships are too tired for this. They drift apart.');
      }
    }
    b.round++;
    if (!b.over) intend(s, b);
  }

  /** A sensible captain's choice. Used by automated ships, the auto button, and bots.
   *  @param {State} s @param {Battle} b @returns {CommandId[]} */
  function advise(s, b) {
    const ship = lead(s, b),
      st = Fleet.stats(s, ship),
      k = orders(s, b),
      def = D.FOES[b.foe],
      g = Math.max(1, guns(s, b));
    if (def.kind === 'law') return ['hail'];
    /** @type {CommandId[]} */ const out = [];
    const toKill = (b.them.hp + b.them.shield) / g,
      theirs = b.them.guns * 0.8;
    const toDie = ((ship.hp + b.me.shield) / Math.max(1, theirs)) * k;
    if (toKill <= k) return Array(k).fill('fire');
    if (toKill > toDie * 1.25 || (ship.hp < st.hp * 0.25 && toKill > k * 2)) {
      const step = escapeStep(s, b);
      if (def.kind === 'pirate' && Fleet.used(ship) > 0 && b.me.escape + step * k < 100 && b.round > 1) out.push('jettison');
      while (out.length < k) out.push('run');
      return out;
    }
    const hit = incoming(b, 0, false);
    if (b.them.charged || hit > b.me.shield + st.hp * 0.22) out.push('evade');
    else if (b.them.intent === 'board') out.push('evade');
    else if (hit > b.me.shield && st.shield > 14) out.push('brace');
    if (out.length < k - 1 && ship.hp < st.hp * 0.4 && b.me.patches < 3) out.push('patch');
    while (out.length < k) out.push('fire');
    return out;
  }

  /** Settle what the fight changed. @param {State} s @param {Battle} b @returns {void} */
  function close(s, b) {
    const ship = lead(s, b),
      def = D.FOES[b.foe],
      y = s.systems[b.sys],
      craft = s.crafts.find(c => c.id === b.craft);
    if (b.npc && (b.over === 'won' || b.over === 'lost'))
      b.log.push(b.name + ': "' + Npc.line(s, s.npcs[b.npc], b.over === 'won' ? 'fightLose' : 'fightWin') + '"');
    if (b.over === 'won') {
      const st = Fleet.stats(s, ship),
        cash = Math.round(def.loot * Math.max(0.2, 1 + Paths.mod(s, 'salvage')) * U.range(s, 0.8, 1.2));
      s.credits += cash;
      ship.earned += cash;
      ship.wins++;
      b.loot.push(U.fmt(cash) + ' credits');
      if (U.chance(s, def.kind === 'fray' ? 0.28 : 0.35)) {
        const g = /** @type {GoodId} */ (def.kind === 'fray' ? 'RELIC' : U.pick(s, ['SHINE', 'FUEL', 'MEDS', 'TECH'])),
          n = Fleet.load(s, ship, g, g === 'RELIC' ? 1 : U.int(s, 2, 6));
        if (n) {
          b.loot.push(n + ' ' + D.GOODS[g].name);
          if (g === 'RELIC') Paths.stat(s, 'relics');
        }
      }
      if (Paths.mod(s, 'scabwork')) ship.hp = Math.min(st.hp, ship.hp + st.hp * 0.35);
      Paths.stat(s, 'battles');
      Paths.gain(s, 'combat', def.xp);
      Paths.stitch(s, 'combat', def.kind === 'fray' ? 270 : 348, 2 + def.xp / 14);
      s.score += def.xp * 2;
      y.wins++;
      y.danger = Math.max(0, Math.round((y.danger - (Paths.mod(s, 'bulwark') ? 0.12 : 0.04)) * 1000) / 1000);
      if (def.kind === 'pirate') {
        World.rep(s, 'severed', -1);
        if (y.owner !== 'severed' && y.owner !== 'free') World.rep(s, y.owner, 2);
      }
      if (b.foe === 'weaver') Paths.stat(s, 'weavers');
      if (craft) Npc.remove(s, craft);
      if (b.npc) s.npcs[b.npc].alive = false;
      if (b.nest) Fray.purge(s, b.sys);
      Jobs.defeated(s, b);
      Story.defeated(s, b);
      Game.signal({ cue: 'win' });
    } else if (b.over === 'lost') {
      Game.signal({ cue: 'lose' });
      if (s.story.act === 0 || def.kind === 'law' || (def.kind === 'pirate' && U.chance(s, 0.6))) {
        ship.cargo = {};
        ship.basis = {};
        ship.src = {};
        ship.data = 0;
        ship.hp = Math.max(4, Fleet.stats(s, ship).hp * 0.12);
        News.add(
          s,
          'you',
          'bad',
          b.name + ' emptied ' + ship.name + ' to the ribs at ' + y.name + ' and left it drifting.',
          b.sys,
        );
        b.loot.push('They took everything but the engine.');
      } else {
        b.loot.push(ship.name + ' is gone.');
        Fleet.lose(s, ship, b.name + ' at ' + y.name + '.');
      }
    } else if (craft) {
      craft.wait = Math.max(craft.wait, 80);
      s.seen['wary' + craft.id] = s.t;
    }
    if (b.over === 'gone' && craft && def.kind === 'pirate') {
      craft.path = [U.pick(s, y.links)];
      craft.wait = 0;
    }
    if (b.wave && b.over !== 'won') Story.struck(s, b.foe, U.clamp(b.them.hp / b.them.max, 0.1, 1));
    if (b.over !== 'won' && def.kind === 'law') World.rep(s, b.faction, -3);
    if (b.over === 'won' && def.kind === 'law') World.rep(s, b.faction, -12);
  }

  /** The player's turn. @param {State} s @param {CommandId[] | 'auto'} cmds @returns {Result} */
  function act(s, cmds) {
    const p = s.pending[0];
    if (p?.kind !== 'battle') return { ok: false, msg: 'There is no fight.' };
    const b = p.battle;
    if (b.over) return { ok: false, msg: 'It is over.' };
    if (cmds === 'auto') {
      while (!b.over) round(s, b, advise(s, b));
    } else {
      if (!cmds.length) return { ok: false, msg: 'Give at least one order.' };
      if (cmds.length > orders(s, b)) return { ok: false, msg: 'Too many orders.' };
      if (cmds.some(c => !COMMANDS[c])) return { ok: false, msg: 'Unknown order.' };
      const ship = lead(s, b),
        before = ship.hp;
      round(s, b, cmds);
      Game.signal({ cue: ship.hp < before ? 'hit' : cmds.includes('brace') ? 'shield' : 'fight' });
    }
    if (b.over) close(s, b);
    return { ok: true };
  }
  /** Put the finished fight away. @param {State} s @returns {Result} */
  function leave(s) {
    const p = s.pending[0];
    if (p?.kind !== 'battle' || !p.battle.over) return { ok: false, msg: 'Not yet.' };
    s.pending.shift();
    return { ok: true };
  }

  return { COMMANDS, COMMAND_IDS, lead, guns, orders, start, hailOdds, escapeStep, forecast, advise, act, leave };
})();

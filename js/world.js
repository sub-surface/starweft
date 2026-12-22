/* STARWEFT world.js - things that happen. World events that bend the simulation,
   vignettes that ask you something, and the one interpreter that turns a choice's
   Fx into consequences and into words. DOM-free. */
// @ts-check

const World = (() => {
  const EVENT = new Map(),
    VIGNETTE = new Map();
  /** @param {string} id @returns {WorldEventDef} */
  function eventDef(id) {
    if (!EVENT.size) for (const e of Stories.EVENTS) EVENT.set(e.id, e);
    return EVENT.get(id);
  }
  /** @param {string} id @returns {VignetteDef} */
  function vignetteDef(id) {
    if (!VIGNETTE.size) {
      for (const v of Stories.VIGNETTES) VIGNETTE.set(v.id, v);
      for (const v of Object.values(Stories.LETTERS)) VIGNETTE.set(v.id, v);
    }
    return VIGNETTE.get(id);
  }

  // ------------------------------------------------------------ world queries
  /** Does this event reach that system / settlement?
   *  @param {State} s @param {ActiveEvent} e @param {number} sys @param {number} [body] @returns {boolean} */
  function touches(s, e, sys, body = -1) {
    const t = eventDef(e.def).target;
    if (t === 'galaxy') return true;
    if (t === 'sector') return s.systems[sys].sector === e.sector;
    if (t.startsWith('port')) return body < 0 ? e.sys === sys : e.body === body;
    return e.sys === sys;
  }
  /** Everything current events are doing to one market.
   *  @param {State} s @param {number} body @returns {{ eq: Hold, mood: number }} */
  function shifts(s, body) {
    const out = { eq: /** @type {Hold} */ ({}), mood: 0 };
    for (const e of s.events) {
      if (!touches(s, e, body >> 4, body)) continue;
      const fx = eventDef(e.def).fx;
      if (fx.eq) for (const g of /** @type {GoodId[]} */ (Object.keys(fx.eq))) out.eq[g] = (out.eq[g] || 0) + (fx.eq[g] || 0);
      out.mood += fx.mood || 0;
    }
    return out;
  }
  /** @param {State} s @param {number} sys @returns {number} 0..1 */
  function danger(s, sys) {
    let d = s.systems[sys].danger;
    for (const e of s.events) if (touches(s, e, sys)) d += eventDef(e.def).fx.danger || 0;
    return warded(s, sys) ? 0 : U.clamp(d, 0, 1);
  }
  /** @param {State} s @param {number} a @param {number} b @returns {number} speed multiplier on a lane */
  function speed(s, a, b) {
    let v = 1;
    for (const e of s.events) {
      const k = eventDef(e.def).fx.speed;
      if (k && (touches(s, e, a) || touches(s, e, b))) v *= k;
    }
    return v;
  }
  /** @param {State} s @param {number} sys @returns {number} extra survey yield */
  function data(s, sys) {
    let v = 0;
    for (const e of s.events) if (touches(s, e, sys)) v += eventDef(e.def).fx.data || 0;
    return v;
  }
  /** @param {State} s @param {number} body @returns {boolean} */
  function closed(s, body) {
    return s.events.some(e => eventDef(e.def).fx.closed && touches(s, e, body >> 4, body));
  }
  /** @param {State} s @param {number} sys @returns {boolean} a Bastion stands here */
  function warded(s, sys) {
    return s.systems[sys].bodies.some(b => b.port?.works.includes('bastion') && !b.port.silent);
  }
  /** A Bastion holds for as long as one lane out of the system is clean.
   *  @param {State} s @param {number} sys @returns {boolean} */
  function holds(s, sys) {
    return warded(s, sys) && s.systems[sys].links.some(n => s.systems[n].fray < 60);
  }
  /** @param {State} s @param {FactionId} f @param {number} n @returns {void} */
  function rep(s, f, n) {
    if (f !== 'free') s.rep[f] = Math.round(U.clamp(s.rep[f] + n, -100, 100) * 10) / 10;
  }

  // ------------------------------------------------------------------- effects
  /** @param {State} s @returns {string | null} the next unread fragment */
  function fragment(s) {
    const have = Object.keys(s.flags),
      next = Atlas.FRAGMENTS.find(f => !have.includes('frag_' + f.id));
    if (!next) return null;
    s.flags['frag_' + next.id] = s.t || 1;
    Paths.stat(s, 'fragments');
    return next.title;
  }
  /** @param {State} s @param {Critter} c @returns {void} */
  function befriend(s, c) {
    if (s.pets.some(p => p.seed === c.seed)) return;
    s.pets.push(c);
    if (s.pet < 0) s.pet = s.pets.length - 1;
    Game.signal({ cue: 'pet' });
  }
  /** Apply an Fx and say, in plain words, exactly what it did.
   *  @param {State} s @param {Fx | undefined} fx @param {Ctx} c @returns {string[]} */
  function apply(s, fx, c) {
    /** @type {string[]} */ const out = [];
    if (!fx) return out;
    const ship = Fleet.byId(s, c.ship),
      y = s.systems[c.sys],
      sign = /** @param {number} n */ n => (n > 0 ? '+' : '') + U.fmt(n);
    if (fx.credits || fx.creditsPct) {
      let n = Math.round(
        (fx.credits || 0) * (fx.credits && fx.credits > 0 ? 1 + Paths.totalRank(s) * 0.12 : 1) + (fx.creditsPct || 0) * s.credits,
      );
      n = Math.max(-s.credits, n);
      s.credits += n;
      if (n) out.push(sign(n) + ' credits');
    }
    if (fx.hp && ship) {
      const max = Fleet.stats(s, ship).hp,
        was = ship.hp;
      ship.hp = U.clamp(ship.hp + fx.hp * max, Math.min(was, max * 0.08), max); // a story can hurt you, never kill you
      const n = Math.round(ship.hp - was);
      if (n) out.push(sign(n) + ' hull on ' + ship.name);
    }
    if (fx.data && ship) {
      ship.data = Math.max(0, ship.data + fx.data);
      out.push(sign(fx.data) + ' survey data');
    }
    if (fx.insight) {
      s.insight += fx.insight;
      out.push(sign(fx.insight) + ' insight');
    }
    if (fx.take && ship)
      for (const g of /** @type {GoodId[]} */ (Object.keys(fx.take))) {
        const n = Math.min(fx.take[g] || 0, ship.cargo[g] || 0);
        Eco.drop(ship, g, n);
        out.push('-' + n + ' ' + D.GOODS[g].name);
      }
    if (fx.give && ship)
      for (const g of /** @type {GoodId[]} */ (Object.keys(fx.give))) {
        const want = fx.give[g] || 0,
          n = Fleet.load(s, ship, g, want);
        if (g === 'RELIC') Paths.stat(s, 'relics', n);
        out.push(
          n
            ? '+' + n + ' ' + D.GOODS[g].name + (n < want ? ' (the hold is full)' : '')
            : D.GOODS[g].name + ' left behind: the hold is full',
        );
      }
    if (fx.rep)
      for (const f of /** @type {FactionId[]} */ (Object.keys(fx.rep))) {
        rep(s, f, fx.rep[f] || 0);
        out.push(D.FACTIONS[f].short + ' ' + sign(fx.rep[f] || 0));
      }
    if (fx.mood) {
      const n = fx.mood;
      for (const b of c.body >= 0 && Eco.port(s, c.body) ? [Eco.body(s, c.body)] : y.bodies)
        if (b.port) b.port.mood = U.clamp(b.port.mood + n, 0, 100);
      out.push(sign(n) + ' mood here');
    }
    if (fx.bond && c.npc && s.npcs[c.npc]) {
      Npc.bond(
        s,
        s.npcs[c.npc],
        fx.bond,
        fx.bond > 0 ? 'You were good to them at ' + y.name + '.' : 'You let them down at ' + y.name + '.',
      );
      out.push(s.npcs[c.npc].name + (fx.bond > 0 ? ' will remember this kindly' : ' will remember this'));
    }
    if (fx.xp)
      for (const k of Paths.STRANDS)
        if (fx.xp[k]) {
          Paths.gain(s, k, fx.xp[k] || 0);
          out.push(sign(fx.xp[k] || 0) + ' ' + Paths.INFO[k].name.toLowerCase() + ' experience');
        }
    if (fx.fray && (y.fray || (fx.fray > 0 && Fray.awake(s)))) {
      if (fx.fray < 0) Fray.ebb(s, y, -fx.fray);
      else y.fray = Math.max(y.fray, Math.min(95, y.fray + fx.fray));
      out.push('Fray ' + sign(fx.fray) + ' here');
    }
    if (fx.danger) {
      y.danger = U.clamp(Math.round((y.danger + fx.danger) * 1000) / 1000, 0, 0.95);
      out.push(fx.danger > 0 ? y.name + ' is more dangerous' : y.name + ' is safer');
    }
    if (fx.reveal) {
      const d = U.hops(s.systems, [c.sys]),
        dark = s.systems
          .filter(o => o.known === 0)
          .sort((a, b) => d[a.id] - d[b.id])
          .slice(0, fx.reveal);
      for (const o of dark) o.known = 1;
      if (dark.length) out.push(U.plural(dark.length, 'system') + ' added to your chart');
    }
    if (fx.fragment) {
      const t = fragment(s);
      out.push(t ? 'Fragment found: ' + t : '+12 survey data');
      if (!t && ship) ship.data += 12;
    }
    if (fx.critter) {
      const pet = (c.body >= 0 && Eco.body(s, c.body).life) || Gen.critter(s);
      befriend(s, pet);
      out.push(pet.name + ' has joined the ship');
    }
    if (fx.flag) s.flags[fx.flag] = s.t || 1;
    if (fx.delay && ship) {
      ship.busy = fx.delay;
      ship.task = 'hold';
      out.push(ship.name + ' is held for ' + U.plural(fx.delay, 'tick'));
    }
    if (fx.job) {
      const at =
        c.body >= 0 && Eco.port(s, c.body)
          ? c.body
          : (s.ports.find(id => id >> 4 === c.sys && Eco.port(s, id)) ?? s.systems[s.home].bodies.find(b => b.port)?.id ?? -1);
      const j = at >= 0 ? Jobs.write(s, at, fx.job) : null;
      if (j) out.push('New contract: ' + j.title);
    }
    if (fx.event) {
      if (begin(s, fx.event, c.sys, c.body)) out.push(eventDef(fx.event).name + ' begins');
    }
    if (fx.battle && ship) {
      const why = 'It was never going to end quietly.';
      Battle.start(s, ship, { foe: fx.battle, why });
    }
    return out;
  }

  // ----------------------------------------------------------------- vignettes
  /** Substitutions available to any line of text. @param {State} s @param {Ctx} c @returns {Record<string, string>} */
  function vars(s, c) {
    const y = s.systems[c.sys],
      b = c.body >= 0 ? Eco.body(s, c.body) : null,
      ship = Fleet.byId(s, c.ship),
      n = c.npc ? s.npcs[c.npc] : null;
    const p = b?.port || y?.bodies.find(o => o.port)?.port;
    return {
      SYS: y?.name || '',
      BODY: b?.name || y?.name || '',
      PORT: p?.name || y?.name || '',
      SHIP: ship?.name || s.ships[0]?.name || 'the ship',
      CAPTAIN: ship?.captain.name || 'the captain',
      WHO: n?.name || 'the stranger',
      FACTION: D.FACTIONS[y?.owner || 'free'].name,
      GOOD: c.good ? D.GOODS[c.good].name.toLowerCase() : 'cargo',
      FRAY: s.fray.name,
      PET: s.pets[s.pet]?.name || 'the cat',
      SECTOR: y ? s.sectors[y.sector].name : '',
    };
  }
  /** @param {State} s @param {VignetteDef} v @param {Ctx} c @returns {boolean} */
  function ready(s, v, c) {
    const last = s.seen[v.id];
    if (last !== undefined && (v.again === undefined || s.t - last < v.again)) return false;
    return !v.when || v.when(s, c);
  }
  /** @param {State} s @param {VignetteDef} v @param {Ctx} c @returns {void} */
  function present(s, v, c) {
    s.seen[v.id] = s.t;
    if (!c.npc && v.who) {
      if (s.npcs[v.who]) c.npc = v.who;
      else if (v.who === 'contact' && c.body >= 0 && Eco.port(s, c.body)) c.npc = Npc.contact(s, c.body).id;
    }
    s.pending.push({ kind: 'vignette', def: v.id, ctx: c });
    Game.signal({ cue: 'open' });
  }
  /** Perhaps something happens. Spaced out, so stories stay an event.
   *  @param {State} s @param {VignetteWhere} where @param {Ctx} c @param {number} p @returns {void} */
  function maybe(s, where, c, p) {
    if (s.pending.length || s.t - (s.seen._story ?? -999) < 70 || !U.chance(s, p)) return;
    const v = U.weighted(
      s,
      Stories.VIGNETTES.filter(x => x.where === where && ready(s, x, c)),
      x => x.weight,
    );
    if (!v) return;
    s.seen._story = s.t;
    present(s, v, c);
  }
  /** @param {State} s @param {Ship} ship @param {WorldBody} b @param {number} site @returns {Result} */
  function expedition(s, ship, b, site) {
    /** @type {Ctx} */ const c = { sys: ship.sys, body: b.id, ship: ship.id, npc: null, site };
    const all = Stories.VIGNETTES.filter(v => v.where === 'site:' + b.sites[site].kind);
    const v =
      U.weighted(
        s,
        all.filter(x => ready(s, x, c)),
        x => x.weight,
      ) || all.reduce((a, x) => ((s.seen[x.id] ?? -1) < (s.seen[a.id] ?? -1) ? x : a), all[0]);
    if (!v) return { ok: false, msg: 'The site has collapsed.' };
    present(s, v, c);
    return { ok: true };
  }
  /** Why a choice cannot be made, or null. @param {State} s @param {Choice} ch @param {Ctx} c @returns {string | null} */
  function locked(s, ch, c) {
    const ship = Fleet.byId(s, c.ship),
      take = ch.ok.fx?.take,
      n = ch.need;
    if (take)
      for (const g of /** @type {GoodId[]} */ (Object.keys(take)))
        if (!ship || (ship.cargo[g] || 0) < (take[g] || 0)) return 'Needs ' + take[g] + ' ' + D.GOODS[g].name + ' aboard';
    const cost = Math.max(n?.credits || 0, -(ch.ok.fx?.credits || 0));
    if (cost > 0 && s.credits < cost) return 'Needs ' + U.fmt(cost) + ' credits';
    if (n?.guns && (!ship || Fleet.stats(s, ship).guns < n.guns)) return 'Needs ' + n.guns + ' guns';
    if (n?.hull && ship?.hull !== n.hull) return 'Needs a ' + D.HULLS[n.hull].name;
    if (n?.pet && s.pet < 0) return 'Needs a creature aboard';
    if (n?.rep)
      for (const f of /** @type {FactionId[]} */ (Object.keys(n.rep)))
        if (s.rep[f] < (n.rep[f] || 0)) return 'Needs ' + n.rep[f] + ' standing with the ' + D.FACTIONS[f].short;
    return null;
  }
  /** @param {State} s @param {Choice} ch @param {Ctx} c @returns {number} 0..1 */
  function chances(s, ch, c) {
    if (ch.odds === undefined) return 1;
    const ship = Fleet.byId(s, c.ship);
    return U.clamp(
      ch.odds +
        (ch.skill ? Paths.rank(s, ch.skill) * 0.06 : 0) + (c.site >= 0 ? Paths.mod(s, 'odds') : 0) +
        (ship?.captain.trait === 'greenthumb' ? 0.05 : 0),
      0.05,
      0.96,
    );
  }
  /** Answer the vignette on top of the queue. @param {State} s @param {number} i @returns {Result} */
  function choose(s, i) {
    const p = s.pending[0];
    if (p?.kind !== 'vignette') return { ok: false, msg: 'Nobody is asking.' };
    if (p.result) {
      s.pending.shift();
      return { ok: true };
    }
    const v = vignetteDef(p.def),
      ch = v.choices[i];
    if (!ch) return { ok: false, msg: 'No such choice.' };
    const no = locked(s, ch, p.ctx);
    if (no) return { ok: false, msg: no + '.' };
    const good = U.chance(s, chances(s, ch, p.ctx)),
      o = good || !ch.bad ? ch.ok : ch.bad;
    if (p.ctx.site >= 0) {
      const b = Eco.body(s, p.ctx.body),
        site = b.sites[p.ctx.site];
      if (site && !site.done) {
        site.done = true;
        Paths.stat(s, 'landings');
        Paths.gain(s, 'explore', 9);
        s.score += 25;
        Paths.stitch(s, 'explore', 188, 4);
      }
    }
    p.result = { text: U.fill(o.text, vars(s, p.ctx)), lines: apply(s, o.fx, p.ctx), good: good || !ch.bad };
    if (p.ctx.site >= 0) Jobs.landed(s, p.ctx.body);
    Game.signal({ cue: good ? 'click' : 'deny' });
    return { ok: true };
  }

  // -------------------------------------------------------------------- events
  /** @param {State} s @param {EventAim} target @param {Int32Array} d @returns {{ sys: number, body: number } | null} */
  function aim(s, target, d) {
    const near = /** @param {number} sys */ sys =>
      (s.systems[sys].known >= 2 ? 2 : s.systems[sys].known ? 1.2 : 0.3) * (d[sys] < 0 ? 0 : d[sys] <= 6 ? 2 : 0.5);
    const busy = /** @param {number} sys */ sys => s.events.some(e => e.sys === sys);
    if (target.startsWith('port')) {
      const kind = target.split(':')[1];
      const id = U.weighted(s, s.ports, x => {
        const p = Eco.port(s, x);
        if (!p || busy(x >> 4)) return 0;
        if (kind === 'unhappy') return p.mood < 45 ? near(x >> 4) : 0;
        if (kind === 'happy') return p.mood > 62 ? near(x >> 4) : 0;
        return kind && p.kind !== kind ? 0 : near(x >> 4);
      });
      return id === null ? null : { sys: id >> 4, body: id };
    }
    const y = U.weighted(s, s.systems, x => {
      if (busy(x.id) || (x.id === s.home && target !== 'galaxy' && target !== 'sector')) return 0;
      const settled = x.bodies.some(b => b.port);
      if (target === 'sys:empty') return !settled && x.bodies.length && !x.wonder && x.fray < 10 ? near(x.id) : 0;
      if (target === 'sys:danger') return x.danger > 0.25 ? near(x.id) : 0;
      if (target === 'sys:giant') return ['GIANT', 'O', 'B', 'CARBON'].includes(x.star) && !x.wonder ? near(x.id) : 0;
      if (target === 'sys:border')
        return x.owner !== 'free' && x.links.some(n => s.systems[n].owner !== x.owner && s.systems[n].owner !== 'free')
          ? near(x.id)
          : 0;
      return near(x.id);
    });
    return y ? { sys: y.id, body: -1 } : null;
  }
  /** @param {State} s @param {string} id @param {number} sys @param {number} body @returns {boolean} */
  function begin(s, id, sys, body) {
    const def = eventDef(id);
    if (!def) return false;
    if (def.target.startsWith('port') && (body < 0 || !Eco.port(s, body)))
      body = s.systems[sys].bodies.find(b => Eco.port(s, b.id))?.id ?? -1;
    if (def.target.startsWith('port') && body < 0) return false;
    const c = { sys, body, ship: -1, npc: null, site: -1 };
    const until = s.t + U.int(s, def.dur[0], def.dur[1]);
    s.events.push({ id: s.nextId++, def: id, sys, body, sector: s.systems[sys].sector, from: s.t, until });
    s.seen['ev_' + id] = s.t;
    News.add(s, 'world', def.tone, U.fill(def.headline, vars(s, c)), sys);
    if (def.fx.spawn)
      for (let i = 0; i < def.fx.spawn.n; i++) {
        const k = def.fx.spawn.kind;
        Npc.spawn(
          s,
          k,
          sys,
          k === 'pirate'
            ? { foe: U.chance(s, 0.4) ? 'raider' : 'corsair', faction: 'severed', hue: 8, wait: U.int(s, 80, 220) }
            : k === 'frayling'
              ? { foe: 'frayling', name: 'Loose thread' }
              : { dest: body },
        ).until = until + 150;
        if (k === 'colonist' && def.fx.onEnd === 'found') s.crafts[s.crafts.length - 1].wait = until - s.t + 20; // they unpack when it is over
      }
    if (def.fx.job) {
      const at =
        body >= 0 ? body : s.ports.find(p => Eco.port(s, p) && (p >> 4 === sys || s.systems[sys].links.includes(p >> 4)));
      if (at !== undefined) Jobs.write(s, at, def.fx.job);
    }
    if (s.systems[sys].known >= 1) Game.signal({ cue: 'news', at: sys, tone: def.tone, toast: U.fill(def.headline, vars(s, c)) });
    return true;
  }
  /** @param {State} s @param {ActiveEvent} e @returns {void} */
  function finish(s, e) {
    const def = eventDef(e.def),
      y = s.systems[e.sys],
      c = { sys: e.sys, body: e.body, ship: -1, npc: null, site: -1 };
    const text = U.fill(def.end, vars(s, c));
    if (def.fx.onEnd === 'nova') nova(s, y);
    else if (def.fx.onEnd === 'found') {
      const c2 = s.crafts.find(x => x.kind === 'colonist' && x.sys === y.id);
      if (c2) settle(s, c2);
    } else if (def.fx.onEnd === 'flip') {
      const n = y.links.map(i => s.systems[i]).find(o => o.owner !== y.owner && o.owner !== 'free');
      if (n) {
        y.owner = n.owner;
        News.say(s, 'flipped', 'odd', { SYS: y.name, FACTION: D.FACTIONS[n.owner].name }, y.id);
      }
    } else if (def.fx.onEnd === 'boom') {
      for (const b of y.bodies) if (b.port) b.port.pop = Math.round(b.port.pop * 1.2 * 10) / 10;
    } else if (def.fx.onEnd === 'calm') y.danger = Math.max(0, y.danger - 0.1);
    News.add(s, 'world', 'odd', text, e.sys);
  }
  /** A star ends. The sky keeps the scar. @param {State} s @param {Sys} y @returns {void} */
  function nova(s, y) {
    y.star = U.chance(s, 0.3) ? 'HOLE' : 'NEUTRON';
    y.star2 = null;
    y.trait = null;
    y.note = 'There was a warmer star here, until day ' + Math.floor(s.t / D.TICKS_PER_DAY) + '.';
    y.known = /** @type {Sys['known']} */ (Math.min(2, y.known)); // everything needs reading again
    y.danger = Math.min(0.9, y.danger + 0.15);
    y.bodies.forEach((b, i) => {
      b.scan = 0; b.life = null; b.temp = Math.round(b.temp * 0.4);
      if (b.type !== 'belt' && b.type !== 'relic') b.type = i === 0 ? 'molten' : i === 1 ? 'crystal' : 'barren';
      b.sites = [{ kind: i === 1 ? 'vault' : 'bones', name: Atlas.SITES[i === 1 ? 'vault' : 'bones'].name, done: false }];
      if (b.port) b.port.silent = true; // everyone had warning, and left
    });
    Game.signal({ cue: 'alarm', at: y.id });
  }
  /** @param {State} s @param {number} sys @returns {boolean} */
  function doomed(s, sys) {
    return s.events.some(e => e.sys === sys && eventDef(e.def).fx.onEnd === 'nova');
  }
  /** Colonists arrive somewhere empty and stay. @param {State} s @param {Craft} c @returns {void} */
  function settle(s, c) {
    const y = s.systems[c.sys],
      spot = y.bodies.filter(b => !b.port && b.type !== 'relic').sort((a, b) => D.BODIES[b.type].hab - D.BODIES[a.type].hab)[0];
    Npc.remove(s, c);
    if (!spot || y.bodies.some(b => b.port)) return;
    const kind = /** @type {PortKindId} */ (
      ['terran', 'ocean', 'jungle', 'tundra'].includes(spot.type)
        ? 'farm'
        : spot.type === 'gas' || spot.type === 'icegiant'
          ? 'skimmer'
          : 'mine'
    );
    spot.port = Gen.port(s, spot, kind, 0.4);
    spot.port.founded = s.t;
    spot.port.mood = 66;
    s.ports.push(spot.id);
    News.say(s, 'founded', 'good', { SYS: y.name, PORT: spot.port.name }, y.id);
  }

  /** @param {State} s @returns {void} */
  function tick(s) {
    for (const e of s.events.slice())
      if (s.t >= e.until) {
        s.events.splice(s.events.indexOf(e), 1);
        finish(s, e);
      }
    const gap = Math.round(95 / (1 + Paths.mod(s, 'events')));
    if (s.story.act === 0 || s.t % gap !== 0 || s.events.length >= 9 || s.t - s.story.actStart < 60) return;
    const d = Npc.interest(s);
    const def = U.weighted(s, Stories.EVENTS, e =>
      s.t - (s.seen['ev_' + e.id] ?? -99999) < e.again || s.events.some(a => a.def === e.id) || (e.when && !e.when(s))
        ? 0
        : e.weight,
    );
    if (!def) return;
    const at = aim(s, def.target, d);
    if (at) begin(s, def.id, at.sys, at.body);
  }

  return {
    eventDef,
    vignetteDef,
    shifts,
    danger,
    speed,
    data,
    closed,
    warded,
    holds,
    rep,
    fragment,
    befriend,
    apply,
    vars,
    present,
    maybe,
    expedition,
    locked,
    chances,
    choose,
    begin,
    doomed,
    settle,
    tick,
  };
})();

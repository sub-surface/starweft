/* STARWEFT jobs.js - contracts. One type covers all work, for all three strands.
   Offers come from things that are true: a store that is empty, a world nobody
   has read, a pirate who is really there. DOM-free. */
// @ts-check

const Jobs = (() => {
  /** @type {Record<JobKind, { strand: Strand, name: string, icon: string }>} */
  const KINDS = {
    haul: { strand: 'trade', name: 'Haul', icon: '▤' },
    relief: { strand: 'trade', name: 'Relief', icon: '✚' },
    passage: { strand: 'trade', name: 'Passage', icon: '◇' },
    survey: { strand: 'explore', name: 'Survey', icon: '⌖' },
    recover: { strand: 'explore', name: 'Recover', icon: '✺' },
    bounty: { strand: 'combat', name: 'Bounty', icon: '☠' },
    purge: { strand: 'combat', name: 'Purge', icon: '≷' },
  };

  /** @param {State} s @returns {number} contracts you may hold at once */
  function slots(s) {
    return Math.max(1, D.TUNE.jobSlots + Paths.mod(s, 'jobSlots'));
  }
  /** @param {State} s @returns {Job[]} */
  function active(s) {
    return s.jobs.filter(j => j.state === 'active');
  }
  /** @param {State} s @returns {Job[]} */
  function offers(s) {
    return s.jobs.filter(j => j.state === 'offer');
  }
  /** @param {State} s @param {number} id @returns {Job | undefined} */
  function byId(s, id) {
    return s.jobs.find(j => j.id === id);
  }
  /** System a job points at. @param {Job} j @returns {number} */
  function where(j) {
    return j.kind === 'survey' || j.kind === 'bounty' || j.kind === 'purge' ? j.target : j.target >> 4;
  }

  /** @param {Sys} y @returns {boolean} somewhere the player's ships can be sent */
  const charted = y => y.known >= 1;
  /** Why a contract can no longer be kept through no fault of yours, or nothing.
   *  @param {State} s @param {Job} j @returns {string} */
  function moot(s, j) {
    if (j.kind === 'survey')
      return s.systems[j.target].bodies.filter(b => !b.scan).length < (j.state === 'offer' ? j.need : 1)
        ? 'it has been read already'
        : '';
    if (j.kind === 'recover')
      return Eco.body(s, j.target).sites.some(x => !x.done && x.kind !== 'nest') ? '' : 'somebody has been there already';
    if (j.kind === 'purge')
      return s.systems[j.target].bodies.some(b => b.sites.some(x => x.kind === 'nest' && !x.done)) ? '' : 'the nest is gone';
    if (j.kind === 'bounty') return s.crafts.some(c => c.id === j.craft) ? '' : 'someone else got there first';
    if (!Eco.port(s, j.target)) return 'there is nobody left there to keep it for';
    return j.kind === 'passage' && !Eco.port(s, j.from) && !s.ships.some(x => x.pax.some(p => p.job === j.id))
      ? 'the port went quiet before anyone could board'
      : '';
  }
  /** Close a contract without blame. @param {State} s @param {Job} j @param {string} [why] @returns {void} */
  function release(s, j, why) {
    if (why && j.state === 'active') Game.signal({ toast: j.title + ': ' + why + '. No harm done.', tone: 'odd' });
    j.state = 'gone';
    j.due = s.t;
    tidy(s, j);
  }
  /** Whoever was waiting on a contract stops waiting. @param {State} s @param {Job} j @returns {void} */
  function tidy(s, j) {
    for (const x of s.ships) x.pax = x.pax.filter(p => p.job !== j.id);
    const c = j.craft >= 0 && s.crafts.find(x => x.id === j.craft);
    if (c) Npc.remove(s, c);
  }

  /** Nearest port that could plausibly fill an order for `good`, by lanes from
   *  the buyer. Contracts are only written when this exists.
   *  @param {State} s @param {number} to @param {GoodId} good @param {Int32Array} d @returns {{ id: number, hops: number } | null} */
  function source(s, to, good, d) {
    let best = null;
    for (const id of s.ports) {
      const p = Eco.port(s, id),
        h = d[id >> 4];
      if (!p || id === to || h < 0 || h > 7 || s.systems[id >> 4].known < 1) continue;
      if (!D.PORTS[p.kind].makes[good] || Eco.fill(p, good) < 0.3) continue;
      if (!best || h < best.hops) best = { id, hops: h };
    }
    return best;
  }

  /** @param {State} s @param {Partial<Job> & Pick<Job, 'kind' | 'title' | 'brief' | 'from' | 'target' | 'need' | 'pay'>} o @returns {Job} */
  function offer(s, o) {
    const owner = s.systems[o.from >> 4].owner;
    /** @type {Job} */
    const j = Object.assign(
      {
        id: s.nextId++,
        strand: KINDS[o.kind].strand,
        npc: Eco.port(s, o.from) ? Npc.contact(s, o.from).id : null,
        faction: owner,
        good: null,
        done: 0,
        craft: -1,
        hops: 1,
        rep: 3,
        made: s.t,
        ttl: s.t + U.int(s, 340, 620),
        due: 0,
        pledged: false,
        state: /** @type {Job['state']} */ ('offer'),
      },
      o,
    );
    j.pay = Math.round(j.pay / 5) * 5;
    s.jobs.push(j);
    return j;
  }

  /** Write a contract of one kind from a port, if the world supports it.
   *  @param {State} s @param {number} from @param {JobKind} kind @returns {Job | null} */
  function write(s, from, kind) {
    const p = Eco.port(s, from);
    if (!p) return null;
    const y = s.systems[from >> 4],
      d = U.hops(s.systems, [y.id], charted);
    if (!charted(y) || !s.ships.some(x => d[x.sys] >= 0)) return null; // nobody of yours could get there to help
    const big = Math.max(...s.ships.map(x => Fleet.stats(s, x).cargo)),
      rich = 1 + Paths.totalRank(s) * 0.02;
    if (kind === 'haul' || kind === 'relief') {
      const eats = /** @type {GoodId[]} */ (Object.keys(D.PORTS[p.kind].eats)).filter(g => D.GOODS[g].cls !== 'rare');
      if (kind === 'relief') {
        if (!eats.includes('MEDS')) eats.push('MEDS');
        if (!eats.includes('FOOD')) eats.push('FOOD');
      }
      const good = U.weighted(s, eats, g => {
        const r = Eco.fill(p, g);
        return offers(s)
          .concat(active(s))
          .some(j => j.target === from && j.good === g)
          ? 0
          : kind === 'relief'
            ? r < 0.6 && !D.PORTS[p.kind].makes[g] && (g === 'FOOD' || g === 'MEDS' || g === 'FUEL')
              ? 1 - r
              : 0
            : Math.max(0, 0.42 - r);
      });
      if (!good) return null;
      const src = source(s, from, good, d);
      if (!src) return null;
      const need = Math.round(U.clamp(big * U.range(s, 0.45, 0.95), 5, Math.max(8, Math.min(48, p.cap[good] * 0.7)))),
        base = D.GOODS[good].base;
      const from2 = Eco.body(s, src.id).port?.name || '';
      return offer(s, {
        kind,
        good,
        from,
        target: from,
        need,
        hops: src.hops,
        rep: kind === 'relief' ? 6 : 3,
        pay: (need * base * (kind === 'relief' ? 1.05 : 1.1) + 55 + src.hops * 28) * rich,
        title: (kind === 'relief' ? 'Relief for ' : D.GOODS[good].name + ' for ') + p.name,
        brief:
          p.name + ' is down to ' + Math.round(Eco.fill(p, good) * 100) + '% ' + D.GOODS[good].name.toLowerCase() + '. ' +
          (src.hops ? from2 + ', ' + U.plural(src.hops, 'lane') + ' away, makes it.' : from2 + ', in this system, makes it.'),
      });
    }
    if (kind === 'passage') {
      const to = s.ports.filter(id => Eco.port(s, id) && d[id >> 4] >= 2 && d[id >> 4] <= 8 && s.systems[id >> 4].known >= 1);
      if (!to.length) return null;
      const target = U.pick(s, to),
        q = /** @type {Port} */ (Eco.port(s, target)),
        who = U.pick(s, Atlas.NAMES.first) + ' ' + U.pick(s, Atlas.NAMES.last),
        hops = d[target >> 4];
      const why = U.pick(s, [
        'a new job',
        'a wedding',
        'a funeral',
        'an apology',
        'a second opinion',
        'a grandchild',
        'the good schools',
        'a debt',
        'a reunion',
        'a chess match',
        'an inheritance',
        'no reason they will share',
      ]);
      return offer(s, {
        kind,
        from,
        target,
        need: 1,
        hops,
        pay: (70 + hops * 46) * rich,
        title: who + ' to ' + q.name,
        brief: 'One berth, one bag. Going to ' + q.name + ' for ' + why + '.',
      });
    }
    if (kind === 'survey') {
      const spots = s.systems.filter(
        t =>
          t.known >= 1 &&
          t.known < 3 &&
          d[t.id] >= 1 &&
          d[t.id] <= 7 &&
          t.bodies.filter(b => !b.scan).length >= 2 &&
          !s.jobs.some(j => j.state !== 'gone' && j.kind === 'survey' && j.target === t.id),
      );
      if (!spots.length) return null;
      const t = /** @type {Sys} */ (U.weighted(s, spots, x => (x.wonder ? 3 : 1) / d[x.id])),
        need = Math.min(5, t.bodies.filter(b => !b.scan).length);
      return offer(s, {
        kind,
        from,
        target: t.id,
        need,
        hops: d[t.id],
        pay: (60 + need * 48 + d[t.id] * 32 + t.danger * 150) * rich,
        title: 'Read ' + t.name,
        brief:
          'Survey ' + U.plural(need, 'world') + ' at ' + t.name + ', ' + U.plural(d[t.id], 'lane') +
          ' out. The old charts disagree with each other.',
      });
    }
    if (kind === 'recover') {
      const spots = s.systems
        .filter(t => t.known >= 1 && d[t.id] >= 0 && d[t.id] <= 6 && t.fray < 40)
        .flatMap(t =>
          t.bodies.filter(
            b =>
              b.sites.some(x => !x.done && x.kind !== 'nest') &&
              !s.jobs.some(j => j.state !== 'gone' && j.kind === 'recover' && j.target === b.id),
          ),
        );
      if (!spots.length) return null;
      const b = U.pick(s, spots),
        hops = d[b.id >> 4],
        site = /** @type {Site} */ (b.sites.find(x => !x.done && x.kind !== 'nest'));
      const what = U.pick(s, [
        'a family bible',
        'a flight recorder',
        'a crate of letters',
        'a brass bell',
        'the third key',
        'a seed vault drawer',
        'a very old kettle',
        'the original survey',
        'a wedding ring',
        'an unposted parcel',
      ]);
      return offer(s, {
        kind,
        from,
        target: b.id,
        need: 1,
        hops,
        pay: (180 + hops * 42) * rich,
        title: 'Something left at ' + b.name,
        brief:
          'Somebody left ' + what + ' at the ' + site.name.toLowerCase() + ' on ' + b.name +
          '. Survey the world, land, bring it back into the story.',
      });
    }
    if (kind === 'bounty') {
      const spots = s.systems.filter(
        t =>
          t.known >= 1 &&
          d[t.id] >= 1 &&
          d[t.id] <= 6 &&
          t.bodies.length &&
          t.id !== s.home &&
          World.danger(s, t.id) > 0.05 &&
          !s.crafts.some(c => c.npc && c.sys === t.id),
      );
      if (!spots.length) return null;
      const t = /** @type {Sys} */ (U.weighted(s, spots, x => World.danger(s, x.id) / d[x.id])),
        tough = U.clamp((Paths.rank(s, 'combat') - 0.5) / 4 + U.range(s, -0.2, 0.25), 0, 1);
      const foe = /** @type {FoeId} */ (tough > 0.62 ? 'reaver' : tough > 0.25 ? 'raider' : 'corsair'),
        id = 'o' + s.nextId++;
      const n = Npc.make(
        id,
        U.pick(s, Atlas.NAMES.first) + ' ' + U.pick(s, Atlas.NAMES.outlaw),
        'outlaw',
        'severed',
        t.id * 16,
        s,
      );
      s.npcs[id] = n;
      const craft = Npc.spawn(s, 'pirate', t.id, { npc: id, foe, faction: 'severed', name: n.name, hue: 350, wait: 9999 });
      n.craft = craft.id;
      const hops = d[t.id],
        pay =
          { corsair: 260, raider: 480, reaver: 950 }[/** @type {'corsair'} */ (foe)] * (1 + Paths.mod(s, 'bounty')) + hops * 60;
      return offer(s, {
        kind,
        from,
        target: t.id,
        need: 1,
        craft: craft.id,
        hops,
        rep: 5,
        pay: pay * rich,
        title: 'Wanted: ' + n.name,
        brief:
          'A ' + D.FOES[foe].name.toLowerCase() + ', last seen at ' + t.name + ', ' + U.plural(hops, 'lane') + ' out. ' +
          D.FOES[foe].desc,
      });
    }
    const spots = s.systems.filter(
      t =>
        t.fray >= 30 &&
        d[t.id] >= 0 &&
        d[t.id] <= 9 &&
        t.bodies.some(b => b.sites.some(x => x.kind === 'nest' && !x.done)) &&
        !s.jobs.some(j => j.state !== 'gone' && j.kind === 'purge' && j.target === t.id),
    );
    if (!spots.length) return null;
    const t = spots.reduce((a, b) => (d[b.id] < d[a.id] ? b : a));
    return offer(s, {
      kind: 'purge',
      from,
      target: t.id,
      need: 1,
      hops: d[t.id],
      rep: 6,
      pay: (340 + t.fray * 4 + d[t.id] * 40) * rich,
      title: 'Clear the nest at ' + t.name,
      brief: 'The Fray has knotted at ' + t.name + '. Survey the world it sits on, then go in armed.',
    });
  }

  /** @param {State} s @returns {void} keep the boards stocked near the player */
  function restock(s) {
    if (offers(s).length >= D.TUNE.jobOffers) return;
    const d = U.hops(
        s.systems,
        s.ships.map(x => x.sys),
        charted,
      ),
      open = s.ports.filter(id => Eco.port(s, id) && s.systems[id >> 4].known >= 1 && d[id >> 4] >= 0 && d[id >> 4] <= 5);
    if (!open.length) return;
    const from = /** @type {number} */ (
      U.weighted(
        s,
        open,
        id =>
          (1 + (100 - /** @type {Port} */ (Eco.port(s, id)).mood) / 60) /
          (1 + d[id >> 4]) /
          (1 + offers(s).filter(j => j.from === id).length * 2),
      )
    );
    const lean = Paths.dominant(s),
      fr = s.systems[from >> 4].fray;
    // Each strand always has work somewhere: fill whichever board is thinnest.
    const have = /** @param {Strand} k */ k => offers(s).filter(j => j.strand === k).length;
    const kind = U.weighted(s, /** @type {JobKind[]} */ (Object.keys(KINDS)), k => {
      const st = KINDS[k].strand,
        thin = 3 / (1 + have(st));
      const w =
        k === 'relief'
          ? fr > 10
            ? 4
            : /** @type {Port} */ (Eco.port(s, from)).mood < 45
              ? 2
              : 0.3
          : k === 'haul'
            ? 2.4
            : k === 'passage'
              ? 1.1 * (1 + Paths.mod(s, 'passengers'))
              : k === 'purge'
                ? s.fray.on
                  ? 2.5
                  : 0
                : k === 'bounty'
                  ? 1.8
                  : 1.4;
      return w * (st === lean ? 1.3 : 1) * thin;
    });
    if (kind) write(s, from, kind);
  }

  /** @param {State} s @param {Job} j @param {boolean} pledged @returns {number} ticks allowed */
  function allowance(s, j, pledged) {
    const d = U.hops(s.systems, [where(j)], charted),
      near = Math.min(12, ...s.ships.map(x => d[x.sys]).filter(n => n >= 0));
    const legs = near + (j.kind === 'haul' || j.kind === 'relief' ? j.hops * 2 : j.hops),
      work = j.kind === 'survey' ? j.need * 26 : j.kind === 'recover' ? 40 : 30;
    return Math.round((130 + legs * 46 + work) * Math.max(0.4, 1 + Paths.mod(s, 'jobTime')) * (pledged ? 0.62 : 1));
  }
  /** Small Table: what the asking port's mood does to the pay, settled when you accept. @param {State} s @param {Job} j @returns {number} */
  function table(s, j) {
    const p = Eco.port(s, j.from);
    return Paths.mod(s, 'smallTable') && p ? (p.mood < 45 ? 2 : p.mood > 70 ? 0.8 : 1) : 1;
  }
  /** What a contract would pay if kept now. @param {State} s @param {Job} j @returns {number} */
  function worth(s, j) {
    let k = 1 + Paths.mod(s, 'jobPay');
    if (j.pledged) k *= 1.6;
    if (Paths.mod(s, 'chain')) k *= 1 + Math.min(0.5, s.streak * 0.1);
    if (Paths.mod(s, 'ghostManifest')) k *= j.hops >= 5 ? 1.7 : j.hops < 2 ? 0.67 : 1;
    if (j.state === 'offer') k *= table(s, j);
    if (Paths.mod(s, 'fifthSeal') && (s.stats.jobsKept + 1) % 5 === 0) k *= 3;
    return Math.round(j.pay * k);
  }
  /** @param {State} s @param {number} id @param {boolean} pledged stake your name: 60% more pay, double standing, a tighter clock
   *  @returns {Result} */
  function accept(s, id, pledged) {
    const j = byId(s, id);
    if (!j || j.state !== 'offer') return { ok: false, msg: 'That offer is gone.' };
    if (moot(s, j)) {
      const why = moot(s, j);
      release(s, j);
      return { ok: false, msg: 'Too late: ' + why + '.' };
    }
    if (active(s).length >= slots(s)) return { ok: false, msg: 'You can hold ' + U.plural(slots(s), 'contract') + ' at a time.' };
    j.pay = Math.round(j.pay * table(s, j));
    j.pledged = pledged;
    j.state = 'active';
    j.due = s.t + allowance(s, j, pledged);
    Game.signal({ cue: 'job' });
    for (const x of s.ships) if (x.at === j.from) board(s, x);
    for (const x of s.ships) if (x.at >= 0) deliver(s, x);
    return { ok: true, msg: (pledged ? 'Pledged: ' : 'Accepted: ') + j.title + '.' };
  }
  /** @param {State} s @param {Ship} ship @returns {void} waiting passengers find a berth */
  function board(s, ship) {
    for (const j of active(s)) {
      if (j.kind !== 'passage' || j.from !== ship.at || s.ships.some(x => x.pax.some(p => p.job === j.id))) continue;
      if (ship.pax.length >= Fleet.stats(s, ship).berths) return;
      ship.pax.push({ job: j.id, name: j.title.split(' to ')[0], to: j.target });
      Game.signal({ toast: j.title.split(' to ')[0] + ' boards ' + ship.name + '.', tone: 'good' });
    }
  }
  /** @param {State} s @param {Ship} ship @returns {void} */
  function deliver(s, ship) {
    for (const j of active(s)) {
      if ((j.kind === 'haul' || j.kind === 'relief') && j.target === ship.at && j.good) {
        const own = Eco.bought(ship, j.good, ship.at),
          n = Math.min(j.need - j.done, (ship.cargo[j.good] || 0) - own),
          p = Eco.port(s, ship.at);
        if (!p) continue;
        if (n <= 0) {
          if (own)
            Game.signal({
              toast:
                p.name + ' will not count its own ' + D.GOODS[j.good].name.toLowerCase() +
                '. It has to come from somewhere else.',
              tone: 'odd',
            });
          continue;
        }
        const cost = n * (ship.basis[j.good] || 0); // handed over once, never also sold
        Eco.drop(ship, j.good, n, ship.at);
        p.stock[j.good] = Math.min(p.cap[j.good], p.stock[j.good] + n);
        j.done += n;
        ship.earned -= Math.round(cost);
        if (j.done >= j.need) keep(s, j, ship);
        else Game.signal({ cue: 'sell', toast: 'Delivered ' + n + '. ' + (j.need - j.done) + ' to go.', tone: 'good' });
      } else if (j.kind === 'passage' && j.target === ship.at) {
        const i = ship.pax.findIndex(p => p.job === j.id);
        if (i >= 0) {
          ship.pax.splice(i, 1);
          j.done = 1;
          keep(s, j, ship);
        }
      }
    }
  }
  /** @param {State} s @param {Ship} ship @returns {void} */
  function arrive(s, ship) {
    deliver(s, ship);
    board(s, ship);
  }

  /** @param {State} s @param {Job} j @param {Ship | null} ship @returns {void} */
  function keep(s, j, ship) {
    const pay = worth(s, j),
      p = Eco.port(s, j.from),
      k = 1 + Paths.mod(s, 'rep');
    j.state = 'kept';
    j.due = s.t;
    s.credits += pay;
    s.streak++;
    if (ship) ship.earned += pay;
    Paths.stat(s, 'jobsKept');
    if (j.kind === 'relief') Paths.stat(s, 'relieved');
    if (j.kind === 'bounty') Paths.stat(s, 'bounties');
    Paths.gain(s, j.strand, (12 + j.hops * 1.5) * (j.pledged ? 1.5 : 1));
    if (j.faction !== 'free') World.rep(s, j.faction, j.rep * k * (j.pledged ? 2 : 1));
    if (p) p.mood = U.clamp(p.mood + (j.kind === 'relief' ? 9 : 4) * (1 + Paths.mod(s, 'cheer')), 0, 100);
    if (j.kind === 'relief') Fray.ebb(s, s.systems[j.target >> 4], 18);
    if (j.npc) Npc.bond(s, s.npcs[j.npc], j.pledged ? 12 : 7, 'You kept your word: ' + j.title + '.');
    s.score += Math.round((20 + j.hops * 6) * (j.pledged ? 2 : 1));
    Paths.stitch(s, j.strand, j.good ? D.GOODS[j.good].hue : Paths.INFO[j.strand].hue, 3 + j.hops);
    if (Paths.mod(s, 'imprint') && s.stats.jobsKept % 3 === 0) {
      const at = j.kind === 'haul' || j.kind === 'relief' || j.kind === 'passage' ? j.target : j.from,
        q = Eco.port(s, at);
      const w = q && D.WORK_IDS.find(x => !q.works.includes(x));
      if (w) Eco.raise(s, at, w);
    }
    News.add(s, 'you', 'good', 'Kept: ' + j.title + '. ' + U.fmt(pay) + ' credits.', where(j));
    Game.signal({ cue: 'kept', tone: 'good', toast: j.title + ' - kept. +' + U.fmt(pay), at: where(j) });
  }
  /** @param {State} s @param {Job} j @param {string} why @returns {void} */
  function breakIt(s, j, why) {
    tidy(s, j);
    j.due = s.t;
    if (Paths.mod(s, 'guildGrace') && s.stats.jobsBroken % 3 === 0) {
      j.state = 'gone';
      Paths.stat(s, 'jobsBroken');
      News.add(s, 'you', 'odd', 'The Guild quietly forgives ' + j.title + '.');
      return;
    }
    j.state = 'broken';
    s.streak = 0;
    Paths.stat(s, 'jobsBroken');
    const p = Eco.port(s, j.from),
      k = (j.pledged ? 2 : 1) * (Paths.mod(s, 'reciprocal') ? 2 : 1);
    if (j.faction !== 'free') World.rep(s, j.faction, -j.rep * k);
    if (p) p.mood = Math.max(0, p.mood - 4 * k);
    if (j.npc) Npc.bond(s, s.npcs[j.npc], -8 * k, 'You broke your word: ' + j.title + '.');
    News.add(s, 'you', 'bad', 'Broken: ' + j.title + '. ' + why, where(j));
    Game.signal({ cue: 'broken', tone: 'bad', toast: j.title + ' - broken.' });
  }
  /** @param {State} s @param {number} id @returns {Result} */
  function abandon(s, id) {
    const j = byId(s, id);
    if (!j || j.state !== 'active') return { ok: false, msg: 'Not one of yours.' };
    breakIt(s, j, 'You let it go.');
    return { ok: true, msg: 'Let go.' };
  }

  // ---- hooks from the rest of the simulation ----
  /** @param {State} s @param {number} sys @returns {void} */
  function surveyed(s, sys) {
    for (const j of active(s))
      if (j.kind === 'survey' && j.target === sys && (++j.done >= j.need || s.systems[sys].bodies.every(b => b.scan)))
        keep(s, j, null);
  }
  /** @param {State} s @param {number} body @returns {void} */
  function landed(s, body) {
    for (const j of active(s))
      if (j.kind === 'recover' && j.target === body) {
        j.done = 1;
        keep(s, j, null);
      }
  }
  /** @param {State} s @param {Battle} b @returns {void} */
  function defeated(s, b) {
    for (const j of s.jobs) {
      if (j.kind === 'bounty' && j.craft === b.craft && b.craft >= 0) {
        if (j.state === 'active') {
          j.done = 1;
          keep(s, j, null);
        } else if (j.state === 'offer') {
          j.state = 'gone';
          j.due = s.t;
          s.credits += Math.round(j.pay * 0.5);
          Paths.stat(s, 'bounties');
          Game.signal({ toast: 'There was a price on ' + b.name + '. Half of it is yours anyway.', tone: 'good' });
        }
      }
      if (j.kind === 'purge' && b.nest && j.target === b.sys && j.state === 'active') {
        j.done = 1;
        keep(s, j, null);
      }
    }
  }
  /** @param {State} s @param {Ship} ship @returns {void} */
  function shipLost(s, ship) {
    for (const p of ship.pax.slice()) {
      const j = byId(s, p.job);
      if (j) breakIt(s, j, 'The pods got everyone home. Not to where they were going.');
    }
  }

  /** @param {State} s @returns {void} */
  function tick(s) {
    if (s.t % 5 !== 0) return;
    for (const j of s.jobs) {
      if (j.state !== 'active' && j.state !== 'offer') continue;
      const why = moot(s, j);
      if (why) release(s, j, why);
      else if (j.state === 'offer') {
        if (s.t > j.ttl) release(s, j);
      } else if (s.t > j.due) breakIt(s, j, 'Out of time.');
    }
    if (s.t % 100 === 0) {
      s.jobs = s.jobs.filter(j => j.state === 'offer' || j.state === 'active' || s.t - j.due < 600);
      for (const id of Object.keys(s.npcs)) {
        const n = s.npcs[id];
        if (n.role === 'outlaw' && n.craft < 0 && !n.met && !n.bond) delete s.npcs[id];
      } // nobody you ever met
    }
    if (s.story.act > 0 && s.t % 10 === 0) restock(s);
  }

  return {
    KINDS,
    slots,
    active,
    offers,
    byId,
    where,
    offer,
    write,
    allowance,
    worth,
    accept,
    abandon,
    arrive,
    deliver,
    surveyed,
    landed,
    defeated,
    shipLost,
    restock,
    tick,
  };
})();

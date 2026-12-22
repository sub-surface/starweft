/* STARWEFT paths.js - who you are becoming. The one modifier pipeline, the three
   strands' experience and ranks, the Astrolabe, and Charter drafts. DOM-free. */
// @ts-check

const Paths = (() => {
  const STRANDS = /** @type {Strand[]} */ (['trade', 'explore', 'combat']);
  /** @type {Record<Strand, { name: string, ranks: string[], hue: number, icon: string }>} */
  const INFO = {
    trade: { name: 'Trade', hue: 38, icon: '▸', ranks: ['Errand', 'Carrier', 'Factor', 'Merchant', 'Magnate', 'Loomwright'] },
    explore: {
      name: 'Explore',
      hue: 188,
      icon: '⌖',
      ranks: ['Wanderer', 'Pathfinder', 'Surveyor', 'Navigator', 'Cartographer', 'Starreader'],
    },
    combat: { name: 'Combat', hue: 348, icon: '⛨', ranks: ['Lookout', 'Picket', 'Escort', 'Lancer', 'Warden', 'Last Light'] },
  };

  // ---- modifiers ----
  /** @type {WeakMap<State, Mods>} */
  const cache = new WeakMap();
  /** Every source of modifiers in the game, in one place.
   *  @param {State} s @returns {Mods[]} */
  function sources(s) {
    return [
      D.ARCHETYPES[s.launch.archetype].mods,
      D.PRESSURES[s.launch.pressure].mods,
      ...s.launch.conditions.map(id => D.CONDITIONS[id].mods),
      ...s.nodes.map(id => D.NODES[id].mods),
      ...s.charters.map(id => D.CHARTERS[id].mods),
    ];
  }
  /** @param {State} s @param {ModKey} key @returns {number} */
  function mod(s, key) {
    let table = cache.get(s);
    if (!table) {
      table = {};
      for (const src of sources(s))
        for (const k of /** @type {ModKey[]} */ (Object.keys(src))) table[k] = (table[k] || 0) + (src[k] || 0);
      cache.set(s, table);
    }
    return table[key] || 0;
  }
  /** Call after nodes or charters change. @param {State} s @returns {void} */
  function touch(s) {
    cache.delete(s);
  }

  // ---- experience ----
  /** @param {State} s @param {Strand} k @returns {number} 0..5 */
  function rank(s, k) {
    let r = 0;
    while (r < D.TUNE.rank.length && s.xp[k] >= D.TUNE.rank[r]) r++;
    return r;
  }
  /** @param {State} s @returns {number} */
  function totalRank(s) {
    return rank(s, 'trade') + rank(s, 'explore') + rank(s, 'combat');
  }
  /** @param {State} s @returns {Strand} the strand this run leans on */
  function dominant(s) {
    return STRANDS.reduce((a, b) => (s.xp[b] > s.xp[a] ? b : a));
  }
  /** @param {State} s @param {Strand} k @param {number} n @returns {void} */
  function gain(s, k, n) {
    if (s.story.act === 0) n = Math.min(n, 12); // the tutorial hands out no head start
    const before = rank(s, k),
      total = totalRank(s);
    s.xp[k] += n;
    const after = rank(s, k);
    if (after <= before) return;
    s.insight += after - before;
    s.score += 60 * (after - before);
    News.add(s, 'you', 'good', INFO[k].name + ' rank ' + after + ': ' + INFO[k].ranks[after] + '. +1 insight for the Astrolabe.');
    Game.signal({ cue: 'rank', toast: INFO[k].ranks[after] + ' - ' + INFO[k].name + ' rank ' + after, tone: 'good' });
    if (s.story.act === 5 && Math.floor(totalRank(s) / D.TUNE.charterEvery) > Math.floor(total / D.TUNE.charterEvery))
      draft(s, 'Your name is known in three more ports.');
  }
  /** @param {State} s @param {StatKey} k @param {number} [n] @returns {void} */
  function stat(s, k, n = 1) {
    s.stats[k] += n;
  }
  /** Leave a thread in the run's tapestry. @param {State} s @param {Strand} k @param {number} hue @param {number} weight @returns {void} */
  function stitch(s, k, hue, weight) {
    s.tapestry.push([STRANDS.indexOf(k), Math.round(hue), Math.round(U.clamp(weight, 1, 9))]);
    if (s.tapestry.length > 600) s.tapestry.splice(0, 2); // old cloth folds under
  }

  // ---- the astrolabe ----
  /** @param {State} s @param {string} id @returns {Result} */
  function canLearn(s, id) {
    const n = D.NODES[id];
    if (!n) return { ok: false, msg: 'No such node.' };
    if (s.nodes.includes(id)) return { ok: false, msg: 'Already learned.' };
    if (n.ring > 1 && !s.nodes.some(o => D.NODES[o].strand === n.strand && D.NODES[o].ring === n.ring - 1))
      return { ok: false, msg: 'Learn a node on the ring inside it first.' };
    if (s.insight < n.cost)
      return { ok: false, msg: 'Needs ' + U.plural(n.cost, 'insight', 'insight') + '. You have ' + s.insight + '.' };
    return { ok: true };
  }
  /** @param {State} s @param {string} id @returns {Result} */
  function learn(s, id) {
    const can = canLearn(s, id);
    if (!can.ok) return can;
    s.insight -= D.NODES[id].cost;
    s.nodes.push(id);
    touch(s);
    Game.signal({ cue: 'charter' });
    return { ok: true, msg: 'Learned ' + D.NODES[id].name + '.' };
  }

  // ---- charters ----
  /** Offer one of three, leaning toward how this run is being played.
   *  @param {State} s @param {string} why @returns {void} */
  function draft(s, why) {
    const lean = dominant(s),
      r = /** @type {string[]} */ ([]);
    const pool = Object.keys(D.CHARTERS).filter(id => !s.charters.includes(id));
    while (r.length < 3 && r.length < pool.length) {
      const id = U.weighted(s, pool, c =>
        r.includes(c) ? 0 : D.CHARTERS[c].strand === lean ? 2.4 : D.CHARTERS[c].strand === 'any' ? 1.5 : 1,
      );
      if (id) r.push(id);
    }
    if (r.length) s.pending.push({ kind: 'charter', options: r, why });
  }
  /** @param {State} s @param {string} id @returns {void} */
  function adopt(s, id) {
    s.charters.push(id);
    touch(s);
    Fleet.trim(s);
    News.add(s, 'you', 'good', 'Charter signed: ' + D.CHARTERS[id].name + '. ' + D.CHARTERS[id].line);
    Game.signal({ cue: 'charter' });
  }

  return { STRANDS, INFO, mod, touch, rank, totalRank, dominant, gain, stat, stitch, canLearn, learn, draft, adopt };
})();

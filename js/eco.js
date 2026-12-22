/* STARWEFT eco.js - markets. Price is a curve over how full a store is, and every
   trade is priced by integrating along it, so buying and selling back can never
   profit and big orders move big prices. DOM-free. */
// @ts-check

const Eco = (() => {
  const HI = D.TUNE.priceHi,
    LO = D.TUNE.priceLo,
    LN = Math.log(LO);

  /** @param {State} s @param {number} id @returns {WorldBody} */
  function body(s, id) {
    return s.systems[id >> 4].bodies[id & 15];
  }
  /** @param {State} s @param {number} id @returns {Port | null} an open settlement, or null */
  function port(s, id) {
    const p = id < 0 ? null : body(s, id)?.port;
    return p && !p.silent ? p : null;
  }
  /** Fullness 0..1. @param {Port} p @param {GoodId} g @returns {number} */
  function fill(p, g) {
    return U.clamp(p.stock[g] / p.cap[g], 0, 1);
  }
  /** Price multiplier at a fullness. @param {number} r @returns {number} */
  function curve(r) {
    return HI * Math.pow(LO, U.clamp(r, 0, 1));
  }
  /** Mean multiplier while fullness moves from a to b. @param {number} a @param {number} b @returns {number} */
  function meanCurve(a, b) {
    a = U.clamp(a, 0, 1);
    b = U.clamp(b, 0, 1);
    return Math.abs(a - b) < 1e-6 ? curve(a) : (HI * (Math.pow(LO, b) - Math.pow(LO, a))) / (LN * (b - a));
  }
  /** Mid price of one unit right now. @param {State} s @param {number} id @param {GoodId} g @returns {number} */
  function price(s, id, g) {
    const p = body(s, id).port;
    return p ? D.GOODS[g].base * curve(fill(p, g)) : 0;
  }

  /** What n units would cost or fetch, after everything that applies to the player.
   *  @param {State} s @param {number} id @param {GoodId} g @param {number} n @param {'buy' | 'sell'} side @param {Ship} [ship]
   *  @returns {number} total credits */
  function quote(s, id, g, n, side, ship) {
    const p = body(s, id).port;
    if (!p || n <= 0) return 0;
    const r = fill(p, g),
      unit = 1 / (p.cap[g] * (1 + Paths.mod(s, 'depth'))),
      each = D.GOODS[g].base * terms(s, id, g, side, ship);
    if (side === 'buy') return n * each * meanCurve(r, r - n * unit);
    const own = ship ? U.clamp(n - ((ship.cargo[g] || 0) - bought(ship, g, id)), 0, bought(ship, g, id)) : 0,
      rest = n - own,
      mid = r + rest * unit;
    const back = own
      ? Math.min(own * each * meanCurve(mid, mid + own * unit), (own / bought(ship, g, id)) * (ship?.src[g]?.[id][1] || 0) * 0.95)
      : 0; // no wash trading
    return (rest ? rest * each * meanCurve(r, mid) : 0) + back;
  }
  /** What the player's papers, friends and captain do to a price: a multiplier on the bare curve.
   *  @param {State} s @param {number} id @param {GoodId} g @param {'buy' | 'sell'} side @param {Ship | null} [ship] @returns {number} */
  function terms(s, id, g, side, ship) {
    const p = /** @type {Port} */ (body(s, id).port),
      r = fill(p, g),
      cut = D.TUNE.spread + Paths.mod(s, 'spread') - (ship?.captain.trait === 'haggler' ? 0.02 : 0);
    if (side === 'buy')
      return (1 + cut) * (Paths.mod(s, 'reciprocal') && (p.mood >= 70 || s.rep[s.systems[id >> 4].owner] >= 25) ? 0.85 : 1);
    return (1 - cut) * (1 + Paths.mod(s, 'sell')) * (Paths.mod(s, 'shortageSense') ? (r < 0.15 ? 1.25 : r > 0.7 ? 0.85 : 1) : 1);
  }
  /** Units aboard that were bought at one port, or anywhere at all.
   *  @param {Ship | null | undefined} ship @param {GoodId} g @param {number} [id] @returns {number} */
  function bought(ship, g, id) {
    const src = ship?.src[g];
    if (!src) return 0;
    return id === undefined ? Object.values(src).reduce((t, x) => t + x[0], 0) : src[id]?.[0] || 0;
  }
  /** Units the player can take from a store. @param {State} s @param {Port} p @param {GoodId} g @returns {number} */
  function onShelf(s, p, g) {
    return Math.floor(p.stock[g] * (1 + Paths.mod(s, 'depth')));
  }
  /** Most units affordable and carriable. @param {State} s @param {Ship} ship @param {GoodId} g @returns {number} */
  function maxBuy(s, ship, g) {
    const p = port(s, ship.at);
    if (!p) return 0;
    let lo = 0,
      hi = Math.min(Fleet.free(s, ship), onShelf(s, p, g));
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (Math.ceil(quote(s, ship.at, g, m, 'buy', ship)) <= s.credits) lo = m;
      else hi = m - 1;
    }
    return lo;
  }
  /** @param {State} s @param {Port} p @param {number} id @returns {void} remember what the player saw */
  function note(s, p, id) {
    /** @type {Partial<Record<GoodId, number>>} */ const seen = {};
    for (const g of D.GOOD_IDS) seen[g] = Math.round(price(s, id, g) * 10) / 10;
    p.seen = { t: s.t, price: seen };
  }

  /** @param {State} s @param {Ship} ship @param {GoodId} g @param {number} n @returns {Result} */
  function buy(s, ship, g, n) {
    const p = port(s, ship.at);
    if (!p) return { ok: false, msg: 'No market here.' };
    if (World.closed(s, ship.at)) return { ok: false, msg: p.name + ' is closed to trade.' };
    n = Math.min(Math.floor(n), maxBuy(s, ship, g));
    if (n <= 0)
      return {
        ok: false,
        msg:
          Fleet.free(s, ship) <= 0 ? 'The hold is full.' : onShelf(s, p, g) <= 0 ? 'None on the shelf.' : 'Not enough credits.',
      };
    const cost = Math.ceil(quote(s, ship.at, g, n, 'buy', ship)),
      had = ship.cargo[g] || 0;
    s.credits -= cost;
    p.stock[g] = Math.max(0, p.stock[g] - n / (1 + Paths.mod(s, 'depth')));
    ship.basis[g] = ((ship.basis[g] || 0) * had + cost) / (had + n);
    ship.cargo[g] = had + n;
    const src = (ship.src[g] = ship.src[g] || {}),
      was = src[ship.at] || [0, 0];
    src[ship.at] = [was[0] + n, was[1] + cost];
    traded(s, p, ship.at);
    return { ok: true, msg: 'Bought ' + n + ' ' + D.GOODS[g].name + ' for ' + U.fmt(cost) + '.' };
  }
  /** @param {State} s @param {Ship} ship @param {GoodId} g @param {number} n @returns {Result} */
  function sell(s, ship, g, n) {
    const p = port(s, ship.at),
      had = ship.cargo[g] || 0;
    if (!p) return { ok: false, msg: 'No market here.' };
    if (World.closed(s, ship.at)) return { ok: false, msg: p.name + ' is closed to trade.' };
    n = Math.min(Math.floor(n), had);
    if (n <= 0) return { ok: false, msg: 'None aboard.' };
    const gain = Math.floor(quote(s, ship.at, g, n, 'sell', ship)),
      profit = Math.round(gain - n * (ship.basis[g] || 0));
    const hungry = fill(p, g) < 0.3 && (D.PORTS[p.kind].eats[g] || 0) > 0;
    s.credits += gain;
    p.stock[g] = Math.min(p.cap[g], p.stock[g] + n / (1 + Paths.mod(s, 'depth')));
    drop(ship, g, n, ship.at);
    ship.earned += profit;
    if (profit > 0) {
      // judged on the whole visit, so selling one crate at a time earns no more
      const was = ship.visit,
        now = (ship.visit += profit);
      Paths.stat(s, 'profit', profit);
      Paths.gain(s, 'trade', lesson(now) - lesson(was));
      s.score += Math.round(Math.sqrt(now)) - Math.round(Math.sqrt(was));
    }
    Paths.stat(s, 'sold', n);
    if (hungry) p.mood = U.clamp(p.mood + Math.min(5, (n / p.cap[g]) * 18), 0, 100);
    Paths.stitch(s, 'trade', D.GOODS[g].hue, 1 + n / 14);
    traded(s, p, ship.at);
    return {
      ok: true,
      msg:
        'Sold ' + n + ' ' + D.GOODS[g].name + ' for ' + U.fmt(gain) +
        (profit ? ' (' + (profit > 0 ? '+' : '') + U.fmt(profit) + ')' : '') + '.',
    };
  }
  /** What a visit's profit teaches. @param {number} profit @returns {number} */
  function lesson(profit) {
    return Math.min(40, Math.pow(profit, 0.62) * 0.32);
  }
  /** @param {State} s @param {Port} p @param {number} id @returns {void} */
  function traded(s, p, id) {
    if (!p.trades) Paths.stat(s, 'portsTraded');
    p.trades++;
    note(s, p, id);
  }
  /** Remove cargo and tidy its records. What was bought elsewhere goes first, then gifts, then what this port sold you.
   *  @param {Ship} ship @param {GoodId} g @param {number} n @param {number} [at] @returns {void} */
  function drop(ship, g, n, at = -1) {
    const left = (ship.cargo[g] || 0) - n,
      src = ship.src[g];
    if (left <= 0) {
      delete ship.cargo[g];
      delete ship.basis[g];
      delete ship.src[g];
      return;
    }
    const gifts = (ship.cargo[g] || 0) - bought(ship, g);
    ship.cargo[g] = left;
    if (!src) return;
    const take = /** @param {string} id @param {number} most @returns {number} */ (id, most) => {
      const [have, paid] = src[id],
        k = Math.min(have, most);
      if (k >= have) delete src[id];
      else src[id] = [have - k, paid * (1 - k / have)];
      return k;
    };
    for (const id of Object.keys(src)) if (+id !== at && n > 0) n -= take(id, n);
    n -= Math.min(n, gifts);
    if (n > 0 && src[at]) take(String(at), n);
    if (!Object.keys(src).length) delete ship.src[g];
  }

  /** Data is knowledge, not freight: it sells anywhere, best to those who archive it.
   *  @param {State} s @param {Ship} ship @returns {number} */
  function dataWorth(s, ship) {
    if (!port(s, ship.at)) return 0;
    const own = s.systems[ship.at >> 4].owner;
    return Math.floor(
      ship.data * D.TUNE.dataPrice * (1 + Paths.mod(s, 'dataValue')) * (own === 'synod' ? 1.35 : own === 'helix' ? 1.15 : 1),
    );
  }
  /** @param {State} s @param {Ship} ship @returns {Result} */
  function sellData(s, ship) {
    const worth = dataWorth(s, ship),
      n = ship.data;
    if (worth <= 0) return { ok: false, msg: ship.data ? 'Nobody here to buy it.' : 'No survey data aboard.' };
    s.credits += worth;
    ship.data = 0;
    ship.earned += worth;
    Paths.gain(s, 'explore', Math.min(20, n / 8));
    Paths.stitch(s, 'explore', 188, 1 + n / 25);
    const own = s.systems[ship.at >> 4].owner;
    if (own !== 'free') World.rep(s, own, Math.min(3, n / 30));
    return { ok: true, msg: 'Sold ' + n + ' survey data for ' + U.fmt(worth) + '.' };
  }

  /** The best single cargo from a to b for a given hold. Marginal, so it stops
   *  buying where the last unit would no longer pay.
   *  @param {State} s @param {number} a @param {number} b @param {number} space @param {{ only?: GoodId | null, purse?: number, seen?: boolean, ship?: Ship | null }} [o] `ship`: priced as that ship of the player's would really be
   *  @returns {{ good: GoodId, n: number, profit: number } | null} */
  function bestTrade(s, a, b, space, o = {}) {
    const pa = port(s, a),
      pb = port(s, b);
    if (!pa || !pb || space <= 0) return null;
    let best = null;
    const illegal = s.systems[b >> 4].owner,
      deep = o.ship ? 1 + Paths.mod(s, 'depth') : 1;
    for (const g of o.only ? [o.only] : D.GOOD_IDS) {
      if (D.GOODS[g].illegal?.includes(illegal) && !o.only) continue;
      const base = D.GOODS[g].base,
        pay = o.ship ? terms(s, a, g, 'buy', o.ship) : 1 + D.TUNE.spread,
        get = o.ship ? terms(s, b, g, 'sell', o.ship) : 1 - D.TUNE.spread,
        edge = get / pay;
      let ra = fill(pa, g),
        rb = fill(pb, g);
      if (o.seen && (!pa.seen || !pb.seen)) continue;
      if (curve(rb) * edge <= curve(ra)) continue;
      // The curves cross where curve(rb + n/cb) * edge = curve(ra - n/ca): solve for n.
      const ca = pa.cap[g] * deep,
        cb = pb.cap[g] * deep;
      let n = Math.floor((ra - rb + (Math.log(edge) / LN) * -1) / (1 / ca + 1 / cb));
      n = Math.min(n, space, Math.floor(pa.stock[g] * deep));
      if (o.purse !== undefined) n = Math.min(n, Math.floor(o.purse / (base * curve(ra) * 1.1)));
      if (n <= 0) continue;
      const profit = n * base * (meanCurve(rb, rb + n / cb) * get - meanCurve(ra, ra - n / ca) * pay);
      if (!best || profit > best.profit) best = { good: g, n, profit };
    }
    return best && best.profit > 0 ? best : null;
  }

  // ---------------------------------------------------------------------- tick
  /** One settlement's slow breathing: small local traffic pulls each store toward
   *  a resting level set by what it makes, eats, has built, and is living through.
   *  @param {State} s @param {number} id @returns {void} */
  function breathe(s, id) {
    const p = /** @type {Port} */ (body(s, id).port),
      sys = s.systems[id >> 4],
      def = D.PORTS[p.kind];
    if (p.silent) {
      p.mood = Math.max(0, p.mood - 0.2);
      return;
    }
    const eats = /** @type {GoodId[]} */ (Object.keys(def.eats));
    let fed = 0,
      need = 0;
    for (const g of eats) {
      const w = def.eats[g] || 0;
      if (D.GOODS[g].cls === 'rare') continue;
      need += w;
      fed += w * Math.min(1, fill(p, g) / 0.4);
    }
    const sat = need ? fed / need : 1,
      wild = Paths.mod(s, 'volatility');
    const shifts = World.shifts(s, id);
    for (const g of D.GOOD_IDS) {
      let e = p.eq[g] + (shifts.eq[g] || 0);
      if (def.makes[g]) {
        e *= 0.62 + 0.38 * sat;
        if (p.works.includes('refinery')) e += 0.12;
      }
      if (p.works.includes('garden') && (g === 'FOOD' || g === 'BIO')) e += 0.22;
      if (wild) e += wild * 0.2 * Math.sin(s.t / 170 + id * 1.7 + D.GOODS[g].hue);
      e *= 1 - sys.fray / 170;
      p.stock[g] = U.clamp(p.stock[g] + (U.clamp(e, 0.02, 0.97) * p.cap[g] - p.stock[g]) * D.TUNE.ecoPull, 0, p.cap[g]);
    }
    const goal =
      24 + 52 * sat + (p.works.includes('teahouse') ? 11 : 0) + (p.works.includes('garden') ? 5 : 0) +
      (p.works.includes('bastion') ? 4 : 0) + Paths.mod(s, 'mood') -
      sys.fray * 0.45 -
      sys.danger * 10;
    p.mood = U.clamp(p.mood + (goal - p.mood) * 0.012 + shifts.mood * 0.5, 0, 100);
    p.pop = Math.max(0.1, p.pop * (1 + (p.mood - 50) * 0.0000045));
  }
  /** @param {State} s @returns {void} */
  function tick(s) {
    const n = D.TUNE.ecoEvery;
    for (let i = s.t % n; i < s.ports.length; i += n) breathe(s, s.ports[i]);
    if (s.t % 10 !== 0) return;
    let happy = 0,
      joy = 0,
      works = 0;
    for (const id of s.ports) {
      const p = body(s, id).port;
      if (!p) continue;
      works += p.mine.length;
      if (p.trades > 0 && !p.silent) {
        if (p.mood >= 70) happy++;
        if (p.mood >= 85) joy++;
      }
    }
    s.stats.happyPorts = happy;
    s.stats.joyPorts = joy;
    s.stats.works = works;
    s.stats.safeSystems = s.systems.reduce(
      (t, y) =>
        t +
        (y.fray < 20 && y.bodies.some(b => b.port) && (y.wins >= 2 || y.bodies.some(b => b.port?.works.includes('bastion')))
          ? 1
          : 0),
      0,
    );
    if (Paths.mod(s, 'remotePrices'))
      for (const id of s.ports) {
        const p = port(s, id);
        if (p?.seen) note(s, p, id);
      }
    else
      for (const sec of new Set(
        s.ports.filter(id => body(s, id).port?.mine.includes('relay')).map(id => s.systems[id >> 4].sector),
      )) {
        for (const i of s.sectors[sec].systems)
          if (s.systems[i].known >= 1) for (const b of s.systems[i].bodies) if (b.port && !b.port.silent) note(s, b.port, b.id);
      }
  }

  // --------------------------------------------------------------------- works
  /** @param {State} s @param {WorkId} w @returns {{ credits: number, alloy: number }} */
  function workCost(s, w) {
    const k = Math.max(0.3, 1 + Paths.mod(s, 'workCost'));
    return { credits: Math.round((D.WORKS[w].cost * k) / 10) * 10, alloy: Math.max(1, Math.round(D.WORKS[w].alloy * k)) };
  }
  /** Raise a Work. Shared by building and by gifts. @param {State} s @param {number} id @param {WorkId} w @returns {void} */
  function raise(s, id, w) {
    const p = body(s, id).port;
    if (!p || p.works.includes(w)) return;
    p.works.push(w);
    p.mine.push(w);
    if (w === 'depot')
      for (const g of D.GOOD_IDS) {
        p.cap[g] = Math.round(p.cap[g] * 1.7);
        p.stock[g] = Math.round(p.stock[g] * 1.7);
      }
    p.mood = Math.min(100, p.mood + 6);
    Paths.gain(s, 'trade', 14);
    Paths.stitch(s, 'trade', 215, 7);
    s.score += 60;
    News.add(s, 'you', 'good', 'A ' + D.WORKS[w].name + ' opened at ' + p.name + '. ' + D.WORKS[w].desc, id >> 4);
    Game.signal({ cue: 'build', at: id >> 4 });
  }
  /** @param {State} s @param {Ship} ship @param {WorkId} w @returns {Result} */
  function build(s, ship, w) {
    const p = port(s, ship.at),
      c = workCost(s, w);
    if (!p) return { ok: false, msg: 'Works need a settlement to look after them.' };
    if (p.works.includes(w)) return { ok: false, msg: p.name + ' already has one.' };
    if (s.credits < c.credits) return { ok: false, msg: 'Needs ' + U.fmt(c.credits) + ' credits.' };
    if ((ship.cargo.ALLOY || 0) < c.alloy) return { ok: false, msg: 'Needs ' + c.alloy + ' Alloy aboard.' };
    s.credits -= c.credits;
    drop(ship, 'ALLOY', c.alloy);
    raise(s, ship.at, w);
    return { ok: true, msg: D.WORKS[w].name + ' built.' };
  }

  return {
    body,
    port,
    fill,
    curve,
    meanCurve,
    price,
    quote,
    bought,
    onShelf,
    maxBuy,
    note,
    buy,
    sell,
    drop,
    dataWorth,
    sellData,
    bestTrade,
    tick,
    workCost,
    raise,
    build,
  };
})();

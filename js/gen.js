/* STARWEFT gen.js - builds a whole galaxy from a seed: shape, lanes, sectors,
   stars, worlds, settlements, politics. Runs once per run. DOM-free. */
// @ts-check

const Gen = (() => {
  /** Kinds of settlement each world tends to grow.
   *  @type {Record<BodyTypeId, Partial<Record<PortKindId, number>>>} */
  const SETTLES = {
    molten: { mine: 3, foundry: 2 },
    barren: { mine: 3, foundry: 2, waystation: 2 },
    desert: { mine: 3, foundry: 2, haven: 1, waystation: 1 },
    terran: { farm: 4, capital: 3, weavery: 2 },
    ocean: { farm: 4, weavery: 2, capital: 1 },
    jungle: { farm: 3, lab: 2, weavery: 3 },
    tundra: { farm: 3, foundry: 2, weavery: 2, waystation: 1 },
    ice: { lab: 3, haven: 1, waystation: 2, skimmer: 1 },
    toxic: { refinery: 3, lab: 2 },
    carbon: { mine: 3, lab: 1 },
    crystal: { mine: 3, lab: 2 },
    gas: { skimmer: 5, refinery: 3 },
    icegiant: { skimmer: 5, refinery: 2 },
    belt: { mine: 4, haven: 2, foundry: 1 },
    station: { waystation: 4, foundry: 1, lab: 1, capital: 1 },
    relic: {},
  };
  /** The Lattice is always first: the campaign ends there. */
  const WONDERS = [
    { name: 'The Lattice', star: 'K', note: 'A shell of woven light around a quiet orange star. Half of it was never finished.' },
    { name: 'The Drifter', star: 'HOLE', note: 'A black hole passing through, quiet as a debt. Someone threaded a lane to it.' },
    { name: 'The Heddle', star: 'NEUTRON', note: 'Eleven thousand parallel wires, each one planet long, each one humming.' },
    { name: 'The Unfinished Sun', star: 'PROTO', note: 'Scaffolding, on a scale that has weather.' },
    { name: 'The Long Stair', star: 'DWARF', note: 'Steps, evenly spaced, from the surface of a dead star to nowhere.' },
    { name: 'The Bell', star: 'CARBON', note: 'It rang once. Everything here still leans away from it.' },
    { name: 'The Quiet Engine', star: 'BROWN', note: 'It is running. Nobody has worked out what it is running.' },
    { name: 'The Orchard Gate', star: 'G', note: 'Forty planets in one orbit, evenly spaced, all bearing fruit.' },
  ];

  /** @param {Rng} r @returns {number} roughly normal, sd 1 */
  function gauss(r) {
    return (U.rnd(r) + U.rnd(r) + U.rnd(r) + U.rnd(r) - 2) * 1.73;
  }

  // ------------------------------------------------------------------ positions
  /** Poisson-spaced points under a density shaped like a galaxy.
   *  @param {Rng} r @param {number} n @param {Launch['shape']} shape @returns {Array<{x: number, y: number}>} */
  function scatter(r, n, shape) {
    const gap = D.TUNE.spacing * 0.66,
      R = D.TUNE.spacing * Math.sqrt(n) * (shape === 'ring' ? 0.74 : shape === 'spiral' ? 0.72 : 0.62);
    const centres = Array.from({ length: 5 + Math.round(n / 50) }, () => {
      const a = U.rnd(r) * Math.PI * 2,
        d = R * Math.sqrt(U.range(r, 0.05, 0.75));
      return { x: Math.cos(a) * d, y: Math.sin(a) * d };
    });
    const sample = () => {
      if (shape === 'disc') {
        const a = U.rnd(r) * 6.2832,
          d = R * Math.sqrt(U.rnd(r));
        return { x: Math.cos(a) * d, y: Math.sin(a) * d };
      }
      if (shape === 'ring') {
        const a = U.rnd(r) * 6.2832,
          d = U.chance(r, 0.12) ? R * 0.22 * Math.sqrt(U.rnd(r)) : R * U.range(r, 0.58, 1);
        return { x: Math.cos(a) * d, y: Math.sin(a) * d };
      }
      if (shape === 'clusters') {
        const c = U.pick(r, centres),
          s = R * 0.17;
        return { x: c.x + gauss(r) * s, y: c.y + gauss(r) * s };
      }
      if (U.chance(r, 0.2)) return { x: gauss(r) * R * 0.2, y: gauss(r) * R * 0.2 };
      const t = Math.sqrt(U.range(r, 0.02, 1)),
        arm = U.int(r, 0, 2) * 2.0944 + t * 3.9 + gauss(r) * 0.2;
      return { x: Math.cos(arm) * R * t + gauss(r) * R * 0.03, y: Math.sin(arm) * R * t + gauss(r) * R * 0.03 };
    };
    /** @type {Map<string, Array<{x: number, y: number}>>} */
    const grid = new Map(),
      out = [];
    for (let tries = 0, want = gap; out.length < n && tries < n * 400; tries++) {
      if (tries % (n * 60) === n * 60 - 1) want *= 0.88; // crowded shapes relax rather than stall
      const p = sample(),
        gx = Math.floor(p.x / gap),
        gy = Math.floor(p.y / gap);
      let ok = true;
      for (let i = -1; i <= 1 && ok; i++)
        for (let j = -1; j <= 1 && ok; j++) {
          for (const q of grid.get(gx + i + ',' + (gy + j)) || [])
            if (U.dist(p, q) < want) {
              ok = false;
              break;
            }
        }
      if (!ok) continue;
      out.push(p);
      const k = gx + ',' + gy,
        cell = grid.get(k);
      if (cell) cell.push(p);
      else grid.set(k, [p]);
    }
    return out;
  }

  // ---------------------------------------------------------------------- lanes
  /** A relative-neighbourhood graph (always a sensible skeleton) thickened with
   *  Gabriel edges, so the map has loops and a route is a choice, not a corridor.
   *  @param {Rng} r @param {Array<{x: number, y: number}>} pts @returns {Array<[number, number]>} */
  function weave(r, pts) {
    const n = pts.length,
      /** @type {Array<[number, number]>} */ edges = [];
    const root = Array.from({ length: n }, (_, i) => i);
    /** @param {number} i @returns {number} */
    const find = i => {
      while (root[i] !== i) {
        root[i] = root[root[i]];
        i = root[i];
      }
      return i;
    };
    const cap = D.TUNE.spacing * 2.7;
    for (let i = 0; i < n; i++) {
      const near = [];
      for (let j = 0; j < n; j++)
        if (j !== i) {
          const d = U.dist(pts[i], pts[j]);
          if (d < cap) near.push({ j, d });
        }
      near.sort((a, b) => a.d - b.d);
      const k = near.slice(0, 14);
      for (const { j, d } of k) {
        if (j < i) continue;
        const mid = { x: (pts[i].x + pts[j].x) / 2, y: (pts[i].y + pts[j].y) / 2 };
        let rng = true,
          gabriel = true;
        for (const o of k) {
          if (o.j === j) continue;
          if (o.d < d && U.dist(pts[o.j], pts[j]) < d) rng = false;
          if (U.dist(pts[o.j], mid) < d / 2) gabriel = false;
        }
        if (rng || (gabriel && U.chance(r, 0.42))) {
          edges.push([i, j]);
          root[find(i)] = find(j);
        }
      }
    }
    for (;;) {
      // join any stragglers by their shortest bridge
      let best = Infinity,
        a = -1,
        b = -1;
      const main = find(0);
      for (let i = 0; i < n; i++)
        if (find(i) === main)
          for (let j = 0; j < n; j++)
            if (find(j) !== main) {
              const d = U.dist(pts[i], pts[j]);
              if (d < best) {
                best = d;
                a = i;
                b = j;
              }
            }
      if (a < 0) return edges;
      edges.push([Math.min(a, b), Math.max(a, b)]);
      root[find(a)] = find(b);
    }
  }

  // --------------------------------------------------------------------- worlds
  /** @param {Rng} r @param {Set<string>} taken @returns {string} */
  function sysName(r, taken) {
    for (;;) {
      const n = U.pick(r, Atlas.NAMES.sysA) + U.pick(r, Atlas.NAMES.sysB) + U.pick(r, Atlas.NAMES.sysC);
      if (!taken.has(n)) {
        taken.add(n);
        return n;
      }
    }
  }
  /** @param {Rng} r @returns {Critter} */
  function critter(r) {
    const C = Atlas.CRITTER;
    return {
      seed: Math.floor(U.rnd(r) * 4294967296),
      name: U.pick(r, C.pre) + (U.chance(r, 0.35) ? U.pick(r, C.mid) : '') + U.pick(r, C.post),
      mood: U.pick(r, C.moods),
      food: U.pick(r, C.foods),
    };
  }
  /** @param {Rng} r @param {BodyTypeId} type @param {boolean} sure @returns {Site[]} */
  function sites(r, type, sure) {
    const kinds = /** @type {SiteId[]} */ (Object.keys(Atlas.SITES)).filter(k => Atlas.SITES[k].types.includes(type));
    /** @type {Site[]} */ const out = [];
    const n = (sure || U.chance(r, 0.42) ? 1 : 0) + (U.chance(r, 0.12) ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const kind = U.weighted(r, kinds, k => (out.some(s => s.kind === k) ? 0 : Atlas.SITES[k].weight));
      if (kind) out.push({ kind, name: Atlas.SITES[kind].name, done: false });
    }
    return out;
  }
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  /** Starting place on an orbit: a golden-angle walk, so neighbours never begin in a heap.
   *  @param {Rng} r @param {number} i @returns {number} */
  function spread(r, i) {
    return Math.round(((i * 2.39996 + U.rnd(r) * 0.9) % 6.283) * 1000) / 1000;
  }
  /** @param {Rng} r @param {number} id @param {string} name @param {BodyTypeId} type @param {number} i @param {number} heat @returns {WorldBody} */
  function body(r, id, name, type, i, heat) {
    const def = D.BODIES[type],
      orbit = 1.5 + i * 1.05 + U.range(r, -0.2, 0.2);
    const traits = Atlas.BODY_TRAITS.filter(t => t.types.includes(type));
    const big = type === 'gas' || type === 'icegiant';
    return {
      id,
      name,
      type,
      orbit: Math.round(orbit * 100) / 100,
      angle: spread(r, i),
      period: Math.round(260 * Math.pow(orbit, 1.35)),
      radius: Math.round(U.range(r, def.size[0], def.size[1]) * 100) / 100,
      temp: Math.round((330 * Math.sqrt(heat)) / Math.pow(orbit * 0.42, 0.62) + U.range(r, -18, 18)),
      seed: Math.floor(U.rnd(r) * 4294967296),
      ring: big ? U.chance(r, 0.4) : type !== 'belt' && type !== 'station' && U.chance(r, 0.04),
      moons: type === 'belt' || type === 'station' ? 0 : big ? U.int(r, 1, 5) : U.chance(r, 0.35) ? U.int(r, 1, 2) : 0,
      trait: traits.length && U.chance(r, 0.62) ? U.pick(r, traits).id : null,
      life: U.chance(r, def.life) ? critter(r) : null,
      sites: sites(r, type, false),
      port: null,
      scan: 0,
    };
  }
  /** @param {Rng} r @param {Sys} s */
  function fillWorlds(r, s) {
    const star = D.STARS[s.star],
      n = Math.max(s.star === 'HOLE' ? 0 : 1, U.int(r, star.bodies[0], star.bodies[1]));
    const all = /** @type {BodyTypeId[]} */ (Object.keys(D.BODIES));
    for (let i = 0; i < n; i++) {
      const eff = star.heat * 1.15 - i * 0.24 + U.range(r, -0.12, 0.12);
      const band = eff > 0.86 ? 'hot' : eff > 0.12 ? 'warm' : 'cold';
      const type =
        U.weighted(r, all, t => (D.BODIES[t].band.includes(band) ? D.BODIES[t].weight * (t === 'gas' && i > 2 ? 1.8 : 1) : 0)) ||
        'barren';
      s.bodies.push(body(r, s.id * 16 + i, s.name + ' ' + ROMAN[i], type, i, star.heat));
    }
    const trait = s.trait ? Atlas.SYS_TRAITS.find(t => t.id === s.trait) : null;
    const extra = trait?.fx.site;
    if (extra && s.bodies.length) {
      // the trait promises something down there, so there must be a world that could have it
      const types = Atlas.SITES[extra].types,
        fits = s.bodies.filter(b => types.includes(b.type));
      if (!fits.length) {
        const i = U.int(r, 0, s.bodies.length - 1),
          old = s.bodies[i];
        fits.push(
          (s.bodies[i] = body(
            r,
            old.id,
            old.name,
            U.pick(
              r,
              types.filter(t => D.BODIES[t].weight > 0),
            ),
            i,
            star.heat,
          )),
        );
      }
      U.pick(r, fits).sites.push({ kind: extra, name: Atlas.SITES[extra].name, done: false });
    }
  }

  // ---------------------------------------------------------------- settlements
  /** @param {Rng} r @param {WorldBody} b @param {PortKindId} kind @param {number} [pop] @param {string} [name] @returns {Port} */
  function port(r, b, kind, pop, name) {
    const def = D.PORTS[kind],
      size = pop ?? U.range(r, def.pop[0], def.pop[1]);
    const stock = /** @type {Record<GoodId, number>} */ ({}),
      cap = /** @type {Record<GoodId, number>} */ ({}),
      eq = /** @type {Record<GoodId, number>} */ ({});
    for (const g of D.GOOD_IDS) {
      const cls = D.GOODS[g].cls,
        makes = def.makes[g] || 0,
        eats = def.eats[g] || 0;
      cap[g] = Math.round(
        { raw: 130, made: 95, fine: 52, rare: 12 }[cls] * (0.75 + Math.sqrt(size) * 0.28) * (makes || eats ? 1 : 0.45),
      );
      eq[g] = Math.round((cls === 'rare' && !makes ? 0.2 - eats * 0.12 : 0.5 + makes * 0.36 - eats * 0.32) * 1000) / 1000;
      stock[g] = Math.round(U.clamp(eq[g] + U.range(r, -0.12, 0.12), 0.02, 0.98) * cap[g]);
    }
    return {
      name: name || U.fill(U.pick(r, Atlas.NAMES.port[kind]), { B: b.name }),
      kind,
      pop: Math.round(size * 10) / 10,
      mood: Math.round(U.range(r, 48, 64)),
      founded: 0,
      stock,
      cap,
      eq,
      works: kind === 'capital' || kind === 'foundry' ? ['yard'] : [],
      mine: [],
      trades: 0,
      seen: null,
      silent: false,
    };
  }
  /** @param {Rng} r @param {WorldBody} b @param {Record<string, number>} tally @returns {PortKindId | null} */
  function kindFor(r, b, tally) {
    const w = SETTLES[b.type];
    // Dividing by the running tally keeps the whole galaxy's supply in balance.
    return U.weighted(r, /** @type {PortKindId[]} */ (Object.keys(w)), k => (w[k] || 0) / (1 + (tally[k] || 0) * 0.35));
  }

  /** Every good someone near home eats must be made near home. Converts the
   *  least-needed settlement when the seed forgot one.
   *  @param {Sys[]} systems @param {number} home @param {Rng} r @param {number} reach @returns {void} */
  function closeSupply(systems, home, r, reach) {
    const d = U.hops(systems, [home]);
    const near = systems.filter(s => d[s.id] <= reach && s.id !== home).flatMap(s => s.bodies.filter(b => b.port));
    const homePorts = systems[home].bodies.filter(b => b.port);
    /** @param {GoodId} g @param {WorldBody} [skip] */
    const makers = (g, skip) => near.concat(homePorts).filter(b => b !== skip && b.port && D.PORTS[b.port.kind].makes[g]);
    for (const g of D.GOOD_IDS) {
      if (g === 'RELIC' || makers(g).length) continue;
      const kind = D.PORT_IDS.find(k => (D.PORTS[k].makes[g] || 0) >= 0.8) || 'lab';
      const spare = near.filter(
        b => b.port && /** @type {GoodId[]} */ (Object.keys(D.PORTS[b.port.kind].makes)).every(m => makers(m, b).length),
      );
      const b = spare.length ? U.pick(r, spare) : near[0];
      if (b) b.port = port(r, b, kind);
    }
  }

  // ------------------------------------------------------------------- the lot
  /** @param {Launch} launch
   *  @returns {{ sectors: Sector[], systems: Sys[], lanes: Lane[], ports: number[], home: number, lattice: number }} */
  function build(launch) {
    const r = U.stream('galaxy:' + launch.seed + ':' + launch.size + ':' + launch.shape + ':' + launch.home);
    const n = D.SIZES[launch.size],
      gap = D.TUNE.spacing;
    let pts = scatter(r, n, launch.shape);

    // Home: a crowded spot, part-way out. Everything else is measured from it.
    const R = Math.max(...pts.map(p => Math.hypot(p.x, p.y)));
    const crowd = pts.map(p => ({ p, c: pts.filter(q => U.dist(p, q) < gap * 2.4).length, d: Math.hypot(p.x, p.y) / R }));
    crowd.sort((a, b) => b.c - Math.abs(b.d - 0.6) * 14 - (a.c - Math.abs(a.d - 0.6) * 14));
    const at = crowd[0].p;
    /** @type {typeof Atlas.STARS} */
    let real = [];
    if (launch.home === 'sol') {
      // The true neighbourhood, flattened to a chart and eased apart until legible.
      real = Atlas.STARS;
      const local = [{ x: at.x, y: at.y }].concat(real.map(s => ({ x: at.x + s.x * 2.3, y: at.y + s.y * 2.3 })));
      for (let k = 0; k < 90; k++)
        for (let i = 0; i < local.length; i++)
          for (let j = i + 1; j < local.length; j++) {
            const dx = local[j].x - local[i].x,
              dy = local[j].y - local[i].y,
              d = Math.hypot(dx, dy) || 0.01,
              want = gap * 0.74;
            if (d >= want) continue;
            const push = ((want - d) / d) * (i === 0 ? 1 : 0.5);
            if (i > 0) {
              local[i].x -= dx * push;
              local[i].y -= dy * push;
            }
            local[j].x += dx * push;
            local[j].y += dy * push;
          }
      const clear = pts.filter(p => local.every(q => U.dist(p, q) > gap * 0.8));
      pts = local.concat(clear).slice(0, Math.max(n, local.length + 40));
    } else {
      pts = [at].concat(pts.filter(p => p !== at));
    }
    const home = 0;

    const edges = weave(r, pts);
    const taken = new Set(real.map(s => s.name));
    /** @type {Sys[]} */
    const systems = pts.map((p, id) => ({
      id,
      name: '',
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      star: /** @type {StarId} */ ('M'),
      star2: null,
      seed: Math.floor(U.rnd(r) * 4294967296),
      sector: 0,
      links: [],
      trait: null,
      note: '',
      owner: /** @type {FactionId} */ ('free'),
      danger: 0,
      fray: 0,
      known: /** @type {0} */ (0),
      bodies: [],
      wonder: false,
      wins: 0,
    }));
    /** @type {Lane[]} */
    const lanes = edges.map(([a, b]) => {
      systems[a].links.push(b);
      systems[b].links.push(a);
      return { a, b, len: Math.round(U.dist(systems[a], systems[b]) * 10) / 10, flow: 0 };
    });

    // Sectors: farthest-point centres, claimed outward along lanes.
    const hop0 = U.hops(systems, [home]);
    const centres = [home],
      want = Math.max(6, Math.round(systems.length / 15));
    /** @type {Int32Array} */ let near = hop0.slice();
    while (centres.length < want) {
      let best = 0;
      for (let i = 0; i < near.length; i++)
        if (near[i] > near[best] || (near[i] === near[best] && systems[i].links.length > systems[best].links.length)) best = i;
      centres.push(best);
      near = U.hops(systems, centres);
    }
    const reach = centres.map(c => U.hops(systems, [c]));
    const used = new Set();
    /** @type {Sector[]} */
    const sectors = centres.map((c, id) => {
      const far = Math.hypot(systems[c].x, systems[c].y) / R;
      const kind =
        U.weighted(
          r,
          Atlas.SECTORS,
          k =>
            (used.has(k.id) ? 0.25 : 1) *
            (id === 0
              ? k.danger < 0.12
                ? 1
                : 0
              : k.id === 'core'
                ? 2 - far * 2
                : 0.4 + (1 - Math.abs(k.danger * 1.6 - far * 0.8))),
        ) || Atlas.SECTORS[0];
      used.add(kind.id);
      const names = kind.names.filter(x => !taken.has(x));
      const name =
        id === 0 && launch.home === 'sol'
          ? 'The Near Stars'
          : names.length
            ? U.pick(r, names)
            : systems[c].name || kind.names[0] + ' ' + ROMAN[id % 10];
      taken.add(name);
      return { id, name, kind: kind.id, hue: (kind.hue + U.int(r, -14, 14) + 360) % 360, x: 0, y: 0, systems: [] };
    });
    for (const s of systems) {
      let best = 0;
      for (let i = 1; i < centres.length; i++) {
        const a = reach[i][s.id],
          b = reach[best][s.id];
        if (a < b || (a === b && U.dist(s, systems[centres[i]]) < U.dist(s, systems[centres[best]]))) best = i;
      }
      s.sector = best;
      sectors[best].systems.push(s.id);
    }
    for (const sec of sectors) {
      sec.x = sec.systems.reduce((t, i) => t + systems[i].x, 0) / sec.systems.length;
      sec.y = sec.systems.reduce((t, i) => t + systems[i].y, 0) / sec.systems.length;
    }

    // Wonders, spread out and never on the doorstep. The Lattice sits mid-map.
    const deepest = Math.max(...hop0),
      wonderCount = Math.min(WONDERS.length, 3 + Math.round(systems.length / 45));
    const wonderIds = /** @type {number[]} */ ([]);
    for (let w = 0; w < wonderCount; w++) {
      const goal = w === 0 ? Math.min(9, Math.round(deepest * 0.6)) : U.range(r, 4, deepest);
      const free = systems.filter(s => hop0[s.id] >= 4 && s.id > real.length && !wonderIds.includes(s.id));
      free.sort((a, b) => Math.abs(hop0[a.id] - goal) - Math.abs(hop0[b.id] - goal));
      const s = U.pick(r, free.slice(0, 6));
      wonderIds.push(s.id);
      s.wonder = true;
      s.name = WONDERS[w].name;
      s.note = WONDERS[w].note;
      s.star = /** @type {StarId} */ (WONDERS[w].star);
    }

    // Stars and worlds.
    /** @type {Record<string, number>} */ const traitUse = {};
    for (const s of systems) {
      const sr = U.stream(s.seed);
      if (s.id === home && launch.home === 'sol') {
        s.name = 'Sol';
        s.star = 'G';
        s.note = 'Home. The original orchard.';
        s.bodies = Atlas.SOL.bodies.map((b, i) => ({
          id: i,
          name: b.name,
          type: b.type,
          orbit: b.orbit,
          angle: spread(sr, i),
          period: Math.round(260 * Math.pow(b.orbit, 1.35)),
          radius: b.radius,
          temp: b.temp,
          seed: Math.floor(U.rnd(sr) * 4294967296),
          ring: b.ring,
          moons: b.moons,
          trait: b.trait,
          life: null,
          sites: b.sites.map(x => ({ kind: x.kind, name: x.name, done: false })),
          port: null,
          scan: /** @type {0} */ (0),
        }));
        Atlas.SOL.bodies.forEach((b, i) => {
          if (b.port) s.bodies[i].port = port(sr, s.bodies[i], b.port.kind, b.port.pop, b.port.name);
        });
        continue;
      }
      const cat = s.id > 0 && s.id <= real.length ? real[s.id - 1] : null;
      if (cat) {
        s.name = cat.name;
        s.star = cat.star;
        s.star2 = cat.star2;
        s.note = cat.note;
      } else if (!s.wonder) {
        s.name = sysName(sr, taken);
        s.star = s.id === home ? 'G' : U.weighted(sr, D.STAR_IDS, k => D.STARS[k].weight) || 'M';
        if (s.star !== 'HOLE' && s.star !== 'GIANT' && U.chance(sr, 0.16))
          s.star2 = U.weighted(sr, D.STAR_IDS, k => (k === 'HOLE' || k === 'O' || k === 'GIANT' ? 0 : D.STARS[k].weight));
      }
      if (!s.wonder && s.id !== home && U.chance(sr, 0.4)) {
        const t = U.weighted(
          sr,
          Atlas.SYS_TRAITS,
          d => (!d.stars || d.stars.includes(s.star) ? d.weight : 0) / (1 + (traitUse[d.id] || 0) * 4),
        );
        if (t) {
          s.trait = t.id;
          traitUse[t.id] = (traitUse[t.id] || 0) + 1;
        }
      }
      fillWorlds(sr, s);
      if (s.wonder) {
        const b = body(sr, s.id * 16 + s.bodies.length, s.name, 'relic', s.bodies.length, 0.6);
        b.sites = [
          { kind: 'monolith', name: s.name, done: false },
          { kind: 'vault', name: 'The way in', done: false },
        ];
        b.moons = 0; b.ring = false;
        s.bodies.push(b);
      }
      if (s.id === home) {
        // a wild home still needs a place to live
        s.bodies.length = 0;
        /** @type {Array<[BodyTypeId, PortKindId | null]>} */
        const plan = [
          ['desert', null],
          ['terran', 'capital'],
          ['barren', null],
          ['tundra', 'farm'],
          ['belt', 'mine'],
          ['gas', 'skimmer'],
          ['ice', null],
        ];
        plan.forEach(([type, kind], i) => {
          const b = body(sr, i, s.name + ' ' + ROMAN[i], type, i, 1);
          if (kind) b.port = port(sr, b, kind);
          if (i === 2) b.sites = [{ kind: 'ruin', name: Atlas.SITES.ruin.name, done: false }];
          s.bodies.push(b);
        });
      }
    }

    // Settlements thin out with distance and danger.
    /** @type {Record<string, number>} */ const tally = {};
    for (const b of systems[home].bodies) if (b.port) tally[b.port.kind] = (tally[b.port.kind] || 0) + 1;
    for (const s of U.shuffle(r, systems)) {
      if (s.id === home || s.wonder) continue;
      const kind = Atlas.SECTORS.find(k => k.id === sectors[s.sector].kind),
        wild = kind ? kind.danger : 0.2;
      const p = U.clamp(0.8 - wild * 0.7 - Math.max(0, hop0[s.id] - 5) * 0.012 + (hop0[s.id] <= 2 ? 0.15 : 0), 0.22, 0.92);
      if (!U.chance(r, p)) continue;
      const spots = s.bodies
        .slice()
        .sort(
          (a, b) =>
            D.BODIES[b.type].hab * (0.6 + U.rnd(U.stream(b.seed)) * 0.8) -
            D.BODIES[a.type].hab * (0.6 + U.rnd(U.stream(a.seed)) * 0.8),
        );
      const count = Math.min(spots.length, 1 + (U.chance(r, 0.42) ? 1 : 0) + (U.chance(r, 0.12) ? 1 : 0));
      if (!count || U.chance(r, 0.1)) {
        const st = body(r, s.id * 16 + s.bodies.length, s.name + ' Station', 'station', s.bodies.length, 0.5);
        s.bodies.push(st);
        spots.unshift(st);
      }
      for (const b of spots.slice(0, Math.max(1, count))) {
        const k = kindFor(r, b, tally);
        if (!k) continue;
        tally[k] = (tally[k] || 0) + 1;
        b.port = port(r, b, k);
      }
    }
    closeSupply(systems, home, r, 4);

    // Politics: five powers grow from seats spread across the map; the Severed
    // take what is dangerous and unclaimed.
    const settled = systems.filter(s => s.bodies.some(b => b.port));
    /** @type {FactionId[]} */
    const powers = ['mariners', 'helix', 'vigil', 'synod', 'farspun'];
    /** @type {Array<{ f: FactionId, q: number[], left: number }>} */
    const fronts = [];
    /** @type {Int32Array} */ let seatDist = hop0.slice();
    for (const f of powers) {
      const ring = settled.filter(
        s => s.owner === 'free' && hop0[s.id] >= (f === 'mariners' ? 3 : 5) && (f !== 'mariners' || hop0[s.id] <= 5),
      );
      ring.sort((a, b) => seatDist[b.id] - seatDist[a.id]);
      const seat = ring[0] || settled[settled.length - 1];
      seat.owner = f;
      fronts.push({ f, q: [seat.id], left: Math.round(systems.length * 0.13) });
      seatDist = U.hops(systems, fronts.map(x => x.q[0]).concat(home));
    }
    for (let busy = true; busy;) {
      busy = false;
      for (const fr of fronts) {
        const id = fr.q.shift();
        if (id === undefined || fr.left <= 0) continue;
        busy = true;
        for (const nb of U.shuffle(r, systems[id].links)) {
          if (systems[nb].owner !== 'free' || hop0[nb] <= 1 || fr.left <= 0) continue;
          systems[nb].owner = fr.f;
          fr.left--;
          fr.q.push(nb);
        }
      }
    }
    for (const s of systems) {
      const wild = (Atlas.SECTORS.find(k => k.id === sectors[s.sector].kind) || { danger: 0.2 }).danger;
      const trait = Atlas.SYS_TRAITS.find(t => t.id === s.trait);
      if (s.owner === 'free' && hop0[s.id] > 3 && (s.bodies.some(b => b.port?.kind === 'haven') || U.chance(r, wild * 0.8)))
        s.owner = 'severed';
      const law = s.owner === 'vigil' ? -0.16 : s.owner === 'severed' ? 0.26 : s.owner === 'free' ? 0.06 : -0.03;
      s.danger =
        Math.round(
          U.clamp(wild * 0.8 + D.STARS[s.star].danger + (trait?.fx.danger || 0) + law + U.range(r, 0, 0.1), 0.02, 0.9) * 100,
        ) / 100;
      if (hop0[s.id] === 0) s.danger = 0;
      else if (hop0[s.id] <= 2) s.danger = Math.min(s.danger, 0.05 + hop0[s.id] * 0.06);
      for (const b of s.bodies)
        if (b.port && trait?.fx.price) {
          for (const g of /** @type {GoodId[]} */ (Object.keys(trait.fx.price)))
            b.port.eq[g] = U.clamp(b.port.eq[g] - (trait.fx.price[g] || 0) * 0.55, 0.04, 0.95);
        }
      for (const b of s.bodies) if (b.port && trait?.fx.mood) b.port.mood = U.clamp(b.port.mood + trait.fx.mood, 10, 95);
    }

    const ports = systems.flatMap(s => s.bodies.filter(b => b.port).map(b => b.id));
    return { sectors, systems, lanes, ports, home, lattice: wonderIds[0] };
  }

  return { build, port, critter, sites };
})();

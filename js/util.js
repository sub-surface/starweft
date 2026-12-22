/* STARWEFT util.js - seeded randomness, math, formatting, graph search. DOM-free. */
// @ts-check

const U = (() => {
  // ---- randomness: mulberry32 over any object with an `rng` field ----
  // The run's State is one such object, so every roll serializes with the save.

  /** @param {string} str @returns {number} */
  function hash(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  }
  /** An independent stream, so adding a roll in one system cannot shift another.
   *  @param {number|string} seed @returns {Rng} */
  function stream(seed) {
    return { rng: typeof seed === 'string' ? hash(seed) : seed >>> 0 };
  }
  /** @param {Rng} r @returns {number} float in [0, 1) */
  function rnd(r) {
    r.rng = (r.rng + 0x6d2b79f5) >>> 0;
    let t = r.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** @param {Rng} r @param {number} a @param {number} b @returns {number} integer in [a, b] */
  function int(r, a, b) {
    return a + Math.floor(rnd(r) * (b - a + 1));
  }
  /** @param {Rng} r @param {number} a @param {number} b @returns {number} */
  function range(r, a, b) {
    return a + rnd(r) * (b - a);
  }
  /** @param {Rng} r @param {number} p @returns {boolean} */
  function chance(r, p) {
    return rnd(r) < p;
  }
  /** @template T @param {Rng} r @param {readonly T[]} arr @returns {T} */
  function pick(r, arr) {
    return arr[Math.floor(rnd(r) * arr.length)];
  }
  /** @template T @param {Rng} r @param {readonly T[]} arr @param {(t: T) => number} weight @returns {T | null} */
  function weighted(r, arr, weight) {
    let total = 0;
    for (const it of arr) total += Math.max(0, weight(it));
    if (total <= 0) return null;
    let roll = rnd(r) * total;
    for (const it of arr) {
      roll -= Math.max(0, weight(it));
      if (roll < 0) return it;
    }
    return arr[arr.length - 1];
  }
  /** @template T @param {Rng} r @param {readonly T[]} arr @returns {T[]} */
  function shuffle(r, arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd(r) * (i + 1));
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  // ---- math ----
  /** @param {number} v @param {number} lo @param {number} hi @returns {number} */
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  /** @param {number} a @param {number} b @param {number} t @returns {number} */
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  /** @param {{x: number, y: number}} a @param {{x: number, y: number}} b @returns {number} */
  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // ---- text ----
  /** @param {number} n @returns {string} */
  function fmt(n) {
    n = Math.round(n);
    const s = n < 0 ? '-' : '';
    n = Math.abs(n);
    if (n >= 1e6) return s + (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e5) return s + (n / 1e3).toFixed(0) + 'k';
    if (n >= 1e4) return s + (n / 1e3).toFixed(1) + 'k';
    return s + (n >= 1000 ? Math.floor(n / 1000) + ',' + String(n % 1000).padStart(3, '0') : String(n));
  }
  /** @param {number} n @returns {string} */
  function pct(n) {
    return (n > 0 ? '+' : '') + Math.round(n * 100) + '%';
  }
  /** Replace {KEY} tokens. Unknown tokens vanish rather than leak braces.
   *  @param {string} text @param {Record<string, string | undefined>} vars @returns {string} */
  function fill(text, vars) {
    return text.replace(/\{([A-Z]+)\}/g, (_, k) => vars[k] ?? '');
  }
  /** @param {number} n @param {string} one @param {string} [many] @returns {string} */
  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many || one + 's');
  }

  // ---- lanes ----
  /** Dijkstra over the lane graph. Cost is distance, so paths are the ones a
   *  navigator would draw. Returns system ids including both ends.
   *  @param {readonly Sys[]} systems @param {number} from @param {number} to
   *  @param {((s: Sys) => boolean) | null} [open] intermediate systems allowed
   *  @returns {number[] | null} */
  function route(systems, from, to, open) {
    if (from === to) return [from];
    const n = systems.length;
    const cost = new Float64Array(n).fill(Infinity),
      prev = new Int32Array(n).fill(-1);
    /** @type {number[]} binary heap of system ids keyed by cost */
    const heap = [from];
    cost[from] = 0;
    const done = new Uint8Array(n);
    while (heap.length) {
      const cur = heap[0],
        last = /** @type {number} */ (heap.pop());
      if (heap.length) {
        // sift down
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && cost[heap[c + 1]] < cost[heap[c]]) c++;
          if (cost[heap[c]] >= cost[last]) break;
          heap[i] = heap[c];
          i = c;
        }
        heap[i] = last;
      }
      if (done[cur]) continue;
      done[cur] = 1;
      if (cur === to) break;
      const s = systems[cur];
      for (const nb of s.links) {
        if (done[nb]) continue;
        if (nb !== to && open && !open(systems[nb])) continue;
        const c = cost[cur] + dist(s, systems[nb]);
        if (c < cost[nb]) {
          cost[nb] = c;
          prev[nb] = cur;
          let i = heap.push(nb) - 1; // sift up
          while (i > 0) {
            const p = (i - 1) >> 1;
            if (cost[heap[p]] <= c) break;
            heap[i] = heap[p];
            i = p;
          }
          heap[i] = nb;
        }
      }
    }
    if (prev[to] < 0) return null;
    const path = [to];
    for (let p = to; p !== from;) {
      p = prev[p];
      path.push(p);
    }
    return path.reverse();
  }
  /** Lane hops from one or more sources to everywhere.
   *  @param {readonly Sys[]} systems @param {readonly number[]} sources @param {(y: Sys) => boolean} [open] which systems may be passed through @returns {Int32Array} -1 if unreachable */
  function hops(systems, sources, open) {
    const d = new Int32Array(systems.length).fill(-1);
    const q = sources.slice();
    for (const s of q) d[s] = 0;
    for (let i = 0; i < q.length; i++) {
      for (const nb of systems[q[i]].links)
        if (d[nb] < 0 && (!open || open(systems[nb]))) {
          d[nb] = d[q[i]] + 1;
          q.push(nb);
        }
    }
    return d;
  }

  return {
    hash,
    stream,
    rnd,
    int,
    range,
    chance,
    pick,
    weighted,
    shuffle,
    clamp,
    lerp,
    dist,
    fmt,
    pct,
    fill,
    plural,
    route,
    hops,
  };
})();

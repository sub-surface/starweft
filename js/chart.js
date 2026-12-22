/* STARWEFT chart.js - the map. One canvas, three depths: a woven galaxy, a
   system held in a hoop, a world up close. Reads State, never changes it, and
   answers what is under the pointer from the last frame it drew. */
// @ts-check

/** @type {ChartApi} */
const Chart = (() => {
  /** @typedef {CanvasRenderingContext2D} G */
  /** @typedef {{ c: HTMLCanvasElement, w: number, h: number }} Tag a pre-drawn picture; w and h in CSS pixels */
  /** @typedef {[text: string, colour: string, size: number, weight?: number]} Run */
  /** @typedef {{ kind: MapHit['kind'], id: number, x: number, y: number, r: number }} Hit */
  /** @typedef {{ l: Lane, a: Sys, b: Sys, qx: number, qy: number, dim: boolean }} Thread a lane as drawn: a slightly slack curve */
  /** @typedef {{ x: number, y: number }} Pt */

  const { sin, cos, min, max, abs, hypot, atan2, sqrt, floor, ceil, round, exp, PI } = Math,
    TAU = PI * 2;
  const INK = '#05060a',
    TEXT = '#e9e2d0',
    DIM = '#a9a595',
    AMBER = '#e8b04a',
    CYAN = '#6fd3e0',
    ROSE = '#e0708a',
    VIOLET = '#a98be8',
    LAMP = '#f0cf95';
  const FONT = '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", sans-serif';
  const TONES = { good: '#9fd8a4', bad: ROSE, odd: TEXT };
  const STRANDS = /** @type {Array<[Strand, string]>} */ ([
    ['trade', AMBER],
    ['explore', CYAN],
    ['combat', ROSE],
  ]);
  const PAD = 120,
    KMAX = 16,
    FADE = 350;

  let cv = /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (null)),
    g = /** @type {G} */ (/** @type {unknown} */ (null));
  let W = 0,
    H = 0,
    dpr = 1;
  /** This frame: real time, decorative time, smoothing factor, tick fraction. */
  let now = 0,
    T = 0,
    glide = 1,
    frac = 0,
    still = false,
    loud = false;
  const inset = { left: 0, right: 0, top: 0, bottom: 0 };
  /** What the panels leave: a centre and a size, eased. */
  const free = { x: 0, y: 0, w: 0, h: 0 };
  /** Galaxy camera (map units, pixels per unit) and the closer levels' own zoom and pan (pixels). */
  const cam = { x: 0, y: 0, k: 5 },
    aim = { x: 0, y: 0, k: 5 },
    room = { x: 0, y: 0, z: 1 },
    roomAim = { x: 0, y: 0, z: 1 };
  let galaxyOf = /** @type {Sys[] | null} */ (null),
    level = /** @type {View['level']} */ ('galaxy'),
    scene = '',
    changed = -1e9,
    push = 1;
  const box = { x: 0, y: 0, size: 1 };

  // ---------------------------------------------------------------- small tools
  /** @param {number} w @param {number} h @returns {HTMLCanvasElement} */
  function sheet(w, h) {
    const c = document.createElement('canvas');
    c.width = max(1, ceil(w)); c.height = max(1, ceil(h));
    return c;
  }
  /** @param {HTMLCanvasElement} c @returns {G} */
  function pen(c) {
    return /** @type {G} */ (c.getContext('2d'));
  }
  /** @param {string} hex @returns {[number, number, number]} */
  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  /** @param {string} hex @param {number} a @returns {string} */
  function fade(hex, a) {
    const c = rgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (loud ? min(1, a * 1.5) : a).toFixed(3) + ')';
  }
  /** @param {string} hex @returns {number} hue in degrees */
  function hueOf(hex) {
    const [r, q, b] = rgb(hex),
      hi = max(r, q, b),
      d = hi - min(r, q, b) || 1;
    return ((hi === r ? (q - b) / d : hi === q ? 2 + (b - r) / d : 4 + (r - q) / d) * 60 + 360) % 360;
  }
  /** @param {number} a @param {number} b @param {number} v @returns {number} */
  function smooth(a, b, v) {
    const t = U.clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  /** Stable noise for decoration, 0..1. @param {number} a @param {number} [b] @returns {number} */
  function h01(a, b = 0) {
    let h = Math.imul(a + 1, 73856093) ^ Math.imul(b + 17, 19349663);
    h = Math.imul(h ^ (h >>> 15), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 13), 0x45d9f3b);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /** @type {Map<string, Tag>} */ const stamps = new Map();
  /** Draw something once and keep it. The painter's origin is the centre.
   *  @param {string} key @param {number} w @param {number} h @param {(p: G) => void} paint @returns {Tag} */
  function stamp(key, w, h, paint) {
    let t = stamps.get(key);
    if (!t) {
      if (stamps.size > 1200) stamps.clear();
      const c = sheet(w * dpr, h * dpr),
        p = pen(c);
      p.setTransform(dpr, 0, 0, dpr, (w * dpr) / 2, (h * dpr) / 2);
      paint(p);
      stamps.set(key, (t = { c, w, h }));
    }
    return t;
  }
  /** @param {G} c @param {Tag} t @param {number} x @param {number} y @param {number} [a] @returns {void} centred, snapped to whole pixels */
  function put(c, t, x, y, a = 1) {
    if (a <= 0.01) return;
    c.globalAlpha = a; c.drawImage(t.c, round((x - t.w / 2) * dpr) / dpr, round((y - t.h / 2) * dpr) / dpr, t.w, t.h);
    c.globalAlpha = 1;
  }
  const ruler = { g: /** @type {G | null} */ (null) };
  /** @param {Run} n @returns {string} */
  function font(n) {
    return (n[3] || 500) + ' ' + n[2] + 'px ' + FONT;
  }
  /** Text with a dark halo. Rows of coloured runs, aligned 0 left, 0.5 centre, 1 right.
   *  @param {Run[][]} rows @param {number} [align] @param {number} [track] letter spacing @returns {Tag} */
  function tag(rows, align = 0.5, track = 0) {
    let key = 't' + align + track;
    for (const r of rows) {
      key += '\n';
      for (const n of r) key += n[0] + '\t' + n[1] + n[2] + (n[3] || '');
    }
    const old = stamps.get(key);
    if (old) return old;
    const m = ruler.g || (ruler.g = pen(sheet(1, 1)));
    const widths = rows.map(r =>
      r.reduce((t, n) => {
        m.font = font(n);
        return t + m.measureText(n[0]).width + track * n[0].length;
      }, 0),
    );
    const heights = rows.map(r => max(...r.map(n => n[2])) * 1.24),
      w = ceil(max(...widths)) + 8,
      h = ceil(heights.reduce((a, b) => a + b, 0)) + 6;
    return stamp(key, w, h, p => {
      p.textBaseline = 'middle'; p.lineJoin = 'round'; p.strokeStyle = 'rgba(5,6,10,0.88)'; p.lineWidth = 3.6;
      if (track) /** @type {G & { letterSpacing: string }} */ (p).letterSpacing = track + 'px';
      for (const ink of [false, true]) {
        let y = -h / 2 + 3;
        rows.forEach((r, i) => {
          let x = -w / 2 + 4 + (w - 8 - widths[i]) * align;
          for (const n of r) {
            p.font = font(n); p.fillStyle = n[1];
            if (ink) p.fillText(n[0], x, y + heights[i] / 2);
            else p.strokeText(n[0], x, y + heights[i] / 2);
            x += p.measureText(n[0]).width + (track && !('letterSpacing' in p) ? track * n[0].length : 0);
          }
          y += heights[i];
        });
      }
    });
  }
  /** Keep a symbol a symbol, never an emoji. @param {string} s @returns {string} */
  function glyph(s) {
    return s + '\uFE0E';
  }
  /** A soft round light. @param {G} c @param {string} hex @param {number} x @param {number} y @param {number} r @param {number} a @returns {void} */
  function glow(c, hex, x, y, r, a) {
    const t = stamp('glow' + hex, 64, 64, p => {
      const q = p.createRadialGradient(0, 0, 0, 0, 0, 32),
        [r0, g0, b0] = rgb(hex);
      for (let i = 0; i <= 8; i++)
        q.addColorStop(
          i / 8,
          'rgba(' + r0 + ',' + g0 + ',' + b0 + ',' + ((exp((-3.4 * i) / 8) - exp(-3.4)) / (1 - exp(-3.4))).toFixed(3) + ')',
        );
      p.fillStyle = q; p.fillRect(-32, -32, 64, 64);
    });
    c.globalAlpha = min(1, a); c.drawImage(t.c, x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
  }
  /** @param {number} x @param {number} y @param {number} r @param {string} style @param {number} [w] @returns {void} */
  function ring(x, y, r, style, w = 1) {
    g.strokeStyle = style; g.lineWidth = w; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
  }

  // ------------------------------------------------------------ what is where
  /** @type {Hit[]} */ const hits = [];
  let nHits = 0;
  /** @param {MapHit['kind']} kind @param {number} id @param {number} x @param {number} y @param {number} r @returns {void} */
  function hit(kind, id, x, y, r) {
    if (x < -r || y < -r || x > W + r || y > H + r) return;
    const h = hits[nHits];
    if (h) {
      h.kind = kind;
      h.id = id;
      h.x = x;
      h.y = y;
      h.r = r;
    } else hits.push({ kind, id, x, y, r });
    nHits++;
  }
  /** @param {MapHit['kind']} kind @param {number} id @returns {Hit | null} */
  function found(kind, id) {
    for (let i = 0; i < nHits; i++) if (hits[i].kind === kind && hits[i].id === id) return hits[i];
    return null;
  }

  /** Label boxes already claimed this frame: x0, y0, x1, y1, ... @type {number[]} */
  let claimed = [];
  /** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} [from] @returns {boolean} */
  function clash(x0, y0, x1, y1, from = 0) {
    for (let i = from; i < claimed.length; i += 4)
      if (x0 < claimed[i + 2] && x1 > claimed[i] && y0 < claimed[i + 3] && y1 > claimed[i + 1]) return true;
    return false;
  }
  /** @param {number} x @param {number} y @param {number} rx @param {number} [ry] @returns {void} */
  function claim(x, y, rx, ry = rx) {
    claimed.push(x - rx, y - ry, x + rx, y + ry);
  }
  /** Last side each label settled on, so moving things do not make names flicker. @type {Map<string, number>} */
  const sides = new Map();
  const spot = { x: 0, y: 0 };
  /** Find room for a label around a point: below, right, left, above. Writes `spot`.
   *  @param {string} id @param {Run[][]} rows @param {number} x @param {number} y @param {number} r @param {boolean} [must] @param {number} [wide] its reach to the sides, if greater @param {boolean} [glass] keep it on screen @returns {Tag | null} */
  function settle(id, rows, x, y, r, must, wide = r, glass) {
    const t = tag(rows),
      w = t.w / 2 - 2,
      h = t.h / 2 - 2,
      was = sides.get(id) ?? 0;
    for (let i = 0; i < 4; i++) {
      const side = (was + i) % 4,
        cx = side === 1 ? x + wide + 4 + w : side === 2 ? x - wide - 4 - w : x,
        cy = side === 0 ? y + r + 2 + h : side === 3 ? y - r - 2 - h : y;
      if (clash(cx - w, cy - h, cx + w, cy + h) || (glass && (cx < w || cx > W - w || cy < h || cy > H - h))) continue;
      claim(cx, cy, w, h);
      sides.set(id, side);
      spot.x = cx;
      spot.y = cy;
      return rows.length > 1 && (side === 1 || side === 2) ? tag(rows, side === 1 ? 0 : 1) : t;
    }
    if (!must) return null;
    spot.x = glass ? U.clamp(x, w, W - w) : x;
    spot.y = y - r - 2 - h;
    claim(spot.x, spot.y, w, h);
    return t;
  }

  // ------------------------------------------------------- tables, once a tick
  const ix = {
    t: -1,
    next: -1,
    act: -1,
    lanes: -1,
    sig: 0,
    seen: 0,
    busy: 1,
    threads: /** @type {Thread[]} */ ([]),
    job: new Uint8Array(0),
    events: /** @type {Map<number, ActiveEvent[]>} */ (new Map()),
    craftAt: /** @type {Map<number, Craft[]>} */ (new Map()),
  };
  /** Everything the static map depends on, boiled down to one number.
   *  @param {State} s @returns {void} */
  function index(s) {
    let act = 0;
    for (const j of s.jobs) if (j.state === 'active') act++;
    if (ix.t === s.t && ix.next === s.nextId && ix.act === act && ix.lanes === s.lanes.length) return;
    ix.t = s.t;
    ix.next = s.nextId;
    ix.act = act;
    let h = 7,
      k = s.lanes.length;
    const mix = /** @param {number} v */ v => {
      h = Math.imul(h ^ v, 16777619);
    };
    for (const y of s.systems) {
      k = Math.imul(k ^ y.known, 16777619);
      mix(y.known + (y.fray >> 2) * 8 + y.owner.length * 512 + y.star.length * 8192);
      for (const b of y.bodies) if (b.port) mix(b.id * 2 + (b.port.silent ? 1 : 0) + (b.port.seen ? b.port.seen.t : 0));
    }
    let flow = 0,
      used = 1;
    for (const l of s.lanes)
      if (l.flow > 0) {
        flow += l.flow;
        used++;
      }
    ix.busy = max(6, flow / used);
    for (const l of s.lanes) mix(heat(l));
    if (ix.job.length !== s.systems.length) ix.job = new Uint8Array(s.systems.length);
    else ix.job.fill(0);
    for (const j of s.jobs) {
      if (j.state !== 'active' && j.state !== 'offer') continue;
      const at = j.kind === 'survey' || j.kind === 'bounty' || j.kind === 'purge' ? j.target : j.target >> 4,
        v = j.state === 'active' ? 2 : 1;
      if (v > ix.job[at]) ix.job[at] = v;
    }
    for (let i = 0; i < ix.job.length; i++) if (ix.job[i]) mix(i * 4 + ix.job[i]);
    ix.events.clear();
    for (const e of s.events) {
      mix(e.id);
      const l = ix.events.get(e.sys);
      if (l) l.push(e);
      else ix.events.set(e.sys, [e]);
    }
    ix.sig = h;
    ix.lanes = s.lanes.length;
    if (k !== ix.seen) {
      ix.seen = k;
      ix.threads = [];
      for (const l of s.lanes) {
        const a = s.systems[l.a],
          b = s.systems[l.b];
        if (!a.known || !b.known) continue;
        bow(a, b);
        ix.threads.push({ l, a, b, qx: QX, qy: QY, dim: a.known < 2 && b.known < 2 });
      }
    }
  }

  /** How busy a lane is, 0 to 3, beside the others in use. @param {Lane} l @returns {number} */
  function heat(l) {
    return l.flow < 1 ? 0 : min(3, 1 + floor((l.flow / ix.busy) * 1.3));
  }

  // ------------------------------------------------------------------- threads
  let QX = 0,
    QY = 0,
    PX = 0,
    PY = 0,
    PA = 0;
  /** The control point of a lane. No thread hangs perfectly straight. @param {Sys} a @param {Sys} b @returns {void} */
  function bow(a, b) {
    if (a.id > b.id) {
      const t = a;
      a = b;
      b = t;
    }
    const k = (h01(a.id, b.id) - 0.5) * 0.24;
    QX = (a.x + b.x) / 2 - (b.y - a.y) * k;
    QY = (a.y + b.y) / 2 + (b.x - a.x) * k;
  }
  /** A point along a lane, in map units. Writes PX, PY, PA. @param {Sys} a @param {Sys} b @param {number} p @returns {void} */
  function along(a, b, p) {
    bow(a, b);
    const q = 1 - p,
      dx = q * (QX - a.x) + p * (b.x - QX),
      dy = q * (QY - a.y) + p * (b.y - QY);
    PX = q * q * a.x + 2 * p * q * QX + p * p * b.x;
    PY = q * q * a.y + 2 * p * q * QY + p * p * b.y;
    PA = atan2(dy, dx);
  }
  /** @type {{ key: string, path: number[] | null }[]} */ const routes = [];
  /** A known way between two systems, remembered for the tick. @param {State} s @param {number} a @param {number} b @returns {number[] | null} */
  function way(s, a, b) {
    const key = a + '>' + b + '@' + s.t + '.' + s.lanes.length,
      old = routes.find(r => r.key === key);
    if (old) return old.path;
    const path = U.route(s.systems, a, b, y => y.known >= 1);
    routes.unshift({ key, path });
    routes.length = min(routes.length, 16);
    return path;
  }
  /** Where a ship will next be free to turn. @param {Ship} x @returns {number} */
  function nextSys(x) {
    return x.leg?.kind === 'lane' ? x.leg.to : x.sys;
  }

  // =================================================================== galaxy
  let OX = 0,
    OY = 0;
  /** @typedef {{ id: string, t: Tag, x: number, y: number, dx: number, dy: number, a: number }} Label tied to a point on the plate, and how far from it */
  /** The still part of the map as last drawn: at zoom `k`, `pad` pixels past the screen each way, `res` dots to a pixel.
   *  @typedef {{ c: HTMLCanvasElement | null, key: string, sig: number, k: number, ox: number, oy: number, pad: number, res: number, labels: Label[], boxes: number[], sys: Sys[] }} Plate */
  const blank = () =>
    /** @type {Plate} */ ({ c: null, key: '', sig: 0, k: 1, ox: 0, oy: 0, pad: 0, res: 1, labels: [], boxes: [], sys: [] });
  /** While the zoom moves the plate is stretched, not redrawn; its replacement dissolves in over the old one, `ghost`. */
  let plate = blank(),
    ghost = blank();
  const REST = 150,
    SWAP = 160,
    lens = { k: 0, moved: -1e9, out: false, swap: -1e9 };
  const cloth = { c: /** @type {HTMLCanvasElement | null} */ (null), key: 0, x: 0, y: 0, size: 1 },
    plot = { c: /** @type {HTMLCanvasElement | null} */ (null), key: '' };

  /** Radius of a star on the galaxy map. @param {Sys} y @returns {number} */
  function starR(y) {
    return y.known < 2
      ? 2.6
      : max(1.8, (1.2 + 0.42 * min(cam.k, 14)) * Math.pow(D.STARS[y.star].size, 0.58) * (y.wonder ? 1.15 : 1));
  }
  /** @param {G} c @param {StarId} id @param {number} x @param {number} y @param {number} r @returns {void} */
  function sun(c, id, x, y, r) {
    if (r * dpr < 7 && id !== 'HOLE' && id !== 'PROTO') {
      Art.star(c, id, x, y, r, 0, true);
      return;
    }
    // Larger stars come from a drawn-once stamp. Art sharpens the biggest over its first few frames, so those are watched for a while.
    const q = Math.pow(1.3, round(Math.log(r) / Math.log(1.3))),
      key = 'sun' + id + q.toFixed(1),
      raw = q * dpr >= 20 && !stamps.has(key),
      t = stamp(key, q * 13, q * 13, p => Art.star(p, id, 0, 0, q, 0, true));
    if (raw) young.push({ t, id, q, n: 0 });
    const w = (t.w * r) / q;
    c.drawImage(t.c, x - w / 2, y - w / 2, w, w);
  }
  /** @type {Array<{ t: Tag, id: StarId, q: number, n: number }>} */ const young = [];
  /** Repaint new star stamps until they are as sharp as they get, then have the map use them. @returns {void} */
  function ripen() {
    if (!young.length) return;
    for (const o of young) {
      const p = pen(o.t.c);
      p.clearRect(-o.t.w, -o.t.h, o.t.w * 2, o.t.h * 2);
      Art.star(p, o.id, 0, 0, o.q, 0, true);
      o.n++;
    }
    if (young.every(o => o.n > 30)) {
      young.length = 0;
      plate.sig = NaN;
    }
  }
  /** The nebula wash for every sector anyone has seen, in map space. @param {State} s @returns {HTMLCanvasElement} */
  function wash(s) {
    if (cloth.c && cloth.key === ix.seen) return cloth.c;
    const N = 1024,
      c = cloth.c || (cloth.c = sheet(N, N)),
      p = pen(c),
      puffs = /** @type {Array<{ z: Sector, x: number, y: number, r: number, a: number }>} */ ([]);
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    for (const z of s.sectors) {
      let n = 0,
        seen = 0,
        x = 0,
        y = 0,
        r = 12;
      for (const i of z.systems) {
        const o = s.systems[i];
        if (!o.known) continue;
        n++;
        x += o.x;
        y += o.y;
        if (o.known > 1) seen++;
      }
      if (!n) continue;
      x /= n;
      y /= n;
      for (const i of z.systems) if (s.systems[i].known) r = max(r, hypot(s.systems[i].x - x, s.systems[i].y - y));
      r += 26;
      puffs.push({ z, x, y, r, a: min(1, 0.34 + (0.6 * seen) / z.systems.length) });
      x0 = min(x0, x - r);
      y0 = min(y0, y - r);
      x1 = max(x1, x + r);
      y1 = max(y1, y + r);
    }
    // The cloth is cut to the clouds, not the galaxy: each fades to nothing by its own rim, so no edge ever shows.
    cloth.key = ix.seen;
    cloth.size = max(1, x1 - x0, y1 - y0) * 1.01;
    cloth.x = (x0 + x1 - cloth.size) / 2;
    cloth.y = (y0 + y1 - cloth.size) / 2;
    const k = N / cloth.size;
    p.clearRect(0, 0, N, N); p.globalCompositeOperation = 'lighter';
    for (const o of puffs) {
      p.globalAlpha = o.a;
      p.drawImage(
        Art.nebula(o.z.id * 7919 + s.systems[o.z.systems[0]].seed, o.z.hue, 256),
        (o.x - cloth.x - o.r) * k,
        (o.y - cloth.y - o.r) * k,
        o.r * 2 * k,
        o.r * 2 * k,
      );
    }
    p.globalAlpha = 1; p.globalCompositeOperation = 'source-over';
    return c;
  }
  /** What the player last paid attention to about one good, cheapest first. @param {Sys} y @param {GoodId} good @param {number} t @returns {Array<{ v: number, k: number, old: number }>} */
  function pricesAt(y, good, t) {
    const out = [];
    for (const b of y.bodies) {
      const v = b.port?.seen?.price[good];
      if (v && b.port?.seen) out.push({ v, k: v / D.GOODS[good].base, old: smooth(200, 2400, t - b.port.seen.t) });
    }
    return out.sort((a, b) => a.v - b.v);
  }
  /** Cheap is cool, dear is warm, ordinary is grey. @param {number} k price over base @returns {string} */
  function dear(k) {
    const t = U.clamp((k - 1) / (k < 1 ? 0.6 : 0.9), -1, 1),
      to = t < 0 ? [92, 205, 214] : [255, 160, 84],
      m = [172, 170, 164],
      f = Math.pow(abs(t), 0.7);
    return (
      '#' + m
        .map((v, i) =>
          round(U.lerp(v, to[i], f))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  }
  /** A layer as soft colour over the map: faction ground is divided cleanly,
   *  everything else blends. @param {State} s @param {View} v @returns {HTMLCanvasElement} */
  function field(s, v) {
    const key =
      v.layer +
      (v.layer === 'owner'
        ? ix.seen + s.systems.reduce((h, y) => Math.imul(h ^ D.FACTION_IDS.indexOf(y.owner), 16777619), 7)
        : ix.sig + '' + v.good);
    if (plot.c && plot.key === key) return plot.c;
    plot.key = key;
    const N = 420,
      k = N / box.size,
      reach = D.TUNE.spacing * 0.95,
      R = ceil(reach * k),
      c = plot.c || (plot.c = sheet(N, N)),
      p = pen(c),
      im = p.createImageData(N, N),
      own = v.layer === 'owner';
    const near = new Float32Array(N * N).fill(1e9),
      next = new Float32Array(N * N).fill(1e9),
      who = new Int8Array(N * N),
      rival = new Int8Array(N * N),
      sum = new Float32Array(own ? 0 : N * N * 5);
    for (const y of s.systems) {
      if (!y.known) continue;
      let col = [0, 0, 0],
        a = 0;
      if (v.layer === 'danger') {
        const d = World.danger(s, y.id);
        col = [228, 92, 112];
        a = smooth(0.06, 0.8, d) * 0.5;
      } else if (v.layer === 'fray') {
        col = [156, 122, 236];
        a = y.fray > 0 ? 0.12 + (y.fray / 100) * 0.34 : 0;
      } else if (v.layer === 'price') {
        const q = v.good ? pricesAt(y, v.good, s.t) : [];
        if (!q.length) continue;
        const e = q.reduce((m, o) => (abs(o.k - 1) > abs(m.k - 1) ? o : m));
        col = rgb(dear(e.k));
        a = 0.14 + min(1, abs(e.k - 1) * 1.3) * 0.34 * (1 - e.old * 0.6);
      }
      const x0 = (y.x - box.x) * k,
        y0 = (y.y - box.y) * k,
        id = D.FACTION_IDS.indexOf(y.owner);
      for (let j = max(0, floor(y0 - R)); j <= min(N - 1, y0 + R); j++)
        for (let i = max(0, floor(x0 - R)); i <= min(N - 1, x0 + R); i++) {
          const d = hypot(i - x0, j - y0) / R,
            o = j * N + i;
          if (d >= 1) continue;
          if (own) {
            if (d < near[o]) {
              if (who[o] !== id) {
                next[o] = near[o];
                rival[o] = who[o];
              }
              near[o] = d;
              who[o] = id;
            } else if (who[o] !== id && d < next[o]) {
              next[o] = d;
              rival[o] = id;
            }
            continue;
          }
          const w = (1 - d * d) ** 2;
          sum[o * 5] += col[0] * w;
          sum[o * 5 + 1] += col[1] * w;
          sum[o * 5 + 2] += col[2] * w;
          sum[o * 5 + 3] += w;
          sum[o * 5 + 4] = max(sum[o * 5 + 4], a * w);
        }
    }
    const hues = D.FACTION_IDS.map(f => rgb(hslHex(D.FACTIONS[f].hue, 58, 58)));
    for (let o = 0; o < N * N; o++) {
      if (own) {
        // Nobody's ground stays dark. Within a pixel or so of a border, both sides show: that keeps it smooth.
        const gap = next[o] - near[o],
          mine = min(1, 0.5 + gap * R * 0.28),
          a = who[o] > 0 ? mine : 0,
          b = rival[o] > 0 && next[o] < 1 ? 1 - mine : 0;
        if (a + b <= 0) continue;
        for (let i = 0; i < 3; i++) im.data[o * 4 + i] = (hues[who[o]][i] * a + hues[rival[o]][i] * b) / (a + b);
        im.data[o * 4 + 3] = 255 * (a + b) * (0.16 + 0.26 * (1 - smooth(0, 0.18, gap))) * smooth(1, 0.7, near[o]);
      } else if (sum[o * 5 + 3] > 0) {
        for (let i = 0; i < 3; i++) im.data[o * 4 + i] = sum[o * 5 + i] / sum[o * 5 + 3];
        im.data[o * 4 + 3] = 255 * sum[o * 5 + 4];
      }
    }
    p.putImageData(im, 0, 0);
    return c;
  }
  /** @param {number} h @param {number} s @param {number} l @returns {string} */
  function hslHex(h, s, l) {
    const a = (s / 100) * min(l / 100, 1 - l / 100),
      f = /** @param {number} n */ n => {
        const k = (n + h / 30) % 12;
        return round(255 * (l / 100 - a * max(-1, min(k - 3, 9 - k, 1))))
          .toString(16)
          .padStart(2, '0');
      };
    return '#' + f(0) + f(8) + f(4);
  }
  /** Whether the player would know people live there. @param {Sys} y @returns {boolean} */
  function settled(y) {
    return y.bodies.some(b => b.port && (y.known >= 2 || b.port.seen));
  }
  /** @param {number} n @returns {string} */
  function money(n) {
    return n >= 100 ? String(round(n)) : n.toFixed(n < 10 ? 1 : 0);
  }

  /** The still part of the galaxy map, on its own canvas: washes, threads, stars,
   *  marks, and where every name goes. A wide one, for zooming out, covers more
   *  ground with the same number of dots. @param {State} s @param {View} v @param {boolean} wide @returns {void} */
  function bake(s, v, wide) {
    const k = cam.k,
      P = wide ? round(max(W, H) * 0.4) : PAD,
      res = wide ? (dpr * (W + PAD * 2)) / (W + P * 2) : dpr,
      w = ceil((W + P * 2) * res),
      h = ceil((H + P * 2) * res),
      c = plate.c || (plate.c = sheet(w, h)),
      p = pen(c);
    if (c.width !== w || c.height !== h) {
      c.width = w; c.height = h;
    }
    plate.k = k;
    plate.pad = P;
    plate.res = res;
    plate.sig = ix.sig;
    plate.ox = OX;
    plate.oy = OY;
    plate.sys.length = 0;
    plate.labels.length = 0;
    claimed = plate.boxes;
    claimed.length = 0;
    p.setTransform(res, 0, 0, res, P * res, P * res); p.clearRect(-P - 1, -P - 1, W + P * 2 + 2, H + P * 2 + 2);
    const bx = OX + box.x * k,
      by = OY + box.y * k,
      bs = box.size * k,
      cl = wash(s);
    p.imageSmoothingQuality = 'low'; p.globalAlpha = v.layer === 'none' ? 0.72 : 0.3;
    p.drawImage(cl, OX + cloth.x * k, OY + cloth.y * k, cloth.size * k, cloth.size * k); p.globalAlpha = 1;
    p.imageSmoothingQuality = 'high';
    if (v.layer !== 'none') p.drawImage(field(s, v), bx, by, bs, bs);

    // Lanes, sorted by how much traffic they carry.
    const paths = Array.from({ length: 6 }, () => new Path2D());
    for (const t of ix.threads) {
      const x0 = OX + t.a.x * k,
        y0 = OY + t.a.y * k,
        x1 = OX + t.b.x * k,
        y1 = OY + t.b.y * k;
      if (max(x0, x1) < -P || min(x0, x1) > W + P || max(y0, y1) < -P || min(y0, y1) > H + P) continue;
      const q = paths[t.l.woven ? 5 : t.dim ? 0 : 1 + heat(t.l)];
      q.moveTo(x0, y0); q.quadraticCurveTo(OX + t.qx * k, OY + t.qy * k, x1, y1);
    }
    p.lineCap = 'round';
    const thick = U.clamp(0.75 + k * 0.06, 0.9, 1.7);
    p.setLineDash([1.5, 5]); p.strokeStyle = fade('#a7b0c6', 0.34); p.lineWidth = 1; p.stroke(paths[0]); p.setLineDash([]);
    [0.24, 0.36, 0.5, 0.64].forEach((a, i) => {
      p.strokeStyle = fade(['#8d9ab8', '#9aa6c0', '#b9b7b4', '#dccfae'][i], a); p.lineWidth = thick + i * 0.18;
      p.stroke(paths[i + 1]);
      if (k > 4.2) {
        p.setLineDash([2.5, 4.5]); p.strokeStyle = fade(TEXT, a * 0.55); p.lineWidth = thick * 0.75; p.stroke(paths[i + 1]);
        p.setLineDash([]);
      } // the twist in the yarn
    });
    p.strokeStyle = fade(AMBER, 0.85); p.lineWidth = thick + 2.4; p.stroke(paths[5]); p.strokeStyle = '#120d06';
    p.lineWidth = thick + 0.5; p.stroke(paths[5]); p.setLineDash([3, 5]); p.strokeStyle = fade(AMBER, 0.6); p.lineWidth = 0.9;
    p.stroke(paths[5]); p.setLineDash([]);

    const far = smooth(5.8, 3.4, k),
      floorRank = k < 2.3 ? 70 : k < 3.7 ? 60 : k < 4.4 ? 20 : 0;
    /** @type {Array<{ y: Sys, x: number, sy: number, r: number, rank: number }>} */ const named = [];
    for (const y of s.systems) {
      const x = OX + y.x * k,
        sy = OY + y.y * k;
      if (!y.known || x < -P || sy < -P || x > W + P || sy > H + P) continue;
      plate.sys.push(y);
      const r = starR(y),
        full = y.known > 1,
        live = settled(y),
        finale = s.story.act >= 4 && y.id === s.story.lattice;
      if (y.fray > 0) {
        glow(p, '#7d5fd0', x, sy, 9 + r * 2 + y.fray * 0.1 * min(k, 8), 0.2 + y.fray / 230);
      }
      if (full) {
        sun(p, y.star, x, sy, r);
        if (y.star2) sun(p, y.star2, x + r * 1.75 + 1, sy - r * 1.1 - 0.6, max(1.1, r * 0.52));
        if (y.known === 3) {
          p.strokeStyle = fade(CYAN, 0.62); p.lineWidth = 0.9; p.beginPath(); p.arc(x, sy, r + 4.2, 0, TAU); p.stroke();
        }
      } else {
        p.fillStyle = INK; p.strokeStyle = fade('#b4bccd', 0.62); p.lineWidth = 1.1; p.beginPath(); p.arc(x, sy, r, 0, TAU);
        p.fill(); p.stroke();
      }
      if (y.wonder && full) wonderMark(p, x, sy, r + 5.5);
      if (live && k > 2.9) {
        // a lit window for every settlement
        const n = y.bodies.reduce((t, b) => t + (b.port ? 1 : 0), 0),
          q = r + (y.known === 3 ? 7 : 4.6);
        p.strokeStyle = fade(LAMP, 0.55); p.lineWidth = 1; p.beginPath(); p.arc(x, sy, q, PI * 0.5 - 0.62, PI * 0.5 + 0.62);
        p.stroke();
        for (let i = 0; i < n; i++) {
          const a = PI * 0.5 + (i - (n - 1) / 2) * 0.46,
            off = y.bodies.filter(b => b.port)[i].port?.silent;
          p.fillStyle = off ? '#5c5470' : LAMP; p.fillRect(x + cos(a) * q - 1.2, sy + sin(a) * q - 1.2, 2.4, 2.4);
        }
      }
      if (y.id === s.home) {
        glow(p, AMBER, x, sy, r * 3 + 14, 0.3);
        p.strokeStyle = fade(AMBER, 0.9); p.lineWidth = 1.3; p.beginPath(); p.arc(x, sy, r + 8.5, 0, TAU); p.stroke();
      }
      // Badges ride above the star.
      const evs = ix.events.get(y.id) || [],
        job = ix.job[y.id],
        row = /** @type {Run[]} */ ([]);
      if (job === 2 || (job && k > 3.6))
        row.push([glyph(job === 2 ? '\u2691' : '\u2690'), job === 2 ? AMBER : 'rgba(232,176,74,0.55)', job === 2 ? 15 : 12]);
      for (const e of evs) {
        const d = World.eventDef(e.def);
        if (d && k > 1.7) row.push([(row.length ? ' ' : '') + glyph(d.icon), TONES[d.tone], 15]);
      }
      if (v.layer === 'danger') {
        const n = ceil((World.danger(s, y.id) - 0.12) / 0.2);
        if (n > 0) row.push([(row.length ? ' ' : '') + '!'.repeat(min(3, n)), ROSE, 13, 700]);
      }
      if (row.length) {
        const t = tag([row]),
          ty = sy - r - (y.known === 3 || y.id === s.home ? 7 : 3) - t.h / 2 + 2;
        plate.labels.push({ id: 'j' + y.id, t, x, y: sy, dx: 0, dy: ty - sy, a: 1 });
        claim(x, ty, t.w / 2 - 3, t.h / 2 - 3);
      }
      claim(x, sy, r + 2);
      const big = live ? max(...y.bodies.map(b => (b.port ? b.port.pop + (b.port.kind === 'capital' ? 20 : 0) : 0))) : 0;
      const rank = finale
        ? 99
        : y.id === s.home
          ? 98
          : y.id === v.sys
            ? 97
            : job === 2
              ? 90
              : v.layer === 'price' && live
                ? 80 + big / 10
                : y.wonder && full
                  ? 78
                  : evs.length
                    ? 64
                    : v.layer === 'fray' && y.fray > 0
                      ? 62
                      : big >= 20
                        ? 66
                        : live
                          ? 40 + big
                          : full
                            ? 24
                            : 8;
      named.push({ y, x, sy, r: r + (live || y.known === 3 ? 5 : 2) + (y.id === s.home ? 3 : 0), rank });
    }

    // Names: the places that matter first, the rest where there is room.
    named.sort((a, b) => b.rank - a.rank);
    const mark = claimed.length;
    let sectors = far > 0.02 || v.layer === 'owner';
    for (const n of named) {
      if (sectors && n.rank < 90) {
        sectors = false;
        regions(s, v, far, mark);
      }
      if (n.rank < floorRank) break;
      const y = n.y,
        isHome = y.id === s.home,
        strong = n.rank > 60,
        size = k < 3 ? 12 : strong || k > 9 ? 13.5 : 12.5;
      /** @type {Run[][]} */ const rows = [
        [
          [
            (isHome ? glyph('\u2302') + ' ' : '') + y.name,
            isHome
              ? AMBER
              : y.known < 2
                ? v.layer === 'none'
                  ? '#8f94a3'
                  : '#b9bccb'
                : y.wonder
                  ? '#d9ccff'
                  : strong
                    ? TEXT
                    : '#cfc9ba',
            size,
            strong ? 600 : 500,
          ],
        ],
      ];
      if (v.layer === 'price' && v.good) {
        const q = pricesAt(y, v.good, s.t);
        if (q.length)
          rows.push(
            q
              .slice(0, 1)
              .concat(q.length > 1 ? q.slice(-1) : [])
              .map((o, i) => /** @type {Run} */ ([(i ? '  ' : '') + money(o.v), dear(o.k), 14, 700])),
          );
      } else if (v.layer === 'fray' && y.fray > 0) rows.push([[round(y.fray) + '%', VIOLET, 13, 700]]);
      else if (k > 6.4 && settled(y))
        rows.push(
          y.bodies
            .filter(b => b.port)
            .map(
              (b, i) =>
                /** @type {Run} */ ([
                  (i ? ' ' : '') + glyph(D.PORTS[/** @type {Port} */ (b.port).kind].icon),
                  b.port?.silent ? '#6d6484' : hslHex(D.FACTIONS[y.owner].hue, 48, 72),
                  13,
                ]),
            ),
        );
      const t =
        settle('y' + y.id, rows, n.x, n.sy, n.r) ||
        (rows.length > 1 ? settle('y' + y.id, v.layer === 'none' ? rows.slice(0, 1) : rows.slice(1), n.x, n.sy, n.r) : null);
      if (t)
        plate.labels.push({ id: 'y' + y.id, t, x: n.x, y: n.sy, dx: spot.x - n.x, dy: spot.y - n.sy, a: y.known < 2 ? 0.8 : 1 });
    }
  }
  /** Sector names, or in the owner layer the powers themselves. They may lie over stars, never over names.
   *  @param {State} s @param {View} v @param {number} far @param {number} mark where names begin in `claimed` @returns {void} */
  function regions(s, v, far, mark) {
    /** @type {Map<string, { x: number, y: number, n: number, hue: number }>} */ const at = new Map();
    for (const y of s.systems) {
      if (!y.known || (v.layer === 'owner' && y.owner === 'free')) continue;
      const z = s.sectors[y.sector],
        f = D.FACTIONS[y.owner],
        name = v.layer === 'owner' ? f.short : z.name,
        o = at.get(name) || { x: 0, y: 0, n: 0, hue: v.layer === 'owner' ? f.hue : z.hue };
      o.x += y.x;
      o.y += y.y;
      o.n++;
      at.set(name, o);
    }
    const size = round(U.clamp(11 + cam.k * 2.6, 15, 24)) * (W < 600 ? 0.75 : 1);
    for (const [name, o] of [...at].sort((a, b) => b[1].n - a[1].n)) {
      if (o.n < 2) continue;
      const x = OX + (o.x / o.n) * cam.k,
        y = OY + (o.y / o.n) * cam.k,
        storm = s.events.find(e => World.eventDef(e.def)?.target === 'sector' && s.sectors[e.sector].name === name);
      const t = tag(
        [
          [
            [
              name.toUpperCase() + (storm ? '  ' + glyph(World.eventDef(storm.def).icon) : ''),
              hslHex(o.hue, v.layer === 'owner' ? 60 : 34, 74),
              max(12, size),
              400,
            ],
          ],
        ],
        0.5,
        size * 0.2,
      );
      for (const dy of [0, -26, 26, -52, 52]) {
        if (clash(x - t.w / 2, y + dy - t.h / 2, x + t.w / 2, y + dy + t.h / 2, mark)) continue;
        claim(x, y + dy, t.w / 2 - 4, t.h / 2 - 6);
        plate.labels.push({ id: 'z' + name, t, x, y, dx: 0, dy, a: v.layer === 'owner' ? 0.95 : 0.52 * far * (loud ? 1.5 : 1) });
        break;
      }
    }
  }
  /** Eight fine rays and a turned square: made, not born. @param {G} p @param {number} x @param {number} y @param {number} r @returns {void} */
  function wonderMark(p, x, y, r) {
    p.strokeStyle = fade('#d9ccff', 0.85); p.lineWidth = 1; p.beginPath();
    for (const o of [0, PI / 4])
      for (let i = 0; i <= 4; i++) {
        const a = o + (i * PI) / 2,
          q = r * 1.12;
        if (i) p.lineTo(x + cos(a) * q, y + sin(a) * q);
        else p.moveTo(x + cos(a) * q, y + sin(a) * q);
      }
    for (let i = 0; i < 4; i++) {
      const a = (i * PI) / 2;
      p.moveTo(x + cos(a) * r * 1.35, y + sin(a) * r * 1.35); p.lineTo(x + cos(a) * r * 2, y + sin(a) * r * 2);
    }
    p.stroke();
  }

  /** Shapes for traffic too small to draw properly. @type {Record<CraftKind, Path2D> | null} */ let marks = null;
  const HUES = {
    hauler: '#9fb0c4',
    captain: '#f2d9a0',
    patrol: '#8fb8ff',
    pirate: ROSE,
    pilgrim: '#cdb8f2',
    colonist: '#9fe0a8',
    whale: '#9adcea',
    frayling: VIOLET,
  };
  /** @returns {Record<CraftKind, Path2D>} */
  function shapes() {
    const p = /** @param {string} d */ d => new Path2D(d);
    return (
      marks ||
      (marks = {
        hauler: p('M4 0L2 1.6L-4 1.6L-4 -1.6L2 -1.6Z'),
        captain: p('M4.5 0L0 2.4L-3.5 0L0 -2.4Z'),
        patrol: p('M4.5 0L-3.5 3.4L-1.6 0L-3.5 -3.4Z'),
        pirate: p('M5.5 0L-1 1.8L-4 5L-3 0L-4 -5L-1 -1.8Z'),
        pilgrim: p('M3 0A3 3 0 1 1 -3 0A3 3 0 1 1 3 0M1.5 0A1.5 1.5 0 1 0 -1.5 0A1.5 1.5 0 1 0 1.5 0'),
        colonist: p('M4 0L0 3L-4 3L-4 -3L0 -3Z'),
        whale: p('M8 0C6 4 -1 4.6 -6 1L-10 4L-9 0L-10 -4L-6 -1C-1 -4.6 6 -4 8 0Z'),
        frayling: p('M5 0L1 1L3 4L-1 1.4L-5 3.4L-2 0L-5 -3.4L-1 -1.4L3 -4L1 -1Z'),
      })
    );
  }
  /** Other people's ships on the galaxy map. @param {State} s @returns {void} */
  function traffic(s) {
    const k = cam.k,
      near = k > 6.6,
      all = shapes();
    for (const c of s.crafts) {
      const y = s.systems[c.sys];
      let x,
        sy,
        a,
        moving = false;
      if (c.leg) {
        const to = s.systems[c.leg.to];
        if (!y.known || !to.known || (c.kind === 'pirate' && y.known < 2 && to.known < 2)) continue;
        along(y, to, min(1, (c.leg.t + frac) / c.leg.dur));
        x = OX + PX * k;
        sy = OY + PY * k;
        a = PA;
        moving = true;
      } else {
        if (!y.known || (c.kind === 'pirate' && y.known < 2) || (k < 3.2 && c.kind !== 'pirate' && c.kind !== 'whale')) continue;
        const o = c.id * 2.4 + (T / 9000) * (c.id & 1 ? 1 : -1),
          r = starR(y) + 8 + (c.id % 3) * 3.5;
        x = OX + y.x * k + cos(o) * r;
        sy = OY + y.y * k + sin(o) * r * 0.8;
        a = o + (c.id & 1 ? PI / 2 : -PI / 2);
      }
      if (x < -20 || sy < -20 || x > W + 20 || sy > H + 20) continue;
      const loudKind = c.kind === 'pirate' || c.kind === 'whale' || c.kind === 'frayling',
        dim = (y.known < 2 ? 0.45 : loudKind ? 0.95 : moving ? 0.72 : 0.5) * (loud ? 1.3 : 1);
      g.save(); g.translate(x, sy); g.rotate(a);
      if (near) {
        const size = c.kind === 'whale' ? 34 : 15,
          t = stamp('craft' + c.kind + (c.hue >> 5) + size, size * 1.7, size * 1.7, p =>
            Art.craft(p, c.kind, 0, 0, size, 0, c.hue, 0),
          );
        if (cos(a) < 0) g.scale(1, -1);
        g.globalAlpha = min(1, dim * 1.15); g.drawImage(t.c, -t.w / 2, -t.h / 2, t.w, t.h);
      } else {
        const z = U.clamp(0.55 + k * 0.07, 0.65, 1);
        g.scale(z, z); g.globalAlpha = min(1, dim); g.fillStyle = HUES[c.kind]; g.fill(all[c.kind], 'evenodd');
      }
      g.restore();
      if (k > 2.6) hit('craft', c.id, x, sy, near ? 8 : 5);
    }
    g.globalAlpha = 1;
  }

  /** Threads coming loose: off each star the Fray holds, and out along its lanes. @returns {void} */
  function unravelling() {
    const k = cam.k,
      reach = U.clamp(k / 6, 0.45, 1.5);
    g.beginPath();
    for (const y of plate.sys) {
      if (y.fray < 4) continue;
      const f = y.fray / 100,
        x = OX + y.x * k,
        sy = OY + y.y * k,
        r = starR(y) + 1,
        n = 3 + floor(f * 9);
      if (x < -60 || sy < -60 || x > W + 60 || sy > H + 60) continue;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + h01(y.id, i) * 1.1 + sin(T / 4200 + i) * 0.12,
          len = (7 + f * 24 * (0.4 + h01(i, y.id))) * reach,
          turn = i & 1 ? 1 : -1,
          sway = sin(T / 1500 + i * 2.1 + y.id) * 0.3;
        const x0 = x + cos(a) * r,
          y0 = sy + sin(a) * r,
          a1 = a + turn * (0.5 + sway * 0.4),
          a2 = a + turn * 1.15 + sway;
        g.moveTo(x0, y0);
        g.bezierCurveTo(
          x0 + cos(a) * len * 0.4,
          y0 + sin(a) * len * 0.4,
          x + cos(a1) * (r + len * 0.8),
          sy + sin(a1) * (r + len * 0.8),
          x + cos(a2) * (r + len * 0.72),
          sy + sin(a2) * (r + len * 0.72),
        );
      }
    }
    for (const t of ix.threads)
      for (const [a, b] of [
        [t.a, t.b],
        [t.b, t.a],
      ]) {
        if (a.fray < 15) continue;
        const x = OX + a.x * k,
          sy = OY + a.y * k,
          bx = OX + b.x * k,
          by = OY + b.y * k;
        if (max(x, bx) < 0 || max(sy, by) < 0 || min(x, bx) > W || min(sy, by) > H) continue;
        const f = min(b.fray > 8 ? 0.5 : 0.95, a.fray / 105);
        for (let j = 0; j < 2; j++)
          for (let i = 1; i <= 9; i++) {
            const p = (i / 9) * f;
            along(a, b, p);
            const w = sin(p * 21 + (j ? 2.4 : 0) - T / 900) * (0.8 + i * 0.36 * reach),
              qx = OX + PX * k - sin(PA) * w,
              qy = OY + PY * k + cos(PA) * w;
            if (i === 1) g.moveTo(qx, qy);
            else g.lineTo(qx, qy);
          }
      }
    g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = fade('#4a3a78', 0.55); g.lineWidth = 2.6; g.stroke();
    g.strokeStyle = fade(VIOLET, 0.8); g.lineWidth = 0.95; g.stroke();
  }
  /** Where it is going next. @param {State} s @returns {void} */
  function omen(s) {
    const n = s.fray.next;
    if (!n || !n.told) return;
    const a = s.systems[n.from],
      b = s.systems[n.to],
      k = cam.k,
      reach = b.known ? 1 : 0.5;
    if (!a.known) return;
    g.strokeStyle = '#d3bfff'; g.lineWidth = 1.8; g.lineJoin = 'miter';
    for (let i = 0; i < 4; i++) {
      const p = 0.12 + ((T / 2800 + i / 4) % 1) * 0.72 * reach,
        z = U.clamp(k * 0.75, 3.5, 6.5);
      along(a, b, p);
      const x = OX + PX * k,
        y = OY + PY * k;
      g.globalAlpha = sin(U.clamp((p - 0.12) / (0.72 * reach), 0, 1) * PI); g.beginPath();
      g.moveTo(x + cos(PA + 2.5) * z, y + sin(PA + 2.5) * z); g.lineTo(x + cos(PA) * z * 0.6, y + sin(PA) * z * 0.6);
      g.lineTo(x + cos(PA - 2.5) * z, y + sin(PA - 2.5) * z); g.stroke();
    }
    g.globalAlpha = 1;
    if (!b.known) return;
    const x = OX + b.x * k,
      y = OY + b.y * k,
      r = starR(b) + 8 + sin(T / 700) * 1.5;
    g.setLineDash([3, 4]); g.lineDashOffset = T / 90;
    ring(x, y, r, fade('#c9b2ff', 0.9), 1.3);
    g.setLineDash([]);
    if (k > 3) {
      const t = tag([[[max(1, ceil((n.at - s.t) / D.TICKS_PER_DAY)) + 'd', '#d3bfff', 12, 700]]]);
      put(g, t, x + r + t.w / 2 - 2, y - r + 1);
    }
  }

  /** Draw a route as a dashed thread, starting part-way along its first lane.
   *  @param {State} s @param {readonly number[]} path @param {number} from fraction of the first lane already flown @param {string} style @param {number} w @param {number[]} dash @param {number} pace @returns {void} */
  function trace(s, path, from, style, w, dash, pace) {
    if (path.length < 2) return;
    const k = cam.k;
    g.beginPath();
    for (let i = 1; i < path.length; i++) {
      // each lane from the edge of one star to the edge of the next
      const a = s.systems[path[i - 1]],
        b = s.systems[path[i]],
        len = U.dist(a, b) * k,
        u = max(i === 1 ? from : 0, (starR(a) + 3) / len),
        e = 1 - (starR(b) + 3) / len;
      if (e <= u) continue;
      along(a, b, e);
      const ex = PX,
        ey = PY;
      along(a, b, u);
      g.moveTo(OX + PX * k, OY + PY * k);
      g.quadraticCurveTo(
        OX + U.lerp(U.lerp(a.x, QX, u), U.lerp(QX, b.x, u), e) * k,
        OY + U.lerp(U.lerp(a.y, QY, u), U.lerp(QY, b.y, u), e) * k,
        OX + ex * k,
        OY + ey * k,
      );
    }
    g.lineCap = 'round'; g.strokeStyle = 'rgba(5,6,10,0.75)'; g.lineWidth = w + 2.6; g.stroke(); g.setLineDash(dash);
    g.lineDashOffset = -T / pace; g.strokeStyle = style; g.lineWidth = w; g.stroke(); g.setLineDash([]);
  }
  /** The selected ship's plans, and the one being considered. @param {State} s @param {View} v @returns {void} */
  function plans(s, v) {
    const x = Fleet.byId(s, v.ship);
    if (v.weave >= 0) {
      const a = s.systems[v.weave],
        k = cam.k,
        over = v.hover && v.hover.kind !== 'craft' ? s.systems[v.hover.kind === 'body' ? v.hover.id >> 4 : v.hover.id] : null;
      g.setLineDash([2, 6]);
      ring(OX + a.x * k, OY + a.y * k, D.TUNE.spacing * 5 * k, fade(AMBER, 0.35));
      g.setLineDash([]);
      for (const y of plate.sys)
        if (y.known > 1 && y !== a && !a.links.includes(y.id) && U.dist(a, y) < D.TUNE.spacing * 5)
          ring(OX + y.x * k, OY + y.y * k, starR(y) + 6, fade(AMBER, 0.5));
      if (over && v.hover?.kind !== 'ship' && over !== a)
        trace(s, [a.id, over.id], 0, Fleet.weaveCost(s, a.id, over.id).ok ? AMBER : ROSE, 2, [8, 5], 50);
    }
    if (!x) return;
    const start = nextSys(x),
      goal = x.dest >> 4,
      lane = x.leg?.kind === 'lane' ? x.leg : null,
      done = lane ? min(1, (lane.t + frac) / lane.dur) : 0;
    if (x.order?.kind === 'loop') {
      const stops = x.order.stops;
      for (let i = 0; i < stops.length; i++) {
        const p = way(s, stops[i].body >> 4, stops[(i + 1) % stops.length].body >> 4);
        if (p) trace(s, p, 0, fade(AMBER, 0.3), 1, [2, 5], 1e9);
      }
    }
    if (lane || goal !== start) {
      const rest = goal === start ? [start] : way(s, start, goal);
      if (rest) trace(s, lane ? [lane.from, ...rest] : rest, done, AMBER, 1.7, [7, 6], 38);
      const e = s.systems[goal];
      if (e.known) ring(OX + e.x * cam.k, OY + e.y * cam.k, starR(e) + 7, fade(AMBER, 0.9), 1.4);
    }
    const h = v.hover,
      over = h && v.weave < 0 && (h.kind === 'sys' || h.kind === 'body') ? (h.kind === 'body' ? h.id >> 4 : h.id) : -1;
    if (over >= 0 && over !== goal && s.systems[over]?.known) {
      const p = way(s, start, over);
      if (p) trace(s, lane ? [lane.from, ...p] : p, done, fade('#fff0cf', 0.92), 1.3, [1.5, 5], 60);
    }
  }

  /** Displayed positions trail true ones a little, so nothing ever jumps. @type {Map<number, Pt & { a: number }>} */ const wake =
    new Map();
  /** @param {number} id @param {number} x @param {number} y @param {number} a @param {number} jump beyond this, just be there @returns {Pt & { a: number }} */
  function trail(id, x, y, a, jump) {
    let w = wake.get(id);
    if (!w) wake.set(id, (w = { x, y, a }));
    const f = still || hypot(x - w.x, y - w.y) > jump ? 1 : 1 - Math.pow(1 - glide, 0.9);
    w.x += (x - w.x) * f;
    w.y += (y - w.y) * f;
    w.a += atan2(sin(a - w.a), cos(a - w.a)) * f;
    return w;
  }
  /** Names waiting for a place once everything else is drawn. @type {Array<{ x: Ship, px: number, py: number, r: number }>} */ const called =
    [];
  /** @param {Ship} x @param {number} px @param {number} py @param {number} a @param {number} size @param {View} v @param {number} thrust @returns {void} */
  function vessel(x, px, py, a, size, v, thrust) {
    if (px < -size || py < -size || px > W + size || py > H + size) return;
    const me = x.id === v.ship;
    glow(g, INK, px, py, size * 0.85, 0.85);
    if (me) {
      g.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        g.strokeStyle = AMBER; g.lineWidth = 1.4; g.beginPath();
        g.arc(px, py, size * 0.66, T / 2600 + (i * TAU) / 3, T / 2600 + (i * TAU) / 3 + 1.35); g.stroke();
      }
    } else if (v.hover?.kind === 'ship' && v.hover.id === x.id) ring(px, py, size * 0.64, fade(TEXT, 0.7));
    Art.ship(g, x.hull, px, py, size, a, x.hue, T, thrust);
    hit('ship', x.id, px, py, max(9, size * 0.5));
    called.push({ x, px, py, r: size * (me ? 0.66 : 0.4) });
  }
  /** @param {State} s @param {View} v @returns {number} where forced labels begin in `claimed` */
  function shipNames(s, v) {
    called.sort((a, b) => (b.x.id === v.ship ? 1 : 0) - (a.x.id === v.ship ? 1 : 0) || a.x.id - b.x.id);
    const from = claimed.length;
    for (const c of called) {
      const me = c.x.id === v.ship,
        t = settle(
          's' + c.x.id,
          [[[c.x.name, me ? AMBER : '#f0dcb4', 13, me ? 650 : 550]]],
          c.px,
          c.py,
          c.r,
          me || s.ships.length < 2,
          c.r,
          true,
        );
      if (t) put(g, t, spot.x, spot.y);
    }
    called.length = 0;
    return from;
  }

  /** The bridge at the middle of everything: three arcs to fill, and later a storm to hold off.
   *  @param {State} s @param {number} x @param {number} y @param {number} r @returns {void} */
  function lattice(s, x, y, r) {
    const st = s.story.storm;
    if (st) {
      const a0 = T / 5200,
        far = r * 3.4;
      glow(g, '#7d5fd0', x, y, far, 0.34);
      for (const [style, w] of /** @type {Array<[string, number]>} */ ([
        [fade('#3a2c66', 0.7), 3],
        [fade(VIOLET, 0.62), 1],
      ])) {
        g.beginPath();
        for (let i = 0; i < 34; i++) {
          const a = (i / 34) * TAU + a0 + h01(i, 5) * 0.2,
            p = (T / 5200 + h01(i, 3)) % 1,
            r0 = U.lerp(far, r * 1.12, p),
            len = 0.75 + h01(i, 8) * 0.8;
          for (let j = 0; j <= 7; j++) {
            const u = j / 7,
              q = r0 + (far - r * 1.12) * 0.34 * u,
              b = a - u * len + p * 1.4;
            if (j) g.lineTo(x + cos(b) * q, y + sin(b) * q);
            else g.moveTo(x + cos(b) * q, y + sin(b) * q);
          }
        }
        g.strokeStyle = style; g.lineWidth = w; g.stroke();
      }
      g.lineCap = 'round';
      ring(x, y, r * 1.12, fade(AMBER, 0.2), 3);
      g.strokeStyle = st.hold > 35 ? AMBER : ROSE; g.lineWidth = 3; g.beginPath();
      g.arc(x, y, r * 1.12, -PI / 2, -PI / 2 + (TAU * st.hold) / 100); g.stroke();
    }
    g.lineCap = 'butt';
    STRANDS.forEach(([k, hue], i) => {
      const a = -PI / 2 + (i * TAU) / 3 + 0.07,
        span = TAU / 3 - 0.14,
        w = max(2, r * 0.05);
      g.lineWidth = w; g.strokeStyle = fade(hue, 0.22); g.beginPath(); g.arc(x, y, r, a, a + span); g.stroke();
      g.strokeStyle = hue; g.beginPath(); g.arc(x, y, r, a, a + span * U.clamp(s.story.pieces[k] / D.BRIDGE.need, 0, 1));
      g.stroke();
    });
    g.strokeStyle = fade('#e6d3a4', 0.5); g.lineWidth = 0.9; g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * PI) / 6 + T / 40000;
      g.moveTo(x + cos(a) * r * 0.93, y + sin(a) * r * 0.93); g.ellipse(x, y, r * 0.93, r * 0.36, a, 0, TAU);
    }
    g.stroke();
  }

  /** @type {Array<{ sys: number, tone: Tone, t: number }>} */ const pings = [];
  /** @param {number} sys @param {number} x @param {number} y @param {number} r @returns {void} */
  function ringOut(sys, x, y, r) {
    for (const p of pings) {
      if (p.sys !== sys) continue;
      const u = (now - p.t) / 900;
      for (const lag of [0, 0.18]) {
        const e = 1 - (1 - U.clamp((u - lag) / (1 - lag), 0, 1)) ** 3;
        if (e > 0 && e < 1) {
          g.globalAlpha = 1 - e;
          ring(x, y, r + e * 38, TONES[p.tone], 2.2 * (1 - e) + 0.4);
        }
      }
    }
    g.globalAlpha = 1;
  }
  /** @param {number} x @param {number} y @param {number} r @returns {void} the interface would like you to look here */
  function beacon(x, y, r) {
    const u = still ? 0.4 : (now / 1700) % 1;
    g.globalAlpha = 0.85 * (1 - u);
    ring(x, y, r + 3 + u * 15, AMBER, 1.8);
    g.globalAlpha = 1;
    ring(x, y, r + 3, fade(AMBER, 0.75), 1.5);
  }

  /** Lay a plate where the camera is now, stretched if the zoom has moved on. @param {G} p @param {Plate} q @param {number} a @returns {void} */
  function spread(p, q, a) {
    const c = /** @type {HTMLCanvasElement} */ (q.c),
      r = cam.k / q.k;
    p.globalAlpha = a; p.imageSmoothingQuality = r === 1 ? 'medium' : 'low';
    p.drawImage(c, OX - (q.ox + q.pad) * r, OY - (q.oy + q.pad) * r, (c.width / q.res) * r, (c.height / q.res) * r);
    p.globalAlpha = 1; p.imageSmoothingQuality = 'medium';
  }
  const blend = { c: /** @type {HTMLCanvasElement | null} */ (null) };
  /** The new plate part-way in over the old. Mixed off to one side, so what does not change does not flicker. @param {number} mix @returns {void} */
  function dissolve(mix) {
    const c = blend.c || (blend.c = sheet(cv.width, cv.height)),
      p = pen(c);
    p.setTransform(dpr, 0, 0, dpr, 0, 0); p.globalCompositeOperation = 'source-over'; p.clearRect(0, 0, W + 1, H + 1);
    p.globalCompositeOperation = 'lighter';
    spread(p, ghost, 1 - mix);
    spread(p, plate, mix);
    g.drawImage(c, 0, 0, c.width / dpr, c.height / dpr);
  }
  /** Whether a plate still reaches every corner. @param {Plate} q @returns {boolean} */
  function covers(q) {
    const r = cam.k / q.k,
      x = OX - (q.ox + q.pad) * r,
      y = OY - (q.oy + q.pad) * r;
    return !!q.c && x <= 0 && y <= 0 && x + (W + q.pad * 2) * r >= W && y + (H + q.pad * 2) * r >= H;
  }
  /** Redraw the still part of the map if it needs it. During a zoom that is only when it has been stretched
   *  too far; once the zoom has rested, it is drawn again to fit. @param {State} s @param {View} v @returns {void} */
  function renew(s, v) {
    const k = cam.k,
      key = v.layer + v.good + '|' + v.sys + '|' + loud + s.story.act,
      whole = covers(plate) && plate.key === key;
    if (k !== lens.k) {
      lens.out = k < lens.k;
      lens.k = k;
      lens.moved = now;
    }
    const moving = !still && now - lens.moved < REST,
      r = k / plate.k,
      wide = plate.pad > PAD;
    if (whole && moving && (now - lens.swap < SWAP || (lens.out ? r > (wide ? 0.7 : 0.985) : plate.res / dpr / r > 0.66))) return;
    if (whole && !moving && r === 1 && !wide && plate.sig === ix.sig) return;
    if (plate.key && !still && (r !== 1 || wide)) {
      const old = ghost;
      ghost = plate;
      plate = old;
      lens.swap = now;
    }
    plate.key = key;
    bake(s, v, moving && lens.out);
  }

  /** @param {State} s @param {View} v @returns {void} */
  function galaxy(s, v) {
    const k = cam.k;
    OX = round((free.x - cam.x * k) * dpr) / dpr;
    OY = round((free.y - cam.y * k) * dpr) / dpr;
    index(s);
    ripen();
    renew(s, v);
    for (let i = 0; i < 280; i++) {
      // dust, at three depths
      const z = 0.4 + (i % 3) * 0.55,
        x = ((((h01(i, 1) * 1.1 * W - cam.x * z) % (W + 8)) + W + 8) % (W + 8)) - 4,
        y = ((((h01(i, 2) * 1.1 * H - cam.y * z) % (H + 8)) + H + 8) % (H + 8)) - 4;
      g.fillStyle = i % 7 ? 'rgba(196,204,224,0.36)' : 'rgba(244,228,200,0.72)';
      const q = 0.7 + h01(i, 3) ** 2;
      g.fillRect(x, y, q, q);
    }
    const r = k / plate.k,
      mix = still || !covers(ghost) ? 1 : smooth(0, SWAP, now - lens.swap);
    if (mix < 1) dissolve(mix);
    else spread(g, plate, 1);
    if (k > 2) {
      // cargo, as motes of light on the busier threads
      g.fillStyle = fade('#ffe6b0', 0.7); g.beginPath();
      for (const t of ix.threads) {
        const n = heat(t.l);
        if (n < 1 || t.dim) continue;
        const ax = OX + t.a.x * k,
          ay = OY + t.a.y * k,
          bx = OX + t.b.x * k,
          by = OY + t.b.y * k;
        if (max(ax, bx) < 0 || max(ay, by) < 0 || min(ax, bx) > W || min(ay, by) > H) continue;
        for (let i = 0; i < n; i++) {
          const o = h01(t.l.a * 31 + t.l.b, i),
            u = (T / (9000 + o * 5000) + o) % 1,
            p = i & 1 ? 1 - u : u,
            q = 1 - p,
            z = 0.6 + o * 0.45;
          g.rect(
            q * q * ax + 2 * p * q * (OX + t.qx * k) + p * p * bx - z,
            q * q * ay + 2 * p * q * (OY + t.qy * k) + p * p * by - z,
            z * 2,
            z * 2,
          );
        }
      }
      g.fill();
    }
    unravelling();
    omen(s);
    for (const y of plate.sys) hit('sys', y.id, OX + y.x * k, OY + y.y * k, max(7, starR(y) + 3));
    if (s.story.act >= 4 && s.systems[s.story.lattice].known) {
      const y = s.systems[s.story.lattice];
      lattice(s, OX + y.x * k, OY + y.y * k, U.clamp(k * 2.7, 13, 34));
    }
    plans(s, v);
    const f = v.sys >= 0 ? s.systems[v.sys] : null,
      h = v.hover?.kind === 'sys' ? s.systems[v.hover.id] : null;
    if (f?.known) {
      const x = OX + f.x * k,
        y = OY + f.y * k,
        r = starR(f) + 13;
      g.strokeStyle = fade(TEXT, 0.75); g.lineWidth = 1.2; g.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * PI) / 2 + PI / 4;
        g.moveTo(x + cos(a - 0.26) * r, y + sin(a - 0.26) * r); g.arc(x, y, r, a - 0.26, a + 0.26);
      }
      g.stroke();
    }
    if (h?.known) ring(OX + h.x * k, OY + h.y * k, starR(h) + 7, fade(TEXT, 0.85), 1.2);
    traffic(s);
    // The player's own.
    const size = U.clamp(15 + k * 1.5, 18, 32);
    /** @type {Map<number, number>} */ const slot = new Map();
    for (const x of s.ships) {
      const y = s.systems[x.sys];
      let px,
        py,
        a = 0,
        far = 0;
      if (x.leg?.kind === 'lane') {
        const b = s.systems[x.leg.to];
        along(y, b, min(1, (x.leg.t + frac) / x.leg.dur));
        px = PX;
        py = PY;
        a = PA;
        far = 1;
      } else {
        const i = slot.get(y.id) || 0,
          o = -0.75 + i * 0.85,
          r = (starR(y) + size * 0.62 + 5) / k;
        slot.set(y.id, i + 1);
        px = y.x + cos(o) * r;
        py = y.y + sin(o) * r;
      }
      const w = trail(x.id, px, py, a, 30);
      vessel(x, OX + w.x * k, OY + w.y * k, w.a, size, v, far);
    }
    if (v.beacon >= 0) {
      const y = s.systems[v.beacon >> 4];
      if (y?.known) beacon(OX + y.x * k, OY + y.y * k, starR(y) + 5);
    }
    for (const p of pings) {
      const y = s.systems[p.sys];
      if (y?.known) ringOut(p.sys, OX + y.x * k, OY + y.y * k, starR(y));
    }
    // Names last. A ship's name is worth more than a star's.
    claimed = [];
    for (let i = 0; i < plate.boxes.length; i += 4) {
      const o = plate.boxes,
        x = OX + ((o[i] + o[i + 2]) / 2 - plate.ox) * r,
        y = OY + ((o[i + 1] + o[i + 3]) / 2 - plate.oy) * r,
        w = (o[i + 2] - o[i]) / 2,
        h2 = (o[i + 3] - o[i + 1]) / 2;
      claimed.push(x - w, y - h2, x + w, y + h2);
    }
    const n = shipNames(s, v),
      was = new Map(mix < 1 ? ghost.labels.map(l => [l.id, l]) : []),
      q = k / ghost.k;
    /** @param {Label} l @param {number} x @param {number} y @param {number} a */
    const name = (l, x, y, a) => {
      const w = l.t.w / 2 - 3,
        h2 = l.t.h / 2 - 3;
      if (x + w < 0 || y + h2 < 0 || x - w > W || y - h2 > H || clash(x - w, y - h2, x + w, y + h2, n)) return;
      if (r < 0.98) claim(x, y, w, h2); // zooming out crowds them: the first come stay
      put(g, l.t, x, y, a);
    };
    for (const l of plate.labels) {
      const x = OX + (l.x - plate.ox) * r + l.dx,
        y = OY + (l.y - plate.oy) * r + l.dy,
        o = was.get(l.id);
      if (o && o.t === l.t) {
        const u = 1 - mix;
        name(
          l,
          x + (OX + (o.x - ghost.ox) * q + o.dx - x) * u,
          y + (OY + (o.y - ghost.oy) * q + o.dy - y) * u,
          U.lerp(o.a, l.a, mix),
        );
        was.delete(l.id);
      } // the same name glides
      else name(l, x, y, l.a * mix);
    }
    for (const o of was.values()) name(o, OX + (o.x - ghost.ox) * q + o.dx, OY + (o.y - ghost.oy) * q + o.dy, o.a * (1 - mix));
  }

  // ============================================================ inside a system
  /** @typedef {{ x: Float32Array, y: Float32Array, s: Float32Array, n: number }} Specks */
  /** @typedef {{ key: string, A: number, B: number, tilt: number, lean: number, star: number, orbit: number[], size: number[], gates: Array<{ id: number, a: number, x: number, y: number }>, rocks: Array<Specks | null>, moons: WorldBody[] }} Stage */
  /** @type {Stage | null} */ let stage = null;
  /** Lay a system out in the space there is. Origin at the star. @param {State} s @param {Sys} y @returns {Stage} */
  function lay(s, y) {
    const key = y.id + '|' + round(free.w) + 'x' + round(free.h) + '|' + y.bodies.length + '|' + y.links.length + y.star;
    if (stage && stage.key === key) return stage;
    const small = free.w < 560,
      A = free.w / 2 - (small ? 26 : 62),
      B = free.h / 2 - (small ? 40 : 46),
      least = min(A, B),
      n = y.bodies.length,
      two = !!y.star2;
    const star = U.clamp(least * 0.115 * Math.pow(D.STARS[y.star].size, 0.5), 11, least * 0.18),
      outer = min(A * 0.85, B * 1.75);
    const tilt = U.clamp((B * 0.82) / outer, 0.4, 0.86) * (0.86 + h01(y.seed, 2) * 0.14),
      lean = (h01(y.seed, 3) - 0.5) * (A > B ? 0.2 : 0.5),
      inner = max(star * (two ? 3.4 : 2.3) + 6, (star * 1.5) / tilt);
    const fit = U.clamp(least / 330, 0.62, 1.25),
      o0 = n ? y.bodies[0].orbit : 0,
      o1 = n ? y.bodies[n - 1].orbit : 1;
    const orbit = y.bodies.map((b, i) =>
      n === 1 ? U.lerp(inner, outer, 0.5) : U.lerp(inner, outer, (0.6 * i) / (n - 1) + (0.4 * (b.orbit - o0)) / (o1 - o0 || 1)),
    );
    const size = y.bodies.map(b =>
      max(
        6.5,
        fit *
          (b.type === 'gas'
            ? 17 + 1.25 * min(b.radius, 12)
            : b.type === 'icegiant'
              ? 13 + 2 * b.radius
              : b.type === 'belt'
                ? 15
                : b.type === 'station'
                  ? 13
                  : b.type === 'relic'
                    ? 18
                    : 7 + 6.5 * b.radius),
      ),
    );
    // Gates sit on the hoop at their true bearing, eased apart where lanes leave together.
    const gates = y.links
      .map(id => ({ id, a: atan2(s.systems[id].y - y.y, s.systems[id].x - y.x), x: 0, y: 0 }))
      .sort((p, q) => p.a - q.a);
    for (let k = 0; k < 30 && gates.length > 1; k++)
      gates.forEach((p, i) => {
        const q = gates[(i + 1) % gates.length],
          d = (q.a - p.a + TAU) % TAU,
          want = min(small ? 0.55 : 0.34, TAU / gates.length);
        if (d < want) {
          p.a -= (want - d) / 2;
          q.a += (want - d) / 2;
        }
      });
    for (const p of gates) {
      const r = 1 / hypot(cos(p.a) / A, sin(p.a) / B);
      p.x = cos(p.a) * r; p.y = sin(p.a) * r;
    }
    const rocks = y.bodies.map(b => {
      if (b.type !== 'belt') return null;
      const m = small ? 260 : 620,
        o = { x: new Float32Array(m), y: new Float32Array(m), s: new Float32Array(m), n: m };
      for (let i = 0; i < m; i++) {
        o.x[i] = h01(b.seed, i) * TAU;
        o.y[i] = 1 + (h01(i, b.seed) + h01(i + 999, b.seed) - 1) * 0.085;
        o.s[i] = 0.7 + h01(i, 77) ** 4 * 4.2 * fit;
      }
      return o;
    });
    sides.clear();
    wake.clear();
    return (stage = { key, A, B, tilt, lean, star, orbit, size, gates, rocks, moons: [] });
  }
  /** Where a world is right now, before zoom. Writes PX, PY and returns depth, -1 far to 1 near.
   *  @param {Stage} q @param {WorldBody} b @param {number} t @param {number} [ahead] radians @param {number} [k] orbit scale @returns {number} */
  function place(q, b, t, ahead = 0, k = 1) {
    const a = b.angle + (TAU * t) / b.period + ahead,
      r = q.orbit[b.id & 15] * k,
      x = cos(a) * r,
      y = sin(a) * r * q.tilt,
      c = cos(q.lean),
      d = sin(q.lean);
    PX = x * c - y * d;
    PY = x * d + y * c;
    return sin(a);
  }

  const skies = /** @type {Map<string, HTMLCanvasElement>} */ (new Map());
  /** What the sky looks like from here: this sun's colour in the dust, and stars
   *  arranged in a way no other system has them. @param {State} s @param {Sys} y @returns {HTMLCanvasElement} */
  function sky(s, y) {
    const key = y.id + y.star + W + 'x' + H,
      old = skies.get(key);
    if (old) return old;
    if (skies.size > 3) skies.delete(/** @type {string} */ (skies.keys().next().value));
    const w = W + 160,
      h = H + 160,
      c = sheet(w * dpr, h * dpr),
      p = pen(c),
      tint = D.STARS[y.star].tint,
      r = U.stream(y.seed ^ 0x5f3a),
      big = max(w, h),
      hue = hueOf(tint),
      zone = s.sectors[y.sector].hue;
    p.scale(dpr, dpr); p.fillStyle = INK; p.fillRect(0, 0, w, h); p.imageSmoothingQuality = 'high';
    p.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      // clouds: the sector's, the star's, and one of its own
      const z = big * U.range(r, 0.7, 1.35);
      p.save(); p.translate(w * U.range(r, 0.1, 0.9), h * U.range(r, 0.1, 0.9)); p.rotate(U.rnd(r) * TAU);
      p.scale(1, U.range(r, 0.45, 1)); p.globalAlpha = [0.34, 0.27, 0.2][i] * U.range(r, 0.6, 1.1);
      p.drawImage(Art.nebula(y.seed + i * 101, [zone, hue, (zone + 40 + U.rnd(r) * 280) % 360][i], 256), -z / 2, -z / 2, z, z);
      p.restore();
    }
    const [r0, g0, b0] = rgb(tint),
      l = p.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, big * 0.6);
    l.addColorStop(0, 'rgba(' + r0 + ',' + g0 + ',' + b0 + ',0.13)');
    l.addColorStop(0.4, 'rgba(' + r0 + ',' + g0 + ',' + b0 + ',0.035)');
    l.addColorStop(1, 'rgba(0,0,0,0)');
    p.fillStyle = l; p.fillRect(0, 0, w, h); p.globalCompositeOperation = 'source-over';
    const kind = U.int(r, 0, 4),
      a = U.rnd(r) * PI,
      cx = w * U.range(r, 0.2, 0.8),
      cy = h * U.range(r, 0.2, 0.8),
      n = round(((w * h) / 1e6) * U.range(r, 170, 460)),
      bell = () => U.rnd(r) + U.rnd(r) + U.rnd(r) - 1.5;
    for (let i = 0; i < n; i++) {
      let x = U.rnd(r) * w,
        q = U.rnd(r) * h;
      if (kind === 1 && i % 5 < 3) {
        const t = (U.rnd(r) - 0.5) * big * 1.5,
          o = bell() * big * 0.13;
        x = cx + cos(a) * t - sin(a) * o;
        q = cy + sin(a) * t + cos(a) * o;
      } // a river
      else if (kind === 2 && i % 2) {
        const o = abs(bell()) * big * 0.13,
          t = U.rnd(r) * TAU;
        x = cx + cos(t) * o;
        q = cy + sin(t) * o;
      } // a cluster
      else if (kind === 3 && abs((x - cx) * sin(a) - (q - cy) * cos(a)) < big * 0.09 && i % 6) continue; // a dark lane
      const m = U.rnd(r) ** 5,
        warm = U.rnd(r),
        z = 0.45 + m * 1.35,
        col = [U.lerp(205, r0, warm * 0.75), U.lerp(214, g0, warm * 0.75), U.lerp(235, b0, warm * 0.75)];
      p.fillStyle = 'rgba(' + (col[0] | 0) + ',' + (col[1] | 0) + ',' + (col[2] | 0) + ',' + (0.2 + m * 0.75).toFixed(2) + ')';
      if (z < 0.9) p.fillRect(x, q, z * 1.5, z * 1.5);
      else {
        p.beginPath(); p.arc(x, q, z, 0, TAU); p.fill();
      }
    }
    for (let i = U.int(r, 2, 6); i > 0; i--) {
      // a few near neighbours
      const x = U.rnd(r) * w,
        q = U.rnd(r) * h,
        z = U.range(r, 1.1, 2),
        id = U.pick(r, /** @type {StarId[]} */ (['M', 'K', 'G', 'A', 'B', 'F']));
      Art.star(p, id, x, q, z, 0, true);
    }
    skies.set(key, c);
    return c;
  }
  /** @param {State} s @param {Sys} y @param {number} depth @returns {void} */
  function heavens(s, y, depth) {
    const k = 1 + (room.z - 1) * 0.06 + depth * 0.18,
      w = (W + 160) * k,
      h = (H + 160) * k,
      x = U.clamp(room.x * 0.07, -70, 70),
      q = U.clamp(room.y * 0.07, -70, 70);
    g.drawImage(sky(s, y), (W - w) / 2 + x, (H - h) / 2 + q, w, h); g.fillStyle = fade(D.STARS[y.star].tint, 0.55);
    for (let i = 0; i < 34; i++) {
      const z = 0.7 + h01(i, y.id) * 0.9,
        m = 0.16 + h01(i, 9) * 0.22;
      g.fillRect((((h01(y.seed, i) * W + room.x * m) % W) + W) % W, (((h01(i, y.seed) * H + room.y * m) % H) + H) % H, z, z);
    }
  }
  /** Loose violet thread working in from the hem. @param {Sys} y @param {number} X @param {number} Y @param {number} A @param {number} B @param {number} bite how far in it can reach @returns {void} */
  function creep(y, X, Y, A, B, bite) {
    if (y.fray < 3) return;
    const f = y.fray / 100,
      n = round(18 + f * 64),
      root = new Path2D(),
      tip = new Path2D();
    const t = stamp('hem', 200, 200, p => {
      const q = p.createRadialGradient(0, 0, 44, 0, 0, 100);
      q.addColorStop(0, 'rgba(64,46,124,0)'); q.addColorStop(0.55, 'rgba(64,46,124,0.16)');
      q.addColorStop(1, 'rgba(40,26,84,0.6)');
      p.fillStyle = q; p.fillRect(-100, -100, 200, 200);
    });
    g.globalAlpha = 0.2 + f * 0.7; g.drawImage(t.c, -W * 0.1, -H * 0.1, W * 1.2, H * 1.2); g.globalAlpha = 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + h01(i, y.id) * 0.3,
        len = (0.12 + h01(y.id, i) ** 1.6 * 0.88) * (0.12 + f * 0.88) * bite,
        curl = (h01(i, 3) - 0.5) * 3.4;
      let ox = 0,
        oy = 0;
      for (let j = 0; j <= 10; j++) {
        // rooted past the edge, thinning and curling as it comes in
        const u = j / 10,
          r = 1.2 - u * (len + 0.14),
          o = a + curl * u ** 3 * len + sin(u * 7 + i * 1.7 - T / 1700) * 0.022 * u,
          x = X + cos(o) * A * r,
          sy = Y + sin(o) * B * r;
        if (!j) {
          root.moveTo(x, sy);
          tip.moveTo(x, sy);
        } else {
          tip.quadraticCurveTo(ox, oy, (ox + x) / 2, (oy + sy) / 2);
          if (j < 6) root.quadraticCurveTo(ox, oy, (ox + x) / 2, (oy + sy) / 2);
        }
        ox = x;
        oy = sy;
      }
    }
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = fade('#2a1e50', 0.6); g.lineWidth = 3.4; g.stroke(root);
    g.strokeStyle = fade(VIOLET, 0.42); g.lineWidth = 0.9; g.stroke(tip); g.strokeStyle = fade(VIOLET, 0.5); g.lineWidth = 1.7;
    g.stroke(root);
  }

  /** The last dock and the last lane of each ship, remembered from watching: a hop
   *  "from the edge" does not say which edge. @type {Map<number, { at: number, via: number }>} */ const log = new Map();
  /** @param {Ship} x @returns {{ at: number, via: number }} */
  function memory(x) {
    let m = log.get(x.id);
    if (!m) log.set(x.id, (m = { at: -1, via: -1 }));
    if (x.at >= 0) m.at = x.at;
    if (x.leg?.kind === 'lane') m.via = x.leg.from;
    return m;
  }
  const seat = new Float32Array(64); // x, y, r, depth of each world this frame, on screen
  /** @param {number} ax @param {number} ay @param {number} bx @param {number} by @param {number} p @param {number} X @param {number} Y @returns {void} a hop bends round the sun */
  function hop(ax, ay, bx, by, p, X, Y) {
    const mx = (ax + bx) / 2 - X,
      my = (ay + by) / 2 - Y,
      m = hypot(mx, my) || 1,
      lift = hypot(bx - ax, by - ay) * 0.22,
      qx = X + mx + (mx / m) * lift,
      qy = Y + my + (my / m) * lift,
      q = 1 - p;
    PX = q * q * ax + 2 * p * q * qx + p * p * bx;
    PY = q * q * ay + 2 * p * q * qy + p * p * by;
    PA = atan2(q * (qy - ay) + p * (by - qy), q * (qx - ax) + p * (bx - qx));
    QX = qx;
    QY = qy;
  }
  /** @param {number} x @param {number} y @param {number} bx @param {number} by @param {number} X @param {number} Y @param {string} style @param {number[]} dash @param {number} pace @returns {void} */
  function course(x, y, bx, by, X, Y, style, dash, pace) {
    hop(x, y, bx, by, 0, X, Y);
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(QX, QY, bx, by); g.lineCap = 'round'; g.strokeStyle = 'rgba(5,6,10,0.7)';
    g.lineWidth = 4; g.stroke(); g.setLineDash(dash); g.lineDashOffset = -T / pace; g.strokeStyle = style; g.lineWidth = 1.6;
    g.stroke(); g.setLineDash([]);
  }

  /** @param {State} s @param {View} v @param {Sys} y @returns {void} */
  function system(s, v, y) {
    const q = lay(s, y),
      z = room.z,
      X = free.x + room.x,
      Y = free.y + room.y,
      t = s.t + frac,
      A = q.A * z,
      B = q.B * z,
      met = y.known > 1,
      tint = D.STARS[y.star].tint,
      many = y.bodies.length;
    claimed = [];
    creep(y, X, Y, A, B, 0.72);
    // The hoop, and the lanes tied to it.
    g.setLineDash([9, 7]); g.strokeStyle = fade('#c9c1a8', 0.2); g.lineWidth = 1.2; g.beginPath();
    g.ellipse(X, Y, A, B, 0, 0, TAU); g.stroke(); g.setLineDash([]);
    for (const p of q.gates) {
      const n = s.systems[p.id],
        x = X + p.x * z,
        sy = Y + p.y * z,
        c = cos(p.a),
        d = sin(p.a),
        far = max(W, H),
        l = Fleet.lane(s, y.id, p.id),
        hot = v.hover?.kind === 'sys' && v.hover.id === p.id,
        line = l?.woven ? AMBER : '#c4c0b4';
      const out = g.createLinearGradient(x, sy, x + c * 170, sy + d * 170);
      out.addColorStop(0, fade(line, hot ? 0.95 : 0.6));
      out.addColorStop(1, fade(line, 0.06));
      g.strokeStyle = out; g.lineWidth = l?.woven ? 2.4 : 1.4; g.beginPath(); g.moveTo(x + c * 8, sy + d * 8);
      g.lineTo(x + c * far, sy + d * far); g.stroke(); g.strokeStyle = fade(line, 0.13); g.lineWidth = 1; g.setLineDash([2, 6]);
      g.beginPath(); g.moveTo(x - c * 9, sy - d * 9); g.lineTo(x - c * min(A, B) * 0.16, sy - d * min(A, B) * 0.16); g.stroke();
      g.setLineDash([]);
      if (l) {
        g.fillStyle = fade('#ffe6b0', 0.85);
        for (let i = 0; i < heat(l) + 1; i++) {
          const u = ((T / 5200 + h01(i, p.id)) % 1) * 130,
            w = i & 1 ? 130 - u : u;
          g.fillRect(x + c * (w + 9) - 1, sy + d * (w + 9) - 1, 2, 2);
        }
      }
      if (n.fray > 15) glow(g, '#7d5fd0', x, sy, 24, 0.5);
      g.fillStyle = INK; g.beginPath(); g.arc(x, sy, 7.5, 0, TAU); g.fill();
      ring(x, sy, 7.5, hot ? TEXT : fade(line, 0.85), hot ? 2 : 1.4);
      if (n.known > 1) Art.star(g, n.star, x, sy, 2.3, 0, true);
      else ring(x, sy, 2.4, fade('#b4bccd', 0.8));
      hit('sys', p.id, x, sy, 13);
      claim(x, sy, 10);
      const name = tag([[[n.name, hot ? '#fff8e6' : n.fray > 15 ? '#cdb9ff' : TEXT, 13, 550]]]),
        w = name.w / 2,
        lx = U.clamp(x, w + 2, W - w - 2);
      let ly = sy + (d > 0.25 ? -1 : 1) * (name.h / 2 + 9);
      if (clash(lx - w, ly - 8, lx + w, ly + 8)) ly = sy - (d > 0.25 ? -1 : 1) * (name.h / 2 + 9);
      put(g, name, lx, ly);
      claim(lx, ly, w, name.h / 2 - 3);
    }
    // Orbits, each brighter just behind the world that runs on it.
    for (let i = 0; i < many; i++) {
      const b = y.bodies[i],
        r = q.orbit[i] * z,
        a = b.angle + (TAU * t) / b.period;
      g.lineWidth = 1; g.strokeStyle = fade(tint, b.type === 'belt' ? 0.05 : 0.17); g.beginPath();
      g.ellipse(X, Y, r, r * q.tilt, q.lean, 0, TAU); g.stroke();
      if (b.type !== 'belt')
        for (let j = 0; j < 4; j++) {
          g.strokeStyle = fade(tint, 0.13); g.lineWidth = 1.3; g.beginPath();
          g.ellipse(X, Y, r, r * q.tilt, q.lean, a - 0.24 * (4 - j), a); g.stroke();
        }
      const d = place(q, b, t),
        o = i * 4;
      seat[o] = X + PX * z;
      seat[o + 1] = Y + PY * z;
      seat[o + 2] = q.size[i] * z * (1 + d * 0.07);
      seat[o + 3] = d;
      const rocks = q.rocks[i];
      if (rocks) {
        const spin = (TAU * t) / b.period,
          c = cos(q.lean),
          e = sin(q.lean);
        for (const [w, al] of [
          [0.15, 0.05],
          [0.08, 0.07],
        ]) {
          g.strokeStyle = fade('#b09a7c', al); g.lineWidth = r * w * q.tilt * 1.2; g.beginPath();
          g.ellipse(X, Y, r, r * q.tilt, q.lean, 0, TAU); g.stroke();
        }
        for (let m = 0; m < rocks.n; m++) {
          const w = rocks.x[m] + spin,
            rr = r * rocks.y[m],
            x = cos(w) * rr,
            k = sin(w) * rr * q.tilt,
            size = rocks.s[m] * (1 + 0.25 * sin(w)) * sqrt(z);
          g.fillStyle = m % 3 ? (m % 7 ? '#8d8272' : '#c9b99c') : '#5f574d';
          g.fillRect(X + x * c - k * e - size / 2, Y + x * e + k * c - size / 2, size, size * 0.8);
        }
      }
    }
    for (let i = 0; i < many; i++) if (seat[i * 4 + 3] < 0) worldAt(s, v, y, i, met);
    // The star, or stars.
    const sr = q.star * z,
      turn = T / 26000 + h01(y.seed, 8) * TAU;
    if (y.star2) {
      const r2 = max(8, sr * U.clamp(Math.pow(D.STARS[y.star2].size / D.STARS[y.star].size, 0.5), 0.42, 0.95)),
        gap = (sr + r2) * 0.92,
        w = r2 / (sr + r2),
        dx = cos(turn) * gap,
        dy = sin(turn) * gap * q.tilt;
      const one = () => Art.star(g, y.star, X - dx * w, Y - dy * w, sr, T, still),
        other = () => Art.star(g, /** @type {StarId} */ (y.star2), X + dx * (1 - w), Y + dy * (1 - w), r2, T, still);
      if (dy < 0) {
        other();
        one();
      } else {
        one();
        other();
      }
    } else Art.star(g, y.star, X, Y, sr, T, still);
    if (y.id === s.story.lattice && s.story.act >= 4) lattice(s, X, Y, max(sr * 1.7, 34 * z));
    hit('sys', y.id, X, Y, sr);
    claim(X, Y, sr * 0.9);
    for (let i = 0; i < many; i++) if (seat[i * 4 + 3] >= 0) worldAt(s, v, y, i, met);
    for (let i = 0; i < many; i++)
      claim(seat[i * 4], seat[i * 4 + 1], seat[i * 4 + 2] * (y.bodies[i].ring ? 1.9 : 1), seat[i * 4 + 2]);
    visitors(s, y, q, X, Y, z);
    fleetHere(s, v, y, q, X, Y, z);
    const at = v.beacon >= 0 ? v.beacon >> 4 : -1;
    if (at === y.id) {
      const o = (v.beacon & 15) * 4;
      beacon(seat[o], seat[o + 1], seat[o + 2] + 3);
    } else if (at >= 0) {
      const p = way(s, y.id, at),
        n = p && q.gates.find(o => o.id === p[1]);
      if (n) beacon(X + n.x * z, Y + n.y * z, 9);
    }
    ringOut(y.id, X, Y, sr + 6);
    // Names: settlements first, then the rest where they fit.
    shipNames(s, v);
    for (const pass of [true, false])
      for (let i = 0; i < many; i++) {
        const b = y.bodies[i],
          o = i * 4,
          p = met || b.port?.seen ? b.port : null,
          chosen = b.id === v.body;
        if ((!!p || chosen) !== pass) continue;
        /** @type {Run[][]} */ const rows = [[[b.name, chosen ? '#fff8e6' : b.scan ? TEXT : '#b9b5a8', 13, p ? 600 : 500]]];
        if (p)
          rows.push([
            [glyph(D.PORTS[p.kind].icon) + ' ' + p.name + (p.silent ? ' (silent)' : ''), p.silent ? '#9184b4' : LAMP, 12, 500],
          ]);
        const r = seat[o + 2] + 5,
          wide = b.ring || b.type === 'belt' ? r * 1.95 : r,
          l =
            settle('b' + b.id, rows, seat[o], seat[o + 1], r, false, wide, true) ||
            (p ? settle('b' + b.id, rows.slice(0, 1), seat[o], seat[o + 1], r, false, wide, true) : null);
        if (l) put(g, l, spot.x, spot.y);
      }
  }
  /** One world in its orbit, with what is known about it. @param {State} s @param {View} v @param {Sys} y @param {number} i @param {boolean} met @returns {void} */
  function worldAt(s, v, y, i, met) {
    const b = y.bodies[i],
      x = seat[i * 4],
      sy = seat[i * 4 + 1],
      r = seat[i * 4 + 2],
      light = atan2(free.y + room.y - sy, free.x + room.x - x),
      solid = b.type !== 'belt' && b.type !== 'station';
    if (x < -r * 3 || sy < -r * 3 || x > W + r * 3 || sy > H + r * 3) return;
    if (!met) {
      // seen only as a shadow crossing its sun
      g.fillStyle = '#12161f'; g.beginPath(); g.arc(x, sy, r, 0, TAU); g.fill(); g.strokeStyle = fade(D.STARS[y.star].tint, 0.6);
      g.lineWidth = 1.3; g.beginPath(); g.arc(x, sy, r, light - 1.15, light + 1.15); g.stroke();
    } else
      Art.planet(g, b, x, sy, r, h01(b.seed) + T / (b.type === 'gas' ? 46000 : 80000), light, {
        lights: b.port && !b.port.silent ? min(1, 0.55 + b.port.pop / 14) : 0,
        fray: y.fray / 100,
      });
    hit('body', b.id, x, sy, max(8, r));
    if (b.id === v.body || (v.hover?.kind === 'body' && v.hover.id === b.id))
      ring(x, sy, r + 7, fade(TEXT, b.id === v.body ? 0.85 : 0.6), 1.2);
    if (!b.scan) {
      const ship = s.ships.find(o => o.at === b.id && o.task === 'survey');
      g.setLineDash([2, 5]); g.lineDashOffset = -T / 240;
      ring(x, sy, r + 4, fade(CYAN, solid ? 0.5 : 0.36));
      g.setLineDash([]);
      if (ship) {
        g.strokeStyle = CYAN; g.lineWidth = 2; g.beginPath();
        g.arc(x, sy, r + 4, -PI / 2, -PI / 2 + TAU * U.clamp(1 - (ship.busy - frac) / Fleet.surveyTicks(s, ship), 0, 1));
        g.stroke();
      }
      return;
    }
    const left = b.sites.filter(o => !o.done),
      n = left.length;
    for (let j = 0; j < n; j++) {
      const px = x + (j - (n - 1) / 2) * 11,
        py = sy - r - 8;
      g.fillStyle = left[j].kind === 'nest' ? VIOLET : CYAN; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath();
      g.moveTo(px, py - 4.4); g.lineTo(px + 3.6, py); g.lineTo(px, py + 4.4); g.lineTo(px - 3.6, py); g.closePath(); g.stroke();
      g.fill();
    }
    if (n) claim(x, sy - r - 8, n * 6, 6);
    if (b.life) {
      const c = b.life,
        t = stamp('pet' + c.seed, 26, 26, p => Art.critter(p, c, 0, 0, 24, 0));
      put(g, t, x - r * 0.72 - 9, sy - r * 0.72 - 5);
    }
  }
  /** Everyone else who happens to be here. @param {State} s @param {Sys} y @param {Stage} q @param {number} X @param {number} Y @param {number} z @returns {void} */
  function visitors(s, y, q, X, Y, z) {
    if (y.known < 2) return;
    const ports = y.bodies.filter(b => b.port);
    for (const c of s.crafts) {
      const lane = c.leg,
        inbound = lane && lane.to === y.id;
      if (c.sys !== y.id && !inbound) continue;
      let x = 0,
        sy = 0,
        a = 0,
        size = c.kind === 'whale' ? 74 : c.kind === 'captain' ? 22 : 18;
      if (lane) {
        const p = (lane.t + frac) / lane.dur,
          n = q.gates.find(o => o.id === (inbound ? lane.from : lane.to)),
          u = inbound ? ((1 - p) * lane.dur) / 7 : (p * lane.dur) / 7;
        if (!n || u > 1.2) continue;
        const d = u * 150;
        a = n.a + (inbound ? PI : 0);
        x = X + n.x * z + cos(n.a) * d;
        sy = Y + n.y * z + sin(n.a) * d;
      } else {
        const o = h01(c.id, 4) * TAU,
          dir = c.id & 1 ? 1 : -1;
        if (c.kind === 'whale') {
          const w = T / 60000 + o;
          x = X + cos(w) * q.A * z * 0.55;
          sy = Y + sin(w * 2) * q.B * z * 0.5;
          a = atan2(cos(w * 2) * q.B, -sin(w) * q.A * 0.55);
        } else if (c.kind === 'pirate' || c.kind === 'frayling' || !ports.length) {
          const w = o + sin(T / 21000 + c.id) * 0.25,
            f = c.kind === 'pirate' ? 0.86 : 0.72;
          x = X + cos(w) * q.A * z * f;
          sy = Y + sin(w) * q.B * z * f;
          a = c.kind === 'pirate' ? atan2(Y - sy, X - x) : w + PI / 2;
        } else {
          const b = c.dest >= 0 && c.dest >> 4 === y.id ? y.bodies[c.dest & 15] : ports[c.id % ports.length],
            i = (b.id & 15) * 4,
            w = o + (dir * T) / 7000,
            r = seat[i + 2] + 15 + (c.id % 4) * 6;
          x = seat[i] + cos(w) * r;
          sy = seat[i + 1] + sin(w) * r * 0.55;
          a = atan2(cos(w) * 0.55 * dir, -sin(w) * dir);
        }
      }
      if (c.kind === 'pirate') glow(g, ROSE, x, sy, 26, 0.28 + 0.1 * sin(T / 420));
      Art.craft(g, c.kind, x, sy, size, a, c.hue, T);
      hit('craft', c.id, x, sy, size * 0.45);
      if (c.kind === 'pirate' || c.npc) {
        const t = settle('c' + c.id, [[[c.name, c.kind === 'pirate' ? '#f0a0b2' : '#bdb8a8', 12]]], x, sy, size * 0.5);
        if (t) put(g, t, spot.x, spot.y, 0.9);
      }
    }
  }
  /** The player's ships in this system: docked, hopping, or at a gate. @param {State} s @param {View} v @param {Sys} y @param {Stage} q @param {number} X @param {number} Y @param {number} z @returns {void} */
  function fleetHere(s, v, y, q, X, Y, z) {
    const size = free.w < 560 ? 25 : 31,
      slot = new Uint8Array(16);
    const gate = /** @param {number} id @returns {Pt & { a: number }} */ id => {
      const n = q.gates.find(o => o.id === id) || q.gates[0];
      return n ? { x: X + n.x * z, y: Y + n.y * z, a: n.a } : { x: X + q.A * z, y: Y, a: 0 };
    };
    /** @param {number} id @param {number} i @returns {Pt} */
    const berth = (id, i) => {
      const o = (id & 15) * 4,
        a = -0.55 + i * 0.75,
        r = seat[o + 2] + size * 0.66 + (y.bodies[id & 15].ring ? seat[o + 2] * 0.5 : 0);
      return { x: seat[o] + cos(a) * r, y: seat[o + 1] + sin(a) * r };
    };
    for (const x of s.ships) {
      const m = memory(x),
        l = x.leg,
        here = x.sys === y.id;
      let px = 0,
        py = 0,
        a = 0,
        thrust = 0;
      if (l?.kind === 'lane') {
        const p = l.t + frac,
          inbound = l.to === y.id;
        if (inbound) {
          const d = l.dur - p;
          if (d > 6) continue;
          const n = gate(l.from);
          px = n.x + cos(n.a) * d * 30;
          py = n.y + sin(n.a) * d * 30;
          a = n.a + PI;
        } else {
          if (!here || p > 9) continue;
          const n = gate(l.to),
            from = m.at >= 0 && m.at >> 4 === y.id ? berth(m.at, 0) : { x: X, y: Y + q.star * z };
          if (p < 4) {
            hop(from.x, from.y, n.x, n.y, smooth(-0.6, 4, p), X, Y);
            px = PX;
            py = PY;
            a = PA;
          } else {
            px = n.x + cos(n.a) * (p - 4) * 40;
            py = n.y + sin(n.a) * (p - 4) * 40;
            a = n.a;
          }
        }
        thrust = 1;
      } else if (!here) continue;
      else if (l) {
        const from = l.from >= 0 ? berth(l.from, 0) : gate(m.via),
          to = berth(l.to, slot[l.to & 15]),
          p = min(1, (l.t + frac) / l.dur);
        if (x.id === v.ship) course(from.x, from.y, to.x, to.y, X, Y, fade(AMBER, 0.8), [7, 6], 38);
        hop(from.x, from.y, to.x, to.y, p, X, Y);
        px = PX;
        py = PY;
        a = PA;
        thrust = 1 - p * 0.6;
      } else if (x.at >= 0) {
        const o = berth(x.at, slot[x.at & 15]++);
        px = o.x;
        py = o.y;
      } else {
        px = X;
        py = Y + q.star * z * 2;
      }
      const w = trail(x.id, px, py, a, 400);
      if (x.id === v.ship) {
        // where it is bound, and where it could be
        const h = v.hover,
          bound = !l && x.dest >> 4 !== y.id ? way(s, y.id, x.dest >> 4) : null;
        if (bound && bound.length > 1) {
          const n = gate(bound[1]);
          course(w.x, w.y, n.x, n.y, X, Y, AMBER, [7, 6], 38);
        }
        if (h?.kind === 'body' && h.id !== x.at && h.id >> 4 === y.id && h.id !== x.dest) {
          const o = (h.id & 15) * 4;
          course(w.x, w.y, seat[o], seat[o + 1], X, Y, fade('#fff0cf', 0.9), [1.5, 5], 60);
        }
        if (h?.kind === 'sys' && h.id !== y.id) {
          const p = way(s, y.id, h.id);
          if (p && p.length > 1) {
            const n = gate(p[1]);
            course(w.x, w.y, n.x, n.y, X, Y, fade('#fff0cf', 0.9), [1.5, 5], 60);
          }
        }
      }
      vessel(x, w.x, w.y, w.a, size, v, thrust);
    }
  }

  // ================================================================== one world
  /** Art leans every world by its own amount; surface pins need the same lean.
   *  Mirrors world() in art.js. @param {WorldBody} b @returns {number} */
  function roll(b) {
    let n = b.seed ^ 0x77aa;
    for (let i = 0; i < 2; i++) n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    const lean = U.rnd({ rng: (n ^ (n >>> 16)) >>> 0 }) - 0.5;
    return b.type === 'icegiant' ? 0.5 + lean * 1.6 : lean * 0.9;
  }
  /** Worlds that only exist as scenery: moons, and a dock. @param {WorldBody} b @param {BodyTypeId} type @param {number} i @returns {WorldBody} */
  function extra(b, type, i) {
    return {
      ...b,
      id: -1,
      type,
      seed: floor(h01(b.seed, i + 40) * 4e9),
      ring: false,
      moons: 0,
      life: null,
      sites: [],
      port: null,
    };
  }

  /** @param {State} s @param {View} v @param {Sys} y @param {WorldBody} b @returns {void} */
  function world(s, v, y, b) {
    const q = lay(s, y),
      z = room.z,
      X = free.x + room.x,
      Y = free.y + room.y,
      small = free.w < 560,
      solid = b.type !== 'belt' && b.type !== 'station' && b.type !== 'relic',
      met = y.known > 1;
    const R = 0.3 * min(free.w, free.h) * z * (b.ring && free.w < free.h * 1.45 ? 0.72 : 1),
      spin = h01(b.seed) + T / (solid ? 95000 : 60000);
    place(q, b, s.t + frac);
    const light = atan2(-PY, -PX),
      lean = roll(b),
      port = met && b.port ? b.port : null;
    claimed = [];
    claim(X, Y, R * 0.8);
    if (!q.moons.length || q.moons[0].orbit !== b.id) {
      q.moons = [extra(b, 'station', 0)];
      q.moons[0].orbit = b.id;
      for (let i = 0; i < b.moons; i++)
        q.moons.push(
          extra(
            b,
            /** @type {BodyTypeId[]} */ (['barren', 'ice', 'tundra', 'desert', 'carbon'])[floor(h01(b.seed, i) * 5)],
            i + 1,
          ),
        );
    }
    // Its sun, off to one side.
    const far = min((free.w * 0.5) / max(0.01, abs(cos(light))), (free.h * 0.5) / max(0.01, abs(sin(light)))) * 0.985,
      sx = X + cos(light) * far,
      sy = Y + sin(light) * far;
    glow(g, D.STARS[y.star].tint, sx, sy, max(free.w, free.h) * 0.7, 0.22);
    Art.star(g, y.star, sx, sy, U.clamp(q.star * 0.75, 12, 40), T, still);
    creep(y, X, Y, free.w * 0.56, free.h * 0.56, 0.42);
    // Somebody looking over the horizon.
    if (b.life && b.scan) {
      const a = -0.95,
        size = max(46, R * 0.46),
        up = still ? 0.8 : 0.72 + 0.28 * sin(now / 2300),
        d = R + size * (0.36 * up - 0.12);
      g.save(); g.translate(X + cos(a) * d, Y + sin(a) * d); g.rotate(a + PI / 2);
      Art.critter(g, b.life, 0, 0, size, T);
      g.restore();
      const t = tag([[[b.life.name, '#cfe6c4', 13, 550]]]);
      put(g, t, within(X + cos(a) * (R + size * 0.3) + size * 0.5 + t.w / 2, t.w / 2), Y + sin(a) * (R + size * 0.42));
      claim(X + cos(a) * (R + size * 0.7), Y + sin(a) * (R + size * 0.7), size * 0.6);
    }
    const room2 = min(free.w / 2 - 14, R * 2.5);
    /** @param {boolean} front */
    const moons = front => {
      for (let i = 1; i < q.moons.length; i++) {
        const a = h01(b.seed, i) * TAU + T / (26000 + i * 9000),
          d = U.lerp(R * 1.42, room2, b.moons > 1 ? (i - 1) / (b.moons - 1) : 0.35),
          c = cos(a) * d,
          e = sin(a) * d * 0.26,
          r = R * (0.05 + h01(b.seed, i + 9) * 0.055);
        if (sin(a) > 0 !== front) continue;
        const mx = X + c * cos(lean) - e * sin(lean),
          my = Y + c * sin(lean) + e * cos(lean);
        if (b.scan) Art.planet(g, q.moons[i], mx, my, r, a / TAU, light);
        else {
          g.fillStyle = '#141923'; g.beginPath(); g.arc(mx, my, r, 0, TAU); g.fill();
          ring(mx, my, r, fade(CYAN, 0.3));
        }
      }
    };
    moons(false);
    if (met)
      Art.planet(g, b, X, Y, R, spin, light, {
        lights: port && !port.silent ? min(1.25, 0.7 + port.pop / 12) : 0,
        fray: y.fray / 100,
      });
    else {
      g.fillStyle = '#0d1119'; g.beginPath(); g.arc(X, Y, R, 0, TAU); g.fill();
    }
    const reader = s.ships.find(o => o.at === b.id && o.task === 'survey');
    if (!b.scan)
      veil(X, Y, R, spin, lean, reader ? U.clamp(1 - (reader.busy - frac) / Fleet.surveyTicks(s, reader), 0, 1) : 0, !!reader);
    if (b.scan) sites(b, X, Y, R, spin, lean, solid, small);
    moons(true);
    hit('body', b.id, X, Y, R);
    if (port && b.type !== 'station') dock(b, port, q.moons[0], X, Y, R, light, small);
    else if (port) sign(port, X, Y, true, R * 1.06);
    // Ships in orbit, always on the near side.
    let n = 0;
    const size = small ? 32 : 46;
    for (const c of s.crafts) {
      if (!port || c.leg || c.sys !== y.id || (c.dest !== b.id && c.kind !== 'whale') || c.kind === 'pirate') continue;
      const w = h01(c.id, 4) * TAU + (T / 24000) * (c.id & 1 ? 1 : -1),
        d = R * (1.2 + (c.id % 5) * 0.06),
        up = sin(w) * d * 0.42,
        big = c.kind === 'whale' ? R * 0.8 : size * 0.55;
      if (sin(w) < 0 && abs(cos(w)) * d < R) continue;
      Art.craft(
        g,
        c.kind,
        X + cos(w) * d,
        Y + up,
        big,
        atan2(cos(w) * 0.42 * (c.id & 1 ? 1 : -1), -sin(w) * (c.id & 1 ? 1 : -1)),
        c.hue,
        T,
      );
      hit('craft', c.id, X + cos(w) * d, Y + up, big * 0.45);
    }
    for (const x of s.ships) {
      memory(x);
      const l = x.leg?.kind === 'hop' && (x.leg.to === b.id || x.leg.from === b.id) ? x.leg : null;
      if (x.at !== b.id && !l) continue;
      const a = PI * 0.62 - n * 0.42 + sin(T / 9000 + x.id) * 0.05,
        d = R * 1.34,
        bx = X + cos(a) * d,
        by = Y + sin(a) * d * 0.86,
        edge = hypot(W, H) * 0.55;
      n++;
      const u = l ? (l.to === b.id ? 1 - (l.t + frac) / l.dur : (l.t + frac) / l.dur) : 0,
        side = l && l.to === b.id ? -1 : 1,
        w = trail(x.id, bx + side * u * u * edge, by - u * u * edge * 0.35, l ? -0.33 : 0, 2000);
      vessel(x, w.x, w.y, w.a, size, v, l ? 1 : 0);
    }
    if (v.beacon === b.id) beacon(X, Y, R + 4);
    ringOut(y.id, X, Y, R);
    shipNames(s, v);
  }
  /** Not yet surveyed: a guess under a grid, and a slow line looking for detail.
   *  @param {number} X @param {number} Y @param {number} R @param {number} spin @param {number} lean @param {number} done @param {boolean} busy @returns {void} */
  function veil(X, Y, R, spin, lean, done, busy) {
    const top = Y - R * 1.04 + R * 2.08 * done,
      sweep = busy ? top : Y - R + R * 2 * (still ? 0.4 : (T / 7000) % 1);
    g.save(); g.beginPath(); g.arc(X, Y, R * 1.004, 0, TAU); g.clip(); g.beginPath(); g.rect(X - R * 1.1, top, R * 2.2, R * 2.2);
    g.clip(); g.fillStyle = 'rgba(7,11,18,0.84)'; g.fillRect(X - R * 1.1, Y - R * 1.1, R * 2.2, R * 2.2);
    const l = g.createLinearGradient(0, sweep - R * 0.5, 0, sweep);
    l.addColorStop(0, fade(CYAN, 0));
    l.addColorStop(1, fade(CYAN, 0.2));
    g.fillStyle = l; g.fillRect(X - R, sweep - R * 0.5, R * 2, R * 0.5); g.translate(X, Y); g.rotate(lean);
    g.strokeStyle = fade(CYAN, 0.24); g.lineWidth = 0.9; g.beginPath();
    for (let i = 0; i < 9; i++) {
      const c = cos((i / 9 + ((spin * 2) % 1)) * PI);
      g.moveTo(abs(c) * R, 0); g.ellipse(0, 0, abs(c) * R, R, 0, 0, TAU);
    }
    for (let i = 1; i < 7; i++) {
      const a = (i / 7 - 0.5) * PI,
        r = cos(a) * R;
      g.moveTo(r, sin(a) * R * 0.95); g.ellipse(0, sin(a) * R * 0.95, r, r * 0.3, 0, 0, PI);
    }
    g.stroke(); g.restore();
    const w = sqrt(max(0, R * R - (sweep - Y) ** 2));
    if (sweep < Y + R) {
      g.strokeStyle = fade(CYAN, 0.8); g.lineWidth = 1.4; g.beginPath(); g.moveTo(X - w, sweep); g.lineTo(X + w, sweep);
      g.stroke();
    }
    ring(X, Y, R * 1.03, fade(CYAN, 0.42), 1.1);
    const t = tag([[[busy ? 'Reading ' + round(done * 100) + '%' : 'Not yet surveyed', CYAN, 13, 550]]]);
    put(g, t, X, Y + R + 16);
  }
  /** Keep something half `w` wide (or `h` high) between the panels. @param {number} x @param {number} w @returns {number} */
  function within(x, w) {
    const m = max(0, free.w / 2 - w - 8);
    return U.clamp(x, free.x - m, free.x + m);
  }
  /** @param {number} y @param {number} h @returns {number} */
  function between(y, h) {
    const m = max(0, free.h / 2 - h - 6);
    return U.clamp(y, free.y - m, free.y + m);
  }
  /** Places to land: a pin that turns with the ground, tied to a picture of what is there.
   *  @param {WorldBody} b @param {number} X @param {number} Y @param {number} R @param {number} spin @param {number} lean @param {boolean} solid @param {boolean} small @returns {void} */
  function sites(b, X, Y, R, spin, lean, solid, small) {
    const w = small ? 96 : U.clamp(R * 0.82, 128, 190),
      h = w / 2.2;
    // Pictures go to the corners, those the dock and the local face leave free first; the last number is how far out the corner is taken.
    const spots = [
      [-1, -0.62, 0],
      [1, 0.5, b.port ? 0.89 * R + 46 : 0],
      [-1, 0.5, 0],
      [1, -0.5, b.life ? 1.15 * R : 0],
    ].sort((p, q) => (p[2] ? 1 : 0) - (q[2] ? 1 : 0));
    const cx0 = min(free.w / 2 - w / 2 - 8, R * 1.32 + w / 2),
      inner = max(0, cx0 - w / 2),
      clear = inner > R + 8 ? 0 : sqrt(R * R - min(R, inner) ** 2) + 10; // too narrow to stand beside the disc: go above or below it
    b.sites.slice(0, 4).forEach((o, i) => {
      const la = (h01(b.seed, i + 60) - 0.5) * 1.3,
        lo = h01(b.seed, i + 70) * TAU + spin * TAU,
        x1 = cos(la) * sin(lo),
        z1 = cos(la) * cos(lo),
        y1 = -sin(la) * 0.952 + z1 * 0.305,
        depth = sin(la) * 0.305 + z1 * 0.952;
      const flat = solid ? 1 : 0.7,
        px = X + (x1 * cos(lean) - y1 * sin(lean)) * R * flat,
        py = Y + (x1 * sin(lean) + y1 * cos(lean)) * R * flat,
        near = solid ? smooth(0.02, 0.3, depth) : 1;
      const [ex, ey, out] = spots[i],
        up = ey < 0,
        cx = within(X + ex * cx0, w / 2),
        cy = between(Y + (up ? -1 : 1) * max(abs(ey) * R * 1.15, max(clear, out) + h / 2 + (up ? 20 : 0)) + 10, h / 2 + 10) - 10,
        hue = o.done ? '#8b8b86' : o.kind === 'nest' ? VIOLET : CYAN,
        a = (o.done ? 0.5 : 1) * (0.42 + 0.58 * near);
      if (near > 0.02) {
        // the tie
        const tx = cx - (ex * w) / 2,
          mx = (px + tx) / 2;
        g.globalAlpha = near * (o.done ? 0.35 : 0.85) * smooth(-0.35, 0.1, ((px - X) * ex) / R);
        g.strokeStyle = 'rgba(5,6,10,0.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(mx, cy, tx, cy);
        g.stroke(); g.strokeStyle = hue; g.lineWidth = 1.1; g.stroke(); g.globalAlpha = near * (o.done ? 0.5 : 1);
        g.fillStyle = hue; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.moveTo(px, py - 7); g.lineTo(px + 5.5, py);
        g.lineTo(px, py + 7); g.lineTo(px - 5.5, py); g.closePath(); g.stroke(); g.fill(); g.globalAlpha = 1;
      }
      const t = stamp('site' + o.kind + b.seed + i + round(w), w, h, p => Art.site(p, o.kind, 0, 0, w, b.seed + i, 0));
      put(g, t, cx, cy, a);
      const n = tag([[[o.name + (o.done ? '  \u2713' : ''), o.done ? DIM : TEXT, small ? 12 : 13, 550]]]);
      put(g, n, within(cx, n.w / 2), cy + h / 2 + n.h / 2, o.done ? 0.7 : 1);
      claim(cx, cy, w / 2, h / 2 + 8);
    });
  }
  /** A dock in low orbit, and the boats that go up and down to it.
   *  @param {WorldBody} b @param {Port} port @param {WorldBody} hub @param {number} X @param {number} Y @param {number} R @param {number} light @param {boolean} small @returns {void} */
  function dock(b, port, hub, X, Y, R, light, small) {
    const a = PI * 0.22 + sin(T / 30000) * 0.16,
      r = max(13, R * 0.115),
      x = X + cos(a) * R * 1.2,
      y = Y + sin(a) * R * 1.02,
      gx = X + cos(a + 0.5) * R * 0.78,
      gy = Y + sin(a + 0.5) * R * 0.78;
    g.strokeStyle = fade(LAMP, 0.28); g.lineWidth = 1; g.setLineDash([2, 5]); g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x, gy + R * 0.12, gx, gy); g.stroke(); g.setLineDash([]);
    if (!port.silent)
      for (let i = 0; i < 3 + min(6, port.pop); i++) {
        // tenders
        const u = (T / 6400 + h01(b.seed, i)) % 1,
          p = i & 1 ? 1 - u : u,
          q = 1 - p,
          k = 1.3 + h01(i, 2);
        glow(
          g,
          i & 1 ? '#ffd9a0' : '#bfe6ff',
          q * q * x + 2 * p * q * x + p * p * gx,
          q * q * y + 2 * p * q * (gy + R * 0.12) + p * p * gy,
          k * 3,
          sin(u * PI),
        );
      }
    Art.planet(g, hub, x, y, r, T / 40000, light, { lights: port.silent ? 0 : 1 });
    claim(x, y, r);
    sign(port, x, y, small, r);
  }
  /** What the port calls itself, and what it has: beside the dock, or under it where a panel is in the way.
   *  @param {Port} port @param {number} x @param {number} y @param {boolean} below @param {number} r the dock's own size @returns {void} */
  function sign(port, x, y, below, r) {
    const works = port.works.map(w => glyph(D.WORKS[w].icon)).join(' '),
      rows = /** @type {Run[][]} */ ([
        [[glyph(D.PORTS[port.kind].icon) + ' ' + port.name, port.silent ? '#9184b4' : LAMP, 13, 600]],
      ]);
    if (works) rows.push([[works, '#d9c9a6', 13]]);
    const wide = tag(rows, 0).w; // the dock drifts by about its own size, so leave that much to spare
    if (x + r * 2 + wide > free.x + free.w / 2 - 8) below = true;
    const t = tag(rows, below ? 0.5 : 0),
      w = t.w / 2,
      h = t.h / 2,
      lx = within(below ? x : x + r + 4 + w, w),
      ly = between(below ? y + r + 2 + h : y + r * 0.4, h);
    put(g, t, lx, ly);
    claim(lx, ly, w - 2, h - 2);
  }

  // ==================================================================== frames
  const cut = {
    c: /** @type {HTMLCanvasElement | null} */ (null),
    dir: 0,
    x: 0,
    y: 0,
    to: /** @type {MapHit | null} */ (null),
    dx: 0,
    dy: 0,
  };
  /** @returns {number} the closest anyone can stand back */
  function kmin() {
    return min(KMAX / 2, (0.94 * min(free.w || W, free.h || H)) / box.size);
  }
  /** @returns {number} */
  function kbase() {
    return U.clamp((free.w || W) < 560 ? 4.4 : 5.6, kmin(), KMAX);
  }
  /** Something about the scene changed: note how we are moving, and keep the old picture to dissolve.
   *  @param {State} s @param {View} v @param {string} next @returns {void} */
  function turn(s, v, next) {
    const first = !scene,
      was = level,
      order = { galaxy: 0, system: 1, world: 2 },
      old = Number(scene.split('|')[1] ?? -1);
    cut.dir = Math.sign(order[v.level] - order[was]);
    const at = v.level === 'world' ? found('body', v.body) : found('sys', v.sys);
    cut.x = at?.x ?? free.x;
    cut.y = at?.y ?? free.y;
    cut.to = null;
    cut.dx = cut.dy = 0;
    if (cut.dir < 0) cut.to = was === 'world' ? { kind: 'body', id: v.body } : null;
    if (!cut.dir && v.level === 'system' && old >= 0 && s.systems[old] && s.systems[v.sys]) {
      const a = atan2(s.systems[v.sys].y - s.systems[old].y, s.systems[v.sys].x - s.systems[old].x);
      cut.dx = cos(a);
      cut.dy = sin(a);
    }
    if (!first && !still) {
      const c = cut.c && cut.c.width === cv.width && cut.c.height === cv.height ? cut.c : (cut.c = sheet(cv.width, cv.height)),
        p = pen(c);
      p.globalCompositeOperation = 'copy'; p.drawImage(cv, 0, 0);
    }
    if (!first) changed = now;
    if (v.level === 'galaxy' && was !== 'galaxy') {
      const y = s.systems[v.sys];
      if (y) {
        cam.x = aim.x = y.x;
        cam.y = aim.y = y.y;
      }
      cam.k = aim.k = kbase();
      plate.key = '';
      ghost.c = null;
    }
    Object.assign(room, { x: 0, y: 0, z: 1 });
    Object.assign(roomAim, room);
    level = v.level;
    scene = next;
    push = 1;
    wake.clear();
    sides.clear();
  }
  /** @returns {void} */
  function ease() {
    // Never less than a system needs to be drawn in, even if a panel then covers part of it.
    const w = max(160, W - inset.left - inset.right),
      h = max(160, H - inset.top - inset.bottom),
      x = inset.left + w / 2,
      y = inset.top + h / 2,
      f = free.w ? glide : 1;
    for (const [k, to] of /** @type {Array<[keyof typeof free, number]>} */ ([
      ['x', x],
      ['y', y],
      ['w', w],
      ['h', h],
    ]))
      free[k] = abs(to - free[k]) < 0.4 ? to : free[k] + (to - free[k]) * f;
    // Easing 1/k rather than k keeps the point under the pointer exactly still.
    const done = abs(aim.k / cam.k - 1) < 0.0015 && hypot(aim.x - cam.x, aim.y - cam.y) * cam.k < 0.25;
    if (done) {
      cam.x = aim.x;
      cam.y = aim.y;
      cam.k = aim.k;
    } else {
      cam.x += (aim.x - cam.x) * glide;
      cam.y += (aim.y - cam.y) * glide;
      cam.k = 1 / (1 / cam.k + (1 / aim.k - 1 / cam.k) * glide);
    }
    for (const k of /** @type {Array<keyof typeof room>} */ (['x', 'y', 'z']))
      room[k] = abs(roomAim[k] - room[k]) < 0.001 ? roomAim[k] : room[k] + (roomAim[k] - room[k]) * glide;
  }
  /** @type {ChartApi['draw']} */
  function draw(s, v, time, part, opts) {
    if (!g) return;
    if (!W) resize();
    const dt = U.clamp(time - now, 0, 100);
    now = time;
    still = !opts.motion;
    T = still ? 0 : time;
    loud = opts.contrast;
    frac = U.clamp(part, 0, 1);
    glide = still ? 1 : 1 - exp(-dt / 105);
    if (galaxyOf !== s.systems) {
      // a different galaxy
      galaxyOf = s.systems;
      ix.t = -1;
      ix.seen = 0;
      plate.key = plot.key = '';
      ghost.c = null;
      cloth.key = 0;
      stage = null;
      scene = '';
      log.clear();
      wake.clear();
      sides.clear();
      skies.clear();
      pings.length = routes.length = 0;
      let x0 = 1e9,
        y0 = 1e9,
        x1 = -1e9,
        y1 = -1e9;
      for (const y of s.systems) {
        x0 = min(x0, y.x);
        y0 = min(y0, y.y);
        x1 = max(x1, y.x);
        y1 = max(y1, y.y);
      }
      box.size = max(x1 - x0, y1 - y0) + 60;
      box.x = (x0 + x1 - box.size) / 2;
      box.y = (y0 + y1 - box.size) / 2;
      free.w = 0;
      ease();
      const y = s.systems[v.sys] || s.systems[s.home];
      aim.x = cam.x = y.x;
      aim.y = cam.y = y.y;
      aim.k = cam.k = kbase();
      level = v.level;
    }
    const y = s.systems[v.level === 'world' && v.body >= 0 ? v.body >> 4 : v.sys] || s.systems[s.home],
      b = v.level === 'world' && v.body >= 0 ? y.bodies[v.body & 15] : null,
      now3 = v.level === 'galaxy' ? 'galaxy' : b ? 'world' : 'system';
    const next = now3 + '|' + (now3 === 'galaxy' ? -1 : y.id) + '|' + (b ? b.id : -1);
    if (next !== scene) turn(s, v, next);
    ease();
    for (const p of pings) if (p.t < 0) p.t = now;
    while (pings.length && now - pings[0].t > 950) pings.shift();
    nHits = 0;
    const u = still ? 1 : U.clamp((now - changed) / FADE, 0, 1),
      e = 1 - (1 - u) ** 3;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.imageSmoothingQuality = 'medium'; g.fillStyle = INK; g.fillRect(0, 0, W, H);
    if (now3 !== 'galaxy') heavens(s, y, b ? 1 : 0);
    if (u < 1) {
      const k = cut.dir > 0 ? U.lerp(0.42, 1, e) : cut.dir < 0 ? U.lerp(1.7, 1, e) : 1,
        far = (1 - e) * 260;
      g.translate(free.x + cut.dx * far, free.y + cut.dy * far); g.scale(k, k); g.translate(-free.x, -free.y);
    }
    if (now3 === 'galaxy') galaxy(s, v);
    else if (b) world(s, v, y, b);
    else system(s, v, y);
    if (u < 1 && cut.c) {
      // the scene we left, falling past us or away from us
      const to = cut.to && api.screen(cut.to),
        k = cut.dir > 0 ? 1 + e * 2.6 : cut.dir < 0 ? 1 - e * 0.82 : 1,
        ax = cut.dir > 0 ? cut.x : free.x,
        ay = cut.dir > 0 ? cut.y : free.y;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalAlpha = (1 - e) ** 1.2;
      g.translate(U.lerp(ax, to ? to.x : free.x, e) - cut.dx * e * 260, U.lerp(ay, to ? to.y : free.y, e) - cut.dy * e * 260);
      g.scale(k, k); g.drawImage(cut.c, -ax, -ay, W, H); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalAlpha = 1;
    }
  }

  // ==================================================================== seams
  /** @returns {void} */
  function resize() {
    if (!cv) return;
    const r = cv.getBoundingClientRect(),
      w = round(r.width || innerWidth),
      h = round(r.height || innerHeight),
      d = U.clamp(devicePixelRatio || 1, 1, 2);
    if (w === W && h === H && d === dpr && cv.width === round(w * d)) return;
    W = w;
    H = h;
    dpr = d;
    cv.width = round(w * d);
    cv.height = round(h * d);
    plate = blank();
    ghost = blank();
    young.length = 0;
    blend.c = cut.c = null;
    changed = -1e9;
    stage = null;
    free.w = 0;
    stamps.clear();
    skies.clear();
  }
  const RANK = { ship: 0, craft: 1, body: 2, sys: 3 };
  /** @type {ChartApi} */
  const api = {
    init(canvas) {
      cv = canvas;
      g = /** @type {G} */ (canvas.getContext('2d', { alpha: false }));
      W = 0;
      resize();
    },
    resize,
    draw,
    pick(x, y, slop = 6) {
      // What the pointer is truly on beats what it is merely near; then ships, craft, worlds, stars.
      for (const near of [0, slop]) {
        let best = null,
          rank = 9,
          dist = 1e9;
        for (let i = 0; i < nHits; i++) {
          const h = hits[i],
            d = hypot(h.x - x, h.y - y),
            k = level === 'galaxy' && h.kind === 'craft' ? 4 : RANK[h.kind];
          if (d <= h.r + near && (k < rank || (k === rank && d < dist))) {
            best = h;
            rank = k;
            dist = d;
          }
        }
        if (best) return { kind: best.kind, id: best.id };
      }
      return null;
    },
    pan(dx, dy) {
      if (level === 'galaxy') {
        aim.x = U.clamp(cam.x - dx / cam.k, box.x, box.x + box.size);
        aim.y = U.clamp(cam.y - dy / cam.k, box.y, box.y + box.size);
        cam.x = aim.x;
        cam.y = aim.y;
        aim.k = cam.k;
      } else {
        const m = room.z * min(free.w, free.h) * 0.5;
        room.x = roomAim.x = U.clamp(room.x + dx, -m, m);
        room.y = roomAim.y = U.clamp(room.y + dy, -m, m);
      }
    },
    zoom(factor, x, y) {
      const map = level === 'galaxy',
        at = map ? aim.k : roomAim.z,
        lo = map ? kmin() : 0.72,
        hi = map ? KMAX : level === 'system' ? 2.8 : 1.9,
        to = U.clamp(at * factor, lo, hi);
      if (map) {
        const wx = aim.x + (x - free.x) / aim.k,
          wy = aim.y + (y - free.y) / aim.k;
        aim.x = wx - (x - free.x) / to;
        aim.y = wy - (y - free.y) / to;
        aim.k = to;
      } else {
        const f = to / at;
        roomAim.x = (x - free.x) * (1 - f) + roomAim.x * f;
        roomAim.y = (y - free.y) * (1 - f) + roomAim.y * f;
        roomAim.z = to;
        if (to <= 1) {
          roomAim.x *= 0.7;
          roomAim.y *= 0.7;
        }
      }
      if (abs(at * factor - to) < 1e-6) {
        push = 1;
        return null;
      }
      push *= (factor * at) / to; // leaning on the limit
      if (now - changed < 500) {
        push = 1;
        return null;
      } // a long scroll should not fall through two levels
      if (push > 1.22 && level !== 'world') {
        const p = api.pick(x, y, map ? 60 : 36);
        if (p && (p.kind === 'sys' || p.kind === 'body') && (map || p.kind === 'body')) {
          push = 1;
          return 'in';
        }
      }
      if (push < 0.82 && !map) {
        push = 1;
        return 'out';
      }
      push = U.clamp(push, 0.7, 1.4);
      return null;
    },
    focus(s, v, reset) {
      if (v.level === 'galaxy') {
        const y = s.systems[v.sys];
        if (y) {
          aim.x = y.x;
          aim.y = y.y;
        }
        if (reset) aim.k = kbase();
      } // nothing chosen: stay put
      else {
        roomAim.x = roomAim.y = 0;
        if (reset) roomAim.z = 1;
      }
    },
    insets(i) {
      Object.assign(inset, i);
    },
    screen(p) {
      const h = found(p.kind, p.id) || (p.kind === 'body' ? found('sys', p.id >> 4) : null);
      return h ? { x: h.x, y: h.y, r: h.r } : null;
    },
    ping(sys, tone) {
      if (galaxyOf && sys >= 0) {
        pings.push({ sys, tone, t: -1 });
        if (pings.length > 10) pings.shift();
      }
    },
  };
  return api;
})();

// @ts-check
/* STARWEFT art.js - every picture in the game, drawn by hand in Canvas 2D.
   No assets, no dependencies, no Math.random: a seed in, a drawing out.

   Conventions
   - (x, y) is always the centre of the thing drawn, in the caller's units.
     ship/craft/critter: `size` is the longest side. site: `size` is the width
     and the scene is size / SITE_ASPECT tall. Moons are the caller's job.
   - `now` is milliseconds and only ever drives idle motion.
   - planet() and star() read the context's transform, so spheres are resampled
     at device resolution whatever the DPR.
   - portrait/tapestry/postcard own their canvas and treat width/height as pixels.

   How a planet works: a painter (PAINT[type]) fills an equirect texture with
   albedo, slope, glow and city lights. shade() looks each disc pixel up through
   a precomputed sphere lens and lights it. Textures come in tiers; the fine
   ones are painted a few milliseconds at a time across frames. */

/** @type {ArtApi} */
const Art = (() => {
  'use strict';

  /** @typedef {CanvasRenderingContext2D} G */
  /** @typedef {[number, number, number]} RGB */

  const { sin, cos, abs, min, max, floor, sqrt, PI, imul, atan2, hypot, exp, pow, ceil, round, sign } = Math;
  const TAU = PI * 2;
  const INK = '226,232,240';
  const SITE_ASPECT = 2.2;

  // ------------------------------------------------------------------- seeds

  /** Any number to a well-mixed uint32. @param {number} n */
  function mix32(n) {
    let a = (floor(n) ^ floor((n - floor(n)) * 1e9)) | 0;
    a = imul(a ^ (a >>> 16), 0x45d9f3b);
    a = imul(a ^ (a >>> 16), 0x45d9f3b);
    return (a ^ (a >>> 16)) >>> 0;
  }
  /** Mulberry32 stream. @param {number} seed @returns {() => number} */
  function stream(seed) {
    let s = mix32(seed);
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = imul(s ^ (s >>> 15), s | 1);
      t ^= t + imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** @param {string} str */
  function hashText(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  /** One-off hash of two numbers, 0..1. @param {number} a @param {number} [b] */
  const h01 = (a, b = 0) => mix32(imul(a | 0, 73856093) ^ imul((b | 0) + 17, 19349663)) / 4294967296;
  /** @param {number} v @param {number} a @param {number} b */
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  /** @param {number} a @param {number} b @param {number} t */
  const lerp = (a, b, t) => a + (b - a) * t;
  /** @param {number} a @param {number} b @param {number} v */
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };

  // ------------------------------------------------------------------- noise

  const PERM = new Uint8Array(512),
    LATT = new Float32Array(256);
  {
    const r = stream(90210);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = floor(r() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
    for (let i = 0; i < 256; i++) LATT[i] = r() * 2 - 1;
  }
  /** 3D value noise, -1..1. @param {number} x @param {number} y @param {number} z */
  function noise(x, y, z) {
    const X = floor(x),
      Y = floor(y),
      Z = floor(z);
    let u = x - X,
      v = y - Y,
      w = z - Z;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    w = w * w * (3 - 2 * w);
    const xi = X & 255,
      yi = Y & 255,
      z0 = Z & 255,
      z1 = (Z + 1) & 255;
    const a = PERM[xi],
      b = PERM[xi + 1];
    const aa = PERM[a + yi],
      ab = PERM[a + yi + 1],
      ba = PERM[b + yi],
      bb = PERM[b + yi + 1];
    const l0 = LATT[PERM[aa + z0]],
      l1 = LATT[PERM[ba + z0]],
      l2 = LATT[PERM[ab + z0]],
      l3 = LATT[PERM[bb + z0]];
    const h0 = LATT[PERM[aa + z1]],
      h1 = LATT[PERM[ba + z1]],
      h2 = LATT[PERM[ab + z1]],
      h3 = LATT[PERM[bb + z1]];
    const p0 = l0 + (l1 - l0) * u,
      p1 = l2 + (l3 - l2) * u,
      q0 = h0 + (h1 - h0) * u,
      q1 = h2 + (h3 - h2) * u;
    const p = p0 + (p1 - p0) * v,
      q = q0 + (q1 - q0) * v;
    return p + (q - p) * w;
  }
  /** Fractal noise, roughly -1..1. Axes swap each octave so the lattice never lines up.
   *  @param {number} x @param {number} y @param {number} z @param {number} oct */
  function fbm(x, y, z, oct) {
    let s = 0,
      a = 0.56;
    for (let i = 0; i < oct; i++) {
      s += a * noise(x, y, z);
      a *= 0.5;
      const t = x * 2.03 + 11.3;
      x = y * 2.01 + 5.7;
      y = z * 2.02 + 19.1;
      z = t;
    }
    return s;
  }

  // ------------------------------------------------------------------ colour

  /** @param {string} hex @returns {RGB} */
  function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  /** @param {number} h @param {number} s @param {number} l @returns {RGB} */
  function hslRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    const a = s * min(l, 1 - l);
    /** @param {number} n */
    const f = n => {
      const k = (n + h / 30) % 12;
      return round(255 * (l - a * max(-1, min(k - 3, 9 - k, 1))));
    };
    return [f(0), f(8), f(4)];
  }
  /** @param {number} h @param {number} s @param {number} l @param {number} [a] */
  const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(1)},${s.toFixed(1)}%,${l.toFixed(1)}%,${a.toFixed(3)})`;
  /** @param {RGB} c @param {number} [a] */
  const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`;
  /** @param {number} a */
  const ink = a => `rgba(${INK},${a.toFixed(3)})`;
  /** @param {RGB} a @param {RGB} b @param {number} t @returns {RGB} */
  const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  /** A 256-entry colour ramp. @param {Array<[number, string]>} stops */
  function ramp(stops) {
    const out = new Float32Array(768);
    let k = 0;
    const cs = stops.map(s => rgb(s[1]));
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
      const f = clamp((t - stops[k][0]) / (stops[k + 1][0] - stops[k][0] || 1), 0, 1);
      for (let c = 0; c < 3; c++) out[i * 3 + c] = lerp(cs[k][c], cs[k + 1][c], f);
    }
    return out;
  }

  // ---------------------------------------------------------------- canvases

  /** @param {number} w @param {number} h @returns {HTMLCanvasElement} */
  function sheet(w, h) {
    const c = document.createElement('canvas');
    c.width = max(1, round(w)); c.height = max(1, round(h));
    return c;
  }
  /** @param {HTMLCanvasElement} c @param {boolean} [cpu] @returns {G} */
  const pen = (c, cpu) => /** @type {G} */ (c.getContext('2d', cpu ? { willReadFrequently: true } : undefined));
  /** Pixels to write, plus the way to put them on a sheet. @param {number} w @param {number} h */
  function pixels(w, h) {
    const c = sheet(w, h),
      g = pen(c, true),
      im = g.createImageData(w, h);
    const data = im && im.data ? im.data : new Uint8ClampedArray(w * h * 4);
    return {
      c,
      g,
      im,
      data,
      u32: new Uint32Array(data.buffer),
      put: () => {
        g.putImageData(im, 0, 0);
        return c;
      },
    };
  }
  /** Bounded cache: oldest use falls out first. @template T @param {number} cap */
  function lru(cap) {
    /** @type {Map<string, T>} */
    const m = new Map();
    return {
      /** @param {string} k @param {() => T} make @returns {T} */
      get(k, make) {
        let v = m.get(k);
        if (v !== undefined) {
          m.delete(k);
          m.set(k, v);
          return v;
        }
        v = make();
        m.set(k, v);
        if (m.size > cap) m.delete(/** @type {string} */ (m.keys().next().value));
        return v;
      },
      /** @param {string} k */
      peek(k) {
        return m.get(k);
      },
      clear() {
        m.clear();
      },
    };
  }
  /** Device pixels per user unit. @param {G} g */
  function deviceScale(g) {
    const t = g.getTransform && g.getTransform();
    return t && t.a !== undefined ? clamp(hypot(t.a, t.b) || 1, 0.25, 8) : 1;
  }
  /** Radial glow sprite with a soft exponential shoulder. */
  const glows = /** @type {ReturnType<typeof lru<HTMLCanvasElement>>} */ (lru(80));
  /** @param {RGB} c @param {number} [tight] bigger = tighter core */
  function glowSprite(c, tight = 4) {
    return glows.get(c.join() + '/' + tight, () => {
      const s = sheet(128, 128),
        g = pen(s),
        gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      const end = exp(-tight);
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        gr.addColorStop(t, css(c, max(0, (exp(-tight * t) - end) / (1 - end))));
      }
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      return s;
    });
  }
  /** @param {G} g @param {RGB} c @param {number} x @param {number} y @param {number} r @param {number} a @param {number} [tight] */
  function glow(g, c, x, y, r, a, tight) {
    if (a <= 0.004 || r <= 0) return;
    const was = g.globalAlpha;
    g.globalAlpha = was * min(1, a); g.drawImage(glowSprite(c, tight), x - r, y - r, r * 2, r * 2); g.globalAlpha = was;
  }

  // =================================================================== planets

  /** A texture tier: k = log2(width). col is RGB + gloss, aux is slope-u, slope-v, glow, city.
   *  @typedef {{ k: number, w: number, h: number, col: Uint32Array, aux: Uint32Array, H: Float32Array | null, E: Uint8Array | null, C: Uint8Array | null,
   *    y: number, stage: number, ci: number, pits: Pit[], paint: Painter, done: boolean }} Tex */
  /** @typedef {{ x: number, y: number, z: number, a: number, d: number, ray: number }} Pit */
  /** A painter writes one texel into the o* registers. @typedef {(x: number, y: number, z: number, lat: number) => void} Painter */
  /** @typedef {{ atm: string, rim: number, haze: number, dusk: number, amb: number, gain: number, bump: number, spec?: number, glow?: Array<[number, string]>, halo: number, dot: string }} Look */

  /** @type {Record<string, Look>} */
  const LOOK = {
    molten: {
      atm: '#ff5a24',
      rim: 0.75,
      haze: 0.05,
      dusk: 0,
      amb: 0.05,
      gain: 1.05,
      bump: 1.0,
      halo: 0.55,
      dot: '#c2532a',
      glow: [
        [0, '#000000'],
        [0.25, '#5a0f02'],
        [0.55, '#ff4a0c'],
        [0.8, '#ffa53a'],
        [1, '#fff0b8'],
      ],
    },
    barren: { atm: '#8f8a86', rim: 0.1, haze: 0, dusk: 0, amb: 0.03, gain: 1.2, bump: 1.5, halo: 0, dot: '#8d8781' },
    desert: { atm: '#f0b070', rim: 0.7, haze: 0.05, dusk: 0.35, amb: 0.04, gain: 1.12, bump: 1.0, halo: 0.45, dot: '#c98a52' },
    terran: {
      atm: '#6fb4ff',
      rim: 1.0,
      haze: 0.09,
      dusk: 0.6,
      amb: 0.04,
      gain: 1.15,
      bump: 0.78,
      spec: 0.6,
      halo: 0.9,
      dot: '#5d93b8',
    },
    ocean: {
      atm: '#58c4f0',
      rim: 1.05,
      haze: 0.1,
      dusk: 0.45,
      amb: 0.045,
      gain: 1.1,
      bump: 0.6,
      spec: 0.6,
      halo: 0.95,
      dot: '#2f87b0',
    },
    jungle: {
      atm: '#a6e08a',
      rim: 0.9,
      haze: 0.1,
      dusk: 0.4,
      amb: 0.045,
      gain: 1.15,
      bump: 1.1,
      spec: 0.5,
      halo: 0.75,
      dot: '#4d9648',
    },
    tundra: {
      atm: '#b9d4e6',
      rim: 0.75,
      haze: 0.06,
      dusk: 0.35,
      amb: 0.045,
      gain: 1.05,
      bump: 1.0,
      spec: 0.35,
      halo: 0.55,
      dot: '#9aada8',
    },
    ice: {
      atm: '#c2ecff',
      rim: 0.5,
      haze: 0.04,
      dusk: 0.1,
      amb: 0.06,
      gain: 1.0,
      bump: 0.9,
      spec: 0.45,
      halo: 0.35,
      dot: '#cfe6f0',
    },
    toxic: { atm: '#d8e04a', rim: 1.0, haze: 0.16, dusk: 0.2, amb: 0.06, gain: 1.05, bump: 0.35, halo: 1.0, dot: '#b9b23a' },
    carbon: {
      atm: '#93a0ba',
      rim: 0.55,
      haze: 0.02,
      dusk: 0,
      amb: 0.03,
      gain: 1.5,
      bump: 1.5,
      spec: 1.3,
      halo: 0.12,
      dot: '#474c5a',
    },
    crystal: {
      atm: '#c9a0ff',
      rim: 0.8,
      haze: 0.05,
      dusk: 0,
      amb: 0.09,
      gain: 1.05,
      bump: 1.4,
      spec: 0.7,
      halo: 0.6,
      dot: '#a07fe0',
      glow: [
        [0, '#000000'],
        [0.5, '#4a1f8f'],
        [1, '#d8b0ff'],
      ],
    },
    gas: { atm: '#ffd9a0', rim: 0.6, haze: 0.06, dusk: 0.3, amb: 0.045, gain: 1.12, bump: 0.35, halo: 0.45, dot: '#cda278' },
    icegiant: { atm: '#9af0ff', rim: 1.0, haze: 0.12, dusk: 0.05, amb: 0.055, gain: 1.05, bump: 0.2, halo: 0.8, dot: '#63b4c8' },
  };
  /** Extra tint for giants whose palette is seeded. @type {Record<string, string>} */
  const GAS_ATM = { cream: '#ffd9a0', gold: '#ffe08a', rose: '#ffa0b8', teal: '#9adfd0', umber: '#ffb070' };

  // Painter output registers. One texel at a time, no allocation.
  let oR = 0,
    oG = 0,
    oB = 0,
    oH = 0,
    oS = 0,
    oE = 0,
    oC = 0;
  /** per-texel white noise for the texel being painted, 0..1 */
  let grit = 0;

  /** @param {Float32Array} l @param {number} t */
  function ink3(l, t) {
    const i = (t <= 0 ? 0 : t >= 1 ? 255 : (t * 255) | 0) * 3;
    oR = l[i];
    oG = l[i + 1];
    oB = l[i + 2];
  }
  /** @param {number} r @param {number} g @param {number} b @param {number} t */
  function wash(r, g, b, t) {
    oR += (r - oR) * t;
    oG += (g - oG) * t;
    oB += (b - oB) * t;
  }
  /** @param {number} k */
  function dim(k) {
    oR *= k;
    oG *= k;
    oB *= k;
  }

  /** Uniform point on the sphere. @param {() => number} r @returns {[number, number, number]} */
  function onSphere(r) {
    const y = r() * 2 - 1,
      a = r() * TAU,
      q = sqrt(1 - y * y);
    return [q * cos(a), y, q * sin(a)];
  }

  /** Storms that wind the weather around themselves. Returns a warp that moves
   *  (wx, wy, wz) and reports how deep into a storm the point is.
   *  @param {() => number} r @param {number} n @param {number} size @param {number} twist @param {number} latMax */
  function cyclones(r, n, size, twist, latMax) {
    const cs = Array.from({ length: n }, () => {
      const y = (0.12 + r() * latMax) * (r() < 0.5 ? -1 : 1),
        a = r() * TAU,
        q = sqrt(1 - y * y),
        s = size * (0.6 + r() * 0.7);
      return { x: q * cos(a), y, z: q * sin(a), c: cos(s), s, t: twist * (y > 0 ? 1 : -1) };
    });
    const out = { x: 0, y: 0, z: 0, d: 0 };
    return (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => {
      out.x = x;
      out.y = y;
      out.z = z;
      out.d = 0;
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i],
          dt = x * c.x + y * c.y + z * c.z;
        if (dt < c.c) continue;
        const d = 1 - Math.acos(min(1, dt)) / c.s,
          a = c.t * d * d,
          ca = cos(a),
          sa = sin(a),
          k = dt * (1 - ca);
        // Rodrigues: spin the sample point about the storm's axis
        out.x = x * ca + (c.y * z - c.z * y) * sa + c.x * k;
        out.y = y * ca + (c.z * x - c.x * z) * sa + c.y * k;
        out.z = z * ca + (c.x * y - c.y * x) * sa + c.z * k;
        out.d = d;
      }
      return out;
    };
  }

  /** @type {Record<string, (r: () => number, oct: number) => Painter>} */
  const PAINT = {
    molten(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90;
      const crust = ramp([
        [0, '#0c0707'],
        [0.45, '#241512'],
        [0.8, '#4a2c22'],
        [1, '#6e4434'],
      ]);
      return (x, y, z) => {
        const q = noise(x * 2.3 + oz, y * 2.3 + ox, z * 2.3 + oy);
        const n = fbm(x * 1.7 + ox + q * 0.3, y * 1.7 + oy, z * 1.7 + oz + q * 0.3, oct);
        const m = fbm(x * 4.3 + oy + q * 0.5, y * 4.3 + oz, z * 4.3 + ox - q * 0.4, max(2, oct - 1));
        const big = 1 - smooth(0, 0.075, abs(n + 0.03)),
          fine = (1 - smooth(0, 0.06, abs(m))) * smooth(0.25, -0.2, n);
        const sea = smooth(-0.24, -0.42, n) * (0.55 + 0.45 * smooth(-0.1, 0.25, abs(m)));
        const heat = min(1, max(big, fine * 0.72, sea * 0.95));
        ink3(crust, 0.42 + n * 0.8 + m * 0.35);
        wash(150, 40, 14, heat * 0.8);
        oH = n * 0.5 + m * 0.12 - heat * 0.07;
        oE = heat * heat * (0.75 + 0.25 * q);
        oS = 0;
        oC = grit > 0.988 && heat < 0.1 ? 0.6 : 0;
      };
    },
    barren(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        warm = r();
      const l = ramp(
        warm < 0.5
          ? [
              [0, '#3a3634'],
              [0.45, '#726c68'],
              [0.75, '#9d968f'],
              [1, '#cfc7bd'],
            ]
          : [
              [0, '#3f342f'],
              [0.45, '#7d6a5e'],
              [0.75, '#a8968a'],
              [1, '#d6c9bb'],
            ],
      );
      return (x, y, z) => {
        const n = fbm(x * 1.5 + ox, y * 1.5 + oy, z * 1.5 + oz, oct),
          m = noise(x * 1.1 + oz, y * 1.1 + ox, z * 1.1 + oy);
        ink3(l, 0.5 + n * 0.5 - smooth(0, 0.5, m) * 0.3 + (grit - 0.5) * 0.05);
        oH = n * 0.42;
        oE = 0;
        oS = 0;
        oC = grit > 0.986 && m > -0.1 ? 0.8 : 0;
      };
    },
    desert(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        red = r();
      const l = ramp(
        red < 0.5
          ? [
              [0, '#54301d'],
              [0.3, '#96592f'],
              [0.6, '#cf9152'],
              [0.85, '#eac58b'],
              [1, '#f8e4bd'],
            ]
          : [
              [0, '#4d2418'],
              [0.3, '#93432a'],
              [0.6, '#c96f42'],
              [0.85, '#e6a877'],
              [1, '#f6d6b0'],
            ],
      );
      return (x, y, z, lat) => {
        const q = fbm(x * 1.3 + ox, y * 2.2 + oy, z * 1.3 + oz, 3);
        const n = fbm(x * 1.8 + oy + q, y * 3.2 + oz, z * 1.8 + ox - q, oct);
        const erg = smooth(-0.05, 0.3, q),
          dune = 1 - abs(sin(lat * 46 + q * 13 + n * 3.5));
        const mesa = smooth(0.16, 0.2, n) * 0.5 + smooth(0.3, 0.33, n) * 0.5;
        const wadi = 1 - smooth(0, 0.035, abs(noise(x * 1.6 + oz + n * 0.8, y * 1.6 + n * 0.5, z * 1.6 + oy)));
        ink3(l, 0.52 + q * 0.5 + n * 0.28 - mesa * 0.2 + erg * (dune - 0.5) * 0.2 - wadi * 0.32);
        const cap = smooth(0.92, 0.97, abs(sin(lat)) + n * 0.05);
        wash(246, 238, 226, cap * 0.85);
        oH = n * 0.2 + mesa * 0.09 + erg * dune * 0.016 - wadi * 0.09;
        oE = 0;
        oS = 0;
        oC = grit > 0.965 && (wadi > 0.3 || n > 0.22) ? 0.9 : 0;
      };
    },
    terran(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        bias = -0.04 + r() * 0.12,
        capAt = 0.84 + r() * 0.08;
      const sea = ramp([
        [0, '#0b2c52'],
        [0.6, '#14507d'],
        [0.9, '#2a83a6'],
        [1, '#5fbdc4'],
      ]);
      const land = ramp([
        [0, '#cdb983'],
        [0.1, '#6d8c4a'],
        [0.35, '#3c6d3a'],
        [0.62, '#6f7046'],
        [0.8, '#8a7a62'],
        [1, '#f4f2ee'],
      ]);
      const dry = ramp([
        [0, '#dcc68f'],
        [0.3, '#c69c5c'],
        [0.7, '#a0754a'],
        [1, '#e8ddcb'],
      ]);
      const spin = cyclones(r, 4, 0.34, 3.2, 0.5);
      return (x, y, z, lat) => {
        const q = noise(x * 1.7 + oz, y * 1.7 + oy, z * 1.7 + ox);
        const n = fbm(x * 1.35 + ox + q * 0.35, y * 1.35 + oy + q * 0.2, z * 1.35 + oz, oct) + bias;
        const al = abs(sin(lat)),
          wet = noise(x * 2.1 + oy, y * 2.1 + ox, z * 2.1 + oz);
        let isLand = 0;
        if (n < 0) {
          ink3(sea, 1 + n * 3.2);
          oH = 0;
          oS = 1;
        } else {
          isLand = 1;
          const e = n * 2.2;
          ink3(land, e + 0.03);
          const arid = smooth(0.42, 0.12, abs(al - 0.33) * 2.2) * smooth(-0.15, 0.3, wet);
          if (arid > 0) {
            const a = oR,
              b = oG,
              c = oB;
            ink3(dry, e * 0.9);
            wash(a, b, c, 1 - arid);
          }
          wash(120, 128, 112, smooth(0.62, 0.86, al) * 0.6);
          oH = n * 0.5 + max(0, n - 0.18) * 0.7;
          oS = 0;
        }
        const cap = smooth(capAt, capAt + 0.05, al + n * 0.12 + q * 0.03);
        wash(240, 246, 250, cap);
        oS *= 1 - cap * 0.7;
        const s = spin(x, y, z);
        const w = noise(s.x * 1.5 + ox, s.y * 2.4 + oz, s.z * 1.5 + oy);
        const c = fbm(s.x * 2.3 + oy + w * 0.8, s.y * 4.0 + ox, s.z * 2.3 + oz + w * 0.8, max(3, oct - 1));
        const cloud = smooth(0.02, 0.42, c + s.d * 0.42 - 0.03) * 0.92;
        wash(250, 252, 255, cloud);
        oS *= 1 - cloud;
        oH += cloud * 0.02;
        oE = 0;
        oC = isLand && cap < 0.2 ? cityLight(x, y, z, ox, n < 0.09 ? 0.16 : 0) * (1 - cloud * 0.75) : 0;
      };
    },
    ocean(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        hue = r();
      const sea = ramp(
        hue < 0.5
          ? [
              [0, '#06234a'],
              [0.45, '#0d4a7c'],
              [0.72, '#1878a4'],
              [0.88, '#38b0bf'],
              [1, '#a4e6d6'],
            ]
          : [
              [0, '#052c42'],
              [0.45, '#0b5a72'],
              [0.72, '#169095'],
              [0.88, '#45c3b4'],
              [1, '#c2efd6'],
            ],
      );
      const spin = cyclones(r, 6, 0.46, 5.2, 0.62);
      return (x, y, z, lat) => {
        const q = noise(x * 1.4 + oz, y * 1.4 + oy, z * 1.4 + ox);
        const n = fbm(x * 1.7 + ox + q * 0.5, y * 1.7 + oy, z * 1.7 + oz, oct);
        ink3(sea, 0.44 + n * 0.75);
        oS = 1;
        oH = 0;
        oC = 0;
        const isle = smooth(0.45, 0.48, n);
        if (isle > 0) {
          wash(214, 200, 150, isle);
          wash(74, 122, 70, smooth(0.49, 0.53, n));
          oS = 1 - isle;
          oH = (n - 0.45) * 0.8;
          oC = isle * (grit > 0.6 ? 1 : 0.1);
        } else if (grit > 0.9965 && n > 0.2) oC = 0.9; // lamp-lit rafts
        const s = spin(x, y, z);
        const w = noise(s.x * 1.3 + oy, s.y * 2.0 + oz, s.z * 1.3 + ox);
        const c = fbm(s.x * 1.9 + oy + w, s.y * 4.6 + ox, s.z * 1.9 + oz - w * 0.6, max(3, oct - 1));
        const eye = s.d > 0.93 ? 1 - smooth(0.93, 0.97, s.d) : 1;
        const cloud = smooth(-0.02, 0.4, c + s.d * 0.62 - 0.08) * 0.95 * eye;
        wash(247, 252, 255, cloud);
        oS *= 1 - cloud;
        oH += cloud * 0.03;
        oC *= 1 - cloud * 0.6;
        const cap = smooth(0.95, 0.98, abs(sin(lat)) + n * 0.03);
        wash(236, 246, 252, cap);
        oS *= 1 - cap;
        oE = 0;
      };
    },
    jungle(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        bloom = r() < 0.5 ? rgb('#d4569a') : rgb('#e8a23c');
      const l = ramp([
        [0, '#0b2a18'],
        [0.35, '#1b5429'],
        [0.6, '#37812f'],
        [0.82, '#7bae3c'],
        [1, '#d0dd72'],
      ]);
      return (x, y, z) => {
        const q = fbm(x * 1.2 + oz, y * 1.2 + oy, z * 1.2 + ox, 3);
        const n = fbm(x * 1.9 + ox + q * 0.6, y * 1.9 + oy, z * 1.9 + oz + q * 0.6, oct);
        const tuft = noise(x * 21 + oy, y * 21 + oz, z * 21 + ox);
        const river =
          1 - smooth(0.004, 0.026, abs(noise(x * 2.4 + oy + n * 0.9, y * 2.4 + ox + q * 0.8, z * 2.4 + oz + n * 0.6)));
        const lake = smooth(-0.3, -0.35, n + q * 0.4);
        ink3(l, 0.46 + n * 0.75 + tuft * 0.11);
        const fl = smooth(0.42, 0.62, noise(x * 5.3 + ox, y * 5.3 + oz, z * 5.3 + oy)) * smooth(0, 0.4, tuft + 0.1);
        wash(bloom[0], bloom[1], bloom[2], fl * 0.8);
        const wet = max(river * 0.9, lake);
        wash(18, 92, 98, wet);
        wash(70, 170, 150, lake * smooth(-0.36, -0.31, n + q * 0.4) * 0.7);
        const mist = smooth(0.12, 0.55, fbm(x * 1.6 + oz, y * 4.4 + ox, z * 1.6 + oy + q, max(3, oct - 1)));
        wash(226, 240, 214, mist * 0.62);
        oH = n * 0.34 + tuft * 0.02 - wet * 0.04 + mist * 0.02;
        oS = wet * (1 - mist);
        oE = 0;
        oC = river > 0.02 && river < 0.9 && grit > 0.72 ? 0.9 : grit > 0.992 ? 0.6 : 0;
      };
    },
    tundra(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90;
      const l = ramp([
        [0, '#3a4746'],
        [0.3, '#66746c'],
        [0.55, '#8f9483'],
        [0.78, '#a89a7c'],
        [1, '#cfc8b4'],
      ]);
      return (x, y, z, lat) => {
        const q = noise(x * 1.6 + oz, y * 1.6 + oy, z * 1.6 + ox);
        const n = fbm(x * 1.7 + ox + q * 0.4, y * 1.7 + oy, z * 1.7 + oz, oct),
          m = noise(x * 6 + oy, y * 6 + ox, z * 6 + oz);
        ink3(l, 0.5 + n * 0.7 + m * 0.06);
        wash(150, 84, 52, smooth(0.12, 0.42, q) * smooth(0.25, 0, abs(n)) * 0.55); // rust lichen
        const lake = smooth(-0.2, -0.24, n),
          al = abs(sin(lat));
        wash(88, 128, 148, lake);
        wash(190, 214, 222, lake * smooth(0, 0.3, m) * 0.6);
        const snow = smooth(0.5, 0.74, al + n * 0.42 + q * 0.12);
        wash(234, 241, 245, snow);
        const thin = smooth(0.24, 0.36, n) * 0.7;
        wash(228, 236, 240, thin);
        oH = n * 0.38 + m * 0.012;
        oS = lake * (1 - snow);
        oE = 0;
        oC = snow < 0.3 && lake < 0.2 && al < 0.6 ? cityLight(x, y, z, oy, -0.08) : 0;
      };
    },
    ice(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        rust = r() < 0.6 ? rgb('#8d5a44') : rgb('#3d7fa8');
      const l = ramp([
        [0, '#7fa9bf'],
        [0.35, '#b2d2df'],
        [0.65, '#dcecf1'],
        [1, '#fbffff'],
      ]);
      const cuts = Array.from({ length: 13 }, () => {
        const [a, b, c] = onSphere(r);
        return { a, b, c, o: (r() - 0.5) * 1.2, w: 0.006 + r() * 0.012, s: 0.5 + r() * 0.5 };
      });
      return (x, y, z) => {
        const q = fbm(x * 2.6 + ox, y * 2.6 + oy, z * 2.6 + oz, 3),
          n = fbm(x * 1.6 + oy, y * 1.6 + oz, z * 1.6 + ox, oct);
        ink3(l, 0.62 + n * 0.6);
        let cut = 0,
          ridge = 0;
        for (let i = 0; i < cuts.length; i++) {
          const c = cuts[i],
            d = abs(x * c.a + y * c.b + z * c.c + c.o + q * 0.13);
          if (d < c.w * 3.4) {
            cut = max(cut, (1 - smooth(c.w * 0.5, c.w * 1.3, d)) * c.s);
            ridge = max(ridge, (1 - smooth(c.w * 1.3, c.w * 3.4, d)) * c.s);
          }
        }
        const web = 1 - smooth(0, 0.022, abs(noise(x * 5.2 + oz + q, y * 5.2 + ox, z * 5.2 + oy + q)));
        const cha = smooth(0.18, 0.4, n) * smooth(0, 0.3, q);
        wash(rust[0], rust[1], rust[2], min(0.85, ridge * 0.34 + cut * 0.55 + web * 0.26 + cha * 0.3));
        oH = n * 0.13 + ridge * 0.035 - cut * 0.05 - web * 0.012;
        oS = 0.55 * (1 - cut);
        oE = 0;
        oC = grit > 0.994 ? 0.7 : cut > 0.2 && grit > 0.93 ? 0.8 : 0;
      };
    },
    toxic(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        green = r();
      const l = ramp(
        green < 0.5
          ? [
              [0, '#2f3210'],
              [0.3, '#6d6d1c'],
              [0.55, '#a9a32c'],
              [0.78, '#d9d25a'],
              [1, '#f7f3ae'],
            ]
          : [
              [0, '#1d3313'],
              [0.3, '#4b711f'],
              [0.55, '#8aa62e'],
              [0.78, '#c5d356'],
              [1, '#f1f5a8'],
            ],
      );
      const spin = cyclones(r, 7, 0.6, 4.4, 0.75);
      return (x, y, z) => {
        const s = spin(x, y, z);
        const a = fbm(s.x * 1.2 + ox, s.y * 2.2 + oy, s.z * 1.2 + oz, 3),
          b = fbm(s.x * 1.2 + oy, s.y * 2.2 + oz, s.z * 1.2 + ox, 3);
        const n = fbm(s.x * 1.5 + a * 2.3 + oz, s.y * 2.6 + b * 2.3 + ox, s.z * 1.5 + a * 1.4 + oy, oct);
        ink3(l, 0.5 + n * 1.05 + a * 0.25);
        const vein = 1 - smooth(0, 0.07, abs(n - 0.06));
        wash(250, 246, 170, vein * 0.3);
        oH = n * 0.4;
        oS = 0;
        oE = 0;
        oC = grit > 0.997 ? 0.5 : 0;
      };
    },
    carbon(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90;
      const l = ramp([
        [0, '#07080a'],
        [0.4, '#1a1c23'],
        [0.7, '#343843'],
        [1, '#666d7d'],
      ]);
      return (x, y, z) => {
        const q = noise(x * 1.8 + oz, y * 1.8 + oy, z * 1.8 + ox);
        const n = fbm(x * 1.6 + ox + q * 0.5, y * 1.6 + oy, z * 1.6 + oz, oct);
        const rg = 1 - abs(fbm(x * 2.6 + oy, y * 2.6 + oz + q * 0.4, z * 2.6 + ox, max(3, oct - 1))) * 2.4;
        ink3(l, 0.34 + n * 0.55 + max(0, rg - 0.5) * 0.5);
        const vein = (1 - smooth(0, 0.016, abs(noise(x * 3 + oz + n, y * 3 + q, z * 3 + oy)))) * smooth(-0.1, 0.2, n);
        wash(196, 214, 236, vein * 0.75);
        const tar = smooth(-0.14, -0.19, n);
        wash(4, 5, 8, tar);
        const gem = grit > 0.9955 && n > 0.05 ? 1 : 0;
        wash(236, 246, 255, gem);
        oH = n * 0.36 + max(0, rg) * 0.1 * (1 - tar);
        oS = min(1, tar + 0.1 + vein * 0.5 + gem);
        oE = 0;
        oC = tar < 0.1 && grit > 0.988 ? 0.8 : 0;
      };
    },
    crystal(r) {
      const ox = r() * 90,
        oy = r() * 90,
        h0 = 255 + r() * 70,
        h1 = h0 + (r() < 0.5 ? -75 : 70);
      const cells = Array.from({ length: 120 }, () => {
        const [x, y, z] = onSphere(r),
          [a, b, c] = onSphere(r),
          t = r();
        const col = hslRgb(lerp(h0, h1, r() * r()), 0.42 + r() * 0.3, 0.34 + t * 0.4);
        return { x, y, z, a, b, c, col, e: r() < 0.24 ? 0.35 + r() * 0.5 : 0, s: 0.45 + r() * 0.55 };
      });
      return (x, y, z) => {
        const w = noise(x * 5 + ox, y * 5 + oy, z * 5) * 0.03;
        let b0 = -2,
          b1 = -2,
          k = 0;
        for (let i = 0; i < cells.length; i++) {
          const c = cells[i],
            d = (x + w) * c.x + (y - w) * c.y + z * c.z;
          if (d > b0) {
            b1 = b0;
            b0 = d;
            k = i;
          } else if (d > b1) b1 = d;
        }
        const c = cells[k],
          edge = 1 - smooth(0.002, 0.013, b0 - b1),
          t = (x - c.x) * c.a + (y - c.y) * c.b + (z - c.z) * c.c;
        const v = 1 + t * 1.6;
        oR = c.col[0] * v;
        oG = c.col[1] * v;
        oB = c.col[2] * v;
        wash(246, 232, 255, edge * 0.6);
        const gem = grit > 0.992 ? 1 : 0;
        wash(255, 250, 255, gem * 0.9);
        oH = t * 3.4 + edge * 0.02;
        oS = min(1, c.s * 0.8 + gem);
        oE = c.e * (0.35 + 0.65 * smooth(0.25, 0, b0 - b1)) + edge * 0.2;
        oC = edge > 0.4 && grit > 0.86 ? 0.8 : 0;
      };
    },
    gas(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        kind = gasKind(r());
      /** @type {Record<string, string[]>} */
      const P = {
        cream: ['#7a4a34', '#b27a52', '#e3c49a', '#f6ead2', '#c98f62'],
        gold: ['#7d6236', '#b8954e', '#e2c67e', '#f7ebc0', '#d0a75c'],
        rose: ['#5a2a45', '#96496a', '#d48a94', '#f4cfc0', '#b5617a'],
        teal: ['#1f4a52', '#3a7d7c', '#86b9a6', '#e0e6cd', '#5a9a90'],
        umber: ['#472217', '#8a4024', '#cc7a42', '#f0c795', '#a4552e'],
      };
      const cs = P[kind].map(rgb);
      // a hand of bands, each its own width and colour
      const prof = new Float32Array(513 * 3),
        jet = new Float32Array(513);
      {
        let i = 0,
          c = 2,
          last = 0;
        while (i < 513) {
          const w = 14 + floor(r() * 44);
          let n = floor(r() * 5);
          if (n === c) n = (n + 2) % 5;
          c = n;
          const v = (r() - 0.5) * 1.5,
            shade = 0.9 + r() * 0.2;
          for (let j = 0; j < w && i < 513; j++, i++) {
            prof[i * 3] = cs[c][0] * shade;
            prof[i * 3 + 1] = cs[c][1] * shade;
            prof[i * 3 + 2] = cs[c][2] * shade;
            last += (v - last) * 0.12;
            jet[i] = last;
          }
        }
        for (let k = 0; k < 3; k++) for (let j = 3; j < 1536; j++) prof[j] = (prof[j - 3] + prof[j] * 2 + prof[j + 3]) / 4;
      }
      const sLat = (r() < 0.5 ? -1 : 1) * (0.24 + r() * 0.2),
        sLon = r() * TAU,
        sSize = 0.15 + r() * 0.1,
        sCol = r() < 0.6 ? cs[0] : cs[3];
      const bx = cos(sLat) * cos(sLon),
        by = sin(sLat),
        bz = cos(sLat) * sin(sLon),
        ex = -sin(sLon),
        ez = cos(sLon);
      return (x, y, z, lat) => {
        // storm frame: u east, v north, in storm radii
        const front = x * bx + y * by + z * bz;
        const su = (x * ex + z * ez) / (sSize * 1.75),
          sv = (lat - sLat) / sSize,
          sd = front > 0 ? sqrt(su * su + sv * sv) : 9;
        const near = smooth(2.1, 1, sd);
        const i0 = clamp((lat / PI + 0.5) * 512, 0, 511) | 0,
          sh = jet[i0],
          ca = cos(sh),
          sa = sin(sh);
        const X = x * ca - z * sa,
          Z = x * sa + z * ca;
        const q = fbm(X * 2.1 + ox, y * 5 + oy, Z * 2.1 + oz, 3);
        const t = fbm(X * 3.2 + q * 1.4 + oy, y * 11 + oz, Z * 3.2 + ox, oct);
        const fl = noise(X * 9 + q * 3 + oz, y * 26 + ox, Z * 9 + oy);
        const la = lat + (q * 0.075 + t * 0.045) * (1 - near * 0.6) + near * (1 - smooth(0, 1, sd)) * 0 + near * sign(sv) * 0.055;
        const f = clamp((la / PI + 0.5) * 512, 0, 511.9),
          i = f | 0,
          k = f - i,
          a = i * 3;
        oR = lerp(prof[a], prof[a + 3], k);
        oG = lerp(prof[a + 1], prof[a + 4], k);
        oB = lerp(prof[a + 2], prof[a + 5], k);
        dim(1 + t * 0.34 + fl * 0.07);
        const pole = smooth(0.95, 1.4, abs(lat));
        wash(cs[0][0] * 0.8, cs[0][1] * 0.85, cs[0][2] * 0.95, pole * 0.6);
        oH = t * 0.16 + q * 0.06;
        if (sd < 1.25) {
          const an = atan2(sv, su) + sd * 5.5,
            sw = noise(cos(an) * 1.6 + ox, sd * 6 + oy, sin(an) * 1.6 + oz);
          const m = smooth(1.25, 0.86, sd);
          wash(sCol[0] * 1.15 + sw * 34, sCol[1] * 1.05 + sw * 28, sCol[2] + sw * 24, m);
          wash(250, 240, 222, smooth(0.16, 0, abs(sd - 1.02)) * 0.55);
          oH += m * 0.05 + sw * 0.03 * m;
        }
        oE = 0;
        oS = 0;
        oC = grit > 0.9965 && abs(lat) < 0.9 ? 0.75 : 0;
      };
    },
    icegiant(r, oct) {
      const ox = r() * 90,
        oy = r() * 90,
        oz = r() * 90,
        deep = r();
      const l = ramp(
        deep < 0.5
          ? [
              [0, '#1c5f86'],
              [0.4, '#3f94b4'],
              [0.7, '#7cc6d4'],
              [1, '#d3f3f2'],
            ]
          : [
              [0, '#1c3f8c'],
              [0.4, '#3a6cc0'],
              [0.7, '#6ea6dd'],
              [1, '#d5ebfa'],
            ],
      );
      const phase = r() * 9,
        sLat = -0.2 - r() * 0.3,
        sLon = r() * TAU;
      const bx = cos(sLat) * cos(sLon),
        by = sin(sLat),
        bz = cos(sLat) * sin(sLon);
      return (x, y, z, lat) => {
        const q = fbm(x * 1.1 + ox, y * 3 + oy, z * 1.1 + oz, 3);
        ink3(
          l,
          0.5 +
            sin(lat * 7 + phase + q * 0.8) * 0.13 + sin(lat * 17 + phase) * 0.05 + q * 0.14 -
            smooth(0.6, 1.5, abs(lat)) * 0.16,
        );
        const d = Math.acos(min(1, x * bx + y * by + z * bz));
        wash(16, 48, 96, smooth(0.24, 0.12, d + q * 0.04) * 0.6);
        const s = fbm(x * 2.2 + oy + q * 0.7, y * 15 + oz, z * 2.2 + ox, max(3, oct - 1));
        const wisp = smooth(0.24, 0.6, s + smooth(0.34, 0.2, d) * smooth(0.12, 0.22, d) * 0.4);
        wash(248, 255, 255, wisp * 0.8);
        oH = q * 0.05 + wisp * 0.02;
        oE = 0;
        oS = 0;
        oC = grit > 0.9975 ? 0.7 : 0;
      };
    },
  };
  /** @param {number} v */
  const gasKind = v => (v < 0.34 ? 'cream' : v < 0.52 ? 'gold' : v < 0.68 ? 'rose' : v < 0.82 ? 'teal' : 'umber');
  /** Settlements cluster, string out along coasts, and thin into the dark.
   *  @param {number} x @param {number} y @param {number} z @param {number} o @param {number} bonus */
  function cityLight(x, y, z, o, bonus) {
    const c = noise(x * 4.1 + o, y * 4.1 + o, z * 4.1) * 0.6 + noise(x * 10 + o, y * 10, z * 10 + o) * 0.4 + bonus;
    const p = smooth(0.05, 0.5, c);
    return p > 0 && grit < 0.02 + p * p * 0.3 ? 0.3 + p * 0.5 + grit * 1.2 : 0;
  }

  /** Stars reuse the same texture pipeline: a slow, seething photosphere.
   *  @param {string} star @param {() => number} r @param {number} oct @returns {Painter} */
  function starPainter(star, r, oct) {
    const ox = r() * 90,
      oy = r() * 90,
      oz = r() * 90,
      S = STAR[star],
      hot = rgb(S.hot),
      mid = rgb(S.tint),
      low = rgb(S.cool);
    const brown = star === 'BROWN',
      cell = star === 'GIANT' || star === 'CARBON' || star === 'PROTO' ? 3.2 : 8.5;
    const spots = Array.from({ length: S.spots }, () => {
      const lat = (0.12 + r() * 0.42) * (r() < 0.5 ? -1 : 1),
        a = r() * TAU;
      return { x: cos(lat) * cos(a), y: sin(lat), z: cos(lat) * sin(a), s: 0.05 + r() * 0.11 };
    });
    return (x, y, z, lat) => {
      const q = fbm(x * 1.6 + ox, y * (brown ? 5 : 1.6) + oy, z * 1.6 + oz, 3);
      const g = fbm(x * cell + ox + q, y * cell * (brown ? 2.4 : 1) + oy, z * cell + oz + q, max(3, oct - 1));
      const lane = 1 - abs(noise(x * cell * 1.7 + oz, y * cell * 1.7 + ox, z * cell * 1.7 + oy)) * 1.5;
      let t = brown ? 0.42 + sin(lat * 13 + q * 2.4) * 0.28 + g * 0.55 : 0.6 + g * 0.5 + q * 0.34 - max(0, lane) * 0.16;
      for (let i = 0; i < spots.length; i++) {
        const s = spots[i],
          d = Math.acos(min(1, x * s.x + y * s.y + z * s.z));
        if (d < s.s * 2) t -= smooth(s.s * 1.5, s.s * 0.6, d + g * 0.03) * 0.75;
      }
      t = clamp(t, 0, 1);
      if (t < 0.5) {
        const k = t * 2;
        oR = lerp(low[0], mid[0], k);
        oG = lerp(low[1], mid[1], k);
        oB = lerp(low[2], mid[2], k);
      } else {
        const k = t * 2 - 1;
        oR = lerp(mid[0], hot[0], k);
        oG = lerp(mid[1], hot[1], k);
        oB = lerp(mid[2], hot[2], k);
      }
      oH = 0;
      oE = 0;
      oS = 0;
      oC = 0;
    };
  }

  /** Craters: many small, few large, one or two with rays. @param {string} type @param {() => number} r @returns {Pit[]} */
  function pitsFor(type, r) {
    /** @type {Record<string, [number, number]>} */
    const T = {
      barren: [260, 0.3],
      tundra: [18, 0.09],
      ice: [26, 0.08],
      carbon: [46, 0.13],
      desert: [14, 0.08],
      molten: [10, 0.12],
    };
    const t = T[type];
    if (!t) return [];
    const out = [];
    for (let i = 0; i < t[0]; i++) {
      const [x, y, z] = onSphere(r),
        a = 0.014 + (t[1] - 0.014) * pow(r(), 7),
        fresh = type === 'barren' && r() < 0.035;
      out.push({ x, y, z, a: fresh ? 0.03 + r() * 0.03 : a, d: 0.55 + r() * 0.45, ray: fresh ? 1 : 0 });
    }
    return out.sort((p, q) => q.a - p.a);
  }

  /** @param {string} type @param {number} seed @param {number} k @returns {Tex} */
  function makeTex(type, seed, k) {
    const w = 1 << k,
      h = w >> 1,
      r = stream(seed),
      oct = max(3, k - 3);
    const paint = type.startsWith('star:') ? starPainter(type.slice(5), r, oct) : PAINT[type](r, oct);
    return {
      k,
      w,
      h,
      col: new Uint32Array(w * h),
      aux: new Uint32Array(w * h),
      H: new Float32Array(w * h),
      E: new Uint8Array(w * h),
      C: new Uint8Array(w * h),
      y: 0,
      stage: 0,
      ci: 0,
      pits: pitsFor(type, stream(seed ^ 0x51ed)),
      paint,
      done: false,
    };
  }
  /** Works on a texture until it is finished or the clock says stop. @param {Tex} t @param {number} until */
  function paintTex(t, until) {
    const { w, h, col, aux, paint } = t,
      H = /** @type {Float32Array} */ (t.H),
      E = /** @type {Uint8Array} */ (t.E),
      C = /** @type {Uint8Array} */ (t.C);
    while (t.stage === 0) {
      const y = t.y,
        lat = (0.5 - (y + 0.5) / h) * PI,
        sy = sin(lat),
        cy = cos(lat);
      for (let x = 0, i = y * w; x < w; x++, i++) {
        const lon = ((x + 0.5) / w) * TAU;
        grit =
          (PERM[PERM[(x + PERM[y & 255]) & 255] + (((x >> 8) * 37 + (y >> 8) * 91) & 255)] + PERM[(x * 7 + y * 13) & 255] / 256) /
          256;
        paint(cy * cos(lon), sy, cy * sin(lon), lat);
        col[i] =
          (oR <= 0 ? 0 : oR >= 255 ? 255 : oR) |
          ((oG <= 0 ? 0 : oG >= 255 ? 255 : oG) << 8) |
          ((oB <= 0 ? 0 : oB >= 255 ? 255 : oB) << 16) |
          ((clamp(oS, 0, 1) * 255) << 24);
        H[i] = oH;
        E[i] = clamp(oE, 0, 1) * 255;
        C[i] = oC * 255;
      }
      if (++t.y >= h) {
        t.y = 0; t.stage = 1;
      }
      if ((y & 3) === 3 && performance.now() > until) return;
    }
    while (t.stage === 1) {
      if (t.ci >= t.pits.length) {
        t.stage = 2;
        break;
      }
      dig(t, H, t.pits[t.ci++]);
      if (performance.now() > until) return;
    }
    while (t.stage === 2) {
      const y = t.y,
        up = max(0, y - 1) * w,
        dn = min(h - 1, y + 1) * w,
        lat = (0.5 - (y + 0.5) / h) * PI;
      const calm = min(1, 0.08 + cos(lat) * 1.9) * 14,
        ku = (w / (2 * TAU) / max(0.12, cos(lat))) * calm,
        kv = (h / (2 * PI)) * calm, // poles smooth out: texels crowd there
        wm = w - 1,
        row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x,
          du = (H[row + ((x + 1) & wm)] - H[row + ((x - 1) & wm)]) * ku,
          dv = (H[up + x] - H[dn + x]) * kv;
        aux[i] = (128 + clamp(du, -127, 127)) | ((128 + clamp(dv, -127, 127)) << 8) | (E[i] << 16) | (C[i] << 24);
      }
      if (++t.y >= h) {
        t.stage = 3; t.done = true; t.H = t.E = t.C = null;
      }
      if ((y & 15) === 15 && performance.now() > until) return;
    }
  }
  /** Presses one crater into the height field. @param {Tex} t @param {Float32Array} H @param {Pit} p */
  function dig(t, H, p) {
    const { w, h, col } = t,
      px = TAU / w;
    if (p.a < px * 1.1) return;
    const reach = p.ray ? p.a * 7 : p.a * 1.7,
      lat0 = Math.asin(p.y),
      lon0 = atan2(p.z, p.x);
    const y0 = max(0, floor((0.5 - (lat0 + reach) / PI) * h)),
      y1 = min(h - 1, ceil((0.5 - (lat0 - reach) / PI) * h));
    for (let y = y0; y <= y1; y++) {
      const lat = (0.5 - (y + 0.5) / h) * PI,
        sy = sin(lat),
        cy = cos(lat);
      const span = cy < reach * 1.2 ? w >> 1 : min(w >> 1, ceil(reach / cy / px) + 1),
        xc = floor(lon0 / px);
      for (let k = -span; k < span; k++) {
        const x = (xc + k) & (w - 1),
          lon = (x + 0.5) * px,
          dx = cy * cos(lon) - p.x,
          dy = sy - p.y,
          dz = cy * sin(lon) - p.z;
        const d = sqrt(dx * dx + dy * dy + dz * dz) / p.a;
        if (d > reach / p.a) continue;
        const i = y * w + x;
        let m = 1;
        if (d < 1) {
          const b = d * d;
          H[i] = H[i] * 0.7 + p.a * p.d * (max(b * b, 0.12) * 0.62 - 0.5) * 3.4;
          m = 0.8 + 0.22 * b;
          if (p.a > 0.1 && d < 0.17) H[i] += p.a * 0.6 * (1 - d / 0.17);
        } else if (d < 1.7) {
          const e = (1.7 - d) / 0.7;
          H[i] += p.a * p.d * 0.42 * e * e;
          m = 1 + 0.12 * e;
        }
        if (p.ray && d > 0.9) {
          const a = atan2(dy, dx * p.z - dz * p.x),
            s = pow(max(0, sin(a * 7 + p.a * 900) * 0.6 + sin(a * 17) * 0.5), 1.5);
          m += s * 0.5 * (1 - d / 7) + 0.25 * max(0, 1 - (d - 1) / 1.4);
        }
        const c = col[i];
        col[i] =
          min(255, (c & 255) * m) |
          (min(255, ((c >> 8) & 255) * m) << 8) |
          (min(255, ((c >> 16) & 255) * m) << 16) |
          (c & 0xff000000);
      }
    }
  }

  // ---- the lens: disc pixel -> sphere -------------------------------------

  const TILT = 0.31,
    AX = -cos(TILT),
    AZ = sin(TILT); // the north pole leans toward us
  /** @typedef {{ D: number, n: number, ix: Int32Array, U: Int32Array, V: Int32Array, Q: Float32Array, lim: Uint8Array, al: Uint8Array, px: ReturnType<typeof pixels> }} Lens */
  /** @type {Map<number, Lens>} */
  const lenses = new Map();
  const SIZES = [24, 40, 64, 96, 144, 208, 256, 288];
  /** @param {number} D @returns {Lens} */
  function lens(D) {
    const got = lenses.get(D);
    if (got) return got;
    const R = D / 2 - 1,
      cap = D * D,
      ix = new Int32Array(cap),
      U = new Int32Array(cap),
      V = new Int32Array(cap),
      Q = new Float32Array(cap * 10),
      lim = new Uint8Array(cap),
      al = new Uint8Array(cap);
    let n = 0;
    for (let j = 0; j < D; j++)
      for (let i = 0; i < D; i++) {
        let x = (i + 0.5 - D / 2) / R,
          y = (j + 0.5 - D / 2) / R;
        const d = hypot(x, y);
        const cover = clamp((1 - d) * R + 0.5, 0, 1);
        if (cover <= 0) continue;
        if (d > 0.9995) {
          x *= 0.9995 / d;
          y *= 0.9995 / d;
        }
        const z = sqrt(max(0, 1 - x * x - y * y)),
          s = y * AX + z * AZ,
          c = y * AZ - z * AX; // along axis, along front
        const lon = atan2(x, c),
          cl = sqrt(max(1e-6, 1 - s * s)),
          so = x / cl,
          co = c / cl,
          q = n * 10;
        ix[n] = j * D + i;
        U[n] = floor((lon / TAU + 0.5) * 1048576) & 1048575;
        V[n] = clamp(floor((0.5 - Math.asin(clamp(s, -1, 1)) / PI) * 1048576), 0, 1048575);
        Q[q] = x;
        Q[q + 1] = y;
        Q[q + 2] = z;
        Q[q + 3] = co;
        Q[q + 4] = -so * AZ;
        Q[q + 5] = so * AX; // east
        Q[q + 6] = -s * so;
        Q[q + 7] = AX * cl - s * co * AZ;
        Q[q + 8] = AZ * cl + s * co * AX; // north
        Q[q + 9] = s;
        lim[n] = 255 * (1 - z);
        al[n] = 255 * cover;
        n++;
      }
    const L = {
      D,
      n,
      ix: ix.slice(0, n),
      U: U.slice(0, n),
      V: V.slice(0, n),
      Q: Q.slice(0, n * 10),
      lim: lim.slice(0, n),
      al: al.slice(0, n),
      px: pixels(D, D),
    };
    lenses.set(D, L);
    return L;
  }

  /** Light response of a surface, indexed by lambert -1..1. */
  const lamps =
    /** @type {ReturnType<typeof lru<{ R: Uint16Array, G: Uint16Array, B: Uint16Array, day: Uint8Array, night: Uint8Array, gl: Float32Array | null, atm: RGB }>>} */ (
      lru(40)
    );
  /** @param {string} type @param {string} atm */
  function lamp(type, atm) {
    return lamps.get(type + atm, () => {
      const K = LOOK[type],
        R = new Uint16Array(256),
        Gc = new Uint16Array(256),
        B = new Uint16Array(256),
        day = new Uint8Array(256),
        night = new Uint8Array(256);
      for (let i = 0; i < 256; i++) {
        const l = i / 127.5 - 1,
          d = smooth(-0.1, 0.3, l),
          v = d * (0.32 + 0.78 * pow(max(0, l), 0.75)) * K.gain,
          dusk = smooth(-0.12, 0.02, l) * smooth(0.34, 0.04, l) * K.dusk;
        R[i] = 256 * (v * (1 + dusk * 0.35) + dusk * 0.1 + K.amb * 0.8);
        Gc[i] = 256 * (v * (1 - dusk * 0.18) + dusk * 0.02 + K.amb * 0.9);
        B[i] = 256 * (v * (1 - dusk * 0.5) + K.amb * 1.4);
        day[i] = 255 * smooth(-0.28, 0.35, l);
        night[i] = 255 * smooth(0.12, -0.12, l);
      }
      return { R, G: Gc, B, day, night, gl: K.glow ? ramp(K.glow) : null, atm: rgb(atm) };
    });
  }
  /** The fray's thread map: every texel's breaking point, laid along windings. @type {Uint8Array | null} */
  let frayMap = null;
  const FW = 512,
    FH = 256;
  function frays() {
    if (frayMap) return frayMap;
    const m = (frayMap = new Uint8Array(FW * FH));
    for (let y = 0; y < FH; y++)
      for (let x = 0; x < FW; x++) {
        const a = (x / FW) * TAU,
          c = cos(a),
          s = sin(a),
          v = y / FH;
        const wob = noise(c * 1.4 + 4, s * 1.4, v * 5) * 0.022 + noise(c * 4 + 9, s * 4, v * 14) * 0.006,
          t = (v + wob) * 46,
          id = floor(t),
          f = t - id;
        const run = noise(c * 1.7 + id * 3.7, s * 1.7 + id * 1.3, id * 7.1) * 0.5 + 0.5,
          broad = noise(c * 1.5 + 31, s * 1.5, v * 4) * 0.5 + 0.5;
        const gap = smooth(0.3, 0.02, min(f, 1 - f));
        m[y * FW + x] = 255 * clamp(0.1 + run * 0.52 + broad * 0.5 - gap * 0.22, 0.04, 1);
      }
    return m;
  }

  const MK = 0xff00ff;
  /** Lights a textured sphere into the lens's pixels.
   *  @param {Lens} L @param {Tex} t @param {string} type @param {string} atm @param {number} spin @param {number} light
   *  @param {number} lights @param {number} fray @param {Ring | null} ring */
  function shade(L, t, type, atm, spin, light, lights, fray, ring) {
    const { n, ix, U, V, Q, lim, al } = L,
      out = L.px.u32,
      { col, aux, k, w } = t,
      wm = w - 1,
      hm = t.h - 1;
    const su = 12 - k,
      sv = 13 - k,
      so = (1048576 - floor((spin - floor(spin)) * 1048576)) & 1048575;
    const K = LOOK[type],
      P = lamp(type, atm),
      LR = P.R,
      LG = P.G,
      LB = P.B,
      DAY = P.day,
      NGT = P.night,
      GL = P.gl,
      [aR, aG, aB] = P.atm;
    const lz = 0.34,
      lq = sqrt(1 - lz * lz),
      lx = cos(light) * lq,
      ly = sin(light) * lq,
      bk = (K.bump * 0.17) / 14,
      spec = K.spec || 0;
    const hl = hypot(lx, ly, lz + 1),
      hx = lx / hl,
      hy = ly / hl,
      hz = (lz + 1) / hl;
    const rimK = K.rim,
      hazeK = K.haze,
      ld = ly * AX + lz * AZ,
      soft = L.D > w * 0.36 ? 1 : 0;
    const fr = fray > 0.01 ? frays() : null,
      fv = fray * 235,
      cityK = lights * 1.5;
    for (let i = 0, q = 0; i < n; i++, q += 10) {
      const uu = (U[i] + so) & 1048575,
        tu = su >= 0 ? uu >> su : uu,
        fu = tu & 255,
        x0 = (tu >> 8) & wm,
        x1 = (x0 + 1) & wm,
        gu = 256 - fu;
      const tv = V[i] >> sv,
        yr = (tv >> 8) << k;
      let a = col[yr + x0],
        b = col[yr + x1],
        c = aux[yr + x0],
        d = aux[yr + x1];
      let rb = ((imul(a & MK, gu) + imul(b & MK, fu)) >>> 8) & MK,
        gs = ((imul((a >>> 8) & MK, gu) + imul((b >>> 8) & MK, fu)) >>> 8) & MK;
      let ue = ((imul(c & MK, gu) + imul(d & MK, fu)) >>> 8) & MK,
        vc = ((imul((c >>> 8) & MK, gu) + imul((d >>> 8) & MK, fu)) >>> 8) & MK;
      if (soft) {
        const y1 = min(hm, (tv >> 8) + 1) << k,
          f = tv & 255,
          e = 256 - f;
        a = col[y1 + x0];
        b = col[y1 + x1];
        c = aux[y1 + x0];
        d = aux[y1 + x1];
        rb = ((imul(rb, e) + imul(((imul(a & MK, gu) + imul(b & MK, fu)) >>> 8) & MK, f)) >>> 8) & MK;
        gs = ((imul(gs, e) + imul(((imul((a >>> 8) & MK, gu) + imul((b >>> 8) & MK, fu)) >>> 8) & MK, f)) >>> 8) & MK;
        ue = ((imul(ue, e) + imul(((imul(c & MK, gu) + imul(d & MK, fu)) >>> 8) & MK, f)) >>> 8) & MK;
        vc = ((imul(vc, e) + imul(((imul((c >>> 8) & MK, gu) + imul((d >>> 8) & MK, fu)) >>> 8) & MK, f)) >>> 8) & MK;
      }
      const nx = Q[q],
        ny = Q[q + 1],
        nz = Q[q + 2],
        flat = lx * nx + ly * ny + lz * nz;
      let lam =
        flat -
        (((ue & 255) - 128) * (lx * Q[q + 3] + ly * Q[q + 4] + lz * Q[q + 5]) +
          ((vc & 255) - 128) * (lx * Q[q + 6] + ly * Q[q + 7] + lz * Q[q + 8])) *
          bk *
          (flat > 0 ? 1 : max(0, 1 + flat * 5));
      if (ring) {
        const sl = Q[q + 9],
          tt = -sl / ld;
        if (tt > 0) {
          const rr = sqrt(1 + 2 * tt * flat + tt * tt);
          if (rr > ring.a && rr < ring.b) lam -= ring.shade[(((rr - ring.a) / (ring.b - ring.a)) * 63) | 0] * (lam > 0 ? lam : 0);
        }
      }
      const li = lam <= -1 ? 0 : lam >= 1 ? 255 : (lam * 127.5 + 127.5) | 0;
      let R = ((rb & 255) * LR[li]) >> 8,
        G2 = ((gs & 255) * LG[li]) >> 8,
        B = ((rb >> 16) * LB[li]) >> 8;
      if (spec) {
        const hn = hx * nx + hy * ny + hz * nz;
        if (hn > 0.86) {
          let s = (hn - 0.86) * 7.1428;
          s *= s;
          s *= s;
          s = (s * 0.4 + s * s * s * s) * (gs >> 16) * spec * DAY[li] * 0.0039;
          R += s;
          G2 += s * 0.97;
          B += s * 0.9;
        }
      }
      if (GL) {
        const e = ue >> 16;
        if (e) {
          const s = 1 - DAY[li] * 0.0016,
            e3 = e * 3;
          R += GL[e3] * s;
          G2 += GL[e3 + 1] * s;
          B += GL[e3 + 2] * s;
        }
      }
      if (cityK) {
        const e = vc >> 16;
        if (e) {
          const s = e * NGT[li] * 0.0039 * cityK;
          R += s;
          G2 += s * 0.74;
          B += s * 0.4;
        }
      }
      const m = lim[i],
        rm = (m * m * m * 6.03e-8 * rimK + m * 0.0039 * hazeK) * DAY[li] * 0.0039;
      R += aR * rm;
      G2 += aG * rm;
      B += aB * rm;
      let A = al[i];
      if (fr) {
        const f = fr[(V[i] >> 12) * FW + (uu >> 11)] - fv;
        if (f < 0) {
          const s = f < -26 ? 0.05 : 0.05 + (1 + f / 26) * 0.5;
          R = R * s + 3;
          G2 = G2 * s + 2;
          B = B * s + 6;
          if (f < -120) A = (A * max(0.35, 1 + (f + 120) / 160)) | 0;
        } else if (f < 14) {
          R = R * 1.25 + 8;
          G2 = G2 * 1.2 + 6;
          B = B * 1.3 + 12;
        }
      }
      out[ix[i]] = (R > 255 ? 255 : R) | ((G2 > 255 ? 255 : G2) << 8) | ((B > 255 ? 255 : B) << 16) | (A << 24);
    }
  }

  // ---- texture supply -------------------------------------------------------

  const texSmall = /** @type {ReturnType<typeof lru<Tex>>} */ (lru(90)),
    texMid = /** @type {ReturnType<typeof lru<Tex>>} */ (lru(12)),
    texFine = /** @type {ReturnType<typeof lru<Tex>>} */ (lru(5));
  let slice = 0,
    sliceAt = -1e9;
  /** The best finished texture for this world, nudging the wanted one along.
   *  @param {string} type @param {number} seed @param {number} want tier @param {boolean} [whole] finish now, whatever it costs */
  function texture(type, seed, want, whole) {
    const shelf = (/** @type {number} */ k) => (k >= 10 ? texFine : k === 9 ? texMid : texSmall);
    const at = (/** @type {number} */ k) => shelf(k).get(type + seed + '/' + k, () => makeTex(type, seed, k));
    const ready = (/** @type {number} */ k) => {
      const t = shelf(k).peek(type + seed + '/' + k);
      return !!t && t.done;
    };
    if (ready(want)) return at(want);
    if (whole || want <= 7) {
      const t = at(want);
      paintTex(t, Infinity);
      return t;
    }
    const now = performance.now();
    if (now - sliceAt > 11) {
      sliceAt = now;
      slice = 3;
    }
    if (slice > 0.2 && ready(7)) {
      // sharpen in steps, never one long wait
      const t = at(want > 8 && !ready(8) ? 8 : want);
      paintTex(t, now + slice);
      slice -= performance.now() - now;
      if (t.done) return t;
    }
    const best = at(want > 8 && ready(8) ? 8 : 7);
    if (!best.done) paintTex(best, Infinity);
    return best;
  }
  /** @param {number} D */
  const tierFor = D => (D <= 24 ? 6 : D <= 40 ? 7 : D <= 96 ? 8 : D <= 208 ? 9 : 10);

  /** @typedef {{ a: number, b: number, shade: Float32Array, c: HTMLCanvasElement }} Ring */
  /** @typedef {{ roll: number, atm: string, ring: Ring | null, slots: Map<number, { px: HTMLCanvasElement, g: G, key: string }> }} World */
  const worlds = /** @type {ReturnType<typeof lru<World>>} */ (lru(60));
  /** @param {WorldBody} b @returns {World} */
  function world(b) {
    return worlds.get(b.type + b.seed + (b.ring ? 'r' : ''), () => {
      const r = stream(b.seed ^ 0x77aa),
        lean = r() - 0.5;
      const atm = b.type === 'gas' ? GAS_ATM[/** @type {keyof typeof GAS_ATM} */ (gasOf(b.seed))] : LOOK[b.type].atm;
      return {
        roll: b.type === 'icegiant' ? 0.5 + lean * 1.6 : lean * 0.9,
        atm,
        ring: b.ring ? makeRing(b, r) : null,
        slots: new Map(),
      };
    });
  }
  /** Which gas palette this seed's painter will pick (it draws three offsets first). @param {number} seed */
  function gasOf(seed) {
    const r = stream(seed);
    r();
    r();
    r();
    return gasKind(r());
  }

  /** A ring seen from straight above; the caller squashes it. @param {WorldBody} b @param {() => number} r @returns {Ring} */
  function makeRing(b, r) {
    const a = 1.28 + r() * 0.16,
      z = a + 0.55 + r() * 0.5,
      N = 320,
      p = pixels(N, N),
      shadeT = new Float32Array(64),
      prof = new Float32Array(256);
    const icy = b.type === 'icegiant' || b.type === 'ice',
      c0 = icy ? rgb('#9fb9c6') : rgb('#b89a78'),
      c1 = icy ? rgb('#e8f6fa') : rgb('#f2dfc0');
    const gap = 0.5 + r() * 0.25,
      o = r() * 50;
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let v = 0.62 + noise(t * 9 + o, 1.5, 0) * 0.45 + noise(t * 31 + o, 7.5, 0) * 0.3 + noise(t * 80 + o, 3.5, 0) * 0.16;
      v *=
        smooth(0, 0.08, t) *
        smooth(1, 0.94, t) *
        (1 - 0.94 * smooth(0.035, 0.02, abs(t - gap))) *
        (1 - 0.7 * smooth(0.012, 0.006, abs(t - 0.88)));
      prof[i] = clamp(v, 0, 1) * (icy ? 0.72 : 0.95);
    }
    for (let i = 0; i < 64; i++) shadeT[i] = prof[i * 4 + 1] * 0.85;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const dx = ((x + 0.5) / N) * 2 - 1,
          dy = ((y + 0.5) / N) * 2 - 1,
          d = hypot(dx, dy) * z,
          t = (d - a) / (z - a),
          i = y * N + x;
        if (t <= 0 || t >= 1) {
          p.u32[i] = 0;
          continue;
        }
        const al = prof[(t * 255) | 0],
          c = mixRgb(c0, c1, clamp(0.35 + noise(t * 22 + o, 2, 0) * 0.7 + (h01(x, y) - 0.5) * 0.12, 0, 1));
        p.u32[i] = c[0] | (c[1] << 8) | (c[2] << 16) | ((al * 255) << 24);
      }
    return { a, b: z, shade: shadeT, c: p.put() };
  }
  /** Half a ring, with the planet's own shadow lying across it.
   *  @param {G} g @param {Ring} R @param {number} r @param {number} light (in the rolled frame) @param {boolean} front @param {number} dpx */
  function ringHalf(g, R, r, light, front, dpx) {
    const lz = 0.34,
      lq = sqrt(1 - lz * lz),
      lx = cos(light) * lq,
      lc = sin(light) * lq * AZ - lz * AX,
      p = min(0.995, hypot(lx, lc)),
      o = R.b * r;
    g.save(); g.beginPath(); g.rect(-o - 1, front ? 0 : -o - 1, o * 2 + 2, o + 1 + (front ? 0 : 0.6 / dpx)); g.clip();
    g.scale(1, AZ); g.drawImage(R.c, -o, -o, o * 2, o * 2);
    if (r * dpx > 7) {
      g.beginPath(); g.arc(0, 0, o, 0, TAU); g.arc(0, 0, R.a * r, 0, TAU, true); g.clip();
      const ang = atan2(-lc, -lx),
        len = 1 / sqrt(1 - p * p);
      for (let i = 0; i < 3; i++) {
        const k = 1.03 - i * 0.035;
        g.fillStyle = `rgba(0,0,0,${i === 2 ? 0.8 : 0.4})`; g.beginPath();
        g.ellipse(0, 0, len * r * k, r * k, ang, -PI / 2, PI / 2); g.fill();
      }
    }
    g.restore();
  }

  /** Directional air-glow, baked with the light at +x. @param {string} atm @param {number} k */
  function haloSprite(atm, k) {
    return glows.get('halo' + atm + k, () => {
      const N = 144,
        p = pixels(N, N),
        c = rgb(atm);
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const dx = (((x + 0.5) / N) * 2 - 1) * 1.45,
            dy = (((y + 0.5) / N) * 2 - 1) * 1.45,
            d = hypot(dx, dy);
          const f = d < 0.96 ? 0 : exp(-(d - 0.99) / 0.085) * 0.52 + exp(-(d - 0.99) / 0.2) * 0.13,
            s = smooth(-0.55, 0.85, dx / (d || 1));
          p.u32[y * N + x] =
            c[0] |
            (c[1] << 8) |
            (c[2] << 16) |
            (clamp(f * (0.06 + s * 0.94) * k * smooth(1.45, 1.2, d) * 255 + h01(x, y) - 0.5, 0, 255) << 24);
        }
      return p.put();
    });
  }

  /** @type {ArtApi['planet']} */
  function planet(g, body, x, y, r, spin, light, opts) {
    if (!(r > 0)) return;
    const lights = clamp((opts && opts.lights) || 0, 0, 1.5),
      fray = clamp((opts && opts.fray) || 0, 0, 1);
    drawPlanet(g, body, x, y, r, spin, light, lights, fray, false);
  }
  /** @param {G} g @param {WorldBody} body @param {number} x @param {number} y @param {number} r @param {number} spin @param {number} light @param {number} lights @param {number} fray @param {boolean} whole */
  function drawPlanet(g, body, x, y, r, spin, light, lights, fray, whole) {
    const type = body.type,
      ds = deviceScale(g),
      px = r * ds;
    if (type === 'belt') {
      belt(g, body.seed, x, y, r, spin, light, lights, fray, px);
      return;
    }
    if (type === 'station') {
      habitat(g, body.seed, x, y, r, spin, light, lights, fray, px);
      return;
    }
    if (type === 'relic') {
      shell(g, body.seed, x, y, r, spin, light, lights, fray, px);
      return;
    }
    const K = LOOK[type] || LOOK.barren;
    if (px < 1.5) {
      g.fillStyle = K.dot; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      return;
    }
    const W = world(body),
      ring = px > 3 ? W.ring : null,
      la = light - W.roll;
    g.save(); g.translate(x, y);
    if (K.halo > 0) {
      g.save(); g.rotate(light);
      const h = r * 1.45;
      g.drawImage(haloSprite(W.atm, K.halo * (1 - fray * 0.6)), -h, -h, h * 2, h * 2); g.restore();
    }
    g.rotate(W.roll);
    if (ring) ringHalf(g, ring, r, la, false, ds);
    let D = SIZES[SIZES.length - 1];
    for (let i = 0; i < SIZES.length; i++)
      if (SIZES[i] >= px * 1.92) {
        D = SIZES[i];
        break;
      }
    const t = texture(type, body.seed, tierFor(D), whole);
    const sq = D <= 40 ? 128 : D <= 96 ? 720 : 2880,
      lq = D <= 40 ? 64 : 360;
    const qs = floor((spin - floor(spin)) * sq),
      ql = round((la / TAU) * lq),
      key = qs + '|' + ql + '|' + lights.toFixed(2) + '|' + fray.toFixed(2) + '|' + t.k;
    let s = W.slots.get(D);
    if (!s) {
      if (W.slots.size > 2) W.slots.delete(/** @type {number} */ (W.slots.keys().next().value));
      const c = sheet(D, D);
      s = { px: c, g: pen(c, true), key: '' };
      W.slots.set(D, s);
    }
    if (s.key !== key) {
      const L = lens(D);
      shade(L, t, type, W.atm, qs / sq, (ql / lq) * TAU, lights, fray, ring);
      s.g.putImageData(L.px.im, 0, 0);
      s.key = key;
    }
    const e = (r * D) / (D - 2);
    g.drawImage(s.px, -e, -e, e * 2, e * 2);
    if (ring) ringHalf(g, ring, r, la, true, ds);
    g.restore();
    if (fray > 0.02 && px > 6) strands(g, body.seed, x, y, r, spin, fray, rgb(K.dot), px);
  }

  /** Loose ends: threads lifting off the limb and wandering into the dark.
   *  @param {G} g @param {number} seed @param {number} x @param {number} y @param {number} r @param {number} spin @param {number} fray @param {RGB} c @param {number} px */
  function strands(g, seed, x, y, r, spin, fray, c, px) {
    const n = ceil(fray * (px > 60 ? 34 : px > 20 ? 18 : 8)),
      ro = stream(seed ^ 0x3f3f),
      lw = max((0.7 * r) / px, r * 0.011);
    g.save(); g.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const a = ro() * TAU,
        turn = ro() < 0.72 ? 1 : -1,
        len = r * (0.25 + ro() * 0.95) * (0.35 + fray * 0.75),
        ph = ro() * TAU,
        sway = sin(spin * TAU * (1 + floor(ro() * 3)) + ph) * 0.12;
      const lift = 0.25 + ro() * 0.55,
        sx = x + cos(a) * r * 0.985,
        sy = y + sin(a) * r * 0.985,
        tx = -sin(a) * turn,
        ty = cos(a) * turn;
      const nx = cos(a + sway),
        ny = sin(a + sway);
      const x1 = sx + tx * len * 0.42 + nx * len * 0.03,
        y1 = sy + ty * len * 0.42 + ny * len * 0.03;
      const x2 = sx + tx * len * 0.72 + nx * len * lift,
        y2 = sy + ty * len * 0.72 + ny * len * lift;
      const cu = (ro() - 0.35) * 0.7,
        x3 = x2 + (nx * cu + tx * 0.24) * len,
        y3 = y2 + (ny * cu + ty * 0.24) * len;
      const gr = g.createLinearGradient(sx, sy, x3, y3),
        m = mixRgb(c, [92, 78, 122], 0.45 + ro() * 0.3);
      gr.addColorStop(0, css(m, 0.95));
      gr.addColorStop(0.55, css(mixRgb(m, [40, 34, 58], 0.5), 0.75));
      gr.addColorStop(1, css([44, 38, 62], 0));
      g.strokeStyle = gr; g.lineWidth = lw * (0.7 + ro() * 0.9); g.beginPath(); g.moveTo(sx - tx * r * 0.1, sy - ty * r * 0.1);
      g.quadraticCurveTo(sx, sy, sx + tx * r * 0.02, sy + ty * r * 0.02); g.bezierCurveTo(x1, y1, x2, y2, x3, y3); g.stroke();
    }
    g.restore();
  }

  // ---- the three bodies that are not spheres ----------------------------------

  /** @typedef {{ t: number, o: number, s: number, w: number, a: number, cx: number, cy: number, v: number[], c: RGB, ice: boolean }} Rock */
  const rockSets = /** @type {ReturnType<typeof lru<Rock[]>>} */ (lru(40));
  /** @param {G} g @param {number} seed @param {number} x @param {number} y @param {number} r @param {number} spin @param {number} light @param {number} lights @param {number} fray @param {number} px */
  function belt(g, seed, x, y, r, spin, light, lights, fray, px) {
    const rocks = rockSets.get('belt' + seed, () => {
      const q = stream(seed),
        tone = q();
      return Array.from({ length: 46 }, (_, i) => {
        const s = i < 2 ? 0.2 + q() * 0.09 : i < 8 ? 0.09 + q() * 0.07 : 0.018 + q() * 0.045,
          k = i < 8 ? 9 : 6;
        const c = mixRgb(tone < 0.5 ? rgb('#8a7c6d') : rgb('#7c7f88'), rgb('#cabba4'), q() * 0.5);
        return {
          t: i < 2 ? 0.34 + i * 0.27 + q() * 0.08 : q(),
          o: (q() + q() - 1) * (i < 8 ? 0.2 : 0.42),
          s,
          w: (1 + floor(q() * 4)) * (q() < 0.5 ? -1 : 1),
          a: q() * TAU,
          cx: (q() - 0.5) * 0.5,
          cy: (q() - 0.5) * 0.5,
          v: Array.from({ length: k }, () => 0.68 + q() * 0.42),
          c,
          ice: q() < 0.12,
        };
      }).sort((a, b) => a.s - b.s);
    });
    const tiny = px < 9,
      lean = (h01(seed, 3) - 0.5) * 0.7;
    g.save(); g.translate(x, y); g.rotate(lean); g.lineJoin = 'round';
    if (!tiny) {
      // the dust the rocks swim in
      g.save(); g.scale(1, 0.36);
      glow(g, [120, 108, 94], 0, 0, r * 1.45, 0.16, 2.2);
      g.restore();
      for (let i = 0; i < 70; i++) {
        const t = (h01(seed, i) + spin * 0.5 + 1) % 1,
          u = t * 2 - 1,
          d = (h01(i, seed) - 0.5) * 0.62;
        g.fillStyle = ink(0.3 * (1 - u * u) * h01(i, 9));
        const s = max((0.6 * r) / px, r * 0.009);
        g.fillRect(u * r * 1.3, (u * u * 0.34 - 0.12 + d * (1 - abs(u) * 0.5)) * r, s, s);
      }
    }
    const la = light - lean,
      lx = cos(la),
      ly = sin(la);
    for (const k of rocks) {
      if (tiny && k.s < 0.05) continue;
      const u = ((k.t + spin * (k.s > 0.17 ? 0 : 0.5) + 2) % 1) * 2 - 1,
        edge = clamp((1 - abs(u)) * 5, 0, 1),
        s = k.s * r * (tiny ? 1.5 : 1) * edge;
      if ((s * px) / r < 0.35) continue;
      const rx = u * r * 1.22,
        ry = (u * u * 0.34 - 0.12 + k.o * (1 - abs(u) * 0.4)) * r;
      if ((s * px) / r < 1.6) {
        g.fillStyle = css(k.c, 0.85); g.fillRect(rx - s * 0.7, ry - s * 0.7, s * 1.4, s * 1.4);
        continue;
      }
      const an = k.a + spin * TAU * k.w,
        n = k.v.length,
        col = k.ice ? mixRgb(k.c, [205, 232, 246], 0.75) : k.c,
        ca = cos(an),
        sa = sin(an);
      const px0 = rx + (k.cx * ca - k.cy * sa) * s,
        py0 = ry + (k.cx * sa + k.cy * ca) * s;
      for (let i = 0; i < n; i++) {
        const a0 = an + (i / n) * TAU,
          a1 = an + ((i + 1) / n) * TAU,
          v0 = k.v[i] * s,
          v1 = k.v[(i + 1) % n] * s,
          am = (a0 + a1) / 2 + (k.v[i] - k.v[(i + 1) % n]) * 1.1;
        const l = clamp((cos(am) * lx + sin(am) * ly) * 0.8 + 0.42, 0.07, 1.15) * (0.92 + k.v[i] * 0.2);
        const f = css([col[0] * l, col[1] * l, col[2] * l]);
        g.fillStyle = f; g.strokeStyle = f; g.lineWidth = (0.6 * r) / px; g.beginPath(); g.moveTo(px0, py0);
        g.lineTo(rx + cos(a0) * v0, ry + sin(a0) * v0); g.lineTo(rx + cos(a1) * v1, ry + sin(a1) * v1); g.closePath(); g.fill();
        g.stroke();
      }
      if (k.s > 0.1 && !tiny) {
        g.fillStyle = 'rgba(0,0,0,0.28)';
        for (let i = 0; i < 3; i++) {
          const a = an + i * 2.3 + k.a,
            d = s * (0.25 + i * 0.13);
          g.beginPath(); g.ellipse(rx + cos(a) * d, ry + sin(a) * d, s * 0.13, s * 0.09, a, 0, TAU); g.fill();
        }
        if (lights > 0)
          for (let i = 0; i < 5; i++) {
            const a = an + i * 0.5 + 1.2,
              d = s * (0.3 + h01(i, seed) * 0.4),
              b = max((0.9 * r) / px, r * 0.012);
            g.fillStyle = `rgba(255,205,130,${min(1, 0.85 * lights)})`; g.fillRect(rx + cos(a) * d, ry + sin(a) * d, b, b);
          }
      }
    }
    g.restore();
    if (fray > 0.02 && px > 6) strands(g, seed, x, y, r * 0.55, spin, fray, [120, 108, 94], px);
  }

  /** A wheel you could live in. @param {G} g @param {number} seed @param {number} x @param {number} y @param {number} r @param {number} spin @param {number} light @param {number} lights @param {number} fray @param {number} px */
  function habitat(g, seed, x, y, r, spin, light, lights, fray, px) {
    const lean = -0.32 + (h01(seed, 5) - 0.5) * 0.4,
      la = light - lean,
      sq = 0.38,
      lx = cos(la),
      u = r / px,
      twin = h01(seed, 8) < 0.45,
      glowK = 0.35 + lights * 0.65;
    const lit = (/** @type {number} */ a) => clamp(0.34 + 0.5 * (cos(a) * lx + sin(a) * sin(la) * 0.7), 0.1, 0.95);
    g.save(); g.translate(x, y); g.rotate(lean); g.lineCap = 'butt'; g.lineJoin = 'round';
    if (px < 9) {
      g.strokeStyle = '#8d99a8'; g.lineWidth = max(u, r * 0.2); g.beginPath(); g.ellipse(0, 0, r * 0.9, r * 0.9 * sq, 0, 0, TAU);
      g.stroke(); g.strokeStyle = '#c3cdd8'; g.lineWidth = max(u, r * 0.16); g.beginPath(); g.moveTo(0, -r * 0.8);
      g.lineTo(0, r * 0.8); g.stroke(); g.fillStyle = `rgba(255,214,150,${(0.5 + glowK * 0.5).toFixed(2)})`;
      g.fillRect(-u, -u, u * 2, u * 2); g.restore();
      return;
    }
    const wheel = (/** @type {number} */ cy, /** @type {number} */ R, /** @type {boolean} */ front) => {
      const a0 = front ? 0 : PI,
        th = r * 0.15,
        N = 18;
      for (let i = 0; i < N; i++) {
        // the rim, facet by facet
        const a = a0 + (i / N) * PI,
          b = a0 + ((i + 1.04) / N) * PI,
          l = lit((a + b) / 2) * (front ? 1 : 0.5);
        g.fillStyle = css([128 * l + 8, 142 * l + 10, 160 * l + 14]); g.beginPath();
        g.ellipse(0, cy - th / 2, R, R * sq, 0, a, b); g.ellipse(0, cy + th / 2, R, R * sq, 0, b, a, true); g.closePath();
        g.fill();
      }
      g.strokeStyle = front ? 'rgba(214,226,240,0.85)' : 'rgba(150,166,186,0.4)'; g.lineWidth = max(u * 0.8, r * 0.009);
      g.beginPath(); g.ellipse(0, cy - th / 2, R, R * sq, 0, a0, a0 + PI); g.stroke();
      g.strokeStyle = front ? 'rgba(160,176,196,0.5)' : 'rgba(110,124,142,0.28)'; g.beginPath();
      g.ellipse(0, cy + th / 2, R, R * sq, 0, a0, a0 + PI); g.stroke();
      const n = 44; // windows ride the spin
      for (let i = 0; i < n; i++) {
        const a = ((i + ((spin * n) % 1)) / n) * TAU,
          s = sin(a);
        if (s > 0 !== front) continue;
        const id = floor(i - floor(spin * n)),
          on = h01((id % n) + n, seed) < 0.3 + glowK * 0.6,
          foreshort = abs(s) * 0.75 + 0.25,
          ww = r * 0.045 * foreshort,
          hh = th * 0.2;
        g.fillStyle = on
          ? `rgba(255,${200 + floor(h01(i, 2) * 30)},140,${((front ? 0.95 : 0.4) * glowK).toFixed(2)})`
          : 'rgba(10,14,20,0.6)';
        const wx = cos(a) * R,
          wy = cy + s * R * sq;
        g.fillRect(wx - ww / 2, wy - th * 0.26, ww, hh);
        if (h01(i, 4) < 0.7) g.fillRect(wx - ww / 2, wy + th * 0.08, ww, hh);
      }
    };
    const spokes = (/** @type {number} */ cy, /** @type {number} */ R, /** @type {boolean} */ front) => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + spin * TAU,
          s = sin(a);
        if (s >= 0 !== front) continue;
        g.strokeStyle = front ? '#7e8b9c' : '#454f5c'; g.lineWidth = max(u, r * 0.032); g.beginPath(); g.moveTo(0, cy);
        g.lineTo(cos(a) * R, cy + s * R * sq); g.stroke();
      }
    };
    const vane = (/** @type {number} */ yy, /** @type {number} */ sgn) => {
      // solar sails on the spindle
      g.fillStyle = '#14233c'; g.strokeStyle = 'rgba(120,170,230,0.75)'; g.lineWidth = max(u * 0.7, r * 0.007);
      for (const s of [-1, 1]) {
        g.beginPath(); g.rect(s * r * 0.1, yy, s * r * 0.46, sgn * r * 0.2); g.fill(); g.stroke();
        if (px > 24) {
          g.globalAlpha = 0.45; g.beginPath();
          for (let i = 1; i < 5; i++) {
            g.moveTo(s * r * (0.1 + 0.092 * i), yy); g.lineTo(s * r * (0.1 + 0.092 * i), yy + sgn * r * 0.2);
          }
          g.moveTo(s * r * 0.1, yy + sgn * r * 0.1); g.lineTo(s * r * 0.56, yy + sgn * r * 0.1); g.stroke(); g.globalAlpha = 1;
        }
      }
    };
    const spindle = (/** @type {number} */ y0, /** @type {number} */ y1, /** @type {number} */ w) => {
      const gr = g.createLinearGradient(-w, 0, w, 0),
        a = lit(PI),
        b = lit(0);
      gr.addColorStop(0, css([150 * a, 164 * a, 184 * a]));
      gr.addColorStop(0.5, css([(120 * (a + b)) / 2, (134 * (a + b)) / 2, (152 * (a + b)) / 2]));
      gr.addColorStop(1, css([150 * b, 164 * b, 184 * b]));
      g.fillStyle = gr; g.fillRect(-w, y0, w * 2, y1 - y0); g.strokeStyle = 'rgba(206,218,232,0.5)';
      g.lineWidth = max(u * 0.7, r * 0.006); g.strokeRect(-w, y0, w * 2, y1 - y0);
    };
    const ys = twin ? [-0.16, 0.24] : [0];
    vane(-r * 0.92, 1);
    spindle(-r, r, r * 0.045);
    for (const k of ys) {
      wheel(k * r, r * (twin ? 0.84 : 0.95), false);
      spokes(k * r, r * (twin ? 0.84 : 0.95), false);
    }
    spindle(-r * 0.34, r * 0.42, r * 0.115);
    if (px > 20)
      for (let i = 0; i < 6; i++) {
        g.fillStyle = `rgba(255,214,150,${(glowK * 0.9).toFixed(2)})`;
        g.fillRect(-r * 0.07 + (i % 2) * r * 0.08, (-0.27 + i * 0.1) * r, r * 0.05, r * 0.022);
      }
    for (const k of ys) {
      spokes(k * r, r * (twin ? 0.84 : 0.95), true);
      wheel(k * r, r * (twin ? 0.84 : 0.95), true);
    }
    vane(r * 0.92, -1);
    glow(g, [255, 214, 150], 0, 0, r * 0.4, 0.22 * glowK);
    const blink = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(spin * TAU * 24), 3);
    glow(g, [255, 90, 90], 0, -r, r * 0.16, blink);
    glow(g, [120, 230, 255], 0, r, r * 0.16, 1.05 - blink);
    g.restore();
    if (fray > 0.02) strands(g, seed, x, y, r * 0.8, spin, fray, [140, 152, 168], px);
  }

  /** What the Loomkeepers left: a sphere that was being woven, and stopped.
   *  @param {G} g @param {number} seed @param {number} x @param {number} y @param {number} r @param {number} spin @param {number} light @param {number} lights @param {number} fray @param {number} px */
  function shell(g, seed, x, y, r, spin, light, lights, fray, px) {
    const small = px < 14,
      nLat = small ? 6 : px < 50 ? 10 : 15,
      nLon = small ? 10 : px < 50 ? 18 : 28,
      sub = small ? 1 : px < 50 ? 2 : 3,
      u = r / px;
    const o = h01(seed, 1) * 40,
      lean = (h01(seed, 2) - 0.5) * 0.8,
      lz = 0.34,
      lq = sqrt(1 - lz * lz),
      lx = cos(light - lean) * lq,
      ly = sin(light - lean) * lq,
      B = 5;
    /** @type {number[][]} */
    const back = Array.from({ length: B }, () => []),
      fore = Array.from({ length: B }, () => []);
    const torn = 0.16 + fray * 0.5;
    /** @param {number} la @param {number} lo @returns {[number, number, number]} */
    const at = (la, lo) => {
      const c = cos(la),
        s = sin(la),
        a = lo + spin * TAU,
        x1 = c * sin(a),
        z1 = c * cos(a);
      return [x1, s * AX + z1 * AZ, s * AZ - z1 * AX];
    };
    /** @param {number} la @param {number} lo */
    const gone = (la, lo) =>
      noise(cos(la) * cos(lo) * 1.5 + o, sin(la) * 1.5 + o, cos(la) * sin(lo) * 1.5) +
        noise(cos(lo) * 4 + o, la * 4, sin(lo) * 4) * 0.25 <
      torn - 0.36 - 0.1;
    /** @param {[number, number, number]} p @param {[number, number, number]} q */
    const seg = (p, q) => {
      const z = (p[2] + q[2]) / 2,
        l = clamp(((p[0] + q[0]) * lx + (p[1] + q[1]) * ly + z * 2 * lz) * 0.36 + 0.42, 0, 0.999);
      (z < 0 ? back : fore)[floor(l * B)].push(p[0], p[1], q[0], q[1]);
    };
    const dLa = PI / (nLat + 1),
      dLo = TAU / nLon;
    for (let i = 1; i <= nLat; i++)
      for (let j = 0; j < nLon; j++) {
        // weft: dips under every other warp
        const la = -PI / 2 + i * dLa,
          lo = j * dLo;
        if (gone(la, lo + dLo / 2)) continue;
        const g0 = small ? 0 : (i + j) & 1 ? 0.13 : 0,
          g1 = small ? 0 : (i + j) & 1 ? 0 : 0.13;
        let p = at(la, lo + dLo * g0);
        for (let s = 1; s <= sub; s++) {
          const q = at(la, lo + dLo * lerp(g0, 1 - g1, s / sub));
          seg(p, q);
          p = q;
        }
      }
    for (let j = 0; j < nLon; j++)
      for (let i = 0; i <= nLat; i++) {
        // warp
        if ((i === 0 || i === nLat) && j & 1) continue;
        const la = -PI / 2 + i * dLa,
          lo = j * dLo;
        if (gone(la + dLa / 2, lo)) continue;
        const g0 = small || i === 0 ? 0 : (i + j) & 1 ? 0 : 0.13,
          g1 = small || i === nLat ? 0 : (i + 1 + j) & 1 ? 0 : 0.13;
        let p = at(la + dLa * g0, lo);
        for (let s = 1; s <= sub; s++) {
          const q = at(la + dLa * lerp(g0, 1 - g1, s / sub), lo);
          seg(p, q);
          p = q;
        }
      }
    /** @param {number[][]} set @param {boolean} front */
    const lay = (set, front) => {
      for (let b = 0; b < B; b++) {
        const s = set[b];
        if (!s.length) continue;
        const t = (b + 0.5) / B,
          c = mixRgb([64, 46, 30], [255, 226, 168], front ? t : t * 0.42),
          w = max(front ? u : u * 0.7, r * (small ? 0.05 : 0.026) * (front ? 1 : 0.7));
        const path = () => {
          g.beginPath();
          for (let i = 0; i < s.length; i += 4) {
            g.moveTo(s[i] * r, s[i + 1] * r); g.lineTo(s[i + 2] * r, s[i + 3] * r);
          }
          g.stroke();
        };
        if (front && !small) {
          g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = w * 2.1;
          path();
        }
        g.strokeStyle = css(c, front ? 0.98 : 0.6); g.lineWidth = w;
        path();
      }
    };
    g.save(); g.translate(x, y); g.rotate(lean); g.lineCap = small ? 'round' : 'butt';
    lay(back, false);
    const p = 0.75 + 0.25 * sin(spin * TAU * 9);
    glow(g, [90, 210, 230], 0, 0, r * 0.95, 0.42 * p * (1 - fray * 0.5) + lights * 0.1, 3);
    glow(g, [225, 250, 255], 0, 0, r * 0.3, 0.85 * p * (1 - fray * 0.6), 3.4);
    lay(fore, true);
    g.restore();
    if (fray > 0.02) strands(g, seed, x, y, r, spin, fray, [190, 150, 96], px);
  }

  // ===================================================================== stars

  /** @type {Record<string, { tint: string, hot: string, cool: string, spots: number, halo: number, reach: number, corona: number, bright: number }>} */
  const STAR = {
    M: { tint: '#ff8a55', hot: '#ffd9a8', cool: '#c23c1c', spots: 7, halo: 0.55, reach: 1.0, corona: 0.6, bright: 1.0 },
    K: { tint: '#ffb765', hot: '#fff0cc', cool: '#e06c24', spots: 5, halo: 0.6, reach: 1.0, corona: 0.6, bright: 1.08 },
    G: { tint: '#ffe0a0', hot: '#fffbe8', cool: '#f5a23c', spots: 4, halo: 0.65, reach: 1.05, corona: 0.7, bright: 1.14 },
    F: { tint: '#fff4e4', hot: '#ffffff', cool: '#ecc99a', spots: 2, halo: 0.68, reach: 1.1, corona: 0.7, bright: 1.12 },
    A: { tint: '#d3e0ff', hot: '#ffffff', cool: '#8eaaf0', spots: 0, halo: 0.72, reach: 1.2, corona: 0.8, bright: 1.12 },
    B: { tint: '#a9c6ff', hot: '#f6faff', cool: '#5c86ea', spots: 0, halo: 0.78, reach: 1.3, corona: 0.9, bright: 1.14 },
    O: { tint: '#8fb2ff', hot: '#f0f6ff', cool: '#4464e0', spots: 0, halo: 0.88, reach: 1.5, corona: 1.0, bright: 1.18 },
    GIANT: { tint: '#ff7a42', hot: '#ffd08c', cool: '#b8300f', spots: 3, halo: 0.6, reach: 1.15, corona: 0.9, bright: 1.02 },
    DWARF: { tint: '#dfeaff', hot: '#ffffff', cool: '#a8c0f0', spots: 0, halo: 0.9, reach: 1.5, corona: 0.35, bright: 1.25 },
    NEUTRON: { tint: '#bfe6ff', hot: '#ffffff', cool: '#7ab8ff', spots: 0, halo: 0.9, reach: 1.6, corona: 0.4, bright: 1.3 },
    HOLE: { tint: '#ffb46b', hot: '#fff2da', cool: '#c04a18', spots: 0, halo: 0.4, reach: 1.0, corona: 0, bright: 1 },
    PROTO: { tint: '#ff8c74', hot: '#ffdcae', cool: '#b02c40', spots: 3, halo: 0.6, reach: 1.2, corona: 0.9, bright: 0.98 },
    CARBON: { tint: '#e0281c', hot: '#ff8a4e', cool: '#5c0a0c', spots: 9, halo: 0.5, reach: 1.15, corona: 0.7, bright: 0.95 },
    BROWN: { tint: '#8f4646', hot: '#d98a6a', cool: '#3c1626', spots: 1, halo: 0.22, reach: 0.8, corona: 0.12, bright: 0.8 },
  };
  /** Streaming plasma round the limb, drawn twice and turned against itself. @param {string} id */
  function coronaSprite(id) {
    return glows.get('corona' + id, () => {
      const N = 256,
        p = pixels(N, N),
        c = rgb(STAR[id].tint),
        h = rgb(STAR[id].hot),
        o = hashText(id) % 97;
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
          const dx = (((x + 0.5) / N) * 2 - 1) * 2.4,
            dy = (((y + 0.5) / N) * 2 - 1) * 2.4,
            d = hypot(dx, dy);
          if (d < 0.9 || d > 2.4) {
            p.u32[y * N + x] = 0;
            continue;
          }
          const ux = dx / d,
            uy = dy / d,
            n = fbm(ux * 3.4 + o, uy * 3.4 + o, d * 0.8, 4),
            f = fbm(ux * 9 + o, uy * 9, d * 1.7 + 5, 3);
          const v = exp(-(d - 0.96) / (0.16 + max(0, n) * 0.62)) * (0.5 + n * 0.75 + f * 0.5) * smooth(2.4, 1.6, d),
            k = mixRgb(c, h, clamp(1.5 - d, 0, 0.7));
          p.u32[y * N + x] = k[0] | (k[1] << 8) | (k[2] << 16) | (clamp(v * 210 + h01(x, y) - 0.5, 0, 255) << 24);
        }
      return p.put();
    });
  }
  /** Small stars: glow and core in one stamp. @param {string} id */
  function sparkSprite(id) {
    return glows.get('spark' + id, () => {
      const S = STAR[id],
        s = sheet(96, 96),
        g = pen(s),
        gr = g.createRadialGradient(48, 48, 0, 48, 48, 48),
        t = rgb(S.tint),
        h = rgb(S.hot),
        dimK = id === 'BROWN' ? 0.7 : 1;
      gr.addColorStop(0, css(h, dimK));
      gr.addColorStop(0.17, css(mixRgb(h, t, 0.35), dimK));
      gr.addColorStop(0.215, css(t, 0.8 * dimK));
      gr.addColorStop(0.27, css(t, 0.42 * S.halo));
      gr.addColorStop(0.45, css(t, 0.15 * S.halo));
      gr.addColorStop(0.7, css(t, 0.04 * S.halo));
      gr.addColorStop(1, css(t, 0));
      g.fillStyle = gr; g.fillRect(0, 0, 96, 96);
      return s;
    });
  }
  /** @type {Map<string, { px: HTMLCanvasElement, g: G, key: string }>} */
  const starSlots = new Map();
  /** The photosphere: two drifting samples of one texture, limb-darkened.
   *  @param {G} g @param {string} id @param {number} x @param {number} y @param {number} r @param {number} t @param {number} px */
  function photosphere(g, id, x, y, r, t, px) {
    let D = SIZES[SIZES.length - 1];
    for (let i = 1; i < SIZES.length; i++)
      if (SIZES[i] >= px * 1.92) {
        D = SIZES[i];
        break;
      }
    const T = texture('star:' + id, hashText(id), min(9, tierFor(D)), false),
      sq = D < 100 ? 720 : 2880,
      sp = t / 200000,
      s1 = floor((sp - floor(sp)) * sq) / sq,
      sp2 = t / 91000 + 0.37,
      s2 = floor((sp2 - floor(sp2)) * sq) / sq;
    const slot = id + D,
      key = s1 + '|' + s2 + '|' + T.k;
    let s = starSlots.get(slot);
    if (!s) {
      if (starSlots.size > 6) starSlots.clear();
      const c = sheet(D, D);
      s = { px: c, g: pen(c, true), key: '' };
      starSlots.set(slot, s);
    }
    if (s.key !== key) {
      const L = lens(D),
        { n, ix, U, V, lim, al } = L,
        out = L.px.u32,
        { col, k, w, h } = T,
        S = STAR[id],
        cool = rgb(S.cool),
        su = 20 - k,
        sv = 21 - k,
        wm = w - 1;
      const o1 = floor((1 - s1) * 1048576),
        o2 = floor((1 - s2) * 1048576),
        b = S.bright,
        soft = 1 / 255;
      for (let i = 0; i < n; i++) {
        const y0 = V[i] >> sv,
          a = col[(y0 << k) + ((((U[i] + o1) & 1048575) >> su) & wm)],
          c = col[((h - 1 - y0) << k) + ((((U[i] + o2) & 1048575) >> su) & wm)];
        const m = lim[i] * soft,
          e = m * m,
          f = (1.16 - 0.34 * m - 0.36 * e) * b,
          q = e * 0.55;
        let R = ((a & 255) * 0.58 + (c & 255) * 0.42) * f,
          G2 = (((a >> 8) & 255) * 0.58 + ((c >> 8) & 255) * 0.42) * f,
          B = (((a >> 16) & 255) * 0.58 + ((c >> 16) & 255) * 0.42) * f;
        R += (cool[0] - R) * q;
        G2 += (cool[1] - G2) * q;
        B += (cool[2] - B) * q;
        out[ix[i]] = (R > 255 ? 255 : R) | ((G2 > 255 ? 255 : G2) << 8) | ((B > 255 ? 255 : B) << 16) | (al[i] << 24);
      }
      s.g.putImageData(L.px.im, 0, 0);
      s.key = key;
    }
    const e = (r * D) / (D - 2);
    g.drawImage(s.px, x - e, y - e, e * 2, e * 2);
  }

  /** @type {ArtApi['star']} */
  function star(g, id, x, y, r, now, still) {
    if (!(r > 0)) return;
    const t = still ? 0 : now,
      px = r * deviceScale(g),
      S = STAR[id] || STAR.G,
      was = g.globalCompositeOperation,
      tint = rgb(S.tint);
    if (id === 'HOLE') {
      hole(g, x, y, r, t, px);
      return;
    }
    if (id === 'NEUTRON') {
      pulsar(g, x, y, r, t, px);
      return;
    }
    if (px < 7 && id !== 'PROTO') {
      const h = r * 4.8 * (id === 'DWARF' ? 0.8 : 1),
        k = 1 + sin(t / 1900 + x) * 0.03;
      g.drawImage(sparkSprite(id), x - h * k, y - h * k, h * 2 * k, h * 2 * k);
      return;
    }
    g.globalCompositeOperation = 'lighter';
    const breath = 1 + sin(t / 2600) * 0.02;
    glow(g, tint, x, y, r * 5.4 * S.reach * breath, S.halo * 0.36, 4.6);
    glow(g, mixRgb(tint, [255, 255, 255], 0.25), x, y, r * 2.3, S.halo * 0.9, 2.4);
    if (px > 13 && S.corona) {
      const c = coronaSprite(id),
        h = r * 2.4;
      g.globalAlpha = S.corona * 0.8;
      for (const d of [1, -1]) {
        g.save(); g.translate(x, y); g.rotate((d * t) / 52000 + (d < 0 ? 2.1 : 0));
        g.scale(1 + 0.03 * sin((t / 3300) * d + 1), 1); g.drawImage(c, -h, -h, h * 2, h * 2); g.restore();
      }
      g.globalAlpha = 1;
    }
    g.globalCompositeOperation = was;
    if (id === 'PROTO') cradle(g, x, y, r, t, false);
    if (px >= 7) photosphere(g, id, x, y, r, t, px);
    else {
      const h = r * 4.8;
      g.drawImage(sparkSprite(id), x - h, y - h, h * 2, h * 2);
    }
    if (id === 'DWARF') {
      g.globalCompositeOperation = 'lighter';
      glow(g, [255, 255, 255], x, y, r * 1.5, 0.75, 2);
      g.globalCompositeOperation = was;
    }
    if (id === 'PROTO') cradle(g, x, y, r, t, true);
    if (id === 'CARBON' && px > 10) {
      // soot shells it has coughed off
      g.save(); g.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        const a = h01(i, 7) * TAU + (t / 90000) * (i & 1 ? 1 : -1),
          d = r * (1.35 + i * 0.12),
          w = 0.5 + h01(i, 3) * 1.1;
        g.strokeStyle = `rgba(120,26,22,${(0.34 - i * 0.03).toFixed(3)})`; g.lineWidth = r * (0.03 + h01(i, 5) * 0.045);
        g.beginPath(); g.arc(x, y, d, a, a + w); g.stroke();
      }
      g.restore();
    }
  }

  /** The dust a protostar is still made of. @param {G} g @param {number} x @param {number} y @param {number} r @param {number} t @param {boolean} front */
  function cradle(g, x, y, r, t, front) {
    const c = glows.get('cradle', () => {
      const N = 320,
        p = pixels(N, N);
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const dx = (((i + 0.5) / N) * 2 - 1) * 3.6,
            dy = (((j + 0.5) / N) * 2 - 1) * 3.6,
            d = hypot(dx, dy),
            a = atan2(dy, dx) + 3.4 * Math.log(max(0.4, d));
          const n = fbm(cos(a) * 1.7 * sqrt(d) + 3, sin(a) * 1.7 * sqrt(d), d * 1.2, 5),
            f = noise(cos(a) * 5, sin(a) * 5, d * 7);
          const v = smooth(1.18, 1.7, d) * smooth(3.55, 2.0, d) * clamp(0.62 + n * 1.25 + f * 0.2, 0, 1),
            k = mixRgb([255, 176, 120], [92, 38, 58], clamp((d - 1.1) / 1.7 - n * 0.3, 0, 1));
          p.u32[j * N + i] = k[0] | (k[1] << 8) | (k[2] << 16) | (clamp(v * 235 + h01(i, j) - 0.5, 0, 255) << 24);
        }
      return p.put();
    });
    const h = r * 3.6;
    g.save(); g.translate(x, y); g.rotate(-0.36); g.beginPath(); g.rect(-h, front ? 0 : -h, h * 2, h); g.clip(); g.scale(1, 0.3);
    g.rotate(t / 21000); g.drawImage(c, -h, -h, h * 2, h * 2); g.restore();
  }

  /** @param {G} g @param {number} x @param {number} y @param {number} r @param {number} t @param {number} px */
  function pulsar(g, x, y, r, t, px) {
    const w = (t / 2300) * TAU + 0.9,
      tilt = 0.85,
      was = g.globalCompositeOperation;
    // the beam sweeps a cone about a leaning axis; when it faces us, we get the flash
    const bx = sin(tilt) * cos(w),
      by0 = cos(tilt),
      bz = sin(tilt) * sin(w),
      ca = cos(0.5),
      sa = sin(0.5),
      sx = bx * ca + by0 * sa,
      sy = -(by0 * ca - bx * sa),
      len = hypot(sx, sy),
      ang = atan2(sy, sx),
      face = pow(max(0, abs(bz) - 0.3) / 0.55, 2);
    const beam = glows.get('beam', () => {
      const W = 256,
        H = 64,
        p = pixels(W, H);
      for (let j = 0; j < H; j++)
        for (let i = 0; i < W; i++) {
          const u = (i + 0.5) / W,
            v = (((j + 0.5) / H) * 2 - 1) / (0.1 + u * 0.8),
            a = exp(-v * v * 5) * pow(1 - u, 1.6) * (0.85 + 0.15 * noise(u * 14, v * 2, 3));
          p.u32[j * W + i] =
            (185 + 60 * exp(-v * v * 20)) | (228 << 8) | (255 << 16) | (clamp(a * 255 + h01(i, j) - 0.5, 0, 255) << 24);
        }
      return p.put();
    });
    g.save(); g.globalCompositeOperation = 'lighter';
    glow(g, [120, 180, 255], x, y, r * 6.5, 0.34, 4.4);
    glow(g, [200, 235, 255], x, y, r * 2.8, 0.6 + face * 0.35, 3);
    if (px > 5) {
      g.save(); g.translate(x, y); g.rotate(ang + PI / 2); g.strokeStyle = 'rgba(140,195,255,0.15)';
      g.lineWidth = max((0.6 * r) / px, r * 0.03); // field lines
      for (let i = 1; i < 5; i++)
        for (const s of [-1, 1]) {
          g.beginPath(); g.ellipse(s * r * i * 0.62, 0, r * i * 0.62, r * i * 0.44 * (0.4 + 0.6 * len), 0, 0, TAU); g.stroke();
        }
      g.restore();
    }
    const L = r * 9 * (0.25 + len * 0.75),
      wd = r * 1.5 * (1.5 - len * 0.6);
    for (const s of [0, PI]) {
      g.save(); g.translate(x, y); g.rotate(ang + s); g.globalAlpha = 0.95 - (s ? 0.25 : 0); g.drawImage(beam, 0, -wd, L, wd * 2);
      g.restore();
    }
    g.globalAlpha = 1;
    glow(g, [255, 255, 255], x, y, r * (1.35 + face * 0.7), 1, 2.6);
    g.globalCompositeOperation = was; g.restore(); g.fillStyle = '#f7fcff'; g.beginPath(); g.arc(x, y, r * 0.52, 0, TAU);
    g.fill();
  }

  // A black hole's disc by Beloborodov's bending: cheap, and honest enough to
  // lift the far side of the disc over the shadow where it belongs.
  const RS = 0.235,
    H_IN = 3,
    H_OUT = 9.6,
    H_LEAN = 0.17;
  /** Screen impact parameter for disc radius q (in rs) at bend angle cosine cp. @param {number} q @param {number} cp */
  const bent = (q, cp) => {
    const v = 1 - 1 / q,
      ca = 1 - (1 - cp) * v;
    return (q * sqrt(max(0, 1 - ca * ca))) / sqrt(v);
  };
  /** @param {G} g @param {number} x @param {number} y @param {number} r @param {number} t @param {number} px */
  function hole(g, x, y, r, t, px) {
    const EXT = 10.4,
      big = px > 24,
      N = big ? 400 : 128;
    const c = glows.get('hole' + N, () => {
      const p = pixels(N, N),
        sL = sin(H_LEAN),
        cL = cos(H_LEAN);
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const X = (((i + 0.5) / N) * 2 - 1) * EXT,
            Y = (((j + 0.5) / N) * 2 - 1) * EXT,
            b = hypot(X, Y),
            cf = X / (b || 1),
            sf = Y / (b || 1);
          const psi = atan2(sL, sf * cL),
            cp = cos(psi);
          let R = 0,
            G2 = 0,
            B = 0,
            A = 0;
          if (b >= bent(H_IN, cp) && b <= bent(H_OUT, cp)) {
            let lo = H_IN,
              hi = H_OUT;
            for (let k = 0; k < 14; k++) {
              const m = (lo + hi) / 2;
              if (bent(m, cp) < b) lo = m;
              else hi = m;
            }
            const X3 = lo * sin(psi) * cf,
              az = atan2(lo * (sin(psi) * sf * sL + cp * cL), X3),
              n = fbm(cos(az) * 1.2 + lo * 1.5, sin(az) * 1.2, lo * 2.6, 4),
              dop = pow(1 + (0.36 * (-X3 / lo) * cL) / sqrt(lo / 3), 3);
            const v =
                pow(H_IN / lo, 1.5) * smooth(H_OUT, 6, lo) * smooth(H_IN * 0.98, H_IN * 1.12, lo) * (0.72 + n * 1.1) * dop * 1.5,
              h = clamp(v, 0, 2.2);
            R = min(255, 255 * min(1, h * 1.5));
            G2 = min(255, 235 * pow(min(1.1, h * 0.95), 1.3));
            B = min(255, 215 * pow(min(1.1, h * 0.72), 2));
            A = clamp(v * 1.5, 0, 1);
          }
          const ph = exp(-pow((b - 2.66) / 0.075, 2)) * (0.75 - cf * 0.35); // photon ring
          if (ph > 0.02) {
            R = min(255, R * A + 255 * ph);
            G2 = min(255, G2 * A + 226 * ph);
            B = min(255, B * A + 186 * ph);
            A = max(A, ph);
            const k = 1 / max(A, 0.01);
            R = min(255, R * min(1, k));
          } else if (b < 2.6 && A < 1 && !(sf > 0 && A > 0)) {
            if (A <= 0) {
              A = smooth(2.62, 2.54, b);
              R = G2 = B = 0;
            }
          }
          p.u32[j * N + i] = R | (G2 << 8) | (B << 16) | ((A * 255) << 24);
        }
      return p.put();
    });
    const h = EXT * RS * r,
      was = g.globalCompositeOperation;
    g.save(); g.translate(x, y); g.rotate(-0.24); g.globalCompositeOperation = 'lighter'; g.save(); g.scale(1, 0.5);
    glow(g, [255, 140, 66], 0, 0, r * 3.7, 0.3, 3.2);
    g.restore(); g.globalCompositeOperation = was; g.drawImage(c, -h, -h, h * 2, h * 2);
    if (px > 9) {
      // knots of hot gas, carried round and bent like the rest
      g.globalCompositeOperation = 'lighter';
      const sL = sin(H_LEAN),
        cL = cos(H_LEAN);
      for (let i = 0; i < 16; i++) {
        const q = 3.4 + h01(i, 4) * 4.6,
          az = h01(i, 8) * TAU - (t / 1000) * 4.6 * pow(q, -1.5) * 1.8,
          dx = cos(az),
          dy = sin(az) * sL,
          dz = sin(az) * cL,
          b = bent(q, dz),
          l = hypot(dx, dy) || 1;
        glow(
          g,
          i % 3 ? [255, 190, 120] : [255, 236, 210],
          (dx / l) * b * RS * r,
          (dy / l) * b * RS * r,
          r * (0.1 + h01(i, 2) * 0.12),
          0.55 * (1 - dx * 0.5),
          3,
        );
      }
      g.globalCompositeOperation = was;
    }
    g.restore();
  }

  // ===================================================================== ships

  /** @type {Map<string, Path2D>} */
  const paths = new Map();
  /** @param {string} d @returns {Path2D} */
  function path(d) {
    let p = paths.get(d);
    if (!p) {
      p = typeof Path2D === 'undefined' ? /** @type {Path2D} */ (/** @type {unknown} */ ({})) : new Path2D(d);
      paths.set(d, p);
    }
    return p;
  }
  /** Drawn on a 100-unit board, nose at +x, up is -y. A part is [kind, path]:
   *  h hull, b behind, m raised plate, x cargo box, c lit glass, a accent paint, l panel line, L strong line.
   *  @typedef {{ parts: Array<[string, string]>, win?: number[][], eng: number[][], lamp?: number[][] }} Plan */
  /** @type {Record<HullId, Plan>} */
  const HULL = {
    sparrow: {
      // a plucky pebble
      parts: [
        ['b', 'M-16 12L-30 27L-41 28L-30 9Z'],
        ['b', 'M-33-6L-47-10L-47 9L-33 7Z'],
        ['h', 'M38 3C38-9 25-20 4-22C-16-24-33-16-37-3C-39 9-27 19-6 20C18 21 38 15 38 3Z'],
        ['h', 'M-14-21C-20-26-28-36-31-39C-34-42-41-41-40-36L-35-9C-30-14-24-19-14-21Z'],
        ['a', 'M-30-37C-33-40-39-39-38-35L-37-29L-26-31Z'],
        ['c', 'M7-21C22-20 33-12 36-2C28 2 17 1 11-3C4-8 3-16 7-21Z'],
        ['m', 'M6 6C-6 4-18 7-29 15C-31 18-27 20-23 19L8 13Z'],
        ['l', 'M11-3C-6-6-24-4-37 1M-8-22C-12-14-12 8-8 20M20 1L22 18M16-19C14-13 15-6 19 0'],
        ['m', 'M-25-12L-13-14L-12-4L-24-3Z'],
        ['L', 'M-27-10L-23-11M-27-7L-23-8M-15-12L-11-13M-14-7L-10-8M-20-15L-20-11M-19-5L-18-1'],
        ['L', 'M-3 20L-6 27M14 19L17 26M-13 27L1 27M10 26L24 26M0-22L5-34'],
      ],
      eng: [[-47, 0, 8]],
      lamp: [[5, -35]],
    },
    courier: {
      // a needle with somewhere to be
      parts: [
        ['b', 'M-8 4L-28 21L-40 21L-28 4Z'],
        ['b', 'M-44 18C-36 15-22 16-14 21C-22 25-38 25-44 23Z'],
        ['h', 'M50 1C38-5 18-10-6-10L-33-8L-40-3L-40 5L-33 8L-4 8C18 8 38 6 50 1Z'],
        ['h', 'M-6-9L-26-26L-42-27L-30-7Z'],
        ['h', 'M-48-28C-38-33-18-32-9-27C-16-23-38-22-48-24Z'],
        ['c', 'M16-8C25-7 32-5 38-2.5L22-2C18-3 15-5 16-8Z'],
        ['a', 'M-38 0L44 0.4L38 2.4L-38 3Z'],
        ['l', 'M8-10L6 8M-12-10L-13 8M-26-9L-26 8M-30-30L-30-23M-21-31L-21-22.5M-14-13L-32-24M24-7L24 5'],
        ['m', 'M-8 8L8 7.5L5 12L-11 12Z'],
        ['l', 'M-4 8L-6 12M2 8L0 12'],
      ],
      eng: [
        [-41, 1, 6],
        [-48, -26, 4],
        [-45, 20.5, 4],
      ],
      lamp: [
        [50, 1],
        [-42, -28],
      ],
    },
    freighter: {
      // honest boxes on an honest spine
      parts: [
        ['b', 'M-38-4L30-4L30 4L-38 4Z'],
        ['x', 'M-31-22L-14-22L-14-4L-31-4Z'],
        ['x', 'M-12-22L5-22L5-4L-12-4Z'],
        ['x', 'M7-22L24-22L24-4L7-4Z'],
        ['x', 'M-31 4L-14 4L-14 21L-31 21Z'],
        ['x', 'M-12 4L5 4L5 21L-12 21Z'],
        ['x', 'M7 4L24 4L24 21L7 21Z'],
        [
          'l',
          'M-27-19L-27-7M-22.500-19L-22.500-7M-18-19L-18-7M-8-19L-8-7M-3.500-19L-3.500-7M1-19L1-7M11-19L11-7M15.500-19L15.500-7M20-19L20-7M-27 7L-27 18M-22.500 7L-22.500 18M-18 7L-18 18M-8 7L-8 18M-3.500 7L-3.500 18M1 7L1 18M11 7L11 18M15.500 7L15.500 18M20 7L20 18',
        ],
        ['h', 'M49 3C49-6 44-14 35-15L26-15L26 13L41 13C46 12 49 8 49 3Z'],
        ['c', 'M34-12C41-11 45-6 46-1L36-1L34-4Z'],
        ['a', 'M26 5L48.500 5L47.500 8L26 8Z'],
        ['h', 'M-33-17L-44-14L-49-9L-49 10L-44 14L-33 17Z'],
        ['l', 'M-44-14L-44 14M-49 0L-33 0M31-15L31 13M-38-16L-38 15'],
        ['L', 'M30-15L30-24M27-24L33-24'],
      ],
      win: [
        [28, -10, 2, 2],
        [28, -5, 2, 2],
      ],
      eng: [
        [-49, -5, 5],
        [-49, 5, 5],
      ],
      lamp: [
        [30, -25],
        [-40, -16],
      ],
    },
    liner: {
      // someone is always playing a piano aboard
      parts: [
        ['b', 'M-22-20L-27-33L-18-33L-13-20Z'],
        ['b', 'M-4-20L-9-31L0-31L5-20Z'],
        ['a', 'M-25.500-29L-27-33L-18-33L-16.500-29Z'],
        ['a', 'M-7.900-28L-9-31L0-31L1.200-28Z'],
        ['h', 'M50 3C45 9 32 14 10 16L-32 15C-42 14-47 8-49 1L-45-4L30-5C40-5 47-1 50 3Z'],
        ['h', 'M-37-4L-33-11L22-11L33-5Z'],
        ['h', 'M-30-11L-26-17L10-17L18-11Z'],
        ['m', 'M-23-17L-19-22L4-22L8-17Z'],
        ['a', 'M-48 3L49 3.500L46.500 6L-47.500 6Z'],
        ['l', 'M-30 15L-20 21L14 20L22 14.500M-10 16L-10 20.500M4 16L4 20.200'],
        ['c', 'M33-5C39-5 44-3 46.500 0L38 0L33-2.500Z'],
        ['L', 'M12-17L12-27M12-26L26-10M-23-22L-40-5'],
      ],
      win: [
        ...rowOf(-32, 24, 17, -9, 1.9, 2.3),
        ...rowOf(-25, 10, 11, -15.2, 1.9, 2.2),
        ...rowOf(-18, 4, 7, -20.6, 1.8, 2),
        ...rowOf(-42, 34, 23, -1.8, 1.9, 2.1),
        ...rowOf(-40, 26, 17, 8.6, 1.7, 1.8),
        ...rowOf(-28, 12, 10, 12, 1.4, 1.4),
      ],
      eng: [
        [-49, 0, 6],
        [-46, 9, 4.5],
      ],
      lamp: [
        [12, -28],
        [50, 3],
      ],
    },
    superhauler: {
      // a cathedral of containers
      parts: [
        ['b', 'M-1-44L1-44L2.500-30L-2.500-30Z'],
        ['L', 'M0-44L-32-9M0-44L31-8M-1-38L-18-18M1-38L18-18'],
        ['x', 'M-36-5L-27.500-5L-27.500-14L-36-14Z'],
        ['x', 'M-26.500-5L-18-5L-18-20L-26.500-20Z'],
        ['x', 'M-17-5L-8.500-5L-8.500-26L-17-26Z'],
        ['x', 'M8.500-5L17-5L17-26L8.500-26Z'],
        ['x', 'M18-5L26.500-5L26.500-20L18-20Z'],
        ['x', 'M27.500-5L34-5L34-12L27.500-12Z'],
        ['h', 'M-7.500-4L-7.500-31L0-38L7.500-31L7.500-4Z'],
        ['x', 'M-36 5L-24.500 5L-24.500 15L-36 15Z'],
        ['x', 'M-23.500 5L-12 5L-12 19L-23.500 19Z'],
        ['x', 'M-11 5L.500 5L.500 22L-11 22Z'],
        ['x', 'M1.500 5L13 5L13 19L1.500 19Z'],
        ['x', 'M14 5L25.500 5L25.500 15L14 15Z'],
        [
          'l',
          'M-36-9.500L-27.500-9.500M-26.500-10L-18-10M-26.500-15L-18-15M-17-10L-8.500-10M-17-15L-8.500-15M-17-20.500L-8.500-20.500M8.500-10L17-10M8.500-15L17-15M8.500-20.500L17-20.500M18-10L26.500-10M18-15L26.500-15M-36 10L-24.500 10M-23.500 9.700L-12 9.700M-23.500 14.300L-12 14.300M-11 9.200L.500 9.200M-11 13.500L.500 13.500M-11 17.700L.500 17.700M1.500 9.700L13 9.700M1.500 14.300L13 14.300M14 10L25.500 10',
        ],
        ['h', 'M50 2C49-5 44-8 38-8L34-8L34-5L-38-5L-38 5L34 5L34 9L42 9C47 8 50 6 50 2Z'],
        ['a', 'M-38-1L34-1L34 1L-38 1Z'],
        ['h', 'M-38-13L-46-11L-50-7L-50 8L-46 12L-38 14Z'],
        ['c', 'M40-6C45-5 47-3 48 0L41 0Z'],
        ['l', 'M-44-11L-44 12M-50 0L-38 0M-4-31L-4-12M4-31L4-12'],
      ],
      win: [
        [-2, -14, 1.4, 6],
        [1, -14, 1.4, 6],
        [-5, -12, 1.2, 4],
        [4.2, -12, 1.2, 4],
        [36, -4, 1.8, 1.8],
        [36, 3, 1.8, 1.8],
      ],
      eng: [
        [-50, -4, 5.5],
        [-50, 4, 5.5],
        [-49, 10, 3.5],
      ],
      lamp: [
        [0, -45],
        [-36, -15],
        [34, -13],
      ],
    },
    pathfinder: {
      // long legs, big ears
      parts: [
        ['L', 'M24 0L50-3M24 1L46 6M-22 0L-48 3'],
        ['b', 'M-2 6L-22 27L-38 29L-16 5Z'],
        ['h', 'M27 0C25-8 13-12-2-11C-14-10-23-5-25 0C-23 6-12 10 0 10C13 10 25 7 27 0Z'],
        ['h', 'M-4-10L-22-34L-41-37L-18-8Z'],
        ['l', 'M-8-14L-27-35M-12-12L-34-36M-11-19L-23-14M-16-26L-30-23M-8 12L-28 28M-4-11L-6 10M10-11L10 9.500'],
        ['h', 'M26-17C35-13 39-6 39 0C39 6 35 13 26 17C31 11 33 6 33 0C33-6 31-11 26-17Z'],
        ['L', 'M33 0L44 0M28-15L44 0L28 15'],
        ['c', 'M4-10.500C12-10.500 19-8 22-4.500L8-4Z'],
        ['a', 'M-24-1L26-1L26 1L-24 1Z'],
      ],
      eng: [[-26, 0, 6]],
      lamp: [
        [50, -3],
        [44, 0],
        [-48, 3],
        [-41, -37],
      ],
    },
    surveyor: {
      // a laboratory wearing a halo
      parts: [
        ['L', 'M16-12L28-30M16 12L28 30M-30-6L-42-20'],
        ['h', 'M31-36A5 5 0 1 0 31.010-36Z'],
        ['h', 'M31 26A5 5 0 1 0 31.010 26Z'],
        ['b', 'M-9-34C-4-34-1-19-1 0C-1 19-4 34-9 34L-12 34C-7 30-5 16-5 0C-5-16-7-30-12-34Z'],
        ['h', 'M38 0C38-9 31-15 22-15C13-15 8-11 4-7L-28-8L-38-5L-38 6L-28 8L4 7C8 11 13 15 22 15C31 15 38 9 38 0Z'],
        ['h', 'M-9-34C-14-34-17-19-17 0C-17 19-14 34-9 34L-12.500 34C-18 32-21.500 17-21.500 0C-21.500-17-18-32-12.500-34Z'],
        ['c', 'M36-2C35-8 30-12.500 23-12.500C18-12.500 15-11 12-8L16-2Z'],
        ['a', 'M-37-1L11-1L11 1.500L-37 1.500Z'],
        [
          'l',
          'M-28-8L-28 8M-4-7.500L-4 7.500M4-7L4 7M22 0L22 15M11 0L38 0M-19.500-12L-15.500-12M-20-4L-16-4M-20 5L-16 5M-19.500 13L-15.500 13',
        ],
        ['h', 'M-50-24C-46-17-39-15-34-17C-38-19-44-21-50-24Z'],
        ['L', 'M-42-20L-44-28'],
      ],
      win: [
        [-26, -5, 1.8, 1.8],
        [-26, 3.2, 1.8, 1.8],
        [26, 4, 2, 2],
        [30, 4, 2, 2],
        [18, 4, 2, 2],
      ],
      eng: [[-39, 0.5, 7]],
      lamp: [
        [-44, -29],
        [31, -31],
        [31, 31],
      ],
    },
    corvette: {
      // a fist
      parts: [
        ['b', 'M-10 10L-30 27L-46 28L-32 8Z'],
        ['h', 'M50 1L26-9L-4-14L-32-14L-43-9L-43 9L-32 13L2 12L28 8Z'],
        ['h', 'M-12-13L-31-30L-47-31L-34-12Z'],
        ['m', 'M8-11L-6-13L-10-3L6-1L30-1L26-8Z'],
        ['m', 'M-14-13L-32-13L-36-2L-18-1Z'],
        ['l', 'M6 1L2 12M-18 1L-18 13M-36 0L46 1M20 3L16 10M-20-18L-37-30M-16 13L-34 27'],
        ['h', 'M-6-13L-2-20L9-20L13-11.500Z'],
        ['L', 'M9-18L28-18M9-15.500L24-15.500'],
        ['a', 'M50 1L34 4L-40 5L-40 7L30 6.500Z'],
        ['c', 'M22-7.500L32-5L36-2.500L24-3Z'],
      ],
      win: [
        [0, -17.5, 1.5, 1.5],
        [3.5, -17.5, 1.5, 1.5],
      ],
      eng: [
        [-43, -4, 5.5],
        [-43, 5, 5.5],
      ],
      lamp: [
        [-47, -31],
        [-46, 28],
      ],
    },
    lancer: {
      // a blade, kept clean
      parts: [
        ['h', 'M50 0L30-3.500L-8-6L-24-5L-24 5L-8 6L30 3.500Z'],
        ['a', 'M50 0L-10-1.300L-10 1.300Z'],
        ['h', 'M-9-5L-15-25L-27-41L-30-39L-25-22L-27-5L-27 5L-25 22L-30 39L-27 41L-15 25L-9 5Z'],
        ['l', 'M-13-6L-19-25L-27-38M-13 6L-19 25L-27 38M-27-3L-9-3M-27 3L-9 3M18-4.500L14 0L18 4.500M4-5.300L0 0L4 5.300'],
        ['h', 'M-26-5L-44-4L-49 0L-44 4L-26 5Z'],
        ['l', 'M-31-4.700L-33 4.700M-37-4.400L-39 4.400'],
        ['c', 'M-5-3.500L6-3L10 0L6 3L-5 3.500L-7 0Z'],
      ],
      eng: [
        [-49, 0, 6],
        [-29, -38, 3.2],
        [-29, 38, 3.2],
      ],
      lamp: [[50, 0]],
    },
  };
  /** Evenly spaced windows. @param {number} x0 @param {number} x1 @param {number} n @param {number} y @param {number} w @param {number} h @returns {number[][]} */
  function rowOf(x0, x1, n, y, w, h) {
    return Array.from({ length: n }, (_, i) => [lerp(x0, x1, i / (n - 1)), y, w, h]);
  }

  /** @type {Map<number, CanvasGradient>} */
  const plates = new Map();
  /** Dark metal, lit from above, faintly the colour of its owner. @param {G} g @param {number} hue */
  function plate(g, hue) {
    const k = round(hue / 6);
    let p = plates.get(k);
    if (!p) {
      p = g.createLinearGradient(0, -34, 0, 26);
      if (p) {
        p.addColorStop(0, hsl(hue, 26, 27)); p.addColorStop(0.55, hsl(hue, 28, 13)); p.addColorStop(1, hsl(hue, 34, 6));
      }
      if (plates.size > 90) plates.clear();
      plates.set(k, p);
    }
    return p;
  }
  /** Puts a plan on the page. Assumes the 100-unit frame is already set up; `px` is its size on the glass.
   *  @param {G} g @param {Plan} P @param {number} hue @param {number} px @param {number} now @param {number} thrust @param {number} [sat] */
  function assemble(g, P, hue, px, now, thrust, sat = 72) {
    const u = 100 / px,
      tiny = px < 20,
      fine = px > 46,
      w = max(u * (tiny ? 0.9 : 1), 0.62);
    g.lineJoin = 'round'; g.lineCap = 'round'; g.save(); g.globalCompositeOperation = 'lighter';
    for (const [x, y, r] of P.eng) {
      // exhaust first, so the hull sits in front of it
      const f = 0.88 + 0.12 * sin(now / 47 + x * 3 + y),
        L = r * (0.8 + thrust * 4.6) * f;
      if (thrust > 0.02) {
        g.save(); g.translate(x, y); g.scale(1, clamp((r * 0.85) / L, 0.1, 1));
        glow(g, hslRgb(hue + 8, 0.95, 0.62), -L * 0.55, 0, L * 1.35, 0.35 + thrust * 0.6, 3);
        g.restore();
      }
      glow(g, hslRgb(hue + 8, 0.7, 0.82), x, y, r * (1 + thrust * 0.55), 0.3 + thrust * 0.6, 2.8);
    }
    g.restore();
    let box = 0;
    for (const [k, d] of P.parts) {
      const p = path(d);
      if (k === 'l') {
        if (fine) {
          g.strokeStyle = hsl(hue, 40, 74, 0.26); g.lineWidth = max(u * 0.7, 0.42); g.stroke(p);
        }
        continue;
      }
      if (k === 'L') {
        if (px > 15) {
          g.strokeStyle = hsl(hue, 40, 74, 0.72); g.lineWidth = max(u * 0.8, 0.6); g.stroke(p);
        }
        continue;
      }
      if (k === 'c') {
        g.fillStyle = tiny ? hsl(hue + 14, 80, 86, 0.95) : hsl(hue + 14, 62, 60, 0.9); g.fill(p);
        if (!tiny) {
          g.strokeStyle = hsl(hue + 10, 80, 90, 0.9); g.lineWidth = w * 0.7; g.stroke(p);
        }
        continue;
      }
      if (k === 'a') {
        g.fillStyle = hsl(hue, sat + 8, 62, 0.95); g.fill(p);
        continue;
      }
      if (k === 'x') {
        box++;
        g.fillStyle = hsl(hue + (((box * 53) % 5) - 2) * 9, 24 + ((box * 31) % 4) * 7, (tiny ? 32 : 17) + ((box * 17) % 5) * 3);
        g.fill(p);
        if (!tiny || px > 12) {
          g.strokeStyle = hsl(hue, 40, 66, tiny ? 0.5 : 0.75); g.lineWidth = w * 0.75; g.stroke(p);
        }
        continue;
      }
      if (tiny) g.fillStyle = k === 'b' ? hsl(hue, sat * 0.5, 36) : hsl(hue, sat * 0.55, 50);
      else g.fillStyle = k === 'b' ? hsl(hue, 26, 9) : k === 'm' ? hsl(hue, 26, 21, 0.85) : plate(g, hue);
      g.fill(p);
      g.strokeStyle = k === 'b' ? hsl(hue, sat * 0.7, 52, 0.8) : k === 'm' ? hsl(hue, sat * 0.7, 66, 0.55) : hsl(hue, sat, 77);
      g.lineWidth = k === 'm' ? w * 0.7 : w; g.stroke(p);
    }
    if (P.win && px > 24)
      for (let i = 0; i < P.win.length; i++) {
        const [x, y, ww, h] = P.win[i],
          on = h01(i, floor(now / 7000 + h01(i, 5))) < 0.86;
        g.fillStyle = on ? `rgba(255,${206 + ((i * 7) % 26)},${138 + ((i * 13) % 40)},0.95)` : 'rgba(80,72,64,0.7)';
        g.fillRect(x, y, ww, h);
      }
    if (P.lamp && px > 13)
      for (let i = 0; i < P.lamp.length; i++) {
        const [x, y] = P.lamp[i],
          b = pow(0.5 + 0.5 * sin(now / 620 + i * 2.1), 4);
        if (b < 0.03) continue;
        glow(g, i & 1 ? [255, 120, 110] : [255, 255, 255], x, y, max(3.5, 2.6 * u), b * 0.95, 3);
      }
  }
  /** Side views keep their feet down: mirror when heading left. @param {G} g @param {number} x @param {number} y @param {number} size @param {number} angle */
  function board(g, x, y, size, angle) {
    g.save(); g.translate(x, y); g.rotate(angle);
    const k = size / 100;
    g.scale(k, cos(angle) < -1e-6 ? -k : k);
  }

  /** @type {ArtApi['ship']} */
  function ship(g, hull, x, y, size, angle, hue, now, thrust) {
    if (!(size > 0)) return;
    board(g, x, y, size, angle);
    assemble(g, HULL[hull] || HULL.sparrow, hue, size * deviceScale(g), now, clamp(thrust || 0, 0, 1.5));
    g.restore();
  }

  // --------------------------------------------------------- everyone else's craft

  /** @type {Record<string, Plan>} */
  const CRAFT = {
    hauler: {
      parts: [
        ['L', 'M20 0L-46 0'],
        ['x', 'M14-13L-4-13L-4 13L14 13Z'],
        ['x', 'M-7-13L-25-13L-25 13L-7 13Z'],
        ['x', 'M-28-13L-46-13L-46 13L-28 13Z'],
        ['l', 'M8-10L8 10M2-10L2 10M-12-10L-12 10M-18-10L-18 10M-34-10L-34 10M-40-10L-40 10M14 0L-46 0'],
        ['h', 'M48 3C48-6 42-12 34-13L20-13L17-6L17 9L22 14L40 13C45 11 48 8 48 3Z'],
        ['c', 'M35-10C41-9 44-5 45-1L36-1Z'],
        ['a', 'M18 5L47.500 5L46 8L18 8Z'],
        ['b', 'M22-13L20-20L28-20L30-13Z'],
        ['l', 'M28-13L27 14'],
      ],
      win: [
        [23, -8, 2, 2],
        [28, -8, 2, 2],
      ],
      eng: [
        [17, 11, 4],
        [17, -9, 4],
      ],
      lamp: [
        [24, -21],
        [-46, -13],
        [-46, 13],
      ],
    },
    patrol: {
      parts: [
        ['b', 'M-20 0L-38-9L-42-5L-42 5L-38 9Z'],
        ['h', 'M49 0L10-10L-14-26L-32-28L-22-9L-26 0L-22 9L-32 28L-14 26L10 10Z'],
        ['m', 'M22-4L2-8L-14-8L-18 0L-14 8L2 8L22 4Z'],
        ['l', 'M10-10L4 0L10 10M-14-26L-10-9M-14 26L-10 9M-26-26L-18-10M-26 26L-18 10'],
        ['c', 'M30-3L18-4L14 0L18 4L30 3Z'],
        ['a', 'M-8-6L-4-6L-4 6L-8 6Z'],
      ],
      eng: [[-42, 0, 6]],
    },
    pirate: {
      // every plate belonged to somebody else
      parts: [
        ['b', 'M-10 8L-22 30L-26 20L-44 26L-30 6Z'],
        ['h', 'M50-3L24-8L27-17L8-10L-4-25L-10-11L-36-29L-28-9L-49-14L-37 0L-46 11L-26 8L-20 19L-8 11L6 20L6 10L30 13L22 5Z'],
        ['m', 'M8-9L-8-10L-14 2L4 4Z'],
        ['L', 'M-10-11L-16 0L-26 8M8-10L14 0L6 10M-28-9L-20-3M-2 6L2 10M0-6L-6-2M-4-7L-9-4'],
        ['c', 'M22-6L34-4L28 0L18-1Z'],
        ['a', 'M50-3L36-5L38-1Z'],
        ['a', 'M-36-29L-31-19L-26-22Z'],
        ['L', 'M27-17L31-26M-4-25L-1-33'],
      ],
      eng: [
        [-40, 0, 8],
        [-46, 10, 4],
      ],
      lamp: [
        [31, -27],
        [-1, -34],
      ],
    },
    pilgrim: {
      // a paper lantern that went a very long way
      parts: [
        ['L', 'M-34 13C-38-6-30-26-10-36M-10-36L4-34M36 12L44 2'],
        ['h', 'M50 9C42 21 22 27 2 27C-20 27-38 22-48 8C-32 14-14 16 4 16C22 16 38 14 50 9Z'],
        ['l', 'M-30 15.500L-24 25M-12 16L-10 27M8 16L8 27M26 15L22 25'],
        ['a', 'M46 12C32 18 14 20 0 20C-18 20-34 17-44 11C-30 17-14 18.200 2 18.200C20 18.200 34 16 46 12Z'],
      ],
      eng: [[-46, 13, 4]],
      lamp: [[45, 1]],
    },
    colonist: {
      // the ark: somebody's orchard under glass
      parts: [
        ['b', 'M-34-6L-44-18L-44 16L-34 10Z'],
        ['h', 'M48 4C46-4 40-8 30-8L-32-8L-38-4L-38 12L-30 18L26 17C40 16 48 11 48 4Z'],
        ['a', 'M-38 4L48 4L47 7L-38 7Z'],
        ['l', 'M-20-8L-20 18M-2-8L-2 18M16-8L16 17M32-8L32 16.500M-30 18L-24 24L20 23L26 17'],
        ['c', 'M37-6C42-4 45-1 46 2L38 2Z'],
      ],
      win: [...rowOf(-34, 26, 13, 10.5, 1.8, 1.8), ...rowOf(-32, 24, 12, -3.5, 1.8, 1.8)],
      eng: [
        [-44, -8, 6],
        [-44, 7, 6],
      ],
      lamp: [[48, 4]],
    },
    captain: {
      // a yacht with opinions
      parts: [
        ['b', 'M-10 8L-30 22L-44 22L-28 6Z'],
        ['h', 'M50 0C36-8 16-13-6-13C-22-13-36-9-45-2C-38 8-20 13-2 12C18 11 38 7 50 0Z'],
        ['h', 'M-2-12.500C-10-24-24-33-42-34C-34-26-28-16-27-10Z'],
        ['m', 'M14-11C8-17-2-18-12-13L-8-8L14-7Z'],
        ['c', 'M12-10C8-14 2-15-4-13L-2-10Z'],
        ['a', 'M50 0C30 5 6 6-44 0C-10 2 24 1 50 0Z'],
        ['l', 'M20-10L16 10M-16-12L-16 11M-12-20L-34-31M-30-9L-30 8'],
      ],
      win: [...rowOf(-10, 26, 8, -4, 1.7, 1.7)],
      eng: [[-45, -1, 6]],
      lamp: [[-42, -34]],
    },
  };

  /** @type {ArtApi['craft']} */
  function craft(g, kind, x, y, size, angle, hue, now) {
    if (!(size > 0)) return;
    const px = size * deviceScale(g);
    board(g, x, y, size, angle);
    if (kind === 'whale') whale(g, hue, px, now, x);
    else if (kind === 'frayling') frayling(g, hue, px, now);
    else {
      const P = CRAFT[kind] || CRAFT.hauler,
        h = kind === 'pirate' ? 356 + sin(hue) * 6 : hue;
      if (kind === 'colonist') {
        // the orchard dome
        const r = 21;
        g.fillStyle = hsl(140, 45, 12); g.beginPath(); g.ellipse(-4, -8, 26, r, 0, PI, TAU); g.fill();
        for (let i = 0; i < 6; i++) {
          const tx = -22 + i * 7.2,
            th = 8 + h01(i, 3) * 6;
          g.fillStyle = hsl(110 + h01(i, 1) * 50, 45, 38 + h01(i, 2) * 14); g.beginPath();
          g.ellipse(tx, -8 - th * 0.75, 4.2, th * 0.5, 0, 0, TAU); g.fill();
          if (px > 60) {
            g.strokeStyle = '#6b5238'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(tx, -8); g.lineTo(tx, -8 - th * 0.5);
            g.stroke();
          }
        }
        g.strokeStyle = hsl(160, 60, 80, 0.9); g.lineWidth = max((100 / px) * 0.9, 0.7); g.beginPath();
        g.ellipse(-4, -8, 26, r, 0, PI, TAU);
        if (px > 46) {
          g.ellipse(-4, -8, 13, r, 0, PI, TAU); g.moveTo(-27, -19); g.lineTo(19, -19);
        }
        g.stroke();
        glow(g, [255, 236, 190], -4, -18, 22, 0.28, 3);
      }
      assemble(g, P, h, px, now, kind === 'pilgrim' ? 0.25 : 0.6, kind === 'pirate' ? 84 : 72);
      if (kind === 'pilgrim') {
        const s = sin(now / 1100) * 0.07;
        g.save(); g.translate(4, -34);
        g.rotate(s); // the lantern swings
        glow(g, [255, 190, 96], 0, 20, 44, 0.62 + 0.06 * sin(now / 230), 3.4);
        g.strokeStyle = hsl(h, 30, 70, 0.9); g.lineWidth = max((100 / px) * 0.8, 0.7); g.beginPath(); g.moveTo(0, 0);
        g.lineTo(0, 5); g.stroke();
        const gr = g.createRadialGradient(0, 20, 1, 0, 20, 17);
        gr.addColorStop(0, '#fff6d8');
        gr.addColorStop(0.5, '#ffc766');
        gr.addColorStop(1, '#c9682a');
        g.fillStyle = gr; g.beginPath(); g.ellipse(0, 20, 14, 15.5, 0, 0, TAU); g.fill();
        if (px > 30) {
          g.strokeStyle = 'rgba(120,52,18,0.65)'; g.lineWidth = 0.8; g.beginPath();
          for (let i = -2; i <= 2; i++) {
            g.moveTo(-14 * sqrt(1 - (i * i) / 9.6), 20 + i * 5);
            g.quadraticCurveTo(0, 21.5 + i * 5.6, 14 * sqrt(1 - (i * i) / 9.6), 20 + i * 5);
          }
          g.stroke();
        }
        g.fillStyle = hsl(h, 34, 26); g.fillRect(-6.5, 3.5, 13, 3); g.fillRect(-5.5, 34, 11, 2.5); g.restore();
      }
      if (kind === 'patrol') {
        const b = (now / 460) % 2 < 1;
        glow(g, b ? [255, 92, 92] : [150, 200, 255], -6, b ? -6 : 6, 15, 0.9, 3);
      }
      if (kind === 'captain' && px > 26) {
        // the pennant
        g.strokeStyle = hsl(h, 85, 70); g.lineWidth = max(100 / px, 1); g.beginPath(); g.moveTo(-42, -34);
        for (let i = 1; i <= 10; i++) g.lineTo(-42 - i * 1.9, -34 + sin(now / 170 - i * 0.7) * i * 0.32 + i * 0.25);
        g.stroke();
      }
    }
    g.restore();
  }

  /** @param {G} g @param {number} hue @param {number} px @param {number} now @param {number} ph */
  function whale(g, hue, px, now, ph) {
    const t0 = now / 1500 + ph * 0.01,
      N = 34,
      u = 100 / px;
    /** @param {number} t */
    const mid = t => ({ x: 47 - t * 84, y: 1 + pow(t, 2.1) * 8.5 * sin(t0 - t * 2.4) - t * 1.5 + sin(t0 * 0.5) * 0.9 });
    /** @param {number} t */
    const up = t => 11.8 * pow(sin(PI * pow(t, 0.56) * 0.985), 0.75) + 0.8 * min(1, t * 9);
    /** @param {number} t */
    const dn = t => 14.5 * pow(sin(PI * pow(t, 0.5) * 0.985), 0.8) + 0.8 * min(1, t * 9);
    const tail = mid(1),
      slope = atan2(tail.y - mid(0.92).y, tail.x - mid(0.92).x);
    // stardust wake: the tail goes on, in freckles, long after the whale stops
    for (let i = 0; i < 46; i++) {
      const k = h01(i, 31),
        q = (k + now / 26000) % 1,
        yy = (h01(i, 12) - 0.5) * (6 + q * 17) + sin(t0 - 2.4 - q * 2.6) * (8 + q * 5);
      const a = (1 - q) * smooth(0, 0.08, q) * (0.45 + 0.55 * sin(now / 500 + i * 2));
      if (a <= 0.02) continue;
      const s = max(u * 0.8, 0.45 + h01(i, 7) * 0.7);
      g.fillStyle = hsl(hue + 30 * h01(i, 2) - 10, 70, 86, a * 0.9); g.fillRect(tail.x - 4 - q * 40, tail.y + yy, s, s);
    }
    g.lineJoin = 'round'; g.lineCap = 'round';
    const edge = hsl(hue, 62, 74),
      w = max(u, 0.6),
      skin = g.createLinearGradient(0, -13, 0, 16);
    skin.addColorStop(0, hsl(hue, 42, 36));
    skin.addColorStop(0.5, hsl(hue + 8, 46, 19));
    skin.addColorStop(0.68, hsl(hue + 10, 40, 22));
    skin.addColorStop(1, hsl(hue - 16, 34, 58));
    // flukes
    g.save(); g.translate(tail.x, tail.y); g.rotate(slope + PI + sin(t0 - 3.1) * 0.35); g.fillStyle = hsl(hue, 40, 24);
    g.strokeStyle = edge; g.lineWidth = w; g.beginPath(); g.moveTo(3, 0); g.bezierCurveTo(-3, -2, -7, -12, -16, -15);
    g.bezierCurveTo(-15, -8, -13, -3, -9, 0); g.bezierCurveTo(-13, 2, -16, 6, -18, 12); g.bezierCurveTo(-9, 11, -2, 4, 3, 0);
    g.closePath(); g.fill(); g.stroke(); g.restore();
    // far fin, body, belly
    const fin = (/** @type {number} */ s, /** @type {number} */ a) => {
      const m = mid(0.33);
      g.save(); g.translate(m.x + (s < 1 ? 5 : 0), m.y + 9); g.rotate(a); g.scale(s, s); g.beginPath(); g.moveTo(4, 0);
      g.bezierCurveTo(1, 10, -8, 21, -21, 24); g.bezierCurveTo(-19, 14, -13, 5, -6, -1); g.closePath(); g.fill(); g.stroke();
      g.restore();
    };
    g.fillStyle = hsl(hue, 34, 14); g.strokeStyle = hsl(hue, 40, 45, 0.8);
    fin(0.72, 0.25 + sin(t0 * 0.9 + 0.8) * 0.22);
    const outline = () => {
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const t = pow(i / N, 2.2),
          m = mid(t);
        if (i) g.lineTo(m.x, m.y - up(t));
        else g.moveTo(m.x, m.y - up(t));
      }
      for (let i = N; i >= 0; i--) {
        const t = pow(i / N, 2.2),
          m = mid(t);
        g.lineTo(m.x, m.y + dn(t));
      }
      g.closePath();
    };
    outline();
    g.fillStyle = skin; g.fill(); g.save(); g.clip();
    if (px > 40) {
      // throat pleats
      g.strokeStyle = hsl(hue, 45, 20, 0.7); g.lineWidth = max(u * 0.7, 0.4);
      for (let i = 0; i < 7; i++) {
        g.beginPath();
        for (let k = 0; k <= 12; k++) {
          const t = 0.045 + (k / 12) * (0.42 - i * 0.02),
            m = mid(t);
          const yy = m.y + dn(t) * (0.38 + i * 0.1);
          if (k) g.lineTo(m.x, yy);
          else g.moveTo(m.x, yy);
        }
        g.stroke();
      }
    }
    for (let i = 0; i < (px > 40 ? 90 : 26); i++) {
      // freckles: a private sky, thickening aft
      const t = pow(h01(i, 41), 0.62) * 0.98 + 0.01,
        m = mid(t),
        yy = m.y - up(t) * 0.92 + (up(t) + dn(t) * 0.35) * h01(i, 43),
        b = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(now / 800 + i * 1.7), 2);
      const s = max(u * 0.8, 0.35 + pow(h01(i, 44), 4) * 1.5);
      g.fillStyle = hsl(hue + 40 * h01(i, 45) - 10, 80, 90, b * (0.35 + t * 0.65)); g.beginPath();
      g.arc(m.x, yy, s * 0.62, 0, TAU); g.fill();
    }
    g.restore();
    outline();
    g.strokeStyle = edge; g.lineWidth = w; g.stroke();
    if (px > 22) {
      // a kind eye, a long smile
      const e = mid(0.17),
        bl = (now / 1000 + ph) % 6.5 > 6.3,
        r = max(u * 1.1, 1.35);
      g.strokeStyle = hsl(hue, 60, 78, 0.85); g.lineWidth = max(u * 0.8, 0.6); g.beginPath();
      g.moveTo(mid(0.006).x - 0.6, mid(0.006).y + 3); g.quadraticCurveTo(e.x + 5, e.y + 8.6, e.x - 2.4, e.y + 5.2); g.stroke();
      g.strokeStyle = hsl(hue, 45, 16, 0.95);
      if (bl) {
        g.beginPath(); g.arc(e.x, e.y + 1, r, 0.2, PI - 0.2); g.stroke();
      } else {
        g.fillStyle = '#05070c'; g.beginPath(); g.arc(e.x, e.y + 1.4, r * 1.25, 0, TAU); g.fill(); g.fillStyle = '#fff';
        g.beginPath(); g.arc(e.x + r * 0.35, e.y + 1 - r * 0.2, r * 0.5, 0, TAU); g.fill(); g.strokeStyle = hsl(hue, 50, 70, 0.8);
        g.lineWidth = max(u * 0.6, 0.45); g.beginPath(); g.arc(e.x, e.y + 1.2, r * 2, PI * 1.15, PI * 1.85); g.stroke();
      }
    }
    g.fillStyle = hsl(hue, 40, 27); g.strokeStyle = edge; g.lineWidth = w;
    fin(1, 0.05 + sin(t0 * 0.9) * 0.24);
  }

  /** A knot nobody tied. @param {G} g @param {number} hue @param {number} px @param {number} now */
  function frayling(g, hue, px, now) {
    const n = px < 26 ? 5 : 11,
      K = px < 26 ? 40 : 90,
      t = now / 1000,
      u = 100 / px;
    g.lineCap = 'round'; g.lineJoin = 'round';
    glow(g, hslRgb(hue, 0.6, 0.45), 0, 0, 40, 0.3 + 0.08 * sin(t * 2.3), 2.6);
    for (let i = 0; i < n; i++) {
      const a = 2 + ((i * 7) % 4),
        b = 3 + ((i * 5) % 3),
        p = i * 1.9 + t * (0.22 + (i % 3) * 0.09) * (i & 1 ? 1 : -1),
        R = 17 + ((i * 11) % 9),
        loose = 22 + ((i * 13) % 5) * 4,
        dir = (i / n) * TAU + sin(t * 0.7 + i) * 0.35;
      g.beginPath();
      for (let k = 0; k <= K; k++) {
        const s = k / K,
          th = s * TAU * 1.2 + p,
          out = smooth(0.74, 1, s),
          r = R * (0.62 + 0.38 * sin(th * b * 0.5 + i));
        let x = sin(a * th * 0.5 + p) * r,
          y = cos(b * th * 0.5 + i) * r * 0.9;
        x = lerp(x, cos(dir + sin(s * 15 + t * 1.7 + i) * 0.22) * loose * (0.4 + out * 0.95), out);
        y = lerp(y, sin(dir + sin(s * 15 + t * 1.7 + i) * 0.22) * loose * (0.4 + out * 0.95), out);
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      const w = max(u * 1.5, 2 - (i % 3) * 0.45);
      g.strokeStyle = hsl(hue + (i % 3) * 14, 34, 34 + (i % 4) * 9, 0.95); g.lineWidth = w; g.stroke();
      g.strokeStyle = hsl(hue, 30, 5); g.lineWidth = w * 0.52; g.stroke();
    }
    const b = pow(0.5 + 0.5 * sin(t * 1.3), 2);
    glow(g, hslRgb(hue + 30, 0.9, 0.78), 1.5, -1, 11, 0.55 + b * 0.4, 3.2);
    if (px > 30) {
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(1.5, -1, 1.1, 2.9 * (0.35 + b * 0.65), 0.3, 0, TAU); g.fill();
    }
  }

  // ================================================================== critters

  /** Everything a creature is, read off its seed.
   *  @typedef {{ plan: number, h: number, s: number, l: number, h2: number, ha: number, eye: number, mouth: number, ear: number, coat: number, scarf: boolean, blush: number, r: () => number, ph: number, seed: number }} Pet */
  /** @param {number} seed @returns {Pet} */
  function pet(seed) {
    const r = stream(seed),
      plan = floor(r() * PLANS.length),
      h = r() * 360,
      warm = r();
    return {
      plan,
      h,
      s: 36 + r() * 24,
      l: 65 + r() * 12,
      h2: h + (warm < 0.5 ? 28 : -34),
      ha: h + (r() < 0.5 ? 150 : r() < 0.5 ? 60 : -80),
      eye: r() < 0.45 ? 0 : r() < 0.65 ? 1 : 2,
      mouth: floor(r() * 4),
      ear: floor(r() * 6),
      coat: floor(r() * 5),
      scarf: r() < 0.24,
      blush: r(),
      r,
      ph: r() * 9,
      seed: mix32(seed),
    };
  }
  const pets = /** @type {ReturnType<typeof lru<Pet>>} */ (lru(200));
  /** @param {Pet} p @param {number} [dl] @param {number} [a] */
  const fur = (p, dl = 0, a = 1) => hsl(p.h + dl * -0.25, p.s + (dl < 0 ? 4 : 0), clamp(p.l + dl, 8, 96), a);
  /** @param {Pet} p @param {number} [dl] */
  const pale = (p, dl = 0) => hsl(p.h2, p.s + 14, 88 + dl);
  /** @param {Pet} p @param {number} [dl] */
  const deep = (p, dl = 0) => hsl(p.h + 12, p.s * 0.8 + 4, 34 + dl);
  /** @param {Pet} p @param {number} [l] */
  const pop = (p, l = 66) => hsl(p.ha, 72, l);

  /** Fills the current path as something round and soft, lit from up and left.
   *  @param {G} g @param {Pet} p @param {number} x @param {number} y @param {number} r @param {number} [dl] */
  function plush(g, p, x, y, r, dl = 0) {
    const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.5, r * 0.08, x, y, r * 1.2);
    gr.addColorStop(0, fur(p, dl + 13));
    gr.addColorStop(0.5, fur(p, dl));
    gr.addColorStop(0.85, fur(p, dl - 13));
    gr.addColorStop(1, fur(p, dl - 22));
    g.fillStyle = gr; g.fill();
  }
  /** @param {G} g @param {number} x @param {number} y @param {number} rx @param {number} ry @param {number} [a] */
  function oval(g, x, y, rx, ry, a = 0) {
    g.beginPath(); g.ellipse(x, y, abs(rx), abs(ry), a, 0, TAU);
  }
  /** Spots, stripes, freckles, a saddle. Clipped to the current path. @param {G} g @param {Pet} p @param {number} x @param {number} y @param {number} r */
  function coat(g, p, x, y, r) {
    if (!p.coat) return;
    g.save(); g.clip(); g.fillStyle = fur(p, -17, 0.55);
    if (p.coat === 1)
      for (let i = 0; i < 9; i++) {
        oval(
          g,
          x + (h01(p.seed, i) - 0.5) * r * 2,
          y - r * 0.85 + h01(p.seed, i + 40) * r * 1.1,
          r * (0.06 + h01(i, p.seed) * 0.11),
          r * (0.05 + h01(i, p.seed) * 0.09),
        );
        g.fill();
      }
    else if (p.coat === 2) {
      g.strokeStyle = fur(p, -17, 0.55); g.lineWidth = r * 0.1; g.lineCap = 'round';
      for (let i = -2; i <= 2; i++) {
        g.beginPath(); g.moveTo(x + i * r * 0.3, y - r * 1.1);
        g.quadraticCurveTo(x + i * r * 0.34, y - r * 0.8, x + i * r * 0.27, y - r * (0.62 + (i & 1 ? 0.1 : 0))); g.stroke();
      }
    } else if (p.coat === 3) {
      g.fillStyle = 'rgba(255,255,255,0.72)';
      for (let i = 0; i < 20; i++) {
        const s = r * (0.014 + h01(i, p.seed) * 0.026);
        oval(g, x + (h01(p.seed, i) - 0.5) * r * 2, y - r * 0.9 + h01(p.seed, i + 60) * r * 0.8, s, s);
        g.fill();
      }
    } else {
      oval(g, x + r * 0.42, y - r * 0.62, r * 0.6, r * 0.5, 0.5);
      g.fill();
    }
    g.restore();
  }
  /** How shut the eyes are, 0 open .. 1 closed. @param {Pet} p @param {number} now */
  function blinking(p, now) {
    const per = 3400 + (p.seed % 1900),
      t = (now + p.ph * 977) % per,
      twice = floor((now + p.ph * 977) / per) % 4 === 0;
    const one = (/** @type {number} */ s) => smooth(0, 55, t - s) * smooth(170, 95, t - s);
    return max(one(0), twice ? one(230) : 0);
  }
  /** The part that matters. @param {G} g @param {Pet} p @param {number} x @param {number} y @param {number} gap @param {number} r @param {number} now @param {boolean} [dark] a dark face wants white eyes */
  function face(g, p, x, y, gap, r, now, dark) {
    const shut = blinking(p, now),
      beat = floor(now / 2300 + p.ph),
      k = smooth(0, 0.12, (now / 2300 + p.ph) % 1);
    const look = (/** @type {number} */ b, /** @type {number} */ s) => (h01(p.seed + s, b) - 0.5) * (h01(b, 3) < 0.35 ? 0.1 : 1);
    const lx = lerp(look(beat - 1, 1), look(beat, 1), k) * r * 0.42,
      ly = lerp(look(beat - 1, 2), look(beat, 2), k) * r * 0.26,
      sclera = p.eye === 1 || dark,
      lidded = p.eye === 2;
    if (p.blush > 0.25)
      for (const s of [-1, 1]) {
        g.fillStyle = `hsla(${(350 + p.blush * 40) % 360},85%,66%,0.36)`;
        oval(g, x + s * (gap + r * 0.75), y + r * 1.12, r * 0.55, r * 0.33);
        g.fill();
      }
    for (const s of [-1, 1]) {
      const ex = x + s * gap;
      if (shut > 0.75) {
        g.strokeStyle = deep(p, -14); g.lineWidth = max(1.5, r * 0.19); g.lineCap = 'round'; g.beginPath();
        g.arc(ex, y - r * 0.15, r * 0.8, 0.35, PI - 0.35); g.stroke();
        continue;
      }
      g.save(); g.translate(ex, y); g.scale(1, 1 - shut * 0.85);
      if (sclera) {
        g.fillStyle = '#fffdf6';
        oval(g, 0, 0, r * 1.06, r * 1.12);
        g.fill(); g.strokeStyle = deep(p, -8); g.lineWidth = r * 0.09; g.stroke();
      }
      const q = sclera ? 0.76 : 1,
        px = sclera ? lx : lx * 0.3,
        py = sclera ? ly : ly * 0.3;
      g.fillStyle = '#17121f';
      oval(g, px, py, r * q, r * q * 1.08);
      g.fill(); g.save(); g.clip();
      const gr = g.createRadialGradient(px, py + r * q * 0.9, 0, px, py + r * q * 0.9, r * q * 1.25);
      gr.addColorStop(0, hsl(p.ha, 85, 68, 0.95));
      gr.addColorStop(0.55, hsl(p.ha, 75, 45, 0.5));
      gr.addColorStop(1, hsl(p.ha, 70, 30, 0));
      g.fillStyle = gr; g.fillRect(-r * 2, -r * 2, r * 4, r * 4); g.restore();
      if (lidded) {
        // drowsy, never cross: the lid follows the curve of the eye
        g.save();
        oval(g, 0, 0, r * 1.1, r * 1.16);
        g.clip(); g.beginPath(); g.moveTo(-r * 1.4, -r * 1.5); g.lineTo(r * 1.4, -r * 1.5); g.lineTo(r * 1.4, -r * 0.1);
        g.quadraticCurveTo(0, -r * 1.12, -r * 1.4, -r * 0.1); g.closePath(); g.fillStyle = fur(p, -9); g.fill();
        g.strokeStyle = deep(p, -10); g.lineWidth = r * 0.16; g.beginPath(); g.moveTo(r * 1.4, -r * 0.1);
        g.quadraticCurveTo(0, -r * 1.12, -r * 1.4, -r * 0.1); g.stroke(); g.restore();
      }
      g.fillStyle = '#fff';
      oval(g, px * 1.15 - r * q * 0.3, py - r * q * (lidded ? 0.26 : 0.4), r * q * 0.33, r * q * 0.35);
      g.fill(); g.globalAlpha = 0.85;
      oval(g, px * 1.1 + r * q * 0.36, py + r * q * 0.38, r * q * 0.15, r * q * 0.15);
      g.fill(); g.globalAlpha = 1; g.restore();
    }
    const my = y + r * 1.02,
      m = r * 0.42;
    g.strokeStyle = deep(p, -16); g.fillStyle = deep(p, -16); g.lineWidth = max(1.3, r * 0.17); g.lineCap = 'round';
    g.lineJoin = 'round';
    if (p.mouth === 0) {
      g.beginPath(); g.arc(x, my - m * 0.4, m, 0.35, PI - 0.35); g.stroke();
    } else if (p.mouth === 1) {
      g.beginPath(); g.arc(x - m * 0.5, my, m * 0.5, 0.1, PI); g.moveTo(x + m, my); g.arc(x + m * 0.5, my, m * 0.5, 0, PI - 0.1);
      g.stroke();
      oval(g, x, my - m * 0.35, m * 0.34, m * 0.24);
      g.fill();
    } else if (p.mouth === 2) {
      oval(g, x, my + m * 0.25, m * 0.4, m * (0.46 + 0.1 * sin(now / 700)));
      g.fill(); g.fillStyle = '#e8798a';
      oval(g, x, my + m * 0.48, m * 0.25, m * 0.2);
      g.fill();
    } else {
      g.beginPath(); g.arc(x, my - m * 0.5, m * 1.1, 0.3, PI - 0.3); g.stroke(); g.fillStyle = '#fff'; g.beginPath();
      g.moveTo(x + m * 0.2, my + m * 0.52); g.lineTo(x + m * 0.75, my + m * 0.3); g.lineTo(x + m * 0.55, my + m * 0.95);
      g.closePath(); g.fill();
    }
  }
  /** Things that stick up. One side at a time, root at (x, y). @param {G} g @param {Pet} p @param {number} x @param {number} y @param {number} s side @param {number} k size @param {number} now */
  function ears(g, p, x, y, s, k, now) {
    const t = now / 1000 + p.ph,
      tw = sin(t * 1.3) * 0.05 + pow(max(0, sin(t * 0.83 + s)), 30) * 0.28;
    g.save(); g.translate(x, y); g.scale(s, 1); g.rotate(0.24 + tw);
    if (p.ear === 0) {
      oval(g, 0, -k * 0.5, k * 0.52, k * 0.6);
      plush(g, p, 0, -k * 0.5, k * 0.6);
      g.fillStyle = pale(p, -6);
      oval(g, 0, -k * 0.42, k * 0.28, k * 0.34);
      g.fill();
    } else if (p.ear === 1) {
      g.beginPath(); g.moveTo(-k * 0.6, k * 0.2); g.quadraticCurveTo(-k * 0.3, -k * 0.9, k * 0.14, -k * 1.25);
      g.quadraticCurveTo(k * 0.6, -k * 0.7, k * 0.6, k * 0.25); g.closePath();
      plush(g, p, 0, -k * 0.4, k);
      g.fillStyle = pale(p, -8); g.beginPath(); g.moveTo(-k * 0.25, 0);
      g.quadraticCurveTo(-k * 0.1, -k * 0.6, k * 0.12, -k * 0.85); g.quadraticCurveTo(k * 0.34, -k * 0.5, k * 0.33, k * 0.05);
      g.closePath(); g.fill();
    } else if (p.ear === 2) {
      g.strokeStyle = fur(p, -14); g.lineWidth = k * 0.13; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 0);
      g.quadraticCurveTo(k * 0.05, -k * 0.9, k * 0.5, -k * 1.3); g.stroke();
      glow(g, hslRgb(p.ha, 0.8, 0.65), k * 0.5, -k * 1.3, k * 0.75, 0.55 + 0.25 * sin(t * 2), 3);
      g.fillStyle = pop(p, 74);
      oval(g, k * 0.5, -k * 1.3, k * 0.24, k * 0.24);
      g.fill();
    } else if (p.ear === 3) {
      g.beginPath(); g.moveTo(-k * 0.34, k * 0.15); g.bezierCurveTo(-k * 0.7, -k * 1.3, -k * 0.1, -k * 2.1, k * 0.25, -k * 1.9);
      g.bezierCurveTo(k * 0.6, -k * 1.6, k * 0.5, -k * 0.6, k * 0.4, k * 0.15); g.closePath();
      plush(g, p, 0, -k, k * 1.3);
      g.fillStyle = pale(p, -8);
      oval(g, k * 0.05, -k * 0.95, k * 0.17, k * 0.62, 0.08);
      g.fill();
    } else if (p.ear === 4) {
      g.beginPath(); g.moveTo(-k * 0.3, k * 0.1); g.quadraticCurveTo(-k * 0.2, -k * 0.7, k * 0.5, -k * 0.95);
      g.quadraticCurveTo(k * 0.35, -k * 0.35, k * 0.34, k * 0.15); g.closePath(); g.fillStyle = hsl(42, 42, 84); g.fill();
      g.strokeStyle = hsl(32, 32, 62); g.lineWidth = k * 0.07; g.beginPath(); g.moveTo(-k * 0.2, -k * 0.2);
      g.lineTo(k * 0.3, -k * 0.14); g.moveTo(-k * 0.05, -k * 0.48); g.lineTo(k * 0.34, -k * 0.42); g.stroke();
    } else {
      g.beginPath(); g.moveTo(-k * 0.35, k * 0.2); g.bezierCurveTo(k * 0.1, -k * 0.7, k * 1.1, -k * 0.55, k * 1.25, k * 0.42);
      g.bezierCurveTo(k * 0.95, k * 0.95, k * 0.5, k * 0.5, k * 0.2, k * 0.4); g.closePath();
      plush(g, p, k * 0.4, 0, k, -9);
    }
    g.restore();
  }
  /** Something small growing out of the top. @param {G} g @param {Pet} p @param {number} x @param {number} y @param {number} k @param {number} now */
  function sprout(g, p, x, y, k, now) {
    const kind = p.seed % 4,
      a = sin(now / 900 + p.ph) * 0.12;
    if (kind === 3) return;
    g.save(); g.translate(x, y); g.rotate(a); g.lineCap = 'round';
    if (kind === 0) {
      g.strokeStyle = hsl(108, 40, 42); g.lineWidth = k * 0.13; g.beginPath(); g.moveTo(0, 0);
      g.quadraticCurveTo(0, -k * 0.4, k * 0.05, -k * 0.7); g.stroke(); g.fillStyle = hsl(104, 52, 58);
      oval(g, -k * 0.38, -k * 0.82, k * 0.42, k * 0.2, 0.4);
      g.fill(); g.fillStyle = hsl(98, 56, 68);
      oval(g, k * 0.45, -k * 0.86, k * 0.44, k * 0.21, -0.4);
      g.fill();
    } else if (kind === 1) {
      g.strokeStyle = fur(p, -16); g.lineWidth = k * 0.13;
      for (const d of [-0.35, 0, 0.35]) {
        g.beginPath(); g.moveTo(0, k * 0.1); g.quadraticCurveTo(d * k * 0.6, -k * 0.35, d * k * 1.7, -k * (0.62 - abs(d) * 0.3));
        g.stroke();
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const b = (i / 5) * TAU - PI / 2;
        g.fillStyle = pop(p, 76);
        oval(g, cos(b) * k * 0.28, -k * 0.35 + sin(b) * k * 0.28, k * 0.22, k * 0.22);
        g.fill();
      }
      g.fillStyle = hsl(46, 90, 66);
      oval(g, 0, -k * 0.35, k * 0.18, k * 0.18);
      g.fill();
    }
    g.restore();
  }
  /** Hand-knitted by somebody aboard. @param {G} g @param {Pet} p @param {number} x @param {number} y @param {number} w @param {number} now */
  function scarf(g, p, x, y, w, now) {
    const c = pop(p, 58),
      d = pop(p, 80);
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    const sw = sin(now / 800 + p.ph) * 2;
    g.strokeStyle = c; g.lineWidth = 7.5; g.beginPath(); g.moveTo(x + w * 0.45, y + 2.5);
    g.quadraticCurveTo(x + w * 0.62, y + 9, x + w * 0.55 + sw, y + 19); g.stroke(); g.beginPath(); g.moveTo(x - w, y - 1);
    g.quadraticCurveTo(x, y + 8, x + w, y - 1); g.stroke(); g.strokeStyle = d; g.lineWidth = 1.7; g.setLineDash([1.6, 4.2]);
    g.beginPath(); g.moveTo(x - w, y - 1); g.quadraticCurveTo(x, y + 8, x + w, y - 1); g.stroke(); g.beginPath();
    g.moveTo(x + w * 0.5, y + 5); g.quadraticCurveTo(x + w * 0.62, y + 9, x + w * 0.55 + sw, y + 19); g.stroke(); g.restore();
  }
  /** @param {G} g @param {Pet} p @param {number} x @param {number} y @param {number} rx @param {number} [ry] */
  function paw(g, p, x, y, rx, ry = rx * 0.62) {
    oval(g, x, y, rx, ry);
    plush(g, p, x, y, rx, -8);
  }

  /** Eleven ways to be a creature. 100-unit board, floor at y = 40.
   *  @type {Array<(g: G, p: Pet, now: number, t: number) => void>} */
  const PLANS = [
    function blob(g, p, now, t) {
      const s = sin(t * 2.1) * 0.03;
      g.translate(0, 40); g.scale(1 + s, 1 - s); g.translate(0, -40);
      for (const d of [-1, 1]) ears(g, p, d * 17, -20, d, 13, now);
      const hull = () => {
        g.beginPath(); g.moveTo(-24, 39); g.bezierCurveTo(-46, 39, -39, 0, -27, -16); g.bezierCurveTo(-15, -33, 15, -33, 27, -16);
        g.bezierCurveTo(39, 0, 46, 39, 24, 39); g.closePath();
      };
      paw(g, p, -14, 39, 9.5);
      paw(g, p, 14, 39, 9.5);
      hull();
      plush(g, p, 0, 6, 38);
      hull();
      coat(g, p, 0, 6, 34);
      g.save();
      hull();
      g.clip(); g.fillStyle = pale(p); g.globalAlpha = 0.8;
      oval(g, 0, 36, 21, 19);
      g.fill(); g.restore();
      for (const d of [-1, 1]) {
        g.save(); g.translate(d * 33, 15); g.rotate(d * (-0.5 + sin(t * 1.7 + d) * 0.14));
        oval(g, 0, 5, 5.6, 9.5);
        plush(g, p, 0, 5, 10, -5);
        g.restore();
      }
      sprout(g, p, 0, -28, 15, now);
      face(g, p, 0, 0, 13, 7.8, now);
      if (p.scarf) scarf(g, p, 0, 17, 32, now);
    },
    function moth(g, p, now, t) {
      const f = 0.86 + 0.14 * sin(t * 5.2);
      g.translate(0, sin(t * 1.6) * 3 - 2);
      for (const d of [-1, 1]) {
        // wings
        g.save(); g.translate(d * 8, 2); g.scale(d * f, 1); g.beginPath(); g.moveTo(0, 4); g.bezierCurveTo(14, 8, 38, 16, 34, 32);
        g.bezierCurveTo(28, 44, 8, 34, 0, 14); g.closePath();
        plush(g, p, 18, 22, 26, -9);
        g.fillStyle = pop(p, 72);
        oval(g, 23, 28, 4.5, 5.5, 0.5);
        g.fill(); g.beginPath(); g.moveTo(0, 6); g.bezierCurveTo(4, -22, 26, -42, 41, -33);
        g.bezierCurveTo(50, -20, 44, 10, 26, 14); g.bezierCurveTo(14, 16, 4, 14, 0, 6); g.closePath();
        plush(g, p, 24, -12, 32, 2);
        g.save(); g.clip(); g.strokeStyle = fur(p, 16, 0.8); g.lineWidth = 3;
        for (let i = 0; i < 3; i++) {
          g.beginPath(); g.arc(2, 4, 30 + i * 7.5, -1.5, 0.6); g.stroke();
        }
        g.restore(); g.fillStyle = pale(p);
        oval(g, 27, -13, 8.5, 9.5, 0.4);
        g.fill(); g.fillStyle = deep(p);
        oval(g, 27, -13, 5, 6, 0.4);
        g.fill(); g.fillStyle = pop(p, 78);
        oval(g, 25.5, -15, 2, 2.4);
        g.fill(); g.restore();
      }
      for (const d of [-1, 1]) {
        // feathered antennae
        g.save(); g.translate(d * 6, -22); g.rotate(d * (0.42 + sin(t * 1.9 + d) * 0.07)); g.strokeStyle = fur(p, 8);
        g.lineCap = 'round'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(d * 1.5, -12, d * 7, -22);
        g.stroke(); g.lineWidth = 1.3; g.beginPath();
        for (let i = 1; i < 7; i++) {
          const y = -i * 3.3,
            x = d * i * i * 0.18;
          g.moveTo(x, y); g.lineTo(x - 5 + i * 0.4, y - 3.6); g.moveTo(x, y); g.lineTo(x + 5 - i * 0.4, y - 3.6);
        }
        g.stroke(); g.restore();
      }
      for (const d of [-1, 1]) paw(g, p, d * 5.5, 39, 4.2, 4.8);
      oval(g, 0, 21, 14.5, 19);
      plush(g, p, 0, 20, 19, 6);
      g.strokeStyle = fur(p, -15, 0.45); g.lineWidth = 2.6; g.beginPath();
      for (let i = 0; i < 3; i++) {
        g.moveTo(-10 + i, 23 + i * 5.5); g.quadraticCurveTo(0, 28 + i * 5.5, 10 - i, 23 + i * 5.5);
      }
      g.stroke();
      fluff(g, 0, -8, 19.5, 26, 0.07, t);
      plush(g, p, 0, -8, 21, 8);
      g.fillStyle = pale(p, 4); g.beginPath();
      for (let i = 0; i <= 16; i++) {
        const a = PI * (0.06 + (0.88 * i) / 16),
          k = i & 1 ? 20 : 25;
        g.lineTo(cos(a) * k * 0.92, -1 + sin(a) * k * 0.62);
      }
      g.quadraticCurveTo(0, 9, 19, 2); g.closePath(); g.fill();
      face(g, p, 0, -11, 9.5, 7.2, now);
    },
    function loaf(g, p, now, t) {
      g.translate(0, sin(t * 2.4) * 0.8); g.save(); g.translate(-36, 8); g.rotate(sin(t * 2.6) * 0.2 - 0.2);
      g.strokeStyle = fur(p, -7); g.lineWidth = 6.5; g.lineCap = 'round'; g.beginPath(); g.moveTo(2, 6);
      g.bezierCurveTo(-12, 4, -13, -12, -3, -13); g.stroke(); g.restore();
      for (let i = 0; i < 6; i++) {
        const x = -29 + i * 11.6,
          k = max(0, sin(t * 3 + i * 1.05)) * 2.6;
        oval(g, x, 34 - k, 5.4, 7.6);
        plush(g, p, x, 33 - k, 8, i & 1 ? -6 : -14);
      }
      const hull = () => {
        g.beginPath(); g.moveTo(-37, 30); g.bezierCurveTo(-46, 22, -46, -2, -36, -10);
        g.bezierCurveTo(-22, -20, 20, -21, 35, -12); g.bezierCurveTo(47, -4, 47, 22, 38, 30);
        g.bezierCurveTo(24, 36, -24, 36, -37, 30); g.closePath();
      };
      ears(g, p, 5, -13, -1, 11, now);
      ears(g, p, 34, -11, 1, 11, now);
      hull();
      plush(g, p, 0, 8, 42);
      hull();
      coat(g, p, -8, 12, 34);
      g.save();
      hull();
      g.clip(); g.fillStyle = pale(p); g.globalAlpha = 0.75;
      oval(g, 2, 36, 40, 11);
      g.fill(); g.restore(); g.strokeStyle = pale(p, -2); g.lineWidth = 3.6; g.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        g.beginPath(); g.moveTo(-28 + i * 10, -8); g.quadraticCurveTo(-24 + i * 10, -4, -25 + i * 10, 1); g.stroke();
      } // scored crust
      face(g, p, 19, 6, 10.5, 7, now);
    },
    function noodle(g, p, now, t) {
      const N = 40,
        pt = (/** @type {number} */ k) => ({
          x: sin(k * 5 - 0.8) * (9 + 7 * k) + sin(t * 1.7 - k * 4) * 3.2 * (0.3 + k) - 3,
          y: -20 + k * 57 + sin(t * 1.3 + k * 3) * 1.6,
          w: k < 0.1 ? 13 : 13.5 - k * 8.5,
        });
      const e = pt(1),
        e0 = pt(0.94),
        ta = atan2(e.y - e0.y, e.x - e0.x);
      g.save(); g.translate(e.x, e.y); g.rotate(ta + sin(t * 3) * 0.25); g.beginPath(); g.moveTo(-3, 0);
      g.bezierCurveTo(4, -14, 16, -13, 15, -5); g.quadraticCurveTo(11, 0, 15, 5); g.bezierCurveTo(16, 13, 4, 14, -3, 0);
      g.closePath(); g.fillStyle = pop(p, 72); g.fill(); g.restore(); g.fillStyle = pop(p, 70);
      for (let i = 3; i < 13; i++) {
        const k = i / 14,
          a = pt(k),
          b = pt(k + 0.02),
          n = atan2(b.y - a.y, b.x - a.x) - PI / 2,
          r = a.w;
        g.beginPath(); g.moveTo(a.x + cos(n - 0.45) * r, a.y + sin(n - 0.45) * r);
        g.lineTo(a.x + cos(n) * (r + 7 - k * 3), a.y + sin(n) * (r + 7 - k * 3));
        g.lineTo(a.x + cos(n + 0.45) * r, a.y + sin(n + 0.45) * r); g.closePath(); g.fill();
      }
      g.lineCap = 'round';
      for (const [dl, sc, off] of [
        [-13, 2, 0],
        [0, 1.72, -1.4],
        [9, 0.9, -4],
      ]) {
        for (let i = N; i > 0; i--) {
          const a = pt(i / N),
            b = pt((i - 1) / N);
          g.strokeStyle = fur(p, dl); g.lineWidth = a.w * sc; g.beginPath(); g.moveTo(a.x + (off * a.w) / 13, a.y + off * 0.5);
          g.lineTo(b.x + (off * b.w) / 13, b.y + off * 0.5); g.stroke();
        }
      }
      g.strokeStyle = pale(p, -4);
      for (let i = 5; i < 17; i++) {
        const a = pt(i / 18),
          b = pt(i / 18 + 0.02),
          n = atan2(b.y - a.y, b.x - a.x) + PI / 2;
        g.lineWidth = 2.1 - i * 0.05; g.beginPath(); g.moveTo(a.x + cos(n) * a.w * 0.9, a.y + sin(n) * a.w * 0.9);
        g.lineTo(a.x + cos(n) * a.w * 0.48, a.y + sin(n) * a.w * 0.48); g.stroke();
      }
      const h = pt(0);
      g.translate(h.x, h.y); g.rotate(sin(t * 1.1) * 0.09);
      for (const d of [-1, 1]) ears(g, p, d * 14, -9, d, 10, now);
      oval(g, 0, 0, 22, 18.5);
      plush(g, p, 0, 0, 21, 2);
      oval(g, 0, 0, 22, 18.5);
      coat(g, p, 0, 0, 20);
      g.fillStyle = pale(p);
      g.globalAlpha *= 0.7;
      oval(g, 0, 9.5, 13, 7);
      g.fill(); g.globalAlpha = 1;
      face(g, p, 0, -1, 10.5, 7.3, now);
    },
    function puffball(g, p, now, t) {
      const b = 1 + sin(t * 1.8) * 0.022;
      g.translate(0, sin(t * 1.8) * 1.2);
      for (const d of [-1, 1]) {
        ears(g, p, d * 17, -24, d, 11, now);
        paw(g, p, d * 11, 37.5, 8, 5);
      }
      g.save(); g.translate(0, 5); g.scale(b, b);
      fluff(g, 0, 0, 33, 40, 0.11, t);
      plush(g, p, 0, 0, 38, -7);
      fluff(g, 0, -1, 28.5, 32, 0.12, -t);
      plush(g, p, 0, 0, 36, 3);
      g.beginPath(); g.arc(0, 0, 27, 0, TAU);
      coat(g, p, 0, 0, 27);
      fluff(g, 0, 12, 16, 19, 0.14, t);
      g.fillStyle = pale(p); g.globalAlpha = 0.72; g.fill(); g.restore();
      sprout(g, p, 0, -30, 15, now);
      face(g, p, 0, 0, 12.5, 8.2, now);
      for (const d of [-1, 1]) {
        g.save(); g.translate(d * 29, 15); g.rotate(d * (0.5 + sin(t * 2.2 + d) * 0.16));
        oval(g, 0, 3, 4.6, 7);
        plush(g, p, 0, 3, 7, -10);
        g.restore();
      }
    },
    function crablamp(g, p, now, t) {
      const L = 0.75 + 0.25 * sin(t * 1.4),
        sw = sin(t * 1.1) * 3.5;
      g.strokeStyle = fur(p, -17); g.lineCap = 'round'; g.lineWidth = 3; g.beginPath(); g.moveTo(-2, -14);
      g.bezierCurveTo(-6, -32, 4 + sw, -42, 15 + sw, -35);
      g.stroke(); // the lamp
      const c = hslRgb(p.ha, 0.9, 0.7);
      glow(g, c, 16 + sw, -29, 34, 0.7 * L, 3);
      g.fillStyle = hsl(p.ha, 95, 82);
      oval(g, 16 + sw, -29, 6, 7);
      g.fill(); g.fillStyle = '#fff';
      oval(g, 14.5 + sw, -31, 2, 2.6);
      g.fill();
      for (const d of [-1, 1])
        for (let i = 0; i < 3; i++) {
          const k = max(0, sin(t * 3.4 + i * 2 + d)) * 2;
          g.strokeStyle = fur(p, -18); g.lineWidth = 4.6; g.beginPath(); g.moveTo(d * (12 + i * 6), 24);
          g.quadraticCurveTo(d * (22 + i * 8), 24 - k, d * (19 + i * 9), 39 - k); g.stroke();
        }
      for (const d of [-1, 1]) {
        // claws up, hello
        const w = sin(t * 2.3 + d * 0.7) * 0.14;
        g.strokeStyle = fur(p, -10); g.lineWidth = 6; g.beginPath(); g.moveTo(d * 25, 17);
        g.quadraticCurveTo(d * 39, 16, d * 39, 4); g.stroke(); g.save(); g.translate(d * 39, 0); g.scale(d, 1);
        g.rotate(-0.1 + w); g.beginPath(); g.moveTo(-5, 6); g.bezierCurveTo(-13, -6, -8, -20, 3, -21); g.lineTo(-0.5, -9);
        g.lineTo(8, -18); g.bezierCurveTo(14, -8, 10, 5, 3, 7); g.closePath();
        plush(g, p, 0, -6, 13, 1);
        g.restore();
      }
      const hull = () => {
        g.beginPath(); g.moveTo(-34, 20); g.bezierCurveTo(-37, -8, -18, -20, 0, -20); g.bezierCurveTo(18, -20, 37, -8, 34, 20);
        g.bezierCurveTo(24, 33, -24, 33, -34, 20); g.closePath();
      };
      hull();
      plush(g, p, 0, 6, 34);
      hull();
      coat(g, p, 0, 6, 32);
      g.strokeStyle = fur(p, -14, 0.55); g.lineWidth = 2; g.beginPath(); g.moveTo(-31, 2); g.quadraticCurveTo(0, -12, 31, 2);
      g.stroke(); g.save();
      hull();
      g.clip(); g.fillStyle = pale(p); g.globalAlpha = 0.72;
      oval(g, 0, 30, 25, 11);
      g.fill(); g.restore();
      face(g, p, 0, 9, 12, 7.6, now);
    },
    function kettle(g, p, now, t) {
      for (let i = 0; i < 4; i++) {
        const q = (t * 0.32 + i / 4) % 1;
        g.fillStyle = `rgba(235,242,250,${(0.3 * (1 - q) * smooth(0, 0.15, q)).toFixed(3)})`;
        oval(g, -41 - q * 5 + sin(q * 6 + i) * 3, -10 - q * 30, 3 + q * 7, 3 + q * 6);
        g.fill();
      } // steam
      g.beginPath(); g.moveTo(-40, 39); g.bezierCurveTo(-30, 28, 0, 30, 14, 30); g.bezierCurveTo(18, 20, 15, 4, 20, -4);
      g.bezierCurveTo(28, -14, 46, -8, 45, 8); g.bezierCurveTo(44, 26, 40, 39, 28, 40); g.closePath();
      plush(g, p, 20, 20, 32, 2);
      const pot = p.ha;
      g.strokeStyle = hsl(pot, 40, 40); g.lineWidth = 4.6; g.lineCap = 'round'; g.beginPath(); g.moveTo(-26, -6);
      g.bezierCurveTo(-26, -33, 8, -33, 8, -6); g.stroke(); g.beginPath(); g.moveTo(-26, 14);
      g.bezierCurveTo(-36, 12, -34, -4, -42, -8); g.lineTo(-37, -13); g.bezierCurveTo(-27, -8, -28, 0, -22, 2); g.closePath();
      g.fillStyle = hsl(pot, 48, 50); g.fill();
      const gr = g.createRadialGradient(-17, -2, 2, -9, 9, 27);
      gr.addColorStop(0, hsl(pot, 66, 82));
      gr.addColorStop(0.45, hsl(pot, 56, 61));
      gr.addColorStop(1, hsl(pot, 50, 34));
      g.fillStyle = gr;
      oval(g, -9, 10, 24, 22);
      g.fill(); g.strokeStyle = hsl(pot, 60, 88, 0.75); g.lineWidth = 2.5; g.beginPath();
      for (let i = 0; i <= 46; i++) {
        const a = (i / 46) * TAU * 2.05 + 0.4,
          r = 2 + i * 0.29;
        const x = -9 + cos(a) * r,
          y = 12 + sin(a) * r * 0.92;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
      const lid = pow(max(0, sin(t * 7)), 6) * 1.6;
      g.fillStyle = hsl(pot, 46, 44);
      oval(g, -9, -10 - lid, 13, 4.4);
      g.fill(); g.fillStyle = hsl(pot, 60, 72);
      oval(g, -9, -15.5 - lid, 3.4, 3.4);
      g.fill();
      for (const d of [-1, 1]) {
        const x = 31 + d * 7,
          y = -26 + sin(t * 1.7 + d) * 1.5;
        g.strokeStyle = fur(p, -4); g.lineWidth = 4; g.beginPath(); g.moveTo(30 + d * 5, -4);
        g.quadraticCurveTo(x - d, -14, x + d * 2, y + 4); g.stroke(); g.fillStyle = pop(p, 74);
        oval(g, x + d * 2, y + 2, 3.6, 3.6);
        g.fill();
      }
      g.fillStyle = pale(p); g.globalAlpha = 0.65;
      oval(g, 32, 29, 8, 9);
      g.fill(); g.globalAlpha = 1;
      face(g, p, 31, 5, 7.6, 6.3, now);
    },
    function jelly(g, p, now, t) {
      const b = sin(t * 2),
        sx = 1 + b * 0.045,
        sy = 1 - b * 0.06;
      g.translate(0, -b * 2.4 - 1); g.lineCap = 'round';
      glow(g, hslRgb(p.h, 0.6, 0.6), 0, -6, 50, 0.32, 3);
      for (let i = 0; i < 7; i++) {
        const x = -21 + i * 7,
          thick = i % 2 === 0;
        g.strokeStyle = thick ? fur(p, -6, 0.9) : pale(p, -4); g.lineWidth = thick ? 4.4 : 2.2; g.beginPath(); g.moveTo(x, 10);
        for (let k = 1; k <= 8; k++)
          g.lineTo(x * (1 + k * 0.012) + sin(t * 2.2 - k * 0.75 + i) * k * 0.62, 10 + k * (thick ? 3.3 : 4));
        g.stroke();
      }
      g.save(); g.scale(sx, sy);
      const hull = () => {
        g.beginPath(); g.moveTo(-33, 9); g.bezierCurveTo(-38, -26, -18, -39, 0, -39); g.bezierCurveTo(18, -39, 38, -26, 33, 9);
        for (let i = 0; i < 6; i++) g.quadraticCurveTo(33 - i * 11 - 5.5, 18, 33 - (i + 1) * 11, 9);
        g.closePath();
      };
      hull();
      plush(g, p, 0, -8, 37, 4);
      hull();
      coat(g, p, 0, -8, 34);
      g.strokeStyle = pale(p, 4); g.lineWidth = 2; g.beginPath(); g.moveTo(-29.5, 4); g.quadraticCurveTo(0, 10, 29.5, 4);
      g.stroke(); g.fillStyle = 'rgba(255,255,255,0.5)';
      oval(g, -15, -27, 7, 3.6, -0.6);
      g.fill(); g.restore();
      face(g, p, 0, -9, 13, 8, now);
    },
    function hopper(g, p, now, t) {
      const hop = pow(max(0, sin(t * 1.15)), 12),
        y = -hop * 8,
        e = p.ear;
      g.translate(0, y);
      p.ear = 3;
      for (const d of [-1, 1]) ears(g, p, d * 9.5, -24, d, 14.5, now + hop * 400);
      p.ear = e;
      oval(g, 23, 27, 7.5, 7);
      plush(g, p, 23, 27, 8, 14);
      const hull = () => {
        g.beginPath(); g.moveTo(-20, 37); g.bezierCurveTo(-32, 28, -24, 8, -19, 0); g.bezierCurveTo(-28, -12, -18, -29, 0, -29);
        g.bezierCurveTo(18, -29, 28, -12, 19, 0); g.bezierCurveTo(24, 8, 32, 28, 20, 37); g.closePath();
      };
      hull();
      plush(g, p, 0, 4, 34);
      hull();
      coat(g, p, 0, 0, 30);
      g.save();
      hull();
      g.clip(); g.fillStyle = pale(p); g.globalAlpha = 0.82;
      oval(g, 0, 27, 14, 17);
      g.fill(); g.restore();
      for (const d of [-1, 1]) {
        paw(g, p, d * 14, 38 - y * 0.4, 11.5, 5.4);
        g.save(); g.translate(d * 15, 13); g.rotate(d * -0.55);
        oval(g, 0, 4, 4, 7.5);
        plush(g, p, 0, 4, 8, -5);
        g.restore();
      }
      face(g, p, 0, -11, 11, 7.6, now);
      if (p.scarf) scarf(g, p, 0, 4, 18, now);
    },
    function mop(g, p, now, t) {
      for (const d of [-1, 1]) {
        g.save(); g.translate(d * 15, -22); g.scale(d, 1); g.beginPath(); g.moveTo(-4, 6); g.bezierCurveTo(6, 2, 16, -4, 17, -17);
        g.bezierCurveTo(24, -4, 16, 10, 4, 14); g.closePath(); g.fillStyle = hsl(40, 38, 82); g.fill(); g.restore();
      }
      for (let i = 0; i < 4; i++) {
        g.fillStyle = deep(p, -8);
        oval(g, -19 + i * 12.7, 38, 5, 4.2);
        g.fill();
      }
      const row = (
        /** @type {number} */ n,
        /** @type {number} */ y0,
        /** @type {number} */ y1,
        /** @type {number} */ w0,
        /** @type {number} */ w1,
        /** @type {number} */ dl,
      ) => {
        for (let i = 0; i < n; i++) {
          const u = (i / (n - 1)) * 2 - 1,
            sw = sin(t * 1.5 + i * 0.6 + y1) * 1.7,
            x0 = u * w0,
            x1 = u * w1 + sw,
            ln = y1 - abs(u) * abs(u) * 6 + (h01(i, y1) - 0.5) * 5,
            th = (w1 / n) * 1.75;
          g.beginPath(); g.moveTo(x0 - th * 0.6, y0); g.bezierCurveTo(x0 - th * 1.1, y0 + 12, x1 - th, ln - 12, x1, ln);
          g.bezierCurveTo(x1 + th, ln - 12, x0 + th * 1.1, y0 + 12, x0 + th * 0.6, y0); g.closePath();
          g.fillStyle = fur(p, dl + (h01(i, p.seed + y1) - 0.5) * 11 - abs(u) * 6); g.fill();
        }
      };
      oval(g, 0, 6, 31, 28);
      g.fillStyle = fur(p, -20); g.fill();
      oval(g, 0, -10, 24.5, 17);
      plush(g, p, 0, -10, 24, 2);
      row(13, -12, 38, 25, 34, -9);
      row(11, -18, 25, 20, 30, -1);
      face(g, p, 0, 4, 11.5, 7.8, now);
      row(4, -24, -1, 19, 27, 5);
      oval(g, 0, -20, 20, 7.5);
      g.fillStyle = fur(p, 7); g.fill();
      for (const d of [-1, 1]) {
        g.save(); g.translate(d * 2, 0);
        row(3, -26, -5, 7, 10, 8);
        g.restore();
      }
      sprout(g, p, 0, -26, 13, now);
    },
    function birb(g, p, now, t) {
      const tilt = sin(t * 0.9) * 0.07 + pow(max(0, sin(t * 0.55)), 18) * 0.24;
      g.strokeStyle = hsl(34, 66, 62); g.lineWidth = 2.5; g.lineCap = 'round'; g.lineJoin = 'round';
      for (const d of [-1, 1]) {
        g.beginPath(); g.moveTo(d * 8, 28); g.lineTo(d * 8.5, 38); g.moveTo(d * 8.5 - 5, 40); g.lineTo(d * 8.5, 37);
        g.lineTo(d * 8.5 + 5, 40); g.stroke();
      }
      g.save(); g.translate(0, 34); g.rotate(tilt * 0.5); g.translate(0, -34); g.beginPath(); g.moveTo(-24, 14); g.lineTo(-43, 7);
      g.lineTo(-40, 14); g.lineTo(-45, 19); g.lineTo(-24, 24); g.closePath(); g.fillStyle = fur(p, -18); g.fill();
      for (let i = 0; i < 3; i++) {
        g.save(); g.translate(2 + i * 2.5, -24); g.rotate(-0.5 + i * 0.42 + sin(t * 2 + i) * 0.06);
        g.fillStyle = i === 1 ? pop(p, 70) : pop(p, 60);
        oval(g, 0, -8, 2.7, 8.5);
        g.fill(); g.restore();
      }
      oval(g, 0, 5, 30, 28.5);
      plush(g, p, 0, 5, 31);
      oval(g, 0, 5, 30, 28.5);
      coat(g, p, 0, 5, 30);
      g.save();
      oval(g, 0, 5, 30, 28.5);
      g.clip(); g.fillStyle = pale(p); g.globalAlpha = 0.85;
      oval(g, 5, 25, 21, 19);
      g.fill(); g.restore();
      const fl = pow(max(0, sin(t * 0.8 + 2)), 14) * sin(t * 22) * 0.5;
      g.save(); g.translate(-19, 7); g.rotate(0.35 + fl); g.beginPath(); g.moveTo(-3, -8);
      g.bezierCurveTo(13, -7, 13, 12, -4, 19); g.bezierCurveTo(-13, 12, -13, -3, -3, -8); g.closePath();
      plush(g, p, 0, 4, 15, -13);
      g.restore();
      const m = p.mouth;
      p.mouth = 9;
      face(g, p, 6, -4, 12, 7.8, now);
      p.mouth = m;
      g.fillStyle = hsl(36, 92, 64); g.beginPath(); g.moveTo(1.5, 0.5); g.quadraticCurveTo(6, -3.5, 10.5, 0.5);
      g.quadraticCurveTo(8, 7, 6, 8.5); g.quadraticCurveTo(4, 7, 1.5, 0.5); g.fill(); g.strokeStyle = hsl(26, 70, 44);
      g.lineWidth = 1; g.beginPath(); g.moveTo(2, 2); g.quadraticCurveTo(6, 4, 10, 2); g.stroke();
      if (p.scarf) scarf(g, p, 2, 16, 27, now);
      g.restore();
    },
  ];
  /** A ring of soft tufts as a path. @param {G} g @param {number} x @param {number} y @param {number} r @param {number} n @param {number} k @param {number} t */
  function fluff(g, x, y, r, n, k, t) {
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU,
        b = ((i - 0.5) / n) * TAU,
        o = r * (1 + k + k * 0.5 * sin(t * 1.6 + i * 2.4));
      if (!i) g.moveTo(x + cos(a) * r, y + sin(a) * r);
      else g.quadraticCurveTo(x + cos(b + 0.05) * o * 1.06, y + sin(b + 0.05) * o * 1.06, x + cos(a) * r, y + sin(a) * r);
    }
    g.closePath();
  }

  /** @type {ArtApi['critter']} */
  function critter(g, c, x, y, size, now) {
    if (!(size > 0)) return;
    const p = pets.get(String(c.seed), () => pet(c.seed)),
      k = size / 100;
    g.save(); g.translate(x, y); g.scale(k, k); g.lineJoin = 'round'; g.fillStyle = 'rgba(150,170,200,0.10)';
    oval(g, 0, 41.5, 32, 4);
    g.fill();
    PLANS[p.plan](g, p, now, now / 1000 + p.ph);
    g.restore();
  }

  // ================================================================= portraits

  /** @type {Record<string, number>} */
  const HUES = { free: 210, helix: 195, mariners: 38, vigil: 350, synod: 268, severed: 12, farspun: 150 };
  /** @typedef {{ hue: number, w: number, jaw: number, chin: number, skin: number, age: number, gap: number, eye: number, slant: number, brow: number, bush: number, raise: number, nose: number, mouth: number, lip: number,
   *    hair: string, tone: number, beard: number, tache: boolean, gear: string, collar: string, turn: number, scar: boolean, patch: boolean, specs: string, ring: number, mark: string, shut: boolean, soft: boolean, scan: boolean, seed: number }} Mien */
  /** @type {Mien} */
  const PLAIN = {
    hue: 210,
    w: 21.5,
    jaw: 1,
    chin: 1,
    skin: 0.3,
    age: 0.2,
    gap: 9.6,
    eye: 1,
    slant: 0,
    brow: 0,
    bush: 1,
    raise: 0,
    nose: 1,
    mouth: 0.1,
    lip: 0.5,
    hair: 'crop',
    tone: 0.3,
    beard: 0,
    tache: false,
    gear: '',
    collar: 'work',
    turn: 0,
    scar: false,
    patch: false,
    specs: '',
    ring: 0,
    mark: '',
    shut: false,
    soft: false,
    scan: false,
    seed: 1,
  };
  /** The people you will come to know. @type {Record<string, Partial<Mien>>} */
  const CAST = {
    ilse: {
      hue: 350,
      w: 21,
      jaw: 0.98,
      skin: 0.22,
      age: 0.75,
      slant: 0.1,
      brow: 0.35,
      bush: 1.1,
      mouth: 0.4,
      lip: 0.55,
      hair: 'swept',
      tone: 0.85,
      collar: 'armor',
      turn: 0.5,
      scar: true,
      gap: 9.4,
    },
    sable: {
      hue: 210,
      w: 20.4,
      jaw: 0.92,
      chin: 0.95,
      skin: 0.72,
      age: 0.25,
      slant: 0.35,
      brow: 0.05,
      raise: 1,
      bush: 1.15,
      mouth: 0.75,
      lip: 0.5,
      hair: 'crop',
      tone: 0.1,
      gear: 'brim',
      collar: 'coat',
      turn: -0.9,
      tache: true,
      beard: 0.28,
      ring: 1,
    },
    voss: {
      hue: 195,
      w: 20.2,
      jaw: 0.86,
      chin: 0.84,
      skin: 0.1,
      age: 0.3,
      eye: 0.94,
      slant: 0.2,
      brow: 0.45,
      bush: 0.6,
      mouth: -0.12,
      lip: 0.4,
      hair: 'bob',
      tone: 0.92,
      collar: 'sharp',
      specs: 'monocle',
      gap: 9.2,
    },
    reyes: {
      hue: 38,
      w: 21.8,
      jaw: 1.03,
      skin: 0.5,
      age: 0.5,
      slant: 0.05,
      brow: 0.2,
      bush: 1.05,
      mouth: 0.45,
      lip: 0.75,
      hair: 'braid',
      tone: 0.15,
      gear: 'cap',
      collar: 'coat',
      turn: 0.7,
      ring: 1,
    },
    ode: {
      hue: 45,
      w: 22,
      jaw: 1.08,
      skin: 0.4,
      age: 1,
      brow: -0.25,
      bush: 1.6,
      mouth: 0.1,
      hair: 'bald',
      tone: 0.95,
      beard: 1,
      tache: true,
      collar: 'guild',
      shut: true,
      scan: true,
    },
    synod: {
      hue: 268,
      w: 20.4,
      jaw: 0.92,
      chin: 0.9,
      skin: 0.35,
      age: 0.35,
      eye: 0.98,
      brow: -0.2,
      bush: 0.7,
      mouth: 0.08,
      lip: 0.6,
      hair: 'bald',
      gear: 'hood',
      collar: 'robe',
      mark: 'third',
      turn: 0,
    },
  };
  /** One of many, from a seed. @param {number} seed @param {string} fac @param {string} role @returns {Mien} */
  function stranger(seed, fac, role) {
    const r = stream(seed ^ hashText(fac + role)),
      any = (/** @type {string[]} */ a) => a[floor(r() * a.length)],
      soft = r() < 0.5,
      age = pow(r(), 1.5);
    /** @type {Mien} */
    const m = {
      ...PLAIN,
      seed,
      soft,
      hue: HUES[fac] === undefined ? 210 : HUES[fac],
      w: 19.8 + r() * 3.4,
      jaw: (soft ? 0.82 : 0.94) + r() * 0.18,
      chin: 0.8 + r() * 0.35,
      skin: r() * 0.8,
      age,
      gap: 8.7 + r() * 1.9,
      eye: 0.88 + r() * 0.26,
      slant: (r() - 0.4) * 0.6,
      brow: (r() - 0.45) * 0.9,
      bush: soft ? 0.6 + r() * 0.5 : 0.9 + r() * 0.8,
      raise: r() < 0.2 ? 0.8 : 0,
      nose: 0.86 + r() * 0.32,
      mouth: (r() - 0.35) * 0.8,
      lip: soft ? 0.5 + r() * 0.5 : 0.2 + r() * 0.4,
      hair: any(
        soft
          ? ['bob', 'long', 'bun', 'curly', 'braid', 'swept', 'crop']
          : ['crop', 'swept', 'curly', 'bald', 'locs', 'long', 'mohawk'],
      ),
      tone: age > 0.6 ? 0.75 + r() * 0.25 : r() * 0.5,
      beard: !soft && r() < 0.45 ? 0.2 + r() * 0.8 : 0,
      tache: !soft && r() < 0.35,
      turn: (r() - 0.5) * 2,
      ring: r() < 0.3 ? 1 + floor(r() * 2) : 0,
      specs: r() < 0.14 ? 'round' : '',
      collar: any(['work', 'coat', 'scarf']),
    };
    if (fac === 'helix') {
      m.collar = 'sharp';
      if (r() < 0.35) m.specs = r() < 0.5 ? 'monocle' : 'round';
      if (m.beard > 0.5) m.beard = 0.25;
      m.hair = any(['bob', 'swept', 'crop', 'bun', 'bald']);
    } else if (fac === 'mariners') {
      m.collar = r() < 0.6 ? 'coat' : 'scarf';
      m.gear = any(['cap', 'cap', 'beanie', '', 'bandana']);
      m.mouth += 0.2;
    } else if (fac === 'vigil') {
      m.collar = 'armor';
      m.gear = any(['visor', '', '', 'helm']);
      m.brow += 0.25;
    } else if (fac === 'synod') {
      m.collar = 'robe';
      m.gear = any(['hood', 'hood', '']);
      m.mark = any(['third', 'dots', '']);
    } else if (fac === 'severed') {
      m.collar = any(['coat', 'work']);
      m.gear = any(['bandana', '', 'goggles', '']);
      m.scar = r() < 0.55;
      m.patch = r() < 0.25;
      m.brow += 0.3;
      m.mark = any(['slash', '', '']);
    } else if (fac === 'farspun') {
      m.collar = 'scarf';
      m.mark = any(['weave', 'weave', 'dots']);
      m.hair = any(['braid', 'locs', 'long', 'curly', 'bun']);
      m.gear = r() < 0.3 ? 'wrap' : '';
    } else if (r() < 0.3) m.gear = any(['goggles', 'cap', 'beanie', 'brim']);
    if (role === 'drifter') {
      m.gear = 'hood';
      m.collar = 'scarf';
      m.age = max(m.age, 0.4);
      m.brow = -0.2;
      if (!soft) m.beard = 0.4 + r() * 0.4;
    } else if (role === 'pirate') {
      m.gear = any(['bandana', 'bandana', 'goggles']);
      m.scar = true;
      m.patch = r() < 0.6;
      m.brow = 0.6;
      m.mouth = r() < 0.5 ? 0.5 : -0.3;
      m.collar = 'coat';
      m.ring = 2;
    } else if (role === 'pilgrim') {
      m.gear = r() < 0.6 ? 'hood' : 'wrap';
      m.collar = 'robe';
      m.mark = 'dots';
      m.brow = -0.3;
      m.mouth = 0.35;
    } else if (role === 'keeper') {
      m.age = 0.7 + r() * 0.3;
      m.tone = 0.9;
      m.specs = 'round';
      m.collar = 'guild';
      m.gear = '';
      m.mouth = 0.4;
      m.brow = -0.15;
      if (!soft) m.beard = 0.8;
      else m.hair = 'bun';
    } else if (role === 'captain') {
      m.gear = r() < 0.55 ? 'cap' : r() < 0.4 ? 'brim' : m.gear;
      m.collar = 'coat';
      m.age = max(0.3, m.age);
    } else if (role === 'child') {
      Object.assign(m, {
        w: 21.4,
        jaw: 0.94,
        chin: 0.72,
        age: 0,
        eye: 1.36,
        gap: 10.4,
        brow: -0.25,
        bush: 0.55,
        nose: 0.62,
        mouth: 0.55,
        lip: 0.25,
        beard: 0,
        tache: false,
        scar: false,
        patch: false,
        specs: '',
        gear: r() < 0.3 ? 'goggles' : r() < 0.4 ? 'beanie' : '',
        hair: any(['tuft', 'curly', 'bob', 'tuft', 'bun']),
        tone: r() * 0.4,
        collar: 'scarf',
        ring: 0,
        mark: '',
      });
    }
    if (m.gear === 'hood' || m.gear === 'helm') m.hair = 'bald';
    else if (m.gear && m.gear !== 'goggles' && m.gear !== 'visor') {
      if (m.hair === 'mohawk' || m.hair === 'tuft') m.hair = 'crop';
      else if (m.hair === 'bun') m.hair = 'braid';
    }
    return m;
  }
  const miens = /** @type {ReturnType<typeof lru<Mien>>} */ (lru(120));

  /** @type {ArtApi['portrait']} */
  function portrait(canvas, who, now) {
    const g = pen(canvas),
      W = canvas.width,
      H = canvas.height,
      S = min(W, H),
      id = who.cast || '',
      t = now || 0;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, W, H);
    const known = id in CAST,
      m = miens.get(id + '|' + who.faction + '|' + who.seed, () =>
        known ? { ...PLAIN, ...CAST[id], seed: hashText(id) } : stranger(who.seed, who.faction, id),
      );
    const hue = id === 'quiet' ? 186 : id === 'farspun' ? HUES.farspun : m.hue,
      k = S / 100;
    g.save(); g.translate((W - S) / 2, H - S); g.scale(k, k); g.lineCap = 'round'; g.lineJoin = 'round';
    medallion(g, hue, W / S, H / S, id ? hashText(id) : who.seed, t, S);
    if (id === 'quiet') silence(g, t, S);
    else if (id === 'farspun') kindred(g, t, S);
    else bust(g, m, t, S);
    if (m.scan) {
      // a recording, lovingly over-played
      g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(0,0,0,0.3)';
      for (let y = 0; y < 100; y += max(2, 200 / S)) g.fillRect(-50, y, 200, max(0.8, 90 / S));
      g.globalCompositeOperation = 'lighter';
      const y = ((t / 38) % 130) - 15;
      g.fillStyle = hsl(m.hue, 60, 60, 0.1); g.fillRect(-50, y, 200, 7); g.fillStyle = hsl(m.hue, 60, 75, 0.2);
      g.fillRect(-50, y + 6.4, 200, 0.6);
    }
    g.restore();
  }
  /** Banknote guilloche behind the head: the faction's signature, very quietly.
   *  @param {G} g @param {number} hue @param {number} aw @param {number} ah @param {number} seed @param {number} t @param {number} S */
  function medallion(g, hue, aw, ah, seed, t, S) {
    const gr = g.createRadialGradient(50, 46, 6, 50, 46, 56);
    gr.addColorStop(0, hsl(hue, 45, 16, 0.75));
    gr.addColorStop(1, hsl(hue, 45, 5, 0));
    g.fillStyle = gr; g.fillRect(50 - aw * 50, 100 - ah * 100, aw * 100, ah * 100);
    const n = 7 + (mix32(seed) % 7),
      turns = S < 100 ? 2 : 4;
    g.lineWidth = max(0.22, (60 / S / 100) * 1.4); g.strokeStyle = hsl(hue, 55, 62, S < 100 ? 0.2 : 0.17);
    for (let j = 0; j < turns; j++) {
      g.beginPath();
      for (let i = 0; i <= 220; i++) {
        const a = (i / 220) * TAU,
          r = 40.5 + sin(a * n + ((j * PI) / turns) * 2 + t / 9000) * 4.2;
        const x = 50 + cos(a) * r,
          y = 46 + sin(a) * r;
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
    g.strokeStyle = hsl(hue, 45, 66, 0.3); g.beginPath(); g.arc(50, 46, 46, 0, TAU); g.stroke();
  }

  /** @param {Mien} m @param {number} [a] */
  const line = (m, a = 0.95) => css(mixRgb([232, 236, 242], hslRgb(m.hue, 0.6, 0.72), 0.2), a);
  /** An engraver's stroke: a sliver that starts broad and dies away. @param {G} g @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} bow @param {number} w */
  function burin(g, x0, y0, x1, y1, bow, w) {
    const mx = (x0 + x1) / 2,
      my = (y0 + y1) / 2 + bow;
    g.beginPath(); g.moveTo(x0, y0 - w / 2); g.quadraticCurveTo(mx, my - w * 0.3, x1, y1);
    g.quadraticCurveTo(mx, my + w * 0.3, x0, y0 + w / 2); g.closePath(); g.fill();
  }

  /** @param {G} g @param {Mien} m @param {number} t @param {number} S */
  function bust(g, m, t, S) {
    const px = 100 / S,
      lw = max(1.05, px * 1.05),
      thin = max(0.5, px * 0.75),
      fine = S >= 90,
      r = stream(m.seed ^ 0x1234),
      acc = hsl(m.hue, 72, 66),
      dark = '#07090d';
    const breath = sin(t / 1700 + (m.seed % 7)) * 0.45,
      W = m.w,
      top = 17,
      fx = m.turn * 2.6,
      shadow = m.turn >= 0 ? -1 : 1,
      step = max(1.55, px * 2.4);
    const stroke = (/** @type {number} */ w, /** @type {string} */ c) => {
      g.lineWidth = w; g.strokeStyle = c; g.stroke();
    };
    const head = () => {
      g.beginPath(); g.moveTo(50, top); g.bezierCurveTo(50 + W, top, 50 + W * 1.08, 35, 50 + W, 48);
      g.bezierCurveTo(50 + W * 0.96, 59, 50 + W * 0.84 * m.jaw, 67, 50 + W * 0.42 * m.chin, 75.5);
      g.quadraticCurveTo(50, 81.5, 50 - W * 0.42 * m.chin, 75.5);
      g.bezierCurveTo(50 - W * 0.84 * m.jaw, 67, 50 - W * 0.96, 59, 50 - W, 48);
      g.bezierCurveTo(50 - W * 1.08, 35, 50 - W, top, 50, top); g.closePath();
    };
    const hairFill = css(mixRgb([13, 14, 19], [92, 98, 108], m.tone * 0.42)),
      strand = line(m, 0.34 + m.tone * 0.4);
    g.save(); g.translate(0, breath);

    // ---- behind the head
    if (m.gear === 'hood') {
      g.beginPath(); g.moveTo(14, 104); g.bezierCurveTo(12, 62, 12, 5, 50, 4); g.bezierCurveTo(88, 5, 88, 62, 86, 104);
      g.closePath(); g.fillStyle = hsl(m.hue, 28, 6); g.fill();
    }
    if (m.hair === 'long' || m.hair === 'bob' || m.hair === 'locs') {
      const end = m.hair === 'bob' ? 68 : 90,
        fl = m.hair === 'bob' ? 5 : 8;
      g.beginPath(); g.moveTo(50, 9.5); g.bezierCurveTo(50 + W + 11, 9, 50 + W + fl + 1, 42, 50 + W + fl, end);
      g.quadraticCurveTo(50 + W, end + 3, 50 + W - 9, end + 1); g.lineTo(50 - W + 9, end + 1);
      g.quadraticCurveTo(50 - W, end + 3, 50 - W - fl, end); g.bezierCurveTo(50 - W - fl - 1, 42, 50 - W - 11, 9, 50, 9.5);
      g.closePath(); g.fillStyle = hairFill; g.fill();
      stroke(lw * 0.8, line(m, 0.7));
      g.save(); g.clip();
      if (m.hair === 'locs') {
        for (const s of [-1, 1])
          for (let i = 0; i < 6; i++) {
            const x = 50 + s * (W - 7 + i * 2.9),
              e2 = end - 3 - i * 2 + r() * 6;
            g.beginPath(); g.moveTo(50 + s * (W * 0.5 + i * 2), 20); g.quadraticCurveTo(x + s * 4, 40, x, e2);
            stroke(3, css([24, 24, 31]));
            stroke(thin, strand);
            if (i === 2) {
              g.fillStyle = acc; g.fillRect(x - 1.4, e2 - 9, 2.8, 3.4);
            }
          }
      } else
        for (const s of [-1, 1])
          for (let i = 0; i < (fine ? 11 : 5); i++) {
            const u = i / (fine ? 11 : 5);
            g.beginPath(); g.moveTo(50 + s * W * u, 14);
            g.bezierCurveTo(50 + s * (W + 2 + u * 6), 24, 50 + s * (W - 7 + u * 14), 48, 50 + s * (W - 9 + u * 16), end + 2);
            stroke(thin, strand);
          }
      g.restore();
    }
    if (m.hair === 'bun') {
      g.beginPath(); g.arc(50 + fx, 9.5, 8.5, 0, TAU); g.fillStyle = hairFill; g.fill();
      stroke(lw * 0.85, line(m, 0.85));
      for (let i = 0; i < 4; i++) {
        g.beginPath(); g.arc(50 + fx - 1, 10.5, 1.8 + i * 1.7, 0.4 + i, 3.9 + i);
        stroke(thin, strand);
      }
    }

    // ---- neck and shoulders
    g.beginPath(); g.moveTo(50 - W * 0.46, 66); g.bezierCurveTo(50 - W * 0.46, 82, 50 - W * 0.62, 86, 50 - W * 0.95, 91);
    g.lineTo(50 + W * 0.95, 91); g.bezierCurveTo(50 + W * 0.62, 86, 50 + W * 0.46, 82, 50 + W * 0.46, 66); g.closePath();
    g.fillStyle = dark; g.fill();
    stroke(lw * 0.85, line(m, 0.8));
    g.save(); g.clip(); g.fillStyle = line(m, 0.6);
    for (let y = 74; y < 91; y += step * 0.85)
      burin(g, 50 + shadow * W, y, 50 - shadow * W * (0.35 - (y - 74) * 0.05), y + 1.5, 2.6, 0.9);
    g.restore();
    garb(g, m, t, S, lw, thin, step, acc);

    // ---- ears, then the head over them
    if (m.gear !== 'hood' && m.gear !== 'helm' && m.hair !== 'bob' && m.hair !== 'long')
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(50 + s * (W - 1), 43);
        g.bezierCurveTo(50 + s * (W + 5.5), 39, 50 + s * (W + 4.8), 54, 50 + s * (W - 1.6), 56.5); g.closePath();
        g.fillStyle = dark; g.fill();
        stroke(lw * 0.9, line(m));
        g.beginPath(); g.arc(50 + s * (W + 1.2), 48.5, 2.2, s > 0 ? -1.2 : PI - 1.4, s > 0 ? 1.4 : PI + 1.2);
        stroke(thin, line(m, 0.6));
        if (m.ring && (m.ring > 1 || s === shadow * -1)) {
          g.beginPath(); g.arc(50 + s * (W + 0.8), 60, 2.3, 0, TAU);
          stroke(thin * 1.5, acc);
        }
      }
    head();
    g.fillStyle = css(mixRgb([15, 16, 21], hslRgb(m.hue, 0.25, 0.1), 0.35)); g.fill(); g.save();
    head();
    g.clip();
    if (m.skin > 0.28) {
      g.fillStyle = line(m, 0.1 + m.skin * 0.2);
      for (let y = 20; y < 82; y += step * 1.05) {
        const c = (y - 50) * 0.05;
        g.beginPath(); g.moveTo(28, y); g.quadraticCurveTo(50, y + c * 2 + 1.4, 72, y); g.lineTo(72, y + 0.35 + m.skin * 0.4);
        g.quadraticCurveTo(50, y + c * 2 + 1.8 + m.skin * 0.4, 28, y + 0.35 + m.skin * 0.4); g.closePath(); g.fill();
      }
    }
    g.fillStyle = line(m, 0.62); // form shadow, following the skull
    for (let y = 19; y < 82; y += step) {
      const v = (y - 19) / 62,
        L =
          W *
          (0.3 + 0.34 * pow(sin(PI * min(1, v * 1.02)), 1.4) + 0.24 * smooth(0.62, 0.95, v)) *
          (0.9 + noise(y * 0.35, m.seed % 50, 1) * 0.28);
      burin(g, 50 + shadow * W * 1.1, y, 50 + shadow * (W * 1.04 - L), y + 0.6, 1.4, 1.15);
    }
    if (!m.soft || m.age > 0.4)
      for (let i = 0; i < (fine ? 6 : 3); i++)
        burin(g, 50 + shadow * W, 56 + i * step, 50 + shadow * W * (0.52 - i * 0.035), 61 + i * step * 1.05, 0.7, 0.9); // cheekbone
    g.fillStyle = line(m, 0.3);
    for (let i = 0; i < 6; i++)
      burin(
        g,
        50 - shadow * W * 1.05,
        40 + i * step * 1.5,
        50 - shadow * W * (0.88 - (i % 2) * 0.04),
        40.5 + i * step * 1.5,
        0.4,
        0.8,
      );
    g.restore();
    head();
    stroke(lw * 1.15, line(m));

    features(g, m, t, S, lw, thin, fx, acc, shadow, fine);
    if (m.beard) whiskers(g, m, lw, thin, fx, hairFill, strand, r, fine);
    hairline(g, m, lw, thin, fx, hairFill, strand, r, fine, acc);
    headgear(g, m, t, lw, thin, fx, acc, fine);
    g.restore();
  }

  /** What they put on this morning. @param {G} g @param {Mien} m @param {number} t @param {number} S @param {number} lw @param {number} thin @param {number} step @param {string} acc */
  function garb(g, m, t, S, lw, thin, step, acc) {
    const cloth = hsl(m.hue, 26, 7.5),
      edge = line(m),
      put = (/** @type {string} */ d, /** @type {string} */ f, /** @type {string} */ s, /** @type {number} */ w) => {
        const p = path(d);
        g.fillStyle = f; g.fill(p); g.lineWidth = w; g.strokeStyle = s; g.stroke(p);
      };
    const body = 'M4 104C5 93 18 89.500 33 86.500L50 95L67 86.500C82 89.500 95 93 96 104Z';
    put(body, cloth, edge, lw);
    g.save(); g.clip(path(body)); g.fillStyle = line(m, 0.42);
    for (let i = 0; i < 26; i++) {
      const x = 5 + i * 3.6;
      burin(g, x, 104, x + (50 - x) * 0.08, 90 + abs(x - 50) * 0.08, 0, max(0.7, (100 / S) * 0.6));
      if (S < 90) i++;
    }
    g.restore();
    if (m.collar === 'armor') {
      put('M31 91L35 80C44 85 56 85 65 80L69 91C58 97 42 97 31 91Z', hsl(m.hue, 24, 12), edge, lw);
      put('M2 104L6 92L24 87L34 93L30 104Z', hsl(m.hue, 24, 12), edge, lw);
      put('M98 104L94 92L76 87L66 93L70 104Z', hsl(m.hue, 24, 12), edge, lw);
      g.strokeStyle = acc; g.lineWidth = lw * 1.2; g.beginPath(); g.moveTo(35.5, 84); g.quadraticCurveTo(50, 90, 64.5, 84);
      g.stroke(); g.lineWidth = thin; g.strokeStyle = line(m, 0.6); g.beginPath(); g.moveTo(8, 95); g.lineTo(25, 90.5);
      g.moveTo(92, 95); g.lineTo(75, 90.5); g.stroke(); g.fillStyle = acc; g.beginPath(); g.arc(50, 95.5, 1.7, 0, TAU); g.fill();
    } else if (m.collar === 'sharp') {
      put('M29 101L33 77C38 82 45 85.500 50 94L43 104Z', hsl(m.hue, 26, 13), edge, lw);
      put('M71 101L67 77C62 82 55 85.500 50 94L57 104Z', hsl(m.hue, 26, 13), edge, lw);
      g.strokeStyle = acc; g.lineWidth = lw; g.beginPath(); g.moveTo(34, 81); g.quadraticCurveTo(45, 88, 48.5, 97);
      g.moveTo(66, 81); g.quadraticCurveTo(55, 88, 51.5, 97); g.stroke();
    } else if (m.collar === 'coat') {
      put('M22 104C21 94 25 82 32 78C35 86 43 92 50 97L46 104Z', hsl(m.hue, 22, 9), edge, lw);
      put('M78 104C79 94 75 82 68 78C65 86 57 92 50 97L54 104Z', hsl(m.hue, 22, 9), edge, lw);
      g.fillStyle = line(m, 0.45);
      for (let i = 0; i < 6; i++) {
        burin(g, 25 + i * 1.6, 99 - i, 32 + i * 2, 84 + i * 2, 0, 0.8);
        burin(g, 75 - i * 1.6, 99 - i, 68 - i * 2, 84 + i * 2, 0, 0.8);
      }
      g.fillStyle = acc; g.beginPath(); g.arc(29.5, 94, 1.7, 0, TAU); g.fill();
    } else if (m.collar === 'robe') {
      put('M27 104C27 92 34 86 38 82L50 99L62 82C66 86 73 92 73 104Z', hsl(m.hue, 30, 10), edge, lw);
      g.strokeStyle = acc; g.lineWidth = lw * 1.1; g.beginPath(); g.moveTo(36, 86); g.lineTo(50, 104); g.lineTo(64, 86);
      g.stroke();
      const sw = sin(t / 1300) * 0.12;
      g.save(); g.translate(50, 90); g.rotate(sw); g.beginPath(); g.moveTo(-2.8, 7.4); g.bezierCurveTo(-2.4, 2, -1.2, 1, 0, 0.6);
      g.bezierCurveTo(1.2, 1, 2.4, 2, 2.8, 7.4); g.closePath(); g.fillStyle = hsl(44, 60, 62); g.fill(); g.beginPath();
      g.arc(0, 8.2, 0.9, 0, TAU); g.fill();
      g.restore(); // a small bell
    } else if (m.collar === 'scarf') {
      put('M28 90C30 80 38 79 50 84C62 79 70 80 72 90C66 99 34 99 28 90Z', hsl(m.hue, 30, 15), edge, lw);
      g.save(); g.clip(path('M28 90C30 80 38 79 50 84C62 79 70 80 72 90C66 99 34 99 28 90Z')); g.strokeStyle = acc;
      g.lineWidth = thin * 1.3;
      for (let i = 0; i < 9; i++) {
        g.beginPath(); g.moveTo(26 + i * 6, 78); g.quadraticCurveTo(31 + i * 5, 90, 27 + i * 6, 100); g.stroke();
      }
      g.strokeStyle = line(m, 0.5);
      for (let i = 0; i < 4; i++) {
        g.beginPath(); g.moveTo(26, 84 + i * 3.6); g.quadraticCurveTo(50, 90 + i * 3.6, 74, 84 + i * 3.6); g.stroke();
      }
      g.restore();
    } else if (m.collar === 'guild') {
      put('M30 93C33 84 40 83 50 90C60 83 67 84 70 93L50 101Z', hsl(m.hue, 24, 12), edge, lw);
      g.strokeStyle = acc; g.lineWidth = lw; g.setLineDash([1.8, 1.8]); g.beginPath(); g.moveTo(20, 93);
      g.quadraticCurveTo(50, 114, 80, 93); g.stroke(); g.setLineDash([]);
    } else {
      put('M33 90C36 83 43 84 50 90C57 84 64 83 67 90L62 97L50 92L38 97Z', hsl(m.hue, 20, 11), edge, lw);
      g.strokeStyle = acc; g.lineWidth = lw; g.beginPath(); g.moveTo(24, 91); g.lineTo(27, 104); g.moveTo(76, 91);
      g.lineTo(73, 104); g.stroke();
    }
  }

  /** @param {G} g @param {Mien} m @param {number} t @param {number} S @param {number} lw @param {number} thin @param {number} fx @param {string} acc @param {number} shadow @param {boolean} fine */
  function features(g, m, t, S, lw, thin, fx, acc, shadow, fine) {
    const cx = 50 + fx,
      eyeY = 47,
      per = 4100 + (m.seed % 1700),
      ph = (t + (m.seed % 5000)) % per,
      shut = m.shut ? 1 : smooth(0, 60, ph) * smooth(190, 110, ph),
      edge = line(m);
    const beat = floor(t / 2700 + (m.seed % 9)),
      gx = (h01(m.seed, beat) - 0.5) * (h01(beat, 2) < 0.5 ? 0.2 : 1.5);
    const slit = m.gear === 'visor' || m.gear === 'helm';
    if (!slit)
      for (const s of [-1, 1]) {
        const ex = cx + s * m.gap * (s === shadow ? 0.97 : 1.02),
          e = 4.7 * m.eye * (s === sign(m.turn) ? 0.93 : 1),
          h = e * (0.62 + (m.eye - 1) * 0.7) * (1 - shut),
          sl = m.slant * 1.6;
        if (m.patch && s === shadow) {
          g.fillStyle = '#0b0c11'; g.beginPath(); g.moveTo(ex - e * 1.35, eyeY - 4);
          g.quadraticCurveTo(ex, eyeY - 6.5, ex + e * 1.35, eyeY - 4); g.quadraticCurveTo(ex + e, eyeY + 6, ex, eyeY + 6.2);
          g.quadraticCurveTo(ex - e, eyeY + 6, ex - e * 1.35, eyeY - 4); g.fill(); g.lineWidth = lw; g.strokeStyle = edge;
          g.stroke(); g.beginPath(); g.moveTo(ex - s * e * 1.2, eyeY - 4.5); g.lineTo(cx - s * (m.w + 1), eyeY - 17);
          g.moveTo(ex + s * e * 1.2, eyeY - 4); g.lineTo(cx + s * m.w, eyeY - 7); g.stroke();
          continue;
        }
        const xi = ex - s * e,
          xo = ex + s * e * 1.08,
          yi = eyeY + 0.7,
          yo = eyeY - sl;
        const lids = () => {
          g.beginPath(); g.moveTo(xi, yi);
          g.bezierCurveTo(ex - s * e * 0.45, eyeY - h * 1.5, ex + s * e * 0.6, eyeY - h * 1.5 - sl * 0.6, xo, yo);
          g.bezierCurveTo(ex + s * e * 0.5, eyeY + h * 1.05, ex - s * e * 0.5, eyeY + h * 1.15, xi, yi); g.closePath();
        };
        if (shut < 0.8) {
          lids();
          g.fillStyle = line(m, 0.93); g.fill(); g.save(); g.clip();
          const ir = e * 0.56 * (0.97 + max(0, m.eye - 1) * 0.42),
            ix = ex + gx,
            iy = eyeY - 0.7 - sl * 0.3;
          g.fillStyle = hsl(m.hue + (m.seed % 60) - 30, 55, 34); g.beginPath(); g.arc(ix, iy, ir, 0, TAU); g.fill();
          g.lineWidth = thin * 0.9; g.strokeStyle = '#07080c'; g.stroke(); g.fillStyle = '#05060a'; g.beginPath();
          g.arc(ix, iy, ir * 0.52, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath();
          g.arc(ix - ir * 0.36, iy - ir * 0.4, max(ir * 0.27, 45 / S), 0, TAU); g.fill(); g.fillStyle = 'rgba(5,6,10,0.45)';
          g.fillRect(ex - e * 1.3, eyeY - h * 1.6 - sl, e * 2.6, h * 0.62); g.restore();
        }
        g.lineWidth = lw * 1.45; g.strokeStyle = edge; g.beginPath(); g.moveTo(xi, yi);
        if (shut > 0.8) g.bezierCurveTo(ex - s * e * 0.4, eyeY + 2.6, ex + s * e * 0.6, eyeY + 2.6, xo, eyeY + 0.4);
        else g.bezierCurveTo(ex - s * e * 0.45, eyeY - h * 1.5, ex + s * e * 0.6, eyeY - h * 1.5 - sl * 0.6, xo, yo);
        if (m.soft || m.lip > 0.65) g.lineTo(xo + s * 1.5, (shut > 0.8 ? eyeY + 0.6 : yo) - 1.1);
        g.stroke(); g.lineWidth = thin; g.strokeStyle = line(m, 0.5); g.beginPath(); g.moveTo(xi + s * e * 0.2, eyeY - e * 0.78);
        g.quadraticCurveTo(ex + s, eyeY - e * 1.2 - sl * 0.6, xo, eyeY - e * 0.62 - sl); // crease
        if (m.age > 0.3) {
          g.moveTo(xi + s * 1, eyeY + e * 0.75); g.quadraticCurveTo(ex, eyeY + e * 1.12, ex + s * e * 0.7, eyeY + e * 0.7);
        }
        if (m.age > 0.45 && fine)
          for (let i = 0; i < 3; i++) {
            g.moveTo(xo + s * 1.6, yo - 1 + i * 1.5); g.lineTo(xo + s * (4 + (i % 2)), yo - 2.6 + i * 2.4);
          }
        g.stroke();
        // brows: mirrored, so a frown meets in the middle and worry lifts there
        const by = eyeY - 8.4 - (m.eye - 1) * 7 - (s === -shadow ? m.raise * 2.2 : 0),
          bi = by + m.brow * 2.6,
          bo = by - m.brow * 0.9 + 0.9,
          th = 1.55 * m.bush,
          x0 = ex - s * e * 1.02,
          x1 = ex + s * e * 1.42,
          xm = ex + s * e * 0.4,
          ym = min(bi, bo) - 1.4 - m.raise * (s === -shadow ? 1 : 0);
        g.fillStyle = line(m, 0.62 + m.tone * 0.33); g.beginPath(); g.moveTo(x0, bi - th * 0.5);
        g.quadraticCurveTo(xm, ym - th * 0.55, x1, bo); g.quadraticCurveTo(xm, ym + th * 0.75, x0, bi + th * 0.62); g.closePath();
        g.fill();
        if (m.bush > 1.3) {
          g.lineWidth = thin; g.strokeStyle = line(m, 0.8);
          for (let i = 0; i < 5; i++) {
            const u = i / 4,
              x = lerp(x0, x1, u);
            g.beginPath(); g.moveTo(x, lerp(bi, bo, u) - 0.5); g.lineTo(x + s * 1.8, lerp(bi, bo, u) - 2.6); g.stroke();
          }
        }
      }
    // nose
    const ny = eyeY + 13.6 * (0.55 + m.nose * 0.45),
      nw = 2.6 * m.nose;
    g.strokeStyle = edge; g.lineWidth = lw * 0.95; g.beginPath();
    if (m.nose > 0.7) {
      g.moveTo(cx + shadow * 2.2, eyeY - 2.5);
      g.bezierCurveTo(cx + shadow * 1.5, eyeY + 4, cx + shadow * 1.9, ny - 6, cx + shadow * nw * 1.08, ny - 2.2);
    }
    g.moveTo(cx + nw * 1.25, ny - 1.8); g.quadraticCurveTo(cx + nw * 1.5, ny + 0.6, cx + nw * 0.55, ny + 0.4);
    g.quadraticCurveTo(cx, ny + 1.7, cx - nw * 0.55, ny + 0.4);
    g.quadraticCurveTo(cx - nw * 1.5, ny + 0.6, cx - nw * 1.25, ny - 1.8); g.stroke();
    if (fine) {
      g.fillStyle = line(m, 0.45);
      for (let i = 0; i < 5; i++)
        burin(g, cx + shadow * (1.6 + i * 0.12), eyeY + 2 + i * 1.9, cx + shadow * (4 + i * 0.4), eyeY + 3.2 + i * 1.9, 0.2, 0.7);
    }
    // mouth
    const my = 66.2 - (m.eye - 1) * 2,
      mw = (m.eye > 1.2 ? 4.8 : 7) * (0.95 + m.mouth * 0.12),
      up = m.mouth * 2.7,
      lop = m.raise * 0.8 * -shadow;
    g.lineWidth = lw * 1.25; g.strokeStyle = edge; g.beginPath(); g.moveTo(cx - mw, my - up + max(0, lop));
    g.bezierCurveTo(cx - mw * 0.45, my + up * 0.62 + 0.3, cx - 1.4, my - 0.5 + up * 0.5, cx, my + 0.4 + up * 0.55);
    g.bezierCurveTo(cx + 1.4, my - 0.5 + up * 0.5, cx + mw * 0.45, my + up * 0.62 + 0.3, cx + mw, my - up - max(0, lop));
    g.stroke();
    if (m.lip > 0.45) {
      g.fillStyle = hsl(m.hue, 40, 66, 0.2 + m.lip * 0.16); g.beginPath(); g.moveTo(cx - mw * 0.8, my - up * 0.5);
      g.quadraticCurveTo(cx - mw * 0.3, my - 2.4 * m.lip - 0.4, cx, my - 1.3 * m.lip);
      g.quadraticCurveTo(cx + mw * 0.3, my - 2.4 * m.lip - 0.4, cx + mw * 0.8, my - up * 0.5);
      g.quadraticCurveTo(cx, my + 4.6 * m.lip + up, cx - mw * 0.8, my - up * 0.5); g.fill();
    }
    g.lineWidth = thin; g.strokeStyle = line(m, 0.6); g.beginPath(); g.moveTo(cx - mw * 0.42, my + 3.2 + up * 0.4 + m.lip);
    g.quadraticCurveTo(cx, my + 4.5 + up * 0.4 + m.lip, cx + mw * 0.42, my + 3.2 + up * 0.4 + m.lip);
    if (m.age > 0.55 && m.gear !== 'cap' && m.gear !== 'bandana' && fine)
      for (let i = 0; i < 3; i++) {
        g.moveTo(cx - 9 + i, 33.5 - i * 2.4); g.quadraticCurveTo(cx, 32 - i * 2.4, cx + 9 - i, 33.6 - i * 2.4);
      }
    g.stroke();
    if (m.age > 0.45 && fine) {
      g.fillStyle = line(m, 0.42);
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(cx + s * (nw + 2.6), ny - 1.4);
        g.quadraticCurveTo(cx + s * (mw + 1.6), my - 6, cx + s * (mw + 2.6), my - 2.4 - up * 0.3);
        g.quadraticCurveTo(cx + s * (mw + 0.7), my - 5.4, cx + s * (nw + 2.6), ny - 1.4); g.fill();
      }
    }
    if (m.tache) {
      g.fillStyle = line(m, 0.55 + m.tone * 0.4);
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(cx + s * 0.3, my - 3.7);
        g.bezierCurveTo(
          cx + s * 3,
          my - 5.2,
          cx + s * 6.5,
          my - 3,
          cx + s * (mw + 1.4 + m.beard),
          my - 0.4 + m.beard * 1.5 - up * 1.1,
        );
        g.bezierCurveTo(cx + s * 5.5, my - 1 - up * 0.3, cx + s * 2.4, my - 1.6, cx + s * 0.3, my - 2.1); g.closePath(); g.fill();
      }
    }
    if (m.scar) {
      g.strokeStyle = acc; g.lineWidth = lw;
      const s = -shadow,
        sx = cx + s * (m.gap + 3.4);
      g.beginPath(); g.moveTo(sx - s * 1.4, eyeY + 5.5); g.quadraticCurveTo(sx + s * 0.6, eyeY + 10, sx - s * 0.6, eyeY + 15);
      for (let i = 0; i < 3; i++) {
        g.moveTo(sx - 1.6, eyeY + 7.6 + i * 2.5); g.lineTo(sx + 1.6, eyeY + 7 + i * 2.5);
      }
      g.stroke();
    }
    if (m.specs === 'round') {
      g.lineWidth = lw * 0.9; g.strokeStyle = acc; g.beginPath(); g.arc(cx - m.gap, eyeY + 0.4, 7.2, 0, TAU);
      g.moveTo(cx + m.gap + 7.2, eyeY + 0.4); g.arc(cx + m.gap, eyeY + 0.4, 7.2, 0, TAU); g.moveTo(cx - m.gap + 7.2, eyeY - 0.6);
      g.quadraticCurveTo(cx, eyeY - 2.6, cx + m.gap - 7.2, eyeY - 0.6); g.moveTo(cx - m.gap - 7.2, eyeY - 0.6);
      g.lineTo(50 - m.w, eyeY - 2); g.moveTo(cx + m.gap + 7.2, eyeY - 0.6); g.lineTo(50 + m.w, eyeY - 2); g.stroke();
      g.fillStyle = hsl(m.hue, 60, 80, 0.1); g.beginPath(); g.arc(cx - m.gap, eyeY + 0.4, 7.2, 0, TAU);
      g.arc(cx + m.gap, eyeY + 0.4, 7.2, 0, TAU); g.fill();
    }
    if (m.specs === 'monocle') {
      const ex = cx - shadow * m.gap;
      g.lineWidth = lw; g.strokeStyle = acc; g.beginPath(); g.arc(ex, eyeY, 7.4, 0, TAU); g.moveTo(ex - shadow * 7.4, eyeY);
      g.lineTo(50 - shadow * (m.w + 1), eyeY - 1); g.stroke(); g.lineWidth = thin; g.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU + t / 6000;
        g.moveTo(ex + cos(a) * 7.4, eyeY + sin(a) * 7.4);
        g.lineTo(ex + cos(a) * (i % 3 ? 8.4 : 9.6), eyeY + sin(a) * (i % 3 ? 8.4 : 9.6));
      }
      g.stroke(); g.fillStyle = hsl(m.hue, 80, 70, 0.14); g.beginPath(); g.arc(ex, eyeY, 7.4, 0, TAU); g.fill();
    }
    if (m.mark === 'third') {
      g.lineWidth = lw * 0.9; g.strokeStyle = acc; g.beginPath(); g.moveTo(cx, 26.5); g.quadraticCurveTo(cx + 3.2, 31, cx, 35.5);
      g.quadraticCurveTo(cx - 3.2, 31, cx, 26.5); g.stroke(); g.fillStyle = acc; g.beginPath();
      g.arc(cx, 31, 1.2 + 0.25 * sin(t / 900), 0, TAU); g.fill();
    } else if (m.mark === 'dots') {
      g.fillStyle = acc;
      for (let i = -2; i <= 2; i++) {
        g.beginPath(); g.arc(cx + i * 3.4, 34 - (2 - abs(i)) * 1.5, 0.85, 0, TAU); g.fill();
      }
    } else if (m.mark === 'slash') {
      g.strokeStyle = acc; g.lineWidth = lw * 1.2; g.beginPath();
      for (let i = 0; i < 3; i++) {
        g.moveTo(cx + shadow * (m.gap + 1 + i * 2.4), 57); g.lineTo(cx + shadow * (m.gap - 1 + i * 2.4), 63);
      }
      g.stroke();
    } else if (m.mark === 'weave') {
      g.strokeStyle = acc; g.lineWidth = lw * 0.9; g.beginPath();
      for (const s of [-1, 1])
        for (let i = 0; i < 3; i++) {
          const x = cx + s * (m.gap + 1.5),
            y = 56.5 + i * 2.7;
          g.moveTo(x - 3.6 + i, y); g.lineTo(x + 3.6 - i, y);
        }
      g.moveTo(cx, 71.5); g.lineTo(cx, 76); g.stroke();
    }
  }

  /** @param {G} g @param {Mien} m @param {number} lw @param {number} thin @param {number} fx @param {string} fill @param {string} strand @param {() => number} r @param {boolean} fine */
  function whiskers(g, m, lw, thin, fx, fill, strand, r, fine) {
    const cx = 50 + fx * 0.8,
      W = m.w,
      b = m.beard;
    if (b < 0.35) {
      g.fillStyle = line(m, 0.5 + m.tone * 0.4);
      for (let i = 0; i < 9; i++) {
        const x = cx - 4 + i;
        burin(g, x, 72, x + (i - 4) * 0.15, 75.5 + b * 10 + (i % 2), 0, 1);
      }
      return;
    }
    const len = 78 + b * 17;
    g.beginPath(); g.moveTo(50 - W * 0.98, 50); g.bezierCurveTo(50 - W * 0.8, 60, 50 - W * 0.6, 62, cx - 8.6, 62.6);
    g.quadraticCurveTo(cx - 9.6, 70, cx - 4, 71.6); g.lineTo(cx + 4, 71.6); g.quadraticCurveTo(cx + 9.6, 70, cx + 8.6, 62.6);
    g.bezierCurveTo(50 + W * 0.6, 62, 50 + W * 0.8, 60, 50 + W * 0.98, 50);
    g.bezierCurveTo(50 + W * 1.06, 66, 50 + W * 0.8, len - 6, 50 + W * 0.2, len);
    g.quadraticCurveTo(50, len + 3.5, 50 - W * 0.2, len);
    g.bezierCurveTo(50 - W * 0.8, len - 6, 50 - W * 1.06, 66, 50 - W * 0.98, 50); g.closePath(); g.fillStyle = fill; g.fill();
    g.lineWidth = lw * 0.9; g.strokeStyle = line(m, 0.85); g.stroke(); g.save(); g.clip(); g.lineWidth = thin;
    g.strokeStyle = strand;
    const n = fine ? 26 : 12;
    for (let i = 0; i < n; i++) {
      const u = (i / (n - 1)) * 2 - 1,
        y0 = 71 - abs(u) * 15;
      g.beginPath(); g.moveTo(50 + u * W * 0.86, y0);
      g.bezierCurveTo(
        50 + u * W * 0.9 + (r() - 0.5) * 4,
        y0 + 8,
        50 + u * W * 0.6 + (r() - 0.5) * 4,
        len - 8,
        50 + u * W * 0.32,
        len + 1 - abs(u) * 9,
      );
      g.stroke();
    }
    g.restore();
  }

  /** Hair that sits on the front of the head. @param {G} g @param {Mien} m @param {number} lw @param {number} thin @param {number} fx @param {string} fill @param {string} strand @param {() => number} r @param {boolean} fine @param {string} acc */
  function hairline(g, m, lw, thin, fx, fill, strand, r, fine, acc) {
    const W = m.w,
      h = m.hair,
      L = 50 - W,
      R = 50 + W,
      part = 50 + (m.seed % 2 ? 6 : -6),
      hem = 26 + (m.age > 0.6 && !m.soft ? -3 : 0);
    const cap = (/** @type {number} */ lift, /** @type {number} */ side, /** @type {number} */ brow) => {
      g.beginPath(); g.moveTo(L - 0.8, side); g.bezierCurveTo(L - 4, 24, L + W * 0.4, 12.5 - lift, 50, 12.5 - lift);
      g.bezierCurveTo(R - W * 0.4, 12.5 - lift, R + 4, 24, R + 0.8, side); g.lineTo(R - 2.6, side - 4);
      g.quadraticCurveTo(R - 4, brow + 5, 50 + W * 0.45, brow); g.quadraticCurveTo(50, brow - 2.4, 50 - W * 0.45, brow);
      g.quadraticCurveTo(L + 4, brow + 5, L + 2.6, side - 4); g.closePath();
    };
    const finish = () => {
      g.fillStyle = fill; g.fill(); g.lineWidth = lw * 0.95; g.strokeStyle = line(m, 0.9); g.stroke();
    };
    const combed = (/** @type {(u: number) => void} */ one, /** @type {number} */ n) => {
      g.save(); g.clip(); g.lineWidth = thin; g.strokeStyle = strand;
      for (let i = 0; i < n; i++) {
        g.beginPath();
        one((i / (n - 1)) * 2 - 1);
        g.stroke();
      }
      g.restore();
    };
    const n = fine ? 22 : 9;
    if (h === 'bald') {
      if (m.gear === '' && fine) {
        g.lineWidth = thin; g.strokeStyle = line(m, 0.35); g.beginPath(); g.arc(50 - m.turn * 4, 28, 8, PI * 1.2, PI * 1.6);
        g.stroke();
      }
      if (m.tone > 0.7 && m.gear === '')
        for (const s of [-1, 1]) {
          g.fillStyle = fill; g.beginPath(); g.moveTo(50 + s * (W - 0.6), 34);
          g.quadraticCurveTo(50 + s * (W + 6), 38, 50 + s * (W + 3), 50);
          g.quadraticCurveTo(50 + s * (W + 0.5), 46, 50 + s * (W - 1), 45); g.closePath(); g.fill(); g.lineWidth = lw * 0.8;
          g.strokeStyle = line(m, 0.8); g.stroke();
        }
      return;
    }
    if (h === 'crop' || h === 'bun' || h === 'braid') {
      cap(h === 'crop' ? 0.5 : 1, 43, hem);
      finish();
      cap(1, 43, hem);
      combed(u => {
        const x = part + u * W * 1.25;
        g.moveTo(part + u * 7, 11); g.bezierCurveTo(part + u * W * 0.7, 14, x, 22, x + u * 2, 42);
      }, n);
      if (h === 'crop') {
        g.lineWidth = lw * 0.85; g.strokeStyle = line(m, 0.8); g.beginPath();
        for (let i = 0; i < 9; i++) {
          const u = (i / 8) * 2 - 1,
            x = 50 + u * W * 0.86,
            y = 12 + pow(abs(u), 3) * 11,
            d = x < part ? -1 : 1;
          g.moveTo(x - d * 2, y + 0.4); g.quadraticCurveTo(x, y - 2, x + d * (2.6 + (i % 3)), y - 1.8 + (i % 2) * 1.2);
        }
        for (let i = 0; i < 6; i++) {
          const x = part + (i - 2.5) * 5;
          g.moveTo(x, hem - 2.6);
          g.quadraticCurveTo(x + (x < part ? -1 : 1), hem - 0.4, x + (x < part ? -2.6 : 2.6), hem + 1.4 + abs(i - 2.5) * 0.7);
        }
        g.stroke();
      }
    }
    if (h === 'braid') {
      const s = m.turn >= 0 ? -1 : 1;
      for (let i = 0; i < 8; i++) {
        const y = 56 + i * 5.4,
          x = 50 + s * (W + 1.2 - sin(i * 0.5) * 2.2),
          a = i & 1 ? 0.5 : -0.5;
        g.beginPath(); g.ellipse(x, y, 4.3 - i * 0.18, 3.5, a, 0, TAU); g.fillStyle = fill; g.fill(); g.lineWidth = lw * 0.8;
        g.strokeStyle = line(m, 0.85); g.stroke(); g.lineWidth = thin; g.strokeStyle = strand; g.beginPath();
        g.moveTo(x - 3, y - a * 3); g.lineTo(x + 3, y + a * 3); g.stroke();
      }
      g.fillStyle = acc; g.fillRect(50 + s * (W + 1.4) - 3, 97, 6, 2.4);
    }
    if (h === 'swept') {
      g.beginPath(); g.moveTo(L - 0.6, 42); g.bezierCurveTo(L - 6, 26, L + 2, 9, 47, 8.5);
      g.bezierCurveTo(64, 7, R + 7, 14, R + 3, 30); g.quadraticCurveTo(R + 3, 38, R + 0.6, 43); g.lineTo(R - 2.4, 38);
      g.bezierCurveTo(R - 3, 29, 60, 25, 52, 24.5); g.bezierCurveTo(42, 24, L + 4, 28, L + 2.4, 38); g.closePath();
      finish();
      combed(u => {
        const x = 50 + u * W;
        g.moveTo(x - 5, 40 - (1 - u * u) * 14);
        g.bezierCurveTo(x - 2, 22 - (1 - u * u) * 8, x + 6, 13 + u * 4, x + 15, 11 + max(0, u) * 14);
      }, n);
    }
    if (h === 'bob' || h === 'long' || h === 'locs') {
      const fringe = h === 'bob';
      if (fringe) {
        g.beginPath(); g.moveTo(L - 1.5, 52); g.bezierCurveTo(L - 5, 24, L + 6, 10, 50, 10);
        g.bezierCurveTo(R - 6, 10, R + 5, 24, R + 1.5, 52); g.lineTo(R - 3.4, 50); g.quadraticCurveTo(R - 3, 40, R - 4, 34.5);
        g.lineTo(L + 4, 34.5); g.quadraticCurveTo(L + 3, 40, L + 3.4, 50); g.closePath();
        finish();
        combed(u => {
          g.moveTo(50 + u * 5, 9); g.bezierCurveTo(50 + u * W * 0.8, 14, 50 + u * W * 1.02, 24, 50 + u * W * 1.03, 52);
        }, n + 4);
      } else {
        g.beginPath(); g.moveTo(part, 10); g.bezierCurveTo(L + 4, 9, L - 6, 30, L - 2.5, 58);
        g.quadraticCurveTo(L + 3, 40, L + 6, 34); g.quadraticCurveTo(part - 7, 27, part, 20);
        g.quadraticCurveTo(part + 7, 27, R - 6, 34); g.quadraticCurveTo(R - 3, 40, R + 2.5, 58);
        g.bezierCurveTo(R + 6, 30, R - 4, 9, part, 10); g.closePath();
        finish();
        combed(
          u => {
            const s = u < 0 ? -1 : 1,
              a = abs(u);
            g.moveTo(part + s, 9 + a * 10);
            g.bezierCurveTo(
              part + s * (5 + (1 - a) * 12),
              14 + a * 10,
              50 + s * (W + 3 - a * 6),
              30,
              50 + s * (W + 1 - a * 3),
              58,
            );
          },
          h === 'locs' ? 10 : n,
        );
      }
    }
    if (h === 'curly') {
      const q = stream(m.seed ^ 77);
      const curls = Array.from({ length: fine ? 34 : 18 }, (_, i) => {
        const a = PI * (1.02 + 0.96 * ((i * 0.618) % 1)),
          d = i % 3;
        return { x: 50 + cos(a) * (W + 3.5 - d * 4.4), y: 33 + sin(a) * (22 - d * 4.4), s: 3.6 + q() * 2.2, a: q() * TAU };
      });
      for (const c of curls) {
        g.beginPath(); g.arc(c.x, c.y, c.s, 0, TAU); g.fillStyle = fill; g.fill(); g.lineWidth = lw * 0.7;
        g.strokeStyle = line(m, 0.62 + m.tone * 0.2); g.beginPath(); g.arc(c.x, c.y, c.s, c.a, c.a + 4.4); g.stroke();
        g.beginPath(); g.arc(c.x, c.y, c.s * 0.45, c.a + 2, c.a + 5.4); g.stroke();
      }
    }
    if (h === 'mohawk') {
      const mx = 50 + fx;
      g.beginPath(); g.moveTo(mx - 8, 27); g.quadraticCurveTo(mx - 9.5, 16, mx - 10.5, 12);
      for (let i = 0; i < 7; i++) {
        const u = (i / 6) * 2 - 1,
          tx = mx + u * 11 + 1.5,
          ty = 2.5 + u * u * 6.5;
        g.lineTo(tx - 1.6, ty + 1.5); g.quadraticCurveTo(tx, ty - 2.5, tx + 0.6, ty);
        g.lineTo(mx + (u + 0.17) * 9.5, 12.5 + u * u * 2);
      }
      g.quadraticCurveTo(mx + 9.5, 16, mx + 8, 27); g.quadraticCurveTo(mx, 20.5, mx - 8, 27); g.closePath();
      g.fillStyle = hsl(m.hue, 52, 20); g.fill(); g.lineWidth = lw * 0.9; g.strokeStyle = hsl(m.hue, 66, 72); g.stroke();
      g.save(); g.clip(); g.lineWidth = thin; g.strokeStyle = hsl(m.hue, 66, 72, 0.7);
      for (let i = 0; i < 9; i++) {
        const u = (i / 8) * 2 - 1;
        g.beginPath(); g.moveTo(mx + u * 6.5, 25); g.quadraticCurveTo(mx + u * 8, 14, mx + u * 13 + 1, 3 + u * u * 5); g.stroke();
      }
      g.restore(); g.fillStyle = line(m, 0.35);
      for (const s of [-1, 1])
        for (let i = 0; i < 9; i++)
          burin(g, 50 + s * (W - 1 - i * 1.2), 38 - i * 2, 50 + s * (W - 1 - i * 1.2), 34 - i * 2, 0, 0.6);
    }
    if (h === 'tuft') {
      g.beginPath(); g.moveTo(L - 0.5, 40); g.bezierCurveTo(L - 3, 24, L + 8, 12, 45, 12.5); g.lineTo(42, 5); g.lineTo(49, 11);
      g.lineTo(52, 3); g.lineTo(55, 11.5); g.lineTo(62, 7); g.lineTo(60, 13); g.bezierCurveTo(R - 4, 15, R + 3, 25, R + 0.5, 40);
      g.lineTo(R - 4, 33); g.lineTo(R - 7, 37); g.lineTo(R - 12, 30); g.lineTo(52, 36); g.lineTo(46, 29); g.lineTo(L + 11, 36);
      g.lineTo(L + 7, 31); g.lineTo(L + 3, 36); g.closePath();
      finish();
      combed(
        u => {
          g.moveTo(50 + u * 4, 8); g.quadraticCurveTo(50 + u * W * 0.9, 16, 50 + u * W * 1.05, 40);
        },
        n - 6 > 4 ? n - 6 : 5,
      );
    }
  }

  /** @param {G} g @param {Mien} m @param {number} t @param {number} lw @param {number} thin @param {number} fx @param {string} acc @param {boolean} fine */
  function headgear(g, m, t, lw, thin, fx, acc, fine) {
    const W = m.w,
      L = 50 - W,
      R = 50 + W,
      k = m.gear,
      cloth = hsl(m.hue, 28, 11),
      edge = line(m);
    if (!k) return;
    const done = (/** @type {string} */ f, /** @type {string} */ s, /** @type {number} */ w) => {
      g.fillStyle = f; g.fill(); g.lineWidth = w; g.strokeStyle = s; g.stroke();
    };
    if (k === 'cap') {
      g.beginPath(); g.moveTo(L - 3.5, 30); g.bezierCurveTo(L - 8, 14, L + 6, 4, 50, 4);
      g.bezierCurveTo(R - 6, 4, R + 8, 14, R + 3.5, 30); g.quadraticCurveTo(50, 23, L - 3.5, 30); g.closePath();
      done(cloth, edge, lw);
      g.fillStyle = line(m, 0.38);
      for (let i = 0; i < 9; i++) burin(g, L + 2 + i * 1.3, 27 - i * 0.5, L + 5 + i * 3, 9 + abs(i - 5) * 0.4, -1, 0.8);
      g.beginPath(); g.moveTo(L - 3.5, 30); g.quadraticCurveTo(50, 23, R + 3.5, 30); g.lineTo(R + 3, 35);
      g.quadraticCurveTo(50, 28.5, L - 3, 35); g.closePath();
      done(hsl(m.hue, 40, 20), edge, lw * 0.9);
      g.beginPath(); g.moveTo(L - 1, 34.5); g.quadraticCurveTo(50, 27.5, R + 1, 34.5);
      g.quadraticCurveTo(50 + fx * 2, 44, L - 1, 34.5); g.closePath();
      done('#0a0b10', edge, lw);
      const bx = 50 + fx;
      g.fillStyle = acc; g.beginPath(); g.moveTo(bx, 13); g.lineTo(bx + 3.6, 17.5); g.lineTo(bx, 22.5); g.lineTo(bx - 3.6, 17.5);
      g.closePath(); g.fill(); g.fillStyle = '#0a0b10'; g.beginPath(); g.arc(bx, 17.6, 1.2, 0, TAU); g.fill();
    } else if (k === 'beanie') {
      g.beginPath(); g.moveTo(L - 2, 32); g.bezierCurveTo(L - 4, 10, L + 8, 5, 50, 5);
      g.bezierCurveTo(R - 8, 5, R + 4, 10, R + 2, 32); g.closePath();
      done(cloth, edge, lw);
      g.save(); g.clip(); g.lineWidth = thin; g.strokeStyle = line(m, 0.5);
      for (let j = 0; j < 7; j++) {
        g.beginPath();
        for (let i = 0; i <= 24; i++) {
          const x = L - 3 + (i * (2 * W + 6)) / 24,
            y = 8 + j * 3.4 + (i & 1 ? 1.4 : 0);
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.stroke();
      }
      g.restore(); g.beginPath(); g.moveTo(L - 3, 26); g.quadraticCurveTo(50, 21, R + 3, 26); g.lineTo(R + 2.6, 34);
      g.quadraticCurveTo(50, 28.5, L - 2.6, 34); g.closePath();
      done(hsl(m.hue, 34, 17), edge, lw);
      g.lineWidth = thin * 1.2; g.strokeStyle = acc; g.beginPath();
      for (let i = 1; i < 13; i++) {
        const u = i / 13,
          x = lerp(L - 2, R + 2, u),
          y = 26 - sin(u * PI) * 2.6;
        g.moveTo(x, y + 0.8); g.lineTo(x, y + 6.2);
      }
      g.stroke(); g.beginPath(); g.arc(50, 3.6, 3.6, 0, TAU);
      done(hsl(m.hue, 40, 30), edge, lw * 0.8);
    } else if (k === 'bandana') {
      g.beginPath(); g.moveTo(L - 1.4, 34); g.bezierCurveTo(L - 4, 14, L + 8, 9, 50, 9);
      g.bezierCurveTo(R - 8, 9, R + 4, 14, R + 1.4, 34); g.quadraticCurveTo(50, 25, L - 1.4, 34); g.closePath();
      done(hsl(m.hue, 46, 17), edge, lw);
      g.fillStyle = acc;
      for (let i = 0; i < 12; i++) {
        g.beginPath();
        g.arc(
          L + 6 + ((i % 6) * (2 * W - 12)) / 5 + (i > 5 ? 3 : 0),
          (i > 5 ? 14.5 : 21) - sin(((i % 6) / 5) * PI) * 3,
          1,
          0,
          TAU,
        );
        g.fill();
      }
      const s = m.turn >= 0 ? -1 : 1,
        sw = sin(t / 1100) * 1.2;
      g.beginPath(); g.moveTo(50 + s * (W + 1), 31); g.quadraticCurveTo(50 + s * (W + 9), 32 + sw, 50 + s * (W + 13), 43 + sw);
      g.lineTo(50 + s * (W + 8.5), 42 + sw); g.quadraticCurveTo(50 + s * (W + 6), 36, 50 + s * (W + 1), 34); g.closePath();
      done(hsl(m.hue, 46, 17), edge, lw * 0.9);
    } else if (k === 'goggles') {
      g.lineWidth = 4.2; g.strokeStyle = '#14161c'; g.beginPath(); g.moveTo(L - 0.5, 33); g.quadraticCurveTo(50, 24, R + 0.5, 33);
      g.stroke(); g.lineWidth = thin; g.strokeStyle = edge; g.beginPath(); g.moveTo(L - 0.5, 31);
      g.quadraticCurveTo(50, 22, R + 0.5, 31); g.moveTo(L - 0.5, 35); g.quadraticCurveTo(50, 26, R + 0.5, 35); g.stroke();
      for (const s of [-1, 1]) {
        const x = 50 + fx + s * 8.4;
        g.beginPath(); g.arc(x, 27.5, 6.8, 0, TAU);
        done('#0b0d13', edge, lw);
        g.beginPath(); g.arc(x, 27.5, 4.8, 0, TAU); g.fillStyle = hsl(m.hue, 62, 46, 0.85); g.fill(); g.lineWidth = thin * 1.4;
        g.strokeStyle = '#fff'; g.beginPath(); g.arc(x, 27.5, 3.1, PI * 1.05, PI * 1.45); g.stroke();
      }
    } else if (k === 'visor' || k === 'helm') {
      if (k === 'helm') {
        g.beginPath(); g.moveTo(L - 5, 66); g.bezierCurveTo(L - 8, 20, L + 6, 6, 50, 6);
        g.bezierCurveTo(R - 6, 6, R + 8, 20, R + 5, 66); g.lineTo(R - 2, 70); g.lineTo(R - 3, 40);
        g.quadraticCurveTo(50, 34, L + 3, 40); g.lineTo(L + 2, 70); g.closePath();
        done(hsl(m.hue, 22, 12), edge, lw);
        g.lineWidth = lw; g.strokeStyle = acc; g.beginPath(); g.moveTo(50 + fx, 6); g.lineTo(50 + fx, 36); g.stroke();
        g.fillStyle = line(m, 0.4);
        for (let i = 0; i < 9; i++) burin(g, L - 4 + i * 0.6, 58 - i * 5, L + 5 + i, 56 - i * 5, 0, 0.8);
      }
      g.beginPath(); g.moveTo(L - 1, 41); g.quadraticCurveTo(50 + fx * 0.5, 36.5, R + 1, 41); g.lineTo(R, 52);
      g.quadraticCurveTo(50 + fx, 56.5, L, 52); g.closePath();
      done('#0a0d14', edge, lw);
      const y = 47 + sin(t / 2100) * 0.8,
        sx = 50 + fx + sin(t / 1500) * 7;
      g.save(); g.clip(); g.fillStyle = hsl(m.hue, 80, 60, 0.18); g.fillRect(L - 3, 37, W * 2 + 6, 20); g.lineWidth = lw * 1.3;
      g.strokeStyle = acc; g.beginPath(); g.moveTo(L + 3, y); g.quadraticCurveTo(50 + fx, y + 2, R - 3, y); g.stroke();
      glow(g, hslRgb(m.hue, 0.9, 0.75), sx, y + 1, 11, 0.9, 3);
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo(L + 6, 36); g.lineTo(L + 13, 36); g.lineTo(L + 7, 58);
      g.lineTo(L, 58); g.closePath(); g.fill(); g.restore();
    } else if (k === 'hood') {
      g.beginPath(); g.moveTo(14, 104); g.bezierCurveTo(12, 62, 12, 5, 50, 4); g.bezierCurveTo(88, 5, 88, 62, 86, 104);
      g.lineTo(66, 92); g.bezierCurveTo(74, 82, 76, 66, 75, 50); g.bezierCurveTo(74, 26, 66, 15.5, 50, 15.5);
      g.bezierCurveTo(34, 15.5, 26, 26, 25, 50); g.bezierCurveTo(24, 66, 26, 82, 34, 92); g.closePath();
      done(hsl(m.hue, 30, 9.5), edge, lw);
      g.save(); g.clip(); g.fillStyle = line(m, 0.46);
      for (const s of [-1, 1])
        for (let i = 0; i < (fine ? 15 : 7); i++) {
          const u = i / (fine ? 15 : 7),
            y = 18 + u * 80;
          burin(g, 50 + s * 40, y + 3, 50 + s * (27 + (i % 3) * 2.4), y - 3 + (i % 2) * 1.2, 1.5, 1.05);
        }
      g.fillStyle = line(m, 0.3);
      for (let i = 0; i < 9; i++) burin(g, 34 + i * 4, 3, 36 + i * 3.5, 12, 0, 0.9);
      g.restore(); g.lineWidth = lw * 1.1; g.strokeStyle = acc; g.beginPath(); g.moveTo(33.5, 88);
      g.bezierCurveTo(27, 78, 25.6, 64, 26.8, 50); g.bezierCurveTo(28, 28, 36, 17.6, 50, 17.6);
      g.bezierCurveTo(64, 17.6, 72, 28, 73.2, 50); g.bezierCurveTo(74.4, 64, 73, 78, 66.5, 88); g.stroke();
    } else if (k === 'wrap') {
      const dome = () => {
        g.beginPath(); g.moveTo(L - 2.4, 35); g.bezierCurveTo(L - 9, 20, L + 2, 4.5, 50, 4.5);
        g.bezierCurveTo(R - 2, 4.5, R + 9, 20, R + 2.4, 35); g.quadraticCurveTo(50, 24, L - 2.4, 35); g.closePath();
      };
      dome();
      done(hsl(m.hue, 34, 14), edge, lw);
      g.save(); g.clip();
      for (let i = 0; i < 5; i++)
        for (const s of [-1, 1]) {
          const y = 34 - i * 6.4;
          g.beginPath(); g.moveTo(50 + s * (W + 8), y - 7);
          g.quadraticCurveTo(50 + s * 10, y - 9 + i * 1.6, 50 - s * 5, y - 15 + i * 3.4); g.lineTo(50 - s * 2, y - 8.5 + i * 2.6);
          g.quadraticCurveTo(50 + s * 12, y - 3 + i * 1.4, 50 + s * (W + 8), y - 0.6); g.closePath();
          done(hsl(m.hue + (i & 1) * 26, 36, 13 + (i & 1) * 7), line(m, 0.7), thin * 1.3);
        }
      g.restore();
      dome();
      g.lineWidth = lw; g.strokeStyle = edge; g.stroke(); g.fillStyle = acc; g.beginPath();
      g.ellipse(50 + fx, 21.5, 2.1, 3, 0, 0, TAU); g.fill(); g.lineWidth = thin; g.stroke();
    } else if (k === 'brim') {
      // a hat for leaving in
      g.save(); g.translate(50, 24); g.rotate(m.turn * 0.07); g.translate(-50, -24); g.beginPath(); g.moveTo(L + 1, 26);
      g.bezierCurveTo(L + 1, 8, L + 7, 2, 44, 4.5); g.quadraticCurveTo(50, 7.5, 56, 4.5);
      g.bezierCurveTo(R - 7, 2, R - 1, 8, R - 1, 26); g.closePath();
      done(cloth, edge, lw);
      g.fillStyle = line(m, 0.4);
      for (let i = 0; i < 10; i++) burin(g, L + 2.5 + i * 1.2, 24 - i * 0.3, L + 5 + i * 1.9, 7 + abs(i - 5) * 0.5, -0.6, 0.85);
      g.beginPath(); g.moveTo(L + 0.6, 20); g.quadraticCurveTo(50, 25.5, R - 0.6, 20); g.lineTo(R - 0.5, 26);
      g.quadraticCurveTo(50, 31.5, L + 0.5, 26); g.closePath();
      done(hsl(m.hue, 62, 34), edge, lw * 0.8);
      g.beginPath(); g.moveTo(L - 15, 27); g.quadraticCurveTo(L - 6, 24, L + 1, 25.5); g.quadraticCurveTo(50, 31, R - 1, 25.5);
      g.quadraticCurveTo(R + 6, 24, R + 15, 27); g.quadraticCurveTo(R + 4, 34.5, 50, 35.5);
      g.quadraticCurveTo(L - 4, 34.5, L - 15, 27); g.closePath();
      done(hsl(m.hue, 26, 9), edge, lw);
      g.save(); g.clip(); g.fillStyle = line(m, 0.4);
      for (let i = 0; i < 20; i++) burin(g, L - 12 + i * 3.6, 36, L - 10 + i * 3.4, 30.5, 0, 0.8);
      g.restore(); g.restore();
    }
  }

  /** The Quiet Intelligence: it speaks by what it leaves out. A field of level
   *  lines that remembers a face, and withholds the eyes. @param {G} g @param {number} t @param {number} S */
  function silence(g, t, S) {
    const n = S < 90 ? 24 : 46,
      px = 100 / S,
      s = t / 1000;
    const bump = (
      /** @type {number} */ x,
      /** @type {number} */ y,
      /** @type {number} */ cx,
      /** @type {number} */ cy,
      /** @type {number} */ rx,
      /** @type {number} */ ry,
    ) => exp(-pow((x - cx) / rx, 2) - pow((y - cy) / ry, 2));
    g.lineWidth = max(0.75, px * 1.1);
    for (let j = 0; j < n; j++) {
      const y = 12 + (j / (n - 1)) * 84,
        miss = noise(j * 0.7, s * 0.35, 4) > 0.52;
      if (miss) continue; // timing is most of what it says
      /** @type {Array<[number, number]>} */
      const pts = [];
      for (let i = 0; i <= 90; i++) {
        const x = (i / 90) * 100,
          d = hypot((x - 50) / 23, (y - 47) / 33),
          hd = d < 1 ? sqrt(1 - d * d) : 0,
          neck =
            y > 74
              ? exp(-pow((x - 50) / 11, 4)) * smooth(74, 80, y) * 0.32 + smooth(84, 96, y) * exp(-pow((x - 50) / 36, 4)) * 0.3
              : 0;
        const h =
          hd * 7.5 + neck * 9 + bump(x, y, 50, 52, 3.4, 9) * 5.2 + bump(x, y, 50, 57, 5, 3) * 2.4 -
          (bump(x, y, 40.5, 45, 5, 3.6) + bump(x, y, 59.5, 45, 5, 3.6)) * 5.4 +
          (bump(x, y, 41, 39, 7, 2.4) + bump(x, y, 59, 39, 7, 2.4)) * 1.6 + bump(x, y, 50, 66, 6.5, 1.8) * 1.8 -
          bump(x, y, 50, 68.6, 6, 1.3) * 1.6 + bump(x, y, 50, 75, 6, 4) * 1.4;
        pts.push([x, y - h * (0.93 + 0.07 * sin(s * 0.9)) - noise(x * 0.13, j * 0.9, s * 0.5) * 0.55]);
      }
      g.beginPath(); g.moveTo(0, y + 3);
      for (const [x, v] of pts) g.lineTo(x, v);
      g.lineTo(100, y + 3); g.closePath(); g.fillStyle = 'rgba(2,4,6,0.92)'; g.fill();
      const wave = 0.5 + 0.5 * sin(s * 1.1 - j * 0.32),
        gr = g.createLinearGradient(0, 0, 100, 0),
        c = css(mixRgb([214, 232, 238], hslRgb(186, 0.7, 0.68), 0.25 + wave * 0.5), 0.72 + wave * 0.28),
        z = 'rgba(120,200,214,0)';
      gr.addColorStop(0, z);
      gr.addColorStop(0.2, 'rgba(140,190,204,0.3)');
      gr.addColorStop(0.33, c);
      gr.addColorStop(0.67, c);
      gr.addColorStop(0.8, 'rgba(140,190,204,0.3)');
      gr.addColorStop(1, z);
      g.strokeStyle = gr; g.beginPath();
      let on = false;
      for (const [x, v] of pts) {
        const hush = bump(x, y, 40.5, 45.5, 5.2, 3.2) + bump(x, y, 59.5, 45.5, 5.2, 3.2) > 0.42;
        if (hush) {
          on = false;
          continue;
        }
        if (on) g.lineTo(x, v);
        else g.moveTo(x, v);
        on = true;
      }
      g.stroke();
    }
    const b = pow(0.5 + 0.5 * sin(s * 0.7), 6);
    for (const x of [40.5, 59.5]) glow(g, [150, 236, 246], x, 43.5, 7, 0.25 + b * 0.75, 3);
  }

  /** The Farspun, who say "we": three of them, in masks they wove themselves. @param {G} g @param {number} t @param {number} S */
  function kindred(g, t, S) {
    const px = 100 / S,
      lw = max(0.95, px),
      hues = [165, 95, 150];
    const one = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ k, /** @type {number} */ i) => {
      const hue = hues[i],
        a = i === 2 ? 1 : 0.62,
        br = sin(t / 1800 + i * 2) * 0.5;
      g.save(); g.translate(x, y + br); g.scale(k, k); g.lineWidth = lw / k;
      g.strokeStyle = css(mixRgb([232, 236, 242], hslRgb(hue, 0.6, 0.7), 0.3), a); g.fillStyle = hsl(hue, 26, 7); g.beginPath();
      g.moveTo(-44, 52); g.bezierCurveTo(-40, 36, -20, 34, -12, 28); g.lineTo(12, 28); g.bezierCurveTo(20, 34, 40, 36, 44, 52);
      g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(-30, 47); g.bezierCurveTo(-31, 20, -34, -44, 0, -44);
      g.bezierCurveTo(34, -44, 31, 20, 30, 47); g.quadraticCurveTo(14, 40, 0, 41); g.quadraticCurveTo(-14, 40, -30, 47);
      g.closePath(); g.fillStyle = hsl(hue, 30, 8.5); g.fill();
      g.stroke(); // headcloth
      g.save(); g.clip(); g.fillStyle = css([214, 226, 220], a * 0.42);
      for (const s of [-1, 1])
        for (let j = 0; j < 14; j++) burin(g, s * 31, -30 + j * 5.6, s * (21 + (j % 3) * 1.4), -34 + j * 5.6, 1.4, 1.1);
      g.lineWidth = (lw / k) * 1.5; g.strokeStyle = hsl(40, 66, 60, a); g.setLineDash([2.4, 2]); g.beginPath();
      g.moveTo(-26.5, 48); g.bezierCurveTo(-27, 18, -30, -39, 0, -39.5); g.bezierCurveTo(30, -39, 27, 18, 26.5, 48); g.stroke();
      g.setLineDash([]); g.restore(); g.lineWidth = lw / k;
      g.strokeStyle = css(mixRgb([232, 236, 242], hslRgb(hue, 0.6, 0.7), 0.3), a);
      const mask = () => {
        g.beginPath(); g.moveTo(0, -31); g.bezierCurveTo(19, -31, 22, -13, 20.5, 2); g.bezierCurveTo(19, 18, 9, 30, 0, 33);
        g.bezierCurveTo(-9, 30, -19, 18, -20.5, 2); g.bezierCurveTo(-22, -13, -19, -31, 0, -31); g.closePath();
      };
      mask();
      g.fillStyle = hsl(hue, 30, 9); g.fill(); g.save(); g.clip();
      const c = S < 90 ? 6.6 : 4.4,
        N = ceil(22 / c),
        M = ceil(34 / c); // plain weave, worked on the bias near the brow
      for (let r2 = -M; r2 <= M; r2++)
        for (let q = -N; q <= N; q++) {
          const gx = q * c,
            gy = r2 * c + gx * gx * 0.012 - 1,
            over = (r2 + q) & 1,
            shade = clamp(1 - abs(gx) / 27 - (gx < 0 ? 0.2 : 0), 0.22, 1),
            band = r2 % 3 === 0,
            hu = band ? 40 : hue + q * 2;
          g.fillStyle = hsl(over ? hu : hue + 20, over && band ? 62 : 34, (over ? 52 : 33) * shade * (i === 2 ? 1 : 0.6));
          if (over) g.fillRect(gx - c * 0.5, gy - c * 0.36, c, c * 0.72);
          else g.fillRect(gx - c * 0.36, gy - c * 0.5, c * 0.72, c);
        }
      g.restore();
      mask();
      g.lineWidth = (lw / k) * 1.1; g.strokeStyle = css(mixRgb([232, 236, 242], hslRgb(hue, 0.6, 0.7), 0.25), a); g.stroke();
      const shut = smooth(0, 60, (t + i * 1300) % 4700) * smooth(190, 110, (t + i * 1300) % 4700); // they do not blink together
      for (const s of [-1, 1]) {
        g.save(); g.translate(s * 8.8, -3); g.beginPath(); g.ellipse(0, 0, 6.6, 3.9, s * -0.12, 0, TAU); g.fillStyle = '#05080a';
        g.fill(); g.lineWidth = lw / k; g.stroke(); g.scale(1, 1 - shut * 0.9); g.fillStyle = hsl(hue, 70, 74, a); g.beginPath();
        g.arc(sin(t / 2600 + i) * 1.1, 0, 2.5, 0, TAU); g.fill(); g.fillStyle = '#05080a'; g.beginPath();
        g.arc(sin(t / 2600 + i) * 1.1, 0, 1.1, 0, TAU); g.fill(); g.restore();
      }
      g.fillStyle = hsl(40, 75, 66, a);
      for (let j = -2; j <= 2; j++) {
        g.beginPath(); g.arc(j * 4.6, -24.5 + j * j * 0.6, 1.1, 0, TAU); g.fill();
      }
      g.restore();
    };
    one(25, 45, 0.7, 0);
    one(75.5, 43, 0.72, 1);
    one(50, 54, 0.94, 2);
  }

  // ===================================================================== sites

  // Fifteen small plates. The board is 220 x 100; ink on night, one warm thing each.
  /** @param {number} hue @param {number} [a] */
  const etch = (hue, a = 0.9) => css(mixRgb([226, 232, 240], hslRgb(hue, 0.6, 0.74), 0.22), a);
  /** @param {G} g @param {string} d @param {string} fill @param {string} edge @param {number} [w] */
  function cut(g, d, fill, edge, w = 0.8) {
    const p = path(d);
    g.fillStyle = fill; g.fill(p);
    if (w) {
      g.lineWidth = w; g.strokeStyle = edge; g.stroke(p);
    }
  }
  /** A vertical sliver. @param {G} g @param {number} x @param {number} y0 @param {number} y1 @param {number} w */
  function plumb(g, x, y0, y1, w) {
    g.beginPath(); g.moveTo(x - w / 2, y0); g.lineTo(x + w / 2, y0); g.lineTo(x, y1); g.closePath(); g.fill();
  }
  /** Engraved shading inside a shape: slivers from the lit side. @param {G} g @param {string} d @param {number} x0 @param {number} x1 @param {number} y0 @param {number} y1 @param {number} step @param {string} c @param {boolean} [across] */
  function hatch(g, d, x0, x1, y0, y1, step, c, across) {
    g.save(); g.clip(path(d)); g.fillStyle = c;
    let i = 0;
    if (across)
      for (let y = y0; y < y1; y += step)
        burin(g, x0, y, lerp(x0, x1, 0.5 + 0.5 * h01(i++, 77)), y + step * 0.25, 0, step * 0.42);
    else for (let x = x0; x < x1; x += step) plumb(g, x, y0, lerp(y0, y1, 0.5 + 0.5 * h01(i++, 71)), step * 0.42);
    g.restore();
  }
  /** Ground: a noisy skyline, a lit edge, slivers of slope.
   *  @param {G} g @param {number} hue @param {number} y @param {number} amp @param {number} f @param {number} s @param {number} near 0 far .. 1 near @param {(x: number) => number} [shape] */
  function land(g, hue, y, amp, f, s, near, shape) {
    const at = (/** @type {number} */ x) => y - amp * (fbm(x * f + s * 13.7, s * 3.1, 2.5, 4) + 0.1) + (shape ? shape(x) : 0);
    g.beginPath(); g.moveTo(-2, 104);
    for (let x = -2; x <= 222; x += 1.5) g.lineTo(x, at(x));
    g.lineTo(222, 104); g.closePath();
    const gr = g.createLinearGradient(0, y - amp, 0, 104);
    gr.addColorStop(0, hsl(hue, 24, lerp(13, 7, near)));
    gr.addColorStop(1, hsl(hue, 30, 2.5));
    g.fillStyle = gr; g.fill(); g.beginPath();
    for (let x = -2; x <= 222; x += 1.5) g.lineTo(x, at(x));
    g.lineWidth = lerp(0.45, 0.8, near); g.strokeStyle = etch(hue, lerp(0.35, 0.85, near)); g.stroke();
    g.fillStyle = etch(hue, lerp(0.13, 0.3, near));
    for (let x = -1; x < 222; x += lerp(2.4, 1.9, near)) {
      const y0 = at(x) + 0.6,
        n = h01(floor(x * 7), floor(s * 91));
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x + 0.6, y0); g.lineTo(x + (0.5 - n) * 5 + 2, y0 + 2 + n * lerp(5, 13, near));
      g.closePath(); g.fill();
    }
    return at;
  }
  /** @param {G} g @param {number} hue @param {number} x @param {number} y @param {number} r @param {number} s which side is lit */
  function moon(g, hue, x, y, r, s) {
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = hsl(hue, 26, 13); g.fill(); g.lineWidth = 0.6;
    g.strokeStyle = etch(hue, 0.7); g.stroke(); g.save(); g.clip(); g.fillStyle = etch(hue, 0.5);
    for (let j = -r; j < r; j += 1.35) {
      const w = sqrt(max(0, r * r - j * j));
      burin(g, x - s * w, y + j, x - s * w + s * w * (0.7 + 0.8 * h01(floor(j * 9), 5)), y + j, 0.3, 0.75);
    }
    g.restore();
  }
  /** Somebody small, for scale. @param {G} g @param {number} x @param {number} y foot @param {number} h @param {boolean} [lamp] */
  function someone(g, x, y, h, lamp) {
    g.fillStyle = '#05060a'; g.strokeStyle = ink(0.9); g.lineWidth = 0.5; g.beginPath(); g.moveTo(x - h * 0.2, y);
    g.lineTo(x - h * 0.15, y - h * 0.68); g.quadraticCurveTo(x, y - h * 0.84, x + h * 0.15, y - h * 0.68);
    g.lineTo(x + h * 0.22, y); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.arc(x, y - h * 0.88, h * 0.13, 0, TAU);
    g.fill(); g.stroke();
    if (lamp) {
      glow(g, [255, 206, 130], x + h * 0.36, y - h * 0.45, h * 1.5, 0.75, 3);
      g.fillStyle = '#fff0c8'; g.fillRect(x + h * 0.3, y - h * 0.52, h * 0.12, h * 0.15);
    }
  }

  /** @type {RGB} */ const BLUSH = [255, 176, 214];
  /** @type {RGB} */ const BUTTER = [255, 226, 150];
  /** @type {Record<SiteId, { hue: number, draw: (g: G, hue: number, s: number, t: number) => void }>} */
  const SITE = {
    ruin: {
      hue: 34,
      draw(g, H, s) {
        moon(g, H, 166, 30, 17, 1);
        land(g, H, 66, 14, 0.02, s, 0);
        const at = land(g, H, 76, 6, 0.03, s + 1, 0.6),
          e = etch(H),
          f = hsl(H, 22, 9);
        for (let i = 0; i < 7; i++) {
          // a colonnade that lost the argument
          const x = 34 + i * 17,
            h = [40, 44, 26, 46, 45, 15, 31][i],
            b = at(x) + 2,
            d = `M${x - 3.4} ${b}L${x - 2.8} ${b - h}L${x + 2.8} ${b - h + (i % 3) * 2}L${x + 3.4} ${b}Z`;
          cut(g, d, f, e, 0.7);
          g.save(); g.clip(path(d)); g.fillStyle = etch(H, 0.55);
          for (let k = 0; k < 4; k++) plumb(g, x - 2.4 + k * 0.9, b - h, b - h * 0.1, 0.6);
          g.restore();
          cut(g, `M${x - 4.8} ${b + 1}L${x - 4.8} ${b - 2}L${x + 4.8} ${b - 2}L${x + 4.8} ${b + 1}Z`, f, e, 0.6);
          if (h > 35)
            cut(g, `M${x - 4.4} ${b - h}L${x - 3.6} ${b - h - 3}L${x + 3.6} ${b - h - 3}L${x + 4.4} ${b - h}Z`, f, e, 0.6);
        }
        const beam = (/** @type {number} */ i, /** @type {number} */ j, /** @type {number} */ hi, /** @type {number} */ hj) => {
          const xa = 34 + i * 17 - 5,
            xb = 34 + j * 17 + 5,
            ya = at(xa + 5) + 2 - hi - 3,
            yb = at(xb - 5) + 2 - hj - 3,
            d = `M${xa} ${ya}L${xa + 1} ${ya - 5}L${xb - 3} ${yb - 5}L${xb} ${yb}Z`;
          cut(g, d, f, e);
          hatch(g, d, xa, xb, min(ya, yb) - 6, max(ya, yb), 1.6, etch(H, 0.5));
        };
        beam(0, 1, 40, 44);
        beam(3, 4, 46, 45);
        land(g, H, 88, 5, 0.05, s + 2, 1);
        cut(g, 'M150 92L156 82L166 80L172 90Z', f, e);
        hatch(g, 'M150 92L156 82L166 80L172 90Z', 150, 172, 80, 92, 1.3, etch(H, 0.5));
        someone(g, 122, 88, 8, true);
      },
    },
    wreck: {
      hue: 18,
      draw(g, H, s, t) {
        land(g, H, 62, 18, 0.018, s, 0);
        land(g, H, 74, 6, 0.03, s + 1, 0.5);
        const e = etch(H),
          hull = 'M46 84C52 60 78 40 118 33L150 24L156 31L150 44C144 58 132 72 110 84Z';
        for (let i = 0; i < 16; i++) {
          const q = (i / 16 + t / 14000) % 1;
          glow(g, [150, 138, 134], 120 + q * 44 + sin(q * 9 + i) * 4, 38 - q * 42, 6 + q * 22, 0.42 * (1 - q), 1.8);
        }
        cut(g, hull, hsl(H, 22, 9), e, 0.9);
        hatch(g, hull, 46, 152, 26, 80, 2, etch(H, 0.42));
        g.strokeStyle = e; g.lineWidth = 0.7; g.beginPath();
        for (let i = 0; i < 6; i++) {
          const x = 74 + i * 10,
            y = 52 - i * 3.4;
          g.moveTo(x, y); g.quadraticCurveTo(x + 9, y + 11, x + 6, y + 27 - i * 1.6);
        }
        g.stroke(); // ribs
        cut(g, 'M84 50L104 43L108 58L100 66L88 64Z', '#040306', e, 0.7);
        glow(g, [255, 120, 50], 96, 56, 16, 0.5 + 0.2 * sin(t / 210) + 0.1 * sin(t / 83), 3);
        cut(g, 'M136 28L160 6L166 9L152 33Z', hsl(H, 24, 11), e);
        cut(g, 'M58 76L30 62L27 67L50 84Z', hsl(H, 24, 11), e);
        land(g, H, 86, 5, 0.05, s + 2, 1);
        cut(g, 'M176 90L184 78L192 88Z', hsl(H, 22, 10), e);
        cut(g, 'M24 92L28 82L38 86L36 93Z', hsl(H, 22, 10), e);
        someone(g, 164, 88, 7);
      },
    },
    vault: {
      hue: 44,
      draw(g, H, s, t) {
        const e = etch(H),
          cliff = 'M0 100L0 30L22 20L40 24L58 8L92 4L128 6L160 14L178 10L200 26L220 24L220 100Z';
        cut(g, cliff, hsl(H, 18, 6.5), e);
        hatch(g, cliff, 0, 220, 6, 78, 2.7, etch(H, 0.22));
        g.save(); g.translate(110, 50);
        glow(g, [255, 214, 130], 12, 6, 54, 0.4, 2.6);
        g.fillStyle = '#020204'; g.beginPath(); g.arc(0, 0, 31, 0, TAU); g.fill(); g.lineWidth = 1.1; g.strokeStyle = e;
        g.stroke();
        const gr = g.createRadialGradient(16, 4, 1, 10, 4, 26);
        gr.addColorStop(0, '#fff3cc');
        gr.addColorStop(0.4, '#e0a548');
        gr.addColorStop(1, 'rgba(90,50,14,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 28, 0, TAU); g.fill(); g.translate(-14, 0); g.scale(0.86, 1); g.beginPath();
        g.arc(0, 0, 28, 0, TAU); g.fillStyle = hsl(H, 20, 11); g.fill();
        g.stroke(); // the door, ajar
        for (const q of [23, 17, 7]) {
          g.lineWidth = 0.6; g.beginPath(); g.arc(0, 0, q, 0, TAU); g.stroke();
        }
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU + sin(t / 5200) * 0.12;
          g.beginPath(); g.moveTo(cos(a) * 7, sin(a) * 7); g.lineTo(cos(a) * 17, sin(a) * 17); g.stroke(); g.beginPath();
          g.arc(cos(a) * 25.5, sin(a) * 25.5, 1.1, 0, TAU); g.stroke();
        }
        g.fillStyle = etch(H, 0.4);
        for (let j = -26; j < 26; j += 1.7) {
          const w = sqrt(784 - j * j);
          burin(g, -w, j, -w + 14 + 5 * h01(floor(j + 50), 3), j, 0, 0.8);
        }
        g.restore(); g.fillStyle = 'rgba(255,206,120,0.13)'; g.beginPath(); g.moveTo(122, 77); g.lineTo(135, 64);
        g.lineTo(200, 100); g.lineTo(116, 100); g.closePath(); g.fill();
        land(g, H, 89, 3, 0.05, s + 2, 1);
        someone(g, 156, 90, 10);
      },
    },
    cavern: {
      hue: 188,
      draw(g, H, s, t) {
        const e = etch(H),
          k0 = floor(s * 77);
        let top = 'M0 0',
          bot = 'M0 100';
        glow(g, hslRgb(H, 0.7, 0.55), 118, 74, 86, 0.42 + 0.05 * sin(t / 1300), 2.4);
        for (let i = 0; i <= 30; i++) {
          const x = i * 7.4,
            k = h01(i, k0);
          top += `L${x} ${(4 + 9 * h01(i, 2)).toFixed(1)}L${x + 3.7} ${(14 + k * k * 44).toFixed(1)}`;
        }
        top += 'L224 0Z';
        for (let i = 0; i <= 20; i++) {
          const x = i * 11.2,
            k = h01(i, k0 + 9),
            mid = smooth(10, 60, abs(x - 118));
          bot += `L${x} ${(88 - 4 * h01(i, 4)).toFixed(1)}L${x + 5} ${(84 - k * 32 * mid).toFixed(1)}`;
        }
        bot += 'L224 100Z';
        cut(g, top, hsl(H, 26, 6), e, 0.7);
        hatch(g, top, 0, 220, 0, 46, 2.1, etch(H, 0.32));
        g.fillStyle = hsl(H, 60, 26); g.beginPath(); g.ellipse(118, 86, 54, 9, 0, 0, TAU); g.fill(); g.lineWidth = 0.5;
        g.strokeStyle = hsl(H, 80, 80, 0.8);
        for (let i = 0; i < 5; i++) {
          const q = (i / 5 + t / 9000) % 1;
          g.globalAlpha = 1 - q; g.beginPath(); g.ellipse(112, 85, q * 50, q * 8, 0, 0, TAU); g.stroke();
        }
        g.globalAlpha = 1;
        for (let i = 0; i < 9; i++) {
          const x = 70 + i * 12 + 5 * h01(i, 3),
            h = 7 + 15 * h01(i, 6),
            l = (h01(i, 8) - 0.5) * 7;
          cut(
            g,
            `M${x} 82L${x + l} ${82 - h}L${x + 3.4 + l} ${84 - h}L${x + 5} 83Z`,
            hsl(H + 26, 62, 36, 0.9),
            hsl(H + 20, 90, 86),
            0.6,
          );
          glow(g, hslRgb(H + 20, 0.8, 0.7), x + l + 1, 82 - h, 9, 0.4 + 0.25 * sin(t / 900 + i * 2), 3);
        }
        cut(g, bot, hsl(H, 26, 5), e, 0.7);
        hatch(g, bot, 0, 220, 52, 100, 2.1, etch(H, 0.3));
        someone(g, 46, 87, 9, true);
      },
    },
    monolith: {
      hue: 262,
      draw(g, H, s, t) {
        const e = etch(H);
        glow(g, hslRgb(H, 0.6, 0.6), 110, 40, 74, 0.55, 2.6);
        g.beginPath(); g.arc(110, 40, 26, 0, TAU); g.fillStyle = '#020205'; g.fill(); g.lineWidth = 1;
        g.strokeStyle = hsl(H, 80, 88); g.stroke(); g.lineWidth = 0.4; g.strokeStyle = etch(H, 0.5); g.beginPath();
        for (let i = 0; i < 48; i++) {
          const a = (i / 48) * TAU,
            l = 3 + 9 * h01(i, 4);
          g.moveTo(110 + cos(a) * 28, 40 + sin(a) * 28); g.lineTo(110 + cos(a) * (28 + l), 40 + sin(a) * (28 + l));
        }
        g.stroke();
        land(g, H, 74, 7, 0.02, s, 0.2);
        cut(g, 'M99 88L99 14L116 11L116 88Z', '#030305', e, 0.9);
        cut(g, 'M116 88L116 11L122 15L122 87Z', hsl(H, 22, 12), e, 0.7);
        hatch(g, 'M116 88L116 11L122 15L122 87Z', 116, 122, 12, 86, 1.6, etch(H, 0.6), true);
        const b = 0.5 + 0.5 * sin(t / 1500);
        glow(g, hslRgb(H, 0.9, 0.8), 107.5, 46, 16, 0.25 + b * 0.4, 3);
        g.fillStyle = hsl(H, 90, 90, 0.45 + b * 0.55); g.fillRect(107.2, 24, 0.7, 46);
        const at = land(g, H, 87, 4, 0.04, s + 2, 1);
        someone(g, 78, at(78) + 1, 7);
        someone(g, 71, at(71) + 1, 5.6);
      },
    },
    spring: {
      hue: 176,
      draw(g, H, s, t) {
        const e = etch(H);
        moon(g, H + 30, 44, 24, 10, -1);
        land(g, H, 48, 22, 0.02, s, 0);
        for (let i = 0; i < 5; i++) {
          // terraces, each spilling into the next
          const y = 50 + i * 10,
            w = 26 + i * 17,
            x = 112 + (i & 1 ? 9 : -7),
            d = `M${x - w} ${y}C${x - w * 1.12} ${y + 13} ${x + w * 1.12} ${y + 13} ${x + w} ${y}L${x + w * 1.04} ${y + 15}L${x - w * 1.04} ${y + 15}Z`;
          cut(g, d, hsl(H + 170, 12, 8 + i), e, 0.6);
          g.save(); g.clip(path(d)); g.fillStyle = etch(H, 0.36);
          for (let k = -w; k < w; k += 2.3)
            plumb(g, x + k, y + 5 - ((k * k) / w / w) * 4, y + 11 + 4 * h01(floor(k + 99), i), 0.9);
          g.restore();
          const gr = g.createLinearGradient(x - w, 0, x + w, 0);
          gr.addColorStop(0, hsl(H, 60, 24));
          gr.addColorStop(0.5, hsl(H, 72, 52));
          gr.addColorStop(1, hsl(H + 14, 60, 26));
          g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, w, 4.2 + i * 0.5, 0, 0, TAU); g.fill(); g.lineWidth = 0.7;
          g.strokeStyle = hsl(H, 70, 86, 0.9); g.stroke(); g.lineWidth = 0.4;
          for (let k = 0; k < 2; k++) {
            const q = (k / 2 + t / 6000 + i * 0.3) % 1;
            g.globalAlpha = 1 - q; g.beginPath(); g.ellipse(x - w * 0.2, y, w * 0.6 * q, 3 * q, 0, 0, TAU); g.stroke();
          }
          g.globalAlpha = 1;
        }
        for (let i = 0; i < 18; i++) {
          const q = (i * 0.618 + t / 11000) % 1;
          glow(g, [206, 236, 240], 74 + ((i * 37) % 80) + sin(q * 6 + i) * 6, 66 - q * 58, 8 + q * 20, 0.3 * sin(q * PI), 1.8);
        }
        cut(g, 'M0 100L0 78L16 72L30 80L42 100Z', hsl(H, 20, 7), e);
        hatch(g, 'M0 100L0 78L16 72L30 80L42 100Z', 0, 42, 74, 100, 1.8, etch(H, 0.4));
        someone(g, 19, 74, 8);
      },
    },
    probe: {
      hue: 42,
      draw(g, H, s, t) {
        const e = etch(H);
        land(g, H, 64, 12, 0.016, s, 0);
        land(g, H, 78, 6, 0.03, s + 1, 0.5);
        g.save(); g.translate(104, 66); g.rotate(-0.22); g.lineWidth = 0.8; g.strokeStyle = e; g.beginPath(); g.moveTo(-4, 14);
        g.lineTo(-30, 34); g.moveTo(10, 14); g.lineTo(26, 36); g.moveTo(14, -4); g.lineTo(76, -16); g.moveTo(14, 4);
        g.lineTo(76, -16);
        for (let i = 1; i < 7; i++) {
          g.moveTo(14 + i * 9, -4 - i * 1.75); g.lineTo(14 + i * 9 - 4, 4 - i * 2.9);
        }
        g.stroke();
        const box = 'M-14 -8L12 -10L16 12L-10 16Z',
          dish = 'M-34 -24C-26 -6 -4 -2 14 -12C10 -34 -12 -46 -32 -40C-36 -36 -37 -30 -34 -24Z';
        cut(g, box, hsl(H, 26, 11), e, 0.9);
        hatch(g, box, -14, 16, -10, 14, 1.8, etch(H, 0.5));
        g.fillStyle = hsl(H, 80, 58); g.beginPath(); g.arc(1, 2, 5.6, 0, TAU); g.fill(); g.lineWidth = 0.35;
        g.strokeStyle = '#4a3008';
        for (let i = 1; i < 6; i++) {
          g.beginPath(); g.arc(1, 2, i * 0.95, 0, TAU); g.stroke();
        } // the record
        cut(g, dish, hsl(H, 18, 13), e, 1);
        hatch(g, dish, -36, 14, -44, -10, 1.9, etch(H, 0.5));
        g.strokeStyle = e; g.lineWidth = 0.7; g.beginPath(); g.moveTo(-34, -24); g.lineTo(-26, -48); g.lineTo(14, -12);
        g.moveTo(-32, -40); g.lineTo(-26, -48); g.stroke();
        const b = pow(0.5 + 0.5 * sin(t / 700), 8);
        glow(g, [255, 90, 80], -26, -48, 14, 0.25 + b * 0.75, 3);
        glow(g, [255, 214, 120], 1, 2, 16, 0.4, 3);
        g.restore();
        land(g, H, 87, 5, 0.045, s + 2, 1, x => -5 * exp(-pow((x - 104) / 34, 2)));
        someone(g, 168, 89, 8);
      },
    },
    garden: {
      hue: 128,
      draw(g, H, s, t) {
        const e = etch(H);
        moon(g, H + 40, 176, 24, 13, 1);
        land(g, H, 60, 12, 0.02, s, 0);
        for (let i = 0; i < 4; i++) {
          const x = 34 + i * 40,
            d = `M${x} 88L${x} 48C${x} 28 ${x + 30} 28 ${x + 30} 48L${x + 30} 88L${x + 25} 88L${x + 25} 50C${x + 25} 35 ${x + 5} 35 ${x + 5} 50L${x + 5} 88Z`;
          cut(g, d, hsl(H, 14, 9), e, 0.7);
          hatch(g, d, x, x + 30, 32, 88, 1.7, etch(H, 0.34), true);
        }
        land(g, H, 84, 5, 0.04, s + 1, 0.8);
        g.lineCap = 'round';
        for (let i = 0; i < 40; i++) {
          const x = 6 + i * 5.4,
            h = 9 + h01(i, 3) * 26,
            sw = sin(t / 1500 + i) * 1.6,
            y = 92 - 3 * h01(i, 7),
            tip = x + (h01(i, 5) - 0.5) * 12 + sw;
          g.strokeStyle = hsl(H + 30 * h01(i, 2) - 10, 38, 42, 0.95); g.lineWidth = 0.8; g.beginPath(); g.moveTo(x, y);
          g.quadraticCurveTo(x, y - h * 0.6, tip, y - h); g.stroke();
          for (let k = 1; k < 4; k++) {
            const u = k / 4,
              lx = lerp(x, tip, u * u),
              ly = y - h * u;
            g.fillStyle = hsl(H + 24 * h01(i, k), 36, 26 + k * 4); g.beginPath();
            g.ellipse(lx + (k & 1 ? 2.2 : -2.2), ly - 0.8, 2.6, 1, k & 1 ? -0.5 : 0.5, 0, TAU); g.fill();
          }
          if (h01(i, 9) < 0.5) {
            const c = i % 3 ? BLUSH : BUTTER;
            glow(g, c, tip, y - h, 8, 0.55 + 0.2 * sin(t / 800 + i), 3);
            g.fillStyle = css(c, 1);
            for (let k = 0; k < 5; k++) {
              const a = (k / 5) * TAU;
              g.beginPath(); g.arc(tip + cos(a) * 1.2, y - h + sin(a) * 1.2, 0.95, 0, TAU); g.fill();
            }
          }
        }
        someone(g, 111, 91, 9);
      },
    },
    beacon: {
      hue: 46,
      draw(g, H, s, t) {
        const e = etch(H),
          a = t / 2600 + s,
          L = cos(a),
          front = sin(a) > 0;
        for (const q of [1, -1]) {
          const k = L * q,
            w = 10 + 14 * abs(sin(a)),
            gr = g.createLinearGradient(146, 0, 146 + (k || 0.01) * 150, 0);
          gr.addColorStop(0, 'rgba(255,232,168,0.62)');
          gr.addColorStop(1, 'rgba(255,232,168,0)');
          g.fillStyle = gr; g.beginPath(); g.moveTo(146, 20); g.lineTo(146 + k * 150, 20 - w); g.lineTo(146 + k * 150, 20 + w);
          g.closePath(); g.fill();
        }
        const sea = (/** @type {number} */ y, /** @type {number} */ o) => {
          g.beginPath(); g.moveTo(0, 104);
          for (let x = 0; x <= 222; x += 2) g.lineTo(x, y + sin(x * 0.12 + t / 1400 + o) * 1.4 + sin(x * 0.05 - t / 2100) * 1.6);
          g.lineTo(222, 104); g.closePath(); g.fillStyle = hsl(215, 34, 7); g.fill(); g.lineWidth = 0.6;
          g.strokeStyle = etch(205, 0.6); g.stroke();
        };
        sea(76, 0);
        const crag = 'M104 104L112 84L122 78L128 66L140 62L156 62L166 70L176 76L184 90L192 104Z',
          tower = 'M138 64L141 27L151 27L154 64Z';
        cut(g, crag, hsl(H, 16, 7), e, 0.8);
        hatch(g, crag, 104, 192, 62, 102, 1.9, etch(H, 0.4));
        cut(g, tower, hsl(H, 16, 12), e, 0.8);
        g.fillStyle = hsl(12, 52, 32); g.fillRect(139.9, 41, 12.2, 6); g.fillRect(139, 54, 13.8, 5);
        hatch(g, tower, 138, 150, 28, 64, 1.5, etch(H, 0.5), true);
        cut(g, 'M139 27L153 27L153 24.5L139 24.5Z', hsl(H, 16, 16), e, 0.6);
        cut(g, 'M141.5 24.5L141.5 16L150.5 16L150.5 24.5Z', '#ffe9b0', e, 0.6);
        cut(g, 'M140 16L146 9L152 16Z', hsl(H, 20, 14), e, 0.7);
        glow(g, [255, 236, 180], 146, 20, front ? 40 : 26, front ? 0.9 : 0.6, 3.2);
        g.fillStyle = 'rgba(255,220,150,0.9)'; g.fillRect(145, 50, 1.8, 2.6);
        sea(86, 2);
        g.save(); g.translate(52 + sin(t / 3000) * 2, 87 + sin(t / 1400)); g.rotate(sin(t / 1100) * 0.06);
        cut(g, 'M-9 0L10 0L7 4L-6 4Z', hsl(H, 20, 14), e, 0.7);
        cut(g, 'M0 -1L0 -14L8 -2Z', hsl(H, 20, 22), e, 0.6);
        g.restore();
        sea(94, 4);
      },
    },
    bones: {
      hue: 30,
      draw(g, H, s) {
        moon(g, H, 40, 26, 12, 1);
        land(g, H, 60, 14, 0.014, s, 0);
        const at = land(g, H, 76, 7, 0.02, s + 1, 0.4);
        g.lineCap = 'round';
        const rib = (/** @type {number} */ i, /** @type {number} */ d) => {
          const x = 74 + i * 11.5,
            h = 50 - abs(i - 3) * 5.4,
            b = at(x) + 5;
          g.beginPath(); g.moveTo(x + d * 3, b);
          g.bezierCurveTo(x - 15 + d * 6, b - h * 0.5, x - 3, b - h * 1.05, x + 14, b - h * 0.92); g.lineWidth = d ? 1.6 : 3;
          g.strokeStyle = d ? '#6d675c' : '#17140f'; g.stroke();
          if (!d) {
            g.lineWidth = 2.1; g.strokeStyle = '#c9c2b4'; g.stroke(); g.lineWidth = 0.5; g.strokeStyle = '#f2ecdf'; g.stroke();
          }
        };
        for (let i = 0; i < 9; i++) rib(i, 1);
        g.beginPath();
        for (let i = 0; i <= 9; i++) {
          const x = 72 + i * 12,
            h = 50 - abs(i - 3.4) * 5.2,
            y = at(x) + 5 - h * 0.93;
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        }
        g.lineWidth = 4.4; g.strokeStyle = '#17140f'; g.stroke(); g.lineWidth = 3.2; g.strokeStyle = '#a49d8f';
        g.setLineDash([2.4, 4]); g.stroke(); g.setLineDash([]);
        for (let i = 0; i < 9; i++) rib(i, 0);
        const sk = 'M28 86C22 74 26 60 40 56C52 52 66 56 70 64C74 72 72 80 66 84L58 83L54 88L46 86L40 90L34 86Z';
        cut(g, sk, '#8f887a', '#f2ecdf', 0.8);
        hatch(g, sk, 26, 72, 56, 88, 1.6, 'rgba(30,24,16,0.6)');
        g.fillStyle = '#0b0906'; g.beginPath(); g.ellipse(50, 69, 6.6, 5.6, -0.2, 0, TAU); g.fill(); g.beginPath();
        g.ellipse(32, 75, 2, 3, 0.3, 0, TAU); g.fill();
        land(g, H, 88, 4, 0.03, s + 2, 1);
        someone(g, 190, 88, 7, true);
      },
    },
    hermit: {
      hue: 38,
      draw(g, H, s, t) {
        const e = etch(H);
        moon(g, 215, 182, 24, 11, 1);
        land(g, 215, 62, 20, 0.018, s, 0);
        const at = land(g, H, 80, 6, 0.025, s + 1, 0.8),
          y = at(92) + 2;
        for (let i = 0; i < 9; i++) {
          const q = (i / 9 + t / 9000) % 1;
          g.fillStyle = `rgba(200,206,216,${(0.2 * (1 - q)).toFixed(3)})`; g.beginPath();
          g.arc(110 + q * 14 + sin(q * 7 + t / 2000) * 3, y - 41 - q * 34, 1.6 + q * 5, 0, TAU); g.fill();
        }
        g.save(); g.translate(92, y);
        glow(g, [255, 196, 110], 0, -12, 46, 0.42, 3);
        const wall = 'M-25 2L-25 -20L25 -20L25 2Z',
          roof = 'M-31 -18L-22 -36L20 -36L31 -18Z';
        cut(g, 'M14 -30L14 -42L20 -42L20 -24Z', hsl(H, 16, 13), e, 0.7);
        cut(g, wall, hsl(H, 18, 10), e, 0.8);
        hatch(g, wall, -25, 14, -20, 0, 2, etch(H, 0.32), true);
        cut(g, roof, hsl(H, 20, 13), e, 0.9);
        g.save(); g.clip(path(roof)); g.strokeStyle = etch(H, 0.5); g.lineWidth = 0.5;
        for (let j = 0; j < 5; j++)
          for (let i = -8; i < 9; i++) {
            g.beginPath(); g.arc(i * 4.2 + (j & 1) * 2.1, -34 + j * 4, 2.3, 0.2, PI - 0.2); g.stroke();
          }
        g.restore();
        const f = 0.9 + 0.1 * sin(t / 190) * sin(t / 71);
        for (const x of [-17, 3]) {
          g.fillStyle = `rgb(255,${floor(206 * f)},128)`; g.fillRect(x, -14, 8.6, 8); g.lineWidth = 0.7;
          g.strokeStyle = '#2b1a08'; g.beginPath(); g.moveTo(x + 4.3, -14); g.lineTo(x + 4.3, -6); g.moveTo(x, -10);
          g.lineTo(x + 8.6, -10); g.stroke();
        }
        g.fillStyle = '#1b1108'; g.fillRect(15, -14, 7, 16); g.strokeStyle = e; g.strokeRect(15, -14, 7, 16); g.restore();
        const x0 = 122,
          x1 = 166,
          yl = y - 18;
        g.strokeStyle = e; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x1, at(x1) + 1); g.lineTo(x1, yl - 2); g.moveTo(x0 - 3, yl);
        g.quadraticCurveTo((x0 + x1) / 2, yl + 5, x1, yl - 1);
        g.stroke(); // washing day
        for (let i = 0; i < 5; i++) {
          const u = (i + 0.7) / 5.4,
            x = lerp(x0, x1, u),
            yy = yl + 2.6 * sin(u * PI) - u,
            w = sin(t / 700 + i) * 1.6,
            l = 9 - (i % 2) * 2;
          g.fillStyle = hsl([8, 190, 44, 280, 130][i], 46, 52); g.beginPath(); g.moveTo(x - 2.8, yy); g.lineTo(x + 2.8, yy);
          g.quadraticCurveTo(x + 3.4 + w, yy + 5, x + 2.6 + w, yy + l); g.lineTo(x - 2.6 + w, yy + l);
          g.quadraticCurveTo(x - 2 + w, yy + 5, x - 2.8, yy); g.fill();
        }
        land(g, H, 91, 3, 0.04, s + 2, 1);
        someone(g, 52, 90, 8.5);
      },
    },
    stones: {
      hue: 280,
      draw(g, H, s, t) {
        const e = etch(H);
        for (let i = 0; i < 4; i++) {
          const hu = H - 60 + i * 16;
          g.lineWidth = 0.5; g.strokeStyle = hsl(hu, 60, 60, 0.28); g.beginPath();
          for (let x = 0; x <= 220; x += 4) {
            const y = 16 + i * 6 + noise(x * 0.018 + i, t / 6000, i) * 13;
            if (x) g.lineTo(x, y);
            else g.moveTo(x, y);
          }
          g.stroke();
          const gr = g.createLinearGradient(0, 4, 0, 52);
          gr.addColorStop(0, hsl(hu, 70, 50, 0));
          gr.addColorStop(0.5, hsl(hu, 70, 50, 0.05));
          gr.addColorStop(1, hsl(H, 70, 50, 0));
          g.fillStyle = gr; g.fillRect(0, 0, 220, 60);
        }
        land(g, H, 64, 12, 0.02, s, 0);
        land(g, H, 74, 3, 0.03, s + 1, 0.4);
        g.fillStyle = hsl(H, 50, 34, 0.24); g.beginPath(); g.ellipse(110, 82, 52, 9, 0, 0, TAU); g.fill();
        const list = Array.from({ length: 11 }, (_, i) => {
          const a = (i / 11) * TAU + 0.35;
          return { x: 110 + cos(a) * 66, y: 80 + sin(a) * 12, i };
        }).sort((a, b) => a.y - b.y);
        let stood = false;
        for (const q of list) {
          if (!stood && q.y > 80) {
            someone(g, 110, 85, 8);
            stood = true;
          }
          const k = 0.72 + ((q.y - 68) / 24) * 0.5,
            h = (24 + 13 * h01(q.i, 3)) * k,
            w = (5.4 + 2 * h01(q.i, 5)) * k,
            l = (h01(q.i, 7) - 0.5) * 5,
            d = `M${q.x - w} ${q.y + 2}L${q.x - w * 0.86 + l} ${q.y - h * 0.92}L${q.x + l} ${q.y - h}L${q.x + w * 0.8 + l} ${q.y - h * 0.86}L${q.x + w} ${q.y + 2}Z`;
          cut(g, d, hsl(H, 14, 8), e, 0.8);
          hatch(g, d, q.x - w, q.x + w * 0.7, q.y - h, q.y, 1.5, etch(H, 0.42), true);
          const p = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(t / 1100 - q.i * 0.7), 2),
            cx = q.x + l * 0.5,
            cy = q.y - h * 0.52;
          glow(g, hslRgb(H, 0.9, 0.72), cx, cy, 11 * k, p * 0.7, 3);
          g.strokeStyle = hsl(H, 95, 86, p); g.lineWidth = 0.8 * k; g.beginPath();
          if (q.i % 3 === 0) {
            g.arc(cx, cy, 2.2 * k, 0, TAU); g.moveTo(cx, cy - 4 * k); g.lineTo(cx, cy + 4 * k);
          } else if (q.i % 3 === 1) {
            g.moveTo(cx - 2 * k, cy - 3 * k); g.lineTo(cx + 2 * k, cy); g.lineTo(cx - 2 * k, cy + 3 * k);
          } else {
            g.moveTo(cx, cy - 3.4 * k); g.lineTo(cx, cy + 3.4 * k); g.moveTo(cx - 2 * k, cy - 1.4 * k);
            g.lineTo(cx + 2 * k, cy + 1.4 * k);
          }
          g.stroke();
        }
        land(g, H, 95, 3, 0.04, s + 2, 1);
      },
    },
    ghosttown: {
      hue: 214,
      draw(g, H, s, t) {
        const e = etch(H);
        moon(g, H, 170, 22, 13, 1);
        land(g, H, 60, 14, 0.018, s, 0);
        const base = 88;
        let x = 12,
          sx = 0;
        for (let i = 0; i < 9; i++) {
          const w = 15 + h01(i, 3) * 11,
            h = 20 + h01(i, 5) * 30,
            d =
              i % 3 === 1
                ? `M${x} ${base}L${x} ${base - h}L${x + w / 2} ${base - h - 9}L${x + w} ${base - h}L${x + w} ${base}Z`
                : i % 3 === 2
                  ? `M${x} ${base}L${x} ${base - h}L${x + w * 0.5} ${base - h + 3}L${x + w * 0.7} ${base - h + 9}L${x + w} ${base - h + 7}L${x + w} ${base}Z`
                  : `M${x} ${base}L${x} ${base - h}L${x + 3} ${base - h}L${x + 3} ${base - h - 5}L${x + w - 3} ${base - h - 5}L${x + w - 3} ${base - h}L${x + w} ${base - h}L${x + w} ${base}Z`;
          cut(g, d, hsl(H, 16, 7 + (i % 3) * 1.6), e, 0.7);
          hatch(g, d, x, x + w * 0.7, base - h - 6, base, 1.9, etch(H, 0.28), true);
          for (let r = 0; r < floor(h / 11); r++)
            for (let c = 0; c < 2; c++) {
              const lit = i === 5 && r === 1 && c === 0,
                wx = x + 3.4 + c * (w - 10),
                wy = base - h + (i % 3 === 2 ? 11 : 6) + r * 10;
              if (wy > base - 6) continue;
              if (lit) glow(g, [255, 200, 116], wx + 1.8, wy + 2.4, 17, 0.8, 3);
              g.fillStyle = lit ? '#ffd694' : '#020308'; g.fillRect(wx, wy, 3.6, 5); g.lineWidth = 0.4;
              g.strokeStyle = etch(H, 0.55); g.strokeRect(wx, wy, 3.6, 5);
            }
          if (i === 0) sx = x + w;
          x += w + 1 + 3 * h01(i, 8);
        }
        g.save(); g.translate(sx - 1, 60); g.strokeStyle = e; g.lineWidth = 0.9; g.beginPath(); g.moveTo(0, 0); g.lineTo(13, 0);
        g.stroke(); g.translate(7, 0); g.rotate(sin(t / 1300) * 0.24); g.fillStyle = hsl(H, 20, 16); g.fillRect(-5, 3, 10, 6.5);
        g.strokeRect(-5, 3, 10, 6.5); g.lineWidth = 0.5; g.beginPath(); g.moveTo(-3.5, 0); g.lineTo(-3.5, 3); g.moveTo(3.5, 0);
        g.lineTo(3.5, 3); g.moveTo(-3, 5.4); g.lineTo(3, 5.4); g.moveTo(-3, 7.2); g.lineTo(1, 7.2); g.stroke();
        g.restore(); // a sign for nobody
        land(g, H, 90, 2, 0.05, s + 2, 1);
        g.save(); g.translate(((t / 60) % 260) - 20, 88 - abs(sin(t / 500)) * 4); g.rotate(t / 400); g.lineWidth = 0.45;
        g.strokeStyle = etch(38, 0.75);
        for (let i = 0; i < 6; i++) {
          g.beginPath(); g.ellipse(0, 0, 3.6, 1.4 + i * 0.4, i, 0, TAU); g.stroke();
        }
        g.restore();
      },
    },
    observatory: {
      hue: 222,
      draw(g, H, s, t) {
        const e = etch(H),
          cx = 146,
          cy = 26;
        for (let i = 0; i < 30; i++) {
          const r = 6 + i * 4.6,
            a = h01(i, 3) * TAU + t / 40000,
            l = 0.35 + h01(i, 5) * 1.1;
          g.lineWidth = 0.35 + 0.5 * h01(i, 7); g.strokeStyle = etch(H - 20 + 50 * h01(i, 9), 0.2 + 0.5 * h01(i, 8));
          g.beginPath(); g.arc(cx, cy, r, a, a + l); g.stroke(); g.beginPath(); g.arc(cx, cy, r, a + PI, a + PI + l * 0.7);
          g.stroke();
        } // the sky, held open all night
        land(g, H, 74, 20, 0.018, s, 0.2, x => -12 * exp(-pow((x - 84) / 40, 2)));
        g.save(); g.translate(84, 66);
        const drum = 'M-26 18L-26 -6L26 -6L26 18Z',
          dome = 'M-29 -6C-29 -44 29 -44 29 -6Z';
        cut(g, drum, hsl(H, 16, 10), e, 0.8);
        hatch(g, drum, -26, 26, -6, 14, 2.2, etch(H, 0.4));
        cut(g, dome, hsl(H, 18, 13), e, 1);
        g.save(); g.clip(path(dome)); g.fillStyle = etch(H, 0.42);
        for (let j = -34; j < -6; j += 1.8) burin(g, -30, j, -16 + 24 * h01(floor(j + 90), 2), j, -1, 0.9);
        g.restore(); g.strokeStyle = etch(H, 0.5); g.lineWidth = 0.5; g.beginPath(); g.moveTo(-17, -6);
        g.quadraticCurveTo(-16, -26, -5, -34); g.stroke();
        cut(g, 'M5 -34.5L14 -32L21 -12L11 -12Z', '#ffdf9e', e, 0.7);
        glow(g, [255, 220, 150], 13, -22, 24, 0.55, 3);
        g.save(); g.translate(11, -16); g.rotate(-0.82 + sin(t / 6000) * 0.05);
        cut(g, 'M-6 -3.5L22 -4.5L22 4.5L-6 3.5Z', hsl(H, 20, 16), e, 0.8);
        cut(g, 'M22 -5.5L30 -5.5L30 5.5L22 5.5Z', hsl(H, 20, 22), e, 0.8);
        g.restore(); g.fillStyle = '#ffd694'; g.fillRect(-18, 2, 4, 6); g.fillRect(-3, 3, 5, 14); g.restore();
        land(g, H, 90, 6, 0.03, s + 2, 1);
        someone(g, 176, 88, 8);
      },
    },
    nest: {
      hue: 158,
      draw(g, H, s, t) {
        const e = etch(H),
          crag = 'M44 104L58 84L76 78L144 78L164 86L178 104Z';
        land(g, H, 56, 24, 0.022, s, 0);
        land(g, H, 78, 10, 0.03, s + 1, 0.4);
        cut(g, crag, hsl(H, 16, 6), e, 0.8);
        hatch(g, crag, 44, 178, 78, 104, 2, etch(H, 0.35));
        g.lineCap = 'round';
        glow(g, hslRgb(H, 0.7, 0.6), 110, 58, 62, 0.42, 2.8);
        const twig = (/** @type {number} */ i, /** @type {boolean} */ front) => {
          const a = h01(i, 3) * PI + (front ? 0 : PI),
            rx = 40 + 7 * h01(i, 4),
            x = 110 + cos(a) * rx,
            y = 73 + sin(a) * 9 + (h01(i, 6) - 0.5) * 9,
            l = 8 + 14 * h01(i, 7),
            d = (h01(i, 8) - 0.5) * 0.9 - cos(a) * 0.25;
          g.lineWidth = 0.7 + h01(i, 9);
          g.strokeStyle = front ? hsl(34, 22, 34 + 32 * h01(i, 10)) : hsl(34, 18, 20 + 16 * h01(i, 10)); g.beginPath();
          g.moveTo(x - cos(d) * l, y - sin(d) * l * 0.6); g.quadraticCurveTo(x, y + 2, x + cos(d) * l, y + sin(d) * l * 0.6);
          g.stroke();
        };
        for (let i = 0; i < 46; i++) twig(i, false);
        for (let i = 0; i < 4; i++) {
          const x = 83 + i * 18,
            h = [17, 21, 19, 15][i],
            y = 70 + (i % 2) * 2,
            w = i === 1 ? sin(t / 90) * 0.05 * pow(max(0, sin(t / 1900)), 6) : 0,
            hu = H + i * 13;
          g.save(); g.translate(x, y); g.rotate((i - 1.5) * 0.12 + w);
          const gr = g.createRadialGradient(-3, -h * 0.7, 1, 0, -h * 0.4, h);
          gr.addColorStop(0, '#f6fff4');
          gr.addColorStop(0.45, hsl(hu, 52, 66));
          gr.addColorStop(1, hsl(hu, 50, 22));
          g.fillStyle = gr; g.beginPath(); g.moveTo(0, 4); g.bezierCurveTo(-13, 4, -10, -h, 0, -h - 3);
          g.bezierCurveTo(10, -h, 13, 4, 0, 4); g.fill(); g.lineWidth = 0.7; g.strokeStyle = e; g.stroke(); g.save(); g.clip();
          g.fillStyle = hsl(hu + 30, 40, 30, 0.7);
          for (let k = 0; k < 9; k++) {
            g.beginPath(); g.arc((h01(k, i) - 0.5) * 13, -h * h01(k, i + 9), 0.6 + 0.8 * h01(k, 3), 0, TAU); g.fill();
          }
          g.restore();
          if (i === 1) {
            g.lineWidth = 0.6; g.strokeStyle = '#143326'; g.beginPath(); g.moveTo(-4, -h * 0.62); g.lineTo(-1, -h * 0.5);
            g.lineTo(1, -h * 0.68); g.lineTo(4, -h * 0.54); g.stroke();
          }
          g.restore();
          glow(g, hslRgb(H, 0.8, 0.7), x, y - 8, 17, 0.25 + 0.16 * sin(t / 1000 + i), 3);
        }
        for (let i = 50; i < 116; i++) twig(i, true);
        land(g, H, 97, 3, 0.04, s + 2, 1);
        g.save(); g.translate(176, 26);
        const fl = sin(t / 420) * 4;
        g.strokeStyle = e; g.lineWidth = 0.9; g.beginPath(); g.moveTo(-11, -fl); g.quadraticCurveTo(-5, -4 - fl * 0.3, 0, 0);
        g.quadraticCurveTo(5, -4 - fl * 0.3, 11, -fl); g.stroke();
        g.restore(); // she is coming back
      },
    },
  };

  /** (x, y) is the centre, like everything else here. @type {ArtApi['site']} */
  function site(g, kind, x, y, size, seed, now) {
    if (!(size > 0)) return;
    const S = SITE[kind] || SITE.ruin,
      H = S.hue,
      k = size / 220,
      s = (mix32(seed) % 997) / 31,
      h = 220 / SITE_ASPECT,
      t = now || 0;
    g.save(); g.translate(x - size / 2, y - size / SITE_ASPECT / 2); g.scale(k, k); g.lineJoin = 'round'; g.lineCap = 'butt';
    g.beginPath(); g.rect(0, 0, 220, h); g.clip();
    const sky = g.createLinearGradient(0, 0, 0, 82);
    sky.addColorStop(0, '#020307');
    sky.addColorStop(0.6, hsl(H, 36, 5));
    sky.addColorStop(1, hsl(H, 40, 13));
    g.fillStyle = sky; g.fillRect(0, 0, 220, h);
    for (let i = 0; i < 64; i++) {
      const a = h01(i, seed | 0),
        b = h01(i + 90, seed | 0),
        m = pow(h01(i, 6), 3);
      g.fillStyle = ink((0.25 + m * 0.65) * (0.8 + 0.2 * sin(t / 600 + i * 3))); g.beginPath();
      g.arc(a * 220, b * b * 66, 0.28 + m * 0.7, 0, TAU); g.fill();
    }
    g.save();
    S.draw(g, H, s, t);
    g.restore();
    const v = g.createRadialGradient(110, 48, 62, 110, 50, 132);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.78)');
    g.fillStyle = v; g.fillRect(0, 0, 220, h); g.strokeStyle = etch(H, 0.3); g.lineWidth = 0.6; g.strokeRect(2, 2, 216, h - 4);
    g.strokeStyle = etch(H, 0.85); g.lineWidth = 0.9; g.beginPath();
    for (const [cx, cy, dx, dy] of [
      [2, 2, 1, 1],
      [218, 2, -1, 1],
      [2, h - 2, 1, -1],
      [218, h - 2, -1, -1],
    ]) {
      g.moveTo(cx + dx * 7, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + dy * 7);
    }
    g.stroke(); g.restore();
  }

  // ================================================================== tapestry

  // Trade, explore, combat: the three yarns of a run.
  /** @type {RGB[]} */
  const YARN = [
    [232, 166, 62],
    [74, 182, 204],
    [222, 84, 118],
  ];
  /** @type {RGB} */ const CREAM = [236, 226, 204];
  /** @type {RGB} */ const DUSK = [15, 17, 26];
  /** Which motifs each strand likes: coins and stores, stars and roads, blades and teeth. */
  const TASTE = [
    ['coin', 'step', 'check', 'key'],
    ['star', 'wave', 'road', 'eye'],
    ['tooth', 'lance', 'zig', 'cross'],
  ];
  /** One stitch of pattern: 0 ground, 1 figure, 2 accent. `a` is distance from the
   *  centre line, `v` height in the band, both in warp widths. @param {string} m @param {number} a @param {number} v @param {number} H @param {number} R half period */
  function stitch(m, a, v, H, R) {
    const p = R * 2,
      du = abs(((a + R) % p) - R),
      dv = abs(v - H / 2),
      k = H / 2,
      d = du / R + dv / k;
    switch (m) {
      case 'coin':
        return d < 0.3 ? 2 : d < 0.5 ? 0 : d < 0.86 ? 1 : d > 1.78 ? 2 : 0;
      case 'step': {
        const s = (floor(du / 1.6) * 1.6) / R + (floor(dv / 1.6) * 1.6) / k;
        return s < 0.22 ? 2 : s < 0.42 ? 0 : s < 0.92 ? 1 : 0;
      }
      case 'check':
        return (floor(a / 2.4) + floor(v / 2.4)) & 1 ? 1 : dv < 1.2 ? 2 : 0;
      case 'key': {
        const u = a % 8,
          w = (v / H) * 8;
        return w < 1.3 || w > 6.7
          ? 1
          : u < 1.3
            ? 1
            : (u > 3 && u < 6.6 && w > 2.6 && w < 3.9) || (u > 5.2 && u < 6.6 && w > 2.6)
              ? 1
              : 0;
      }
      case 'star': {
        const x = du / R,
          y = dv / k,
          s = max(x, y) < 0.56 || x + y < 0.8;
        return x + y < 0.24 ? 2 : max(x, y) < 0.3 ? 0 : s ? 1 : x + y > 1.8 ? 2 : 0;
      }
      case 'wave': {
        const c = k + sin((a / R) * PI) * k * 0.44,
          q = abs(v - c);
        return q < 0.8 ? 2 : q < 2.6 ? 1 : abs(v - c - 4.4) < 0.7 || abs(v - c + 4.4) < 0.7 ? 1 : 0;
      }
      case 'road': {
        const q = (v + du * 0.85) % 6.4;
        return q < 1.5 ? 1 : q > 3.1 && q < 4 ? 2 : 0;
      }
      case 'eye': {
        const x = du / R,
          y = dv / k,
          q = y + x * x * 0.95;
        return x * x * 3 + y * y * 4 < 0.16 ? 2 : x * x * 3 + y * y * 4 < 0.42 ? 0 : q < 0.82 ? 1 : 0;
      }
      case 'tooth': {
        const up = floor((a + R) / R) & 1,
          x = abs(((a + R / 2) % R) - R / 2) / (R / 2),
          y = v / H;
        return up ? (x < 1 - y ? 1 : 0) : x < y ? 2 : 0;
      }
      case 'lance': {
        const x = du,
          y = v / H;
        return x < 0.7
          ? 1
          : y > 0.55 && x < (1 - y) * R * 1.5
            ? 1
            : y < 0.25 && x < 2.4
              ? 2
              : abs(x - R + 0.5) < 0.6 && y > 0.2 && y < 0.8
                ? 2
                : 0;
      }
      case 'zig': {
        const q = v - k + (du - R / 2) * 1.1;
        return abs(q) < 1.7 ? 1 : abs(q - 4) < 0.75 ? 2 : abs(q + 4) < 0.75 ? 2 : 0;
      }
      default: {
        const x = du,
          y = dv;
        return (x < 1.2 && y < k * 0.7) || (y < 1.2 && x < R * 0.62)
          ? 1
          : abs(x - (y * R) / k) < 0.8 && d < 1.1 && d > 0.5
            ? 2
            : 0;
      }
    }
  }

  /** The run, woven. It starts at the hem and grows toward the loom bar, one pick
   *  per deed while there is room, several deeds to a pick once there is not.
   *  @type {ArtApi['tapestry']} */
  function tapestry(canvas, rows, seed) {
    const g = pen(canvas),
      W = canvas.width,
      H = canvas.height,
      n = rows ? rows.length : 0,
      r = stream(seed ^ 0x7a9e);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#06070a';
    g.fillRect(0, 0, W, H);
    if (W < 24 || H < 24) return;
    const wp = max(2, round(min(W / 176, H / 100))),
      pp = max(2, round(wp * 0.72)),
      cols = (floor((W * 0.88) / wp) - 1) | 1,
      x0 = round((W - cols * wp) / 2),
      cw = cols * wp,
      top = round(H * 0.105),
      hem = round(H * 0.895);
    const room = max(4, floor((hem - top) / pp)),
      picks = n ? clamp(round(room * (0.1 + 0.9 * (1 - exp(-n / 42)))), 6, room) : 4,
      whole = picks >= room - 2,
      fell = hem - picks * pp,
      asp = pp / wp,
      mid = (cols - 1) / 2;
    {
      const b = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, hypot(W, H) * 0.55);
      b.addColorStop(0, 'rgba(34,36,50,0.75)'); b.addColorStop(1, 'rgba(8,9,13,0)');
      g.fillStyle = b; g.fillRect(0, 0, W, H);
    }

    // --- the cartoon: a colour and a band for every pick
    /** @type {RGB[]} */
    const own = [],
      ink3 = [];
    for (let k = 0; k < picks; k++) {
      if (!n) {
        own.push(CREAM);
        continue;
      }
      const q = rows[min(n - 1, floor((k * n) / picks))],
        y = YARN[q[0]] || YARN[0],
        w = clamp(q[2] || 1, 0.2, 3);
      own.push(mixRgb(mixRgb(y, hslRgb(q[1] || 0, 0.6, 0.56), 0.3), [255, 246, 226], clamp((w - 1) * 0.16, -0.05, 0.3)));
    }
    for (let k = 0; k < picks; k++) {
      let a = 0,
        b = 0,
        c = 0,
        m = 0;
      for (let j = max(0, k - 3); j <= min(picks - 1, k + 3); j++) {
        a += own[j][0];
        b += own[j][1];
        c += own[j][2];
        m++;
      }
      ink3.push(mixRgb(own[k], [a / m, b / m, c / m], 0.55));
    }
    const band = new Int16Array(picks).fill(-1),
      inBand = new Float32Array(picks),
      rule = new Uint8Array(picks);
    /** @type {Array<{ m: string, H: number, R: number, inv: boolean }>} */
    const bands = [];
    for (let k = 0; k < 3 && k < picks; k++) rule[k] = k === 1 ? 2 : 1;
    let last = '';
    for (let k = 3; k < picks;) {
      const h = [7, 9, 13, 17, 21, 27, 15][floor(r() * 7)],
        size = min(round((h / asp) * 0.8), max(4, picks - k)),
        tally = [0, 0, 0];
      for (let j = k; j < min(picks, k + size); j++) if (n) tally[rows[min(n - 1, floor((j * n) / picks))][0] | 0]++;
      const dom = tally[0] >= tally[1] && tally[0] >= tally[2] ? 0 : tally[1] >= tally[2] ? 1 : 2;
      let m = TASTE[dom][floor(r() * 4)];
      if (m === last) m = TASTE[dom][(TASTE[dom].indexOf(m) + 1) % 4];
      last = m;
      const bh = size * asp;
      bands.push({
        m,
        H: bh,
        R: max(3, round(bh * (m === 'wave' || m === 'zig' ? 0.62 : m === 'eye' ? 0.85 : m === 'lance' ? 0.4 : 0.52))),
        inv: r() < 0.3,
      });
      for (let j = 0; j < size && k + j < picks; j++) {
        band[k + j] = bands.length - 1;
        inBand[k + j] = (j + 0.5) * asp;
      }
      k += size;
      for (let j = 0; j < 4 && k < picks; j++, k++) rule[k] = j === 1 || j === 2 ? 2 : 1;
    }

    // --- the cloth, thread by thread
    const ch = picks * pp,
      p = pixels(cw, ch),
      D = p.data,
      fuzz = new Float32Array(1024),
      drape = new Float32Array(cw),
      sag = new Float32Array(cw);
    for (let i = 0; i < 1024; i++) fuzz[i] = 0.92 + r() * 0.16;
    for (let x = 0; x < cw; x++) {
      drape[x] =
        0.93 + 0.1 * sin((x / cw) * TAU * 1.5 + (seed % 6)) * sin((x / cw) * PI) + 0.04 * noise(x * 0.02, 1.5, seed % 97);
      sag[x] = noise(x * 0.012, 7.7, seed % 89) * pp * 0.4;
    }
    /** @type {RGB} */ const cord = mixRgb(CREAM, hslRgb(seed % 360, 0.5, 0.6), 0.3);
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        const up = clamp(ch - 1 - y + sag[x], 0, ch - 1),
          k = floor(up / pp),
          fy = up / pp - k - 0.5,
          wi = floor(x / wp),
          fx = (x + 0.5) / wp - wi - 0.5,
          edge = min(wi, cols - 1 - wi),
          over = (wi + k) & 1,
          i = (y * cw + x) * 4;
        let c = 0,
          C = ink3[k];
        const b = band[k];
        if (edge < 2) {
          const tw = 0.6 + 0.4 * sin(((x * (wi < mid ? 1 : -1) + up * 0.9) * 2.4) / wp);
          D[i] = cord[0] * tw * 0.82;
          D[i + 1] = cord[1] * tw * 0.82;
          D[i + 2] = cord[2] * tw * 0.82;
          D[i + 3] = 255;
          continue;
        } // selvedge
        if (rule[k]) c = rule[k] === 2 ? 3 : 0;
        else if (edge < 9) {
          const d = abs(edge - 5.5) + abs(((k * asp) % 7) - 3.5);
          c = edge === 2 || edge === 8 ? 3 : d < 1.2 ? 2 : d < 3.1 ? 1 : 0;
        } else if (b >= 0) {
          const B = bands[b];
          c = stitch(B.m, abs(wi - mid), inBand[k], B.H, B.R);
          if (B.inv) c = c === 0 ? 1 : c === 1 ? 0 : 2;
        }
        if (c === 0) C = mixRgb(C, DUSK, 0.8);
        else if (c === 2) C = mixRgb(C, CREAM, 0.78);
        else if (c === 3) C = mixRgb(C, CREAM, 0.42);
        const round1 = 1 - fy * fy * 2.6,
          f = fuzz[(x * 7 + k * 131) & 1023] * fuzz[(k * 57 + 11) & 1023] * drape[x];
        let l;
        if (over)
          l = round1 * (1.12 - fx * fx * 1.1); // weft on top: a rounded bead
        else if (abs(fx) < 0.26) {
          const w = (1 - fx * fx * 9) * 0.5;
          D[i] = lerp(C[0], 150, 0.5) * w * f;
          D[i + 1] = lerp(C[1], 146, 0.5) * w * f;
          D[i + 2] = lerp(C[2], 142, 0.5) * w * f;
          D[i + 3] = 255;
          continue;
        } // a warp end surfacing
        else l = round1 * 0.66;
        l *= f * 1.08;
        D[i] = C[0] * l;
        D[i + 1] = C[1] * l;
        D[i + 2] = C[2] * l;
        D[i + 3] = 255;
      }

    // --- loom, warp, fringe
    const barY = round(H * 0.052),
      barR = max(2.5, min(W, H) * 0.014),
      u = max(1, wp * 0.3);
    g.lineCap = 'round'; g.lineWidth = u;
    for (let i = 0; i < cols; i++) {
      const x = x0 + (i + 0.5) * wp;
      g.strokeStyle = css(CREAM, whole ? 0.34 : i & 1 ? 0.3 : 0.16); g.beginPath(); g.moveTo(x, barY);
      g.lineTo(x + (whole ? 0 : sin(i * 0.9) * 0.4), fell + 1); g.stroke();
    }
    for (let i = 0; i < cols; i += 4) {
      // knotted ends
      const x = x0 + (i + min(4, cols - i) / 2) * wp,
        y1 = hem + H * 0.018,
        len = H * (0.05 + 0.02 * h01(i, seed | 0));
      g.strokeStyle = css(CREAM, 0.62); g.lineWidth = u;
      for (let j = 0; j < 4; j++) {
        if (i + j >= cols) break;
        g.beginPath(); g.moveTo(x0 + (i + j + 0.5) * wp, hem - 1); g.lineTo(x, y1);
        g.quadraticCurveTo(
          x + (j - 1.5) * wp * 0.5,
          y1 + len * 0.5,
          x + (j - 1.5) * wp * 0.62 + (h01(i, j) - 0.5) * wp,
          y1 + len * (0.85 + 0.15 * h01(j, i)),
        );
        g.stroke();
      }
      g.fillStyle = css(CREAM, 0.9); g.beginPath(); g.arc(x, y1, wp * 0.62, 0, TAU); g.fill();
    }
    g.save(); g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = H * 0.03; g.shadowOffsetY = H * 0.008;
    g.drawImage(p.put(), x0, fell); g.restore();
    {
      const s = g.createLinearGradient(x0, fell, x0, hem);
      s.addColorStop(0, 'rgba(0,0,0,0.3)');
      s.addColorStop(0.08, 'rgba(0,0,0,0)');
      s.addColorStop(0.8, 'rgba(0,0,0,0)');
      s.addColorStop(1, 'rgba(0,0,0,0.28)');
      g.fillStyle = s; g.fillRect(x0, fell, cw, ch);
    }
    const wood = g.createLinearGradient(0, barY - barR, 0, barY + barR);
    wood.addColorStop(0, '#c79a62');
    wood.addColorStop(0.35, '#9a6c3e');
    wood.addColorStop(1, '#3a2414');
    g.fillStyle = wood; g.beginPath(); g.rect(x0 - W * 0.022, barY - barR, cw + W * 0.044, barR * 2); g.fill();
    for (const s of [-1, 1]) {
      const x = W / 2 + s * (cw / 2 + W * 0.026);
      g.beginPath(); g.ellipse(x, barY, barR * 1.25, barR * 1.65, 0, 0, TAU); g.fill();
    }
    g.lineWidth = u * 1.2;
    for (let i = 0; i < cols; i += 2) {
      const x = x0 + (i + 0.5) * wp;
      g.strokeStyle = css(CREAM, 0.72); g.beginPath(); g.moveTo(x, barY - barR); g.lineTo(x, barY + barR); g.stroke();
    }
    if (!whole) {
      // the shuttle rests where the story stopped
      const L = max(26, W * 0.14),
        sx = x0 + cw * (n % 2 ? 0.7 : 0.3),
        sy = fell - L * 0.16,
        c = n ? own[picks - 1] : YARN[1];
      g.strokeStyle = css(c, 0.95); g.lineWidth = max(1.2, pp * 0.55); g.beginPath();
      g.moveTo(n % 2 ? x0 + wp * 2 : x0 + cw - wp * 2, fell + 1);
      g.quadraticCurveTo(lerp(n % 2 ? x0 : x0 + cw, sx, 0.6), fell - L * 0.02, sx, sy); g.stroke(); g.save(); g.translate(sx, sy);
      g.rotate(-0.045); g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = L * 0.08; g.shadowOffsetY = L * 0.03;
      const w = g.createLinearGradient(0, -L * 0.1, 0, L * 0.1);
      w.addColorStop(0, '#e2b87c');
      w.addColorStop(0.5, '#a8743f');
      w.addColorStop(1, '#4a2e18');
      g.fillStyle = w; g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(-L * 0.2, -L * 0.13, L * 0.2, -L * 0.1);
      g.quadraticCurveTo(L * 0.38, -L * 0.07, L / 2, 0); g.quadraticCurveTo(L * 0.2, L * 0.13, -L * 0.2, L * 0.1);
      g.quadraticCurveTo(-L * 0.38, L * 0.07, -L / 2, 0); g.closePath(); g.fill(); g.shadowColor = 'transparent';
      g.fillStyle = '#1c110a'; g.beginPath(); g.ellipse(0, 0, L * 0.25, L * 0.055, 0, 0, TAU); g.fill();
      for (let i = -6; i <= 6; i++) {
        g.strokeStyle = css(mixRgb(c, [0, 0, 0], i & 1 ? 0.3 : 0)); g.lineWidth = L * 0.024; g.beginPath();
        g.moveTo(i * L * 0.028, -L * 0.034); g.lineTo(i * L * 0.028 + L * 0.008, L * 0.034); g.stroke();
      }
      g.restore();
    }
  }

  // ==================================================================== nebula

  const clouds = /** @type {ReturnType<typeof lru<HTMLCanvasElement>>} */ (lru(24));
  /** @type {ArtApi['nebula']} */
  function nebula(seed, hue, size) {
    const M = clamp(round(size) || 256, 16, 1024);
    return clouds.get(seed + '/' + round(hue) + '/' + M, () => {
      const N = 112,
        a = new Float32Array(N * N),
        mixv = new Float32Array(N * N),
        q = stream(seed),
        ox = q() * 90,
        oy = q() * 90,
        oz = q() * 40,
        lean = q() * PI,
        ca = cos(lean),
        sa = sin(lean);
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const x = (i / (N - 1)) * 2 - 1,
            y = (j / (N - 1)) * 2 - 1,
            R = hypot(x, y);
          if (R >= 1) continue;
          const u = (x * ca + y * sa) * 1.5 + ox,
            v = (y * ca - x * sa) * 2.5 + oy,
            wx = fbm(u * 0.9, v * 0.9, oz, 3),
            wy = fbm(u * 0.9 + 7.3, v * 0.9 + 2.1, oz + 5, 3),
            fade = (1 - smooth(0.72, 1, R)) * (1 - smooth(0.3, 0.95, R + wx * 0.55 + wy * 0.3)),
            d = fbm(u + wx * 1.5, v + wy * 1.5, oz + 9, 5),
            lane = smooth(0.02, 0.2, abs(fbm(u * 1.4 + wy * 1.2, v * 1.4 - wx, oz + 21, 3) - 0.04));
          a[j * N + i] = pow(clamp(d * 0.95 + 0.42, 0, 1), 1.9) * fade * (0.42 + 0.58 * lane);
          mixv[j * N + i] = clamp(0.5 + wx * 1.4, 0, 1);
        }
      const p = pixels(M, M),
        D = p.data,
        A = hslRgb(hue, 0.62, 0.52),
        warm = hue < 95,
        B = hslRgb(hue + (warm ? -34 : 38), 0.56, 0.5),
        C = hslRgb(hue + (warm ? 8 : -26), 0.6, 0.68);
      let z = mix32(seed) | 1;
      for (let y = 0; y < M; y++) {
        const gy = (y / M) * (N - 1.001),
          j = floor(gy),
          v = gy - j;
        for (let x = 0; x < M; x++) {
          const gx = (x / M) * (N - 1.001),
            i = floor(gx),
            u = gx - i,
            k = j * N + i,
            w0 = (1 - u) * (1 - v),
            w1 = u * (1 - v),
            w2 = (1 - u) * v,
            w3 = u * v,
            d = a[k] * w0 + a[k + 1] * w1 + a[k + N] * w2 + a[k + N + 1] * w3;
          if (d < 0.002) continue;
          const m = mixv[k] * w0 + mixv[k + 1] * w1 + mixv[k + N] * w2 + mixv[k + N + 1] * w3,
            hot = smooth(0.42, 0.9, d) * 0.6,
            o = (y * M + x) * 4;
          z = imul(z ^ (z << 13), 1);
          z ^= z >>> 17;
          z ^= z << 5;
          const grain = ((z >>> 24) / 255 - 0.5) * 1.6; // dither, or the dark bands
          D[o] = lerp(lerp(A[0], B[0], m), C[0], hot);
          D[o + 1] = lerp(lerp(A[1], B[1], m), C[1], hot);
          D[o + 2] = lerp(lerp(A[2], B[2], m), C[2], hot);
          D[o + 3] = d * 150 + grain;
        }
      }
      return p.put();
    });
  }

  // ================================================================= postcards

  /** Poster inks: sky from top to horizon, land from far to near, one bright spot colour.
   *  @type {Record<BodyTypeId, { sky: [string, string, string], hill: [string, string, string], pop: string }>} */
  const POSTER = {
    molten: { sky: ['#1a060c', '#6e1a14', '#f58034'], hill: ['#5e1c18', '#351112', '#16080a'], pop: '#ffb84a' },
    barren: { sky: ['#06080e', '#1e2431', '#666d79'], hill: ['#7b808b', '#4e535f', '#24272f'], pop: '#f0e8d4' },
    desert: { sky: ['#43203f', '#bd563d', '#f9ca80'], hill: ['#cf7446', '#994731', '#532329'], pop: '#ffe6ae' },
    terran: { sky: ['#143f61', '#4798b2', '#f7e4b4'], hill: ['#68a695', '#347763', '#163f3b'], pop: '#ffdc90' },
    ocean: { sky: ['#0d2f51', '#2a8dad', '#fbe0b0'], hill: ['#2486a0', '#145f82', '#0b3757'], pop: '#ffe9b8' },
    jungle: { sky: ['#0f3530', '#429364', '#f4e198'], hill: ['#358460', '#1b5745', '#0a2c27'], pop: '#ffa262' },
    tundra: { sky: ['#101d3c', '#3a5d86', '#d5e2e4'], hill: ['#a9c0cc', '#64809a', '#2a3b54'], pop: '#9af0c8' },
    ice: { sky: ['#081f42', '#357fb0', '#e3f6f7'], hill: ['#b5e2ed', '#66acce', '#2d6492'], pop: '#ffffff' },
    toxic: { sky: ['#242b0e', '#87941f', '#efde62'], hill: ['#838c2e', '#4d561e', '#222810'], pop: '#dcff72' },
    carbon: { sky: ['#05060a', '#1a1e2a', '#4a5166'], hill: ['#343947', '#1d202b', '#0b0c12'], pop: '#d3e7ff' },
    crystal: { sky: ['#180b36', '#6034a4', '#f4bcea'], hill: ['#744cba', '#462c86', '#201348'], pop: '#ffdcff' },
    gas: { sky: ['#0b0a1d', '#33203f', '#8a4a50'], hill: ['#5d3a48', '#3a2536', '#1c1322'], pop: '#ffd49a' },
    icegiant: { sky: ['#04111f', '#0e3a56', '#3a98b0'], hill: ['#2c7288', '#174a62', '#0a2436'], pop: '#c4f6ff' },
    belt: { sky: ['#08090f', '#211f2b', '#5c4c4c'], hill: ['#5a5050', '#383236', '#1a181d'], pop: '#ffd9a4' },
    station: { sky: ['#050910', '#152a40', '#4a7089'], hill: ['#3f6076', '#223a4e', '#0f1c29'], pop: '#ffd694' },
    relic: { sky: ['#07060f', '#2a1f4a', '#6e529a'], hill: ['#54407c', '#32264f', '#171126'], pop: '#d8c4ff' },
  };
  const FACE = "Futura, 'Century Gothic', 'Avenir Next', 'Trebuchet MS', 'Segoe UI', sans-serif";
  /** Letterspaced caps. Returns the width; draws when told to. @param {G} g @param {string} s @param {number} x @param {number} y @param {number} size @param {number} track @param {number} [align] 0 left .5 centre 1 right @param {boolean} [dry] */
  function letters(g, s, x, y, size, track, align = 0, dry = false) {
    g.font = `700 ${size.toFixed(2)}px ${FACE}`;
    const wide = (/** @type {string} */ c) => {
        const m = g.measureText(c);
        return (m && m.width) || size * 0.6;
      },
      sp = size * track;
    let w = -sp;
    for (const c of s) w += wide(c) + sp;
    if (!dry) {
      let at = x - w * align;
      for (const c of s) {
        g.fillText(c, at, y);
        at += wide(c) + sp;
      }
    }
    return w;
  }
  /** Biggest setting of a line, or two, that fits the box. @param {G} g @param {string} s @param {number} w @param {number} h @param {number} track */
  function setType(g, s, w, h, track) {
    const words = s.split(/\s+/).filter(Boolean),
      fit = (/** @type {string[]} */ ls) =>
        min(h / (ls.length * 1.12), ...ls.map(l => (100 * w) / max(1, letters(g, l, 0, 0, 100, track, 0, true))));
    let lines = [words.join(' ')],
      size = fit(lines);
    for (let i = 1; i < words.length; i++) {
      const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')],
        k = fit(two);
      if (k > size * 1.08) {
        size = k;
        lines = two;
      }
    }
    return { lines, size };
  }

  /** @type {ArtApi['postcard']} */
  function postcard(canvas, body, sys, caption, stamp) {
    const g = pen(canvas),
      W = canvas.width,
      H = canvas.height,
      P = POSTER[body.type] || POSTER.barren,
      m = round(min(W, H) * 0.045),
      capH = round(H * (H > W ? 0.17 : 0.2)),
      pw = W - m * 2,
      ph = H - m * 2 - capH;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const paper = '#f1e8d4',
      ink4 = css(mixRgb(rgb(P.sky[1]), [18, 20, 30], 0.62));
    g.fillStyle = paper; g.fillRect(0, 0, W, H);
    if (pw < 10 || ph < 10) return;
    g.save(); g.beginPath(); g.rect(m, m, pw, ph); g.clip(); g.translate(m, m); g.scale(ph / 100, ph / 100); g.lineJoin = 'round';
    g.lineCap = 'round';
    view(g, body, sys, P, (pw / ph) * 100);
    g.restore(); g.strokeStyle = ink4; g.lineWidth = max(1, m * 0.09); g.strokeRect(m, m, pw, ph);
    // the words
    const y0 = m + ph,
      room = capH,
      sub = [body.name, sys.name && !body.name.startsWith(sys.name) ? sys.name : '']
        .filter(Boolean)
        .join(' \u00b7 ')
        .toUpperCase(),
      set = setType(g, (caption || body.name).toUpperCase(), pw * 0.94, room * 0.56, 0.07);
    g.fillStyle = ink4;
    const lh = set.size * 1.12,
      ty = y0 + room * 0.13 + (room * 0.56 - lh * set.lines.length) / 2;
    set.lines.forEach((l, i) => letters(g, l, W / 2, ty + lh * i + set.size * 0.92, set.size, 0.07, 0.5));
    const ss = min(room * 0.15, (100 * pw * 0.7) / max(1, letters(g, sub, 0, 0, 100, 0.3, 0, true))),
      sy = y0 + room * 0.93,
      sw2 = letters(g, sub, W / 2, sy, ss, 0.3, 0.5);
    g.strokeStyle = ink4; g.lineWidth = max(1, ss * 0.09); g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(W / 2 + s * (sw2 / 2 + ss * 1.2), sy - ss * 0.36); g.lineTo(W / 2 + s * (pw / 2 - 1), sy - ss * 0.36);
    }
    g.stroke();
    postage(g, body, sys, P, stamp, W, m, min(pw, ph * 1.25));
    // a little tooth to the paper
    const n = pixels(96, 96),
      q = stream(5);
    for (let i = 0; i < 96 * 96; i++) {
      const v = q();
      n.data[i * 4] = n.data[i * 4 + 1] = n.data[i * 4 + 2] = v < 0.5 ? 0 : 255;
      n.data[i * 4 + 3] = abs(v - 0.5) * 26;
    }
    const pat = g.createPattern(n.put(), 'repeat');
    if (pat) {
      g.fillStyle = pat; g.fillRect(0, 0, W, H);
    }
  }

  /** Perforated, franked, and slightly crooked. @param {G} g @param {WorldBody} body @param {Sys} sys @param {{ sky: string[], hill: string[], pop: string }} P @param {string} text @param {number} W @param {number} m @param {number} base */
  function postage(g, body, sys, P, text, W, m, base) {
    const w = round(base * 0.215),
      h = round(w * 1.26),
      c = sheet(w, h),
      s = pen(c),
      n = 9,
      step = w / n,
      nh = round(h / step),
      sh = h / nh,
      b = w * 0.1;
    s.fillStyle = '#f8f2e4';
    s.fillRect(0, 0, w, h);
    const sky = s.createLinearGradient(0, b, 0, h - b);
    sky.addColorStop(0, P.sky[0]);
    sky.addColorStop(1, P.sky[1]);
    s.fillStyle = sky;
    s.fillRect(b, b, w - b * 2, h - b * 2);
    s.save();
    s.beginPath();
    s.rect(b, b, w - b * 2, h - b * 2);
    s.clip();
    for (let i = 0; i < 26; i++) {
      s.fillStyle = ink(0.3 + 0.6 * h01(i, 8));
      s.fillRect(b + h01(i, 1) * w * 0.8, b + h01(i, 2) * h * 0.6, max(1, w * 0.009), max(1, w * 0.009));
    }
    drawPlanet(s, body, w / 2, h * 0.42, w * (body.ring ? 0.18 : body.type === 'belt' ? 0.3 : 0.25), 0.2, -2.4, 0.8, 0, true);
    s.restore();
    s.fillStyle = '#f8f2e4';
    s.fillRect(0, h * 0.765, w, h * 0.235);
    s.fillStyle = css(mixRgb(rgb(P.sky[1]), [18, 20, 30], 0.62));
    const label = (text || '').toUpperCase(),
      sz = min(h * 0.135, (100 * w * 0.76) / max(1, letters(s, label || 'I', 0, 0, 100, 0.06, 0, true)));
    letters(s, label, w / 2, h * 0.845 + sz * 0.36, sz, 0.06, 0.5);
    s.globalCompositeOperation = 'destination-out';
    const hole2 = (/** @type {number} */ x, /** @type {number} */ y) => {
      s.beginPath();
      s.arc(x, y, step * 0.3, 0, TAU);
      s.fill();
    };
    for (let i = 0; i <= n; i++) {
      hole2(i * step, 0);
      hole2(i * step, h);
    }
    for (let i = 1; i < nh; i++) {
      hole2(0, i * sh);
      hole2(w, i * sh);
    }
    const x = W - m * 1.75 - w / 2,
      y = m * 1.75 + h / 2;
    g.save(); g.translate(x, y); g.rotate(0.045); g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = w * 0.06;
    g.shadowOffsetY = w * 0.025; g.drawImage(c, -w / 2, -h / 2, w, h); g.restore(); g.save();
    g.translate(x - w * 0.72, y - h * 0.02); g.rotate(-0.16);
    const R = w * 0.38,
      k = 'rgba(248,242,228,0.8)';
    g.strokeStyle = k; g.fillStyle = k; g.lineWidth = max(1, w * 0.014);
    for (const q of [R, R * 0.62]) {
      g.beginPath(); g.arc(0, 0, q, 0, TAU); g.stroke();
    } // the postmark
    const ring = ('STARWEFT POST \u00b7 ' + sys.name + ' \u00b7 ').toUpperCase(),
      fs = min(R * 0.23, ((TAU * R * 0.8) / ring.length) * 1.12);
    g.font = `700 ${fs.toFixed(2)}px ${FACE}`; g.textAlign = 'center';
    for (let i = 0; i < ring.length; i++) {
      g.save(); g.rotate((i / ring.length) * TAU - PI / 2); g.fillText(ring[i], 0, -R * 0.74); g.restore();
    }
    g.textAlign = 'left'; g.beginPath();
    for (let j = -2; j <= 2; j++)
      for (let i = 0; i <= 24; i++) {
        const px = R * 1.08 + (i / 24) * w * 0.42,
          py = j * R * 0.26 + sin((i / 24) * TAU * 2) * R * 0.08;
        if (i) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
    g.stroke(); g.beginPath(); g.moveTo(-R * 0.34, 0); g.lineTo(R * 0.34, 0); g.moveTo(0, -R * 0.34); g.lineTo(0, R * 0.34);
    g.moveTo(-R * 0.2, -R * 0.2); g.lineTo(R * 0.2, R * 0.2); g.moveTo(-R * 0.2, R * 0.2); g.lineTo(R * 0.2, -R * 0.2);
    g.stroke(); g.restore();
  }

  /** The picture side: 100 units tall, V wide. @param {G} g @param {WorldBody} body @param {Sys} sys @param {{ sky: string[], hill: string[], pop: string }} P @param {number} V */
  function view(g, body, sys, P, V) {
    const q = stream(body.seed ^ 0x90c),
      type = body.type,
      S = STAR[sys.star] || STAR.G,
      tint = rgb(S.tint),
      hot = rgb(S.hot),
      space = type === 'gas' || type === 'icegiant' || type === 'belt' || type === 'station' || type === 'relic',
      night = space || type === 'barren' || type === 'carbon' || type === 'tundra' || type === 'ice' || type === 'crystal',
      odd = q() * 60;
    const tall = V < 85,
      sx = V * (tall ? 0.3 : 0.27 + q() * 0.08),
      sy = space ? 26 : 40 + q() * 6,
      sr = (tall ? 9.5 : 12) * (sys.star === 'GIANT' ? 1.5 : sys.star === 'DWARF' ? 0.55 : 1);
    /** @param {string} a @param {string} b @param {number} t @param {number} [al] */
    const blend = (a, b, t, al = 1) => css(mixRgb(rgb(a), rgb(b), t), al);
    const sky = g.createLinearGradient(0, 0, 0, space ? 100 : 74);
    sky.addColorStop(0, P.sky[0]);
    sky.addColorStop(0.52, P.sky[1]);
    sky.addColorStop(1, P.sky[2]);
    g.fillStyle = sky; g.fillRect(0, 0, V, 100);
    if (night)
      for (let i = 0; i < 70; i++) {
        const y = q() * q() * 74,
          k = q();
        g.fillStyle = `rgba(255,250,236,${(0.25 + 0.7 * k * (1 - y / 90)).toFixed(2)})`; g.beginPath();
        g.arc(q() * V, y, 0.14 + k * k * 0.34, 0, TAU); g.fill();
      }
    // sun, with the rays every travel poster owes you
    for (let i = 0; i < 28; i += 2) {
      const a = (i / 28) * TAU + 0.1,
        b = a + TAU / 28;
      g.fillStyle = css(hot, space ? 0.045 : 0.085); g.beginPath(); g.moveTo(sx, sy);
      g.lineTo(sx + cos(a) * 260, sy + sin(a) * 260); g.lineTo(sx + cos(b) * 260, sy + sin(b) * 260); g.closePath(); g.fill();
    }
    if (sys.star === 'HOLE' || sys.star === 'NEUTRON' || sys.star === 'PROTO')
      star(g, sys.star, sx, sy, sr * (sys.star === 'NEUTRON' ? 0.4 : 0.8), 900, true);
    else {
      for (const [k, a] of [
        [2.5, 0.1],
        [1.75, 0.15],
        [1.3, 0.24],
      ]) {
        g.fillStyle = css(tint, a); g.beginPath(); g.arc(sx, sy, sr * k, 0, TAU); g.fill();
      }
      g.fillStyle = css(mixRgb(hot, tint, 0.25)); g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();
    }
    if (sys.star2) {
      const T = STAR[sys.star2] || STAR.M;
      g.fillStyle = css(rgb(T.tint), 0.25); g.beginPath(); g.arc(sx + sr * 2.3, sy - sr * 1.3, sr * 0.62, 0, TAU); g.fill();
      g.fillStyle = css(mixRgb(rgb(T.hot), rgb(T.tint), 0.35)); g.beginPath();
      g.arc(sx + sr * 2.3, sy - sr * 1.3, sr * 0.42, 0, TAU); g.fill();
    }
    if (body.ring && !space)
      for (let i = 0; i < 6; i++) {
        g.strokeStyle = blend(P.sky[2], '#fff8e8', 0.6, [0.5, 0.3, 0.16, 0.42, 0.22, 0.12][i]);
        g.lineWidth = [1.5, 0.6, 1.1, 0.5, 1.6, 0.4][i]; g.beginPath();
        g.ellipse(V * 0.5, 118 + i * 0.6, V * 0.86, 104 - i * 2.7, -0.16, PI, TAU); g.stroke();
      }
    if (!space)
      for (let i = 0; i < min(2, body.moons); i++) {
        const x = V * (0.56 + i * 0.13),
          y = 15 + i * 12,
          r = 4.6 - i * 2;
        g.fillStyle = blend(P.sky[1], '#fff6e4', 0.78); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        g.fillStyle = blend(P.sky[0], P.sky[1], 0.55); g.beginPath(); g.arc(x + r * 0.42, y - r * 0.12, r * 0.9, 0, TAU);
        g.fill();
      }

    /** Flat paper hills. @param {number} y @param {number} amp @param {number} f @param {number} s @param {string} col @param {number} [sharp] @returns {(x: number) => number} */
    const hills = (y, amp, f, s, col, sharp = 0) => {
      const at = (/** @type {number} */ x) => {
        const n = fbm(x * f + odd + s * 9, s * 5.3, 1.7, sharp ? 4 : 2);
        return y - amp * (sharp ? 1 - abs(n) * 2.6 : n * 1.6);
      };
      g.beginPath(); g.moveTo(-1, 101);
      for (let x = -1; x <= V + 1; x += 0.6) g.lineTo(x, at(x));
      g.lineTo(V + 1, 101); g.closePath(); g.fillStyle = col; g.fill();
      return at;
    };
    const poly = (/** @type {number[]} */ p, /** @type {string} */ col) => {
      g.fillStyle = col; g.beginPath(); g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
      g.closePath(); g.fill();
    };
    const [far, near2, dark] = P.hill,
      haze = blend(far, P.sky[2], 0.5),
      disc = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ r, /** @type {string} */ c) => {
        g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      };
    const cloud = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ s, /** @type {string} */ c) => {
      g.fillStyle = c;
      for (let i = 0; i < 3; i++) {
        const w = s * [1, 0.62, 0.34][i],
          o = s * [0, 0.2, -0.24][i];
        g.beginPath(); g.roundRect(x - w + o, y - i * s * 0.15, w * 2, s * 0.17, s * 0.085); g.fill();
      }
    };
    const pine = (
      /** @type {number} */ x,
      /** @type {number} */ y,
      /** @type {number} */ h,
      /** @type {string} */ c,
      /** @type {string} */ c2,
    ) => {
      for (let i = 0; i < 3; i++) {
        const t = y - h + i * h * 0.24,
          w = h * (0.14 + i * 0.07);
        poly([x, t, x + w, t + h * 0.44, x - w, t + h * 0.44], c);
        poly([x, t, x, t + h * 0.44, x - w, t + h * 0.44], c2);
      }
      poly([x - h * 0.03, y - h * 0.1, x + h * 0.03, y - h * 0.1, x + h * 0.03, y, x - h * 0.03, y], c);
    };
    const shard = (
      /** @type {number} */ x,
      /** @type {number} */ y,
      /** @type {number} */ w,
      /** @type {number} */ h,
      /** @type {number} */ l,
      /** @type {string} */ a,
      /** @type {string} */ b,
      /** @type {string} */ c,
    ) => {
      const tx = x + l;
      poly([x - w, y, tx - w * 0.72, y - h * 0.78, tx, y - h, tx - w * 0.1, y - h * 0.68, x - w * 0.12, y], a);
      poly([x - w * 0.12, y, tx - w * 0.1, y - h * 0.68, tx, y - h, tx + w * 0.62, y - h * 0.7, x + w * 0.6, y], b);
      poly([x + w * 0.6, y, tx + w * 0.62, y - h * 0.7, x + w, y - h * 0.3, x + w, y], c);
    };
    const lite = (/** @type {string} */ c, /** @type {number} */ t) => blend(c, '#fff4dc', t);

    switch (type) {
      case 'molten': {
        hills(64, 9, 0.03, 1, haze, 1);
        const cx = V * 0.64,
          top = 25;
        poly([cx - 46, 84, cx - 8, top + 2, cx - 3, top + 4, cx + 3, top + 3.4, cx + 8, top + 1, cx + 44, 84], far);
        poly([cx + 8, top + 1, cx + 44, 84, cx + 4, 84, cx + 1, 50, cx + 5, 36], blend(far, dark, 0.45));
        for (let i = 0; i < 7; i++)
          disc(cx + sin(i * 1.7) * 4 + i * 2.6, top - 3 - i * 3.5, 3 + i * 1.5, blend(P.sky[1], dark, 0.4, 0.55));
        for (let i = 0; i < 26; i++)
          disc(cx + (q() - 0.5) * 44, top - 6 + q() * 40 - 12, 0.2 + q() * 0.5, blend(P.pop, '#ff5a20', q()));
        g.fillStyle = '#ff6a22'; g.beginPath(); g.moveTo(cx - 6, top + 2.6);
        g.quadraticCurveTo(cx - 1, top + 6, cx + 6, top + 2.2); g.bezierCurveTo(cx + 3, 42, cx - 9, 48, cx - 4, 60);
        g.bezierCurveTo(cx + 2, 70, cx - 18, 74, cx - 13, 86); g.lineTo(cx - 24, 86);
        g.bezierCurveTo(cx - 24, 72, cx - 8, 68, cx - 11, 58); g.bezierCurveTo(cx - 14, 46, cx - 3, 40, cx - 6, top + 2.6);
        g.fill(); g.strokeStyle = P.pop; g.lineWidth = 1.3; g.beginPath(); g.moveTo(cx, top + 5);
        g.bezierCurveTo(cx - 1, 42, cx - 11, 48, cx - 7, 59); g.bezierCurveTo(cx - 4, 69, cx - 21, 74, cx - 18, 86); g.stroke();
        hills(82, 5, 0.05, 2, near2, 1);
        g.lineWidth = 0.8;
        for (let i = 0; i < 6; i++) {
          g.strokeStyle = i & 1 ? '#ff6a22' : P.pop; g.beginPath();
          let x = V * (0.05 + i * 0.18),
            y = 84 + q() * 4;
          g.moveTo(x, y);
          for (let j = 0; j < 5; j++) {
            x += 2 + q() * 5;
            y += (q() - 0.3) * 3.4;
            g.lineTo(x, y);
          }
          g.stroke();
        }
        hills(95, 5, 0.07, 3, dark, 1);
        break;
      }
      case 'barren':
      case 'carbon': {
        if (type === 'carbon') {
          hills(62, 13, 0.035, 1, haze, 1);
          for (let i = 0; i < 9; i++) {
            const x = V * (0.05 + i * 0.12) + q() * 5,
              h = 20 + q() * 34,
              w = 7 + q() * 6;
            poly([x - w, 80, x - w * 0.2, 80 - h, x + w * 0.1, 80 - h * 0.86, x, 80], lite(far, 0.16));
            poly([x - w * 0.2, 80 - h, x + w * 0.1, 80 - h * 0.86, x + w * 1.1, 80, x, 80], near2);
          }
        } else {
          hills(62, 12, 0.025, 1, haze, 1);
          hills(70, 6, 0.03, 2, far);
        }
        const at = hills(79, 4, 0.03, 4, type === 'carbon' ? near2 : near2);
        for (let i = 0; i < 8; i++) {
          const x = V * q(),
            y = at(x) + 3 + q() * 9,
            r = 2.4 + q() * 5;
          g.fillStyle = blend(near2, dark, 0.6); g.beginPath(); g.ellipse(x, y, r, r * 0.3, 0, 0, TAU); g.fill();
          g.strokeStyle = lite(near2, 0.4); g.lineWidth = 0.45; g.beginPath(); g.ellipse(x, y, r, r * 0.3, 0, -0.2, PI * 0.8);
          g.stroke();
        }
        hills(95, 4, 0.05, 5, dark);
        if (type === 'carbon')
          for (let i = 0; i < 13; i++) {
            const x = V * q(),
              y = 72 + q() * 24,
              r = 0.7 + q() * 1.7;
            poly([x, y - r * 1.2, x + r, y, x, y + r * 1.3, x - r, y], blend(P.pop, '#7aa4e8', q() * 0.6));
            poly([x, y - r * 1.2, x, y + r * 1.3, x - r, y], '#ffffff');
            if (r > 1.6) {
              g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 0.25; g.beginPath(); g.moveTo(x - r * 2.6, y);
              g.lineTo(x + r * 2.6, y); g.moveTo(x, y - r * 2.9); g.lineTo(x, y + r * 2.9); g.stroke();
            }
          }
        else {
          const x = V * 0.6,
            y = at(x) + 5;
          g.strokeStyle = lite(near2, 0.7); g.lineWidth = 0.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 13); g.stroke();
          poly([x, y - 13, x + 9, y - 11.6, x + 7, y - 9.8, x + 9, y - 8, x, y - 7], blend('#e8a63e', '#de5476', q()));
          someone(g, x - 5, y + 1, 6.4);
        }
        break;
      }
      case 'desert': {
        hills(66, 5, 0.02, 1, haze);
        for (const [x, w, h] of [
          [V * 0.66, 15, 25],
          [V * 0.86, 9, 17],
          [V * 0.09, 8, 13],
        ]) {
          poly(
            [
              x - w,
              74,
              x - w * 0.8,
              74 - h * 0.7,
              x - w * 0.62,
              74 - h,
              x + w * 0.5,
              74 - h,
              x + w * 0.62,
              74 - h * 0.72,
              x + w,
              74,
            ],
            far,
          );
          poly(
            [x + w * 0.1, 74 - h, x + w * 0.5, 74 - h, x + w * 0.62, 74 - h * 0.72, x + w, 74, x + w * 0.3, 74],
            blend(far, dark, 0.34),
          );
          g.fillStyle = lite(far, 0.22); g.fillRect(x - w * 0.72, 74 - h * 0.62, w * 0.86, h * 0.07);
          g.fillRect(x - w * 0.84, 74 - h * 0.36, w * 1.06, h * 0.05);
        }
        for (let i = 0; i < 4; i++) {
          const y = 73 + i * 7.5,
            a = i * 1.9 + odd,
            c = blend(far, near2, i / 3),
            pk = (/** @type {number} */ x) => y - 4.6 * pow(abs(sin(x * 0.034 + a)), 0.8) * (1 + i * 0.2);
          g.beginPath(); g.moveTo(-1, 101);
          for (let x = -1; x <= V + 1; x++) g.lineTo(x, pk(x));
          g.lineTo(V + 1, 101); g.fillStyle = i === 3 ? near2 : c; g.fill(); g.save(); g.clip();
          g.strokeStyle = blend(near2, dark, 0.35 + i * 0.1, 0.5); g.lineWidth = 0.4;
          for (let j = 1; j < 5; j++) {
            g.beginPath();
            for (let x = -1; x <= V + 1; x += 2) g.lineTo(x, pk(x) + j * 1.9 + sin(x * 0.2 + j) * 0.3);
            g.stroke();
          }
          g.restore();
        }
        hills(98, 3, 0.03, 7, dark);
        const cx = V * 0.13,
          c = dark;
        g.strokeStyle = c; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, 99); g.lineTo(cx, 72); g.moveTo(cx, 86);
        g.quadraticCurveTo(cx - 6.5, 86, cx - 6.5, 78); g.moveTo(cx, 90); g.quadraticCurveTo(cx + 6.5, 90, cx + 6.5, 80);
        g.stroke();
        disc(cx, 70.4, 1.2, P.pop);
        g.fillStyle = dark;
        for (let i = 0; i < 4; i++) {
          const x = V * 0.46 + i * 6,
            y = 79.5 + i * 0.5;
          g.beginPath(); g.ellipse(x, y - 3, 1.9, 1.1, 0, 0, TAU); g.fill(); g.fillRect(x - 1.5, y - 2.6, 0.4, 2.8);
          g.fillRect(x + 1.1, y - 2.6, 0.4, 2.8);
          poly([x + 1.4, y - 3.4, x + 2.8, y - 5.2, x + 3.4, y - 4.8, x + 1.9, y - 2.4], dark);
          disc(x - 0.2, y - 4.3, 0.8, i % 2 ? P.pop : '#de5476');
        }
        break; // a caravan, going somewhere
      }
      case 'terran':
      case 'tundra': {
        const cold = type === 'tundra';
        if (cold) curtains();
        else
          for (let i = 0; i < 5; i++)
            cloud(V * (0.06 + i * 0.23), 14 + ((i * 17) % 32), 6 + (i % 3) * 3, blend(P.sky[2], '#ffffff', 0.5, 0.75));
        const pk = (/** @type {number} */ x, /** @type {number} */ w, /** @type {number} */ h) => {
          poly([x - w, 74, x, 74 - h, x + w * 0.9, 74], haze);
          poly([x, 74 - h, x + w * 0.9, 74, x + w * 0.14, 74, x - w * 0.08, 74 - h * 0.5], blend(far, P.sky[1], 0.4));
          poly(
            [
              x,
              74 - h,
              x + w * 0.3,
              74 - h * 0.66,
              x + w * 0.12,
              74 - h * 0.72,
              x + w * 0.02,
              74 - h * 0.6,
              x - w * 0.12,
              74 - h * 0.7,
              x - w * 0.31,
              74 - h * 0.69,
            ],
            '#fff9ee',
          );
        };
        pk(V * 0.72, 26, 35);
        pk(V * 0.88, 22, 25);
        pk(V * 0.54, 19, 21);
        hills(72, 5, 0.022, 1, far);
        for (let i = 0; i < 30; i++) {
          const x = V * (0.44 + 0.58 * q());
          pine(x, 74.5 + q() * 3, 5 + q() * 3, blend(near2, far, 0.25), near2);
        }
        g.fillStyle = blend(P.sky[2], P.sky[1], 0.4); g.beginPath(); g.ellipse(V * 0.36, 84, V * 0.34, 6.4, 0, 0, TAU); g.fill();
        g.fillStyle = css(mixRgb(hot, tint, 0.3), 0.7);
        for (let i = 0; i < 6; i++) g.fillRect(sx - 6 + i * 0.7 + (i & 1), 79.4 + i * 1.7, 12 - i * 1.5, 0.6);
        hills(88, 5, 0.026, 3, near2);
        hills(97, 4, 0.03, 4, dark);
        for (const [x, h] of [
          [0.05, 34],
          [0.13, 25],
          [0.95, 38],
          [0.87, 26],
          [0.2, 16],
        ])
          pine(V * x, 99, h, cold ? blend(dark, near2, 0.4) : blend(dark, near2, 0.3), dark);
        if (cold) for (let i = 0; i < 60; i++) disc(V * q(), 100 * q(), 0.2 + q() * 0.32, 'rgba(255,255,255,0.8)');
        else {
          g.strokeStyle = dark; g.lineWidth = 0.55;
          for (let i = 0; i < 5; i++) {
            const x = V * 0.42 + i * 5 + (i & 1) * 2,
              y = 31 - (i % 3) * 3;
            g.beginPath(); g.moveTo(x - 2, y - 0.9); g.quadraticCurveTo(x - 0.8, y - 1.5, x, y);
            g.quadraticCurveTo(x + 0.8, y - 1.5, x + 2, y - 0.9); g.stroke();
          }
        }
        break;
      }
      case 'ocean': {
        for (let i = 0; i < 4; i++)
          cloud(V * (0.1 + i * 0.29), 15 + ((i * 13) % 26), 7 + (i % 2) * 5, blend(P.sky[2], '#ffffff', 0.5, 0.8));
        g.fillStyle = far; g.fillRect(0, 62, V, 40); g.fillStyle = css(mixRgb(hot, tint, 0.3), 0.75);
        for (let i = 0; i < 7; i++) {
          const w = sr * 1.7 * (1 - i * 0.1) * (i & 1 ? 0.7 : 1);
          g.fillRect(sx - w / 2, 63.5 + i * 2, w, 0.7);
        }
        const ix = V * 0.74;
        poly([ix - 21, 66, ix - 11, 60, ix - 1, 57.5, ix + 11, 59.6, ix + 20, 66], '#e9cf98');
        g.fillStyle = near2; g.beginPath(); g.ellipse(ix, 66, 24, 1.5, 0, 0, TAU); g.fill();
        for (const [dx, h, l] of [
          [-4, 25, -6],
          [4, 19, 6],
        ]) {
          const bx = ix + dx,
            ty = 59 - h,
            tx = bx + l;
          g.strokeStyle = '#4a3428'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(bx, 60);
          g.quadraticCurveTo(bx - l * 0.2, 59 - h * 0.6, tx, ty); g.stroke(); g.strokeStyle = '#1b5a4a';
          for (let i = 0; i < 7; i++) {
            const a = PI * (1.02 + i * 0.16),
              e = 9 - abs(i - 3) * 0.4;
            g.lineWidth = 1.5; g.beginPath(); g.moveTo(tx, ty);
            g.quadraticCurveTo(tx + cos(a) * e * 0.6, ty + sin(a) * e * 0.72 - 1, tx + cos(a) * e, ty + sin(a) * e * 0.36 + 3);
            g.stroke();
          }
          disc(tx - 0.6, ty + 1.2, 0.9, '#7a4a2a');
          disc(tx + 1, ty + 1.4, 0.9, '#7a4a2a');
        }
        for (let j = 0; j < 6; j++) {
          const R = 4.6 + j * 1.6,
            y = 74 + j * 6.4,
            c = blend(far, dark, (j + 1) / 6);
          for (let i = -1; i < V / (R * 1.9) + 1; i++) {
            const x = (i + (j & 1) * 0.5) * R * 1.9;
            disc(x, y, R, c);
            g.strokeStyle = blend(far, '#d6f2f0', 0.5 - j * 0.06, 0.75);
            for (let k = 0; k < 3; k++) {
              g.lineWidth = 0.55; g.beginPath(); g.arc(x, y, R * (0.92 - k * 0.27), PI, TAU); g.stroke();
            }
          }
          g.fillStyle = c; g.fillRect(0, y, V, 30);
        }
        const wx = V * 0.4,
          wy = 79;
        g.save(); g.translate(wx, wy); g.rotate(-0.12); g.fillStyle = '#12304a'; g.beginPath(); g.moveTo(-13, 3);
        g.bezierCurveTo(-13, -10, 4, -12, 11, 0); g.lineTo(12, 5); g.lineTo(-13, 5); g.closePath(); g.fill();
        g.fillStyle = '#e9dcc0'; g.beginPath(); g.moveTo(-13, 2); g.quadraticCurveTo(-6, 1, -1, 5); g.lineTo(-13, 5);
        g.closePath(); g.fill();
        disc(-8, -1.8, 0.7, '#fff');
        g.strokeStyle = '#fff9ee'; g.lineWidth = 0.7;
        for (const s of [-1, 0, 1]) {
          g.beginPath(); g.moveTo(-3, -8.6); g.quadraticCurveTo(-3 + s * 2, -15, -3 + s * 5, -13 - (s ? 0 : 3)); g.stroke();
        }
        g.restore(); g.fillStyle = blend(far, dark, 0.45); g.fillRect(wx - 16, wy + 3.4, 32, 2.4);
        {
          const sxx = V * 0.13;
          poly([sxx - 5, 65, sxx + 5, 65, sxx + 3.4, 67.6, sxx - 3.4, 67.6], '#7a3a2c');
          poly([sxx - 0.3, 64, sxx - 0.3, 53, sxx + 5, 63.4], '#fff6e2');
          poly([sxx - 1, 64, sxx - 1, 55, sxx - 4.4, 63.4], blend(P.pop, '#de5476', 0.5));
        }
        break;
      }
      case 'jungle': {
        hills(58, 7, 0.02, 1, haze);
        const cx = V * 0.66;
        for (let i = 0; i < 6; i++) {
          const w = 23 - i * 3.6,
            y = 70 - i * 6.2;
          g.fillStyle = blend(near2, '#d8cc92', 0.62); g.fillRect(cx - w, y - 6.2, w * 2, 6.3);
          g.fillStyle = blend(near2, '#d8cc92', 0.2); g.fillRect(cx + w * 0.2, y - 6.2, w * 0.8, 6.3);
          g.fillStyle = blend('#d8cc92', '#fff4d0', 0.6); g.fillRect(cx - w, y - 6.2, w * 2, 0.7);
        }
        g.fillStyle = dark; g.fillRect(cx - 2.4, 33 - 0.6, 4.8, 6); g.fillStyle = '#f0e4b4';
        for (let i = 0; i < 18; i++) g.fillRect(cx - 3.4, 38.6 + i * 1.75, 6.8, 0.8);
        glow(g, [255, 190, 110], cx, 36, 14, 0.8, 3);
        g.fillStyle = 'rgba(250,240,190,0.22)';
        for (let i = 0; i < 3; i++) {
          g.beginPath(); g.ellipse(V * (0.3 + i * 0.3), 66 + i * 4, V * 0.34, 2.4, 0, 0, TAU); g.fill();
        }
        const crown = (/** @type {number} */ y, /** @type {string} */ c, /** @type {string} */ c2, /** @type {number} */ s) => {
          for (let i = 0; i < V / (s * 1.1) + 2; i++) {
            const x = i * s * 1.1 + (q() - 0.5) * 3,
              yy = y + (q() - 0.5) * 6;
            disc(x, yy, s, c);
            g.fillStyle = c2; g.beginPath(); g.arc(x - s * 0.16, yy - s * 0.16, s * 0.7, PI * 0.9, PI * 1.7); g.fill();
          }
          g.fillStyle = c; g.fillRect(0, y, V, 60);
        };
        crown(77, far, lite(far, 0.16), 6);
        crown(88, near2, blend(near2, far, 0.5), 7.5);
        hills(97, 3, 0.05, 5, dark);
        const leaf = (
          /** @type {number} */ x,
          /** @type {number} */ y,
          /** @type {number} */ a,
          /** @type {number} */ l,
          /** @type {string} */ c,
        ) => {
          g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; g.beginPath(); g.moveTo(0, 0);
          g.bezierCurveTo(l * 0.2, -l * 0.24, l * 0.72, -l * 0.22, l, 0);
          g.bezierCurveTo(l * 0.72, l * 0.22, l * 0.2, l * 0.24, 0, 0); g.fill(); g.strokeStyle = blend(dark, far, 0.6);
          g.lineWidth = 0.5; g.beginPath(); g.moveTo(1, 0); g.lineTo(l * 0.94, 0);
          for (let i = 1; i < 6; i++)
            for (const s of [-1, 1]) {
              g.moveTo(i * l * 0.15, 0); g.lineTo(i * l * 0.15 + l * 0.1, s * l * 0.13);
            }
          g.stroke(); g.restore();
        };
        for (let i = 0; i < 5; i++) {
          leaf(-2, 102, -1.45 + i * 0.3, 40 - i * 4, i & 1 ? dark : blend(dark, near2, 0.45));
          leaf(V + 2, 102, -1.7 - i * 0.3, 36 - i * 3, i & 1 ? blend(dark, near2, 0.45) : dark);
        }
        for (const [x, y] of [
          [V * 0.2, 88],
          [V * 0.27, 93],
          [V * 0.8, 91],
        ]) {
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * TAU;
            disc(x + cos(a) * 1.8, y + sin(a) * 1.8, 1.5, P.pop);
          }
          disc(x, y, 1.2, '#fff0b8');
        }
        break;
      }
      case 'ice': {
        curtains();
        hills(64, 6, 0.03, 1, haze, 1);
        g.fillStyle = blend(P.sky[1], P.sky[2], 0.35); g.fillRect(0, 70, V, 31);
        const berg = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h) => {
          poly([x - w, y, x - w * 0.6, y - h * 0.66, x - w * 0.16, y - h, x + w * 0.1, y - h * 0.5, x, y], '#f4fdff');
          poly(
            [x - w * 0.16, y - h, x + w * 0.3, y - h * 0.8, x + w * 0.66, y - h * 0.36, x + w, y, x, y, x + w * 0.1, y - h * 0.5],
            far,
          );
          poly([x + w * 0.3, y - h * 0.8, x + w * 0.66, y - h * 0.36, x + w, y, x + w * 0.42, y], near2);
          g.fillStyle = 'rgba(255,255,255,0.3)';
          for (let i = 0; i < 5; i++) g.fillRect(x - w * (0.9 - i * 0.16), y + 1 + i * 1.6, w * (1.8 - i * 0.32), 0.6);
        };
        berg(V * 0.68, 75, 21, 38);
        berg(V * 0.9, 78, 14, 22);
        berg(V * 0.1, 77, 13, 17);
        berg(V * 0.4, 81, 9, 11);
        g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 0.45;
        for (let i = 0; i < 9; i++) {
          let x = V * q(),
            y = 84 + q() * 14;
          g.beginPath(); g.moveTo(x, y);
          for (let j = 0; j < 5; j++) {
            x += 3 + q() * 5;
            y += (q() - 0.5) * 4;
            g.lineTo(x, y);
            if (q() < 0.4) {
              g.lineTo(x + 2, y + 3 * (q() - 0.5)); g.moveTo(x, y);
            }
          }
          g.stroke();
        }
        for (const [x, y, s] of [
          [V * 0.5, 90, 1],
          [V * 0.55, 91.5, 0.8],
          [V * 0.46, 92, 0.62],
        ]) {
          g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = '#16283e'; g.beginPath();
          g.ellipse(0, -4, 2.5, 4.2, 0, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath();
          g.ellipse(0.5, -3.4, 1.5, 3, 0, 0, TAU); g.fill();
          disc(0.6, -7.6, 1.7, '#16283e');
          disc(1.1, -7.9, 0.3, '#fff');
          poly([1.9, -7.7, 3.7, -7.2, 1.9, -6.8], '#ffab4a');
          g.restore();
        }
        hills(100, 3, 0.04, 6, '#ffffff');
        break; // the locals
      }
      case 'toxic': {
        g.lineCap = 'round';
        for (let i = 0; i < 9; i++) {
          g.strokeStyle = blend(P.sky[2], P.sky[1], (i % 3) * 0.3, 0.4); g.lineWidth = 1 + (i % 3); g.beginPath();
          for (let x = 0; x <= V; x += 3) {
            const y = 8 + i * 5 + sin(x * 0.05 + i) * 3;
            if (x) g.lineTo(x, y);
            else g.moveTo(x, y);
          }
          g.stroke();
        }
        hills(68, 6, 0.024, 1, haze);
        const shroom = (
          /** @type {number} */ x,
          /** @type {number} */ y,
          /** @type {number} */ h,
          /** @type {number} */ w,
          /** @type {string} */ c,
          /** @type {string} */ c2,
        ) => {
          g.fillStyle = c2; g.beginPath(); g.moveTo(x - w * 0.16, y);
          g.quadraticCurveTo(x - w * 0.07, y - h * 0.5, x - w * 0.1, y - h); g.lineTo(x + w * 0.1, y - h);
          g.quadraticCurveTo(x + w * 0.07, y - h * 0.5, x + w * 0.2, y); g.fill(); g.fillStyle = blend(c, dark, 0.5);
          g.beginPath(); g.ellipse(x, y - h, w * 0.9, w * 0.15, 0, 0, TAU); g.fill(); g.fillStyle = c; g.beginPath();
          g.moveTo(x - w, y - h); g.bezierCurveTo(x - w * 0.9, y - h - w * 0.92, x + w * 0.9, y - h - w * 0.92, x + w, y - h);
          g.quadraticCurveTo(x, y - h - w * 0.2, x - w, y - h); g.fill();
          for (let i = 0; i < 5; i++)
            disc(x + (i - 2) * w * 0.32, y - h - w * (0.38 - abs(i - 2) * 0.09), w * (0.09 - abs(i - 2) * 0.014), P.pop);
        };
        shroom(V * 0.67, 80, 34, 17, far, blend(far, near2, 0.5));
        shroom(V * 0.88, 80, 21, 12, blend(far, near2, 0.3), near2);
        shroom(V * 0.5, 79, 15, 8, far, near2);
        const at = hills(80, 4, 0.03, 3, near2);
        for (let i = 0; i < 5; i++) {
          const x = V * (0.1 + i * 0.2),
            y = at(x) + 7 + (i % 2) * 4,
            w = 7 + q() * 6;
          g.fillStyle = P.pop; g.beginPath(); g.ellipse(x, y, w, w * 0.2, 0, 0, TAU); g.fill();
          g.fillStyle = blend(P.pop, P.sky[1], 0.55); g.beginPath(); g.ellipse(x, y + 0.4, w * 0.8, w * 0.13, 0, 0, TAU);
          g.fill();
          for (let k = 0; k < 4; k++) {
            g.strokeStyle = blend(P.pop, '#ffffff', 0.4, 0.85); g.lineWidth = 0.4; g.beginPath();
            g.arc(x + (q() - 0.5) * w, y - 2 - q() * 13, 0.6 + q() * 1.3, 0, TAU); g.stroke();
          }
        }
        shroom(V * 0.12, 99, 17, 10, blend(near2, dark, 0.5), dark);
        hills(97, 3, 0.06, 5, dark);
        break;
      }
      case 'crystal': {
        hills(66, 9, 0.03, 1, haze, 1);
        const a = '#ffe6fb',
          b = far,
          c = near2,
          set = [
            [0.6, 80, 6, 46, -5],
            [0.68, 82, 8, 58, 3],
            [0.77, 82, 6, 38, 9],
            [0.9, 84, 5, 28, 7],
            [0.5, 82, 4.5, 24, -7],
            [0.33, 83, 4, 17, -3],
            [0.06, 86, 6, 30, -4],
          ];
        for (const [x, y, w, h, l] of set) {
          shard(V * x, y, w, h, l, blend(a, P.sky[2], 0.3), b, c);
        }
        glow(g, [255, 210, 255], V * 0.68 + 1, 28, 26, 0.55, 3);
        hills(83, 4, 0.03, 3, near2);
        for (let i = 0; i < 16; i++) shard(V * q(), 87 + q() * 10, 1 + q() * 1.6, 4 + q() * 7, (q() - 0.5) * 4, a, far, near2);
        hills(97, 3, 0.05, 5, dark);
        g.strokeStyle = '#ffffff'; g.lineWidth = 0.4;
        for (let i = 0; i < 9; i++) {
          const x = V * (0.3 + q() * 0.66),
            y = 24 + q() * 56,
            s = 1 + q() * 2.4;
          g.beginPath(); g.moveTo(x - s, y); g.lineTo(x + s, y); g.moveTo(x, y - s * 1.5); g.lineTo(x, y + s * 1.5); g.stroke();
        }
        break;
      }
      default: {
        const big = type === 'gas' || type === 'icegiant',
          px = V * (tall ? 0.62 : 0.6),
          py = big ? 78 : 60,
          pr = type === 'belt' ? min(56, V * 0.5) : big ? (body.ring ? 34 : 46) * (tall ? 0.8 : 1) : tall ? 24 : 30;
        if (!big) {
          g.fillStyle = far; g.beginPath(); g.arc(V * 0.5, 100 + V * 0.86, V, 0, TAU); g.fill(); g.fillStyle = near2;
          g.beginPath(); g.arc(V * 0.52, 107 + V * 0.86, V, 0, TAU); g.fill();
          if (type === 'station') for (let i = 0; i < 46; i++) disc(V * q(), 92 + q() * 8, 0.25 + q() * 0.3, P.pop);
        }
        drawPlanet(g, body, px, py, pr, 0.3, atan2(sy - py, sx - px), 1, 0, true);
        if (type === 'belt')
          for (const [x, y, r] of [
            [0.08, 92, 17],
            [0.93, 95, 20],
            [0.36, 99, 9],
          ]) {
            const n = 9,
              a0 = q() * TAU,
              rr = Array.from({ length: n }, () => 0.8 + q() * 0.3),
              at = (/** @type {number} */ i, /** @type {number} */ k) => [
                V * x + cos(a0 + (i / n) * TAU) * r * rr[(i + n) % n] * k,
                y + sin(a0 + (i / n) * TAU) * r * rr[(i + n) % n] * k,
              ];
            poly(Array.from({ length: n }, (_, i) => at(i, 1)).flat(), near2);
            for (let i = 0; i < n; i++) {
              const [mx, my] = at(i, 0.42),
                [ex, ey] = at(i, 1),
                [fx, fy] = at(i + 1, 1),
                [nx, ny] = at(i + 1, 0.42),
                f = 0.5 - 0.5 * cos(a0 + ((i + 0.5) / n) * TAU - atan2(sy - y, sx - V * x) + PI);
              poly([mx, my, ex, ey, fx, fy, nx, ny], css(mixRgb(rgb(dark), mixRgb(rgb(far), [255, 236, 206], 0.4), f * f)));
            }
            poly(Array.from({ length: n }, (_, i) => at(i, 0.42)).flat(), blend(near2, far, 0.6));
          }
        if (big) {
          g.save(); g.translate(V * 0.2, 74); g.fillStyle = '#de5476'; g.beginPath(); g.moveTo(0, 8);
          g.bezierCurveTo(-3, 4, -8, 1, -8, -5); g.bezierCurveTo(-8, -15, 8, -15, 8, -5); g.bezierCurveTo(8, 1, 3, 4, 0, 8);
          g.fill(); g.fillStyle = '#ffe2b0'; g.beginPath(); g.moveTo(0, 8); g.bezierCurveTo(-1.4, 4, -3.4, 1, -3.4, -5);
          g.bezierCurveTo(-3.4, -14, 3.4, -14, 3.4, -5); g.bezierCurveTo(3.4, 1, 1.4, 4, 0, 8); g.fill();
          g.strokeStyle = '#ffe2b0'; g.lineWidth = 0.35; g.beginPath(); g.moveTo(-1.6, 6); g.lineTo(-1.4, 11); g.moveTo(1.6, 6);
          g.lineTo(1.4, 11); g.stroke(); g.fillStyle = '#5a3826'; g.fillRect(-2, 10.6, 4, 2.8); g.restore();
          for (let i = 0; i < 5; i++)
            cloud(
              V * (0.02 + i * 0.25),
              93 + (i % 2) * 5,
              13 + (i % 3) * 4,
              blend(P.sky[2], '#fff0dc', 0.35 + 0.2 * (i % 2), 0.85),
            );
        } // balloons are how one visits
      }
    }
    // someone else is already leaving
    {
      const hull = /** @type {HullId} */ (['sparrow', 'courier', 'liner', 'pathfinder'][floor(q() * 4)]),
        x = V * (tall ? 0.58 : 0.5),
        y = tall ? 36 : 21,
        a = -0.36,
        s = 13;
      const tr = g.createLinearGradient(x - cos(a) * 46, y - sin(a) * 46, x, y);
      tr.addColorStop(0, 'rgba(255,248,230,0)');
      tr.addColorStop(1, 'rgba(255,248,230,0.85)');
      g.fillStyle = tr; g.beginPath(); g.moveTo(x - cos(a) * 48, y - sin(a) * 48);
      g.lineTo(x - cos(a) * 6 + sin(a) * 0.9, y - sin(a) * 6 - cos(a) * 0.9);
      g.lineTo(x - cos(a) * 6 - sin(a) * 0.9, y - sin(a) * 6 + cos(a) * 0.9); g.closePath(); g.fill();
      ship(g, hull, x, y, s, a, HUES[sys.owner] === undefined ? 210 : HUES[sys.owner], 400, 0.8);
    }

    function curtains() {
      for (let j = 0; j < 3; j++) {
        const c = rgb(['#6ff0c0', '#7ab8ff', '#c89cff'][j]);
        for (let x = 0; x < V; x += 0.8) {
          const y = 14 + j * 7 + sin(x * 0.045 + j * 2 + odd) * 7 + noise(x * 0.06, j, odd) * 5,
            h = 14 + noise(x * 0.3, j + 9, odd) * 8,
            gr = g.createLinearGradient(0, y - h, 0, y + 3);
          gr.addColorStop(0, css(c, 0));
          gr.addColorStop(0.8, css(c, 0.26 - j * 0.05));
          gr.addColorStop(1, css(c, 0));
          g.fillStyle = gr; g.fillRect(x, y - h, 0.85, h + 3);
        }
      }
    }
  }

  // =================================================================== the API

  /** Forget everything drawn so far; it all grows back on demand. */
  function clear() {
    for (const shelf of [glows, texSmall, texMid, texFine, worlds, lamps, rockSets, pets, miens, clouds]) shelf.clear();
    for (const shelf of [lenses, starSlots, paths, plates]) shelf.clear();
    frayMap = null;
  }

  let able = 0;
  /** Is there a real canvas here? Under Node or a stub DOM every drawing is a quiet no-op. */
  function canPaint() {
    if (!able) {
      able = -1;
      if (typeof document !== 'undefined' && typeof Path2D !== 'undefined') {
        const g = pen(sheet(2, 2));
        if (g && g.createLinearGradient(0, 0, 0, 1) && g.getImageData(0, 0, 1, 1)) able = 1;
      }
    }
    return able > 0;
  }
  /** @template {(...a: any[]) => void} F @param {F} f @returns {F} */
  const safely = f =>
    /** @type {F} */ (
      (...a) => {
        if (canPaint()) f(...a);
      }
    );

  return {
    planet: safely(planet),
    star: safely(star),
    ship: safely(ship),
    craft: safely(craft),
    critter: safely(critter),
    portrait: safely(portrait),
    site: safely(site),
    tapestry: safely(tapestry),
    postcard: safely(postcard),
    nebula: (seed, hue, size) => (canPaint() ? nebula(seed, hue, size) : sheet(1, 1)),
    clear,
  };
})();

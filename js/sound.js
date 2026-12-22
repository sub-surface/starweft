// @ts-check
/* STARWEFT js/sound.js: everything you hear, synthesized. No assets.

   sfx bus   --+
   music bus --+--> master --> compressor --> ceiling --> speakers

   The score is a slow loom. Each run's seed picks a key, a home mode and a short
   theme; four voices move between chords by the smallest steps they can, in
   phrases of three to five chords with real silence between them. The scale you
   are looking at picks who plays over the pads: far bells in the galaxy, a felt
   harp in a system, a music box at a planet. All of them, and most cues, draw on
   the same key, chord and theme, so a sale or a docking lands inside the music.

   Fray pulls the strings out of tune, drops voices and lets breath in. Joy moves
   the mode toward the bright end. Battle adds felt toms. Pausing puts the whole
   band behind a door.

   Musical choices come from mood().seed, never Math.random. Without an
   AudioContext, and until unlock(), every call is a safe no-op. */

const Sound = (() => {
  'use strict';

  /** @typedef {Parameters<SoundApi['mood']>[0]} Mood */
  /** One cue or note under construction: when it starts, where it plays, when it is over.
   *  @typedef {{ t: number, out: AudioNode, end: number, alive: number, nodes: AudioNode[], root?: Kit }} Kit */
  /** @typedef {{ at?: number, v?: number, a?: number, h?: number, d?: number }} Shape  at/attack/hold/decay in seconds */
  /** env: a drawn volume curve, used instead of the attack and decay but over the same total time.
   *  @typedef {Shape & { f: number, to?: number, by?: number, path?: Float32Array<ArrayBuffer>, env?: Float32Array<ArrayBuffer>, wave?: OscillatorType | PeriodicWave, cents?: number, lp?: number, lpTo?: number }} Tone */
  /** @typedef {Shape & { f: number, to?: number, q?: number, type?: BiquadFilterType }} Noise */
  /** @typedef {{ step: number, midi: number, v: number }} Note */
  /** trim: calibrated level. gap: seconds before it may sound again. rank 0 gives way when it is busy.
   *  wet: reverb send. hall: the long reverb instead of the small room. dip: seconds the music leans back.
   *  @typedef {{ trim: number, gap: number, rank: 0 | 1, wet: number, hall?: boolean, dip?: number, play: (k: Kit, n: number) => void }} CueDef */

  /** @typedef {{
   *   ctx: BaseAudioContext, sfx: GainNode, music: GainNode, master: GainNode, dip: GainNode, duck: GainNode, door: BiquadFilterNode,
   *   pads: GainNode, bells: GainNode, harp: GainNode, box: GainNode, pulse: GainNode, breath: GainNode,
   *   room: AudioNode, hall: AudioNode, scoreHall: AudioNode, noise: AudioBuffer, yarn: PeriodicWave, reed: PeriodicWave
   * }} Rig */

  /** @type {Rig} */
  let rig;
  let ready = false; // the graph exists
  let refused = false; // the browser would not give us one
  let woken = 0; // wall clock of the last unlock, ms

  /** @type {Mood} */
  let mood = { scale: 'galaxy', fray: 0, battle: false, joy: 0, paused: false, seed: 1 };
  const volumes = { music: 0.6, sfx: 0.8 };
  /** Slider 0..1 to gain: bent so the middle of the slider sounds like the middle. */
  const fader = (/** @type {number} */ x) => x ** 1.5;
  const SCORE_LEVEL = 0.13; // the band plays in the next room

  // -------------------------------------------------------------------- numbers

  const mod = (/** @type {number} */ a, /** @type {number} */ n) => ((a % n) + n) % n;
  const unit = (/** @type {number} */ x) => (x > 0 ? (x < 1 ? x : 1) : 0); // NaN lands on 0
  const hz = (/** @type {number} */ midi) => 440 * 2 ** ((midi - 69) / 12);

  /** @param {number} seed */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = Math.imul(a ^ (a >>> 15), a | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** The nth playing of a cue differs from the last, the same way every time. 0..1. */
  const vary = (/** @type {number} */ n, /** @type {number} */ salt) => rng(Math.imul(n + 1, 7919) + salt * 104729)();
  /** The same thing as a pitch factor within +-amount. */
  const near = (/** @type {number} */ n, /** @type {number} */ salt, /** @type {number} */ amount) =>
    1 + (vary(n, salt) * 2 - 1) * amount;

  /** Smooth pitch line through [position 0..1, Hz] points.
   *  @param {Array<[number, number]>} points */
  function line(points, size = 128) {
    const out = new Float32Array(size);
    for (let i = 0, p = 0; i < size; i++) {
      const x = i / (size - 1);
      while (p < points.length - 2 && x > points[p + 1][0]) p++;
      const [x0, y0] = points[p],
        [x1, y1] = points[p + 1];
      const u = (1 - Math.cos(Math.PI * unit((x - x0) / (x1 - x0)))) / 2;
      out[i] = y0 * (y1 / y0) ** u;
    }
    return out;
  }

  // ------------------------------------------------------------- building blocks

  /** @param {AudioNode} dest @param {number} t @param {number} gain
   *  @param {number} [pan] @param {AudioNode} [wetBus] @param {number} [wet] @returns {Kit} */
  function kit(dest, t, gain, pan = 0, wetBus, wet = 0) {
    const { ctx } = rig;
    const out = ctx.createGain();
    out.gain.value = gain;
    /** @type {AudioNode[]} */
    const nodes = [out];
    /** @type {AudioNode} */
    let last = out;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      last = last.connect(p);
      nodes.push(p);
    }
    last.connect(dest);
    if (wetBus && wet > 0) {
      const send = ctx.createGain();
      send.gain.value = wet;
      last.connect(send).connect(wetBus);
      nodes.push(send);
    }
    return { t, out, end: t, alive: 0, nodes };
  }

  /** Runs a source and unplugs the whole kit after its last one ends.
   *  @param {Kit} k @param {AudioScheduledSourceNode} src @param {number} from @param {number} to */
  function run(k, src, from, to) {
    const owner = k.root || k;
    owner.alive++;
    owner.end = Math.max(owner.end, to);
    src.onended = () => {
      src.disconnect();
      if (--owner.alive === 0) for (const node of owner.nodes) node.disconnect();
    };
    src.start(from);
    src.stop(to);
  }

  /** Attack, hold, decay, and always a true zero at the end so nothing clicks.
   *  @param {AudioParam} p @param {number} t @param {Shape} o @returns {number} end time */
  function shape(p, t, { v = 0.5, a = 0.003, h = 0, d = 0.2 }) {
    p.setValueAtTime(0, t); p.linearRampToValueAtTime(v, t + a);
    if (h > 0) p.setValueAtTime(v, t + a + h);
    p.exponentialRampToValueAtTime(v * 0.001, t + a + h + d); p.linearRampToValueAtTime(0, t + a + h + d + 0.008);
    return t + a + h + d + 0.01;
  }

  /** @param {Kit} k @param {Tone} o */
  function tone(k, o) {
    const { ctx } = rig;
    const t = k.t + (o.at || 0);
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const v = o.v || 0.5;
    const end = o.env ? t + (o.a || 0) + (o.h || 0) + (o.d || 0) : shape(amp.gain, t, o);
    if (o.env) {
      amp.gain.value = 0;
      amp.gain.setValueCurveAtTime(
        o.env.map(x => x * v),
        t,
        end - t,
      );
    }
    if (typeof o.wave === 'object') osc.setPeriodicWave(o.wave);
    else osc.type = o.wave || 'sine';
    if (o.path) osc.frequency.setValueCurveAtTime(o.path, t, end - t);
    else {
      osc.frequency.setValueAtTime(o.f, t);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, o.by ? t + o.by : end);
    }
    if (o.cents) osc.detune.value = o.cents;
    /** @type {AudioNode} */
    let node = osc;
    if (o.lp) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(o.lp, t);
      if (o.lpTo) lp.frequency.exponentialRampToValueAtTime(o.lpTo, end);
      node = node.connect(lp);
    }
    node.connect(amp).connect(k.out);
    run(k, osc, t, end);
    return osc;
  }

  let grain = 0;
  /** Filtered noise: felt, paper, steam, breath.
   *  @param {Kit} k @param {Noise} o */
  function noise(k, o) {
    const { ctx } = rig;
    const t = k.t + (o.at || 0);
    const src = ctx.createBufferSource();
    const band = ctx.createBiquadFilter();
    const amp = ctx.createGain();
    const end = shape(amp.gain, t, o);
    src.buffer = rig.noise;
    src.loop = true;
    src.loopStart = grain = (grain + 0.3819) % 1; // a different patch of cloth each time
    band.type = o.type || 'bandpass';
    band.Q.value = o.q || 0.8;
    band.frequency.setValueAtTime(o.f, t);
    if (o.to) band.frequency.exponentialRampToValueAtTime(o.to, end);
    src.connect(band).connect(amp).connect(k.out);
    run(k, src, t, end);
  }

  /** A child of k whose level trembles: purrs, rasps, shimmers.
   *  @param {Kit} k @param {number} rate @param {number} depth 0..1 @param {number} at @param {number} dur @returns {Kit} */
  function tremble(k, rate, depth, at, dur) {
    const { ctx } = rig;
    const lfo = ctx.createOscillator();
    const swing = ctx.createGain();
    const out = ctx.createGain();
    lfo.frequency.value = rate;
    swing.gain.value = depth / 2;
    out.gain.value = 1 - depth / 2;
    lfo.connect(swing).connect(out.gain);
    out.connect(k.out);
    run(k, lfo, k.t + at, k.t + at + dur);
    return { ...k, out, root: k.root || k };
  }

  /** Vibrato that arrives late, the way a singer does it.
   *  @param {Kit} k @param {OscillatorNode} osc @param {number} rate @param {number} cents @param {number} at @param {number} dur */
  function vibrato(k, osc, rate, cents, at, dur) {
    const lfo = rig.ctx.createOscillator();
    const depth = rig.ctx.createGain();
    const t = k.t + at;
    lfo.frequency.value = rate;
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(cents, t + dur * 0.6);
    lfo.connect(depth).connect(osc.detune);
    run(k, lfo, t, t + dur);
  }

  // ---------------------------------------------------------------- instruments

  /** Felt mallet or a heavy object set down: a falling sine under a puff of cloth.
   *  @param {Kit} k @param {number} at @param {number} from @param {number} to @param {number} d @param {number} v */
  function thump(k, at, from, to, d, v) {
    tone(k, { f: from, to, by: d * 0.45, at, d, v, a: 0.002 });
    tone(k, { f: from * 2.1, to: to * 2, at, d: d * 0.4, v: v * 0.25, a: 0.002 }); // audible on small speakers
    noise(k, { f: 700, type: 'lowpass', at, d: 0.03, v: v * 0.5, a: 0.001 });
  }

  /** Plucked string damped with felt.
   *  @param {Kit} k @param {number} at @param {number} f @param {number} d @param {number} v */
  function pluck(k, at, f, d, v) {
    tone(k, { f, wave: rig.yarn, at, d, v, a: 0.004, lp: Math.min(9000, f * 6), lpTo: f * 1.3 });
    noise(k, { f: Math.min(5000, f * 4), q: 1.5, at, d: 0.012, v: v * 0.25, a: 0.001 });
  }

  /** Small soft bell.
   *  @param {Kit} k @param {number} at @param {number} f @param {number} d @param {number} v */
  function bell(k, at, f, d, v) {
    tone(k, { f, at, d, v, a: 0.005 });
    tone(k, { f: f * 2.004, at, d: d * 0.55, v: v * 0.28, a: 0.003 });
    if (f < 2600) tone(k, { f: f * 4.21, at, d: d * 0.16, v: v * 0.12, a: 0.002 });
  }

  /** A coin landing on felt: bright, inharmonic, over at once.
   *  @param {Kit} k @param {number} at @param {number} f @param {number} v */
  function coin(k, at, f, v) {
    tone(k, { f, at, d: 0.13, v, a: 0.001 });
    tone(k, { f: f * 1.483, at, d: 0.08, v: v * 0.6, a: 0.001 });
    tone(k, { f: f * 2.09, at, d: 0.045, v: v * 0.4, a: 0.001 });
    noise(k, { f: 6200, q: 1.2, at, d: 0.008, v: v * 0.5, a: 0.001 });
    tone(k, { f: 210, to: 140, at, d: 0.035, v: v * 0.5, a: 0.001 });
  }

  /** A rubber stamp coming down on a manifest.
   *  @param {Kit} k @param {number} at @param {number} v */
  function stamp(k, at, v) {
    thump(k, at, 168, 74, 0.13, v);
    tone(k, { f: 265, to: 170, wave: 'triangle', at, d: 0.05, v: v * 0.45, a: 0.001 });
    noise(k, { f: 1500, q: 0.7, at, d: 0.03, v: v * 0.6, a: 0.001 });
    noise(k, { f: 4600, type: 'highpass', at: at + 0.045, a: 0.018, d: 0.07, v: v * 0.09 }); // paper
  }

  /** Bowed or sung notes held under a cue.
   *  @param {Kit} k @param {number[]} freqs @param {Shape & { lp: number, lpTo?: number }} o */
  function hum(k, freqs, o) {
    for (const f of freqs) for (const cents of [-5, 5]) tone(k, { ...o, f, cents, wave: rig.yarn, v: (o.v || 0.1) / 2 });
  }

  /** Struck plate: hull, clamp, debris.
   *  @param {Kit} k @param {number} at @param {number} f @param {number} d @param {number} v */
  function clang(k, at, f, d, v) {
    [1, 1.59, 2.37, 3.31].forEach((ratio, i) =>
      tone(k, { f: f * ratio, at, d: d / (1 + i * 0.5), v: v / (1 + i * 0.6), a: 0.001 }),
    );
  }

  // ------------------------------------------------------------------- harmony

  /** Dark to bright. Fray slides left, joy slides right. */
  const MODES = [
    [0, 1, 3, 5, 7, 8, 10], // phrygian
    [0, 2, 3, 5, 7, 8, 10], // aeolian
    [0, 2, 3, 5, 7, 9, 10], // dorian
    [0, 2, 4, 5, 7, 9, 10], // mixolydian
    [0, 2, 4, 5, 7, 9, 11], // ionian
    [0, 2, 4, 6, 7, 9, 11], // lydian
  ];
  /** How much a chord wants to move by 0..6 scale steps. Never stays put; likes fourths, fifths and sixths. */
  const MOVES = [0, 0.6, 0.9, 1.2, 1, 1.1, 0.5];
  const BAR = 8; // steps

  /** Every order the four voices could take four chord notes in. */
  const ORDERS = (() => {
    /** @type {number[][]} */
    const all = [];
    const place = (/** @type {number[]} */ taken) => {
      if (taken.length === 4) all.push(taken);
      else for (let i = 0; i < 4; i++) if (!taken.includes(i)) place([...taken, i]);
    };
    place([]);
    return all;
  })();

  /** Everything a run's music is made of, before the first note.
   *  @param {number} seed */
  function compose(seed) {
    const r = rng(seed ^ 0x5eed);
    // The theme climbs overall, so its first notes can serve as the discovery call.
    const theme = [0];
    const leaps = [2, 1, 2, -1, 3, -2, 1];
    while (theme.length < 6) {
      const at = theme[theme.length - 1] + leaps[Math.floor(r() * leaps.length)];
      if (at >= -1 && at <= 7 && at !== theme[theme.length - 1]) theme.push(at);
    }
    const figures = [
      [0, 2, 1, 3, 2, 4, 3, 5],
      [0, 1, 2, 4, 3, 2, 1, 2],
      [2, 0, 3, 1, 4, 2, 3, 1],
      [0, 3, 2, 5, 4, 3, 2, 1],
    ];
    const home = Math.floor(r() * 12);
    const taste = [1, 2, 2, 3, 4][Math.floor(r() * 5)];
    return {
      seed,
      r,
      theme,
      home,
      taste, // taste: the mode it lives in when all is well
      tonic: home,
      bright: taste,
      degree: 0,
      chord: [0, 2, 4, 1].map(d => mod(home + MODES[taste][d], 12)), // so early cues are already in key
      rhythm: [
        [3, 1, 2, 2, 3, 5],
        [2, 2, 3, 1, 2, 6],
        [4, 1, 1, 2, 4, 4],
      ][Math.floor(r() * 3)],
      figure: figures[Math.floor(r() * figures.length)],
      beat: 0.42 + r() * 0.08, // seconds per step: 60 to 71 to the minute
      voices: [53, 58, 62, 67],
      phrase: 0,
      left: 0,
      resting: true,
      span: 0,
      at: 0,
      bar: 0,
      next: -1, // time of the next step
      fray: 0,
      joy: 0,
      heard: 0,
      scale: '',
      battle: false,
      /** @type {{ bells: Note[], harp: Note[], box: Note[] }} */
      parts: { bells: [], harp: [], box: [] },
    };
  }
  let score = compose(1);

  /** Note i of the current mode, counting up from the tonic at or above midi note lo. */
  const degree = (/** @type {number} */ i, /** @type {number} */ lo) =>
    lo + mod(score.tonic - lo, 12) + MODES[score.bright][mod(i, 7)] + 12 * Math.floor(i / 7);
  /** Note i of the current chord, counting up from midi note lo. */
  function chordNote(/** @type {number} */ i, /** @type {number} */ lo) {
    const up = score.chord.map(pc => lo + mod(pc - lo, 12)).sort((a, b) => a - b);
    return up[mod(i, 4)] + 12 * Math.floor(i / 4);
  }
  const inKey = (/** @type {number} */ i, /** @type {number} */ lo) => hz(degree(i, lo));
  const inChord = (/** @type {number} */ i, /** @type {number} */ lo) => hz(chordNote(i, lo));

  function newPhrase() {
    const s = score;
    s.left = 3 + Math.floor(s.r() * 3);
    s.phrase++;
    // Now and then a phrase visits a neighbouring key, then comes home.
    s.tonic = mod(s.home + (s.phrase % 5 === 4 ? [5, 7, 10][Math.floor(s.r() * 3)] : 0), 12);
    if (s.phrase % 5 === 4 || s.phrase % 5 === 0) s.degree = 0;
  }

  /** Picks the next chord and moves each voice to it by the shortest road. */
  function nextChord() {
    const s = score;
    const want = Math.max(0, Math.min(5, s.taste + 2 * s.joy - 1.8 * s.fray));
    if (Math.abs(want - s.bright) > 0.65) s.bright = Math.round(want);
    const mode = MODES[s.bright];
    const step = (/** @type {number} */ from, /** @type {number} */ by) => mod(mode[(from + by) % 7] - mode[from], 12);

    /** @type {Array<[number, number]>} */
    const options = [];
    let total = 0;
    for (let d = 0; d < 7; d++) {
      if (step(d, 4) !== 7) continue; // no diminished chords out here
      const weight = MOVES[mod(d - s.degree, 7)] * (d === 0 ? (s.left === 0 ? 4 : 1.3) : 1);
      options.push([d, (total += weight)]);
    }
    const roll = s.r() * total;
    const d = (options.find(([, upTo]) => roll < upTo) || options[0])[0];
    s.degree = d;

    const colour = step(d, 1) === 2 && s.r() < 0.6 ? 1 : 6; // a ninth if it is sweet, else a seventh
    const third = s.r() < 0.16 && step(d, 3) === 5 ? 3 : 2; // sometimes suspended
    s.chord = [0, third, 4, colour].map(by => mod(s.tonic + mode[(d + by) % 7], 12));

    let best = Infinity;
    /** @type {number[]} */
    let chosen = s.voices;
    for (const order of ORDERS) {
      let cost = 0;
      const notes = s.voices
        .map((from, i) => {
          let to = from + mod(s.chord[order[i]] - from + 5, 12) - 5; // -5..+6 semitones
          if (to < 50) to += 12;
          if (to > 74) to -= 12;
          cost += Math.abs(to - from);
          return to;
        })
        .sort((a, b) => a - b);
      cost += Math.abs((notes[0] + notes[3]) / 2 - 61) * 0.7; // stay in the middle of the loom
      for (let i = 0; i < 3; i++) {
        const gap = notes[i + 1] - notes[i];
        if (gap < 2 || (gap < 3 && notes[i] < 57)) cost += 9; // no mud
        if (gap > 9) cost += gap - 9;
      }
      if (cost < best) {
        best = cost;
        chosen = notes;
      }
    }
    s.voices = chosen;
  }

  /** What each soloist will do over this chord. All three are written; only one is heard. */
  function writeParts() {
    const { r, span, theme, rhythm, figure, fray, joy, phrase } = score;
    const thin = 1 - 0.65 * fray;
    /** @type {Note[]} */
    const bells = [],
      harp = [],
      box = [];

    const count = 1 + (r() < 0.6 * thin ? 1 : 0) + (r() < 0.25 + 0.5 * joy ? 1 : 0);
    let at = 3 + Math.floor(r() * 6);
    for (let i = 0; i < count && at < span - 3; i++) {
      bells.push({ step: at, midi: chordNote(Math.floor(r() * 5), 72), v: 0.6 + 0.4 * r() });
      at += 4 + Math.floor(r() * 7);
    }

    // One full bar, a thinner one, then mostly air.
    const density = [0.75, 0.42, 0.08, 0.2];
    const sits = r() < 0.18; // or the harpist listens for a chord
    for (let i = 1; i < span && !sits; i++) {
      const bar = Math.floor(i / BAR);
      const strong = i % 4 === 0 ? 0.15 : i % 2 ? -0.1 : 0;
      if (r() < (density[bar % 4] + strong) * thin)
        harp.push({ step: i, midi: chordNote(figure[i % 8], 57), v: (i % 4 === 0 ? 0.9 : 0.6) * (0.85 + 0.3 * r()) });
    }

    // The run's theme, leaning on whatever chord is under it; plain, then answered, then left alone.
    const leave = r();
    if (phrase % 3 !== 2 || leave < 0.4) {
      const notes = leave < 0.55 * thin ? theme.length : 3;
      const shift = [0, 2, 4, -3][Math.floor(r() * 4)];
      let when = r() < 0.5 ? 0 : 4;
      for (let i = 0; i < notes; i++) {
        let midi = degree(theme[i] + shift, 71);
        if (i === 0 || i === notes - 1)
          midi = [0, -1, 1, -2, 2].map(by => midi + by).find(m => score.chord.includes(mod(m, 12))) || midi;
        if (when < span - 1) box.push({ step: when, midi, v: i === 0 ? 1 : 0.65 + 0.2 * r() });
        when += rhythm[i];
      }
    }
    score.parts = { bells, harp, box };
  }

  // --------------------------------------------------------------- playing it

  /** Slow in, slow out: one breath of a held string. */
  const SWELL = Float32Array.from({ length: 96 }, (_, i) => {
    const x = i / 95;
    const ease = (/** @type {number} */ u) => (1 - Math.cos(Math.PI * unit(u))) / 2;
    return ease(x / 0.34) * ease((1 - x) / 0.42) * (1 - 0.15 * x);
  });

  /** @param {Kit} k @param {number} dur @param {number} f @param {number} v @param {number} cut @param {number} spread cents */
  function string(k, dur, f, v, cut, spread) {
    const { ctx } = rig;
    const amp = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    amp.gain.value = 0;
    amp.gain.setValueCurveAtTime(
      SWELL.map(x => x * v),
      k.t,
      dur,
    );
    lp.type = 'lowpass';
    lp.Q.value = 0.3;
    lp.frequency.setValueAtTime(cut * 0.55, k.t);
    lp.frequency.linearRampToValueAtTime(cut, k.t + dur * 0.45);
    lp.frequency.linearRampToValueAtTime(cut * 0.45, k.t + dur);
    lp.connect(amp).connect(k.out);
    for (const side of [-1, 1]) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(rig.yarn);
      osc.frequency.value = f;
      osc.detune.setValueAtTime(side * spread * (0.6 + 0.4 * score.r()), k.t);
      osc.detune.linearRampToValueAtTime(side * spread * (0.4 + 0.8 * score.r()), k.t + dur);
      osc.connect(lp);
      run(k, osc, k.t, k.t + dur + 0.05);
    }
  }

  /** @param {number} t */
  function playPads(t) {
    const s = score;
    const { r, fray, joy } = s;
    const wide = s.scale === 'galaxy' ? 1 : s.scale === 'system' ? 0.6 : 0.3;
    const dur = s.span * s.beat * 1.45; // each chord dissolves into the next
    const spread = 4 + 24 * fray * fray;
    const cut = (s.scale === 'planet' ? 780 : 980) * (1 + 0.5 * joy) * (1 - 0.35 * fray);
    // Threads go missing as the weave frays: first the colour, then the third.
    const missing = fray > 0.7 ? [s.chord[3], s.chord[1]] : fray > 0.35 ? [s.chord[3]] : [];
    const voices = s.voices.filter(m => !missing.includes(mod(m, 12)));
    voices.forEach((midi, i) => {
      const late = i * (0.2 + 0.5 * r());
      const pan = voices.length > 1 ? ((i / (voices.length - 1)) * 2 - 1) * 0.75 * wide * (s.at % 2 ? -1 : 1) : 0;
      const loose = fray > 0.55 && i === voices.length - 1 ? -22 * fray : 0; // one thread a little wrong
      string(
        kit(rig.pads, t + late, 1, pan, rig.scoreHall, 0.35 + 0.35 * wide),
        dur - late,
        hz(midi + loose / 100),
        0.04,
        cut * (1 + i * 0.12),
        spread,
      );
    });
    const root = 36 + mod(s.chord[0] - 36, 12);
    string(kit(rig.pads, t, 1), dur * 0.9, hz(root), 0.07, 260, 2);
    // Air over the bow.
    const air = kit(rig.pads, t, 1, 0.4 * wide, rig.scoreHall, 0.8);
    noise(air, { f: hz(s.voices[3] + 12), q: 9, a: dur * 0.4, d: dur * 0.45, v: 0.012 + 0.02 * fray });
  }

  /** @param {'bells' | 'harp' | 'box'} part @param {Note} note @param {number} t */
  function playNote(part, note, t) {
    const { r, fray } = score;
    const f = hz(note.midi + (r() * 2 - 1) * 0.3 * fray);
    const at = t + r() * 0.018; // nobody plays exactly on the grid
    if (part === 'bells') bell(kit(rig.bells, at, 1, r() * 1.4 - 0.7, rig.scoreHall, 0.9), 0, f, 3.4 + r() * 1.5, 0.17 * note.v);
    else if (part === 'harp') pluck(kit(rig.harp, at, 1, (note.midi - 66) / 30, rig.scoreHall, 0.4), 0, f, 1.5, 0.23 * note.v);
    else {
      const k = kit(rig.box, at, 1, (note.midi - 78) / 40, rig.scoreHall, 0.3);
      tone(k, { f, d: 1.3, v: 0.2 * note.v, a: 0.002 });
      tone(k, { f: f * 2, d: 0.6, v: 0.05 * note.v, a: 0.002 });
      tone(k, { f: f * 5.4, d: 0.07, v: 0.028 * note.v, a: 0.001 });
      noise(k, { f: 3000, q: 2, d: 0.008, v: 0.045 * note.v, a: 0.001 }); // the comb
    }
  }

  /** Felt toms: a heartbeat, with an extra stitch every other bar.
   *  @param {number} t @param {number} step @param {number} bar */
  function playPulse(t, step, bar) {
    const hit = [
      [0, 0.95, 0],
      [3, 0.4, 4],
      [6, 0.55, 0],
      ...(bar % 2
        ? [
            [5, 0.28, 4],
            [7, 0.32, 7],
          ]
        : []),
    ].find(([at]) => at === step);
    if (!hit) return;
    const f = inKey(hit[2], 38);
    thump(kit(rig.pulse, t, 1, hit[2] ? 0.25 : -0.1, rig.scoreHall, 0.2), 0, f * 1.35, f * 0.92, 0.34, 0.75 * hit[1]);
  }

  /** @type {Map<AudioParam, number>} */
  const aimed = new Map();
  /** Eases a parameter toward a value, only when the value actually changed.
   *  @param {AudioParam} p @param {number} value @param {number} ease */
  function aim(p, value, ease) {
    const was = aimed.get(p);
    if (was !== undefined && Math.abs(was - value) <= Math.abs(value) * 0.01) return;
    aimed.set(p, value);
    p.setTargetAtTime(value, rig.ctx.currentTime, ease);
  }

  /** Bends the band to the current state of the game. */
  function follow() {
    const s = score,
      m = mood,
      now = rig.ctx.currentTime;
    const ease = 1 - Math.exp(-Math.max(0, now - s.heard) / 2);
    s.heard = now;
    s.fray += (m.fray - s.fray) * ease;
    s.joy += (m.joy - s.joy) * ease;
    if (s.scale !== m.scale || s.battle !== m.battle) {
      // Arriving somewhere, or a fight, ends a silence early.
      if (s.resting) s.span = Math.min(s.span, s.at + 3);
      s.scale = m.scale;
      s.battle = m.battle;
    }
    const solo = m.battle ? 0.4 : 1;
    aim(rig.pads.gain, { galaxy: 1, system: 0.7, planet: 0.5 }[m.scale], 2.5);
    aim(rig.bells.gain, m.scale === 'galaxy' ? solo : 0.0001, 1.5);
    aim(rig.harp.gain, m.scale === 'system' ? solo : 0.0001, 0.8);
    aim(rig.box.gain, m.scale === 'planet' ? solo : 0.0001, 0.8);
    aim(rig.pulse.gain, m.battle ? 1 : 0.0001, m.battle ? 0.15 : 1.2);
    aim(rig.breath.gain, 0.0001 + 0.6 * s.fray ** 1.4, 2);
    aim(rig.door.frequency, m.paused ? 560 : (8000 + 6000 * s.joy) * (1 - 0.5 * s.fray), 0.35);
    aim(rig.duck.gain, m.paused ? 0.7 : 1, 0.35);
  }

  /** Writes and schedules the score a little way ahead. Cheap; runs a few times a second. */
  function pump() {
    if (score.seed !== mood.seed) {
      score = compose(mood.seed);
      score.heard = rig.ctx.currentTime;
      score.fray = mood.fray;
      score.joy = mood.joy;
    }
    follow();
    const s = score,
      now = rig.ctx.currentTime;
    if (s.next < now) s.next = now + (s.next < 0 ? 0.8 : 0.05); // first note, or the page stalled
    while (s.next < now + 0.7) {
      if (s.at >= s.span) {
        s.at = 0;
        if (s.resting || s.left > 0 || s.battle) {
          if (s.left <= 0) newPhrase();
          s.left--;
          s.resting = false;
          s.span = BAR * (s.r() < 0.7 ? 3 : 4);
          nextChord();
          writeParts();
          if (volumes.music > 0) playPads(s.next);
        } else {
          s.resting = true;
          s.span = BAR * (3 + Math.floor(s.r() * 3)); // ten to twenty seconds of nothing
          s.parts = { bells: [], harp: [], box: [] };
        }
      }
      if (volumes.music > 0) {
        const part = s.scale === 'galaxy' ? 'bells' : s.scale === 'system' ? 'harp' : 'box';
        for (const note of s.parts[part]) if (note.step === s.at) playNote(part, note, s.next);
        if (s.battle) playPulse(s.next, s.bar % BAR, Math.floor(s.bar / BAR));
      }
      s.at++;
      s.bar++;
      s.next += s.beat;
    }
  }

  // ----------------------------------------------------------------- voices

  /** A brass reed squeezed through a small tin nose.
   *  @param {Kit} k @param {number} at @param {number} dur @param {number} f @param {Array<[number, number]>} bend @param {number} [v] @param {number} [rasp] */
  function horn(k, at, dur, f, bend, v = 0.6, rasp = 0.25) {
    const body = tremble(k, 41, rasp, at, dur + 0.1);
    const { ctx } = rig;
    const throat = ctx.createGain();
    for (const [freq, q, level] of [
      [540, 3, 1],
      [1240, 5, 0.8],
      [2700, 5, 0.3],
    ]) {
      const nose = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      nose.type = 'bandpass';
      nose.frequency.value = freq;
      nose.Q.value = q;
      gain.gain.value = level;
      throat.connect(nose).connect(gain).connect(body.out);
    }
    const mouth = { ...body, out: throat };
    const path = line(bend.map(([x, ratio]) => [x, f * ratio]));
    const env = { at, a: 0.012, h: dur - 0.05, d: 0.06 };
    tone(mouth, { ...env, f, path, wave: rig.reed, v });
    tone(mouth, { ...env, f, path: path.map(x => x / 2), wave: 'square', v: v * 0.35 });
    noise(body, { f: 900, q: 1, at, d: 0.03, v: v * 0.12 }); // spit
  }

  /** @param {Kit} k @param {number} n */
  function honk(k, n) {
    const f = inKey(0, 55) * near(n, 1, 0.03);
    const toot = /** @type {Array<[number, number]>} */ ([
      [0, 0.86],
      [0.14, 1.04],
      [0.3, 1],
      [0.8, 1],
      [1, 0.8],
    ]);
    switch (n % 6) {
      case 0:
        horn(k, 0, 0.36, f, toot);
        break;
      case 1: // meep meep
        horn(
          k,
          0,
          0.1,
          f * 2,
          [
            [0, 0.92],
            [0.4, 1.04],
            [1, 1],
          ],
          0.5,
          0,
        );
        horn(
          k,
          0.16,
          0.13,
          f * 2,
          [
            [0, 0.92],
            [0.4, 1.06],
            [1, 0.97],
          ],
          0.5,
          0,
        );
        break;
      case 2: // ah-OO-gah
        horn(
          k,
          0,
          0.14,
          f * 0.8,
          [
            [0, 0.9],
            [0.5, 1],
            [1, 1],
          ],
          0.5,
        );
        horn(k, 0.17, 0.32, f * 0.85, [
          [0, 0.8],
          [0.4, 1.95],
          [0.75, 1.9],
          [1, 1],
        ]);
        horn(
          k,
          0.52,
          0.3,
          f * 0.62,
          [
            [0, 1.15],
            [0.3, 1],
            [1, 0.72],
          ],
          0.6,
          0.5,
        );
        break;
      case 3: // a proud one, then the squeak it was hoping you missed
        horn(k, 0, 0.32, f, toot);
        horn(
          k,
          0.66,
          0.05,
          f * 2.9,
          [
            [0, 0.8],
            [0.5, 1.1],
            [1, 1.3],
          ],
          0.34,
          0,
        );
        break;
      case 4: // voice breaks
        horn(
          k,
          0,
          0.56,
          f * 0.9,
          [
            [0, 0.85],
            [0.12, 1],
            [0.42, 1],
            [0.47, 2.05],
            [0.62, 1.98],
            [0.67, 1],
            [0.85, 0.94],
            [1, 0.7],
          ],
          0.6,
          0.35,
        );
        break;
      default: // deflates
        horn(
          k,
          0,
          0.11,
          f * 1.12,
          [
            [0, 0.95],
            [0.5, 1],
            [1, 0.98],
          ],
          0.55,
        );
        horn(
          k,
          0.16,
          0.11,
          f,
          [
            [0, 0.95],
            [0.5, 1],
            [1, 0.98],
          ],
          0.55,
        );
        horn(
          k,
          0.32,
          0.5,
          f * 0.84,
          [
            [0, 0.95],
            [0.2, 1.02],
            [0.35, 0.95],
            [0.5, 0.99],
            [0.65, 0.88],
            [0.8, 0.86],
            [1, 0.55],
          ],
          0.6,
          0.5,
        );
    }
  }

  /** @param {Kit} k @param {number} at @param {number} from @param {number} to @param {number} d @param {number} v */
  function chirp(k, at, from, to, d, v) {
    const path = line([
      [0, from],
      [0.55, to],
      [0.8, to],
      [1, to * 0.9],
    ]);
    const body = tremble(k, 27, 0.75, at, d + 0.05); // the "rr" in "prrt"
    const env = { at, a: d * 0.2, h: d * 0.4, d: d * 0.45 };
    tone(body, { ...env, f: from, path, v });
    tone(body, { ...env, f: from, path: path.map(x => x * 2), v: v * 0.3 });
    noise(body, { f: to * 1.6, q: 3, at, a: d * 0.2, d: d * 0.6, v: v * 0.25 });
  }

  /** @param {Kit} k @param {number} at @param {number} dur @param {number} v */
  function purr(k, at, dur, v) {
    // In, then out, a little lower.
    for (const [from, len, pitch, level] of [
      [0, 0.46, 1, 0.8],
      [0.52, 0.48, 0.86, 1],
    ]) {
      const body = tremble(k, 25 * pitch, 0.95, at + from * dur, len * dur + 0.05);
      const env = { at: at + from * dur, a: len * dur * 0.35, h: len * dur * 0.2, d: len * dur * 0.4 };
      noise(body, { ...env, f: 430 * pitch, q: 1.1, v: v * level });
      tone(body, { ...env, f: 155 * pitch, wave: rig.yarn, lp: 640, v: v * level * 0.3 });
    }
  }

  /** @param {Kit} k @param {number} at @param {number} dur @param {number} f @param {Array<[number, number]>} song @param {number} v */
  function sing(k, at, dur, f, song, v) {
    const path = line(
      song.map(([x, ratio]) => [x, f * ratio]),
      256,
    );
    for (const [ratio, level] of [
      [1, 1],
      [2, 0.42],
      [3, 0.16],
      [4.02, 0.06],
    ]) {
      const osc = tone(k, { at, d: dur, f, path: path.map(x => x * ratio), env: SWELL, v: v * level });
      vibrato(k, osc, 4.3, 16, at + dur * 0.25, dur * 0.7);
    }
    noise(k, { at, a: dur * 0.3, h: dur * 0.2, d: dur * 0.5, f: f * 3, to: f * 4.5, q: 7, v: v * 0.2 });
  }

  // --------------------------------------------------------------------- cues

  /** Trims are measured, not guessed: see the levels note above cue().
   *  @type {Record<Cue, CueDef>} */
  const CUES = {
    // A fingertip on felt.
    click: {
      trim: 0.7,
      gap: 0.03,
      rank: 0,
      wet: 0,
      play(k, n) {
        tone(k, { f: 640 * near(n, 1, 0.04), to: 420, d: 0.05, v: 0.45, a: 0.001 });
        noise(k, { f: 2300 * near(n, 2, 0.1), q: 1.1, d: 0.016, v: 0.5, a: 0.001 });
      },
    },
    // Two dull knocks: no.
    deny: {
      trim: 0.367,
      gap: 0.12,
      rank: 1,
      wet: 0.05,
      play(k) {
        [208, 185].forEach((f, i) => {
          tone(k, { f, to: f * 0.84, at: i * 0.115, d: 0.1, v: 0.6 });
          tone(k, { f: f * 2, wave: 'triangle', lp: 700, at: i * 0.115, d: 0.07, v: 0.35 });
          noise(k, { f: 800, type: 'lowpass', at: i * 0.115, d: 0.025, v: 0.4, a: 0.001 });
        });
      },
    },
    // Stamp, then your coins go down on the felt.
    buy: {
      trim: 0.389,
      gap: 0.09,
      rank: 1,
      wet: 0.08,
      play(k, n) {
        stamp(k, 0, 0.75 * near(n, 1, 0.08));
        coin(k, 0.12, inChord(2, 84) * near(n, 2, 0.01), 0.16);
        coin(k, 0.19 + 0.02 * vary(n, 3), inChord(0, 84) * near(n, 4, 0.01), 0.13);
        pluck(k, 0.1, inChord(0, 55), 0.3, 0.14);
      },
    },
    // Stamp, then theirs come up.
    sell: {
      trim: 0.374,
      gap: 0.09,
      rank: 1,
      wet: 0.12,
      play(k, n) {
        stamp(k, 0, 0.5);
        for (let i = 0; i < 4; i++) coin(k, 0.08 + i * 0.058 + 0.016 * vary(n, i), inChord(i, 84), 0.12 + i * 0.02);
        pluck(k, 0.1, inChord(1, 60), 0.45, 0.2);
        pluck(k, 0.2, inChord(2, 60), 0.6, 0.2);
      },
    },
    // Clamp lets go; a long soft push.
    depart: {
      trim: 0.28,
      gap: 0.45,
      rank: 0,
      wet: 0.2,
      play(k, n) {
        const p = near(n, 1, 0.06);
        noise(k, { f: 950, q: 3, d: 0.03, v: 0.35, a: 0.001 });
        tone(k, { f: 150, to: 95, d: 0.07, v: 0.35 });
        noise(k, { f: 420 * p, to: 900 * p, q: 0.5, at: 0.05, a: 0.42, d: 0.9, v: 0.6 });
        noise(k, { f: 2700, to: 1300, q: 0.6, at: 0.1, a: 0.3, d: 0.6, v: 0.07 });
        tone(k, { f: 58 * p, to: 112 * p, at: 0.05, a: 0.4, d: 0.75, v: 0.26 });
        tone(k, { f: inKey(0, 45), to: inKey(4, 45), wave: rig.yarn, lp: 260, lpTo: 720, at: 0.05, a: 0.4, d: 0.7, v: 0.16 });
      },
    },
    // Clunk, latch, hiss, and two notes of home.
    arrive: {
      trim: 0.384,
      gap: 0.45,
      rank: 0,
      wet: 0.25,
      play(k, n) {
        thump(k, 0, 122 * near(n, 1, 0.05), 60, 0.17, 0.7);
        clang(k, 0.002, 318 * near(n, 2, 0.06), 0.1, 0.13);
        noise(k, { f: 1500, q: 4, at: 0.085, d: 0.02, v: 0.3, a: 0.001 });
        tone(k, { f: 250, to: 185, at: 0.085, d: 0.035, v: 0.25 });
        noise(k, { f: 3400, type: 'highpass', at: 0.11, a: 0.03, d: 0.2, v: 0.045 });
        bell(k, 0.19, inChord(1, 72), 0.8, 0.17);
        bell(k, 0.31, inChord(2, 72), 1.1, 0.17);
      },
    },
    // One ping, answered by the dark, further off each time.
    survey: {
      trim: 0.24,
      gap: 0.5,
      rank: 0,
      wet: 0.6,
      hall: true,
      play(k) {
        const f = inKey(4, 77);
        for (let i = 0; i < 5; i++) {
          tone(k, { f, cents: i * 4, at: i * 0.19, d: 0.5, v: 0.42 * 0.55 ** i, a: 0.006 });
          tone(k, { f: f * 1.5, at: i * 0.19 + 0.02, d: 0.25, v: 0.1 * 0.55 ** i, a: 0.01 });
        }
        noise(k, { f: 500, to: 5200, q: 6, a: 0.5, d: 0.45, v: 0.3 });
        tone(k, { f: inChord(0, 60), a: 0.2, d: 0.9, v: 0.035 });
      },
    },
    // The first notes of this run's theme, going up.
    discover: {
      trim: 0.192,
      gap: 0.8,
      rank: 1,
      wet: 0.7,
      hall: true,
      dip: 1.4,
      play(k) {
        const climb = [...new Set(score.theme)]
          .filter(note => note >= 0)
          .sort((a, b) => a - b)
          .slice(0, 3);
        while (climb.length < 3) climb.push(climb[climb.length - 1] + 2);
        [...climb, 7].forEach((note, i) => {
          const at = [0, 0.15, 0.3, 0.52][i];
          bell(k, at, inKey(note, 67), i === 3 ? 1.9 : 0.9, 0.24 + i * 0.03);
          pluck(k, at, inKey(note, 55), 0.6, 0.14);
        });
        hum(k, [inKey(0, 55), inKey(4, 55), inKey(7, 55)], { at: 0.2, a: 0.5, d: 1.5, v: 0.13, lp: 700, lpTo: 2200 });
        bell(k, 0.72, inKey(11, 67), 1.1, 0.07);
        bell(k, 0.86, inKey(14, 67), 1.1, 0.05);
      },
    },
    // Paper, pen, and an open fifth: agreed.
    job: {
      trim: 0.27,
      gap: 0.2,
      rank: 1,
      wet: 0.15,
      play(k, n) {
        noise(k, { f: 2600, to: 5200, q: 0.9, a: 0.012, d: 0.07, v: 0.3 });
        noise(k, { f: 5200, q: 2, at: 0.09, d: 0.02 + 0.01 * vary(n, 1), v: 0.22, a: 0.001 });
        pluck(k, 0.11, inKey(0, 60), 0.5, 0.36);
        pluck(k, 0.22, inKey(4, 60), 0.75, 0.36);
      },
    },
    // Stamped, strummed, paid.
    kept: {
      trim: 0.229,
      gap: 0.4,
      rank: 1,
      wet: 0.3,
      dip: 0.8,
      play(k) {
        stamp(k, 0, 0.55);
        [0, 2, 4, 7].forEach((note, i) => pluck(k, 0.1 + i * 0.05, inKey(note, 59), 1.2, 0.27));
        hum(k, [inKey(0, 47), inKey(4, 47)], { at: 0.1, a: 0.12, d: 1, v: 0.14, lp: 900, lpTo: 400 });
        coin(k, 0.33, inKey(4, 86), 0.08);
        coin(k, 0.4, inKey(7, 86), 0.08);
        bell(k, 0.32, inKey(7, 71), 1.3, 0.16);
      },
    },
    // A creak, a half step down, and something gives.
    broken: {
      trim: 0.274,
      gap: 0.6,
      rank: 1,
      wet: 0.25,
      dip: 1,
      play(k) {
        const low = degree(4, 55);
        noise(k, { f: 340, to: 210, q: 9, a: 0.06, d: 0.14, v: 0.7 });
        pluck(k, 0.05, hz(low + 1), 0.35, 0.42);
        tone(k, { f: hz(low), to: hz(low - 0.7), wave: rig.yarn, lp: 1100, lpTo: 260, at: 0.27, a: 0.006, d: 0.95, v: 0.42 });
        noise(k, { f: 2100, type: 'highpass', at: 0.262, d: 0.025, v: 0.3, a: 0.001 });
        thump(k, 0.27, 96, 52, 0.32, 0.45);
      },
    },
    // Drums, and a door of brass opening.
    fight: {
      trim: 0.294,
      gap: 1,
      rank: 1,
      wet: 0.3,
      dip: 1.2,
      play(k) {
        thump(k, 0, 128, 74, 0.24, 0.5);
        thump(k, 0.16, 128, 74, 0.24, 0.55);
        thump(k, 0.32, 96, 46, 0.5, 0.9);
        for (const [note, v] of [
          [0, 0.2],
          [4, 0.15],
          [7, 0.1],
        ])
          tone(k, { f: inKey(note, 40), wave: rig.reed, lp: 240, lpTo: 900, at: 0.3, a: 0.28, h: 0.12, d: 0.75, v });
        noise(k, { f: 280, to: 1100, q: 1.2, at: 0.2, a: 0.35, d: 0.5, v: 0.14 });
      },
    },
    // Weight, tearing, bits.
    hit: {
      trim: 0.684,
      gap: 0.07,
      rank: 0,
      wet: 0.15,
      play(k, n) {
        noise(k, { f: 3000 * near(n, 1, 0.2), to: 240, type: 'lowpass', d: 0.18, v: 0.75, a: 0.001 });
        thump(k, 0, 150 * near(n, 2, 0.12), 46, 0.22, 0.75);
        clang(k, 0.015, 520 * near(n, 3, 0.3), 0.14, 0.11);
        for (let i = 0; i < 3; i++)
          noise(k, {
            f: 2200 + 2400 * vary(n, 4 + i),
            q: 7,
            at: 0.07 + 0.05 * i + 0.04 * vary(n, 7 + i),
            d: 0.02,
            v: 0.3,
            a: 0.001,
          });
      },
    },
    // Glass that bends instead.
    shield: {
      trim: 0.422,
      gap: 0.1,
      rank: 0,
      wet: 0.35,
      play(k, n) {
        const glass = tremble(k, 13, 0.45, 0, 1.4);
        for (let i = 0; i < 3; i++)
          for (const cents of [-7, 7]) tone(glass, { f: inChord(i + (n % 2), 72), cents, a: 0.012, d: 1.25 - i * 0.2, v: 0.17 });
        tone(k, { f: inChord(0, 60), to: inChord(0, 60) * 1.5, by: 0.16, d: 0.4, v: 0.2 });
        noise(k, { f: inChord(2, 84), q: 12, d: 0.4, v: 0.3, a: 0.002 });
        thump(k, 0, 170, 110, 0.08, 0.14);
      },
    },
    // Subdominant, dominant, home, and bells on the roof.
    win: {
      trim: 0.182,
      gap: 2,
      rank: 1,
      wet: 0.5,
      hall: true,
      dip: 2.6,
      play(k) {
        [
          [3, 5, 7],
          [4, 6, 8],
          [0, 4, 7, 9],
        ].forEach((chord, i) => {
          const at = i * 0.3;
          chord.forEach((note, j) => pluck(k, at + j * 0.028, inKey(note, 55), i === 2 ? 1.9 : 0.6, 0.26));
          thump(k, at, 118, 64, i === 2 ? 0.4 : 0.2, i === 2 ? 0.6 : 0.4);
        });
        hum(
          k,
          [0, 4, 7, 9].map(note => inKey(note, 55)),
          { at: 0.6, a: 0.25, h: 0.4, d: 1.5, v: 0.15, lp: 1500, lpTo: 600 },
        );
        [7, 9, 11, 14].forEach((note, i) => bell(k, 0.72 + i * 0.1, inKey(note, 67), 1.7, 0.15));
      },
    },
    // Three steps down into a cold room.
    lose: {
      trim: 0.146,
      gap: 2,
      rank: 1,
      wet: 0.6,
      hall: true,
      dip: 3,
      play(k) {
        [
          [7, 4],
          [5, 2],
          [3, 0],
        ].forEach((pair, i) =>
          hum(
            k,
            pair.map(note => inKey(note, 53)),
            { at: i * 0.46, a: 0.07, h: 0.1, d: i === 2 ? 1.5 : 0.7, v: 0.42, lp: 1500 - i * 300, lpTo: 320 },
          ),
        );
        tone(k, { f: inKey(0, 41), to: inKey(0, 41) * 0.965, wave: rig.yarn, lp: 420, at: 0.92, a: 0.12, d: 1.9, v: 0.34 });
        thump(k, 0.92, 84, 44, 0.5, 0.4);
        noise(k, { f: 420, to: 180, q: 0.8, at: 0.9, a: 0.5, d: 1.2, v: 0.1 });
      },
    },
    // Two tones with rounded corners, growing: look up, don't jump.
    alarm: {
      trim: 0.16,
      gap: 2.5,
      rank: 1,
      wet: 0.2,
      dip: 1.2,
      play(k) {
        [4, 2, 4, 2].forEach((note, i) => {
          const f = inKey(note, 64);
          const env = { at: i * 0.21, a: 0.028, h: 0.09, d: 0.1 };
          tone(k, { ...env, f, wave: 'triangle', lp: 1700, v: 0.32 + 0.09 * i });
          tone(k, { ...env, f: f / 2, v: 0.2 + 0.05 * i });
        });
      },
    },
    // Fibres part one by one, then the thread goes.
    fray: {
      trim: 0.281,
      gap: 1.2,
      rank: 1,
      wet: 0.45,
      hall: true,
      dip: 1.6,
      play(k, n) {
        for (let i = 0; i < 10; i++)
          noise(k, {
            f: 1900 + 2600 * vary(n, i),
            q: 4,
            at: 0.4 * (1 - (1 - i / 10) ** 1.8),
            d: 0.007,
            v: 0.2 + 0.05 * i,
            a: 0.001,
          });
        tone(k, { f: inKey(4, 45), to: inKey(4, 45) * 1.14, wave: rig.yarn, lp: 420, lpTo: 1400, a: 0.36, d: 0.07, v: 0.26 });
        noise(k, { f: 1600, type: 'highpass', at: 0.44, d: 0.03, v: 0.7, a: 0.001 });
        tone(k, { f: 1500, to: 105, by: 0.1, wave: 'triangle', at: 0.44, d: 0.3, v: 0.5, a: 0.001 });
        for (const cents of [0, 38])
          tone(k, { f: inKey(0, 45), cents, wave: rig.yarn, lp: 500, lpTo: 160, at: 0.45, a: 0.02, d: 1.5, v: 0.24 });
        noise(k, { f: 320, to: 140, q: 0.8, at: 0.45, a: 0.05, d: 0.9, v: 0.3 });
        for (let i = 0; i < 3; i++)
          noise(k, { f: 3000, q: 5, at: 0.62 + 0.13 * i + 0.05 * vary(n, 20 + i), d: 0.006, v: 0.14, a: 0.001 });
      },
    },
    // A telegraph key and a far voice.
    news: {
      trim: 0.62,
      gap: 0.8,
      rank: 0,
      wet: 0.2,
      play(k, n) {
        [0, 0.055, 0.13].forEach((at, i) => noise(k, { f: 3600, q: 5, at: at + 0.01 * vary(n, i), d: 0.009, v: 0.55, a: 0.001 }));
        noise(k, { f: 1700, q: 1.2, at: 0.02, a: 0.03, d: 0.35, v: 0.05 });
        tone(k, { f: inChord(1, 74), at: 0.18, a: 0.01, d: 0.13, v: 0.24 });
        tone(k, { f: inChord(2, 74), at: 0.27, a: 0.01, d: 0.22, v: 0.24 });
      },
    },
    // One rung higher.
    rank: {
      trim: 0.214,
      gap: 0.8,
      rank: 1,
      wet: 0.45,
      hall: true,
      dip: 1.4,
      play(k) {
        thump(k, 0, 120, 70, 0.2, 0.35);
        [0, 2, 4, 7].forEach((note, i) => pluck(k, i * 0.085, inKey(note, 62), i === 3 ? 1.5 : 0.7, 0.3 + i * 0.03));
        hum(
          k,
          [0, 4, 7].map(note => inKey(note, 50)),
          { at: 0.2, a: 0.16, d: 1.2, v: 0.13, lp: 1300, lpTo: 500 },
        );
        bell(k, 0.27, inKey(7, 74), 1.6, 0.16);
        bell(k, 0.4, inKey(11, 74), 1.2, 0.07);
      },
    },
    // Thread drawn tight, a held fourth, and the third it wanted.
    knot: {
      trim: 0.187,
      gap: 0.5,
      rank: 1,
      wet: 0.45,
      hall: true,
      dip: 1.6,
      play(k) {
        noise(k, { f: 700, to: 3400, q: 4, a: 0.15, d: 0.03, v: 0.3 });
        [0, 3, 5].forEach((note, i) => pluck(k, 0.17 + i * 0.022, inKey(note, 58), 0.6, 0.27));
        [0, 2, 4, 7].forEach((note, i) => pluck(k, 0.55 + i * 0.026, inKey(note, 58), 1.7, 0.27));
        hum(k, [inKey(0, 46), inKey(3, 58)], { at: 0.17, a: 0.06, h: 0.2, d: 0.25, v: 0.14, lp: 1000 });
        hum(k, [inKey(0, 46), inKey(2, 58), inKey(4, 58)], { at: 0.53, a: 0.08, h: 0.2, d: 1.4, v: 0.14, lp: 1100, lpTo: 450 });
        thump(k, 0.55, 104, 62, 0.26, 0.4);
        bell(k, 0.64, inKey(7, 70), 1.5, 0.13);
      },
    },
    // The big seal comes down and the hall answers.
    charter: {
      trim: 0.196,
      gap: 1.5,
      rank: 1,
      wet: 0.6,
      hall: true,
      dip: 3,
      play(k) {
        stamp(k, 0, 0.8);
        thump(k, 0.01, 92, 44, 0.55, 0.6);
        hum(
          k,
          [0, 4, 7, 9, 11].map(note => inKey(note, 48)),
          { at: 0.1, a: 0.4, h: 0.7, d: 1.7, v: 0.15, lp: 700, lpTo: 1700 },
        );
        [0, 2, 4, 7, 9, 11, 14].forEach((note, i) =>
          bell(k, 0.28 + i * 0.09, inKey(note, 64), i === 6 ? 2.1 : 1, 0.13 + i * 0.012),
        );
        [0, 4, 7, 9].forEach((note, i) => pluck(k, 0.95 + i * 0.03, inKey(note, 52), 1.9, 0.2));
      },
    },
    honk: { trim: 0.503, gap: 0.12, rank: 1, wet: 0.12, play: honk },
    pet: {
      trim: 0.276,
      gap: 0.3,
      rank: 1,
      wet: 0.08,
      play(k, n) {
        const p = near(n, 1, 0.09);
        switch (n % 4) {
          case 0:
            chirp(k, 0, 480 * p, 860 * p, 0.2, 0.4);
            purr(k, 0.28, 1.1, 0.7);
            break;
          case 1:
            chirp(k, 0, 560 * p, 800 * p, 0.12, 0.35);
            chirp(k, 0.17, 640 * p, 1080 * p, 0.2, 0.4);
            purr(k, 0.42, 0.8, 0.5);
            break;
          case 2:
            purr(k, 0, 1.2, 0.7);
            chirp(k, 1.1, 700 * p, 620 * p, 0.24, 0.24);
            break;
          default:
            chirp(k, 0, 880 * p, 520 * p, 0.14, 0.32);
            chirp(k, 0.15, 500 * p, 980 * p, 0.22, 0.4);
            purr(k, 0.42, 0.9, 0.6);
        }
      },
    },
    // Three knocks, a ratchet, and it holds.
    build: {
      trim: 0.32,
      gap: 0.4,
      rank: 1,
      wet: 0.15,
      play(k, n) {
        [0, 0.15, 0.29].forEach((at, i) => {
          const p = near(n, i, 0.06) * (1 + i * 0.05);
          tone(k, { f: 340 * p, to: 230 * p, at, d: 0.055, v: 0.5, a: 0.001 });
          tone(k, { f: 790 * p, at, d: 0.03, v: 0.22, a: 0.001 });
          noise(k, { f: 1300, q: 1.6, at, d: 0.018, v: 0.5, a: 0.001 });
        });
        for (let i = 0; i < 5; i++) noise(k, { f: 2600 + 180 * i, q: 6, at: 0.41 + i * 0.03, d: 0.009, v: 0.32, a: 0.001 });
        thump(k, 0.6, 124, 64, 0.2, 0.6);
        pluck(k, 0.6, inChord(0, 53), 0.8, 0.26);
        pluck(k, 0.62, inChord(2, 53), 0.8, 0.22);
      },
    },
    // Older than the lanes. Something answers, far off.
    whale: {
      trim: 0.075,
      gap: 6,
      rank: 1,
      wet: 1,
      hall: true,
      dip: 6,
      play(k, n) {
        const f = inKey(0, 48);
        const songs = /** @type {Array<Array<[number, number]>>} */ ([
          [
            [0, 0.75],
            [0.2, 1],
            [0.42, 1.5],
            [0.56, 2],
            [0.68, 1.95],
            [0.84, 1.5],
            [1, 1.12],
          ],
          [
            [0, 1.5],
            [0.18, 1.34],
            [0.36, 1],
            [0.6, 1.5],
            [0.74, 2.25],
            [0.86, 2],
            [1, 1.5],
          ],
          [
            [0, 1],
            [0.3, 1.02],
            [0.46, 1.5],
            [0.52, 1.33],
            [0.6, 1.5],
            [0.72, 1.78],
            [1, 0.75],
          ],
        ]);
        sing(k, 0, 5.2, f, songs[n % 3], 0.42);
        tone(k, { f: f / 2, to: f * 0.56, d: 4.6, v: 0.14, env: SWELL });
        sing(k, 4.1, 3.2, f * 2, songs[(n + 1) % 3], 0.09);
      },
    },
    // Cloth drawn aside; cloth let fall.
    open: {
      trim: 0.636,
      gap: 0.06,
      rank: 0,
      wet: 0.08,
      play(k) {
        noise(k, { f: 520, to: 2500, q: 0.9, a: 0.055, d: 0.09, v: 0.4 });
        tone(k, { f: inKey(4, 62), at: 0.045, d: 0.13, v: 0.22, a: 0.006 });
      },
    },
    close: {
      trim: 0.58,
      gap: 0.06,
      rank: 0,
      wet: 0.05,
      play(k) {
        noise(k, { f: 2200, to: 420, q: 0.9, a: 0.02, d: 0.12, v: 0.4 });
        tone(k, { f: inKey(0, 57), to: inKey(0, 57) * 0.9, at: 0.07, d: 0.08, v: 0.3 });
      },
    },
  };

  /** @type {Partial<Record<Cue, { n: number, at: number, heat: number }>>} */
  let played = {};
  /** @type {Kit[]} */
  let sounding = [];
  let lastStart = -1;

  /** What a sound says, in words. @param {Cue} name @returns {string} */
  function words(name) {
    return HEARD[name] || '';
  }
  /** Captions, for the sounds that carry news. @type {Partial<Record<Cue, string>>} */
  const HEARD = {
    depart: 'A clamp lets go: under way',
    arrive: 'A latch and a hiss: arrived',
    survey: 'A ping, answered from further off',
    discover: 'Rising notes: something found',
    job: 'Paper and pen: agreed',
    kept: 'A stamp and a strum: contract kept',
    broken: 'A creak, then something gives: contract broken',
    hit: 'A heavy blow',
    win: 'Bells: won',
    lose: 'Three steps down: lost',
    alarm: 'Two growing tones: trouble',
    fray: 'Fibres parting: a port goes quiet',
    news: 'A telegraph key: news',
    rank: 'One note higher: new rank',
    knot: 'Thread drawn tight: a knot tied',
    charter: 'A great seal comes down',
    honk: 'Honk',
    pet: 'A purr',
    build: 'Three knocks and a ratchet',
    whale: 'Whale song',
  };

  /** Levels: the trims come from measuring rendered cues (loudest 400 ms, LUFS, sliders at full):
   *  taps near -31, everyday work near -24, events near -21, over a score that averages -36.
   *  A cue repeated quickly gets quieter instead of louder, cues that arrive together are
   *  dealt out one after another, and small ones are skipped when it is already busy.
   *  @param {Cue} name */
  function cue(name) {
    if (!ready || volumes.sfx <= 0 || !Object.hasOwn(CUES, name)) return;
    const { ctx } = rig;
    // While the device sleeps its clock stands still, and everything would land at once on waking.
    if (ctx.state !== 'running' && !offline() && Date.now() - woken > 400) return;
    const def = CUES[name],
      now = ctx.currentTime;
    const past = played[name] || { n: 0, at: -100, heat: 0 };
    if (now - past.at < def.gap) return;
    sounding = sounding.filter(k => k.end > now);
    if (sounding.length >= (def.rank ? 16 : 8)) return;
    const heat = past.heat * Math.exp((past.at - now) / 2) + 1;
    played[name] = { n: past.n + 1, at: now, heat };

    const t = Math.max(now + 0.005, Math.min(lastStart + 0.05, now + 0.25));
    lastStart = t;
    const pan = def.rank ? 0 : (vary(past.n, 99) - 0.5) * 0.4;
    const k = kit(rig.sfx, t, def.trim / (1 + 0.4 * (heat - 1)), pan, def.hall ? rig.hall : rig.room, def.wet);
    sounding.push(k);
    def.play(k, past.n);
    if (def.dip) {
      rig.dip.gain.cancelScheduledValues(t);
      rig.dip.gain.setTargetAtTime(0.5, t, 0.1);
      rig.dip.gain.setTargetAtTime(1, t + def.dip, 0.9);
    }
  }

  // --------------------------------------------------------------------- graph

  /** A room as decaying noise that loses its top as it fades.
   *  @param {BaseAudioContext} ctx @param {number} seconds @param {number} seed */
  function impulse(ctx, seconds, seed) {
    const size = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, size, ctx.sampleRate);
    const lead = ctx.sampleRate * 0.012;
    for (let side = 0; side < 2; side++) {
      const data = buffer.getChannelData(side),
        r = rng(seed + side);
      for (let i = 0, low = 0; i < size; i++) {
        const x = i / size;
        low += (r() * 2 - 1 - low) * (0.06 + 0.5 * (1 - x) ** 3);
        data[i] = low * Math.exp(-6.5 * x) * Math.min(1, i / lead) * Math.min(1, (1 - x) * 20);
      }
    }
    return buffer;
  }

  /** @param {BaseAudioContext} ctx @param {AudioBuffer} buffer @param {number} level @param {AudioNode} dest */
  function reverb(ctx, buffer, level, dest) {
    const low = ctx.createBiquadFilter(),
      room = ctx.createConvolver(),
      out = ctx.createGain();
    low.type = 'highpass';
    low.frequency.value = 170; // keeps the tail from turning to mud
    room.buffer = buffer;
    out.gain.value = level;
    low.connect(room).connect(out).connect(dest);
    return low;
  }

  /** Straight through until loud, then rounded off; nothing gets past 0.95. */
  const CEILING = Float32Array.from({ length: 2049 }, (_, i) => {
    const x = i / 1024 - 1,
      size = Math.abs(x);
    return Math.sign(x) * (size < 0.7 ? size : 0.7 + 0.25 * Math.tanh((size - 0.7) / 0.25));
  });

  /** @param {BaseAudioContext} ctx */
  function build(ctx) {
    const gain = (/** @type {number} */ value, /** @type {AudioNode} */ dest) => {
      const node = ctx.createGain();
      node.gain.value = value;
      node.connect(dest);
      return node;
    };
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = CEILING;
    ceiling.connect(ctx.destination);
    const after = gain(0.8, ceiling); // gives back what the compressor adds
    const squeeze = ctx.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.knee.value = 12;
    squeeze.ratio.value = 4;
    squeeze.attack.value = 0.004;
    squeeze.release.value = 0.18;
    squeeze.connect(after);
    const master = gain(1, squeeze);
    const sfx = gain(fader(volumes.sfx), master);
    const music = gain(fader(volumes.music) * SCORE_LEVEL, master);
    const dip = gain(1, music);
    const duck = gain(1, dip);
    const door = ctx.createBiquadFilter();
    door.type = 'lowpass';
    door.Q.value = 0.4;
    door.frequency.value = 9000;
    door.connect(duck);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0),
      r = rng(4242);
    for (let i = 0; i < data.length; i++) data[i] = r() * 2 - 1;
    const wave = (/** @type {number[]} */ partials) =>
      ctx.createPeriodicWave(new Float32Array(partials.length), Float32Array.from(partials));
    const longRoom = impulse(ctx, 3.4, 7);

    rig = {
      ctx,
      sfx,
      music,
      master,
      dip,
      duck,
      door,
      noise,
      pads: gain(1, door),
      bells: gain(1, door),
      harp: gain(0.0001, door),
      box: gain(0.0001, door),
      pulse: gain(0.0001, door),
      breath: gain(0.0001, door),
      room: reverb(ctx, impulse(ctx, 0.7, 3), 1.3, sfx),
      hall: reverb(ctx, longRoom, 1.7, sfx),
      scoreHall: reverb(ctx, longRoom, 2, door),
      yarn: wave([0, 1, 0.42, 0.26, 0.12, 0.1, 0.05, 0.04, 0.02]),
      reed: wave([0, 0.7, 0.9, 1, 0.8, 0.7, 0.5, 0.45, 0.3, 0.28, 0.2, 0.16, 0.12, 0.1]),
    };

    // The breath under the fray: always running, silent until something is wrong.
    const wind = ctx.createBufferSource(),
      band = ctx.createBiquadFilter(),
      dull = ctx.createBiquadFilter(),
      lung = ctx.createGain();
    const lfo = ctx.createOscillator(),
      depth = ctx.createGain();
    wind.buffer = noise;
    wind.loop = true;
    band.type = 'bandpass';
    band.frequency.value = 270;
    band.Q.value = 0.8;
    dull.type = 'lowpass';
    dull.frequency.value = 520;
    lung.gain.value = 0.5;
    lfo.frequency.value = 0.115;
    depth.gain.value = 0.42;
    lfo.connect(depth).connect(lung.gain);
    wind.connect(band).connect(dull).connect(lung).connect(rig.breath);
    wind.start();
    lfo.start();
  }

  const offline = () => 'startRendering' in rig.ctx;

  /** Builds the graph on a context and starts from silence.
   *  @param {BaseAudioContext} ctx */
  function attach(ctx) {
    build(ctx);
    aimed.clear();
    played = {};
    sounding = [];
    lastStart = -1;
    grain = 0;
    score = compose(mood.seed);
    ready = true;
    return { pump };
  }

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let sleeping;
  /** The game stops when its tab is hidden, and so does the band. */
  function follower() {
    const ctx = /** @type {AudioContext} */ (rig.ctx);
    clearTimeout(sleeping);
    if (document.hidden) {
      rig.master.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      sleeping = setTimeout(() => {
        ctx.suspend().catch(() => {});
      }, 350);
    } else {
      rig.master.gain.setTargetAtTime(1, ctx.currentTime, 0.25);
      ctx.resume().catch(() => {});
    }
  }

  function unlock() {
    if (refused) return;
    woken = Date.now();
    if (!ready) {
      const g = /** @type {{ AudioContext?: typeof AudioContext, webkitAudioContext?: typeof AudioContext }} */ (
        /** @type {unknown} */ (globalThis)
      );
      const Context = g.AudioContext || g.webkitAudioContext;
      if (!Context) return;
      try {
        attach(new Context());
      } catch {
        refused = true;
        return;
      }
      setInterval(() => {
        if (rig.ctx.state === 'running') pump();
      }, 200);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', follower);
    }
    if (rig.ctx.state !== 'running' && !offline()) /** @type {AudioContext} */ (rig.ctx).resume().catch(() => {});
  }

  /** @type {SoundApi & { _attach(ctx: BaseAudioContext): { pump(): void } }} */
  const api = {
    unlock,
    cue,
    words,
    mood(m) {
      mood = { scale: m.scale, fray: unit(m.fray), battle: m.battle, joy: unit(m.joy), paused: m.paused, seed: m.seed >>> 0 };
    },
    volume(music, sfx) {
      volumes.music = unit(music);
      volumes.sfx = unit(sfx);
      if (!ready) return;
      const now = rig.ctx.currentTime;
      rig.music.gain.setTargetAtTime(fader(volumes.music) * SCORE_LEVEL, now, 0.08);
      rig.sfx.gain.setTargetAtTime(fader(volumes.sfx), now, 0.03);
    },
    /** For tests only: plays into a context you own (an OfflineAudioContext) and leaves the clock
     *  to you. Call pump() about every 200 ms of that context's time, as the live game does. */
    _attach: attach,
  };
  return api;
})();

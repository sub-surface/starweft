/* STARWEFT fray.js - the thing that comes undone. It wakes, grows, knots into
   nests, and can be heard coming. DOM-free. */
// @ts-check

const Fray = (() => {
  const NAMES = [
    'the Moth-Hour',
    'the Long Unpicking',
    'the Loose Winter',
    'the Quiet Hem',
    'the Undersong',
    'the Ninth Knot',
    'the Thinning',
    'the Patient Fray',
    'the Grey Selvage',
    'the Dropped Stitch',
  ];
  /** How it behaves. `pace` scales the wait between moves, `grow` its growth.
   *  @type {Record<string, { name: string, desc: string, pace: number, grow: number, want: (s: State, y: Sys, home: number) => number }>} */
  const TEMPERS = {
    methodical: {
      name: 'Methodical',
      desc: 'It takes the nearest lane, every time.',
      pace: 1,
      grow: 1,
      want: (s, y, h) => 1 / (1 + h),
    },
    patient: {
      name: 'Patient',
      desc: 'It waits longer, and arrives stronger.',
      pace: 1.3,
      grow: 1.25,
      want: (s, y, h) => 1 / (1 + h),
    },
    hungry: {
      name: 'Hungry',
      desc: 'It goes where the people are.',
      pace: 0.9,
      grow: 0.95,
      want: (s, y) => (y.bodies.some(b => b.port) ? 3 : 0.4),
    },
    homesick: {
      name: 'Homesick',
      desc: 'It knows where you live, and is walking there.',
      pace: 1.25,
      grow: 1,
      want: (s, y, h) => 1 / Math.pow(1 + h, 3),
    },
  };

  /** @param {State} s @returns {void} */
  function begin(s) {
    s.fray.name = U.pick(s, NAMES);
    s.fray.temper = U.pick(s, Object.keys(TEMPERS));
    s.fray.origin = lair(s);
    s.fray.wake = 1e9;
  }
  /** Somewhere empty, neither next door nor out of reach. @param {State} s @returns {number} */
  function lair(s) {
    const d = U.hops(s.systems, [s.home]),
      far = Math.max(...d);
    const spots = s.systems.filter(
      y =>
        !y.wonder &&
        d[y.id] >= Math.min(6, far * 0.45) &&
        d[y.id] <= Math.max(8, far * 0.7) &&
        !y.bodies.some(b => b.port) &&
        y.bodies.length,
    );
    return (spots.length ? U.pick(s, spots) : s.systems[d.indexOf(far)]).id;
  }
  /** Set the clock. Called when the campaign proper starts. @param {State} s @returns {void} */
  function arm(s) {
    if (s.fray.on && s.fray.wake > 1e8)
      s.fray.wake = s.t + Math.round(D.TUNE.frayWake * Math.max(0.3, 1 + Paths.mod(s, 'frayStart')));
  }
  /** The second act will not wait for it. @param {State} s @returns {void} */
  function hurry(s) {
    if (s.fray.on && s.fray.wake > s.t + 150) s.fray.wake = s.t + 150;
  }
  /** @param {State} s @returns {boolean} */
  function awake(s) {
    return s.fray.on && s.t >= s.fray.wake;
  }
  /** @param {State} s @returns {number} systems it holds */
  function held(s) {
    let n = 0;
    for (const y of s.systems) if (y.fray >= 30) n++;
    return n;
  }

  /** @param {State} s @param {Sys} y @returns {void} */
  function knot(s, y) {
    if (y.fray < 30 || !y.bodies.length || y.bodies.some(b => b.sites.some(x => x.kind === 'nest' && !x.done))) return;
    const b = U.pick(s, y.bodies.filter(o => !o.port).length ? y.bodies.filter(o => !o.port) : y.bodies);
    b.sites = b.sites.filter(x => x.kind !== 'nest');
    b.sites.push({ kind: 'nest', name: Atlas.SITES.nest.name, done: false });
  }
  /** Choose where it goes next. Deep Ear or a Relay of your own hears at once; everyone else hears when it is close,
   *  or when somebody in a port says so. @param {State} s @returns {void} */
  function choose(s) {
    const t = TEMPERS[s.fray.temper],
      d = U.hops(s.systems, [s.home]),
      lanes = [];
    for (const y of s.systems)
      if (y.fray >= 60)
        for (const n of y.links) if (s.systems[n].fray < 8 && !World.holds(s, n)) lanes.push({ from: y.id, to: n });
    if (!lanes.length) {
      s.fray.next = null;
      return;
    }
    const pick = U.weighted(s, lanes, l => t.want(s, s.systems[l.to], d[l.to]) + 0.02) || lanes[0];
    const speed = Math.max(0.3, 1 + Paths.mod(s, 'fraySpeed')) * pace(s) * (1 + Math.min(0.5, held(s) * 0.012));
    s.fray.next = {
      from: pick.from,
      to: pick.to,
      at: s.t + Math.round((D.TUNE.fraySpread * t.pace) / speed),
      told: Paths.mod(s, 'deepEar') > 0 || s.ports.some(id => Eco.body(s, id).port?.mine.includes('relay')),
    };
  }
  /** It moves faster in later acts. @param {State} s @returns {number} */
  function pace(s) {
    return s.story.storm ? 2 : [1, 1, 1, 1.25, 1.4, 1.1][s.story.act] || 1;
  }

  /** Clear a nest. @param {State} s @param {number} sys @returns {void} */
  function purge(s, sys) {
    const y = s.systems[sys];
    for (const b of y.bodies) for (const x of b.sites) if (x.kind === 'nest') x.done = true;
    Paths.stat(s, 'purged');
    ebb(s, y, 45);
    if (Paths.mod(s, 'loomlight')) for (const n of y.links) if (s.systems[n].fray > 0) ebb(s, s.systems[n], 60);
    for (const b of y.bodies) if (b.port) b.port.mood = U.clamp(b.port.mood + 12, 0, 100);
    if (y.owner !== 'free') World.rep(s, y.owner, 6);
    s.score += 60;
    News.add(
      s,
      'you',
      'good',
      y.fray
        ? 'The nest at ' + y.name + ' is cut. The Fray there is down to ' + Math.round(y.fray) + '%.'
        : y.name + ' is clean.',
      sys,
    );
  }
  /** @param {State} s @param {Sys} y @param {number} n @returns {void} */
  function ebb(s, y, n) {
    const was = y.fray;
    y.fray = Math.max(0, was - n);
    if (was >= 15 && y.fray < 15) {
      y.fray = 0;
      Paths.stat(s, 'cleansed');
      for (const b of y.bodies) for (const x of b.sites) if (x.kind === 'nest') x.done = true;
    }
    wakePorts(s, y);
  }
  /** @param {State} s @param {Sys} y @returns {void} silent ports answer again */
  function wakePorts(s, y) {
    if (y.fray >= 40) return;
    for (const b of y.bodies)
      if (b.port?.silent && y.known !== 0 && !y.note.startsWith('There was a warmer')) {
        b.port.silent = false;
        b.port.mood = 40;
        News.say(s, 'recovered', 'good', { SYS: y.name, PORT: b.port.name }, y.id);
      }
  }

  /** @param {State} s @returns {void} */
  function tick(s) {
    const f = s.fray;
    if (!f.on || s.t < f.wake || s.story.act === 0) return;
    if (!f.woken) {
      const y = s.systems[f.origin];
      f.woken = true;
      y.fray = 62;
      knot(s, y);
      if (y.known === 0) y.known = 1;
      News.add(
        s,
        'fray',
        'bad',
        f.name[0].toUpperCase() + f.name.slice(1) + ' is awake at ' + y.name + '. ' + TEMPERS[f.temper].desc,
        y.id,
      );
      Story.letter(s, 'frayWakes', y.id);
      choose(s);
    }
    if (s.t % 10 === 0) {
      const grow = D.TUNE.frayGrow * TEMPERS[f.temper].grow * Math.max(0.3, 1 + Paths.mod(s, 'fraySpeed')) * pace(s);
      let worst = 0;
      for (const y of s.systems) {
        if (y.fray <= 0) continue;
        if (World.holds(s, y.id)) {
          ebb(s, y, 1.2);
          continue;
        }
        const was = y.fray;
        y.fray = Math.min(100, was + grow);
        if (was < 30 && y.fray >= 30) News.add(s, 'fray', 'bad', 'A nest has formed at ' + y.name + '.', y.id);
        knot(s, y);
        worst++;
        for (const b of y.bodies) {
          if (!b.port || b.port.silent) continue;
          b.port.mood = Math.max(0, b.port.mood - y.fray / 60);
          if (y.fray >= 100) {
            b.port.silent = true;
            News.say(s, 'silent', 'bad', { SYS: y.name, PORT: b.port.name }, y.id);
            Game.signal({ cue: 'fray', at: y.id, tone: 'bad', toast: b.port.name + ' has gone quiet.' });
          }
        }
      }
      f.peak = Math.max(f.peak, worst);
      if (!worst && s.story.act < 4) {
        // beaten back to nothing: a long quiet, and then somewhere else
        f.woken = false;
        f.next = null;
        f.origin = lair(s);
        f.wake = s.t + Math.round(D.TUNE.frayWake * 0.6);
        News.add(
          s,
          'fray',
          'good',
          'There is no Fray anywhere on the chart. People are saying so quietly, in case it hears.',
          s.home,
        );
        return;
      }
      if (!f.next) choose(s);
    }
    if (f.next && f.next.at - s.t <= D.TUNE.frayWarn) f.next.told = true;
    if (f.next && s.t >= f.next.at) {
      const y = s.systems[f.next.to],
        from = s.systems[f.next.from];
      if (from.fray >= 45 && !World.holds(s, y.id)) {
        y.fray = Math.max(y.fray, D.TUNE.fraySeed);
        if (y.known === 0) y.known = 1;
        const d = U.hops(s.systems, [s.home])[y.id];
        News.add(s, 'fray', 'bad', 'The Fray has crossed from ' + from.name + ' to ' + y.name + '.', y.id);
        if (y.id === s.home) Story.letter(s, 'homeStruck', y.id);
        else if (d <= 2) Story.letter(s, 'frayNear', s.home);
        for (const x of s.ships)
          if (x.order?.kind === 'loop' && x.order.stops.some(o => o.body >> 4 === y.id))
            Game.signal({
              cue: 'alarm',
              at: y.id,
              tone: 'bad',
              toast: 'The Fray has reached ' + y.name + ', on ' + x.name + "'s loop.",
            });
      }
      choose(s);
    }
    const home = s.systems[s.home];
    if (home.fray >= 100) Story.end(s, false, 'home', { PORT: home.bodies.find(b => b.port)?.port?.name || home.name });
  }

  return { TEMPERS, begin, arm, hurry, awake, held, purge, ebb, tick };
})();

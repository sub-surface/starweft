/* STARWEFT panels.js - what the interface says about the run, as plain HTML.
   Pure functions of State and Ui: nothing here changes anything. Buttons carry
   data-do="verb:arg:arg", and main.js is the only place that listens. */
// @ts-check

/** Interface state, owned by main.js and never saved with a run.
 *  @typedef {{ view: View, sheet: '' | 'jobs' | 'paths' | 'codex' | 'fleet', tab: string, codex: string, qty: number, craft: number, node: string, filter: string, speed: number, edit: { name: string, hue: number } | null, loop: { a: number, ga: string, b: number, gb: string } | null, say: { npc: string, text: string } | null, goals: boolean, narrow: boolean, layers: boolean, find: string,
 *   front: '' | 'title' | 'setup' | 'menu' | 'settings' | 'help' | 'chronicle' | 'postcard' | 'name', setup: Launch, code: string, cmds: CommandId[], card: number, ask: { text: string, yes: string, act: string } | null }} Ui */

const Panels = (() => {
  const e = Dom.esc,
    HUE = Paths.INFO;
  /** @param {number} t @returns {string} ticks as days */
  function days(t) {
    const d = t / D.TICKS_PER_DAY;
    return d < 1 ? 'under a day' : d < 9.5 ? U.plural(Math.round(d * 10) / 10, 'day') : Math.round(d) + ' days';
  }
  /** A plain chance, with no sign. @param {number} n @returns {string} */
  function odds(n) {
    return Math.round(n * 100) + '%';
  }
  /** @param {number} n @returns {string} */
  function cr(n) {
    return '<b class="cr">' + U.fmt(n) + '</b>';
  }
  /** @param {string} act @param {string} label @param {{ cls?: string, why?: string, title?: string, key?: string, on?: boolean, name?: string }} [o] @returns {string} */
  function btn(act, label, o = {}) {
    return (
      '<button type="button" class="btn ' + (o.cls || '') + (o.on ? ' on' : '') + '" data-do="' + e(act) + '"' +
      (o.why ? ' aria-disabled="true" data-why="' + e(o.why) + '"' : '') +
      (o.on !== undefined ? ' aria-pressed="' + o.on + '"' : '') + (o.name ? ' aria-label="' + e(o.name) + '"' : '') +
      (o.title || o.why ? ' data-tip="' + e(o.why || o.title) + '"' : '') + '>' + label +
      (o.key ? '<kbd>' + o.key + '</kbd>' : '') + '</button>'
    );
  }
  /** @param {string} spec @param {number} w @param {number} h @param {string} [cls] @param {boolean} [live] @returns {string} */
  function art(spec, w, h, cls = '', live = false) {
    return (
      '<canvas class="art ' + cls + '" data-art="' + e(spec) + '" style="width:' + w + 'px;height:' + h + 'px"' +
      (live ? ' data-live' : '') + ' aria-hidden="true"></canvas>'
    );
  }
  /** @param {number} v @param {string} cls @param {string} label @returns {string} */
  function bar(v, cls, label) {
    return (
      '<span class="bar ' + cls + '" role="img" aria-label="' + e(label) + '" data-tip="' + e(label) + '"><i style="width:' +
      Math.round(U.clamp(v, 0, 1) * 100) + '%"></i></span>'
    );
  }
  /** @param {string} text @param {number} [hue] @param {string} [tip] @returns {string} */
  function chip(text, hue, tip) {
    return (
      '<span class="chip"' + (hue !== undefined ? ' style="--h:' + hue + '"' : '') + (tip ? ' data-tip="' + e(tip) + '"' : '') +
      '>' + text + '</span>'
    );
  }
  /** @param {string} title @param {string} body @param {string} [extra] @returns {string} */
  function part(title, body, extra = '') {
    return body ? '<section class="part" data-key="' + title + '"><h3>' + title + extra + '</h3>' + body + '</section>' : '';
  }
  /** @param {{ npc?: string, look?: string, seed: number, faction: FactionId }} who `look` names a stock role, for people with no name @param {number} size @returns {string} */
  function face(who, size) {
    return art(
      'face:' +
        (who.look || (who.npc && Atlas.CAST.some(c => c.id === who.npc) ? who.npc : '')) + ':' + who.seed + ':' + who.faction,
      size,
      size,
      'face',
    );
  }
  /** @param {State} s @param {number} body @returns {string} */
  function place(s, body) {
    const b = Eco.body(s, body),
      y = s.systems[body >> 4];
    return b ? (b.port ? b.port.name : b.name) + (b.name.startsWith(y.name) ? '' : ', ' + y.name) : '?';
  }

  // ------------------------------------------------------------------ top bar
  /** @param {State} s @param {Ui} ui @returns {string} */
  function top(s, ui) {
    const names = ['Pause', 'Play', 'Fast', 'Fastest'],
      held = Fray.held(s),
      waiting = s.pending.length > 0;
    return (
      '<button type="button" class="brand" data-do="menu" aria-label="Menu"><span class="mark" aria-hidden="true"></span><span class="word">STARWEFT</span></button>' +
      '<div class="stats">' + '<span class="stat" data-tip="Credits">&curren; ' + cr(s.credits) + '</span>' +
      '<button type="button" class="stat" data-do="sheet:paths" data-tip="Insight: spend it on the Astrolabe">&#10022; <b>' +
      s.insight + '</b></button>' +
      '<span class="stat wide" data-tip="Slack: how many times the Guild will still help you out">&#8767; <b>' + s.slack +
      '</b></span>' +
      (Fray.awake(s)
        ? '<button type="button" class="stat fray" data-do="layer:fray" data-tip="' +
          e(
            s.fray.name +
              '. ' + Fray.TEMPERS[s.fray.temper].desc +
              (s.fray.next?.told ? ' Next: ' + s.systems[s.fray.next.to].name + ', in ' + days(s.fray.next.at - s.t) + '.' : ''),
          ) +
          '">&#8823; <b>' + held + '</b></button>'
        : '') +
      '<span class="stat day" data-tip="' + e(D.ACTS[s.story.act].name) + '">Day <b>' + Math.floor(s.t / D.TICKS_PER_DAY) +
      '</b></span></div>' + '<div class="clock' + (waiting ? ' waiting' : '') + '" role="group" aria-label="Speed">' +
      ['&#10074;&#10074;', '&#9654;', '&#9654;&#9654;', '&#9654;&#9654;&#9654;']
        .map((g, i) =>
          btn('speed:' + i, g, { on: ui.speed === i, name: names[i], title: names[i] + (i ? ' (' + i + ')' : ' (Space)') }),
        )
        .join('') +
      '</div>'
    );
  }

  // -------------------------------------------------------------------- goals
  /** @param {State} s @param {Ui} ui @returns {string} */
  function goals(s, ui) {
    const st = Story.step(s);
    if (ui.narrow && !ui.goals && ui.sheet !== 'fleet') return strip(s, st);
    const shut = ui.narrow && ui.sheet !== 'fleet' ? btn('goals', '&times;', { cls: 'x', name: 'Close' }) : '';
    if (st) {
      const n = Story.STEPS.indexOf(st) + 1;
      return (
        '<section class="goal ode" data-key="goal"><header>' + art('face:ode:1:free', 46, 46, 'face', true) +
        '<div><small>The Wake &middot; ' + n + ' of ' + Story.STEPS.length + '</small><h2>' + e(st.title) + '</h2></div>' + shut +
        '</header><p>' + e(Stories.TUTORIAL_LINES[st.id]) + '</p><p class="do"><b>' + e(st.goal) + '</b></p><div class="row">' +
        (st.id === 'done'
          ? btn('act:skip', 'Begin the round', { cls: 'main' })
          : (st.at
              ? btn('beacon:' + st.at(s), 'Show me', { cls: 'main' })
              : st.id === 'job'
                ? btn('sheet:jobs', 'Show me', { cls: 'main' })
                : st.id === 'loop'
                  ? btn('orders:' + (s.ships[0]?.id ?? -1), 'Show me', { cls: 'main' })
                  : '') + btn('act:skip', 'Skip', { cls: 'quiet', title: 'Leave the tutorial and start the campaign' })) +
        '</div></section>'
      );
    }
    if (s.story.act === 4) return lattice(s, shut);
    const act = D.ACTS[s.story.act],
      all = Story.knots(s),
      open = all
        .filter(k => !s.story.knots.includes(k.id))
        .map(k => ({ k, p: Story.progress(s, k) }))
        .sort((a, b) => b.p / b.k.goal - a.p / a.k.goal);
    const lead = Paths.STRANDS.map(k => open.find(o => o.k.strand === k)).filter(o => !!o),
      show = ui.goals ? open : open.filter(o => lead.includes(o)); // one of each kind, whichever is nearest
    const day =
      s.launch.mode === 'daily'
        ? '<p class="do">Ends in <b>' + days(D.TUNE.dailyTicks - s.t) + '</b>. Score <b>' + U.fmt(Story.score(s)) + '</b></p>'
        : '';
    return (
      '<section class="goal" data-key="goal"><header><div><small>' +
      (act.need
        ? 'Act ' + act.id + ' &middot; ' + s.story.knots.length + ' of ' + act.need + ' knots'
        : s.launch.mode === 'daily'
          ? 'Daily thread'
          : 'Free play &middot; ' + s.story.knots.length + ' of ' + all.length + ' knots') +
      '</small><h2>' + e(act.need ? act.name : 'Ambitions') + '</h2></div>' +
      (act.need
        ? '<span class="knots" aria-hidden="true">' +
          Array.from({ length: act.need }, (_, i) => '<i class="' + (i < s.story.knots.length ? 'tied' : '') + '"></i>').join(
            '',
          ) +
          '</span>'
        : '') +
      shut + '</header>' + day + '<ul class="aims">' + show
        .map(
          ({ k, p }) =>
            '<li data-key="' + k.id + '" style="--h:' + HUE[k.strand].hue + '"><span>' + HUE[k.strand].icon + ' ' + e(k.name) +
            '</span><em>' + U.fmt(p) + ' / ' + U.fmt(k.goal) + '</em>' + bar(p / k.goal, 'strand', k.line) + '<small>' +
            e(k.line) + '</small></li>',
        )
        .join('') +
      '</ul>' +
      (open.length > lead.length && !shut
        ? btn('goals', ui.goals ? 'Fewer' : 'All ' + open.length, { cls: 'quiet small' })
        : '') +
      '</section>'
    );
  }
  /** The same, in one line, for small screens. @param {State} s @param {ReturnType<typeof Story.step>} st @returns {string} */
  function strip(s, st) {
    const act = D.ACTS[s.story.act],
      storm = s.story.storm,
      k = Story.knots(s)
        .filter(o => !s.story.knots.includes(o.id))
        .sort((a, b) => Story.progress(s, b) / b.goal - Story.progress(s, a) / a.goal)[0];
    const text = st
      ? st.goal
      : storm
        ? 'Hold the Lattice: ' + Math.round(storm.hold) + '%'
        : s.story.act === 4
          ? 'Finish the Starbridge'
          : k
            ? k.line + ' ' + U.fmt(Story.progress(s, k)) + ' / ' + U.fmt(k.goal)
            : act.line;
    return (
      '<section class="goal strip" data-key="goal"><button type="button" data-do="goals" aria-expanded="false"><small>' +
      (st
        ? 'The Wake ' + (Story.STEPS.indexOf(st) + 1) + ' of ' + Story.STEPS.length
        : act.need
          ? 'Act ' + act.id + ', ' + s.story.knots.length + ' of ' + act.need
          : e(act.name)) +
      '</small><b>' + e(text) + '</b></button>' +
      (st?.id === 'done'
        ? btn('act:skip', 'Begin', { cls: 'main small' })
        : st?.at
          ? btn('beacon:' + st.at(s), 'Show me', { cls: 'main small' })
          : st?.id === 'job'
            ? btn('sheet:jobs', 'Show me', { cls: 'main small' })
            : st?.id === 'loop'
              ? btn('orders:' + (s.ships[0]?.id ?? -1), 'Show me', { cls: 'main small' })
              : '') +
      '</section>'
    );
  }
  /** Act 4: the bridge, then the storm. @param {State} s @param {string} shut a close button, when there is room for nothing else @returns {string} */
  function lattice(s, shut) {
    const st = s.story.storm,
      y = s.systems[s.story.lattice];
    if (st) {
      const h = Story.shelter(s),
        k = 1 - h.guns - h.friends - h.works,
        friends = Story.allies(s);
      return (
        '<section class="goal storm" data-key="goal"><header><div><small>The Unravelling &middot; ' + days(st.until - s.t) +
        ' to go</small><h2>Hold the Lattice</h2></div>' + shut + '</header>' +
        bar(st.hold / 100, 'hold', 'The bridge is holding at ' + Math.round(st.hold) + '%') + '<p>Holding at <b>' +
        Math.round(st.hold) + '%</b>. The storm lands at <b>' + Math.round(k * 100) +
        '%</b> strength.</p><ul class="notes"><li>Guns at the Lattice: &minus;' + Math.round(h.guns * 100) +
        '%</li><li data-tip="' + e(friends.join(', ') || 'Nobody yet') + '">Friends who came (' + friends.length + '): &minus;' +
        Math.round(h.friends * 100) + '%</li><li>Works you raised: &minus;' + Math.round(h.works * 100) + '%</li></ul>' +
        '<div class="row">' + btn('see:' + y.id, 'Show me', { cls: 'main' }) +
        btn('act:contribute:-1:insight', 'Give 1 insight', { why: s.insight ? '' : 'No insight left' }) + '</div></section>'
      );
    }
    const ready = Story.raised(s);
    return (
      '<section class="goal" data-key="goal"><header><div><small>Act 4 &middot; The Lattice</small><h2>' +
      (ready ? 'Raise the bridge' : 'Finish the Starbridge') + '</h2></div>' + shut + '</header>' + '<ul class="aims">' +
      Paths.STRANDS.map(
        k =>
          '<li data-key="' + k + '" style="--h:' + HUE[k].hue + '"><span>' + HUE[k].icon + ' ' + Story.PIECES[k].name +
          '</span><em>' + Math.floor(s.story.pieces[k]) + ' / 100</em>' +
          bar(s.story.pieces[k] / 100, 'strand', Story.PIECES[k].also) + '<small>' + e(Story.PIECES[k].also) + '</small></li>',
      ).join('') +
      '</ul>' +
      (ready
        ? '<p>The storm comes when you raise it. Bring guns and friends first: ' +
          U.plural(Story.allies(s).length, 'ally', 'allies') + ' will answer.</p>'
        : '<p class="dim">Extra work spills over to whichever piece needs it most.</p>') +
      '<div class="row">' +
      (ready
        ? btn('act:raise', 'Raise the bridge', { cls: 'main' })
        : btn('act:contribute:-1:insight', 'Give 1 insight', { why: s.insight ? '' : 'No insight to give' })) +
      btn('see:' + y.id, 'Show me') + '</div></section>'
    );
  }

  // -------------------------------------------------------------------- fleet
  /** What a ship is up to, in a few words. @param {State} s @param {Ship} x @returns {string} */
  function doing(s, x) {
    const o = x.order,
      tail =
        o?.kind === 'loop' ? ' on its loop' : o?.kind === 'survey' ? ', surveying' : o?.kind === 'patrol' ? ', on patrol' : '';
    if (x.leg) {
      const p = Fleet.plan(s, x, x.dest);
      return 'To ' + e(place(s, x.dest)) + (p ? ', ' + days(p.ticks) : '') + tail;
    }
    if (x.task === 'survey') return 'Reading ' + e(Eco.body(s, x.at).name) + ', ' + days(x.busy);
    if (o?.kind === 'loop' && o.paused) return 'Loop: ' + e(o.paused);
    if (x.task === 'hold') return 'Waiting, ' + days(x.busy);
    return 'At ' + e(place(s, x.at)) + tail;
  }
  /** @param {State} s @param {Ui} ui @returns {string} */
  function ships(s, ui) {
    return (
      '<div class="ships" data-key="ships">' + s.ships
        .map(x => {
          const st = Fleet.stats(s, x),
            used = Fleet.used(x);
          return (
            '<button type="button" class="ship' + (ui.view.ship === x.id ? ' on' : '') +
            (!x.leg && !x.busy && !x.order ? ' idle' : '') + '" data-key="s' + x.id + '" data-do="ship:' + x.id +
            '" aria-pressed="' + (ui.view.ship === x.id) + '">' + art('ship:' + x.hull + ':' + x.hue, 44, 30) + '<span><b>' +
            e(x.name) + '</b><small>' + doing(s, x) + '</small><span class="bars">' +
            bar(used / st.cargo, 'hold', 'Hold ' + used + ' of ' + st.cargo) +
            bar(x.hp / st.hp, x.hp < st.hp * 0.4 ? 'hull low' : 'hull', 'Hull ' + Math.round(x.hp) + ' of ' + st.hp) +
            '</span></span></button>'
          );
        })
        .join('') +
      '</div>'
    );
  }
  /** @param {State} s @param {Ui} ui @returns {string} */
  function fleet(s, ui) {
    return goals(s, ui) + (ui.narrow ? '' : ships(s, ui));
  }
  /** Phones keep the ships one tap away. @param {State} s @param {Ui} ui @returns {string} */
  function crew(s, ui) {
    return (
      sheetHead('Fleet', U.plural(s.ships.length, 'ship') + ' under your name.') + '<div class="sheetbody">' + ships(s, ui) +
      '</div>'
    );
  }

  // ---------------------------------------------------------------- inspector
  /** @param {State} s @param {Ui} ui @returns {string} */
  function inspect(s, ui) {
    const v = ui.view,
      c = ui.craft >= 0 ? s.crafts.find(o => o.id === ui.craft) : null,
      x = Fleet.byId(s, v.ship);
    if (c) return stranger(s, ui, c);
    if (ui.tab === 'ship' && x) return shipCard(s, ui, x);
    if (v.body >= 0 && Eco.body(s, v.body)) return world(s, ui, v.body);
    if (v.sys >= 0) return system(s, ui, s.systems[v.sys]);
    return '';
  }
  /** @param {string} title @param {string} sub @param {string} pic @returns {string} */
  function head(title, sub, pic = '') {
    return (
      '<header class="head">' + pic + '<div><h2>' + title + '</h2><p>' + sub + '</p></div>' +
      btn('close', '&times;', { cls: 'x', name: 'Close' }) + '</header>'
    );
  }
  /** What the journey costs. @param {State} s @param {Ship} x @param {number} body @returns {string} */
  function trip(s, x, body) {
    const p = Fleet.plan(s, x, body);
    return !p
      ? ''
      : '<p class="trip">' +
          days(p.ticks) + ' &middot; ' + (p.cost ? cr(p.cost) + ' fuel' : 'no fuel') + ' &middot; ' +
          (p.risk < 0.02 ? 'quiet lanes' : '<span class="' + (p.risk > 0.3 ? 'bad' : '') + '">' + odds(p.risk) + ' risk</span>') +
          '</p>';
  }
  /** The one big button: send the chosen ship here. @param {State} s @param {Ui} ui @param {number} body @returns {string} */
  function send(s, ui, body) {
    const x = Fleet.byId(s, ui.view.ship);
    if (!x) return s.ships.length ? '<p class="dim">Choose a ship to send it here.</p>' : '';
    if (x.at === body && !x.leg) return '';
    const p = Fleet.plan(s, x, body),
      y = s.systems[body >> 4];
    if (!p)
      return btn('noop', 'No charted way there', {
        cls: 'main wide',
        why: y.known < 1 ? 'Chart a lane to it first' : 'No known lane reaches it',
      });
    return btn('go:' + body, 'Send ' + e(x.name), { cls: 'main wide', key: 'Enter' }) + trip(s, x, body);
  }

  /** @param {State} s @param {Ui} ui @param {Sys} y @returns {string} */
  function system(s, ui, y) {
    if (y.known === 0) return head('Uncharted', 'Nobody has written this one down.');
    const star = D.STARS[y.star],
      trait = Atlas.SYS_TRAITS.find(t => t.id === y.trait),
      sec = s.sectors[y.sector],
      f = D.FACTIONS[y.owner],
      here = s.events.filter(o => o.sys === y.id),
      danger = World.danger(s, y.id);
    const target = (y.bodies.find(b => Eco.port(s, b.id)) || y.bodies.find(b => !b.scan) || y.bodies[0])?.id;
    const weaving = ui.view.weave >= 0 && ui.view.weave !== y.id ? Fleet.weaveCost(s, ui.view.weave, y.id) : null;
    const jobs = Jobs.active(s).filter(j => Jobs.where(j) === y.id),
      crafts = y.known >= 2 ? s.crafts.filter(c => c.sys === y.id && !c.leg && c.kind !== 'hauler').slice(0, 6) : [];
    return (
      head(e(y.name), star.name + (y.star2 ? ' and ' + D.STARS[y.star2].name.toLowerCase() : '') + ' &middot; ' + e(sec.name)) +
      '<div class="body"><div class="chips">' + (y.id === s.home ? chip('Home', 38) : '') + (y.wonder ? chip('Wonder', 45) : '') +
      chip(e(f.short), f.hue, f.name + '. ' + f.creed) +
      (danger > 0.02
        ? chip(
            (danger > 0.45 ? 'Dangerous' : danger > 0.18 ? 'Risky' : 'Fairly safe') + ' ' + odds(danger),
            350,
            'How likely pirates are to settle here',
          )
        : chip('Safe', 150)) +
      (y.fray > 0
        ? chip(
            'Fray ' + Math.round(y.fray) + '%',
            268,
            'At 100% the ports here fall silent. Clear its nest, answer relief contracts, or read its worlds.',
          )
        : '') +
      '</div>' + (y.note ? '<p class="note">' + e(y.note) + '</p>' : '') +
      (trait && y.known >= 2
        ? '<p class="trait ' + trait.tone + '"><b>' + e(trait.name) + '.</b> ' + e(trait.blurb) + '</p>'
        : '') +
      here.map(o => event(s, o)).join('') +
      (s.fray.next?.told && s.fray.next.to === y.id
        ? '<p class="trait bad"><b>The Fray is coming.</b> It crosses from ' +
          e(s.systems[s.fray.next.from].name) + ' in ' + days(s.fray.next.at - s.t) + '.</p>'
        : '') +
      (y.id === s.story.lattice && s.story.act === 4 ? bridge(s, ui) : '') +
      (weaving
        ? btn(
            'weave:' + ui.view.weave + ':' + y.id,
            'Weave a lane from ' + e(s.systems[ui.view.weave].name) + ' &middot; ' + U.fmt(weaving.cost),
            { cls: 'main wide', why: weaving.why },
          )
        : target !== undefined
          ? send(s, ui, target)
          : '') +
      jobs.map(j => jobLine(s, j)).join('') +
      part(
        'Worlds',
        y.known < 2
          ? '<p class="dim">Seen from a distance. Go there to learn what is in it.</p>' + worlds(s, y, false)
          : worlds(s, y, true),
      ) +
      part(
        'In the area',
        crafts
          .map(
            c =>
              '<button type="button" class="line" data-do="craft:' + c.id + '">' + art('craft:' + c.kind + ':' + c.hue, 26, 20) +
              '<span>' + e(c.name) + '</span><em class="' + (c.kind === 'pirate' ? 'bad' : '') + '">' +
              {
                hauler: 'Hauler',
                patrol: 'Patrol',
                pirate: 'Pirate',
                pilgrim: 'Pilgrims',
                colonist: 'Settlers',
                captain: 'Captain',
                whale: 'Whale',
                frayling: 'Loose thread',
              }[c.kind] +
              '</em></button>',
          )
          .join(''),
      ) +
      part(
        'Lanes',
        '<div class="lanes">' +
          y.links
            .map(n => s.systems[n])
            .map(n =>
              btn('see:' + n.id, n.known ? e(n.name) : 'Unknown', {
                cls: 'small quiet',
                why: n.known ? '' : 'Nobody has charted that end',
              }),
            )
            .join('') +
          (Paths.mod(s, 'weaveLanes') && y.known >= 2
            ? btn('weaving:' + y.id, ui.view.weave === y.id ? 'Now choose the far end' : 'Weave a new lane', {
                cls: 'small',
                on: ui.view.weave === y.id,
              })
            : '') +
          '</div>',
      ) +
      '</div>'
    );
  }
  /** @param {State} s @param {ActiveEvent} o @returns {string} */
  function event(s, o) {
    const d = World.eventDef(o.def),
      text = U.fill(d.body, World.vars(s, { sys: o.sys, body: o.body, ship: -1, npc: null, site: -1 }));
    return (
      '<p class="trait ' + d.tone + '"><b>' + d.icon + ' ' + e(d.name) + '.</b> ' + e(text) + ' <small>' + days(o.until - s.t) +
      ' left</small></p>'
    );
  }
  /** @param {State} s @param {Sys} y @param {boolean} full @returns {string} */
  function worlds(s, y, full) {
    return y.bodies
      .map(b => {
        const p = b.port,
          open = b.sites.filter(x => !x.done).length;
        return (
          '<button type="button" class="line world" data-key="b' + b.id + '" data-do="body:' + b.id + '">' +
          art('body:' + b.id, 34, 34) + '<span><b>' + e(b.name) + '</b><small>' +
          (p ? (p.silent ? 'Silent' : D.PORTS[p.kind].icon + ' ' + e(p.name)) : D.BODIES[b.type].name) + '</small></span><em>' +
          (!full
            ? ''
            : b.scan
              ? (open
                  ? '<i class="pip" data-tip="' +
                    U.plural(open, 'site') + ' to explore">' + '&#9670;'.repeat(Math.min(3, open)) + '</i>'
                  : '') + (b.life ? '<i class="pip pet" data-tip="' + e(b.life.name) + ' lives here">&#9829;</i>' : '')
              : '<i class="pip new" data-tip="Not surveyed">?</i>') +
          '</em></button>'
        );
      })
      .join('');
  }
  /** @param {State} s @param {Ui} ui @returns {string} */
  function bridge(s, ui) {
    const x = Fleet.byId(s, ui.view.ship),
      here = x && x.sys === s.story.lattice && !x.leg;
    const goods = Paths.STRANDS.flatMap(k => Story.PIECES[k].goods);
    return (
      '<div class="card"><h3>The Starbridge</h3>' +
      (here && x
        ? '<div class="row">' +
          (goods
            .filter(g => x.cargo[g])
            .map(g =>
              btn('act:contribute:' + x.id + ':' + g, D.GOODS[g].icon + ' Give ' + x.cargo[g] + ' ' + D.GOODS[g].name, {
                cls: 'main',
              }),
            )
            .join('') ||
            '<p class="dim">Nothing aboard ' + e(x.name) + ' that it can use. It wants alloy, tech, cloth and relics.</p>') +
          '</div>'
        : '<p class="dim">Bring a ship here with alloy, tech, cloth or relics.</p>') +
      '</div>'
    );
  }

  // -------------------------------------------------------------------- world
  /** @param {State} s @param {Ui} ui @param {number} id @returns {string} */
  function world(s, ui, id) {
    const b = Eco.body(s, id),
      y = s.systems[id >> 4],
      t = D.BODIES[b.type],
      p = b.port,
      x = Fleet.byId(s, ui.view.ship),
      here = !!x && x.at === id && !x.leg,
      trait = Atlas.BODY_TRAITS.find(o => o.id === b.trait);
    const tabs = p && !p.silent ? ['market', 'people', 'works', 'world'] : ['world'],
      tab = tabs.includes(ui.tab) ? ui.tab : tabs[0];
    const sub =
      '<button type="button" class="link" data-do="up">' + e(y.name) + '</button> &middot; ' + t.name +
      (b.scan ? ' &middot; ' + (b.temp - 273) + '&deg;C' : '');
    let main = '';
    if (tab === 'market' && p) main = market(s, ui, id, p, here ? x : undefined);
    else if (tab === 'people' && p) main = people(s, ui, id, p);
    else if (tab === 'works' && p) main = works(s, id, p, here ? x : undefined);
    else {
      main =
        (p?.silent
          ? '<p class="trait bad"><b>No answer from ' +
            e(p.name) + '.</b> The Fray has it. Bring the system below 40% and the lights may come back on.</p>'
          : '') +
        (b.scan
          ? '<p>' +
            e(t.desc) + '</p>' + (trait ? '<p class="trait good"><b>' + e(trait.name) + '.</b> ' + e(trait.blurb) + '</p>' : '') +
            (b.life
              ? '<div class="pet">' +
                art('critter:' + b.life.seed, 84, 72, '', true) + '<div><b>' + e(b.life.name) + '</b><p>It is ' + e(b.life.mood) +
                '. It eats ' + e(b.life.food) + '.</p>' +
                (s.pets.some(o => o.seed === b.life?.seed)
                  ? '<small>Already a friend of yours.</small>'
                  : btn('act:befriend:' + (x?.id ?? -1), 'Say hello', { why: here ? '' : 'Bring a ship here first' })) +
                '</div></div>'
              : '') +
            part(
              'Down there',
              b.sites
                .map(
                  (o, i) =>
                    '<div class="site' + (o.done ? ' done' : '') + '">' + art('site:' + o.kind + ':' + b.seed, 92, 46) +
                    '<div><b>' + e(o.name) + '</b><p>' + e(o.done ? 'You have been here.' : Atlas.SITES[o.kind].blurb) + '</p>' +
                    (o.done || !x
                      ? ''
                      : btn('act:land:' + x.id + ':' + id + ':' + i, o.kind === 'nest' ? 'Cut it out' : 'Land', {
                          cls: o.kind === 'nest' ? 'danger' : 'main',
                          title: here ? '' : e(x.name) + ' will fly there first',
                        })) +
                    '</div></div>',
                )
                .join('') || '<p class="dim">Nothing left to find. A good place to look at, though.</p>',
            )
          : '<p>' +
            'Nobody has read this world properly. A survey sells anywhere, and shows what is down there.' + '</p>' +
            (x
              ? btn(
                  'act:survey:' + x.id + ':' + id,
                  here ? 'Survey it &middot; ' + days(Fleet.surveyTicks(s, x)) : 'Send ' + e(x.name) + ' to survey',
                  { cls: 'main wide', key: 'Enter' },
                ) + (here ? '' : trip(s, x, id))
              : '')) +
        part(
          'Good for',
          '<p class="goods">' + t.goods.map(g => chip(D.GOODS[g].icon + ' ' + D.GOODS[g].name, D.GOODS[g].hue)).join('') + '</p>',
        ) +
        (b.scan
          ? '<div class="row">' +
            btn('postcard:' + id, 'Take a postcard', { cls: 'quiet small' }) +
            (!p && !b.named && y.id !== s.home ? btn('nameworld:' + id, 'Name this world', { cls: 'quiet small' }) : '') +
            '</div>'
          : '');
    }
    return (
      head(e(p ? p.name : b.name), sub, art('body:' + id, 58, 58, '', true)) +
      (tabs.length > 1
        ? '<div class="tabs" role="tablist">' +
          tabs
            .map(
              k =>
                '<button type="button" role="tab" aria-selected="' + (tab === k) + '" data-do="tab:' + k + '">' +
                { market: 'Market', people: 'People', works: 'Works', world: 'World' }[k] + '</button>',
            )
            .join('') +
          '</div>'
        : '') +
      '<div class="body">' + (here || (!p && !b.scan) ? '' : send(s, ui, id)) + main + '</div>'
    );
  }

  /** How dear is it, compared with its usual price? @param {GoodId} g @param {number} price @returns {string} */
  function mood(g, price) {
    const r = price / D.GOODS[g].base;
    return r > 1.45 ? 'dear' : r > 1.1 ? 'up' : r < 0.6 ? 'cheap' : r < 0.9 ? 'down' : '';
  }
  /** @param {State} s @param {Ui} ui @param {number} id @param {Port} p @param {Ship} [x] @returns {string} */
  function market(s, ui, id, p, x) {
    const live = !!x || (p.seen && p.seen.t === s.t),
      def = D.PORTS[p.kind],
      shut = World.closed(s, id),
      jobs = Jobs.active(s).filter(j => j.target === id && j.good);
    if (!p.seen)
      return (
        '<p>' + e(def.desc) + '</p><p class="dim">You have not seen this market. It ought to sell ' + list(def.makes) +
        ' and want ' + list(def.eats) + '.</p>'
      );
    const rows = D.GOOD_IDS.filter(
      g =>
        (p.stock[g] >= 1 || (x?.cargo[g] || 0) > 0 || def.eats[g]) &&
        (D.GOODS[g].cls !== 'rare' || p.stock[g] >= 1 || (x?.cargo[g] || 0) > 0),
    )
      .map(g => {
        const price = live ? Eco.price(s, id, g) : p.seen?.price[g] || 0,
          have = x?.cargo[g] || 0,
          G = D.GOODS[g],
          m = mood(g, price);
        const max = x ? Eco.maxBuy(s, x, g) : 0,
          n = ui.qty === 0 ? max : Math.min(ui.qty, max),
          k = ui.qty === 0 ? have : Math.min(ui.qty, have);
        const pay = x && n ? Math.ceil(Eco.quote(s, id, g, n, 'buy', x)) : 0,
          get = x && k ? Math.floor(Eco.quote(s, id, g, k, 'sell', x)) : 0,
          gain = get - k * (x?.basis[g] || 0);
        const contraband = G.illegal?.includes(s.systems[id >> 4].owner);
        return (
          '<tr data-key="' + g + '" class="' + m + '"><th scope="row" data-tip="' +
          e(G.desc + (contraband ? ' Contraband here.' : '')) + '"><i style="--h:' + G.hue + '">' + G.icon + '</i>' + G.name +
          (contraband ? ' <sup>!</sup>' : '') + '</th><td class="num">' + (live ? Math.floor(p.stock[g]) : '') +
          '</td><td class="num price">' + Math.round(price) + '<span aria-label="' +
          ({ dear: 'very dear', up: 'dear', cheap: 'very cheap', down: 'cheap' }[m] || 'usual price') + '">' +
          ({ dear: '&#9650;&#9650;', up: '&#9650;', cheap: '&#9660;&#9660;', down: '&#9660;' }[m] || '') + '</span></td>' +
          (x
            ? '<td class="num have">' +
              (have || '') + '</td><td>' +
              btn('act:buy:' + x.id + ':' + g + ':' + n, 'Buy', {
                cls: 'small',
                why: n
                  ? ''
                  : Fleet.free(s, x) <= 0
                    ? 'The hold is full'
                    : p.stock[g] < 1
                      ? 'None on the shelf'
                      : 'Not enough credits',
                title: n + ' for ' + U.fmt(pay),
                name: 'Buy ' + n + ' ' + G.name + ' for ' + U.fmt(pay),
              }) +
              '</td><td>' +
              (have
                ? btn('act:sell:' + x.id + ':' + g + ':' + k, 'Sell', {
                    cls: 'small ' + (gain > 0 ? 'good' : ''),
                    title: k + ' for ' + U.fmt(get) + (x.basis[g] ? ' (' + (gain >= 0 ? '+' : '') + U.fmt(gain) + ')' : ''),
                    name: 'Sell ' + k + ' ' + G.name + ' for ' + U.fmt(get),
                  })
                : '') +
              '</td>'
            : '') +
          '</tr>'
        );
      })
      .join('');
    return (
      (shut ? '<p class="trait bad"><b>Closed to trade</b> for now.</p>' : '') + jobs.map(j => jobLine(s, j)).join('') +
      (x
        ? '<div class="row spread"><div class="seg" role="group" aria-label="Amount">' +
          [
            [1, '1'],
            [10, '10'],
            [0, 'Max'],
          ]
            .map(([n, l]) => btn('qty:' + n, String(l), { on: ui.qty === n, cls: 'small' }))
            .join('') +
          '</div><small>Hold ' + Fleet.used(x) + ' / ' + Fleet.stats(s, x).cargo + '</small></div>'
        : live
          ? ''
          : '<p class="dim">Prices from ' + (s.t - p.seen.t < 10 ? 'today' : days(s.t - p.seen.t) + ' ago') + '.</p>') +
      '<table class="market"><thead><tr><th scope="col">Good</th><th scope="col">Shelf</th><th scope="col">Price</th>' +
      (x ? '<th scope="col">Yours</th><th scope="col" colspan="2"><span class="sr">Trade</span></th>' : '') +
      '</tr></thead><tbody>' + rows + '</tbody></table>' +
      (x
        ? (x.data
            ? btn('act:sellData:' + x.id, 'Sell ' + x.data + ' survey data for ' + U.fmt(Eco.dataWorth(s, x)), {
                cls: 'wide good',
              })
            : '') +
          yard(s, id, p, x) + leads(s, x)
        : '')
    );
  }
  /** @param {Hold} h @returns {string} */
  function list(h) {
    const a = /** @type {GoodId[]} */ (Object.keys(h)).map(g => D.GOODS[g].name.toLowerCase());
    return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || 'nothing in particular';
  }
  /** Good runs from here, using only markets the player has seen.
   *  @param {State} s @param {Ship} x @returns {string} */
  function leads(s, x) {
    const d = U.hops(s.systems, [x.sys]),
      best = [];
    for (const id of s.ports) {
      const p = Eco.port(s, id);
      if (!p?.seen || id === x.at || d[id >> 4] < 0 || d[id >> 4] > 6) continue;
      const t = Eco.bestTrade(s, x.at, id, Fleet.stats(s, x).cargo, { seen: true, ship: x });
      if (t && t.profit > 15) best.push({ id, t, v: t.profit / (30 + d[id >> 4] * 24) });
    }
    best.sort((a, b) => b.v - a.v);
    return part(
      'Worth carrying from here',
      best
        .slice(0, 3)
        .map(
          o =>
            '<div class="lead"><span>' + D.GOODS[o.t.good].icon + ' <b>' + D.GOODS[o.t.good].name + '</b> to ' +
            e(place(s, o.id)) + '<small>about ' + U.fmt(o.t.profit) + ' profit a trip, ' +
            (d[o.id >> 4] ? U.plural(d[o.id >> 4], 'lane') : 'without leaving the system') + '</small></span>' +
            btn('run:' + o.id + ':' + o.t.good + ':' + o.t.n, 'Buy and go', {
              cls: 'small',
              why: Fleet.free(s, x) ? '' : 'The hold is full',
            }) +
            btn('loop:' + x.at + ':' + o.t.good + ':' + o.id, 'Loop', {
              cls: 'small quiet',
              title: 'Fly this run on repeat, both ways, until told otherwise',
            }) +
            '</div>',
        )
        .join(''),
    );
  }
  /** @param {State} s @param {number} id @param {Port} p @param {Ship} x @returns {string} */
  function yard(s, id, p, x) {
    const cost = Fleet.repairCost(s, x),
      st = Fleet.stats(s, x),
      has = Fleet.hasYard(s, id);
    const mend =
      x.hp < st.hp
        ? btn('act:repair:' + x.id, 'Mend the hull &middot; ' + U.fmt(cost), {
            cls: 'wide',
            why: s.credits < 1 ? 'No credits' : '',
          })
        : '';
    if (!has) return mend;
    const room = D.HULLS[x.hull].slots - x.mods.length;
    return (
      mend +
      part(
        'Shipyard',
        '<details><summary>Fit ' +
          e(x.name) + ' &middot; ' + U.plural(room, 'slot') + ' free</summary>' + x.mods
            .map(
              m =>
                '<div class="lead"><span>' + D.MODULES[m].icon + ' <b>' + D.MODULES[m].name + '</b><small>' +
                e(D.MODULES[m].desc) + '</small></span>' + btn('act:unfit:' + x.id + ':' + m, 'Remove', { cls: 'small quiet' }) +
                '</div>',
            )
            .join('') +
          D.MODULE_IDS.filter(m => !x.mods.includes(m))
            .map(
              m =>
                '<div class="lead"><span>' + D.MODULES[m].icon + ' <b>' + D.MODULES[m].name + '</b><small>' +
                e(D.MODULES[m].desc) + '</small></span>' +
                btn('act:fit:' + x.id + ':' + m, U.fmt(D.MODULES[m].cost), {
                  cls: 'small',
                  why: room < 1 ? 'No free slot' : s.credits < D.MODULES[m].cost ? 'Not enough credits' : '',
                  name: 'Fit ' + D.MODULES[m].name,
                }) +
                '</div>',
            )
            .join('') +
          '</details>' + '<details><summary>Buy a ship &middot; ' + s.ships.length + ' of ' + Fleet.MAX + '</summary>' +
          D.HULL_IDS.map(h => {
            const H = D.HULLS[h],
              [k, r] = H.rank,
              low = Paths.rank(s, k) < r,
              price = Fleet.price(s, h);
            return (
              '<div class="lead hull">' + art('ship:' + h + ':' + s.launch.hue, 60, 40) + '<span><b>' + H.name + '</b><small>' +
              e(H.desc) + '</small><small class="spec">Hold ' + H.cargo + ' &middot; speed ' + H.speed + ' &middot; hull ' +
              H.hp + ' &middot; guns ' + H.guns + ' &middot; survey ' + H.survey + '</small></span>' +
              btn('act:buyShip:' + id + ':' + h, U.fmt(price), {
                cls: 'small',
                why: low
                  ? 'Needs ' + HUE[k].name + ' rank ' + r
                  : s.credits < price
                    ? 'Not enough credits'
                    : s.ships.length >= Fleet.MAX
                      ? 'The fleet is full'
                      : '',
                name: 'Buy ' + H.name,
              }) +
              '</div>'
            );
          }).join('') +
          '</details>',
      )
    );
  }
  /** @param {State} s @param {Ui} ui @param {number} id @param {Port} p @returns {string} */
  function people(s, ui, id, p) {
    const n = s.npcs['c' + id],
      near = s.ships.some(x => x.sys === id >> 4 && !x.leg),
      said = ui.say && n && ui.say.npc === n.id ? ui.say.text : '';
    const others = s.crafts
      .filter(c => c.npc && c.sys === id >> 4 && !c.leg && s.npcs[c.npc])
      .map(c => s.npcs[/** @type {string} */ (c.npc)]);
    return (
      '<p>' + e(D.PORTS[p.kind].desc) + '</p>' + bar(p.mood / 100, 'mood', 'Mood ' + Math.round(p.mood) + ' of 100') +
      '<p class="dim">Mood ' + Math.round(p.mood) + ': ' +
      (p.mood >= 85
        ? 'singing in the corridors'
        : p.mood >= 70
          ? 'content'
          : p.mood >= 45
            ? 'getting by'
            : p.mood >= 25
              ? 'worn thin'
              : 'frightened') +
      '. About ' + (p.pop >= 1 ? Math.round(p.pop * 10) / 10 + ' million' : Math.round(p.pop * 1000) + ' thousand') +
      ' people. Feed them and it rises.</p>' +
      (n
        ? person(s, n, said, near)
        : btn('meet:' + id, 'Hail the dock', { cls: 'main wide', why: near ? '' : 'Bring a ship here to talk' })) +
      others.map(o => person(s, o, ui.say?.npc === o.id ? ui.say.text : '', near)).join('') +
      part(
        'On the board here',
        Jobs.offers(s)
          .filter(j => j.from === id)
          .map(j => jobCard(s, j))
          .join('') || '<p class="dim">No contracts from here today.</p>',
      )
    );
  }
  /** @param {State} s @param {Npc} n @param {string} said @param {boolean} near @returns {string} */
  function person(s, n, said, near) {
    const cast = Atlas.CAST.find(c => c.id === n.id),
      trait = cast ? undefined : Atlas.NAMES.traits.find(t => t.id === n.trait);
    return (
      '<div class="person" data-key="p' + n.id + '">' + face({ npc: n.id, seed: n.seed, faction: n.faction }, 76) + '<div><b>' +
      e(n.name) + '</b><small>' +
      e(cast ? cast.role : { contact: 'Dockmaster', captain: 'Captain', outlaw: 'Wanted', crew: 'Crew', cast: '' }[n.role]) +
      (trait ? ' &middot; ' + e(trait.name) : '') + '</small>' + bar((n.bond + 100) / 200, 'bond', 'Bond ' + Math.round(n.bond)) +
      (said ? '<blockquote>' + e(said) + '</blockquote>' : cast ? '<p class="dim">' + e(cast.line) + '</p>' : '') +
      (n.memory.length ? '<small class="dim">' + e(n.memory[n.memory.length - 1].text) + '</small>' : '') +
      btn('talk:' + n.id, 'Talk', { cls: 'small', why: near ? '' : 'Nobody of yours is close enough' }) + '</div></div>'
    );
  }
  /** @param {State} s @param {number} id @param {Port} p @param {Ship} [x] @returns {string} */
  function works(s, id, p, x) {
    return (
      '<p>Works stay when you leave. Bring alloy, pay the crew, and the place is changed for good.</p>' +
      D.WORK_IDS.map(w => {
        const W = D.WORKS[w],
          c = Eco.workCost(s, w),
          up = p.works.includes(w);
        return (
          '<div class="lead' + (up ? ' built' : '') + '"><span>' + W.icon + ' <b>' + W.name + '</b><small>' + e(W.desc) +
          '</small></span>' +
          (up
            ? '<em>' + (p.mine.includes(w) ? 'Yours' : 'Standing') + '</em>'
            : btn('act:build:' + (x?.id ?? -1) + ':' + w, U.fmt(c.credits) + ' + ' + c.alloy + ' &#9635;', {
                cls: 'small',
                why: !x
                  ? 'Bring a ship here with ' + c.alloy + ' alloy'
                  : (x.cargo.ALLOY || 0) < c.alloy
                    ? 'Needs ' + c.alloy + ' alloy aboard'
                    : s.credits < c.credits
                      ? 'Not enough credits'
                      : '',
                name: 'Build ' + W.name,
              })) +
          '</div>'
        );
      }).join('')
    );
  }

  // --------------------------------------------------------------------- ship
  /** @param {State} s @param {Ui} ui @param {Ship} x @returns {string} */
  function shipCard(s, ui, x) {
    const st = Fleet.stats(s, x),
      trait = Atlas.NAMES.traits.find(t => t.id === x.captain.trait),
      goods = /** @type {GoodId[]} */ (Object.keys(x.cargo));
    const stat = /** @param {string} l @param {string | number} v @param {string} tip */ (l, v, tip) =>
      '<div data-tip="' + e(tip) + '"><dt>' + l + '</dt><dd>' + v + '</dd></div>';
    return (
      head(e(x.name), D.HULLS[x.hull].name + ' &middot; ' + doing(s, x), art('ship:' + x.hull + ':' + x.hue, 72, 48, '', true)) +
      '<div class="body">' +
      (ui.edit
        ? '<div class="card"><label>Name <input id="shipname" maxlength="24" data-edit="name" value="' +
          e(ui.edit.name) + '"></label><label>Paint <input id="shiphue" type="range" min="0" max="359" data-edit="hue" value="' +
          ui.edit.hue + '"></label><div class="row">' + btn('paint:' + x.id, 'Paint it', { cls: 'main' }) +
          btn('edit', 'Never mind', { cls: 'quiet' }) + '</div></div>'
        : '') +
      '<div class="row">' + btn('follow:' + x.id, 'Find', { cls: 'small', key: 'F' }) +
      btn('honk:' + x.id, 'Honk', { cls: 'small', key: 'H' }) +
      (ui.edit ? '' : btn('edit:' + x.id, 'Name and paint', { cls: 'small quiet' })) + '</div>' + '<dl class="spec">' +
      stat('Hold', Fleet.used(x) + ' / ' + st.cargo, 'What it can carry') +
      stat('Hull', Math.round(x.hp) + ' / ' + st.hp, 'At zero, the pods launch') +
      stat('Shield', st.shield, 'Absorbs the first of every blow') +
      stat('Guns', st.guns, 'Damage per order to fire. 12 or more counts as armed') +
      stat('Speed', st.speed.toFixed(2), 'Bigger is quicker') +
      stat('Survey', st.survey.toFixed(1), 'Reads a world in ' + days(Fleet.surveyTicks(s, x))) + '</dl>' +
      part(
        'Aboard',
        goods
          .map(
            g =>
              '<div class="line flat"><i style="--h:' + D.GOODS[g].hue + '">' + D.GOODS[g].icon + '</i><span>' + x.cargo[g] +
              ' ' + D.GOODS[g].name + '</span><em>' + (x.basis[g] ? 'paid ' + Math.round(x.basis[g] || 0) + ' each' : 'found') +
              '</em></div>',
          )
          .join('') +
          (x.data
            ? '<div class="line flat"><i style="--h:188">&#8984;</i><span>' +
              x.data + ' survey data</span><em>sells at any port</em></div>'
            : '') +
          x.pax
            .map(
              p =>
                '<div class="line flat"><i style="--h:38">&#9671;</i><span>' + e(p.name) + '</span><em>to ' + e(place(s, p.to)) +
                '</em></div>',
            )
            .join('') || '<p class="dim">Empty. A ship with nothing in it is only visiting.</p>',
      ) +
      part('Standing orders', orders(s, ui, x)) + '<div class="person">' +
      face({ seed: x.captain.seed, faction: 'mariners' }, 76) + '<div><b>' + e(x.captain.name) + '</b><small>' +
      (trait ? e(trait.name) : '') + '</small><p class="dim">' + (trait ? e(trait.perk) + ' <b>' + e(trait.fx) + '</b>' : '') +
      '</p></div></div>' +
      (x.mods.length
        ? part(
            'Fittings',
            x.mods
              .map(m => chip(D.MODULES[m].icon + ' ' + D.MODULES[m].name, HUE[D.MODULES[m].strand].hue, D.MODULES[m].desc))
              .join(''),
          )
        : '') +
      '<p class="dim small">Flown ' + U.plural(x.trips, 'trip') + ', earned ' + U.fmt(x.earned) + ', won ' +
      U.plural(x.wins, 'fight') + '.</p>' +
      (s.ships.length > 1 && x.at >= 0 && Eco.port(s, x.at)
        ? btn('scrap:' + x.id, 'Retire this ship', { cls: 'quiet small' })
        : '') +
      '</div>'
    );
  }
  /** @param {State} s @param {Ui} ui @param {Ship} x @returns {string} */
  function orders(s, ui, x) {
    const o = x.order;
    if (o) {
      const text =
        o.kind === 'loop'
          ? 'Flying between ' +
            o.stops.map(k => '<b>' + e(place(s, k.body)) + '</b>').join(' and ') + '. ' +
            U.plural(o.trips, 'delivery', 'deliveries') + ', ' + (o.profit >= 0 ? '+' : '') + U.fmt(o.profit) + ' credits.' +
            (o.paused ? ' <em>' + e(o.paused) + '.</em>' : '')
          : o.kind === 'survey'
            ? 'Wandering, reading everything it finds, selling the data.'
            : o.kind === 'patrol'
              ? 'Guarding <b>' + e(s.systems[o.sys].name) + '</b>.'
              : 'On an errand.';
      return '<p>' + text + '</p>' + btn('act:order:' + x.id + ':null', 'Stand down', { cls: 'wide' });
    }
    const L = ui.loop;
    if (L) {
      const ports = s.ports.filter(id => Eco.port(s, id)?.seen).sort((a, b) => (place(s, a) < place(s, b) ? -1 : 1));
      const opt = /** @param {number} v */ v =>
          ports
            .map(id => '<option value="' + id + '"' + (id === v ? ' selected' : '') + '>' + e(place(s, id)) + '</option>')
            .join(''),
        good = /** @param {string} v */ v =>
          '<option value="">nothing</option>' +
          D.GOOD_IDS.map(
            g => '<option value="' + g + '"' + (g === v ? ' selected' : '') + '>' + D.GOODS[g].name + '</option>',
          ).join('');
      return (
        '<div class="card loop"><label>From <select data-loop="a">' + opt(L.a) +
        '</select></label><label>carry <select data-loop="ga">' + good(L.ga) +
        '</select></label><label>to <select data-loop="b">' + opt(L.b) +
        '</select></label><label>and bring back <select data-loop="gb">' + good(L.gb) + '</select></label><div class="row">' +
        btn('loopset:' + x.id, 'Start the loop', {
          cls: 'main',
          why: L.a === L.b ? 'Choose two different ports' : !L.ga && !L.gb ? 'Choose something to carry' : '',
        }) +
        btn('loopedit:-1', 'Cancel', { cls: 'quiet' }) + '</div></div>'
      );
    }
    const auto = Paths.mod(s, 'autoSurvey'),
      pat = Paths.mod(s, 'patrol');
    return (
      '<div class="row">' +
      btn('loopedit:' + x.id, 'Trade loop', { title: 'Fly between two ports for good, buying and selling' }) +
      btn('act:order:' + x.id + ':survey', 'Survey alone', {
        why: auto ? '' : 'Learn Wandering Orders on the Astrolabe',
        title: 'Wander, survey, sell the data',
      }) +
      btn('act:order:' + x.id + ':patrol', 'Patrol here', {
        why: !pat ? 'Learn it on the Astrolabe, Combat strand' : Fleet.armed(s, x) ? '' : 'Needs 12 guns',
        title: 'Hunt pirates in this system',
      }) +
      '</div>'
    );
  }
  /** @param {State} s @param {Ui} ui @param {Craft} c @returns {string} */
  function stranger(s, ui, c) {
    const n = c.npc ? s.npcs[c.npc] : null,
      x = Fleet.byId(s, ui.view.ship),
      near = !!x && x.sys === c.sys && x.leg?.kind !== 'lane',
      f = c.foe ? D.FOES[c.foe] : null,
      job = s.jobs.find(j => j.craft === c.id && j.state === 'active');
    const what = {
      hauler: 'Independent hauler',
      patrol: 'Patrol',
      pirate: f?.name || 'Pirate',
      pilgrim: 'Pilgrim ship',
      colonist: 'Settlers',
      captain: 'Captain',
      whale: 'Lane whale',
      frayling: 'Loose thread',
    }[c.kind];
    return (
      head(
        e(c.name),
        what +
          ' &middot; ' + e(D.FACTIONS[c.faction].short) +
          (c.good ? ' &middot; carrying ' + D.GOODS[c.good].name.toLowerCase() : ''),
        art('craft:' + c.kind + ':' + c.hue, 64, 48, '', true),
      ) +
      '<div class="body">' +
      (job ? '<p class="trait good"><b>There is a price on this one.</b> ' + U.fmt(Jobs.worth(s, job)) + ' credits.</p>' : '') +
      (f
        ? '<p>' +
          e(f.desc) + '</p><dl class="spec"><div><dt>Hull</dt><dd>' + f.hp + '</dd></div><div><dt>Guns</dt><dd>' + f.guns +
          '</dd></div><div><dt>Shield</dt><dd>' + f.shield + '</dd></div></dl>'
        : '') +
      (c.kind === 'whale'
        ? '<p>Older than the lanes and slower than gossip. Ports are happier for a week after one goes by.</p>'
        : '') +
      (n ? person(s, n, ui.say?.npc === n.id ? ui.say.text : '', near) : '') + '<div class="row">' +
      (f && x
        ? btn('act:engage:' + x.id + ':' + c.id, 'Engage with ' + e(x.name), {
            cls: 'danger',
            why: near ? '' : 'Get into the same system first',
          })
        : '') +
      (x ? btn('honk:' + x.id, 'Honk', { why: near ? '' : 'Too far to hear' }) : '') + btn('see:' + c.sys, 'Find') +
      '</div></div>'
    );
  }

  // --------------------------------------------------------------- contracts
  /** @param {State} s @param {Job} j @returns {string} */
  function jobLine(s, j) {
    return (
      '<button type="button" class="line job" data-do="sheet:jobs"><i style="--h:' + HUE[j.strand].hue + '">' +
      Jobs.KINDS[j.kind].icon + '</i><span>' + e(j.title) +
      (j.need > 1 ? ' <small>' + j.done + ' / ' + j.need + '</small>' : '') + '</span><em>' + days(j.due - s.t) + '</em></button>'
    );
  }
  /** @param {State} s @param {Job} j @returns {string} */
  function jobCard(s, j) {
    const K = Jobs.KINDS[j.kind],
      mine = j.state === 'active',
      n = j.npc ? s.npcs[j.npc] : null,
      pay = Jobs.worth(s, j),
      span = mine ? Math.max(1, j.due - s.t) : Jobs.allowance(s, j, false),
      full = Jobs.active(s).length >= Jobs.slots(s) ? 'You are holding all you can' : '';
    const where = Jobs.where(j),
      carry = j.good ? s.ships.reduce((t, x) => t + (x.cargo[/** @type {GoodId} */ (j.good)] || 0), 0) : 0;
    return (
      '<article class="jobcard' + (mine ? ' mine' : '') + (j.pledged ? ' pledged' : '') + '" data-key="j' + j.id +
      '" style="--h:' + HUE[j.strand].hue + '"><header>' + (n ? face({ npc: n.id, seed: n.seed, faction: n.faction }, 44) : '') +
      '<div><small>' + K.icon + ' ' + K.name + (n ? ' &middot; ' + e(n.name) : '') + '</small><h3>' + e(j.title) +
      '</h3></div><strong>' + U.fmt(pay) + '</strong></header><p>' + e(j.brief) + '</p>' + '<p class="meta">' +
      (j.good
        ? chip(
            D.GOODS[j.good].icon + ' ' + (mine ? j.done + ' / ' : '') + j.need + ' ' + D.GOODS[j.good].name,
            D.GOODS[j.good].hue,
          ) + (mine && carry ? chip(carry + ' aboard', 150) : '')
        : j.need > 1
          ? chip((mine ? j.done + ' / ' : '') + j.need + ' worlds', 188)
          : '') +
      chip(days(span) + (mine ? ' left' : ''), mine && span < 60 ? 350 : undefined) +
      (j.faction !== 'free'
        ? chip(D.FACTIONS[j.faction].short + ' +' + j.rep, D.FACTIONS[j.faction].hue, 'Standing gained if you keep it')
        : '') +
      '</p>' + '<div class="row">' +
      (mine
        ? btn(
            'see:' + where + ':' + (j.kind === 'survey' || j.kind === 'bounty' || j.kind === 'purge' ? -1 : j.target),
            'Show me',
            { cls: 'main' },
          ) + btn('abandon:' + j.id, 'Let it go', { cls: 'quiet' })
        : btn('act:acceptJob:' + j.id + ':false', 'Accept', { cls: 'main', why: full }) +
          btn('act:acceptJob:' + j.id + ':true', 'Pledge &middot; ' + U.fmt(pay * 1.6), {
            why: full,
            title:
              'Stake your name: 60% more pay and double standing, in ' + days(Jobs.allowance(s, j, true)) +
              '. Breaking it costs double.',
          }) +
          btn('see:' + where, 'Map', { cls: 'quiet' })) +
      '</div></article>'
    );
  }
  /** @param {State} s @param {Ui} ui @returns {string} */
  function jobs(s, ui) {
    const mine = Jobs.active(s).sort((a, b) => a.due - b.due),
      d = U.hops(
        s.systems,
        s.ships.map(x => x.sys),
      ),
      offers = Jobs.offers(s)
        .filter(j => ui.filter === 'all' || j.strand === ui.filter)
        .sort((a, b) => d[Jobs.where(a)] - d[Jobs.where(b)]);
    return (
      sheetHead(
        'Contracts',
        'Anything you sign, you keep. Holding ' +
          mine.length + ' of ' + Jobs.slots(s) + (s.streak > 1 ? ', ' + s.streak + ' kept in a row' : '') + '.',
      ) +
      '<div class="sheetbody cols"><section><h3>Yours</h3>' +
      (mine.map(j => jobCard(s, j)).join('') ||
        '<p class="dim">Nothing signed. Take one from the board: the first good reputation is made of small ones.</p>') +
      '</section>' + '<section><h3>The board</h3><div class="seg" role="group" aria-label="Show">' +
      [
        ['all', 'All'],
        ['trade', 'Trade'],
        ['explore', 'Explore'],
        ['combat', 'Combat'],
      ]
        .map(([k, l]) => btn('filter:' + k, l, { on: ui.filter === k, cls: 'small' }))
        .join('') +
      '</div>' +
      (offers.map(j => jobCard(s, j)).join('') ||
        '<p class="dim">Nothing of that sort just now. Boards fill as places run short.</p>') +
      '</section></div>'
    );
  }
  /** @param {string} title @param {string} sub @returns {string} */
  function sheetHead(title, sub) {
    return (
      '<header class="sheethead"><div><h2>' + title + '</h2><p>' + sub + '</p></div>' +
      btn('sheet:', '&times;', { cls: 'x', name: 'Close' }) + '</header>'
    );
  }

  // --------------------------------------------------------------- astrolabe
  /** @param {State} s @param {Ui} ui @returns {string} */
  function paths(s, ui) {
    const C = 300,
      R = [0, 74, 138, 202, 262],
      /** @type {string[]} */ out = [],
      lines = [];
    /** @param {string} id @returns {{ x: number, y: number }} */
    const at = id => {
      const n = D.NODES[id],
        k = Paths.STRANDS.indexOf(n.strand),
        solo = Object.values(D.NODES).filter(o => o.strand === n.strand && o.ring === n.ring).length === 1,
        a = -Math.PI / 2 + (k * Math.PI * 2) / 3 + (solo ? 0 : (n.slot ? 1 : -1) * (n.ring === 1 ? 0.48 : 0.34));
      return { x: C + Math.cos(a) * R[n.ring], y: C + Math.sin(a) * R[n.ring] };
    };
    /** Where a name sits: beside, above or below its disc, whichever is clear. @param {string} id @param {{ x: number, y: number }} p @returns {string} */
    const tag = (id, p) => {
      const n = D.NODES[id],
        twin = Object.keys(D.NODES).find(o => o !== id && D.NODES[o].strand === n.strand && D.NODES[o].ring === n.ring),
        q = twin ? at(twin) : null,
        gap = 16 + n.ring * 2.2;
      const low = !q || p.y > q.y + 10,
        level = !!q && Math.abs(p.y - q.y) <= 10,
        side = low || (!level && n.ring < 3) ? 0 : level && q ? Math.sign(p.x - q.x) : Math.sign(p.x - C);
      return (
        '<text class="' + (side < 0 ? 'end' : side > 0 ? 'start' : '') + '" x="' + (p.x + side * gap).toFixed(1) + '" y="' +
        (side ? p.y + 4.5 : low ? p.y + 27 + n.ring * 2.2 : p.y - gap).toFixed(1) + '">'
      );
    };
    for (const id of Object.keys(D.NODES)) {
      const n = D.NODES[id],
        p = at(id),
        got = s.nodes.includes(id),
        can = Paths.canLearn(s, id).ok,
        sel = ui.node === id;
      if (n.ring === 1)
        lines.push(
          '<path class="thread' +
            (got ? ' got' : '') + '" style="--h:' + HUE[n.strand].hue + '" d="M' + C + ' ' + C + 'L' + p.x.toFixed(1) + ' ' +
            p.y.toFixed(1) + '"/>',
        );
      for (const o of Object.keys(D.NODES))
        if (D.NODES[o].strand === n.strand && D.NODES[o].ring === n.ring - 1) {
          const q = at(o);
          lines.push(
            '<path class="thread' +
              (got && s.nodes.includes(o) ? ' got' : '') + '" style="--h:' + HUE[n.strand].hue + '" d="M' + q.x.toFixed(1) + ' ' +
              q.y.toFixed(1) + 'L' + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + '"/>',
          );
        }
      out.push(
        '<g class="node' +
          (got ? ' got' : can ? ' can' : '') + (sel ? ' sel' : '') + '" style="--h:' + HUE[n.strand].hue +
          '" role="button" tabindex="0" data-do="node:' + id + '" aria-label="' +
          e(n.name + (got ? ', learned' : ', costs ' + n.cost + ' insight') + '. ' + n.desc) + '"><circle class="hit" cx="' +
          p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="27"/><circle class="disc" cx="' + p.x.toFixed(1) + '" cy="' +
          p.y.toFixed(1) + '" r="' + (10 + n.ring * 2.2) + '"/>' + tag(id, p) + e(n.name) + '</text></g>',
      );
    }
    const n = D.NODES[ui.node],
      can = n ? Paths.canLearn(s, ui.node) : null;
    return (
      sheetHead('The Astrolabe', 'You have <b>' + s.insight + '</b> insight. Ranks, knots and wonders earn more.') +
      '<div class="sheetbody cols astro"><div><svg viewBox="-55 0 710 590" aria-label="The Astrolabe">' + R.slice(1)
        .map(r => '<circle class="ring" cx="300" cy="300" r="' + r + '"/>')
        .join('') +
      Array.from({ length: 72 }, (_, i) => {
        const a = (i * Math.PI) / 36,
          r = i % 6 ? 286 : 280;
        return (
          '<path class="tick" d="M' + (C + Math.cos(a) * r).toFixed(1) + ' ' + (C + Math.sin(a) * r).toFixed(1) + 'L' +
          (C + Math.cos(a) * 292).toFixed(1) + ' ' + (C + Math.sin(a) * 292).toFixed(1) + '"/>'
        );
      }).join('') +
      lines.join('') + '<circle class="hub" cx="300" cy="300" r="13"/>' + out.join('') + '</svg></div>' + '<div>' +
      (n
        ? '<div class="card" style="--h:' +
          HUE[n.strand].hue + '"><small>' + HUE[n.strand].name + ' &middot; ring ' + n.ring + '</small><h3>' + e(n.name) +
          '</h3><p>' + e(n.desc) + '</p>' +
          (s.nodes.includes(ui.node)
            ? '<em>Learned</em>'
            : btn('act:learn:' + ui.node, 'Learn &middot; ' + n.cost + ' insight', {
                cls: 'main',
                why: can && !can.ok ? can.msg : '',
              })) +
          '</div>'
        : '<p class="dim">Choose a point on the dial. Each needs any point on the ring inside it.</p>') +
      '<ul class="ranks">' +
      Paths.STRANDS.map(k => {
        const r = Paths.rank(s, k),
          a = r ? D.TUNE.rank[r - 1] : 0,
          b = D.TUNE.rank[r];
        return (
          '<li style="--h:' + HUE[k].hue + '"><span>' + HUE[k].icon + ' <b>' + HUE[k].name + '</b> ' + HUE[k].ranks[r] +
          '</span><em>' + (b ? Math.floor(s.xp[k]) + ' / ' + b : 'complete') + '</em>' +
          bar(b ? (s.xp[k] - a) / (b - a) : 1, 'strand', b ? 'Next: ' + HUE[k].ranks[r + 1] : 'Nothing left to prove') + '</li>'
        );
      }).join('') +
      '</ul>' + part('Charters', s.charters.map(id => charter(id)).join('') || '<p class="dim">None signed yet.</p>') +
      '</div></div>'
    );
  }
  /** @param {string} id @returns {string} */
  function charter(id) {
    const c = D.CHARTERS[id];
    return (
      '<div class="charter" style="--h:' + (c.strand === 'any' ? 45 : HUE[c.strand].hue) + '"><b>' + e(c.name) + '</b><p>' +
      e(c.line) + '</p><p class="catch">' + e(c.catch) + '</p></div>'
    );
  }

  // ------------------------------------------------------------------- codex
  /** @param {State} s @param {Ui} ui @returns {string} */
  function codex(s, ui) {
    const tabs = [
        ['relay', 'Relay'],
        ['places', 'Places'],
        ['people', 'People'],
        ['creatures', 'Creatures'],
        ['story', 'Story'],
        ['ledger', 'Ledger'],
      ],
      tab = ui.codex;
    let main = '';
    if (tab === 'relay')
      main =
        '<ul class="news">' + s.news
          .slice(-60)
          .reverse()
          .map(
            n =>
              '<li class="' + e(n.tone) + ' ' + e(n.kind) + '"><time>Day ' + Math.floor(n.t / D.TICKS_PER_DAY) + '</time><span>' +
              e(n.text) + '</span>' +
              (n.sys >= 0 && s.systems[n.sys].known
                ? btn('see:' + n.sys, 'Map', { cls: 'small quiet', name: 'Show ' + s.systems[n.sys].name })
                : '') +
              '</li>',
          )
          .join('') +
        '</ul>';
    else if (tab === 'places') main = places(s, ui);
    else if (tab === 'people')
      main =
        '<div class="grid">' +
        (Object.values(s.npcs)
          .filter(n => n.met || n.role === 'cast')
          .sort((a, b) => b.bond - a.bond)
          .slice(0, 40)
          .map(n =>
            person(s, n, '', false).replace(
              /<button[^]*?<\/button>/,
              n.home >= 0 && s.systems[n.home >> 4]?.known
                ? btn('see:' + (n.home >> 4), 'Where they live', { cls: 'small quiet' })
                : '',
            ),
          )
          .join('') || '<p class="dim">You have not met anybody yet.</p>') +
        '</div>' +
        part(
          'Standing',
          '<div class="grid">' +
            D.FACTION_IDS.filter(f => f !== 'free')
              .map(
                f =>
                  '<div class="stand" style="--h:' + D.FACTIONS[f].hue + '"><b>' + D.FACTIONS[f].name + '</b><em>' +
                  Math.round(s.rep[f]) + '</em>' + bar((s.rep[f] + 100) / 200, 'strand', 'Standing ' + Math.round(s.rep[f])) +
                  '<small>' + e(D.FACTIONS[f].creed) + ' ' + e(D.FACTIONS[f].desc) + '</small></div>',
              )
              .join('') +
            '</div>',
        );
    else if (tab === 'creatures')
      main =
        '<div class="grid">' +
        (s.pets
          .map(
            (p, i) =>
              '<div class="petcard' + (i === s.pet ? ' on' : '') + '" data-key="pet' + p.seed + '">' +
              art('critter:' + p.seed, 130, 110, '', true) + '<b>' + e(p.name) + '</b><small>It is ' + e(p.mood) + '. It eats ' +
              e(p.food) + '.</small><div class="row">' +
              (i === s.pet
                ? btn('pet', 'Pet', { cls: 'main small', key: 'P' })
                : btn('act:favourite:' + i, 'Good cushion', { cls: 'small' })) +
              '</div></div>',
          )
          .join('') || '<p class="dim">No creatures aboard yet. Survey living worlds, bring any cargo, and say hello.</p>') +
        '</div>';
    else if (tab === 'story') {
      const got = Atlas.FRAGMENTS.filter(f => s.flags['frag_' + f.id]);
      main =
        '<p class="dim">' + got.length + ' of ' + Atlas.FRAGMENTS.length +
        ' fragments. Surveys, wonders and careful choices turn up more.</p>' +
        Atlas.EPOCHS.map(p => {
          const mine = got.filter(f => f.epoch === p.id);
          return (
            '<section class="epoch"><h3>' + e(p.name) + ' <small>' + e(p.when) + '</small></h3><p>' + e(p.text) + '</p>' + mine
              .map(f => '<details class="frag"><summary>' + e(f.title) + '</summary><p>' + e(f.text) + '</p></details>')
              .join('') +
            '</section>'
          );
        }).join('');
    } else main = ledger(s);
    return (
      sheetHead(
        'Codex',
        e(s.fray.on && Fray.awake(s) ? 'The adversary this time is ' + s.fray.name + '.' : 'What you know, and who you know.'),
      ) +
      '<div class="tabs" role="tablist">' + tabs
        .map(
          ([k, l]) =>
            '<button type="button" role="tab" aria-selected="' + (tab === k) + '" data-do="codex:' + k + '">' + l + '</button>',
        )
        .join('') +
      '</div><div class="sheetbody">' + main + '</div>'
    );
  }
  /** Every charted system, nearest first. @param {State} s @param {Ui} ui @returns {string} */
  function places(s, ui) {
    const d = U.hops(s.systems, [Fleet.byId(s, ui.view.ship)?.sys ?? s.home]),
      q = ui.find.trim().toLowerCase();
    const hits = s.systems
      .filter(
        y =>
          y.known &&
          (!q ||
            y.name.toLowerCase().includes(q) ||
            y.bodies.some(b => (y.known > 1 && b.name.toLowerCase().includes(q)) || b.port?.name.toLowerCase().includes(q))),
      )
      .sort((a, b) => (d[a.id] < 0 ? 999 : d[a.id]) - (d[b.id] < 0 ? 999 : d[b.id]));
    return (
      '<label class="find"><span class="sr">Find a place</span><input id="find" type="search" placeholder="A star, a world, a port" value="' +
      e(ui.find) + '"></label><ul class="places">' + hits
        .slice(0, 80)
        .map(
          y =>
            '<li data-key="y' + y.id + '"><button type="button" class="line" data-do="see:' + y.id + '"><i style="color:' +
            D.STARS[y.star].tint + '">&#9679;</i><span><b>' + e(y.name) + '</b><small>' +
            (y.known < 2
              ? 'Not visited'
              : e(
                  y.bodies
                    .filter(b => b.port && !b.port.silent)
                    .map(b => D.PORTS[/** @type {Port} */ (b.port).kind].icon + ' ' + /** @type {Port} */ (b.port).name)
                    .join(', '),
                ) || U.plural(y.bodies.length, 'quiet world')) +
            '</small></span><em>' + (d[y.id] === 0 ? 'here' : d[y.id] < 0 ? 'cut off' : U.plural(d[y.id], 'lane')) +
            '</em></button></li>',
        )
        .join('') +
      '</ul>' +
      (hits.length > 80
        ? '<p class="dim">And ' + (hits.length - 80) + ' farther out.</p>'
        : hits.length
          ? ''
          : '<p class="dim">Nothing charted by that name.</p>')
    );
  }
  /** @param {State} s @returns {string} */
  function ledger(s) {
    const st = s.stats,
      row = /** @param {string} l @param {number | string} v */ (l, v) => '<div><dt>' + l + '</dt><dd>' + v + '</dd></div>',
      worlds = s.systems.reduce((t, y) => t + y.bodies.length, 0);
    return (
      '<canvas class="art tapestry" data-art="tapestry" style="width:100%;height:150px" role="img" aria-label="The run so far as a woven cloth"></canvas><p class="dim">Every delivery, survey and victory leaves a thread.</p><dl class="spec wide">' +
      row('Score', U.fmt(Story.score(s))) + row('Trading profit', U.fmt(st.profit)) +
      row('Contracts kept', st.jobsKept + ' of ' + (st.jobsKept + st.jobsBroken)) +
      row('Systems visited', st.charted + ' of ' + s.systems.length) + row('Worlds surveyed', st.surveyed + ' of ' + worlds) +
      row('Expeditions', st.landings) + row('Wonders', st.wonders) + row('Fights won', st.battles) +
      row('Bounties', st.bounties) + row('Nests cleared', st.purged) + row('Works raised', st.works) +
      row('Ships lost', st.shipsLost) + '</dl>' + '<p class="dim">Share this galaxy: <code>' + e(Store.code(s.launch)) +
      '</code></p><div class="row">' + btn('copy', 'Copy the code', { cls: 'small' }) +
      btn('save:tapestry', 'Save the cloth as a picture', { cls: 'small quiet' }) + '</div>'
    );
  }

  // ---------------------------------------------------------------- dock, ticker
  /** @param {State} s @param {Ui} ui @returns {string} */
  function dock(s, ui) {
    const n = Jobs.active(s).length,
      late = Jobs.active(s).some(j => j.due - s.t < 60),
      learn = s.insight > 0 && Object.keys(D.NODES).some(id => Paths.canLearn(s, id).ok);
    /** @type {Array<[Ui['sheet'], string, string, string, string]>} */
    const items = [
      ['', 'Map', 'M', '&#10041;', ''],
      ['jobs', 'Contracts', 'J', '&#9636;', n ? '<i class="badge' + (late ? ' late' : '') + '">' + n + '</i>' : ''],
      ['paths', 'Astrolabe', 'K', '&#9678;', learn ? '<i class="badge new">' + s.insight + '</i>' : ''],
      ['codex', 'Codex', 'C', '&#9776;', ''],
    ];
    if (ui.narrow) items.splice(1, 0, ['fleet', 'Fleet', '', '&#9656;', '']);
    const L = ui.view.layer,
      pop = !ui.layers
        ? ''
        : '<div class="pop" role="group" aria-label="Map layers">' +
          [
            ['price', 'Prices, as last seen'],
            ['fray', 'The Fray'],
            ['owner', 'Who runs it'],
            ['danger', 'Danger'],
          ]
            .map(([k, n]) => btn('layer:' + k, n, { on: L === k, cls: 'small' }))
            .join('') +
          (L === 'price'
            ? '<div class="goodsel">' +
              D.GOOD_IDS.map(g =>
                btn('layer:price:' + g, D.GOODS[g].icon, {
                  on: ui.view.good === g,
                  cls: 'small',
                  title: D.GOODS[g].name,
                  name: D.GOODS[g].name,
                }),
              ).join('') +
              '</div>'
            : '') +
          '</div>';
    return (
      pop + items
        .map(
          ([id, name, key, icon, badge]) =>
            '<button type="button" data-do="sheet:' + id + '" class="' + (ui.sheet === id ? 'on' : '') + '" aria-pressed="' +
            (ui.sheet === id) + '" data-tip="' + name + (key ? ' (' + key + ')' : '') + '"><span aria-hidden="true">' + icon +
            '</span>' + name + badge + '</button>',
        )
        .join('') +
      '<button type="button" data-do="layers" class="layer' + (ui.view.layer !== 'none' ? ' on' : '') +
      '" data-tip="Map layer (L)"><span aria-hidden="true">&#9635;</span>' +
      {
        none: 'Layers',
        price: 'Prices' + (ui.view.good ? ': ' + D.GOODS[ui.view.good].name : ''),
        fray: 'The Fray',
        owner: 'Factions',
        danger: 'Danger',
      }[ui.view.layer] +
      '</button>'
    );
  }
  /** @param {State} s @returns {string} */
  function ticker(s) {
    const n = [...s.news].reverse().find(o => o.kind !== 'you') || s.news[s.news.length - 1];
    return n
      ? '<button type="button" data-do="' +
          (n.sys >= 0 && s.systems[n.sys].known ? 'see:' + n.sys : 'relay') + '" class="' + e(n.tone) + '"><b>Relay</b> ' +
          e(n.text) + '</button>'
      : '';
  }

  return { days, odds, btn, art, bar, chip, face, place, charter, top, fleet, crew, inspect, jobs, paths, codex, dock, ticker };
})();

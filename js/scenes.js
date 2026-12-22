/* STARWEFT scenes.js - everything that takes the whole screen: the title, setting
   up a run, encounters, fights, charters, endings, and the quiet menus. Pure
   HTML from state, like panels.js; main.js does the listening. */
// @ts-check

const Scenes = (() => {
  const e = Dom.esc,
    { btn, art, chip, face, odds, days } = Panels,
    HUE = Paths.INFO;
  /** @param {string} cls @param {string} label @param {string} body @returns {string} */
  function frame(cls, label, body) {
    return '<div class="frame ' + cls + '" data-label="' + e(label) + '" tabindex="-1">' + body + '</div>';
  }
  /** @param {string} text @returns {string} */
  function paras(text) {
    return text
      .split(/\n\n+/)
      .map(p => '<p>' + e(p) + '</p>')
      .join('');
  }
  /** @param {string} to @returns {string} */
  function back(to) {
    return btn('front:' + to, '&larr; Back', { cls: 'quiet back' });
  }

  // -------------------------------------------------------------------- title
  /** Today's shared thread: the date decides everything. @param {string} date @returns {Launch} */
  function daily(date) {
    const r = U.stream('daily:' + date),
      pick = /** @template T @param {T[]} a @returns {T} */ a => U.pick(r, a);
    const conds = Object.keys(D.CONDITIONS),
      one = pick(conds),
      two = pick(conds.filter(c => c !== one && c !== 'ironThread'));
    return Object.assign({}, Game.DEFAULTS, {
      mode: 'daily',
      seed: 'day-' + date,
      archetype: pick(/** @type {ArchetypeId[]} */ (Object.keys(D.ARCHETYPES))),
      pressure: 'standard',
      size: 'small',
      shape: pick(/** @type {Launch['shape'][]} */ (['spiral', 'ring', 'clusters', 'disc'])),
      home: 'wild',
      conditions: [one, two],
      fray: true,
      tutorial: false,
      hue: Math.floor(U.rnd(r) * 360),
    });
  }
  /** @param {State | null} run @param {Chronicle} c @param {string} date @param {boolean} old @param {boolean} aside @returns {string} */
  function title(run, c, date, old, aside) {
    const fresh = !run && !c.tutorialDone && !c.runs.length,
      day = daily(date),
      best = c.daily[day.seed];
    const item = /** @param {string} act @param {string} name @param {string} line @param {string} [cls] */ (
      act,
      name,
      line,
      cls = '',
    ) =>
      '<button type="button" class="choice ' + cls + '" data-do="' + act + '"><b>' + name + '</b><small>' + line +
      '</small></button>';
    return frame(
      'title',
      'STARWEFT',
      '<h1><span>STAR</span><span>WEFT</span></h1><p class="tagline">The lanes came apart. People are still at both ends.<br>Trade between them, chart what is past them, stand guard over them.</p><div class="menu">' +
        (run
          ? item(
              'continue',
              'Continue',
              e(run.ships[0]?.name || 'Your thread') +
                ', day ' + Math.floor(run.t / D.TICKS_PER_DAY) + ', ' +
                (run.over ? 'the last page' : e(D.ACTS[run.story.act].name)),
              'main',
            )
          : '') +
        (fresh ? item('quick', 'Wake up', 'Start the campaign. The first quarter hour teaches as it goes.', 'main') : '') +
        item('setup:campaign', 'Campaign', 'Four acts, one adversary, three ways to answer it.', !run && !fresh ? 'main' : '') +
        item('setup:free', 'Free play', 'Your galaxy, your rules, no last page.') +
        item(
          'setup:daily',
          'Daily thread',
          'One galaxy for everyone today. ' +
            (best ? 'Your best: ' + U.fmt(best) + '.' : D.TUNE.dailyTicks / D.TICKS_PER_DAY + ' days on the clock.'),
        ) +
        '</div><div class="row">' + btn('front:chronicle', 'Chronicle', { cls: 'quiet' }) +
        btn('front:help', 'How to play', { cls: 'quiet' }) + btn('front:settings', 'Settings', { cls: 'quiet' }) + btn('file', 'Open a saved file', { cls: 'quiet' }) + '</div>' +
        (old
          ? '<p class="dim small">A save from the older STARWEFT is still in this browser. This version cannot open it, and has not touched it.</p>'
          : '') +
        (aside
          ? '<p class="small bad">Your last run would not open. It has been put to one side in this browser, not deleted.</p>'
          : ''),
    );
  }

  // -------------------------------------------------------------------- setup
  /** @param {Launch} l @returns {number} */
  function multiplier(l) {
    return Math.max(0.3, D.PRESSURES[l.pressure].score + l.conditions.reduce((t, c) => t + D.CONDITIONS[c].score, 0));
  }
  /** @param {Ui} ui @returns {string} */
  function setup(ui) {
    const l = ui.setup,
      locked = l.mode === 'daily';
    /** @param {string} key @param {string} title @param {Array<[string, string, string]>} opts @param {string} now */
    const seg = (key, title, opts, now) =>
      '<div class="opt"><span>' + title + '</span><div class="seg" role="group" aria-label="' + title + '">' + opts
        .map(([v, name, tip]) =>
          btn('set:' + key + ':' + v, name, {
            on: now === v,
            cls: 'small',
            title: tip,
            why: locked && now !== v ? 'The day decides this one' : '',
          }),
        )
        .join('') +
      '</div></div>';
    return frame(
      'setup',
      'New run',
      '<header class="sheethead"><div><h2>' +
        { campaign: 'Campaign', free: 'Free play', daily: 'Daily thread' }[l.mode] + '</h2><p>' +
        {
          campaign: 'From one ship and one system to the far side of the storm.',
          free: 'No acts and no ending unless you want one. The ambitions are still there.',
          daily: 'The same galaxy and the same rules for everybody, until midnight UTC.',
        }[l.mode] +
        '</p></div>' + back('title') + '</header>' +
        '<div class="sheetbody cols wide"><div><h3>Who is flying</h3><div class="archs">' +
        /** @type {ArchetypeId[]} */ (Object.keys(D.ARCHETYPES))
          .map(id => {
            const a = D.ARCHETYPES[id],
              on = l.archetype === id;
            return (
              '<button type="button" class="arch' + (on ? ' on' : '') + '" aria-pressed="' + on + '" style="--h:' +
              HUE[a.strand].hue + '" data-do="set:archetype:' + id + '"' +
              (locked && !on ? ' aria-disabled="true" data-why="The day decides this one"' : '') + '>' +
              art('ship:' + a.hull + ':' + l.hue, 96, 56) + '<b>' + a.name + '</b><small>' + e(a.bend) +
              '</small><small class="catch">' + e(a.liability) + '</small></button>'
            );
          })
          .join('') +
        '</div><h3>How hard it pushes back</h3><div class="press">' +
        /** @type {PressureId[]} */ (Object.keys(D.PRESSURES))
          .map(
            id =>
              '<button type="button" class="arch' + (l.pressure === id ? ' on' : '') + '" aria-pressed="' + (l.pressure === id) +
              '" data-do="set:pressure:' + id + '"' +
              (locked && l.pressure !== id ? ' aria-disabled="true" data-why="The day decides this one"' : '') + '><b>' +
              D.PRESSURES[id].name + '</b><small>' + e(D.PRESSURES[id].desc) + '</small></button>',
          )
          .join('') +
        '</div>' + '<h3>Conditions <small>up to three</small></h3><div class="conds">' + Object.keys(D.CONDITIONS)
          .map(id => {
            const c = D.CONDITIONS[id],
              on = l.conditions.includes(id);
            return (
              '<button type="button" class="cond ' + c.tone + (on ? ' on' : '') + '" aria-pressed="' + on +
              '" data-do="set:cond:' + id + '" data-tip="' + e(c.desc) + '"' +
              (locked || (!on && l.conditions.length >= 3)
                ? ' aria-disabled="true" data-why="' + (locked ? 'The day decides these' : 'Three is the limit') + '"'
                : '') +
              '><span>' + c.icon + ' ' + e(c.name) + '</span><small>' + e(c.desc) + '</small></button>'
            );
          })
          .join('') +
        '</div></div>' + '<div><div class="preview">' + art('preview:' + Store.code(l), 320, 220) + '</div>' +
        seg(
          'size',
          'Galaxy',
          [
            ['small', '90', '90 systems'],
            ['medium', '150', '150 systems'],
            ['large', '240', '240 systems'],
            ['vast', '360', '360 systems. A long haul'],
          ],
          l.size,
        ) +
        seg(
          'shape',
          'Shape',
          [
            ['spiral', 'Spiral', 'Three arms and a crowded middle'],
            ['ring', 'Ring', 'No short cuts across'],
            ['clusters', 'Clusters', 'Islands, joined by a few long lanes'],
            ['disc', 'Disc', 'Even, everywhere'],
          ],
          l.shape,
        ) +
        seg(
          'home',
          'Home',
          [
            ['sol', 'Sol', 'Earth, the Belt, and the true neighbourhood around them'],
            ['wild', 'Wild', 'A made-up home, different every time'],
          ],
          l.home,
        ) +
        (l.mode === 'campaign'
          ? '<label class="check"><input type="checkbox" data-set="tutorial"' +
            (l.tutorial ? ' checked' : '') + '> Start with the Wake, which teaches the game</label>'
          : '') +
        (l.mode === 'free'
          ? '<label class="check"><input type="checkbox" data-set="fray"' +
            (l.fray ? ' checked' : '') + '> The Fray is out there</label>'
          : '') +
        '<div class="paint"><label>Ship <input data-set="shipName" maxlength="24" placeholder="Let the Guild choose" value="' +
        e(l.shipName) + '"></label><label>Paint <input type="range" min="0" max="359" data-set="hue" value="' + l.hue +
        '" aria-label="Paint colour"></label></div>' + '<label class="seed">Seed <input data-set="seed" maxlength="32" value="' +
        e(l.seed) + '"' + (locked ? ' disabled' : '') + ' spellcheck="false">' +
        (locked ? '' : btn('reseed', 'Another', { cls: 'small' })) + '</label>' +
        '<details data-key="code"><summary>Have a code from a friend?</summary><div class="row"><input id="code" class="grow" value="' +
        e(ui.code) + '" aria-label="Galaxy code" spellcheck="false">' + btn('decode', 'Use it', { cls: 'small' }) +
        '</div></details>' + '<p class="mult">Score &times;' + multiplier(l).toFixed(2) + '</p>' +
        btn('launch', 'Launch', { cls: 'main wide big', key: 'Enter' }) + '<p class="dim">' + e(D.ARCHETYPES[l.archetype].first) +
        '</p></div></div>',
    );
  }

  // ---------------------------------------------------------------- encounter
  /** While the tutorial runs, Ode talks over the top of the dialog too. @param {State} s @returns {string} */
  function coach(s) {
    const st = Story.step(s);
    return st ? '<p class="coach"><b>Ode</b> ' + e(Stories.TUTORIAL_LINES[st.id]) + '</p>' : '';
  }
  /** @param {State} s @param {Extract<Pending, { kind: 'vignette' }>} p @returns {string} */
  function encounter(s, p) {
    const v = World.vignetteDef(p.def),
      c = p.ctx,
      ship = Fleet.byId(s, c.ship),
      y = s.systems[c.sys],
      b = c.body >= 0 ? Eco.body(s, c.body) : null,
      site = b && c.site >= 0 ? b.sites[c.site] : null,
      n = c.npc ? s.npcs[c.npc] : null;
    if (!v) return '';
    const pic =
      site && b
        ? art('site:' + site.kind + ':' + b.seed, 560, 254, 'wide', true)
        : v.who === 'captain' && ship
          ? face({ seed: ship.captain.seed, faction: 'mariners' }, 168)
          : v.who
            ? face(
                n ? { npc: n.id, seed: n.seed, faction: n.faction } : { look: v.who, seed: U.hash(v.id), faction: 'free' },
                168,
              )
            : b
              ? art('body:' + b.id, 168, 168, '', true)
              : art('sun:' + c.sys, 168, 168, '', true);
    const text = U.fill(v.text, World.vars(s, c)),
      r = p.result;
    return frame(
      'encounter ' + (site ? 'sited' : ''),
      v.title,
      pic +
        '<div class="words"><small>' + e(site ? site.name + ', ' + (b?.name || '') : y.name) +
        (ship && v.where !== 'letter' ? ' &middot; ' + e(ship.name) : '') + '</small><h2>' +
        e(U.fill(v.title, World.vars(s, c))) + '</h2>' +
        (r
          ? '<div class="result ' +
            (r.good ? 'good' : 'bad') + '">' + paras(r.text) +
            (r.lines.length ? '<ul>' + r.lines.map(x => '<li>' + e(x) + '</li>').join('') + '</ul>' : '') + '</div>' +
            btn('act:choose:0', 'Carry on', { cls: 'main wide', key: 'Enter' })
          : paras(text) +
            (Story.step(s)?.id === 'land' ? coach(s) : '') + '<div class="choices">' + v.choices
              .map((ch, i) => {
                const no = World.locked(s, ch, c),
                  price = cost(ch);
                return (
                  '<button type="button" class="choice" data-do="act:choose:' + i + '"' +
                  (no ? ' aria-disabled="true" data-why="' + e(no) + '"' : '') + '><kbd>' + (i + 1) + '</kbd><b>' +
                  e(U.fill(ch.label, World.vars(s, c))) + '</b><small>' +
                  (no
                    ? e(no)
                    : ch.odds === undefined
                      ? price || 'Certain'
                      : odds(World.chances(s, ch, c)) +
                        (ch.skill ? ', ' + HUE[ch.skill].name.toLowerCase() + ' rank helps' : '') +
                        (price ? '. ' + price : '')) +
                  '</small></button>'
                );
              })
              .join('') +
            '</div>') +
        '</div>',
    );
  }
  /** What a choice will cost, up front, straight from what it does. @param {Choice} ch @returns {string} */
  function cost(ch) {
    const f = ch.ok.fx,
      out = [];
    if (f?.credits && f.credits < 0) out.push(U.fmt(-f.credits) + ' credits');
    if (f?.creditsPct && f.creditsPct < 0) out.push(odds(-f.creditsPct) + ' of your credits');
    if (f?.take)
      for (const g of /** @type {GoodId[]} */ (Object.keys(f.take))) out.push(f.take[g] + ' ' + D.GOODS[g].name.toLowerCase());
    return [out.length ? 'Costs ' + out.join(' and ') : '', f?.delay ? 'Takes ' + days(f.delay) : ''].filter(Boolean).join('. ');
  }

  // ------------------------------------------------------------------- battle
  /** @type {Record<IntentId, (n: number, b: Battle) => [string, string]>} */
  const INTENT = {
    fire: n => ['Firing for ' + n, 'Brace or evade to blunt it.'],
    heavy: (n, b) =>
      b.them.charged
        ? ['Heavy shot: ' + n, 'It lands this round. Evade halves it.']
        : ['Charging something heavy', 'It lands next round. Hit hard enough now and it loses the charge.'],
    board: n => ['Boarding for ' + n + ' cargo', 'One evade and they grab at nothing.'],
    guard: n => ['Raising shields, +' + n, 'No attack this round.'],
    mend: n => ['Mending ' + n + ' hull', 'No attack this round.'],
    call: () => ['Calling a friend', 'It will hit harder from now on.'],
    flee: () => ['Breaking off', 'Finish it now or let it go.'],
  };
  /** @param {State} s @param {Battle} b @param {Ui} ui @returns {string} */
  function battle(s, b, ui) {
    const ship = Battle.lead(s, b),
      t = b.them,
      f = D.FOES[b.foe],
      foe = f.kind === 'fray' ? 'frayling' : f.kind === 'law' ? 'patrol' : 'pirate';
    const meter = /** @param {string} name @param {number} v @param {number} m @param {string} cls @param {number} [then] */ (
      name,
      v,
      m,
      cls,
      then,
    ) =>
      '<div class="meter ' + cls + '"><span>' + name + '</span><span class="bar"><i style="width:' +
      U.clamp((v / m) * 100, 0, 100) + '%"></i>' +
      (then !== undefined && then < v
        ? '<u style="left:' +
          U.clamp((then / m) * 100, 0, 100) + '%;width:' + U.clamp(((v - Math.max(0, then)) / m) * 100, 0, 100) + '%"></u>'
        : '') +
      '</span><em>' + Math.max(0, Math.round(v)) + '</em></div>';
    if (!ship)
      return frame(
        'battle',
        'Fight',
        '<div class="words"><h2>' +
          e(b.name) + '</h2><ul class="log">' + b.log
            .slice(-4)
            .map(x => '<li>' + e(x) + '</li>')
            .join('') +
          '</ul><p>' + b.loot.map(e).join(' ') + '</p>' +
          btn('act:battle:leave', 'Carry on', { cls: 'main wide', key: 'Enter' }) + '</div>',
      );
    const st = Fleet.stats(s, ship),
      k = Battle.orders(s, b),
      cmds = ui.cmds.slice(0, k),
      fc = Battle.forecast(s, b, cmds),
      [what, hint] = INTENT[t.intent](t.n, b),
      over = b.over;
    const hurt = Math.max(0, fc.deal - t.shield);
    const sides =
      '<div class="sides"><section>' + art('ship:' + ship.hull + ':' + ship.hue, 190, 118, '', true) + '<h3>' + e(ship.name) +
      (b.ships.length > 1 ? ' <small>+' + (b.ships.length - 1) + '</small>' : '') + '</h3>' +
      meter('Hull', ship.hp, st.hp, 'hull', over ? undefined : fc.hull) +
      meter('Shield', b.me.shield, Math.max(st.shield, b.me.shield, 10), 'shield') +
      (b.me.escape || cmds.includes('run') ? meter('Escape', over ? b.me.escape : fc.escape, 100, 'away') : '') + '</section>' +
      '<section class="them">' + art('foe:' + foe + ':' + b.foe, 190, 118, '', true) + '<h3>' + e(b.name) +
      (b.name === f.name ? '' : ' <small>' + e(f.name) + '</small>') + '</h3>' +
      meter('Hull', t.hp, t.max, 'hull', over ? undefined : t.hp - hurt) +
      meter('Shield', t.shield, Math.max(t.max * 0.3, t.shield), 'shield') + '</section></div>';
    const log =
      '<ul class="log" aria-live="polite">' + b.log
        .slice(over ? -4 : -5)
        .map(x => '<li>' + e(x) + '</li>')
        .join('') +
      '</ul>';
    if (over)
      return frame(
        'battle ' + over,
        'Fight over',
        sides +
          '<div class="words"><h2>' +
          { won: 'Won', lost: 'Lost', fled: 'Away', truce: 'Talked down', gone: 'They broke off' }[over] + '</h2>' + log +
          (b.loot.length ? '<p><b>' + b.loot.map(e).join(', ') + '</b></p>' : '') +
          btn('act:battle:leave', 'Carry on', { cls: 'main wide', key: 'Enter' }) + '</div>',
      );
    return frame(
      'battle',
      'Fight',
      coach(s) +
        sides + '<div class="intent ' + (t.charged ? 'heavy' : t.intent) + '"><b>' + e(b.name) + ': ' + e(what) + '</b><small>' +
        e(hint) + '</small></div>' + '<div class="orders" aria-label="Orders this round">' +
        Array.from({ length: k }, (_, i) =>
          cmds[i]
            ? btn('uncmd:' + i, Battle.COMMANDS[cmds[i]].icon + ' ' + Battle.COMMANDS[cmds[i]].name, {
                cls: 'slot full',
                title: 'Take it back',
              })
            : '<span class="slot">Order ' + (i + 1) + '</span>',
        ).join('') +
        '</div>' + '<div class="cmds">' +
        Battle.COMMAND_IDS.map((c, i) => {
          const C = Battle.COMMANDS[c],
            none =
              c === 'patch' && b.me.patches + cmds.filter(x => x === 'patch').length >= 3
                ? 'Nothing left to patch with'
                : c === 'jettison' && !Fleet.used(ship)
                  ? 'The hold is empty'
                  : c === 'hail' && f.kind === 'fray'
                    ? 'It has no radio'
                    : cmds.length >= k
                      ? 'All orders given'
                      : '';
          return btn(
            'cmd:' + c,
            '<span>' +
              C.icon + '</span><b>' + C.name + '</b><small>' +
              (c === 'fire'
                ? Battle.guns(s, b) + ' damage'
                : c === 'brace'
                  ? '+' + Math.round(6 + st.shield * 0.45) + ' shield'
                  : c === 'evade'
                    ? 'halve it'
                    : c === 'patch'
                      ? '+' + Math.round(st.hp * 0.14) + ' hull'
                      : c === 'hail'
                        ? odds(Battle.hailOdds(s, b))
                        : c === 'run'
                          ? Battle.escapeStep(s, b) + '% clear'
                          : 'drop a third') +
              '</small>',
            { cls: 'cmd', why: none, title: C.desc, key: String(i + 1) },
          );
        }).join('') +
        '</div>' + '<p class="forecast">' +
        (cmds.length
          ? 'You deal <b>' +
            fc.deal + '</b>. You take <b class="' + (fc.take > b.me.shield + 1 ? 'bad' : '') + '">' + fc.take + '</b>' +
            (fc.take ? ', ' + Math.min(fc.take, fc.take - Math.max(0, ship.hp - fc.hull)) + ' of it on the shield' : '') + '.'
          : 'Give ' + U.plural(k, 'order') + '. Nothing here is hidden: what they mean to do is written above.') +
        '</p>' + '<div class="row">' +
        btn('go!', 'Do it', { cls: 'main', key: 'Enter', why: cmds.length ? '' : 'Give at least one order' }) +
        btn('advise', 'Suggest', { title: 'Fill in what a sensible captain would do' }) +
        btn('act:battle:auto', 'Let the captain fight', { cls: 'quiet', title: 'Resolve the whole fight at once' }) + '</div>' +
        log,
    );
  }

  // ----------------------------------------------------- charters, acts, endings
  /** @param {State} s @param {Extract<Pending, { kind: 'charter' }>} p @returns {string} */
  function charters(s, p) {
    return frame(
      'charters',
      'Choose a charter',
      coach(s) +
        '<header><h2>Choose a charter</h2><p>' + e(p.why) +
        ' It bends a rule for the rest of the run, and every one has a catch.</p></header><div class="three">' + p.options
          .map(
            (id, i) =>
              '<button type="button" class="choice" data-do="act:adopt:' + id + '"><kbd>' + (i + 1) + '</kbd>' +
              Panels.charter(id) + '</button>',
          )
          .join('') +
        '</div>',
    );
  }
  /** One picture per act: home's sun, a beacon at the edge, a nest, the Lattice, and home again. */
  const ACT_ART = ['', 'sun', 'site:beacon:7', 'site:nest:7', 'lattice', 'sun'];
  /** @param {State} s @param {Extract<Pending, { kind: 'act' }>} p @returns {string} */
  function act(s, p) {
    const a = D.ACTS[p.act],
      pic = ACT_ART[p.act];
    return frame(
      'act',
      a.name,
      art(
        pic === 'sun' ? 'sun:' + s.home : pic === 'lattice' ? 'sun:' + s.story.lattice : pic,
        200,
        pic.startsWith('site') ? 92 : 200,
        pic.startsWith('site') ? '' : 'glow',
        true,
      ) +
        '<div class="words"><small>' + (p.act < 5 ? 'Act ' + p.act + ' &middot; ' : '') + e(a.scale) + '</small><h1>' +
        e(a.name) + '</h1><p>' + e(a.line) + '</p>' +
        (a.need
          ? '<ul class="aims">' +
            Story.knots(s)
              .map(
                k =>
                  '<li style="--h:' + HUE[k.strand].hue + '"><span>' + HUE[k.strand].icon + ' ' + e(k.name) + '</span><small>' +
                  e(k.line) + '</small></li>',
              )
              .join('') +
            '</ul>'
          : '') +
        (p.act === 1 && s.fray.on
          ? '<p class="dim">Something called ' +
            e(s.fray.name) + ' is out past the edge. ' + e(Fray.TEMPERS[s.fray.temper].desc) + '</p>'
          : '') +
        btn('act:dismiss', 'Go', { cls: 'main wide', key: 'Enter' }) + '</div>',
    );
  }
  /** @param {State} s @returns {string} */
  function ending(s) {
    return frame(
      'charters',
      'What is the bridge for?',
      '<header><h2>What is the bridge for?</h2><p>It stands. It can be used once, for one thing.</p></header><div class="three">' +
        Story.endings(s)
          .map(
            ({ def, open }, i) =>
              '<button type="button" class="choice" style="--h:' + HUE[def.need].hue + '" data-do="act:finish:' + def.id + '"' +
              (open ? '' : ' aria-disabled="true" data-why="Needs ' + HUE[def.need].name + ' rank 3"') + '><kbd>' + (i + 1) +
              '</kbd><b>' + e(def.name) + '</b><p>' + e(def.ask) + '</p><small>' +
              (open ? 'You know how' : 'Needs ' + HUE[def.need].name + ' rank 3') + '</small></button>',
          )
          .join('') +
        '</div>',
    );
  }
  /** @param {State} s @param {number} best @returns {string} */
  function over(s, best) {
    const o = s.over;
    if (!o) return '';
    const score = Story.score(s),
      end = Stories.ENDINGS.find(x => x.id === o.cause);
    return frame(
      'over ' + (o.won ? 'won' : 'lost'),
      'The end',
      '<canvas class="art tapestry" data-art="tapestry" style="width:100%;height:150px" role="img" aria-label="The run as a woven cloth"></canvas><div class="words"><small>Day ' +
        Math.floor(o.t / D.TICKS_PER_DAY) + ' &middot; ' + e(D.ARCHETYPES[s.launch.archetype].name) + ', ' +
        D.PRESSURES[s.launch.pressure].name + '</small><h1>' +
        e(
          end
            ? end.name
            : { home: 'Home fell', slack: 'Out of slack', storm: 'The storm won', daily: 'Time' }[o.cause] || 'The end',
        ) +
        '</h1>' + paras(o.text) + '<dl class="spec wide"><div><dt>Score</dt><dd>' + U.fmt(score) +
        (score >= best ? ' <small>best yet</small>' : '') + '</dd></div><div><dt>Contracts kept</dt><dd>' + s.stats.jobsKept +
        '</dd></div><div><dt>Worlds surveyed</dt><dd>' + s.stats.surveyed + '</dd></div><div><dt>Fights won</dt><dd>' +
        s.stats.battles + '</dd></div><div><dt>Works raised</dt><dd>' + s.stats.works + '</dd></div><div><dt>Friends</dt><dd>' +
        Story.allies(s).length + '</dd></div></dl>' +
        (o.won
          ? ''
          : '<p class="dim">' +
            ({
              home: 'The Fray reaches home along its lanes. Relief contracts, Bastions, cleared nests and surveys of frayed systems all push it back.',
              slack: 'Every lost last ship costs one slack. Mend early, run early, and fly quiet lanes when the hull is thin.',
              storm:
                'Guns at the Lattice, friends, and works you raised each blunt the storm. Give insight and cargo while it blows.',
            }[o.cause] || '') +
            '</p>') +
        '<div class="row">' +
        (o.won && s.launch.mode !== 'daily'
          ? btn('act:carryOn', 'Keep playing', { cls: 'main' })
          : btn('again', 'Fly again', { cls: 'main' })) +
        btn('copy', 'Copy the galaxy code') + btn('save:tapestry', 'Save the cloth', { cls: 'quiet' }) +
        btn('title', 'Title', { cls: 'quiet' }) + '</div></div>',
    );
  }

  // -------------------------------------------------------------------- menus
  /** @param {State} s @param {boolean} unsaved @returns {string} */
  function menu(s, unsaved) {
    return frame(
      'menubox',
      'Menu',
      '<h2>Paused</h2><p class="dim">' +
        e(s.ships[0]?.name || '') + ', day ' + Math.floor(s.t / D.TICKS_PER_DAY) + '. Slack left: ' + s.slack +
        '.</p><p class="' + (unsaved ? 'bad' : 'dim') + '">' +
        (unsaved ? 'This browser will not let the game save. Save a copy to a file before you close the tab.' : 'The run saves itself.') +
        '</p><div class="menu">' + btn('front:', 'Back to it', { cls: 'main wide', key: 'Esc' }) +
        btn('front:settings', 'Settings', { cls: 'wide' }) + btn('front:help', 'How to play', { cls: 'wide' }) +
        btn('keep', 'Save a copy to a file', { cls: 'wide', title: 'Open it again from the title page, on any computer' }) +
        btn('copy', "Copy this galaxy's code", { cls: 'wide' }) +
        (s.credits < 250 && s.slack > 0
          ? btn('act:borrow', 'Ask the Guild for 700 credits', { cls: 'wide', title: 'Spends one slack' })
          : '') +
        btn('title', unsaved ? 'Go to the title' : 'Save and go to the title', { cls: 'wide' }) +
        btn('giveup', 'End this run', { cls: 'wide quiet' }) + '</div>',
    );
  }
  /** @param {Prefs} p @param {boolean} running @returns {string} */
  function settings(p, running) {
    const slide =
      /** @param {'music' | 'sfx' | 'scale'} k @param {string} name @param {number} a @param {number} b @param {number} step */ (
        k,
        name,
        a,
        b,
        step,
      ) =>
        '<label class="slide"><span>' + name + '</span><input type="range" min="' + a + '" max="' + b + '" step="' + step +
        '" value="' + p[k] + '" data-pref="' + k + '"><em>' + Math.round(p[k] * 100) + '%</em></label>';
    const check = /** @param {'motion' | 'contrast' | 'arrive' | 'captions'} k @param {string} name */ (k, name) =>
      '<label class="check"><input type="checkbox" data-pref="' + k + '"' + (p[k] ? ' checked' : '') + '> ' + name + '</label>';
    return frame(
      'menubox',
      'Settings',
      '<h2>Settings</h2>' +
        slide('music', 'Music', 0, 1, 0.05) + slide('sfx', 'Sounds', 0, 1, 0.05) + slide('scale', 'Text size', 0.85, 2, 0.05) +
        check('motion', 'Moving scenery and transitions') + check('contrast', 'Stronger contrast') +
        check('captions', 'Captions for sounds') +
        check('arrive', 'Pause when a ship I sent arrives') + back(running ? 'menu' : 'title'),
    );
  }
  /** @param {boolean} running @returns {string} */
  function help(running) {
    const keys = [
      ['Space', 'Pause or play'],
      ['1 2 3', 'Speed'],
      ['Click', 'Look at something'],
      ['Right click', 'Send the chosen ship there'],
      ['Enter', 'The main button, or open what is chosen'],
      ['Esc', 'Step back'],
      ['Wheel', 'Zoom, all the way down to a world'],
      ['Arrows', 'Move the map'],
      ['Tab', 'Every control, in order'],
      ['N', 'Next idle ship'],
      ['M J K C', 'Map, contracts, Astrolabe, codex'],
      ['/', 'Find a place'],
      ['L', 'Map layers'],
      ['F', 'Find the chosen ship'],
      ['H', 'Honk'],
      ['P', 'Pet the creature'],
    ];
    const touch = [
      ['Tap', 'Look at something'],
      ['Tap twice', 'Go into it'],
      ['Drag', 'Move the map'],
      ['Pinch', 'Zoom, all the way down to a world'],
    ];
    return frame(
      'help',
      'How to play',
      '<header class="sheethead"><div><h2>How to play</h2><p>Three trades, one galaxy. Do the one you like; each has an answer for everything.</p></div>' +
        back(running ? 'menu' : 'title') + '</header><div class="sheetbody"><div class="three">' + '<section style="--h:' +
        HUE.trade.hue + '"><h3>' + HUE.trade.icon +
        ' Trade</h3><p>Buy where the shelf is full, sell where it is bare. Prices move as you trade, so spread it around. Contracts pay more than markets, and a loop flies the same run for you. Relief contracts and Bastions hold the Fray back.</p></section>' +
        '<section style="--h:' + HUE.explore.hue + '"><h3>' + HUE.explore.icon +
        " Explore</h3><p>Fly past the edge of the chart. Survey worlds, sell the data anywhere, and land where there is something to find. Reading a frayed system's worlds pushes the Fray out of it.</p></section>" +
        '<section style="--h:' + HUE.combat.hue + '"><h3>' + HUE.combat.icon +
        ' Combat</h3><p>Every foe shows what it is about to do. Answer it. Bounties pay well, cleared systems stay safer, and cutting out a nest frees a frayed one.</p></section></div>' +
        '<h3>What can end a run</h3><p>If the Fray takes home, the run is over. Losing your last ship costs one slack from the Guild; with none left, that is over too. In the last act, the bridge has to outlast the storm.</p>' +
        '<h3>Controls</h3><dl class="keys touch">' +
        touch.map(([k, t]) => '<div><dt>' + k + '</dt><dd>' + t + '</dd></div>').join('') + '</dl><dl class="keys board">' + keys
          .map(
            ([k, t]) =>
              '<div><dt>' + k
                .split(' ')
                .map(x => (k.includes('lick') ? x : '<kbd>' + x + '</kbd>'))
                .join(' ') +
              '</dt><dd>' + t + '</dd></div>',
          )
          .join('') +
        '</dl></div>',
    );
  }
  /** @param {Chronicle} c @returns {string} */
  function chronicle(c) {
    return frame(
      'help',
      'Chronicle',
      '<header class="sheethead"><div><h2>Chronicle</h2><p>What outlasts a run: the cloth, the creatures, and how it ended.</p></div>' +
        back('title') + '</header><div class="sheetbody">' + '<h3>Endings</h3><p>' +
        Stories.ENDINGS.map(x =>
          chip(c.endings.includes(x.id) ? e(x.name) : 'Not yet seen', c.endings.includes(x.id) ? HUE[x.need].hue : undefined),
        ).join(' ') +
        ' ' + chip(c.fragments.length + ' of ' + Atlas.FRAGMENTS.length + ' fragments') + '</p>' +
        (c.critters.length
          ? '<h3>Creatures you have known</h3><div class="zoo">' +
            c.critters
              .slice(-18)
              .map(
                p =>
                  '<figure data-tip="It is ' + e(p.mood) + '. It eats ' + e(p.food) + '.">' + art('critter:' + p.seed, 84, 72) +
                  '<figcaption>' + e(p.name) + '</figcaption></figure>',
              )
              .join('') +
            '</div>'
          : '') +
        '<h3>Runs</h3>' +
        (c.runs
          .map(
            (r, i) =>
              '<article class="run">' + '<canvas class="art tapestry" data-art="cloth:' + i +
              '" style="width:100%;height:56px" aria-hidden="true"></canvas><div><b>' + e(r.ship) + '</b> <span>' +
              { campaign: 'Campaign', free: 'Free play', daily: 'Daily' }[r.mode] + ', ' + D.ARCHETYPES[r.archetype].name +
              '</span><em>' + U.fmt(r.score) + '</em></div><small>' + e(r.date) + ' &middot; day ' +
              Math.floor(r.t / D.TICKS_PER_DAY) + ' &middot; ' +
              (r.won
                ? 'Finished: ' + e(Stories.ENDINGS.find(x => x.id === r.cause)?.name || 'time')
                : { home: 'Home fell', slack: 'Out of slack', storm: 'The storm won' }[r.cause] || 'Ended early') +
              '</small></article>',
          )
          .join('') || '<p class="dim">No finished runs yet.</p>') +
        '</div>',
    );
  }
  /** @param {State} s @param {Ui} ui @returns {string} */
  function postcard(s, ui) {
    return frame(
      'card',
      'Postcard',
      '<canvas class="art postcard" data-art="postcard:' +
        ui.card + '" style="width:min(640px,86vw);aspect-ratio:3/2" role="img" aria-label="A postcard of ' +
        e(Eco.body(s, ui.card).name) + '"></canvas><div class="row">' +
        btn('save:postcard', 'Save the picture', { cls: 'main' }) + btn('front:', 'Close', { cls: 'quiet' }) + '</div>',
    );
  }
  /** @param {State} s @param {Ui} ui @returns {string} */
  function naming(s, ui) {
    return frame(
      'menubox',
      'Name this world',
      art('body:' + ui.card, 150, 150, '', true) +
        '<h2>Name this world</h2><p class="dim">You read it first. The name stays on the charts.</p><input id="worldname" maxlength="22" placeholder="' +
        e(Eco.body(s, ui.card).name) + '" aria-label="New name"><div class="row">' +
        btn('christen', 'Write it down', { cls: 'main' }) + btn('front:', 'Not now', { cls: 'quiet' }) + '</div>',
    );
  }
  /** @param {{ text: string, yes: string, act: string }} a @returns {string} */
  function ask(a) {
    return frame(
      'menubox',
      'Are you sure?',
      '<h2>Are you sure?</h2><p>' +
        e(a.text) + '</p><div class="row">' + btn(a.act, a.yes, { cls: 'danger' }) +
        btn('noask', 'No', { cls: 'main', key: 'Esc' }) + '</div>',
    );
  }

  /** Whatever the player must look at now, or nothing.
   *  @param {State | null} s @param {Ui} ui @param {{ run: State | null, chron: Chronicle, prefs: Prefs, date: string, old: boolean, aside: boolean, unsaved: boolean }} o @returns {{ id: string, html: string }} */
  function current(s, ui, o) {
    const running = !!s;
    if (ui.ask) return { id: 'ask', html: ask(ui.ask) };
    if (ui.front === 'settings') return { id: 'settings', html: settings(o.prefs, running) };
    if (ui.front === 'help') return { id: 'help', html: help(running) };
    if (ui.front === 'chronicle') return { id: 'chronicle', html: chronicle(o.chron) };
    if (ui.front === 'setup') return { id: 'setup', html: setup(ui) };
    if (!s || ui.front === 'title') return { id: 'title', html: title(o.run, o.chron, o.date, o.old, o.aside) };
    if (ui.front === 'menu') return { id: 'menu', html: menu(s, o.unsaved) };
    if (ui.front === 'postcard') return { id: 'postcard', html: postcard(s, ui) };
    if (ui.front === 'name') return { id: 'name', html: naming(s, ui) };
    const p = s.pending[0];
    if (!p) return { id: '', html: '' };
    switch (p.kind) {
      case 'vignette':
        return { id: 'v:' + p.def + (p.result ? ':r' : ''), html: encounter(s, p) };
      case 'battle':
        return { id: 'battle' + (p.battle.over ? ':over' : ''), html: battle(s, p.battle, ui) };
      case 'charter':
        return { id: 'charter', html: charters(s, p) };
      case 'act':
        return { id: 'act' + p.act, html: act(s, p) };
      case 'ending':
        return { id: 'ending', html: ending(s) };
      case 'over':
        return { id: 'over', html: over(s, Math.max(0, ...o.chron.runs.slice(1).map(r => r.score))) };
    }
  }

  return { current, daily };
})();

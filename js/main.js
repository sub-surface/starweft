/* STARWEFT main.js - the only file that listens. It owns the clock, the view and
   the interface state, turns clicks and keys into Game.act calls, and keeps the
   page in step with the run. */
// @ts-check

const Main = (() => {
  /** @type {State | null} */ let s = null; // the run being played
  /** @type {State | null} */ let demo = null; // the galaxy turning behind the title
  let prefs = Store.prefs(),
    chron = Store.chronicle(),
    saved = Store.loadRun(),
    dirty = true,
    recorded = false;
  /** @returns {string} the date the daily thread goes by */
  const today = () => new Date().toISOString().slice(0, 10);
  const canvas = /** @type {HTMLCanvasElement} */ (Dom.get('map'));
  /** @type {Ui} */
  const ui = {
    view: { level: 'galaxy', sys: 0, body: -1, ship: -1, hover: null, layer: 'none', good: null, weave: -1, beacon: -1 },
    sheet: '',
    tab: 'market',
    codex: 'relay',
    qty: 10,
    craft: -1,
    node: '',
    filter: 'all',
    speed: 0,
    edit: null,
    loop: null,
    say: null,
    goals: false,
    narrow: false,
    layers: false,
    find: '',
    front: 'title',
    setup: Object.assign({}, Game.DEFAULTS, { conditions: [] }),
    code: '',
    cmds: [],
    card: -1,
    ask: null,
  };
  const v = ui.view;
  /** speed to return to when the player gives the order the clock was waiting for */ let held = 0;
  /** the speed Space goes back to */ let pace = 1;

  // -------------------------------------------------------------- run lifetime
  /** @returns {string} */
  function freshSeed() {
    const w = Atlas.NAMES.ships,
      r = crypto.getRandomValues(new Uint32Array(2));
    return (
      w[r[0] % w.length]
        .toLowerCase()
        .replace(/[^a-z]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 20) +
      '-' + (r[1] % 1000)
    );
  }
  /** @param {State} run @returns {void} */
  function enter(run) {
    s = run;
    demo = null;
    saved = null;
    recorded = !!s.over && Store.written(chron, s);
    broken = false;
    Store.claim();
    Object.assign(ui, {
      sheet: '',
      tab: 'market',
      craft: -1,
      speed: 0,
      edit: null,
      goals: false,
      loop: null,
      say: null,
      front: '',
      cmds: [],
      ask: null,
      layers: false,
    });
    Object.assign(v, {
      level: 'galaxy',
      sys: s.home,
      body: -1,
      ship: s.ships[0]?.id ?? -1,
      hover: null,
      weave: -1,
      beacon: -1,
      layer: 'none',
    });
    held = pace = 1;
    was.clear();
    left = 0;
    Dom.hush(true);
    Art.clear();
    Chart.focus(s, v, true);
    beacon();
    render();
    save();
  }
  /** @param {Launch} l @returns {void} */
  function launch(l) {
    enter(Game.newGame(Object.assign({}, l, { conditions: l.conditions.slice() })));
  }
  /** @returns {void} */
  function toTitle() {
    save();
    saved = stored() || (unsaved ? s : null);
    s = null;
    ui.front = 'title';
    ui.ask = null;
    ui.sheet = '';
    if (!unsaved) chron = Store.chronicle();
    dream();
    dirty = true;
  }
  /** The run to go on with: the one on disk, or the one only this tab has. @returns {State | null} */
  function stored() {
    return unsaved ? saved : Store.loadRun();
  }
  /** The title's galaxy: a real one, with real traffic, already explored. @returns {void} */
  function dream() {
    demo = Game.newGame({
      mode: 'free',
      tutorial: false,
      seed: 'title-' + today(),
      home: 'wild',
      shape: 'spiral',
      size: 'medium',
      fray: false,
    });
    for (const y of demo.systems) y.known = 2;
    demo.ships = [];
    demo.pending = [];
    demo.news = [];
    Object.assign(v, { level: 'galaxy', sys: demo.home, body: -1, ship: -1, hover: null, layer: 'none', weave: -1, beacon: -1 });
    Art.clear();
    Chart.focus(demo, v, true);
  }
  /** @returns {void} */
  function save() {
    if (!s || broken) return; // never write a broken run over a good one
    if (!Store.mine()) {
      broken = true;
      ui.speed = 0;
      Dom.toast('This run is open in another tab now, so this one has stopped.', 'bad');
      return;
    }
    let ok = true;
    if (s.over && !recorded) {
      let book = Store.record(s);
      if (!book) {
        Store.clearRun();
        book = Store.record(s);
      } // the space it held may be all that was missing
      recorded = true;
      ok = !!book;
      chron = book || chron;
    }
    if (ok && s.over && (!s.over.won || s.launch.mode === 'daily'))
      Store.clearRun(); // a victory can still be carried on
    else ok = Store.saveRun(s) && ok;
    if (!ok && !unsaved) Dom.toast('This browser will not let the game save. Keep the tab open.', 'bad');
    unsaved = !ok;
  }
  let unsaved = false;
  /** a run read from a file, waiting for a yes @type {State | null} */ let opened = null;

  // ------------------------------------------------------------------- acting
  /** Call the doorway, and say what happened. @param {keyof typeof Game.act} name @param {...any} args @returns {Result} */
  function act(name, ...args) {
    if (!s) return { ok: false, msg: 'No run.' };
    const r = /** @type {any} */ (Game.act)[name](s, ...args);
    if (r.msg && !(r.ok && name === 'go')) Dom.toast(r.msg, r.ok ? '' : 'bad');
    if (!r.ok) Sound.cue('deny');
    if (r.ok && r.say) ui.say = r.say;
    if (r.ok && (name === 'go' || name === 'survey' || name === 'land' || name === 'order') && ui.speed === 0 && held) {
      ui.speed = held;
      held = 0;
    }
    if (s.over) save();
    beacon();
    dirty = true;
    return r;
  }
  /** Point at whatever the tutorial is talking about. @returns {void} */
  function beacon() {
    if (!s) return;
    const st = Story.step(s);
    v.beacon = st?.at ? st.at(s) : s.story.act === 0 ? -1 : v.beacon;
  }
  /** @param {number} n @returns {void} */
  function speed(n) {
    if (!s) return;
    ui.speed = U.clamp(n, 0, 3);
    if (n) {
      held = 0;
      pace = ui.speed;
    }
    dirty = true;
  }

  // ------------------------------------------------------------------- looking
  /** @returns {State | null} */
  function world() {
    return s || demo;
  }
  /** Look at a system from the galaxy. @param {number} id @returns {void} */
  function pickSys(id) {
    v.sys = id;
    v.body = -1;
    ui.craft = -1;
    ui.tab = 'market';
    dirty = true;
  }
  /** Go into a system. @param {number} id @param {number} [body] @returns {void} */
  function open(id, body = -1) {
    if (!s) return;
    if (s.systems[id].known < 1) {
      Dom.toast('Nobody has charted that one yet.');
      return;
    }
    pickSys(id);
    v.body = body;
    if (s.systems[id].known < 2) {
      v.level = 'galaxy';
      v.body = -1;
    } else v.level = 'system';
    if (v.level === 'system' && id === s.home && s.story.act === 0) act('look');
    Chart.focus(s, v);
    dirty = true;
  }
  /** @param {number} id @returns {void} */
  function pickBody(id) {
    if (!s) return;
    v.sys = id >> 4;
    v.body = id;
    ui.craft = -1;
    if (ui.tab === 'ship') ui.tab = 'market';
    ui.say = null;
    dirty = true;
  }
  /** Step back out, one level at a time. @returns {void} */
  function up() {
    if (!s) return;
    if (v.level === 'world') v.level = 'system';
    else if (v.level === 'system') {
      v.level = 'galaxy';
      v.body = -1;
    } else {
      v.sys = -1;
      v.body = -1;
    }
    ui.craft = -1;
    if (ui.tab === 'ship') ui.tab = 'market';
    if (v.sys >= 0) Chart.focus(s, v);
    dirty = true;
  }
  /** Step in, toward whatever is chosen. @returns {void} */
  function into() {
    if (!s || v.sys < 0) return;
    if (v.level === 'galaxy') open(v.sys);
    else if (v.level === 'system') {
      if (v.body < 0) v.body = s.systems[v.sys].bodies.find(b => b.port)?.id ?? v.sys * 16;
      v.level = 'world';
      Chart.focus(s, v);
    }
    dirty = true;
  }
  /** @param {number} id @param {boolean} [find] @returns {void} */
  function pickShip(id, find = false) {
    const x = s && Fleet.byId(s, id);
    if (!s || !x) return;
    const again = v.ship === id && ui.tab === 'ship';
    v.ship = id;
    ui.craft = -1;
    ui.edit = null;
    ui.loop = null;
    if (ui.narrow) ui.sheet = '';
    if (find || again) {
      v.sys = x.sys;
      v.body = x.at;
      if (v.level !== 'galaxy' && x.leg?.kind === 'lane') v.level = 'galaxy';
      if (v.level === 'world' && x.at < 0) v.level = 'system';
      Chart.focus(s, v);
    }
    ui.tab = again ? 'market' : 'ship';
    if (v.sys < 0) v.sys = x.sys;
    dirty = true;
  }

  // -------------------------------------------------------------------- verbs
  /** @param {string} a @returns {string | number | boolean | null} */
  function arg(a) {
    return /^-?\d+(\.\d+)?$/.test(a) ? +a : a === 'true' ? true : a === 'false' ? false : a === 'null' ? null : a;
  }
  /** Everything a button can ask for. @type {Record<string, (...a: string[]) => void>} */
  const verbs = {
    act: (name, ...rest) => {
      /** @type {any[]} */ const a = rest.map(arg);
      if (!s) return;
      if (name === 'order')
        a[1] =
          a[1] === 'patrol' ? { kind: 'patrol', sys: Fleet.byId(s, a[0])?.sys } : a[1] === 'survey' ? { kind: 'survey' } : null;
      if (name === 'battle') {
        ui.cmds = [];
        act('battle', a[0]);
        return;
      }
      const r = act(/** @type {keyof typeof Game.act} */ (name), ...a);
      if (!r.ok) return;
      if (name === 'learn' && s.insight === 0) ui.node = '';
      if (name === 'finish') save();
      if (name === 'raise' || name === 'skip') held = held || 1;
      if (name === 'carryOn') {
        recorded = false;
        save();
      }
    },
    noop: () => {},
    // looking around
    see: (sys, body) => {
      if (!s) return;
      ui.sheet = '';
      ui.goals = ui.goals && !ui.narrow;
      const b = body === undefined ? -1 : +body,
        y = s.systems[+sys];
      if (b >= 0) open(+sys, b);
      else {
        pickSys(+sys);
        if (v.level === 'world' || y.known < 2) v.level = 'galaxy';
        Chart.focus(s, v);
      }
    },
    beacon: body => {
      ui.sheet = '';
      ui.goals = ui.goals && !ui.narrow;
      v.beacon = +body;
      open(+body >> 4, +body);
    },
    body: id => {
      pickBody(+id);
      if (s && v.level === 'galaxy') {
        v.level = 'system';
        Chart.focus(s, v);
      } else if (s && v.level === 'world') Chart.focus(s, v);
    },
    ship: id => pickShip(+id),
    follow: id => pickShip(+id, true),
    craft: id => {
      ui.craft = +id;
      dirty = true;
    },
    up,
    close: () => {
      if (ui.craft >= 0) ui.craft = -1;
      else if (ui.tab === 'ship') ui.tab = 'market';
      else if (v.body >= 0) {
        v.body = -1;
        if (v.level === 'world') up();
      } else {
        v.sys = -1;
        if (v.level !== 'galaxy') {
          v.level = 'galaxy';
        }
      }
    },
    tab: t => {
      ui.tab = t;
    },
    codex: t => {
      ui.codex = t;
    },
    qty: n => {
      ui.qty = +n;
    },
    filter: f => {
      ui.filter = f;
    },
    node: id => {
      ui.node = id;
    },
    sheet: id => {
      ui.sheet = ui.sheet === id ? '' : /** @type {Ui['sheet']} */ (id);
      ui.layers = false;
      ui.goals = ui.goals && !ui.narrow;
      Sound.cue(ui.sheet ? 'open' : 'close');
    },
    relay: () => {
      ui.sheet = 'codex';
      ui.codex = 'relay';
    },
    find: () => {
      ui.sheet = 'codex';
      ui.codex = 'places';
      setTimeout(() => document.getElementById('find')?.focus(), 60);
    },
    goals: () => {
      ui.goals = !ui.goals;
    },
    layers: () => {
      ui.layers = !ui.layers;
    },
    layer: (l, g) => {
      v.layer = v.layer === l && !g ? 'none' : /** @type {LayerId} */ (l);
      v.good = g ? /** @type {GoodId} */ (g) : v.layer === 'price' ? v.good || 'ORE' : null;
      if (l !== 'price') ui.layers = false;
    },
    // the clock
    speed: n => speed(+n),
    menu: () => {
      ui.front = 'menu';
    },
    // ships
    go: body => {
      const x = s && Fleet.byId(s, v.ship);
      if (x) act('go', x.id, +body);
    },
    run: (body, g, n) => {
      if (s && act('buy', v.ship, g, +n).ok) act('go', v.ship, +body);
    },
    loop: (a, g, b) => {
      if (!s) return;
      const back = Eco.bestTrade(s, +b, +a, Fleet.stats(s, /** @type {Ship} */ (Fleet.byId(s, v.ship))).cargo, {
        seen: true,
        ship: Fleet.byId(s, v.ship),
      });
      act('order', v.ship, {
        kind: 'loop',
        i: 0,
        trips: 0,
        profit: 0,
        stops: [
          { body: +a, buy: g },
          { body: +b, buy: back && back.profit > 0 ? back.good : null },
        ],
      });
    },
    loopedit: id => {
      const x = s && Fleet.byId(s, +id);
      if (!s || !x) {
        ui.loop = null;
        return;
      }
      const here = x.at >= 0 && Eco.port(s, x.at)?.seen ? x.at : -1,
        ports = s.ports.filter(p => s && Eco.port(s, p)?.seen);
      const mine = ports.find(p => s && p >> 4 === s.home && Eco.port(s, p)?.kind === 'mine'),
        cap = ports.find(p => s && p >> 4 === s.home && Eco.port(s, p)?.kind === 'capital');
      const a = s.story.act === 0 && mine !== undefined ? mine : here >= 0 ? here : (ports[0] ?? -1),
        b = s.story.act === 0 && cap !== undefined ? cap : (ports.find(p => p !== a) ?? -1);
      ui.loop = {
        a,
        b,
        ga: s.story.act === 0 ? 'ORE' : Eco.bestTrade(s, a, b, 20, { seen: true, ship: Fleet.byId(s, v.ship) })?.good || '',
        gb: Eco.bestTrade(s, b, a, 20, { seen: true, ship: Fleet.byId(s, v.ship) })?.good || '',
      };
    },
    loopset: id => {
      const l = ui.loop;
      if (
        l &&
        act('order', +id, {
          kind: 'loop',
          i: 0,
          trips: 0,
          profit: 0,
          stops: [
            { body: l.a, buy: l.ga || null },
            { body: l.b, buy: l.gb || null },
          ],
        }).ok
      )
        ui.loop = null;
    },
    orders: id => {
      ui.sheet = '';
      ui.goals = ui.goals && !ui.narrow;
      ui.tab = 'market';
      pickShip(+id);
      verbs.loopedit(id);
    },
    edit: id => {
      const x = s && id ? Fleet.byId(s, +id) : null;
      ui.edit = x ? { name: x.name, hue: x.hue } : null;
    },
    paint: id => {
      if (ui.edit && act('rename', +id, ui.edit.name, ui.edit.hue).ok) ui.edit = null;
    },
    scrap: id => {
      const x = s && Fleet.byId(s, +id);
      if (x)
        ui.ask = {
          text: x.name + ' will be sold for scrap and ' + x.captain.name + ' will find other work. There is no getting it back.',
          yes: 'Retire it',
          act: 'act:scrap:' + id,
        };
    },
    abandon: id => {
      const j = s && Jobs.byId(s, +id);
      if (j)
        ui.ask = {
          text:
            'Let go of "' + j.title + '"? It counts as a broken promise' +
            (j.pledged ? ', and it was pledged, so it costs double.' : '.'),
          yes: 'Let it go',
          act: 'act:abandonJob:' + id,
        };
    },
    honk: id => {
      act('honk', +id);
    },
    pet: () => {
      act('pet');
    },
    talk: id => {
      act('talk', id, talkAt());
    },
    meet: id => {
      act('talk', 'c' + id, +id >> 4);
    },
    weaving: id => {
      v.weave = v.weave === +id ? -1 : +id;
      if (v.weave >= 0 && s) {
        v.level = 'galaxy';
        Chart.focus(s, v);
        Dom.toast('Choose the system at the far end.');
      }
    },
    weave: (a, b) => {
      if (act('weave', +a, +b).ok) v.weave = -1;
    },
    // fights
    cmd: c => {
      if (s && s.pending[0]?.kind === 'battle' && ui.cmds.length < Battle.orders(s, s.pending[0].battle))
        ui.cmds.push(/** @type {CommandId} */ (c));
    },
    uncmd: i => {
      ui.cmds.splice(+i, 1);
    },
    advise: () => {
      if (s && s.pending[0]?.kind === 'battle') ui.cmds = Battle.advise(s, s.pending[0].battle);
    },
    'go!': () => {
      const c = ui.cmds;
      ui.cmds = [];
      act('battle', c);
    },
    // menus and pictures
    front: id => {
      ui.front = /** @type {Ui['front']} */ (id === 'title' && s ? '' : id);
    },
    noask: () => {
      ui.ask = null;
    },
    title: toTitle,
    postcard: id => {
      ui.card = +id;
      ui.front = 'postcard';
    },
    nameworld: id => {
      ui.card = +id;
      ui.front = 'name';
    },
    christen: () => {
      if (act('nameWorld', ui.card, /** @type {HTMLInputElement} */ (document.getElementById('worldname')).value).ok) {
        ui.front = '';
        Art.clear();
      }
    },
    giveup: () => {
      ui.ask = { text: 'This ends the run for good and removes its save.', yes: 'End it', act: 'giveup!' };
    },
    'giveup!': () => {
      if (Store.mine()) Store.clearRun();
      s = null;
      unsaved = false;
      toTitle();
    },
    copy: () => {
      const c = Store.code(s ? s.launch : ui.setup);
      navigator.clipboard?.writeText(c).then(
        () => Dom.toast('Copied: ' + c, 'good', '', true),
        () => Dom.toast(c, '', '', true),
      ) ?? Dom.toast(c, '', '', true);
    },
    save: what => {
      const c = /** @type {HTMLCanvasElement | null} */ (document.querySelector('canvas.' + what));
      if (!c) return;
      const a = document.createElement('a');
      a.download = 'starweft-' + what + '.png';
      a.href = c.toDataURL('image/png');
      a.click();
    },
    keep: () => {
      if (!s) return;
      const a = document.createElement('a'),
        url = URL.createObjectURL(new Blob([Store.pack(s)], { type: 'application/json' }));
      a.download =
        'starweft-' + ((s.ships[0]?.name || 'run').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'run') +
        '-day-' + Math.floor(s.t / D.TICKS_PER_DAY) + '.json';
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      Dom.toast('Saved as ' + a.download + '. Open it from the title page.', 'good', '', true);
    },
    file: () => Dom.get('file').click(),
    'file!': () => {
      if (opened) enter(opened);
      opened = null;
    },
    // starting
    continue: () => {
      const run = stored();
      if (run) enter(run);
      else {
        saved = null;
        chron = Store.chronicle();
        Dom.toast('That run has ended, or was replaced in another tab.', 'bad');
      }
    },
    quick: () => launch(Object.assign({}, Game.DEFAULTS, { seed: freshSeed(), hue: 38 })),
    again: () => {
      const l = /** @type {State} */ (s).launch;
      toTitle();
      ui.setup = l.mode === 'daily' ? Scenes.daily(today()) : Object.assign({}, l, { seed: freshSeed(), tutorial: false });
      ui.front = 'setup';
    },
    setup: mode => {
      ui.setup =
        mode === 'daily'
          ? Scenes.daily(today())
          : Object.assign({}, Game.DEFAULTS, {
              mode,
              conditions: [],
              seed: freshSeed(),
              tutorial: mode === 'campaign' && !chron.tutorialDone,
              hue: Math.floor((crypto.getRandomValues(new Uint8Array(1))[0] / 256) * 360),
            });
      ui.front = 'setup';
    },
    set: (k, val) => {
      const l = ui.setup;
      if (k === 'cond')
        l.conditions = l.conditions.includes(val) ? l.conditions.filter(c => c !== val) : l.conditions.concat(val);
      else /** @type {any} */ (l)[k] = val;
    },
    reseed: () => {
      ui.setup.seed = freshSeed();
    },
    decode: () => {
      const d = Store.decode(/** @type {HTMLInputElement} */ (document.getElementById('code')).value);
      if (d) {
        Object.assign(ui.setup, d.mode === 'daily' ? Scenes.daily((d.seed || '').slice(4)) : d);
        Dom.toast('Loaded that galaxy.', 'good', '', true);
      } else Dom.toast('That is not a galaxy code.', 'bad');
    },
    launch: () => {
      saved = stored();
      if (!saved || ui.ask) launch(ui.setup);
      else
        ui.ask = {
          text:
            (saved.over ? 'Your last run can still be carried on (' : 'You have a run in progress (') +
            (saved.ships[0]?.name || 'unnamed') + ', day ' + Math.floor(saved.t / D.TICKS_PER_DAY) +
            '). Starting a new one replaces it.',
          yes: 'Start the new one',
          act: 'launch',
        };
    },
  };
  /** @returns {number} where a conversation is happening */
  function talkAt() {
    const c = s && ui.craft >= 0 ? s.crafts.find(o => o.id === ui.craft) : null;
    return c ? c.sys : v.sys;
  }
  /** @param {string} spec @returns {void} */
  function run(spec) {
    const [verb, ...a] = spec.split(':'),
      f = verbs[verb],
      asked = !!ui.ask;
    if (!f) return;
    if (!spec.startsWith('act:') && verb !== 'sheet' && verb !== 'cmd') Sound.cue('click');
    f(...a);
    if (asked && verb !== 'noask') ui.ask = null;
    dirty = true;
    render();
  }

  // ------------------------------------------------------------------- input
  /** @param {Event} ev @returns {HTMLElement | null} */
  function target(ev) {
    return ev.target instanceof Element ? /** @type {HTMLElement | null} */ (ev.target.closest('[data-do]')) : null;
  }
  document.addEventListener('click', ev => {
    Sound.unlock();
    const el = target(ev);
    if (!el) return;
    if (el.getAttribute('aria-disabled') === 'true') {
      Dom.toast(el.dataset.why || 'Not now.', 'bad');
      Sound.cue('deny');
      return;
    }
    run(el.dataset.do || '');
    if (ev.detail && document.activeElement === el)
      /** @type {HTMLElement} */ (el.closest('.frame, #sheet') || canvas).focus({ preventScroll: true }); // a mouse click should not leave Enter aimed at an old button
  });
  Dom.get('file').addEventListener('change', async ev => {
    const el = /** @type {HTMLInputElement} */ (ev.target),
      f = el.files?.[0];
    if (!f) return;
    const text = await f.text().catch(() => '');
    el.value = ''; // so the same file can be chosen twice
    if (s) return; // a run was started while the file was being read
    opened = Store.unpack(text);
    if (!opened) Dom.toast('That file does not hold a run this version can open.', 'bad');
    else if (!stored()) run('file!');
    else ui.ask = { text: 'Opening this file replaces the run saved in this browser.', yes: 'Open the file', act: 'file!' };
    render();
  });
  document.addEventListener('input', ev => {
    const el = ev.target;
    if (el instanceof HTMLSelectElement && el.dataset.loop && ui.loop) {
      const k = el.dataset.loop;
      /** @type {any} */ (ui.loop)[k] = k === 'a' || k === 'b' ? +el.value : el.value;
      dirty = true;
      return;
    }
    if (!(el instanceof HTMLInputElement)) return;
    if (el.dataset.pref) {
      /** @type {any} */ (prefs)[el.dataset.pref] = el.type === 'checkbox' ? el.checked : +el.value;
      Store.setPrefs(prefs);
      applyPrefs();
    }
    if (el.dataset.set) {
      /** @type {any} */ (ui.setup)[el.dataset.set] =
        el.type === 'checkbox'
          ? el.checked
          : el.type === 'range'
            ? +el.value
            : el.dataset.set === 'seed'
              ? el.value.trim().replace(/[^\w-]/g, '-') || freshSeed()
              : el.value;
    }
    if (el.dataset.edit && ui.edit) {
      if (el.dataset.edit === 'hue') ui.edit.hue = +el.value;
      else ui.edit.name = el.value;
    }
    if (el.id === 'find') ui.find = el.value;
    if (el.id === 'code') ui.code = el.value;
    dirty = true;
  });
  document.addEventListener('change', ev => {
    if (ev.target instanceof HTMLInputElement && ev.target.dataset.set === 'seed') ev.target.value = ui.setup.seed;
  }); // show the seed that will really be used

  /** @type {Map<number, { x: number, y: number }>} */ const fingers = new Map();
  let moved = 0,
    pinch = 0,
    lastTap = 0;
  canvas.addEventListener('pointerdown', ev => {
    Sound.unlock();
    canvas.setPointerCapture(ev.pointerId);
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (fingers.size === 1) moved = 0;
    pinch = 0;
    hideTip();
  });
  canvas.addEventListener('pointermove', ev => {
    const f = fingers.get(ev.pointerId);
    if (!f) {
      if (ev.pointerType === 'mouse') hover(ev.clientX, ev.clientY);
      return;
    }
    const dx = ev.clientX - f.x,
      dy = ev.clientY - f.y;
    if (fingers.size === 1) {
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 5) Chart.pan(dx, dy);
    }
    f.x = ev.clientX;
    f.y = ev.clientY;
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()],
        d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) step(Chart.zoom(d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2), (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = d;
      moved = 99;
    }
  });
  canvas.addEventListener('pointerup', ev => {
    const tap = fingers.size === 1 && moved <= 5,
      touch = ev.pointerType !== 'mouse';
    fingers.delete(ev.pointerId);
    pinch = 0;
    if (!tap || !s || ev.button > 0) return;
    const p = Chart.pick(ev.clientX, ev.clientY, touch ? 20 : 6),
      twice = performance.now() - lastTap < 320;
    lastTap = performance.now();
    canvas.focus({ preventScroll: true });
    if (!p) {
      if (ui.layers) ui.layers = false;
      else if (ui.narrow && ui.goals) ui.goals = false;
      else if (v.weave >= 0) v.weave = -1;
      else if (ui.craft >= 0) ui.craft = -1;
      dirty = true;
      return;
    }
    Sound.cue('click');
    if (p.kind === 'ship') pickShip(p.id);
    else if (p.kind === 'craft') {
      ui.craft = p.id;
      dirty = true;
    } else if (p.kind === 'body') {
      const same = v.body === p.id;
      pickBody(p.id);
      if (twice && same && v.level === 'system') into();
    } else if (v.level === 'galaxy') {
      const same = v.sys === p.id && ui.tab !== 'ship';
      pickSys(p.id);
      const start = s.story.act === 0 && Story.step(s)?.id === 'wake' && p.id === s.home;
      if ((twice && same) || start) open(p.id);
    } else open(p.id);
    render();
  });
  canvas.addEventListener('pointercancel', ev => {
    fingers.delete(ev.pointerId);
  });
  canvas.addEventListener('contextmenu', ev => {
    ev.preventDefault();
    if (/** @type {PointerEvent} */ (ev).pointerType === 'touch') return; // a long press is not an order
    const x = s && Fleet.byId(s, v.ship),
      p = Chart.pick(ev.clientX, ev.clientY, 10);
    if (!s || !x || !p || (p.kind !== 'sys' && p.kind !== 'body')) return;
    const y = p.kind === 'sys' ? s.systems[p.id] : null,
      to = y ? (y.bodies.find(b => s && Eco.port(s, b.id)) || y.bodies[0])?.id : p.id;
    if (to !== undefined) act('go', x.id, to);
    render();
  });
  canvas.addEventListener(
    'wheel',
    ev => {
      ev.preventDefault();
      if (s)
        step(Chart.zoom(Math.exp(-ev.deltaY * (ev.deltaMode ? 0.05 : 0.0016)), ev.clientX, ev.clientY), ev.clientX, ev.clientY);
      hideTip();
    },
    { passive: false },
  );
  canvas.addEventListener('pointerleave', () => {
    v.hover = null;
    hideTip();
  });
  let stepped = 0;
  /** The map asks to change level; do it once per gesture, toward whatever is under the pointer.
   *  @param {'in' | 'out' | null} way @param {number} [x] @param {number} [y] @returns {void} */
  function step(way, x, y) {
    if (!way || !s || performance.now() - stepped < 450) return;
    if (way === 'out' && v.level === 'galaxy') return;
    stepped = performance.now();
    if (way === 'in') {
      const p = x !== undefined && y !== undefined ? Chart.pick(x, y, 60) : null;
      if (p?.kind === 'sys' && v.level === 'galaxy') v.sys = p.id;
      else if (p?.kind === 'body' && v.level === 'system') v.body = p.id;
      into();
    } else up();
    render();
  }

  document.addEventListener('pointerdown', () => document.body.classList.remove('tabbing'), true);
  document.addEventListener('keydown', ev => {
    Sound.unlock();
    if (ev.key === 'Tab') document.body.classList.add('tabbing');
    const typing =
      (ev.target instanceof HTMLInputElement && ev.target.type !== 'range' && ev.target.type !== 'checkbox') ||
      ev.target instanceof HTMLSelectElement;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      escape();
      return;
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const scene = Dom.get('scene'),
      sheet = Dom.get('sheet'),
      box = !scene.hidden ? scene : !sheet.hidden ? sheet : null,
      k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    if (k === 'Tab' && box) {
      trap(ev, box);
      return;
    }
    if (ev.repeat && !typing && (k === 'Enter' || k === ' ')) {
      ev.preventDefault();
      return;
    } // holding a key down is one press
    const focused = document.activeElement,
      button = focused?.closest('[data-do]');
    if (focused?.tagName === 'SUMMARY' && (k === 'Enter' || k === ' ')) return;
    const beside =
      k === 'Enter' && focused instanceof HTMLInputElement
        ? /** @type {HTMLElement | null | undefined} */ (focused.closest('.card, .row')?.querySelector('[data-do]'))
        : null;
    if (beside) {
      ev.preventDefault();
      beside.click();
      return;
    }
    if (k === 'Enter' && !button) {
      // the main button, wherever the eye is
      const main = /** @type {HTMLElement | null} */ (
        (box || (ui.sheet ? sheet : Dom.get('inspect'))).querySelector('.btn.main, .choice.main')
      );
      if (main) {
        ev.preventDefault();
        main.click();
      } else if (!box && s && focused !== Dom.get('inspect')) {
        ev.preventDefault();
        into();
        render();
      }
      return;
    }
    if (button && button.tagName !== 'BUTTON' && (k === 'Enter' || k === ' ')) {
      ev.preventDefault();
      run(/** @type {HTMLElement} */ (button).dataset.do || '');
      return;
    }
    if (typing || (button && k === ' ')) return;
    if (box === scene) {
      if (/^[1-9]$/.test(k)) {
        const list = /** @type {NodeListOf<HTMLElement>} */ (
          scene.querySelectorAll('.cmds .btn, .choices .choice, .three .choice')
        );
        list[+k - 1]?.click();
      }
      return;
    }
    if (!s) return;
    if (k.startsWith('Arrow') && !box && (!focused || focused === canvas || focused === document.body)) {
      ev.preventDefault();
      const d = 60;
      Chart.pan(k === 'ArrowLeft' ? d : k === 'ArrowRight' ? -d : 0, k === 'ArrowUp' ? d : k === 'ArrowDown' ? -d : 0);
      return;
    }
    /** @type {Record<string, () => void>} */
    const keys = {
      ' ': () => speed(ui.speed ? 0 : held || pace),
      1: () => speed(1),
      2: () => speed(2),
      3: () => speed(3),
      0: () => speed(0),
      m: () => {
        ui.sheet = '';
      },
      j: () => verbs.sheet('jobs'),
      k: () => verbs.sheet('paths'),
      c: () => verbs.sheet('codex'),
      '/': () => verbs.find(),
      l: () => {
        ui.layers = !ui.layers;
      },
      f: () => pickShip(v.ship, true),
      h: () => verbs.honk(String(v.ship)),
      p: () => verbs.pet(),
      n: () => {
        const idle = s ? s.ships.filter(x => !x.leg && !x.busy && !x.order) : [],
          x = idle[(idle.findIndex(o => o.id === v.ship) + 1) % idle.length];
        if (x) pickShip(x.id, true);
        else Dom.toast('Everyone is busy.');
      },
      '+': () => zoomKey(1.3),
      '=': () => zoomKey(1.3),
      '-': () => zoomKey(1 / 1.3),
    };
    if (keys[k]) {
      ev.preventDefault();
      keys[k]();
      dirty = true;
      render();
    }
  });
  /** @param {number} f @returns {void} */
  function zoomKey(f) {
    const p =
      v.sys >= 0
        ? Chart.screen(v.body >= 0 && v.level !== 'galaxy' ? { kind: 'body', id: v.body } : { kind: 'sys', id: v.sys })
        : null;
    step(Chart.zoom(f, p?.x ?? middle().x, p?.y ?? middle().y));
  }
  /** The middle of the map that nothing is covering. @returns {{ x: number, y: number }} */
  function middle() {
    const p = v.sys >= 0 || !s ? null : Chart.screen({ kind: 'sys', id: s.home });
    return p && p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < innerHeight ? p : { x: innerWidth / 2, y: innerHeight / 2 };
  }
  /** @returns {void} */
  function escape() {
    if (ui.ask) ui.ask = null;
    else if (ui.front && ui.front !== 'title')
      ui.front = !s ? 'title' : ui.front === 'settings' || ui.front === 'help' ? 'menu' : '';
    else if (!s || s.pending.length) return;
    else if (ui.layers) ui.layers = false;
    else if (ui.narrow && ui.goals && !ui.sheet) ui.goals = false;
    else if (ui.sheet) ui.sheet = '';
    else if (v.weave >= 0) v.weave = -1;
    else if (ui.craft >= 0 || ui.tab === 'ship') verbs.close();
    else if (v.level !== 'galaxy' || v.sys >= 0) up();
    else ui.front = 'menu';
    dirty = true;
    render();
  }
  /** Keep Tab inside an open dialog. @param {KeyboardEvent} ev @param {HTMLElement} box @returns {void} */
  function trap(ev, box) {
    const list = /** @type {HTMLElement[]} */ ([
        ...box.querySelectorAll('button, input:not([disabled]), select, summary, [tabindex="0"]'),
      ]).filter(x => x.offsetParent !== null || x instanceof SVGElement),
      at = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    if (!list.length) return;
    if (at < 0 || (ev.shiftKey ? at === 0 : at === list.length - 1)) {
      ev.preventDefault();
      list[ev.shiftKey ? list.length - 1 : 0].focus();
    }
  }

  // ----------------------------------------------------------------- tooltips
  const tip = Dom.get('tip');
  /** @returns {void} */
  function hideTip() {
    tip.hidden = true;
  }
  /** @param {string} html @param {number} x @param {number} y @param {number} [over] the top of the thing described, when there is no room below @returns {void} */
  function showTip(html, x, y, over = y) {
    Dom.morph(tip, html);
    tip.hidden = false;
    const w = tip.offsetWidth,
      h = tip.offsetHeight;
    tip.style.transform =
      'translate(' + Math.round(U.clamp(x + 14, 6, innerWidth - w - 6)) + 'px,' +
      Math.round(y + h + 24 > innerHeight ? Math.max(6, over - h - 10) : y + 16) + 'px)';
  }
  /** @param {number} x @param {number} y @returns {void} */
  function hover(x, y) {
    const w = world(),
      p = s ? Chart.pick(x, y) : null;
    v.hover = p;
    canvas.style.cursor = p ? 'pointer' : '';
    const html = w && p ? label(w, p) : '';
    if (html) showTip(html, x, y);
    else hideTip();
  }
  /** @param {State} w @param {MapHit} p @returns {string} */
  function label(w, p) {
    const e = Dom.esc;
    if (p.kind === 'sys') {
      const y = w.systems[p.id],
        x = Fleet.byId(w, v.ship),
        to = y.bodies.find(b => Eco.port(w, b.id)) || y.bodies[0],
        plan = x && to && y.known && x.sys !== y.id ? Fleet.plan(w, x, to.id) : null;
      return (
        '<b>' + (y.known ? e(y.name) : 'Uncharted') + '</b>' +
        (y.known > 1 ? '<br>' + D.STARS[y.star].name + ', ' + U.plural(y.bodies.length, 'world') : '') +
        (y.fray > 0 ? '<br>Fray ' + Math.round(y.fray) + '%' : '') +
        (plan
          ? '<br>' +
            Panels.days(plan.ticks) + ', ' + plan.cost + ' fuel' +
            (plan.risk > 0.05 ? ', ' + Panels.odds(plan.risk) + ' risk' : '')
          : '')
      );
    }
    if (p.kind === 'body') {
      const b = Eco.body(w, p.id);
      return (
        '<b>' + e(b.name) + '</b><br>' + D.BODIES[b.type].name +
        (b.port ? '<br>' + e(b.port.name) : b.scan ? '' : '<br>Not surveyed')
      );
    }
    if (p.kind === 'ship') {
      const x = Fleet.byId(w, p.id);
      return x ? '<b>' + e(x.name) + '</b><br>Hold ' + Fleet.used(x) + ' of ' + Fleet.stats(w, x).cargo : '';
    }
    const c = w.crafts.find(o => o.id === p.id);
    return c ? '<b>' + e(c.name) + '</b>' + (c.good ? '<br>Carrying ' + D.GOODS[c.good].name.toLowerCase() : '') : '';
  }
  document.addEventListener('pointerover', ev => {
    if (ev.pointerType !== 'mouse' || !(ev.target instanceof Element)) return;
    const el = /** @type {HTMLElement | null} */ (ev.target.closest('[data-tip]'));
    if (el) showTip(Dom.esc(el.dataset.tip), ev.clientX, ev.clientY);
    else if (ev.target !== canvas) hideTip();
  });
  document.addEventListener('focusin', ev => {
    const el = ev.target;
    if (el instanceof HTMLElement && el.dataset.tip && el.matches(':focus-visible')) {
      const r = el.getBoundingClientRect();
      showTip(Dom.esc(el.dataset.tip), r.left - 14, r.bottom - 8, r.top);
    } else hideTip();
  });

  // -------------------------------------------------------------- small pictures
  /** @type {{ code: string, sys: Array<{ x: number, y: number, tint: string, r: number, home: boolean, port: boolean }>, lanes: Array<[number, number]> }} */ let map =
    { code: '', sys: [], lanes: [] };
  Object.assign(
    Dom.painters,
    /** @type {typeof Dom.painters} */ ({
      face: (_c, [who, seed, fac], _w, _h, now, el) =>
        Art.portrait(el, { cast: who || undefined, seed: +seed, faction: /** @type {FactionId} */ (fac) }, now),
      body: (c, [id], w, h, now) => {
        const q = world();
        if (!q) return;
        const b = Eco.body(q, +id);
        Art.planet(c, b, w / 2, h / 2, Math.min(w, h) * (b.ring ? 0.27 : 0.42), (now / 40000 + b.angle) % 1, -2.4, {
          lights: b.port && !b.port.silent ? 1 : 0,
          fray: q.systems[+id >> 4].fray / 100,
        });
      },
      sun: (c, [id], w, h, now) => {
        const q = world();
        if (q) Art.star(c, q.systems[+id].star, w / 2, h / 2, Math.min(w, h) * 0.24, now, !prefs.motion);
      },
      ship: (c, [hull, hue], w, h, now) =>
        Art.ship(c, /** @type {HullId} */ (hull), w / 2, h / 2, Math.min(w * 0.92, h * 1.7), 0, +hue, now, w > 100 ? 0.6 : 0),
      craft: (c, [kind, hue], w, h, now) =>
        Art.craft(c, /** @type {CraftKind} */ (kind), w / 2, h / 2, Math.min(w * 0.9, h * 1.5), 0, +hue, now),
      foe: (c, [kind, id], w, h, now) => {
        c.translate(w, 0); c.scale(-1, 1);
        Art.craft(
          c,
          /** @type {CraftKind} */ (kind),
          w / 2,
          h / 2,
          w * ({ selvage: 0.95, weaver: 0.88, reaver: 0.84 }[id] || 0.68),
          0,
          { corsair: 12, raider: 352, reaver: 330, privateer: 28, cutter: 350 }[id] ?? 268,
          now,
        );
      },
      critter: (c, [seed], w, h, now) =>
        Art.critter(c, { seed: +seed, name: '', mood: '', food: '' }, w / 2, h * 0.54, Math.min(w, h) * 0.86, now),
      site: (c, [kind, seed], w, h, now) => Art.site(c, /** @type {SiteId} */ (kind), w / 2, h / 2, w, +seed, now),
      tapestry: (_c, _a, _w, _h, _n, el) => {
        if (s) Art.tapestry(el, s.tapestry, U.hash(s.launch.seed));
      },
      cloth: (_c, [i], _w, _h, _n, el) => {
        const r = chron.runs[+i];
        if (r) Art.tapestry(el, r.tapestry, U.hash(r.seed));
      },
      postcard: (_c, [id], _w, _h, _n, el) => {
        if (s) {
          const b = Eco.body(s, +id),
            y = s.systems[+id >> 4];
          Art.postcard(el, b, y, 'Greetings from ' + (b.port?.name || b.name), 'Day ' + Math.floor(s.t / D.TICKS_PER_DAY));
        }
      },
      preview: (c, args, w, h) => {
        const code = args.join(':');
        if (map.code !== code) {
          const g = Gen.build(ui.setup);
          map = {
            code,
            lanes: g.lanes.map(l => [l.a, l.b]),
            sys: g.systems.map(y => ({
              x: y.x,
              y: y.y,
              tint: D.STARS[y.star].tint,
              r: D.STARS[y.star].size,
              home: y.id === g.home,
              port: y.bodies.some(b => b.port),
            })),
          };
        }
        const X = map.sys.map(y => y.x),
          Y = map.sys.map(y => y.y),
          x0 = Math.min(...X),
          x1 = Math.max(...X),
          y0 = Math.min(...Y),
          y1 = Math.max(...Y),
          k = Math.min((w - 20) / (x1 - x0), (h - 20) / (y1 - y0));
        const at = /** @param {number} i @returns {[number, number]} */ i => [
          w / 2 + (map.sys[i].x - (x0 + x1) / 2) * k,
          h / 2 + (map.sys[i].y - (y0 + y1) / 2) * k,
        ];
        c.strokeStyle = 'rgba(200,190,160,.2)'; c.lineWidth = 0.8; c.beginPath();
        for (const [a, b] of map.lanes) {
          c.moveTo(...at(a)); c.lineTo(...at(b));
        }
        c.stroke();
        map.sys.forEach((y, i) => {
          const [px, py] = at(i);
          c.fillStyle = y.tint; c.globalAlpha = y.port ? 1 : 0.6; c.beginPath(); c.arc(px, py, y.port ? 1.9 : 1.3, 0, 7);
          c.fill();
          if (y.home) {
            c.globalAlpha = 1; c.strokeStyle = '#e8b04a'; c.lineWidth = 1.5; c.beginPath(); c.arc(px, py, 6, 0, 7); c.stroke();
          }
        });
        c.globalAlpha = 1;
      },
    }),
  );

  // ------------------------------------------------------------------- render
  let scene = '',
    sheetId = '';
  /** @type {HTMLElement | null} */ let before = null;
  /** the button that opened the sheet @type {HTMLElement | null} */ let opener = null;
  /** Bring the page in line with the run. @returns {void} */
  function render() {
    dirty = false;
    ui.narrow = innerWidth < 50.65 * rem; // the same line as in style.css
    const prior = document.activeElement,
      keys = document.body.classList.contains('tabbing');
    const hud = Dom.get('hud'),
      sc = Dom.get('scene'),
      sh = Dom.get('sheet');
    const now = Scenes.current(s, ui, {
      run: saved,
      chron,
      prefs,
      date: today(),
      old: Store.hasOld(),
      aside: Store.setAside(),
      unsaved,
    });
    if (now.id && !sc.contains(document.activeElement) && document.activeElement !== document.body)
      before = /** @type {HTMLElement} */ (document.activeElement);
    sc.hidden = !now.id;
    sc.className = now.id.split(':')[0];
    document.body.classList.toggle('titled', !s);
    Dom.morph(sc, now.html);
    sc.setAttribute('aria-label', sc.querySelector('.frame')?.getAttribute('data-label') || '');
    if (now.id !== scene) {
      scene = now.id;
      if (now.id) {
        Dom.hush();
        sc.scrollTop = 0;
        /** @type {HTMLElement | null} */ (sc.querySelector('.frame'))?.focus({ preventScroll: true });
      } else {
        if (before?.isConnected) before.focus({ preventScroll: true });
        else canvas.focus({ preventScroll: true });
        before = null;
        Dom.release();
      }
    }
    hud.hidden = !s;
    if (!s) {
      sh.hidden = true;
      return;
    }
    if (!Fleet.byId(s, v.ship)) {
      v.ship = s.ships[0]?.id ?? -1;
      if (ui.tab === 'ship') ui.tab = 'market';
    }
    if (ui.craft >= 0 && !s.crafts.some(c => c.id === ui.craft)) ui.craft = -1;
    Dom.morph(Dom.get('top'), Panels.top(s, ui));
    Dom.morph(Dom.get('fleet'), Panels.fleet(s, ui));
    Dom.morph(Dom.get('dock'), Panels.dock(s, ui));
    Dom.morph(Dom.get('ticker'), Panels.ticker(s));
    const card = Panels.inspect(s, ui),
      box = Dom.get('inspect');
    box.hidden = !card;
    Dom.morph(box, card);
    const html =
      ui.sheet === 'jobs'
        ? Panels.jobs(s, ui)
        : ui.sheet === 'paths'
          ? Panels.paths(s, ui)
          : ui.sheet === 'codex'
            ? Panels.codex(s, ui)
            : ui.sheet === 'fleet'
              ? Panels.crew(s, ui)
              : '';
    if (html && !sheetId && prior instanceof HTMLElement && !sh.contains(prior)) opener = prior;
    sh.hidden = !html;
    Dom.morph(sh, html);
    sh.setAttribute('aria-label', sh.querySelector('h2')?.textContent || '');
    if (ui.sheet !== sheetId) {
      sheetId = ui.sheet;
      sh.scrollTop = 0;
      if (html) sh.focus({ preventScroll: true });
      else if (!now.id) (keys && opener?.isConnected ? opener : canvas).focus({ preventScroll: true });
    }
    if (prior && !prior.isConnected) {
      // what had the focus is gone: keep it nearby, and take its label with it
      hideTip();
      if (document.activeElement === document.body && !now.id)
        (html ? sh : keys && !box.hidden ? box : canvas).focus({ preventScroll: true });
    }
    const f = Dom.get('fleet').getBoundingClientRect(),
      b = box.getBoundingClientRect();
    Chart.insets(
      ui.narrow
        ? { left: 0, right: 0, top: f.bottom, bottom: card ? innerHeight - b.top : 4.3 * rem }
        : { left: f.right, right: card ? innerWidth - b.left : 0, top: 3.5 * rem, bottom: 4.3 * rem },
    );
  }
  /** one rem in pixels: layout goes by how much text fits, not by the size of the screen */ let rem = 15;
  /** @returns {void} */
  function measure() {
    rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 15;
  }
  /** @returns {void} */
  function applyPrefs() {
    document.documentElement.style.setProperty('--scale', String(prefs.scale));
    measure();
    if (!prefs.captions) Dom.caption('');
    document.body.classList.toggle('contrast', prefs.contrast);
    document.body.classList.toggle('still', !prefs.motion);
    Sound.volume(prefs.music, prefs.sfx);
    dirty = true;
  }

  // --------------------------------------------------------------- the clock
  /** what each ship was doing last tick, to notice arrivals @type {Map<number, string>} */ const was = new Map();
  /** @param {State} q @returns {void} */
  function notice(q) {
    for (const x of q.ships) {
      const now = x.order ? 'order' : x.leg || x.path.length ? 'fly' : x.task || 'idle',
        then = was.get(x.id);
      was.set(x.id, now);
      if (now !== 'idle' || !then || then === 'idle' || then === 'order') continue;
      if (x.id !== v.ship) {
        if (then === 'fly') Dom.toast(x.name + ' is at ' + Panels.place(q, x.at) + '.', '', 'follow:' + x.id);
        continue;
      }
      const looking = v.sys === x.sys || ui.tab === 'ship';
      v.sys = x.sys;
      v.body = x.at;
      ui.craft = -1;
      if (ui.tab === 'ship' && !ui.edit && !ui.loop) ui.tab = 'market';
      ui.say = null;
      if (v.level === 'galaxy' || !looking) Chart.focus(q, v);
      if (v.level === 'world') Chart.focus(q, v);
      if (prefs.arrive && ui.speed) {
        held = ui.speed;
        ui.speed = 0;
      }
    }
  }
  let last = 0,
    left = 0,
    drawn = 0,
    mood = 0,
    kept = 0,
    broken = false;
  /** @param {number} now @returns {void} */
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(250, now - last);
    last = now;
    const q = world();
    if (!q) return;
    try {
      const rate = s ? (ui.front || ui.ask ? 0 : D.SPEEDS[ui.speed]) : 1;
      if (rate && !q.pending.length && !q.over && !broken) {
        left += (dt * rate) / D.TICK_MS;
        const stop = performance.now() + 24;
        while (left >= 1 && performance.now() < stop) {
          left--;
          if (!Game.tick(q)) {
            left = 0;
            break;
          }
          if (s) {
            notice(s);
            if (!ui.speed) {
              left = 0;
              break;
            }
          } else q.pending = [];
          dirty = true;
        }
        if (left > 3) left = 0; // the machine cannot keep up; run slower, not in bursts
      }
    } catch (err) {
      broken = true;
      ui.speed = 0;
      console.error(err);
      Dom.toast('Something broke in the simulation. The clock has stopped; your last save is safe.', 'bad');
    }
    if (s && s.pending.length && !scene) dirty = true;
    if (s?.over && !recorded) save();
    Chart.draw(q, v, now, left % 1, { motion: prefs.motion, contrast: prefs.contrast });
    if (dirty && now - drawn > 110) {
      drawn = now;
      render();
      beacon();
    }
    Dom.paint(document, now, prefs.motion);
    if (now - mood > 300) {
      mood = now;
      const y = v.sys >= 0 ? q.systems[v.sys] : q.systems[q.home];
      Sound.mood({
        scale: v.level === 'world' ? 'planet' : v.level,
        fray: y.fray / 100,
        battle: q.pending[0]?.kind === 'battle',
        joy: joy(q, y),
        paused: !!s && !ui.speed,
        seed: U.hash(q.launch.seed),
      });
    }
    if (now - kept > 15000) {
      kept = now;
      save();
    }
  }
  /** @param {State} q @param {Sys} y @returns {number} 0..1 */
  function joy(q, y) {
    const p = y.bodies.map(b => Eco.port(q, b.id)).filter(x => !!x);
    return p.length ? p.reduce((t, x) => t + (x ? x.mood : 0), 0) / p.length / 100 : 0.5;
  }

  Game.on(x => {
    if (!s) return; // the dream behind the title keeps its opinions to itself
    if (x.cue) {
      Sound.cue(x.cue);
      if (prefs.captions && Sound.words(x.cue)) Dom.caption(Sound.words(x.cue));
    }
    if (x.toast) Dom.toast(x.toast, x.tone || '', x.at !== undefined && x.at >= 0 && s.systems[x.at].known ? 'see:' + x.at : '');
    if (x.at !== undefined && x.at >= 0) Chart.ping(x.at, x.tone || 'good');
    if (s.story.act > 0 && s.launch.tutorial && !chron.tutorialDone) {
      Store.learned();
      chron = Store.chronicle();
    }
    dirty = true;
  });
  addEventListener('resize', () => {
    measure();
    Chart.resize();
    dirty = true;
  });
  addEventListener('pagehide', save);
  addEventListener('storage', () => {
    if (s) {
      if (!broken && !Store.mine()) save();
    } else {
      saved = stored();
      chron = Store.chronicle();
    }
    dirty = true;
  }); // another tab changed something
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save();
  });

  Dom.get('sheet').tabIndex = -1;
  Dom.get('inspect').tabIndex = -1;
  Chart.init(canvas);
  Chart.resize();
  applyPrefs();
  dream();
  render();
  requestAnimationFrame(t => {
    last = t;
    loop(t);
  });

  /** For tests and the curious: `Main.run('speed:3')` is the same as pressing the button. */
  return {
    ui,
    run,
    get state() {
      return s;
    },
  };
})();

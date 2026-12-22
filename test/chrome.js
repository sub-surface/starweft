/* STARWEFT test/chrome.js: a real browser for the tests, with nothing to install.

   Finds a Chromium-family browser already on the machine, starts it headless on
   a throwaway profile, and drives it over the DevTools protocol with Node's own
   WebSocket (Node 22+).

     const { open } = require('./chrome.js');
     const page = await open({ width: 1280, height: 800 });
     try {
       await page.goto('index.html');
       await page.click('#btnNew');
       if (page.errors.length) throw new Error(page.errors.join('\n'));
     } finally { await page.close(); }

   Input is real input: clicks go through hit testing, so a button hidden under a
   panel fails here the way it fails for a player.

   open() throws an Error with code 'NO_BROWSER' when there is nothing to drive.
   Set CHROME_PATH to choose the browser yourself. */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const PROFILE_PREFIX = 'starweft-chrome-';
const START_MS = 20000;     // browser start, per candidate
const COMMAND_MS = 120000;  // one protocol command; evals may run a long simulation

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ------------------------------------------------------------ finding a browser

/** Playwright keeps one folder per revision; newest first. */
function playwrightBuilds() {
  const home = os.homedir();
  const custom = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const roots = [
    custom && custom !== '0' ? custom : '',
    WIN && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ms-playwright') : '',
    MAC ? path.join(home, 'Library', 'Caches', 'ms-playwright') : '',
    path.join(home, '.cache', 'ms-playwright'),
  ].filter(Boolean);
  const inside = [
    ['chrome.exe'], ['chrome-headless-shell.exe'], ['headless_shell.exe'],
    ['chrome'], ['chrome-headless-shell'], ['headless_shell'],
    ['Chromium.app', 'Contents', 'MacOS', 'Chromium'],
    ['Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'],
  ];
  const found = [];
  for (const root of roots) {
    for (const dir of list(root)) {
      const m = /^chromium(_headless_shell)?-(\d+)$/.exec(dir);
      if (!m) continue;
      for (const sub of list(path.join(root, dir))) {
        if (!/^chrome-/.test(sub)) continue;
        for (const parts of inside) {
          found.push({ file: path.join(root, dir, sub, ...parts), rev: Number(m[2]), shell: m[1] ? 1 : 0 });
        }
      }
    }
  }
  return found.sort((a, b) => b.rev - a.rev || a.shell - b.shell).map((f) => f.file);
}

function list(dir) {
  try { return fs.readdirSync(dir); } catch { return []; }
}

function isFile(file) {
  try { return fs.statSync(file).isFile(); } catch { return false; }
}

function installed() {
  if (WIN) {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    const apps = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'Chromium/Application/chrome.exe'];
    return apps.flatMap((app) => roots.map((root) => path.join(root, app)));
  }
  if (MAC) {
    const apps = ['Google Chrome.app/Contents/MacOS/Google Chrome', 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge', 'Chromium.app/Contents/MacOS/Chromium'];
    return apps.flatMap((app) => ['/Applications', path.join(os.homedir(), 'Applications')].map((root) => path.join(root, app)));
  }
  const names = ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge-stable', 'microsoft-edge'];
  const dirs = new Set([...(process.env.PATH || '').split(path.delimiter).filter(Boolean), '/usr/bin', '/usr/local/bin', '/snap/bin']);
  return [...names.flatMap((name) => [...dirs].map((dir) => path.join(dir, name))), '/opt/google/chrome/chrome'];
}

/** Every browser on this machine, best first. Test builds beat the player's own Chrome. */
function browsers() {
  const all = [process.env.CHROME_PATH || '', ...playwrightBuilds(), ...installed()];
  return [...new Set(all)].filter((file) => file && isFile(file));
}

// ------------------------------------------------- processes and temp profiles

/** Everything this Node process started and has not yet cleaned up. */
const live = new Set();
let guarded = false;

/** If a test dies without close(), its browser still goes with it. */
function guard() {
  if (guarded) return;
  guarded = true;
  process.on('exit', () => {
    for (const run of live) {
      killNow(run);
      // Nothing asynchronous runs any more, so wait the hard way.
      for (let i = 0; i < 40 && !removeProfile(run); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  });
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.once(signal, () => process.exit(code));
  }
}

const running = (run) => run.child.pid !== undefined && run.child.exitCode === null && run.child.signalCode === null;

/** Ends the one process tree we started. The child handle is still open, so its pid cannot have been reused. */
function killNow(run) {
  if (!running(run)) return;
  if (WIN) spawnSync('taskkill', ['/PID', String(run.child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else try { process.kill(-run.child.pid, 'SIGKILL'); } catch { /* already gone */ }
}

/** Deletes a profile made by launch() and nothing else. False while Windows still holds
 *  its files, which it does for a moment after the process ends (rmSync's own retries do
 *  nothing in some Node versions, so callers loop). */
function removeProfile(run) {
  const mine = path.basename(run.profile).startsWith(PROFILE_PREFIX) && path.dirname(run.profile) === run.tmp;
  if (!mine) return true;
  try { fs.rmSync(run.profile, { recursive: true, force: true }); return true; } catch { return false; }
}

async function stop(run) {
  const deadline = Date.now() + 4000;
  while (running(run) && Date.now() < deadline) await sleep(25);
  killNow(run);
  while (running(run) && Date.now() < deadline + 4000) await sleep(25);
  for (let i = 0; i < 40 && !removeProfile(run); i++) await sleep(50);
  live.delete(run);
}

async function launch(file, width, height) {
  const tmp = fs.realpathSync(os.tmpdir());
  const profile = fs.mkdtempSync(path.join(tmp, PROFILE_PREFIX));
  const args = [
    /headless[-_]shell/i.test(path.basename(file)) ? '--headless' : '--headless=new',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=' + width + ',' + height,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
    '--disable-breakpad', '--disable-crash-reporter', '--metrics-recording-only', '--no-service-autorun',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--disable-features=Translate,MediaRouter,OptimizationHints', '--password-store=basic', '--use-mock-keychain',
    '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio',
  ];
  if (process.platform === 'linux') args.push('--disable-dev-shm-usage');
  if (process.getuid && process.getuid() === 0) args.push('--no-sandbox'); // containers; Chrome refuses to sandbox as root
  args.push('about:blank');

  guard();
  const child = spawn(file, args, { stdio: ['ignore', 'ignore', 'pipe'], detached: !WIN, windowsHide: true });
  const run = { child, profile, tmp };
  live.add(run);

  let log = '';
  let failed = null;
  child.on('error', (err) => { failed = err; });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { log = (log + chunk).slice(-8000); });

  const deadline = Date.now() + START_MS;
  while (Date.now() < deadline) {
    const said = /DevTools listening on (ws:\/\/\S+)\s/.exec(log); // the space: a whole line, not half a chunk
    if (said) return { run, url: said[1] };
    // Some Windows builds never attach stderr; the profile holds the same facts.
    const [port, route] = readPort(profile);
    if (/^\/devtools\/browser\/\S{30,}$/.test(route || '')) return { run, url: 'ws://127.0.0.1:' + port + route };
    if (failed || !running(run)) break;
    await sleep(25);
  }
  killNow(run);
  await stop(run);
  const why = failed ? failed.message : log.trim().split('\n').pop() || 'no DevTools address within ' + START_MS + ' ms';
  throw new Error('could not start ' + file + ': ' + why);
}

function readPort(profile) {
  try { return fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').trim().split(/\s+/); } catch { return []; }
}

// --------------------------------------------------------- DevTools connection

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((done, fail) => {
    socket.addEventListener('open', done, { once: true });
    socket.addEventListener('error', () => fail(new Error('could not connect to ' + url)), { once: true });
  });
  let last = 0;
  let closed = false;
  const waiting = new Map();
  const handlers = new Map();
  const drop = (why) => {
    for (const job of waiting.values()) { clearTimeout(job.timer); job.fail(new Error(job.method + ': ' + why)); }
    waiting.clear();
  };
  socket.addEventListener('close', () => { closed = true; drop('the browser closed'); });
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id === undefined) {
      const handler = handlers.get(msg.method);
      if (handler) handler(msg.params);
      return;
    }
    const job = waiting.get(msg.id);
    if (!job) return;
    waiting.delete(msg.id);
    clearTimeout(job.timer);
    if (msg.error) job.fail(new Error(job.method + ': ' + msg.error.message));
    else job.done(msg.result);
  });
  return {
    drop,
    on: (method, handler) => { handlers.set(method, handler); },
    close: () => { if (!closed) socket.close(); },
    send: (method, params, sessionId) => new Promise((done, fail) => {
      if (closed) { fail(new Error(method + ': the browser closed')); return; }
      const id = ++last;
      const timer = setTimeout(() => { waiting.delete(id); fail(new Error(method + ': no answer in ' + COMMAND_MS + ' ms')); }, COMMAND_MS);
      waiting.set(id, { method, done, fail, timer });
      socket.send(JSON.stringify({ id, method, params: params || {}, sessionId }));
    }),
  };
}

// -------------------------------------------------------------------- keyboard

const SHIFT = 8;
const MODIFIERS = { Alt: 1, Control: 2, Ctrl: 2, Meta: 4, Shift: SHIFT };

/** name -> { key, code, keyCode, text, shift } */
const KEYS = (() => {
  /** @type {Record<string, { key: string, code: string, keyCode: number, text?: string, shift?: boolean }>} */
  const keys = {
    Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
    Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
    Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
    Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
    Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
    Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
    ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
    PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
    PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
    End: { key: 'End', code: 'End', keyCode: 35 },
    Home: { key: 'Home', code: 'Home', keyCode: 36 },
    Shift: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 },
    Control: { key: 'Control', code: 'ControlLeft', keyCode: 17 },
    Alt: { key: 'Alt', code: 'AltLeft', keyCode: 18 },
  };
  const add = (plain, shifted, code, keyCode) => {
    keys[plain] = { key: plain, code, keyCode, text: plain };
    if (shifted) keys[shifted] = { key: shifted, code, keyCode, text: shifted, shift: true };
  };
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') add(ch, ch.toUpperCase(), 'Key' + ch.toUpperCase(), ch.toUpperCase().charCodeAt(0));
  [...'0123456789'].forEach((ch, i) => add(ch, ')!@#$%^&*('[i], 'Digit' + ch, 48 + i));
  add('[', '{', 'BracketLeft', 219); add(']', '}', 'BracketRight', 221); add('\\', '|', 'Backslash', 220);
  add(';', ':', 'Semicolon', 186); add("'", '"', 'Quote', 222); add('`', '~', 'Backquote', 192);
  add(',', '<', 'Comma', 188); add('.', '>', 'Period', 190); add('/', '?', 'Slash', 191);
  add('-', '_', 'Minus', 189); add('=', '+', 'Equal', 187);
  for (let i = 1; i <= 12; i++) keys['F' + i] = { key: 'F' + i, code: 'F' + i, keyCode: 111 + i };
  Object.assign(keys, { ' ': keys.Space, Esc: keys.Escape, Return: keys.Enter, Left: keys.ArrowLeft, Right: keys.ArrowRight, Up: keys.ArrowUp, Down: keys.ArrowDown });
  return keys;
})();

/** 'a', 'Enter', 'Shift+Tab', 'Control+s', '+' */
function parseKey(name) {
  const parts = name.length > 1 ? name.split(/\+(?!$)/) : [name];
  const base = parts.pop() || '';
  let modifiers = 0;
  for (const part of parts) {
    if (!MODIFIERS[part]) throw new Error('key: unknown modifier "' + part + '" in "' + name + '"');
    modifiers |= MODIFIERS[part];
  }
  const shifted = modifiers & SHIFT && /^[a-z]$/.test(base) ? base.toUpperCase() : base;
  if (!Object.hasOwn(KEYS, shifted)) throw new Error('key: unknown key "' + name + '"');
  const def = KEYS[shifted];
  return { def, modifiers: def.shift ? modifiers | SHIFT : modifiers };
}

// ------------------------------------------------- functions that run in the page

/** Scrolls to an element, waits for it to stop moving, and says where a click would land. */
async function locateInPage(selector) {
  const name = (node) => {
    const cls = typeof node.className === 'string' && node.className.trim() ? '.' + node.className.trim().split(/\s+/).join('.') : '';
    const text = (node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return node.tagName.toLowerCase() + (node.id ? '#' + node.id : '') + cls + (text ? ' "' + text + '"' : '');
  };
  const el = document.querySelector(selector);
  if (!el) return { fault: 'no element matches' };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const frame = () => new Promise((done) => { const t = setTimeout(done, 50); requestAnimationFrame(() => { clearTimeout(t); done(0); }); });
  // Pulsing forever is fine; still sliding into place is not.
  const arriving = () => document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.target
    && a.effect.target.contains(el) && Number.isFinite(a.effect.getComputedTiming().endTime));
  let box = el.getBoundingClientRect();
  for (let i = 0, still = 0; i < 120 && still < 2; i++) {
    await frame();
    const now = el.getBoundingClientRect();
    const moved = Math.abs(now.x - box.x) + Math.abs(now.y - box.y) + Math.abs(now.width - box.width) + Math.abs(now.height - box.height);
    still = moved < 0.5 && !arriving() ? still + 1 : 0;
    box = now;
  }
  if (!el.isConnected) return { fault: 'the element was replaced while the click was being aimed' };
  if (box.width < 1 || box.height < 1) return { fault: 'zero size (' + box.width + ' x ' + box.height + '): ' + name(el) };
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return { fault: 'its centre (' + Math.round(x) + ', ' + Math.round(y) + ') is outside the viewport: ' + name(el) };
  const hit = document.elementFromPoint(x, y);
  if (hit !== el && !el.contains(hit)) return { fault: 'covered by ' + (hit ? name(hit) : 'nothing clickable') + ' at (' + Math.round(x) + ', ' + Math.round(y) + ')' };
  return { x, y };
}

function visibleInPage(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
}

function metricsInPage() {
  const root = document.documentElement;
  return {
    width: innerWidth, height: innerHeight, scale: devicePixelRatio,
    scrollWidth: root.scrollWidth, scrollHeight: root.scrollHeight, overflowX: root.scrollWidth > root.clientWidth,
  };
}

// -------------------------------------------------------------------- the page

function describe(remote) {
  if (remote.type === 'string') return remote.value;
  if (remote.description) return remote.description;
  if ('value' in remote) return JSON.stringify(remote.value);
  return remote.unserializableValue || remote.type;
}

const thrown = (details) => (details.exception ? describe(details.exception) : details.text);

function toUrl(target) {
  if (/^[a-z][a-z0-9+.-]+:/i.test(target)) return target; // two letters or more, so C:\ is a path
  if (isFile(target)) return pathToFileURL(path.resolve(target)).href;
  const [, file, rest] = /^([^?#]*)(.*)$/s.exec(target);
  return pathToFileURL(path.resolve(file)).href + rest;
}

/**
 * @param {{ width?: number, height?: number, scale?: number, mobile?: boolean, reducedMotion?: boolean }} [options]
 */
async function open(options = {}) {
  const { width = 1280, height = 800, scale = 1, mobile = false, reducedMotion = false } = options;
  if (typeof WebSocket === 'undefined') throw new Error('test/chrome.js needs Node 22 or newer (global WebSocket)');

  const faults = [];
  for (const file of browsers()) {
    let started;
    try { started = await launch(file, width, height); } catch (err) { faults.push(err.message); continue; }
    let cdp = null;
    try {
      cdp = await connect(started.url);
      return await attach(cdp, started.run, file, { width, height, scale, mobile, reducedMotion });
    } catch (err) {
      if (cdp) cdp.close();
      killNow(started.run);
      await stop(started.run);
      throw err;
    }
  }
  const why = faults.length ? 'Found but could not start:\n  ' + faults.join('\n  ') : 'Install Chrome, Edge or Chromium, or set CHROME_PATH.';
  throw Object.assign(new Error('No browser to test with. ' + why), { code: 'NO_BROWSER' });
}

async function attach(cdp, run, file, view) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);

  /** Console errors, uncaught exceptions and failed requests, in order, as strings. Never cleared for you. */
  const errors = [];
  /** alert/confirm/prompt text; all are accepted so a page can never hang a test. */
  const dialogs = [];
  const urls = new Map();
  const loaded = new Set();

  cdp.on('Runtime.exceptionThrown', (e) => errors.push('exception: ' + thrown(e.exceptionDetails)));
  cdp.on('Runtime.consoleAPICalled', (e) => {
    if (e.type === 'error' || e.type === 'assert') errors.push('console: ' + e.args.map(describe).join(' '));
  });
  cdp.on('Log.entryAdded', (e) => {
    // Requests and exceptions also arrive on their own events, with better detail.
    if (e.entry.level === 'error' && e.entry.source !== 'network' && e.entry.source !== 'javascript') errors.push('browser: ' + e.entry.text);
  });
  cdp.on('Network.requestWillBeSent', (e) => urls.set(e.requestId, e.request.url));
  cdp.on('Network.loadingFinished', (e) => urls.delete(e.requestId));
  cdp.on('Network.loadingFailed', (e) => {
    if (!e.canceled) errors.push('request: ' + e.errorText + ' ' + (urls.get(e.requestId) || ''));
    urls.delete(e.requestId);
  });
  cdp.on('Network.responseReceived', (e) => {
    if (e.response.status >= 400) errors.push('request: HTTP ' + e.response.status + ' ' + e.response.url);
  });
  cdp.on('Page.lifecycleEvent', (e) => { if (e.name === 'load') loaded.add(e.loaderId); });
  cdp.on('Page.javascriptDialogOpening', (e) => {
    dialogs.push(e.message);
    send('Page.handleJavaScriptDialog', { accept: true, promptText: e.defaultPrompt }).catch(() => {});
  });
  cdp.on('Inspector.targetCrashed', () => { errors.push('crash: the page crashed'); cdp.drop('the page crashed'); });

  await Promise.all(['Page', 'Runtime', 'Log', 'Network', 'Performance', 'Inspector'].map((domain) => send(domain + '.enable')));
  await Promise.all([
    send('Page.setLifecycleEventsEnabled', { enabled: true }),
    send('Emulation.setDeviceMetricsOverride', { width: view.width, height: view.height, deviceScaleFactor: view.scale, mobile: view.mobile }),
    send('Emulation.setTouchEmulationEnabled', view.mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false }),
    // Said either way, so the machine's own setting never leaks into a test.
    send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: view.reducedMotion ? 'reduce' : 'no-preference' }] }),
    send('Emulation.setFocusEmulationEnabled', { enabled: true }),
  ]);

  const mouse = (type, x, y, more) => send('Input.dispatchMouseEvent', { type, x, y, pointerType: 'mouse', ...more });
  const LEFT = { button: 'left', clickCount: 1 };
  let closing = null;

  const page = {
    errors,
    dialogs,
    /** Path of the browser being driven. */
    browser: file,
    /** Any DevTools command, for what is not covered here. */
    send,
    sleep,

    /** A URL, or a file path (which may carry ?query and #hash). Resolves after the load event. */
    async goto(target) {
      const url = toUrl(target);
      const { loaderId, errorText } = await send('Page.navigate', { url });
      if (errorText) throw new Error('goto ' + url + ': ' + errorText);
      if (!loaderId) return; // same document, only the hash changed
      const deadline = Date.now() + 30000;
      while (!loaded.has(loaderId)) {
        if (Date.now() > deadline) throw new Error('goto ' + url + ': no load event in 30000 ms');
        await sleep(10);
      }
    },

    /** Runs a function (with JSON arguments) or an expression in the page; awaits promises; returns JSON. */
    async eval(code, ...args) {
      const isFn = typeof code === 'function';
      const expression = isFn ? '(' + code + ')(' + args.map((a) => (a === undefined ? 'undefined' : JSON.stringify(a))).join(',') + ')' : String(code);
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, replMode: !isFn });
      if (exceptionDetails) throw new Error('page: ' + thrown(exceptionDetails));
      if (result.unserializableValue) return /n$/.test(result.unserializableValue) ? BigInt(result.unserializableValue.slice(0, -1)) : Number(result.unserializableValue);
      return result.value;
    },

    /** A real click at the element's centre. Throws if a player could not make the same click. */
    async click(selector) {
      const spot = await page.eval(locateInPage, selector);
      if (spot.fault) throw new Error('click ' + selector + ': ' + spot.fault);
      await page.clickAt(spot.x, spot.y);
    },

    async clickAt(x, y) {
      await mouse('mouseMoved', x, y);
      await mouse('mousePressed', x, y, { ...LEFT, buttons: 1 });
      await mouse('mouseReleased', x, y, LEFT);
    },

    async drag(x1, y1, x2, y2) {
      const steps = 12;
      await mouse('mouseMoved', x1, y1);
      await mouse('mousePressed', x1, y1, { ...LEFT, buttons: 1 });
      for (let i = 1; i <= steps; i++) await mouse('mouseMoved', x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps, { button: 'left', buttons: 1 });
      await mouse('mouseReleased', x2, y2, LEFT);
    },

    /** Positive dy scrolls down (or zooms out). The page sees exactly dy. */
    async wheel(x, y, dy) {
      await mouse('mouseMoved', x, y);
      await mouse('mouseWheel', x, y, { deltaX: 0, deltaY: dy * view.scale }); // Chrome divides wheel deltas by the emulated scale
    },

    /** One finger down and up. Open with mobile: true for the page to see a touch screen. */
    async tap(x, y) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },

    /** One key press: 'a', '[', 'Space', 'Escape', 'ArrowLeft', 'Shift+Tab', 'Control+s'. */
    async key(name) {
      const { def, modifiers } = parseKey(name);
      const event = { key: def.key, code: def.code, windowsVirtualKeyCode: def.keyCode, nativeVirtualKeyCode: def.keyCode, modifiers };
      const text = modifiers & ~SHIFT ? undefined : def.text;
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, unmodifiedText: text, ...event });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    },

    /** Types into whatever has focus, one real key at a time where the key exists. */
    async type(text) {
      for (const ch of text) {
        if (ch === '\n') await page.key('Enter');
        else if (Object.hasOwn(KEYS, ch)) await page.key(ch);
        else await send('Input.insertText', { text: ch });
      }
    },

    /** Rendered text of the first match, trimmed. Throws if there is none. */
    async text(selector) {
      const text = await page.eval((s) => { const el = document.querySelector(s); return el ? (el.innerText === undefined ? el.textContent : el.innerText).trim() : null; }, selector);
      if (text === null) throw new Error('text ' + selector + ': no element matches');
      return text;
    },

    exists: (selector) => page.eval((s) => !!document.querySelector(s), selector),

    /** Has a size and is not display:none, visibility:hidden or fully transparent. Says nothing about being covered. */
    visible: (selector) => page.eval(visibleInPage, selector),

    /** Waits until a selector is visible, or a page function returns something truthy, and returns that value. */
    async waitFor(what, ms = 5000) {
      const deadline = Date.now() + ms;
      const ask = typeof what === 'function' ? () => page.eval(what) : () => page.visible(what);
      let last = '';
      for (;;) {
        try {
          const value = await ask();
          if (value) return value;
          last = '';
        } catch (err) { last = ' (' + err.message + ')'; }
        if (Date.now() >= deadline) throw new Error('waitFor ' + String(what).slice(0, 200) + ': not in ' + ms + ' ms' + last);
        await sleep(40);
      }
    },

    /** PNG of the viewport. Makes the folder if needed; returns the absolute path. */
    async shot(to) {
      const full = path.resolve(to);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, Buffer.from(data, 'base64'));
      return full;
    },

    /** Viewport and overflow, plus what leaks: nodes, listeners, heap. */
    async metrics() {
      const [size, raw] = [await page.eval(metricsInPage), await send('Performance.getMetrics')];
      const by = Object.fromEntries(raw.metrics.map((m) => [m.name, m.value]));
      return { ...size, nodes: by.Nodes, listeners: by.JSEventListeners, heap: by.JSHeapUsedSize, layouts: by.LayoutCount, scriptSeconds: by.ScriptDuration, taskSeconds: by.TaskDuration };
    },

    /** Ends the browser this page started and deletes its profile. Safe to call twice. */
    close() {
      closing = closing || (async () => {
        await Promise.race([cdp.send('Browser.close').catch(() => {}), sleep(2000)]);
        await stop(run);
        cdp.close();
      })();
      return closing;
    },
  };
  return page;
}

module.exports = { open, browsers };

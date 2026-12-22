/* The whole game in a real browser, from file://, at a desk size and a phone
   size. It boots over an old game's saves, plays the first steps of the tutorial
   with real clicks, taps and keys, signs a contract, saves, reloads and resumes.
   Page state is read to know where to press and when to go on, never written.
   With no browser installed it says SKIPPED and exits 0. A skip is not a pass.
   CLI: node test/browser_boot.js              both sizes
        node test/browser_boot.js 375x812      one size, in this process */
'use strict';
const path = require('path'), { spawn } = require('child_process');
const { open } = require('./chrome.js');
const SIZES = ['1440x900', '375x812'], PAGE = path.join(__dirname, '..', 'index.html'); // this copy's page, wherever it is run from

const lines = [];
const assert = (ok, what, detail) => { lines.push({ ok: !!ok, what, detail: ok ? '' : detail || '' }); return !!ok; };
const sleep = ms => new Promise(go => setTimeout(go, ms));

/** What the old game left in a browser: every key it wrote (../old/js: game, ui, audio, boot), with a save of its shape. */
const OLD_RUN = JSON.stringify({ version: 3, campaignId: 'c-old', tick: 4821, credits: 1290, homeId: 0, systems: [{ id: 0, name: 'Sol', stocks: { ORE: 12 } }], ships: [{ id: 1, name: 'SPARROW-01', at: 0 }], note: 'caf\u00e9 \u25c8' });
const OLD = {
  'starweft_v3_account': '{"version":3,"campaigns":["c-old"],"active":"c-old"}', 'starweft_v3_account:previous': '{"version":3,"campaigns":[]}',
  'starweft_v3_campaign_index': '["c-old"]', 'starweft_v3_campaign:c-old:auto': OLD_RUN, 'starweft_v3_campaign:c-old:manual': OLD_RUN, 'starweft_v3_legacy:c-old:manual': OLD_RUN,
  'starweft_v3_save_transaction': '{"version":1,"status":"ready"}', 'starweft_auto': OLD_RUN, 'starweft_manual': OLD_RUN, 'starweft_legacy': '{"runs":4,"best":9100}',
  'starweft_meta_auto': '{"tick":4821}', 'starweft_prefs': '{"scale":1.4,"music":false}', 'starweft_daily': '{"2026-07-01":5120}', 'starweft_dev': '1', 'starweft_music': '1', 'starweft_muted': '1',
  'starweft_panel_sections:v2': '{"fleet:log":true}', 'sw_boot_seen': '1',
};

/** In the page: the middle of the first match a person could press, or why there is none. */
function findInPage(selector) {
  const all = [...document.querySelectorAll(selector)]; let why = all.length ? 'none of ' + all.length + ' is visible' : 'not on the page';
  for (const el of all) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r = el.getBoundingClientRect(), x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2, top = document.elementFromPoint(x, y);
    if (top && (top === el || el.contains(top))) { if (el.getAttribute('aria-disabled') === 'true') { why = 'refused: ' + el.dataset.why; continue; } return { x, y }; }
    why = 'covered by ' + (top ? top.outerHTML.slice(0, 80) : 'nothing');
  }
  return { why };
}
/** In the page: what sticks out sideways. The page itself clips, so its scroll width alone would miss most of it: measure
    every box after its scrolling parents have cut it, and every panel that would scroll sideways (tab strips are meant to). */
function wideInPage() {
  const out = [], name = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '');
  for (const el of document.body.querySelectorAll('*')) {
    const r = el.getBoundingClientRect(), css = getComputedStyle(el); if (!r.width || !r.height || css.visibility === 'hidden' || css.opacity === '0') continue;
    if (/auto|scroll/.test(css.overflowX) && el.scrollWidth > el.clientWidth + 1 && !el.matches('.tabs')) out.push(name(el) + ' scrolls sideways, ' + el.scrollWidth + ' in ' + el.clientWidth);
    let left = r.left, right = r.right;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') { const q = p.getBoundingClientRect(); left = Math.max(left, q.left); right = Math.min(right, q.right); }
    if (right > left && (right > innerWidth + 1 || left < -1)) out.push(name(el) + ' spans ' + Math.round(left) + ' to ' + Math.round(right));
  }
  return out.slice(0, 3);
}
/** In the page: a few facts about the run. */
function lookInPage() {
  const s = Main.state; if (!s) return { run: false };
  const j = s.jobs.find(o => o.state === 'active');
  return { run: true, step: (Story.step(s) || {}).id, act: s.story.act, t: s.t, credits: s.credits, cargo: JSON.stringify(s.ships[0].cargo), at: s.ships[0].at, job: j ? j.id + ' ' + j.title + ' ' + j.due : '', seed: s.launch.seed, hash: Game.hash(s) };
}

async function visit(size) {
  const [width, height] = size.split('x').map(Number), phone = width < 760;
  const page = await open({ width, height, mobile: phone });
  const look = () => page.eval(lookInPage);
  /** Press what a person would press, waiting for it to arrive first. */
  const press = async selector => {
    let at; const end = Date.now() + 6000;
    do { at = await page.eval(findInPage, selector); if (!at.why) break; await sleep(100); } while (Date.now() < end);
    if (at.why) throw new Error('cannot press ' + selector + ': ' + at.why);
    if (phone) await page.tap(at.x, at.y); else await page.clickAt(at.x, at.y);
    await sleep(250);
  };
  const until = async (step, ms = 20000) => { const end = Date.now() + ms; let s; do { s = await look(); if (s.step === step) return s; await sleep(100); } while (Date.now() < end); throw new Error('the tutorial is at "' + s.step + '" (tick ' + s.t + '), never reached "' + step + '"'); };
  /** At every stop: nothing sticks out sideways, and nothing on screen reads like a bug. */
  const wide = [], odd = [], stops = [];
  const stop = async name => {
    await sleep(300); stops.push(name);
    const m = await page.metrics(); if (m.overflowX || m.scrollWidth > width) wide.push(name + ' is ' + m.scrollWidth + ' wide');
    const over = await page.eval(wideInPage); if (over.length) wide.push(name + ': ' + over.join(', '));
    const bad = (await page.eval(() => document.body.innerText)).match(/.{0,30}(undefined|NaN|\[object|\{[A-Z]+\}|\bnull\b).{0,30}/); if (bad) odd.push(name + ': ' + bad[0]);
  };
  const keep = () => page.eval(() => Object.fromEntries(Object.keys(localStorage).filter(k => /^(starweft_|sw_)/.test(k)).map(k => [k, localStorage.getItem(k)])));
  const changed = now => [...new Set(Object.keys(OLD).concat(Object.keys(now)))].filter(k => now[k] !== OLD[k]); // lost, altered or added
  let where = 'the first load';
  try {
    await page.goto(PAGE);
    await page.eval(old => { localStorage.clear(); for (const k in old) localStorage.setItem(k, old[k]); }, OLD);

    where = 'the title';
    await page.goto(PAGE); await page.waitFor('[data-do="quick"]'); await stop(where);
    assert(!(await page.exists('[data-do="continue"]')), 'the title opens over an old game\'s saves and offers none of them as a run');
    assert(/older STARWEFT/i.test(await page.eval(() => document.body.innerText)), 'it says that an older save is still there');

    where = 'the start of a campaign';
    await press('[data-do="quick"]'); let s = await until('wake'); await stop(where);
    assert(s.run && s.act === 0 && s.t === 0, 'one press starts a campaign, at the tutorial', JSON.stringify(s));

    where = 'home';
    const find = () => page.eval(() => { const p = Chart.screen({ kind: 'sys', id: Main.state.home }); return { x: p.x, y: p.y }; });
    let star = await find(); for (let i = 0; i < 30; i++) { await sleep(200); const was = star; star = await find(); if (Math.hypot(star.x - was.x, star.y - was.y) < 0.5) break; } // let the camera settle
    if (phone) await page.tap(star.x, star.y); else await page.clickAt(star.x, star.y);
    await until('belt'); await stop(where);
    assert(true, 'pressing the home star on the map opens it');

    where = 'the mine';
    await press('[data-do^="beacon:"]'); await page.key('Enter'); await until('buy'); await stop(where);
    const before = await look();
    assert(before.t > 0, 'Enter sends the ship, and the clock carries it to the mine', 'tick ' + before.t);
    await press('[data-do="qty:0"]'); await press('[data-do*="act:buy"][data-do*="ORE"]'); s = await until('home');
    assert(s.credits < before.credits && /ORE/.test(s.cargo), 'buying ore fills the hold and costs money', JSON.stringify(s));

    where = 'the capital';
    await press('[data-do^="beacon:"]'); await press('#inspect [data-do^="go:"]'); const full = await until('sell'); await stop(where);
    await press('[data-do*="act:sell"][data-do*="ORE"]'); s = await until('job');
    assert(s.credits > full.credits && !/ORE/.test(s.cargo), 'selling it empties the hold and pays', JSON.stringify(s));

    where = 'the contracts board';
    await press('#dock [data-do="sheet:jobs"]'); await stop(where);
    await press('[data-do^="act:acceptJob"]'); s = await until('deliver'); await stop('a signed contract');
    assert(s.job, 'the first contract is signed');
    where = 'the other panels';
    const panels = await page.eval(() => [...document.querySelectorAll('#dock [data-do^="sheet:"]')].map(b => b.dataset.do).filter(d => d !== 'sheet:jobs'));
    for (const d of panels) { await press('#dock [data-do="' + d + '"]'); await stop('the ' + d.slice(6) + ' panel'); }
    await page.key('Escape'); await sleep(300); await stop('the map again');
    assert(panels.length > 1 && await page.eval(() => !Main.ui.sheet), 'every panel on the dock opens, and Escape closes the last', panels.join());

    where = 'saving from the menu';
    await press('[data-do="menu"]'); await stop('the menu'); const saved = await look();
    await press('[data-do="title"]'); await page.waitFor('[data-do="continue"]');
    const box = await page.eval(() => localStorage.getItem('starweft.v4.run'));
    assert(box && JSON.parse(box).t === saved.t, 'the menu saves the run and returns to the title', box ? 'saved tick ' + JSON.parse(box).t + ', was ' + saved.t : 'nothing saved');

    where = 'the title after a reload';
    await page.goto(PAGE); await page.waitFor('[data-do="continue"]'); await stop(where);
    assert(!(await look()).run, 'a reload forgets the run in memory, and the title offers the saved one');
    await press('[data-do="front:settings"]'); await stop('the settings'); const was = await page.eval(() => localStorage.getItem('starweft.v4.prefs')); await press('[data-pref="contrast"]');
    const set = await page.eval(() => localStorage.getItem('starweft.v4.prefs')); assert(set && set !== was && JSON.parse(set).contrast === true, 'a setting is kept, under the new game\'s own key', 'was ' + was + ', now ' + set);
    await page.key('Escape'); await page.waitFor('[data-do="continue"]');
    await press('[data-do="continue"]'); const back = await look();
    // The clock may already be running, so compare what a few ticks cannot change.
    assert(back.run && back.seed === saved.seed && back.job === saved.job && back.credits === saved.credits && back.step === saved.step && back.t >= saved.t && back.t < saved.t + 20, 'the run resumes where it was, contract and all', 'saved ' + JSON.stringify(saved) + ' resumed ' + JSON.stringify(back));
    if (back.t === saved.t) assert(back.hash === saved.hash, 'at the same tick it is the same run, to the last number');
    await stop('the resumed run');

    where = 'playing on';
    await press('[data-do^="beacon:"]'); await press('#inspect [data-do^="go:"]'); const end = Date.now() + 8000; let on; do { await sleep(150); on = await look(); } while (on.t < back.t + 3 && Date.now() < end);
    assert(on.t >= back.t + 3 && on.at !== back.at, 'the resumed run takes orders and its clock moves', JSON.stringify(on)); await stop(where);

    // The next two set the run up by hand; the presses that follow are real.
    where = 'a second tab';
    await page.eval(() => localStorage.setItem('starweft.v4.tab', '"another tab"')); const theirs = await page.eval(() => { const raw = localStorage.getItem('starweft.v4.run'); Main.state.pending = []; Game.tick(Main.state); dispatchEvent(new Event('pagehide')); return raw === localStorage.getItem('starweft.v4.run'); });
    assert(theirs && /another tab/.test(await page.eval(() => document.getElementById('toasts').textContent)), 'a tab that lost the run stops, says so, and saves nothing over it');
    where = 'after a victory';
    await page.goto(PAGE); await press('[data-do="continue"]'); await page.eval(() => { const q = Main.state; q.story.act = 5; q.xp.trade = 1e5; q.pending = [{ kind: 'ending' }]; Main.run('noop'); });
    await press('.three .choice:not([aria-disabled="true"])'); await page.waitFor('[data-do="act:carryOn"]'); await stop('the last page');
    await page.goto(PAGE); await press('[data-do="continue"]'); await press('[data-do="act:carryOn"]');
    assert(await page.eval(() => !Main.state.over && JSON.parse(localStorage.getItem('starweft.v4.chronicle')).runs.length === 1), 'a won run survives a reload on its last page, can be carried on, and is one entry in the Chronicle');
    where = 'a run file';
    await page.eval(() => { Main.state.pending = []; Main.run('front:menu'); HTMLAnchorElement.prototype.click = function () { window.file = this.href; }; });
    await press('[data-do="keep"]'); await page.eval(async () => { window.text = await (await fetch(window.file)).text(); window.was = Game.hash(Main.state); }); await press('[data-do="title"]');
    const give = text => page.eval(async t => { const el = document.getElementById('file'), d = new DataTransfer(); d.items.add(new File([t === null ? window.text : t], 'run.json')); el.files = d.files; el.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 300)); return !!Main.state; }, text);
    const junk = await give('{"v":4'); const early = await give(null); await press('[data-do="file!"]');
    assert(!junk && !early && await page.eval(() => Game.hash(Main.state) === window.was), 'a run saved to a file opens again, after asking, and a damaged file does not');
    where = 'large text and captions';
    await page.eval(() => { localStorage.setItem('starweft.v4.prefs', JSON.stringify({ scale: 2, captions: true, motion: false })); }); await page.goto(PAGE); await stop('title at 200%'); await press('[data-do="continue"]'); await page.eval(() => { Main.state.pending = []; Main.run('body:' + Main.state.ports.find(i => i >> 4 === Main.state.home)); }); await stop('a port at 200%');
    await page.eval(() => Main.run('act:honk:' + Main.state.ships[0].id)); const heard = await page.eval(() => { const el = document.getElementById('caption'); return el.hidden ? '' : el.textContent; }); await press('#dock [data-do="sheet:jobs"]'); await stop('contracts at 200%');
    assert(heard, 'with captions on, a sound is written out'); assert(await page.eval(() => parseFloat(getComputedStyle(document.documentElement).fontSize)) >= (phone ? 20 : 30), 'text at 200% is twice the size, or as large as a phone can hold');
  } catch (e) { assert(false, 'got as far as ' + where, e.message); }
  const now = await keep().catch(e => ({ e: e.message })), hurt = changed(now);
  assert(!hurt.length, 'all ' + Object.keys(OLD).length + ' of the old game\'s keys are byte for byte what they were, and none was added', hurt.join(', '));
  assert(!wide.length, 'nothing overflows sideways at any of ' + stops.length + ' stops', wide.join('; '));
  assert(!odd.length, 'no undefined, NaN or unfilled {TOKEN} on screen', odd.join('; '));
  assert(!page.errors.length && !page.dialogs.length, 'no console errors, exceptions or dialogs', page.errors.concat(page.dialogs).slice(0, 5).join(' | '));
  await page.close();
}

const child = size => new Promise(done => {
  const p = spawn(process.execPath, [__filename, size, '--json'], { stdio: ['ignore', 'pipe', 'pipe'] }); let text = '', err = '';
  p.stdout.on('data', d => { text += d; }); p.stderr.on('data', d => { err += d; });
  p.on('close', code => { try { done(JSON.parse(text)); } catch { done({ lines: [{ ok: false, what: 'the suite ran to its end', detail: 'exit ' + code + ': ' + (err || text).trim().slice(0, 600) }] }); } });
});
async function one(size) {
  try { await visit(size); return { lines }; } catch (e) { if (e.code === 'NO_BROWSER') return { skipped: e.message }; return { lines: lines.concat({ ok: false, what: 'the browser stayed up', detail: e.stack.slice(0, 600) }) }; }
}
function show(size, r) { console.log('\n' + size); for (const l of r.lines) console.log((l.ok ? '  ok    ' : '  FAIL  ') + l.what + (l.ok ? '' : '\n          ' + l.detail)); }
async function main() {
  const t0 = Date.now(), got = await Promise.all(SIZES.map(child)), none = got.find(r => r.skipped);
  if (none) { console.log('BROWSER BOOT SKIPPED: nothing was tested. ' + none.skipped); return; }
  got.forEach((r, i) => show(SIZES[i], r));
  const all = got.flatMap(r => r.lines), bad = all.filter(l => !l.ok).length;
  console.log('\n' + (bad ? 'BROWSER BOOT FAILED: ' + bad + ' of ' + all.length + ' checks failed' : 'BROWSER BOOT PASSED: ' + all.length + ' checks') + ' in ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s');
  process.exitCode = bad ? 1 : 0;
}
if (!process.argv[2]) main();
else one(process.argv[2]).then(r => {
  if (process.argv[3] === '--json') process.stdout.write(JSON.stringify(r));
  else if (r.skipped) console.log('SKIPPED: ' + r.skipped);
  else { show(process.argv[2], r); process.exitCode = r.lines.some(l => !l.ok) ? 1 : 0; }
});

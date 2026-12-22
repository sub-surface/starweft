/* STARWEFT dom.js - the thin layer between text and page. Panels are plain
   strings; `morph` turns the page into them while keeping focus, scroll and
   half-typed words where they were. */
// @ts-check

const Dom = (() => {
  /** @param {unknown} v @returns {string} */
  function esc(v) {
    return String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c);
  }
  /** @param {string} id @returns {HTMLElement} */
  function get(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error('Missing #' + id);
    return el;
  }

  /** @type {WeakMap<Element, string>} */ const last = new WeakMap();
  /** Make an element's contents match some HTML, touching only what changed.
   *  @param {Element} el @param {string} html @returns {boolean} whether anything did */
  function morph(el, html) {
    if (last.get(el) === html) return false;
    last.set(el, html);
    const t = document.createElement('template');
    t.innerHTML = html;
    const f = document.activeElement;
    sync(el, t.content);
    if (f instanceof HTMLElement && f !== document.activeElement && f.isConnected && el.contains(f))
      f.focus({ preventScroll: true }); // it was moved, not removed
    return true;
  }
  /** @param {Node} n @returns {string} */
  function key(n) {
    return n instanceof HTMLElement ? n.dataset.key || '' : '';
  }
  /** @param {Node} a @param {Node} b @returns {void} */
  function sync(a, b) {
    /** @type {Map<string, Node>} */ const keyed = new Map();
    const wanted = new Set([...b.childNodes].map(key));
    for (const n of [...a.childNodes])
      if (key(n)) {
        if (wanted.has(key(n))) keyed.set(key(n), n);
        else a.removeChild(n);
      }
    let cur = a.firstChild;
    for (const n of [...b.childNodes]) {
      const k = key(n),
        hit = k ? keyed.get(k) : cur && !key(cur) && cur.nodeName === n.nodeName ? cur : null;
      if (hit) {
        if (k)
          while (cur && cur !== hit && !key(cur)) {
            const next = cur.nextSibling;
            a.removeChild(cur);
            cur = next;
          } // left over from before it
        if (hit === cur) cur = cur.nextSibling;
        else a.insertBefore(hit, cur);
        patch(hit, n);
      } else a.insertBefore(n, cur);
    }
    while (cur) {
      const next = cur.nextSibling;
      a.removeChild(cur);
      cur = next;
    }
  }
  /** @param {Node} a @param {Node} b @returns {void} */
  function patch(a, b) {
    if (!(a instanceof Element) || !(b instanceof Element)) {
      if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
      return;
    }
    const own = a instanceof HTMLDetailsElement ? ['open'] : a instanceof HTMLCanvasElement ? ['width', 'height'] : []; // set by the page, not by the panel
    for (const at of [...a.attributes]) if (!b.hasAttribute(at.name) && !own.includes(at.name)) a.removeAttribute(at.name);
    for (const at of b.attributes) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    if (a instanceof HTMLInputElement && b instanceof HTMLInputElement && a !== document.activeElement) {
      a.value = b.value;
      a.checked = b.checked;
    }
    if (a instanceof HTMLSelectElement && a === document.activeElement) return; // an open menu keeps its options
    sync(a, b);
    if (a instanceof HTMLSelectElement && b instanceof HTMLSelectElement) a.value = b.value;
  }

  // ---- small pictures inside panels: <canvas data-art="kind:arg:arg" data-live> ----
  /** @typedef {(ctx: CanvasRenderingContext2D, args: string[], w: number, h: number, now: number, canvas: HTMLCanvasElement) => void} Painter */
  /** @type {Record<string, Painter>} */ const painters = {};
  /** @type {WeakMap<HTMLCanvasElement, { spec: string, n: number, at: number }>} */ const seen = new WeakMap();
  /** Draw new pictures, and keep the living ones moving. @param {ParentNode} root @param {number} now @param {boolean} motion @returns {void} */
  function paint(root, now, motion) {
    for (const c of /** @type {NodeListOf<HTMLCanvasElement>} */ (root.querySelectorAll('canvas[data-art]'))) {
      const spec = c.dataset.art || '';
      let st = seen.get(c);
      if (!st || st.spec !== spec) seen.set(c, (st = { spec, n: 0, at: -1e9 }));
      const live = 'live' in c.dataset && motion;
      if (st.n >= 10 && !live) continue; // textures finish loading over a few passes
      if (now - st.at < (st.n < 10 ? 70 : 100)) continue;
      const w = c.clientWidth,
        h = c.clientHeight,
        dpr = Math.min(2, devicePixelRatio || 1);
      if (!w || !h) continue;
      st.n++;
      st.at = now;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      }
      const ctx = c.getContext('2d'),
        [kind, ...args] = spec.split(':');
      if (!ctx || !painters[kind]) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      painters[kind](ctx, args, w, h, now, c);
    }
  }

  // ---- passing remarks ----
  /** @type {Array<[string, Tone | '', string]>} */ let waiting = [];
  /** Say something in passing. While a dialog is open only refusals and direct answers (`now`) are
   *  shown; the rest wait, so nothing ever covers a choice.
   *  @param {string} text @param {Tone | ''} [tone] @param {string} [act] @param {boolean} [now] @returns {void} */
  function toast(text, tone = '', act = '', now = tone === 'bad') {
    const box = get('toasts');
    if (!now && !get('scene').hidden) {
      waiting = waiting.filter(o => o[0] !== text).slice(-2);
      waiting.push([text, tone, act]);
      return;
    }
    for (const o of box.children) if (o.textContent === text) return;
    const el = document.createElement(act ? 'button' : 'div');
    el.className = 'toast ' + tone;
    el.textContent = text;
    if (act) el.dataset.do = act;
    box.append(el);
    while (box.children.length > 3) box.firstElementChild?.remove();
    setTimeout(() => el.classList.add('gone'), 3600 + text.length * 34);
    setTimeout(() => el.remove(), 4100 + text.length * 34);
  }

  /** The dialog closed: say what was held back. @returns {void} */
  function release() {
    const list = waiting;
    waiting = [];
    for (const o of list) toast(...o);
  }
  /** Sweep the page clear for a dialog, all but the warnings, or for a new run. @param {boolean} [forget] @returns {void} */
  function hush(forget = false) {
    for (const el of [...get('toasts').children]) if (forget || !el.classList.contains('bad')) el.remove();
    if (forget) waiting = [];
  }

  // ---- captions ----
  let fading = 0;
  /** What was just heard, in words. It shows over dialogs too, because fights are heard there.
   *  @param {string} text @returns {void} */
  function caption(text) {
    const el = get('caption');
    clearTimeout(fading);
    el.textContent = text;
    el.hidden = !text;
    if (text) fading = setTimeout(() => (el.hidden = true), 2600);
  }

  return { esc, get, morph, painters, paint, toast, release, hush, caption };
})();

/* STARWEFT news.js - the relay: what the galaxy says about itself. */
// @ts-check

const News = (() => {
  /** @param {State} s @param {NewsItem['kind']} kind @param {Tone} tone @param {string} text @param {number} [sys] @returns {void} */
  function add(s, kind, tone, text, sys = -1) {
    s.news.push({ t: s.t, kind, tone, text, sys });
    if (s.news.length > 90) s.news.shift();
    if (kind !== 'you') Game.signal({ cue: tone === 'bad' && kind === 'fray' ? 'fray' : undefined, at: sys });
  }
  /** A templated headline from the content tables.
   *  @param {State} s @param {string} key @param {Tone} tone @param {Record<string, string>} vars @param {number} sys @returns {void} */
  function say(s, key, tone, vars, sys) {
    const pool = Stories.NEWS[key];
    if (!pool) return;
    const i = U.int(s, 0, pool.length - 1);
    let text = U.fill(pool[i], vars);
    for (let n = 1; n < pool.length && s.news.some(o => o.text === text); n++) text = U.fill(pool[(i + n) % pool.length], vars); // nothing twice while it is still on the page
    add(
      s,
      key === 'silent' || key === 'recovered' ? 'fray' : key === 'raid' || key === 'patrolWin' ? 'world' : 'people',
      tone,
      text,
      sys,
    );
  }
  return { add, say };
})();

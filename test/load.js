/* Load the headless simulation the way a browser would: classic scripts, one
   shared scope, in index.html's own order. Nothing here touches the DOM. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
/** Script order, read from index.html so there is one manifest. */
function manifest() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  return [...html.matchAll(/<script src="(js\/[\w.]+)"><\/script>/g)].map(m => m[1]);
}
const SIM = ['util', 'data', 'atlas', 'stories', 'gen', 'news', 'paths', 'eco', 'fleet', 'npc', 'battle', 'jobs', 'world', 'fray', 'story', 'game'].map(n => 'js/' + n + '.js');
const NAMES = ['U', 'D', 'Atlas', 'Stories', 'Gen', 'News', 'Paths', 'Eco', 'Fleet', 'Npc', 'Battle', 'Jobs', 'World', 'Fray', 'Story', 'Game'];
function load() {
  const ctx = vm.createContext({ console });
  for (const f of SIM) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return vm.runInContext('({' + NAMES.join(',') + '})', ctx);
}
module.exports = { ROOT, SIM, manifest, load };

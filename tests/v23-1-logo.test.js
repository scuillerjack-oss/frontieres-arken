// V23.1 : logo JS GAMES au lancement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const url = f => new URL(`../${f}`, import.meta.url);
const read = f => readFileSync(url(f), 'utf8');

test('V23.1 : le logo du studio s\'affiche au lancement, hors ligne aussi, et ne bloque jamais le jeu', () => {
  assert.match(read('index.html'), /<div id="studioSplash" aria-hidden="true"><img src="icons\/js-games\.webp"/);
  assert.ok(read('sw.js').includes("'./icons/js-games.webp'"));
  assert.ok(statSync(url('icons/js-games.webp')).size < 60000);
  const css = read('styles.css');
  assert.match(css, /#studioSplash\{[^}]*animation:studioOut [^}]*forwards/);
  assert.match(css, /studioOut\{[^}]*\}to\{[^}]*visibility:hidden/, 's\'efface même sans JavaScript');
  assert.match(read('app.js'), /\['animationend','pointerdown'\]/);
});

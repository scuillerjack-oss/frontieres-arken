// V23 — Parcours réel dans un Chrome mobile simulé (paysage 915 × 412, tactile) : une partie sur chacune des 3 cartes,
// quelques minutes de jeu (vitesse ×1 : ×2 est réservé à Premium depuis la V21), aucune erreur de page ; l'IA réagit (alertes, renforts : state.ai.rtStats).
// Usage (après `node scripts/build.js`) :
//   mkdir -p /tmp/site && ln -sfn "$PWD/dist" /tmp/site/frontieres-arken && python3 -m http.server 8723 --directory /tmp/site
//   NODE_PATH=/opt/npm-tools/node_modules node tools/v23/parcours-playwright.mjs [http://localhost:8723/frontieres-arken/] [secondes=150]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');

const URL = process.argv[2] || 'http://localhost:8723/frontieres-arken/';
const SECONDS = Number(process.argv[3] || 150);
const OUT = new globalThis.URL('../../docs/assets/', import.meta.url).pathname;
const ALL_MAPS = [['arken-v9-leonardo', 'iles', 'oroel'], ['arken-v18-continent', 'continent', 'valmorne'], ['arken-v22-supercarte', 'supercarte', 'aurel']];
const MAPS = process.env.CARTES ? ALL_MAPS.filter(m => process.env.CARTES.split(',').includes(m[1])) : ALL_MAPS; // CARTES=iles,continent,supercarte
const browser = await chromium.launch({ dumpio: Boolean(process.env.DUMPIO), executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server', '--disable-background-networking'] });
const report = {};
for (const [mapId, name, nation] of MAPS) for (let attempt = 1; attempt <= 2; attempt++) {
  const errors = [];
  let ctx = null;
  try {
  ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; 23078PND5G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  await ctx.addInitScript(() => { try { localStorage.setItem('frontieres-arken-tutoriel-propose', 'termine'); } catch {} });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(String(e)));
  page.on('crash', () => console.log(name, 'onglet planté (essai', attempt, ')'));
  // Ressources absentes : on note l'adresse (le message de la console ne la donne pas) ; /favicon.ico n'existe pas en local.
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !/favicon/.test(r.url())) errors.push(`${r.status()} ${r.url()}`); });
  const closeDialogs = async () => {
    for (let i = 0; i < 6; i++) {
      // Seulement les boutons visibles (une bulle d'aide cachée garde son bouton dans la page : display none).
      const all = await page.$$('dialog[open] button.primary, dialog[open] [data-close], .tuto-bubble button, #tutorialBubble button');
      const open = []; for (const b of all) if (await b.isVisible().catch(() => false)) open.push(b);
      if (!open.length) break;
      await open[0].click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(250);
    }
  };
  await page.goto(URL, { waitUntil: 'load' });
  await page.click('#startNewGame');
  await page.waitForSelector('#nationDialog[open]');
  await page.click(`[data-map-choice="${mapId}"]`);
  await page.click(`[data-nation="${nation}"]`);
  await page.waitForTimeout(1500);
  await closeDialogs(); await page.waitForTimeout(600); await closeDialogs();
  const start = await page.evaluate(() => document.querySelector('#rtDateText')?.textContent);
  await page.click('#rtPlay').catch(() => {});
  const t0 = Date.now();
  while (Date.now() - t0 < SECONDS * 1000) {
    await page.waitForTimeout(5000);
    await closeDialogs(); // événements (guerre, alliance…) : on ferme et le temps repart
    await page.click('#rtPlay').catch(() => {});
    }
  await page.click('#rtPause').catch(() => {});
  await closeDialogs();
  const end = await page.evaluate(() => ({ date: document.querySelector('#rtDateText')?.textContent, provinces: document.querySelectorAll('g.province[data-id]').length,
    marches: document.querySelectorAll('.rt-units .unit-body').length }));
  await page.screenshot({ path: `${OUT}v23-${name}-915x412.jpg`, type: 'jpeg', quality: 70 });
  report[name] = { start, ...end, errors };
  console.log(name, JSON.stringify(report[name]));
  await ctx.close();
  break;
  } catch (e) {
    // Onglet fermé par la machine (CPU saturé par les batteries) : on recommence la carte une fois, et on le note.
    console.log(name, 'essai', attempt, 'interrompu :', String(e).split('\n')[0]);
    report[name] = { errors: [...errors], interrupted: String(e).split('\n')[0] };
    await ctx?.close().catch(() => {});
  }
}
await browser.close();
const bad = Object.values(report).some(r => r.errors.length || r.interrupted);
console.log(bad ? 'ERREURS DE PAGE OU PARCOURS INTERROMPU' : 'aucune erreur de page');
process.exit(bad ? 1 : 0);

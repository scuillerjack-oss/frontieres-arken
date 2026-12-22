// V22 — Parcours réel de la super-carte dans un Chrome mobile simulé (paysage 915 × 412, tactile), sur dist/ servi sous
// /frontieres-arken/. Captures dans docs/assets/v22-*.jpg. Usage (après `node scripts/build.js`) :
//   python3 -m http.server 8722 --directory <dossier contenant frontieres-arken → dist>   puis
//   NODE_PATH=/opt/npm-tools/node_modules node tools/v22/parcours-playwright.mjs [http://localhost:8722/frontieres-arken/]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');

const URL = process.argv[2] || 'http://localhost:8722/frontieres-arken/';
const OUT = new globalThis.URL('../../docs/assets/', import.meta.url).pathname;
const errors = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server', '--disable-background-networking'] });
const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 14; 23078PND5G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
await ctx.addInitScript(() => { try { localStorage.setItem('frontieres-arken-tutoriel-propose', 'termine'); } catch {} });
const page = await ctx.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror', e => errors.push(String(e)));
page.on('crash', () => console.log('PAGE PLANTÉE'));
page.on('close', () => console.log('page fermée'));
page.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
const shot = async name => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}v22-${name}-915x412.jpg`, type: 'jpeg', quality: 70 }); console.log('capture', name); };
const closeDialogs = async () => {
  for (let i = 0; i < 6; i++) {
    const open = await page.$$('dialog[open] button.primary, dialog[open] [data-close], .tuto-bubble button, #tutorialBubble button');
    if (!open.length) break;
    await open[0].click().catch(() => {});
    await page.waitForTimeout(250);
  }
};

await page.goto(URL, { waitUntil: 'load' }); console.log('chargé');
await page.click('#startNewGame');
await page.waitForSelector('#nationDialog[open]');
await page.click('[data-map-choice="arken-v22-supercarte"]');
const menu = await page.evaluate(() => ({ map: document.querySelector('#mapText').textContent, lengths: [...document.querySelectorAll('[data-length]')].map(b => b.textContent), lengthText: document.querySelector('#lengthText').textContent }));
console.log('menu', JSON.stringify(menu));
await shot('menu');
await page.click('[data-nation="aurel"]');
await page.waitForTimeout(1500);
await shot('introduction');
await closeDialogs();
await page.waitForTimeout(800);
await closeDialogs();
const info = await page.evaluate(() => ({ provinces: document.querySelectorAll('g.province[data-id]').length, names: [...document.querySelectorAll('.nation-name')].map(t => t.textContent),
  badges: document.querySelectorAll('.troop-badge.guardian').length, ports: document.querySelectorAll('.port-marker').length, image: document.querySelector('.map-image')?.getAttribute('href') }));
console.log('carte', JSON.stringify(info));
console.log('image', JSON.stringify(await page.evaluate(() => { const i = new Image(); i.src = document.querySelector('.map-image')?.getAttribute('href'); return new Promise(r => { i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r(null); }); })));
await shot('lancement');
// Dézoom complet (bouton −) puis zoom moyen
for (let i = 0; i < 8; i++) { await page.click('#zoomOut').catch(() => {}); await page.waitForTimeout(120); }
await shot('dezoom');
for (let i = 0; i < 3; i++) { await page.click('#zoomIn').catch(() => {}); await page.waitForTimeout(120); }
await shot('zoom-moyen');
// Fiche d'une province des Gardiens (Sanctuaire) et d'une île barbare : sélection par le code de l'interface (toucher réel ensuite)
const tapProvince = async id => page.evaluate(pid => {
  // un point de la province, visible à l'écran, hors pastille (elementFromPoint : ce que touche vraiment le doigt)
  const el = document.querySelector(`g.province[data-id="${pid}"] polygon.area`); if (!el) return null;
  const r = el.getBoundingClientRect();
  for (let fy = .5; fy < 1; fy += .07) for (let fx = .5; fx < 1; fx += .07) for (const [x, y] of [[r.x + r.width * fx, r.y + r.height * fy], [r.x + r.width * (1 - fx), r.y + r.height * fy]]) {
    if (x < 60 || y < 60 || x > 820 || y > 340) continue;
    const hit = document.elementFromPoint(x, y);
    if (hit && hit.closest(`g.province[data-id="${pid}"]`) && !hit.closest('.troop-hit')) return { x, y };
  }
  return null;
}, id);
await page.evaluate(() => window.__arkenFocus?.('s38'));
const sheets = {};
for (const id of ['s38', 's46', 's35']) {
  const box = await tapProvince(id);
  console.log('boîte', id, JSON.stringify(box));
  if (box) {
    await page.touchscreen.tap(box.x, box.y);
    await page.waitForTimeout(600);
    sheets[id] = await page.evaluate(() => ({ kicker: document.querySelector('#sheetKicker')?.textContent, title: document.querySelector('#sheetTitle')?.textContent, info: document.querySelector('#sheetInfo')?.textContent?.slice(0, 300), actions: [...document.querySelectorAll('#sheetActions button')].map(b => b.textContent) }));
    await shot(`fiche-${id}`);
    if (id === 's46' && await page.$('#provinceSheet [data-sheet-action="attack"]')) {
      // Débarquement depuis l'île de Solmara : fenêtre des forces, envoi, puis le temps avance (convoi en mer).
      await page.click('#provinceSheet [data-sheet-action="attack"]');
      await page.waitForTimeout(700);
      await shot('attaque-ile');
      const dlg = await page.evaluate(() => ({ title: document.querySelector('dialog[open] h2')?.textContent, body: document.querySelector('dialog[open]')?.textContent?.slice(0, 400) }));
      console.log('attaque', JSON.stringify(dlg), JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('dialog[open] button')].map(b => `${b.className}|${b.textContent}`))));
      await page.click('dialog[open] button.primary').catch(e => console.log('pas de bouton', String(e).slice(0, 80)));
      await page.waitForTimeout(600);
      console.log('après envoi', JSON.stringify(await page.evaluate(() => ({ toast: document.querySelector('#toast')?.textContent, dlg: [...document.querySelectorAll('dialog[open]')].map(d => d.id + ':' + d.textContent.slice(0, 160)), transports: window.__arkenState?.transports?.length }))));
      await shot('confirmer');
      await page.click('#actionDialog[open] button.primary').catch(e => console.log('pas de confirmation', String(e).slice(0, 80)));
      await page.waitForTimeout(400);
      await closeDialogs();
      await page.click('#rtPlay').catch(() => {});
      await page.waitForTimeout(9000);
      await page.click('#rtPause').catch(() => {});
      await page.click('#closeSheet').catch(() => {});
      const conv = await page.evaluate(() => ({ date: document.querySelector('#rtDateText')?.textContent, units: document.querySelectorAll('.rt-units .unit-body').length, tags: [...document.querySelectorAll('.unit-tag')].map(t => t.textContent) }));
      console.log('convoi', JSON.stringify(conv));
      await shot('convoi');
      await closeDialogs();
    }
    await page.evaluate(() => document.querySelector('#provinceSheet [data-close], #provinceSheet .close, #closeSheet')?.click()).catch(() => {});
    await page.waitForTimeout(300);
  }
}
console.log('fiches', JSON.stringify(sheets, null, 1));
// Classement 🏆 : progression vers la conquête totale (V22.0.1)
await page.click('#rankBtn').catch(() => {});
await page.waitForTimeout(500);
console.log('classement', JSON.stringify(await page.evaluate(() => document.querySelector('.rank-progress')?.textContent)));
await shot('classement');
await page.evaluate(() => document.querySelector('#rankDialog[open] [data-close]')?.click());
await page.waitForTimeout(300);
// Aide
await page.click('#helpBtn').catch(() => {});
await page.waitForTimeout(500);
const help = await page.evaluate(() => [...document.querySelectorAll('#helpBody h3, #helpBody b, #helpBody summary')].map(x => x.textContent).slice(0, 40));
console.log('aide', JSON.stringify(help));
await shot('aide');
console.log('erreurs', JSON.stringify(errors));
await browser.close();

// V18.5 — Vivres et fermes (bêta de Jack du 12/12/2026 : « 1 ou 2 fermes suffisent pour 1 000 soldats ») : les troupes
// mangent plus, la province produit plus mais la ferme devient indispensable pour grossir l'armée ; grenier de 60 jours ;
// l'IA mène 2 fermes de front ; anciennes sauvegardes sans famine au chargement ; classement inchangé (or des troupes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { troopGold } from '../src/domain/realtime/ranking.js';
import { aiFarmOrders } from '../src/domain/realtime/food.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { createTutorialState, TUTO_NATION } from '../src/presentation/tutorial.js';
import { mapById, ISLANDS_MAP_ID } from '../src/map/maps.js';
import { root } from './helpers/sources.js';

const F = RULES.realtime.food, ME = 'valmorne';
const read = f => readFileSync(join(root, f), 'utf8');

test('V18.5 : réglages — province 22, ferme +12, 1 vivre pour 7 or de troupes (V19.5 ; 6 avant), grenier 60 jours, réserve 1 500, IA 2 fermes de front', () => {
  assert.deepEqual([F.provinceDaily, F.farmDaily, F.goldPerRation, F.granaryDays, F.startReserve, F.aiFarmParallel], [22, 12, 7, 60, 1500, 2]);
  assert.deepEqual(F.farmCosts, [20, 25, 30, 35, 40]); assert.equal(F.farmMax, 5); assert.equal(F.farmDays, 60);
});

test('V18.5 : 1 000 fantassins demandent des fermes — sans ferme une nation de 4 provinces en nourrit ~500, 1 000 en exigent ~7 niveaux', () => {
  const ration = E.rationOf('infantry');                          // centièmes / jour
  const base = 4 * F.provinceDaily * F.hundredths;               // 4 provinces, sans ferme
  // V19.5 (1 vivre pour 7 or au lieu de 6, pour que cavaliers, artillerie et blindés plus chers ne mettent pas tout le monde en
  // famine) : ~630 fantassins sans ferme (V18.5 : ~520) et 5 niveaux de ferme pour 1 000 (V18.5 : 7). Les fermes restent indispensables.
  assert.ok(Math.floor(base / ration) < 650, `${Math.floor(base / ration)} fantassins nourris sans ferme`);
  const levels = Math.ceil((1000 * ration - base) / (F.farmDaily * F.hundredths));
  assert.ok(levels >= 5 && levels <= 9, `${levels} niveaux de ferme pour 1 000 fantassins (V18.4 : ${Math.ceil((1000 * 5 - 3200) / 1000)})`);
});

test('V18.5 : ancienne sauvegarde à grosse réserve — ramenée au grenier de 60 jours, jamais de famine au chargement', () => {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed: 'v185-save' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'human';
  E.foodOf(s, ME).reserve = 1654000;                              // 16 540 vivres (capture de Jack, V18.4)
  const back = decodeRealtimeSave(encodeSave(s)).state;
  E.advanceDays(back, map, 1);
  const f = E.foodStatus(back, ME);
  assert.equal(f.famine, false);
  assert.ok(f.reserve <= f.granary && f.reserve > 0, `réserve ${f.reserve} / grenier ${f.granary}`);
  assert.ok(f.reserve / Math.max(1, f.consumption - f.production) > 30, 'au moins un mois de marge pour bâtir des fermes');
  assert.equal(back.events.filter(e => e.type === 'famine-start').length, 0);
});

test('V18.5 : ancienne sauvegarde à grosse armée et peu de vivres — l’alerte vivres repart dès le premier jour (alertDay remis à zéro)', () => {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed: 'v185-alerte' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'human';
  s.provinces[s.nations[ME].capitalId].units.infantry += 600;    // grosse armée d'une partie V18.4
  const f0 = E.foodOf(s, ME);
  f0.reserve = 30000; f0.alertDay = s.day - 2;                    // alerte V18.4 vue il y a 2 jours : la suivante attendait 30 jours
  const st = E.foodStatus(s, ME);
  assert.ok(st.daysLeft < F.alertDays && st.daysLeft > 1, `${st.daysLeft} jours de réserve`);
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.equal(back.nations[ME].food.alertDay, null, 'mémoire d’alerte effacée au chargement');
  const before = back.events.length;
  E.advanceDays(back, map, 1);
  const alerts = back.events.slice(before).filter(e => e.type === 'food-alert' && e.nationId === ME);
  assert.equal(alerts.length, 1, 'alerte vivres pour le joueur dès le premier jour après le chargement');
  assert.ok(alerts[0].daysLeft < F.alertDays);
});

test('V18.5 : l’IA lance jusqu’à 2 niveaux de ferme en même temps, jamais 3', () => {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed: 'v185-ia' }), id = 'roc-epine';
  s.nations[id].treasury = 500;
  s.provinces[s.nations[id].capitalId].units.infantry += 400;     // grosse armée : il manque beaucoup de vivres
  assert.ok(aiFarmOrders(s, id)?.ok); assert.ok(aiFarmOrders(s, id)?.ok);
  assert.equal(aiFarmOrders(s, id), null);
  assert.equal(s.orders.filter(o => o.kind === 'construction' && o.type === 'farm' && o.nationId === id).length, 2);
});

test('V18.5 : classement — l’or des troupes est compté sur leur coût de recrutement, plus sur la ration', () => {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed: 'v185-rang' });
  let v = 0;
  for (const p of Object.values(s.provinces)) if (p.ownerId === ME) for (const k of ['infantry', 'cavalry', 'armor', 'artillery', 'warship']) {
    const n = k === 'warship' ? p.warships || 0 : p.units[k] || 0; v += n * RULES.units[k].cost / RULES.units[k].amount;
  }
  assert.equal(troopGold(s, ME), Math.floor(v));
});

test('V18.5 : tutoriel — l’entraînement reste sans famine (fermes niveau 3), l’étape « ferme » dit pourquoi en bâtir', () => {
  const s = createTutorialState({ map: mapById(ISLANDS_MAP_ID) }), f = E.foodStatus(s, TUTO_NATION);
  assert.ok(f.production >= f.consumption, `production ${f.production} / consommation ${f.consumption}`);
  assert.match(read('src/presentation/tutorial.js'), /Plus de fermes, plus de soldats nourris/); // V20 : le ✓ de l'étape « ferme »
});

test('V18.5 : partie IA de 3 ans — fermes nombreuses, famine rare', () => {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed: 'v185-3ans' });
  for (const id of Object.keys(s.nations)) s.controllers[id] = 'ai';
  E.advanceDays(s, map, 1095);
  // Une nation qui perd des troupes en guerre a moins besoin de fermes : on mesure la moyenne des nations en vie.
  const alive = Object.keys(s.nations).filter(id => !s.nations[id].eliminated);
  const farms = alive.map(id => Object.values(s.provinces).filter(p => p.ownerId === id).reduce((n, p) => n + (p.buildings.farm || 0), 0));
  assert.ok(farms.reduce((a, b) => a + b, 0) / alive.length >= 3, `niveaux de ferme en 3 ans : ${farms.join(', ')}`);
  const famineDays = Object.keys(s.nations).reduce((n, id) => n + (s.nations[id].food?.famineDays || 0), 0);
  assert.ok(famineDays < 30, `${famineDays} jours de famine en cours`);
});

test('V18.5 : version 18.5.0, cahier, outil de mesure', () => {
  assert.equal(JSON.parse(read('package.json')).version, '21.0.1');
  assert.match(read('docs/V18.5-cahier-des-charges.md'), /## Réalisé/);
  assert.match(read('tools/v18/nourriture-v18.mjs'), /partFermes/);
});

test('V18.5 : écran de fin — seul #endBody défile, au-dessus des boutons qui ne recouvrent rien (capture de Jack, 915 × 412)', () => {
  const v5 = read('v5.css'), pay = read('paysage.css'), flow = read('src/presentation/ui/turn-flow.js');
  assert.match(v5, /#endDialog>section\{display:flex;flex-direction:column;overflow:hidden\}/);
  assert.match(v5, /#endDialog>section>#endBody\{flex:1 1 auto;min-height:0;overflow-y:auto/);
  assert.match(v5, /#endDialog>section>\.confirm-actions\{position:static;background:none/, 'plus de barre collante posée sur le contenu');
  assert.match(pay, /#endDialog>section\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\);grid-template-rows:auto auto minmax\(0,1fr\) auto/);
  assert.match(pay, /#endDialog>section>\.confirm-actions\{display:contents\}/, 'couché : les trois boutons sur une ligne');
  // Les <section> du contenu (classement final, titres…) ne doivent pas hériter de la mise en page de la fenêtre.
  assert.doesNotMatch(v5 + pay, /#endDialog section\{display/);
  assert.match(flow, /\$\('#endBody'\)\.scrollTop=0/, 'l’écran rouvert repart du haut');
});

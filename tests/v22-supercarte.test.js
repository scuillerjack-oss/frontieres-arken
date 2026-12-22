// V22 — La super-carte (docs/V22-super-carte-cahier-des-charges.md) : 3e carte du menu, Mer intérieure, 7 provinces par
// nation, une île par nation, îles barbares, île mystérieuse des Gardiens (3 provinces), chrono de 30 ans.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { validateMapDefinition } from '../src/map/validate-map.js';
import { CONTINENT_MAP_ID, ISLANDS_MAP_ID, MAP_CHOICES, SUPERCARTE_MAP_ID, continentMapV191, mapById, mapOfState, newGameMap } from '../src/map/maps.js';
import { arkenV9Map } from '../src/map/arken-v9-map.js';
import { supercarteMap } from '../src/map/arken-v22-supercarte.js';
import { barbarianProvinces, hordeProvinces, troopCount } from '../src/domain/barbarians.js';
import { guardianBankShare, guardianProvinces, guardiansNewYear, isGuardianHeld } from '../src/domain/guardians.js';
import { barbarianDay, entryRoute } from '../src/domain/realtime/invasions.js';
import { joinBattle } from '../src/domain/realtime/battles.js';
import { scaledProvinces } from '../src/domain/map-scale.js';
import { seaDestinations, routeTurns } from '../src/domain/engine/sea-routes.js';
import { aiSeaWildAttacks, seaWildOptions, stageToSea } from '../src/domain/engine/ai-sea-lands.js';
import { incomeBreakdown } from '../src/domain/engine/income.js';
import { conquestVictor, provincesLeftToConquer } from '../src/domain/realtime/end.js';
import { daysOfYears, gameDaysOf } from '../src/domain/realtime/clock.js';
import { gameLengthOf } from '../src/domain/game-length.js';
import { coalitionThresholds } from '../src/domain/engine/coalition.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { conquestScope, endgameHelpText, fullYears, victoryRemainingText } from '../src/domain/victory-texts.js';
import { barbarianSheetView } from '../src/presentation/barbarians-view.js';
import { guideForMap } from '../src/presentation/guide-input.js';
import { nationLabels, troopBadge } from '../src/presentation/map-am3-view.js';
import { introParagraphs } from '../src/presentation/alliances-view.js';
import { realtimeLengthLabel, realtimeLengthText } from '../src/presentation/ranking-view.js';
import { TUTORIAL_TIPS } from '../src/presentation/tutorial.js';
import { measureTouch, touchFailures, TOUCH_THRESHOLDS, viewScaleOf } from '../src/presentation/map-touch.js';
import { journalEntry } from '../src/domain/engine/journal.js';
import { DOMAIN_MODULES_V22, MAP_MODULES_V22, root } from './helpers/sources.js';

const map = supercarteMap;
const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const def = id => map.provinces.find(p => p.id === id);
const read = f => readFileSync(join(root, f), 'utf8');
const game = (seed = 'v22', difficulty = 'normal', nation = 'valmorne') => {
  const s = E.createRealtimeGame({ map, playerNationId: nation, seed, difficulty });
  for (const id of NATIONS) s.controllers[id] = 'ai';
  return s;
};
const ownedBy = (s, n) => Object.keys(s.provinces).filter(id => s.provinces[id].ownerId === n);
const isles = map.provinces.filter(p => p.isle && p.initialOwner);
const barbIsles = map.provinces.filter(p => p.isle && p.wild);
const bands = map.provinces.filter(p => p.wild && !p.isle);
const guards = map.provinces.filter(p => p.guardian);

// --- La carte ----------------------------------------------------------------------------------------------------------
test('V22 : carte valide — 48 provinces s01…s48, 7 par nation, 5 bandes, 5 îles barbares, 3 provinces des Gardiens', () => {
  assert.deepEqual(validateMapDefinition(map), { valid: true, errors: [] });
  assert.equal(map.provinces.length, 48);
  assert.deepEqual(map.provinces.map(p => p.id), Array.from({ length: 48 }, (_, i) => `s${String(i + 1).padStart(2, '0')}`));
  for (const n of NATIONS) assert.equal(map.provinces.filter(p => p.initialOwner === n).length, 7, n);
  assert.equal(bands.length, 5); assert.equal(barbIsles.length, 5); assert.equal(guards.length, 3);
  assert.equal(guards.filter(p => p.sanctuary).length, 1);
  assert.equal(map.provinces.filter(p => p.stronghold).length, 0, 'pas de place forte : équité');
  // aucun identifiant en commun avec les autres cartes
  const others = new Set([...arkenV9Map.provinces, ...continentMapV191.provinces].map(p => p.id));
  assert.ok(map.provinces.every(p => !others.has(p.id)));
});
test('V22 : voisinages symétriques, capitale entourée de sa nation, 2 nations voisines chacune, 2 bandes barbares par nation', () => {
  for (const p of map.provinces) for (const q of p.landConnections) assert.ok(def(q).landConnections.includes(p.id), `${p.id}↔${q}`);
  for (const n of map.nations) {
    const cap = def(n.capital);
    assert.equal(cap.initialOwner, n.id);
    assert.ok(cap.landConnections.every(q => def(q).initialOwner === n.id), `capitale ${n.id}`);
    const own = map.provinces.filter(p => p.initialOwner === n.id), ids = new Set(own.map(p => p.id));
    const nb = new Set(own.flatMap(p => p.landConnections).map(q => def(q).initialOwner).filter(o => o && o !== n.id));
    assert.equal(nb.size, 2, n.id);
    const touched = bands.filter(b => b.landConnections.some(q => ids.has(q)));
    assert.equal(touched.length, 2, `${n.id} touche 2 bandes`);
  }
  for (const b of bands) assert.equal(new Set(b.landConnections.map(q => def(q).initialOwner)).size, 2, `${b.id} à cheval sur une frontière`);
});
test('V22 : îles — une par nation, d’un seul tenant, sans voisin par la terre ; l’île mystérieuse a 3 provinces reliées entre elles', () => {
  assert.equal(isles.length, 5);
  for (const p of [...isles, ...barbIsles]) { assert.deepEqual(p.landConnections, []); assert.ok(p.port, p.id); }
  for (const g of guards) assert.equal(g.landConnections.filter(q => def(q).guardian).length, 2, g.id);
  assert.equal(new Set(isles.map(p => p.landmassId)).size, 5);
});
test('V22 : ports et routes — équité exacte : même graphe maritime pour les 5 nations, toutes les routes à 40 jours', () => {
  const sig = n => {
    const port = map.provinces.find(p => p.initialOwner === n && p.port && !p.isle), isle = isles.find(p => p.initialOwner === n);
    assert.ok(port && def(map.nations.find(x => x.id === n).capital).landConnections.includes(port.id), `port de ${n} voisin de sa capitale`);
    const fromPort = seaDestinations(map, port.id), fromIsle = seaDestinations(map, isle.id);
    assert.deepEqual(fromPort.map(x => x.id), [isle.id]);
    return [fromPort.length, fromIsle.filter(x => def(x.id).wild).length, fromIsle.filter(x => def(x.id).guardian).length, fromIsle.filter(x => def(x.id).initialOwner).length,
      ...fromPort.map(x => x.turns), ...fromIsle.map(x => x.turns)].join(',');
  };
  const sigs = NATIONS.map(sig);
  assert.equal(new Set(sigs).size, 1, sigs.join(' | '));
  assert.equal(sigs[0], '1,2,1,1,2,2,2,2,2');
  for (const l of map.seaLanes) assert.equal(routeTurns(l.from, l.to, l.length, map), 2);
  // chaque île barbare : à égale distance (une route) de deux îles de nation
  for (const b of barbIsles) assert.equal(seaDestinations(map, b.id).filter(x => def(x.id).initialOwner).length, 2, b.id);
  // les 3 provinces des Gardiens couvrent les 5 nations
  assert.equal(new Set(guards.flatMap(g => seaDestinations(map, g.id).map(x => def(x.id).initialOwner)).filter(Boolean)).size, 5);
});
test('V22 : marches moyennes ~20 jours, surfaces tactiles (V19.4) respectées largement, carte agrandie × 2', () => {
  const pairs = map.provinces.flatMap(p => p.landConnections.filter(q => p.id < q).map(q => [p, def(q)]));
  const days = pairs.map(([a, b]) => Math.max(.75, Math.min(1.5, Math.hypot(a.markerAnchor.x - b.markerAnchor.x, a.markerAnchor.y - b.markerAnchor.y) / map.landDistanceReference)) * 20);
  const mean = days.reduce((x, y) => x + y, 0) / days.length;
  assert.ok(mean > 19 && mean < 21, String(mean));
  assert.equal(viewScaleOf(map), 2);
  const m = measureTouch(map, { capitals: new Set(map.nations.map(n => n.capital)) });
  // « largement » : chaque seuil de la V19.4 dépassé d'au moins 50 % (sauf le carré, mesuré hors pastille)
  for (const r of Object.values(m)) {
    assert.deepEqual(touchFailures(r), [], r.id);
    assert.ok(r.touchable >= 1.5 * TOUCH_THRESHOLDS.touchable, `${r.id} touchable ${r.touchable}`);
  }
});
test('V22 : registre — 3e carte au menu, anciennes cartes inchangées, sauvegarde qui retrouve sa carte', () => {
  assert.deepEqual(MAP_CHOICES.map(m => m.id), [ISLANDS_MAP_ID, CONTINENT_MAP_ID, SUPERCARTE_MAP_ID]);
  assert.match(MAP_CHOICES[2].text, /30 ans/);
  assert.equal(mapById(SUPERCARTE_MAP_ID), map);
  assert.equal(newGameMap(SUPERCARTE_MAP_ID), map);
  assert.equal(newGameMap(CONTINENT_MAP_ID), continentMapV191);
  const s = game();
  const back = decodeRealtimeSave(JSON.parse(JSON.stringify(encodeSave(s))));
  assert.equal(mapOfState(back.state || back), map);
  assert.equal(mapOfState({ mapId: ISLANDS_MAP_ID }), arkenV9Map);
});

// --- Départ, chrono, seuils -------------------------------------------------------------------------------------------
test('V22 : nouvelle partie — 7 provinces chacune, Barbares (bandes 200, îles 150), Gardiens (150, Sanctuaire 250 + banque), chrono 30 ans', () => {
  const s = game();
  for (const n of NATIONS) assert.equal(ownedBy(s, n).length, 7);
  assert.equal(s.provincesPerNation, 7);
  assert.equal(s.gameDays, daysOfYears(30)); assert.equal(s.gameDays, 10958);
  assert.equal(gameDaysOf(s), 10958); assert.equal(gameLengthOf(s), Math.ceil(10958 / 30));
  for (const b of bands) assert.equal(troopCount(s.provinces[b.id].units), 200);
  for (const b of barbIsles) assert.equal(troopCount(s.provinces[b.id].units), 150);
  for (const g of guards) {
    assert.equal(troopCount(s.provinces[g.id].units), g.sanctuary ? 250 : 150);
    assert.equal(s.provinces[g.id].buildings.bank, g.sanctuary ? 1 : 0);
    assert.equal(s.provinces[g.id].ownerId, null);
  }
  assert.deepEqual(s.barbarians.guardians, ['s36', 's37', 's38']);
  assert.deepEqual(s.barbarians.wild, [...bands, ...barbIsles].map(p => p.id).sort(), 'Gardiens : pas des terres sauvages');
  assert.deepEqual(hordeProvinces(s), s.barbarians.wild);
  assert.equal(barbarianProvinces(s).length, 13);
  // partie courte : 10 ans
  const c = E.createRealtimeGame({ map, playerNationId: 'aurel', seed: 'c', gameLength: 40 });
  assert.equal(c.gameDays, daysOfYears(10));
  // les autres cartes : aucun champ nouveau
  const o = E.createRealtimeGame({ map: continentMapV191, playerNationId: 'aurel', seed: 'o' });
  assert.equal(o.gameDays, undefined); assert.equal(o.provincesPerNation, undefined); assert.equal(o.barbarians.guardians, undefined);
  assert.equal(gameDaysOf(o), RULES.realtime.gameDays.normal);
});
test('V22 : seuils en provinces à l’échelle (× 1,5, V22.0.1) — coalition, nation à achever ; inchangés ailleurs', () => {
  const s = game(), o = { provincesPerNation: undefined };
  assert.equal(scaledProvinces(o, 7), 7);
  assert.equal(scaledProvinces(s, RULES.coalition.formProvinces), Math.round(RULES.coalition.formProvinces * 1.5));
  assert.deepEqual(coalitionThresholds(o), { ...RULES.coalition });
  assert.equal(coalitionThresholds(s).dissolveProvinces, Math.round(RULES.coalition.dissolveProvinces * 1.5));
  E.updateCoalition?.(s);
  assert.equal(s.coalition ?? null, null, 'personne ne déclenche de coalition au départ');
});

// --- Les Gardiens -----------------------------------------------------------------------------------------------------
test('V22 : Gardiens — croissance chaque 1er janvier (+20 %, plafond × 5), forteresse et banque avec le temps', () => {
  const s = game();
  for (let y = 1; y <= 25; y++) guardiansNewYear(s, 365 * y + 1);
  const g = s.provinces.s37;
  assert.equal(troopCount(g.units), 150 * 5);
  assert.equal(g.buildings.fort, 3); assert.equal(g.buildings.bank, 1);
  const t = game(); guardiansNewYear(t, 366);
  assert.equal(troopCount(t.provinces.s37.units), 180); assert.equal(t.provinces.s37.buildings.fort, 0);
  for (let y = 2; y <= 3; y++) guardiansNewYear(t, 365 * y + 1);
  assert.equal(t.provinces.s37.buildings.fort, 1);
  // une province prise ne grandit plus
  t.provinces.s36.ownerId = 'oroel'; const before = troopCount(t.provinces.s36.units); guardiansNewYear(t, 365 * 4 + 1);
  assert.equal(troopCount(t.provinces.s36.units), before);
  assert.deepEqual(guardianProvinces(t), ['s37', 's38']);
});
test('V22 : Gardiens — n’envahissent jamais, attaquer n’est pas une guerre avec les Barbares, super banque', () => {
  const s = game();
  // une nation qui tient une province de l'île touche les autres provinces des Gardiens : aucune entrée de horde par là
  s.provinces.s36.ownerId = 'oroel';
  for (const b of hordeProvinces(s)) assert.ok(!def(b).guardian);
  const route = entryRoute(s, map, 'oroel');
  assert.ok(!route || !def(route.fromId).guardian);
  // super banque : 5 par province, 10 au Sanctuaire (en plus de ses bâtiments)
  assert.equal(guardianBankShare(s, 'oroel'), RULES.realtime.guardians.superBank);
  s.provinces.s38.ownerId = 'oroel';
  assert.equal(guardianBankShare(s, 'oroel'), RULES.realtime.guardians.superBank + RULES.realtime.guardians.sanctuaryBank);
  assert.equal(incomeBreakdown(s, 'oroel').island, 15);
  // attaque d'une terre des Gardiens : pas de guerre avec les Barbares
  const t = game();
  const isle = isles.find(p => p.initialOwner === 'valmorne').id, target = seaDestinations(map, isle).find(x => def(x.id).guardian).id;
  t.provinces[isle].units.infantry = 2000;
  t.day = 400;
  joinBattle(t, target, [{ nationId: 'valmorne', force: { units: { infantry: 1500 } }, originIds: [isle], mode: 'landing' }]);
  assert.ok(!(t.barbarians.wars || []).includes('valmorne'));
});
test('V22 : victoire « tout le territoire » — les Gardiens et les îles barbares sont exigés', () => {
  const s = game();
  for (const id of Object.keys(s.provinces)) if (!def(id).guardian) s.provinces[id].ownerId = 'aurel';
  for (const n of NATIONS) if (n !== 'aurel') s.nations[n].eliminated = true;
  assert.equal(conquestVictor(s), null);
  assert.deepEqual(provincesLeftToConquer(s, 'aurel'), ['s36', 's37', 's38']);
  for (const g of guards) s.provinces[g.id].ownerId = 'aurel';
  assert.equal(conquestVictor(s), 'aurel');
  const txt = victoryRemainingText({ nationId: 'aurel', left: 4, barbarians: 1, guardians: 3, why: 'capitals', provinceIds: ['s36', 's37', 's38', 's44'] }, 'aurel', id => id, id => def(id)?.name || '?');
  assert.match(txt.text, /1 terre barbare et 3 provinces des Gardiens/);
});

// --- L'IA ----------------------------------------------------------------------------------------------------------------
test('V22 : IA par la mer — débarque sur une île barbare depuis son île quand elle a 1,5 × la garnison, sinon rassemble', () => {
  const s = game();
  const isle = isles.find(p => p.initialOwner === 'aurel').id;
  assert.ok(seaWildOptions(s, map, 'aurel').every(x => x.from === isle));
  assert.equal(aiSeaWildAttacks(s, map, 'aurel'), 0, '40 fantassins ne suffisent pas');
  const port = map.provinces.find(p => p.initialOwner === 'aurel' && p.port && !p.isle).id;
  s.provinces[port].units.infantry = 600;
  assert.equal(stageToSea(s, map, 'aurel'), true);
  assert.ok(s.orders.some(o => o.kind === 'move' && o.fromId === port && o.toId === isle && o.routeType === 'sea'));
  const t = game();
  t.provinces[isle].units.infantry = 700;
  assert.equal(aiSeaWildAttacks(t, map, 'aurel'), 1);
  const o = t.orders.find(x => x.kind === 'move' && x.fromId === isle);
  assert.ok((def(o.toId).wild && def(o.toId).isle) || def(o.toId).guardian, o.toId);
  assert.equal(o.routeType, 'sea');
});
test('V22 : une partie entre IA joue 6 ans sans erreur — convois, prises d’îles barbares, aucune invasion depuis l’île', () => {
  const s = game('v22-ia');
  for (let d = 0; d < 6 * 365; d++) E.advanceDay(s, map);
  const types = new Set(s.events.map(e => e.type));
  assert.ok(types.has('convoy-departed'));
  assert.ok(types.has('guardians-growth'));
  for (const h of s.barbarians.history || []) if (h.fromId) assert.ok(!def(h.fromId).guardian);
  assert.ok(!s.events.some(e => e.type === 'barbarian-invasion' && def(e.fromId)?.guardian));
});

// --- Interface (modules purs) ---------------------------------------------------------------------------------------------
test('V22 : textes — 30 ans, île des Gardiens dans la victoire, aides, introduction, bulle', () => {
  const s = game();
  assert.equal(fullYears(map), 30); assert.equal(fullYears(map, s), 30); assert.equal(fullYears(), 20);
  assert.match(endgameHelpText(map, s), /île des Gardiens/); assert.match(endgameHelpText(map, s), /30 ans/);
  assert.equal(conquestScope(continentMapV191), 'nations et terres barbares');
  assert.equal(realtimeLengthLabel(false, map), '30 ans'); assert.equal(realtimeLengthLabel(true, map), 'Courte · 10 ans');
  assert.equal(realtimeLengthLabel(false), '20 ans');
  assert.match(realtimeLengthText(false, map), /31 décembre 2056/);
  const ids = guideForMap(map).map(x => x.id);
  assert.ok(ids.includes('supercarte') && ids.includes('gardiens') && ids.includes('barbares') && ids.includes('maritime') && !ids.includes('mystery'));
  for (const g of guideForMap(map)) assert.ok(!/super-continent :/i.test(g.text) || g.id !== 'barbares');
  assert.match(guideForMap(map).find(x => x.id === 'barbares').text, /5 îles barbares/);
  assert.match(introParagraphs(false, true, true).join(' '), /Gardiens/);
  assert.ok(TUTORIAL_TIPS.gardiens);
});
test('V22 : carte à l’écran — pastille violette des Gardiens, nom « ÎLE MYSTÉRIEUSE », pas de grand nom sur les petites îles barbares', () => {
  const s = game();
  assert.equal(troopBadge(s, map, 's38').tone, 'guardian');
  assert.equal(troopBadge(s, map, 's44').tone, 'barbarian');
  const labels = nationLabels(map, s, id => map.nations.find(n => n.id === id)?.short || id);
  assert.equal(labels.filter(l => l.nationId === 'gardiens').length, 1);
  assert.equal(labels.find(l => l.nationId === 'gardiens').text, 'ÎLE MYSTÉRIEUSE');
  assert.equal(labels.filter(l => l.nationId === 'barbares').length, 5, 'un nom par bande, aucun sur les îles');
  for (const n of NATIONS) assert.equal(labels.filter(l => l.nationId === n).length, 1, n);
  const sheet = barbarianSheetView(s, map, 's38', () => ({ infantry: 10 }));
  assert.ok(sheet.guardian); assert.match(sheet.chips.join(' '), /Super banque/);
  const port = isles.find(p => p.initialOwner === 'valmorne').id;
  const sheetIsle = barbarianSheetView(s, map, seaDestinations(map, port).find(x => def(x.id).wild).id, () => ({ infantry: 10 }));
  assert.deepEqual(sheetIsle.sources, [port], 'on attaque une île barbare depuis son île');
  const entry = journalEntry({ type: 'conquest', attacker: 'valmorne', defender: null, provinceId: 's38', lossesByNation: { valmorne: { infantry: 3 }, neutre: { infantry: 9 } } }, map, 'valmorne');
  assert.match(entry.text, /Gardiens/); assert.doesNotMatch(entry.text, /Barbares/);
});
test('V22 : fichiers hors ligne et pureté', () => {
  const sw = read('sw.js');
  for (const f of [...DOMAIN_MODULES_V22, ...MAP_MODULES_V22, 'assets/carte-arken-v22-supercarte.jpg', 'assets/supercarte-ocean.jpg']) assert.ok(sw.includes(`./${f}`), f);
  for (const f of DOMAIN_MODULES_V22) assert.doesNotMatch(read(f), /document\.|window\.|Math\.random|Date\.now/, f);
});

// --- V22.0.1 (relecture de la PR #87) -----------------------------------------------------------------------------------
test('V22.0.1 : seuils × 1,5, horde × 0,8, phases de l’IA étirées à 30 ans ; autres cartes inchangées', async () => {
  const { scaleTurn } = await import('../src/domain/game-length.js');
  const s = game();
  assert.equal(s.provinceScale, 1.5); assert.equal(s.barbarians.hordeScale, .8);
  assert.equal(scaleTurn(s, 80), Math.round(80 * Math.round(RULES.realtime.phasePeriods.normal * 10958 / RULES.realtime.gameDays.normal) / 80));
  const o = E.createRealtimeGame({ map: continentMapV191, playerNationId: 'aurel', seed: 'o' });
  assert.equal(o.provinceScale, undefined); assert.equal(scaleTurn(o, 80), RULES.realtime.phasePeriods.normal);
  for (const k of ['aiMarginAdd', 'aiAttackScale', 'aiSpendLots']) assert.equal(s[k], undefined, k);
});
test('V22.0.1 : textes — « il reste » sépare Barbares et Gardiens ; liseré de guerre sans l’île des Gardiens', async () => {
  const { barbarianEventText } = await import('../src/domain/barbarian-texts.js');
  const { territoryBorders } = await import('../src/presentation/map-orders-view.js');
  const t = barbarianEventText({ type: 'barbarian-remaining', nationId: 'aurel', why: 'alliance', left: 4, guardians: 3, provinceIds: ['s36', 's37', 's38', 's44'] }, 'aurel', id => id, id => def(id)?.name || '?');
  assert.match(t.text, /1 terre barbare et 3 provinces des Gardiens/);
  const g = barbarianEventText({ type: 'barbarian-remaining', nationId: 'aurel', why: 'alliance', left: 2, guardians: 2, provinceIds: ['s36', 's37'] }, 'aurel', id => id, id => def(id)?.name || '?');
  assert.equal(g.title, 'GARDIENS'); assert.doesNotMatch(g.text, /terre barbare/);
  const s = game(); s.barbarians.wars = ['valmorne'];
  const war = territoryBorders(s, map).find(b => b.kind === 'war' && b.nationId === 'barbares');
  assert.ok(war && war.provinceIds.every(id => !def(id).guardian) && war.provinceIds.length === 10);
});
test('V22.0.1 : progression vers la conquête totale affichée à l’écran 🏆', async () => {
  const { conquestProgressText } = await import('../src/presentation/ranking-view.js');
  assert.equal(conquestProgressText({ held: 20, total: 48, mute: 9 }), '🏁 Conquête totale : vous tenez 20 provinces sur 48 — encore 28, dont 9 sans maître (Barbares, Gardiens).');
  assert.match(conquestProgressText({ held: 48, total: 48 }), /tout le territoire/);
  assert.match(read('src/presentation/ui/ranking-ui.js'), /conquestProgressText\(/);
});

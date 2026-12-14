// V19 — Les Barbares du super-continent (docs/V19-barbares-cahier-des-charges.md) : carte des Terres sauvages (b01…b12),
// garnisons et croissance, terres fertiles, cible et préavis des invasions, report, prises, sauvegardes anciennes, IA, textes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { validateMapDefinition } from '../src/map/validate-map.js';
import { CONTINENT_MAP_ID, ISLANDS_MAP_ID, continentMapV19, continentMapV191, mapById, mapOfState, newGameMap } from '../src/map/maps.js';
import { continentMap } from '../src/map/arken-v18-continent.js';
import { ARKEN_V19_CONTINENT_DATA as D19 } from '../src/map/arken-v19-continent-data.js';
import { barbarianProvinces, isBarbarianProvince, isWildLand, troopCount } from '../src/domain/barbarians.js';
import { barbarianDay, dominantNation, entryRoute, growGarrisons, hordeFor, invasionThreat } from '../src/domain/realtime/invasions.js';
import { provinceFoodHundredths } from '../src/domain/realtime/food.js';
import { incomeBreakdown } from '../src/domain/engine/income.js';
import { provinceIntel, visibleProvinces } from '../src/domain/vision.js';
import { aiBarbarianAttacks } from '../src/domain/engine/ai-barbarians.js';
import { incomingThreat } from '../src/domain/realtime/ai-schedule.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { barbarianEventText, barbarianHelpText } from '../src/domain/barbarian-texts.js';
import { barbarianSheetView, hordeToken, wildYieldText } from '../src/presentation/barbarians-view.js';
import { guideForMap } from '../src/presentation/guide-input.js';
import { troopBadges, nationLabels } from '../src/presentation/map-am3-view.js';
import { TUTORIAL_TIPS } from '../src/presentation/tutorial.js';
import { createMarch, marchArrivals } from '../src/domain/realtime/marches.js';
import { legacyForce } from '../src/domain/combat.js';
import { DOMAIN_MODULES_V19, MAP_MODULES_V19, PRESENTATION_MODULES_V19, root } from './helpers/sources.js';

const map = continentMapV19, B = RULES.realtime.barbarians, I = B.invasion;
const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const read = f => readFileSync(join(root, f), 'utf8');
const WILD = Array.from({ length: 12 }, (_, i) => `b${String(i + 1).padStart(2, '0')}`);
const game = (seed = 'v19', difficulty = 'normal', nation = 'valmorne') => {
  const s = E.createRealtimeGame({ map, playerNationId: nation, seed, difficulty });
  for (const id of NATIONS) s.controllers[id] = 'ai';
  return s;
};
const def = id => map.provinces.find(p => p.id === id);

test('V19 : carte des Terres sauvages — valide, c01…c20 inchangées (mêmes voisinages), 12 provinces b01…b12 sans propriétaire, 3 places fortes', () => {
  assert.deepEqual(validateMapDefinition(map).errors, []);
  assert.equal(map.id, CONTINENT_MAP_ID);
  assert.equal(map.provinces.length, 32);
  assert.deepEqual(map.provinces.filter(p => p.wild).map(p => p.id), WILD);
  assert.ok(map.provinces.filter(p => p.wild).every(p => p.initialOwner === null && p.landConnections.length));
  assert.equal(map.provinces.filter(p => p.stronghold).length, 3);
  for (const p of continentMap.provinces) {
    const q = def(p.id);
    assert.equal(q.initialOwner, p.initialOwner); assert.equal(q.name, p.name);
    assert.deepEqual(q.landConnections.filter(x => x.startsWith('c')), [...p.landConnections].sort(), `${p.id} : voisins du continent`);
  }
  assert.deepEqual(map.nations.map(n => n.id), NATIONS);
  assert.equal(map.image.href, 'assets/carte-arken-v19-sauvage.jpg');
  assert.equal(new Set(map.provinces.map(p => p.name)).size, 32, 'noms uniques');
});

test('V19 : placement — au moins 4 nations touchent les Barbares, aucune à plus de 2 provinces de la frontière ; surface ≈ un peu plus de la moitié', () => {
  const touching = new Set(map.provinces.filter(p => p.wild).flatMap(p => p.landConnections).map(id => def(id).initialOwner).filter(Boolean));
  assert.ok(touching.size >= 4, [...touching].join());
  for (const n of NATIONS) {
    let frontier = map.provinces.filter(p => p.initialOwner === n).map(p => p.id), seen = new Set(frontier), d = 0;
    while (!frontier.some(id => def(id).wild)) { frontier = frontier.flatMap(id => def(id).landConnections).filter(id => !seen.has(id)); frontier.forEach(id => seen.add(id)); d++; }
    assert.ok(d <= 2, `${n} : ${d} provinces`);
  }
  const area = pts => Math.abs(pts.reduce((s, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return s + x * v - u * y; }, 0) / 2);
  const wild = map.provinces.filter(p => p.wild).reduce((n, p) => n + area(p.geometry.points), 0), cont = map.provinces.filter(p => !p.wild).reduce((n, p) => n + area(p.geometry.points), 0);
  assert.ok(wild / cont > .45 && wild / cont < .7, `rapport ${wild / cont}`);
  // Durées de marche : moyenne ~20 jours entre voisines (toutes les frontières).
  const days = map.provinces.flatMap(p => p.landConnections.filter(q => p.id < q).map(q => E.landTravelDays({ infantry: 1 }, map, p.id, q)));
  const avg = days.reduce((a, b) => a + b, 0) / days.length;
  assert.ok(avg >= 19 && avg <= 21, `moyenne ${avg}`);
  assert.equal(D19.mapVersion, 19);
});

test('V19 : registre des cartes — nouvelle partie = Terres sauvages ; partie sans marqueur de version = carte de la V18.1', () => {
  assert.equal(newGameMap(CONTINENT_MAP_ID), continentMapV191); // V19.1 : les nouvelles parties prennent l'anneau ; la carte V19 reste celle des parties V19
  assert.equal(newGameMap(ISLANDS_MAP_ID), mapById(ISLANDS_MAP_ID));
  assert.equal(mapById(CONTINENT_MAP_ID), continentMap);
  assert.equal(mapOfState({ mapId: CONTINENT_MAP_ID }), continentMap);
  assert.equal(mapOfState({ mapId: CONTINENT_MAP_ID, mapVersion: 19 }), continentMapV19);
  assert.equal(mapOfState({ mapId: ISLANDS_MAP_ID, mapVersion: 19 }), mapById(ISLANDS_MAP_ID));
});

test('V19 : garnisons de départ — 400 (fantassins et cavaliers), 800 dans les 3 places fortes, × 0,7 en Facile, × 1,2 en Difficile', () => {
  const s = game();
  assert.equal(s.mapVersion, 19);
  assert.deepEqual(s.barbarians.wild, WILD);
  for (const id of WILD) {
    const p = s.provinces[id], strong = def(id).stronghold;
    assert.equal(p.ownerId, null);
    assert.deepEqual({ ...p.units }, { ...(strong ? B.stronghold : B.garrison), armor: 0, artillery: 0 });
    assert.ok(isBarbarianProvince(s, id) && isWildLand(s, id));
  }
  assert.equal(troopCount(B.stronghold), 2 * troopCount(B.garrison)); // V19.1 : 250 / 500 (V19 : 400 / 800), tests/v19-1-anneau.test.js
  const easy = game('v19', 'facile'), hard = game('v19', 'difficile');
  assert.equal(troopCount(easy.provinces.b01.units), Math.round(B.garrison.infantry * .7) + Math.round(B.garrison.cavalry * .7));
  assert.equal(troopCount(hard.provinces.b01.units), Math.round(B.garrison.infantry * 1.2) + Math.round(B.garrison.cavalry * 1.2));
  // Les Barbares ne sont pas une nation : ni dans les nations, ni au classement.
  assert.deepEqual(Object.keys(s.nations), NATIONS);
  assert.ok(E.realtimeRanking(s).every(r => NATIONS.includes(r.nationId)));
  // Nation de départ : de quoi tenir, pas de quoi prendre seule une province barbare (toute son armée < 1,5 × la garnison).
  // V19.1 (garnison 250) : l'armée de la capitale seule ne suffit pas encore (il faut rassembler ou recruter).
  assert.ok(E.combatValue({ units: s.provinces.c01.units }) < 1.5 * E.combatValue({ units: s.provinces.b01.units }));
});

test('V19 : la carte des îles et le tutoriel n’ont pas de Barbares', () => {
  const s = E.createRealtimeGame({ map: mapById(ISLANDS_MAP_ID), playerNationId: 'valmorne', seed: 'iles' });
  assert.equal(s.barbarians, undefined); assert.equal(s.mapVersion, undefined);
  E.advanceDays(s, mapById(ISLANDS_MAP_ID), 5);
  assert.equal(s.barbarians, undefined);
});

test('V19 : croissance — +10 % de la garnison de départ par an (le 1er janvier), plafond × 2', () => {
  const s = game('croissance');
  const before = { ...s.provinces.b01.units };
  growGarrisons(s);
  assert.equal(s.provinces.b01.units.infantry, before.infantry + Math.round(B.garrison.infantry * .1));
  for (let i = 0; i < 20; i++) growGarrisons(s);
  assert.equal(s.provinces.b01.units.infantry, B.garrison.infantry * B.growthCap);
  assert.equal(s.provinces.b01.units.cavalry, B.garrison.cavalry * B.growthCap);
  // Chaque année de jeu : au jour 366 (1er janvier de la 2e année).
  const t = game('croissance-jour');
  while (t.day < 366) E.advanceDay(t, map);
  const n0 = t.provinces.b05.units.infantry;
  E.advanceDay(t, map);
  assert.ok(t.events.some(e => e.type === 'barbarian-growth' && e.day === 366));
  assert.ok(t.provinces.b05.units.infantry >= n0 + Math.round(t.barbarians.lands.b05.infantry * .1) - 0);
});

test('V19 : terres fertiles — une province sauvage conquise produit 66 vivres / jour (3 ×), fermes comprises, et moitié de l’or', () => {
  const s = game('fertile');
  s.provinces.b12.ownerId = 'valmorne';
  assert.equal(provinceFoodHundredths(s, 'b12'), 66 * 100);
  s.provinces.b12.buildings.farm = 2;
  assert.equal(provinceFoodHundredths(s, 'b12'), (66 + 2 * 12) * 100);
  assert.equal(provinceFoodHundredths(s, 'c01'), 22 * 100);
  const inc = incomeBreakdown(s, 'valmorne');
  assert.equal(inc.provinces, 4); assert.equal(inc.wild, 1);
  assert.equal(inc.total, 4 * RULES.baseIncome + Math.floor(RULES.baseIncome / 2));
  assert.match(wildYieldText(s, 'b12'), /66 vivres \/ jour/);
});

test('V19 : garnisons connues de tous sans ballon ; pastille « ≈400 » et grand nom « TERRES SAUVAGES »', () => {
  const s = game('vision');
  for (const n of NATIONS) {
    const seen = visibleProvinces(s, map, n);
    // V19.0.1 : la garnison est connue (provinceIntel), sans rendre la province « vue » (les marches qui y vont restent cachées).
    for (const id of WILD) { const i = provinceIntel(s, map, n, id, seen); assert.ok(i.troopsKnown && i.visible); }
  }
  const badges = troopBadges(s, map, 'aurel');
  assert.equal(badges.b01.text, `≈${Math.round(troopCount(B.garrison) / 50) * 50}`); assert.equal(badges.b01.tone, 'barbarian');
  assert.ok(nationLabels(map, s).some(l => l.nationId === 'barbares' && l.text === 'TERRES SAUVAGES'));
});

test('V19 : cible d’invasion — la 1re nation seulement si elle domine (≥ 1,25 × la 2e), sinon report d’un an', () => {
  const s = game('cible');
  assert.equal(dominantNation(s), null, 'au départ personne ne domine');
  s.barbarians.nextDay = s.day + I.noticeDays;
  barbarianDay(s, map);
  assert.equal(s.barbarians.notice, null);
  assert.equal(s.barbarians.nextDay, s.day + I.noticeDays + I.postponeDays);
  assert.ok(s.events.some(e => e.type === 'barbarian-postponed'));
  // Roc-Épine prend 4 provinces de Valmorne : elle domine.
  for (const id of ['c01', 'c02', 'c03', 'c04']) s.provinces[id].ownerId = 'roc-epine';
  const dom = dominantNation(s);
  assert.equal(dom.targetId, 'roc-epine'); assert.ok(dom.score >= I.dominance * dom.second);
});

test('V19 : préavis 30 jours avant, public ; la horde part le jour dit (50 % de la valeur de l’armée, au moins 400) et attaque', () => {
  const s = game('preavis');
  for (const id of ['c01', 'c02', 'c03', 'c04']) s.provinces[id].ownerId = 'roc-epine';
  s.nations.valmorne.eliminated = true;
  for (let i = 0; i < 3; i++) s.provinces.c07.units.infantry += 400; // une armée qui vaut une horde au-dessus du minimum
  const launch = s.day + 40;
  s.barbarians.nextDay = launch;
  for (let d = 0; d < 10; d++) { barbarianDay(s, map); s.day++; }
  assert.equal(s.barbarians.notice, null, 'pas avant 30 jours');
  barbarianDay(s, map);
  const n = s.barbarians.notice;
  assert.ok(n && n.targetId === 'roc-epine' && n.launchDay === launch);
  const ev = s.events.find(e => e.type === 'barbarian-notice');
  assert.equal(ev.public, true); assert.equal(ev.nationId, 'roc-epine');
  assert.ok(E.eventKnownToPlayer({ ...s, playerNationId: 'aurel' }, map, ev), 'visible par tous');
  // Menace connue de l'IA visée (aiDefend) dès le préavis.
  assert.ok(invasionThreat(s, 'roc-epine', n.toId));
  assert.ok(incomingThreat(s, map, 'roc-epine', n.toId)?.horde);
  const route = entryRoute(s, map, 'roc-epine');
  assert.ok(isBarbarianProvince(s, route.fromId) && s.provinces[route.toId].ownerId === 'roc-epine');
  while (s.day < launch) { s.day++; barbarianDay(s, map); }
  const inv = s.barbarians.invasion;
  assert.ok(inv && inv.targetId === 'roc-epine' && inv.phase === 'march');
  const expected = hordeFor(s, 'roc-epine');
  assert.ok(troopCount(inv.units) >= I.minTroops);
  assert.equal(troopCount(inv.units), troopCount(expected));
  assert.ok(s.barbarians.nextDay >= launch + I.everyDays[0] && s.barbarians.nextDay <= launch + I.everyDays[1], 'prochaine dans 2 à 3 ans');
  assert.equal(s.barbarians.history.at(-1).topAtLaunch, true);
});

test('V19 : une province prise par une invasion devient barbare (moitié de la garnison de départ) ; la horde va à la suivante, puis rentre', () => {
  const s = game('prise');
  for (const id of ['c01', 'c02', 'c03', 'c04']) s.provinces[id].ownerId = 'roc-epine';
  for (const id of ['c05', 'c06', 'c07', 'c08', 'c01', 'c02', 'c03', 'c04']) s.provinces[id].units = { infantry: 10, cavalry: 0, armor: 0, artillery: 0 };
  s.barbarians.nextDay = s.day + I.noticeDays;
  barbarianDay(s, map);
  while (!s.barbarians.invasion && s.day < 200) { s.day++; barbarianDay(s, map); }
  const first = s.barbarians.invasion.toId;
  let guard = 0;
  while (s.barbarians.invasion && guard++ < 600) { s.day++; barbarianDay(s, map, new Set()); }
  const h = s.barbarians.history.at(-1);
  assert.ok(h.taken.includes(first), 'la première province visée est prise');
  for (const id of h.taken) {
    assert.equal(s.provinces[id].ownerId, null);
    assert.ok(isBarbarianProvince(s, id));
  }
  const cap = s.events.find(e => e.type === 'barbarian-capture');
  assert.equal(troopCount(s.provinces[cap.provinceId].units) <= troopCount(B.garrison) * B.retakenShare + 2, true);
  assert.ok(h.outcome, 'la campagne se termine');
  assert.ok(s.events.some(e => e.type === 'barbarian-retreat'));
  assert.equal(s.barbarians.invasion, null);
});

test('V19 : une invasion repoussée rentre aux Terres sauvages (3 assauts)', () => {
  const s = game('repousse');
  for (const id of ['c01', 'c02', 'c03', 'c04']) s.provinces[id].ownerId = 'roc-epine';
  s.provinces[entryRoute(s, map, 'roc-epine').toId].units.infantry += 6000; // la cible concentre son armée là où la horde frappe
  s.barbarians.nextDay = s.day + I.noticeDays;
  barbarianDay(s, map);
  let guard = 0;
  while ((s.barbarians.notice || s.barbarians.invasion) && guard++ < 400) { s.day++; barbarianDay(s, map, new Set()); }
  const h = s.barbarians.history.at(-1);
  assert.deepEqual(h.taken, []);
  assert.ok(['repelled', 'destroyed'].includes(h.outcome), h.outcome);
});

test('V19 : déterministe — même graine, mêmes invasions ; sauvegarde relue au milieu d’une invasion, même suite', () => {
  const play = seed => { const s = game(seed); for (const id of ['c01', 'c02', 'c03', 'c04']) s.provinces[id].ownerId = 'roc-epine'; s.barbarians.nextDay = 60; E.advanceDays(s, map, 120); return s; };
  const a = play('det'), b = play('det');
  assert.equal(encodeSave(a), encodeSave(b));
  assert.ok(a.barbarians.history.some(h => !h.postponed));
  const copy = decodeRealtimeSave(encodeSave(a)).state;
  E.advanceDays(copy, map, 40); E.advanceDays(a, map, 40);
  assert.equal(encodeSave(copy), encodeSave(a));
});

test('V19 : ancienne sauvegarde du super-continent (avant la V19) — sans Barbares, sur la carte de la V18.1', () => {
  const s = decodeRealtimeSave(read('tests/data/sauvegarde-v18-0-continent.json')).state;
  assert.equal(s.mapVersion, undefined);
  assert.equal(mapOfState(s), continentMap);
  assert.ok(!Object.keys(s.provinces).some(id => id.startsWith('b')));
  E.advanceDays(s, mapOfState(s), 800);
  assert.equal(s.barbarians, undefined);
  assert.ok(!s.events.some(e => String(e.type).startsWith('barbarian')));
  assert.equal(guideForMap(continentMap).some(x => x.id === 'barbares'), false);
});

test('V19 : IA — attaque une province barbare seulement avec 1,5 × sa garnison et sans guerre dangereuse', () => {
  const s = game('ia');
  s.controllers.valmorne = 'ai';
  // c03 (Valmorne) touche b12 ; la garnison de b12 est connue.
  const garrison = E.combatValue({ units: s.provinces.b12.units });
  s.provinces.c03.units = { infantry: Math.ceil(1.2 * garrison / E.combatValue({ units: { infantry: 1 } })), cavalry: 0, armor: 0, artillery: 0 };
  assert.equal(aiBarbarianAttacks(s, map, 'valmorne', { nature: 'heros', arch: 'heros', quota: 1 }), 0, 'pas à 1,2 × la garnison');
  s.provinces.c03.units.infantry = Math.ceil(3 * garrison / E.combatValue({ units: { infantry: 1 } }));
  assert.equal(aiBarbarianAttacks(s, map, 'valmorne', { nature: 'heros', arch: 'heros', quota: 1 }), 1);
  const o = s.orders.find(x => x.kind === 'move' && x.toId === 'b12');
  assert.ok(o && E.combatValue({ units: o.units }) >= 1.5 * garrison);
  // Guerre dangereuse : un voisin aussi fort en guerre → pas d'aventure chez les Barbares.
  const t = game('ia2');
  t.provinces.c03.units.infantry = s.provinces.c03.units.infantry;
  t.diplomacy.wars.push({ active: true, participants: ['valmorne', 'roc-epine'], started: 1 });
  for (const id of ['c05', 'c06', 'c07', 'c08']) t.provinces[id].units.infantry += 3000;
  assert.equal(aiBarbarianAttacks(t, map, 'valmorne', { nature: 'heros', arch: 'heros', quota: 1 }), 0);
  // Le Conquérant ne prend qu'une province « facile », et seulement s'il n'a rien lancé d'autre.
  assert.equal(aiBarbarianAttacks(s, map, 'valmorne', { nature: 'conquerant', arch: 'conquerant', quota: 3, launched: 1 }), 0);
});

test('V19 : une armée qui rentrait chez elle trouve sa province prise par les Barbares : demi-tour, pas d’attaque', () => {
  const s = game('demi-tour');
  createMarch(s, { nationId: 'roc-epine', fromId: 'c05', toId: 'c08', force: legacyForce({ units: { infantry: 5 } }), map });
  s.provinces.c08.ownerId = null; s.barbarians.lands.c08 = { ...B.garrison };
  const m = s.marches[0];
  marchArrivals(s, map, new Set(), m.arriveDay - 1);
  assert.ok(s.events.some(e => e.type === 'attack-cancelled' && e.reason === 'target-changed'));
  assert.ok(!(s.battles || []).length);
});

test('V19 : textes — aide « Les Barbares », bulles, notifications, fiche de province barbare, horde sur la carte', () => {
  const help = guideForMap(map).find(x => x.id === 'barbares');
  assert.ok(help && /Terres sauvages/.test(help.text) && /66 vivres/.test(help.text));
  assert.equal(help.text, barbarianHelpText(map));
  assert.ok(TUTORIAL_TIPS.barbares && TUTORIAL_TIPS.invasion);
  const s = game('textes');
  const names = id => map.nations.find(n => n.id === id)?.short || id, prov = id => def(id)?.name || id;
  const t = barbarianEventText({ type: 'barbarian-notice', nationId: 'valmorne', provinceId: 'c03', fromId: 'b12', launchDay: 800, arriveDay: 820, amount: 512 }, 'valmorne', names, prov);
  assert.match(t.short, /Les Barbares se rassemblent contre vous/); assert.equal(t.mine, true);
  assert.match(barbarianEventText({ type: 'barbarian-notice', nationId: 'oroel', provinceId: 'c14', launchDay: 800, arriveDay: 820, amount: 512 }, 'valmorne', names, prov).text, /contre Oroël/);
  const v = barbarianSheetView(s, map, 'b12', () => ({ infantry: 5 }));
  assert.match(v.kicker, /Terres sauvages/);
  assert.ok(v.chips.some(c => c.includes(`environ ${Math.round(troopCount(B.garrison) / 50) * 50}`)) && v.chips.some(c => /66 vivres/.test(c)));
  assert.deepEqual(v.sources, ['c03']);
  s.barbarians.invasion = { id: 'h1', targetId: 'valmorne', units: { infantry: 300, cavalry: 60, armor: 0, artillery: 0 }, warships: 0, wounds: {}, phase: 'march', fromId: 'b12', toId: 'c03', departDay: 1, arriveDay: 21, taken: [] };
  const h = hordeToken(s, map, 10);
  assert.equal(h.count, 360); assert.match(h.text, /en marche vers Chênemont/);
});

test('V19 : modules purs (sans DOM, sans hasard, sans date), en cache hors ligne', () => {
  const sw = read('sw.js');
  for (const f of [...DOMAIN_MODULES_V19, ...PRESENTATION_MODULES_V19, ...MAP_MODULES_V19, 'src/domain/realtime/invasions.js', 'src/domain/engine/ai-barbarians.js']) {
    assert.ok(sw.includes(`./${f}`), `${f} dans sw.js`);
    const src = read(f);
    assert.ok(!/\bdocument\.|\bwindow\.|Math\.random|Date\.now|new Date/.test(src), `${f} pur`);
  }
  assert.ok(sw.includes('./assets/carte-arken-v19-sauvage.jpg'));
  assert.equal(JSON.parse(read('package.json')).version, '19.1.0');
});

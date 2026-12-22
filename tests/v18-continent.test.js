// V18 — Deuxième carte : le super-continent (docs/V18-cahier-des-charges.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { root, MAP_MODULES_V18 } from './helpers/sources.js';
import { ARKEN_V18_CONTINENT_DATA } from '../src/map/arken-v18-continent-data.js';
import { arkenV9Map } from '../src/map/arken-v9-map.js';
import { continentMap, CONTINENT_MAP_ID, CAPITALS_CONTINENT, CONTINENT_LAND_REFERENCE } from '../src/map/arken-v18-continent.js';
import { MAP_CHOICES, ISLANDS_MAP_ID, isKnownMapId, mapById, mapOfState, setActiveMap } from '../src/map/maps.js';
import * as maps from '../src/map/maps.js';
import { validateMapDefinition } from '../src/map/validate-map.js';
import { RULES } from '../src/domain/constants.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDay } from '../src/domain/realtime/day.js';
import { landTravelDays } from '../src/domain/realtime/marches.js';
import {
  balloonDestinations, bombardStatus, islandNeighbors, legalDestinations, planItinerary, queueConstruction, queueMoveOrder, queueRecruitment,
  rallyPointFor, recruitmentRefusal
} from '../src/domain/game-engine.js';
import { NO_SEA_REFUSAL } from '../src/domain/engine/orders.js';
import { helpRequestStatus } from '../src/domain/alliances.js';
import { nationBonusInfo } from '../src/domain/nations.js';
import { nationBonusPct } from '../src/domain/boosts.js';
import { hasMysteryIsland } from '../src/domain/mystery-island.js';
import { archetypeOf } from '../src/domain/leaders.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { guideForMap, TUTORIAL_GUIDE } from '../src/presentation/guide-input.js';
import { introParagraphs, INTRO_STORY } from '../src/presentation/alliances-view.js';
import { nationLabels } from '../src/presentation/map-am3-view.js';
import { BALLOON_RULE_TEXT } from '../src/presentation/balloon-view.js';

const map = continentMap;
const def = id => map.provinces.find(p => p.id === id);
const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const dist = (a, b) => Math.hypot(def(a).markerAnchor.x - def(b).markerAnchor.x, def(a).markerAnchor.y - def(b).markerAnchor.y);
const marchDays = (a, b) => landTravelDays({ infantry: 1 }, map, a, b);
const provincesOf = n => map.provinces.filter(p => p.initialOwner === n).map(p => p.id);

test('V18 : la carte du super-continent est valide — 5 nations, 4 provinces chacune, mêmes nations que les îles', () => {
  assert.deepEqual(validateMapDefinition(map), { valid: true, errors: [] });
  assert.equal(map.id, CONTINENT_MAP_ID);
  assert.deepEqual(map.nations.map(n => n.id), arkenV9Map.nations.map(n => n.id));
  assert.deepEqual(map.nations.map(n => [n.name, n.short, n.color]), arkenV9Map.nations.map(n => [n.name, n.short, n.color]));
  assert.equal(map.provinces.length, 20);
  assert.deepEqual(map.provinces.map(p => p.id), Array.from({ length: 20 }, (_, i) => `c${String(i + 1).padStart(2, '0')}`));
  for (const n of NATIONS) assert.equal(provincesOf(n).length, 4, n);
  assert.equal(new Set(map.provinces.map(p => p.name)).size, 20, 'noms uniques');
  // Les identifiants de la carte des îles sont inchangés.
  assert.deepEqual(arkenV9Map.provinces.map(p => p.id), [...Array.from({ length: 20 }, (_, i) => `p${String(i + 1).padStart(2, '0')}`), 'p21']);
  assert.equal(arkenV9Map.id, 'arken-v9-leonardo');
});

test('V18 : aucun accès à l’eau — ni port, ni route maritime, ni île mystérieuse, une seule terre reliée', () => {
  assert.equal(map.landOnly, true);
  for (const p of map.provinces) {
    assert.equal(p.port, null, p.id);
    assert.equal(p.coastal, false, p.id);
    assert.deepEqual(p.coastalReach, []);
    assert.equal(p.landmassId, 'super-continent');
    assert.ok(!p.neutral);
  }
  assert.deepEqual([map.maritimeRoutes, map.seaLanes, map.farSeaRoutes, map.seaZones], [[], [], [], []]);
  assert.ok(!map.provinces.some(p => p.id === 'p21'));
  // Toutes les provinces sont reliées par la terre.
  const seen = new Set(['c01']), todo = ['c01'];
  while (todo.length) for (const n of def(todo.pop()).landConnections) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  assert.equal(seen.size, 20);
});

// V18.1 (Jack, 09/12/2026) : plus de disque en 5 parts identiques (« une pizza ») ni de Monts du Cœur ; le continent est la
// fusion des deux « Terres inconnues » et les voisinages suivent la géographie. La symétrie par rotation n'a plus lieu d'être :
// on vérifie la validité de la carte, puis l'équité MESURÉE (bonus de position, tests plus bas).
const nationNeighbors = n => [...new Set(provincesOf(n).flatMap(id => def(id).landConnections).map(x => def(x).initialOwner).filter(x => x !== n))].sort();

test('V18.1 : carte valide — voisinages symétriques, territoires d’un seul tenant, 1 à 3 nations voisines, aires proches', () => {
  for (const p of map.provinces) {
    assert.ok(p.landConnections.length >= 1, p.id);
    assert.ok(!p.landConnections.includes(p.id), p.id);
    for (const q of p.landConnections) assert.ok(def(q).landConnections.includes(p.id), `${p.id} ↔ ${q}`);
  }
  for (const n of NATIONS) {
    // Territoire d'un seul tenant : ses 4 provinces se rejoignent sans sortir de chez soi.
    const own = provincesOf(n), seen = new Set([own[0]]), todo = [own[0]];
    while (todo.length) for (const q of def(todo.pop()).landConnections) if (own.includes(q) && !seen.has(q)) { seen.add(q); todo.push(q); }
    assert.equal(seen.size, 4, `${n} d’un seul tenant`);
    const nb = nationNeighbors(n);
    assert.ok(nb.length >= 1 && nb.length <= 3, `${n} : ${nb.length} voisines`);
    assert.equal(CAPITALS_CONTINENT[n], own[0], 'capitale en premier');
  }
  // Les 5 nations forment un seul monde (on peut aller de n'importe laquelle à n'importe quelle autre par la terre).
  const seen = new Set(['valmorne']), todo = ['valmorne'];
  while (todo.length) for (const m of nationNeighbors(todo.pop())) if (!seen.has(m)) { seen.add(m); todo.push(m); }
  assert.equal(seen.size, 5);
  // Les voisinages ne sont plus tous identiques (la forme du continent compte) : au moins deux nombres de voisines différents.
  assert.ok(new Set(NATIONS.map(n => nationNeighbors(n).length)).size >= 2);
  // Aires des territoires proches (±10 %), d'après les polygones.
  const area = pts => Math.abs(pts.reduce((a, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return a + x * v - u * y; }, 0)) / 2;
  const areas = NATIONS.map(n => provincesOf(n).reduce((a, id) => a + area(def(id).geometry.points), 0));
  assert.ok(Math.max(...areas) / Math.min(...areas) <= 1.1, areas.map(Math.round).join(' '));
  // Repère de chaque province à l'intérieur de son polygone.
  const inside = ({ x, y }, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  for (const p of map.provinces) assert.ok(inside(p.markerAnchor, p.geometry.points), p.id);
});

test('V18.1 : capitales — mêmes noms qu’avant, à l’abri des frontières, hors côte quand c’est possible', () => {
  assert.deepEqual(Object.fromEntries(NATIONS.map(n => [n, def(CAPITALS_CONTINENT[n]).name])),
    { valmorne: 'Valmorne', 'roc-epine': 'Faucongris', noireflamme: 'Cendrelac', oroel: 'Tréfond', aurel: 'Clairazur' });
  assert.deepEqual(Object.values(CAPITALS_CONTINENT), ['c01', 'c05', 'c09', 'c13', 'c17']);
  const D = ARKEN_V18_CONTINENT_DATA, coast = id => D.provinces.find(p => p.id === id).coastPixels;
  // Sur ce continent le danger vient de la terre : chaque capitale est à l'abri, entourée de provinces de sa nation (aucune
  // frontière étrangère) ; puis hors côte quand c'est possible (au moins 4 capitales sur 5).
  for (const n of NATIONS) assert.ok(def(CAPITALS_CONTINENT[n]).landConnections.every(x => def(x).initialOwner === n), `${n} : capitale à l’abri`);
  assert.ok(NATIONS.filter(n => coast(CAPITALS_CONTINENT[n]) === 0).length >= 4);
});

test('V18.1 : plus de Monts du Cœur ni de forme ronde — fusion des « Terres inconnues », bande décorative propre', () => {
  assert.equal(map.massif, undefined);
  assert.equal(ARKEN_V18_CONTINENT_DATA.massif, undefined);
  for (const f of ['src/map/arken-v18-continent-data.js', 'src/presentation/guide-input.js', 'src/presentation/alliances-view.js', 'src/presentation/tutorial.js', 'src/presentation/ui/map-view.js', 'v5.css'])
    assert.doesNotMatch(readFileSync(join(root, f), 'utf8'), /Monts du Cœur|massif-name/, f);
  // Plus grand que le disque de la V18.0 (~1 400 px de large) : il remplit le cadre, comme les « Terres inconnues ».
  const xs = map.provinces.flatMap(p => p.geometry.points.map(q => q[0])), ys = map.provinces.flatMap(p => p.geometry.points.map(q => q[1]));
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  assert.ok(w > 1500 && h > 1500, `continent jouable grand : ${w} × ${h}`);
  // Bande décorative : la carte des îles garde la sienne, le super-continent a d'autres formes.
  assert.equal(arkenV9Map.decor, undefined);
  assert.equal(map.decor.href, 'assets/continents-decor-continent.jpg');
  assert.ok(map.decor.labels.length >= 2);
  assert.ok(statSync(join(root, map.decor.href)).size > 50000);
  assert.ok(readFileSync(join(root, 'sw.js'), 'utf8').includes("'./assets/continents-decor-continent.jpg'"));
  assert.match(readFileSync(join(root, 'src/presentation/ui/map-view.js'), 'utf8'), /decorOf\(map\)/);
});

test('V18.1 : durées de marche cohérentes avec les distances, moyenne de 20 jours comme sur les îles', () => {
  const edges = map.provinces.flatMap(p => p.landConnections.filter(q => p.id < q).map(q => [p.id, q, marchDays(p.id, q)]));
  const days = edges.map(e => e[2]), mean = days.reduce((a, b) => a + b, 0) / days.length;
  assert.ok(mean >= 19 && mean <= 21, `moyenne ${mean}`);
  assert.ok(Math.min(...days) >= 15 && Math.max(...days) <= 30, days.join(' '));
  // Plus loin = plus long (à l'arrondi près).
  for (const [a, b, d] of edges) for (const [c, e, f] of edges) if (dist(a, b) > dist(c, e) * 1.15) assert.ok(d >= f, `${a}-${b} ${d} j / ${c}-${e} ${f} j`);
  assert.equal(map.landDistanceReference, CONTINENT_LAND_REFERENCE);
  assert.equal(CONTINENT_LAND_REFERENCE, ARKEN_V18_CONTINENT_DATA.landDistanceReference);
  // La carte des îles garde sa référence (aucune durée ne change sur les îles).
  assert.equal(arkenV9Map.landDistanceReference, undefined);
});

test('V18 : registre des cartes — deux cartes au menu, les îles par défaut, anciennes sauvegardes sur les îles', () => {
  // V22 : une 3e carte (la super-carte) s'ajoute après les deux premières, qui ne changent pas.
  assert.deepEqual(MAP_CHOICES.map(m => m.id).slice(0, 2), [ISLANDS_MAP_ID, CONTINENT_MAP_ID]);
  assert.equal(maps.DEFAULT_MAP_ID, ISLANDS_MAP_ID);
  assert.equal(mapById(CONTINENT_MAP_ID), continentMap);
  assert.equal(mapById(ISLANDS_MAP_ID), arkenV9Map);
  assert.ok(isKnownMapId(CONTINENT_MAP_ID) && isKnownMapId(ISLANDS_MAP_ID) && !isKnownMapId('arken-v1-original-map'));
  assert.equal(mapOfState({ mapId: 'arken-v9-leonardo' }), arkenV9Map);
  assert.equal(mapOfState({}), arkenV9Map);
  assert.equal(mapOfState({ mapId: CONTINENT_MAP_ID }), continentMap);
  // Liaison vivante : l'interface lit toujours la carte de la partie en cours.
  assert.equal(maps.map, arkenV9Map);
  setActiveMap(CONTINENT_MAP_ID); assert.equal(maps.map, continentMap);
  setActiveMap('inconnue'); assert.equal(maps.map, continentMap, 'un identifiant inconnu ne change rien');
  setActiveMap(ISLANDS_MAP_ID); assert.equal(maps.map, arkenV9Map);
  // Même cadre que la carte des îles : zoom, bouclage et fond de mer identiques.
  assert.deepEqual(continentMap.frame, arkenV9Map.frame);
});

test('V18 : nouvelle partie sur le super-continent — carte retenue dans la sauvegarde, capitales, aucun « bonus juste »', () => {
  const s = createRealtimeGame({ map, playerNationId: 'oroel', seed: 'v18-depart' });
  assert.equal(s.mapId, CONTINENT_MAP_ID);
  assert.ok(!hasMysteryIsland(s));
  assert.equal(Object.keys(s.provinces).length, 20);
  assert.deepEqual(Object.fromEntries(Object.entries(s.nations).map(([id, n]) => [id, n.capitalId])), { ...CAPITALS_CONTINENT });
  assert.equal(new Set(Object.values(s.nations).map(n => n.treasury)).size, 1, 'même trésor de départ pour tous');
  assert.ok(Object.values(s.provinces).every(p => !p.portSite));
  // Sauvegarde / reprise : la carte est gardée ; une ancienne sauvegarde (îles) reste sur les îles.
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.equal(back.mapId, CONTINENT_MAP_ID);
  assert.ok(!back.provinces.p21, 'pas d’île mystérieuse ajoutée au chargement');
  const old = createRealtimeGame({ map: arkenV9Map, playerNationId: 'oroel', seed: 'v18-ancienne' });
  const oldBack = decodeRealtimeSave(encodeSave(old)).state;
  assert.equal(oldBack.mapId, ISLANDS_MAP_ID);
  assert.equal(mapOfState(oldBack), arkenV9Map);
  assert.ok(oldBack.provinces.p21);
  // La carte des îles garde son « bonus juste » d'or (V17.17).
  assert.ok(old.nations.noireflamme.treasury > old.nations.valmorne.treasury);
});

test('V18 : bonus de nation — Oroël n’a pas de « Marins du Nord » sans mer, les îles inchangées', () => {
  const s = createRealtimeGame({ map, playerNationId: 'oroel', seed: 'v18-bonus' });
  assert.equal(nationBonusPct(s, 'oroel', 'naval'), 0);
  assert.equal(nationBonusPct(s, 'oroel', 'gold'), RULES.mapNationBonus[CONTINENT_MAP_ID].oroel.gold);
  assert.equal(nationBonusInfo('oroel', CONTINENT_MAP_ID).title, 'Fourrures du Nord');
  assert.doesNotMatch(nationBonusInfo('oroel', CONTINENT_MAP_ID).text, /navire/i);
  assert.equal(nationBonusInfo('oroel').title, 'Marins du Nord');
  assert.equal(nationBonusInfo('oroel', ISLANDS_MAP_ID).title, 'Marins du Nord');
  const i = createRealtimeGame({ map: arkenV9Map, playerNationId: 'oroel', seed: 'v18-bonus' });
  assert.equal(nationBonusPct(i, 'oroel', 'naval'), 10);
  for (const n of ['valmorne', 'roc-epine', 'noireflamme', 'aurel']) assert.deepEqual(nationBonusInfo(n, CONTINENT_MAP_ID), nationBonusInfo(n), n);
});

test('V18 : tout ce qui suppose la mer est refusé proprement — port, navire, bombardement, île, trajet par mer', () => {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v18-mer' });
  s.nations.valmorne.treasury = 2000;
  s.provinces.c01.buildings.factory = 1;
  assert.deepEqual(queueConstruction(s, { nationId: 'valmorne', provinceId: 'c01', type: 'port' }), { ok: false, error: NO_SEA_REFUSAL });
  assert.equal(recruitmentRefusal(s, { nationId: 'valmorne', provinceId: 'c01', type: 'warship' }), NO_SEA_REFUSAL);
  assert.equal(queueRecruitment(s, { nationId: 'valmorne', provinceId: 'c01', type: 'warship' }).ok, false);
  assert.equal(recruitmentRefusal(s, { nationId: 'valmorne', provinceId: 'c01', type: 'armor' }), null, 'les blindés restent possibles');
  for (const p of map.provinces) {
    assert.ok(legalDestinations(map, s, p.id).every(d => d.type !== 'sea'), p.id);
    assert.equal(bombardStatus(map, s, { nationId: p.initialOwner, fromId: p.id }).targets.length, 0, p.id);
  }
  assert.equal(helpRequestStatus(s, { from: 'valmorne', to: 'oroel', kind: 'island' }).ok, false);
  // Un ordre vers une province non voisine ne passe pas par la mer : refusé (il faut l'itinéraire terrestre).
  assert.equal(queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'c01', toId: 'c13', units: { infantry: 10 } }).ok, false);
  // Les îles gardent leurs refus d'avant (un point sans port n'a pas le message du super-continent).
  const i = createRealtimeGame({ map: arkenV9Map, playerNationId: 'valmorne', seed: 'v18-mer' });
  i.nations.valmorne.treasury = 2000;
  assert.notEqual(queueConstruction(i, { nationId: 'valmorne', provinceId: 'p01', type: 'port' }).error, NO_SEA_REFUSAL);
  assert.notEqual(recruitmentRefusal(i, { nationId: 'valmorne', provinceId: 'p01', type: 'warship' }), NO_SEA_REFUSAL);
});

test('V18 : ballon d’observation — il passe d’une nation voisine à l’autre par la terre', () => {
  // V18.1 : voisines selon la géographie (1 à 3).
  for (const n of NATIONS) assert.deepEqual(islandNeighbors(map, n), nationNeighbors(n), n);
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v18-ballon' });
  s.balloons = [{ id: 'b1', nationId: 'valmorne', over: 'valmorne', to: null, legTurns: 0 }];
  const dests = balloonDestinations(s, map, 'b1');
  assert.equal(dests.length, 4);
  assert.ok(dests.every(d => d.path.length >= 1 && d.path.length <= 4));
  // Îles : inchangé (voisines par la mer).
  assert.deepEqual(islandNeighbors(arkenV9Map, 'valmorne'), ['aurel', 'noireflamme', 'oroel', 'roc-epine']);
  assert.match(BALLOON_RULE_TEXT(true, true), /nation voisine/);
  assert.doesNotMatch(BALLOON_RULE_TEXT(true, true), /maritime|île/);
});

test('V18 : point de rassemblement d’une attaque commune — une province frontalière (pas de port)', () => {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v18-ralliement' });
  const rally = rallyPointFor(s, map, { requester: 'valmorne', ally: 'oroel', kind: 'attack', against: 'noireflamme' });
  assert.ok(rally, 'un point existe');
  assert.ok(['valmorne', 'oroel'].includes(s.provinces[rally].ownerId));
  assert.ok(def(rally).landConnections.some(id => s.provinces[id].ownerId === 'noireflamme'), `${rally} touche Noireflamme`);
});

test('V18 : les IA font toute la guerre par la terre (2 ans, 5 IA) — aucun port, aucun navire, aucun convoi', () => {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v18-ia-terre' });
  for (const n of NATIONS) s.controllers[n] = 'ai';
  let convoys = 0, marches = 0, wars = 0;
  for (let d = 0; d < 730 && !s.gameOver; d++) {
    advanceDay(s, map);
    convoys += (s.transports || []).length; marches += (s.marches || []).length;
    wars = Math.max(wars, (s.diplomacy.wars || []).filter(w => w.active !== false).length);
  }
  assert.equal(convoys, 0);
  assert.ok(marches > 0, 'des armées marchent');
  assert.ok(wars > 0, 'des guerres éclatent');
  for (const [id, p] of Object.entries(s.provinces)) { assert.equal(p.warships || 0, 0, id); assert.equal(p.buildings.port || 0, 0, id); }
  assert.ok(!(s.productionQueue || []).some(q => q.type === 'warship' || q.type === 'port'));
  assert.deepEqual(new Set(Object.keys(s.leaders).map(id => archetypeOf(s, id))).size, 4);
  assert.ok(!s.provinces.p21);
});

test('V18 : aides, introduction et tutoriel — rien sur les ports, les navires ou l’île sur le super-continent', () => {
  const guide = guideForMap(map);
  assert.equal(guideForMap(arkenV9Map), TUTORIAL_GUIDE, 'îles : aides inchangées');
  assert.ok(guide.some(x => x.id === 'continent'));
  assert.ok(!guide.some(x => x.id === 'maritime' || x.id === 'mystery'));
  for (const x of guide.filter(g => g.id !== 'continent')) assert.doesNotMatch(x.text, /navire|convoi|maritime|débarqu|île mystérieuse|⚓|en mer/i, x.id);
  assert.match(guide.find(g => g.id === 'continent').text, /sans port ni navire/);
  assert.equal(introParagraphs(false), INTRO_STORY.paragraphs);
  assert.ok(introParagraphs(true).some(p => /par la terre/.test(p)));
  assert.ok(!introParagraphs(true).some(p => /par-dessus la mer/.test(p)));
});

test('V18 : noms de nations — un nom par groupe de provinces reliées (super-continent)', () => {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v18-noms' });
  assert.equal(nationLabels(map, s).length, 5);
  // Valmorne prend la capitale d'Oroël et son flanc est (reliés entre eux, mais pas aux terres de Valmorne) : deux noms Valmorne,
  // chacun sur ses provinces (avant la V18, un seul nom au barycentre de toutes, tombé chez Oroël).
  const cap = CAPITALS_CONTINENT.oroel, flank = def(cap).landConnections.find(x => def(x).initialOwner === 'oroel' && x !== provincesOf('oroel')[3] && !def(x).landConnections.some(y => def(y).initialOwner === 'valmorne'));
  for (const id of [cap, flank]) s.provinces[id].ownerId = 'valmorne';
  const v = nationLabels(map, s).filter(l => l.nationId === 'valmorne');
  assert.equal(v.length, 2);
  assert.ok(v.some(l => l.provinceIds.includes(cap) && l.provinceIds.length === 2));
  // Sur les îles, rien ne change.
  const i = createRealtimeGame({ map: arkenV9Map, playerNationId: 'valmorne', seed: 'v18-noms' });
  assert.equal(nationLabels(arkenV9Map, i).length, 5);
});

test('V18 : image, modules et cache hors ligne', () => {
  const img = join(root, continentMap.image.href);
  assert.ok(existsSync(img));
  assert.ok(statSync(img).size < 600_000, 'image de poids raisonnable');
  const jpg = readFileSync(img);
  assert.equal(jpg[0], 0xff); assert.equal(jpg[1], 0xd8);
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  for (const p of [continentMap.image.href, ...MAP_MODULES_V18]) assert.ok(sw.includes(`'./${p}'`), p);
  // Le générateur et ses données sont dans le dépôt (la carte se refait à l'identique).
  assert.ok(existsSync(join(root, 'tools/carte/continent-v18.py')));
  assert.ok(existsSync(join(root, 'tools/carte/arken-v18-continent-carte.json')));
  // Menu : choix de la carte avant la partie.
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /id="mapChoices"/);
  assert.ok(html.indexOf('id="mapChoices"') < html.indexOf('id="nationChoices"'));
});

test('V18 : tutoriel — une étape « Deux cartes » présente le super-continent (V20 : le tutoriel se joue sur sa mini-carte)', async () => {
  const { TUTO_VERSION, createTutorialState } = await import('../src/presentation/tutorial.js');
  const { CONTINENT_GUIDE } = await import('../src/presentation/guide-input.js');
  const step = CONTINENT_GUIDE; // V18.3 : la bulle « continent » de la 1re partie sur le super-continent
  assert.ok(step);
  assert.match(step.title, /super-continent/);
  assert.match(step.text, /par la terre/);
  assert.ok(TUTO_VERSION >= 193);
  // V20 : le tutoriel a sa propre mini-carte (qui réunit les deux cartes : continent, Barbares, île et port).
  assert.equal(createTutorialState({ map: arkenV9Map }).mapId, 'arken-tuto');
  const src = readFileSync(join(root, 'src/presentation/ui/tutorials.js'), 'utf8');
  assert.match(src, /setActiveMap\(tutoMap\);[^\n]*\n(?:[^\n]*\n)?\s*setState\(saved\?hydrateState\(saved\):createTutorialState\(\{chapter\}\)\)/);
});

// --- V18 après la fusion de la V17.20 : parties de 20 ans, victoire en alliance et bilan de fin sur le super-continent ---
const ME20 = 'valmorne';
/** Partie figée sur le super-continent (les autres nations « humaines » ne décident rien), ou avec les IA demandées. */
function continentGame({ seed = 'v18-v1720', ais = [] } = {}) {
  const s = createRealtimeGame({ map, playerNationId: ME20, seed });
  for (const id of NATIONS) s.controllers[id] = id === ME20 ? 'human' : ais.includes(id) ? 'ai' : 'human';
  s.diplomacy.wars = [];
  return s;
}
const allyC = (s, a, b) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started: s.turn });
const eliminateC = (s, id, to = ME20) => { s.nations[id].eliminated = true; for (const p of Object.values(s.provinces)) if (p.ownerId === id) p.ownerId = to; };
function onlyAlliesC(allies, opts) {
  const s = continentGame(opts);
  for (const id of NATIONS) if (id !== ME20 && !allies.includes(id)) eliminateC(s, id);
  for (const a of allies) allyC(s, ME20, a);
  return s;
}
const untilDayC = (s, day) => { while (s.day < day && !s.gameOver && !E20.allianceVictoryPending(s)) advanceDay(s, map); };
const E20 = await import('../src/domain/game-engine.js');

test('V18 + V17.20 : partie de 20 ans sur le super-continent (fin le 31 décembre 2046) ; bilan de fin au chrono', async () => {
  const { endVerdict, endVerdictHtml } = await import('../src/presentation/ranking-view.js');
  const s = continentGame();
  assert.equal(E20.gameDaysOf(s), RULES.realtime.gameDays.normal);
  assert.equal(RULES.realtime.gameDays.normal, 7305);
  s.day = 7304; s.turn = E20.periodOfDay(7304);
  advanceDay(s, map); advanceDay(s, map);
  assert.equal(s.gameOver.reason, 'turn-limit'); assert.equal(s.gameOver.day, 7305);
  assert.equal(s.mapId, CONTINENT_MAP_ID, 'la partie reste sur le super-continent');
  const v = endVerdict(s.gameOver, { me: ME20 });
  assert.equal(v.id, 'clock'); assert.equal(v.year, 2046);
  assert.match(endVerdictHtml(s.gameOver, { me: ME20 }), /data-verdict="clock"/);
});

test('V18 + V17.20 : victoire en alliance sur le super-continent — le joueur et son allié voisin, 15 jours sans guerre → offre ; Terminer', async () => {
  const { endVerdict, realtimeEndKicker } = await import('../src/presentation/ranking-view.js');
  // Roc-Épine est voisine de Valmorne par la terre (flanc Boisclair c02 / flanc Ocrepierre c07).
  const s = onlyAlliesC(['roc-epine']);
  assert.ok(islandNeighbors(map, ME20).includes('roc-epine'));
  untilDayC(s, 15);
  assert.equal(E20.allianceVictoryPending(s), false, 'pas avant 15 jours');
  advanceDay(s, map);
  assert.equal(E20.allianceVictoryPending(s), true);
  assert.equal(s.endOffer.allianceOfferDay, 15);
  assert.deepEqual(E20.allianceGroup(s), ['roc-epine']);
  assert.equal(E20.peaceOfferPending(s), false, 'pas de paix générale en même temps');
  assert.deepEqual(E20.answerAllianceVictory(s, true), { ok: true, ended: true });
  assert.equal(s.gameOver.reason, 'alliance'); assert.equal(s.gameOver.winnerId, ME20); assert.deepEqual(s.gameOver.allies, ['roc-epine']);
  assert.equal(endVerdict(s.gameOver, { me: ME20 }).id, 'alliance');
  assert.match(realtimeEndKicker(s.gameOver), /VICTOIRE EN ALLIANCE$/);
  // Aucun port, aucun navire n'est apparu pendant ces jours.
  assert.ok(Object.values(s.provinces).every(p => !p.portSite));
});

test('V18 + V17.20 : super-continent — allié non voisin, Continuer, guerre qui remet à zéro, sauvegarde et reprise', () => {
  // Noireflamme ne touche pas Valmorne (il faut traverser Oroël) : la victoire en alliance ne dépend pas des frontières.
  const s = onlyAlliesC(['noireflamme']);
  assert.ok(!islandNeighbors(map, ME20).includes('noireflamme'));
  untilDayC(s, 10);
  s.diplomacy.wars.push({ participants: [ME20, 'noireflamme'], active: true, started: s.turn });
  advanceDay(s, map);
  assert.equal(s.endOffer.allianceSince, undefined, 'une guerre remet le compteur à zéro');
  s.diplomacy.wars = [];
  untilDayC(s, 60);
  assert.ok(E20.allianceVictoryPending(s));
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.equal(back.mapId, CONTINENT_MAP_ID); assert.equal(E20.allianceVictoryPending(back), true);
  E20.answerAllianceVictory(back, false);
  const again = decodeRealtimeSave(encodeSave(back)).state;
  assert.equal(again.mapId, CONTINENT_MAP_ID); assert.equal(again.endOffer.allianceDeclined, 'noireflamme');
  untilDayC(again, again.day + 60);
  assert.equal(E20.allianceVictoryPending(again), false, 'Continuer : la question ne revient pas avec le même allié');
  assert.equal(again.gameOver, undefined);
});

test('V18 + V17.20 : super-continent — un non-allié encore en jeu : jamais ; aucune victoire en alliance pour les IA', () => {
  const t = continentGame(); allyC(t, ME20, 'roc-epine'); eliminateC(t, 'oroel'); eliminateC(t, 'aurel');
  untilDayC(t, 60);
  assert.equal(E20.allianceVictoryPending(t), false); assert.equal(E20.allianceGroup(t), null);
  const ai = continentGame({ ais: NATIONS.filter(id => id !== ME20) }); ai.controllers[ME20] = 'ai';
  eliminateC(ai, 'oroel', 'aurel'); eliminateC(ai, 'noireflamme', 'aurel');
  allyC(ai, 'aurel', 'roc-epine'); allyC(ai, 'aurel', ME20); allyC(ai, ME20, 'roc-epine');
  for (let i = 0; i < 40; i++) { E20.dailyEnd(ai, []); ai.day++; }
  assert.equal(E20.allianceVictoryPending(ai), false); assert.equal(ai.gameOver, undefined);
});

test('V18 + V17.20 : super-continent — avec un vrai allié IA (Héros) qui joue par la terre, l\'offre arrive après 15 jours', () => {
  // Graine choisie pour que Roc-Épine ne soit pas un Traître (un Traître plus fort trahit pendant les 15 jours : voulu, V17.20).
  let s = null;
  for (let i = 0; i < 40 && !s; i++) {
    const t = onlyAlliesC(['roc-epine'], { seed: `v18-allie-${i}`, ais: ['roc-epine'] });
    if (archetypeOf(t, 'roc-epine') !== 'traitre') s = t;
  }
  assert.ok(s, 'une graine sans Traître');
  untilDayC(s, 40);
  assert.ok(E20.allianceVictoryPending(s), 'offre faite');
  assert.ok(s.endOffer.allianceOfferDay >= 15 && s.endOffer.allianceOfferDay <= 16);
  assert.ok(Object.values(s.provinces).every(p => !p.portSite), 'toujours aucun port');
});

test('V18 + V17.20 : aide « Fin de partie » et tutoriel à jour sur les deux cartes ; étape « Deux cartes » après « La fin de la partie »', async () => {
  const { TUTORIAL_TIPS, TUTO_VERSION } = await import('../src/presentation/tutorial.js');
  assert.ok(TUTO_VERSION >= 195, 'TUTO_VERSION montée (V18.1 : étape « Deux cartes » réécrite)');
  assert.ok(TUTORIAL_TIPS.fin, 'V18.3 : bulle contextuelle « fin »');
  assert.match(TUTORIAL_TIPS.fin.text, /tout le territoire/); // V20 + V19.6 : une phrase ; alliance et 20 ans dans l'aide ci-dessous
  for (const m of [arkenV9Map, continentMap]) {
    const end = guideForMap(m).find(x => x.id === 'endgame');
    assert.ok(end, m.id); assert.match(end.text, /20 ans/); assert.match(end.text, /victoire en alliance/);
  }
});

test('V18.1 : une sauvegarde de la V18.0 (ancienne forme du continent) se charge et se joue', () => {
  // Fabriquée avec le code de la V18.0.1 (Oroël, 2250e jour, une province déjà conquise, 3 armées en marche).
  const raw = readFileSync(join(root, 'tests/data/sauvegarde-v18-0-continent.json'), 'utf8');
  const { state: s } = decodeRealtimeSave(raw);
  assert.ok(s, 'chargée');
  assert.equal(s.mapId, CONTINENT_MAP_ID);
  assert.equal(mapOfState(s), continentMap);
  assert.deepEqual(Object.keys(s.provinces).sort(), map.provinces.map(p => p.id).sort(), 'mêmes identifiants c01…c20');
  assert.ok(s.marches.length > 0, 'armées en marche gardées');
  const owners = JSON.stringify(Object.values(s.provinces).map(p => p.ownerId));
  const day0 = s.day;
  for (let i = 0; i < 200 && !s.gameOver; i++) advanceDay(s, map);
  assert.ok(s.day >= day0 + 150, 'la partie avance');
  assert.ok(Object.values(s.provinces).every(p => Object.values(p.units).every(n => Number.isInteger(n) && n >= 0)));
  assert.ok(owners.length > 0);
  // Les marches d'avant (tracées sur l'ancienne forme) arrivent : aucune ne reste en retard.
  assert.ok((s.marches || []).every(m => m.arriveDay >= s.day), "aucune marche en retard");
  // Et on peut la resauvegarder.
  assert.equal(decodeRealtimeSave(encodeSave(s)).state.mapId, CONTINENT_MAP_ID);
});

test('V18.1 : bonus de position — propre au super-continent, ajouté au bonus de nation, lu par le moteur et affiché', async () => {
  const { positionBonusInfo, nationChoiceText } = await import('../src/domain/nations.js');
  const { recruitPreview, positionBonusTable } = await import('../src/domain/boosts.js');
  const table = RULES.mapPositionBonus[CONTINENT_MAP_ID];
  assert.ok(Object.keys(table).length >= 1, 'au moins une nation compensée');
  assert.deepEqual(positionBonusTable(ISLANDS_MAP_ID), {}, 'aucun bonus de position sur les îles');
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v18-1-position' });
  for (const n of NATIONS) {
    const own = RULES.mapNationBonus[CONTINENT_MAP_ID][n], pos = table[n] || {};
    for (const key of ['gold', 'recruit', 'build', 'fort']) assert.equal(nationBonusPct(s, n, key), (own[key] || 0) + (pos[key] || 0), `${n} ${key}`);
    for (const [, pct] of Object.entries(pos)) assert.ok(pct > 0 && pct <= 15, `${n} : modeste`);
    const info = positionBonusInfo(n, CONTINENT_MAP_ID);
    assert.equal(Boolean(info), Object.keys(pos).length > 0, n);
    if (info) {
      assert.ok(info.text.includes(`${Object.values(pos)[0]} %`), n);
      assert.ok(info.reason.length > 3, `${n} : la raison est dite`);
      assert.match(nationChoiceText(n, CONTINENT_MAP_ID), /Bonus de position/);
    } else assert.doesNotMatch(nationChoiceText(n, CONTINENT_MAP_ID), /Bonus de position/);
    assert.equal(positionBonusInfo(n, ISLANDS_MAP_ID), null);
    assert.doesNotMatch(nationChoiceText(n, ISLANDS_MAP_ID), /position/);
  }
  // Le moteur l'applique : recrutement d'infanterie d'une nation compensée par le recrutement.
  const rec = NATIONS.find(n => table[n]?.recruit);
  if (rec) {
    const pct = (RULES.mapNationBonus[CONTINENT_MAP_ID][rec].recruit || 0) + table[rec].recruit;
    assert.equal(recruitPreview(s, rec, 'infantry', 100), 100 + pct);
  }
  // Pas dans le tutoriel.
  const t = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'v18-1-tuto' }); t.tutorialMode = true;
  for (const n of NATIONS) assert.equal(nationBonusPct(t, n, 'recruit'), 0);
  // Affiché au menu et dans l'aide « Cette partie ».
  assert.match(readFileSync(join(root, 'src/presentation/ui/game-flow.js'), 'utf8'), /nationChoiceText\(n\.id,mapId\)/);
  assert.match(readFileSync(join(root, 'src/presentation/ui/turn-flow.js'), 'utf8'), /positionBonusInfo\(state\.playerNationId,state\.mapId\)/);
});

test('V18.1 : équité mesurée — le tableau d’équilibre de la batterie (joueur + 4 IA) est gardé et serré', () => {
  // tools/v18/resultats-v18.1.json : batterie V17.9b --carte=continent, joueur offensif + 4 IA, 300 parties, réglage final.
  const all = JSON.parse(readFileSync(join(root, 'tools/v18/resultats-v18.1.json'), 'utf8'));
  const fin = all.final;
  assert.ok(fin, 'mesure finale enregistrée');
  assert.equal(fin.carte, CONTINENT_MAP_ID);
  assert.ok(fin.parties >= 200);
  assert.equal(fin.erreurs, 0);
  const pct = Object.values(fin.vainqueurParNationPct);
  assert.equal(pct.length, 5);
  assert.ok(Math.max(...pct) - Math.min(...pct) <= 10, `écart des victoires par nation : ${pct.join(' / ')}`);
  // Le joueur ne gagne ni ne perd systématiquement.
  assert.ok(fin.bilanJoueur.defaite < 30 && fin.bilanJoueur.chronoGagne < 70, JSON.stringify(fin.bilanJoueur));
  // Le réglage mesuré est bien celui du jeu.
  assert.deepEqual(fin.bonusDePosition, RULES.mapPositionBonus[CONTINENT_MAP_ID]);
});

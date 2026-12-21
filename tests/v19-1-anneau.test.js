// V19.1 — L'anneau des Terres sauvages (docs/V19.1-cahier-des-charges.md) : 6 bandes barbares longues et étroites autour du
// continent (toutes les nations au contact), garnisons 250 / une place forte à 500, sauvegardes V19 sur leur carte, et
// « pas de victoire tant qu'il reste des Barbares » (5 capitales, dernière nation, victoire en alliance ; joueur et IA).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { validateMapDefinition } from '../src/map/validate-map.js';
import { CONTINENT_MAP_ID, ISLANDS_MAP_ID, continentMapV19, continentMapV191, mapById, mapOfState, newGameMap } from '../src/map/maps.js';
import { continentMap } from '../src/map/arken-v18-continent.js';
import { barbarianProvinces, barbariansLeft, troopCount } from '../src/domain/barbarians.js';
import { barbarianDay, hordeEncounters } from '../src/domain/realtime/invasions.js';
import { createMarch } from '../src/domain/realtime/marches.js';
import { legacyForce } from '../src/domain/combat.js';
import { aiBarbarianAttacks, mustSubdueBarbarians } from '../src/domain/engine/ai-barbarians.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { barbarianEventText, barbarianHelpText } from '../src/domain/barbarian-texts.js';
import { barbarianSheetView } from '../src/presentation/barbarians-view.js';
import { guideForMap } from '../src/presentation/guide-input.js';
import { nationLabels } from '../src/presentation/map-am3-view.js';
import { realtimeEndWhy } from '../src/presentation/ranking-view.js';
import { introParagraphs } from '../src/presentation/alliances-view.js';
import { TUTORIAL_TIPS } from '../src/presentation/tutorial.js';
import { eventBanners } from '../src/presentation/realtime-view.js';
import { root } from './helpers/sources.js';

const map = continentMapV191, B = RULES.realtime.barbarians;
const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const WILD = ['b01', 'b02', 'b03', 'b04', 'b05', 'b06'];
const read = f => readFileSync(join(root, f), 'utf8');
const def = id => map.provinces.find(p => p.id === id);
const game = (seed = 'v191', difficulty = 'normal', nation = 'valmorne') => {
  const s = E.createRealtimeGame({ map, playerNationId: nation, seed, difficulty });
  for (const id of NATIONS) s.controllers[id] = 'ai';
  return s;
};
const area = pts => Math.abs(pts.reduce((s, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return s + x * v - u * y; }, 0) / 2);
const perimeter = pts => pts.reduce((s, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return s + Math.hypot(u - x, v - y); }, 0);
/** Donne toutes les capitales à `id` (les autres nations restent en vie avec leurs autres provinces). */
const takeCapitals = (s, id) => { for (const n of NATIONS) s.provinces[s.nations[n].capitalId].ownerId = id; };
const clearBarbarians = (s, id) => { for (const b of barbarianProvinces(s)) s.provinces[b].ownerId = id; };

test('V19.1 : carte — 26 provinces, 6 bandes b01…b06 sans propriétaire, une seule place forte, c01…c20 inchangées', () => {
  assert.deepEqual(validateMapDefinition(map).errors, []);
  assert.equal(map.id, CONTINENT_MAP_ID);
  assert.equal(map.mapVersion, 20);
  assert.equal(map.provinces.length, 26);
  assert.deepEqual(map.provinces.filter(p => p.wild).map(p => p.id), WILD);
  assert.ok(map.provinces.filter(p => p.wild).every(p => p.initialOwner === null));
  assert.equal(map.provinces.filter(p => p.stronghold).length, 1);
  for (const p of continentMap.provinces) {
    const q = def(p.id);
    assert.equal(q.initialOwner, p.initialOwner); assert.equal(q.name, p.name);
    assert.deepEqual(q.landConnections.filter(x => x.startsWith('c')), [...p.landConnections].sort(), `${p.id} : voisins du continent`);
  }
  assert.equal(map.image.href, 'assets/carte-arken-v191-sauvage.jpg');
  assert.equal(new Set(map.provinces.map(p => p.name)).size, 26, 'noms uniques');
  assert.equal(map.wild.ring, true);
});

test('V19.1 : chaque nation touche au moins une bande barbare ; chaque bande touche 1 à 3 provinces de nations', () => {
  for (const n of NATIONS) assert.ok(map.provinces.some(p => p.wild && p.landConnections.some(id => def(id).initialOwner === n)), `${n} touche les Barbares`);
  for (const id of WILD) {
    const nat = def(id).landConnections.filter(x => def(x).initialOwner);
    assert.ok(nat.length >= 1 && nat.length <= 3, `${id} : ${nat}`);
  }
  // Durées de marche : moyenne ~20 jours entre voisines (toutes les frontières).
  const days = map.provinces.flatMap(p => p.landConnections.filter(q => p.id < q).map(q => E.landTravelDays({ infantry: 1 }, map, p.id, q)));
  const avg = days.reduce((a, b) => a + b, 0) / days.length;
  assert.ok(avg >= 19 && avg <= 21, `moyenne ${avg}`);
});

test('V19.1 : bandes longues et étroites — largeur ≤ ~1/3 d’une province normale, longueur ≥ 5 × la largeur', () => {
  const provinceWidth = Math.sqrt(map.provinces.filter(p => !p.wild).reduce((n, p) => n + area(p.geometry.points), 0) / 20);
  for (const id of WILD) {
    const pts = def(id).geometry.points, a = area(pts), length = perimeter(pts) / 2, width = a / length;
    assert.ok(width <= .4 * provinceWidth, `${id} : largeur ${Math.round(width)} pour une province de ${Math.round(provinceWidth)}`);
    assert.ok(length >= 5 * width, `${id} : ${Math.round(length)} × ${Math.round(width)}`);
  }
});

test('V19.1 : registre — nouvelle partie = l’anneau (marqueur 20) ; partie V19 (marqueur 19) = carte V19 ; sans marqueur = V18.1', () => {
  assert.equal(newGameMap(CONTINENT_MAP_ID), continentMapV191);
  assert.equal(newGameMap(ISLANDS_MAP_ID), mapById(ISLANDS_MAP_ID));
  assert.equal(mapOfState({ mapId: CONTINENT_MAP_ID, mapVersion: 20 }), continentMapV191);
  assert.equal(mapOfState({ mapId: CONTINENT_MAP_ID, mapVersion: 19 }), continentMapV19);
  assert.equal(mapOfState({ mapId: CONTINENT_MAP_ID }), continentMap);
  assert.equal(mapOfState({ mapId: ISLANDS_MAP_ID, mapVersion: 20 }), mapById(ISLANDS_MAP_ID));
  const s = game();
  assert.equal(s.mapVersion, 20);
  assert.equal(mapOfState(s), continentMapV191);
});

test('V19.1 : garnisons — 250 par bande, 500 dans la place forte ; croissance, plafond et fertilité inchangés', () => {
  assert.equal(troopCount(B.garrison), 250); assert.equal(troopCount(B.stronghold), 500);
  assert.equal(B.growthPct, 10); assert.equal(B.growthCap, 2); assert.equal(B.foodFactor, 3);
  assert.equal(RULES.realtime.food.provinceDaily * B.foodFactor, 66);
  assert.equal(B.invasion.minTroops, 250);
  const s = game();
  assert.deepEqual(s.barbarians.wild, WILD);
  assert.equal(s.barbarians.strongholds.length, 1);
  for (const id of WILD) assert.equal(troopCount(s.provinces[id].units), def(id).stronghold ? 500 : 250);
  const easy = game('v191', 'facile');
  assert.equal(troopCount(easy.provinces.b02.units), Math.round(B.garrison.infantry * .7) + Math.round(B.garrison.cavalry * .7));
});

test('V19.1 : une vraie sauvegarde V19.0.0 (12 provinces, garnisons 400 / 800) continue sur la carte V19, sans rien perdre', () => {
  const text = read('tests/data/sauvegarde-v19-0-sauvage.json');
  const s = decodeRealtimeSave(text).state;
  assert.equal(s.mapVersion, 19);
  const m = mapOfState(s);
  assert.equal(m, continentMapV19);
  assert.equal(Object.keys(s.barbarians.lands).length, 12);
  assert.equal(troopCount(s.barbarians.lands.b01), 400); // garnison de départ gardée dans la sauvegarde
  assert.equal(s.barbarians.strongholds.length, 3);
  const before = troopCount(s.provinces[s.barbarians.strongholds[0]].units);
  assert.ok(before >= 800);
  E.advanceDays(s, m, 400);
  assert.equal(s.mapVersion, 19);
  assert.ok(Object.keys(s.provinces).filter(id => id.startsWith('b')).length === 12);
  // La croissance continue de partir de la garnison de départ enregistrée (400), pas des 250 de la V19.1.
  assert.ok(troopCount(s.provinces[s.barbarians.strongholds[0]].units) >= before || s.provinces[s.barbarians.strongholds[0]].ownerId);
  assert.equal(guideForMap(m).find(x => x.id === 'barbares').text, barbarianHelpText(continentMapV19));
  assert.match(barbarianHelpText(continentMapV19), /12 provinces/);
});

// V19.6 : la victoire solo demande tout le territoire (terres barbares comprises) ; le message de la V19.1 devient
// « Il reste N provinces à conquérir » ('victory-remaining') pour la victoire solo.
const takeAll = (s, id) => { for (const p of Object.keys(s.provinces)) s.provinces[p].ownerId = id; for (const n of NATIONS) if (n !== id) s.nations[n].eliminated = true; };
test('V19.1 (V19.6) : pas de victoire avec les 5 capitales ; message une fois par changement ; victoire quand tout est pris', () => {
  const s = game('capitales');
  takeCapitals(s, 'valmorne');
  assert.equal(E.capitalsVictor(s), 'valmorne');
  assert.equal(E.dailyEnd(s, []), null);
  assert.equal(s.gameOver, undefined);
  const notes = () => s.events.filter(e => e.type === 'victory-remaining');
  assert.equal(notes().length, 1);
  assert.equal(notes()[0].why, 'capitals'); assert.equal(notes()[0].barbarians, 6); assert.ok(notes()[0].provinceIds.includes('b06'));
  E.dailyEnd(s, []); E.dailyEnd(s, []);
  assert.equal(notes().length, 1, 'pas de répétition tant que rien ne change');
  takeAll(s, 'valmorne'); s.provinces.b06.ownerId = null;
  assert.equal(E.dailyEnd(s, []), null);
  assert.equal(notes().length, 2); assert.equal(notes()[1].left, 1);
  assert.deepEqual(E.barbariansBlockingVictory(s, 'valmorne'), ['b06']);
  assert.deepEqual(E.barbariansBlockingVictory(s, 'oroel'), []);
  s.provinces.b06.ownerId = 'valmorne';
  const go = E.dailyEnd(s, []);
  assert.equal(go.reason, 'conquest'); assert.equal(go.winnerId, 'valmorne'); assert.equal(go.barbariansSubdued, true);
  assert.match(realtimeEndWhy(go, { me: 'valmorne', name: id => id }), /terres barbares comprises/);
});

test('V19.1 (V19.6) : une province reprise par une invasion compte aussi (à reprendre)', () => {
  const s = game('reprise');
  takeAll(s, 'valmorne');
  s.provinces.c06.ownerId = null; s.barbarians.lands.c06 = { infantry: 112, cavalry: 13, armor: 0, artillery: 0 };
  assert.equal(barbariansLeft(s), 1);
  assert.equal(E.dailyEnd(s, []), null);
  assert.deepEqual(s.events.filter(e => e.type === 'victory-remaining').at(-1).provinceIds, ['c06']);
});

test('V19.1 (V19.6) : dernière nation debout — pas de victoire tant qu’il reste des Barbares (IA comprise)', () => {
  const s = game('derniere');
  for (const id of Object.keys(s.provinces)) if (s.provinces[id].ownerId) s.provinces[id].ownerId = 'oroel';
  for (const n of NATIONS) if (n !== 'oroel') s.nations[n].eliminated = true;
  assert.equal(E.dailyEnd(s, []), null);
  assert.equal(s.events.filter(e => e.type === 'victory-remaining').at(-1).nationId, 'oroel');
  assert.ok(mustSubdueBarbarians(s, 'oroel'));
  clearBarbarians(s, 'oroel');
  const go = E.dailyEnd(s, []);
  assert.ok(go && go.reason === 'conquest' && go.winnerId === 'oroel');
});

test('V19.1 : victoire en alliance — pas d’offre tant qu’il reste des Barbares, puis offre après 15 jours calmes', () => {
  const s = game('alliance');
  s.controllers.valmorne = 'human';
  for (const n of ['roc-epine', 'oroel', 'aurel']) s.nations[n].eliminated = true;
  for (const id of Object.keys(s.provinces)) if (s.provinces[id].ownerId && !['valmorne', 'noireflamme'].includes(s.provinces[id].ownerId)) s.provinces[id].ownerId = 'valmorne';
  s.diplomacy.treaties.push({ id: 't-test', type: 'alliance', parties: ['valmorne', 'noireflamme'], active: true, startTurn: s.turn });
  assert.deepEqual(E.allianceGroup(s), ['noireflamme']);
  for (let i = 0; i < 30; i++) { s.day++; E.dailyEnd(s, []); }
  assert.equal(E.allianceVictoryPending(s), false);
  const note = s.events.filter(e => e.type === 'barbarian-remaining');
  assert.equal(note.length, 1); assert.equal(note[0].why, 'alliance'); assert.equal(note[0].nationId, 'valmorne');
  assert.ok(mustSubdueBarbarians(s, 'valmorne') && mustSubdueBarbarians(s, 'noireflamme'), 'le joueur et son allié vont soumettre les Barbares');
  const t = barbarianEventText(note[0], 'valmorne', id => id, id => def(id)?.name || id);
  assert.match(t.short, /Il reste 6 terres barbares à soumettre pour gagner/);
  assert.match(t.text, /Vous et vos alliés êtes les seuls survivants/);
  clearBarbarians(s, 'valmorne');
  for (let i = 0; i < 16; i++) { s.day++; E.dailyEnd(s, []); }
  assert.equal(E.allianceVictoryPending(s), true);
});

test('V19.1 (V19.6) : îles et parties V18.1 — 5 capitales ne suffisent plus non plus ; tout le territoire = victoire', () => {
  const isl = E.createRealtimeGame({ map: mapById(ISLANDS_MAP_ID), playerNationId: 'valmorne', seed: 'iles' });
  takeCapitals(isl, 'aurel');
  assert.equal(E.dailyEnd(isl, []), null);
  const island = Object.keys(isl.provinces).find(id => isl.provinces[id].ownerId == null);
  for (const id of Object.keys(isl.provinces)) if (id !== island) isl.provinces[id].ownerId = 'aurel';
  assert.equal(E.dailyEnd(isl, []).reason, 'conquest', 'l’île mystérieuse n’est pas exigée');
  const old = decodeRealtimeSave(read('tests/data/sauvegarde-v18-0-continent.json')).state;
  takeCapitals(old, 'oroel');
  assert.equal(E.dailyEnd(old, []), null);
  for (const id of Object.keys(old.provinces)) old.provinces[id].ownerId = 'oroel';
  assert.equal(E.dailyEnd(old, []).reason, 'conquest');
  assert.ok(!old.events.some(e => e.type === 'barbarian-remaining'));
});

test('V19.1 (V19.6) : la règle vaut aussi pour une partie V19 déjà commencée', () => {
  const s = decodeRealtimeSave(read('tests/data/sauvegarde-v19-0-sauvage.json')).state;
  takeCapitals(s, 'aurel');
  assert.equal(E.dailyEnd(s, []), null);
  assert.equal(s.events.at(-1).type, 'victory-remaining');
  assert.ok(s.events.at(-1).barbarians >= 1);
  // Sauvegarde relue avec la mémoire du message : pas de nouveau message.
  const copy = decodeRealtimeSave(encodeSave(s)).state, n = copy.events.length;
  E.dailyEnd(copy, []);
  assert.equal(copy.events.length, n);
});

test('V19.1 : plus aucune terre barbare → plus d’invasion (ni préavis ni horde)', () => {
  const s = game('plus-de-source');
  for (const id of ['c01', 'c02', 'c03', 'c04', 'c09']) s.provinces[id].ownerId = 'roc-epine';
  clearBarbarians(s, 'oroel');
  s.barbarians.nextDay = 40;
  for (let d = 1; d <= 900; d++) { s.day = d; barbarianDay(s, map, new Set(), d); }
  assert.equal(s.barbarians.notice, null); assert.equal(s.barbarians.invasion, null);
  assert.ok(!s.events.some(e => e.type === 'barbarian-notice' || e.type === 'barbarian-invasion'));
});

test('V19.1 : IA — une nation qui tient les 5 capitales attaque les Barbares même en Conquérant, quota atteint', () => {
  const s = game('ia-finit');
  takeCapitals(s, 'roc-epine');
  assert.ok(mustSubdueBarbarians(s, 'roc-epine'));
  assert.ok(!mustSubdueBarbarians(s, 'oroel'));
  const from = def('b03').landConnections.find(id => s.provinces[id].ownerId === 'roc-epine') || def('b04').landConnections.find(id => s.provinces[id].ownerId === 'roc-epine');
  s.provinces[from].units.infantry += 3000;
  assert.equal(aiBarbarianAttacks(s, map, 'roc-epine', { nature: 'conquerant', arch: 'conquerant', launched: 5, quota: 1 }), 0, 'sans victoire retenue : quota');
  assert.equal(aiBarbarianAttacks(s, map, 'roc-epine', { nature: 'conquerant', arch: 'conquerant', launched: 5, quota: 1, finishing: true }), 1);
  const o = s.orders.find(x => x.kind === 'move' && x.nationId === 'roc-epine' && WILD.includes(x.toId));
  assert.ok(o, 'ordre contre une terre barbare');
  assert.ok(E.combatValue({ units: o.units }) >= B.ai.margin * E.combatValue({ units: s.provinces[o.toId].units }), 'toujours 1,5 × la garnison');
  // Planificateur complet : la décision de l'IA envoie bien une armée sur une terre barbare.
  const t = game('ia-finit-2');
  takeCapitals(t, 'roc-epine');
  t.provinces.c06.units.infantry += 4000; t.provinces.c08.units.infantry += 4000;
  E.planAIOrders(t, map, { only: 'roc-epine' });
  assert.ok(t.orders.some(x => x.kind === 'move' && x.nationId === 'roc-epine' && (WILD.includes(x.toId) || WILD.includes(x.finalId))));
});

test('V19.1 : textes — aide, bulle, introduction, fiche, bandeau, noms de bandes sur la carte', () => {
  const s = game('textes');
  const help = guideForMap(map).find(x => x.id === 'barbares').text;
  assert.equal(help, barbarianHelpText(map));
  assert.match(help, /tout autour du continent, 6 longues Terres sauvages/);
  assert.match(help, /environ 250 guerriers \(500 dans la place forte\)/);
  assert.match(help, /Pour gagner seul, il faut tout le territoire, terres barbares comprises/); // V19.6
  assert.match(help, /66 vivres/);
  assert.match(guideForMap(map).find(x => x.id === 'endgame').text, /terres barbares/); // V19.6
  assert.doesNotMatch(guideForMap(continentMap).find(x => x.id === 'endgame').text, /barbare/);
  assert.match(TUTORIAL_TIPS.barbares.text, /toutes les soumettre/);
  assert.match(introParagraphs(true, true).join(' '), /Tout autour/);
  const v = barbarianSheetView(s, map, WILD.find(id => !def(id).stronghold), () => ({}));
  assert.ok(v.chips.some(c => /environ 250/.test(c)));
  assert.ok(v.chips.some(c => /encore 6 terres barbares/.test(c))); // V19.6
  const strong = s.barbarians.strongholds[0];
  assert.ok(barbarianSheetView(s, map, strong, () => ({})).chips.some(c => /Place forte barbare : garnison d’environ 500/.test(c)));
  const banners = eventBanners([{ type: 'barbarian-remaining', nationId: 'oroel', why: 'capitals', left: 2, provinceIds: ['b01', 'b02'], day: 900, public: true }], 'valmorne', { nation: id => id, province: id => def(id)?.name || id });
  assert.equal(banners.length, 1); assert.equal(banners[0].action.provinceId, 'b01');
  const labels = nationLabels(map, s).filter(l => l.nationId === 'barbares');
  assert.equal(labels.length, 6, 'un nom par bande');
  assert.ok(labels.every(l => l.text === 'TERRES SAUVAGES' && Math.abs(l.angle) <= 90));
});

test('V19.1 : la horde en marche combat les armées de sa cible qu’elle croise (pas les neutres), combat symétrique, une fois', () => {
  const setup = () => {
    const s = game('croise');
    const from = 'b02', to = def(from).landConnections.find(id => def(id).initialOwner === 'noireflamme');
    s.day = 900;
    s.barbarians.invasion = { id: 'h9', n: 9, targetId: 'noireflamme', units: { infantry: 600, cavalry: 100, armor: 0, artillery: 0 }, warships: 0, wounds: {}, phase: 'march',
      fromId: from, toId: to, startDay: 900, departDay: 900, arriveDay: 920, endDay: 1265, assaults: 0, nextAssaultDay: null, taken: [], start: 700 };
    s.barbarians.history.push({ n: 9, id: 'h9', day: 900, targetId: 'noireflamme', taken: [], outcome: null, endDay: null });
    return { s, from, to };
  };
  // Armée de la cible qui part attaquer la terre barbare par la même route, en sens opposé : elles se croisent à mi-chemin.
  const { s, from, to } = setup();
  const army = createMarch(s, { nationId: 'noireflamme', fromId: to, toId: from, force: legacyForce({ units: { infantry: 300 } }), map, startDay: 900, days: 20 });
  // Armée neutre (Oroël, ni cible ni alliée) sur la même route : rien.
  const neutral = createMarch(s, { nationId: 'oroel', fromId: to, toId: from, force: legacyForce({ units: { infantry: 300 } }), map, startDay: 900, days: 20 });
  let fights = [];
  for (let d = 900; d < 915; d++) { s.day = d; hordeEncounters(s, map, d); }
  fights = s.events.filter(e => e.type === 'barbarian-field-battle');
  assert.equal(fights.length, 1, 'un seul combat, contre la cible');
  assert.equal(fights[0].nationId, 'noireflamme');
  assert.ok(fights[0].attackerLosses > 0 && fights[0].defenderLosses > 0, 'pertes des deux côtés');
  assert.ok(troopCount(s.barbarians.invasion.units) < 700);
  assert.equal(troopCount(neutral.units), 300, 'le neutre passe sans combat');
  assert.ok(!s.marches.includes(army) || troopCount(army.units) < 300);
  assert.match(barbarianEventText(fights[0], 'noireflamme', id => id, id => def(id)?.name || id).short, /croise votre armée/);
  // Un allié de la cible est combattu aussi ; une horde anéantie met fin à l'invasion.
  const t = setup().s;
  t.diplomacy.treaties.push({ id: 't-allie', type: 'alliance', parties: ['noireflamme', 'oroel'], active: true, startTurn: t.turn });
  t.barbarians.invasion.units = { infantry: 20, cavalry: 0, armor: 0, artillery: 0 };
  createMarch(t, { nationId: 'oroel', fromId: to, toId: from, force: legacyForce({ units: { infantry: 900 } }), map, startDay: 900, days: 20 });
  for (let d = 900; d < 915 && t.barbarians.invasion; d++) { t.day = d; hordeEncounters(t, map, d); }
  assert.equal(t.barbarians.invasion, null, 'horde anéantie');
  assert.equal(t.barbarians.history.at(-1).outcome, 'destroyed');
  assert.ok(t.events.some(e => e.type === 'barbarian-field-battle' && e.nationId === 'oroel'));
});

test('V19.1 (relecture V19.0.1) : fenêtres barbare et alerte — le geste retour ferme et relance le temps ; aides de la mer à jour', async () => {
  const ui = read('src/presentation/ui/realtime-ui.js');
  const warn = ui.slice(ui.indexOf('function barbarianWarning'), ui.indexOf('function askSeaContact'));
  assert.match(warn, /d\.oncancel = e => \{ e\.preventDefault\(\); close\(\); \}/, 'retour Android = fermer + relancer le temps');
  const note = ui.slice(ui.indexOf('function openNote'), ui.indexOf('function drawAlerts'));
  assert.match(note, /d\.oncancel = e => \{ e\.preventDefault\(\); d\.close\(\); \}/);
  const { TUTORIAL_GUIDE } = await import('../src/presentation/guide-input.js');
  const sea = TUTORIAL_GUIDE.find(x => x.id === 'maritime').text;

  assert.match(sea, /intercepté par un port ne se défend pas/); // l'interception par un port seulement (en pleine mer : « Rencontres en mer »)
  assert.doesNotMatch(read('src/presentation/ui/province-sheet.js'), /ne peut pas se défendre s’il est intercepté/);
});

test('V19.1 (relecture V19.0.1) : l’IA estime une garnison barbare à sa valeur réelle, pas à un vieux souvenir d’assaut', async () => {
  const { aiAttackSlice } = await import('../src/domain/engine/ai.js');
  const s = game('souvenir');
  const id = WILD.find(x => !def(x).stronghold), from = def(id).landConnections.find(x => def(x).initialOwner);
  const owner = def(from).initialOwner;
  s.provinces[from].units.infantry += 900;
  const fresh = aiAttackSlice(s, map, owner, from, id, 1.5, 'land');
  assert.ok(fresh, 'attaque possible contre 250 guerriers');
  // Souvenir (sans expiration en temps réel) d'une garnison énorme : ignoré pour une province barbare.
  ((s.ai ||= {}).seenGarrisons ||= {})[owner] = { [id]: { turn: s.turn, owner: null, units: { infantry: 50000, cavalry: 0, armor: 0, artillery: 0 } } };
  assert.deepEqual(aiAttackSlice(s, map, owner, from, id, 1.5, 'land'), fresh);
});

test('V19.1 : nouveaux fichiers en cache hors ligne', () => {
  const sw = read('sw.js');
  for (const f of ['assets/carte-arken-v191-sauvage.jpg', 'src/map/arken-v191-continent.js', 'src/map/arken-v191-continent-data.js']) assert.ok(sw.includes(`'./${f}'`), f);
});

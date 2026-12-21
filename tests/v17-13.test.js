// V17.13 — retours de bêta de Jack du 30/11/2026 : glisser qui dézoome, dirigeants qui ne changent pas d'une partie à l'autre,
// déplacement en un seul ordre, attaque commune avec un allié (point de rassemblement), issue probable d'une attaque,
// continents décoratifs. docs/V17-cahier-des-charges.md « V17.13 ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { RULES } from '../src/domain/constants.js';
import { ARCHETYPES, assignLeaders, leadersSnapshot } from '../src/domain/leaders.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDay, executePendingOrders } from '../src/domain/realtime/day.js';
import { continueRoute, planItinerary, queueRouteOrder, reachableProvinces, STOPOVER_DAYS } from '../src/domain/realtime/itinerary.js';
import { attackForecast, jointAllies, ralliesOf, rallyPointFor } from '../src/domain/realtime/joint.js';
import { queueHelpRequest } from '../src/domain/alliances.js';
import { buildPermanentJournal, journalEntry } from '../src/domain/engine/journal.js';
import { WRAP_OCEAN } from '../src/presentation/map-am3-view.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const AI = ['roc-epine', 'noireflamme', 'oroel', 'aurel'];
/** Partie temps réel : le joueur dirige Valmorne ; les autres nations ne donnent aucun ordre (passives) sauf `active`. */
function game(seed = 'v17-13', active = []) {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed });
  for (const id of AI) s.controllers[id] = active.includes(id) ? 'ai' : 'human';
  return s;
}
const ally = (s, a, b) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started: s.turn });
const days = (s, n) => { for (let i = 0; i < n && !s.gameOver; i++) advanceDay(s, map); };

// --- 1. Glisser qui dézoomait -------------------------------------------------------------------------------------------
test('V17.13 : un doigt « fantôme » ne transforme plus un glisser en pincement (liste vidée au premier doigt, lever lu sur la page)', () => {
  const app = read('app.js');
  assert.match(app, /isPrimary/);
  assert.match(app, /if\(freshPointers\(event\)\)\{pointers\.clear\(\)/);
  assert.match(app, /window\.addEventListener\(type,event=>\{if\(pointers\.has\(event\.pointerId\)\)endPointer\(event\);\},true\)/);
});

// --- 2. Dirigeants ------------------------------------------------------------------------------------------------------
test('V17.13 : une nation ne garde jamais le caractère de la partie précédente (500 parties d’affilée)', () => {
  let prev = null, kept = 0;
  const counts = Object.fromEntries(AI.map(id => [id, {}]));
  for (let k = 0; k < 500; k++) {
    const L = assignLeaders(`arken-${(1e12 + k * 7919).toString(36)}`, AI, prev);
    const snap = Object.fromEntries(Object.entries(L).map(([id, l]) => [id, l.archetype]));
    assert.deepEqual(Object.values(snap).sort(), [...ARCHETYPES].sort());
    if (prev) for (const id of AI) if (prev[id] === snap[id]) kept++;
    for (const id of AI) counts[id][snap[id]] = (counts[id][snap[id]] || 0) + 1;
    prev = snap;
  }
  assert.equal(kept, 0);
  for (const id of AI) for (const a of ARCHETYPES) assert.ok(counts[id][a] > 70, `${id} ${a} ${counts[id][a]}`); // chaque nation a tous les caractères
});
test('V17.13 : sans partie précédente, tirage inchangé ; le joueur qui change de nation reste servi', () => {
  const s1 = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'graine-x' });
  assert.deepEqual(assignLeaders('graine-x', AI), s1.leaders);
  const prev = leadersSnapshot(s1);
  const s2 = createRealtimeGame({ map, playerNationId: 'oroel', seed: 'graine-y', previousLeaders: prev });
  for (const [id, l] of Object.entries(s2.leaders)) if (prev[id]) assert.notEqual(l.archetype, prev[id], id);
  assert.match(read('src/presentation/ui/game-flow.js'), /previousLeaders=lastLeaders\(\)/);
  assert.match(read('src/presentation/ui/game-flow.js'), /rememberLeaders\(state\)/);
});

// --- 3. Itinéraires -----------------------------------------------------------------------------------------------------
test('V17.13 : itinéraire le plus rapide par ses provinces et celles d’un allié ; la dernière étape peut être hostile', () => {
  const s = game();
  const p = planItinerary(map, s, 'valmorne', 'p01', 'p04');
  assert.equal(p.path[0], 'p01'); assert.equal(p.path.at(-1), 'p04'); assert.equal(p.legs.length, 2);
  assert.equal(p.days, p.legs.reduce((n, l) => n + l.days, 0) + STOPOVER_DAYS);
  const isle = planItinerary(map, s, 'valmorne', 'p01', 'p21');
  assert.deepEqual(isle.legs.map(l => l.type), ['land', 'sea']);
  // V17.15 : un port par nation, relié à tous les autres. Sans alliance, on ne traverse pas Oroël : rien au-delà de son port.
  const reach = reachableProvinces(map, s, 'valmorne', 'p01');
  for (const id of ['p07', 'p09', 'p13', 'p19', 'p21']) assert.ok(reach.has(id), id);
  assert.ok(!reach.has('p14') && !reach.has('p16'));
  // Avec l'alliance, l'intérieur d'Oroël devient atteignable en un ordre (escale à Glacenoire).
  ally(s, 'valmorne', 'oroel');
  assert.ok(reachableProvinces(map, s, 'valmorne', 'p01').has('p16'));
  const far = planItinerary(map, s, 'valmorne', 'p01', 'p15');
  assert.deepEqual(far.path, ['p01', 'p03', 'p13', 'p15'], JSON.stringify(far?.path));
  assert.ok(!reachableProvinces(map, s, 'valmorne', 'p01').has('p10')); // au-delà d'une province ennemie : non
  assert.equal(planItinerary(map, s, 'valmorne', 'p01', 'p01'), null);
});
test('V17.13 : un seul ordre jusqu’à l’île : marche, escale d’un jour, convoi, bataille à l’arrivée', () => {
  const s = game();
  const r = queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p01', toId: 'p21', units: { infantry: 100 } });
  assert.ok(r.ok, r.error);
  const o = s.orders.find(x => x.id === r.orderId);
  assert.equal(o.toId, r.plan.path[1]); assert.deepEqual(o.route, ['p21']); assert.equal(o.finalId, 'p21');
  executePendingOrders(s, map);
  assert.equal(s.marches[0].finalId, 'p21');
  let sailed = null, fought = null;
  for (let i = 0; i < 140 && !fought; i++) {
    advanceDay(s, map);
    sailed ||= (s.transports || []).find(t => t.nationId === 'valmorne' && t.toId === 'p21') && s.day;
    fought = s.events.find(e => e.type === 'assault' && e.provinceId === 'p21');
  }
  assert.ok(s.events.some(e => e.type === 'route-stopover' && e.finalId === 'p21'));
  assert.ok(sailed, 'le convoi est parti de lui-même');
  assert.ok(fought, 'la bataille a eu lieu sur l’île');
  assert.ok(Math.abs(fought.day - (1 + r.plan.days)) <= 2, `${fought.day} vs ${1 + r.plan.days}`);
});
test('V17.13 : étape intermédiaire qui n’est plus amie → l’armée s’arrête (jamais de guerre involontaire en chemin)', () => {
  const s = game();
  s.provinces.p02.units.infantry = 50;
  const o = continueRoute(s, map, { nationId: 'valmorne', route: ['p14', 'p13'], finalId: 'p13' }, 'p03', { units: { infantry: 50 } });
  assert.equal(o, null);
  assert.equal(s.events.at(-1).type, 'route-stopped');
  assert.match(journalEntry(s.events.at(-1), map, 'valmorne').text, /Itinéraire interrompu/);
});
test('V17.13 : navires de guerre : seulement par la mer ; refus clair sinon', () => {
  const s = game();
  s.provinces.p02.warships = 2;
  const r = queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p02', toId: 'p04', units: { infantry: 10 }, warships: 2 });
  assert.equal(r.ok, false); assert.match(r.error, /navires de guerre/);
});
test('V17.13 : une partie avec un itinéraire en cours se sauvegarde et se recharge', () => {
  const s = game();
  queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p01', toId: 'p21', units: { infantry: 60 } });
  executePendingOrders(s, map); days(s, 5);
  const back = decodeRealtimeSave(encodeSave(s));
  assert.deepEqual(back.state.marches[0].route, ['p21']);
});

// --- 4. Attaque commune et point de rassemblement ----------------------------------------------------------------------
function islandPact(archetype) {
  const s = game('v17-13-joint', ['roc-epine']);
  s.leaders['roc-epine'].archetype = archetype;
  ally(s, 'valmorne', 'roc-epine');
  assert.ok(queueHelpRequest(s, { from: 'valmorne', to: 'roc-epine', kind: 'island' }).ok);
  executePendingOrders(s, map);
  for (let i = 0; i < 12 && !(s.diplomacy.help || []).length; i++) advanceDay(s, map);
  return s;
}
test('V17.13 : « Prends l’île avec moi » accepté → point de rassemblement annoncé, l’allié y masse ses troupes', () => {
  const s = islandPact('conquerant');
  const pact = s.diplomacy.help[0];
  assert.equal(pact.kind, 'island');
  assert.ok(['p02', 'p03', 'p05', 'p07'].includes(pact.rally), pact.rally);
  assert.equal(rallyPointFor(s, map, pact), pact.rally);
  const ev = s.events.find(e => e.type === 'rally-set');
  assert.match(journalEntry(ev, map, 'valmorne').text, /Point de rassemblement avec Roc-Épine/);
  days(s, 50);
  assert.ok(ralliesOf(s, 'valmorne')[0].allyUnits > 0, 'troupes alliées au point de rassemblement');
});
test('V17.13 : l’allié part LE MÊME JOUR que le joueur vers l’île et débarque avec lui', () => {
  const s = islandPact('conquerant');
  days(s, 50);
  assert.equal(jointAllies(s, 'valmorne', 'p21').length, 1);
  const r = queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p21', units: { ...s.provinces.p03.units } });
  assert.ok(r.ok, r.error);
  executePendingOrders(s, map);
  const mine = s.transports.find(t => t.nationId === 'valmorne' && t.toId === 'p21'), theirs = s.transports.find(t => t.nationId === 'roc-epine' && t.toId === 'p21');
  assert.ok(mine && theirs, 'deux convois en route');
  assert.equal(theirs.arriveDay, mine.arriveDay);
  const launch = s.events.find(e => e.type === 'joint-launch');
  assert.match(journalEntry(launch, map, 'valmorne').text, /part avec vous/);
  // Pas de deuxième départ pour la même cible.
  queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p02', toId: 'p21', units: { infantry: 5 } });
  executePendingOrders(s, map);
  assert.equal(s.transports.filter(t => t.nationId === 'roc-epine' && t.toId === 'p21').length, 1);
});
test('V17.13 : le Traître annonce un point de rassemblement… et ne vient jamais', () => {
  const s = islandPact('traitre');
  assert.ok(s.diplomacy.help[0].fake && s.diplomacy.help[0].rally);
  days(s, 50);
  assert.equal(jointAllies(s, 'valmorne', 'p21').length, 0);
  queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p21', units: { ...s.provinces.p03.units } });
  executePendingOrders(s, map);
  assert.ok(!s.transports.some(t => t.nationId === 'roc-epine' && t.toId === 'p21'));
});

// --- 5. Issue probable --------------------------------------------------------------------------------------------------
test('V17.13 : issue probable — 1 300 fantassins contre la garnison de l’île (1 005 unités, dont 9 blindés d’élite en V19.5) : défaite', () => {
  const s = game();
  const lose = attackForecast(s, 'p21', [{ nationId: 'valmorne', force: { units: { infantry: 1300 } }, mode: 'landing' }]);
  assert.equal(lose.captured, false); assert.equal(lose.defenderUnits, 1005); // V19.5 (avant 1 014, dont 18 blindés)
  assert.ok(lose.defenderHp > lose.attackerHp);
  const win = attackForecast(s, 'p21', [{ nationId: 'valmorne', force: { units: { infantry: 1200, cavalry: 60, armor: 20, artillery: 20 } }, mode: 'landing' }]);
  assert.equal(win.captured, true);
  const ui = read('src/presentation/ui/province-sheet.js');
  assert.match(ui, /Issue probable aujourd’hui/);
  assert.match(ui, /provinceTroopView\(state,map,toId\)\.known/); // jamais d'information cachée
});

// --- 6. Continents décoratifs -------------------------------------------------------------------------------------------
test('V17.13 : continents décoratifs dans la bande d’océan, en cache hors ligne, jamais touchables', () => {
  const jpg = readFileSync(join(root, 'assets/continents-decor.jpg'));
  assert.ok(jpg.length > 30000 && jpg.length < 400000, `${jpg.length} octets`);
  // Dimensions JPEG (segment SOF) : même proportion que la bande d'océan (WRAP_OCEAN largeurs × hauteur de la carte).
  let i = 2, w = 0, h = 0;
  while (i < jpg.length) { const m = jpg[i + 1], len = jpg.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc2) { h = jpg.readUInt16BE(i + 5); w = jpg.readUInt16BE(i + 7); break; } i += 2 + len; }
  assert.ok(Math.abs(w / h - map.frame.width * WRAP_OCEAN / map.frame.height) < .01, `${w}×${h}`);
  assert.ok(read('sw.js').includes("'./assets/continents-decor.jpg'"));
  const view = read('src/presentation/ui/map-view.js');
  assert.match(view, /href: 'assets\/continents-decor\.jpg'/);
  assert.match(view, /Terres inconnues/);
  assert.match(read('v5.css'), /\.map-decor\{pointer-events:none\}/);
});
test('V17.13 : nouveaux modules en cache hors ligne', () => {
  const sw = read('sw.js');
  for (const f of ['itinerary', 'joint']) assert.ok(sw.includes(`'./src/domain/realtime/${f}.js'`), f);
});
test('V17.13 : interface — destinations lointaines vertes, itinéraire affiché, drapeau ⚑ du point de rassemblement', () => {
  const view = read('src/presentation/ui/map-view.js'), sheet = read('src/presentation/ui/province-sheet.js');
  assert.match(view, /export function moveDestinations/);
  assert.match(view, /if\(isTutorial\(state\)\)return new Set\(direct\)/); // le tutoriel garde les seules voisines
  assert.match(view, /world\.append\(rallyLayer\(\)\)/);
  assert.match(sheet, /Itinéraire en un seul ordre/);
  assert.match(sheet, /queueRouteOrder\(state,map,\{nationId:state\.playerNationId,fromId,toId,units,warships,allowWar:crossings\.length>0\}\)/); // V19.6 : traversées acceptées
  assert.match(sheet, /Point de rassemblement avec/);
});
test('V17.13 (relecture) : ordre du joueur annulé au départ (origine perdue) → l’allié ne part pas seul', () => {
  const s = islandPact('conquerant');
  days(s, 50);
  queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p21', units: { ...s.provinces.p03.units } });
  s.provinces.p03.ownerId = 'oroel';
  executePendingOrders(s, map);
  assert.ok(!s.transports.some(t => t.toId === 'p21'));
  assert.ok(!s.events.some(e => e.type === 'joint-launch'));
});
test('V17.13 (relecture) : départ commun une seule fois par engagement, jamais pour une « vague » d’un soldat', () => {
  const s = islandPact('conquerant');
  days(s, 50);
  queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p21', units: { infantry: 1 } });
  executePendingOrders(s, map);
  assert.ok(!s.events.some(e => e.type === 'joint-launch'));
  queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p21', units: { infantry: 30 } });
  executePendingOrders(s, map);
  assert.equal(s.events.filter(e => e.type === 'joint-launch').length, 1);
  assert.equal(ralliesOf(s, 'valmorne').length, 0); // drapeau retiré après le départ
  days(s, 100);
  queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p02', toId: 'p21', units: { infantry: 30 } });
  executePendingOrders(s, map);
  assert.equal(s.events.filter(e => e.type === 'joint-launch').length, 1);
});
test('V17.13 (relecture) : alliance rompue → plus de drapeau de rassemblement', () => {
  const s = islandPact('conquerant');
  assert.equal(ralliesOf(s, 'valmorne').length, 1);
  s.diplomacy.treaties.find(t => t.type === 'alliance').active = false;
  assert.equal(ralliesOf(s, 'valmorne').length, 0);
});

// V19.0.1 — Règle de Jack (14/12/2026) : « Lorsque des troupes ennemies se croisent, sur terre ou en mer, elles s'attaquent
// automatiquement, pas de bonus défensif pour personne. » + armées ennemies qui se croisaient à l'écran sans combat (bêta de
// Jack et d'un testeur) + 3 remarques de la relecture V19. Cahier : docs/V19.0.1-cahier-des-charges.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as islands } from '../src/map/arken-v9-map.js';
import { continentMapV19, mapById, CONTINENT_MAP_ID } from '../src/map/maps.js';
import * as E from '../src/domain/game-engine.js';
import { RULES } from '../src/domain/constants.js';
import { legacyForce, resolveBattle } from '../src/domain/combat.js';
import { marchEncounters } from '../src/domain/realtime/marches.js';
import { journalEntry } from '../src/domain/engine/journal.js';
import { provinceIntel, visibleProvinces } from '../src/domain/vision.js';
import { seaFatePopups } from '../src/presentation/alliances-view.js';
import { marchTokens } from '../src/presentation/realtime-view.js';
import { TUTORIAL_GUIDE, guideForMap } from '../src/presentation/guide-input.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const ME = 'valmorne', ROC = 'roc-epine', OROEL = 'oroel', NOIR = 'noireflamme';
const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const continent = mapById(CONTINENT_MAP_ID);
const war = (s, a, b) => s.diplomacy.wars.push({ participants: [a, b], active: true, started: s.turn });
const evs = (s, from, type) => s.events.slice(from).filter(e => e.type === type);
function game(map = islands, me = ME, seed = 'v19-0-1') {
  const s = E.createRealtimeGame({ map, playerNationId: me, seed });
  for (const id of NATIONS) s.controllers[id] = 'human'; // personne ne décide de lui-même
  return s;
}
const force = units => ({ infantry: 0, cavalry: 0, armor: 0, artillery: 0, ...units });
function march(s, map, { id, nationId, fromId, toId, units, start = s.day }) {
  const u = force(units), days = E.landTravelDays(u, map, fromId, toId);
  const m = { id, kind: 'land', nationId, fromId, toId, units: u, warships: 0, wounds: { infantry: 0, cavalry: 0, armor: 0, artillery: 0, warship: 0 },
    startDay: start, arriveDay: start + days, targetOwner: s.provinces[toId].ownerId, hostile: s.provinces[toId].ownerId !== nationId };
  (s.marches ||= []).push(m);
  return m;
}

// --- Terre : aucun avantage lié au rôle « attaquant » / « défenseur » ----------------------------------------------------------
test('V19.0.1 terre : SYMÉTRIE — mêmes forces, rôles inversés (ordre de tri) → pertes miroir, aucune forteresse', () => {
  const A = { infantry: 120, cavalry: 6, armor: 2, artillery: 1 }, B = { infantry: 90, cavalry: 10, armor: 1, artillery: 3 };
  const fight = (fromA, fromB) => {
    const s = game(continent, OROEL); war(s, OROEL, NOIR);
    s.provinces.c13.ownerId = OROEL; s.provinces.c14.ownerId = NOIR;
    s.provinces.c13.buildings.fort = 3; s.provinces.c14.buildings.fort = 3; // les forteresses ne jouent pas en rase campagne
    march(s, continent, { id: 'ma', nationId: OROEL, fromId: fromA, toId: fromB, units: A, start: s.day - 30 });
    march(s, continent, { id: 'mb', nationId: NOIR, fromId: fromB, toId: fromA, units: B, start: s.day - 30 });
    const ev = s.events.length;
    marchEncounters(s, s.day, continent);
    const [f] = evs(s, ev, 'field-battle');
    assert.ok(f, 'combat');
    return { f, a: s.marches.find(m => m.nationId === OROEL), b: s.marches.find(m => m.nationId === NOIR) };
  };
  const x = fight('c13', 'c14'), y = fight('c14', 'c13');
  assert.notEqual(x.f.attacker, y.f.attacker, 'les rôles du journal sont bien inversés');
  assert.deepEqual(x.f.lossesByNation, y.f.lossesByNation, 'pertes identiques quel que soit le rôle');
  assert.deepEqual([x.a?.units, x.a?.wounds, x.b?.units, x.b?.wounds], [y.a?.units, y.a?.wounds, y.b?.units, y.b?.wounds]);
  // Et forces identiques des deux côtés : pertes identiques des deux côtés.
  const s = game(continent, OROEL); war(s, OROEL, NOIR);
  s.provinces.c13.ownerId = OROEL; s.provinces.c14.ownerId = NOIR;
  march(s, continent, { id: 'ma', nationId: OROEL, fromId: 'c13', toId: 'c14', units: A, start: s.day - 30 });
  march(s, continent, { id: 'mb', nationId: NOIR, fromId: 'c14', toId: 'c13', units: A, start: s.day - 30 });
  const ev = s.events.length; marchEncounters(s, s.day, continent);
  const [f] = evs(s, ev, 'field-battle');
  assert.deepEqual(f.lossesByNation[OROEL], f.lossesByNation[NOIR]);
  assert.ok(f.attackerLosses > 0);
});

// --- Terre : les armées qui se croisent à l'écran se battent (cause réelle des bêtas) -------------------------------------------
test('V19.0.1 terre : routes qui se coupent (super-continent V19, vraies commandes) — icônes à 44 unités → combat (avant : rien)', () => {
  // Cas reproduit dans le vrai jeu (Playwright) : Noireflamme c14 → c16 le jour 1, Oroël c13 → c15 dix jours plus tard. Les
  // icônes se chevauchaient (44 unités de carte, une icône en fait 66) et passaient sans combat : rayon de contact 40.
  const s = game(continentMapV19, OROEL);
  for (const id of ['c13', 'c16']) s.provinces[id].ownerId = OROEL;
  for (const id of ['c14', 'c15']) s.provinces[id].ownerId = NOIR;
  war(s, OROEL, NOIR);
  s.provinces.c14.units.infantry += 200; s.provinces.c13.units.infantry += 200;
  assert.ok(E.queueMoveOrder(s, continentMapV19, { nationId: NOIR, fromId: 'c14', toId: 'c16', units: { infantry: 150 } }).ok);
  E.executePendingOrders(s, continentMapV19);
  E.advanceDays(s, continentMapV19, 10);
  assert.ok(E.queueMoveOrder(s, continentMapV19, { nationId: OROEL, fromId: 'c13', toId: 'c15', units: { infantry: 150 } }).ok);
  E.executePendingOrders(s, continentMapV19);
  const ev = s.events.length;
  // Distance des icônes affichées (même calcul que la carte) : elles se touchent.
  let min = Infinity;
  for (let i = 0; i < 16 && s.marches.length === 2; i++) {
    const t = marchTokens(s, continentMapV19, OROEL, visibleProvinces(s, continentMapV19, OROEL));
    if (t.length === 2) min = Math.min(min, Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y));
    E.advanceDay(s, continentMapV19);
  }
  assert.ok(min < 66, `icônes à ${min} unités`);
  assert.equal(evs(s, ev, 'field-battle').length, 1, 'les deux armées se battent');
});

test('V19.0.1 terre : contact dès que les icônes se touchent (rayon ≥ largeur d’une icône de la carte)', () => {
  const layer = read('src/presentation/ui/map-units-layer.js');
  const width = Number(/class: 'unit-body'/.test(layer) && /E\('rect', \{ x: -33, y: -25, width: (\d+), height: (\d+)[^}]*class: 'unit-body'/.exec(layer)?.[1]);
  assert.ok(width > 0, 'largeur de l’icône lue dans la couche des unités');
  assert.ok(RULES.realtime.battle.meet.radius >= width, `rayon ${RULES.realtime.battle.meet.radius} < icône ${width}`);
});

// --- Mer : les troupes embarquées se battent, sans bonus pour personne ------------------------------------------------------------
function crossing(s, { ships = 0, aUnits = { infantry: 40 }, bUnits = { infantry: 40 } } = {}) {
  s.provinces.p03.ownerId = ME; s.provinces.p07.ownerId = ROC;
  s.provinces.p03.warships = 5; s.provinces.p07.warships = 5;
  s.provinces.p03.units.infantry += 100; s.provinces.p07.units.infantry += 100;
  assert.ok(E.queueMoveOrder(s, islands, { nationId: ME, fromId: 'p03', toId: 'p07', units: aUnits, warships: ships }).ok);
  assert.ok(E.queueMoveOrder(s, islands, { nationId: ROC, fromId: 'p07', toId: 'p03', units: bUnits, warships: ships }).ok);
  E.executePendingOrders(s, islands);
  assert.equal(s.transports.length, 2);
}
test('V19.0.1 mer : deux convois ENNEMIS sans navire de guerre se battent (avant : « personne ne peut tirer »)', () => {
  const s = game(); war(s, ME, ROC); crossing(s);
  const ev = s.events.length;
  E.advanceDays(s, islands, Math.ceil(s.transports[0].turns / 2) + 2);
  const [f] = evs(s, ev, 'interception');
  assert.ok(f, 'combat en mer');
  assert.equal(f.kind, 'sea'); assert.equal(f.boarding, true);
  assert.equal(evs(s, ev, 'sea-crossing').length, 0, 'plus de croisement sans combat');
  assert.ok(f.lossesByNation[ME].infantry > 0 && f.lossesByNation[ROC].infantry > 0, 'des pertes des deux côtés');
  assert.deepEqual(f.lossesByNation[ME], f.lossesByNation[ROC], 'mêmes forces : mêmes pertes');
  const j = journalEntry(f, islands, ME);
  assert.match(j.text, /^Combat en pleine mer : les troupes embarquées de .* se sont affrontées .*sans navire de guerre ni bonus pour personne/);
});

test('V19.0.1 mer : SYMÉTRIE du combat entre convois — « le mieux armé est l’agresseur » ne donne aucun avantage', () => {
  const A = legacyForce({ units: { infantry: 80, cavalry: 4, armor: 1 }, warships: 2 }), B = legacyForce({ units: { infantry: 60, artillery: 2 }, warships: 3 });
  for (const troopsAtSea of [true, false]) {
    const ab = resolveBattle({ defender: B, attackers: [{ id: 'a', force: A }], naval: true, troopsAtSea });
    const ba = resolveBattle({ defender: A, attackers: [{ id: 'b', force: B }], naval: true, troopsAtSea });
    assert.deepEqual(ab.attackers[0].lossesByType, ba.defenderLossesByType, `A perd la même chose (troupes à bord : ${troopsAtSea})`);
    assert.deepEqual(ab.defenderLossesByType, ba.attackers[0].lossesByType, `B aussi (troupes à bord : ${troopsAtSea})`);
    assert.deepEqual(ab.defender, ba.attackers[0].force);
  }
  // Les troupes à bord ne tirent que sur les troupes d'en face (pas sur les navires), à 100 %, cargaison × convoyVulnerability des deux côtés.
  const troops = legacyForce({ units: { infantry: 100 } }), fleet = legacyForce({ units: {}, warships: 2 });
  const r = resolveBattle({ defender: fleet, attackers: [{ id: 't', force: troops }], naval: true, troopsAtSea: true });
  assert.equal(r.defenderHpLost, 0, 'des fantassins ne coulent pas un navire');
  const t1 = resolveBattle({ defender: troops, attackers: [{ id: 't', force: troops }], naval: true, troopsAtSea: true, passes: 1 });
  const expected = 100 * RULES.combat.units.infantry.damage * RULES.combat.convoyVulnerability;
  assert.ok(Math.abs(t1.defenderHpLost - expected) <= 10, `${t1.defenderHpLost} PV ≈ ${expected}`);
});

test('V19.0.1 mer : convois escortés — les troupes à bord se battent aussi ; navires et troupes, mêmes règles des deux côtés', () => {
  const s = game(); war(s, ME, ROC); crossing(s, { ships: 1, aUnits: { infantry: 60 }, bUnits: { infantry: 60 } });
  const ev = s.events.length;
  E.advanceDays(s, islands, Math.ceil(s.transports[0].turns / 2) + 2);
  const [f] = evs(s, ev, 'interception');
  assert.ok(f && !f.boarding, 'combat naval ordinaire (navires présents)');
  assert.deepEqual(f.lossesByNation[ME], f.lossesByNation[ROC], 'mêmes forces : mêmes pertes, quel que soit « l’agresseur »');
});

test('V19.0.1 mer : « Engager le combat » entre neutres sans navire → vrai combat (avant : guerre sans combat)', () => {
  const s = game(); crossing(s);
  E.advanceDays(s, islands, Math.ceil(s.transports[0].turns / 2) + 5);
  const [c] = E.pendingSeaContacts(s);
  assert.ok(c, 'question « Engager le combat ? » toujours posée entre neutres');
  const ev = s.events.length, r = E.answerSeaContact(s, { contactId: c.id, engage: true });
  assert.ok(r.ok); assert.equal(r.battles, 1);
  const [f] = evs(s, ev, 'interception');
  assert.equal(f.boarding, true); assert.equal(f.attacker, ME);
  assert.equal(evs(s, ev, 'sea-crossing').length, 0);
  const html = read('src/presentation/ui/sea-contact-ui.js');
  assert.doesNotMatch(html, /personne ne pourrait tirer|aucun navire de guerre : pas de combat/);
});

test('V19.0.1 mer : inchangé — interception par la flotte d’un port, alliés, IA neutres, tour par tour', () => {
  // Port : la flotte à quai n'a pas de troupes à bord ; les fantassins du convoi ne peuvent rien contre elle.
  const s = game(); war(s, ME, ROC);
  s.provinces.p03.ownerId = ME; s.provinces.p07.ownerId = ROC;
  s.provinces.p07.buildings.port = 1; s.provinces.p07.warships = 2; s.provinces.p03.units.infantry += 100;
  assert.ok(E.queueMoveOrder(s, islands, { nationId: ME, fromId: 'p03', toId: 'p07', units: { infantry: 80 } }).ok);
  E.executePendingOrders(s, islands);
  const ev = s.events.length; E.advanceDays(s, islands, s.transports[0].turns);
  const port = evs(s, ev, 'interception').find(e => e.kind === 'port');
  assert.ok(port, 'interception par le port');
  assert.equal(port.attackerLosses, 0, 'la flotte du port ne perd rien contre des troupes sans escorte');
  assert.equal(port.boarding, undefined);
  // Tour par tour (ancien mode, empreintes figées) : deux convois ennemis sans navire ne se battent toujours pas.
  assert.match(read('src/domain/engine/convoys.js'), /state\.mode !== 'realtime' && !x\.warships && !y\.warships\) continue/);
});

test('V19.0.1 : aide du jeu et fenêtre « convoi coulé » à jour', () => {
  const help = TUTORIAL_GUIDE.find(x => x.id === 'seaclash');
  assert.ok(help && help.text.length <= 280);
  assert.match(help.text, /se battent toujours, sans bonus pour personne/);
  assert.match(help.text, /même sans navire de guerre/);
  assert.equal(guideForMap(continent).some(x => x.id === 'seaclash'), false, 'pas de mer sur le super-continent');
  const names = { nation: id => id, province: id => id };
  const [p] = seaFatePopups([{ type: 'interception', kind: 'sea', boarding: true, attacker: ME, defender: ROC, attackerDestroyed: true, convoyDestroyed: false,
    provinceId: 'p07', fromId: 'p03', toId: 'p07', lossesByNation: { [ME]: { infantry: 40 } } }], ME, names);
  assert.ok(p, 'le joueur « attaquant » coulé est prévenu aussi');
  assert.match(p.text, /troupes à bord se sont battues/);
  assert.match(p.tip, /sans bonus pour personne/);
});

// --- Remarques de la relecture V19 -------------------------------------------------------------------------------------------
test('V19.0.1 : préavis barbare dans sa propre fenêtre — n’écrase plus une alerte ouverte (#noteDialog)', () => {
  const html = read('index.html'), ui = read('src/presentation/ui/realtime-ui.js');
  assert.match(html, /<dialog id="barbarianDialog"[^>]*>.*id="barbarianText".*id="barbarianClose".*id="barbarianGo"/);
  assert.match(html, /<dialog id="noteDialog"/);
  const body = ui.slice(ui.indexOf('function barbarianWarning'), ui.indexOf('function askSeaContact'));
  assert.ok(body.includes("$('#barbarianDialog')"));
  assert.doesNotMatch(body, /#note(Dialog|Text|Kicker|Go|Close)/);
  assert.match(read('v5.css'), /#barbarianDialog/);
});

test('V19.0.1 : vision — une armée qui marche vers une province barbare n’est plus vue de tous ; la garnison reste connue', () => {
  const s = E.createRealtimeGame({ map: continentMapV19, playerNationId: ME, seed: 'v1901-vision' });
  for (const id of NATIONS) s.controllers[id] = 'human';
  const wild = continentMapV19.provinces.find(p => p.wild && p.landConnections.some(x => s.provinces[x]?.ownerId === OROEL));
  const from = wild.landConnections.find(x => s.provinces[x]?.ownerId === OROEL);
  const seen = visibleProvinces(s, continentMapV19, ME);
  assert.equal(seen.has(from), false, 'Valmorne ne voit pas la province d’Oroël');
  assert.equal(seen.has(wild.id) && !continentMapV19.provinces.find(p => p.id === wild.id).landConnections.some(x => s.provinces[x]?.ownerId === ME), false);
  assert.ok(provinceIntel(s, continentMapV19, ME, wild.id, seen).troopsKnown, 'garnison barbare connue (pastille)');
  march(s, continentMapV19, { id: 'mw', nationId: OROEL, fromId: from, toId: wild.id, units: { infantry: 100 } });
  const tokens = marchTokens(s, continentMapV19, ME, visibleProvinces(s, continentMapV19, ME));
  assert.equal(tokens.some(t => t.id === 'mw'), wild.landConnections.some(x => s.provinces[x]?.ownerId === ME), 'cachée sauf si la province barbare touche Valmorne');
});

test('V19.0.1 : commentaires et cahier V19 alignés sur les chiffres finaux', () => {
  const head = read('src/domain/realtime/invasions.js').split('\n').slice(0, 15).join('\n');
  assert.match(head, /1,35 × la 2e/); assert.match(head, /40 %/);
  assert.doesNotMatch(head, /1,25|50 % de la valeur/);
  assert.equal(RULES.realtime.barbarians.invasion.dominance, 1.35); assert.equal(RULES.realtime.barbarians.invasion.share.normal, .4);
  assert.doesNotMatch(read('src/presentation/map-am3-view.js'), /≈600/);
  const doc = read('docs/V19-barbares-cahier-des-charges.md');
  for (const h of ['## 2. Garnisons', '## 4. Les invasions barbares']) assert.match(doc.slice(doc.indexOf(h), doc.indexOf(h) + 260), /voir « Réalisé »/);
});

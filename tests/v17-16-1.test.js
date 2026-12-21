// V17.16.1 — Aide alliée bloquée (« mission d'aide ») et trahison des troupes stationnées.
// Retour de bêta (30/11/2026, 20 h 58) : « un allié m'a envoyé des troupes par la mer ; elles sont arrivées puis reparties
// instantanément ». Décisions de Jack : verrou symétrique de RULES.realtime.helpMission.days jours (21 h 02) ; une guerre entre
// l'invité et l'hôte fait attaquer les troupes stationnées sur place (21 h 12). docs/V17-cahier-des-charges.md, V17.16.1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import { RULES, LAND_UNIT_TYPES } from '../src/domain/constants.js';
import { createRealtimeGame } from '../src/domain/realtime/create.js';
import { advanceDay, executePendingOrders } from '../src/domain/realtime/day.js';
import { queueHelpRequest } from '../src/domain/alliances.js';
import { queueMoveOrder } from '../src/domain/engine/orders.js';
import { queueDiplomaticOrder } from '../src/domain/engine/diplomacy.js';
import { recallStationed } from '../src/domain/engine/ai-help.js';
import { addStationed, stationedAt } from '../src/domain/passage.js';
import { homeDanger, lockDaysLeft, lockedAt, missionOf, noteAidArrivals, startMission, syncHelpMissions } from '../src/domain/realtime/help-missions.js';
import { queueRouteOrder } from '../src/domain/realtime/itinerary.js';
import { journalEntry } from '../src/domain/engine/journal.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { root } from './helpers/sources.js';

const read = f => readFileSync(join(root, f), 'utf8');
const H = RULES.realtime.helpMission;
const AI = ['roc-epine', 'noireflamme', 'oroel', 'aurel'];
const land = f => LAND_UNIT_TYPES.reduce((n, k) => n + (f?.units?.[k] || 0), 0);
/** Partie temps réel, joueur Valmorne ; seules les nations de `active` jouent (les autres restent passives). */
function game(seed = 'v17-16-1', active = []) {
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed });
  for (const id of AI) s.controllers[id] = active.includes(id) ? 'ai' : 'human';
  return s;
}
const ally = (s, a, b) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started: s.turn });
const days = (s, n) => { for (let i = 0; i < n && !s.gameOver; i++) advanceDay(s, map); };
/** Toutes les troupes terrestres d'une nation : provinces, stationnées, en marche, en mer, en bataille. */
function troopsOf(s, id) {
  let n = 0;
  for (const p of Object.values(s.provinces)) if (p.ownerId === id) n += land(p);
  for (const e of s.stationed || []) if (e.nationId === id) n += land(e);
  for (const m of s.marches || []) if (m.nationId === id) n += land(m);
  for (const t of s.transports || []) if (t.nationId === id) n += land(t);
  for (const b of s.battles || []) for (const e of b.attackers) if (e.nationId === id) n += land(e);
  return n;
}
/** Troupes de Valmorne posées chez Roc-Épine (p07) avec leur mission, comme après une arrivée. */
function playerAidAt(s, units = { infantry: 30 }) {
  ally(s, 'valmorne', 'roc-epine');
  addStationed(s, 'valmorne', 'p07', { units });
  const from = s.events.length;
  s.events.push({ turn: s.turn, type: 'movement', nationId: 'valmorne', fromId: 'p03', toId: 'p07', amount: land({ units }), passage: true, target: 'roc-epine' });
  noteAidArrivals(s, from);
  return missionOf(s, 'valmorne', 'roc-epine');
}

// --- 1. Le bug : l'aide arrivait puis repartait aussitôt --------------------------------------------------------------
test('V17.16.1 (bug reproduit puis corrigé) : l’aide d’une IA arrivée par la mer reste au moins 90 jours, puis rentre seule', () => {
  // Scénario du retour de bêta : Valmorne en guerre, Roc-Épine (allié IA) accepte « Défends-moi » et débarque à Port (p03).
  // Avant la V17.16.1 : arrivée le jour 57, rappel le jour 58 (recallStationed : « besoin chez elle » toujours vrai).
  // V19.5 : graine « k » (avec « d », la partie a changé avec les unités rééquilibrées : l'aide est détruite au combat à Port
  // avant la fin de sa mission — aucun départ, ce que vérifie aussi ce test).
  const s = createRealtimeGame({ map, playerNationId: 'valmorne', seed: 'k' });
  ally(s, 'valmorne', 'roc-epine');
  s.diplomacy.wars.push({ active: true, participants: ['noireflamme', 'valmorne'], started: s.turn });
  (s.ai.aggressions ||= []).push({ attacker: 'noireflamme', victim: 'valmorne', turn: s.turn });
  assert.ok(queueHelpRequest(s, { from: 'valmorne', to: 'roc-epine', kind: 'defend' }).ok);
  let arrived = null, left = null, lock = null;
  for (let d = 0; d < 400 && left === null; d++) {
    const from = s.events.length; advanceDay(s, map);
    for (const e of s.events.slice(from)) {
      if (e.type === 'aid-lock' && e.nationId === 'roc-epine' && e.target === 'valmorne' && arrived === null) { arrived = e.day; lock = e; }
      if (e.type === 'aid-leave' && e.nationId === 'roc-epine' && arrived !== null) left = e;
      if (arrived !== null && left === null && e.nationId === 'roc-epine' && (e.type === 'convoy-departed' || e.type === 'march-departed') && s.provinces[e.fromId]?.ownerId === 'valmorne' && !(s.events.slice(from).some(x => x.type === 'aid-leave')))
        assert.fail(`départ sans fin de mission le jour ${e.day}`);
    }
  }
  assert.ok(arrived, 'l’aide de Roc-Épine arrive');
  assert.equal(lock.days, H.days);
  assert.ok(left, 'elle finit par rentrer');
  assert.equal(left.reason, 'done');
  assert.ok(left.day - arrived >= H.days, `restée ${left.day - arrived} jours`);
  assert.ok(left.day - arrived <= H.maxDays, 'jamais plus que maxDays');
  const text = journalEntry(lock, map, 'valmorne').text;
  assert.match(text, /L’aide de Roc-Épine est arrivée à .+ resteront 90 jours/);
  assert.match(journalEntry(left, map, 'valmorne').text, /Fin de l’aide de Roc-Épine/);
});

test('V17.16.1 : 90 jours se justifient par les durées du jeu (mer 40-60 j, bataille 6 j, décision IA tous les 10 j)', () => {
  const D = RULES.realtime.durations;
  assert.deepEqual({ ...H }, { days: 90, extendDays: 30, maxDays: 180, cooldownDays: 30 });
  assert.ok(H.days >= D.farSea + RULES.realtime.battle.maxDays + RULES.realtime.ai.decisionEveryDays, 'couvre une traversée ennemie lancée à l’arrivée + une bataille + une décision');
  assert.ok(H.days < 2 * D.sea + D.farSea, 'moins qu’un aller-retour par mer + une traversée');
});

// --- 2. Retour anticipé : seulement en grand danger chez soi --------------------------------------------------------
test('V17.16.1 : l’IA ne rappelle son aide avant la fin que si SA capitale est en grand danger (journal)', () => {
  const s = game('danger', ['roc-epine']);
  ally(s, 'valmorne', 'roc-epine');
  addStationed(s, 'roc-epine', 'p03', { units: { infantry: 40 } });
  startMission(s, 'roc-epine', 'valmorne', 'p03', 40);
  const owned = map.provinces.filter(d => s.provinces[d.id].ownerId === 'roc-epine');
  // Pas de danger : rien ne part, et un ordre de retour est refusé (verrou).
  recallStationed(s, map, 'roc-epine', owned);
  assert.equal(s.orders.filter(o => o.nationId === 'roc-epine' && o.fromId === 'p03').length, 0);
  const refused = queueMoveOrder(s, map, { nationId: 'roc-epine', fromId: 'p03', toId: 'p07', units: { infantry: 40 } });
  assert.equal(refused.ok, false); assert.match(refused.error, /🔒 Aide bloquée/);
  // Une province ordinaire menacée ne suffit pas (p07, port de Roc-Épine).
  s.marches.push({ id: 'mx1', nationId: 'noireflamme', fromId: 'p09', toId: 'p07', units: { infantry: 900 }, warships: 0, wounds: {}, hostile: true, startDay: s.day, arriveDay: s.day + 5 });
  assert.equal(homeDanger(s, 'roc-epine'), null);
  recallStationed(s, map, 'roc-epine', owned);
  assert.equal(s.orders.filter(o => o.nationId === 'roc-epine' && o.fromId === 'p03').length, 0);
  // Sa capitale visée par une armée qu'elle ne tiendrait pas : retour anticipé, ligne au journal.
  s.marches.push({ id: 'mx2', nationId: 'noireflamme', fromId: 'p05', toId: 'p06', units: { infantry: 900 }, warships: 0, wounds: {}, hostile: true, startDay: s.day, arriveDay: s.day + 5 });
  assert.deepEqual(homeDanger(s, 'roc-epine'), { provinceId: 'p06' });
  recallStationed(s, map, 'roc-epine', owned);
  assert.equal(s.orders.filter(o => o.nationId === 'roc-epine' && o.fromId === 'p03').length, 1);
  const ev = s.events.find(e => e.type === 'aid-leave' && e.reason === 'danger');
  assert.ok(ev);
  assert.match(journalEntry(ev, map, 'valmorne').text, /Roc-Épine rappelle son aide avant la fin : .+ est en grand danger/);
});

test('V17.16.1 : une nation réduite à sa dernière province menacée peut aussi rappeler son aide', () => {
  const s = game('last', []);
  for (const id of ['p05', 'p07', 'p08']) s.provinces[id].ownerId = 'noireflamme';
  s.nations['roc-epine'].capitalId = 'p06';
  s.provinces.p06.units = { infantry: 5, cavalry: 0, armor: 0, artillery: 0 };
  s.marches.push({ id: 'mx3', nationId: 'noireflamme', fromId: 'p05', toId: 'p06', units: { infantry: 50 }, warships: 0, wounds: {}, hostile: true, startDay: s.day, arriveDay: s.day + 5 });
  assert.deepEqual(homeDanger(s, 'roc-epine'), { provinceId: 'p06' });
});

// --- 3. Fin de mission : prolongation tant que la guerre dure ------------------------------------------------------
test('V17.16.1 : verrou échu pendant la guerre contre l’agresseur → prolongé de 30 jours, jamais au-delà de 180 jours', () => {
  const s = game('extend', ['roc-epine']);
  ally(s, 'valmorne', 'roc-epine');
  s.diplomacy.wars.push({ active: true, participants: ['noireflamme', 'valmorne'], started: s.turn });
  addStationed(s, 'roc-epine', 'p03', { units: { infantry: 40 } });
  const m = startMission(s, 'roc-epine', 'valmorne', 'p03', 40);
  assert.deepEqual(m.against, ['noireflamme']);
  const ext = [], leave = [];
  for (let d = 0; d < 200; d++) { const f = s.events.length; advanceDay(s, map); for (const e of s.events.slice(f)) { if (e.type === 'aid-extend') ext.push(e); if (e.type === 'aid-leave') leave.push(e); } }
  assert.equal(ext.length, (H.maxDays - H.days) / H.extendDays);
  assert.ok(ext.every(e => e.against === 'noireflamme' && e.days === 30));
  assert.match(journalEntry(ext[0], map, 'valmorne').text, /Roc-Épine prolonge son aide de 30 jours : la guerre contre Noireflamme continue/);
  assert.equal(leave.length, 1); assert.equal(leave[0].reason, 'done'); assert.equal(leave[0].day, 1 + H.maxDays);
});

test('V17.16.1 : sans guerre, l’aide d’une IA rentre au jour exact de la fin, puis ne revient pas avant 30 jours', () => {
  const s = game('done', ['roc-epine']);
  ally(s, 'valmorne', 'roc-epine');
  addStationed(s, 'roc-epine', 'p03', { units: { infantry: 40 } });
  startMission(s, 'roc-epine', 'valmorne', 'p03', 40);
  const before = troopsOf(s, 'roc-epine');
  days(s, H.days - 1);
  assert.ok(stationedAt(s, 'p03', 'roc-epine'), 'encore là au jour 90');
  assert.equal(lockDaysLeft(s, 'roc-epine', 'valmorne'), 1);
  days(s, 1);
  assert.ok(stationedAt(s, 'p03', 'roc-epine'), 'encore là le dernier jour du verrou');
  days(s, 1);
  assert.ok(s.events.some(e => e.type === 'aid-leave' && e.reason === 'done' && e.day === 1 + H.days));
  assert.equal(missionOf(s, 'roc-epine', 'valmorne').leaving, true, 'mission « sur le retour »');
  assert.equal(lockDaysLeft(s, 'roc-epine', 'valmorne'), 0);
  assert.ok(troopsOf(s, 'roc-epine') >= before, 'aucune troupe perdue au retour');
  // Pendant 30 jours, même un engagement « Défends-moi » ne la renvoie pas (pas de va-et-vient).
  s.diplomacy.help = [{ ally: 'roc-epine', requester: 'valmorne', kind: 'defend', provinceId: 'p03', turn: s.turn, travel: 0, until: s.turn + 10 }];
  const sent = s.events.length;
  days(s, H.cooldownDays - 2);
  assert.equal(s.events.slice(sent).filter(e => e.nationId === 'roc-epine' && (e.type === 'convoy-departed' || e.type === 'march-departed') && e.toId === 'p03').length, 0);
  assert.equal(s.events.slice(sent).filter(e => e.type === 'aid-lock').length, 0, 'pas de nouveau verrou pendant le retour');
  days(s, 10);
  assert.equal(stationedAt(s, 'p03', 'roc-epine'), null, 'toutes rentrées');
});

// --- 4. L'aide du joueur : bloquée, jamais rapatriée automatiquement ------------------------------------------------
test('V17.16.1 : l’aide du joueur est bloquée 90 jours (rappel refusé), puis redevient libre sans jamais rentrer seule', () => {
  const s = game('joueur', ['roc-epine']);
  const m = playerAidAt(s);
  assert.equal(m.until, s.day + H.days);
  const lockEv = s.events.find(e => e.type === 'aid-lock' && e.nationId === 'valmorne');
  assert.match(journalEntry(lockEv, map, 'valmorne').text, /🔒 Vos 30 unités sont arrivées à .+ chez Roc-Épine : elles y restent bloquées 90 jours/);
  const r = queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p07', toId: 'p03', units: { infantry: 30 } });
  assert.equal(r.ok, false); assert.match(r.error, /restent chez Roc-Épine encore 90 jours/);
  // À l'intérieur des terres de l'allié : permis (l'IA avance son aide vers la province menacée).
  assert.ok(queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p07', toId: 'p06', units: { infantry: 1 } }).ok);
  s.orders = [];
  days(s, H.days + 40);
  assert.equal(stationedAt(s, 'p07', 'valmorne')?.units.infantry, 30, 'jamais rapatriée automatiquement');
  const unlock = s.events.find(e => e.type === 'aid-unlock');
  assert.ok(unlock);
  assert.match(journalEntry(unlock, map, 'valmorne').text, /ne sont plus bloquées : elles restent l’aider, ou vous les rapatriez quand vous voulez/);
  assert.equal(lockDaysLeft(s, 'valmorne', 'roc-epine'), 0);
  assert.ok(queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p07', toId: 'p03', units: { infantry: 30 } }).ok, 'rappel libre après le verrou');
  executePendingOrders(s, map);
  assert.equal(stationedAt(s, 'p07', 'valmorne'), null);
});

test('V17.16.1 : une nouvelle arrivée relance le compte ; une escale d’itinéraire ne bloque pas', () => {
  const s = game('relance', []);
  const m = playerAidAt(s);
  days(s, 50);
  const from = s.events.length;
  addStationed(s, 'valmorne', 'p07', { units: { infantry: 10 } });
  s.events.push({ turn: s.turn, type: 'movement', nationId: 'valmorne', fromId: 'p03', toId: 'p07', amount: 10, passage: true, target: 'roc-epine' });
  noteAidArrivals(s, from);
  assert.equal(m.until, s.day + H.days);
  // Escale : un ordre « stopover » part demain de la province → pas de verrou.
  const t = game('escale', []);
  ally(t, 'valmorne', 'roc-epine');
  addStationed(t, 'valmorne', 'p07', { units: { infantry: 10 } });
  t.orders.push({ id: 'o99', kind: 'move', status: 'pending', stopover: true, nationId: 'valmorne', fromId: 'p07', toId: 'p06', units: { infantry: 10 } });
  const f2 = t.events.length;
  t.events.push({ turn: t.turn, type: 'movement', nationId: 'valmorne', fromId: 'p03', toId: 'p07', amount: 10, passage: true, target: 'roc-epine' });
  noteAidArrivals(t, f2);
  assert.equal(missionOf(t, 'valmorne', 'roc-epine'), null);
});

test('V17.16.1 : vraie traversée du joueur → verrou à l’arrivée, troupes conservées', () => {
  const s = game('traversee', []);
  ally(s, 'valmorne', 'roc-epine');
  s.provinces.p03.units.infantry = 50;
  const before = troopsOf(s, 'valmorne');
  const r = queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p07', units: { infantry: 20 } });
  assert.ok(r.ok, r.error);
  for (let d = 0; d < 80 && !missionOf(s, 'valmorne', 'roc-epine'); d++) advanceDay(s, map);
  const m = missionOf(s, 'valmorne', 'roc-epine');
  assert.ok(m, 'mission créée à l’arrivée');
  assert.equal(stationedAt(s, 'p07', 'valmorne').units.infantry, 20);
  assert.equal(troopsOf(s, 'valmorne'), before, 'aucune troupe perdue ni dupliquée');
});

// --- 4 bis. Relecture : seules les troupes arrivées EN AIDE sont bloquées -----------------------------------------------
/** Valmorne (joueur) allié de Roc-Épine, 30 fantassins d'aide bloqués à Belrivage (p07) ; p08 donnée à `p08Owner`. */
function transitGame(p08Owner) {
  const s = game('transit', []);
  playerAidAt(s);
  s.provinces.p08.ownerId = p08Owner;
  if (p08Owner === 'noireflamme') { s.diplomacy.wars.push({ active: true, participants: ['valmorne', 'noireflamme'], started: 1 }); s.provinces.p08.units = { infantry: 2, cavalry: 0, armor: 0, artillery: 0 }; }
  s.provinces.p03.units.infantry = 60;
  return s;
}
test('V17.16.1 (relecture) : une armée qui traverse un allié où une aide est bloquée passe sans être bloquée ni relancer le verrou', () => {
  const s = transitGame('valmorne');
  const until = missionOf(s, 'valmorne', 'roc-epine').until, before = s.provinces.p08.units.infantry;
  const r = queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p08', units: { infantry: 20 } });
  assert.ok(r.ok, r.error); assert.deepEqual(r.plan.path, ['p03', 'p07', 'p06', 'p08']);
  const evs = [];
  for (let d = 0; d < 80; d++) { const f = s.events.length; advanceDay(s, map); evs.push(...s.events.slice(f)); }
  assert.equal(evs.filter(e => e.type === 'route-stopped').length, 0, 'aucune étape refusée');
  assert.equal(evs.filter(e => e.type === 'aid-lock').length, 0, 'aucun nouveau verrou');
  assert.equal(s.provinces.p08.units.infantry, before + 20, 'arrivée à destination');
  assert.equal(stationedAt(s, 'p07', 'valmorne').units.infantry, 30, 'l’aide reste');
  assert.equal(missionOf(s, 'valmorne', 'roc-epine').until, until, 'compte de l’aide d’origine inchangé');
  assert.equal(missionOf(s, 'valmorne', 'roc-epine').locked, 30);
});
test('V17.16.1 (relecture) : une attaque qui passe chez un allié avec une aide bloquée arrive jusqu’à l’ennemi', () => {
  const s = transitGame('noireflamme');
  const r = queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p08', units: { infantry: 40 } });
  assert.ok(r.ok, r.error);
  const evs = [];
  for (let d = 0; d < 90; d++) { const f = s.events.length; advanceDay(s, map); evs.push(...s.events.slice(f)); }
  assert.equal(evs.filter(e => e.type === 'route-stopped').length, 0);
  assert.equal(evs.filter(e => e.type === 'aid-lock').length, 0);
  assert.equal(s.provinces.p08.ownerId, 'valmorne', 'province ennemie prise');
  assert.equal(stationedAt(s, 'p07', 'valmorne').units.infantry, 30);
});
test('V17.16.1 (relecture 2) : l’aide bloquée qui marche chez l’allié ne fait pas retenir l’armée de passage (le verrou porte sur un nombre)', () => {
  const s = transitGame('valmorne');
  const before = s.provinces.p08.units.infantry;
  assert.ok(queueRouteOrder(s, map, { nationId: 'valmorne', fromId: 'p03', toId: 'p08', units: { infantry: 20 } }).ok);
  const evs = [];
  for (let d = 0; d < 90; d++) {
    if (s.day === 48) assert.ok(queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p07', toId: 'p05', units: { infantry: 30 } }).ok, 'aide déplacée chez l’allié');
    if (s.day === 50) assert.deepEqual(lockedAt(s, 'valmorne', 'roc-epine').locked <= 30, true);
    const f = s.events.length; advanceDay(s, map); evs.push(...s.events.slice(f));
  }
  assert.equal(evs.filter(e => e.type === 'route-stopped').length, 0, 'aucune étape refusée');
  assert.equal(evs.filter(e => e.type === 'aid-lock').length, 0);
  assert.equal(s.provinces.p08.units.infantry, before + 20, 'l’armée de passage arrive');
  assert.equal(stationedAt(s, 'p05', 'valmorne').units.infantry, 30, 'l’aide reste chez l’allié');
  // Toujours au moins le nombre promis : l'aide (30, à p05) ne peut pas sortir avant la fin.
  if (lockDaysLeft(s, 'valmorne', 'roc-epine')) assert.equal(queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p05', toId: 'p03', units: { infantry: 1 } }).ok, false);
});
test('V17.16.1 (relecture) : surplus libre, bloquées retenues ; déplacement interne sans relance ; plafond de 180 jours', () => {
  const s = game('surplus', []);
  playerAidAt(s);
  addStationed(s, 'valmorne', 'p07', { units: { infantry: 15 } }); // troupes en plus (venues sans verrou)
  assert.deepEqual(lockedAt(s, 'valmorne', 'roc-epine'), { locked: 30, free: 15 });
  assert.ok(queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p07', toId: 'p03', units: { infantry: 15 } }).ok, 'le surplus part');
  const r = queueMoveOrder(s, map, { nationId: 'valmorne', fromId: 'p07', toId: 'p03', units: { infantry: 1 } });
  assert.equal(r.ok, false); assert.match(r.error, /30 troupes restent chez Roc-Épine/);
  s.orders = [];
  // Déplacement d'une province de l'allié à une autre : ni relance ni verrou en plus.
  const m = missionOf(s, 'valmorne', 'roc-epine'), until = m.until;
  days(s, 20);
  addStationed(s, 'valmorne', 'p06', { units: { infantry: 5 } });
  let f = s.events.length;
  s.events.push({ turn: s.turn, type: 'movement', nationId: 'valmorne', fromId: 'p07', toId: 'p06', amount: 5, passage: true, target: 'roc-epine' });
  noteAidArrivals(s, f);
  assert.equal(m.until, until); assert.equal(m.locked, 30);
  // Plafond : nouvelles arrivées de l'extérieur, jamais au-delà de 180 jours après la première.
  for (let k = 0; k < 4; k++) {
    days(s, 60);
    addStationed(s, 'valmorne', 'p07', { units: { infantry: 1 } });
    f = s.events.length;
    s.events.push({ turn: s.turn, type: 'movement', nationId: 'valmorne', fromId: 'p03', toId: 'p07', amount: 1, passage: true, target: 'roc-epine' });
    noteAidArrivals(s, f);
    const mm = missionOf(s, 'valmorne', 'roc-epine');
    if (mm) assert.ok(mm.until <= mm.start + H.maxDays, `verrou ${mm.until} > ${mm.start + H.maxDays}`);
  }
});
test('V17.16.1 (relecture) : une aide d’IA qui rentre par une étape chez l’allié n’est jamais re-verrouillée', () => {
  const s = game('retour', ['roc-epine']);
  ally(s, 'valmorne', 'roc-epine');
  // Roc-Épine stationnée à Sylvaren (p02, intérieur de Valmorne) : elle doit d'abord marcher jusqu'au port (p03).
  addStationed(s, 'roc-epine', 'p02', { units: { infantry: 40 } });
  startMission(s, 'roc-epine', 'valmorne', 'p02', 40);
  const evs = [];
  for (let d = 0; d < H.days + 80; d++) { const f = s.events.length; advanceDay(s, map); evs.push(...s.events.slice(f)); }
  assert.equal(evs.filter(e => e.type === 'aid-lock').length, 0, 'aucun verrou au retour');
  assert.equal(evs.filter(e => e.type === 'aid-leave').length, 1);
  assert.equal(stationedAt(s, 'p02', 'roc-epine'), null); assert.equal(stationedAt(s, 'p03', 'roc-epine'), null);
});
test('V17.16.1 (relecture) : guerre déclarée à un invité sans aucune province → ses troupes stationnées sont perdues (journal)', () => {
  const s = game('sansprovince', []);
  playerAidAt(s, { infantry: 25 });
  for (const id of Object.keys(s.provinces)) if (s.provinces[id].ownerId === 'valmorne') s.provinces[id].ownerId = 'aurel';
  s.diplomacy.treaties = s.diplomacy.treaties.filter(t => t.type !== 'alliance');
  s.diplomacy.wars.push({ active: true, participants: ['valmorne', 'roc-epine'], started: s.turn });
  advanceDay(s, map);
  const lost = s.events.find(e => e.type === 'stationed-lost' && e.noHome);
  assert.ok(lost); assert.equal(lost.amount, 25);
  assert.equal((s.battles || []).filter(b => b.provinceId === 'p07').length, 0);
  assert.match(journalEntry(lost, map, 'valmorne').text, /sans aucune province où se replier, les 25 unités de Valmorne stationnées à .+ se dispersent/);
});

// --- 5. Exceptions : alliance rompue sans guerre, province conquise ------------------------------------------------
test('V17.16.1 : alliance rompue sans guerre pendant le verrou → les troupes rentrent (V17.19 : après le compte à rebours), mission retirée', () => {
  const s = game('rupture', []);
  playerAidAt(s);
  const before = troopsOf(s, 'valmorne');
  assert.ok(queueDiplomaticOrder(s, { nationId: 'valmorne', target: 'roc-epine', action: 'break' }).ok);
  executePendingOrders(s, map);
  // V17.19 (Jack, 01/12/2026) : ~10 secondes réelles (10 jours en ×1) avant le renvoi, pour laisser le temps de déclarer la guerre.
  assert.ok(stationedAt(s, 'p07', 'valmorne'), 'encore sur place pendant le compte à rebours');
  days(s, 1);
  assert.equal(missionOf(s, 'valmorne', 'roc-epine'), null, 'plus d\'alliance : plus de verrou');
  days(s, RULES.realtime.breakGrace.seconds + 1);
  assert.equal(stationedAt(s, 'p07', 'valmorne'), null);
  assert.ok(s.events.some(e => e.type === 'stationed-recalled' && e.nationId === 'valmorne' && e.afterGrace));
  assert.equal((s.battles || []).length, 0);
  assert.equal(troopsOf(s, 'valmorne'), before);
});

// --- 6. Trahison : guerre entre l'invité et l'hôte → bataille sur place --------------------------------------------
test('V17.16.1 : l’invité trahit (rompre et attaquer) → ses troupes stationnées attaquent la province, sans perte ni doublon', () => {
  const s = game('trahison', []);
  playerAidAt(s, { infantry: 120, armor: 5 });
  const before = troopsOf(s, 'valmorne');
  assert.ok(queueDiplomaticOrder(s, { nationId: 'valmorne', target: 'roc-epine', action: 'break', war: true }).ok);
  executePendingOrders(s, map);
  assert.ok(s.events.some(e => e.type === 'betrayal' && e.nationId === 'valmorne'), 'règles de trahison existantes');
  assert.equal(stationedAt(s, 'p07', 'valmorne'), null);
  const b = s.battles.find(x => x.provinceId === 'p07');
  assert.ok(b, 'bataille ouverte à p07');
  assert.equal(b.attackers[0].nationId, 'valmorne'); assert.equal(b.attackers[0].mode, 'land');
  assert.equal(b.attackers[0].units.infantry, 120);
  assert.equal(troopsOf(s, 'valmorne'), before, 'aucune troupe perdue ni dupliquée');
  const ev = s.events.find(e => e.type === 'stationed-betrayal');
  assert.match(journalEntry(ev, map, 'valmorne').text, /Trahison ! Vos 125 unités stationnées à .+ attaquent la garnison de Roc-Épine/);
  assert.match(journalEntry(ev, map, 'roc-epine').text, /Trahison ! Les 125 unités de Valmorne stationnées à .+ attaquent votre garnison/);
  // Sauvegarde / rechargement pendant la bataille.
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.ok(back.battles.find(x => x.provinceId === 'p07'));
  days(back, 8);
  assert.equal((back.battles || []).filter(x => x.provinceId === 'p07').length, 0, 'bataille terminée après 3 assauts');
  assert.ok(back.provinces.p07.ownerId === 'valmorne' || back.events.some(e => e.type === 'battle-retreat' || e.type === 'battle'), 'prise ou repoussée');
});

test('V17.16.1 : l’hôte déclare la guerre → les troupes de l’invité attaquent aussi sur place', () => {
  const s = game('hote', []);
  playerAidAt(s, { infantry: 60 });
  assert.ok(queueDiplomaticOrder(s, { nationId: 'roc-epine', target: 'valmorne', action: 'break', war: true }).ok);
  executePendingOrders(s, map);
  const b = (s.battles || []).find(x => x.provinceId === 'p07');
  assert.ok(b); assert.equal(b.defenderId, 'roc-epine'); assert.equal(b.attackers[0].nationId, 'valmorne');
  const ev = s.events.find(e => e.type === 'stationed-betrayal');
  assert.equal(ev.betrayer, 'roc-epine');
  assert.match(journalEntry(ev, map, 'valmorne').text, /Trahison de Roc-Épine ! Vos 60 unités/);
});

// --- 7. Sauvegardes ----------------------------------------------------------------------------------------------
test('V17.16.1 : sauvegarde/rechargement avec missions ; ancienne sauvegarde avec troupes stationnées sans erreur', () => {
  const s = game('save', ['roc-epine']);
  const m = playerAidAt(s);
  addStationed(s, 'roc-epine', 'p03', { units: { infantry: 20 } });
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.deepEqual(back.helpMissions.find(x => x.nationId === 'valmorne'), m);
  // Ancienne sauvegarde (V17.16.0) : pas de champ helpMissions.
  const old = JSON.parse(encodeSave(s)); delete old.helpMissions;
  const loaded = decodeRealtimeSave(JSON.stringify(old)).state;
  assert.equal('helpMissions' in loaded, false);
  assert.doesNotThrow(() => days(loaded, 3));
  assert.ok(missionOf(loaded, 'roc-epine', 'valmorne'), 'les troupes d’une IA reçoivent une mission');
  assert.equal(missionOf(loaded, 'valmorne', 'roc-epine'), null, 'celles du joueur restent libres');
  // Champ abîmé : nettoyé.
  const bad = JSON.parse(encodeSave(s)); bad.helpMissions = [null, { nationId: 3 }, { nationId: 'x', host: 'y', until: 'z' }];
  assert.deepEqual(decodeRealtimeSave(JSON.stringify(bad)).state.helpMissions, []);
  syncHelpMissions(loaded);
});

// --- 8. Interface ------------------------------------------------------------------------------------------------
test('V17.16.1 : fiche, fenêtre d’ordre et diplomatie disent le verrou et la trahison', () => {
  const sheet = read('src/presentation/ui/province-sheet.js');
  assert.match(sheet, /🤝 Aide de \$\{nation\(e\.nationId\)\.short\} : \$\{Math\.min\(held,landCount\(e\)\)\} troupes, encore \$\{dayWord\(left\)\}/);
  assert.match(sheet, /🔒 Aide envoyée à \$\{nation\(p\.ownerId\)\.short\} : \$\{Math\.min\(lock\.locked,landCount\(mineHere\)\)\} troupes, bloquées encore/);
  assert.match(sheet, /libres de partir/);
  assert.match(sheet, /🔒 Ces troupes resteront bloquées \$\{RULES\.realtime\.helpMission\.days\} jours chez/);
  assert.match(sheet, /lockLeft&&!early&&!lock\.free\?\['move',`🔒 Bloquées encore \$\{dayWord\(lockLeft\)\}`,true\]/);
  assert.match(read('src/presentation/overview-view.js'), /⚔ Trahir : rompre et attaquer/);
  assert.match(read('src/presentation/ui/diplomacy-screen.js'), /war:action==='betray'/);
  assert.match(read('sw.js'), /realtime\/help-missions\.js/);
});

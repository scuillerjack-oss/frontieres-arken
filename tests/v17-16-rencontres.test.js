// V17.16 — Rencontres en mer et sur terre (demande de Jack) : ennemis qui se croisent → combat automatique ; alliés → rien ;
// neutres en mer avec le joueur → jeu en pause et question « Engager le combat ? » (state.pendingSeaContacts, sauvegardée).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arkenV9Map as map } from '../src/map/arken-v9-map.js';
import * as E from '../src/domain/game-engine.js';
import { journalEntry } from '../src/domain/engine/journal.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';
import { readSource } from './helpers/sources.js';

const ME = 'valmorne', ROC = 'roc-epine', NOIR = 'noireflamme';
const NATIONS = map.nations.map(n => n.id);
function game({ seed = 'v1716' } = {}) {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed });
  for (const id of NATIONS) if (id !== ME) s.controllers[id] = 'human'; // les autres nations ne décident pas d'elles-mêmes
  return s;
}
const war = (s, a, b) => s.diplomacy.wars.push({ participants: [a, b], active: true, started: s.turn });
const ally = (s, a, b) => s.diplomacy.treaties.push({ type: 'alliance', parties: [a, b], active: true, started: s.turn });
const evs = (s, from, type) => s.events.slice(from).filter(e => e.type === type);
/** Convoi de `a` (port p03 de Valmorne) et convoi de `b` (port p07 de Roc-Épine) en sens opposés sur la même route. */
function crossing(s, { a = ME, aFrom = 'p03', b = ROC, bFrom = 'p07', ships = 3 } = {}) {
  s.provinces[aFrom].ownerId = a; s.provinces[bFrom].ownerId = b;
  s.provinces[aFrom].warships = 5; s.provinces[bFrom].warships = 5;
  assert.ok(E.queueMoveOrder(s, map, { nationId: a, fromId: aFrom, toId: bFrom, units: { infantry: 20 }, warships: ships }).ok);
  assert.ok(E.queueMoveOrder(s, map, { nationId: b, fromId: bFrom, toId: aFrom, units: { infantry: 20 }, warships: ships }).ok);
  E.executePendingOrders(s, map);
  assert.equal(s.transports.length, 2);
  return s.transports.map(t => t.id);
}
const half = s => Math.ceil(s.transports[0].turns / 2);

test('V17.16 : convois ENNEMIS en sens opposés → combat naval quand leurs positions se croisent, une seule fois', () => {
  const s = game(); war(s, ME, ROC); crossing(s);
  const ev = s.events.length, mid = half(s);
  E.advanceDays(s, map, mid - 1);
  assert.equal(evs(s, ev, 'interception').length, 0, 'pas encore croisés');
  E.advanceDay(s, map);
  const fights = evs(s, ev, 'interception');
  assert.equal(fights.length, 1); assert.equal(fights[0].kind, 'sea');
  assert.equal(E.seaContactPending(s), false, 'ennemis : pas de question, combat direct');
  assert.match(journalEntry(fights[0], map, ME).text, /^Interception en pleine mer : Valmorne attaque un convoi de Roc-Épine|^Interception en pleine mer : Roc-Épine attaque un convoi de Valmorne/);
  E.advanceDays(s, map, 5); assert.equal(evs(s, ev, 'interception').length, 1, 'une seule fois');
});

test('V17.16 : convois ALLIÉS qui se croisent → rien', () => {
  const s = game(); ally(s, ME, ROC); crossing(s);
  const ev = s.events.length; E.advanceDays(s, map, half(s) + 3);
  assert.equal(evs(s, ev, 'interception').length, 0);
  assert.equal(evs(s, ev, 'sea-contact').length, 0);
  assert.equal(E.seaContactPending(s), false);
});

test('V17.16 : convois NEUTRES avec le joueur → rencontre à décider, temps arrêté, ligne au journal', () => {
  const s = game(); crossing(s);
  const ev = s.events.length, mid = half(s);
  E.advanceDays(s, map, mid + 10);
  assert.equal(E.seaContactPending(s), true, 'question posée');
  assert.equal(s.day, mid + 1, 'advanceDays s’arrête le jour de la rencontre');
  const [c] = E.pendingSeaContacts(s);
  assert.equal(c.nationId, ROC); assert.equal(c.amount, 20); assert.equal(c.warships, 3);
  const contact = evs(s, ev, 'sea-contact');
  assert.equal(contact.length, 1);
  assert.match(journalEntry(contact[0], map, ME).text, /Troupes détectées : un convoi de Roc-Épine \(≈ 20 unités, dont 3 navires de guerre\) croise le vôtre en mer/);
  assert.ok(s.chronicle.some(x => /Troupes détectées/.test(x.text)), 'dans le journal permanent');
  // Le temps n'avance pas tant que la question est ouverte.
  const day = s.day, stages = s.transports.map(t => t.stage);
  E.advanceDay(s, map); E.advanceDay(s, map);
  assert.equal(s.day, day); assert.deepEqual(s.transports.map(t => t.stage), stages);
  assert.equal(evs(s, ev, 'interception').length, 0, 'pas de combat sans décision');
});

test('V17.16 : « Engager le combat » → guerre déclarée et bataille navale tout de suite', () => {
  const s = game(); const [mine, other] = crossing(s);
  E.advanceDays(s, map, half(s) + 5);
  const [c] = E.pendingSeaContacts(s), ev = s.events.length;
  const r = E.answerSeaContact(s, { contactId: c.id, engage: true });
  assert.ok(r.ok); assert.equal(r.battles, 1);
  assert.ok(s.diplomacy.wars.some(w => w.active !== false && w.participants.includes(ME) && w.participants.includes(ROC)), 'en guerre');
  const fight = evs(s, ev, 'interception');
  assert.equal(fight.length, 1); assert.equal(fight[0].attacker, ME); assert.equal(fight[0].defender, ROC); assert.equal(fight[0].convoyId, other);
  assert.ok(evs(s, ev, 'diplomacy').some(e => e.relation === 'war' && e.nationId === ME && e.target === ROC));
  assert.equal(E.seaContactPending(s), false);
  assert.ok(s.transports.every(t => t.id === mine || t.id === other));
  const day = s.day; E.advanceDay(s, map); assert.equal(s.day, day + 1, 'le temps repart');
  E.advanceDays(s, map, 3); assert.equal(evs(s, ev, 'interception').length, 1, 'pas de second combat pour la même paire');
});

test('V17.16 : « Laisser passer » → rien, les deux convois continuent', () => {
  const s = game(); crossing(s);
  E.advanceDays(s, map, half(s) + 5);
  const [c] = E.pendingSeaContacts(s), ev = s.events.length, before = JSON.stringify(s.transports.map(t => [t.id, t.units, t.warships]));
  assert.ok(E.answerSeaContact(s, { contactId: c.id, engage: false }).ok);
  assert.equal(E.seaContactPending(s), false);
  assert.equal(JSON.stringify(s.transports.map(t => [t.id, t.units, t.warships])), before);
  assert.equal(s.diplomacy.wars.length, 0, 'pas de guerre');
  const pass = evs(s, ev, 'sea-contact-pass'); assert.equal(pass.length, 1);
  assert.match(journalEntry(pass[0], map, ME).text, /Vous laissez passer le convoi de Roc-Épine/);
  E.advanceDays(s, map, 5);
  assert.equal(evs(s, ev, 'sea-contact').length, 0, 'une seule question par paire');
  assert.equal(evs(s, ev, 'interception').length, 0);
});

test('V17.16 : deux IA neutres qui se croisent en mer → rien (l’IA laisse passer)', () => {
  const s = game(); crossing(s, { a: NOIR, aFrom: 'p09', b: ROC, bFrom: 'p07' });
  const ev = s.events.length; E.advanceDays(s, map, half(s) + 5);
  assert.equal(E.seaContactPending(s), false);
  assert.equal(evs(s, ev, 'sea-contact').length + evs(s, ev, 'interception').length, 0);
  assert.ok(s.transports.every(t => !t.met), 'aucune trace sur les convois');
});

test('V17.16 : sauvegarde et rechargement avec une rencontre en attente', () => {
  const s = game(); crossing(s);
  E.advanceDays(s, map, half(s) + 5);
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.ok(back);
  assert.equal(E.seaContactPending(back), true);
  assert.deepEqual(back.pendingSeaContacts, s.pendingSeaContacts);
  const day = back.day; E.advanceDay(back, map); assert.equal(back.day, day, 'toujours en pause après rechargement');
  const r = E.answerSeaContact(back, { contactId: back.pendingSeaContacts[0].id, engage: true });
  assert.ok(r.ok); assert.equal(r.battles, 1);
  // Partie sans aucune rencontre : le champ n'apparaît pas (empreinte des anciennes sauvegardes intacte).
  assert.equal('pendingSeaContacts' in decodeRealtimeSave(encodeSave(game())).state, false);
});

test('V17.16 : sur terre — armées ennemies qui se croisent se battent (même au retour), alliées jamais', () => {
  // Ennemis déjà en guerre : l'une des deux armées rentre chez elle → combat quand même.
  const s = game();
  s.provinces.p04.ownerId = 'aurel'; s.provinces.p04.units.infantry = 200; s.provinces.p02.units.infantry = 200;
  war(s, ME, 'aurel');
  assert.ok(E.queueMoveOrder(s, map, { nationId: 'aurel', fromId: 'p04', toId: 'p02', units: { infantry: 100 } }).ok);
  E.executePendingOrders(s, map);
  const days = E.landTravelDays({ infantry: 1 }, map, 'p02', 'p04');
  s.marches.push({ id: 'mx', kind: 'land', nationId: ME, fromId: 'p02', toId: 'p04', units: { infantry: 50, cavalry: 0, armor: 0, artillery: 0 }, warships: 0,
    wounds: { infantry: 0, cavalry: 0, armor: 0, artillery: 0, warship: 0 }, startDay: s.day, arriveDay: s.day + days, targetOwner: 'aurel', hostile: false, returning: true });
  const ev = s.events.length; E.advanceDays(s, map, Math.ceil(days / 2) + 1);
  assert.equal(evs(s, ev, 'field-battle').length, 1, 'ennemis : combat');
  // Alliés : jamais de combat.
  const t = game();
  t.provinces.p04.ownerId = 'aurel'; t.provinces.p04.units.infantry = 200; t.provinces.p02.units.infantry = 200; ally(t, ME, 'aurel');
  assert.ok(E.queueMoveOrder(t, map, { nationId: ME, fromId: 'p02', toId: 'p04', units: { infantry: 100 } }).ok);
  assert.ok(E.queueMoveOrder(t, map, { nationId: 'aurel', fromId: 'p04', toId: 'p02', units: { infantry: 100 } }).ok);
  E.executePendingOrders(t, map);
  const ev2 = t.events.length; E.advanceDays(t, map, days + 2);
  assert.equal(evs(t, ev2, 'field-battle').length, 0, 'alliés : rien');
});

test('V17.16 : l’interface met le jeu en pause et pose la question (fenêtre, boutons, temps arrêté)', () => {
  const app = readSource('app.js');
  assert.match(app, /seaContactPending\(state\)/, 'la boucle des jours s’arrête sur une rencontre');
  assert.match(app, /Attention, troupes détectées/);
  assert.match(app, /Engager le combat/); assert.match(app, /Laisser passer/);
  assert.match(readSource('index.html'), /id="seaContactDialog"/);
  assert.match(readSource('sw.js'), /ui\/sea-contact-ui\.js/);
});

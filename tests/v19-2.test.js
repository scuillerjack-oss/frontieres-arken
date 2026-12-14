// V19.2 — Caractères des dirigeants IA nettement distincts (docs/V19.2-cahier-des-charges.md) et remarques de la relecture V19.1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { continentMapV191 as map } from '../src/map/maps.js';
import { barbarianProvinces, troopCount } from '../src/domain/barbarians.js';
import { hordeEncounters } from '../src/domain/realtime/invasions.js';
import { createMarch } from '../src/domain/realtime/marches.js';
import { combatValue, legacyForce } from '../src/domain/combat.js';
import { aiBarbarianAttacks } from '../src/domain/engine/ai-barbarians.js';
import { landThreat } from '../src/domain/engine/ai-naval.js';
import { decodeRealtimeSave, encodeSave } from '../src/persistence/save-codec.js';

const NATIONS = ['valmorne', 'roc-epine', 'noireflamme', 'oroel', 'aurel'];
const def = id => map.provinces.find(p => p.id === id);
const game = (seed = 'v192', nation = 'valmorne') => {
  const s = E.createRealtimeGame({ map, playerNationId: nation, seed, difficulty: 'normal' });
  for (const id of NATIONS) s.controllers[id] = 'ai';
  return s;
};

// --- Remarques de la relecture V19.1 ---------------------------------------------------------------------------------

test('V19.2 (relecture V19.1, a) : victoire en alliance gardée par une vieille sauvegarde alors qu’il reste des Barbares — refusée et effacée', () => {
  const s = game('alliance-vieille');
  s.controllers.valmorne = 'human';
  for (const n of ['roc-epine', 'oroel', 'aurel']) s.nations[n].eliminated = true;
  for (const id of Object.keys(s.provinces)) if (s.provinces[id].ownerId && !['valmorne', 'noireflamme'].includes(s.provinces[id].ownerId)) s.provinces[id].ownerId = 'valmorne';
  s.diplomacy.treaties.push({ id: 't-test', type: 'alliance', parties: ['valmorne', 'noireflamme'], active: true, startTurn: s.turn });
  // Offre enregistrée avant la V19.1 (aucune règle sur les Barbares) : elle est encore dans la sauvegarde.
  s.endOffer = { ...(s.endOffer || {}), allianceSince: 10, allianceOfferDay: 25 };
  const back = decodeRealtimeSave(encodeSave(s)).state;
  assert.equal(E.allianceVictoryPending(back), true, 'offre lue dans la sauvegarde');
  const r = E.answerAllianceVictory(back, true);
  assert.equal(r.ok, false); assert.match(r.error, /Barbares/);
  assert.ok(!back.gameOver, 'la partie continue');
  assert.equal(E.allianceVictoryPending(back), false, 'offre effacée');
  assert.ok(!Number.isFinite(back.endOffer.allianceOfferDay) && !Number.isFinite(back.endOffer.allianceSince));
  assert.ok(barbarianProvinces(back).length > 0);
});

const hordeSetup = (phase = 'march') => {
  const s = game('croise-v192');
  const from = 'b02', to = def(from).landConnections.find(id => def(id).initialOwner === 'noireflamme');
  s.day = 900;
  s.barbarians.invasion = { id: 'h9', n: 9, targetId: 'noireflamme', units: { infantry: 600, cavalry: 100, armor: 0, artillery: 0 }, warships: 0, wounds: {}, phase,
    fromId: from, toId: to, startDay: 900, departDay: 900, arriveDay: 920, endDay: 1265, assaults: 0, nextAssaultDay: null, taken: [], start: 700 };
  s.barbarians.history.push({ n: 9, id: 'h9', day: 900, targetId: 'noireflamme', taken: [], outcome: null, endDay: null });
  return { s, from, to };
};

test('V19.2 (relecture V19.1, b) : horde anéantie sur le chemin du retour — pas de 2e message de fin de campagne', () => {
  // La campagne est finie et annoncée (goHome : « barbarian-retreat »), la horde rentre et croise une armée de la cible.
  const { s, from, to } = hordeSetup('return');
  Object.assign(s.barbarians.invasion, { fromId: to, toId: from, units: { infantry: 20, cavalry: 0, armor: 0, artillery: 0 } });
  s.barbarians.history.at(-1).outcome = 'campaign-end'; s.barbarians.history.at(-1).endDay = 899;
  s.events.push({ turn: s.turn, type: 'barbarian-retreat', nationId: 'noireflamme', target: 'noireflamme', provinceId: to, reason: 'campaign-end', amount: 20, taken: 0, homeId: from, public: true });
  createMarch(s, { nationId: 'noireflamme', fromId: from, toId: to, force: legacyForce({ units: { infantry: 900 } }), map, startDay: 900, days: 20 });
  for (let d = 900; d < 915 && s.barbarians.invasion; d++) { s.day = d; hordeEncounters(s, map, d); }
  assert.equal(s.barbarians.invasion, null, 'horde anéantie');
  assert.equal(s.events.filter(e => e.type === 'barbarian-retreat').length, 1, 'un seul message de fin');
  assert.equal(s.barbarians.history.at(-1).outcome, 'campaign-end', 'issue d’origine gardée');
  // En marche vers sa cible (campagne pas encore annoncée), l'anéantissement est annoncé une fois.
  const t = hordeSetup('march').s;
  t.barbarians.invasion.units = { infantry: 20, cavalry: 0, armor: 0, artillery: 0 };
  createMarch(t, { nationId: 'noireflamme', fromId: t.barbarians.invasion.toId, toId: t.barbarians.invasion.fromId, force: legacyForce({ units: { infantry: 900 } }), map, startDay: 900, days: 20 });
  for (let d = 900; d < 915 && t.barbarians.invasion; d++) { t.day = d; hordeEncounters(t, map, d); }
  assert.deepEqual(t.events.filter(e => e.type === 'barbarian-retreat').map(e => e.reason), ['destroyed']);
});

test('V19.2 (relecture V19.1, c) : attaque lointaine des Barbares — ni depuis une province menacée, ni en vidant la capitale', () => {
  const s = game('loin');
  const target = 'b01', near = new Set(def(target).landConnections);
  // Roc-Épine tient tout le continent sauf les provinces qui touchent b01 (à son allié Oroël) : aucune terre barbare voisine.
  for (const w of barbarianProvinces(s)) if (w !== target) s.provinces[w].ownerId = 'oroel';
  for (const p of map.provinces) if (p.id.startsWith('c')) s.provinces[p.id].ownerId = near.has(p.id) ? 'oroel' : 'roc-epine';
  s.diplomacy.treaties.push({ id: 't-allie', type: 'alliance', parties: ['roc-epine', 'oroel'], active: true, startTurn: s.turn });
  // Une province ennemie (Aurel, en guerre) menace la plus grosse armée de Roc-Épine.
  const foe = 'c10', threatened = def(foe).landConnections.find(id => s.provinces[id].ownerId === 'roc-epine'), cap = s.nations['roc-epine'].capitalId;
  s.provinces[foe].ownerId = 'aurel'; s.provinces[foe].units.infantry = 2500;
  s.diplomacy.wars.push({ participants: ['roc-epine', 'aurel'], active: true, started: s.turn });
  s.provinces[threatened].units.infantry = 3000; s.provinces[cap].units.infantry = 1200;
  assert.ok(landThreat(map, s, 'roc-epine', threatened) > 0 && !(landThreat(map, s, 'roc-epine', cap) > 0));
  assert.equal(aiBarbarianAttacks(s, map, 'roc-epine', { nature: 'conquerant', arch: 'conquerant', launched: 0, quota: 1, finishing: true }), 1);
  const o = s.orders.find(x => x.kind === 'move' && x.nationId === 'roc-epine' && x.finalId === target);
  assert.ok(o, 'ordre lointain vers la terre barbare');
  assert.notEqual(o.fromId, threatened, 'la province menacée garde son armée');
  assert.equal(o.fromId, cap);
  const left = Object.fromEntries(Object.entries(s.provinces[cap].units).map(([k, v]) => [k, v - (o.units[k] || 0)]));
  assert.ok(combatValue({ units: left }) >= combatValue({ units: { infantry: RULES.realtime.ai.capitalGuard } }), 'la capitale garde sa garde');
});

test('V19.2 (relecture V19.1, d) : la horde combat aussi l’armée d’un allié de la cible (pertes des deux côtés), pas celle d’un neutre', () => {
  const { s, from, to } = hordeSetup('march');
  s.diplomacy.treaties.push({ id: 't-allie', type: 'alliance', parties: ['noireflamme', 'oroel'], active: true, startTurn: s.turn });
  const ally = createMarch(s, { nationId: 'oroel', fromId: to, toId: from, force: legacyForce({ units: { infantry: 300 } }), map, startDay: 900, days: 20 });
  const neutral = createMarch(s, { nationId: 'aurel', fromId: to, toId: from, force: legacyForce({ units: { infantry: 300 } }), map, startDay: 900, days: 20 });
  for (let d = 900; d < 915; d++) { s.day = d; hordeEncounters(s, map, d); }
  const fights = s.events.filter(e => e.type === 'barbarian-field-battle');
  assert.equal(fights.length, 1, 'un seul combat, contre l’allié');
  assert.equal(fights[0].nationId, 'oroel'); assert.equal(fights[0].target, 'noireflamme');
  assert.ok(fights[0].attackerLosses > 0 && fights[0].defenderLosses > 0, 'pertes des deux côtés');
  assert.ok(troopCount(s.barbarians.invasion.units) < 700, 'la horde est entamée et continue');
  assert.ok(!s.marches.includes(ally) || troopCount(ally.units) < 300);
  assert.equal(troopCount(neutral.units), 300, 'le neutre passe sans combat');
});

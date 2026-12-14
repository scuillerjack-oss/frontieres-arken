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

// --- Caractères des dirigeants IA ----------------------------------------------------------------------------------------
const P = RULES.realtime.ai.personality;
const withLeader = (seed, id, archetype) => { const s = game(seed); s.leaders[id] = { archetype, revealed: false }; s.turn = 30; s.day = 900; return s; };

test('V19.2 : Conquérant lié à tous — en paix, sans proie, il rompt (sans guerre) l’alliance la plus ancienne avec un allié plus faible', () => {
  const C = 'aurel', s = withLeader('rupture', C, 'conquerant');
  NATIONS.filter(n => n !== C).forEach((n, i) => s.diplomacy.treaties.push({ id: `a${i}`, type: 'alliance', parties: [C, n], active: true, started: 10 + i }));
  for (const p of Object.values(s.provinces)) if (p.ownerId === C) p.units.infantry += 3000;
  E.planAIOrders(s, map, { only: C });
  const breaks = s.orders.filter(o => o.nationId === C && o.kind === 'diplomacy' && o.action === 'break');
  assert.equal(breaks.length, 1, 'une seule rupture');
  assert.equal(breaks[0].target, 'valmorne', 'la plus ancienne alliance');
  assert.ok(!breaks[0].war, 'rupture ordinaire, pas une trahison');
  // Alliance trop récente (moins de idleBreak.afterPeriods périodes) : il la garde.
  const t = withLeader('rupture-recente', C, 'conquerant');
  NATIONS.filter(n => n !== C).forEach((n, i) => t.diplomacy.treaties.push({ id: `a${i}`, type: 'alliance', parties: [C, n], active: true, started: 30 - P.conquerant.idleBreak.afterPeriods + 1 }));
  E.planAIOrders(t, map, { only: C });
  assert.ok(!t.orders.some(o => o.nationId === C && o.action === 'break'));
});

test('V19.2 : Traître — une vieille guerre qui n’est pas son coup ne le fait plus attaquer ; il demande la paix', () => {
  const T = 'roc-epine', s = withLeader('focus', T, 'traitre');
  const from = map.provinces.find(p => s.provinces[p.id].ownerId === T && p.landConnections.some(x => s.provinces[x]?.ownerId && s.provinces[x].ownerId !== T));
  const to = from.landConnections.find(x => s.provinces[x]?.ownerId && s.provinces[x].ownerId !== T), Y = s.provinces[to].ownerId;
  s.diplomacy.wars.push({ participants: [T, Y], active: true, started: 20 });
  s.provinces[from.id].units.infantry = 5000;
  for (const id of NATIONS) s.nations[id].food = { reserve: 1e9 };
  E.planAIOrders(s, map, { only: T });
  assert.notEqual(s.ai.plans[T].mark, Y, 'Y n’est pas sa marque');
  assert.ok(!s.orders.some(o => o.nationId === T && o.kind === 'move' && s.provinces[o.toId]?.ownerId === Y), 'pas d’attaque contre Y');
  assert.ok(s.orders.some(o => o.nationId === T && o.kind === 'diplomacy' && o.action === 'ceasefire' && o.target === Y), 'cessez-le-feu proposé');
  // Riposte : Y vient de l'attaquer — il contre-attaque.
  const r = withLeader('focus', T, 'traitre');
  r.diplomacy.wars.push({ participants: [T, Y], active: true, started: 20 });
  r.provinces[from.id].units.infantry = 5000;
  for (const id of NATIONS) r.nations[id].food = { reserve: 1e9 };
  (r.ai.aggressions ||= []).push({ attacker: Y, victim: T, turn: 29, reason: 'attack' });
  E.planAIOrders(r, map, { only: T });
  assert.ok(r.orders.some(o => o.nationId === T && o.kind === 'move' && r.provinces[o.toId]?.ownerId === Y), 'riposte');
});

test('V19.2 : Bâtisseur — ne se « réveille » plus en Conquérant, une attaque au plus par 120 jours, garde sa prudence en guerre', async () => {
  const { builderAwake } = await import('../src/domain/engine/ai.js');
  const b = withLeader('reveil', 'oroel', 'batisseur');
  b.turn = 80;
  for (const p of Object.values(b.provinces)) if (p.ownerId === 'oroel') p.units.infantry += 9000;
  assert.equal(builderAwake(b, map, 'oroel'), false);
  assert.equal(P.batisseur.awake, false);
  assert.equal(P.batisseur.attackPaceDays, 120); assert.equal(P.batisseur.attacks, 1); assert.equal(P.batisseur.warMarginCut, 0);
  // Une attaque lancée il y a 60 jours : pas de nouvelle attaque (fenêtre de 120 jours), même en guerre avec une armée énorme.
  const B = 'oroel', s = withLeader('fenetre', B, 'batisseur');
  const from = map.provinces.find(p => s.provinces[p.id].ownerId === B && p.landConnections.some(x => s.provinces[x]?.ownerId && s.provinces[x].ownerId !== B));
  const Y = s.provinces[from.landConnections.find(x => s.provinces[x]?.ownerId && s.provinces[x].ownerId !== B)].ownerId;
  s.diplomacy.wars.push({ participants: [B, Y], active: true, started: 25 });
  s.provinces[from.id].units.infantry = 20000;
  for (const id of NATIONS) s.nations[id].food = { reserve: 1e9 };
  // Attaque = ordre de marche vers une province qui n'est pas à lui (nation ou terre barbare : ses terres fertiles passent d'abord).
  const attacksOf = x => x.orders.filter(o => o.nationId === B && o.kind === 'move' && !o.passage && x.provinces[o.finalId || o.toId]?.ownerId !== B).length;
  const t = structuredClone(s);
  E.planAIOrders(t, map, { only: B });
  assert.equal(attacksOf(t), 1, 'sans attaque récente : une attaque (quota 1)');
  ((s.ai.pace ||= {})[B] ||= {}).attacks = [s.day - 60];
  E.planAIOrders(s, map, { only: B });
  assert.equal(attacksOf(s), 0, 'fenêtre de 120 jours');
});

test('V19.2 (relecture) : rupture du Conquérant — suivie de la guerre contre l’ex-allié, pas de réalliance pendant 1 an, jamais avec un plus fort', async () => {
  const { acceptsAlliance } = await import('../src/domain/leaders.js');
  const C = 'aurel', s = withLeader('rupture', C, 'conquerant');
  s.leaders.valmorne = { archetype: 'traitre', revealed: false };
  NATIONS.filter(n => n !== C).forEach((n, i) => s.diplomacy.treaties.push({ id: `a${i}`, type: 'alliance', parties: [C, n], active: true, started: 10 + i }));
  for (const p of Object.values(s.provinces)) if (p.ownerId === C) p.units.infantry += 3000;
  for (const id of NATIONS) s.nations[id].food = { reserve: 1e9 };
  E.planAIOrders(s, map, { only: C });
  for (let i = 0; i < 40; i++) E.advanceDay(s, map);
  assert.equal(s.ai.plans[C].idleBroke.valmorne, 30, 'rupture mémorisée');
  assert.ok(s.diplomacy.wars.some(w => w.active !== false && w.participants.includes(C) && w.participants.includes('valmorne')), 'guerre contre l’ex-allié');
  // Le Traître (belles paroles, tension basse) repropose : refusé pendant refuseAfterBreakPeriods périodes, accepté ensuite.
  const t = withLeader('reallie', C, 'conquerant');
  t.ai.plans = { [C]: { idleBroke: { valmorne: 30 } } };
  for (const n of NATIONS) t.diplomacy.tensions = {};
  const strong = () => { for (const p of Object.values(t.provinces)) if (p.ownerId === 'valmorne') p.units.infantry = 50000; };
  strong();
  t.turn = 30 + P.conquerant.refuseAfterBreakPeriods - 1;
  assert.equal(acceptsAlliance(t, C, 'valmorne'), false, 'refusée pendant 1 an');
  t.turn = 30 + P.conquerant.refuseAfterBreakPeriods;
  assert.equal(acceptsAlliance(t, C, 'valmorne'), true, 'de nouveau possible ensuite');
  // Allié réellement plus fort (même si mal perçu) : pas de rupture.
  const u = withLeader('rupture-fort', C, 'conquerant');
  NATIONS.filter(n => n !== C).forEach((n, i) => u.diplomacy.treaties.push({ id: `a${i}`, type: 'alliance', parties: [C, n], active: true, started: 10 + i }));
  for (const p of Object.values(u.provinces)) if (p.ownerId !== C && p.ownerId) p.units.infantry += 20000;
  E.planAIOrders(u, map, { only: C });
  assert.ok(!u.orders.some(o => o.nationId === C && o.action === 'break'));
});

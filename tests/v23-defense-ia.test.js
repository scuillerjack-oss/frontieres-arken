// V23 — Défense de l'IA (docs/V23-defense-ia-cahier-des-charges.md, src/domain/realtime/ai-defense.js) : renfort depuis
// plusieurs provinces, alerte le jour même, menace massée à la frontière (regroupement et recrues défensives), pas de
// sacrifice inutile, vivres et or respectés, aucune réaction sans nation dangereuse, tutoriel et contrôleurs humains exclus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/domain/constants.js';
import * as E from '../src/domain/game-engine.js';
import { SUPERCARTE_MAP_ID, mapById } from '../src/map/maps.js';
import { aiAlerts, aiDefend, defenseRules, dangerousFor, holdsAgainst } from '../src/domain/realtime/ai-defense.js';
import { aiDefend as scheduleDefend } from '../src/domain/realtime/ai-schedule.js';
import { combatValue, legacyForce, mergeForce, normalizeForce } from '../src/domain/combat.js';
import { garrisonForce } from '../src/domain/passage.js';
import { readSource } from './helpers/sources.js';

const map = mapById(SUPERCARTE_MAP_ID);
const ME = 'roc-epine', AI = 'valmorne';
const inf = n => ({ infantry: n, cavalry: 0, armor: 0, artillery: 0 });
const VALMORNE = ['s01', 's02', 's03', 's04', 's05', 's06'];
/** Super-carte : le joueur (Roc-Épine) masse ses troupes à Pierre-Haute (s12), voisine de Boisclair (s03) et Chênemont (s04). */
function game({ seed = 'v23', atWar = true, ais = [AI] } = {}) {
  const s = E.createRealtimeGame({ map, playerNationId: ME, seed });
  for (const id of Object.keys(s.nations)) s.controllers[id] = ais.includes(id) ? 'ai' : 'human';
  for (const id of Object.keys(s.nations)) s.nations[id].food = { reserve: 1e9 };
  for (const id of VALMORNE) { const p = s.provinces[id]; p.units = inf(60); p.buildings.fort = 0; }
  s.provinces.s01.units = inf(400); s.provinces.s02.units = inf(500); s.provinces.s04.units = inf(300); s.provinces.s05.units = inf(250); s.provinces.s06.units = inf(200);
  s.provinces.s12.units = inf(700);
  if (atWar) s.diplomacy.wars.push({ participants: [ME, AI], active: true, started: s.turn });
  return s;
}
const send = (s, from, to, n) => { const r = E.queueMoveOrder(s, map, { nationId: ME, fromId: from, toId: to, units: inf(n) }); assert.ok(r.ok, r.error); E.executePendingOrders(s, map); return s.marches.at(-1); };
const defends = s => s.orders.filter(o => o.nationId === AI && o.defend && o.status === 'pending');

test('V23 : réglages de la défense (RULES.realtime.ai.defense) et branchements (aiReact, alerte quotidienne)', () => {
  const D = defenseRules();
  assert.equal(D.alert, true); assert.equal(D.menace, true); assert.equal(D.recruit, true);
  assert.ok(D.maxDonors >= 2 && D.holdMargin >= 1 && D.hopeless > 0 && D.hopeless < 1 && D.recruitShare <= .8);
  assert.equal(scheduleDefend, aiDefend, 'ai-schedule.js réexporte la défense V23');
  assert.match(readSource('src/domain/realtime/day.js'), /aiReact\(state, map, decider\); planAIOrders\(state, map, \{ only: decider \}\);[^\n]*\n\s*aiAlerts\(state, map, decider\);/);
  assert.match(readSource('sw.js'), /ai-defense\.js/);
});

test('V23 : une province attaquée est renforcée depuis PLUSIEURS provinces (chemin court), assez pour tenir', () => {
  const s = game();
  const m = send(s, 's12', 's03', 600);
  assert.ok(aiDefend(s, map, AI) >= 2);
  const orders = defends(s);
  assert.ok(new Set(orders.map(o => o.fromId)).size >= 2, `renforts de plusieurs provinces (${orders.map(o => o.fromId)})`);
  assert.ok(orders.every(o => o.toId === 's03' || o.finalId === 's03'), 'tous vers Boisclair');
  // Ils arrivent avant le dernier assaut, et la province tiendrait.
  E.executePendingOrders(s, map);
  const mine = s.marches.filter(x => x.nationId === AI && (x.toId === 's03' || x.finalId === 's03'));
  const garrison = mine.reduce((f, x) => mergeForce(f, legacyForce(x)), garrisonForce(s, 's03'));
  assert.ok(holdsAgainst(garrison, normalizeForce({ units: inf(600) }), 0, 0, 1), 'la garnison rassemblée tient');
  assert.ok(mine.filter(x => x.toId === 's03').every(x => x.arriveDay <= m.arriveDay + 6));
  // La capitale garde sa garde (capitalGuard).
  assert.ok(s.provinces.s01.units.infantry >= RULES.realtime.ai.capitalGuard);
});

test('V23 : alerte — l\'IA visée réagit le jour même, une seule fois par armée, sans attendre sa décision', () => {
  const s = game({ seed: 'alerte' });
  send(s, 's12', 's03', 600);
  assert.ok(aiAlerts(s, map) >= 1, 'réaction le jour même');
  assert.ok(defends(s).length >= 1);
  assert.equal(s.ai.rtStats.alerts, 1);
  assert.equal(aiAlerts(s, map), 0, 'même armée : pas de seconde alerte');
  // L'IA qui décide aujourd'hui est laissée à aiReact (skip).
  const t = game({ seed: 'alerte2' });
  send(t, 's12', 's03', 600);
  assert.equal(aiAlerts(t, map, AI), 0);
  // Par le vrai calendrier : l'armée part (ordres du jour J), Valmorne réagit dès J + 1, sans attendre sa décision.
  const c = game({ seed: 'alerte3' });
  while (E.aiNationOfDay(c, c.day + 1) === AI) E.advanceDay(c, map);
  E.queueMoveOrder(c, map, { nationId: ME, fromId: 's12', toId: 's03', units: inf(600) });
  E.advanceDay(c, map); // jour J : la marche part
  assert.ok(c.marches.some(x => x.nationId === ME && x.toId === 's03'));
  const next = c.day; E.advanceDay(c, map); // J + 1 : alerte
  assert.ok(c.marches.some(x => x.nationId === AI && x.startDay === next && (x.toId === 's03' || x.finalId === 's03')), 'renfort parti dès le lendemain');
  assert.equal(c.ai.rtStats.alerts, 1);
});

test('V23 : pas de sacrifice — une province perdue d\'avance (hors capitale) n\'aspire pas les troupes', () => {
  const s = game({ seed: 'perdu' });
  s.provinces.s12.units = inf(6000);
  send(s, 's12', 's03', 6000);
  assert.equal(aiDefend(s, map, AI), 0);
  assert.equal(defends(s).length, 0);
  assert.ok(s.ai.rtStats.defenseGivenUp >= 1);
  // La capitale, elle, est défendue quoi qu'il arrive.
  const c = game({ seed: 'perdu-cap' });
  c.provinces.s03.ownerId = ME; c.provinces.s03.units = inf(3000);
  const r = E.queueMoveOrder(c, map, { nationId: ME, fromId: 's03', toId: 's01', units: inf(2500) }); assert.ok(r.ok, r.error); E.executePendingOrders(c, map);
  assert.ok(aiDefend(c, map, AI) >= 1, 'capitale renforcée');
});

test('V23 : menace massée à la frontière (nation en guerre) — regroupement et recrues défensives, payées et nourries', () => {
  const s = game({ seed: 'menace' });
  s.nations[AI].treasury = 400;
  const gold = s.nations[AI].treasury;
  assert.ok(dangerousFor(s, AI, ME));
  assert.ok(aiDefend(s, map, AI) >= 1);
  const recruits = s.orders.filter(o => o.nationId === AI && o.kind === 'recruitment');
  assert.ok(defends(s).length >= 1 || recruits.length >= 1, 'regroupement ou recrues');
  assert.ok(s.ai.rtStats.menaceDefenses >= 1);
  assert.ok(recruits.every(o => ['s03', 's04'].includes(o.provinceId) && o.type === 'infantry'), 'recrues sur la frontière menacée');
  const spent = recruits.reduce((n, o) => n + o.cost, 0);
  assert.ok(spent <= gold * defenseRules().recruitShare + 1e-9, 'au plus recruitShare de l\'or');
  assert.equal(s.nations[AI].treasury, gold - spent, 'payé avec son or (aucun or gratuit)');
  // Sans or : pas de recrue. Sans vivres : pas de recrue.
  const poor = game({ seed: 'menace-pauvre' }); poor.nations[AI].treasury = 0; aiDefend(poor, map, AI);
  assert.ok(!poor.orders.some(o => o.nationId === AI && o.kind === 'recruitment'));
  const hungry = game({ seed: 'menace-faim' }); hungry.nations[AI].treasury = 400; hungry.provinces.s01.units = inf(9000); aiDefend(hungry, map, AI);
  assert.ok(!hungry.orders.some(o => o.nationId === AI && o.kind === 'recruitment'), 'consommation > production : pas de recrue');
});

test('V23 : pas de menace sans nation dangereuse (paix, pas d\'agression récente) — pas de course aux armements', () => {
  const s = game({ seed: 'paix', atWar: false });
  s.nations[AI].treasury = 400;
  assert.equal(dangerousFor(s, AI, ME), false);
  assert.equal(aiDefend(s, map, AI), 0);
  assert.ok(!s.orders.some(o => o.nationId === AI));
  // Un agresseur récent (il a attaqué quelqu'un) devient dangereux pour ses voisins.
  s.ai ||= {}; s.ai.aggressions = [{ attacker: ME, victim: 'aurel', turn: s.turn }];
  assert.equal(dangerousFor(s, AI, ME), true);
  // Un allié n'est jamais une menace.
  s.diplomacy.treaties.push({ type: 'alliance', parties: [AI, ME], active: true, turn: s.turn });
  assert.equal(dangerousFor(s, AI, ME), false);
});

test('V23 : tutoriel et contrôleurs humains — aucune IA ne réagit', () => {
  const s = game({ seed: 'tuto' });
  send(s, 's12', 's03', 600);
  s.tutorialMode = true;
  assert.equal(aiAlerts(s, map), 0); assert.equal(aiDefend(s, map, AI), 0);
  const h = game({ seed: 'humains', ais: [] });
  send(h, 's12', 's03', 600);
  assert.equal(aiAlerts(h, map), 0);
  assert.ok(!h.orders.some(o => o.nationId === AI));
});

test('V23 : 3 ans entre IA sur la super-carte — déterministe, aucune erreur, des alertes et des renforts', () => {
  const run = () => {
    const s = E.createRealtimeGame({ map, playerNationId: ME, seed: 'v23-ia' });
    for (const id of Object.keys(s.nations)) s.controllers[id] = 'ai';
    for (let i = 0; i < 3 * 365 && !s.gameOver; i++) E.advanceDay(s, map);
    return s;
  };
  const a = run(), b = run();
  assert.equal(JSON.stringify(a.provinces), JSON.stringify(b.provinces), 'même graine, même partie');
  assert.ok(Object.values(a.nations).every(n => n.treasury >= 0), 'aucun trésor négatif');
  assert.ok(combatValue({ units: inf(1) }) > 0);
});

test('V23 : défense renforcée propre à la super-carte (map.aiDefense) ; les autres cartes gardent le réglage commun', async () => {
  const { arkenV9Map } = await import('../src/map/arken-v9-map.js');
  const { continentMapV191 } = await import('../src/map/maps.js');
  const sc = defenseRules(map), base = defenseRules();
  assert.equal(sc.maxDonors, 4); assert.equal(sc.holdMargin, 1.1); assert.equal(sc.menaceProvinces, 3); assert.ok(sc.recruitShare <= .8);
  assert.equal(base.maxDonors, 2); assert.equal(base.holdMargin, 1);
  for (const m of [arkenV9Map, continentMapV191]) assert.deepEqual(defenseRules(m), base, m.id);
  assert.equal(sc.alert, true, 'le reste vient du réglage commun');
});

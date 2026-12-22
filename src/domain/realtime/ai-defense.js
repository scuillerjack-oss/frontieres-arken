// V23 — Défense de l'IA (docs/V23-defense-ia-cahier-des-charges.md). Module pur, déterministe, sans DOM.
//
// Constat de la V22.0.1 : un joueur qui fonce (tout en infanterie, une seule masse) avalait une nation voisine en 4 mois, car
// l'IA ne renforçait une province attaquée que depuis UNE voisine directe, seulement à sa décision (tous les 10 jours), et ne
// recrutait pas pour se défendre. Commun aux 3 cartes. Ce module remplace `aiDefend` (ai-schedule.js) :
//
//  1. Alerte (réaction rapide) : une armée hostile qui part vers une province d'une IA est visible de l'IA (sa propre province,
//     même règle que le joueur). L'IA visée réagit le jour même (`aiAlerts`, chaque jour, une fois par nouvelle armée), sans
//     attendre sa décision. Rien d'autre que la défense ne se joue ce jour-là.
//  2. Renfort depuis plusieurs provinces (chemin le plus court, par ses provinces et celles de ses alliés : un ordre « Aller
//     jusqu'à » comme le joueur), les plus proches d'abord, seulement celles qui arrivent avant le dernier assaut ennemi ; chaque
//     province qui donne garde de quoi tenir face à SES voisins hostiles, et la capitale sa garde (capitalGuard). Si même en
//     rassemblant tout la province tomberait largement (`hopeless`), l'IA ne sacrifie pas ses troupes (sauf pour sa capitale).
//  3. Menace (à sa décision) : une armée massée à sa frontière par une nation dangereuse pour elle (en guerre contre elle, ou qui
//     a attaqué quelqu'un récemment), que la province ne tiendrait pas : regroupement vers cette frontière (même règle) et
//     recrues défensives sur place.
//  4. Recrues défensives : infanterie, livrée à temps (30 jours), payée avec son or (au plus `recruitShare` de l'or dépensable
//     par décision ; jamais d'or gratuit) et seulement si ses vivres le permettent (production ≥ consommation prévue). Aussi
//     pendant les 2 premières années, sans attendre la fenêtre de recrutement ordinaire.
//  Aucune triche : menace = forces telles que l'IA les voit (vision.js : estimation prudente sous le brouillard).
//  Le tutoriel (aucune IA ne joue : contrôleurs « human ») et le tour par tour ne sont pas concernés.

import { combatValue, legacyForce, mergeForce, normalizeForce, provinceForce, resolveCombat, scaleForce, splitForce } from '../combat.js';
import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { garrisonForce } from '../passage.js';
import { recentAggressions } from '../leaders.js';
import { levelOf } from '../difficulty.js';
import { isMysteryIsland } from '../mystery-island.js';
import { perceivedForce, visibleProvinces } from '../vision.js';
import { fortBreach } from '../engine/bombard.js';
import { availableForces, queueRecruitment } from '../engine/orders.js';
import { pairTreaty, pairWar, spendableTreasury } from '../engine/shared.js';
import { isRealtime } from './clock.js';
import { battleAt } from './battles.js';
import { foodProduction, plannedConsumption, rationOf } from './food.js';
import { itineraryTree, queueRouteOrder } from './itinerary.js';
import { incomingThreat } from './ai-schedule.js';

const R = RULES.realtime;
const A = () => R.ai;
/** Réglages de la V23 (RULES.realtime.ai.defense). */
let tuning = null;
// V23 : une carte peut renforcer la défense (`map.aiDefense`, super-carte : le fonceur y gagnait 91 %), lu à chaque décision
// (pas de champ dans la sauvegarde : une partie déjà commencée suit sa carte).
export const defenseRules = (map = null) => ({ ...(A().defense || {}), ...(map?.aiDefense || {}), ...(tuning || {}) });
/** Outils de mesure seulement (batteries) : essayer d'autres réglages sans toucher RULES (gelé). null : réglages du jeu. */
/**
 * V23.0.1 : réglages face à une menace venant de `foes` (nations) : en Facile, contre un joueur humain, défense allégée
 * (RULES.difficulty.facile.defense : alerte + 1 donneuse, sans menace ni recrues défensives), même sur la super-carte.
 */
export function rulesAgainst(state, map, foes = []) {
  const base = defenseRules(map), easy = levelOf(state).defense;
  return easy && foes.some(id => state.controllers?.[id] === 'human') ? { ...base, ...easy } : base;
}
export const setDefenseTuning = t => { tuning = t || null; };
const stat = (state, key, n = 1) => { state.ai ||= {}; state.ai.rtStats ||= {}; state.ai.rtStats[key] = (state.ai.rtStats[key] || 0) + n; };
const mergeAll = forces => forces.reduce((f, x) => mergeForce(f, x), normalizeForce({}));
const anyLand = u => LAND_UNIT_TYPES.some(k => (u[k] || 0) > 0);
const sliceOf = (avail, share) => Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((avail[k] || 0) * share)]));
/** La garnison tient-elle face à `threat` × `margin` (simulation du vrai combat, forteresse et brèche comprises) ? */
export const holdsAgainst = (garrison, threat, fortLevel, breach, margin = 1) => !resolveCombat({ attacker: scaleForce(threat, margin), defender: garrison, fortLevel, fortBreach: breach }).captured;
/** Dernier jour où une armée arrivée peut encore se battre : arrivée de l'ennemi + 2 assauts (comme ai-schedule.js). */
const lastAssaultDay = arriveDay => arriveDay - 1 + (R.battle.assaults - 1) * R.battle.assaultEveryDays;
const hostileTo = (state, nationId, owner) => owner && owner !== nationId && !pairTreaty(state, nationId, owner, 'alliance') && !pairTreaty(state, nationId, owner, 'ceasefire');
/** Nation dangereuse pour `nationId` : en guerre contre elle, ou qui a attaqué quelqu'un dans les `aggressorPeriods` dernières périodes. */
export function dangerousFor(state, nationId, owner, D = defenseRules()) {
  if (!hostileTo(state, nationId, owner)) return false;
  if (pairWar(state, nationId, owner)) return true;
  return recentAggressions(state, D.aggressorPeriods ?? 12).some(a => a.attacker === owner);
}
/** Plus forte armée d'un voisin hostile, telle que l'IA la voit (`dangerOnly` : seulement les nations dangereuses). */
function borderThreat(state, map, nationId, def, seen, dangerOnly = false, withOwner = false) {
  let best = null, by = null;
  for (const n of def.landConnections || []) {
    const owner = state.provinces[n]?.ownerId;
    if (!hostileTo(state, nationId, owner) || (dangerOnly && !dangerousFor(state, nationId, owner, defenseRules(map)))) continue;
    const f = perceivedForce(state, map, nationId, n, seen); f.units.warship = 0; f.wounds.warship = 0;
    if (!best || combatValue(f) > combatValue(best)) { best = f; by = owner; }
  }
  return withOwner ? (best ? { force: best, owner: by } : null) : best;
}
/**
 * Troupes qu'une province peut envoyer défendre une autre : la plus grande part (`shares`) qui la laisse tenir face à ses
 * voisins hostiles et aux armées qui marchent sur elle ; la capitale garde au moins capitalGuard fantassins équivalents.
 */
function donorUnits(ctx, q, avail) {
  const { state, map, nationId, seen } = ctx, p = state.provinces[q], def = ctx.defs.get(q);
  const coming = incomingThreat(state, map, nationId, q, seen);
  if (coming) return null; // elle a sa propre menace
  const border = borderThreat(state, map, nationId, def, seen);
  const fort = p.buildings?.fort || 0, breach = fortBreach(state, q);
  const value = combatValue({ units: avail });
  let cap = 1;
  if (state.nations[nationId]?.capitalId === q) {
    const keep = combatValue({ units: { infantry: A().capitalGuard || 0 } });
    cap = value <= keep ? 0 : (value - keep) / value;
  }
  for (const share of ctx.D.shares || [.85, .7, .5, .35]) {
    const units = sliceOf(avail, Math.min(share, cap));
    // (V23.0.1 : écarter les petites parts — moins de minSend — a été essayé : le fonceur remonte de 47,5 à 67,5 % sur la super-carte,
    // 40 mêmes parties. Une petite armée qui part d'une province que l'ennemi ne voit pas est estimée « prudemment » par lui (vision.js) :
    // elle le dissuade. Effet du brouillard, gardé tel quel ; à revoir avec Jack, cahier V23.0.1.)
    if (!anyLand(units)) continue;
    // Elle garde de quoi tenir face à ses voisins hostiles à la marge `donorMargin` (0,9, comme la V17.5). V23.0.1 (relecture) :
    // la même marge que la province défendue (1 à 1,1) a été essayée contre les allers-retours — le fonceur remontait de 47,5 à
    // 67,5-77,5 % sur la super-carte (40 mêmes parties) : les troupes qui tournent près du front défendent mieux. Gardé à 0,9.
    if (border && !holdsAgainst(splitForce(provinceForce(p), units).rest, border, fort, breach, ctx.D.donorMargin ?? .9)) continue;
    return units;
  }
  return null;
}
/** Lots d'infanterie que l'IA peut se payer (or de la décision) et nourrir (production ≥ consommation prévue). */
function affordableLots(ctx) {
  const { state, nationId } = ctx, cost = RULES.units.infantry.cost;
  const gold = Math.min(ctx.budget, spendableTreasury(state, nationId));
  const room = foodProduction(state, nationId) - plannedConsumption(state, nationId), perLot = RULES.units.infantry.amount * rationOf('infantry');
  return Math.max(0, Math.min(Math.floor(gold / cost), perLot > 0 ? Math.floor(room / perLot) : Infinity, ctx.D.maxLots ?? 10));
}
/**
 * Défend une province contre `threat` (force estimée). `deadline` : dernier jour utile pour un renfort (null : menace à la
 * frontière, pas encore en marche). Renvoie le nombre d'ordres donnés.
 */
function defendProvince(ctx, d, threat, { arriveDay = null, deadline = null } = {}) {
  const { state, map, nationId } = ctx, D = ctx.D, p = state.provinces[d];
  const fort = p.buildings?.fort || 0, breach = fortBreach(state, d), margin = D.holdMargin ?? 1.1;
  const coming = (state.marches || []).filter(m => m.nationId === nationId && !m.returning && (m.toId === d || m.finalId === d) && (deadline === null || m.arriveDay - 1 <= deadline));
  let garrison = mergeAll([garrisonForce(state, d), ...coming.map(m => legacyForce(m))]);
  if (holdsAgainst(garrison, threat, fort, breach, margin)) return 0;
  // Renforts : provinces à soi les plus proches (en jours, escales comprises) qui arrivent à temps.
  const tree = itineraryTree(map, state, nationId, d, { units: { infantry: 1 } });
  const maxDays = deadline === null ? D.stageDays ?? 60 : deadline - state.day + 1;
  const candidates = [...tree].filter(([id, x]) => id !== d && state.provinces[id]?.ownerId === nationId && !ctx.busy.has(id) && !battleAt(state, id) && !isMysteryIsland(id) && x.days <= maxDays)
    .sort((a, b) => a[1].days - b[1].days || a[0].localeCompare(b[0]));
  const plan = [];
  for (const [q] of candidates) {
    if (plan.length >= (D.maxDonors ?? 4)) break;
    const avail = availableForces(state, q);
    if (combatValue({ units: avail }) < combatValue({ units: { infantry: D.minSend ?? 20 } })) continue;
    const units = donorUnits(ctx, q, avail);
    if (!units) continue;
    plan.push({ q, units });
    garrison = mergeForce(garrison, normalizeForce({ units }));
    if (holdsAgainst(garrison, threat, fort, breach, margin)) break;
  }
  // Recrues défensives sur place, si elles sont livrées avant l'arrivée ennemie (une province assiégée ne livre pas).
  let lots = 0;
  const inTime = arriveDay === null || state.day + R.durations.units.infantry - 1 <= arriveDay - 2;
  if (D.recruit !== false && inTime && !holdsAgainst(garrison, threat, fort, breach, margin)) {
    const max = affordableLots(ctx);
    while (lots < max) {
      lots++;
      const g = mergeForce(garrison, normalizeForce({ units: { infantry: lots * RULES.units.infantry.amount } }));
      if (holdsAgainst(g, threat, fort, breach, margin)) break;
    }
    if (lots) garrison = mergeForce(garrison, normalizeForce({ units: { infantry: lots * RULES.units.infantry.amount } }));
  }
  // Cause perdue (même en rassemblant tout) : pas de sacrifice, sauf pour la capitale.
  const capital = state.nations[nationId]?.capitalId === d;
  if (!capital && !holdsAgainst(garrison, threat, fort, breach, margin)) {
    const ratio = combatValue(garrison) * (1 + .25 * fort) / Math.max(1, combatValue(threat) * margin);
    if (ratio < (D.hopeless ?? .6)) { stat(state, 'defenseGivenUp'); return 0; }
  }
  let n = 0;
  for (const { q, units } of plan) {
    const r = queueRouteOrder(state, map, { nationId, fromId: q, toId: d, units });
    if (!r.ok) continue;
    const o = state.orders.find(x => x.id === r.orderId); if (o) o.defend = true;
    n++; stat(state, 'reinforcements'); if (ctx.alert) stat(state, 'alertReinforcements');
  }
  if (lots && queueRecruitment(state, { nationId, provinceId: d, type: 'infantry', lots }).ok) {
    ctx.budget -= lots * RULES.units.infantry.cost; n++;
    stat(state, 'emergencyRecruits'); stat(state, 'defenseLots', lots);
  }
  return n;
}
/**
 * La défense de l'IA (remplace l'aiDefend de la V17.5) : armées hostiles visibles en route vers ses provinces (capitale
 * d'abord, puis la plus proche dans le temps), puis — à sa décision seulement — les menaces massées à ses frontières.
 * `alert` : réaction d'alerte (armées en route seulement). Renvoie le nombre d'ordres donnés.
 */
export function aiDefend(state, map, nationId, { alert = false } = {}) {
  if (state.tutorialMode) return 0;
  const D = defenseRules(map), seen = visibleProvinces(state, map, nationId), capital = state.nations[nationId]?.capitalId;
  const defs = new Map(map.provinces.map(d => [d.id, d]));
  const owned = map.provinces.filter(d => state.provinces[d.id]?.ownerId === nationId);
  const ctx = { state, map, nationId, seen, defs, alert, D, busy: new Set(), budget: Math.floor(spendableTreasury(state, nationId) * (D.recruitShare ?? .7)) };
  const incoming = [];
  for (const d of owned) {
    const t = incomingThreat(state, map, nationId, d.id, seen);
    if (t) { incoming.push({ id: d.id, t }); ctx.busy.add(d.id); }
  }
  incoming.sort((a, b) => Number(b.id === capital) - Number(a.id === capital) || a.t.arriveDay - b.t.arriveDay || a.id.localeCompare(b.id));
  let n = 0;
  const withRules = (foes, run) => { const saved = ctx.D; ctx.D = rulesAgainst(state, map, foes); try { return run(); } finally { ctx.D = saved; } };
  for (const { id, t } of incoming) {
    const foes = [...new Set((state.marches || []).filter(m => (t.marches || []).includes(m.id)).map(m => m.nationId))];
    n += withRules(foes, () => defendProvince(ctx, id, t.force, { arriveDay: t.arriveDay, deadline: lastAssaultDay(t.arriveDay) }));
  }
  if (alert || D.menace === false || !isRealtime(state)) return n;
  // Menaces massées aux frontières (nations dangereuses pour elle), la pire d'abord (écart à combler).
  const menaces = [];
  for (const d of owned) {
    if (ctx.busy.has(d.id) || isMysteryIsland(d.id) || battleAt(state, d.id)) continue;
    const b = borderThreat(state, map, nationId, d, seen, true, true), t = b?.force;
    if (!t || combatValue(t) < combatValue({ units: { infantry: D.menaceMin ?? 100 } })) continue;
    if (rulesAgainst(state, map, [b.owner]).menace === false) continue; // V23.0.1 : Facile, menace d'un joueur humain
    const p = state.provinces[d.id], g = garrisonForce(state, d.id);
    if (holdsAgainst(g, t, p.buildings?.fort || 0, fortBreach(state, d.id), D.holdMargin ?? 1)) continue;
    menaces.push({ id: d.id, t, owner: b.owner, gap: combatValue(t) - combatValue(g) });
  }
  menaces.sort((a, b) => Number(b.id === capital) - Number(a.id === capital) || b.gap - a.gap || a.id.localeCompare(b.id));
  for (const m of menaces) ctx.busy.add(m.id);
  for (const m of menaces.slice(0, D.menaceProvinces ?? 2)) { const k = withRules([m.owner], () => defendProvince(ctx, m.id, m.t)); if (k) { n += k; stat(state, 'menaceDefenses'); } }
  return n;
}
/**
 * Alerte du jour (V23) : chaque IA visée par une NOUVELLE armée hostile en route vers une de ses provinces réagit aujourd'hui
 * (renforts et recrues), sans attendre sa décision. `skip` : l'IA qui décide aujourd'hui (aiReact s'en charge).
 * Mémoire : state.ai.alerted[nationId] = armées déjà vues.
 */
export function aiAlerts(state, map, skip = null) {
  if (!isRealtime(state) || state.tutorialMode || defenseRules(map).alert === false) return 0;
  const marches = state.marches || [];
  let n = 0;
  for (const id of Object.keys(state.nations || {})) {
    if (state.controllers?.[id] !== 'ai' || state.nations[id].eliminated) continue;
    const foes = marches.filter(m => m.nationId !== id && m.hostile && !m.returning && state.provinces[m.toId]?.ownerId === id && !pairTreaty(state, id, m.nationId, 'alliance'));
    state.ai ||= {}; state.ai.alerted ||= {};
    const known = state.ai.alerted[id] || [];
    const fresh = foes.some(m => !known.includes(m.id));
    if (foes.length || known.length) state.ai.alerted[id] = foes.map(m => m.id);
    if (!fresh || id === skip) continue;
    n += aiDefend(state, map, id, { alert: true });
    stat(state, 'alerts');
  }
  return n;
}

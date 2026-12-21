// V19 — Les IA face aux Barbares (docs/V19-barbares-cahier-des-charges.md §5). Mêmes ordres que le joueur.
//  - Attaque d'une province barbare voisine seulement avec une armée qui la prend contre margin × sa garnison (1,5 ; la
//    simulation du vrai combat, aiAttackSlice), et sans guerre dangereuse en cours (ennemi voisin qui pèse au moins
//    dangerRatio × sa force). Le Bâtisseur y pense avant ses autres attaques (terres fertiles) ; le Conquérant préfère les
//    nations : seulement une province « facile » (conquerorMargin × la garnison) et s'il n'a rien lancé d'autre.
//  - Rassemblement : une IA sans cible de guerre amène ses troupes de l'intérieur vers sa frontière barbare.
//  - Invasion : la cible se défend comme contre une armée (ai-schedule.js, aiDefend : la horde est une menace) ; le Héros
//    allié de la cible envoie une part de ses troupes voisines défendre la province visée ; le Traître voisin en profite.
import { combatValue, provinceForce } from '../combat.js';
import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { aliveNations, allied, strengthOf } from '../leaders.js';
import { barbarianProvinces, hasBarbarians } from '../barbarians.js';
import { invasionFrontOf, invasionTargetOf } from '../realtime/invasions.js';
import { noteAttack } from '../realtime/ai-schedule.js';
import { aiAttackSlice, marchShare } from './ai.js';
import { landThreat } from './ai-naval.js';
import { availableForces, queueMoveOrder } from './orders.js';
import { queueRouteOrder } from '../realtime/itinerary.js';
import { pairWar } from './shared.js';

const A = () => RULES.realtime.barbarians.ai;
const defOf = (map, id) => map.provinces.find(p => p.id === id);
const pendingTo = (state, nationId, toId) => (state.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === nationId && o.toId === toId);
const marchingTo = (state, nationId, toId) => (state.marches || []).some(m => m.nationId === nationId && m.toId === toId && !m.returning);

/** Guerre dangereuse : en guerre avec une nation voisine qui pèse au moins dangerRatio × sa force. */
export function dangerousWar(state, map, nationId) {
  const me = strengthOf(state, nationId) || 1;
  const mine = new Set(map.provinces.filter(p => state.provinces[p.id]?.ownerId === nationId).map(p => p.id));
  const borders = n => map.provinces.some(p => state.provinces[p.id]?.ownerId === n && (p.landConnections || []).some(x => mine.has(x)));
  return aliveNations(state).some(n => n !== nationId && pairWar(state, nationId, n) && strengthOf(state, n) >= A().dangerRatio * me && borders(n));
}
/**
 * V19.1 (Jack, 14/12/2026 : « on ne peut pas gagner tant qu'il reste des Barbares ») : `nationId` remplit une condition de
 * victoire par conquête (les 5 capitales, ou dernière nation debout ; pour la nation du joueur : seule avec ses alliés) mais
 * des provinces barbares restent → elle doit aller les soumettre (sinon la partie attendrait le chrono).
 */
export function mustSubdueBarbarians(state, nationId) {
  if (!hasBarbarians(state) || !barbarianProvinces(state).length || !state.nations[nationId] || state.nations[nationId].eliminated) return false;
  const caps = [...new Set(Object.values(state.nations).map(n => n.capitalId).filter(Boolean))];
  if (caps.length && caps.every(c => state.provinces[c]?.ownerId === nationId)) return true;
  const others = aliveNations(state).filter(id => id !== nationId);
  if (!others.length) return true;
  // Victoire en alliance retenue : il ne reste que le joueur et ses alliés → le joueur ET ses alliés vont soumettre les Barbares.
  const me = state.playerNationId, group = me && !state.nations[me]?.eliminated ? aliveNations(state).filter(id => id !== me) : [];
  return group.length > 0 && group.every(id => allied(state, me, id)) && (nationId === me || group.includes(nationId));
}
/**
 * V19.1 : victoire retenue — rassemblement. La province à soi qui touche la terre barbare la moins gardée (sinon la mieux
 * fournie) reçoit les troupes libres des autres provinces sans menace (itinéraire par ses terres et celles des alliés).
 * Une marche par province et par décision ; la capitale garde sa garde (`marchShare`). Renvoie le nombre d'ordres.
 */
export function gatherAgainstBarbarians(state, map, nationId, marchShare) {
  if (!hasBarbarians(state)) return 0;
  const wild = new Set(barbarianProvinces(state));
  if (!wild.size) return 0;
  const owned = map.provinces.filter(d => state.provinces[d.id]?.ownerId === nationId);
  const value = id => combatValue({ units: availableForces(state, id) });
  const fronts = owned.map(p => ({ id: p.id, w: (p.landConnections || []).filter(id => wild.has(id)).map(id => troops(state, id)) })).filter(x => x.w.length)
    .sort((a, b) => Math.min(...a.w) - Math.min(...b.w) || value(b.id) - value(a.id) || a.id.localeCompare(b.id));
  const stage = fronts[0]?.id || [...owned].sort((a, b) => value(b.id) - value(a.id) || a.id.localeCompare(b.id))[0]?.id;
  if (!stage) return 0;
  let n = 0;
  for (const p of owned) {
    if (p.id === stage || landThreat(map, state, nationId, p.id) > 0) continue;
    if ((state.marches || []).some(m => m.nationId === nationId && m.fromId === p.id && m.startDay === state.day)) continue;
    const available = availableForces(state, p.id);
    if (combatValue({ units: available }) < combatValue({ units: { infantry: 60 } })) continue;
    const share = marchShare(state, nationId, p.id, available);
    const units = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * share)]));
    if (LAND_UNIT_TYPES.some(k => units[k]) && queueRouteOrder(state, map, { nationId, fromId: p.id, toId: stage, units }).ok) n++;
  }
  return n;
}
/**
 * Attaques contre les Barbares de la décision du jour. `launched` / `quota` : attaques déjà lancées et quota de la fenêtre.
 * Renvoie le nombre d'attaques lancées.
 */
export function aiBarbarianAttacks(state, map, nationId, { nature, arch, launched = 0, quota = 1, oneAttack = false, finishing = false } = {}) {
  if (!hasBarbarians(state) || state.tutorialMode) return 0;
  const wild = new Set(barbarianProvinces(state));
  // V19.1 : `finishing` (victoire retenue par les Barbares) — plus de quota ni de préférence de caractère, la règle 1,5 × reste.
  if (!wild.size || (!finishing && (launched >= quota || (oneAttack && launched)))) return 0;
  const conqueror = arch === 'conquerant' && !finishing;
  if (conqueror && launched) return 0;
  if (dangerousWar(state, map, nationId)) return 0;
  const margin = conqueror ? A().conquerorMargin : A().margin;
  const owned = map.provinces.filter(p => state.provinces[p.id]?.ownerId === nationId);
  const options = owned.flatMap(p => (p.landConnections || []).filter(id => wild.has(id)).map(to => ({ from: p.id, to })))
    .filter(x => !pendingTo(state, nationId, x.to) && !marchingTo(state, nationId, x.to))
    .sort((a, b) => troops(state, a.to) - troops(state, b.to) || a.to.localeCompare(b.to) || a.from.localeCompare(b.from));
  if (state.nations[nationId]?.food?.famine) return 0; // affamée, son armée frappe moins fort : pas d'aventure
  for (const x of options) {
    const units = aiAttackSlice(state, map, nationId, x.from, x.to, margin, 'land');
    // La simulation du combat ET la règle écrite : une armée qui vaut au moins `margin` × la garnison (valeur de combat).
    if (!units || combatValue({ units }) < margin * combatValue(provinceForce(state.provinces[x.to]))) continue;
    if (queueMoveOrder(state, map, { nationId, fromId: x.from, toId: x.to, units }).ok) { noteAttack(state, nationId); return 1; }
  }
  // V19.1 : victoire retenue et aucune terre barbare voisine de ses provinces (elles touchent seulement des alliés) : attaque
  // lointaine (itinéraire par ses provinces et celles de ses alliés) depuis sa plus grosse armée, avec la même marge.
  if (finishing && !options.length) return farBarbarianAttack(state, map, nationId, wild, margin);
  return 0;
}
/**
 * V19.1 : ordre lointain contre la terre barbare la moins gardée, depuis la province la mieux fournie (85 % de ses troupes).
 * V19.2 (relecture V19.1) : jamais depuis une province menacée par la terre (landThreat), et la capitale garde sa garde
 * (marchShare : RULES.realtime.ai.capitalGuard), comme pour tout redéploiement de l'IA.
 */
function farBarbarianAttack(state, map, nationId, wild, margin) {
  if ([...wild].some(id => pendingTo(state, nationId, id) || marchingTo(state, nationId, id) || (state.marches || []).some(m => m.nationId === nationId && m.finalId === id && !m.returning))) return 0;
  const target = [...wild].sort((a, b) => troops(state, a) - troops(state, b) || a.localeCompare(b))[0];
  const need = margin * combatValue(provinceForce(state.provinces[target]));
  const from = map.provinces.filter(p => state.provinces[p.id]?.ownerId === nationId && !(landThreat(map, state, nationId, p.id) > 0))
    .map(p => { const available = availableForces(state, p.id), share = marchShare(state, nationId, p.id, available);
      return { id: p.id, units: Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * share)])) }; })
    .sort((a, b) => combatValue({ units: b.units }) - combatValue({ units: a.units }) || a.id.localeCompare(b.id))[0];
  if (!from || combatValue({ units: from.units }) < need) return 0;
  if (queueRouteOrder(state, map, { nationId, fromId: from.id, toId: target, units: from.units }).ok) { noteAttack(state, nationId); return 1; }
  return 0;
}
const troops = (state, id) => LAND_UNIT_TYPES.reduce((n, k) => n + (state.provinces[id]?.units?.[k] || 0), 0);

/**
 * Sans cible de guerre : les troupes d'une province de l'intérieur (qui ne touche pas les Barbares, sans menace) marchent vers
 * la province voisine à soi qui touche les Barbares (une marche par décision). La capitale garde sa garde (`keepShare`).
 */
export function stageToWild(state, map, nationId, marchShare) {
  if (!hasBarbarians(state)) return false;
  const wild = new Set(barbarianProvinces(state));
  if (!wild.size) return false;
  const front = d => (d?.landConnections || []).some(id => wild.has(id));
  for (const p of map.provinces.filter(d => state.provinces[d.id]?.ownerId === nationId)) {
    if (front(p) || landThreat(map, state, nationId, p.id) > 0) continue;
    const available = availableForces(state, p.id);
    if (combatValue({ units: available }) < combatValue({ units: { infantry: 60 } })) continue;
    const to = (p.landConnections || []).filter(id => state.provinces[id]?.ownerId === nationId && front(defOf(map, id))).sort()[0];
    if (!to) continue;
    const share = marchShare(state, nationId, p.id, available);
    const units = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * share)]));
    if (LAND_UNIT_TYPES.some(k => units[k]) && queueMoveOrder(state, map, { nationId, fromId: p.id, toId: to, units }).ok) return true;
  }
  return false;
}
/** Le Héros allié de la nation envahie envoie une part de ses troupes voisines défendre la province visée (passage). */
export function heroHelpsInvaded(state, map, nationId) {
  const target = invasionTargetOf(state), front = invasionFrontOf(state);
  if (!target || !front || target === nationId || !allied(state, nationId, target) || state.provinces[front]?.ownerId !== target) return false;
  if (pendingTo(state, nationId, front) || marchingTo(state, nationId, front)) return false;
  for (const id of (defOf(map, front)?.landConnections || []).filter(x => state.provinces[x]?.ownerId === nationId).sort()) {
    if (landThreat(map, state, nationId, id) > 0) continue;
    const available = availableForces(state, id);
    const units = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * A().heroShare)]));
    if (LAND_UNIT_TYPES.some(k => units[k]) && queueMoveOrder(state, map, { nationId, fromId: id, toId: front, units }).ok) return true;
  }
  return false;
}
/** Le Traître voisin de la nation envahie (non alliée) en profite : elle devient une cible de guerre. */
export function traitorPreyOfInvasion(state, map, nationId) {
  const target = invasionTargetOf(state);
  if (!target || target === nationId || allied(state, nationId, target) || state.nations[target]?.eliminated) return null;
  const inv = state.barbarians?.invasion;
  if (!inv || inv.phase === 'return') return null; // pendant la campagne seulement (pas au préavis)
  const mine = new Set(map.provinces.filter(p => state.provinces[p.id]?.ownerId === nationId).map(p => p.id));
  const borders = map.provinces.some(p => state.provinces[p.id]?.ownerId === target && (p.landConnections || []).some(x => mine.has(x)));
  return borders ? target : null;
}

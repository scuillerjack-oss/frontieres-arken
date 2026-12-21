// Moteur — ordres du joueur et des IA : forces disponibles, construction, recrutement, déplacement.

import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { hasPassage, stationedAt, stationedForce } from '../passage.js';
import { legalDestinations, seaMoveRefusal } from './sea-routes.js';
import { nationName, safeNum, spendableTreasury, sum } from './shared.js';
import { lockRefusal } from '../realtime/help-missions.js';
import { isMysteryIsland } from '../mystery-island.js';
import { rewardBuildingsLeft, takeRewardBuilding } from '../rewards.js';

/** V16.2 : refus clair sur l'île mystérieuse (rien ne s'y construit ni ne s'y recrute ; seule la super banque existe). */
export const MYSTERY_BUILD_REFUSAL = 'Île mystérieuse : on n’y construit rien et on n’y recrute personne (seule la super banque existe). Pour la garder, envoyez-y des troupes.';
/** V17.5b (Jack) : une province où une bataille est en cours ne construit rien et ne recrute personne. */
/** V18 : refus d'un navire de guerre ou d'un port sur une carte sans mer (super-continent). */
/** V18.0.1 : cartes sans mer jouable (identifiants ; le moteur ne lit pas la géométrie). Test : identique au registre des cartes. */
export const LAND_ONLY_MAP_IDS = Object.freeze(['arken-v18-continent']);
export const landOnlyGame = state => LAND_ONLY_MAP_IDS.includes(state?.mapId);
export const NO_SEA_REFUSAL = 'Super-continent : aucun accès à la mer, ni port ni navire de guerre. Toute la guerre se fait par la terre.';
export const underAttack = (state, provinceId) => (state.battles || []).some(b => b.provinceId === provinceId);
export const UNDER_ATTACK_BUILD_REFUSAL = 'Province attaquée : impossible de construire pendant la bataille (les chantiers en cours reprendront après)';
export const UNDER_ATTACK_RECRUIT_REFUSAL = 'Province attaquée (assiégée) : impossible de recruter pendant la bataille';

function reservedAt(state, fromId, nationId = null) {
  return (state.orders || []).filter(o => (o.kind === 'move' || o.kind === 'bombard') && o.fromId === fromId && o.status === 'pending' && (!nationId || o.nationId === nationId)).reduce((out, o) => {
    for (const k of LAND_UNIT_TYPES) out[k] = (out[k] || 0) + (o.units?.[k] || 0);
    out.warships = (out.warships || 0) + (o.warships || 0); return out;
  }, {});
}
/**
 * Forces encore libres dans une province. V13.4 : `nationId` (facultatif) = la nation qui donne l'ordre ; si ce n'est
 * pas le propriétaire, ce sont ses troupes STATIONNÉES chez son allié qui comptent.
 */
export function availableForces(state, fromId, nationId = null) {
  const p = state.provinces[fromId];
  if (p && nationId && p.ownerId !== nationId) {
    const f = stationedForce(state, fromId, nationId), held = reservedAt(state, fromId, nationId);
    return Object.fromEntries([...LAND_UNIT_TYPES.map(k => [k, Math.max(0, f.units[k] - (held[k] || 0))]), ['warships', Math.max(0, f.units.warship - (held.warships || 0))]]);
  }
  const held = reservedAt(state, fromId, p ? p.ownerId : null);
  if (!p) return Object.fromEntries([...LAND_UNIT_TYPES, 'warships'].map(k => [k, 0]));
  return Object.fromEntries([...LAND_UNIT_TYPES.map(k => [k, Math.max(0, (p.units[k] || 0) - (held[k] || 0))]), ['warships', Math.max(0, (p.warships || 0) - (held.warships || 0))]]);
}

export function queuedOrder(state, order) {
  state.orders ||= [];
  if (!order.id) {
    state.orderSequence = Math.max(1, Number(state.orderSequence) || 1);
    while (state.orders.some(existing => existing.id === `o${state.orderSequence}`)) state.orderSequence++;
    order.id = `o${state.orderSequence++}`;
  }
  state.orders.push({ ...order, turn: state.turn, status: 'pending' });
  return { ok: true, orderId: order.id };
}
const BUILDING_CAP_ERRORS = {
  bank: 'Une seule banque par province (déjà construite ou en construction)',
  factory: 'Une seule usine par province (déjà construite ou en construction)',
  fort: 'Forteresse déjà au niveau 3 (maximum), en comptant les niveaux en construction',
  port: 'Un port existe ou est déjà en construction',
  farm: 'Ferme déjà au niveau 5 (maximum), en comptant le niveau en construction'
};
/** Nombre d'exemplaires d'un bâtiment dans une province : construits + en file + commandés ce tour. */
export function buildingCount(state, provinceId, type) {
  const p = state.provinces[provinceId];
  const active = (state.productionQueue || []).filter(q => q.kind === 'building' && q.provinceId === provinceId && q.type === type).length;
  const pending = (state.orders || []).filter(o => o.kind === 'construction' && o.provinceId === provinceId && o.type === type && o.status === 'pending').length;
  return (p?.buildings?.[type] || 0) + active + pending;
}
export const FARM_IN_PROGRESS = 'Ferme : un niveau est déjà en construction, attendez qu’il soit terminé';
export const FARM_REALTIME_ONLY = 'Ferme : seulement dans une partie en temps réel';
export const FORT_IN_PROGRESS = 'Forteresse : un niveau est déjà en construction, attendez qu’il soit terminé';
/** V21 : raison du refus d'une construction (ou null) et son coût, sans rien modifier ; `free` : bâtiment gratuit (pub récompensée), sans contrôle du trésor. */
export function constructionCheck(state, { nationId, provinceId, type }, { free = false } = {}) {
  const p = state.provinces[provinceId], r = RULES.buildings[type];
  if (!p || p.ownerId !== nationId) return { error: 'Province non contrôlée' };
  if (isMysteryIsland(provinceId)) return { error: MYSTERY_BUILD_REFUSAL };
  if (!r) return { error: 'Construction indisponible' };
  if (underAttack(state, provinceId)) return { error: UNDER_ATTACK_BUILD_REFUSAL };
  if (r.realtimeOnly && state.mode !== 'realtime') return { error: FARM_REALTIME_ONLY };
  if (type === 'port' && !p.portSite) return { error: landOnlyGame(state) ? NO_SEA_REFUSAL : 'Cette province ne peut pas accueillir de port' };
  const count = buildingCount(state, provinceId, type);
  if (count >= (r.max ?? Infinity)) return { error: BUILDING_CAP_ERRORS[type] || 'Maximum atteint dans cette province' };
  if (type === 'fort' && count > (p.buildings.fort || 0)) return { error: FORT_IN_PROGRESS };
  if (type === 'farm' && count > (p.buildings.farm || 0)) return { error: FARM_IN_PROGRESS };
  const cost = Array.isArray(r.costs) ? r.costs[count] : r.cost;
  if (!free && spendableTreasury(state, nationId) < cost) return { error: 'Trésor insuffisant ou réservé à un cessez-le-feu', cost };
  return { error: null, cost, count };
}
/**
 * V21 : bâtiment GRATUIT d'une pub récompensée 🎁 (docs/V21-modele-economique.md §3) : posé tout de suite, sans payer ni
 * attendre, mêmes plafonds et interdits qu'une construction normale (province à soi, pas attaquée, maximum, un niveau à la fois).
 */
export function placeRewardBuilding(state, { nationId, provinceId, type }) {
  if (rewardBuildingsLeft(state, nationId) <= 0) return { ok: false, error: 'Aucun bâtiment gratuit en réserve' };
  const check = constructionCheck(state, { nationId, provinceId, type }, { free: true });
  if (check.error) return { ok: false, error: check.error };
  takeRewardBuilding(state, nationId);
  const p = state.provinces[provinceId];
  p.buildings[type] = Math.min((p.buildings[type] || 0) + 1, RULES.buildings[type].max ?? Infinity);
  state.events.push({ turn: state.turn, type: 'project-started', kind: 'construction', productionType: type, provinceId, nationId, amount: 1, reward: true });
  state.events.push({ turn: state.turn, type: 'production-complete', kind: 'building', productionType: type, provinceId, nationId, amount: 1, reward: true });
  return { ok: true, type, provinceId, left: rewardBuildingsLeft(state, nationId) };
}
export function queueConstruction(state, { nationId, provinceId, type }) {
  const p = state.provinces[provinceId], r = RULES.buildings[type];
  if (!p || p.ownerId !== nationId) return { ok: false, error: 'Province non contrôlée' };
  if (isMysteryIsland(provinceId)) return { ok: false, error: MYSTERY_BUILD_REFUSAL };
  if (!r) return { ok: false, error: 'Construction indisponible' };
  // V17.5b (Jack) : pas de chantier (forteresse comprise) dans une province attaquée.
  if (underAttack(state, provinceId)) return { ok: false, error: UNDER_ATTACK_BUILD_REFUSAL };
  // V17.4 : la ferme n'existe qu'en temps réel (la nourriture n'existe pas au tour par tour).
  if (r.realtimeOnly && state.mode !== 'realtime') return { ok: false, error: FARM_REALTIME_ONLY };
  if (type === 'port' && !p.portSite) return { ok: false, error: landOnlyGame(state) ? NO_SEA_REFUSAL : 'Cette province ne peut pas accueillir de port' }; // V18
  const count = buildingCount(state, provinceId, type);
  // V10 : plafonds par province, file de construction comprise (RULES.buildings[type].max).
  if (count >= (r.max ?? Infinity)) return { ok: false, error: BUILDING_CAP_ERRORS[type] || 'Maximum atteint dans cette province' };
  // V13.3 (Jack) : la forteresse se construit un niveau à la fois — le niveau 2 ne se lance qu'une fois le 1 terminé.
  if (type === 'fort' && count > (p.buildings.fort || 0)) return { ok: false, error: FORT_IN_PROGRESS };
  // V17.4 : la ferme aussi (« Ferme : un niveau est déjà en construction »).
  if (type === 'farm' && count > (p.buildings.farm || 0)) return { ok: false, error: FARM_IN_PROGRESS };
  const cost = Array.isArray(r.costs) ? r.costs[count] : r.cost;
  if (spendableTreasury(state,nationId) < cost) return { ok: false, error: 'Trésor insuffisant ou réservé à un cessez-le-feu' };
  state.nations[nationId].treasury -= cost;
  return { ...queuedOrder(state, { kind: 'construction', nationId, provinceId, type, cost, duration: r.turns }), cost };
}

/** V17.18.1 : raison du refus d'un recrutement (ou null), sans rien modifier. `extraCost` = or déjà engagé par la même commande. */
export function recruitmentRefusal(state, { nationId, provinceId, type, lots = 1 }, extraCost = 0) {
  const p = state.provinces[provinceId], r = RULES.units[type], count = Math.max(1, Math.floor(safeNum(lots)));
  if (!p || p.ownerId !== nationId) return 'Province non contrôlée';
  if (isMysteryIsland(provinceId)) return MYSTERY_BUILD_REFUSAL;
  if (!r) return 'Unité inconnue';
  // V17.5 (décidé par le chef de projet) : pas de recrutement dans une province assiégée (bataille en cours).
  if (underAttack(state, provinceId)) return UNDER_ATTACK_RECRUIT_REFUSAL;
  // V18 : super-continent (aucune province n'a d'accès à la mer) : pas de navire de guerre du tout.
  // V18.0.1 : décidé par la carte de la partie (state.mapId), pas par l'absence de point de port.
  if (r.requiresPort && landOnlyGame(state)) return NO_SEA_REFUSAL;
  // V13 : un navire de guerre exige un port CONSTRUIT et une usine dans la même province (le point de port ne suffit pas).
  if (r.requiresPort && r.requiresFactory && (!p.buildings.port || !p.buildings.factory))
    return `Navire de guerre : il faut un port construit et une usine dans cette province (manque : ${[!p.buildings.port && 'port', !p.buildings.factory && 'usine'].filter(Boolean).join(' et ')})`;
  if (r.requiresFactory && !p.buildings.factory) return 'Usine requise';
  if (r.requiresPort && !p.buildings.port) return 'Port requis';
  if (spendableTreasury(state, nationId) < r.cost * count + safeNum(extraCost)) return 'Trésor insuffisant ou réservé à un cessez-le-feu';
  return null;
}

/**
 * V17.18.1 : commande de plusieurs types d'un coup (fenêtre « Recrutement ») vérifiée en entier AVANT de payer quoi que ce
 * soit : renvoie le premier refus (préfixé du nom de la troupe) ou null. `lotsByType` = { infantry: 2, armor: 1, … }.
 */
export function recruitmentBatchRefusal(state, { nationId, provinceId, lotsByType = {} }) {
  let engaged = 0;
  for (const [type, lots] of Object.entries(lotsByType)) {
    const count = Math.floor(safeNum(lots));
    if (count <= 0) continue;
    const why = recruitmentRefusal(state, { nationId, provinceId, type, lots: count }, engaged);
    if (why) return RULES.units[type] ? `${RULES.units[type].label} : ${why}` : why;
    engaged += RULES.units[type].cost * count;
  }
  return null;
}

export function queueRecruitment(state, { nationId, provinceId, type, lots = 1 }) {
  const r = RULES.units[type], count = Math.max(1, Math.floor(safeNum(lots)));
  const refusal = recruitmentRefusal(state, { nationId, provinceId, type, lots: count });
  if (refusal) return { ok: false, error: refusal };
  const cost = r.cost * count;
  state.nations[nationId].treasury -= cost;
  return { ...queuedOrder(state, { kind: 'recruitment', nationId, provinceId, type, lots: count, amount: r.amount * count, cost, duration: r.turns }), cost, amount: r.amount * count };
}

export function queueMoveOrder(state, map, { nationId, fromId, toId, units = {}, warships = 0 }) {
  const from = state.provinces[fromId], route = legalDestinations(map, state, fromId).find(x => x.id === toId);
  // V13.4 : on peut aussi donner un ordre à ses troupes stationnées chez un allié.
  const guest = from && from.ownerId !== nationId && hasPassage(state, nationId, from.ownerId) && stationedAt(state, fromId, nationId);
  if (!from || (from.ownerId !== nationId && !guest)) return { ok: false, error: 'Origine non contrôlée' };
  if (!route) {
    // V13 : message clair pour une destination sur une autre île (pas de point de port, ou pas le port d'arrivée).
    const refusal = seaMoveRefusal(map, state, fromId, toId);
    if (refusal) return { ok: false, error: refusal };
    return { ok: false, error: 'Aucune route visible ou aucun port opérationnel' };
  }
  // V13 : on n'attaque pas un allié. V13.4 : l'alliance donne le droit de passage — un ordre vers une province alliée
  // est un PASSAGE (les troupes y stationnent et la défendent), sauf si la rupture de l'alliance est déjà ordonnée.
  const targetOwner = state.provinces[toId]?.ownerId;
  const passage = Boolean(targetOwner && targetOwner !== nationId && hasPassage(state, nationId, targetOwner) && !pendingBreak(state, nationId, targetOwner));
  const available = availableForces(state, fromId, nationId), committed = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.max(0, Math.floor(safeNum(units[k])))]));
  if (LAND_UNIT_TYPES.some(k => committed[k] > available[k])) return { ok: false, error: 'Ces unités sont déjà réservées dans un autre ordre' };
  const ships = Math.max(0, Math.floor(safeNum(warships)));
  if (ships > available.warships) return { ok: false, error: 'Ces navires sont déjà réservés dans un autre ordre' };
  if (!sum(committed) && !ships) return { ok: false, error: 'Aucune force sélectionnée' };
  // V10 : les navires de guerre ne se battent qu'en mer ; ils ne se déplacent que par mer.
  if (ships && route.type !== 'sea') return { ok: false, error: 'Les navires de guerre ne se déplacent que par mer' };
  // V17.16.1 : aide envoyée chez un allié = bloquée RULES.realtime.helpMission.days jours (retour anticipé : grand danger chez soi).
  const lock = guest && state.mode === 'realtime' ? lockRefusal(state, { nationId, fromId, toId, amount: sum(committed), hostName: nationName(map, from.ownerId) }) : null;
  if (lock?.error) return { ok: false, error: lock.error, locked: true };
  if (lock?.early) state.events.push({ turn: state.turn, day: state.day, type: 'aid-leave', reason: 'danger', nationId, target: from.ownerId, provinceId: fromId, toId, dangerId: lock.danger, amount: sum(committed) });
  return queuedOrder(state, { kind: 'move', nationId, fromId, toId, units: committed, warships: ships, routeType: route.type, ...(route.type === 'sea' ? { via: route.via, turns: route.turns } : {}), ...(passage ? { passage: true } : {}), ...(guest ? { guest: true } : {}) });
}
const pendingBreak = (state, nationId, target) => (state.orders || []).some(o => o.kind === 'diplomacy' && o.action === 'break' && o.status === 'pending' && o.nationId === nationId && o.target === target);
// Kept as a compatibility name; since V4 this only queues an order.
export const moveForce = queueMoveOrder;

// V19 — Les Barbares des Terres sauvages (docs/V19-barbares-cahier-des-charges.md). Module PUR : ni DOM, ni hasard, ni date.
//
// Super-continent (nouvelles parties seulement, carte `mapVersion` 19) : 12 provinces sauvages b01…b12 (`wild` sur la carte).
//   - Une province barbare n'a pas de propriétaire (`ownerId: null`, comme la garnison neutre de l'île mystérieuse) : elle
//     n'est pas une nation (ni diplomatie, ni classement, ni capitale). Garnison de départ : RULES.realtime.barbarians.garrison
//     (places fortes : `stronghold`), × la difficulté. Elle ne bouge jamais ; elle grossit de 10 % par an (invasions.js).
//   - Ses troupes sont toujours connues de tous (vision.js), sans ballon ; on ne peut que l'attaquer (pas de forteresse).
//   - Prise par une nation : terres fertiles (3 × les vivres d'une province, food.js), moitié de l'or (income.js).
//   - Une province de nation prise par une invasion devient barbare (`state.barbarians.lands`) : elle repart à la moitié de
//     la garnison de départ.
// État (sauvegardé) : state.barbarians = { wild: [ids des terres fertiles], lands: { id: garnison de départ }, nextDay,
//   notice, invasion, history, grownDay } ; absent sur les îles et sur une partie du super-continent d'avant la V19.
import { LAND_UNIT_TYPES, RULES } from './constants.js';
import { guardianGarrison, isGuardianLand } from './guardians.js';

const B = () => RULES.realtime.barbarians;
/** Clé des Barbares dans les tableaux de pertes et les événements (pas une nation). */
export const BARBARIANS_KEY = 'barbares';
export const BARBARIANS_NAME = 'les Barbares';
export const WILD_NAME = 'Terres sauvages';
/** La partie a-t-elle des Barbares ? */
export const hasBarbarians = state => Boolean(state?.barbarians && typeof state.barbarians === 'object');
/** Terre sauvage (fertile), quel que soit son propriétaire. */
export const isWildLand = (state, provinceId) => hasBarbarians(state) && (state.barbarians.wild || []).includes(provinceId);
/** V22 : terre des Barbares eux-mêmes (pas une province des Gardiens de l'île mystérieuse). */
export const isHordeLand = (state, provinceId) => isBarbarianProvince(state, provinceId) && !isGuardianLand(state, provinceId);
/** Province tenue par les Barbares (sans propriétaire, terre sauvage ou province reprise par une invasion). */
export const isBarbarianProvince = (state, provinceId) => hasBarbarians(state) && Boolean(state.barbarians.lands?.[provinceId])
  && Boolean(state.provinces?.[provinceId]) && state.provinces[provinceId].ownerId == null;
/** Toutes les provinces tenues par les Barbares (ordre des identifiants). */
export const barbarianProvinces = state => hasBarbarians(state) ? Object.keys(state.barbarians.lands || {}).filter(id => isBarbarianProvince(state, id)).sort() : [];
/** V22 : provinces des Barbares eux-mêmes (sans les Gardiens de l'île mystérieuse) : sources des invasions, croissance, guerre. */
export const hordeProvinces = state => barbarianProvinces(state).filter(id => !isGuardianLand(state, id));
/** Multiplicateur des garnisons selon le niveau (Facile 0,7, Normal 1, Difficile 1,2). */
export const garrisonFactor = state => B().difficulty[state?.difficulty] ?? 1;
/**
 * V19.1 (Jack, 14/12/2026 : « on ne peut pas gagner tant qu'il reste des Barbares sur la carte ») : nombre de provinces
 * encore tenues par les Barbares (terres sauvages et provinces reprises par une invasion) ; 0 sur une carte sans Barbares.
 * Tant qu'il en reste, aucune victoire par conquête (5 capitales, dernière nation, victoire en alliance) : realtime/end.js.
 */
export const barbariansLeft = state => barbarianProvinces(state).length;
/** Garnison de départ d'une province sauvage (place forte ou non), × le niveau. */
export function startGarrison(stronghold, factor = 1) {
  const base = stronghold ? B().stronghold : B().garrison;
  return Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.round((base[k] || 0) * factor)]));
}
/** Province barbare de départ (create-game-state.js). */
export function newBarbarianProvince(units) {
  return {
    ownerId: null, units: Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, units[k] || 0])), warships: 0,
    wounds: Object.fromEntries([...LAND_UNIT_TYPES, 'warship'].map(k => [k, 0])),
    portSite: false, buildings: { bank: 0, factory: 0, fort: 0, port: 0 }
  };
}
/** État des Barbares d'une nouvelle partie sur une carte qui a des terres sauvages ; null sinon. */
// V22 : garnison de départ propre à la carte (super-carte : bandes et îles barbares, `map.wild.garrisonScale` / `isleScale`).
const wildScale = (map, p) => (p.isle ? Number(map?.wild?.isleScale) : Number(map?.wild?.garrisonScale)) || 1;
export function newBarbariansState(map, state) {
  const wild = (map?.provinces || []).filter(p => p.wild);
  // V22 : les Gardiens de l'île mystérieuse (super-carte) partagent cet état (guardians.js) : provinces muettes, sans invasion.
  const guards = (map?.provinces || []).filter(p => p.guardian);
  if (!wild.length && !guards.length) return null;
  const f = garrisonFactor(state);
  return {
    wild: wild.map(p => p.id).sort(),
    lands: Object.fromEntries([...wild.map(p => [p.id, startGarrison(p.stronghold, f * wildScale(map, p))]), ...guards.map(p => [p.id, guardianGarrison(p.sanctuary, f)])]),
    strongholds: wild.filter(p => p.stronghold).map(p => p.id).sort(),
    ...(Number(map?.wild?.hordeScale) && map.wild.hordeScale !== 1 ? { hordeScale: map.wild.hordeScale } : {}),
    ...(guards.length ? { guardians: guards.map(p => p.id).sort(), sanctuary: guards.find(p => p.sanctuary)?.id ?? null } : {}),
    nextDay: null, notice: null, invasion: null, history: [], seq: 0, grownDay: 1
  };
}
/** Nombre de troupes d'une garnison (unités terrestres). */
export const troopCount = units => LAND_UNIT_TYPES.reduce((n, k) => n + (Number(units?.[k]) || 0), 0);
/** « environ 600 » : effectif arrondi à 50 près (garnisons barbares, toujours connues de tous). */
export const roughly = n => Math.max(0, Math.round((Number(n) || 0) / 50) * 50);
/** Facteur de vivres d'une province pour son propriétaire : 3 sur une terre sauvage, 1 ailleurs. */
export const foodFactorOf = (state, provinceId) => isWildLand(state, provinceId) ? B().foodFactor : 1;
/**
 * V19.6 (bêta de Jack du 20/12/2026 : « si un des dirigeants ou le joueur attaque les barbares, il rentre en guerre avec eux,
 * ça se rougit, et une fois en guerre avec les barbares il n'y a pas d'alliance possible ») : nations en guerre avec les
 * Barbares — celles qui ont attaqué une terre barbare, et celles qu'une invasion a frappées. Guerre sans fin (ni paix, ni
 * trêve, ni alliance : les Barbares ne sont pas une nation). Mémoire : state.barbarians.wars (triée), créée à la volée.
 */
export const atWarWithBarbarians = (state, nationId) => hasBarbarians(state) && Boolean(nationId) && (state.barbarians.wars || []).includes(nationId);
export function enterBarbarianWar(state, nationId) {
  if (!hasBarbarians(state) || !nationId || !state.nations?.[nationId] || atWarWithBarbarians(state, nationId)) return false;
  state.barbarians.wars = [...(state.barbarians.wars || []), nationId].sort();
  state.events?.push({ turn: state.turn, type: 'barbarian-war', nationId, ...(Number.isFinite(state.day) ? { day: state.day } : {}) });
  return true;
}

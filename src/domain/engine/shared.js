// Moteur — petits outils communs : lecture de la carte, relations, trésor disponible, conseils.

import { LAND_UNIT_TYPES } from '../constants.js';

export const sum = units => LAND_UNIT_TYPES.reduce((n, k) => n + (Number(units?.[k]) || 0), 0);
/** V23.1.1 : nom hérité de tout objet JavaScript (« toString », « __proto__ », « constructor »…) : jamais une nation. */
export const isInheritedName = id => typeof id === 'string' && id in Object.prototype;
/** V23.1.1 : vraie nation de la partie (`state.nations[id]` seul acceptait les noms hérités). */
export const isNation = (state, id) => typeof id === 'string' && !isInheritedName(id) && Object.hasOwn(state.nations || {}, id);
export const provinceDef = (map, id) => map.provinces.find(p => p.id === id);
export const safeNum = n => Number.isFinite(Number(n)) ? Number(n) : 0;
/** V23.1.1 : « unité » / « unités » selon le nombre (journal et écrans). */
export const unitWord = n => safeNum(n) > 1 ? 'unités' : 'unité';
// V13 : élision (« d’Oroël », « de Solmara », « de Valmorne »).
export const deName = name => /^[AEIOUYÉÈÊÎÏÔÖÛÜÀÂaeiouyéèêîïôöûüàâ]/.test(name) ? `d’${name}` : `de ${name}`;
// V16.2 : la garnison neutre de l'île mystérieuse (propriétaire null, clé 'neutre' dans les combats) a un nom.
// V19 : sur la carte des Terres sauvages, la garnison sans propriétaire est celle des Barbares.
// V22 : les Gardiens de l'île mystérieuse (super-carte).
export const nationName = (map, id) => id === 'gardiens' ? 'Gardiens de l’île' : id === 'barbares' || ((id === null || id === 'neutre') && map?.wild) ? 'Barbares' : id === null || id === 'neutre' ? 'Garnison neutre' : map.nations.find(n => n.id === id)?.short || 'Nation inconnue';
export const pairWar = (state, a, b) => state.diplomacy.wars.some(w => w.active !== false && w.participants.includes(a) && w.participants.includes(b));
/** V17.2 : traités en cours entre deux nations (trêve, alliance…), sous forme comparable ('' sans traité). */
export const treatiesKey = (state, a, b) => (state.diplomacy?.treaties || []).filter(t => t.active !== false && t.parties?.includes(a) && t.parties?.includes(b)).map(t => t.type).sort().join(',');
/** V17.2 : état diplomatique au départ d'une armée vers une nation (sert à reconnaître une trêve / paix / alliance signée depuis). */
export const departureDiplomacy = (state, nationId, owner) => owner && owner !== nationId ? { warAtDeparture: pairWar(state, nationId, owner), treatiesAtDeparture: treatiesKey(state, nationId, owner) } : {};
export const pairTreaty = (state, a, b, type) => state.diplomacy.treaties.some(t => t.active !== false && t.type === type && t.parties.includes(a) && t.parties.includes(b));
const reservedDiplomaticFunds = (state, nationId) => (state.orders || []).filter(o => o.kind === 'diplomacy' && o.action === 'ceasefire' && o.nationId === nationId && (o.status === 'pending' || o.status === 'awaiting')).reduce((n,o)=>n+(o.amount||0),0);
export const spendableTreasury = (state, nationId) => Math.max(0,(state.nations[nationId]?.treasury||0)-reservedDiplomaticFunds(state,nationId));

export const adviserText = (state, role) => role==='finance' ? (state.nations[state.playerNationId].treasury<40?'Nos caisses sont basses.':'Le trésor reste disponible pour investir.') : 'Les frontières doivent être surveillées.';

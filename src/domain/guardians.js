// V22 — Les Gardiens de l'île mystérieuse (docs/V22-super-carte-cahier-des-charges.md, décision de Jack du 21/12/2026).
// Module PUR : ni DOM, ni hasard, ni date.
//
// Super-carte seulement : l'île mystérieuse a 3 provinces (`guardian` sur la carte), tenues par un 7e « dirigeant » muet.
//   - Comme les Barbares : pas de propriétaire (`ownerId: null`), pas une nation (ni diplomatie, ni classement, ni capitale),
//     garnison toujours visible (arrondie), on ne peut que les attaquer. Techniquement, leurs provinces sont dans
//     `state.barbarians.lands` (province « tenue par un peuple muet » : combats, vision, victoire, IA d'attaque communs) et
//     listées dans `state.barbarians.guardians`.
//   - Différences : ils n'ENVAHISSENT jamais personne (invasions.js les ignore), les attaquer n'est pas entrer en guerre avec
//     les Barbares, leurs terres ne sont pas « sauvages » (pas de vivres × 3, or normal).
//   - Faibles au début, plus forts avec le temps : chaque 1er janvier, +growthPct % de la garnison de départ (plafond
//     growthCap ×), forteresse qui monte de niveau (RULES.realtime.guardians.forts), banque bâtie l'année bankYear.
//   - Les prendre rapporte gros : super banque (or en plus, Sanctuaire le double), en plus de leurs bâtiments, qui restent.
//   - Requis pour la victoire « tout le territoire » (comme les Barbares : « tout continent visible est exploitable »).
import { LAND_UNIT_TYPES, RULES } from './constants.js';

const G = () => RULES.realtime.guardians;
export const GUARDIANS_KEY = 'gardiens';
export const GUARDIANS_NAME = 'les Gardiens de l’île';
export const GUARDIANS_SHORT = 'Gardiens';
const listOf = state => (state?.barbarians && Array.isArray(state.barbarians.guardians)) ? state.barbarians.guardians : [];
/** La partie a-t-elle des Gardiens (super-carte) ? */
export const hasGuardians = state => listOf(state).length > 0;
/** Province de l'île des Gardiens, quel que soit son propriétaire. */
export const isGuardianLand = (state, provinceId) => listOf(state).includes(provinceId);
/** Province encore tenue par les Gardiens. */
export const isGuardianHeld = (state, provinceId) => isGuardianLand(state, provinceId) && Boolean(state.provinces?.[provinceId]) && state.provinces[provinceId].ownerId == null;
/** Provinces encore tenues par les Gardiens (ordre des identifiants). */
export const guardianProvinces = state => listOf(state).filter(id => isGuardianHeld(state, id)).sort();
export const isSanctuary = (state, provinceId) => isGuardianLand(state, provinceId) && state.barbarians.sanctuary === provinceId;
/** Garnison de départ (× le niveau). */
export function guardianGarrison(sanctuary, factor = 1) {
  const base = sanctuary ? G().sanctuary : G().garrison;
  return Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.round((base[k] || 0) * factor)]));
}
/** Province des Gardiens au départ (create-game-state.js) : la garnison, une banque au Sanctuaire, un point de port. */
export function newGuardianProvince(units, sanctuary, portSite) {
  return {
    ownerId: null, units: Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, units[k] || 0])), warships: 0,
    wounds: Object.fromEntries([...LAND_UNIT_TYPES, 'warship'].map(k => [k, 0])),
    portSite: Boolean(portSite), buildings: { bank: sanctuary ? 1 : 0, factory: 0, fort: 0, port: 0 }
  };
}
/** Années de jeu écoulées au jour `day` (1er janvier de l'année n+1 → n). */
export const yearsOfDay = day => Math.floor((Math.max(1, Number(day) || 1) - 1) / 365);
/** Niveau de forteresse des Gardiens après `years` années. */
export const guardianFortLevel = years => G().forts.reduce((lvl, [y, l]) => years >= y ? Math.max(lvl, l) : lvl, 0);
/**
 * Nouvelle année (invasions.js barbarianDay, le 1er janvier) : chaque province ENCORE tenue par les Gardiens grossit
 * (+growthPct % de sa garnison de départ, plafond growthCap ×) et se renforce (forteresse, banque). Événement public.
 */
export function guardiansNewYear(state, day = state.day) {
  const ids = guardianProvinces(state);
  if (!ids.length) return;
  const years = yearsOfDay(day), fort = guardianFortLevel(years);
  for (const id of ids) {
    const p = state.provinces[id], base = state.barbarians.lands[id] || {};
    for (const k of LAND_UNIT_TYPES) {
      const cap = Math.round((base[k] || 0) * G().growthCap), add = Math.round((base[k] || 0) * G().growthPct / 100);
      if ((p.units[k] || 0) < cap) p.units[k] = Math.min(cap, (p.units[k] || 0) + add);
    }
    p.buildings.fort = Math.max(p.buildings.fort || 0, fort);
    if (years >= G().bankYear) p.buildings.bank = Math.max(p.buildings.bank || 0, 1);
  }
  state.events.push({ turn: state.turn, type: 'guardians-growth', pct: G().growthPct, fort, provinces: ids.length, day, public: true });
}
/** Or de la super banque des Gardiens pour `nationId`, par tour d'économie (income.js). */
export function guardianBankShare(state, nationId) {
  if (!nationId) return 0;
  return listOf(state).reduce((n, id) => n + (state.provinces?.[id]?.ownerId === nationId ? (isSanctuary(state, id) ? G().sanctuaryBank : G().superBank) : 0), 0);
}

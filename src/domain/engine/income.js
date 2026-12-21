// Moteur — revenus des provinces et des bâtiments, puissance de combat de base.

import { LAND_UNIT_TYPES, RULES } from '../constants.js';
import { MYSTERY_ISLAND_ID, islandBankShare } from '../mystery-island.js';
import { isWildLand } from '../barbarians.js';
import { guardianBankShare } from '../guardians.js';

/**
 * V13.1 : détail du revenu par tour (provinces, banques, usines, ports construits).
 * V16.2 : l'île mystérieuse ne rapporte que sa super banque (`island` : +10, ou +5 chacun avec un co-propriétaire) ;
 * elle n'est pas comptée dans `provinces` (pas de revenu de base en plus). Champ `island` absent quand il vaut 0.
 */
export function incomeBreakdown(state, nationId) {
  const ownedIds = Object.keys(state.provinces).filter(id => state.provinces[id].ownerId === nationId && id !== MYSTERY_ISLAND_ID);
  const owned = ownedIds.map(id => state.provinces[id]);
  const count = key => owned.reduce((n, p) => n + (p.buildings?.[key] > 0 ? 1 : 0), 0);
  // V19 : une terre sauvage conquise rapporte la moitié de l'or d'une province (peu de commerce) ; champ `wild` absent sinon.
  const wild = ownedIds.filter(id => isWildLand(state, id)).length, wildIncome = wild * Math.floor(RULES.baseIncome * RULES.realtime.barbarians.goldFactor);
  const provinces = owned.length - wild, banks = count('bank'), factories = count('factory'), ports = count('port'), island = islandBankShare(state, nationId) + guardianBankShare(state, nationId); // V22 : super banque des Gardiens
  const total = provinces * RULES.baseIncome + wildIncome + banks * RULES.bankIncome + factories * RULES.factoryIncome + ports * (RULES.portIncome || 0) + island;
  return { provinces, ...(wild ? { wild, wildIncome } : {}), banks, factories, ports, ...(island ? { island } : {}), total };
}
export const incomeFor = (state, nationId) => incomeBreakdown(state, nationId).total;
/** V13.1 : or rapporté chaque tour par un bâtiment (0 pour la forteresse). */
export const buildingIncome = type => ({ bank: RULES.bankIncome, factory: RULES.factoryIncome, port: RULES.portIncome || 0 })[type] || 0;
// Puissances « V6 » conservées pour compatibilité (plus utilisées par les combats depuis la V10 : voir combat.js).
export const landPower = (u, defense = false) => LAND_UNIT_TYPES.reduce((n, k) => n + (u[k] || 0) * (defense && k === 'artillery' ? RULES.units[k].defensePower : RULES.units[k].power), 0);
export const navalPower = ({ units = {}, warships = 0, transport = false }) => warships * RULES.units.warship.power + landPower(units) * (transport ? RULES.navalTransportPowerFactor : 0);


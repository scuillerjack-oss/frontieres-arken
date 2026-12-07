// V15.3 — Bonus de chaque nation : les textes montrés au joueur. Les valeurs sont dans RULES.nationBonus, le moteur les lit dans boosts.js.
// Module pur. Le texte est calculé depuis RULES : il ne peut pas annoncer autre chose que ce que fait le moteur.
import { RULES } from './constants.js';
import { nationBonusTable } from './boosts.js';

const TITLES = Object.freeze({ valmorne: 'Levées des bois', 'roc-epine': 'Murs de pierre', noireflamme: 'Forges noires', oroel: 'Marins du Nord', aurel: 'Comptoirs du Sud' });
const EFFECTS = Object.freeze({
  gold: pct => `+${pct} % sur vos revenus en or`, // V17.9 : temps réel (plus de « tour »)
  recruit: pct => `+${pct} % d’infanterie recrutée`,
  build: pct => `Chantiers ${pct} % plus rapides`,
  fort: pct => `Forteresses ${pct} % plus solides`,
  naval: pct => `Navires de guerre ${pct} % plus puissants`
});
// V18 : titres propres à une carte (super-continent : Oroël n'a pas de marins, sans mer).
const MAP_TITLES = Object.freeze({ 'arken-v18-continent': Object.freeze({ oroel: 'Fourrures du Nord' }) });
/** { title, text } du bonus de cette nation (les IA ont le même que le joueur), ou null. V18 : `mapId` = carte de la partie. */
export function nationBonusInfo(id, mapId = null) {
  const [key, pct] = Object.entries(nationBonusTable(mapId)[id] || {})[0] || [];
  return key ? { title: MAP_TITLES[mapId]?.[id] || TITLES[id], text: EFFECTS[key](pct) } : null;
}

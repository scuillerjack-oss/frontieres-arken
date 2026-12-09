// V15.3 — Bonus de chaque nation : les textes montrés au joueur. Les valeurs sont dans RULES.nationBonus, le moteur les lit dans boosts.js.
// Module pur. Le texte est calculé depuis RULES : il ne peut pas annoncer autre chose que ce que fait le moteur.
import { RULES } from './constants.js';
import { nationBonusTable, positionBonusTable } from './boosts.js';

const TITLES = Object.freeze({ valmorne: 'Levées des bois', 'roc-epine': 'Murs de pierre', noireflamme: 'Forges noires', oroel: 'Marins du Nord', aurel: 'Comptoirs du Sud' });
const EFFECTS = Object.freeze({
  gold: pct => `+${pct} % sur vos revenus en or`, // V17.9 : temps réel (plus de « tour »)
  recruit: pct => `+${pct} % d’infanterie recrutée`,
  build: pct => `Chantiers ${pct} % plus rapides`,
  fort: pct => `Forteresses ${pct} % plus solides`,
  naval: pct => `Navires de guerre ${pct} % plus puissants`
});
// V18.1 : pourquoi une nation reçoit un bonus de position (sa place sur la carte), montré au joueur.
const POSITION_REASONS = Object.freeze({ 'arken-v18-continent': Object.freeze({ valmorne: 'coin de l’ouest', 'roc-epine': 'pointe du sud', oroel: 'coin du nord', aurel: 'trois voisines, au cœur du continent' }) });
// V18 : titres propres à une carte (super-continent : Oroël n'a pas de marins, sans mer).
const MAP_TITLES = Object.freeze({ 'arken-v18-continent': Object.freeze({ oroel: 'Fourrures du Nord' }) });
/** { title, text } du bonus de cette nation (les IA ont le même que le joueur), ou null. V18 : `mapId` = carte de la partie. */
export function nationBonusInfo(id, mapId = null) {
  const [key, pct] = Object.entries(nationBonusTable(mapId)[id] || {})[0] || [];
  return key ? { title: MAP_TITLES[mapId]?.[id] || TITLES[id], text: EFFECTS[key](pct) } : null;
}
/**
 * V18.1 — Bonus de position (super-continent) : { title, text, reason } ou null. Il s'ajoute au bonus de nation ; affiché au
 * choix de la nation et dans l'aide « Cette partie ».
 */
export function positionBonusInfo(id, mapId = null) {
  const entry = positionBonusTable(mapId)[id];
  const [key, pct] = Object.entries(entry || {}).find(([k, v]) => EFFECTS[k] && v > 0) || [];
  return key ? { title: 'Bonus de position', text: EFFECTS[key](pct), reason: POSITION_REASONS[mapId]?.[id] || '' } : null;
}
/** V18.1 — Texte complet d'une nation au menu : bonus de nation, puis bonus de position s'il y en a un. */
export function nationChoiceText(id, mapId = null) {
  const b = nationBonusInfo(id, mapId), p = positionBonusInfo(id, mapId);
  return [b && `${b.title} : ${b.text}`, p && `${p.title}${p.reason ? ` (${p.reason})` : ''} : ${p.text}`].filter(Boolean).join(' · ');
}

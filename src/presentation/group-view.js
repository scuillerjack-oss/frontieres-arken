// V18.4 — « Grouper » refait (bêta de Jack du 12/12/2026 : « pas très intuitif, mal fait, ça ne fonctionne pas super bien »).
// Fonctions pures (sans DOM), testées sous Node. Déroulé voulu par Jack :
//  1. « ＋ Grouper » → le joueur touche les provinces d'où partent les troupes ; pour chacune il choisit la part : Tout ou 50 %.
//     (Une de ses armées en route peut aussi rejoindre le groupe : elle vient en entier.)
//  2. « Destination › » → toucher une province ne sert plus à ajouter des troupes, mais à choisir OÙ envoyer le groupe :
//     n'importe quelle province (à soi, alliée, ennemie, neutre).
//  3. « Envoyer le groupe d'armées ici ? » Oui / Non → Oui : tout le groupe part ; par défaut toutes arrivent le même jour
//     (point de rassemblement ⚑), pour attaquer d'un bloc.
import { LAND_UNIT_TYPES } from '../domain/constants.js';

/** Parts proposées pour une province (en %). */
export const GROUP_SHARES = Object.freeze([100, 50]);
export const shareLabel = share => share >= 100 ? 'Tout' : `${share} %`;
/** Troupes prises dans une province selon la part (arrondi vers le bas, type par type ; 50 % d'un seul cavalier = 0). */
export function shareUnits(available, share) {
  const out = {};
  for (const k of LAND_UNIT_TYPES) out[k] = Math.floor((Number(available?.[k]) || 0) * share / 100);
  return out;
}
export const unitTotal = units => LAND_UNIT_TYPES.reduce((n, k) => n + (Number(units?.[k]) || 0), 0);
/** 50 % donne-t-il au moins une troupe ? (sinon le bouton « 50 % » est grisé) */
export const halfPossible = available => unitTotal(shareUnits(available, 50)) > 0;

/**
 * Résumé du groupe pour le bandeau. `members` : [{ type:'province', fromId, share } | { type:'march'|'convoy', id }] ;
 * `troopsOf(member)` : nombre de troupes que ce membre envoie.
 */
export function groupSummary(members, troopsOf) {
  const provinces = (members || []).filter(m => m.type === 'province').length, armies = (members || []).length - provinces;
  const troops = (members || []).reduce((n, m) => n + (Number(troopsOf(m)) || 0), 0);
  return { provinces, armies, troops, count: (members || []).length };
}
const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
export function summaryText({ provinces, armies, troops }) {
  const parts = [];
  if (provinces) parts.push(plural(provinces, 'province'));
  if (armies) parts.push(plural(armies, 'armée en route', 'armées en route'));
  return `${parts.join(' + ') || 'vide'}, ${plural(troops, 'troupe')}`;
}
/** Texte du bandeau, selon la phase. */
export function groupBannerText(phase, summary) {
  if (phase === 'pick') return summary.count
    ? `⚑ Groupe : ${summaryText(summary)} · touchez-en d’autres`
    : '⚑ Touchez les provinces d’où partent vos troupes';
  return `⚑ Touchez la destination · ${plural(summary.troops, 'troupe')}`;
}
/** Raison lisible d'une armée mise de côté par planGroup({ partial: true }). */
export const skipReasonText = reason => ({ here: 'déjà sur place', empty: 'aucune troupe', route: 'ne peut pas y aller', arrived: 'déjà arrivée' })[reason] || 'ne part pas';

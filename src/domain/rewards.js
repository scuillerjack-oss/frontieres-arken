// V21 — Récompenses des pubs récompensées 🎁 (décisions de Jack du 21/12/2026, docs/V21-modele-economique.md §3).
// Module PUR : aucun DOM, aucun hasard, aucune horloge. Toutes les valeurs sont dans RULES.realtime.ads.rewards.
//
// Une récompense ne vaut QUE pour la partie en cours (elle est écrite dans l'état de la partie, `state.rewards`, jamais
// dans le profil) et le joueur la CHOISIT parmi quatre, toutes calibrées autour d'un mois de revenus :
//   - gold       : un mois de revenus (10 or au moins) ;
//   - production : +20 % de revenus pendant 6 mois de jeu (cumulable jusqu'à 12 mois d'avance) ;
//   - troops     : des fantassins pour la valeur d'un mois de revenus (lots de 20 à 20 or, 1 à 10 lots), livrés tout de
//                  suite à la capitale (ou dans la province la mieux gardée qui n'est pas attaquée) ;
//   - building   : 1 bâtiment à poser tout de suite, sans payer ni attendre (fiche Construire, 3 en réserve au plus).
// Règle d'or : rien ne s'achète avec de l'argent réel ; une pub récompensée est facultative et ne sert que dans la partie.
import { RULES } from './constants.js';
import { incomeFor } from './engine/income.js';

const A = () => RULES.realtime.ads;
const W = () => RULES.realtime.ads.rewards;
export const REWARD_KINDS = Object.freeze(['production', 'troops', 'gold', 'building']);
const num = v => Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0;
const int = v => Math.floor(num(v));
const underAttack = (state, id) => (state.battles || []).some(b => b.provinceId === id);

/**
 * Un mois de revenus (revenu par tour × 30 ÷ incomeDays), arrondi au multiple de 5 supérieur, 10 or au moins.
 * V21.0.1 : `incomePerTurn` = revenu de BASE (incomeFor), SANS le bonus de production 🎁 (ni les atouts) : une 🎁 « production »
 * ne gonfle pas la 🎁 « or » suivante. Voir giftIncome.
 */
export function monthGold(incomePerTurn) {
  const month = num(incomePerTurn) * RULES.realtime.daysPerPeriod / RULES.realtime.incomeDays * (W().gold.months || 1);
  return Math.max(A().rewardMinGold, Math.ceil(month / A().rewardRoundTo) * A().rewardRoundTo);
}
/** Revenu par tour servant aux 🎁 « or » et « troupes » : revenu de base, sans bonus de production 🎁 (V21.0.1). */
export const giftIncome = (state, nationId) => state ? incomeFor(state, nationId) : 0;
/** Fantassins offerts pour un mois de revenus : lots de 20 (20 or le lot), entre minLots et maxLots. */
export function troopsFor(incomePerTurn) {
  const t = W().troops, lots = Math.min(t.maxLots, Math.max(t.minLots, Math.floor(monthGold(incomePerTurn) / t.goldPerLot)));
  return lots * RULES.units.infantry.amount;
}

const ledger = (state, nationId) => {
  state.rewards = state.rewards && typeof state.rewards === 'object' ? state.rewards : {};
  const r = (state.rewards[nationId] ||= {});
  r.productionUntil = int(r.productionUntil); r.buildings = int(r.buildings); r.taken = int(r.taken);
  return r;
};
/** Bonus de production en cours (%), 0 s'il n'y en a pas ou plus. Lu par goldBonus (boosts.js). */
export function rewardProductionPct(state, nationId) {
  const until = state?.rewards?.[nationId]?.productionUntil;
  return state?.mode === 'realtime' && until && num(state.day) < until ? W().production.pct : 0;
}
/** Jours de jeu restants du bonus de production. */
export const rewardProductionDaysLeft = (state, nationId) => rewardProductionPct(state, nationId) ? Math.max(0, int(state.rewards[nationId].productionUntil) - int(state.day)) : 0;
/** Bâtiments gratuits en réserve (partie en cours). */
export const rewardBuildingsLeft = (state, nationId) => int(state?.rewards?.[nationId]?.buildings);

/** Province qui reçoit les troupes : la capitale si elle est à nous et pas attaquée, sinon la mieux gardée qui n'est pas attaquée. */
export function troopsProvince(state, nationId) {
  const cap = state.nations?.[nationId]?.capitalId;
  if (cap && state.provinces[cap]?.ownerId === nationId && !underAttack(state, cap)) return cap;
  const mine = Object.entries(state.provinces).filter(([id, p]) => p.ownerId === nationId && !underAttack(state, id));
  mine.sort(([a, p], [b, q]) => int(q.units?.infantry) - int(p.units?.infantry) || a.localeCompare(b));
  return mine[0]?.[0] || null;
}

/** Ce que rapporterait chaque récompense maintenant (fenêtre de choix). */
export function rewardOffer(state, nationId, incomePerTurn) {
  const P = W().production;
  return {
    gold: monthGold(incomePerTurn),
    production: { pct: P.pct, days: P.days, active: rewardProductionDaysLeft(state, nationId), full: rewardProductionDaysLeft(state, nationId) + P.days > P.maxDays },
    troops: { infantry: troopsFor(incomePerTurn), provinceId: troopsProvince(state, nationId) },
    building: { stock: rewardBuildingsLeft(state, nationId), full: rewardBuildingsLeft(state, nationId) >= W().building.maxStock }
  };
}
/** Raison pour laquelle une récompense n'est pas proposable (ou null). */
export function rewardRefusal(state, nationId, kind, incomePerTurn = 0) {
  const n = state?.nations?.[nationId];
  if (!state || state.mode !== 'realtime' || state.tutorialMode) return 'Les récompenses ne servent que dans une vraie partie';
  if (!n || n.eliminated || state.gameOver) return 'Partie terminée';
  if (!REWARD_KINDS.includes(kind)) return 'Récompense inconnue';
  const o = rewardOffer(state, nationId, incomePerTurn);
  if (kind === 'production' && o.production.full) return `Bonus de production déjà prolongé au maximum (${W().production.maxDays / 30} mois)`;
  if (kind === 'troops' && !o.troops.provinceId) return 'Aucune province libre pour recevoir les troupes';
  if (kind === 'building' && o.building.full) return `Déjà ${W().building.maxStock} bâtiments gratuits en réserve : posez-en un d’abord`;
  return null;
}
/**
 * Verse la récompense choisie (pub vue EN ENTIER seulement : `rewarded`). Renvoie { ok, kind, … } ou { ok:false, error }.
 * Modifie l'état de la partie, et seulement lui.
 */
export function applyReward(state, nationId, kind, { incomePerTurn = 0, rewarded = false } = {}) {
  if (!rewarded) return { ok: false, error: 'Publicité non terminée : pas de récompense' };
  const refusal = rewardRefusal(state, nationId, kind, incomePerTurn);
  if (refusal) return { ok: false, error: refusal };
  const r = ledger(state, nationId), n = state.nations[nationId];
  r.taken++;
  if (kind === 'gold') { const gold = monthGold(incomePerTurn); n.treasury = int(n.treasury) + gold; return { ok: true, kind, gold }; }
  if (kind === 'production') {
    const P = W().production, start = Math.max(int(state.day), r.productionUntil);
    r.productionUntil = Math.min(start + P.days, int(state.day) + P.maxDays);
    return { ok: true, kind, pct: P.pct, days: r.productionUntil - int(state.day) };
  }
  if (kind === 'troops') {
    const provinceId = troopsProvince(state, nationId), infantry = troopsFor(incomePerTurn), p = state.provinces[provinceId];
    p.units.infantry = int(p.units.infantry) + infantry;
    state.events.push({ turn: state.turn, type: 'production-complete', kind: 'unit', productionType: 'infantry', provinceId, nationId, amount: infantry, reward: true });
    return { ok: true, kind, infantry, provinceId };
  }
  r.buildings++;
  return { ok: true, kind, stock: r.buildings };
}
/** Consomme un bâtiment gratuit (appelé par placeRewardBuilding, orders.js). */
export function takeRewardBuilding(state, nationId) {
  const r = ledger(state, nationId);
  if (r.buildings <= 0) return false;
  r.buildings--; return true;
}
/** Nettoyage au chargement d'une sauvegarde (champ absent des anciennes parties : rien à faire). */
export function sanitizeRewards(state) {
  if (!('rewards' in state)) return state;
  const raw = state.rewards && typeof state.rewards === 'object' && !Array.isArray(state.rewards) ? state.rewards : {};
  state.rewards = {};
  for (const [id, r] of Object.entries(raw)) if (state.nations?.[id] && r && typeof r === 'object')
    state.rewards[id] = { productionUntil: int(r.productionUntil), buildings: Math.min(int(r.buildings), W().building.maxStock), taken: int(r.taken) };
  return state;
}

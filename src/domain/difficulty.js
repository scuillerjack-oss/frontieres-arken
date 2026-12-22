// V15.3 — Niveaux de difficulté, choisis au début de la partie et stockés dans `state.difficulty`.
// Module pur. Normal est la référence : aucun réglage, mêmes règles pour tous, sans triche. Facile et Difficile ne changent que les
// décisions des dirigeants IA (marges, nombre d'attaques, dépenses). Le seul avantage matériel possible est `aiGoldPct`, et le jeu l'annonce.
// Les atouts et les jetons du joueur sont les mêmes à tous les niveaux : aucun niveau n'en donne plus, aucun ne les retire.
import { RULES } from './constants.js';

export const DIFFICULTY_IDS = Object.freeze(['facile', 'normal', 'difficile']);
export const DEFAULT_DIFFICULTY = 'normal';
export const sanitizeDifficulty = id => DIFFICULTY_IDS.includes(id) ? id : DEFAULT_DIFFICULTY;
export const difficultyOf = state => sanitizeDifficulty(state?.difficulty);
const NEUTRAL = Object.freeze({ marginAdd: 0, oneAttack: false, warDelay: 0, ambition: true, spendLots: 0, aiGoldPct: 0,
  humanGraceDays: 0, humanDefense: 1, humanHeroChance: 1, coalitionHumanExtra: 0, humanPreyWeight: 1, humanPeaceBonus: 0 }); // V17.19 : réglages réservés au Facile
/**
 * V17.19 (Facile seulement) : `targetId` est-il un joueur humain qu'aucune IA ne doit encore choisir comme cible ? Pendant les
 * `humanGraceDays` premiers jours (un an), sauf si la guerre est déjà ouverte entre eux (le joueur l'a voulue, ou elle a éclaté).
 */
/** V17.19 (Facile) : chance en plus qu'une IA accepte la trêve proposée par le joueur (0 ailleurs). */
export const humanPeaceBonus = (state, fromId, toId) => state?.mode === 'realtime' && state.controllers?.[fromId] === 'human' && state.controllers?.[toId] === 'ai' ? levelOf(state).humanPeaceBonus : 0;
export function humanSpared(state, targetId, atWar = false) {
  const g = levelOf(state).humanGraceDays;
  return Boolean(g && !atWar && state?.mode === 'realtime' && state.controllers?.[targetId] === 'human' && !state.tutorialMode && (state.day ?? 0) <= g);
}
/** Réglages du niveau de cette partie (RULES.difficulty ; Normal : aucun). */
// V22.0.1 : une carte peut rendre ses IA plus entreprenantes (`state.aiMarginAdd`, écrit à la création : super-carte), ajouté à la
// marge d'attaque du niveau. Absent sur les autres cartes : niveaux inchangés.
// V22.0.1 : et recruter davantage (`state.aiSpendLots` : au moins ce nombre de lots en plus par décision quand le trésor le permet).
export const levelOf = state => {
  const l = { ...NEUTRAL, ...RULES.difficulty[difficultyOf(state)] }, add = Number(state?.aiMarginAdd) || 0, lots = Number(state?.aiSpendLots) || 0;
  return add || lots ? { ...l, marginAdd: (l.marginAdd || 0) + add, spendLots: Math.max(l.spendLots || 0, lots) } : l;
};
export const aiGoldPct = state => state?.tutorialMode ? 0 : levelOf(state).aiGoldPct;

const LABELS = Object.freeze({ facile: 'Facile', normal: 'Normal', difficile: 'Difficile' });
export const difficultyLabel = id => LABELS[sanitizeDifficulty(id)];
/** Texte du choix du niveau. Tout avantage donné aux IA y est écrit noir sur blanc. */
export function difficultyText(id) {
  const pct = { ...NEUTRAL, ...RULES.difficulty[sanitizeDifficulty(id)] }.aiGoldPct;
  return { facile: 'Pour débuter : la première année, aucune IA ne vous attaque (sauf guerre ouverte entre vous). Ensuite, elles attaquent plus tard, moins souvent, prennent moins de risques et acceptent plus facilement vos trêves.',
    normal: 'Mêmes règles pour tous, sans triche.',
    difficile: `Les IA dépensent mieux et prennent plus de risques.${pct ? ` Elles reçoivent aussi +${pct} % d’or : c’est un avantage réel, annoncé ici.` : ' Sans aucun bonus : mêmes règles pour tous.'}` }[sanitizeDifficulty(id)];
}

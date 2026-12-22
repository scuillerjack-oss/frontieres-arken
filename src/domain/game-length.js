// V15.4 — Longueur de la partie : 80 tours (référence) ou Partie courte de 40 tours. Module pur.
// La valeur vit dans `state.gameLength`, écrite SEULEMENT pour une partie courte : une partie de 80 tours garde exactement l'état
// de la V15.3, à l'octet près (preuve : tools/equilibre.mjs --empreintes --verifier=tools/empreintes-v15.3.json). Absente : 80 tours.
import { RULES } from './constants.js';

export const SHORT_GAME_LENGTH = 40;
export const DEFAULT_GAME_LENGTH = RULES.gameLength;
export const GAME_LENGTHS = Object.freeze([DEFAULT_GAME_LENGTH, SHORT_GAME_LENGTH]);
export const sanitizeGameLength = n => n === SHORT_GAME_LENGTH ? SHORT_GAME_LENGTH : DEFAULT_GAME_LENGTH;
// V17.1 : une partie temps réel compte en PÉRIODES de 30 jours (183, partie courte 86) : scaleTurn étire alors les seuils
// de phase (fin de partie de l'IA, coalition…) à sa longueur, comme dans la simulation du cahier V17 (§2.2, §13.3).
export const gameLengthOf = state => state?.mode === 'realtime'
  ? (Number.isFinite(state.gameDays) && state.gameDays > 0 ? Math.ceil(state.gameDays / RULES.realtime.daysPerPeriod) : sanitizeGameLength(state.gameLength) === SHORT_GAME_LENGTH ? RULES.realtime.gamePeriods.short : RULES.realtime.gamePeriods.normal) // V22 : chrono propre à la carte
  : sanitizeGameLength(state?.gameLength);
// V17.20 : en temps réel, les seuils de phase restent ceux d'une partie de 15 ans (RULES.realtime.phasePeriods), même si
// le chrono est à 20 ans : l'IA ne change pas de rythme.
// V22.0.1 : chrono propre à la carte (super-carte, 30 ans) → seuils de phase étirés dans la même proportion (183 × 30 / 20).
const phaseLengthOf = state => state?.mode === 'realtime'
  ? Math.round((sanitizeGameLength(state.gameLength) === SHORT_GAME_LENGTH ? RULES.realtime.phasePeriods.short : RULES.realtime.phasePeriods.normal)
    * (Number.isFinite(state.gameDays) && state.gameDays > 0 ? state.gameDays / (sanitizeGameLength(state.gameLength) === SHORT_GAME_LENGTH ? RULES.realtime.gameDays.short : RULES.realtime.gameDays.normal) : 1))
  : sanitizeGameLength(state?.gameLength);
/** Un seuil exprimé en tours d'une partie de 80 tours, ramené à la longueur de cette partie. En 80 tours : le seuil tel quel. */
export const scaleTurn = (state, turn) => {
  const length = phaseLengthOf(state);
  return length === DEFAULT_GAME_LENGTH ? turn : Math.round(turn * length / DEFAULT_GAME_LENGTH);
};
const LABELS = Object.freeze({ [DEFAULT_GAME_LENGTH]: `${DEFAULT_GAME_LENGTH} tours`, [SHORT_GAME_LENGTH]: `Courte · ${SHORT_GAME_LENGTH} tours` });
export const gameLengthLabel = n => LABELS[sanitizeGameLength(n)];
export function gameLengthText(n) {
  return sanitizeGameLength(n) === SHORT_GAME_LENGTH
    ? `Partie courte : mêmes règles, fin au tour ${SHORT_GAME_LENGTH}. Les dirigeants se pressent plus tôt.`
    : `Partie complète : fin au tour ${DEFAULT_GAME_LENGTH}.`;
}

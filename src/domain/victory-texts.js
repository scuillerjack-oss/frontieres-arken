// V19.6 — Textes des fins de partie, en un seul endroit (but du jeu, aide « Fin de partie », écran de fin, tutoriel V20).
// Bêta de Jack du 20/12/2026 : « pour avoir la victoire totale lorsqu'on choisit victoire solo, il faut conquérir le territoire
// en entier ou atteindre les 20 ans de la partie ». Tous les chiffres viennent des règles (RULES) et de la carte jouée : aucun
// chiffre en dur. Module pur, sans DOM.
import { RULES } from './constants.js';
import { dateOfDay, daysOfYears, formatDate } from './realtime/clock.js';

const R = () => RULES.realtime;
const years = days => dateOfDay(days).year - R().startDate.year + 1;
/** La carte (ou la partie) a-t-elle des Barbares ? `map.wild` (carte) ou `state.barbarians` (partie). */
const wildOf = (map, state) => Boolean(map?.wild || map?.provinces?.some(p => p.wild) || state?.barbarians);
/** Années d'une partie complète / courte (20 / 7 aujourd'hui). */
// V22 : chrono propre à la carte (super-carte : 30 ans) — celui de la partie (`state.gameDays`), sinon celui de la carte.
export const fullDaysOf = (map = null, state = null) => Number.isFinite(state?.gameDays) && state.gameDays > 0 && state.gameLength !== 40 ? state.gameDays
  : map?.realtimeYears ? daysOfYears(map.realtimeYears.normal) : R().gameDays.normal;
export const fullYears = (map = null, state = null) => years(fullDaysOf(map, state));
export const shortYears = (map = null) => map?.realtimeYears ? map.realtimeYears.short : years(R().gameDays.short);
/** Durée réelle d'une partie complète, à l'heure près (« environ 2 h ») : jours × RULES.realtime.clock.msPerDay. */
export const fullPlayTime = (map = null, state = null) => `environ ${Math.max(1, Math.round(fullDaysOf(map, state) * R().clock.msPerDay / 3600000))} h`;
/** V22 : la carte (ou la partie) a-t-elle l'île des Gardiens ? */
const guardiansOf = (map, state) => Boolean(map?.guardians || map?.provinces?.some(p => p.guardian) || state?.barbarians?.guardians?.length);
/** Ce qu'il faut conquérir pour la victoire solo, selon la carte. */
export const conquestScope = (map = null, state = null) => guardiansOf(map, state)
  ? 'nations, terres barbares et île des Gardiens'
  : wildOf(map, state)
  ? 'nations et terres barbares'
  : 'provinces des nations';
/** Phrase de la victoire solo. */
export const soloVictoryText = (map = null, state = null) =>
  `Victoire solo : tout le territoire (${conquestScope(map, state)}), pas seulement les capitales.`;
/** Phrase de la victoire en alliance (joueur seul avec ses alliés, sans guerre pendant N jours). */
export const allianceVictoryText = (map = null, state = null) =>
  `Plus que vous et vos alliés, ${R().end.allianceDays} jours sans guerre${guardiansOf(map, state) ? ' ni Barbares ni Gardiens' : wildOf(map, state) ? ' ni Barbares' : ''} : victoire en alliance, ou continuer seul.`;
/** Phrase de la fin au chrono (`playTime` : avec la durée réelle). */
export const timeLimitText = ({ playTime = false, map = null, state = null } = {}) =>
  `Sinon, au bout de ${fullYears(map, state)} ans (fin le ${formatDate(fullDaysOf(map, state))}${playTime ? `, ${fullPlayTime(map, state)}` : ''}), le classement 🏆 décide.`;
/** « Le but du jeu », très court (1re bulle du tutoriel). */
export const goalShort = () => 'Le but : conquérir tout Arken';
/** « Le but du jeu », une phrase (introduction, tutoriel V20). */
export const goalText = (map = null, state = null) =>
  `${goalShort()} (${conquestScope(map, state)}), ou être premier au classement 🏆 au bout de ${fullYears(map, state)} ans.`;
/** Aide « Fin de partie » complète (≤ 280 caractères : règle des aides). */
export const endgameHelpText = (map = null, state = null) =>
  `${soloVictoryText(map, state)} ${allianceVictoryText(map, state)} ${timeLimitText({ map, state })}`;
/**
 * V19.6 : « Il reste N provinces à conquérir pour gagner » (événement 'victory-remaining' de realtime/end.js : la nation tient
 * les capitales ou est la dernière debout, mais pas tout le territoire). { title, text, short, tone, icon, mine }.
 */
export function victoryRemainingText(e, me, nation, province) {
  const mine = e.nationId === me && me != null, n = Math.max(0, Math.round(Number(e.left) || 0)), b = Math.max(0, Math.round(Number(e.barbarians) || 0)), g = Math.max(0, Math.round(Number(e.guardians) || 0)); // V22 : Gardiens à part
  const lands = `${n} ${n > 1 ? 'provinces' : 'province'}`;
  const why = e.why === 'last-nation' ? (mine ? 'Vous êtes la dernière nation debout' : `${nation(e.nationId)} est la dernière nation debout`)
    : (mine ? 'Vous tenez toutes les capitales' : `${nation(e.nationId)} tient toutes les capitales`);
  const list = (e.provinceIds || []).slice(0, 8).map(province).join(', ') + ((e.provinceIds || []).length > 8 ? '…' : '');
  return { title: 'VICTOIRE', tone: mine ? 'warn' : 'bad', icon: '🏁', mine,
    short: mine ? `Encore ${lands} à conquérir pour gagner` : `${nation(e.nationId)} : encore ${lands} avant la victoire`,
    text: `🏁 ${why}, mais la victoire solo demande tout le territoire : il reste ${lands} à conquérir${b || g ? ` (dont ${[b ? `${b} ${b > 1 ? 'terres barbares' : 'terre barbare'}` : '', g ? `${g} ${g > 1 ? 'provinces' : 'province'} des Gardiens` : ''].filter(Boolean).join(' et ')})` : ''}${list ? ` : ${list}` : ''}. ${mine ? (n > 1 ? 'Prenez-les.' : 'Prenez-la.') : `Tant qu’elles résistent, ${nation(e.nationId)} n’a pas gagné.`}` };
}

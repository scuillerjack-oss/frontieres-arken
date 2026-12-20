// V19.6 — Textes des fins de partie, en un seul endroit (but du jeu, aide « Fin de partie », écran de fin, tutoriel V20).
// Bêta de Jack du 20/12/2026 : « pour avoir la victoire totale lorsqu'on choisit victoire solo, il faut conquérir le territoire
// en entier ou atteindre les 20 ans de la partie ». Tous les chiffres viennent des règles (RULES) et de la carte jouée : aucun
// chiffre en dur. Module pur, sans DOM.
import { RULES } from './constants.js';
import { dateOfDay, formatDate } from './realtime/clock.js';

const R = () => RULES.realtime;
const years = days => dateOfDay(days).year - R().startDate.year + 1;
/** La carte (ou la partie) a-t-elle des Barbares ? `map.wild` (carte) ou `state.barbarians` (partie). */
const wildOf = (map, state) => Boolean(map?.wild || map?.provinces?.some(p => p.wild) || state?.barbarians);
/** Années d'une partie complète / courte (20 / 7 aujourd'hui). */
export const fullYears = () => years(R().gameDays.normal);
export const shortYears = () => years(R().gameDays.short);
/** Durée réelle d'une partie complète, à l'heure près (« environ 2 h ») : jours × RULES.realtime.clock.msPerDay. */
export const fullPlayTime = () => `environ ${Math.max(1, Math.round(R().gameDays.normal * R().clock.msPerDay / 3600000))} h`;
/** Ce qu'il faut conquérir pour la victoire solo, selon la carte. */
export const conquestScope = (map = null, state = null) => wildOf(map, state)
  ? 'nations et terres barbares'
  : 'provinces des nations';
/** Phrase de la victoire solo. */
export const soloVictoryText = (map = null, state = null) =>
  `Victoire solo : tout le territoire (${conquestScope(map, state)}), pas seulement les capitales.`;
/** Phrase de la victoire en alliance (joueur seul avec ses alliés, sans guerre pendant N jours). */
export const allianceVictoryText = (map = null, state = null) =>
  `Plus que vous et vos alliés, ${R().end.allianceDays} jours sans guerre${wildOf(map, state) ? ' ni Barbares' : ''} : victoire en alliance, ou continuer seul.`;
/** Phrase de la fin au chrono (`playTime` : avec la durée réelle). */
export const timeLimitText = ({ playTime = false } = {}) =>
  `Sinon, au bout de ${fullYears()} ans (fin le ${formatDate(R().gameDays.normal)}${playTime ? `, ${fullPlayTime()}` : ''}), le classement 🏆 décide.`;
/** « Le but du jeu », très court (1re bulle du tutoriel). */
export const goalShort = () => 'Le but : conquérir tout Arken';
/** « Le but du jeu », une phrase (introduction, tutoriel V20). */
export const goalText = (map = null, state = null) =>
  `${goalShort()} (${conquestScope(map, state)}), ou être premier au classement 🏆 au bout de ${fullYears()} ans.`;
/** Aide « Fin de partie » complète (≤ 280 caractères : règle des aides). */
export const endgameHelpText = (map = null, state = null) =>
  `${soloVictoryText(map, state)} ${allianceVictoryText(map, state)} ${timeLimitText()}`;
/**
 * V19.6 : « Il reste N provinces à conquérir pour gagner » (événement 'victory-remaining' de realtime/end.js : la nation tient
 * les capitales ou est la dernière debout, mais pas tout le territoire). { title, text, short, tone, icon, mine }.
 */
export function victoryRemainingText(e, me, nation, province) {
  const mine = e.nationId === me && me != null, n = Math.max(0, Math.round(Number(e.left) || 0)), b = Math.max(0, Math.round(Number(e.barbarians) || 0));
  const lands = `${n} ${n > 1 ? 'provinces' : 'province'}`;
  const why = e.why === 'last-nation' ? (mine ? 'Vous êtes la dernière nation debout' : `${nation(e.nationId)} est la dernière nation debout`)
    : (mine ? 'Vous tenez toutes les capitales' : `${nation(e.nationId)} tient toutes les capitales`);
  const list = (e.provinceIds || []).slice(0, 8).map(province).join(', ') + ((e.provinceIds || []).length > 8 ? '…' : '');
  return { title: 'VICTOIRE', tone: mine ? 'warn' : 'bad', icon: '🏁', mine,
    short: mine ? `Encore ${lands} à conquérir pour gagner` : `${nation(e.nationId)} : encore ${lands} avant la victoire`,
    text: `🏁 ${why}, mais la victoire solo demande tout le territoire : il reste ${lands} à conquérir${b ? ` (dont ${b} ${b > 1 ? 'terres barbares' : 'terre barbare'})` : ''}${list ? ` : ${list}` : ''}. ${mine ? (n > 1 ? 'Prenez-les.' : 'Prenez-la.') : `Tant qu’elles résistent, ${nation(e.nationId)} n’a pas gagné.`}` };
}

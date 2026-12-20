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
/** Ce qu'il faut conquérir pour la victoire solo, selon la carte. */
export const conquestScope = (map = null, state = null) => wildOf(map, state)
  ? 'toutes les provinces des nations et toutes les terres barbares'
  : 'toutes les provinces des nations';
/** Phrase de la victoire solo. */
export const soloVictoryText = (map = null, state = null) =>
  `Victoire solo : conquérir tout le territoire (${conquestScope(map, state)}). Tenir les capitales ne suffit pas.`;
/** Phrase de la victoire en alliance (joueur seul avec ses alliés, sans guerre pendant N jours). */
export const allianceVictoryText = (map = null, state = null) =>
  `Victoire en alliance : il ne reste que vous et vos alliés, sans guerre pendant ${R().end.allianceDays} jours${wildOf(map, state) ? ', et plus aucune terre barbare' : ''} ; vous choisissez alors de gagner ensemble ou de continuer seul (la victoire solo demande alors tout le territoire).`;
/** Phrase de la fin au chrono. */
export const timeLimitText = () =>
  `Sinon, au bout de ${fullYears()} ans (le ${formatDate(R().gameDays.normal)} ; partie courte : ${shortYears()} ans), le classement 🏆 désigne le vainqueur.`;
/** « Le but du jeu », une phrase (introduction, tutoriel). */
export const goalText = (map = null, state = null) =>
  `Le but : conquérir tout Arken (${conquestScope(map, state)}), ou être premier au classement 🏆 au bout de ${fullYears()} ans.`;
/** Aide « Fin de partie » complète. */
export const endgameHelpText = (map = null, state = null) =>
  `${soloVictoryText(map, state)} ${allianceVictoryText(map, state)} ${timeLimitText()} Votre nation n’a plus aucune province ni armée : défaite.`;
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

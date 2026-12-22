// V19 — Textes des Barbares (journal du moteur et notifications de l'interface) : fonctions pures, sans DOM.
// Format V18.4 : une petite notification d'une ligne (`short`), le message entier au Journal (`text`).
import { RULES } from './constants.js';
import { formatDate } from './realtime/clock.js';

const num = x => Math.max(0, Math.round(Number(x) || 0));
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
/**
 * Texte d'un événement barbare pour `me`. `nation(id)` = nom court, `province(id)` = nom de province.
 * { title, text, short, tone, icon, mine } ; null pour un autre événement.
 */
export function barbarianEventText(e, me, nation, province) {
  const mine = e.nationId === me && me != null, who = mine ? 'vous' : nation(e.nationId), at = province(e.provinceId);
  const de = name => /^[aeiouyéèêàâîôûœ]/i.test(name) ? `d’${name}` : `de ${name}`;
  switch (e.type) {
    case 'barbarian-notice': return { title: 'BARBARES', tone: mine ? 'bad' : 'warn', icon: '🪓', mine,
      short: mine ? 'Les Barbares se rassemblent contre vous' : `Les Barbares se rassemblent contre ${who}`,
      text: `🪓 Les Barbares se rassemblent contre ${who} : la nation qui domine attire leur colère. Environ ${num(e.amount)} guerriers partiront le ${formatDate(e.launchDay)} et frapperont d’abord ${at} vers le ${formatDate(e.arriveDay)}. ${mine ? 'Renforcez cette province, ou faites-vous aider par un allié.' : 'Chacun est libre d’aider la nation visée… ou d’en profiter.'}` };
    case 'barbarian-invasion': return { title: 'INVASION BARBARE', tone: mine ? 'bad' : 'warn', icon: '🪓', mine,
      short: mine ? `Invasion barbare : ${at} visée` : `Invasion barbare contre ${who}`,
      text: `🪓 Invasion barbare : ${num(e.amount)} guerriers quittent ${province(e.fromId)} et marchent sur ${at} (${mine ? 'chez vous' : `chez ${who}`}), arrivée vers le ${formatDate(e.arriveDay)}. Ils prendront province après province jusqu’à être repoussés ou au bout d’un an.` };
    case 'barbarian-siege': return { title: 'INVASION BARBARE', tone: mine ? 'bad' : 'info', icon: '🪓', mine,
      short: `Les Barbares assiègent ${at}`, text: `🪓 La horde barbare (${num(e.amount)} guerriers) assiège ${at} ${mine ? '(chez vous)' : `(${who})`} : trois assauts, tous les trois jours.` };
    case 'barbarian-assault': return { title: 'INVASION BARBARE', tone: mine ? 'warn' : 'info', icon: '🪓', mine,
      short: `${at} ${e.assault >= e.assaults ? 'repousse les Barbares' : `résiste (assaut ${e.assault})`}`,
      text: `🪓 Assaut barbare ${num(e.assault)} / ${num(e.assaults)} sur ${at} : ${num(e.attackerLosses)} Barbares tombent, ${num(e.defenderLosses)} défenseurs ${mine ? 'chez vous' : de(who)}. Il reste ${num(e.left)} guerriers dans la horde.` };
    case 'barbarian-capture': return { title: mine ? '⚠ TERRITOIRE PERDU' : 'INVASION BARBARE', tone: mine ? 'bad' : 'info', icon: '🪓', mine,
      short: mine ? `Les Barbares prennent ${at}` : `Les Barbares prennent ${at} (${who})`,
      text: `🪓 Les Barbares prennent ${at} ${mine ? 'chez vous' : `à ${who}`} : la province devient barbare (garnison réduite de moitié, à reprendre). La horde, ${num(e.left)} guerriers, ${e.left ? 'poursuit sa campagne' : 's’épuise'}.` };
    case 'barbarian-capital': return { title: 'BARBARES', tone: mine ? 'bad' : 'warn', icon: '🪓', mine,
      short: mine ? 'Votre capitale est tombée aux mains des Barbares' : `La capitale ${de(nation(e.nationId))} tombe aux mains des Barbares`,
      text: `🪓 ${at}, capitale ${de(nation(e.nationId))}, tombe aux mains des Barbares. Pour gagner, il faudra la leur reprendre.` };
    case 'barbarian-retreat': {
      const why = e.reason === 'repelled' ? `repoussée à ${at}` : e.reason === 'destroyed' ? `anéantie à ${at}` : e.reason === 'campaign-end' ? 'au bout d’un an de campagne' : e.reason === 'target-gone' ? 'faute de cible' : 'épuisée';
      return { title: 'BARBARES', tone: mine ? 'good' : 'info', icon: '🪓', mine,
        short: `Fin de l’invasion barbare (${plural(num(e.taken), 'province prise', 'provinces prises')})`,
        text: `🪓 Fin de l’invasion barbare contre ${who} : la horde, ${why}, ${e.amount ? `rentre aux Terres sauvages avec ${num(e.amount)} guerriers` : 'n’a plus de guerriers'}. ${plural(num(e.taken), 'province prise', 'provinces prises')}.` };
    }
    case 'barbarian-growth': return { title: 'BARBARES', tone: 'info', icon: '🪓', mine: false, short: 'Les garnisons barbares grossissent',
      text: `🪓 Nouvelle année : les garnisons barbares grossissent de ${num(e.pct)} % (au plus le double de leur garnison de départ).` };
    // V19.1 : la horde en marche croise une armée de la nation visée (ou d'un allié) : combat en rase campagne.
    case 'barbarian-field-battle': return { title: 'INVASION BARBARE', tone: mine ? 'warn' : 'info', icon: '🪓', mine,
      short: mine ? `La horde barbare croise votre armée : combat` : `La horde barbare croise une armée ${de(nation(e.nationId))}`,
      text: `🪓 La horde barbare croise ${mine ? 'votre armée' : `une armée ${de(nation(e.nationId))}`} en chemin (vers ${province(e.toId)}) : combat en rase campagne. ${num(e.attackerLosses)} Barbares tombent, ${num(e.defenderLosses)} ${mine ? 'des vôtres' : 'en face'}. Il reste ${num(e.left)} guerriers dans la horde${e.armyLeft ? ` et ${num(e.armyLeft)} dans l’armée` : ', l’armée est anéantie'}.` };
    // V19.1 : victoire en alliance retenue par les Barbares (V19.6 : la victoire solo a son propre message, 'victory-remaining').
    case 'barbarian-remaining': {
      // V22.0.1 : super-carte — les provinces des Gardiens (e.guardians) ne sont pas des terres barbares.
      const g = num(e.guardians), n = num(e.left), b = n - g;
      const lands = g ? [b ? plural(b, 'terre barbare', 'terres barbares') : '', plural(g, 'province des Gardiens', 'provinces des Gardiens')].filter(Boolean).join(' et ') : plural(n, 'terre barbare', 'terres barbares'), why = e.why === 'alliance' ? (mine ? 'Vous et vos alliés êtes les seuls survivants' : `${nation(e.nationId)} et ses alliés sont les seuls survivants`)
        : e.why === 'last-nation' ? (mine ? 'Vous êtes la dernière nation debout' : `${nation(e.nationId)} est la dernière nation debout`)
        : (mine ? 'Vous tenez les 5 capitales' : `${nation(e.nationId)} tient les 5 capitales`);
      return { title: g && !b ? 'GARDIENS' : 'BARBARES', tone: mine ? 'warn' : 'bad', icon: g && !b ? '👁' : '🪓', mine,
        short: mine ? `Il reste ${lands} à soumettre pour gagner` : `${nation(e.nationId)} : encore ${lands} avant la victoire`,
        text: `${g && !b ? '👁' : '🪓'} ${why}, mais il reste ${lands} à soumettre pour gagner${n ? ` (${(e.provinceIds || []).map(province).join(', ')})` : ''}. ${mine ? `${n > 1 ? 'Prenez-les' : 'Prenez-la'} : la victoire est à ce prix.` : `Tant que ${g && !b ? 'les Gardiens tiennent' : g ? 'Barbares et Gardiens tiennent' : 'les Barbares tiennent'}, ${nation(e.nationId)} n’a pas gagné.`}` };
    }
    // V19.6 : la nation dominante ne touche aucune terre barbare → pas d'invasion (les Barbares ne traversent pas une nation).
    case 'barbarian-postponed': return e.reason === 'no-border' && mine ? { title: 'BARBARES', tone: 'info', icon: '🪓', mine,
      short: 'Les Barbares ne peuvent pas vous atteindre',
      text: '🪓 Les Barbares voudraient frapper la nation qui domine, la vôtre, mais aucune de vos provinces ne touche une terre barbare : ils ne peuvent pas traverser une autre nation. Pas d’invasion pour l’instant.' } : null;
    // V19.6 : attaquer les Barbares (ou être envahi) = guerre avec eux, pour toujours.
    case 'barbarian-war': return mine ? { title: 'BARBARES', tone: 'warn', icon: '⚔', mine,
      short: 'Vous êtes en guerre avec les Barbares',
      text: '⚔ Vous êtes désormais en guerre avec les Barbares : ni paix, ni trêve, ni alliance possible avec eux. Leurs terres sont cerclées de rouge sur la carte.' }
      : { title: 'BARBARES', tone: 'info', icon: '⚔', mine, short: `${nation(e.nationId)} entre en guerre avec les Barbares`, text: `⚔ ${nation(e.nationId)} entre en guerre avec les Barbares.` };
    default: return null;
  }
}
/**
 * Texte d'aide « Les Barbares » (aide ?). `map` : la carte jouée (nombre de terres et de places fortes, anneau de la V19.1 ou
 * bande de la V19) ; sans carte : l'anneau de la V19.1 (nouvelles parties).
 */
export function barbarianHelpText(map = null) {
  const B = RULES.realtime.barbarians, I = B.invasion, F = RULES.realtime.food, n = k => (B.garrison[k] || 0);
  const g = n('infantry') + n('cavalry'), s = (B.stronghold.infantry || 0) + (B.stronghold.cavalry || 0);
  const wild = (map?.provinces || []).filter(p => p.wild), ring = !map || Boolean(map.wild?.ring);
  const count = wild.length || 6, strong = wild.length ? wild.filter(p => p.stronghold).length : 1;
  const isles = wild.filter(p => p.isle).length; // V22 : super-carte (îles barbares de la Mer intérieure)
  const where = isles ? `sur la côte du large, ${count - isles} longues Terres sauvages, et ${isles} îles barbares dans la Mer intérieure (on y débarque)` : ring ? `tout autour du continent, ${count} longues Terres sauvages` : `à l’est et au sud, les Terres sauvages (${count} provinces)`;
  return `${isles ? 'Super-carte' : 'Super-continent'} : ${where}. Les Barbares ne sont pas une nation : pas de diplomatie, pas de classement. `
    + `Les attaquer (ou être envahi) met en guerre avec eux, pour toujours : ni paix ni alliance. Pour gagner seul, il faut tout le territoire, terres barbares comprises ; la victoire en alliance attend aussi la dernière terre barbare. `
    + `Garnisons toujours visibles : environ ${isles ? `${Math.round(g * (Number(map?.wild?.garrisonScale) || 1))} (îles : ${Math.round(g * (Number(map?.wild?.isleScale) || 1))})` : g} guerriers${strong ? ` (${s} dans ${strong > 1 ? `les ${strong} places fortes` : 'la place forte'})` : ''}, +${B.growthPct} % par an. Prenez-les par la force, seul ou à plusieurs (⚑ Grouper) : `
    + `une terre sauvage nourrit ${F.provinceDaily * B.foodFactor} vivres par jour (${B.foodFactor} fois une province) et accepte des fermes, mais rapporte moitié moins d’or. `
    + `Invasions : à partir de la 3e année, tous les 2 à 3 ans, les Barbares frappent la nation qui domine nettement le classement (${Math.round(I.dominance * 100)} % des points de la 2e), avec un préavis de ${I.noticeDays} jours, seulement si elle touche une terre encore barbare (ils partent de là, sans traverser une autre nation). `
    + `Ils prennent province après province jusqu’à être repoussés ou au bout d’un an ; une province prise devient barbare. Plus aucune terre barbare : plus d’invasion.`;
}

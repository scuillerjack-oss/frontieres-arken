import { endgameHelpText } from '../domain/victory-texts.js';
import { LAND_UNIT_TYPES, RULES } from '../domain/constants.js';
import { fortReductionPct } from '../domain/combat.js';
import { MYSTERY_HELP } from './mystery-island-view.js';
import { barbarianHelpText } from '../domain/barbarian-texts.js';

export const SAVE_KEY = 'frontieres-arken-v2-save';
// V13.2 : textes raccourcis (Jack : « parfois pas très clairs, parfois trop longs ») — 1 à 3 phrases courtes.
// V17.9 : réécrits pour le TEMPS RÉEL (plus aucun « tour ») ; chiffres lus dans RULES / RULES.realtime. Ils servent à l'Aide (?)
// et aux bulles d'explication des 2 premières parties (HINT_GAMES). Aucun conseil de stratégie : on dit ce que font les choses.
const RT = RULES.realtime, DUR = RT.durations, MONTH = RT.income.perMonth;
const or = n => `${String(n).replace('.', ',')} or / mois`;
export const TUTORIAL_GUIDE = Object.freeze([
  { id:'identity', title:'Votre royaume', text:`Vous dirigez {nation}. Le temps avance tout seul : 1 jour = ${RT.clock.msPerDay / 1000} seconde${RT.clock.msPerDay > 1000 ? 's' : ''}. ▶ / ⏸ en bas à droite ; en pause, vous pouvez tout faire.` },
  { id:'map', title:'Carte et zoom', text:'Faites glisser la carte : elle n’a pas de bord, on sort à droite et on revient par la gauche. Zoom : deux doigts ou + / −. Recentrer : ◎. Touchez une province pour voir sa fiche.' },
  { id:'time', title:'Le temps', text:`La partie commence le 1er janvier 2027, en pause. ▶ : 1 jour par seconde${RT.clock.msPerDay === 1000 ? '' : ` (${RT.clock.msPerDay / 1000} s)`} ; ⏩ ×2 avec Premium. Il ne s’arrête qu’en pause, dans les menus (⚙, ?, Atouts, Palmarès) et appli fermée.` },
  { id:'move', title:'Donner un ordre', text:`« Déplacer / Attaquer », puis une province verte. Les troupes partent tout de suite : ${DUR.land * DUR.landDistance.min} à ${DUR.land * DUR.landDistance.max} jours vers une province voisine selon la distance, moins en cavalerie seule.` },
  { id:'recruit', title:'Recruter', text:`Chaque + ajoute un lot : ${RULES.units.infantry.amount} fantassins ou ${RULES.units.cavalry.amount} cavaliers en ${DUR.units.infantry} jours ; blindés et artillerie en ${DUR.units.armor} jours (usine). Payé tout de suite.` },
  { id:'build', title:'Construire', text:`Banque : +${or(MONTH.bank)}. Usine : +${or(MONTH.factory)}. Port : +${or(MONTH.port)} et navires. Ferme : +${RT.food.farmDaily} vivres / jour par niveau. Forteresse : −${fortReductionPct(1)} / −${fortReductionPct(2)} / −${fortReductionPct(3)} % de dégâts reçus en défense (niveaux 1 à 3).` },
  // V20 : ce que disaient les anciennes bulles longues (devenues une phrase) reste lisible ici, sans perte.
  { id:'build-more', title:'Chantiers', text:'Tout chantier est payé tout de suite et livré après sa durée (affichée dans « Construire »). Une forteresse cache aussi vos troupes aux autres nations. L’usine permet les blindés, l’artillerie et le ballon.' },
  { id:'food', title:'Vivres et famine', text:`Chaque province produit ${RT.food.provinceDaily} vivres par jour ; les troupes mangent 1 vivre par jour pour ${String(RT.food.goldPerRation).replace('.', ',')} or de troupes. Réserve à 0 : famine, −${100 - Math.round(RT.food.famineFireFactor * 100)} % de dégâts et ${RT.food.famineDesertPct} % de l’armée déserte chaque jour.` },
  { id:'attack', title:'Attaque et guerre', text:'Attaquer une nation, c’est entrer en guerre avec elle. On n’attaque jamais un allié : alliance = passage libre chez lui. Deux armées ennemies qui se croisent en chemin (même route, routes qui se coupent, armée rattrapée) se battent aussitôt : ⚔ sur la carte.' },
  { id:'battle', title:'Batailles', text:`Une bataille commence à l’arrivée : ${RT.battle.assaults} assauts, un tous les ${RT.battle.assaultEveryDays} jours. Les renforts rejoignent le prochain assaut. « Retraite » sur la fiche ⚔. Sans prise au dernier assaut, l’attaquant se replie.` },
  { id:'diplomacy', title:'Diplomatie', text:`Une IA répond à une proposition en quelques jours (${RT.diplomacy.aiAnswerMaxDays} au plus). En guerre, proposez un cessez-le-feu : payez pour l’obtenir, ou exigez de l’or si vous dominez. S’il refuse, aucun or ne bouge.` },
  // V18.2 : petites notifications d'une ligne (coin en haut à droite), message complet au toucher.
  { id:'abandon', title:'Alliés qui lâchent', text:`Un allié en guerre à vos côtés contre plus fort peut vous lâcher si vous êtes en perdition (capitale perdue…) : il rompt et paie l’ennemi pour la paix. Le Héros ne lâche jamais. Après un abandon, plus jamais d’alliance entre eux ; après une rupture du Conquérant, 1 an d’attente.` },
  { id:'history', title:'Alertes et journal', text:'Deux petites notifications d’une ligne au plus, en haut à droite, annoncent les faits sans arrêter le temps (sauf un convoi neutre croisé en mer : pause et question). Touchez-en une pour lire le message entier et agir. Le Journal garde les alertes et tout l’historique.' },
  // V18.4 : Grouper refait (bêta de Jack du 12/12/2026).
  { id:'group', title:'Grouper ses armées ⚑', text:'« ＋ Grouper » : touchez vos provinces et choisissez « Tout » ou « 50 % » pour chacune (une armée en route peut aussi venir). Puis « Destination » : touchez n’importe quelle province, et « Oui, envoyer ». Toutes arrivent le même jour.' },
  { id:'joint', title:'Attaque avec un allié ⚑', text:'Avec un allié, « ⚔ Attaque avec moi » (Diplomatie) fixe un point de rassemblement ⚑ : il part le même jour que vous, pour arriver ensemble.' },
  { id:'help-lock', title:'Aide chez un allié', text:`Des troupes envoyées en aide chez un allié y restent au moins ${RT.helpMission.days} jours, plus si la guerre dure. Si une guerre éclate entre l’invité et l’hôte, elles combattent sur place : « ⚔ Trahir ».` },
  { id:'rupture', title:'Rupture d’alliance', text:`Après une rupture, les troupes chez l’ex-allié rentrent au bout de ${RT.breakGrace.seconds} secondes (⏳ en haut). D’ici là, déclarer la guerre les fait combattre sur place. Méfiance : un allié qui vous « aide » peut être le Traître.` },
  { id:'orders', title:'Troupes en route', text:'Touchez une armée ou un navire sur la carte : arrivée prévue, composition, « Rappeler ». Toucher la date en bas à droite les liste toutes.' },
  { id:'maritime', title:'Routes maritimes',
    text:`Un port ⚓ par nation, relié à toutes les autres et à l’île : environ ${DUR.sea} jours de mer vers une voisine, ${DUR.farSea} vers une nation opposée, ${DUR.islandSea} vers l’île. Sans navires (port + usine) pour l’escorter, un convoi intercepté par un port ne se défend pas. Débarquement : combat à ${Math.round(RULES.combat.landingPenalty * 100)} %.` }
    ,
  // V19.0.1 (règle de Jack du 14/12/2026 : troupes ennemies qui se croisent, sur terre ou en mer → combat automatique, sans bonus).
  { id:'seaclash', title:'Rencontres en mer', text:'Deux convois ennemis qui se croisent se battent toujours, sans bonus pour personne : les navires tirent, et les troupes à bord se battent entre elles, même sans navire de guerre. Convoi neutre croisé : pause et question « Engager le combat ? ». Convoi allié : rien.' },
  // V17.20 : 20 ans au plus (le chrono n'est qu'un garde-fou) ; victoire en alliance.
  // V19.6 : victoire solo = tout le territoire (texte commun : domain/victory-texts.js, aucun chiffre en dur).
  { id:'endgame', title:'Fin de partie', text: endgameHelpText() },
  { id:'ranking', title:'Classement 🏆', text:`${RT.ranking.province} points par province, +${RT.ranking.capital} par capitale, 1 point par ${RT.ranking.troopGoldPerPoint} or de troupes et de trésor, 1 par ${RT.ranking.noFamineDaysPerPoint} jours sans famine. Mis à jour tous les ${RT.ranking.refreshEveryDays} jours.` },
  { id:'coalition', title:'Coalition', text:`Une nation qui tient ${RULES.coalition.formProvinces} provinces, avec ${RULES.coalition.formLead} d’avance sur la deuxième, déclenche une coalition : selon leur caractère, les dirigeants IA se liguent contre elle, vous compris si c’est vous. Elle prend fin à ${RULES.coalition.dissolveProvinces} provinces ou moins.` },
  { id:'balloon', title:'Ballon d’observation', text:`Construit dans une province avec usine (${RULES.balloon.cost} or, ${DUR.balloon} jours), un seul à la fois. Touchez 🎈 pour l’envoyer : ${DUR.balloonHop} jours par île, il montre tout de l’île survolée. La nation survolée le voit et peut l’abattre, sans guerre.` },
  MYSTERY_HELP, // V16.2
  { id:'intelligence', title:'Renseignement', text:'Vous voyez les troupes près des vôtres et chez vos alliés. Ailleurs : « ? ». Une forteresse ennemie cache ses troupes ; une armée en marche se voit depuis sa province de départ ou d’arrivée.' },
  { id:'gift', title:'La 🎁', text:`Une 🎁 apparaît à gauche, au plus toutes les ${RT.ads.rewardedMinMinutes} min de jeu : une pub facultative contre un bonus pour cette partie, au choix : production +${RT.ads.rewards.production.pct} % (${RT.ads.rewards.production.days / 30} mois), fantassins, un mois d’or ou un bâtiment gratuit. Elle reste là tant que vous ne l’avez pas regardée.` },
  // V21 (Jack, 21/12/2026) : missions de la partie et règles des pubs, expliquées au joueur.
  { id:'missions', title:'Missions 🎯', text:`Chaque partie a ses 5 missions (bouton 🎯 en bas) : tenir quelques années, recruter, construire, conquérir, combattre… Toutes réussies = +2 jetons d’atout (2 parties récompensées par jour au plus). Une mission peut être de regarder une 🎁 : facultative. Jamais dans le tutoriel.` },
  { id:'ads', title:'Publicités', text:`Jamais de pub au lancement d’une partie, dans le tutoriel ni pendant une bataille. Au plus une toutes les ${RT.ads.forcedEveryMinutes} min de jeu (pause exclue), seulement quand vous touchez Recruter ou Construire. Refuser une 🎁 n’amène jamais de pub. Premium : aucune pub imposée.` }
]);

export function forceSelection(available, mode = '50') {
  return Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, mode === '100' ? (available[k] || 0) : mode === '50' ? Math.floor((available[k] || 0) / 2) : 0]));
}
export function pinchScale(startScale, startDistance, currentDistance) {
  if (!(startDistance > 0) || !(currentDistance > 0)) return Math.max(1, Math.min(2.5, startScale));
  return Math.max(1, Math.min(2.5, startScale * currentDistance / startDistance));
}
export function pointInPolygon(point, points) {
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const a=points[i],b=points[j];
    if(((a[1]>point.y)!==(b[1]>point.y))&&(point.x<(b[0]-a[0])*(point.y-a[1])/(b[1]-a[1])+a[0]))inside=!inside;
  }
  return inside;
}
export function provinceBorderPoint(definition, toward) {
  const origin=definition.markerAnchor,dx=toward.x-origin.x,dy=toward.y-origin.y,points=definition.geometry.points;
  let low=0,high=1;
  for(let i=0;i<18;i++){const mid=(low+high)/2;if(pointInPolygon({x:origin.x+dx*mid,y:origin.y+dy*mid},points))low=mid;else high=mid;}
  const distance=Math.hypot(dx,dy)||1,pad=2/distance,t=Math.min(1,low+pad);
  return{x:origin.x+dx*t,y:origin.y+dy*t};
}
export function sanitizeJournalEntry(entry) {
  // V17.3 : « assaut 2/3 » garde sa barre (chiffre/chiffre) ; les autres « / » et « | » restent retirés.
  // V14.2 : les sauts de ligne voulus (rapport de combat) sont gardés ; le reste des blancs est resserré.
  const text = String(entry?.text ?? '').replace(/\b(undefined|null)\b/gi, '').replace(/(\d)\/(\d)/g, '$1\u2044$2').replace(/[\/|]+/g, ' ').replace(/\u2044/g, '/').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return text ? { ...entry, text } : null;
}
export function resetActiveSave(storage, key = SAVE_KEY) {
  storage.removeItem(key);
  return !storage.getItem(key);
}

// V18 — Super-continent : aucune mer jouable. Les aides qui parlent de ports, de navires, de convois ou de l'île
// mystérieuse sont retirées ou réécrites ; une aide présente la carte. Les autres aides sont les mêmes que sur les îles.
export const CONTINENT_GUIDE = Object.freeze({ id:'continent', title:'Le super-continent',
  text:'Un seul grand continent, entouré de mer, sans port ni navire : toute la guerre se fait par la terre. Les frontières suivent la géographie : selon sa place, une nation a deux ou trois voisines. Une nation désavantagée par sa place (coincée entre trois voisines, ou dans un coin du continent) reçoit un bonus de position (mesuré sur des centaines de parties simulées), affiché au choix de la nation. La capitale est à l’abri, entourée des autres provinces de sa nation (le plus souvent loin de la côte). Diplomatie plus dure ici : une IA refuse d’être votre troisième alliée (votre deuxième en Difficile), aucune ne vous offre la victoire en alliance sans combattre, et quand elle approche, le Conquérant et le Bâtisseur rompent (le Héros reste fidèle). Le niveau Facile garde les règles des îles.' });
/** V19 : aide « Les Barbares » (super-continent des parties commencées depuis la V19). */
export const BARBARIANS_GUIDE = Object.freeze({ id: 'barbares', title: 'Les Barbares', text: barbarianHelpText() });
const LAND_ONLY_DROP = new Set(['maritime', 'seaclash', MYSTERY_HELP.id]);
const LAND_ONLY_TEXT = Object.freeze({
  build: `Banque : +${or(MONTH.bank)}. Usine : +${or(MONTH.factory)}. Ferme : +${RT.food.farmDaily} vivres / jour par niveau. Forteresse : −${fortReductionPct(1)} / −${fortReductionPct(2)} / −${fortReductionPct(3)} % de dégâts reçus en défense (niveaux 1 à 3). Pas de port sur le super-continent.`,
  history: 'Deux petites notifications d’une ligne au plus, en haut à droite, annoncent les faits sans arrêter le temps ; elles disparaissent seules. Touchez-en une pour lire le message entier et agir. Le Journal garde les alertes, les propositions et tout l’historique.',
  orders: 'Touchez une armée sur la carte : arrivée prévue, composition, « Rappeler ». Toucher la date en bas à droite les liste toutes.',
  balloon: `Construit dans une province avec usine (${RULES.balloon.cost} or, ${DUR.balloon} jours), un seul à la fois. Touchez 🎈 pour l’envoyer : ${DUR.balloonHop} jours par nation voisine, il montre tout des terres survolées. La nation survolée le voit et peut l’abattre, sans guerre.`
});
// V22 — La super-carte (Mer intérieure) : la mer existe (ports, convois, navires) mais l'île mystérieuse est celle des
// Gardiens (3 provinces) ; une aide présente la carte, une autre les Gardiens. Textes ≤ 280 caractères environ par idée.
const G22 = RT.guardians;
export const SUPERMAP_GUIDE = Object.freeze({ id: 'supercarte', title: 'La super-carte',
  text: `Le continent fait le tour de la Mer intérieure : 7 provinces par nation, deux voisines chacune. Votre port ⚓ mène à VOTRE île, face à lui ; de là, ${DUR.sea} jours de mer vers les 2 îles barbares voisines et vers l’île des Gardiens. Toute la mer passe par les îles. Dehors, sur la côte du large, les bandes des Barbares. Partie de 30 ans.` });
export const GUARDIANS_GUIDE = Object.freeze({ id: 'gardiens', title: 'Les Gardiens de l’île',
  text: `Au centre, l’île mystérieuse : 3 provinces tenues par les Gardiens, peuple muet. Ils n’envahissent personne, ne parlent à personne. Faibles au début (environ ${(G22.garrison.infantry || 0) + (G22.garrison.cavalry || 0)}), ils grossissent chaque année (+${G22.growthPct} %) et bâtissent forteresses et banques. Les prendre : super banque, +${or(G22.superBank * RT.daysPerPeriod / RT.incomeDays)} chacune, le double au Sanctuaire. Requis pour la victoire solo.` });
const SUPERMAP_TEXT = Object.freeze({
  maritime: `Un port ⚓ par nation, relié à son île (${DUR.sea} jours). Chaque île de nation est reliée aux 2 îles barbares voisines et à une province de l’île des Gardiens (${DUR.sea} jours chacune). Sans navires (port + usine) pour l’escorter, un convoi intercepté ne se défend pas. Débarquement : combat à ${Math.round(RULES.combat.landingPenalty * 100)} %.`
});
/** Aides de la carte jouée : TUTORIAL_GUIDE sur les îles ; version « terre seule » sur le super-continent. */
export function guideForMap(m) {
  if (m?.guardians) {
    const out = TUTORIAL_GUIDE.filter(x => x.id !== MYSTERY_HELP.id).map(x => SUPERMAP_TEXT[x.id] ? Object.freeze({ ...x, text: SUPERMAP_TEXT[x.id] }) : x);
    out.splice(out.findIndex(x => x.id === 'map') + 1, 0, SUPERMAP_GUIDE, GUARDIANS_GUIDE, Object.freeze({ ...BARBARIANS_GUIDE, text: barbarianHelpText(m) }));
    const i = out.findIndex(x => x.id === 'endgame'); if (i >= 0) out[i] = Object.freeze({ ...out[i], text: endgameHelpText(m) });
    return Object.freeze(out);
  }
  if (!m?.landOnly) return TUTORIAL_GUIDE;
  const out = TUTORIAL_GUIDE.filter(x => !LAND_ONLY_DROP.has(x.id)).map(x => LAND_ONLY_TEXT[x.id] ? Object.freeze({ ...x, text: LAND_ONLY_TEXT[x.id] }) : x);
  out.splice(out.findIndex(x => x.id === 'map') + 1, 0, CONTINENT_GUIDE);
  if (m.wild) out.splice(out.findIndex(x => x.id === 'continent') + 1, 0, Object.freeze({ ...BARBARIANS_GUIDE, text: barbarianHelpText(m) })); // V19 : Terres sauvages (V19.1 : texte de la carte jouée)
  // V19.1 : pas de victoire par conquête tant qu'il reste des Barbares (fin de partie).
  // V19.6 : texte de la carte jouée (terres barbares comprises dans « tout le territoire »).
  if (m.wild) { const i = out.findIndex(x => x.id === 'endgame'); if (i >= 0) out[i] = Object.freeze({ ...out[i], text: endgameHelpText(m) }); }
  return Object.freeze(out);
}
/** Une aide de la carte jouée, par identifiant (null si elle n'existe pas sur cette carte). */
export const guideEntry = (m, id) => guideForMap(m).find(x => x.id === id) || null;

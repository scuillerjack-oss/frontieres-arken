// Moteur — journal : quels événements le joueur connaît, et leur récit.

import { victoryRemainingText } from '../victory-texts.js';
import { helpJournalText } from '../alliances.js';
import { fortReductionPct } from '../combat.js';
import { RULES } from '../constants.js';
import { ARCHETYPE_LABELS, HOSTILITY_WAR } from '../leaders.js';
import { visibleProvinces } from '../vision.js';
import { deName, nationName, provinceDef, safeNum, unitWord } from './shared.js';
import { MYSTERY_ISLAND_ID } from '../mystery-island.js';
import { formatDate } from '../realtime/clock.js';
import { barbarianEventText } from '../barbarian-texts.js';

/** V23.1.1 : accords du journal selon le nombre (« 1 unité stationne », « 3 unités stationnent »). */
const plural = (n, many, one = '') => safeNum(n) > 1 ? many : one;
const units = n => `${safeNum(n)} ${unitWord(n)}`;
/** « vos 3 unités » ou « votre unité », « les 3 unités » ou « l’unité ». */
const ownUnits = (n, many, one) => safeNum(n) > 1 ? `${many} ${units(n)}` : `${one}unité`;

export function eventKnownToPlayer(state, map, event) {
  const player = state.playerNationId;
  if (event.type === 'lighthouse') return event.nationId === player; // V17.5b : le phare ne prévient que qui tient l'île
  if (String(event.type).startsWith('barbarian-')) return event.type !== 'barbarian-postponed'; // V19 : les Barbares, publics
  if ([event.attacker,event.defender,event.nationId,event.target,event.newOwnerId,...(event.originIds||[]),...(event.guests||[])].includes(player)) return true;
  // V10 : tout affrontement (pris ou tenu), pillage de capitale et élimination sont publics ; le détail des pertes
  // n'est donné qu'aux nations impliquées (voir journalEntry).
  if (['difficulty-gold', 'bombardment', 'conquest', 'battle', 'assault', 'field-battle', 'capital-plunder', 'elimination', 'interception', 'game-over', 'talk', 'betrayal', 'reveal', 'alliance-broken', 'ally-abandoned', 'final-turns', 'auto-war', 'hostility-war', 'coalition-formed', 'coalition-joined', 'coalition-left', 'coalition-dissolved', 'mystery-coowner-lost', 'stationed-betrayal'].includes(event.type)) return true;
  // V16.0 (Jack : « si jamais il y a une alliance entre deux pays quelconques, l'ensemble des nations sont au courant ») :
  // toute alliance conclue est publique.
  if (event.type === 'diplomatic-action' && event.action === 'alliance' && event.accepted === true) return true;
  if (event.type === 'production-suspended') return false; // V17.5b : chantier suspendu, avis privé (le propriétaire est traité plus haut)
  if (event.type === 'hostility-warning') return false; // V14.2 : avertissement privé (le joueur concerné est traité plus haut)
  // V11 : un franchissement de seuil de tension n'est connu que s'il concerne le joueur (traité plus haut).
  if (event.type === 'tension') return false;
  if ((event.attackers || []).includes(player)) return true;
  if (event.provinceId && state.provinces[event.provinceId]?.ownerId === player) return true;
  if (!event.provinceId) return event.type === 'diplomatic-action' && [event.nationId,event.target].includes(player);
  // V13 : la règle « ballon » est remplacée par la vision (province visible du joueur ou de ses alliés).
  return visibleProvinces(state, map, player).has(event.provinceId);
}
/** Le joueur est-il partie prenante de l'événement (attaquant, défenseur, cible…) ? */
export function eventInvolvesNation(event, nationId) {
  if (!nationId) return false;
  return [event.attacker,event.defender,event.nationId,event.target,event.newOwnerId,...(event.attackers||[]),...(event.guests||[])].includes(nationId);
}
// `balloon` : seulement pour relire les événements d'anciennes parties (le ballon est supprimé en V13).
const LABELS_LOSS = { infantry:'fantassins', cavalry:'cavaliers', armor:'blindés', artillery:'artilleurs', balloon:'ballons', warship:'navires' };
const LABELS_ONE = { infantry:'fantassin', cavalry:'cavalier', armor:'blindé', artillery:'artilleur', balloon:'ballon', warship:'navire' };
const lossText = byType => { const parts = Object.entries(byType || {}).filter(([,n]) => n > 0).map(([k,n]) => `${n} ${(n === 1 ? LABELS_ONE[k] : LABELS_LOSS[k]) || k}`); return parts.length ? parts.join(', ') : 'aucune'; };
/**
 * Entrée de journal d'un événement. `playerNationId` = nation qui lit le journal.
 * Affrontements (V10) : texte public « Affrontement à X entre A et B — province prise / tenue » ; le détail des
 * pertes n'est ajouté que si la nation qui lit est impliquée (champ `details`).
 */
export function journalEntry(event, map, playerNationId = null) {
  // V22 : combat sur l'île des Gardiens (super-carte) — la garnison sans maître est celle des Gardiens, pas des Barbares.
  if (event && (event.defender == null || event.defender === 'neutre') && 'defender' in event && provinceDef(map, event.provinceId)?.guardian) {
    const rekey = o => o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k === 'neutre' || k === 'barbares' ? 'gardiens' : k, v])) : o;
    event = { ...event, defender: 'gardiens', lossesByNation: rekey(event.lossesByNation), engagedByNation: rekey(event.engagedByNation), hpLostByNation: rekey(event.hpLostByNation) };
  }
  const def = event.provinceId ? provinceDef(map, event.provinceId)?.name : null;
  const where = def || 'lieu inconnu';
  const involved = playerNationId === null || eventInvolvesNation(event, playerNationId);
  const sides = event => { const atk = [...new Set(event.attackers?.length ? event.attackers : [event.attacker])].map(id => nationName(map,id)); return `${atk.join(' et ')} et ${nationName(map,event.defender)}`; };
  const lossDetails = () => {
    if (!involved) return '';
    if (event.lossesByNation) {
      let t = ' Pertes : ' + Object.entries(event.lossesByNation).map(([id, l]) => `${nationName(map,id)} ${lossText(l)}`).join(' ; ') + '.';
      // V13.3 : forces engagées, PV perdus (les blindés et l'artillerie encaissent beaucoup avant de mourir), forteresse.
      if (event.engagedByNation) t += ' Forces engagées : ' + Object.entries(event.engagedByNation).map(([id, u]) => `${nationName(map,id)} ${lossText(u)}`).join(' ; ') + '.';
      const mods = [event.fortLevel > 0 ? `forteresse niveau ${event.fortLevel} : −${safeNum(event.fortPct ?? fortReductionPct(event.fortLevel))} % de dégâts reçus par le défenseur${event.fortBreach > 0 ? ` (bombardée : protection ${100 - safeNum(event.fortBreach)} %)` : ''}` : '',
        event.guests?.length ? `renforts alliés en défense : ${event.guests.map(id => nationName(map, id)).join(', ')}` : '',
        event.naval ? `débarquement : assaillant à ${Math.round((event.landingPct ?? 70))} %` : ''].filter(Boolean);
      // V14.2 (Jack) : un saut de ligne sépare le récap du début des pertes totales avec blessés.
      if (event.hpLostByNation) t += '\nPV perdus, blessés compris : ' + Object.entries(event.hpLostByNation).map(([id, hp]) => `${nationName(map,id)} ${safeNum(hp)}`).join(' ; ') + (mods.length ? ` (${mods.join(' ; ')})` : '') + '.';
      return t;
    }
    return ` Pertes : attaquant ${safeNum(event.attackerLosses)}, défenseur ${safeNum(event.defenderLosses)}.`;
  };
  const how = event.naval ? ' (débarquement)' : '';
  // V16.2 : attaque de l'île mystérieuse = publique pour toutes les nations, chiffres compris.
  const islandFacts = () => {
    if (event.provinceId !== MYSTERY_ISLAND_ID || !event.mystery) return '';
    const dead = (ids) => ids.reduce((n, id) => n + Object.values(event.lossesByNation?.[id] || {}).reduce((m, v) => m + (Number(v) || 0), 0), 0);
    const atk = [...new Set(event.attackers?.length ? event.attackers : [event.attacker])];
    const defIds = Object.keys(event.lossesByNation || {}).filter(id => !atk.includes(id));
    const co = event.mystery.coOwnerId ? ` ${nationName(map, event.newOwnerId || event.attacker)} la prend avec ${nationName(map, event.mystery.coOwnerId)} : super banque partagée, base commune.` : '';
    return `\n🏝 Île mystérieuse : ${atk.map(id => nationName(map, id)).join(' et ')} ${atk.length > 1 ? 'attaquent' : 'attaque'} ; ${safeNum(dead(atk))} morts chez les assaillants, ${safeNum(dead(defIds))} chez les défenseurs ; il reste ${units(event.mystery.left)} sur l’île.${co}`;
  };
  switch (event.type) {
    case 'battle': {
      const mine = involved && playerNationId !== null;
      // V13.3 (Jack) : être attaqué doit sauter aux yeux.
      if (event.defender === playerNationId && playerNationId !== null) return { priority:4, type:'⚠ ON VOUS ATTAQUE', category:'under-attack', public:true,
        text:`${where} attaquée par ${[...new Set(event.attackers?.length ? event.attackers : [event.attacker])].map(id => nationName(map,id)).join(' et ')}${how} : vous tenez la province.${lossDetails()}${islandFacts()}` };
      return { priority:3, type: mine ? (event.naval ? 'DÉBARQUEMENT' : 'COMBAT') : 'AFFRONTEMENT', category: mine ? 'combat' : 'foreign-conflict', public:true,
        text:`Affrontement à ${where} entre ${sides(event)}${how} : ${nationName(map,event.defender)} tient la province.${lossDetails()}${islandFacts()}` };
    }
    case 'conquest': {
      const winner = event.newOwnerId || event.attacker, defender = event.defender;
      const type = winner===playerNationId?'CONQUÊTE':defender===playerNationId?'⚠ TERRITOIRE PERDU':'CONFLIT ÉTRANGER';
      return { priority:4, type, category:type==='CONQUÊTE'?'conquest':type==='⚠ TERRITOIRE PERDU'?'under-attack':'foreign-conflict', public:true,
        text:`Affrontement à ${where} entre ${sides(event)}${how} : ${nationName(map,winner)} prend la province.${lossDetails()}${islandFacts()}` };
    }
    case 'capital-plunder': return { priority:4, type:'PILLAGE', category: event.attacker===playerNationId?'conquest':event.defender===playerNationId?'lost':'foreign-conflict', public:true,
      text: event.loot > 0 && !(event.fromTreasury > 0)
        ? `Capitale prise : ${nationName(map,event.attacker)} s’empare de ${where} et pille ${safeNum(event.amount)} or de butin (trésor ${deName(nationName(map,event.defender))} vide : minimum garanti).`
        : event.loot > 0
        ? `Capitale prise : ${nationName(map,event.attacker)} s’empare de ${where} et pille ${safeNum(event.amount)} or (minimum garanti : ${safeNum(event.fromTreasury)} or du trésor ${deName(nationName(map,event.defender))}, ${safeNum(event.loot)} or de butin).`
        : `Capitale prise : ${nationName(map,event.attacker)} s’empare de ${where} et pille ${safeNum(event.amount)} or du trésor ${deName(nationName(map,event.defender))} (${Math.round((event.rate ?? RULES.capitalPlunderRate)*100)} %).` };
    case 'elimination': return { priority:4, type:'ÉLIMINATION', category: event.nationId===playerNationId?'lost':'foreign-conflict', public:true, text:`${nationName(map,event.nationId)} n’a plus aucune province : la nation est éliminée.` };
    case 'field-battle': return { priority:3, type: involved && playerNationId !== null ? 'COMBAT' : 'AFFRONTEMENT', category: involved && playerNationId !== null ? 'combat' : 'foreign-conflict', public:true,
      // V18.2 : combat automatique quand deux armées ennemies se croisent (même route, rattrapage, routes qui se coupent).
      text: !event.crossing ? `Affrontement en rase campagne entre ${nationName(map,event.attacker)} et ${nationName(map,event.defender)}, entre ${provinceDef(map,event.fromId)?.name || '?'} et ${where} : les deux armées se sont croisées.${lossDetails()}`
        : `⚔ Combat en chemin entre ${nationName(map,event.attacker)} et ${nationName(map,event.defender)}, entre ${provinceDef(map,event.fromId)?.name || '?'} et ${where} : ${event.crossing === 'chase' ? 'une armée a rattrapé l’autre sur la même route' : event.crossing === 'cross' && event.otherFromId ? `les deux armées se sont croisées (l’autre allait de ${provinceDef(map,event.otherFromId)?.name || '?'} à ${provinceDef(map,event.otherToId)?.name || '?'})` : 'les deux armées se sont croisées'}, combat automatique en rase campagne.${lossDetails()}` };
    case 'interception': {
      const mine = involved && playerNationId !== null;
      const route = `${provinceDef(map,event.fromId)?.name || '?'} → ${provinceDef(map,event.toId)?.name || '?'}`;
      const how = event.kind === 'port' ? `par la flotte du port de ${where}` : 'en pleine mer';
      // V19.0.1 : entre deux convois, « l'attaquant » peut lui aussi être coulé (tirs simultanés, mêmes règles des deux côtés).
      const outcome = event.convoyDestroyed && event.attackerDestroyed ? 'les deux convois sont coulés'
        : event.attackerDestroyed ? 'le convoi qui attaquait est coulé'
          : event.convoyDestroyed ? 'le convoi est coulé' : event.escorted ? 'l’escorte a protégé le convoi' : 'le convoi poursuit sa route avec des pertes';
      if (event.strike) return { priority:3, type:'INTERCEPTION', category: !mine ? 'foreign-conflict' : 'combat', public:true,
        text:`Bataille navale devant le port de ${where} : la flotte ${deName(nationName(map,event.defender))} attaque la base navale ${deName(nationName(map,
          event.attacker))} ; ${event.convoyDestroyed ? 'la flotte d’attaque est coulée' : event.attackerLeft > 0 ? 'les deux flottes survivent, l’assaillant rentre au port' : 'la flotte du port est détruite'}.${lossDetails()}` }
          ;
      // V19.0.1 (règle de Jack du 14/12/2026) : deux convois ennemis sans navire de guerre se battent quand même (troupes à bord).
      if (event.boarding) return { priority:3, type:'COMBAT EN MER', category: !mine ? 'foreign-conflict' : (event.target===playerNationId && event.convoyDestroyed) || (event.attacker===playerNationId && event.attackerDestroyed) ? 'lost' : 'combat', public:true,
        text:`Combat en pleine mer : les troupes embarquées de ${nationName(map,event.attacker)} et de ${nationName(map,event.defender)} se sont affrontées (${route}), sans navire de guerre ni bonus pour personne ; ${event.convoyDestroyed && event.attackerDestroyed ? 'les deux convois sont anéantis' : event.convoyDestroyed ? `le convoi ${deName(nationName(map,event.defender))} est anéanti` : event.attackerDestroyed ? `le convoi ${deName(nationName(map,event.attacker))} est anéanti` : 'les deux convois poursuivent leur route avec des pertes'}.${lossDetails()}` };
      return { priority:3, type:'INTERCEPTION', category: !mine ? 'foreign-conflict' : (event.target===playerNationId && event.convoyDestroyed) || (event.attacker===playerNationId && event.attackerDestroyed) ? 'lost' : 'combat', public:true,
        text:`Interception ${how} : ${nationName(map,event.attacker)} attaque un convoi de ${nationName(map,event.defender)} (${route}) ; ${outcome}.${lossDetails()}` };
    }
    // V17.16 : rencontres en mer (contact neutre, laisser passer, convois ennemis sans navire de guerre).
    case 'sea-contact': case 'sea-contact-pass': case 'sea-crossing': {
      if (playerNationId === null || event.nationId !== playerNationId) return null;
      const route = `${provinceDef(map,event.fromId)?.name || '?'} → ${provinceDef(map,event.toId)?.name || '?'}`, who = nationName(map,event.target);
      if (event.type === 'sea-contact') return { priority:4, type:'⚠ EN MER', category:'warning',
        text:`⚠ Troupes détectées : un convoi ${deName(who)} (≈ ${units(event.amount)}${event.warships > 0 ? `, dont ${safeNum(event.warships)} navires de guerre` : ''}) croise le vôtre en mer (${route}).` };
      if (event.type === 'sea-contact-pass') return { priority:2, type:'EN MER', category:'neutral', text:`Vous laissez passer le convoi ${deName(who)} croisé en mer (${route}) : chacun poursuit sa route.` };
      // Ancien événement (avant la V19.0.1, gardé pour les sauvegardes) : depuis, ces convois se battent (« Combat en pleine mer »).
      return { priority:2, type:'EN MER', category:'neutral', text:`Votre convoi (${route}) a croisé un convoi ennemi ${deName(who)} : aucun navire de guerre de part et d’autre, pas de combat possible.` };
    }
    // V17.17 : le joueur a laissé passer, l'autre dirigeant attaque quand même (le combat suit : ligne « Interception »).
    case 'sea-ambush': {
      if (playerNationId === null || event.target !== playerNationId) return null;
      const route = `${provinceDef(map,event.fromId)?.name || '?'} → ${provinceDef(map,event.toId)?.name || '?'}`, who = nationName(map,event.nationId);
      const why = { conquest: 'Son dirigeant veut conquérir Arken.', opportunity: 'Son dirigeant a saisi l’occasion.', menace: 'Son dirigeant vous juge trop belliqueux.' }[event.reason] || '';
      return { priority:4, type:'⚔ EN MER', category:'combat', public:true,
        text:`⚔ Vous aviez laissé passer le convoi ${deName(who)}, mais il attaque quand même le vôtre en pleine mer (${route}) : ${who} vous déclare la guerre, bataille navale. ${why}`.trim() };
    }
    // V14.4 : bombardement d'une forteresse côtière.
    case 'bombardment': {
      const A = nationName(map, event.attacker), D = nationName(map, event.defender), from = provinceDef(map, event.fromId)?.name || '?';
      const ships = `${safeNum(event.warships)} navire${event.warships > 1 ? 's' : ''}`;
      const harbor = event.harbor ? ` Bataille devant le port : ${safeNum(event.harbor.attackerLost)} navire${event.harbor.attackerLost > 1 ? 's' : ''} perdu${event.harbor.attackerLost > 1 ? 's' : ''} par ${A}, ${safeNum(event.harbor.defenderLost)} par ${D}.` : '';
      const fort = event.fortLevel > 0 ? ` Forteresse niveau ${event.fortLevel} : protection ${safeNum(event.protectionLeft)} % (−${safeNum(event.fortPct)} % de dégâts reçus au lieu de −${safeNum(event.fortFullPct)} %), ${event.everyDays ? `ordre permanent, tir tous les ${safeNum(event.everyDays)} jours` : 'pour ce tour'} ; elle se répare si le bombardement cesse.` : '';
      const garrison = event.warshipsLeft > 0 ? (event.garrisonHp > 0 ? ` Garnison : ${safeNum(event.garrisonHp)} PV perdus (blessés).` : '') : ' La flotte d’attaque est coulée avant d’avoir pu tirer.';
      const mine = event.attacker === playerNationId, theirs = event.defender === playerNationId;
      return { priority: theirs ? 4 : 3, type: theirs ? '⚠ BOMBARDEMENT' : 'BOMBARDEMENT', category: theirs ? 'under-attack' : mine ? 'combat' : 'foreign-conflict', public:true,
        text:`${A} bombarde ${where} depuis ${from} (${ships}).${harbor}${fort}${garrison}` };
    }
    case 'convoy-departed': return { priority:1, type:'MARINE', category:'neutral', text: event.returning
      ? `L’escorte repart de ${provinceDef(map,event.fromId)?.name || '?'} (pas de port pour mouiller) vers ${provinceDef(map,event.toId)?.name || '?'} : ${safeNum(event.turns)} tours en mer.`
      : `Convoi embarqué à ${provinceDef(map,event.fromId)?.name || '?'} vers ${provinceDef(map,event.toId)?.name || '?'} : ${safeNum(event.turns)} tours en mer${event.escort ? `, escorté par ${event.escort} navire${event.escort > 1 ? 's' : ''}` : ', sans escorte'}.` };
    case 'convoy-arrived': if (event.passage) return { priority:2, type:'PASSAGE', category:'help', text: event.target === playerNationId && playerNationId !== null
        ? `🤝 Un convoi de ${nationName(map,event.nationId)} (allié) arrive à ${where} : ${units(event.amount)} y stationne${plural(event.amount, 'nt')} et la défendr${plural(event.amount, 'ont', 'a')} avec vous.`
        : `🤝 Convoi arrivé chez ${nationName(map,event.target)} (allié) à ${where} : ${units(event.amount)} y stationne${plural(event.amount, 'nt')} et la défendr${plural(event.amount, 'ont', 'a')}.` };
      return { priority:2, type:'DÉBARQUEMENT', category:'neutral', text:`${event.returning ? 'Retour au port' : 'Convoi arrivé'} à ${where} : ${units(event.amount)} débarquée${plural(event.amount, 's')} en renfort.` };
    case 'convoy-returning': return { priority:2, type:'MARINE', category:'neutral', text: event.reason === 'repelled'
      ? `Débarquement repoussé à ${where} : ${safeNum(event.amount)} survivants rembarquent et rentrent à ${provinceDef(map,event.toId)?.name || 'leur port'} (${safeNum(event.turns)} tours).`
      : event.reason === 'retreat' ? `Retraite à ${where} : ${safeNum(event.amount)} survivants rembarquent et rentrent à ${provinceDef(map,event.toId)?.name || 'leur port'}.`
      : event.reason === 'strike' ? `Après l’attaque du port de ${where}, la flotte rentre à ${provinceDef(map,event.toId)?.name || 'son port'} (${safeNum(event.turns)} tours).`
      : event.reason === 'ally' ? `Le convoi rentre à ${provinceDef(map,event.toId)?.name || 'son port'} (${safeNum(event.turns)} tours).`
      : `Plus de troupes à débarquer devant ${where} : les navires font demi-tour vers ${provinceDef(map,event.toId)?.name || 'leur port'}.` };
    // V11 : personnalités, échanges publics, tension.
    case 'talk': return { priority: event.target === playerNationId ? 3 : 1, type:'ÉCHANGE', category:'talk', public:true, tone: event.tone,
      text:`${nationName(map,event.nationId)} → ${event.target ? (event.target === playerNationId ? 'vous' : nationName(map,event.target)) : 'à tous'} : « ${event.text || '…'} »` };
    case 'betrayal': if (event.truce) return { priority:5, type:'TRAHISON', category:'betrayal', public:true,
      text:`Trahison : ${nationName(map,
        event.nationId)} rompt la trêve signée ${event.truceTurns > 0 ? `il y a ${safeNum(event.truceTurns)} tour${event.truceTurns > 1 ? 's' : ''}` : 'ce tour-ci'} et attaque ${event.target === playerNationId ? 'votre nation' : nationName(map,
        event.target)}. Tout Arken le saura.` };
      return { priority:5, type:'TRAHISON', category:'betrayal', public:true,
      text:`Trahison : ${nationName(map,event.nationId)} attaque ${event.target === playerNationId ? 'votre nation, son alliée' : `${nationName(map,event.target)}, son allié`}. L’alliance est rompue.` };
    // V14.1 : guerre automatique (des troupes ont combattu en défendant un allié).
    case 'auto-war': {
      const X = nationName(map, event.target), G = nationName(map, event.nationId), host = event.host ? nationName(map, event.host) : null;
      const at = def ? ` à ${def}${host && event.host !== event.nationId ? ` (en défendant ${event.host === playerNationId ? 'votre province' : host})` : ''}` : '';
      if (event.nationId === playerNationId && playerNationId !== null) return { priority:4, type:'GUERRE', category:'combat', public:true,
        text:`⚔ Vos troupes ont combattu ${X} : vous êtes désormais en guerre avec ${X}.${at ? ` Combat${at}.` : ''}${event.brokeTruce ? ` La trêve avec ${X} est rompue, sans trahison : vous vous défendiez.` : ''}` };
      if (event.target === playerNationId && playerNationId !== null) return { priority:4, type:'GUERRE', category:'combat', public:true,
        text:`⚔ Les troupes ${deName(G)} ont combattu les vôtres${at} : ${G} est désormais en guerre avec vous.${event.brokeTruce ? ` La trêve est rompue, sans trahison de sa part : ${G} se défendait.` : ''}` };
      return { priority:3, type:'GUERRE', category:'foreign-conflict', public:true,
        text:`⚔ Les troupes ${deName(G)} ont combattu ${X}${at} : ${G} est désormais en guerre avec ${X}.${event.brokeTruce ? ' Leur trêve est rompue, sans trahison.' : ''}` };
    }
    // V14.2 : hostilité — avertissement à 70 %, guerre déclarée automatiquement à 85 %.
    case 'hostility-warning': {
      const other = event.nationId === playerNationId ? event.target : event.target === playerNationId ? event.nationId : null;
      if (!other) return null;
      return { priority:4, type:'⚠ HOSTILITÉ', category:'under-attack', public:false,
        text:`Tension avec ${nationName(map,other)} : ${safeNum(event.value)} %. Attention : dès ${HOSTILITY_WAR} % (à partir du prochain tour), la guerre sera déclarée automatiquement. Un message amical, une alliance ou une trêve fait baisser la tension.` };
    }
    case 'hostility-war': {
      const A = nationName(map, event.nationId), B = nationName(map, event.target);
      const other = event.nationId === playerNationId ? B : event.target === playerNationId ? A : null;
      if (other) return { priority:5, type:'⚔ GUERRE DÉCLARÉE', category:'under-attack', public:true,
        text:`L’hostilité avec ${other} a atteint ${safeNum(event.value)} % (seuil : ${HOSTILITY_WAR} %) : la guerre est déclarée entre vous et ${other}. Vos troupes peuvent désormais l’attaquer, et les siennes vous attaquer.` };
      return { priority:3, type:'GUERRE', category:'foreign-conflict', public:true,
        text:`L’hostilité entre ${A} et ${B} a atteint ${safeNum(event.value)} % : les deux nations sont désormais en guerre.` };
    }
    case 'reveal': return { priority:4, type:'RÉVÉLATION', category:'reveal', public:true,
      text:`${nationName(map,event.nationId)} se révèle : ${ARCHETYPE_LABELS[event.archetype] || 'un dirigeant'}${({ betrayal:' — il a trahi son allié',
        conquest:' — ses conquêtes ne laissent aucun doute', defense:' — il prend les armes pour défendre les nations attaquées', builder:' — il bâtit et ne cherche pas la guerre' }
        )[event.revealedBy || event.reason] || ''}.` };
    case 'tension': {
      // V14.2 (relecture) : le passage à « au bord de la guerre » est annoncé par l'avertissement d'hostilité (plus clair).
      if (event.rising && event.label === 'au bord de la guerre') return null;
      const other = event.nationId === playerNationId ? event.target : event.nationId;
      return { priority: event.label === 'au bord de la guerre' ? 3 : 2, type:'TENSION', category:'tension',
        text: event.rising ? `Tension avec ${nationName(map,other)} : ${event.label} (${safeNum(event.value)} %).` : `La tension retombe avec ${nationName(map,other)} : ${event.label} (${safeNum(event.value)} %).` };
    }
    // V13 : alliances (rupture, demandes d'aide).
    case 'alliance-broken': return { priority:4, type:'DIPLOMATIE', category:'blue', public:true,
      text:`${nationName(map,event.nationId)} rompt son alliance avec ${event.target === playerNationId ? 'vous' : nationName(map,event.target)}.` };
    // V19.2 : abandon d'un allié en perdition, public.
    case 'ally-abandoned': {
      const me = playerNationId, who = event.nationId === me ? 'Vous' : nationName(map, event.nationId), gold = event.amount ? ` (tribut offert : ${event.amount} or)` : '';
      const ally = nationName(map, event.target);
      const left = event.target === me ? `${who} vous abandonne` : event.nationId === me ? `Vous abandonnez ${ally}` : `${who} abandonne ${ally}`;
      const peace = event.enemy === me ? 'vous demande la paix' : `${event.nationId === me ? 'demandez' : 'demande'} la paix à ${nationName(map, event.enemy)}`;
      return { priority:4, type:'DIPLOMATIE', category:'blue', public:true, text:`${left}, en perdition, et ${peace}${gold}.` }; }
    case 'help-answer': case 'help-broken': case 'help-ended': return { priority: event.type === 'help-ended' ? 2 : 4, type:'AIDE',
      category: event.type === 'help-broken' || (event.type === 'help-answer' && !event.accepted) ? 'help-refused' : 'help', text: helpJournalText(event, map, playerNationId) };
    // V15.1 : coalition, publique. Le journal dit la règle, jamais quoi faire.
    case 'coalition-formed': {
      const members = (event.members || []).map(id => nationName(map, id)).join(', '), mine = event.nationId === playerNationId && playerNationId !== null;
      return { priority:5, type:'COALITION', category: mine ? 'under-attack' : 'foreign-conflict', public:true,
        text: `${mine ? 'Vous tenez' : `${nationName(map,event.nationId)} tient`} ${safeNum(event.provinces)} provinces, nettement plus que ${mine ? 'les autres' : 'toute autre nation'} : ${members} se ${(event.members || []).length > 1 ? 'liguent' : 'dresse'} contre ${mine ? 'vous' : nationName(map,event.nationId)}. La coalition se dissoudra à ${Number(event.dissolveAt) || RULES.coalition.dissolveProvinces} provinces ou moins.` };
    }
    case 'coalition-joined': return { priority:4, type:'COALITION', category:'foreign-conflict', public:true, text:`${nationName(map,event.nationId)} rejoint la coalition contre ${event.target === playerNationId ? 'vous' : nationName(map,event.target)}.` };
    case 'coalition-left': return { priority:3, type:'COALITION', category:'foreign-conflict', public:true, text:`${nationName(map,event.nationId)} quitte la coalition contre ${event.target === playerNationId ? 'vous' : nationName(map,event.target)}.` };
    case 'coalition-dissolved': return { priority:5, type:'COALITION', category:'neutral', public:true,
      text: event.reason === 'eliminated' ? `${nationName(map,event.nationId)} a disparu : la coalition n’a plus d’objet.` : event.reason === 'deserted' ? `Plus personne ne fait front contre ${event.nationId === playerNationId ? 'vous' : nationName(map,event.nationId)} : la coalition est dissoute. Les guerres déjà ouvertes continuent.` : `${event.nationId === playerNationId ? 'Vous ne tenez' : `${nationName(map,event.nationId)} ne tient`} plus que ${safeNum(event.provinces)} provinces : la coalition est dissoute. Les guerres déjà ouvertes continuent.` };
    case 'game-over': return { priority:5, type:'FIN DE PARTIE', category: event.winnerId===playerNationId?'conquest':'foreign-conflict', public:true,
      text: event.reason==='conquest' ? `${nationName(map,event.winnerId)} tient tout le territoire d’Arken : conquête du monde !` : // V19.6
        event.reason==='capitals' ? `${nationName(map,event.winnerId)} tient les cinq capitales : victoire !` :
        // V17.8 : fins du temps réel (dernière nation debout, paix générale, dernier jour au classement à points).
        event.reason==='last-nation' ? `${nationName(map,event.winnerId)} est la dernière nation debout : conquête du monde !` :
        event.reason==='peace' ? `Paix générale : la partie s’arrête au classement actuel. ${nationName(map,event.winnerId)} termine en tête.` :
        event.reason==='turn-limit' && Number.isFinite(event.day) ? `Le temps est écoulé : ${nationName(map,event.winnerId)} termine en tête du classement à points.` : event.reason==='player-eliminated' ? `Votre nation est éliminée. ${nationName(map,
        event.winnerId)} mène le classement.` : `Fin de la partie au tour ${safeNum(event.turn)} : ${nationName(map,event.winnerId)} termine en tête du classement.` };
    // V17.2 : batailles en temps réel (3 assauts : J, J+3, J+6).
    case 'assault': {
      const atk = [...new Set(event.attackers?.length ? event.attackers : [event.attacker])].map(id => nationName(map, id)).join(' et ');
      const mine = playerNationId !== null && [...(event.attackers || []), event.defender].includes(playerNationId);
      const next = event.captured ? ` ${nationName(map, event.newOwnerId)} prend la province.` : event.over ? ' La bataille est terminée.' : ` Prochain assaut le ${formatDate(event.nextAssaultDay + 1)}.`;
      return { priority: event.defender === playerNationId && playerNationId !== null ? 4 : 3, type: `⚔ ASSAUT ${safeNum(event.assault)}/${safeNum(event.assaults)}`, category: mine ? (event.defender === playerNationId ? 'under-attack' : 'combat') : 'foreign-conflict', public: true,
        text: `⚔ Bataille de ${where}, assaut ${safeNum(event.assault)}/${safeNum(event.assaults)} : ${atk} contre ${nationName(map, event.defender)}${mine ? ` (PV perdus : assaillants ${safeNum(event.attackerHpLost)}, défenseurs ${safeNum(event.defenderHpLost)})` : ''}.${next}` };
    }
    case 'battle-reinforced': return { priority:3, type:'⚔ RENFORTS', category: event.nationId === playerNationId ? 'combat' : event.defender === playerNationId ? 'under-attack' : 'foreign-conflict',
      text:`Renforts ${deName(nationName(map, event.nationId))} à la bataille de ${where} : ${units(event.amount)} ${plural(event.amount, 'rejoignent', 'rejoint')} l’assaut ${safeNum(event.assault)}/${safeNum(event.assaults)}.` };
    case 'battle-retreat': {
      const to = provinceDef(map, event.toId)?.name || 'leur base', when = event.arriveDay ? `, arrivée le ${formatDate(event.arriveDay)}` : '';
      const why = event.reason === 'retreat' ? 'retraite ordonnée' : event.reason === 'peace' ? 'la guerre est finie' : event.reason === 'captured' ? 'la province est prise par un autre' : event.reason === 'owner-changed' ? 'la province a changé de main' : 'assaut repoussé';
      return { priority:2, type:'⚔ REPLI', category: event.nationId === playerNationId ? 'combat' : 'neutral',
        text:`Bataille de ${where} (${why}) : ${safeNum(event.amount)} survivants ${deName(nationName(map, event.nationId))} ${event.naval ? 'rembarquent et rentrent' : 'rentrent'} à ${to}${when}.` };
    }
    case 'bombard-ordered': return { priority:2, type:'BOMBARDEMENT', category:'combat',
      text:`Ordre permanent : ${safeNum(event.warships)} navire${event.warships > 1 ? 's' : ''} de ${provinceDef(map, event.fromId)?.name || '?'} bombarderont ${where} tous les ${safeNum(event.everyDays)} jours, jusqu’à la paix, la prise ou l’annulation.` };
    case 'bombard-stopped': return { priority:2, type:'BOMBARDEMENT', category:'neutral',
      text:`Bombardement de ${where} arrêté : ${({ cancelled: 'ordre annulé', peace: 'plus en guerre', 'no-ships': 'plus de navires à quai', captured: 'la province est prise', 'no-fort': 'plus de forteresse', 'port-lost': 'port de départ perdu', 'no-route': 'plus de route maritime' })[event.reason] || 'ordre terminé'}.` };
    case 'attack-cancelled': if (event.reason === 'besieged') return { priority:2, type:'ORDRE ANNULÉ', category:'neutral', text:`Départ de ${provinceDef(map,event.fromId)?.name || '?'} impossible : la province est assiégée, ses défenseurs ne peuvent pas la quitter tant que la bataille dure.` };
      if (event.reason === 'passage-lost') return { priority:2, type:'ORDRE ANNULÉ', category:'neutral', text:`Passage vers ${where} annulé : l’alliance a été rompue. Vos troupes ne bougent pas${event.naval ? ' et le convoi rentre au port' : ''}.` };
      if (event.reason === 'ally-land') return { priority:2, type:'ORDRE ANNULÉ', category:'neutral', text:`Attaque vers ${where} annulée : pas de guerre entre alliés.` };
      if (event.reason === 'ceasefire') return { priority:2, type:'ORDRE ANNULÉ', category:'neutral', text:`Débarquement à ${where} annulé : un cessez-le-feu a été conclu pendant la traversée. Le convoi rentre à ${provinceDef(map,event.fromId)?.name || 'son port'}.` };
      if (event.reason === 'ally') return { priority:2, type:'ORDRE ANNULÉ', category:'neutral', text:`Débarquement à ${where} annulé : la province appartient à un allié. Le convoi rentre à ${provinceDef(map,event.fromId)?.name || 'son port'}.` };
      return { priority:2, type:'ORDRE ANNULÉ', category:'neutral',
        text: event.reason === 'target-changed' ? `Attaque vers ${where} annulée : la province a changé de main avant l’arrivée des troupes, qui rentrent à ${provinceDef(map,
        event.fromId)?.name || 'leur base'}.` : `Attaque vers ${where} annulée : la province de départ ${provinceDef(map,event.fromId)?.name || ''} est tombée avant le départ des troupes.` };
    case 'production-held': return { priority:2, type:'production', category:'neutral', text:`${where} est assiégée : recrues (${(RULES.units[event.productionType]?.label || 'troupes').toLowerCase()}) livrées à la fin de la bataille (remboursés si la province tombe).` };
    case 'lighthouse': return { priority:3, type:'PHARE', category:'warning', text:`🗼 Flotte de ${nationName(map,event.target)} en route vers l’île mystérieuse, arrivée le ${Number.isFinite(event.arriveDay) ? formatDate(event.arriveDay) : 'bientôt'}.` };
    case 'production-suspended': return { priority:2, type:'production', category:'neutral', text:`${where} est attaquée : chantier (${({ bank:'banque', factory:'usine', fort:'forteresse', port:'port', farm:'ferme', balloon:'ballon d’observation' })[event.productionType] || 'bâtiment'}) suspendu jusqu’à la fin de la bataille.` };
    case 'production-lost': if (event.reason === 'max') return { priority:2, type:'production', category:'neutral', text:`Ballon d’observation non livré à ${where} : vous avez déjà le maximum de ballons. ${safeNum(event.refund)} or remboursés.` };
      return { priority:2, type:'production', category:'lost', text:`Production perdue à ${where} (province prise) : ${RULES.units[event.productionType]?.label || ({
      bank:'banque',factory:'usine',fort:'forteresse',port:'port',balloon:'ballon d’observation'})[event.productionType] || 'commande'} annulée, ${safeNum(event.refund)} or remboursés.` };
    case 'income': {
      const parts = [`${safeNum(event.provinces)} province${event.provinces > 1 ? 's' : ''} × ${RULES.baseIncome}`];
      if (event.banks) parts.push(`${safeNum(event.banks)} banque${event.banks > 1 ? 's' : ''} × ${RULES.bankIncome}`);
      if (event.factories) parts.push(`${safeNum(event.factories)} usine${event.factories > 1 ? 's' : ''} × ${RULES.factoryIncome}`);
      if (event.ports) parts.push(`${safeNum(event.ports)} port${event.ports > 1 ? 's' : ''} × ${RULES.portIncome}`);
      if (event.island) parts.push(`super banque de l’île +${safeNum(event.island)}`); // V16.2
      if (event.bonus) parts.push(`${event.nationBonus ? 'bonus' : 'atout'} +${safeNum(event.bonus)}`);
      return { priority:0, type:'REVENUS', category:'treasure', text:`💰 Revenus du tour : +${safeNum(event.amount)} or (${parts.join(' · ')}).` };
    }
    case 'retreat-lost': if (event.naval) return { priority:2, type:'MARINE', category:'lost', text:`Des navires n’ont plus de port où rentrer (${where} perdue) : ${units(event.amount)} perdue${plural(event.amount, 's')} en mer.` };
      return { priority:2, type:'COMBAT', category:'lost', text:`Les survivants d’une attaque n’ont pas pu se replier (province de départ perdue) : ${units(event.amount)} perdue${plural(event.amount, 's')}.` };
    case 'ceasefire-offer': if (event.custom) { const who = nationName(map, event.target), by = nationName(map, event.nationId);
        if (!event.accepted) return { priority:2, type:'DIPLOMATIE', category:'blue', text:`${who} refuse le cessez-le-feu proposé par ${by} ; aucun or n’a changé de mains.` };
        return { priority:2, type:'DIPLOMATIE', category:'blue', text: event.demand > 0 ? `Cessez-le-feu : ${who} accepte vos conditions et verse ${safeNum(event.demand) + safeNum(event.received)} or à ${by}.`.replace('vos conditions', event.nationId === playerNationId ? 'vos conditions' : 'les conditions')
          : event.received > 0 ? `Cessez-le-feu accepté par ${who}, qui verse ${safeNum(event.received)} or à ${by} comme promis.` // V23.1.1 : or de sa propre offre
          : event.amount > 0 ? `Cessez-le-feu accepté par ${who} contre ${safeNum(event.amount)} or, versés par ${by}.` : `Cessez-le-feu sans paiement accepté par ${who}.` }; }
      return {priority:2,type:'DIPLOMATIE',category:'blue',text:event.accepted?`Cessez-le-feu accepté par ${nationName(map,event.target)} contre ${safeNum(event.amount)} or, versés à ${nationName(map,
        event.target)}.`:`Cessez-le-feu refusé par ${nationName(map,event.target)} ; aucun paiement n’a été débité.`};
    case 'final-turns': return { priority:2, type:'FIN DE PARTIE', category:'endgame', text:`⏳ Plus que ${safeNum(event.remaining)} tours avant la fin de la partie (tour ${safeNum(event.length)||RULES.gameLength}). Classement : provinces, puis capitales, puis trésor.` };
    case 'war-chest': return { priority:2,type:'économie',category:'neutral',text:`Trésor de guerre reçu après la prise de ${where} : +${safeNum(event.amount)}.` };
    case 'diplomacy': return { priority:2,type:'diplomatie',category:'blue',text:event.relation==='war'?(event.reason==='combat'?`${nationName(map,event.nationId)} attaque ${nationName(map,
      event.target)} : les deux nations sont désormais en guerre.`:`${nationName(map,event.nationId)} et ${nationName(map,
      event.target)} sont désormais en guerre.`):`Relation modifiée entre ${nationName(map,event.nationId)} et ${nationName(map,event.target)}.` };
    case 'diplomatic-action': if (event.proposal && event.superseded) return null;
      if (event.proposal) return { priority:3, type:'DIPLOMATIE', category:'blue', text:`${nationName(map,
        event.nationId)} ${event.target===playerNationId?'vous ':''}propose ${event.action==='alliance'?'une alliance':'un cessez-le-feu'}${event.target===playerNationId?' : répondez Oui ou Non dans la fenêtre qui suit ce journal.':` à ${nationName(map,
        event.target)}.`}` };
      if (event.viaTalk) return { priority:3, type:'DIPLOMATIE', category:'blue',
        text:`${event.action==='alliance'?(event.accepted?'🤝 Alliance conclue':'Alliance refusée'):(event.accepted?'Cessez-le-feu conclu':'Cessez-le-feu refusé')} entre ${nationName(map,
        event.nationId)} et ${nationName(map,event.target)}${event.accepted&&event.amount>0?` : ${nationName(map,event.target)} verse ${safeNum(event.amount)} or`:''}.` };
      if (event.action==='alliance' && event.accepted!==undefined) return { priority: event.accepted ? 3 : 2, type:'DIPLOMATIE', category:'blue', ...(event.accepted ? { public: true } : {}), text: event.accepted ? `🤝 Alliance conclue entre ${nationName(map,
        event.nationId)} et ${nationName(map,event.target)}.` : `${nationName(map,event.target)} refuse l’alliance proposée par ${nationName(map,event.nationId)}.` };
      return { priority:2,type:'DIPLOMATIE',category:'blue',text:event.action==='tribute'?`Ancien transfert diplomatique V4 de ${safeNum(event.amount)} or effectué au profit de ${nationName(map,
        event.target)}.`:`${({war:'Déclaration de guerre',alliance:'Proposition d’alliance',ceasefire:'Proposition de cessez-le-feu'}
        )[event.action] || 'Action diplomatique'} résolue avec ${nationName(map,event.target)}.` };
    case 'difficulty-gold': return { priority:0, type:'NIVEAU', category:'neutral', text:`Niveau Difficile : les IA reçoivent +${safeNum(event.pct)} % d’or à chaque tour. Vous, non.` };
    case 'production-complete': return { priority:1,type:'production',category:'neutral',
      text:`${safeNum(event.amount)}${event.bonus ? ` (dont +${safeNum(event.bonus)} grâce ${event.nationBonus ? 'à vos bonus' : 'à l’atout Recrutement'})` : ''} ${RULES.units[event.productionType]?.label || (event.productionType==='bank'?'banque':event.productionType==='factory'?'usine':event.productionType==='fort'?'forteresse':event.productionType==='port'?'port':event.productionType==='balloon'?'ballon d’observation':'élément')} terminé(s) à ${where}.` }
      ;
    case 'project-started': return { priority:1,type:'production',category:'neutral',text:`Projet lancé : ${RULES.units[event.productionType]?.label || ({bank:'banque',factory:'usine',fort:'forteresse',port:'port',balloon:'ballon d’observation'})[event.productionType] || 'construction'} à ${where}.` };
    // V16.1 : ballon d'observation (engine/balloons.js). Événements privés : propriétaire, nation survolée, tireur.
    case 'balloon-report': return balloonReportEntry(event, map);
    case 'balloon-moved': return { priority:1, type:'BALLON', category:'blue', text: event.arrived
      ? `🎈 Notre ballon d’observation arrive au-dessus ${deName(nationName(map,event.over))}. Il y restera jusqu’à un nouvel ordre.`
      : `🎈 Notre ballon d’observation survole ${nationName(map,event.over)}, en route vers ${nationName(map,event.to)}.` };
    case 'balloon-spotted': return { priority:3, type:'BALLON', category:'blue', text:`🎈 Un ballon d’observation ${deName(nationName(map,event.owner))} est au-dessus de chez vous${event.passing ? ', de passage' : ''} : il voit les provinces de l’île ${deName(nationName(map,event.over))}. Touchez l’icône 🎈 sur la carte pour le détruire ou le laisser passer.` };
    case 'balloon-shot': if (playerNationId !== null && event.nationId === playerNationId) return { priority:4, type:'⚠ BALLON', category:'under-attack',
        text:`⚠ ${nationName(map,event.target)} a abattu notre ballon d’observation au-dessus de son territoire. Un nouveau ballon peut être construit (usine requise).` };
      if (playerNationId !== null && event.target === playerNationId) return { priority:2, type:'BALLON', category:'blue', text:`Ballon ${deName(nationName(map,event.nationId))} abattu.` };
      return { priority:2, type:'BALLON', category:'blue', text:`${nationName(map,event.target)} abat le ballon ${deName(nationName(map,event.nationId))}.` };
    case 'movement': if (event.passage) return { priority:2, type:'PASSAGE', category:'help', text: event.target === playerNationId && playerNationId !== null
        ? `🤝 ${nationName(map,event.nationId)} (allié) envoie ${units(event.amount)} stationner à ${provinceDef(map,event.toId)?.name || 'lieu inconnu'} : elle${plural(event.amount, 's')} défendr${plural(event.amount, 'ont', 'a')} la province avec vous.`
        : `🤝 Passage chez ${nationName(map,event.target)} (allié) : ${units(event.amount)} stationne${plural(event.amount, 'nt')} à ${provinceDef(map,event.toId)?.name || 'lieu inconnu'} et la défendr${plural(event.amount, 'ont', 'a')}.` };
      return { priority:1,type:'déplacement',category:'neutral',text:`Mouvement vers ${provinceDef(map,event.toId)?.name || 'lieu inconnu'} effectué.` };
    case 'convoy-rerouted': return { priority:3, type:'MARINE', category:'neutral', text: event.landed
      ? `Plus d’alliance avec ${nationName(map,event.target)} et aucun port ami : le convoi débarque à ${where}, son point de départ, et ${ownUnits(event.amount, 'ses', 'son ')} ${plural(event.amount, 'sont rapatriées', 'est rapatriée')}.`
      : event.toDeparture ? `Plus d’alliance avec ${nationName(map,event.target)} et aucun port ami : le convoi (${units(event.amount)}) revient à ${provinceDef(map,event.toId)?.name || 'son point de départ'}, son point de départ, pour y débarquer (${safeNum(event.turns)} tours).`
      : `Plus d’alliance avec ${nationName(map,event.target)} : le convoi ne peut plus y accoster et rentre au port ami le plus proche, ${provinceDef(map,event.toId)?.name || 'un port ami'} (${units(event.amount)}, ${safeNum(event.turns)} tours).` };
    case 'stationed-recalled': return { priority:3, type:'PASSAGE', category:'neutral', text: event.afterGrace
      ? (event.nationId === playerNationId ? `Fin du délai après la rupture avec ${nationName(map,event.target)} : ${ownUnits(event.amount, 'vos', 'votre ')} quitte${plural(event.amount, 'nt')} ${where} et rentre${plural(event.amount, 'nt')} à ${provinceDef(map,event.toId)?.name || 'leur base'}.`
        : `Fin du délai après la rupture : ${ownUnits(event.amount, 'les', 'l’')} ${deName(nationName(map,event.nationId))} quitte${plural(event.amount, 'nt')} ${where} et rentre${plural(event.amount, 'nt')} à ${provinceDef(map,event.toId)?.name || 'leur base'}.`)
      : `Plus d’alliance avec ${nationName(map,event.target)} : ${units(event.amount)} quitte${plural(event.amount, 'nt')} ${where} et rentre${plural(event.amount, 'nt')} à ${provinceDef(map,event.toId)?.name || 'leur base'}.` };
    // V17.19 : rupture sans guerre — renvoi différé (compte à rebours d'environ 10 secondes réelles).
    case 'station-grace': {
      const places = (event.provinceIds || []).map(id => provinceDef(map, id)?.name || 'lieu inconnu').join(', ');
      return { priority:4, type:'PASSAGE', category:'neutral', text: event.nationId === playerNationId
        ? `⏳ Alliance rompue avec ${nationName(map,event.target)} : ${ownUnits(event.amount, 'vos', 'votre ')} à ${places} rentrer${plural(event.amount, 'ont', 'a')} dans ${safeNum(event.seconds)} secondes (${safeNum(event.days)} jours). D’ici là, vous pouvez déclarer la guerre : elle${plural(event.amount, 's')} attaquerai${plural(event.amount, 'ent', 't')} sur place.`
        : event.target === playerNationId ? `⏳ Alliance rompue avec ${nationName(map,event.nationId)} : ${ownUnits(event.amount, 'ses', 'son ')} à ${places} quitter${plural(event.amount, 'ont', 'a')} vos terres dans ${safeNum(event.seconds)} secondes (${safeNum(event.days)} jours). D’ici là, vous pouvez déclarer la guerre : elle${plural(event.amount, 's')} se battrai${plural(event.amount, 'ent', 't')} sur place.`
        : `⏳ Alliance rompue : ${ownUnits(event.amount, 'les', 'l’')} ${deName(nationName(map,event.nationId))} à ${places} rentrer${plural(event.amount, 'ont', 'a')} dans ${safeNum(event.days)} jours.` };
    }
    case 'stationed-lost': if (event.eliminated) return { priority:3, type:'PASSAGE', category:'lost', text:`${nationName(map,event.nationId)} est éliminée : ${ownUnits(event.amount, 'ses', 'son ')} stationnée${plural(event.amount, 's')} à ${where} se disperse${plural(event.amount, 'nt')}.` };
      if (event.noHome) return { priority:3, type:'PASSAGE', category:'lost', text:`Guerre entre ${nationName(map,event.nationId)} et ${nationName(map,event.target)} : sans aucune province où se replier, ${ownUnits(event.amount, 'les', 'l’')} ${deName(nationName(map,event.nationId))} stationnée${plural(event.amount, 's')} à ${where} se disperse${plural(event.amount, 'nt')}.` };
      return { priority:3, type:'PASSAGE', category:'lost', text:`Plus d’alliance avec ${nationName(map,event.target)} et plus aucune province où rentrer : ${units(event.amount)} perdue${plural(event.amount, 's')} à ${where}.` };
    // V19 : les Barbares (préavis, invasion, assauts, prises, fin de campagne, garnisons) — publics.
    case 'barbarian-notice': case 'barbarian-invasion': case 'barbarian-siege': case 'barbarian-assault': case 'barbarian-capture': case 'barbarian-capital': case 'barbarian-retreat': case 'barbarian-growth': case 'barbarian-remaining': case 'barbarian-field-battle': case 'barbarian-war': case 'barbarian-postponed': {
      const t = barbarianEventText(event, playerNationId, id => nationName(map, id), id => provinceDef(map, id)?.name || '?');
      if (!t) return null;
      return { priority: event.type === 'barbarian-growth' ? 1 : t.mine ? 4 : 3, type: t.title, category: t.mine ? (t.tone === 'good' ? 'combat' : 'under-attack') : 'foreign-conflict', public: true, text: t.text };
    }
    // V19.6 : victoire solo retenue — il reste des provinces à conquérir (public).
    case 'victory-remaining': { const t = victoryRemainingText(event, playerNationId, id => nationName(map, id), id => provinceDef(map, id)?.name || '?');
      return { priority: t.mine ? 4 : 3, type: t.title, category: t.mine ? 'conquest' : 'foreign-conflict', public: true, text: t.text }; }
    // V16.2 : le co-propriétaire de l'île mystérieuse perd sa part (alliance rompue, île perdue, nation éliminée).
    case 'mystery-coowner-lost': {
      const me = event.nationId === playerNationId && playerNationId !== null;
      const why = event.reason === 'alliance' ? `l’alliance avec ${event.target === playerNationId ? 'vous' : nationName(map, event.target)} est rompue` : event.reason === 'eliminated' ? 'la nation est éliminée' : 'l’île a changé de main';
      return { priority:3, type:'ÎLE MYSTÉRIEUSE', category:'neutral', public:true, text: me ? `🏝 Vous perdez votre part de l’île mystérieuse : ${why}. Plus de super banque partagée ; vos troupes stationnées sur l’île rentrent.`
        : `🏝 ${nationName(map, event.nationId)} perd sa part de l’île mystérieuse : ${why}. Plus de super banque partagée ; ses troupes stationnées rentrent.` };
    }
    // V17.13 : itinéraires (un seul ordre jusqu'à l'autre bout de la carte) et attaques communes avec un allié.
    case 'route-stopover': if (event.nationId !== playerNationId) return null;
      return { priority:1, type:'ITINÉRAIRE', category:'neutral', text:`Escale à ${where} : vos troupes repartent aussitôt vers ${provinceDef(map,event.toId)?.name || '?'}${event.finalId && event.finalId !== event.toId ? ` (destination : ${provinceDef(map,event.finalId)?.name || '?'})` : ''}.` };
    // V17.18 : redirection d'une armée en mouvement (joueur seulement : celles des IA se voient sur la carte).
    case 'army-redirected': if (event.nationId !== playerNationId || playerNationId === null) return null;
      return { priority:2, type:'ITINÉRAIRE', category:'neutral', text:`🧭 Changement de cap : ${event.armyKind === 'convoy' ? 'votre convoi' : 'votre armée'} (${units(event.amount)}) ne va plus à ${provinceDef(map,event.fromId)?.name || '?'} : nouvelle destination ${where}${event.via && event.via !== event.toId ? ` (par ${provinceDef(map,event.via)?.name || '?'})` : ''}, arrivée dans ${safeNum(event.days)} jours environ.` };
    case 'group-planned': if (event.nationId !== playerNationId || playerNationId === null) return null;
      return { priority:2, type:'RASSEMBLEMENT', category:'neutral', text: event.mode === 'rally'
        ? (safeNum(event.armies) === 1 ? `⚑ Votre armée est en route vers ${where} : sur place le ${formatDate(safeNum(event.arriveDay))}.` : `⚑ ${safeNum(event.armies)} armées en route vers ${where} : toutes sur place le ${formatDate(safeNum(event.arriveDay))}.`)
        : (safeNum(event.armies) === 1 ? `⚔ Votre armée est envoyée vers ${where}.` : `⚔ ${safeNum(event.armies)} armées envoyées vers ${where}, chacune de son côté (elles n’arriveront pas ensemble).`) }; // V18.4 : une seule armée = singulier
    case 'group-gathered': if (event.nationId !== playerNationId || playerNationId === null) return null;
      return { priority:3, type:'RASSEMBLEMENT', category:'neutral', text: event.armies === 1 // V18.4 : groupe d'une seule armée
        ? (event.friendly ? `⚑ Votre armée est arrivée à ${where} : lancez l’attaque depuis là (« Déplacer / Attaquer »).` : `⚑ Votre armée arrive à ${where}.`)
        : event.friendly
        ? `⚑ Vos armées sont réunies à ${where} : lancez l’attaque depuis là (« Déplacer / Attaquer »).`
        : `⚑ Vos armées arrivent ensemble à ${where}.` };
    case 'redirect-failed': if (event.nationId !== playerNationId || playerNationId === null) return null;
      return { priority:2, type:'ITINÉRAIRE', category:'neutral', text:`Redirection impossible vers ${where} : ${String(event.reason || 'trajet impossible')}.` };
    case 'route-stopped': if (event.nationId !== playerNationId) return null;
      return { priority:3, type:'ITINÉRAIRE', category:'neutral', text:`Itinéraire interrompu à ${where} : ${event.reason === 'blocked' ? `${provinceDef(map,event.toId)?.name || 'l’étape suivante'} n’est plus à vous ni à un allié` : String(event.reason || 'départ impossible')}. Vos troupes restent à ${where}.` };
    case 'rally-set': {
      if (![event.nationId, event.target].includes(playerNationId) || playerNationId === null) return null;
      const goal = event.help === 'island' ? 'prendre l’île mystérieuse' : `attaquer ${nationName(map, event.against)}`;
      return event.target === playerNationId
        ? { priority:4, type:'RASSEMBLEMENT', category:'help', text:`⚑ Point de rassemblement avec ${nationName(map,event.nationId)} pour ${goal} : ${where}. Votre allié y masse ses troupes ; vous pouvez y envoyer les vôtres. Quand vous lancez l’attaque (d’ici ou d’ailleurs), il part le même jour que vous.` }
        : { priority:3, type:'RASSEMBLEMENT', category:'help', text:`⚑ Point de rassemblement avec ${nationName(map,event.target)} pour ${goal} : ${where}.` };
    }
    case 'joint-launch': {
      if (![event.nationId, event.target].includes(playerNationId) || playerNationId === null) return null;
      return { priority:4, type:'ATTAQUE COMMUNE', category:'help', text: event.target === playerNationId
        ? `🤝 ${nationName(map,event.nationId)} part avec vous vers ${where} : ${units(event.amount)} depuis ${provinceDef(map,event.fromId)?.name || '?'}, le même jour que vos troupes.`
        : `🤝 Vous partez avec ${nationName(map,event.target)} vers ${where} (${units(event.amount)}).` };
    }
    // V17.16.1 : aide alliée bloquée N jours chez l'allié (realtime/help-missions.js).
    case 'aid-lock': {
      if (playerNationId === null || ![event.nationId, event.target].includes(playerNationId)) return null;
      const until = Number.isFinite(event.until) ? ` (jusqu’au ${formatDate(event.until)})` : '';
      return event.target === playerNationId
        ? { priority:4, type:'AIDE', category:'help', text:`🤝 L’aide ${deName(nationName(map,event.nationId))} est arrivée à ${where} : ${units(event.amount)}, qui rester${plural(event.amount, 'ont', 'a')} ${safeNum(event.days)} jours${until} pour vous défendre.` }
        : { priority:3, type:'AIDE', category:'help', text:`🔒 ${ownUnits(event.amount, 'Vos', 'Votre ')} ${plural(event.amount, 'sont arrivées', 'est arrivée')} à ${where}, chez ${nationName(map,event.target)} : elle${plural(event.amount, 's')} y reste${plural(event.amount, 'nt')} bloquée${plural(event.amount, 's')} ${safeNum(event.days)} jours${until}.` };
    }
    case 'aid-extend': if (event.target !== playerNationId || playerNationId === null) return null;
      return { priority:3, type:'AIDE', category:'help', text:`🤝 ${nationName(map,event.nationId)} prolonge son aide de ${safeNum(event.days)} jours : la guerre contre ${nationName(map,event.against)} continue${Number.isFinite(event.until) ? ` (jusqu’au ${formatDate(event.until)})` : ''}.` };
    case 'aid-leave': {
      if (playerNationId === null || ![event.nationId, event.target].includes(playerNationId)) return null;
      const home = provinceDef(map,event.toId)?.name || 'chez elle';
      if (event.nationId === playerNationId) return { priority:3, type:'AIDE', category:'neutral', text:`⚠ Retour anticipé : ${provinceDef(map,event.dangerId)?.name || 'votre capitale'} est en grand danger, ${ownUnits(event.amount, 'vos', 'votre ')} quitte${plural(event.amount, 'nt')} ${where} avant la fin de l’aide promise.` };
      return event.reason === 'danger'
        ? { priority:4, type:'AIDE', category:'under-attack', text:`⚠ ${nationName(map,event.nationId)} rappelle son aide avant la fin : ${provinceDef(map,event.dangerId)?.name || 'sa capitale'} est en grand danger. ${units(event.amount)} quitte${plural(event.amount, 'nt')} ${where} vers ${home}.` }
        : { priority:3, type:'AIDE', category:'neutral', text:`🤝 Fin de l’aide ${deName(nationName(map,event.nationId))} : mission accomplie, ${ownUnits(event.amount, 'ses', 'son ')} quitte${plural(event.amount, 'nt')} ${where} et rentre${plural(event.amount, 'nt')} à ${home}.` };
    }
    case 'stationed-betrayal': {
      const guest = nationName(map,event.nationId), host = nationName(map,event.defender), me = playerNationId;
      const head = event.betrayer === event.nationId ? 'Trahison ! ' : event.betrayer === event.defender ? `Trahison ${deName(host)} ! ` : 'Guerre ! ';
      if (me !== null && event.nationId === me) return { priority:4, type:'TRAHISON', category:'under-attack', text:`⚔ ${head}${ownUnits(event.amount, 'Vos', 'Votre ')} stationnée${plural(event.amount, 's')} à ${where} attaque${plural(event.amount, 'nt')} la garnison ${deName(host)} (bataille en 3 assauts, sans malus de débarquement).` };
      if (me !== null && event.defender === me) return { priority:4, type:'TRAHISON', category:'under-attack', text:`⚠ ${head}${ownUnits(event.amount, 'Les', 'L’')} ${deName(guest)} stationnée${plural(event.amount, 's')} à ${where} attaque${plural(event.amount, 'nt')} votre garnison (bataille en 3 assauts).` };
      return { priority:3, type:'TRAHISON', category:'neutral', text:`⚔ ${head}Les troupes ${deName(guest)} stationnées à ${where} attaquent ${host}.` };
    }
    case 'aid-unlock': if (event.nationId !== playerNationId || playerNationId === null) return null;
      return { priority:3, type:'AIDE', category:'help', text:`🔓 Vos troupes chez ${nationName(map,event.target)} ne sont plus bloquées : elles restent l’aider, ou vous les rapatriez quand vous voulez (fiche de la province → Déplacer mes troupes).` };
    default: return null;
  }
}
const BUILD_NAMES = { bank:'banque', factory:'usine', fort:'forteresse', port:'port', balloon:'ballon d’observation' };
const RECRUIT_NAMES = { infantry:'fantassins', cavalry:'cavaliers', armor:'blindés', artillery:'artilleurs', warship:'navires de guerre' };
/** V16.1 : rapport privé d'un ballon — chantiers en cours, recrutements, troupes en mouvement sur l'île survolée. */
function balloonReportEntry(event, map) {
  const name = id => provinceDef(map, id)?.name || '?';
  const sites = (event.sites || []).map(x => `${BUILD_NAMES[x.type] || 'construction'} à ${name(x.provinceId)}`).join(', ');
  const recruits = (event.recruits || []).map(x => `${safeNum(x.amount)} ${RECRUIT_NAMES[x.type] || unitWord(x.amount)} à ${name(x.provinceId)}`).join(', ');
  const moves = (event.moves || []).map(x => `${units(x.amount)} ${name(x.fromId)} → ${name(x.toId)}${x.sea ? ' par mer' : ''}`).join(', ');
  return { priority:2, type:'BALLON', category:'blue',
    text:`🎈 Ballon au-dessus ${deName(nationName(map,event.over))} : chantiers en cours (${sites || 'aucun'}), recrutements (${recruits || 'aucun'}), troupes en mouvement (${moves || 'aucune'}).` };
}
function aggregateEntries(entries) {
  const merged = new Map();
  for (const e of entries) {
    if (e.type === 'production') {
      const key = `${e.category}|${e.text.replace(/^\d+ /,'')}`;
      if (merged.has(key)) { const old=merged.get(key),n=Number(old.text.match(/^\d+/)?.[0]||0)+Number(e.text.match(/^\d+/)?.[0]||0); old.text=old.text.replace(/^\d+/,String(n)); continue; }
      merged.set(key,e);
    } else merged.set(`${e.type}|${e.text}`,e);
  }
  return [...merged.values()];
}
export function buildTurnJournal(state, map, fromIndex = state.lastJournalEventIndex || 0) {
  const priority = new Set(['difficulty-gold','bombardment','assault','battle-reinforced','battle-retreat','bombard-ordered','bombard-stopped','hostility-warning','hostility-war','auto-war','convoy-rerouted','stationed-recalled','station-grace','stationed-lost','final-turns','income','battle','conquest',
    'field-battle','diplomacy','diplomatic-action','ceasefire-offer','war-chest','capital-plunder','elimination','attack-cancelled','production-held','production-suspended','lighthouse','production-lost','retreat-lost','interception','convoy-arrived',
    'coalition-formed','coalition-joined','coalition-left','coalition-dissolved','convoy-departed','convoy-returning','game-over','talk','betrayal','reveal','tension','alliance-broken','ally-abandoned','help-answer','help-broken','help-ended','movement','balloon-report','balloon-moved','balloon-spotted','balloon-shot','mystery-coowner-lost','route-stopped','army-redirected','redirect-failed','group-planned','group-gathered','rally-set','joint-launch','aid-lock','aid-extend','aid-leave','aid-unlock','stationed-betrayal','sea-contact','sea-contact-pass','sea-crossing','sea-ambush',
    'barbarian-notice','barbarian-invasion','barbarian-siege','barbarian-assault','barbarian-capture','barbarian-capital','barbarian-retreat','barbarian-growth','barbarian-remaining','barbarian-field-battle','barbarian-war','barbarian-postponed','victory-remaining']);
  const entries = aggregateEntries(state.events.slice(fromIndex).filter(e => priority.has(e.type) && (e.type !== 'movement' || e.passage) && eventKnownToPlayer(state,map,e)).map(e => journalEntry(e,map,state.playerNationId)).filter(Boolean)).sort((a,b)=>b.priority-a.priority);
  state.lastJournalEventIndex = state.events.length; state.turnJournal = entries; state.journal = entries;
  return entries;
}
export function buildPermanentJournal(state, map, fromIndex = 0) {
  const entries = aggregateEntries(state.events.slice(fromIndex).filter(e => eventKnownToPlayer(state,map,e)).map(e=>journalEntry(e,map,state.playerNationId)).filter(Boolean));
  state.chronicle.push(...entries); return entries;
}

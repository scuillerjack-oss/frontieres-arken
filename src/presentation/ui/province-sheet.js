// Interface — fiche d'une province et ses ordres : déplacer, recruter, construire, bombarder.

import { isGuardianHeld } from '../../domain/guardians.js';
import { recruitPreview } from '../../domain/boosts.js';
import { LAND_UNIT_TYPES, RECRUIT_ORDER, RULES } from '../../domain/constants.js';
import {
  availableForces, bombardStatus, buildingIncome, embarkStatus, guestsAt, hasPassage, isPortPoint,
  legalDestinations, queueBombard, queueConstruction, queueMoveOrder, queueRecruitment, seaMoveRefusal,
  seaRoutesFrom, shipRepairInfo, spendableTreasury, stationedAt, planItinerary, queueRouteOrder, exactTravelDays, jointAllies, allyContribution, attackForecast, ralliesOf,
  homeDanger, lockDaysLeft, lockedAt, executePendingOrders, recruitmentBatchRefusal, constructionCheck, placeRewardBuilding, rewardBuildingsLeft, unitWord
} from '../../domain/game-engine.js';
import { map } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)
import { graceDaysLeft, graceSecondsLeft } from '../../domain/passage.js';
import { BOMBARD_RULE_TEXT, bombardPreviewText, canBombardFrom, pendingBombardChip } from '../bombard-view.js';
import { TUTORIAL_GUIDE, forceSelection, guideEntry } from '../guide-input.js';
import { buildingUnavailableReason, cancelPendingOrder, unitPrerequisiteText } from '../map-orders-view.js';
import { compactForces, relationWithPlayer } from '../overview-view.js';
import { PASSAGE_TEXT, fortAttackWarning, fortBuildText, fortInfo, passageChip } from '../passage-fort-view.js';
import { recruitBonusLabels, recruitDetailHtml, recruitLotStatsHtml, shipRepairChip } from '../recruit-repair-view.js';
import { truceWarnings } from '../truce-warning.js';
import { isTutorial, moveEvents } from '../tutorial.js';
import { departuresText, provinceTroopBreakdown, provinceTroopView } from '../vision-view.js';
import { frNumber, troopSheetView } from '../troop-sheet-view.js';
import { projectsChipsHtml, provinceProjects } from '../projects-view.js';
import { MYSTERY_ISLAND_ID, islandSheetView } from '../mystery-island-view.js';
import { barbarianSheetView, isBarbarianProvince, isWildLand, wildYieldText } from '../barbarians-view.js';
import { $, buildingNames, icons, nation, province, toast, unitKeys } from './base.js';
import { farmCardText, provinceFoodLine } from '../food-view.js';
import { balloonBuildCard, balloonSheetChips, bindBalloonBuild, bindBalloonChips } from './balloon-ui.js';
import { openDiplomacy } from './diplomacy-screen.js';
import { actionAd } from './ad-ui.js'; // V21 : pub imposée déclenchée seulement par Recruter / Construire
import { trackMissions } from './boosts-ui.js'; // V21 : un bâtiment gratuit compte pour « Lancer N constructions »
import { moveDestinations, render } from './map-view.js';
import { groupHooks, groupSel, moveSource, redirectPick, redirecting, save, selected, setGroupSel, setMoveSource, setRedirecting, setSelected, state } from './session.js';
import { nationChips, openTalkCompose, safeEngine } from './talk-screen.js';
import { placeTutorial, tip, tuto, tutorial } from './tutorials.js';
import { arrivalText, dateText, durationText, landMarchText, monthlyIncomeText, productionDays, realtimeText, seaDays } from '../realtime-view.js';

// V17.3 : en temps réel, les ordres partent tout de suite et les durées se lisent en jours, les revenus par mois.
const rtOn=()=>state?.mode==='realtime';
const dur=(turns,days)=>rtOn()?durationText(days):`${turns} tour(s)`;
const perTurn=n=>rtOn()?monthlyIncomeText(n):`+${n} or/tour`;
/** V17.3 : emplacements prévus dans la fiche pour les versions suivantes (V17.4 : ligne 🌾 nourriture). Chaque entrée
 * reçoit l'identifiant de la province et renvoie du HTML (vide par défaut). */
export const sheetSlots={food:id=>{const line=provinceFoodLine(state,id);return line?`<span class="info-chip food-chip">${line}</span>`:'';}}; // V17.4 : ligne 🌾 (vide sur l'île et au tour par tour)

// V17.18.1 (bêta de Jack : « une demande d'action ne marche pas ») : la fiche est redessinée chaque jour en temps réel ; ses
// boutons n'étaient plus les mêmes entre le doigt posé et le doigt levé (clic perdu). Le contenu n'est remplacé que s'il a
// changé : les boutons restent les mêmes éléments, et leurs actions sont simplement rebranchées.
export function setSheetHtml(node,html){if(!node)return false;if(node.dataset.html===html&&node.childNodes.length)return false;node.innerHTML=html;node.dataset.html=html;return true;}
export function selectProvince(id){
  if(redirecting&&redirectPick){redirectPick(id);return;} // V17.18 : choix de la nouvelle destination d'une armée en route
  if(groupSel&&groupHooks){groupHooks.pickProvince(id);return;} // V17.18 : sélection multiple (ajouter / retirer, destination)
  if(moveSource){if(moveDestinations(moveSource).has(id))openForceSelection(moveSource,id);else if(id!==moveSource)toast(province(id).landmassId!==province(moveSource).landmassId&&seaMoveRefusal(map,state,moveSource,id)||'Pas de trajet jusque-là : une armée ne traverse que vos provinces et celles de vos alliés');return;}
  sheetMode='province';setSelected(id);render();showProvinceSheet();tuto(`select:${id}`);if(id===MYSTERY_ISLAND_ID)tip('ile'); // V18.3
  if(isGuardianHeld(state,id))tip('gardiens'); /* V22 : île des Gardiens */
  else if(isBarbarianProvince(state,id))tip('barbares'); // V19 : 1re province barbare touchée
  else if(state.provinces[id]?.ownerId===state.playerNationId&&state.provinces[id]?.buildings?.port)tip('mer'); // V20 : 1er port touché → chapitre 6
  tutorial('province-sheet','Inspecter une province','Propriétaire, bâtiments, troupes connues et actions possibles : tout est sur cette fiche.');
}
export function showProvinceSheet(){
  if(!selected)return;if(sheetMode==='troops')return showTroopSheet(); // V19.4 : fiche « Troupes » ouverte par la pastille
  const definition=province(selected),p=state.provinces[selected],mine=p.ownerId===state.playerNationId,relation=relationWithPlayer(state,p.ownerId),forces=compactForces(state,map,selected);
  const island=selected===MYSTERY_ISLAND_ID?islandSheetView(state,map,state.playerNationId,id=>nation(id).short,id=>province(id).name):null; // V16.2
  // V19 : province tenue par les Barbares — garnison, terres fertiles, « Attaquer » et « ＋ Grouper » depuis vos provinces voisines.
  const barb=!island&&isBarbarianProvince(state,selected)?barbarianSheetView(state,map,selected,id=>availableForces(state,id,state.playerNationId)):null;
  if(barb)return showBarbarianSheet(definition,barb);
  $('#sheetKicker').textContent=island?island.kicker:`${nation(p.ownerId).name} · ${relation==='war'?'guerre':relation==='alliance'?'alliée':relation==='own'?'votre royaume':'neutre'}`;
  $('#sheetTitle').textContent=definition.name;
  const structures=Object.entries(p.buildings).filter(([,n])=>n).map(([key,n])=>`${icons[key]} ${buildingNames[key]}${key==='fort'||key==='farm'?` ${n}`:''}`).join(' · ')||'Aucune construction';
  // V13 : une seule ligne en chiffres pour le régiment (« Régiment : 344 PV · 52 dégâts par assaut ») ; troupes hors de vue
  // ou retranchées dans une forteresse ennemie : « Régiment : effectif inconnu » (vision : docs/V13-vision.md).
  const troops=provinceTroopView(state,map,selected);
  const forcesHtml=troops.known?`<span class="info-chip regiment${troops.wounded?' wounded':''}"><b>${troops.text}</b>${troops.composition?`<small>${troops.composition}${troops.wounded?' · blessés : en convalescence':''}</small>`:''}${troops.guestNote?`<small \
class="guest-note">🛡 ${troops.guestNote}</small>`:''}</span>`
    :`<span class="info-chip regiment unknown"><b>${troops.text}</b><small>${troops.note}</small></span>`;
  // V19.1.1 (bêta de Jack : « 280 troupes annoncées alors que je n'en ai plus ») : troupes engagées dans un départ à venir
  // (groupe ⚑) dites clairement, avec ce qui reste libre ; sinon la fiche et la pastille semblaient contredire « Déplacer ».
  const leavingText=safeEngine(()=>departuresText(provinceTroopBreakdown(state,selected,state.playerNationId),{province:id=>province(id).name},d=>rtOn()?dateText(d):`tour ${d}`),'');
  const leavingChip=leavingText?`<span class="info-chip leaving-chip">${leavingText}</span>`:'';
  // V13 : point de port (construit ou non) → destinations par mer ; sinon, rien (le refus s'explique au déplacement).
  const naval=mine&&isPortPoint(map,selected)?`<span class="info-chip note">⚓ Point de port : embarquement vers ${legalDestinations(map,state,
    selected).filter(x=>x.type==='sea').map(x=>province(x.id).name).join(', ')}${p.buildings.port||island?'':' (port à construire pour les navires de guerre)'}</span>`:'';
  const yieldGold=(isWildLand(state,selected)?Math.floor(RULES.baseIncome*RULES.realtime.barbarians.goldFactor):RULES.baseIncome)+Object.entries(p.buildings).reduce((n,[k,v])=>n+(v>0?buildingIncome(k):0),0),yieldChip=mine?`<span class="info-chip income">💰 Rapporte ${perTurn(yieldGold)}</span>`:'',foodChip=safeEngine(()=>sheetSlots.food(selected),'')||'';
  const allyChip=relation==='alliance'?`<span class="info-chip ally-chip">🤝 Votre allié : vous ne pouvez pas l’attaquer</span><span class="info-chip passage-chip">${passageChip(state,state.playerNationId,p.ownerId)}</span>`:'';
  // V13.4 : bonus réel de la forteresse (lu dans le moteur), troupes alliées stationnées ici, mes troupes chez l'allié.
  const fort=fortInfo(state,selected),fortChip=fort.level?`<span class="info-chip fort-chip">${fort.text}${troops.entrenched?' · troupes cachées':''}</span>`:'';
  const mineHere=!mine&&stationedAt(state,selected,state.playerNationId),unitsText=e=>[['infantry','fantassins'],['cavalry','cavaliers'],['armor','blindés'],['artillery',
    'artilleurs']].filter(([k])=>e.units?.[k]).map(([k,l])=>`${e.units[k]} ${l}`).concat(e.warships?[`${e.warships} navire${e.warships>1?'s':''}`]:[]).join(' · ');
  // V17.16.1 : aide bloquée chez l'allié (RULES.realtime.helpMission.days jours) — reçue (« 🤝 Aide de X ») ou envoyée (« 🔒 »).
  const landCount=e=>LAND_UNIT_TYPES.reduce((n,k)=>n+(e.units?.[k]||0),0),dayWord=n=>`${n} jour${n>1?'s':''}`;
  const guestChips=guestsAt(state,selected).filter(e=>e.nationId!==state.playerNationId&&(mine||relation==='alliance')).map(e=>{const left=safeEngine(()=>lockDaysLeft(state,e.nationId,p.ownerId),0),held=left?safeEngine(()=>lockedAt(state,e.nationId,p.ownerId).locked,0):0;
    // V17.19 : ex-allié dont les troupes partent à la fin du compte à rebours (rupture sans guerre).
    if(mine&&safeEngine(()=>graceDaysLeft(state,e.nationId,p.ownerId),0)){const sec=safeEngine(()=>graceSecondsLeft(state,e.nationId,p.ownerId),0);return `<span class="info-chip passage-chip grace-chip">⏳ Alliance rompue : les troupes de ${nation(e.nationId).short} quittent vos terres ${sec?`dans ${sec} s`:'dans un instant'}<small style="display:block">${unitsText(e)} · Diplomatie → déclarer la guerre : elles se battraient sur place</small></span>`;}
    return mine&&left&&held?`<span class="info-chip passage-chip aid-chip">🤝 Aide de ${nation(e.nationId).short} : ${Math.min(held,landCount(e))} troupes, encore ${dayWord(left)}<small style="display:block">${unitsText(e)} · elles défendent la province avec vous</small></span>`
      :`<span class="info-chip passage-chip">🤝 Renforts ${nation(e.nationId).short} stationnés ici (défendent la province) : ${unitsText(e)}</span>`;}).join('');
  // V17.16.1 (relecture) : seules les troupes arrivées EN AIDE sont bloquées ; une armée de passage ou un surplus restent libres.
  const lock=mineHere?safeEngine(()=>lockDaysLeft(state,state.playerNationId,p.ownerId)?lockedAt(state,state.playerNationId,p.ownerId):null,null):null;
  const lockLeft=lock?.locked?safeEngine(()=>lockDaysLeft(state,state.playerNationId,p.ownerId),0):0,early=lockLeft?safeEngine(()=>homeDanger(state,state.playerNationId),null):null;
  const graceSec=mineHere&&safeEngine(()=>graceDaysLeft(state,state.playerNationId,p.ownerId),0)?safeEngine(()=>graceSecondsLeft(state,state.playerNationId,p.ownerId),0):null;
  const mineChip=mineHere?(graceSec!==null?`<span class="info-chip passage-chip grace-chip">⏳ Alliance rompue avec ${nation(p.ownerId).short} : vos troupes rentrent ${graceSec?`dans ${graceSec} s`:'dans un instant'}<small style="display:block">${unitsText(mineHere)} · Diplomatie → déclarer la guerre : elles attaqueraient sur place</small></span>`:lockLeft?`<span class="info-chip passage-chip aid-chip">🔒 Aide envoyée à ${nation(p.ownerId).short} : ${Math.min(lock.locked,landCount(mineHere))} troupes, bloquées encore ${dayWord(lockLeft)}<small style="display:block">${unitsText(mineHere)}${lock.free?` · ${lock.free} libres de partir`:''} · ${early?`retour anticipé autorisé : ${province(early.provinceId).name} est en grand danger`:'rappel impossible avant la fin de l’aide promise (sauf grand danger chez vous)'}</small></span>`
    :`<span class="info-chip passage-chip">⚔ Vos troupes stationnées ici : ${unitsText(mineHere)}</span>`):'';
  // V14.2 (Jack) : navires en convalescence expliqués, avec PV actuels et tours restants (mes navires, ici ou chez l'allié).
  const shipChip=(mine||mineHere)?shipRepairChip(safeEngine(()=>shipRepairInfo(state,selected,state.playerNationId),null)):'';
  const bombardChips=mine?pendingBombardChip(state,selected,id=>province(id).name).map(c=>`<span class="info-chip bombard-chip">${c.text} <button class="chip-cancel" data-cancel-bombard="${c.id}">Annuler</button></span>`).join(''):''; // V14.4
  const balloonChips=mine?balloonSheetChips(selected):''; // V16.1
  // V17.13 : point de rassemblement d'une attaque commune (fiche de la province choisie).
  const rallyChips=safeEngine(()=>ralliesOf(state,state.playerNationId),[]).filter(r=>r.provinceId===selected).map(r=>{const other=r.pact.ally===state.playerNationId?r.pact.requester:r.pact.ally,goal=r.pact.kind==='island'?'prendre l’île mystérieuse':`attaquer ${nation(r.pact.against).short}`;
    return `<span class="info-chip rally-chip">⚑ Point de rassemblement avec ${nation(other).short} pour ${goal} · troupes de ${nation(r.pact.ally).short} ici : ${r.allyUnits}${r.pact.requester===state.playerNationId?' · lancez l’attaque (d’ici ou d’ailleurs) : votre allié part le même jour':''}</span>`;}).join('');
  // V16.2 : fiche « Île mystérieuse » — garnison (toujours visible), super banque, routes, co-propriétaire ; seulement « Déplacer ».
  const islandChips=island?island.chips.map(t=>`<span class="info-chip island-chip">${rtOn()?realtimeText(t):t}</span>`).join(''):''; // V17.3 : jours / mois en temps réel
  setSheetHtml($('#sheetInfo'),island?`${islandChips}${rallyChips}${forcesHtml}${leavingChip}${shipChip}${mineChip}${naval}${island.canDiplo&&!mine?nationChips(p.ownerId):''}`
    :`${allyChip}<span class="info-chip">${structures}</span>${mine?safeEngine(()=>projectsChipsHtml(provinceProjects(state,selected)),''):''}${fortChip}${bombardChips}${balloonChips}${rallyChips}${yieldChip}${mine?foodChip:''}${isWildLand(state,selected)?`<span class="info-chip food-chip">${wildYieldText(state,selected)}</span>`:''}${forcesHtml}${leavingChip}${shipChip}${mineChip}${guestChips}${naval}${mine?'':nationChips(p.ownerId)}`);
  // V13.3 (Jack) : un seul bouton pour parler à un dirigeant — « Échanger publiquement » est dans la Diplomatie.
  const actions=island?[...(island.canMove?[['move',mine?'Déplacer / Débarquer':'Déplacer mes troupes']]:[]),...(island.canDiplo?[['diplo','Diplomatie']]:[])]:mine?[['move','Déplacer / Attaquer'],['recruit','Recruter'],['build','Construire'],...(canBombardFrom(state,map,selected)?[['bombard','💥 Bombarder']]:[])]:mineHere?[lockLeft&&!early&&!lock.free?['move',`🔒 Bloquées encore ${dayWord(lockLeft)}`,true]:['move','Déplacer mes troupes'],['diplo','Diplomatie']]:[['diplo','Diplomatie']];
  // V17.18 (Jack, 01/12/2026, 8 h 06) : point de rassemblement ⚑ sans allié — « attaque groupée » (ou rassemblement chez soi).
  // V17.18 (Jack, 8 h 30) : sélection multiple — « ＋ Grouper » sur une province à soi qui a des troupes (ou des troupes stationnées).
  if(rtOn()&&(mine||mineHere)&&LAND_UNIT_TYPES.some(k=>availableForces(state,selected,state.playerNationId)[k]>0))actions.push(['group','＋ Grouper']);
  setSheetHtml($('#sheetActions'),actions.map(([id,label,off])=>`<button data-sheet-action="${id}" class="${id==='diplo'||id==='talk'?'secondary':''}"${off?' disabled style="opacity:.55" title="Aide promise : rappel impossible avant la fin (sauf grand danger chez vous)"':''}>${label}</button>`).join(''));$('#provinceSheet').dataset.province=selected;$('#provinceSheet').dataset.view='province';$('#provinceSheet').hidden=false;placeTutorial();
  document.querySelectorAll('[data-sheet-action]').forEach(button=>button.onclick=()=>({move:startMove,group:()=>groupHooks?.start({type:'province',fromId:selected}),recruit:()=>afterAd('recruit',openRecruit),build:()=>afterAd('build',openBuild),bombard:openBombard,diplo:()=>openDiplomacy(p.ownerId),talk:()=>openTalkCompose(p.ownerId)})[button.dataset.sheetAction]());
  bindBalloonChips(showProvinceSheet);
  document.querySelectorAll('[data-cancel-bombard]').forEach(b=>b.onclick=()=>{const r=cancelPendingOrder(state,b.dataset.cancelBombard);if(!r.ok)return toast(r.error);render();showProvinceSheet();toast('Bombardement annulé ; les navires sont de nouveau disponibles.');});
  if(!mine&&troops.known)tutorial('intelligence','Renseignement',TUTORIAL_GUIDE.find(x=>x.id==='intelligence').text);
}
// --- V19.4 : fiche « Troupes » (toucher la pastille de troupes) ----------------------------------------------------------
// Bêta de Jack du 15/12/2026 : « En temps réel on n'a pas le temps : les PV et la puissance d'attaque sont trop petits ». Toucher
// la pastille ouvre cette fiche (PV et attaque en GROS, détail par type, blessés, ➜ en partance, 🤝 alliés, Déplacer / Grouper) ;
// toucher le reste de la province ouvre la fiche du territoire comme avant. Contenu : troopSheetView (troop-sheet-view.js).
let sheetMode='province';
/** Fiche affichée : 'province' (territoire) ou 'troops' (pastille). Lu par le tutoriel V20 et les tests de parcours. */
export const sheetModeNow=()=>sheetMode;
/** Réglages : dans une partie de tutoriel (isTutorial), la pastille agit comme la province ('province') ou ouvre les troupes ('troops'). */
export const troopTapOptions={inTutorial:'province'};
export function selectTroops(id){
  // En choix de destination (déplacer, grouper, rediriger) : toucher la pastille = toucher la province.
  if((redirecting&&redirectPick)||(groupSel&&groupHooks)||moveSource)return selectProvince(id);
  if(isTutorial(state)&&troopTapOptions.inTutorial!=='troops')return selectProvince(id);
  sheetMode='troops';setSelected(id);render();showTroopSheet();tuto(`troops:${id}`);
}
const big=(n,approx)=>`${approx?'≈':''}${frNumber(n)}`;
function troopStatsHtml(v,approx,label){
  return `<div class="troop-big"${label?` aria-label="${label}"`:''}><div class="tb-hp"><b>${big(v.total.hp,approx)}</b><small>PV${v.total.wounded>0?` / ${frNumber(v.total.maxHp)}`:''}</small></div>`
    +`<div class="tb-atk"><b>${big(v.total.damage,approx)}</b><small>attaque<br>(dégâts par assaut)</small></div><div class="tb-count"><b>${big(v.total.count,approx)}</b><small>troupes</small></div></div>`
    +`<div class="troop-rows">${v.rows.map(r=>`<div class="troop-row" data-troop-type="${r.key}"><span>${approx?'≈':''}${frNumber(r.count)} ${r.name}</span><b>${big(r.hp,approx)} PV</b><b>${big(r.damage,approx)} ⚔</b></div>`).join('')}</div>`;
}
export function showTroopSheet(){
  if(!selected)return;const id=selected,definition=province(id),p=state.provinces[id],v=troopSheetView(state,map,id,state.playerNationId);
  const guard=v.kind==='barbarian'&&isGuardianHeld(state,id),who=guard?'Gardiens':v.kind==='barbarian'?'Barbares':nation(p.ownerId).short; // V22
  $('#sheetKicker').textContent=`⚔ Troupes · ${v.kind==='own'?'vos troupes':v.kind==='ally'?`allié : ${who}`:v.kind==='barbarian'?`${who} (environ)`:who}`;
  $('#sheetTitle').textContent=definition.name;
  let html='';
  if(!v.known)html=`<span class="info-chip regiment unknown"><b>Troupes inconnues</b><small>${v.note}</small></span>`;
  else{
    html+=v.total.count?troopStatsHtml(v,v.approx,v.kind==='own'?'Vos troupes':'Garnison'):`<span class="info-chip regiment"><b>${v.kind==='own'?'Aucune de vos troupes ici':'Aucune troupe'}</b></span>`;
    if(v.total.wounded>0)html+=`<span class="info-chip wounded-chip">🩹 Blessés : ${frNumber(v.total.wounded)} PV à guérir · ils tirent moins fort, ils guérissent au repos</span>`;
    if(v.kind==='own'&&v.leaving)html+=`<span class="info-chip leaving-chip">${safeEngine(()=>departuresText(provinceTroopBreakdown(state,id,state.playerNationId),{province:x=>province(x).name},d=>rtOn()?dateText(d):`tour ${d}`),`➜ ${v.leaving} en partance`)}</span>`;
    else if(v.kind==='own'&&v.total.count)html+=`<span class="info-chip">Libres de partir : <b>${frNumber(v.free)}</b></span>`;
    if(v.kind==='own')html+=safeEngine(()=>projectsChipsHtml(provinceProjects(state,id).filter(x=>x.kind==='unit')),''); // V19.4 (20/12) : recrues en formation
    if(v.mine){html+=`<h3 class="troop-sub">🟢 Vos troupes ici</h3>${troopStatsHtml(v.mine,false,'Vos troupes')}`;if(v.leaving)html+=`<span class="info-chip leaving-chip">➜ ${frNumber(v.leaving)} en partance · libres : ${frNumber(v.free)}</span>`;}
    for(const a of v.allies)html+=`<span class="info-chip ally-chip">🤝 ${nation(a.nationId).short} : ${frNumber(a.count)} troupes stationnées ici (${a.text}) · elles défendent la province</span>`;
    if(v.approx)html+='<small class="sea-note">Garnison barbare : chiffres arrondis, comme sur la pastille.</small>';
  }
  setSheetHtml($('#sheetInfo'),html);
  const mine=p.ownerId===state.playerNationId,mineHere=!mine&&v.mine,avail=LAND_UNIT_TYPES.some(k=>safeEngine(()=>availableForces(state,id,state.playerNationId)[k],0)>0);
  let move=null;
  if(mine)move=['move','Déplacer / Attaquer'];
  else if(mineHere){const lock=safeEngine(()=>lockDaysLeft(state,state.playerNationId,p.ownerId)?lockedAt(state,state.playerNationId,p.ownerId):null,null),left=lock?.locked?safeEngine(()=>lockDaysLeft(state,state.playerNationId,p.ownerId),0):0,
    early=left?safeEngine(()=>homeDanger(state,state.playerNationId),null):null;move=left&&!early&&!lock.free?['move',`🔒 Bloquées encore ${left} jour${left>1?'s':''}`,true]:['move','Déplacer mes troupes'];}
  const actions=[...(move?[move]:[]),...(rtOn()&&(mine||mineHere)&&avail?[['group','＋ Grouper']]:[]),['territory','🏰 Territoire']];
  setSheetHtml($('#sheetActions'),actions.map(([a,label,off])=>`<button data-troop-action="${a}" class="${a==='territory'?'secondary':''}"${off?' disabled style="opacity:.55"':''}>${label}</button>`).join(''));
  $('#provinceSheet').dataset.province=id;$('#provinceSheet').dataset.view='troops';$('#provinceSheet').hidden=false;placeTutorial();
  document.querySelectorAll('[data-troop-action]').forEach(b=>b.onclick=()=>({move:startMove,group:()=>groupHooks?.start({type:'province',fromId:id}),territory:()=>selectProvince(id)})[b.dataset.troopAction]());
}
/**
 * V19 : fiche d'une province barbare — garnison (environ, toujours visible), croissance, terres fertiles ; « ⚔ Attaquer » part de
 * votre province voisine la plus fournie (choix des troupes comme d'habitude), « ＋ Grouper » lance la sélection multiple.
 */
function showBarbarianSheet(definition,barb){
  $('#sheetKicker').textContent=barb.kicker;$('#sheetTitle').textContent=definition.name;
  const troops=provinceTroopView(state,map,selected);
  setSheetHtml($('#sheetInfo'),barb.chips.map(t=>`<span class="info-chip island-chip barbarian-chip${t.startsWith('⚔ EN GUERRE')?' barbarian-war':''}">${t}</span>`).join('')+(troops.known?`<span class="info-chip regiment"><b>${troops.text}</b></span>`:''));
  const source=barb.sources.find(id=>LAND_UNIT_TYPES.some(k=>availableForces(state,id,state.playerNationId)[k]>0));
  const mineAny=Object.keys(state.provinces).some(id=>state.provinces[id].ownerId===state.playerNationId&&LAND_UNIT_TYPES.some(k=>availableForces(state,id,state.playerNationId)[k]>0));
  const actions=[...(source?[['attack','⚔ Attaquer']]:[]),...(rtOn()&&mineAny?[['group','＋ Grouper']]:[])];
  setSheetHtml($('#sheetActions'),actions.map(([id,label])=>`<button data-sheet-action="${id}">${label}</button>`).join('')||'<small class="sea-note">Aucune de vos troupes ne peut partir pour l’instant.</small>');
  $('#provinceSheet').dataset.province=selected;$('#provinceSheet').dataset.view='province';$('#provinceSheet').hidden=false;placeTutorial();
  const target=selected;
  document.querySelectorAll('[data-sheet-action]').forEach(button=>button.onclick=()=>{
    if(button.dataset.sheetAction==='attack')return openForceSelection(source,target);
    const from=source||Object.keys(state.provinces).filter(id=>state.provinces[id].ownerId===state.playerNationId).sort((a,b)=>LAND_UNIT_TYPES.reduce((n,k)=>n+availableForces(state,b,state.playerNationId)[k],0)-LAND_UNIT_TYPES.reduce((n,k)=>n+availableForces(state,a,state.playerNationId)[k],0))[0];
    groupHooks?.start({type:'province',fromId:from});tip('commune');
  });
}
// V14.4 : ordre « Bombarder » — navires à quai sur un point de port, contre la forteresse côtière ennemie au bout de la route.
// Aperçu lu dans le moteur (protection restante avant / après, dégâts à la garnison) ; gros boutons − / + (doigt, 360 px).
function openBombard(){
  const fromId=selected,st=bombardStatus(map,state,{nationId:state.playerNationId,fromId}),targets=st.targets,max=st.warships;
  if(!st.ok)return toast(st.reason);
  let ships=max,toId=targets[0];
  const draw=()=>{const v=bombardPreviewText(state,{fromId,toId,warships:ships,name:id=>province(id).name});
    actionModal('💥 Bombarder',`${province(fromId).name} → ${province(toId).name} · ${nation(state.provinces[toId].ownerId).short}`,
      `${targets.length>1?`<div class="force-presets">${targets.map(id=>`<button data-bombard-target="${id}" class="${id===toId?'primary':''}">${province(id).name}</button>`).join('')}</div>`:''}<div \
class="bombard-ships"><span>Navires de guerre</span><button class="step" data-ships="-1" aria-label="Un navire de moins">−</button><b>${ships} / ${max}</b><button class="step" data-ships="1" aria-label="Un \
navire de plus">+</button></div><p class="bombard-protection"><b>${v.text}</b></p><p class="sea-note">${v.detail}</p><p class="sea-note">${BOMBARD_RULE_TEXT()}</p><button id="confirmBombard" class="primary">💥 Bombarder ${province(toId).name}</button>`);
    document.querySelectorAll('[data-ships]').forEach(b=>b.onclick=()=>{ships=Math.max(1,Math.min(max,ships+Number(b.dataset.ships)));draw();});
    document.querySelectorAll('[data-bombard-target]').forEach(b=>b.onclick=()=>{toId=b.dataset.bombardTarget;draw();});
    $('#confirmBombard').onclick=()=>{const r=queueBombard(state,map,{nationId:state.playerNationId,fromId,toId,warships:ships});if(!r.ok)return toast(r.error);$('#actionDialog').close();render();showProvinceSheet();toast(rtOn()?`Bombardement de ${province(toId).name} ordonné`:`Bombardement de ${province(toId).name} ajouté aux ordres du tour`);};};
  $('#provinceSheet').hidden=true;draw();
}
function startMove(){setMoveSource(selected);$('#provinceSheet').hidden=true;placeTutorial();$('#moveBanner').hidden=false;
  const st=embarkStatus(map,state,moveSource),noPort=seaRoutesFrom(map,moveSource).length&&!st.ok;
  $('#movePrompt').textContent=`Depuis ${province(moveSource).name} : touchez une destination verte${state.diplomacy.treaties.some(t=>t.active!==false&&t.type==='alliance'&&t.parties.includes(state.playerNationId))?' (liseré vert = allié : passage libre)':''}`;
  if(noPort)toast(st.reason);render();tutorial('move','Ordres de déplacement','Touchez une province verte. Liseré vert autour d’une nation : votre allié, qu’on ne peut pas attaquer.');}
/** V19.2 : ouvre « Déplacer / Attaquer » depuis la province `id` (après une trahison). */
export function startMoveFrom(id){selectProvince(id);startMove();}
export function cancelMove(){delete $('#moveBanner').dataset.groupPhase;setMoveSource(null);setRedirecting(null);setGroupSel(null);const gn=document.getElementById('groupNext');if(gn)gn.hidden=true;$('#moveBanner').hidden=true;$('#moveBanner').classList.remove('grouping');render();if(selected)showProvinceSheet();}
export function actionModal(title,kicker,html){const dialog=$('#actionDialog');if(dialog.open)dialog.close();liveUpdate=null;$('#actionTitle').textContent=title;$('#actionKicker').textContent=kicker;$('#actionBody').innerHTML=html;dialog.showModal();}
// V19.1.1 (bêta de Jack : « on m'annonce toujours 280 troupes ») : une fenêtre ouverte qui montre des effectifs (choix des forces,
// armée en route, bataille, part d'un groupe) restait figée pendant que le temps tournait — troupes tombées, parties, arrivées.
// Elle enregistre ici sa mise à jour, appelée à chaque redessin quotidien (realtime-ui.js refresh) tant qu'elle est ouverte.
let liveUpdate=null;
export const setLiveUpdate=fn=>{liveUpdate=fn;};
export function refreshActionDialog(){if(!liveUpdate)return;if(!$('#actionDialog').open){liveUpdate=null;return;}try{liveUpdate();}catch(e){console.error(e);}}
export function confirmationModal(title,details,onConfirm){actionModal(title,'VÉRIFIE TON ORDRE',
  `${details}<div class="confirm-actions"><button class="cancel" id="cancelConfirmation">Annuler</button><button class="primary" id="acceptConfirmation">Confirmer</button></div>`);
  $('#cancelConfirmation').onclick=()=>$('#actionDialog').close();$('#acceptConfirmation').onclick=onConfirm;}
function pendingFrom(id){return state.orders.filter(o=>o.status==='pending'&&o.fromId===id).length;}
export function openPendingOrder(orderId){
  const order=state.orders.find(item=>item.id===orderId&&item.nationId===state.playerNationId&&item.status==='pending');if(!order)return;
  const amount=Object.entries(order.units||{}).filter(([,n])=>n).map(([key,n])=>`${n} ${unitKeys[key].toLowerCase()}`).concat(order.warships?[`${order.warships} navire${order.warships>1?'s':''}`]:[]).join(', ')||'aucune force';
  const isAttack=state.provinces[order.toId].ownerId!==state.playerNationId&&!order.passage,isBombard=order.kind==='bombard';
  actionModal(isBombard?'Ordre de bombardement':isAttack?'Ordre d’attaque':'Ordre de déplacement',`${province(order.fromId).name} → ${province(order.toId).name}${order.finalId&&order.finalId!==order.toId?` · destination : ${province(order.finalId).name}`:''}`,
    `<div class="order-detail"><b>${isBombard?'Bombardement programmé (les navires restent au port)':isAttack?'Attaque programmée':'Déplacement programmé'}</b><span>Forces : ${amount}</span><span>\
Coût : 0 or</span><span>${rtOn()?(order.departDay>state.day?`⚑ Groupe : départ le ${dateText(order.departDay)} · arrivée le ${dateText(order.groupArrive)} (les troupes défendent leur province d’ici là).`:'Départ dans un instant.'):'Ordre non résolu avant Fin du tour.'}</span></div><div class="confirm-actions"><button class="cancel" data-close-order>Fermer</button><button id="cancelPendingOrder" class="primary">Annuler cet ordre</button></div>`);
  $('[data-close-order]').onclick=()=>$('#actionDialog').close();$('#cancelPendingOrder').onclick=()=>{const result=cancelPendingOrder(state,order.id);if(!result.ok)return toast(result.error);
    $('#actionDialog').close();render();toast('Ordre annulé ; les forces sont de nouveau disponibles.');tutorial('orders','Ordres en attente',guideEntry(map,'orders').text);};
}
const planDays=p=>p?p.legs.reduce((n,l)=>n+l.days,0):0; // V17.18 : durée réelle (l'armée repart le jour même de son arrivée à une étape)
function openForceSelection(fromId,toId){
  const from=state.provinces[fromId],to=state.provinces[toId],passage=to.ownerId!==state.playerNationId&&hasPassage(state,state.playerNationId,to.ownerId),
    attack=to.ownerId!==state.playerNationId&&!passage;let available=availableForces(state,fromId,state.playerNationId);
  // V17.13 : destination lointaine = itinéraire en plusieurs étapes (un seul ordre) ; `route` décrit alors la DERNIÈRE étape.
  const direct=legalDestinations(map,state,fromId).find(x=>x.id===toId),plan=direct?null:safeEngine(()=>planItinerary(map,state,state.playerNationId,fromId,toId,{allowWar:rtOn()}),null),crossings=plan?.crossings||[]; /* V19.6 : traversées en guerre */
  const route=direct||plan?.legs.at(-1)||null,seaFrom=direct?fromId:route?.fromId||fromId,seaPlan=!direct&&plan?safeEngine(()=>planItinerary(map,state,state.playerNationId,fromId,toId,{seaOnly:true}),null):null;
  setMoveSource(null);$('#moveBanner').hidden=true;
  const row=(key,label)=>`<div class="unit-row"><span>${label}</span><b data-avail="${key}">${available[key]||0}</b><input data-force="${key}" type="number" min="0" max="${available[key]||0}" value="${forceSelection(available,'50')[key]||0}" ${available[key]?'':'disabled'}></div>`;
  const bySea=route?.type==='sea',rows=[...LAND_UNIT_TYPES.map(k=>row(k,unitKeys[k])),...(bySea&&(direct||seaPlan)?[row('warships','Navires (escorte)')]:[])].join('');
  const seaNote=bySea?`<p class="sea-note">⚓ Par mer depuis le point de port de ${province(seaFrom).name}, route vers ${province(route.via).name} : <b>${rtOn()?`${seaDays(route.turns)} jours`:`${route.turns} tours`}</b> en mer${rtOn()?'':' (1 étape par tour)'}${attack?`, puis débarquement (troupes à ${Math.round(RULES.combat.landingPenalty*100)} %)`:passage?', puis stationnement chez votre allié':', puis renfort'}. Sans navires de guerre, le convoi ne peut rien contre une flotte (ses soldats ne combattent que des soldats).</p>${attack?(()=>{
    const v=provinceTroopView(state,map,toId),cap=Object.values(state.nations).some(n=>n.capitalId===toId);
    return `<p class="sea-warn">${v.known?`👁 En face : ${v.text}.`:'⚠ Garnison inconnue : la province est hors de vue.'}${cap?' C’est une capitale, souvent la mieux gardée.':''}${toId===MYSTERY_ISLAND_ID?` Île mystérieuse : un allié qui y débarque le même ${rtOn()?'jour':'tour'} la prend avec vous (super banque partagée). L’attaque sera connue de toutes les nations.`:''}</p>`;})():''}`:'';
  // V19.6 (bêta de Jack du 20/12/2026) : un trajet qui passe par une province d'une autre nation (ou une terre barbare) la prend d'abord.
  const crossName=c=>c.ownerId?nation(c.ownerId).short:'les Barbares',crossingText=crossings.map(c=>`${province(c.provinceId).name} (${crossName(c)})`).join(', ');
  const warWith=[...new Set(crossings.map(crossName))].join(', ');
  const crossingNote=crossings.length?`<p class="sea-warn crossing-warn" data-crossing>⚔ Ce trajet passe par ${crossingText} : cela déclenche la guerre avec ${warWith}. Vos troupes devront d’abord prendre ${crossings.length>1?'ces provinces':'cette province'} (assaut normal), puis continueront vers ${province(toId).name} avec tout ce qui reste ; elles resteront à la dernière province prise. Repoussées, elles se replient.</p>`:'';
  const routeNote=plan?`<p class="route-note">🧭 Itinéraire en un seul ordre : <b>${plan.path.map(id=>province(id).name).join(' → ')}</b> · environ ${durationText(planDays(plan))}. Vos troupes repartent seules à chaque étape ; ${crossings.length?'elles traversent vos provinces et celles de vos alliés, et prennent celles indiquées ci-dessous.':'elles ne traversent que vos provinces et celles de vos alliés.'}${seaPlan||!bySea||!available.warships?'':' Les navires de guerre restent au port (ils ne vont que par mer).'}${seaPlan&&available.warships&&seaPlan.path.join()!==plan.path.join()?` Avec des navires de guerre, le trajet passe par la mer seule : ${seaPlan.path.map(id=>province(id).name).join(' → ')} (environ ${durationText(planDays(seaPlan))}).`:''}</p>`:'';
  const passageNote=passage?`<p class="passage-note">🤝 ${PASSAGE_TEXT} : vos troupes stationneront à ${province(toId).name}${province(toId).name===nation(to.ownerId).short?'':` (${nation(to.ownerId).short})`} et la défendront avec votre allié.${rtOn()&&toId!==MYSTERY_ISLAND_ID?` <b class="aid-lock-warn">🔒 Ces troupes resteront bloquées ${RULES.realtime.helpMission.days} jours chez ${nation(to.ownerId).short}</b> : impossible de les rappeler avant (sauf grand danger chez vous)${safeEngine(()=>lockDaysLeft(state,state.playerNationId,to.ownerId),0)?' ; le compte repart aussi pour vos troupes déjà chez lui':''}.`:''}</p>`:'';
  const truceText=()=>truceWarnings(state,state.playerNationId,attack?to.ownerId:null,crossings,id=>nation(id).short).map(t=>rtOn()?realtimeText(t):t).join(' '),truceNote=truceText()?`<p class="sea-warn truce-warn">${truceText()}</p>`:''; /* V23.0.1 : traversées en trêve averties comme une attaque directe */
  const fortNote=attack&&fortAttackWarning(state,toId)?`<p class="sea-warn fort-warn">${fortAttackWarning(state,toId)}</p>`:'';
  actionModal(attack?(bySea?'Préparer un débarquement':'Préparer une attaque'):passage?'Passage chez un allié':'Préparer un déplacement',
    `${province(fromId).name} → ${province(toId).name}${plan?` · ${plan.legs.length} étapes · ${durationText(planDays(plan))}`:bySea?` · par mer · ${rtOn()?`${seaDays(route.turns)} jours`:`${route.turns} tours`}`:rtOn()?` · ${landMarchText(map,fromId,toId)}`:''}`,
    `${crossingNote}${routeNote}${passageNote}${truceNote}${fortNote}${seaNote}<p>${rtOn()?'Choisis les forces : elles partent tout de suite et apparaissent sur la carte.':'Choisis les forces à réserver. Elles ne bougent qu’à l’inter-tour.'}</p><div class="force-presets"><button data-preset="50">50 %</button>\
<button data-preset="100">100 %</button><button data-preset="manual">Personnaliser</button></div>${rows}${rtOn()?'':`<div class="total-line"><span>Ordres déjà prévus depuis la province</span><b>${pendingFrom(fromId)}</b>\
</div>`}<p id="forceSummary"></p>${rtOn()?'<p id="moveEta" class="move-eta"></p>':''}<div id="attackForecast" hidden></div><button id="confirmMove" class="primary">${rtOn()?'Envoyer maintenant':'Ajouter cet ordre'}</button>`);
  const updateSummary=()=>{const units=Object.fromEntries(LAND_UNIT_TYPES.map(k=>[k,Math.floor(Number(document.querySelector(`[data-force="${k}"]`)?.value)||0)])),
    ships=Math.floor(Number(document.querySelector('[data-force="warships"]')?.value)||0);
    $('#forceSummary').textContent=`${Object.entries(units).filter(([,n])=>n).map(([k,
    n])=>`${n} ${unitKeys[k].toLowerCase()}`).concat(ships?[`${ships} navire${ships>1?'s':''}`]:[]).join(' · ')||'Aucune unité sélectionnée'}`;showForecast(units,ships);
    const eta=$('#moveEta');if(eta)eta.textContent=`⏱ ${arrivalText(etaDays(units,ships),state.day)}`;};
  // V17.18 (Jack, 01/12/2026, 8 h 02) : avant de valider, le nombre de jours du trajet (selon les troupes choisies : la cavalerie seule va plus vite).
  const etaDays=(units,ships)=>safeEngine(()=>exactTravelDays(map,state,state.playerNationId,fromId,toId,units,ships)?.days,null)??(plan?planDays(plan):bySea?seaDays(route.turns):0);
  // V17.13 (bêta de Jack : « 1 300 soldats contre 1 000 sur l'île mystérieuse et je me suis fait déglinguer ») : issue probable
  // de l'attaque, calculée avec le vrai moteur (3 assauts, sans renfort), seulement si la garnison est visible. Une garnison se
  // mesure en PV (V19.5 : PV lus dans RULES.combat.units, plus de chiffre écrit en dur). L'allié qui partira avec vous est compté.
  const showForecast=(units,ships)=>{const box=$('#attackForecast');if(!box)return;const known=attack&&rtOn()&&provinceTroopView(state,map,toId).known;
    if(!known||!Object.values(units).some(Boolean)){box.hidden=true;return;}
    const mode=bySea?'landing':'land',allies=safeEngine(()=>jointAllies(state,state.playerNationId,toId).map(({ally,pact})=>({ally,c:allyContribution(state,map,ally,toId,pact)})).filter(x=>x.c),[]);
    const f=safeEngine(()=>attackForecast(state,toId,[{nationId:state.playerNationId,force:{units:{...units,warship:ships}},mode},...allies.map(({ally,c})=>({nationId:ally,force:{units:{...c.units,warship:c.warships}},mode:c.routeType==='sea'?'landing':'land'}))]),null);
    if(!f){box.hidden=true;return;}
    const n=x=>Math.round(x).toLocaleString('fr-FR'),nu=x=>`${n(x)} ${unitWord(Math.round(x))}`;
    box.className=`forecast ${f.captured?'win':'lose'}`;box.hidden=false;
    box.innerHTML=`⚖ Issue probable aujourd’hui (3 assauts, sans renfort) : <b>${f.captured?'victoire':'défaite'}</b> — ${f.captured?`il resterait environ ${nu(f.attackerUnitsLeft)}${allies.length?' (avec votre allié)':''}`:`la garnison garderait environ ${nu(f.defenderUnitsLeft)} sur ${n(f.defenderUnits)}`}.<small>Vos forces : ${n(f.attackerHp)} PV · en face : ${n(f.defenderHp)} PV. Une garnison se compte en PV, pas en nombre (un blindé = ${n(RULES.combat.units.armor.hp)} PV, un fantassin = ${n(RULES.combat.units.infantry.hp)}).${plan?' Elle peut changer d’ici votre arrivée.':''}</small>${allies.map(({ally,c})=>`<small>🤝 ${nation(ally).short} partira avec vous le même jour (≈ ${nu(Object.values(c.units).reduce((a,b)=>a+b,0))}, déjà dans ce calcul).</small>`).join('')}`;};
  document.querySelectorAll('[data-force]').forEach(i=>i.oninput=updateSummary);
  document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{const mode=b.dataset.preset;if(mode==='manual'){document.querySelector('[data-force]')?.focus();return;
    }const chosen=forceSelection(available,mode);for(const k of LAND_UNIT_TYPES)document.querySelector(`[data-force="${k}"]`).value=chosen[k];
    const ws=document.querySelector('[data-force="warships"]');if(ws)ws.value=mode==='100'?available.warships:Math.floor(available.warships/2);updateSummary();});updateSummary();
  // V19.1.1 : chaque jour, les effectifs disponibles affichés suivent le moteur (pertes, départs, arrivées) ; un choix devenu
  // trop grand est ramené au disponible.
  const box=$('#actionBody');setLiveUpdate(()=>{if(!box.contains($('#confirmMove')))return;const now=availableForces(state,fromId,state.playerNationId);
    if([...LAND_UNIT_TYPES,'warships'].every(k=>(now[k]||0)===(available[k]||0)))return;available=now;
    for(const k of [...LAND_UNIT_TYPES,'warships']){const b=document.querySelector(`[data-avail="${k}"]`),i=document.querySelector(`[data-force="${k}"]`);if(b)b.textContent=available[k]||0;
      if(i){i.max=available[k]||0;i.disabled=!available[k];if((Number(i.value)||0)>(available[k]||0))i.value=available[k]||0;}}updateSummary();});
  $('#confirmMove').onclick=()=>{const units=Object.fromEntries(LAND_UNIT_TYPES.map(k=>[k,Math.floor(Number(document.querySelector(`[data-force="${k}"]`)?.value)||0)])),
    warships=Math.floor(Number(document.querySelector('[data-force="warships"]')?.value)||0),quantity=Object.values(units).reduce((a,b)=>a+b,0)+warships,description=Object.entries(units).filter(([,
    n])=>n).map(([key,n])=>`${n} ${unitKeys[key].toLowerCase()}`).concat(warships?[`${warships} navire${warships>1?'s':''}`]:[]).join(', ')||'Aucune force';
    if(!quantity)return toast('Sélectionne au moins une unité');
    confirmationModal(crossings.length?'Confirmer : trajet en guerre':attack?'Confirmer l’attaque':passage?'Confirmer le passage':'Confirmer le déplacement',
      `<div class="order-detail"><span>Action : ${attack?'attaquer':passage?`stationner chez ${nation(to.ownerId).short} (allié)${rtOn()&&toId!==MYSTERY_ISLAND_ID?` · 🔒 bloquées ${RULES.realtime.helpMission.days} jours`:''}`:'déplacer les forces'}</span><span>Origine : ${province(fromId).name}</span>\
<span>Province visée : ${province(toId).name}</span>${plan?`<span>Itinéraire : ${plan.path.map(id=>province(id).name).join(' → ')}</span>`:''}${!plan&&bySea?`<span>Trajet : par mer, ${rtOn()?`${seaDays(route.turns)} jours`:`${route.turns} tours`}</span>`:''}<span>Quantité : ${description}</span>${rtOn()?`<span class="move-eta">⏱ ${arrivalText(etaDays(units,warships),state.day)}</span>`:''}<span>Coût : 0 or</span><span>\
Trésor après ordre : ${state.nations[state.playerNationId].treasury} or</span>${truceNote?`<span class="sea-warn truce-warn">${truceText()}</span>`:''}${crossings.length?`<span class="sea-warn crossing-warn" data-crossing-confirm>⚔ Guerre avec ${warWith} : le trajet passe par ${crossingText}.</span>`:''}</div>`,()=>{const result=queueRouteOrder(state,map,{nationId:state.playerNationId,fromId,toId,units,warships,allowWar:crossings.length>0}); /* V17.13 : un seul ordre, même lointain ; V19.6 : traversées acceptées */
      if(!result.ok)return toast(result.error);$('#actionDialog').close();setSelected(null);render();toast(rtOn()?'Ordre donné : les troupes partent':'Ordre ajouté à la planification');
      for(const ev of moveEvents({routeType:route?.type,fromId,toId}))tuto(ev); /* V17.9 : tutoriel */tutorial('orders','Ordres en attente',guideEntry(map,'orders').text);});
  };
  tutorial(attack?'attack':'move-confirm',attack?'Préparer une attaque':'Préparer un déplacement',`Envoyez 50 %, 100 % ou choisissez unité par unité. ${rtOn()?'Le combat a lieu à leur arrivée.':'Le combat a lieu à la fin du tour.'}`);
  if(route?.type==='sea')tutorial('maritime','Transport maritime',TUTORIAL_GUIDE.find(x=>x.id==='maritime').text);
}
function openRecruit(){
  const where=selected; // V17.18.1 : la province de la commande est fixée à l'ouverture (jamais relue au moment de confirmer)
  const p=state.provinces[where],pendingBuild=Object.fromEntries(state.productionQueue.filter(o=>o.kind==='building'&&o.provinceId===where).map(o=>[o.type,o.remaining]));
  for(const o of state.orders)if(o.kind==='construction'&&o.provinceId===where&&o.status==='pending')pendingBuild[o.type]??=RULES.buildings[o.type]?.turns||1;
  const items=Object.entries(RULES.units).filter(([key])=>key!=='warship'||!map.landOnly).sort(([a],[b])=>RECRUIT_ORDER.indexOf(a)-RECRUIT_ORDER.indexOf(b)).map(([key,r])=>{const reason=unitPrerequisiteText(r,p.buildings,pendingBuild);return{key,r,reason,blocked:Boolean(reason)};});
  const siege=(state.battles||[]).some(b=>b.provinceId===where); // V17.18.1 : refus annoncé dès l'ouverture, pas après la commande
  actionModal('Recrutement',province(where).name,
    `${siege?'<p class="sea-warn recruit-siege">⚠ Province attaquée (assiégée) : impossible de recruter pendant la bataille.</p>':''}<div class="treasury-context"><span>Trésor actuel</span><b>${state.nations[state.playerNationId].treasury} or</b></div><div class="treasury-context"><span>Disponible après réserves</span><b>${spendableTreasury(state,
    state.playerNationId)} or</b></div>${items.map(({key,r,blocked,reason}
    )=>`<div class="action-card recruit-row${blocked?' blocked':''}"><span><button type="button" class="unit-info-btn" data-unit-info="${key}" aria-expanded="false" aria-label="Voir PV et dégâts : ${r.label}">\
<b>${r.label}</b> <i>ⓘ détails</i></button>${recruitLotStatsHtml(key)}<small>${r.amount} par lot · ${r.cost} or · <span data-duration="${key}">${dur(r.turns,productionDays('unit',key,r.turns))}</span></small>${blocked?`<small class="prereq">⚠ ${reason}</small>`:''}</span><div class="lot-controls">\
<button data-lot-minus="${key}" ${blocked?'disabled':''}>−</button><b id="lot-count-${key}">0</b><button data-lot-plus="${key}" ${blocked?'disabled':''}>+</button><small id="lot-amount-${key}">\
0 unité</small></div><div class="unit-detail-slot" id="unit-detail-${key}" hidden>${recruitDetailHtml(key)}</div></div>`).join('')}<div class="total-line"><span>Coût total</span><b id="recruitCost">\
0</b></div><p id="recruitWarning"></p><button id="confirmRecruit" class="primary">Vérifier la commande</button>`);
  const lots=Object.fromEntries(items.map(x=>[x.key,0]));
  const update=()=>{const total=Object.entries(lots).reduce((n,[k,v])=>n+v*RULES.units[k].cost,0),available=spendableTreasury(state,state.playerNationId);$('#recruitCost').textContent=`${total} or`;
    $('#recruitWarning').textContent=total>available?'Trésor insuffisant après les sommes réservées.':'';for(const {key,r,blocked} of items){$(`#lot-count-${key}`).textContent=lots[key];
    const extra=recruitPreview(state,state.playerNationId,key,lots[key]*r.amount)-lots[key]*r.amount;
    $(`#lot-amount-${key}`).innerHTML=`${lots[key]*r.amount} unité${lots[key]*r.amount===1?'':'s'}${extra>0?` <em class="boost-extra">+${extra} ${recruitBonusLabels(state,state.playerNationId).short}</em>`:''}`;
    const plus=document.querySelector(`[data-lot-plus="${key}"]`);if(plus)plus.disabled=blocked||total+r.cost>available;}};
  // V14.2 (Jack) : toucher le nom d'une troupe ouvre / ferme son détail (PV, dégâts) ; jamais de recrutement par ce bouton.
  document.querySelectorAll('[data-unit-info]').forEach(b=>b.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();const slot=$(`#unit-detail-${b.dataset.unitInfo}`);slot.hidden=!slot.hidden;b.setAttribute('aria-expanded',String(!slot.hidden));if(!slot.hidden)tuto('unit-info');}));
  for(const {key} of items){document.querySelector(`[data-lot-minus="${key}"]`)?.addEventListener('click',()=>{lots[key]=Math.max(0,lots[key]-1);update();});document.querySelector(`[data-lot-plus="${key}"]`)?.addEventListener('click',()=>{lots[key]++;update();});}update();
  $('#confirmRecruit').onclick=()=>{const total=Object.entries(lots).reduce((n,[k,v])=>n+v*RULES.units[k].cost,0),quantity=Object.entries(lots).reduce((n,[k,v])=>n+v*RULES.units[k].amount,0);
    if(!quantity)return toast('Choisis au moins un lot');if(total>spendableTreasury(state,state.playerNationId))return toast('Trésor insuffisant après les sommes réservées');
    confirmationModal('Confirmer le recrutement',
      `<div class="order-detail"><span>Action : recrutement</span><span>Province : ${province(where).name}</span><span>Quantité : ${quantity} unité(s) en ${Object.values(lots).filter(Boolean).reduce((n,
      v)=>n+v,0)} lot(s)</span>${(()=>{const extra=recruitPreview(state,state.playerNationId,'infantry',lots.infantry*RULES.units.infantry.amount)-lots.infantry*RULES.units.infantry.amount;
      return extra>0?`<span class="boost-extra">${recruitBonusLabels(state,state.playerNationId).long} : +${extra} fantassins à la livraison</span>`:'';
      })()}<span>Coût total : ${total} or</span><span>Trésor après commande : ${state.nations[state.playerNationId].treasury-total} or</span><span>Disponible après réserves et commande : ${spendableTreasury(state,
      state.playerNationId)-total} or</span></div>`,()=>{
      // V17.18.1 : tout est vérifié AVANT de payer (pas de commande à moitié passée) ; un refus s'affiche dans la fenêtre.
      const refusal=safeEngine(()=>recruitmentBatchRefusal(state,{nationId:state.playerNationId,provinceId:where,lotsByType:lots}),null);if(refusal)return toast(refusal);
      for(const [type,count] of Object.entries(lots))if(count){const result=queueRecruitment(state,{nationId:state.playerNationId,
      provinceId:where,type,lots:count});if(!result.ok)return toast(result.error);}$('#actionDialog').close();render();showProvinceSheet();toast(rtOn()?'Recrutement lancé : les troupes arrivent après leur formation':'Ordre de recrutement ajouté à l’inter-tour');
      tuto('recruit');tuto(`recruit:${where}`);});
  };
  tutorial('recruit','Recruter par lots','Chaque + ajoute un lot : 20 fantassins ou 5 cavaliers. Le prix total s’affiche en bas. Touchez le nom d’une troupe pour voir ses PV et ses dégâts.');
}
/** V21 : le joueur touche Recruter ou Construire → pub imposée éventuelle (règles dans ad-timer.js), puis la fenêtre s'ouvre toujours. */
async function afterAd(trigger,open){try{await actionAd(trigger);}catch{}open();}
function openBuild(){
  const where=selected; // V17.18.1 : province fixée à l'ouverture
  const p=state.provinces[where],orders=state.orders.filter(o=>o.kind==='construction'&&o.provinceId===where&&o.status==='pending'),active=state.productionQueue.filter(o=>o.kind==='building'&&o.provinceId===where);
  // V17.4 : la ferme (temps réel seulement) : 5 niveaux, un à la fois, 20 à 40 or, +10 vivres / jour par niveau.
  const types=['bank','factory','fort',...(p.portSite?['port']:[]),...(state.mode==='realtime'?['farm']:[])],items=types.map(type=>{const rule=RULES.buildings[type],
    count=(p.buildings[type]||0)+orders.filter(o=>o.type===type).length+active.filter(o=>o.type===type).length,cost=Array.isArray(rule.costs)?rule.costs[count]:rule.cost;const built=p.buildings[type]||0;
    return{type,rule,cost,turns:rule.turns,count,built,queued:count-built};
    }).map(x=>({...x,reason:buildingUnavailableReason({type:x.type,label:buildingNames[x.type],rule:x.rule,count:x.count,built:x.built,portSite:p.portSite,cost:x.cost??0,
    spendable:spendableTreasury(state,state.playerNationId)})})).map(x=>({...x,freeOk:!safeEngine(()=>constructionCheck(state,{nationId:state.playerNationId,provinceId:where,type:x.type},{free:true}).error,'?')}));
  const freeLeft=rewardBuildingsLeft(state,state.playerNationId); // V21 : bâtiments gratuits des pubs récompensées (partie en cours)
  actionModal('Construction',province(where).name,
    `<div class="treasury-context"><span>Trésor actuel</span><b>${state.nations[state.playerNationId].treasury} or</b></div><div class="treasury-context"><span>Disponible après réserves</span><b>${spendableTreasury(state,
    state.playerNationId)} or</b></div><p>Les nouvelles constructions sont payées maintenant et livrées après leur durée.</p>${freeLeft?`<p class="free-build-note" data-free-left="${freeLeft}">🎁 ${freeLeft} bâtiment${freeLeft>1?'s':''} gratuit${freeLeft>1?'s':''} (pub récompensée) : posé tout de suite, sans payer ni attendre.</p>`:''}<div class="action-list">${items.map(x=>`<div class="action-card"><span>\
<b>${icons[x.type]} ${buildingNames[x.type]}</b><small>${x.type==='farm'?`${x.cost??'—'} or · <span data-duration="farm">${farmCardText(x.count).days} jours</span> · <b class="food-tag">${farmCardText(x.count).gain}</b>`:`${x.cost??'—'} or · <span data-duration="${x.type}">${dur(x.turns,productionDays('building',x.type,x.turns))}</span>`}${x.type==='farm'?'':buildingIncome(x.type)?` · <b class="income-tag">rapporte ${perTurn(buildingIncome(x.type))}</b>`:x.type==='fort'?` · <b class="fort-tag">${fortBuildText(state,
    where)}</b>`:''}${x.built?` · ${x.type==='fort'||x.type==='farm'?`niveau ${x.built} construit`:`${x.built} déjà construite${x.built>1?'s':''}`}`:''}${x.queued>0?` · ${x.queued} en construction`:''}</small>${x.reason?`<small \
class="prereq">⚠ ${x.reason}</small>`:''}</span><button data-build="${x.type}" ${x.reason?'disabled':''}>Vérifier</button>${freeLeft&&x.freeOk?`<button class="free-build" data-free-build="${x.type}">🎁 Gratuit</button>`:''}</div>`).join('')}${balloonBuildCard(where)}</div>`);
  bindBalloonBuild(where,showProvinceSheet); // V16.1 : ballon d'observation (usine requise)
  document.querySelectorAll('[data-free-build]').forEach(button=>button.onclick=()=>{const type=button.dataset.freeBuild;const r=placeRewardBuilding(state,{nationId:state.playerNationId,provinceId:where,type});
    if(!r.ok)return toast(r.error);trackMissions(state.events.slice(-2));save();$('#actionDialog').close();render();showProvinceSheet();toast(`🎁 ${buildingNames[type]} : construit tout de suite, gratuitement`);});
  document.querySelectorAll('[data-build]').forEach(button=>button.onclick=()=>{const type=button.dataset.build,item=items.find(x=>x.type===type);if(!item||item.reason)return;
    confirmationModal('Confirmer la construction',
    `<div class="order-detail"><span>Action : construire ${buildingNames[type]}</span><span>Province : ${province(where).name}</span><span>Quantité : 1 bâtiment (${dur(item.turns,productionDays('building',type,item.turns))})</span><span>\
Coût : ${item.cost} or</span><span>Trésor après commande : ${state.nations[state.playerNationId].treasury-item.cost} or</span><span>Disponible après réserves et commande : ${spendableTreasury(state,
    state.playerNationId)-item.cost} or</span></div>`,()=>{const result=queueConstruction(state,{nationId:state.playerNationId,provinceId:where,type});if(!result.ok)return toast(result.error);
    $('#actionDialog').close();render();showProvinceSheet();toast(rtOn()?'Chantier lancé : il démarre tout de suite':'Ordre de construction ajouté à l’inter-tour');tuto(`build:${type}`);});});
  // V18.3 : en temps réel, la bulle « Construire » remplace l'ancienne « build » (déjà vue = pas remontrée).
  if(rtOn()){if(!state.tutorial?.seen?.includes('build'))tip('construire');}else tutorial('build','Financer une construction',`Payé tout de suite, livré après sa durée. Banque : +${RULES.bankIncome} or par tour, usine : +${RULES.factoryIncome}.`);
}

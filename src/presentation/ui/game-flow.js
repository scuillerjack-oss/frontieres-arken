// Interface — accueil, nouvelle partie, reprise, choix de la nation.

import { DEFAULT_DIFFICULTY, DIFFICULTY_IDS, aiGoldPct, difficultyLabel, difficultyText } from '../../domain/difficulty.js';
import { DEFAULT_GAME_LENGTH, GAME_LENGTHS, gameLengthLabel, gameLengthText } from '../../domain/game-length.js';
import { nationChoiceText } from '../../domain/nations.js';
import { recordGameStarted } from '../../domain/profile.js';
import { DEFAULT_MAP_ID, MAP_CHOICES, isKnownMapId, map, mapById, newGameMap, setActiveMap } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)
import { createRealtimeGame } from '../../domain/realtime/create.js';
import { leadersSnapshot } from '../../domain/leaders.js';
import { formatDate } from '../../domain/realtime/clock.js';
import { recordFinishedGame } from '../../domain/palmares.js';
import { realtimeLengthLabel, realtimeLengthText } from '../ranking-view.js';
import { syncMusic } from './audio.js';
import { markNewGame } from './ad-ui.js';
import { CONTINENT_GUIDE, SAVE_KEY, SUPERMAP_GUIDE, TUTORIAL_GUIDE } from '../guide-input.js';
import { setActiveScreen } from '../screen-flow.js';
import { resolveNewGameRequest } from '../start-flow.js';
import { $, nation, toast } from './base.js';
import { showIntro } from './event-popups.js';
import {
  applyLaunchView, measureFrame, render, scale, setScale, setTx, setTy, tx, ty, updateLabelScale
} from './map-view.js';
import {
  applyBoosts, hydrateState, load, resumableSave, moveSource, profile, save, saveMyProfile, selected, setMoveSource, setSelected,
  setState, showSaveNotice, state
} from './session.js';
import { showEndScreen } from './turn-flow.js';
import {
  requireTutorialFirst, stopTuto, tutorial, tutorialGate, updateTutoEntry
} from './tutorials.js';

export function showWelcome(){
  if(state&&!$('#gameScreen').hidden)save(); // V17.7 : en temps réel, la partie n'est écrite que tous les 10 jours : rien de perdu en revenant à l'accueil
  setActiveScreen(document,'welcome');const raw=load(),saved=resumableSave(raw);$('#continueGame').hidden=!saved;showSaveNotice(raw);$('#tutorialBubble').hidden=true;stopTuto();
    $('#miniTuto').hidden=true;setState(null);syncMusic();updateTutoEntry();history.replaceState({arkenScreen:'home'},'',location.href);
}
export function showGame(){
  setActiveScreen(document,'game');syncMusic();history.pushState({arkenScreen:'game'},'',location.href);
  requestAnimationFrame(()=>{measureFrame();render();applyLaunchView();if(state.gameOver)showEndScreen();});
}
export function continueSavedGame(){stopTuto();setState(hydrateState(load()));if(!state)return toast('Aucune sauvegarde valide à reprendre');setSelected(null);setMoveSource(null);setScale(1);setTx(0);setTy(0);updateLabelScale();showGame();}
function confirmSaveReplacement(){
  const dialog=$('#replaceSaveDialog');
  return new Promise(resolve=>{
    let replace=false;
    dialog.addEventListener('close',()=>resolve(replace),{once:true});
    $('#cancelNewGame').onclick=()=>{replace=false;dialog.close();};
    $('#confirmNewGame').onclick=()=>{replace=true;dialog.close();};
    dialog.addEventListener('cancel',event=>{event.preventDefault();replace=false;dialog.close();},{once:true});
    dialog.showModal();
  });
}
/** V17.8 : texte de la confirmation « Nouvelle partie » (cahier V17 §9.3) : tout sera perdu, sauf le profil. */
function replaceSaveText(){
  const g=state&&!state.gameOver?state:null;
  $('#replaceSaveTitle').textContent='Nouvelle partie : vous perdrez tout';
  $('#replaceSaveMessage').textContent=`${g?`La partie en cours (${nation(g.playerNationId).name}${g.mode==='realtime'?`, ${formatDate(g.day)}`:''})`:'La partie sauvegardée sur cet appareil'} sera effacée : nation, provinces, armées, trésor. Une partie abandonnée ne compte pas au palmarès. Vos jetons, vos atouts et votre palmarès sont gardés. Vous pourrez reprendre la même nation ou une autre.`;
}
export function beginNewGame(){
  if(requireTutorialFirst())return; // V17.17 : obligatoire la première fois
  const hasStoredSave=Boolean(localStorage.getItem(SAVE_KEY));
  // V17.8 : une partie terminée est déjà comptée au palmarès (rien à perdre) : pas de confirmation.
  if(state?.gameOver){if(recordFinishedGame(profile,state).counted)saveMyProfile();openNationChoice();return;}
  if(!hasStoredSave){openNationChoice();return;}
  replaceSaveText();
  confirmSaveReplacement().then(confirmed=>{
    if(resolveNewGameRequest({hasStoredSave,confirmed})==='choose-nation')openNationChoice();
  });
}
// V17.13 (bêta de Jack) : les caractères des dirigeants changent d'une partie à l'autre — une nation ne garde jamais celui
// qu'elle avait à la partie précédente (assignLeaders). Mémorisés sur l'appareil ; à défaut, ceux de la partie en cours.
export const LAST_LEADERS_KEY='frontieres-arken-derniers-dirigeants';
function lastLeaders(){try{const raw=JSON.parse(localStorage.getItem(LAST_LEADERS_KEY)||'null');if(raw&&typeof raw==='object')return raw;}catch{}const own=state&&!state.tutorialMode?leadersSnapshot(state):{};return Object.keys(own).length?own:null;}
function rememberLeaders(s){try{localStorage.setItem(LAST_LEADERS_KEY,JSON.stringify(leadersSnapshot(s)));}catch{}}
// V18 : dernière carte choisie, retenue sur l'appareil (présélectionnée à la partie suivante).
export const LAST_MAP_KEY='frontieres-arken-derniere-carte';
const lastMapId=()=>{try{const id=localStorage.getItem(LAST_MAP_KEY);return isKnownMapId(id)?id:DEFAULT_MAP_ID;}catch{return DEFAULT_MAP_ID;}};
function openNationChoice(){
  // V18 : choix de la carte avant la partie (îles ou super-continent).
  let mapId=lastMapId(),showLengths=null;
  $('#mapChoices').innerHTML=MAP_CHOICES.map(m=>`<button type="button" class="level-choice" data-map-choice="${m.id}" aria-pressed="${m.id===mapId}">${m.label}</button>`).join('');
  const showMap=()=>{document.querySelectorAll('[data-map-choice]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mapChoice===mapId)));$('#mapText').textContent=MAP_CHOICES.find(m=>m.id===mapId)?.text||'';
    document.querySelectorAll('[data-nation-bonus]').forEach(el=>{el.textContent=nationChoiceText(el.closest('[data-nation]').dataset.nation,mapId);}); /* V18.1 : + bonus de position */
    showLengths?.();}; /* V22 : la durée suit la carte (super-carte : 30 ans) */
  document.querySelectorAll('[data-map-choice]').forEach(b=>b.onclick=()=>{mapId=b.dataset.mapChoice;showMap();});
  // V15.3 : niveau (Normal présélectionné) et nation, sur le même écran.
  let level=DEFAULT_DIFFICULTY;
  $('#levelChoices').innerHTML=DIFFICULTY_IDS.map(id=>`<button type="button" class="level-choice" data-level="${id}" aria-pressed="${id===level}">${difficultyLabel(id)}</button>`).join('');
  const showLevel=()=>{document.querySelectorAll('[data-level]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.level===level)));$('#levelText').textContent=difficultyText(level);};
  document.querySelectorAll('[data-level]').forEach(b=>b.onclick=()=>{level=b.dataset.level;showLevel();});showLevel();
  // V15.4 : longueur de la partie (80 tours présélectionné), même présentation que le niveau.
  let gameLength=DEFAULT_GAME_LENGTH;
  // V17.8 : en temps réel, les longueurs se lisent en années (15 ans / courte 7 ans), plus en tours.
  const rtLength=true,lengthLabel=n=>rtLength?realtimeLengthLabel(n!==DEFAULT_GAME_LENGTH,mapById(mapId)):gameLengthLabel(n),lengthText=n=>rtLength?realtimeLengthText(n!==DEFAULT_GAME_LENGTH,mapById(mapId)):gameLengthText(n);
  const showLength=()=>{document.querySelectorAll('[data-length]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.length)===gameLength)));$('#lengthText').textContent=lengthText(gameLength);};
  showLengths=()=>{$('#lengthChoices').innerHTML=GAME_LENGTHS.map(n=>`<button type="button" class="level-choice" data-length="${n}" aria-pressed="${n===gameLength}">${lengthLabel(n)}</button>`).join('');
    document.querySelectorAll('[data-length]').forEach(b=>b.onclick=()=>{gameLength=Number(b.dataset.length);showLength();});showLength();};showLengths();
  $('#nationChoices').innerHTML=map.nations.map(n=>`<button class="nation" data-nation="${n.id}" style="--nation:${n.color}"><i></i><span class="nation-choice"><b>${n.name}</b>\
<small data-nation-bonus>${nationChoiceText(n.id,mapId)}</small></span></button>`).join('');showMap();
  document.querySelectorAll('[data-nation]').forEach(b=>b.onclick=async()=>{const previousLeaders=lastLeaders();stopTuto();setActiveMap(newGameMap(mapId)); /* V19 : super-continent des nouvelles parties = avec les Terres sauvages */try{localStorage.setItem(LAST_MAP_KEY,mapId);}catch{}setState(applyBoosts(createRealtimeGame({map,playerNationId:b.dataset.nation,previousLeaders,seed:'arken-'+Date.now().toString(36),difficulty:level,gameLength}))); /* V17.9 : toujours en temps réel (le tour par tour n'est plus jouable) */rememberLeaders(state);markNewGame(state);$('#nationDialog').close();save();recordGameStarted(profile);saveMyProfile();
    // V17.7 : plus de publicité au début de la partie (cahier V17 §10.2) : V21 : la pub imposée ne part que quand le joueur touche Recruter / Construire, 10 min de jeu après le début de la partie (ui/ad-ui.js).
    setSelected(null);setMoveSource(null);setScale(1);setTx(0);setTy(0);updateLabelScale();if(aiGoldPct(state))toast(`Niveau Difficile : les IA reçoivent +${aiGoldPct(state)} % d’or sur leurs revenus.`);showGame();
      await showIntro();tutorial('identity','Vous dirigez '+nation(state.playerNationId).name,TUTORIAL_GUIDE[0].text.replace('{nation}',nation(state.playerNationId).name));
      tutorial('map','Votre carte stratégique',TUTORIAL_GUIDE[1].text);
      if(map.landOnly)tutorial('continent',CONTINENT_GUIDE.title,CONTINENT_GUIDE.text);if(map.guardians)tutorial('supercarte',SUPERMAP_GUIDE.title,SUPERMAP_GUIDE.text);}); /* V22 : bulle de la super-carte */ // V18 : première partie sur le super-continent
  $('#nationDialog').showModal();
}
export function setup(){const raw=load(),saved=resumableSave(raw);$('#continueGame').hidden=!saved;showSaveNotice(raw);setActiveScreen(document,'welcome');updateTutoEntry();tutorialGate(Boolean(raw));}

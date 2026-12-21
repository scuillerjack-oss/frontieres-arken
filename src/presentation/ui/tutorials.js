// Interface — bulles d'explication (2 premières parties) et tutoriel du temps réel (V17.9, rejouable).

import { hintsActive } from '../../domain/profile.js';
import { province } from './base.js';
import { setActiveMap, tutoMap } from '../../map/maps.js'; // V20 : le tutoriel se joue sur sa mini-carte
import { decodeRealtimeSave } from '../../persistence/save-codec.js';
import {
  TUTORIAL_CHAPTERS, TUTORIAL_STEPS, TUTORIAL_TIPS, TUTO_LAST_REQUIRED, TUTO_REQUIRED, alliedWithAlly, bubblePlacement, chapterLength, startsNewChapter, clearTutorial, createTutorialState, currentTarget, isTutorial, loadTutorial, markTutorialDoneVersion,
  markTutorialOffered, tutorialAdvance, tutorialHint, tutorialOffered, tutorialPausesAt, tutorialRequired, tutorialSetup, tutorialStepView, tutorialUpdatedSinceDone, tutorialWaitDone, TUTO_ALLY
} from '../tutorial.js';
import { proposalsToAnswer } from '../../domain/game-engine.js';
import { SAVE_KEY } from '../guide-input.js';
import { soloVictoryText } from '../../domain/victory-texts.js'; // V22
import { $, toast } from './base.js';
import { eventPopup } from './event-popups.js';
import { showGame, showWelcome } from './game-flow.js';
import { glideTo, render, setScale, setTx, setTy, updateLabelScale } from './map-view.js';
import { hydrateState, moveSource, profile, save, selected, setMoveSource, setSelected, setState, state } from './session.js';
import { pauseRealtime } from './realtime-ui.js';
import { troopTapOptions } from './province-sheet.js';

export let tutorialShown = new Set();
// V14.4 (Jack) : bulles d'explication seulement pendant les 2 premières vraies parties (compteur du profil), sauf si le
// joueur les redemande (Paramètres → « Revoir les conseils »). Le tutoriel reste rejouable depuis l'accueil et ⚙.
export function hintsOn(){return hintsActive(profile)||Boolean(state?.tutorial?.forced);}
export function tutorial(id,title,text) {
  if (tutoStep!==null) return; // jamais pendant le tutoriel
  if (!state?.settings?.hints || !hintsOn() || state.tutorial.seen.includes(id)) return;
  // V17.9 : au plus 2 bulles par mois de jeu (au tour par tour : par tour).
  const period=state.mode==='realtime'?Math.ceil((Number(state.day)||1)/30):state.turn;
  if(state.tutorial.turn!==period){state.tutorial.turn=period;state.tutorial.shown=[];}
  state.tutorial.shown||=[];if(state.tutorial.shown.length>=2)return;
  state.tutorial.shown.push(id);tutorialShown.add(id);state.tutorial.seen.push(id);state.tutorial.stage=(state.tutorial.stage||0)+1;save();
  $('#tutorialTitle').textContent=title; $('#tutorialText').textContent=text; $('#tutorialBubble').hidden=false;placeTutorial();
  return true;
}
// V18.3 : les étapes de lecture retirées du tutoriel sont des bulles contextuelles, montrées UNE fois, quand la situation arrive
// (tutorial() retient les bulles vues et respecte les 2 premières parties / 2 bulles par mois). true = bulle affichée.
// V20 : même format que le tutoriel — une phrase + le point sur l'élément concerné (`target`, s'il est à l'écran).
let tipEl=null,tipTimer=0;
// V22 : « La fin de la partie » lit la carte jouée (super-carte : île des Gardiens comprise).
export function tip(id){const t=TUTORIAL_TIPS[id];if(!t)return false;const shown=tutorial(`tip-${id}`,t.title,id==='fin'&&map?.guardians?soloVictoryText(map,state):t.text)===true;
  if(shown&&t.target){const el=document.querySelector(t.target);if(el&&el.getClientRects().length){tipEl?.classList.remove('tuto-target');tipEl=el;el.classList.add('tuto-target');clearTimeout(tipTimer);tipTimer=setTimeout(()=>{tipEl?.classList.remove('tuto-target');tipEl=null;},8000);}}
  return shown;}
/** V20 (relecture) : la bulle fermée (« Compris »), le point de la bulle contextuelle disparaît aussitôt. */
export function clearTipTarget(){clearTimeout(tipTimer);tipEl?.classList.remove('tuto-target');tipEl=null;}
{const ok=document.getElementById('tutorialOk');ok?.addEventListener('click',clearTipTarget);
  const b=document.getElementById('tutorialBubble');if(b&&typeof MutationObserver==='function')new MutationObserver(()=>{if(b.hidden)clearTipTarget();}).observe(b,{attributes:true,attributeFilter:['hidden']});}
// V11 (testeur V10) : la bulle du tutoriel ne doit jamais couvrir les boutons de la fiche de province.
// Fiche ouverte → la bulle passe en haut de l'écran, sous la barre d'état du jeu ; sinon elle reste en bas.
// V17.18.1 (équipe V17.18) : bandeau de déplacement / « Rediriger » / sélection multiple affiché → la bulle passe JUSTE SOUS le
// bandeau (elle le cachait en partie au premier lancement). Recalculée à chaque apparition / disparition du bandeau.
export function placeTutorial(){const bubble=$('#tutorialBubble');if(!bubble)return;const banner=$('#moveBanner'),under=banner&&!banner.hidden&&!bubble.hidden;
  bubble.classList.toggle('top',!under&&!$('#provinceSheet').hidden);bubble.classList.toggle('below-banner',Boolean(under));
  if(under){const r=banner.getBoundingClientRect();bubble.style.setProperty('--below',`${Math.round(r.bottom+8)}px`);}else bubble.style.removeProperty('--below');}
{const banner=document.getElementById('moveBanner'),bubble=document.getElementById('tutorialBubble');
  if(banner&&typeof MutationObserver==='function'){const mo=new MutationObserver(()=>placeTutorial());mo.observe(banner,{attributes:true,attributeFilter:['hidden']});if(bubble)mo.observe(bubble,{attributes:true,attributeFilter:['hidden']});}}
// --- V20 : tutoriel jouable sur sa mini-carte (docs/V20-tutoriel-carte-cahier-des-charges.md) ----------------------------
// La bulle #miniTuto (une phrase), le POINT PULSANT #tutoDot posé sur ce qu'il faut toucher, le VOILE #tutoShade qui assombrit
// le reste de l'écran (seul l'élément visé est touchable : un toucher ailleurs ne fait rien), et la CAMÉRA qui glisse toute
// seule vers les provinces de l'étape (glideTo). Les trois passent dans la « couche du dessus » (popover), déplacés dans la
// fenêtre ouverte s'il y en a une (une fenêtre modale rend inerte tout ce qui est hors d'elle).
export function raiseMiniTuto(){const box=$('#miniTuto');if(tutoStep===null||chapterScreen||!box.showPopover)return;const host=[...document.querySelectorAll('dialog[open]')].at(-1)||document.body;
  for(const el of [$('#tutoShade'),$('#tutoDot'),box]){if(!el)continue;try{if(el.matches(':popover-open'))el.hidePopover();if(el.parentElement!==host)host.append(el);if(el===box||!el.hidden)el.showPopover();}catch{}}}
export let tutoStep=null,tutoTimer=0,tutoTargetEl=null;
let chapterScreen=false,tutoItem=null,glided='',doneText='',doneUntil=0;
const seenInfos=()=>state?.tutorialRun?.infos||[];
function tutoVisible(sel){const el=document.querySelector(sel);if(!el||!el.getClientRects().length)return false;const r=el.getBoundingClientRect();if(r.width<1||r.height<1)return false;
  const top=[...document.querySelectorAll('dialog[open]')].at(-1);return top?top.contains(el):!el.closest('dialog');}
/** Zone de la carte que la bulle ne cache pas (repère du cadre #viewport), pour la caméra. */
function freeArea(){const f=$('#viewport').getBoundingClientRect(),box=$('#miniTuto'),b=box.hidden?null:box.getBoundingClientRect(),bottomBar=48;
  if(!b||b.height<1)return{x:20,y:20,width:f.width-40,height:f.height-40-bottomBar};
  if(b.top+b.height/2<f.top+f.height/2){const y=Math.max(20,b.bottom-f.top+16);return{x:20,y,width:f.width-40,height:Math.max(80,f.height-y-bottomBar)};}
  return{x:20,y:20,width:f.width-40,height:Math.max(80,b.top-f.top-36)};}
/** Point du repère de la carte → point de l'écran, lu sur le polygone de la province (zoom, translation, copies). */
function provincePoint(id){const poly=document.querySelector(`#mapBase [data-id="${id}"] .area`);if(!poly)return null;const bb=poly.getBBox(),r=poly.getBoundingClientRect(),a=province(id).markerAnchor;
  if(!bb.width||!bb.height)return null;return{x:r.left+(a.x-bb.x)/bb.width*r.width,y:r.top+(a.y-bb.y)/bb.height*r.height};}
function inFree(pt){if(!pt)return false;const f=$('#viewport').getBoundingClientRect(),a=freeArea();return pt.x>f.left+a.x&&pt.x<f.left+a.x+a.width&&pt.y>f.top+a.y&&pt.y<f.top+a.y+a.height;}
/** La caméra glisse vers les provinces de l'étape (une fois en arrivant), puis vers la province à toucher si elle sort du cadre. */
function tutoCamera(v,item){if(document.querySelector('dialog[open]'))return;
  const key=`${tutoStep}:`;if(!glided.startsWith(key)&&v.focus?.length){glided=`${key}focus`;glideTo(v.focus,freeArea());return;}
  const id=item?.province||item?.badge;if(!id||glided===`${key}${id}`)return;
  if(!inFree(provincePoint(id))){glided=`${key}${id}`;glideTo(moveSource&&moveSource!==id?[moveSource,id]:[id],freeArea());}}
/** Voile et point : le point au centre de la cible (le repère de la province pour la carte) ; une info est seulement entourée. */
function placeMarks(el,item){const dot=$('#tutoDot'),shade=$('#tutoShade');if(!dot||!shade)return;
  if(!el){dot.hidden=true;shade.hidden=true;for(const x of [dot,shade])try{if(x.matches(':popover-open'))x.hidePopover();}catch{}return;}
  const r=el.getBoundingClientRect(),id=item?.province,pt=id&&el.closest('svg')?provincePoint(id):null,cx=pt?pt.x:r.left+r.width/2,cy=pt?pt.y:r.top+r.height/2;
  const w=pt?120:r.width+14,h=pt?120:r.height+14;
  Object.assign(shade.style,{left:`${Math.round(cx-w/2)}px`,top:`${Math.round(cy-h/2)}px`,width:`${Math.round(w)}px`,height:`${Math.round(h)}px`,borderRadius:pt?'50%':'14px'});
  shade.classList.toggle('info',Boolean(item?.info));shade.hidden=false;
  Object.assign(dot.style,{left:`${Math.round(cx)}px`,top:`${Math.round(cy)}px`});dot.hidden=Boolean(item?.info);
  for(const x of [shade,dot])try{if(!x.hidden&&!x.matches(':popover-open')){raiseMiniTuto();break;}}catch{}}
export function refreshTuto(){
  if(tutoStep===null||!state||chapterScreen)return;
  if(tutorialWaitDone(tutoStep,state)){const done=TUTORIAL_STEPS[tutoStep].done;if(done)flashSuccess(done);return setTutoStep(tutoStep+1);} // ce qu'on attendait est arrivé
  const v=tutorialStepView(tutoStep,state),box=$('#miniTuto');
  if(v.setup==='propose-alliance')keepProposal();
  let item=currentTarget(v.targets,tutoVisible,seenInfos());
  const topDialog=[...document.querySelectorAll('dialog[open]')].at(-1);
  let el=item?document.querySelector(item.sel):null;
  // Une fenêtre restée ouverte cache ce qu'il faut toucher : on montre sa croix ✕.
  if(!el&&topDialog&&(v.targets||[]).length){el=topDialog.querySelector('.close[data-close]');item=el?{sel:null,text:'Fermez cette fenêtre ✕.'}:null;}
  tutoItem=item;
  tutoCamera(v,item);
  if(el!==tutoTargetEl){tutoTargetEl?.classList.remove('tuto-target','tuto-info');tutoTargetEl=el;if(el&&!el.closest('svg'))el.scrollIntoView?.({block:item?.info?'center':'nearest'});}
  el?.classList.add('tuto-target');el?.classList.toggle('tuto-info',Boolean(item?.info));
  const text=item?.text||v.text,next=item?.info&&!v.on.includes('ok')?'Suivant ›':v.next;
  if($('#miniTutoText').textContent!==text)$('#miniTutoText').textContent=text;
  $('#miniTutoNext').textContent=next||'Passer ›';$('#miniTutoNext').classList.toggle('secondary',!next);
  const goal=$('#miniTutoGoal'),showDone=Date.now()<doneUntil;goal.hidden=!showDone;if(showDone&&goal.textContent!==`✓ ${doneText}`)goal.textContent=`✓ ${doneText}`;
  const onMap=Boolean(el?.closest('svg')),place=onMap?'top':el?bubblePlacement(el.getBoundingClientRect(),innerHeight):'top';
  box.classList.toggle('bottom',place==='bottom');
  placeMarks(el,item);
}
function showTuto(){
  const box=$('#miniTuto');if(tutoStep===null)return;const v=tutorialStepView(tutoStep,state);
  $('#miniTutoTitle').textContent=`${v.progress} · ${v.title}`;$('#miniTutoText').textContent=v.text;
  $('#miniTutoMission').textContent=`🎯 ${v.mission}`;
  $('#miniTutoSkip').textContent='Quitter';
  box.classList.add('tuto-full');box.hidden=false;$('#tutorialBubble').hidden=true;raiseMiniTuto();
  refreshTuto();
}
let lastShown=null;
function setTutoStep(i,{fromResume=false}={}){
  if(i>=TUTORIAL_STEPS.length)return finishTutorial();
  if(startsNewChapter(i)&&!fromResume)return chapterDone(i);
  document.querySelectorAll('.tuto-done').forEach(x=>x.classList.remove('tuto-done'));tutoStep=i;glided='';
  if(tutorialPausesAt(i))pauseRealtime(); // en pause pendant les explications
  // La fiche ouverte se ferme, sauf si l'étape suivante commence dedans (ex. : toucher la terre sauvage, puis « Attaquer »).
  const keepSheet=selected&&(TUTORIAL_STEPS[i].targets||[]).some(x=>String(x.sel||x).includes(`data-province="${selected}"`));
  if(!$('#provinceSheet').hidden&&!keepSheet){$('#provinceSheet').hidden=true;setSelected(null);placeTutorial();render();}
  if(tutorialSetup(i,state))render(); // action du scénario (garnison réglée, proposition d'alliance)
  state.tutorialRun={...(state.tutorialRun||{}),step:i};save();
  if(lastShown!==i){lastShown=i;showTuto();}
  if(TUTORIAL_STEPS[i].setup==='propose-alliance')openProposal();
}
/**
 * Chapitre 6 : la proposition de Roc-Épine attend dans Échanges (V19.3 : ligne « À répondre », Oui / Non) ; le point montre
 * « Échanges », puis « Oui ». Refusée, elle revient (le tutoriel ne se bloque jamais).
 */
function openProposal(){refreshTuto();}
function keepProposal(){if(alliedWithAlly(state))return;
  if(!proposalsToAnswer(state,state.playerNationId).some(p=>p.from===TUTO_ALLY)&&tutorialSetup(tutoStep,state)){save();if($('#talkDialog')?.open)$('#talkBtn')?.click();}}
/** Geste réel du joueur (émis par l'interface) : fait avancer l'étape s'il est celui qu'elle attend. */
export function tuto(event){
  if(tutoStep===null||!state||chapterScreen)return;const hint=tutorialHint(tutoStep,event);if(hint)toast(hint);
  const done=TUTORIAL_STEPS[tutoStep].done,next=tutorialAdvance(tutoStep,event,state);if(next===tutoStep)return;if(event!=='ok')flashSuccess(done);if(next===null)return finishTutorial();setTutoStep(next);
}
/** ✓ quand le joueur a réussi le geste demandé, avec son « pourquoi » (une demi-phrase), affiché quelques secondes. */
let successTimer=0;
function flashSuccess(text=''){const box=$('#miniTuto');box.classList.remove('tuto-success');void box.offsetWidth;box.classList.add('tuto-success');clearTimeout(successTimer);successTimer=setTimeout(()=>box.classList.remove('tuto-success'),1100);
  if(text){doneText=text;doneUntil=Date.now()+3500;}}
/**
 * Fin d'un chapitre (avant la première étape du suivant `i`). Le temps s'arrête, la progression est gardée.
 * Fin du dernier chapitre obligatoire (4) : le tutoriel compte comme TERMINÉ ; « Jouer une vraie partie » ou « Chapitre 5 › ».
 */
async function chapterDone(i){
  const done=TUTORIAL_STEPS[i-1].chapter,next=TUTORIAL_CHAPTERS[done+1],last=done===TUTO_LAST_REQUIRED;
  pauseRealtime();tutoStep=i;lastShown=null;chapterScreen=true;state.tutorialRun={...(state.tutorialRun||{}),step:i};save();
  const box=$('#miniTuto');try{if(box.matches?.(':popover-open'))box.hidePopover();}catch{}box.classList.remove('tuto-full');box.hidden=true;
  tutoTargetEl?.classList.remove('tuto-target','tuto-info');tutoTargetEl=null;placeMarks(null);
  if(last)markDoneIfEarned();
  const total=TUTORIAL_CHAPTERS.length,bar=`<div class="tuto-progress" aria-label="Chapitre ${done+1} sur ${total}">${TUTORIAL_CHAPTERS.map((c,k)=>`<i class="${k<=done?'on':''}"></i>`).join('')}</div>`;
  const answer=await eventPopup({kicker:`CHAPITRE ${done+1}/${total} TERMINÉ`,title:`✓ ${TUTORIAL_CHAPTERS[done].title}`,cls:'proposal tuto-chapter',
    html:last?`${bar}<p>Vous savez jouer : à vous une vraie partie !</p><p class="help-intro">Facultatif : chapitre ${done+2} « ${next.title} ». Rejouable depuis l’accueil 🎓.</p>`
      :`${bar}<p>Prochain : <b>${next.title}</b>.</p><p>🎯 ${next.mission}.</p>`,
    buttons:last?[{label:'Jouer une vraie partie',value:'play'},{label:`Chapitre ${done+2} ›`,value:'next',primary:true}]:[{label:'Plus tard',value:'later'},{label:'Continuer ›',value:'next',primary:true}]});
  chapterScreen=false;if(tutoStep!==i||!state)return; // tutoriel quitté entre-temps
  if(answer==='next'){setTutoStep(i,{fromResume:true});return;}
  if(last)return finishTutorial();
  quitTutorial();
}
// V20 : seul l'élément visé est touchable — un toucher ailleurs ne fait rien (la bulle, ✕ et « Annuler » restent touchables).
const ALWAYS=['#miniTuto','#rtPause','.close[data-close]','#cancelMove','#cancelConfirmation','#groupNo','#toastArea','#tutoDot'];
function guardTouch(event){
  if(tutoStep===null||chapterScreen||!document.body.classList.contains('tutorial-on'))return;
  const t=event.target;if(!(t instanceof Element)||ALWAYS.some(sel=>t.closest(sel)))return;
  if(t.closest('dialog#eventDialog')&&!tutoTargetEl?.closest?.('#eventDialog'))return; // fenêtres d'événement : toujours répondables
  const el=tutoTargetEl;
  if(el&&!tutoItem?.info&&(el.contains(t)||document.elementsFromPoint(event.clientX,event.clientY).some(n=>el.contains(n))))return;
  event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
  const dot=$('#tutoDot');if(dot&&!dot.hidden){dot.classList.remove('nudge');void dot.offsetWidth;dot.classList.add('nudge');}
}
document.addEventListener('click',guardTouch,true);
function tutoRunning(){document.body.classList.add('tutorial-on');clearInterval(tutoTimer);tutoTimer=setInterval(refreshTuto,300);lastShown=tutoStep;showTuto();
  if(TUTORIAL_STEPS[tutoStep]?.setup==='propose-alliance'){tutorialSetup(tutoStep,state);openProposal();}}
export function stopTuto(){tutoStep=null;lastShown=null;chapterScreen=false;for(const id of ['#miniTuto','#tutoDot','#tutoShade']){const el=$(id);if(el&&el.parentElement!==document.body)document.body.append(el);}clearInterval(tutoTimer);tutoTimer=0;
  tutoTargetEl?.classList.remove('tuto-target','tuto-info');tutoTargetEl=null;tutoItem=null;placeMarks(null);document.body.classList.remove('tutorial-on');const box=$('#miniTuto');box.classList.remove('tuto-full','bottom');
  $('#miniTutoGoal').hidden=true;$('#miniTutoNext').classList.remove('secondary');try{if(box.matches?.(':popover-open'))box.hidePopover();
  }catch{}box.hidden=true;}
const decodeTuto=text=>decodeRealtimeSave(text).state;
/** Démarre (ou reprend) le tutoriel. La vraie partie n'est ni lue ni écrite : elle reste sous SAVE_KEY. */
export async function startTutorial({resume=false,chapter=0}={}){
  const was=tutorialOfferState();markTutorialOffered(undefined,was==='termine'||was===TUTO_REQUIRED?was:'propose'); // l'obligation reste jusqu'à la fin
  stopTuto();closeAllDialogs();
  if(state&&!isTutorial(state))save(); // la vraie partie en cours (⚙ → Tutoriel) est écrite AVANT d'être remplacée en mémoire
  const saved=resume?loadTutorial(decodeTuto):null;
  setActiveMap(tutoMap); // V20 : la mini-carte du tutoriel
  troopTapOptions.inTutorial='troops'; // V19.4 : la pastille ouvre la fiche « Troupes » (chapitre « Bouger »)
  setState(saved?hydrateState(saved):createTutorialState({chapter}));if(!state)setState(createTutorialState({chapter}));
  setSelected(null);setMoveSource(null);setScale(1);setTx(0);setTy(0);updateLabelScale();$('#moveBanner').hidden=true;$('#provinceSheet').hidden=true;save();showGame();
  tutoStep=Math.max(0,Math.min(TUTORIAL_STEPS.length-1,Number(state.tutorialRun?.step)||0));glided='';tutoRunning();
}
const tutorialOfferState=()=>{try{return localStorage.getItem('frontieres-arken-tutoriel-propose');}catch{return null;}};
function closeAllDialogs(){for(const d of document.querySelectorAll('dialog[open]'))d.close();}
/** « Quitter » : la partie de tutoriel est gardée (on la reprend depuis l'accueil) ; retour à l'accueil. */
export function quitTutorial(){if(tutoStep===null)return;pauseRealtime();save();stopTuto();closeAllDialogs();showWelcome();toast('Tutoriel en pause : « Reprendre le tutoriel » sur l’accueil.');}
/**
 * Le tutoriel ne compte comme TERMINÉ que si cette partie d'entraînement a commencé au chapitre 1 (ou s'il l'était déjà) :
 * un chapitre joué seul depuis le menu ne lève jamais l'obligation du premier lancement.
 */
export const earnsCompletion=(run,offerState)=>offerState==='termine'||Number(run?.chapter??0)===0;
function markDoneIfEarned(){if(!earnsCompletion(state?.tutorialRun,tutorialOfferState()))return false;markTutorialOffered(undefined,'termine');markTutorialDoneVersion();return true;}
function finishTutorial(){markDoneIfEarned();stopTuto();closeAllDialogs();clearTutorial();setState(null);showWelcome();toast(hasRealSave()?'Tutoriel terminé ! Votre partie vous attend.':'Tutoriel terminé ! À vous de jouer : « Nouvelle partie ».');}
const hasRealSave=()=>{try{return Boolean(localStorage.getItem(SAVE_KEY));}catch{return false;}};
/** « Suivant › » : info entourée lue (montrée une seule fois), bouton de l'étape (ok), ou « Passer › » si l'on est bloqué. */
export function tutoNext(){if(tutoStep===null)return;
  const v=tutorialStepView(tutoStep,state);
  if(tutoItem?.info&&!v.on.includes('ok')){state.tutorialRun={...(state.tutorialRun||{}),infos:[...seenInfos(),tutoItem.info]};save();refreshTuto();return;}
  if(v.on.includes('ok'))return tuto('ok');
  if(tutoStep>=TUTORIAL_STEPS.length-1)return finishTutorial();setTutoStep(tutoStep+1);}
/**
 * Premier lancement (jamais proposé, aucune vraie partie) → le tutoriel démarre tout seul, et « Nouvelle partie » le reprend tant
 * que les chapitres 1 à 4 ne sont pas finis (requireTutorialFirst). Un joueur qui avait déjà une partie se le voit proposer, une fois.
 */
export function tutorialGate(hasRealGame){if(!tutorialRequired(undefined,hasRealGame))return offerTutorial();markTutorialOffered(undefined,TUTO_REQUIRED);
  startTutorial({resume:true});toast('Bienvenue ! La première fois, un court tutoriel vous apprend à jouer.');}
export function requireTutorialFirst(){if(tutorialOfferState()!==TUTO_REQUIRED)return false;startTutorial({resume:true});toast('Terminez d’abord le tutoriel : il est obligatoire la première fois.');return true;}
export async function offerTutorial(){if(tutorialOffered())return;markTutorialOffered();
  const answer=await eventPopup({kicker:'PREMIER LANCEMENT',title:'🎓 Un tutoriel pour commencer ?',cls:'proposal tuto-offer',
    html:'<p>Une mini-carte d’entraînement : vous jouez, un point vous montre où toucher.</p><p class="help-intro">Facultatif, rejouable depuis l’accueil ou ⚙, sans toucher à votre partie.</p>',
    buttons:[{label:'Passer',value:false},{label:'Jouer le tutoriel',value:true,primary:true}]});
  if(answer)startTutorial();}
/** « 🎓 Tutoriel » (accueil, ⚙) : reprendre où on en était, ou rejouer n'importe quel chapitre. */
export async function openTutorialMenu(){
  const saved=Boolean(loadTutorial(decodeTuto)),required=tutorialOfferState()===TUTO_REQUIRED; // obligatoire : reprendre ou chapitre 1 seulement
  const buttons=[...(saved?[{label:'▶ Reprendre où j’en étais',value:'resume',primary:true}]:[]),
    ...TUTORIAL_CHAPTERS.slice(0,required?1:undefined).map((c,k)=>({label:`${k+1}. ${c.title}${c.required?'':' (facultatif)'}`,value:k,primary:!saved&&k===0}))];
  const v=await eventPopup({kicker:'TUTORIEL',title:'🎓 Apprendre en jouant',cls:'proposal tuto-menu',
    html:`<p>${TUTORIAL_CHAPTERS.length} chapitres d’une minute, sur une mini-carte. Votre vraie partie n’est pas touchée.</p>`,buttons});
  if(v==='resume')return startTutorial({resume:true});
  if(Number.isInteger(v))return startTutorial({chapter:v});
}
export function updateTutoEntry(){const b=$('#welcomeTutorial');if(b)b.innerHTML=loadTutorial(decodeTuto)?'<span aria-hidden="true">🎓</span> Reprendre le tutoriel':tutorialUpdatedSinceDone()?'<span aria-hidden="true">🎓</span> Tutoriel (nouveau)':'<span aria-hidden="true">🎓</span> Tutoriel';}

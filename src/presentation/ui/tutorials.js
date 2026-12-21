// Interface — bulles d'explication (2 premières parties) et tutoriel du temps réel (V17.9, rejouable).

import { hintsActive } from '../../domain/profile.js';
import { ISLANDS_MAP_ID, map, setActiveMap } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)
import { decodeRealtimeSave } from '../../persistence/save-codec.js';
import {
  TUTORIAL_CHAPTERS, TUTORIAL_STEPS, TUTORIAL_TIPS, TUTO_LAST_REQUIRED, TUTO_REQUIRED, bubblePlacement, chapterLength, startsNewChapter, clearTutorial, createTutorialState, firstVisibleTarget, isTutorial, loadTutorial, markTutorialDoneVersion,
  markTutorialOffered, tutorialAdvance, tutorialHint, tutorialOffered, tutorialPausesAt, tutorialRequired, tutorialStepView, tutorialUpdatedSinceDone, tutorialWaitDone
} from '../tutorial.js';
import { SAVE_KEY } from '../guide-input.js';
import { allianceVictoryText, soloVictoryText, timeLimitText } from '../../domain/victory-texts.js';
import { $, toast } from './base.js';
import { eventPopup } from './event-popups.js';
import { showGame, showWelcome } from './game-flow.js';
import { focusProvince, render, setScale, setTx, setTy, updateLabelScale } from './map-view.js';
import { hydrateState, moveSource, profile, save, setMoveSource, setSelected, setState, state } from './session.js';
import { pauseRealtime } from './realtime-ui.js';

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
// V22 : « La fin de la partie » lit la carte jouée (super-carte : 30 ans, île des Gardiens).
export function tip(id){const t=TUTORIAL_TIPS[id];if(!t)return false;const text=id==='fin'&&map?.guardians?`${soloVictoryText(map,state)} ${allianceVictoryText(map,state)} ${timeLimitText({playTime:true,map,state})}`:t.text;return tutorial(`tip-${id}`,t.title,text)===true;}
// V11 (testeur V10) : la bulle du tutoriel ne doit jamais couvrir les boutons de la fiche de province.
// Fiche ouverte → la bulle passe en haut de l'écran, sous la barre d'état du jeu ; sinon elle reste en bas.
// V17.18.1 (équipe V17.18) : bandeau de déplacement / « Rediriger » / sélection multiple affiché → la bulle passe JUSTE SOUS le
// bandeau (elle le cachait en partie au premier lancement). Recalculée à chaque apparition / disparition du bandeau.
export function placeTutorial(){const bubble=$('#tutorialBubble');if(!bubble)return;const banner=$('#moveBanner'),under=banner&&!banner.hidden&&!bubble.hidden;
  bubble.classList.toggle('top',!under&&!$('#provinceSheet').hidden);bubble.classList.toggle('below-banner',Boolean(under));
  if(under){const r=banner.getBoundingClientRect();bubble.style.setProperty('--below',`${Math.round(r.bottom+8)}px`);}else bubble.style.removeProperty('--below');}
{const banner=document.getElementById('moveBanner'),bubble=document.getElementById('tutorialBubble');
  if(banner&&typeof MutationObserver==='function'){const mo=new MutationObserver(()=>placeTutorial());mo.observe(banner,{attributes:true,attributeFilter:['hidden']});if(bubble)mo.observe(bubble,{attributes:true,attributeFilter:['hidden']});}}
// La bulle du tutoriel (#miniTuto) passe dans la « couche du dessus » (popover) et y est remise à chaque fenêtre ouverte :
// une fenêtre modale rend inerte tout ce qui est hors d'elle — la bulle est donc DÉPLACÉE dans la fenêtre du dessus (puis
// remise dans la page) : « Quitter » et « Suivant » restent toujours touchables.
export function raiseMiniTuto(){const box=$('#miniTuto');if(tutoStep===null||chapterScreen||!box.showPopover)return;const host=[...document.querySelectorAll('dialog[open]')].at(-1)||document.body;
  try{if(box.matches(':popover-open'))box.hidePopover();if(box.parentElement!==host)host.append(box);box.showPopover();}catch{}}
// --- V17.9 : tutoriel du temps réel, rejouable (V17.17 : obligatoire au premier lancement) ---------------------------
// Une partie d'entraînement à part (scénario fixe, vrai moteur, src/presentation/tutorial.js). La bulle #miniTuto :
// titre, explication, objectif, « Quitter » et « Suivant › » (passer une étape si on est bloqué). Ce qu'il faut toucher
// est surligné (classe tuto-target), et la bulle se place à l'opposé de la cible pour ne jamais la cacher.
// Le temps est en pause pendant les explications ; les étapes « regarder » le laissent tourner jusqu'à ce que ce qu'on
// attend soit arrivé dans la partie (armée qui avance, bataille finie, réponse), puis il s'arrête de lui-même.
export let tutoStep=null,tutoTimer=0,tutoTargetEl=null,tutoFocused=null,tutoDestFocused=null;
let chapterScreen=false; // V18.3 : écran « Chapitre terminé » ouvert (la bulle est cachée, rien n'est surligné)
function tutoVisible(sel){const el=document.querySelector(sel);if(!el||!el.getClientRects().length)return false;const top=[...document.querySelectorAll('dialog[open]')].at(-1);return top?top.contains(el):!el.closest('dialog');}
export function refreshTuto(){
  if(tutoStep===null||!state||chapterScreen)return;
  if(tutorialWaitDone(tutoStep,state))return setTutoStep(tutoStep+1); // étape « regarder » finie : la suite, en pause
  const v=tutorialStepView(tutoStep,state),box=$('#miniTuto');
  const sel=firstVisibleTarget(v.targets,tutoVisible);
  // V18.0.1 (parcours Chrome) : une fenêtre restée ouverte d'une étape précédente (fiche de bataille…) cache ce qu'il faut
  // toucher, et la bulle couvrait sa croix : on surligne alors la croix ✕ de la fenêtre (la bulle se place à l'opposé).
  const topDialog=[...document.querySelectorAll('dialog[open]')].at(-1);
  const el=sel?document.querySelector(sel):(topDialog&&(v.targets||[]).length?topDialog.querySelector('.close[data-close]'):null);
  // Cible de la carte hors de l'écran (ou sous la bulle) : la carte se centre sur sa province (une fois par étape, dès
  // qu'aucune fenêtre n'est ouverte).
  const prov=(v.targets||[]).map(t=>t.match(/^\[data-id="(p\d\d)"\]$/)?.[1]).filter(Boolean).at(-1);
  if(prov&&tutoFocused!==tutoStep&&!moveSource&&!document.querySelector('dialog[open]')){tutoFocused=tutoStep;
    const probe=el?.closest('svg')?el:document.querySelector(`[data-id="${prov}"] .area`),r=probe?.getBoundingClientRect(),f=$('#viewport').getBoundingClientRect(),b=box.hidden?null:box.getBoundingClientRect();
    const cx=r?r.left+r.width/2:0,cy=r?r.top+r.height/2:0,hit=r?document.elementFromPoint(cx,cy):null,under=(b&&cx>b.left&&cx<b.right&&cy>b.top&&cy<b.bottom)||Boolean(hit&&probe&&!probe.contains(hit)&&!hit.closest('#map')); // sous la bulle ou sous un bouton (date…)
    if(!r||under||cx<f.left+30||cx>f.right-30||cy<f.top+30||cy>f.bottom-30){focusProvince(prov);updateLabelScale();}}
  // Pendant le choix d'une destination : la destination demandée hors de l'écran → la carte s'y centre (une fois par étape).
  const dest=(v.targets||[]).map(t=>t.match(/destination\[data-id="(p\d\d)"\]/)?.[1]).filter(Boolean)[0];
  if(dest&&moveSource&&tutoDestFocused!==tutoStep&&!document.querySelector('dialog[open]')){tutoDestFocused=tutoStep;
    const r=document.querySelector(`#mapBase [data-id="${dest}"] .area`)?.getBoundingClientRect(),f=$('#viewport').getBoundingClientRect(),cx=r?r.left+r.width/2:0,cy=r?r.top+r.height/2:0;
    if(!r||cx<f.left+30||cx>f.right-30||cy<f.top+30||cy>f.bottom-30){focusProvince(dest);updateLabelScale();}}
  if(el!==tutoTargetEl){tutoTargetEl?.classList.remove('tuto-target');tutoTargetEl=el;if(el){el.classList.add('tuto-target');if(!el.closest('svg'))el.scrollIntoView?.({block:'nearest'});}}
  else el?.classList.add('tuto-target'); // la carte est redessinée chaque jour : on remet la classe
  const place=el?bubblePlacement(el.getBoundingClientRect(),innerHeight):(moveSource?'bottom':'top');
  box.classList.toggle('bottom',place==='bottom');
}
function showTuto(){
  const box=$('#miniTuto');if(tutoStep===null)return;const v=tutorialStepView(tutoStep,state);
  $('#miniTutoTitle').textContent=`${v.progress} · ${v.title}`;$('#miniTutoText').textContent=v.text;
  $('#miniTutoMission').textContent=`🎯 ${v.mission}`; // V18.3 : la mission du chapitre reste sous les yeux
  const goal=$('#miniTutoGoal');goal.hidden=!v.goal;goal.textContent=v.goal?`👉 ${v.goal}`:'';
  $('#miniTutoSkip').textContent='Quitter';$('#miniTutoNext').textContent=v.next||'Passer l’étape ›';$('#miniTutoNext').classList.toggle('secondary',!v.next);
  box.classList.add('tuto-full');box.hidden=false;$('#tutorialBubble').hidden=true;raiseMiniTuto();
  refreshTuto();
}
let lastShown=null;
function setTutoStep(i,{fromResume=false}={}){
  if(i>=TUTORIAL_STEPS.length)return finishTutorial();
  if(startsNewChapter(i)&&!fromResume)return chapterDone(i); // V18.3 : un chapitre fini → écran « Chapitre terminé »
  document.querySelectorAll('.tuto-done').forEach(x=>x.classList.remove('tuto-done'));tutoStep=i;tutoFocused=null;
  if(tutorialPausesAt(i))pauseRealtime(); // en pause pendant les explications
  // Chaque étape commence fiche fermée : la bulle est alors large et montre toute l'explication (la fiche se rouvre en touchant la province).
  if(!$('#provinceSheet').hidden){$('#provinceSheet').hidden=true;setSelected(null);placeTutorial();render();}
  state.tutorialRun={...(state.tutorialRun||{}),step:i};save();
  if(lastShown!==i){lastShown=i;showTuto();}
}
/** Geste réel du joueur (émis par l'interface) : fait avancer l'étape s'il est celui qu'elle attend. */
export function tuto(event){
  if(tutoStep===null||!state||chapterScreen)return;const hint=tutorialHint(tutoStep,event);if(hint)toast(hint);
  const next=tutorialAdvance(tutoStep,event,state);if(next===tutoStep)return;if(event!=='ok')flashSuccess();if(next===null)return finishTutorial();setTutoStep(next);
}
/** V18.3 : petit « ✓ » quand le joueur a réussi le geste demandé (rythme, envie de continuer). */
let successTimer=0;
function flashSuccess(){const box=$('#miniTuto');box.classList.remove('tuto-success');void box.offsetWidth;box.classList.add('tuto-success');clearTimeout(successTimer);successTimer=setTimeout(()=>box.classList.remove('tuto-success'),1100);}
/**
 * V18.3 : fin d'un chapitre (avant la première étape du suivant `i`). Le temps s'arrête, la progression est gardée.
 * Chapitres 1-2 : « Continuer › » ou « Plus tard » (retour à l'accueil, reprise au chapitre suivant). Fin du chapitre 3 (dernier
 * obligatoire) : le tutoriel compte comme TERMINÉ ; « Jouer une vraie partie » ou « Chapitre 4 › » (facultatif).
 */
async function chapterDone(i){
  const done=TUTORIAL_STEPS[i-1].chapter,next=TUTORIAL_CHAPTERS[done+1],last=done===TUTO_LAST_REQUIRED;
  pauseRealtime();tutoStep=i;lastShown=null;chapterScreen=true;state.tutorialRun={...(state.tutorialRun||{}),step:i};save();
  const box=$('#miniTuto');try{if(box.matches?.(':popover-open'))box.hidePopover();}catch{}box.classList.remove('tuto-full');box.hidden=true; // tuto-full impose display:grid en paysage : sans lui, [hidden] cache bien la bulle
  tutoTargetEl?.classList.remove('tuto-target');tutoTargetEl=null;
  if(done===TUTO_LAST_REQUIRED)markDoneIfEarned();
  const steps=`${chapterLength(done+1)} étapes`;
  const answer=await eventPopup({kicker:`CHAPITRE ${done+1}/${TUTORIAL_CHAPTERS.length} TERMINÉ`,title:`✓ ${TUTORIAL_CHAPTERS[done].title}`,cls:'proposal tuto-chapter',
    html:last?`<p>Vous connaissez les bases : à vous de jouer une vraie partie ! Les stratégies, c’est à vous de les trouver.</p><p class="help-intro">Facultatif : chapitre 4 « ${next.title} » (${steps}). Rejouable à tout moment depuis l’accueil.</p>`
      :`<p>Prochain chapitre : <b>${next.title}</b> (${steps}).</p><p>🎯 Mission : ${next.mission}.</p><p class="help-intro">« Plus tard » : vous reprendrez ici depuis l’accueil.</p>`,
    buttons:last?[{label:'Jouer une vraie partie',value:'play'},{label:'Chapitre 4 ›',value:'next',primary:true}]:[{label:'Plus tard',value:'later'},{label:'Continuer ›',value:'next',primary:true}]});
  chapterScreen=false;if(tutoStep!==i||!state)return; // tutoriel quitté entre-temps
  if(answer==='next'){setTutoStep(i,{fromResume:true});return;}
  if(last)return finishTutorial();
  quitTutorial();
}
function tutoRunning(){document.body.classList.add('tutorial-on');clearInterval(tutoTimer);tutoTimer=setInterval(refreshTuto,350);lastShown=tutoStep;showTuto();}
export function stopTuto(){tutoStep=null;lastShown=null;chapterScreen=false;if($('#miniTuto').parentElement!==document.body)document.body.append($('#miniTuto'));clearInterval(tutoTimer);tutoTimer=0;
  tutoTargetEl?.classList.remove('tuto-target');tutoTargetEl=null;document.body.classList.remove('tutorial-on');const box=$('#miniTuto');box.classList.remove('tuto-full','bottom');
  $('#miniTutoGoal').hidden=true;$('#miniTutoNext').classList.remove('secondary');try{if(box.matches?.(':popover-open'))box.hidePopover();
  }catch{}box.hidden=true;}
const decodeTuto=text=>decodeRealtimeSave(text).state;
/** Démarre (ou reprend) le tutoriel. La vraie partie n'est ni lue ni écrite : elle reste sous SAVE_KEY. */
export async function startTutorial({resume=false,chapter=0}={}){
  const was=tutorialOfferState();markTutorialOffered(undefined,was==='termine'||was===TUTO_REQUIRED?was:'propose'); // V17.17 : l'obligation reste jusqu'à la fin
  stopTuto();closeAllDialogs();
  if(state&&!isTutorial(state))save(); // relecture V17.9 : la vraie partie en cours (⚙ → Jouer le tutoriel) est écrite AVANT d'être remplacée en mémoire
  const saved=resume?loadTutorial(decodeTuto):null;
  setActiveMap(ISLANDS_MAP_ID); // V18 : le tutoriel se joue sur la carte des îles
  setState(saved?hydrateState(saved):createTutorialState({map,chapter}));if(!state)setState(createTutorialState({map,chapter}));
  setSelected(null);setMoveSource(null);setScale(1);setTx(0);setTy(0);updateLabelScale();$('#moveBanner').hidden=true;$('#provinceSheet').hidden=true;save();showGame();
  tutoStep=Math.max(0,Math.min(TUTORIAL_STEPS.length-1,Number(state.tutorialRun?.step)||0));tutoFocused=null;tutoRunning();
}
const tutorialOfferState=()=>{try{return localStorage.getItem('frontieres-arken-tutoriel-propose');}catch{return null;}};
function closeAllDialogs(){for(const d of document.querySelectorAll('dialog[open]'))d.close();}
/** « Quitter » : la partie de tutoriel est gardée (on la reprend depuis l'accueil) ; retour à l'accueil. */
export function quitTutorial(){if(tutoStep===null)return;pauseRealtime();save();stopTuto();closeAllDialogs();showWelcome();toast('Tutoriel en pause : « Reprendre le tutoriel » sur l’accueil.');}
/** Fin du tutoriel : sa sauvegarde est effacée (jamais celle de la vraie partie). */
/**
 * Relecture V18.3 : le tutoriel ne compte comme TERMINÉ que si cette partie d'entraînement a commencé au chapitre 1 (ou s'il
 * l'était déjà) — un chapitre 3 ou 4 joué seul depuis le menu ne lève jamais l'obligation du premier lancement.
 */
export const earnsCompletion=(run,offerState)=>offerState==='termine'||Number(run?.chapter??0)===0;
function markDoneIfEarned(){if(!earnsCompletion(state?.tutorialRun,tutorialOfferState()))return false;markTutorialOffered(undefined,'termine');markTutorialDoneVersion();return true;}
function finishTutorial(){markDoneIfEarned();stopTuto();closeAllDialogs();clearTutorial();setState(null);showWelcome();toast(hasRealSave()?'Tutoriel terminé ! Votre partie vous attend.':'Tutoriel terminé ! À vous de jouer : « Nouvelle partie ».');}
const hasRealSave=()=>{try{return Boolean(localStorage.getItem(SAVE_KEY));}catch{return false;}};
/** « Suivant › » de la bulle : bouton de l'étape (ok) ou « Passer l'étape ». */
export function tutoNext(){if(tutoStep===null)return;if(tutoStep>=TUTORIAL_STEPS.length-1)return finishTutorial();setTutoStep(tutoStep+1);}
/**
 * V17.17 (Jack : « OBLIGATOIRE au premier lancement ») : premier lancement (jamais proposé, aucune vraie partie) → le
 * tutoriel démarre tout seul, et « Nouvelle partie » le reprend tant qu'il n'est pas terminé (requireTutorialFirst).
 * Un joueur qui avait déjà une partie (versions d'avant) se le voit seulement proposer, une fois.
 */
export function tutorialGate(hasRealGame){if(!tutorialRequired(undefined,hasRealGame))return offerTutorial();markTutorialOffered(undefined,TUTO_REQUIRED);
  startTutorial({resume:true});toast('Bienvenue ! La première fois, un court tutoriel vous apprend à jouer.');}
/** « Nouvelle partie » pendant que le tutoriel est obligatoire : il est repris (true = la nouvelle partie attend). */
export function requireTutorialFirst(){if(tutorialOfferState()!==TUTO_REQUIRED)return false;startTutorial({resume:true});toast('Terminez d’abord le tutoriel : il est obligatoire la première fois.');return true;}
/** Joueur qui avait déjà une partie avant la V17.17 : le tutoriel est proposé une fois (jamais imposé). */
export async function offerTutorial(){if(tutorialOffered())return;markTutorialOffered();
  const answer=await eventPopup({kicker:'PREMIER LANCEMENT',title:'🎓 Un tutoriel pour commencer ?',cls:'proposal tuto-offer',
    html:'<p>Une petite partie d’entraînement en temps réel : la carte, le temps, construire, recruter, une bataille, la mer, la diplomatie… en jouant, pas à pas.</p><p class="help-intro">Facultatif. Vous pourrez le rejouer quand vous voulez depuis l’accueil ou ⚙ Paramètres, sans toucher à votre partie.</p>',
    buttons:[{label:'Passer',value:false},{label:'Jouer le tutoriel',value:true,primary:true}]});
  if(answer)startTutorial();}
/**
 * V18.3 : « 🎓 Tutoriel » (accueil, ⚙) : reprendre où on en était, ou rejouer un chapitre précis (chacun sur une partie
 * d'entraînement réglée pour lui).
 */
export async function openTutorialMenu(){
  const saved=Boolean(loadTutorial(decodeTuto)),required=tutorialOfferState()===TUTO_REQUIRED; // obligatoire : reprendre ou chapitre 1 seulement
  const buttons=[...(saved?[{label:'▶ Reprendre où j’en étais',value:'resume',primary:true}]:[]),
    ...TUTORIAL_CHAPTERS.slice(0,required?1:undefined).map((c,k)=>({label:`${k+1}. ${c.title}${c.required?'':' (facultatif)'}`,value:k,primary:!saved&&k===0}))];
  const v=await eventPopup({kicker:'TUTORIEL',title:'🎓 Apprendre en jouant',cls:'proposal tuto-menu',
    html:'<p>4 courts chapitres, chacun avec une mission. Votre vraie partie n’est pas touchée.</p>',buttons});
  if(v==='resume')return startTutorial({resume:true});
  if(Number.isInteger(v))return startTutorial({chapter:v});
}
export function updateTutoEntry(){const b=$('#welcomeTutorial');if(b)b.innerHTML=loadTutorial(decodeTuto)?'<span aria-hidden="true">🎓</span> Reprendre le tutoriel':tutorialUpdatedSinceDone()?'<span aria-hidden="true">🎓</span> Tutoriel (mis à jour)':'<span aria-hidden="true">🎓</span> Tutoriel';}

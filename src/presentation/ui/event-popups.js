// Interface — fenêtres d'événements : récit, capitale, mer, propositions.

import { realtimeText } from '../realtime-view.js';
import { formatDate, proposalsToAnswer, respondToProposal } from '../../domain/game-engine.js';
import { INTRO_STORY, capitalPopups, introParagraphs, seaFatePopups } from '../alliances-view.js';
import { mapOfState } from '../../map/maps.js';
import { coalitionDetails, coalitionPopups } from '../coalition-view.js';
import { toneMeta } from '../leaders-view.js';
import { chatterOn } from '../echanges-view.js'; // V19.3 : sans la phrase d'ambiance quand le blabla est masqué
import { PASSAGE_TEXT } from '../passage-fort-view.js';
import { $, nation, province, toast } from './base.js';
import { render } from './map-view.js';
import { state } from './session.js';
import { escapeHtml, nationBadge, nationChips, safeEngine } from './talk-screen.js';
import { hintsOn } from './tutorials.js';

// --- V13 : fenêtres d'événements (récit, capitale, propositions) ----------------------------------------------------
export function eventPopup({kicker='',title,html='',cls='',buttons=[{label:'Continuer',value:true,primary:true}]}){
  return new Promise(resolve=>{const d=$('#eventDialog');let value=null;d.className=cls;$('#eventKicker').textContent=kicker;$('#eventTitle').textContent=title;$('#eventBody').innerHTML=html;
    $('#eventActions').innerHTML=buttons.map((b,i)=>`<button data-event-btn="${i}" class="${b.primary?'primary':'cancel'}">${b.label}</button>`).join('');
    document.querySelectorAll('[data-event-btn]').forEach(btn=>btn.onclick=()=>{value=buttons[Number(btn.dataset.eventBtn)].value;d.close();});
    if(d.open)d.close();d.addEventListener('close',()=>resolve(value),{once:true});d.showModal();
    /* V17.10.1 : toujours ouvrir en haut, le bouton reste visible en bas (collé) même si le texte dépasse */
    const sec=d.querySelector('section');if(sec)sec.scrollTop=0;});
}
export const dialogClosed=dialog=>new Promise(resolve=>{if(!dialog.open)return resolve();dialog.addEventListener('close',()=>resolve(),{once:true});});
export function showIntro(){return eventPopup({kicker:INTRO_STORY.kicker,title:INTRO_STORY.title,cls:'intro',
  html:`<div class="intro-masks" aria-hidden="true"><span>🛡</span><span>⚔</span><span>🗡</span><span>⚒</span></div>${introParagraphs(Boolean(state?.mapId&&mapOfState(state)?.landOnly),Boolean(state?.mapId&&mapOfState(state)?.wild),Boolean(state?.mapId&&mapOfState(state)?.guardians)).map(p=>`<p>${p}</p>`).join('')}`,buttons:[{
  label:INTRO_STORY.button,value:true,primary:true}]});}
export async function showCapitalPopups(events){
  for(const c of capitalPopups(events,state.playerNationId,{nation:id=>nation(id).short,province:id=>province(id).name}))
    await eventPopup({kicker:c.kicker,title:c.title,cls:`capital ${c.kind}`,
      html:`<p class="capital-lead">${c.lead}</p>${c.kind==='won'?`<p class="capital-gold">+${c.total} or</p>`:`<p class="capital-gold lost">−${c.amount} or</p>`}<p>${c.text}</p>`,buttons:[{
      label:c.kind==='won'?'Gloire à nous !':'Nous les reprendrons',value:true,primary:true}]});
}
export async function showSeaPopups(events){
  for(const c of seaFatePopups(events,state.playerNationId,{nation:id=>nation(id).short,province:id=>province(id).name}))await showSeaPopup(c);
}
/** V17.3 : une seule fenêtre « mer » (bandeau touché en temps réel). */
export function showSeaPopup(c){
    if(state.mode==='realtime')c={...c,text:String(c.text).replace(/(\d+) tours?\b/g,'$1 jours')}; // durées de convoi déjà en jours
    return eventPopup({kicker:c.kicker,title:c.title,cls:`capital lost sea ${c.kind}`,html:`<p class="capital-lead">${c.lead}</p><p>${c.text}</p>${c.tip&&hintsOn()?`<p class="sea-tip">💡 ${c.tip}</p>`:''}`,buttons:[{label:'Compris',value:true,primary:true}]});
}
// V15.1 : coalition annoncée (formation, dissolution), et détail quand on touche le bandeau de la carte.
export async function showCoalitionPopups(events){
  for(const c of coalitionPopups(events,state,id=>nation(id).short))
    await eventPopup({kicker:c.kicker,title:c.title,cls:`capital coalition ${c.kind}`,html:`<p class="capital-lead">${c.lead}</p><p>${c.text}</p>`,buttons:[{label:'Compris',value:true,primary:true}]});
}
export function openCoalition(){
  const c=coalitionDetails(state,id=>nation(id).short);if(!c)return;
  eventPopup({kicker:c.kicker,title:c.title,cls:'capital coalition',html:`<p class="capital-lead">${c.lead}</p><p>${c.rule}</p><p class="help-intro">${c.note}</p>`,buttons:[{label:'Fermer',value:true,primary:true}]});
}
// V17.3 : `list` = propositions choisies (bandeau ou Journal en temps réel) ; sinon celles reçues au dernier tour.
export async function showProposalPopups(list=null){
  for(const p of list||safeEngine(()=>proposalsToAnswer(state,state.playerNationId,{fresh:true}),[])){
    const msg=(state.talk||[]).find(m=>m.id===p.talkId),alliance=p.action==='alliance';
    const answer=await eventPopup({kicker:`PROPOSITION · ${nation(p.from).name.toUpperCase()}`,title:alliance?`${nation(p.from).short} vous propose une alliance`:`${nation(p.from).short} propose un cessez-le-feu`,cls:'proposal',
      html:`${msg&&chatterOn()?`<blockquote class="talk-quote ${toneMeta(msg.tone).cls}">${nationBadge(p.from)} ${escapeHtml(state.mode==='realtime'?realtimeText(msg.text):msg.text)}</blockquote>`:''}<div class="proposal-facts">${nationChips(p.from)}</div>${p.refusedBefore?`<p \
class="proposal-memo">↺ Vous avez déjà refusé ${p.refusedBefore>1?`${p.refusedBefore} fois`:'une fois'}${p.lastRefusedTurn?` (dernier refus ${state.mode==='realtime'?`en ${formatDate((p.lastRefusedTurn-1)*30+1).replace(/^\S+ /,'')}`:`au tour ${p.lastRefusedTurn}`})`:''}.</p>`:''}${!alliance&&p.amount>0?`<p \
class="capital-gold">+${p.amount} or si vous acceptez</p>`:''}<p class="help-intro">${alliance?`Alliés, vous ne pourrez plus vous faire la guerre, et vous pourrez lui demander de l’aide. ${PASSAGE_TEXT} \
(dans les deux sens). Mais un Traître se cache peut-être derrière ce sourire…`:'La guerre s’arrête aussitôt : une trêve commence entre vos deux nations.'}</p>`,
      buttons:[{label:'Non',value:false},{label:'Oui',value:true,primary:true}]});
    if(answer===null)continue;
    const r=safeEngine(()=>respondToProposal(state,{from:p.from,accept:answer}),{ok:false,error:'Réponse impossible'});
    render();toast(r.ok?(answer?(alliance?`Alliance conclue avec ${nation(p.from).short} · passage libre dans vos territoires`:`Cessez-le-feu avec ${nation(p.from).short}${r.gold?` · +${r.gold} or`:''}`):`Proposition de ${nation(p.from).short} refusée`):r.error);
  }
}

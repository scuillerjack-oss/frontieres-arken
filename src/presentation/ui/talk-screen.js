// Interface — dirigeants : tension, indices, fil d'échanges publics.

import { map } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)
import { tensionText } from '../alliances-view.js';
import { TONE_ORDER, crestGlyph, talkBadgeCount, talkFeed, tensionGauge, toneMeta } from '../leaders-view.js';
import { leaderHint, queueTalk, talkOptions, tensionLabel, tensionLevel } from '../talk-facade.js';
import { $, nation, toast } from './base.js';
import { render } from './map-view.js';
import { actionModal } from './province-sheet.js';
import { state } from './session.js';
import { tuto, tutorial } from './tutorials.js';
import { realtimeText } from '../realtime-view.js';
import { formatDate, formatShortDate, respondToProposal } from '../../domain/game-engine.js';
import { saveAfterOrder } from './realtime-ui.js'; // V19.3 : sauvegarde après une réponse en temps réel
import { announcementLines, chatterOn, echangesBadgeCount, proposalLines } from '../echanges-view.js';

// --- V11 : personnalités des dirigeants, fil d'échanges et tension ------------------------------------------
// Les appels au moteur V11 sont protégés : une erreur ne doit jamais bloquer la carte ni la fin du tour.
export function safeEngine(fn,fallback){try{return fn();}catch(error){console.warn('V11',error);return fallback;}}
export const escapeHtml=text=>String(text??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function nationBadge(id){const n=nation(id);return`<span class="crest" style="--nation:${n.color||'#888'}" aria-hidden="true">${crestGlyph(n.crest)}</span>`;}
function tensionWith(id){const level=safeEngine(()=>tensionLevel(state,state.playerNationId,id),{value:0,label:'calme'});return{...tensionGauge(level),...tensionText(level),label:level?.label||'calme'};}
function hintFor(id){return safeEngine(()=>leaderHint(state,id),'')||'Dirigeant encore mal connu';}
export function nationChips(id){const t=tensionWith(id);
  return`<span class="info-chip tension-chip ${t.cls}">${t.war?'⚔ En guerre':`Tension ${t.value} % · ${t.label}${t.label==='au bord de la guerre'?' · guerre auto à 85 %':''}`}</span><span class="info-chip leader-chip">☉ ${escapeHtml(hintFor(id))}</span>`;
  }
export function nationPanel(id){const t=tensionWith(id),revealed=Boolean(state.leaders?.[id]?.revealed);
  return`<div class="nation-panel" style="--nation:${nation(id).color}"><div class="nation-head">${nationBadge(id)}<div><b>${nation(id).name}</b><small>${revealed?'Personnalité révélée':'Impression sur son dirigeant'}</small>\
<p class="leader-hint${revealed?' revealed':''}">${escapeHtml(hintFor(id))}</p></div></div>
  <div class="tension ${t.cls}" role="meter" aria-label="Tension avec ${nation(id).short}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${t.value}"><div class="tension-top"><span>Tension</span>\
<b>${t.long}</b></div><div class="tension-track"><i style="width:${t.pct}%"></i></div><div class="tension-scale"><span>calme</span><span>tendu</span><span>hostile</span><span>guerre</span></div></div>
  <button id="nationTalk" class="talk-launch">✉ Échanger publiquement</button></div>`;}
// V19.3 : le badge ne compte que ce qui reste visible — blabla masqué : les propositions qui attendent une réponse.
export function updateTalkBadge(){const n=safeEngine(()=>echangesBadgeCount(state),0),badge=$('#talkBadge');badge.hidden=!n;badge.textContent=n;$('#talkBtn').classList.toggle('has-mail',n>0);
  badge.setAttribute('aria-label',chatterOn()?'messages qui vous sont adressés':'propositions qui attendent votre réponse');}
// V17.3 : en temps réel, la date (jour du message s'il est connu, sinon le mois de sa période) à la place de « T3 ».
const rtOn=()=>state?.mode==='realtime',monthOf=turn=>formatDate((Math.max(1,turn)-1)*30+1).replace(/^\S+ /,'');
const talkWhen=item=>rtOn()?(Number.isFinite(item.day)?formatShortDate(item.day):monthOf(item.turn)):`T${item.turn}`;
function talkLine(item){const tone=toneMeta(item.tone),from=nation(item.from),to=item.to?nation(item.to):null;
  return`<article class="talk-msg ${tone.cls}${item.toMe?' to-me':''}${item.fromMe?' from-me':''}" style="--nation:${from.color||'#888'}" data-talk-id="${escapeHtml(item.id)}">
   <div class="talk-head">${nationBadge(item.from)}<b>${from.short}</b><span class="talk-to">${to?`→ ${item.toMe?'vous':to.short}`:'→ à tous'}</span><span class="talk-tone" title="Ton ${tone.label.toLowerCase()}" \
aria-label="Ton ${tone.label.toLowerCase()}">${tone.icon}</span><small>${talkWhen(item)}</small></div>
   ${item.replyTo&&item.replyToFrom?`<small class="talk-reply">en réponse à ${item.replyToFrom===state.playerNationId?'vous':nation(item.replyToFrom).short}</small>`:''}
   <p>${escapeHtml(state.mode==='realtime'?realtimeText(item.text):item.text)}</p>${item.awaitingReply?`<button class="talk-answer" data-reply="${escapeHtml(item.id)}" data-to="${item.from}">Répondre</button>`:''}</article>`;}
function plannedTalk(){return(state.orders||[]).filter(o=>o.kind==='talk'&&o.status==='pending'&&o.nationId===state.playerNationId);}
// V19.3 (Jack : « les seules communications : les propositions des autres nations et le fait que d'autres nations sont en
// guerre ou en alliance ») : blabla masqué (echanges-view.js, ECHANGES.chatter), une ligne par proposition ou annonce.
const lineWhen=x=>rtOn()?(Number.isFinite(x.day)?formatShortDate(x.day):monthOf(x.turn)):`T${x.turn}`;
function proposalLine(p){const from=nation(p.from);
  return`<article class="echange-line proposal-line" style="--nation:${from.color||'#888'}" data-proposal="${escapeHtml(p.key)}">${nationBadge(p.from)}<p>${escapeHtml(p.text)}${p.again?` <small>(déjà refusée ${p.again>1?`${p.again} fois`:'une fois'})</small>`:''}</p><small>${lineWhen(p)}</small><span class="echange-answer"><button class="cancel" data-answer-from="${p.from}" data-accept="0">Non</button><button class="primary" data-answer-from="${p.from}" data-accept="1">Oui</button></span></article>`;}
function announceLine(a){const n=nation(a.a===state.playerNationId?a.b:a.a);
  return`<article class="echange-line announce-line ${a.kind}${a.mine?' to-me':''}" style="--nation:${n.color||'#888'}" data-announce="${escapeHtml(a.key)}"><p>${escapeHtml(a.text)}</p><small>${lineWhen(a)}</small></article>`;}
function answerProposal(from,accept){
  const p=safeEngine(()=>proposalLines(state,id=>nation(id).short),[]).find(x=>x.from===from),alliance=p?.action==='alliance';
  const r=safeEngine(()=>respondToProposal(state,{from,accept}),{ok:false,error:'Réponse impossible'});
  render();if(r.ok&&rtOn())saveAfterOrder();toast(r.ok?(accept?(alliance?`Alliance conclue avec ${nation(from).short} · passage libre dans vos territoires`:`Cessez-le-feu avec ${nation(from).short}${r.gold?` · +${r.gold} or`:''}`):`Proposition de ${nation(from).short} refusée`):r.error);
  openTalk();
}
function openEchanges(){
  const name=id=>nation(id).short,props=safeEngine(()=>proposalLines(state,name),[]);
  const news=safeEngine(()=>announcementLines(state,name,{nationIds:map.nations.map(n=>n.id),provinceName:id=>map.provinces.find(p=>p.id===id)?.name||id}),[]);
  $('#talkKicker').textContent=rtOn()?`PROPOSITIONS ET ANNONCES · ${formatDate(state.day).toUpperCase()}`:`PROPOSITIONS ET ANNONCES · TOUR ${state.turn}`;
  $('#talkBody').innerHTML=`<h3 class="echange-h">À répondre</h3><div class="echange-list proposals">${props.length?props.map(proposalLine).join(''):'<p class="talk-empty">Aucune proposition en attente.</p>'}</div>
   <h3 class="echange-h">Guerres et alliances</h3><div class="echange-list announces">${news.length?news.map(announceLine).join(''):'<p class="talk-empty">Aucune guerre ni alliance annoncée pour l’instant.</p>'}</div>`;
  document.querySelectorAll('[data-answer-from]').forEach(b=>b.onclick=()=>answerProposal(b.dataset.answerFrom,b.dataset.accept==='1'));
  if(!$('#talkDialog').open)$('#talkDialog').showModal();
  tutorial('echanges','Échanges','Ici : les propositions des autres nations (répondez Oui ou Non) et les guerres, alliances et ruptures entre nations.');
}
export function openTalk(){
  if(!chatterOn())return openEchanges();
  const feed=safeEngine(()=>talkFeed(state),[]),planned=plannedTalk(),others=map.nations.filter(n=>n.id!==state.playerNationId);
  $('#talkKicker').textContent=rtOn()?`FIL PUBLIC DES DIRIGEANTS · ${formatDate(state.day).toUpperCase()}`:`FIL PUBLIC DES DIRIGEANTS · TOUR ${state.turn}`;
  $('#talkBody').innerHTML=`<div class="talk-start"><small>Lancer un échange avec</small><div class="talk-nations">${others.map(n=>`<button data-talk-nation="${n.id}" style="--nation:${n.color}">${crestGlyph(n.crest)} ${n.short}</button>`).join('')}</div></div>
   ${planned.length?`<div class="talk-planned">${planned.map(o=>`<div>✉ ${toneMeta(o.tone).icon} Message à ${o.to?nation(o.to).short:'tous'} : ${rtOn()?`part à la fin du mois de jeu${(30-state.day%30)%30?` (dans ${(30-state.day%30)%30} jours)`:' (aujourd’hui)'}`:'part à la fin du tour'}</div>`).join('')}</div>`:''}
   <div class="talk-feed">${feed.length?feed.map(talkLine).join(''):`<p class="talk-empty">Aucun échange public pour l’instant. Les dirigeants prendront la parole ${rtOn()?'au fil des mois':'au fil des tours'}.</p>`}</div>`;
  document.querySelectorAll('[data-talk-nation]').forEach(b=>b.onclick=()=>openTalkCompose(b.dataset.talkNation));
  document.querySelectorAll('[data-reply]').forEach(b=>b.onclick=()=>openTalkCompose(b.dataset.to,b.dataset.reply));
  if(!$('#talkDialog').open)$('#talkDialog').showModal();
  tutorial('talk','Échanges entre dirigeants','Les dirigeants se parlent en public. Tu n’écris pas : tu choisis un ton (hostile, neutre ou amical). Les messages hostiles font monter la tension et le risque de guerre.');
}
// V17.10.2 : le message dit (en mots) le palier de tension du jour où il a été publié ; s'il a changé depuis, l'en-tête le dit.
export function replyTension(original,t){if(!original||t.war||original.to!==state.playerNationId||!Number.isFinite(original.tension))return'';
  const then=safeEngine(()=>tensionLabel(original.tension),t.label);return then!==t.label?` · ${then.toUpperCase()} LORS DU MESSAGE`:'';}
export function openTalkCompose(to,replyTo=null){
  const options=safeEngine(()=>talkOptions(state,map,{from:state.playerNationId,to,replyTo}),[]),original=replyTo?(state.talk||[]).find(m=>m.id===replyTo):null,t=tensionWith(to);
  if($('#talkDialog').open)$('#talkDialog').close();
  const byTone=Object.fromEntries(options.map(o=>[o.tone,o])),ordered=TONE_ORDER.map(k=>byTone[k]).filter(Boolean);
  actionModal(replyTo?`Répondre à ${nation(to).short}`:`Échange avec ${nation(to).short}`,`MESSAGE PUBLIC · ${t.war?`EN GUERRE · TENSION ${t.value} %`:`TENSION ${t.value} % (${t.label.toUpperCase()})`}${replyTension(original,t)}`,
   `${original?`<blockquote class="talk-quote ${toneMeta(original.tone).cls}">${nationBadge(original.from)} ${escapeHtml(state.mode==='realtime'?realtimeText(original.text):original.text)}</blockquote>`:''}<p class="talk-help">Choisis un ton. Le texte est écrit pour toi ; tous les dirigeants le liront.</p>
   <div class="tone-list">${ordered.length?ordered.map(o=>{const tone=toneMeta(o.tone);
     return`<button class="tone-card ${tone.cls}" data-tone="${o.tone}" aria-pressed="false"><span class="tone-name">${tone.icon} ${tone.label}</span><span class="tone-text">« ${escapeHtml(state.mode==='realtime'?realtimeText(o.text):o.text)} »</span>${o.preview&&o.preview!==o.text?`<small>${escapeHtml(o.preview)}</small>`:''}</button>`;
     }).join(''):'<p>Aucun message possible pour l’instant.</p>'}</div>
   <div class="confirm-actions"><button class="cancel" id="talkBack">Retour</button><button class="primary" id="talkSend" disabled>Envoyer</button></div>`);
  let chosen=null;
  document.querySelectorAll('[data-tone]').forEach(b=>b.onclick=()=>{chosen=b.dataset.tone;document.querySelectorAll('[data-tone]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
    $('#talkSend').disabled=false;$('#talkSend').textContent=`Envoyer (${toneMeta(chosen).label.toLowerCase()})`;});
  $('#talkBack').onclick=()=>{$('#actionDialog').close();openTalk();};
  $('#talkSend').onclick=()=>{if(!chosen)return;const before=(state.talk||[]).length,result=safeEngine(()=>queueTalk(state,map,{from:state.playerNationId,to,tone:chosen,replyTo}),{ok:false,error:'Échange impossible pour le moment'});
    if(!result?.ok)return toast(result?.error||'Échange impossible');
    $('#actionDialog').close();render();if(chosen==='hostile')tuto(`talk-hostile:${to}`);toast(((t)=>rtOn()?realtimeText(t):t)((state.talk||[]).length>before?`Message ${toneMeta(chosen).label.toLowerCase()} publié`:`Message ${toneMeta(chosen).label.toLowerCase()} prêt : il partira à la fin du tour`));openTalk();};
}

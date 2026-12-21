// Interface — atouts, missions de la partie (V21), achats et confidentialité, profil.

import {
  BONUS_ADS_PER_TOKEN, BOOST_INFO, addMissionProgress, claimPendingRewards, exportProfile, importProfile, missionDeltas, productById,
  recordAdWatched, recordBonusAd, upgradeBoost
} from '../../domain/profile.js';
import { showRewardedAd } from '../ads.js';
import { quietDuring } from './audio.js';
import { boostScreenHtml } from '../boosts-screen.js';
import { missionRewardSuffix, missionsBadge, missionsPanelHtml } from '../missions-view.js';
import { initPlay } from '../play.js';
import { todayLocal } from '../profile-storage.js';
import { BILLING_ENABLED, purchase, restorePurchases } from '../store.js';
import { $, toast } from './base.js';
import { applyBoosts, profile, save, saveMyProfile, setProfile, state } from './session.js';
import { escapeHtml } from './talk-screen.js';
import { tutoStep } from './tutorials.js';
import { isTutorial } from '../tutorial.js';

/** V21 : identifiant de la partie en cours pour ses missions (graine de la partie) ; null hors partie ou dans le tutoriel. */
export const missionGameId = () => state && state.mode === 'realtime' && !isTutorial(state) && typeof state.seed === 'string' ? state.seed : null;

// V14.4 : build Google Play — consentement pub, bouton « Choix de confidentialité », achats payés mais non crédités rendus.
let playPrivacy = null;
async function recoverPlayPurchases(){
  if(!BILLING_ENABLED)return;
  const r=await restorePurchases(profile,{save:saveMyProfile,date:todayLocal()});
  if(r.restored){saveMyProfile();if($('#boostDialog')?.open)openBoosts();toast(`Achat récupéré${r.tokens?` : +${r.tokens} jeton${r.tokens>1?'s':''}`:''}`);}
}
function refreshPlayPrivacy(){for(const id of ['adsPrivacy','adsPrivacyBoost']){const b=$('#'+id);if(b)b.hidden=!playPrivacy?.privacyOptionsRequired;}}
export async function startPlay(){
  playPrivacy=await initPlay();refreshPlayPrivacy();$('#adsPrivacy').onclick=()=>playPrivacy?.showPrivacyOptions();
  if(playPrivacy.active){await recoverPlayPurchases();addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recoverPlayPurchases();});}
}
// --- V12 : atouts, missions (V21 : de la partie), achats de test, profil ------------------------------------------------------
export function trackMissions(events){
  const r=missionDeltas(events,state.playerNationId);if(!Object.values(r).some(Boolean))return; // V17.9 : rien à compter (appelée chaque jour en temps réel)
  const res=addMissionProgress(profile,missionGameId(),r,todayLocal()),pend=claimPendingRewards(profile,todayLocal());saveMyProfile(); // V21.0.2 : + parties en attente
  if(res.completed.length)setTimeout(()=>toast(`Mission accomplie : ${res.completed.map(m=>m.label).join(' · ')}${missionRewardSuffix(res)} · 🎯 Missions`),400);
  if(pend)setTimeout(()=>toast(`Missions réussies : +${pend} jetons !`),res.completed.length?3000:400); // versement en attente depuis hier
  syncMissionsButton();
}
// V19.4 (bêta de Jack du 20/12/2026) : bouton 🎯 Missions (à côté du Journal) — les 5 missions (V21 : de la partie), leur état et leur
// progression (missions-view.js). Avant, on voyait « Mission accomplie » sans jamais voir la liste pendant la partie.
export function syncMissionsButton(){const b=$('#missionsCount');if(!b)return;const m=missionsBadge(profile,missionGameId());b.textContent=m.text;b.dataset.all=m.done>=m.total?'1':'0';}
// V21.0.1 : une partie à 5/5 bloquée hier par le plafond du jour reçoit ses jetons à l'ouverture de 🎯 ou ✦.
// V21.0.2 : toutes les parties gardées (en cours et précédentes) sont payées, pas seulement la partie en cours.
function claimPending(){const n=claimPendingRewards(profile,todayLocal());if(n){saveMyProfile();toast(`Missions réussies : +${n} jetons !`);}return n;}
export function openMissions(){claimPending();$('#missionsBody').innerHTML=missionsPanelHtml(profile,missionGameId());syncMissionsButton();if(!$('#missionsDialog').open)$('#missionsDialog').showModal();}
$('#missionsBtn')?.addEventListener('click',openMissions);
syncMissionsButton();
export function openBoosts(){
  const inGame=!$('#gameScreen').hidden&&Boolean(state);claimPending();
  $('#boostBody').innerHTML=boostScreenHtml(profile,missionGameId(),{inGame});
  document.querySelectorAll('[data-boost]').forEach(b=>b.onclick=()=>{const r=upgradeBoost(profile,b.dataset.boost);if(!r.ok)return toast(r.error);saveMyProfile();if(state){applyBoosts(state);save();}openBoosts();toast(`${BOOST_INFO[b.dataset.boost].label} : +${r.level} %`);});
  document.querySelectorAll('[data-buy]').forEach(b=>b.onclick=async()=>{b.disabled=true;const r=await purchase(profile,b.dataset.buy,{date:todayLocal(),save:saveMyProfile});
    if(!r.ok){b.disabled=false;return toast(r.error);}saveMyProfile();openBoosts();
    toast(`${r.test?'Achat de test':'Achat confirmé'} : ${productById(b.dataset.buy).label}${r.tokens?` · +${r.tokens} jeton${r.tokens>1?'s':''}`:''}${r.premium?' · Premium actif (×2, plus de pub imposée)':''}`);});
  $('[data-watch-ad]')?.addEventListener('click',async e=>{if(tutoStep!==null)return toast('Les publicités sont désactivées pendant le tutoriel');const btn=e.currentTarget;if(btn.disabled)return;
    btn.disabled=true;const r=await quietDuring(()=>showRewardedAd());if(!r.rewarded){btn.disabled=false;
    return toast(r.dismissed?'Publicité fermée : aucune récompense, et plus aucune publicité ne te sera imposée':'Publicité indisponible pour le moment');
    }const res=recordAdWatched(profile,missionGameId(),todayLocal());saveMyProfile();openBoosts();syncMissionsButton();toast(`Mission publicité accomplie${missionRewardSuffix(res)}`);});
  $('[data-bonus-ad]')?.addEventListener('click',async e=>{if(tutoStep!==null)return toast('Les publicités sont désactivées pendant le tutoriel');const btn=e.currentTarget;if(btn.disabled)return;
    btn.disabled=true;const r=await quietDuring(()=>showRewardedAd());if(!r.rewarded){btn.disabled=false;
    return toast(r.dismissed?'Publicité fermée avant la fin : rien de gagné, et aucune publicité ne te sera imposée':'Publicité indisponible pour le moment');}const res=recordBonusAd(profile);
    saveMyProfile();openBoosts();toast(res.tokens?'Pub bonus : +1 jeton !':`Pub bonus : ${res.progress}/${BONUS_ADS_PER_TOKEN} vers le prochain jeton`);});
  $('#copyProfile').onclick=copyProfile;$('#restoreProfile').onclick=restoreProfileView;refreshPlayPrivacy();
  document.querySelectorAll('[data-ads-privacy]').forEach(b=>b.onclick=()=>playPrivacy?.showPrivacyOptions());
  if(!$('#boostDialog').open)$('#boostDialog').showModal();
}
async function copyProfile(){
  const text=exportProfile(profile);let copied=false;
  try{await navigator.clipboard.writeText(text);copied=true;}catch{}
  $('#boostBody').insertAdjacentHTML('beforeend',`<div class="profile-export"><p>${copied?'Profil copié. Colle-le dans tes notes pour le garder en sécurité.':'Sélectionne et copie ce texte dans tes notes :'}</p><textarea readonly rows="4">${escapeHtml(text)}</textarea></div>`);
  const area=$('#boostBody .profile-export:last-child textarea');area.focus();area.select();area.scrollIntoView({block:'center'});if(copied)toast('Profil copié');
}
function restoreProfileView(){
  $('#boostBody').innerHTML=`<p>Colle ici le texte copié avec « Copier mon profil ». Il remplacera le profil de cet appareil (jetons, atouts, achats). Ta partie en cours n’est pas touchée.</p>\
<textarea id="restoreText" rows="6" placeholder="ARKEN-PROFIL-1:…"></textarea><div class="confirm-actions"><button class="cancel" id="restoreBack">Retour</button><button class="primary" id="restoreGo">Restaurer</button></div>`;
  $('#restoreBack').onclick=openBoosts;
  $('#restoreGo').onclick=()=>{const r=importProfile($('#restoreText').value);if(!r.ok)return toast(r.error);r.profile.purchases=profile.purchases;if(profile.premium){r.profile.premium=true;r.profile.adsRemoved=true;r.profile.starterPack=profile.starterPack;} /* V17.9 : achats et Premium de CE téléphone gardés ; rien du texte collé */setProfile(r.profile);saveMyProfile();if(state){applyBoosts(state);save();}openBoosts();toast('Profil restauré');};
}

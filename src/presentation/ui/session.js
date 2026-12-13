// Interface — la partie et le profil en cours, sauvegarde et chargement.
// Les variables se lisent directement (liaison vivante d'ES) ; pour les remplacer depuis un autre module : setState(…), etc.

import { setPlayerBonuses } from '../../domain/boosts.js';
import { eventKnownToPlayer, journalEntry } from '../../domain/game-engine.js';
import { isKnownMapId, map, mapOfState, setActiveMap } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)
import { decodeRealtimeSave, encodeSave } from '../../persistence/save-codec.js';
import { SAVE_KEY } from '../guide-input.js';
import { loadProfile, saveProfile } from '../profile-storage.js';
import { loadLiveSettings, saveLiveSettings } from '../live-clock.js';
import { isTutorial, saveKeyFor } from '../tutorial.js';
import { $ } from './base.js';

export let state, selected = null, moveSource = null;
// V12 : profil joueur (clé localStorage dédiée `frontieres-arken-profil`, distincte de la sauvegarde de partie).
export let profile = loadProfile();
export const saveMyProfile = () => saveProfile(profile);
// V16.4 : réglages du déroulé (En direct / Classique, vitesse) — clé dédiée du téléphone, jamais dans la sauvegarde de partie.
export let liveSettings = loadLiveSettings();
export const setLiveSettings = value => { liveSettings = { ...liveSettings, ...value }; saveLiveSettings(liveSettings); };
/** Injecte les atouts du profil dans la partie (joueur humain seulement) : création, chargement, amélioration. */
export const applyBoosts = game => game && !isTutorial(game) ? setPlayerBonuses(game, profile.boosts) : game; // V14.3 : pas d'atouts dans le tutoriel (chiffres de base)
// V14.3 : la partie de tutoriel a SA clé (frontieres-arken-tutoriel-save) ; la vraie partie garde SAVE_KEY, jamais écrasée.
export const save = () => { if (state) localStorage.setItem(saveKeyFor(state), encodeSave(state)); };
/** V17.1 : message quand la partie enregistrée a été jouée au tour par tour (elle n'est pas effacée, mais ne se reprend pas). */
export let refusedSave = null;
export const load = () => {
  refusedSave = null;
  try {
    const raw=localStorage.getItem(SAVE_KEY); if (!raw) return null;
    const r = decodeRealtimeSave(raw);
    if (r.refused) refusedSave = r.message;
    return r.state;
  } catch { return null; }
};
// V18 : deux cartes jouables (îles, super-continent) ; seule une sauvegarde d'une carte inconnue (V6) est refusée.
function savedOnOtherMap(value){return Boolean(value&&value.mapId&&!isKnownMapId(value.mapId));}
let noticeHtml = null;
export function showSaveNotice(raw){const notice=$('#saveNotice');noticeHtml??=notice.innerHTML;
  if(refusedSave){notice.textContent=`${refusedSave} Touchez « Nouvelle partie ».`;notice.dataset.refused='turn-based';notice.hidden=false;return;}
  if(notice.dataset.refused){notice.innerHTML=noticeHtml;delete notice.dataset.refused;}
  notice.hidden=!savedOnOtherMap(raw);}
// V18.0.1 : l'accueil vérifie seulement qu'une sauvegarde peut être reprise, SANS changer la carte affichée (hydrateState
// passe l'interface sur la carte de la sauvegarde : seulement au moment de reprendre la partie).
export const resumableSave = value => Boolean(value && value.nations && value.provinces && isKnownMapId(value.mapId));
export function hydrateState(value){
  if(!value||!isKnownMapId(value.mapId))return null;
  setActiveMap(mapOfState(value)); // V18 : l'interface passe sur la carte de la sauvegarde (les anciennes sauvegardes : les îles) ; V19 : Terres sauvages selon `mapVersion`
  value.turnJournal||=value.journal||[];value.chronicle||=[];value.orders||=[];value.tutorial||={seen:[],stage:0,turn:value.turn,shown:[]};value.tutorial.shown||=[];value.tutorial.turn??=value.turn;
  value.orderSequence=Math.max(Number(value.orderSequence)||1,1+value.orders.length);value.transports||=[];value.transportSequence=Math.max(1,Number(value.transportSequence)||1);value.randomCounter=Math.max(0,Number(value.randomCounter)||0);value.warChestsClaimed||={};
  for(const n of map.nations)if(value.nations[n.id])value.nations[n.id].capitalId||=map.provinces.find(p=>p.initialOwner===n.id)?.id; // très vieilles sauvegardes : capitale d'alors (1re province)
  for(const d of map.provinces)if(value.provinces[d.id])value.provinces[d.id].portSite=Boolean(d.port);
  if(!value.chronicle.length&&value.events?.length)value.chronicle=value.events.filter(e=>eventKnownToPlayer(value,map,e)).map(e=>journalEntry(e,map,value.playerNationId)).filter(Boolean);
  return applyBoosts(value); // V14.3 : sans effet sur une partie de tutoriel
}
export const setState = value => { state = value; };
export const setSelected = value => { selected = value; };
export const setMoveSource = value => { moveSource = value; };
// V17.18 : armée en mouvement qu'on redirige ({ kind, id, ... }) : la carte montre ses destinations vertes ; le toucher d'une
// province appelle `redirectPick` (branché par realtime-ui.js).
export let redirecting = null, redirectPick = null;
export const setRedirecting = value => { redirecting = value; };
export const setRedirectPick = fn => { redirectPick = fn; };
// V17.18 (Jack, 8 h 30) : sélection multiple — { phase:'pick'|'dest', members:[{ type:'province', fromId } | { type:'march'|'convoy', id }] }.
export let groupSel = null, groupHooks = null;
export const setGroupSel = value => { groupSel = value; };
export const setGroupHooks = hooks => { groupHooks = hooks; };
export const setProfile = value => { profile = value; };

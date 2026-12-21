// Interface — outils de base : carte, raccourcis DOM, noms affichés, message éphémère.

import { map } from '../../map/maps.js'; // V18 : carte de la partie en cours (îles ou super-continent)

export const $ = selector => document.querySelector(selector), SVG = 'http://www.w3.org/2000/svg';
export const unitKeys = { infantry:'Infanterie', cavalry:'Cavalerie', armor:'Blindés', artillery:'Artillerie', warship:'Navires' };
export const buildingNames = { bank:'Banque', factory:'Usine', fort:'Forteresse', port:'Port', farm:'Ferme' };
export const icons = { bank:'▦', factory:'⚒', fort:'▣', port:'⚓', farm:'🌾' }; // V17.4 : ferme (temps réel)
// V16.2 : la garnison neutre de l'île mystérieuse (propriétaire null) a un nom et une couleur.
const NEUTRAL = Object.freeze({ id:null, short:'Neutre', name:'Garnison neutre', color:'#a39d92' });
// V19 : sur la carte des Terres sauvages, une province sans propriétaire est aux Barbares (ce n'est pas une nation).
const BARBARIANS = Object.freeze({ id:null, short:'Barbares', name:'Les Barbares', color:'#6b5643', crest:'axe' });
// V22 : les Gardiens de l'île mystérieuse (super-carte), 7e « dirigeant » muet.
const GUARDIANS = Object.freeze({ id:null, short:'Gardiens', name:'Les Gardiens de l’île', color:'#8f7cc8', crest:'eye' });
export const nation = id => id === 'gardiens' ? GUARDIANS : id === 'barbares' || (id === null && map.wild) ? BARBARIANS : id === null ? NEUTRAL : map.nations.find(n => n.id === id) || { short:'Nation inconnue', name:'Nation inconnue' };
export const province = id => map.provinces.find(p => p.id === id) || { name:'Province inconnue', markerAnchor:{x:0,y:0}, geometry:{points:[]} };
let toastTimer;
export const E = (tag, attrs={}) => { const node=document.createElementNS(SVG,tag); for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v); return node; };
// V17.18.1 (bêta de Jack : « une demande d'action ne marche pas, je dois retourner sur la carte et recommencer ») : un refus
// (« Trésor insuffisant », « Province assiégée »…) donné pendant qu'une fenêtre est ouverte s'affichait SOUS la fenêtre (la
// fenêtre modale passe au premier plan du navigateur, au-dessus de tout) : l'ordre semblait ne rien faire. Le message va
// désormais dans la fenêtre ouverte la plus haute (dernière ouverte), sinon sur la carte comme avant.
let toastHome=null;
// V17.19 (relecture V17.18.1) : jamais dans la fenêtre de pub (#adOverlay), supprimée à sa fermeture (ads.js) : le nœud #toast
// partait avec elle et plus aucun message ne s'affichait.
export function toastHost(doc=document){const open=[...doc.querySelectorAll('dialog[open]')].filter(d=>d.id!=='adOverlay');return open.at(-1)||toastHome||doc.querySelector('#mapShell');}
export function toast(message) { const node=$('#toast'); if(!node)return; toastHome ||= node.parentElement; const host=toastHost(); if(host&&node.parentElement!==host)host.append(node);
  node.classList.toggle('in-dialog',host?.tagName==='DIALOG'); node.textContent=message; node.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>node.classList.remove('show'),4200); }

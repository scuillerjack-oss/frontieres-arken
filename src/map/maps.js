// V18 — Les cartes jouables et la carte « en cours » de l'interface.
// Deux cartes : les îles (carte V9 Leonardo, `arken-v9-leonardo`, celle de toutes les parties d'avant la V18) et le
// super-continent (`arken-v18-continent`). La sauvegarde retient la carte jouée (`state.mapId`, déjà écrit depuis la V9) :
// une ancienne sauvegarde porte `arken-v9-leonardo` et reste donc sur la carte des îles.
// `map` est une liaison vivante (ES) : les écrans l'importent et lisent toujours la carte de la partie en cours.
import { arkenV9Map, ARKEN_V9_MAP_ID } from './arken-v9-map.js';
import { continentMap, CONTINENT_MAP_ID } from './arken-v18-continent.js';
import { continentMapV19 } from './arken-v19-continent.js';
import { continentMapV191 } from './arken-v191-continent.js';
import { supercarteMap, SUPERCARTE_MAP_ID } from './arken-v22-supercarte.js';
import { TUTO_MAP_ID, tutoMap } from './arken-tuto-map.js';

export const ISLANDS_MAP_ID = ARKEN_V9_MAP_ID;
export { CONTINENT_MAP_ID, SUPERCARTE_MAP_ID };
export const DEFAULT_MAP_ID = ISLANDS_MAP_ID;
/** Cartes proposées au menu, dans l'ordre d'affichage. */
export const MAP_CHOICES = Object.freeze([
  Object.freeze({ id: ISLANDS_MAP_ID, label: 'Les îles', text: '5 îles et l’île mystérieuse au centre : ports, navires de guerre, convois et débarquements.' }),
  Object.freeze({ id: CONTINENT_MAP_ID, label: 'Super-continent', text: 'Un seul grand continent, sans port ni navire : toute la guerre se fait par la terre. Deux ou trois voisines selon la place de chaque nation, et tout autour les Terres sauvages des Barbares, à soumettre pour gagner.' }),
  // V22 : la super-carte (3e carte, décisions de Jack du 21/12/2026).
  Object.freeze({ id: SUPERCARTE_MAP_ID, label: 'Super-carte', text: 'Le grand continent autour de la Mer intérieure : 7 provinces par nation, une île à vous face à votre port, les Barbares sur la côte du large et sur 5 îles, l’île mystérieuse des Gardiens au centre. Parties de 30 ans.' })
]);
// V20 : la mini-carte du tutoriel est connue (reprise de la partie d'entraînement) mais jamais proposée au menu.
const MAPS = Object.freeze({ [ISLANDS_MAP_ID]: arkenV9Map, [CONTINENT_MAP_ID]: continentMap, [SUPERCARTE_MAP_ID]: supercarteMap, [TUTO_MAP_ID]: tutoMap });
export { TUTO_MAP_ID, tutoMap };
/** Carte d'un identifiant ; null si inconnu. */
export const mapById = id => MAPS[id] || null;
export const isKnownMapId = id => Boolean(MAPS[id]);
/** Carte d'une partie (sauvegarde) : sa carte, sinon la carte des îles (anciennes parties). */
// V19.1 : marqueur 20 (ou plus) → l'anneau des Terres sauvages ; 19 → la carte de la V19 (partie commencée en V19, ses 12 provinces).
export const mapOfState = state => state?.mapId !== CONTINENT_MAP_ID ? mapById(state?.mapId) || arkenV9Map
  : Number(state?.mapVersion) >= 20 ? continentMapV191 : Number(state?.mapVersion) >= 19 ? continentMapV19 : continentMap;
/**
 * V19 : carte d'une NOUVELLE partie. Le super-continent a ses Terres sauvages (continentMapV19, marqueur `mapVersion` 19 écrit
 * dans la sauvegarde) ; une partie commencée avant la V19 (sans marqueur) reste sur la carte de la V18.1 (`mapById`).
 */
// V19.1 : les nouvelles parties prennent l'anneau des Terres sauvages (continentMapV191, marqueur 20).
export const newGameMap = id => id === CONTINENT_MAP_ID ? continentMapV191 : mapById(id);
export { continentMapV19, continentMapV191, supercarteMap };
/** La carte n'a pas de mer jouable (ni port, ni route, ni île mystérieuse). */
export const isLandOnlyMap = m => Boolean(m?.landOnly);

export let map = arkenV9Map;
/** Change la carte de l'interface (nouvelle partie, reprise d'une sauvegarde). Renvoie la carte active. */
export function setActiveMap(idOrMap) {
  const next = typeof idOrMap === 'string' ? mapById(idOrMap) : idOrMap;
  if (next) map = next;
  return map;
}

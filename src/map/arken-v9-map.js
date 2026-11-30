// Carte V9 « Leonardo » : 5 îles, une par nation, 4 provinces par île, 10 ports, 10 routes maritimes.
// V16.2 : + l'île mystérieuse (p21, neutre, une seule province) au centre, reliée par 5 routes (une par nation).
// V17.11 (schéma de Jack) : îles espacées en couronne autour de l'île mystérieuse (assets/carte-arken-v17-11.jpg, même
// dessin, échelle 0,75) ; 15 routes droites : l'anneau (5, port à port entre voisines) + 10 routes port → île, égales.
// V17.12 (retour de bêta du 23/11) : îles encore écartées (assets/carte-arken-v17-12.jpg, cadre 1826 × 1900), même taille ;
// uniquement visuel (les durées ne dépendent pas de la longueur dessinée : equalSeaRoutes).
// Même format que arkenV1Map (voir validate-map.js) : le moteur ne lit que les identifiants,
// les voisinages terrestres et les routes maritimes ; la géométrie ne sert qu'à l'affichage.
import { MAP_SCHEMA_VERSION } from '../domain/constants.js';
import { ARKEN_V9_DATA as D } from './arken-v9-data.js';

// Nouvelle carte = nouvel identifiant. Une sauvegarde faite sur la carte V6 ('arken-v1-original-map')
// n'est pas reprise sur cette carte : l'accueil l'explique et propose une nouvelle partie (app.js).
export const ARKEN_V9_MAP_ID = 'arken-v9-leonardo';
const SEA_ZONE = 'mer-arken';

// V17.14 (demande de Jack du 30/11/2026 : « déplace les capitales en dehors des ports pour chaque nation ») : toutes les
// capitales sont à l'intérieur des terres, comme Valmorne. Choix : la province sans port voisine des DEUX ports de la nation
// (Roc-Épine, Noireflamme, Solmara, comme Valmorne) ; Oroël n'en a pas (Nordhème ne touche que Glacenoire) : Tréfond.
// Seules les nouvelles parties sont concernées (une partie en cours garde sa capitale, state.nations[id].capitalId).
export const CAPITALS_V9 = Object.freeze({ valmorne: 'p01', 'roc-epine': 'p06', noireflamme: 'p10', oroel: 'p16', aurel: 'p20' });
export const nationsV9 = Object.freeze(D.nations.map(n => Object.freeze({ ...n, capital: CAPITALS_V9[n.id] })));

const xy = ([x, y]) => ({ x, y });

export const arkenV9Map = Object.freeze({
  schemaVersion: MAP_SCHEMA_VERSION,
  id: ARKEN_V9_MAP_ID,
  status: 'v9-beta',
  nations: nationsV9,
  // Repère d'affichage : l'image de fond et toutes les coordonnées partagent ce cadre.
  frame: { width: D.imageSize[0], height: D.imageSize[1] },
  image: { href: D.source, width: D.imageSize[0], height: D.imageSize[1] },
  islands: D.islands,
  // L'ordre p01..p20 est conservé. Capitale : `capital` de la nation (V17.14), sinon sa 1re province. p21 vient après.
  provinces: D.provinces.map(p => ({
    id: p.id,
    name: p.name,
    initialOwner: p.nation, // V16.2 : null pour l'île mystérieuse (neutre)
    ...(p.neutral ? { neutral: true } : {}),
    biome: p.biome,
    landmassId: p.island,
    geometry: { type: 'polygon', points: p.polygon },
    markerAnchor: xy(p.center),
    landConnections: [...p.landNeighbors],
    coastal: p.coastal,
    port: p.port ? { seaZoneId: SEA_ZONE, anchor: xy(p.port.anchor) } : null,
    coastalReach: p.port ? [SEA_ZONE] : []
  })),
  // Mécanique V6 inchangée : une route n'est utilisable que si les deux ports sont construits.
  seaZones: [{ id: SEA_ZONE, connections: [] }],
  // V17.11 : durées égales par type de route (sea-routes.js routeTurns) : anneau = RULES.naval.ringTurns, île = routeTurns.
  equalSeaRoutes: true,
  maritimeRoutes: D.seaRoutes.map(r => [r.from, r.to]),
  // Tracé des routes (affichage et flèches d'ordres) : ancre du port de départ → waypoints → port d'arrivée.
  seaLanes: D.seaRoutes.map(r => ({ from: r.from, to: r.to, waypoints: r.waypoints.map(xy), length: r.length })),
  decorativeIslands: [],
  visibleRoutes: []
});

export const provinceByIdV9 = id => arkenV9Map.provinces.find(p => p.id === id);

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

// V17.15 (Jack, 30/11/2026 : « des routes maritimes pour que chaque nation puisse aller chez chaque nation ; un seul port par
// nation puisqu'on peut aller de partout ») : un port par nation, voisin de sa capitale, choisi pour qu'aucune route droite
// ne traverse une île (tools : vérification par segments) ; 10 routes de nation à nation (toutes les paires) + 5 vers l'île.
// Durées : voisines sur la couronne 2 tours (40 jours), nations opposées 3 tours (60 jours), île 4 tours (80 jours).
export const PORTS_V9 = Object.freeze({ valmorne: 'p03', 'roc-epine': 'p07', noireflamme: 'p09', oroel: 'p13', aurel: 'p19' });
const RING = ['valmorne', 'oroel', 'noireflamme', 'aurel', 'roc-epine'];
export const FAR_ROUTE_TURNS = 3;
const KEPT_PORTS = new Set([...Object.values(PORTS_V9), 'p21']);
const ownerOf = id => D.provinces.find(p => p.id === id)?.nation;
const ringNeighbors = (a, b) => { const i = RING.indexOf(ownerOf(a)), j = RING.indexOf(ownerOf(b)); return (i - j + 5) % 5 === 1 || (j - i + 5) % 5 === 1; };
const portIds = Object.values(PORTS_V9);
const anchorOf = id => D.provinces.find(p => p.id === id).port.anchor;
const SEA_ROUTES_V17_15 = [
  ...portIds.flatMap((a, i) => portIds.slice(i + 1).map(b => ({ from: a, to: b, far: !ringNeighbors(a, b) }))),
  ...portIds.map(a => ({ from: a, to: 'p21', far: false }))
].map(r => ({ ...r, waypoints: [], length: Math.round(Math.hypot(anchorOf(r.from)[0] - anchorOf(r.to)[0], anchorOf(r.from)[1] - anchorOf(r.to)[1])) }));

/**
 * V17.15 : `classic` = géographie d'avant la V17.15 (2 ports par nation, anneau de 5 routes + 10 routes vers l'île). Elle ne
 * sert plus qu'aux tests du tour par tour (mode gelé depuis la V17.9) ; le jeu utilise arkenV9Map (un port par nation).
 */
function buildMap(classic) {
  const routes = classic ? D.seaRoutes.map(r => ({ ...r, far: false })) : SEA_ROUTES_V17_15;
  const keep = id => classic || KEPT_PORTS.has(id);
  return Object.freeze({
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
    port: p.port && keep(p.id) ? { seaZoneId: SEA_ZONE, anchor: xy(p.port.anchor) } : null, // V17.15 : un port par nation
    coastalReach: p.port && keep(p.id) ? [SEA_ZONE] : []
  })),
  // Mécanique V6 inchangée : une route n'est utilisable que si les deux ports sont construits.
  seaZones: [{ id: SEA_ZONE, connections: [] }],
  // V17.11 : durées égales par type de route (sea-routes.js routeTurns) : anneau = RULES.naval.ringTurns, île = routeTurns.
  equalSeaRoutes: true,
  maritimeRoutes: routes.map(r => [r.from, r.to]),
  // V17.15 : routes entre nations non voisines sur la couronne (plus longues : FAR_ROUTE_TURNS).
  farSeaRoutes: routes.filter(r => r.far).map(r => [r.from, r.to]),
  // Tracé des routes (affichage et flèches d'ordres) : ancre du port de départ → waypoints → port d'arrivée.
  seaLanes: routes.map(r => ({ from: r.from, to: r.to, waypoints: r.waypoints.map(xy), length: r.length, ...(r.far ? { far: true } : {}) })),
  decorativeIslands: [],
  visibleRoutes: []
});
}
export const arkenV9Map = buildMap(false);
/** V17.15 : géographie d'avant (tests du tour par tour seulement). */
export const arkenV9MapClassic = buildMap(true);

export const provinceByIdV9 = id => arkenV9Map.provinces.find(p => p.id === id);

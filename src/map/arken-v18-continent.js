// V18 — Deuxième carte : le super-continent (docs/V18-cahier-des-charges.md, demande de Jack du 01/12/2026).
// Un seul continent, entouré de mer, partagé entre les 5 nations (joueur + 4 IA). Sur cette carte UNIQUEMENT : aucun port,
// aucune route maritime, pas d'île mystérieuse ; toute la guerre se fait par la terre.
// Géométrie : tools/carte/continent-v18.py (image + src/map/arken-v18-continent-data.js), même cadre que la carte des îles
// (1826 × 1900) : zoom, bouclage horizontal, océan décoratif et fond de mer (V17.18.1) fonctionnent à l'identique.
// Équilibre par construction : 5 parts identiques autour d'un massif central infranchissable (« Monts du Cœur »). Chaque
// nation a une capitale côtière entourée de ses 3 autres provinces ; elle touche ses 2 voisines de la couronne (mêmes
// voisines que sur la carte des îles) par son intérieur et par chacun de ses flancs. Les repères des provinces (qui fixent
// les durées de marche) sont les mêmes à une rotation près pour toutes les nations.
// Même format que arkenV9Map (validate-map.js) : le moteur ne lit que les identifiants et les voisinages.
import { MAP_SCHEMA_VERSION } from '../domain/constants.js';
import { ARKEN_V18_CONTINENT_DATA as D } from './arken-v18-continent-data.js';

export const CONTINENT_MAP_ID = 'arken-v18-continent';
export const CAPITALS_CONTINENT = Object.freeze({ ...D.capitals });
/**
 * Distance de référence des marches à terre sur cette carte (RULES.realtime.durations.landDistance.reference = 183,75 sur
 * la carte des îles). Choisie pour que la marche moyenne entre deux provinces voisines dure 20 jours, comme sur la carte des
 * îles (moyenne mesurée : 20,3 jours) : flancs 16-17 jours, capitale ↔ intérieur 21 jours, flanc ↔ intérieur 23 jours,
 * intérieur ↔ intérieur voisin 22 jours (test tests/v18-continent.test.js).
 */
export const CONTINENT_LAND_REFERENCE = 274;
const xy = ([x, y]) => ({ x, y });
export const nationsContinent = Object.freeze(D.nations.map(n => Object.freeze({ ...n, capital: CAPITALS_CONTINENT[n.id] })));

export const continentMap = Object.freeze({
  schemaVersion: MAP_SCHEMA_VERSION,
  id: CONTINENT_MAP_ID,
  status: 'v18',
  // V18 : marqueur lu par l'interface et le moteur (« pas de mer sur cette carte »).
  landOnly: true,
  label: 'Super-continent',
  landDistanceReference: CONTINENT_LAND_REFERENCE,
  // Départ : aucun complément par nation (le « bonus juste » de la V17.17 compense la géographie des îles, pas celle-ci).
  realtimeStart: Object.freeze({ nation: Object.freeze({}) }),
  nations: nationsContinent,
  frame: { width: D.imageSize[0], height: D.imageSize[1] },
  image: { href: D.source, width: D.imageSize[0], height: D.imageSize[1] },
  // Les « îles » du ballon d'observation deviennent les terres de chaque nation (balloons.js : voisines par la terre).
  islands: D.regions,
  massif: { name: D.massif.name, x: D.center[0], y: D.center[1], radius: D.massif.radius },
  provinces: D.provinces.map(p => ({
    id: p.id,
    name: p.name,
    initialOwner: p.nation,
    biome: p.biome,
    landmassId: 'super-continent',
    geometry: { type: 'polygon', points: p.polygon },
    markerAnchor: xy(p.center),
    landConnections: [...p.landNeighbors],
    coastal: false, // aucun accès à l'eau : ni port, ni débarquement
    port: null,
    coastalReach: []
  })),
  seaZones: [],
  equalSeaRoutes: true,
  maritimeRoutes: [],
  farSeaRoutes: [],
  seaLanes: [],
  decorativeIslands: [],
  visibleRoutes: []
});

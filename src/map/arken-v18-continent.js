// V18 — Deuxième carte : le super-continent (docs/V18-cahier-des-charges.md, demande de Jack du 01/12/2026).
// Un seul continent, entouré de mer, partagé entre les 5 nations (joueur + 4 IA). Sur cette carte UNIQUEMENT : aucun port,
// aucune route maritime, pas d'île mystérieuse ; toute la guerre se fait par la terre.
// Géométrie : tools/carte/continent-v18.py (image + src/map/arken-v18-continent-data.js), même cadre que la carte des îles
// (1826 × 1900) : zoom, bouclage horizontal, océan décoratif et fond de mer (V17.18.1) fonctionnent à l'identique.
// V18.1 (Jack, 09/12/2026 : « ça ressemble à une pizza ») : le continent est la FUSION des deux grands continents décoratifs
// « Terres inconnues » (tools/carte/continents-decor.py), plus de disque ni de massif central (Monts du Cœur retirés). Les
// voisinages suivent la géographie : 1 à 3 nations voisines. Une nation désavantagée par sa place reçoit un bonus de position
// (RULES.mapPositionBonus), réglé par la batterie (docs/V18.1-cahier-des-charges.md, « Équilibre »).
// Même format que arkenV9Map (validate-map.js) : le moteur ne lit que les identifiants et les voisinages.
import { MAP_SCHEMA_VERSION } from '../domain/constants.js';
import { ARKEN_V18_CONTINENT_DATA as D } from './arken-v18-continent-data.js';

export const CONTINENT_MAP_ID = 'arken-v18-continent';
export const CAPITALS_CONTINENT = Object.freeze({ ...D.capitals });
/**
 * Distance de référence des marches à terre sur cette carte (RULES.realtime.durations.landDistance.reference = 183,75 sur
 * la carte des îles). Calculée par le générateur pour que la marche moyenne entre deux provinces voisines dure 20 jours,
 * comme sur la carte des îles (test tests/v18-continent.test.js).
 */
export const CONTINENT_LAND_REFERENCE = D.landDistanceReference;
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
  // V18.1 : bande décorative propre à cette carte (d'autres formes que les « Terres inconnues » fusionnées ici).
  decor: Object.freeze({ href: D.decor.href, labels: D.decor.labels }),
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

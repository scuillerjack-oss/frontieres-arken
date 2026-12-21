// V20 — Mini-carte du tutoriel (docs/V20-tutoriel-carte-cahier-des-charges.md) : une carte DÉDIÉE qui réunit les deux vraies
// cartes en petit — un continent (Valmorne, son voisin Oroël, une bande de Terres sauvages) et, de l'autre côté d'un bras de
// mer, l'île de Roc-Épine avec un port. 3 nations, 11 provinces t01…t11 (jamais dans une vraie partie ni une vraie sauvegarde).
// Même format que les vraies cartes (validate-map.js : `tutorial: true` lève seulement la règle « 5 nations × 4 provinces »).
// Géométrie : tools/carte/tuto-v20.py (image + src/map/arken-tuto-data.js). Le moteur ne lit que les identifiants,
// les voisinages, la route maritime et les repères (durées de marche).
import { MAP_SCHEMA_VERSION } from '../domain/constants.js';
import { ARKEN_TUTO_DATA as D } from './arken-tuto-data.js';

export const TUTO_MAP_ID = 'arken-tuto';
const SEA_ZONE = 'mer-tuto';
const xy = ([x, y]) => ({ x, y });
export const tutoMap = Object.freeze({
  schemaVersion: MAP_SCHEMA_VERSION,
  id: TUTO_MAP_ID,
  status: 'v20-tutoriel',
  tutorial: true,
  nations: D.nations.map(n => Object.freeze({ ...n, capital: D.capitals[n.id] })),
  wild: Object.freeze({ ...D.wild, ring: true }),
  frame: { width: D.imageSize[0], height: D.imageSize[1] },
  image: { href: D.source, width: D.imageSize[0], height: D.imageSize[1] },
  islands: D.regions.filter(r => r.nation),
  landDistanceReference: D.landDistanceReference,
  // Tutoriel : aucun bonus de position ni « bonus juste » (troupes de départ réglées par le scénario).
  realtimeStart: { nation: {} },
  provinces: D.provinces.map(p => ({
    id: p.id,
    name: p.name,
    initialOwner: p.nation ?? null,
    biome: p.biome,
    landmassId: p.id >= 't07' && p.id <= 't09' ? 'ile-roc-epine' : 'continent-tuto',
    ...(p.wild ? { wild: true, stronghold: false } : {}),
    geometry: { type: 'polygon', points: p.polygon },
    markerAnchor: xy(p.center),
    landConnections: [...p.landNeighbors],
    coastal: p.coastal,
    port: p.port ? { seaZoneId: SEA_ZONE, anchor: xy(p.port.anchor) } : null,
    coastalReach: p.port ? [SEA_ZONE] : []
  })),
  seaZones: [{ id: SEA_ZONE, connections: [] }],
  equalSeaRoutes: true,
  maritimeRoutes: D.seaRoutes.map(r => [r.from, r.to]),
  farSeaRoutes: [],
  seaLanes: D.seaRoutes.map(r => ({ from: r.from, to: r.to, waypoints: r.waypoints.map(xy), length: r.length })),
  decorativeIslands: [],
  visibleRoutes: []
});

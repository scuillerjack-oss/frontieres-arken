// V19.1 — L'anneau des Terres sauvages (docs/V19.1-cahier-des-charges.md, retour de bêta de Jack du 14/12/2026 : « 5-6
// territoires max, des grands territoires allongés (pas larges), qui viennent prendre le tour du continent »).
// Même super-continent (identifiant `arken-v18-continent`, mêmes nations, provinces c01…c20 et mêmes voisinages entre elles),
// bordé par 6 bandes sauvages b01…b06, longues et étroites, qui font le tour de la côte avec un bras de mer entre deux bandes ;
// chacune des 5 nations touche au moins une bande. Seules les NOUVELLES parties la jouent (marqueur `mapVersion` 20) : une
// partie commencée en V19 (`mapVersion` 19) garde la carte de la V19 (arken-v19-continent.js), une partie d'avant la V19 la
// carte de la V18.1 (maps.js, mapOfState).
// Géométrie : tools/carte/continent-v18.py --v191 (image + src/map/arken-v191-continent-data.js).
import { MAP_SCHEMA_VERSION } from '../domain/constants.js';
import { ARKEN_V191_CONTINENT_DATA as D } from './arken-v191-continent-data.js';
import { CONTINENT_MAP_ID, continentMap } from './arken-v18-continent.js';

export const CONTINENT_MAP_VERSION_V191 = D.mapVersion; // 20 : marqueur de version de carte écrit dans la sauvegarde
const xy = ([x, y]) => ({ x, y });
export const continentMapV191 = Object.freeze({
  ...continentMap,
  schemaVersion: MAP_SCHEMA_VERSION,
  id: CONTINENT_MAP_ID,
  mapVersion: D.mapVersion,
  status: 'v19.1',
  landDistanceReference: D.landDistanceReference,
  // V19 : la terre sauvage (nom, peuple, couleur, emblème) ; V19.1 : en bandes séparées autour du continent (une étiquette par bande).
  wild: Object.freeze({ ...D.wild, ring: true }),
  frame: { width: D.imageSize[0], height: D.imageSize[1] },
  image: { href: D.source, width: D.imageSize[0], height: D.imageSize[1] },
  islands: D.regions.filter(r => r.nation),
  provinces: D.provinces.map(p => ({
    id: p.id,
    name: p.name,
    initialOwner: p.nation ?? null,
    biome: p.biome,
    landmassId: 'super-continent',
    ...(p.wild ? { wild: true, stronghold: Boolean(p.stronghold) } : {}),
    geometry: { type: 'polygon', points: p.polygon },
    markerAnchor: xy(p.center),
    landConnections: [...p.landNeighbors],
    coastal: false,
    port: null,
    coastalReach: []
  }))
});

// V19 — Le super-continent et ses Terres sauvages (docs/V19-barbares-cahier-des-charges.md, demande de Jack du 12/12/2026).
// Même carte que la V18.1 (même identifiant `arken-v18-continent`, mêmes nations, mêmes provinces c01…c20 et mêmes
// voisinages entre elles), réduite et longée à l'est et au sud par une terre sauvage de 12 provinces b01…b12 tenues par les
// Barbares (`wild: true`, aucun propriétaire au départ). Seules les NOUVELLES parties la jouent : une partie commencée avant
// la V19 n'a pas de marqueur `mapVersion` et reste sur la carte de la V18.1, sans Barbares (maps.js, mapOfState).
// Géométrie : tools/carte/continent-v18.py --v19 (image + src/map/arken-v19-continent-data.js).
import { MAP_SCHEMA_VERSION } from '../domain/constants.js';
import { ARKEN_V19_CONTINENT_DATA as D } from './arken-v19-continent-data.js';
import { CONTINENT_MAP_ID, continentMap } from './arken-v18-continent.js';

export const CONTINENT_MAP_VERSION = D.mapVersion; // 19 : marqueur de version de carte écrit dans la sauvegarde
export const WILD_REGION = Object.freeze({ ...D.wild });
const xy = ([x, y]) => ({ x, y });
export const continentMapV19 = Object.freeze({
  ...continentMap,
  schemaVersion: MAP_SCHEMA_VERSION,
  id: CONTINENT_MAP_ID,
  mapVersion: D.mapVersion,
  status: 'v19',
  landDistanceReference: D.landDistanceReference,
  // V19 : la terre sauvage (nom, peuple, couleur, emblème) ; lu par le moteur (barbarians.js) et l'interface.
  wild: WILD_REGION,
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

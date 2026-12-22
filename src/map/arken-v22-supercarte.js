// V22 — La super-carte (docs/V22-super-carte-cahier-des-charges.md, décisions de Jack du 21/12/2026). 3e carte du menu ;
// les îles et le super-continent ne changent pas.
// Le continent d'Arken fait le tour de la MER INTÉRIEURE. 5 nations × 7 provinces (6 sur le continent, dont la capitale et
// le port, + l'île de la nation, face à son port) ; dehors, 5 bandes barbares à cheval sur les frontières ; dans la mer,
// 5 îles barbares (face aux frontières, à égale distance de deux nations) et, au centre, l'île mystérieuse des Gardiens
// (3 provinces). Les 5 parts sont la même construction tournée d'un cinquième de tour (équité, précision de Jack du 21/12).
// Mer : chaque nation a UN port sur le continent ; routes (toutes de 40 jours) : port ↔ île de la nation ; île de la nation
// ↔ les 2 îles barbares voisines ↔ sa province de l'île mystérieuse. Toute la mer passe donc par les îles.
// Identifiants s01…s48 (aucune collision avec p01…p21, c01…c20, b01…b12) : voir tools/carte/supercarte-v22.py.
// Même format que les autres cartes (validate-map.js) : le moteur ne lit que les identifiants, voisinages et routes.
import { MAP_SCHEMA_VERSION } from '../domain/constants.js';
import { ARKEN_V22_SUPERCARTE_DATA as D } from './arken-v22-supercarte-data.js';

export const SUPERCARTE_MAP_ID = 'arken-v22-supercarte';
export const SUPERCARTE_CAPITALS = Object.freeze({ ...D.capitals });
export const SUPERCARTE_PORTS = Object.freeze({ ...D.ports });
/** Agrandissement de toute la carte à l'écran (map-touch.js viewScaleOf) : provinces plus grandes, icônes de même taille. */
export const SUPERCARTE_VIEW_SCALE = 2;
const xy = ([x, y]) => ({ x, y });
const nations = Object.freeze(D.nations.map(n => Object.freeze({ ...n, capital: SUPERCARTE_CAPITALS[n.id] })));
const SEA_ZONE = 'mer-interieure';

export const supercarteMap = Object.freeze({
  schemaVersion: MAP_SCHEMA_VERSION,
  id: SUPERCARTE_MAP_ID,
  status: 'v22',
  label: 'Super-carte',
  provincesPerNation: 7,
  // V22.0.1 : seuils « en provinces » de l'IA et de la coalition × 1,5 (map-scale.js ; V22.0 : × 7 / 4).
  thresholdScale: 1.5,
  // V22.0.1 : leviers d'IA propres à la carte, prêts mais à 0 (essayés sans effet mesurable sur le joueur fonceur : cahier V22) :
  // aiMarginAdd (marge d'attaque), aiAttackScale (attaques par fenêtre), aiSpendLots (recrutement).
  // V23 : défense de l'IA renforcée sur cette carte (realtime/ai-defense.js) — 4 provinces donneuses, parts plus grandes, marge 1,1,
  // 3 menaces par décision, recrues jusqu'à 80 % de l'or : le fonceur passe de 91 % (V22.0.1) à 46 % (batterie : cahier V23).
  aiDefense: Object.freeze({ maxDonors: 4, shares: Object.freeze([.85, .7, .5, .35]), holdMargin: 1.1, hopeless: .6, recruitShare: .8, menaceProvinces: 3 }),
  viewScale: SUPERCARTE_VIEW_SCALE,
  // Chrono propre à la carte (Jack : « au lieu de 20 ans, 30 ») ; partie courte : 10 ans (même rapport). Écrit dans la sauvegarde.
  realtimeYears: Object.freeze({ normal: 30, short: 10 }),
  landDistanceReference: D.landDistanceReference,
  // Départ : même trésor pour tous (les 5 parts sont identiques : pas de « bonus juste » des îles).
  realtimeStart: Object.freeze({ nation: Object.freeze({}) }),
  nations,
  // Garnisons barbares de départ : bandes × 0,8 (200), îles barbares × 0,6 (150) ; horde des invasions × 0,6 — réglés par la batterie (cahier V22).
  wild: Object.freeze({ ...D.wild, ring: true, garrisonScale: .8, isleScale: .6, hordeScale: .8 }), // horde × 0,8 (V22.0.1 ; V22.0 : 0,6 — batterie : cahier V22)
  guardians: Object.freeze({ ...D.guardians }),
  seaName: D.seaName,
  ring: Object.freeze([...D.ring]),
  frame: { width: D.imageSize[0], height: D.imageSize[1] },
  image: { href: D.source, width: D.imageSize[0], height: D.imageSize[1] },
  islands: D.regions.filter(r => r.nation),
  decor: Object.freeze({ href: D.decor.href, labels: [] }),
  provinces: D.provinces.map(p => ({
    id: p.id,
    name: p.name,
    initialOwner: p.nation ?? null,
    biome: p.biome,
    landmassId: p.landmass,
    ...(p.wild ? { wild: true, stronghold: false } : {}),
    ...(p.guardian ? { guardian: true } : {}),
    ...(p.sanctuary ? { sanctuary: true } : {}),
    ...(p.isle ? { isle: true } : {}),
    geometry: { type: 'polygon', points: p.polygon },
    markerAnchor: xy(p.center),
    landConnections: [...p.landNeighbors],
    coastal: Boolean(p.port),
    port: p.port ? { seaZoneId: SEA_ZONE, anchor: xy(p.port.anchor) } : null,
    coastalReach: p.port ? [SEA_ZONE] : []
  })),
  seaZones: [{ id: SEA_ZONE, connections: [] }],
  // Durées par longueur (sea-routes.js seaTravelTurns) : toutes les routes font moins de 2 étapes → 40 jours.
  equalSeaRoutes: false,
  maritimeRoutes: D.seaLanes.map(l => [l.from, l.to]),
  farSeaRoutes: [],
  seaLanes: D.seaLanes.map(l => ({ from: l.from, to: l.to, waypoints: [], length: l.length })),
  decorativeIslands: [],
  visibleRoutes: []
});

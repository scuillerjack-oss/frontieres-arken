// V15.0 : app.js et game-engine.js sont découpés en modules. Les tests qui inspectent le code source lisent donc
// l'ENSEMBLE des morceaux, dans l'ordre logique : une règle vérifiée sur « app.js » reste vérifiée sur toute l'interface.
// Un nouveau fichier oublié dans ces listes fait échouer les tests : aucun morceau ne peut échapper à l'inspection.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const UI = ['base', 'session', 'tutorials', 'map-view', 'province-sheet', 'diplomacy-screen', 'event-popups', 'talk-screen',
  'turn-flow', 'turn-anim', 'audio', 'boosts-ui', 'game-flow', 'balloon-ui', 'live-ui', 'realtime-ui', 'food-ui', 'realtime-battles-ui', 'map-units-layer', 'ad-ui', 'premium-ui', 'ranking-ui', 'sea-contact-ui'];
const ENGINE = ['shared', 'income', 'sea-routes', 'orders', 'diplomacy', 'battles', 'production', 'convoys', 'bombard', 'recovery',
  'ai-naval', 'ai', 'ai-help', 'coalition', 'journal', 'turn', 'balloons', 'ai-island', 'ai-barbarians', 'ai-sea-lands']; // V19 : ai-barbarians ; V22 : ai-sea-lands
// V17.1 : moteur du temps réel (src/domain/realtime/), lu avec le moteur (mêmes règles de pureté).
export const REALTIME = Object.freeze(['rules', 'clock', 'marches', 'day', 'create', 'food', 'battles', 'ai-schedule', 'personalities', 'ranking', 'end', 'itinerary', 'joint', 'help-missions', 'redirect', 'invasions', 'ai-defense']); // V19 : invasions // V17.18 : redirect // V17.2 : battles ; V17.5 : ai-schedule ; V17.5b : personalities ; V17.8 : ranking, end

/** V15.3 : modules du domaine ajoutés hors de engine/ (lus par tests/v15-3.test.js, qui vérifie qu'ils restent purs). */
export const DOMAIN_MODULES_V15_3 = Object.freeze(['src/domain/difficulty.js', 'src/domain/nations.js']);

/** V15.4 : nouveaux modules du domaine, lus par tests/v15-4.test.js (purs, sans date). */
export const DOMAIN_MODULES_V15_4 = Object.freeze(['src/domain/game-length.js', 'src/domain/palmares.js']);

/** V16.2 : nouveau module du domaine hors de engine/ (île mystérieuse), lu par tests/v16-2.test.js (pur). */
export const DOMAIN_MODULES_V16_2 = Object.freeze(['src/domain/mystery-island.js']);

/** V17.6 : module de présentation pur de la carte « façon AM 3 » (lu par tests/v17-6.test.js : sans DOM, en cache hors ligne). */
export const PRESENTATION_MODULES_V17_6 = Object.freeze(['src/presentation/map-am3-view.js']);

/** V17.4 : module de présentation pur de la nourriture (lu par tests/v17-4.test.js : sans DOM, en cache hors ligne). */
export const PRESENTATION_MODULES_V17_4 = Object.freeze(['src/presentation/food-view.js']);

/** V17.3 : module de présentation pur du temps réel (lu par tests/v17-3.test.js : sans DOM, en cache hors ligne). */
export const PRESENTATION_MODULES_V17_3 = Object.freeze(['src/presentation/realtime-view.js', 'src/presentation/realtime-clock.js']);

/** V18.4 : module de présentation pur de « Grouper » (lu par tests/v18-4.test.js : sans DOM, en cache hors ligne). */
export const PRESENTATION_MODULES_V18_4 = Object.freeze(['src/presentation/group-view.js']);

/** V18 : modules de la deuxième carte (super-continent) et registre des cartes (lus par tests/v18-continent.test.js : en cache hors ligne). */
export const MAP_MODULES_V18 = Object.freeze(['src/map/maps.js', 'src/map/arken-v18-continent.js', 'src/map/arken-v18-continent-data.js']);

/** V19 : Barbares — modules du domaine (purs), de présentation (purs) et de la carte des Terres sauvages (lus par tests/v19-barbares.test.js). */
export const DOMAIN_MODULES_V19 = Object.freeze(['src/domain/barbarians.js', 'src/domain/barbarian-texts.js']);
/** V19.3 : module de présentation pur de l'écran Échanges (propositions et annonces ; lu par tests/v19-3.test.js). */
export const PRESENTATION_MODULES_V19_3 = Object.freeze(['src/presentation/echanges-view.js']);
export const PRESENTATION_MODULES_V19 = Object.freeze(['src/presentation/barbarians-view.js']);
/** V19.6 : textes des fins de partie (but du jeu, aide, tutoriel). */
export const DOMAIN_MODULES_V19_6 = Object.freeze(['src/domain/victory-texts.js']);
/** V19.6.1 : partition de la musique d'ambiance (pure, sans DOM ni Web Audio ; lue par tests/v19-6-1-musique.test.js). */
export const PRESENTATION_MODULES_V19_6_1 = Object.freeze(['src/presentation/music-score.js']);
export const MAP_MODULES_V19 = Object.freeze(['src/map/arken-v19-continent.js', 'src/map/arken-v19-continent-data.js', 'src/map/arken-v191-continent.js', 'src/map/arken-v191-continent-data.js']); // V19.1 : l'anneau
/** V20 : mini-carte du tutoriel (lus par tests/v20-tutoriel.test.js : en cache hors ligne). */
export const MAP_MODULES_V20 = Object.freeze(['src/map/arken-tuto-map.js', 'src/map/arken-tuto-data.js']);

/** V22 : la super-carte — modules du domaine (purs) et de la carte (lus par tests/v22-supercarte.test.js : en cache hors ligne). */
export const DOMAIN_MODULES_V22 = Object.freeze(['src/domain/guardians.js', 'src/domain/map-scale.js', 'src/domain/engine/ai-sea-lands.js']);
export const MAP_MODULES_V22 = Object.freeze(['src/map/arken-v22-supercarte.js', 'src/map/arken-v22-supercarte-data.js']);

/** V19.4 : pastille touchable — modules de présentation purs (lus par tests/v19-4-pastilles.test.js : sans DOM, en cache hors ligne). */
export const PRESENTATION_MODULES_V19_4 = Object.freeze(['src/presentation/map-touch.js', 'src/presentation/troop-sheet-view.js', 'src/presentation/projects-view.js', 'src/presentation/missions-view.js']);

function group(dir, names, first) {
  const present = readdirSync(join(root, dir)).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)).sort();
  if (present.join() !== [...names].sort().join()) throw new Error(`${dir} : liste à tenir à jour dans tests/helpers/sources.js`);
  return [first, ...names.map(n => `${dir}/${n}.js`)];
}
/** V21 : récompenses des pubs récompensées (module du domaine, pur). */
export const DOMAIN_MODULES_V21 = Object.freeze(['src/domain/rewards.js']);
/** V21 : modules de présentation purs (fenêtre de choix du bonus 🎁). */
export const PRESENTATION_MODULES_V21 = Object.freeze(['src/presentation/rewards-view.js']);

export const appFiles = () => group('src/presentation/ui', UI, 'app.js');
export const engineFiles = () => [...group('src/domain/engine', ENGINE, 'src/domain/game-engine.js'), ...group('src/domain/realtime', REALTIME, null).slice(1)];
export const realtimeFiles = () => group('src/domain/realtime', REALTIME, null).slice(1);
const raw = p => readFileSync(join(root, p), 'utf8');

/** Comme lire le fichier, mais « app.js » et « game-engine.js » donnent tout le code de l'interface / du moteur. */
export function readSource(p) {
  const files = p === 'app.js' ? appFiles() : p === 'src/domain/game-engine.js' ? engineFiles() : [p];
  return files.map(raw).join('\n');
}

/** Même code, sans les retours à la ligne de mise en forme : pour vérifier un enchaînement exact quelle que soit la coupure. */
export const flatSource = p => readSource(p).replace(/\\\n/g, '').replace(/\n\s*/g, '');

import { SAVE_SCHEMA_VERSION, SHORT_GAME_SCHEMA_VERSION, LAND_UNIT_TYPES, START_UNITS } from '../domain/constants.js';
import { newMysteryProvince } from '../domain/mystery-island.js';
import { garrisonFactor, newBarbarianProvince, newBarbariansState, startGarrison } from '../domain/barbarians.js';
import { guardianGarrison, newGuardianProvince } from '../domain/guardians.js';
import { DEFAULT_GAME_LENGTH, sanitizeGameLength } from '../domain/game-length.js';
import { validateMapDefinition } from '../map/validate-map.js';
import { emptyStory } from '../domain/story.js';
import { aiGoldPct, sanitizeDifficulty } from '../domain/difficulty.js';
import { assignLeaders, initialTension, ARCHETYPE_TO_LEGACY_TRAIT } from '../domain/leaders.js';

const emptyUnits = () => Object.fromEntries(LAND_UNIT_TYPES.map(id => [id, 0]));
// V10 : blessures (PV perdus) par type d'unité, navires compris. Voir src/domain/combat.js.
export const emptyWounds = () => Object.fromEntries([...LAND_UNIT_TYPES, 'warship'].map(id => [id, 0]));

/**
 * V17.14 : capitale de départ d'une nation. `inland` (parties en temps réel, les seules jouables) : `capital` de la carte,
 * hors des ports ; sinon (tour par tour, gardé pour les tests de non-régression) : sa 1re province, comme avant.
 */
export function capitalOf(map, nationId, inland = false) {
  const set = inland ? map.nations?.find(n => n.id === nationId)?.capital : null;
  if (set && map.provinces.some(p => p.id === set && p.initialOwner === nationId)) return set;
  return map.provinces.find(p => p.initialOwner === nationId)?.id ?? null;
}
export function createGameState({ map, playerNationId, seed = 'arken-v0', difficulty, gameLength, previousLeaders = null, inlandCapitals = false }) {
  const checked = validateMapDefinition(map);
  if (!checked.valid) throw new Error(`invalid_map:${checked.errors.join(',')}`);
  const nationIds = map.nations.map(n => n.id);
  if (!nationIds.includes(playerNationId)) throw new Error('invalid_player_nation');
  const capitals=Object.fromEntries(nationIds.map(id=>[id,capitalOf(map,id,inlandCapitals)]));
  // V11 : 4 archétypes redistribués selon la graine entre les nations IA, cachés au joueur (docs/V11-contrat.md).
  // V17.13 : jamais le même caractère que la partie précédente pour une même nation (previousLeaders, facultatif).
  const leaders = assignLeaders(seed, nationIds.filter(id => id !== playerNationId), previousLeaders);
  const startUnits = id => ({ ...emptyUnits(), ...(Object.values(capitals).includes(id) ? START_UNITS.capital : START_UNITS.province) });
  // V16.2 : garnison de l'île mystérieuse = 3 × toutes les troupes d'une nation en début de partie, lues sur l'état initial.
  const firstNation = map.provinces.filter(p => p.initialOwner === nationIds[0]);
  const nationTotal = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, firstNation.reduce((n, p) => n + startUnits(p.id)[k], 0)]));
  const state = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    mapId: map.id,
    seed,
    difficulty: sanitizeDifficulty(difficulty), // V15.3 : Facile, Normal ou Difficile
    turn: 1,
    turnPhase: 'planning',
    clock: { turnHours: 6 },
    playerNationId,
    controllers: Object.fromEntries(nationIds.map(id => [id, id === playerNationId ? 'human' : 'ai'])),
    nations: Object.fromEntries(nationIds.map(id => [id, { treasury: 120, eliminated: false, capitalId:capitals[id] }])),
    // V16.2 : une province neutre (l'île mystérieuse) n'a pas de nation : garnison neutre, voir mystery-island.js.
    provinces: Object.fromEntries(map.provinces.map(p => [p.id, p.neutral ? newMysteryProvince(nationTotal) : p.wild ? newBarbarianProvince(startGarrison(p.stronghold, garrisonFactor({ difficulty: sanitizeDifficulty(difficulty) }) * ((p.isle ? Number(map.wild?.isleScale) : Number(map.wild?.garrisonScale)) || 1)))
      : p.guardian ? newGuardianProvince(guardianGarrison(p.sanctuary, garrisonFactor({ difficulty: sanitizeDifficulty(difficulty) })), p.sanctuary, p.port) : { // V22 : les Gardiens
      ownerId: p.initialOwner,
      units: startUnits(p.id),
      warships: 0,
      wounds: emptyWounds(),
      // `portSite` is geographic eligibility; a port must be built and paid for.
      portSite: Boolean(p.port),
      buildings: { bank: 0, factory: 0, fort: 0, port: 0 }
    }])),
    seaForces: {}, orders: [], productionQueue: [], diplomacy: { wars: [], treaties: [], proposals: [] },
    // `traits` (V6–V10) est conservé, dérivé des archétypes, pour la compatibilité ; l'IA V11 lit `leaders`.
    ai: { memories: {}, replay: [], traits: Object.fromEntries(Object.entries(leaders).map(([id, l]) => [id, ARCHETYPE_TO_LEGACY_TRAIT[l.archetype]])) },
    leaders, tension: {}, talk: [], talkPending: {}, talkSequence: 1,
    orderSequence: 1,
    randomCounter: 0,
    settings:{music:true,sfx:true,hints:true}, tutorial:{seen:[],stage:0,turn:1,shown:[]}, transports:[], transportSequence:1, messages:[], events: [],
    warChestsClaimed:{}, journal:[], turnJournal:[], chronicle:[], lastJournalEventIndex:0
  };
  // V15.4 : écrite seulement pour une Partie courte ; absente, la partie dure 80 tours (état identique à la V15.3).
  if (sanitizeGameLength(gameLength) !== DEFAULT_GAME_LENGTH) { state.gameLength = sanitizeGameLength(gameLength); state.schemaVersion = SHORT_GAME_SCHEMA_VERSION; }
  // V15.3 : un bonus d'or des IA est annoncé dans le journal dès le premier tour (et au choix du niveau).
  if (aiGoldPct(state)) state.events.push({ turn: 1, type: 'difficulty-gold', pct: aiGoldPct(state) });
  // V19 : carte des Terres sauvages (super-continent) — marqueur de version de carte et état des Barbares (barbarians.js).
  if (map.mapVersion) state.mapVersion = map.mapVersion;
  // V22 : super-carte — provinces par nation (seuils de l'IA et de la coalition à l'échelle, map-scale.js) ; écrit seulement si ≠ 4.
  if (Number(map.provincesPerNation) && map.provincesPerNation !== 4) state.provincesPerNation = map.provincesPerNation;
  if (Number(map.thresholdScale) > 0) state.provinceScale = map.thresholdScale; // V22.0.1 : seuils × 1,5
  if (Number(map.aiMarginAdd)) state.aiMarginAdd = map.aiMarginAdd;
  if (Number(map.aiSpendLots) > 0) state.aiSpendLots = map.aiSpendLots; // V22.0.1 : IA qui recrutent plus
  if (Number(map.aiAttackScale) > 0 && map.aiAttackScale !== 1) state.aiAttackScale = map.aiAttackScale; // V22.0.1 : plus d'attaques par fenêtre // V22.0.1 : IA plus entreprenantes sur cette carte
  const barbarians = newBarbariansState(map, state);
  if (barbarians) state.barbarians = barbarians;
  state.tension = initialTension(state);
  state.coalition = null;
  state.story = emptyStory(state);
  return state;
}

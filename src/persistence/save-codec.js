import { REALTIME_SCHEMA_VERSION, SAVE_SCHEMA_VERSION, SHORT_GAME_SCHEMA_VERSION, LAND_UNIT_TYPES, RULES, saveSchemaOf } from '../domain/constants.js';
import { SHORT_GAME_LENGTH } from '../domain/game-length.js';
import { storyFromOldSave } from '../domain/story.js';
import { ensureLeaders, initialTension, ARCHETYPE_TO_LEGACY_TRAIT } from '../domain/leaders.js';
import { sanitizeHelpMissions } from '../domain/realtime/help-missions.js';
import { sanitizeRewards } from '../domain/rewards.js';
import { ensureMysteryIsland } from '../domain/mystery-island.js';
import { isInheritedName } from '../domain/engine/shared.js';

const WOUND_TYPES = [...LAND_UNIT_TYPES, 'warship'];
/** V5 (V9) -> V6 (V10) : PV pleins (aucune blessure), coût mémorisé sur la production en cours (remboursement B4),
 *  nations sans province marquées éliminées (B6). */
function migrate5to6(copy) {
  for (const p of Object.values(copy.provinces || {})) p.wounds = Object.fromEntries(WOUND_TYPES.map(k => [k, Math.max(0, Math.floor(Number(p.wounds?.[k]) || 0))]));
  for (const t of copy.transports || []) t.wounds ||= Object.fromEntries(WOUND_TYPES.map(k => [k, 0]));
  for (const q of copy.productionQueue || []) if (!Number.isFinite(q.cost)) q.cost = q.kind === 'building'
    ? (q.type === 'fort' ? RULES.buildings.fort.costs[0] : RULES.buildings[q.type]?.cost || 0)
    : Math.round((RULES.units[q.type]?.cost || 0) * (q.amount || 0) / (RULES.units[q.type]?.amount || 1));
  for (const [id, n] of Object.entries(copy.nations || {})) {
    const owns = Object.values(copy.provinces || {}).some(p => p.ownerId === id), atSea = (copy.transports || []).some(t => t.nationId === id);
    if (!owns && !atSea) n.eliminated = true;
  }
  copy.schemaVersion = 6;
  return copy;
}

/** V6 (V10 lot 2) -> V7 (V10 marine) : les transports V9 (embarking / at-sea, remaining) deviennent des convois à
 *  étapes { id, via, lane, stage, turns } en gardant EXACTEMENT leur date d'arrivée (2 tours au total, comme en V9).
 *  Les anciennes routes reliaient deux ports : la province d'arrivée est aussi le bout de la route (via = toId). */
function migrate6to7(copy) {
  let seq = Math.max(1, Number(copy.transportSequence) || 1);
  copy.transports = (copy.transports || []).filter(t => t && t.status !== 'arrived').map(t => {
    const { status, remaining, ...rest } = t;
    const stage = Number.isFinite(t.stage) ? t.stage : status === 'embarking' ? 0 : Math.max(0, 2 - Math.max(1, Number(remaining) || 1));
    const via = t.via || t.toId;
    return { ...rest, id: t.id || `c${seq++}`, via, lane: t.lane || [t.fromId, via].sort().join('|'), stage, turns: Number.isFinite(t.turns) ? t.turns : 2,
      wounds: t.wounds || Object.fromEntries(WOUND_TYPES.map(k => [k, 0])) };
  });
  copy.transportSequence = seq;
  copy.schemaVersion = 7;
  return copy;
}

/** V7 (V10) -> V8 (V11) : dirigeants déduits des anciens traits (offensif → Conquérant, fidèle → Héros,
 *  prudent → Bâtisseur, impulsif → Traître ; cachés), tension initiale tirée des guerres et traités, fil d'échanges vide. */
function migrate7to8(copy) {
  copy.ai ||= { memories: {}, replay: [] };
  copy.ai.traits ||= {};
  copy.diplomacy ||= { wars: [], treaties: [], proposals: [] };
  copy.diplomacy.wars ||= []; copy.diplomacy.treaties ||= []; copy.diplomacy.proposals ||= [];
  copy.leaders = copy.leaders && typeof copy.leaders === 'object' ? copy.leaders : {};
  ensureLeaders(copy);
  for (const [id, l] of Object.entries(copy.leaders)) copy.ai.traits[id] ||= ARCHETYPE_TO_LEGACY_TRAIT[l.archetype];
  const base = initialTension(copy);
  copy.tension = copy.tension && typeof copy.tension === 'object' ? copy.tension : {};
  for (const [a, row] of Object.entries(base)) for (const [b, v] of Object.entries(row)) { copy.tension[a] ||= {}; if (!Number.isFinite(copy.tension[a][b])) copy.tension[a][b] = v; }
  copy.talk = Array.isArray(copy.talk) ? copy.talk.slice(-60) : [];
  copy.talkPending = copy.talkPending && typeof copy.talkPending === 'object' ? copy.talkPending : {};
  copy.talkSequence = Math.max(1, Number(copy.talkSequence) || 1);
  copy.schemaVersion = 8;
  return copy;
}

/** V8 (V12) -> V9 (V13) : le ballon d'observation est supprimé. Les ballons disparaissent partout (provinces,
 *  blessures, convois, ordres de déplacement, production et recrutements en attente), SANS remboursement
 *  (décision de Jack : il recommence une partie à chaque bêta). Le reste de la partie est inchangé. */
const dropBalloon = obj => { if (obj && typeof obj === 'object') delete obj.balloon; };
function migrate8to9(copy) {
  for (const p of Object.values(copy.provinces || {})) { dropBalloon(p.units); dropBalloon(p.wounds); }
  for (const t of copy.transports || []) { dropBalloon(t.units); dropBalloon(t.wounds); }
  for (const o of copy.orders || []) { dropBalloon(o.units); dropBalloon(o.wounds); }
  copy.orders = (copy.orders || []).filter(o => !(o.kind === 'recruitment' && o.type === 'balloon'));
  copy.productionQueue = (copy.productionQueue || []).filter(q => !(q.kind === 'unit' && q.type === 'balloon'));
  copy.schemaVersion = 9;
  return copy;
}

/** V9 (V14) -> V10 (V15.1) : pas de coalition en cours ; histoire reprise de ce que la sauvegarde sait vraiment (partielle). */
function migrate9to10(copy) {
  copy.coalition = null;
  copy.story = storyFromOldSave(copy);
  copy.schemaVersion = 10;
  return copy;
}
/** V10 (V15.1 et V15.2) -> V11 (V15.3) : une partie commencée avant les niveaux de difficulté se joue en Normal. */
function migrate10to11(copy) {
  copy.difficulty = 'normal';
  copy.schemaVersion = 11;
  return copy;
}
/**
 * V23.1.1 : sauvegarde abîmée où une nation s'appelle « toString », « __proto__ », « constructor »… : ces noms existent sur
 * tout objet JavaScript et passaient pour une nation (trésor NaN, plantage). Les lignes qui les citent (ordres, convois,
 * traités, propositions…) sont retirées ; si c'est la nation du joueur, la sauvegarde est illisible. Rien d'autre ne change.
 */
const NATION_LISTS = ['orders', 'lockedOrders', 'transports', 'marches', 'stationed', 'bombardOrders', 'stationGrace', 'talk'];
const citesInherited = x => Boolean(x) && typeof x === 'object' && Object.values(x).some(v => Array.isArray(v) ? v.some(isInheritedName) : isInheritedName(v));
function dropInheritedNations(copy) {
  if (isInheritedName(copy.playerNationId)) throw new Error('invalid_save');
  const clean = (bag, keys) => { for (const k of keys) if (Array.isArray(bag?.[k]) && bag[k].some(citesInherited)) bag[k] = bag[k].filter(x => !citesInherited(x)); };
  clean(copy, NATION_LISTS);
  clean(copy.diplomacy, ['wars', 'treaties', 'proposals', 'help']);
}
/**
 * V16.2 : île mystérieuse. Une partie commencée avant la V16.2 sur la carte Leonardo n'a pas de province `p21` : elle est
 * ajoutée au chargement, neutre, avec sa garnison de départ (ensureMysteryIsland). Pas de nouveau schéma : c'est un
 * complément (comme les champs facultatifs de la V13), qui laisse tout le reste de la partie intact et garantit que le
 * code trouve toujours les 21 provinces de la carte. Une partie déjà complétée n'est pas touchée.
 */
export function migrateSave(raw) {
  const copy = migrateSchema(raw);
  dropInheritedNations(copy);
  ensureMysteryIsland(copy);
  return copy;
}
function migrateSchema(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('invalid_save');
  const copy = structuredClone(raw);
  // V17.1 : schéma 13 = partie en temps réel (champs du temps réel complétés s'ils manquent : sauvegarde abîmée).
  if (copy.schemaVersion === REALTIME_SCHEMA_VERSION) return completeRealtime(copy);
  // V15.4 : schéma 12 = Partie courte. Une longueur illisible redevient 80 tours (absence de `gameLength`, schéma 11).
  if (copy.schemaVersion === SHORT_GAME_SCHEMA_VERSION) {
    if (copy.gameLength !== SHORT_GAME_LENGTH) { delete copy.gameLength; copy.schemaVersion = SAVE_SCHEMA_VERSION; }
    return copy;
  }
  if (copy.schemaVersion === SAVE_SCHEMA_VERSION) { delete copy.gameLength; return copy; } // ancienne partie : 80 tours
  if (copy.schemaVersion === 10) return migrate10to11(copy);
  if (copy.schemaVersion === 9) return migrate10to11(migrate9to10(copy));
  if (copy.schemaVersion === 8) return migrate10to11(migrate9to10(migrate8to9(copy)));
  if (copy.schemaVersion === 7) return migrate10to11(migrate9to10(migrate8to9(migrate7to8(copy))));
  if (copy.schemaVersion === 6) return migrate10to11(migrate9to10(migrate8to9(migrate7to8(migrate6to7(copy)))));
  if (copy.schemaVersion === 5) return migrate10to11(migrate9to10(migrate8to9(migrate7to8(migrate6to7(migrate5to6(copy))))));
  if ([1, 2, 3, 4].includes(copy.schemaVersion)) {
    const previous = copy.schemaVersion;
    copy.schemaVersion=5; copy.settings={music:true,sfx:true,hints:true,...copy.settings};
    copy.tutorial=copy.tutorial||{seen:[]}; copy.transports=copy.transports||[]; copy.messages=copy.messages||[];
    delete copy.prisoners; copy.warChestsClaimed=copy.warChestsClaimed||{}; copy.journal=copy.journal||[]; copy.lastJournalEventIndex=copy.lastJournalEventIndex||0;
    copy.orders=copy.orders||[]; copy.chronicle=copy.chronicle||[]; copy.turnJournal=copy.turnJournal||copy.journal||[]; copy.turnPhase='planning';
    copy.tutorial.stage=copy.tutorial.stage||0; copy.tutorial.turn=copy.turn||1; copy.tutorial.shown=copy.tutorial.shown||[];
    copy.ai=copy.ai||{memories:{},replay:[]}; copy.ai.traits=copy.ai.traits||{};
    copy.orderSequence=Math.max(1,Number(copy.orderSequence)||1,1+(copy.orders||[]).length);
    copy.randomCounter=Math.max(0,Number(copy.randomCounter)||0);
    if(previous===4)for(const order of copy.orders)if(order.kind==='diplomacy'&&order.action==='ceasefire'&&order.status==='pending'&&order.offerLevel==null){order.legacyFree=true;order.amount=0;order.acceptanceProbability=1;}
    // Existing buildings and active projects survive migration; only new games omit free setup.
    if (previous < 4) for (const province of Object.values(copy.provinces||{})) province.portSite ??= Boolean(province.buildings?.port);
    return migrate10to11(migrate9to10(migrate8to9(migrate7to8(migrate6to7(migrate5to6(copy))))));
  }
  throw new Error(`unsupported_save_schema:${copy.schemaVersion}`);
}
export const encodeSave = state => JSON.stringify({ ...state, schemaVersion: saveSchemaOf(state) });
export const decodeSave = text => migrateSave(JSON.parse(text));

// --- V17.1 : temps réel (docs/V17-cahier-des-charges.md §11) --------------------------------------------------------
function completeRealtime(copy) {
  copy.mode = 'realtime';
  if (copy.gameLength !== SHORT_GAME_LENGTH) delete copy.gameLength;
  copy.day = Math.max(1, Math.floor(Number(copy.day) || 1));
  for (const n of Object.values(copy.nations || {})) n.goldCarry = Math.max(0, Math.floor(Number(n.goldCarry) || 0));
  // V18.5 : les vivres ont changé (troupes plus gourmandes, grenier de 60 jours) : une partie reprise (V18.4 avec une grosse
  // armée notamment) peut n'avoir que quelques jours de réserve. La mémoire d'alerte est remise à zéro au chargement : si la
  // réserve tient moins de `alertDays` jours, l'alerte vivres repart dès le premier jour joué (sinon elle attendait 30 jours).
  for (const n of Object.values(copy.nations || {})) if (n.food && typeof n.food === 'object' && n.food.alertDay != null) n.food.alertDay = null;
  copy.marches = Array.isArray(copy.marches) ? copy.marches : [];
  copy.marchSequence = Math.max(1, Number(copy.marchSequence) || 1);
  copy.battles = Array.isArray(copy.battles) ? copy.battles : [];
  copy.bombardOrders = Array.isArray(copy.bombardOrders) ? copy.bombardOrders : [];
  copy.endOffer = copy.endOffer && typeof copy.endOffer === 'object' ? copy.endOffer : { peaceSince: null, nextOfferDay: null };
  copy.rt = copy.rt && typeof copy.rt === 'object' ? copy.rt : {};
  // V17.16 : rencontres en mer à décider (champ absent tant qu'il n'y en a jamais eu : empreinte des anciennes parties intacte).
  sanitizeHelpMissions(copy); // V17.16.1 : missions d'aide (champ absent des anciennes sauvegardes : rien à faire)
  sanitizeRewards(copy); // V21 : récompenses des pubs de la partie (champ absent des anciennes sauvegardes : rien à faire)
  // V17.19 : renvois différés après une rupture d'alliance (champ absent tant qu'il n'y en a jamais eu).
  if ('stationGrace' in copy) copy.stationGrace = Array.isArray(copy.stationGrace) ? copy.stationGrace.filter(g => g && typeof g === 'object' && typeof g.nationId === 'string' && typeof g.host === 'string' && Number.isFinite(g.until))
    .map(g => ({ ...g, since: Number.isFinite(g.since) ? g.since : g.until - (Number(g.days) || 10), days: Number.isFinite(g.days) ? g.days : 10 })) : [];
  if (copy.rt.speed !== undefined && copy.rt.speed !== 2) delete copy.rt.speed; // V17.19 : vitesse du joueur (2 seulement)
  if ('pendingSeaContacts' in copy) copy.pendingSeaContacts = Array.isArray(copy.pendingSeaContacts) ? copy.pendingSeaContacts.filter(c => c && typeof c === 'object' && c.id) : [];
  return copy;
}
/** Une sauvegarde (objet brut ou décodé) est-elle une partie en temps réel ? */
export const isRealtimeSave = raw => Boolean(raw && typeof raw === 'object' && (raw.schemaVersion === REALTIME_SCHEMA_VERSION || raw.mode === 'realtime'));
/** Message affiché quand la partie en cours a été jouée au tour par tour (schéma ≤ 12) : elle ne se reprend pas. */
export const TURN_BASED_SAVE_REFUSAL = 'Votre partie en cours a été jouée au tour par tour. FRONTIÈRES: ARKEN se joue maintenant en temps réel : elle ne peut pas être reprise.';
/**
 * Chargement d'une partie en temps réel : { state } pour le schéma 13 ; { refused: 'turn-based', message } pour une
 * partie tour par tour (schéma ≤ 12 : pas de migration, la sauvegarde n'est PAS effacée) ; { state: null } si illisible.
 */
export function decodeRealtimeSave(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return { state: null, error: 'invalid_save' }; }
  if (!raw || typeof raw !== 'object') return { state: null, error: 'invalid_save' };
  if (!isRealtimeSave(raw)) return { state: null, refused: 'turn-based', message: TURN_BASED_SAVE_REFUSAL, schemaVersion: raw.schemaVersion };
  try { return { state: migrateSave({ ...raw, schemaVersion: REALTIME_SCHEMA_VERSION }) }; } catch { return { state: null, error: 'invalid_save' }; }
}

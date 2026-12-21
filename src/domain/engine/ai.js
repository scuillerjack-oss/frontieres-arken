// Moteur — IA des dirigeants : cibles, diplomatie, plans d'attaque selon le caractère (docs/V11-contrat.md).

import { scaledProvinces } from '../map-scale.js';
import { activeHelpPacts, helpWarTargets } from '../alliances.js';
import {
  COMBAT_TYPES, combatValue, hasCombatUnits, legacyForce, mergeForce, normalizeForce, provinceForce, resolveBattle,
  resolveCombat, scaleForce, splitForce
} from '../combat.js';
import { LAND_UNIT_TYPES, RECRUIT_ORDER, RULES } from '../constants.js';
import { scaleTurn } from '../game-length.js';
import { humanSpared, levelOf } from '../difficulty.js';
import {
  HOSTILITY_WARNING, addTension, aliveNations, archetypeOf, chance, charmOf, ensureLeaders, getTension, pickFrom, provokers,
  recentAggressions, recentlyBroke, conquerorAllianceUseful, reputation, strengthOf, continentTuning
} from '../leaders.js';
import { realtimeRanking } from '../realtime/ranking.js';
import { neighbors } from '../talk.js';
import { perceivedForce, perceivedStrength, visibleProvinces } from '../vision.js';
import { coalitionPartners, coalitionTargetFor, inCoalitionAgainst } from './coalition.js';
import { helpReinforce, helpStation, recallStationed } from './ai-help.js';
import { aiBalloonBuild, aiBalloonOrders } from './balloons.js';
import { aiNavalOrders, defenseOf, hasOrQueued, landThreat, landThreatForce, navalBase } from './ai-naval.js';
import { aiIslandHelpers, aiIslandOrders } from './ai-island.js';
import { isMysteryIsland } from '../mystery-island.js';
import { fortBreach } from './bombard.js';
import { TRUCE_BETRAYAL_TURNS, queueDiplomaticOrder, recentTruce, refusalsOf } from './diplomacy.js';
import { availableForces, buildingCount, queueConstruction, queueMoveOrder, queueRecruitment } from './orders.js';
import { aiFarmOrders } from '../realtime/food.js';
import { attackQuota, attacksInPace, incomingSupport, noteAttack, notePace, openOrder, paceReady } from '../realtime/ai-schedule.js';
import { isRealtime } from '../realtime/clock.js';
import { aggressorVictims, between, dangerousNation, publicMenace, temper, warmonger, weightedPick } from '../realtime/personalities.js';
import { isPortPoint, legalDestinations, seaDestinations } from './sea-routes.js';
import { pairTreaty, pairWar, spendableTreasury } from './shared.js';
import { garrisonForce, stationGraces, stationedForce } from '../passage.js';
import { isBarbarianProvince } from '../barbarians.js';
import { homeDanger, stationedCountAt } from '../realtime/help-missions.js';
import { aiSeaWildAttacks, stageToSea } from './ai-sea-lands.js';
import { aiBarbarianAttacks, gatherAgainstBarbarians, heroHelpsInvaded, mustSubdueBarbarians, stageToWild, traitorPreyOfInvasion } from './ai-barbarians.js';

// --- V19.5 : choix de la troupe à recruter ------------------------------------------------------------------
/** Valeur en or des troupes terrestres d'une nation, par type : provinces, stationnées chez un allié, en marche ou en mer, recrues en file. */
export function armyGoldByType(state, nationId) {
  const out = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, 0])), unitGold = k => RULES.units[k].cost / RULES.units[k].amount;
  const add = (units = {}) => { for (const k of LAND_UNIT_TYPES) out[k] += (Number(units[k]) || 0) * unitGold(k); };
  for (const p of Object.values(state.provinces || {})) if (p.ownerId === nationId) add(p.units);
  for (const e of state.stationed || []) if (e.nationId === nationId) add(e.units);
  for (const m of state.marches || []) if (m.nationId === nationId) add(m.units);
  for (const t of state.transports || []) if (t.nationId === nationId) add(t.units);
  for (const q of state.productionQueue || []) if (q.kind === 'unit' && q.nationId === nationId && LAND_UNIT_TYPES.includes(q.type)) out[q.type] += (q.amount || 0) * unitGold(q.type);
  for (const o of state.orders || []) if (o.kind === 'recruitment' && o.status === 'pending' && o.nationId === nationId && LAND_UNIT_TYPES.includes(o.type)) out[o.type] += (o.amount || 0) * unitGold(o.type);
  return out;
}
/** V19.5 : mélange visé par l'IA selon le caractère de son dirigeant (RULES.ai.recruitMixBy, sinon RULES.ai.recruitMix). */
export const recruitMixOf = nature => RULES.ai.recruitMixBy?.[nature] || RULES.ai.recruitMix;
/**
 * V19.5 (Jack : toutes les troupes doivent servir ; bêta du 20/12 : « les IA font très peu de blindés ») : troupe terrestre que
 * l'IA recrute — celle dont la part (en or) de son armée est la plus en retard sur son mélange visé (recruitMixOf), parmi les
 * troupes permises (usine : artillerie et blindés ; `heavy` : seulement celles-là). Égalité : la moins chère (ordre du menu).
 * Si cette troupe coûte plus que `budget` : `save` → null (l'IA ÉPARGNE pour elle au lieu de racheter des fantassins : avant,
 * elle dépensait chaque 20 or et n'atteignait jamais le prix d'un blindé) ; sinon la plus en retard parmi celles qu'elle peut payer.
 */
export function aiRecruitType(state, nationId, factory, budget, { heavy = false, save = false, nature = null } = {}) {
  const mix = recruitMixOf(nature), have = armyGoldByType(state, nationId);
  const types = RECRUIT_ORDER.filter(k => LAND_UNIT_TYPES.includes(k) && mix[k] > 0 && (!RULES.units[k].requiresFactory || factory) && (!heavy || RULES.units[k].requiresFactory));
  if (!types.length) return null;
  const wanted = types.reduce((n, k) => n + mix[k], 0), total = types.reduce((n, k) => n + have[k], 0) + 1;
  const lag = k => mix[k] / wanted - have[k] / total;
  const pick = list => list.reduce((best, k) => (lag(k) > lag(best) + 1e-9 ? k : best), list[0]);
  const best = pick(types);
  if (RULES.units[best].cost <= budget) return best;
  if (save) return null;
  const affordable = types.filter(k => RULES.units[k].cost <= budget);
  return affordable.length ? pick(affordable) : null;
}

// --- V11 : personnalités (docs/V11-contrat.md, src/domain/leaders.js) ----------------------------------------
// Marge de sécurité exigée avant d'attaquer (garnison simulée × marge), par archétype.
// V14.2 (traits plus marqués) : le Conquérant accepte un combat plus serré (0,95 au lieu de 1,0) et lance jusqu'à
// deux attaques terrestres par tour (ARCH_ATTACKS) ; le Bâtisseur reste très prudent.
const ARCH_MARGIN = { conquerant: .95, traitre: 1.05, heros: 1.15, batisseur: 1.4 };
const ARCH_ATTACKS = { conquerant: 2, traitre: 1, heros: 1, batisseur: 1 };
// Risque de guerre par tour au-delà du seuil « au bord de la guerre » (V14.2 : 70, avant 75), par archétype (le Conquérant n'attend pas).
// À 85 %, la guerre est de toute façon déclarée automatiquement (hostilityWars).
const HERO_MEMORY_TURNS = 5;
const WAR_RISK = { heros: .12, traitre: .08, batisseur: .04, conquerant: 0 };
/** Lots de recrutement en cours ou commandés (V17.5 : sert au rythme des recrutements). */
const recruitCount = (state, nationId) => (state.orders || []).filter(o => o.kind === 'recruitment' && o.nationId === nationId && o.status === 'pending').length;
export const aiMemory = (state, id) => { state.ai.plans ||= {}; return state.ai.plans[id] ||= {}; };
const reachable = (state, map, a, b) => neighbors(state, map, a, b);
// V17.5b : réglages des personnalités en temps réel (RULES.realtime.ai.personality), variés à la graine pour chaque dirigeant.
const PERS = () => RULES.realtime.ai.personality;
const provinceCountOf = (state, map, n) => map.provinces.filter(p => state.provinces[p.id].ownerId === n).length;
/** Marge d'attaque du caractère ; en temps réel, propre à ce dirigeant (Conquérant : nettement plus audacieux). */
function archMargin(state, id, arch) {
  if (!isRealtime(state)) return ARCH_MARGIN[arch];
  return temper(state, id, 'margin', arch === 'conquerant' ? PERS().conquerant.margin : ARCH_MARGIN[arch]);
}
/** V17.5b : le Conquérant rompt une trêve plus tôt que les autres (au bout de 4 à 8 périodes, tiré à la graine) : c'est une trahison publique. */
function conqTruceOver(state, id, n) {
  const t = (state.diplomacy.treaties || []).find(x => x.active !== false && x.type === 'ceasefire' && x.parties.includes(id) && x.parties.includes(n));
  if (!t) return true;
  const limit = isRealtime(state) && archetypeOf(state, id) === 'conquerant' ? between(state, PERS().conquerant.truceBreakPeriods, 'conq-truce', id, n, t.started) : TRUCE_BETRAYAL_TURNS;
  return state.turn - t.started >= limit;
}
/**
 * V17.5b : la proie du Conquérant, tirée au sort (les plus faibles et celles qu'il atteint depuis sa base pèsent plus),
 * gardée quelques périodes (3 à 8) puis retirée : jamais la même proie d'une partie à l'autre, ni toute la partie.
 */
function conquerorPrey(state, map, id, prey, fromBase) {
  const mem = aiMemory(state, id);
  if (mem.prey && prey.includes(mem.prey) && state.turn < (mem.preyUntil ?? 0)) return mem.prey;
  const ranked = [...prey].sort((a, b) => perceivedStrength(state, map, id, a) - perceivedStrength(state, map, id, b) || a.localeCompare(b));
  const weights = [5, 3, 2, 1, 1];
  // V17.19 (Facile) : le joueur pèse humanPreyWeight dans le tirage (1 ailleurs).
  const humanW = n => state.controllers?.[n] === 'human' ? levelOf(state).humanPreyWeight : 1;
  mem.prey = weightedPick(state, ranked.map((n, i) => ({ id: n, w: (weights[i] ?? 1) * (fromBase(n) ? 2 : 1) * (provinceCountOf(state, map, n) <= scaledProvinces(state, RULES.ai.finishProvinces) ? 2 : 1) * humanW(n) })), 'conq-prey', id, state.turn);
  mem.preyUntil = state.turn + between(state, PERS().conquerant.preyPeriods, 'conq-prey-len', id, state.turn);
  return mem.prey;
}
/**
 * V17.19 (Jack, 01/12/2026 : « agressif mais pas précipité ; il peut ralentir s'il s'épuise ») — le Conquérant épuisé. Sa force
 * de référence (`peak`, la plus haute atteinte, qui s'érode de `peakDecay` à chaque décision) ; tombé sous `tiredBelow` × peak,
 * il souffle : plus de nouvelle proie, une attaque à la fois, marge plus prudente, et il propose la trêve à ses ennemis
 * après 2 périodes de guerre. Il repart dès qu'il retrouve `restedAbove` × peak. Son but reste la conquête du monde.
 */
export function conquerorTired(state, id) {
  if (!isRealtime(state)) return false;
  const C = PERS().conquerant, mem = aiMemory(state, id), now = strengthOf(state, id);
  if (!C.tiredBelow) return false;
  if (mem.peakDay !== state.day) { mem.peak = Math.max(now, (mem.peak || 0) * (1 - C.peakDecay)); mem.peakDay = state.day; }
  if (mem.tired && now >= C.restedAbove * mem.peak) mem.tired = false;
  else if (!mem.tired && now < C.tiredBelow * mem.peak) { mem.tired = true; state.ai.rtStats ||= {}; state.ai.rtStats.conqTired = (state.ai.rtStats.conqTired || 0) + 1; }
  return Boolean(mem.tired);
}
/**
 * V19.2 (Jack : « le Conquérant est toujours agressif ; son objectif : conquérir le monde ») — mesuré en V19.1 : il passait les
 * trois quarts de la partie en paix, lié par des alliances (souvent celles que le Traître lui fait accepter) qui lui retiraient
 * toutes ses proies. En paix, sans aucune cible, passé son délai de guerre et reposé, il rompt publiquement (sans guerre :
 * rupture ordinaire, tension +15) l'alliance la plus ancienne d'au moins `idleBreak.afterPeriods` périodes avec un allié qu'il
 * atteint et qui pèse moins de `idleBreak.ratio` × sa force : cet allié redevient une proie à sa décision suivante.
 * Répit du Facile respecté ; jamais avec une aide stationnée chez l'allié (pas de trahison déguisée). Renvoie true s'il rompt.
 */
function conquerorOutgrowsAlliance(state, map, id, targets) {
  const C = PERS().conquerant.idleBreak;
  if (!isRealtime(state) || !C || targets.size || aiMemory(state, id).tired) return false;
  const alive = aliveNations(state).filter(n => n !== id);
  if (alive.some(n => pairWar(state, id, n)) || (state.orders || []).some(o => o.kind === 'diplomacy' && o.action === 'break' && openOrder(o) && o.nationId === id)) return false;
  const startTurn = between(state, PERS().conquerant.startPeriods, 'conq-start-rt', id) + levelOf(state).warDelay;
  if (state.turn < startTurn) return false;
  const since = n => state.diplomacy.treaties.find(t => t.active !== false && t.type === 'alliance' && t.parties.includes(id) && t.parties.includes(n))?.started ?? state.turn;
  // V19.2 (relecture) : seulement un allié RÉELLEMENT plus faible (force vraie ≤ ratio × la sienne, et perçue aussi) qui deviendrait
  // une proie : atteignable depuis sa base navale ou par la terre, et pas protégé par un autre allié plus fort (avoidGuarded).
  const me = strengthOf(state, id), owned = map.provinces.filter(p => state.provinces[p.id].ownerId === id), base = navalBase(map, state, owned);
  const coast = new Set([...(base ? seaDestinations(map, base.id).map(d => d.id) : []), ...owned.flatMap(p => p.landConnections || [])]);
  const fromBase = n => [...coast].some(pid => state.provinces[pid]?.ownerId === n);
  const guard = PERS().conquerant.avoidGuarded;
  const guarded = n => guard && alive.some(a => a !== n && pairTreaty(state, n, a, 'alliance') && !pairTreaty(state, id, a, 'alliance') && perceivedStrength(state, map, id, a) > guard * me);
  const ally = alive.filter(n => pairTreaty(state, id, n, 'alliance') && reachable(state, map, id, n) && fromBase(n) && !guarded(n) && !humanSpared(state, n) && state.turn - since(n) >= C.afterPeriods
    && !(state.stationed || []).some(e => e.nationId === id && state.provinces[e.provinceId]?.ownerId === n)
    && strengthOf(state, n) <= C.ratio * me && perceivedStrength(state, map, id, n) <= C.ratio * me)
    .sort((a, b) => since(a) - since(b) || a.localeCompare(b))[0];
  if (!ally || pendingDiplo(state, id, ally)) return false;
  const r = queueDiplomaticOrder(state, { nationId: id, target: ally, action: 'break' });
  if (!r.ok) return false;
  // Mémoire de la rupture, datée quand elle a lieu (diplomacy.js) : pas de nouvelle alliance pendant refuseAfterBreakPeriods (leaders.js).
  state.orders.find(o => o.id === r.orderId).idleBreak = true;
  state.ai.rtStats ||= {}; state.ai.rtStats.conqBreaks = (state.ai.rtStats.conqBreaks || 0) + 1;
  return true;
}
/**
 * V19.2 (Jack, 14/12/2026 : « A anéantit presque B ; C, allié de B, comprend qu'il est le prochain : il rompt avec B et propose à A
 * un cessez-le-feu rémunéré ») — toutes les IA sauf le Héros (RULES.realtime.ai.personality.abandon). Renvoie l'allié abandonné.
 */
export function doomedAllyOf(state, map, id, nature = archetypeOf(state, id)) {
  const C = PERS().abandon;
  if (!isRealtime(state) || !C || (C.never || []).includes(nature)) return null;
  const alive = aliveNations(state).filter(n => n !== id), me = strengthOf(state, id);
  const top = realtimeRanking(state).filter(r => !r.eliminated)[0]?.nationId;
  const start = n => map.provinces.filter(p => p.initialOwner === n).length, now = n => map.provinces.filter(p => state.provinces[p.id]?.ownerId === n).length;
  const doomed = n => { const cap = state.nations[n]?.capitalId; return (cap && state.provinces[cap]?.ownerId !== n) || now(n) <= 1 || now(n) <= (1 - C.lostShare) * start(n); };
  const ratio = nature === 'traitre' ? C.traitorRatio : C.strongRatio;
  // Jack (15/12) : pas d'abandon dans les minAllyPeriods périodes (6 mois) qui suivent la signature.
  const since = b => state.diplomacy.treaties.find(t => t.active !== false && t.type === 'alliance' && t.parties.includes(id) && t.parties.includes(b))?.started ?? state.turn;
  for (const b of alive.filter(n => pairTreaty(state, id, n, 'alliance')).sort()) {
    if (!doomed(b) || state.turn - since(b) < (C.minAllyPeriods ?? 0)) continue;
    const a = alive.filter(x => x !== b && pairWar(state, id, x) && pairWar(state, b, x) && (strengthOf(state, x) >= ratio * me || x === top))
      .sort((x, y) => strengthOf(state, y) - strengthOf(state, x) || x.localeCompare(y))[0];
    if (a) return { ally: b, enemy: a };
  }
  return null;
}
function abandonDoomedAlly(state, map, id, nature) {
  const pick = doomedAllyOf(state, map, id, nature);
  if (!pick || pendingDiplo(state, id, pick.ally) || pendingDiplo(state, id, pick.enemy)) return false;
  const C = PERS().abandon, amount = Math.min(C.tributeMax, Math.floor(spendableTreasury(state, id) * C.tributeShare));
  const r = queueDiplomaticOrder(state, { nationId: id, target: pick.ally, action: 'break' });
  if (!r.ok) return false;
  state.orders.find(o => o.id === r.orderId).abandon = { enemy: pick.enemy, amount }; // mémoire datée à la rupture (diplomacy.js)
  queueDiplomaticOrder(state, { nationId: id, target: pick.enemy, action: 'ceasefire', pay: amount });
  state.ai.rtStats ||= {}; state.ai.rtStats.abandons = (state.ai.rtStats.abandons || 0) + 1;
  return true;
}
/** V17.19 : le Conquérant n'ouvre pas de nouveau front quand il se bat déjà contre `maxFronts` nations (sauf s'il les écrase). */
function tooManyFronts(state, map, id) {
  const C = PERS().conquerant, foes = aliveNations(state).filter(n => n !== id && pairWar(state, id, n));
  if (!C.maxFronts || foes.length < C.maxFronts) return false;
  return strengthOf(state, id) < C.frontsStrength * foes.reduce((n, f) => n + perceivedStrength(state, map, id, f), 0);
}
/**
 * V17.17 (temps réel ; Jack : « dès qu'une nation est en guerre contre deux autres, le Héros essaie d'intervenir ») : la nation
 * belliqueuse contre laquelle le Héros entre en guerre (warmonger : 2 victimes, en même temps ou dans l'année ; joueur compris),
 * sinon le Conquérant démasqué (menace publique). Il intervient s'il n'est pas trop faible (strikeMenaceStrength de sa force)
 * ou si une victime est son alliée ; une fois sur `coalitionChance` par période (il n'est pas un pantin) ; jamais contre un
 * allié, jamais en rompant une trêve récente. La décision est gardée tant que la nation reste belliqueuse.
 */
function heroFoe(state, map, id) {
  const C = PERS().heros, mem = aiMemory(state, id);
  const foe = warmonger(state, id) || publicMenace(state, id);
  if (!foe || pairTreaty(state, id, foe, 'alliance') || recentTruce(state, id, foe) || !reachable(state, map, id, foe) || state.nations[foe]?.eliminated) { if (mem.heroFoe && mem.heroFoe !== foe) mem.heroFoe = null; return pairWar(state, id, mem.heroFoe) ? mem.heroFoe : null; }
  if (mem.heroFoe === foe) return foe;
  const victims = aggressorVictims(state, id)[foe] || new Set();
  const allyHurt = [...victims].some(v => pairTreaty(state, id, v, 'alliance') || v === id);
  // Difficulté : Facile exige plus de force (marge du niveau +0,3), Difficile un peu moins (−0,05).
  const strongEnough = strengthOf(state, id) >= (temper(state, id, 'hero-strike', C.strikeMenaceStrength) + (levelOf(state).marginAdd || 0)) * perceivedStrength(state, map, id, foe);
  // V17.19 (Facile) : contre un joueur belliqueux, le Héros intervient moins souvent (humanHeroChance).
  const odds = temper(state, id, 'hero-menace', C.coalitionChance) * (state.controllers?.[foe] === 'human' ? levelOf(state).humanHeroChance : 1);
  if (!(allyHurt || strongEnough) || chance(state, 'hero-menace', id, foe, state.turn) >= odds) return pairWar(state, id, foe) ? foe : null;
  mem.heroFoe = foe;
  state.ai.rtStats ||= {}; state.ai.rtStats.heroInterventions = (state.ai.rtStats.heroInterventions || 0) + 1;
  return foe;
}
/** Nations que ce dirigeant est prêt à attaquer ce tour-ci. */
function warTargets(state, map, id, arch) {
  const out = new Set(), mem = aiMemory(state, id), alive = aliveNations(state).filter(n => n !== id);
  for (const n of alive) if (pairWar(state, id, n)) out.add(n);
  if (arch === 'batisseur') {
    // V17.17 : allié d'une nation qui combat la nation extrêmement dangereuse, il la contre aussi (avec sa prudence : marge 1,4).
    const danger = isRealtime(state) && PERS().batisseur.dangerFight ? dangerousNation(state, id) : null;
    if (danger && !pairTreaty(state, id, danger, 'alliance') && !recentTruce(state, id, danger) && reachable(state, map, id, danger)
      && alive.some(n => n !== danger && pairTreaty(state, id, n, 'alliance') && pairWar(state, n, danger))) out.add(danger);
    return out; // sinon, ne se bat que menacé (déjà en guerre)
  }
  if (arch === 'conquerant') {
    // Domination : il choisit tôt une proie (la plus faible qu'il peut atteindre), sans attendre la tension,
    // et ne respecte une trêve que le temps qu'elle cesse d'être une trahison (V14.0 : 10 tours, avant 5).
    const rt = isRealtime(state);
    const startTurn = (rt ? between(state, PERS().conquerant.startPeriods, 'conq-start-rt', id) : 2 + Math.floor(chance(state, 'conq-start', id) * 3)) + levelOf(state).warDelay;
    // Proie atteignable depuis sa base navale (là où sont sa flotte et son armée) ou par la terre.
    const owned = map.provinces.filter(p => state.provinces[p.id].ownerId === id), base = navalBase(map, state, owned);
    const coast = new Set([...(base ? seaDestinations(map, base.id).map(d => d.id) : []), ...owned.flatMap(p => p.landConnections || [])]);
    const fromBase = n => [...coast].some(pid => state.provinces[pid]?.ownerId === n);
    // V17.19 : épuisé, ou déjà sur assez de fronts : il finit ses guerres en cours avant d'en ouvrir une autre.
    const rest = rt && (conquerorTired(state, id) || tooManyFronts(state, map, id));
    if (state.turn >= startTurn && !rest) {
      // V17.17 (temps réel) : il choisit des combats qu'il peut gagner — une nation protégée par un allié plus fort que lui
      // (alliances publiques) n'est pas une proie, sauf s'il est déjà en guerre avec cet allié.
      const guardedAt = k => n => rt && k && alive.some(a => a !== n && pairTreaty(state, n, a, 'alliance') && !pairWar(state, id, a)
        && perceivedStrength(state, map, id, a) > k * strengthOf(state, id));
      const guarded = guardedAt(PERS().conquerant.avoidGuarded);
      const free = alive.filter(n => !pairTreaty(state, id, n, 'alliance') && reachable(state, map, id, n)).filter(n => conqTruceOver(state, id, n));
      let open = free.filter(n => pairWar(state, id, n) || !guarded(n));
      // V19.2 (Jack, 15/12 : sans plafond d'alliances, c'est sa logique qui doit éviter les parties figées) : quand toutes les
      // nations à sa portée sont protégées (alliances entre les autres), il ne renonce pas — il vise celles dont le protecteur ne
      // pèse pas plus de guardedFallback × sa force.
      // Seulement après guardedIdlePeriods périodes sans aucune guerre (une partie figée), pas à chaque décision.
      if (rt) { if (alive.some(n => pairWar(state, id, n))) mem.idleSince = null; else mem.idleSince ??= state.turn; }
      if (rt && !open.length && PERS().conquerant.guardedFallback && state.turn - (mem.idleSince ?? state.turn) >= PERS().conquerant.guardedIdlePeriods)
        open = free.filter(n => !guardedAt(PERS().conquerant.guardedFallback)(n));
      const prey = open
        .sort((a, b) => Number(fromBase(b)) - Number(fromBase(a)) || perceivedStrength(state, map, id, a) - perceivedStrength(state, map, id, b) || a.localeCompare(b));
      if (rt) {
        // V17.5b : proie tirée au sort (pondérée), même déjà en guerre ailleurs ; une 2e proie s'il se sent assez fort.
        const first = conquerorPrey(state, map, id, prey, fromBase);
        if (first) out.add(first);
        const second = prey.filter(n => !out.has(n)).find(n => strengthOf(state, id) > temper(state, id, 'second-prey', PERS().conquerant.secondPrey) * perceivedStrength(state, map, id, n));
        if (second) out.add(second);
        // V17.17 (Jack : « il veut conquérir la carte, donc agressif ») : en paix, toute nation à sa portée (ni alliée, ni sous
        // trêve, ni protégée par plus fort) est une proie possible ; la simulation du combat choisit la côte qu'il peut prendre.
        if (PERS().conquerant.anyPrey) for (const n of prey) out.add(n);
      } else {
        if (prey.length && !out.size) out.add(prey[0]);
        // Assez fort : une deuxième proie (V14.2 : dès 1,25 fois sa force, avant 1,5).
        if (prey.length > 1 && strengthOf(state, id) > 1.25 * perceivedStrength(state, map, id, prey[1])) out.add(prey[1]);
      }
    }
    // V14.2 (Jack : « les provocations doivent le pousser à attaquer ») : qui le provoque devient une cible, dès le tour
    // suivant (sauf un allié, ou une trêve récente qu'il ne rompt pas pour ne pas passer pour un traître).
    for (const n of provokers(state, id)) if (n !== id && !pairTreaty(state, id, n, 'alliance') && !recentTruce(state, id, n) && reachable(state, map, id, n)) out.add(n);
  }
  if (arch === 'heros') {
    // Punir les agresseurs récents (sauf ses alliés : il est fidèle).
    // V14.2 : naïf, il épargne un agresseur qui l'a beaucoup flatté (3 messages amicaux récents) — sauf s'il est déjà en guerre avec lui.
    // V15.1 : la fin de partie multiplie les agressions ; le Héros répond aux plus récentes (5 tours, avant 10), sinon il attaque autant qu'un Conquérant.
    // V17.17 (temps réel, defendOwnOnly) : une agression ISOLÉE contre un tiers ne le fait plus entrer en guerre — seulement
    // contre lui-même ou un allié ; contre un tiers, il intervient dès que l'agresseur est en guerre contre 2 nations (ci-dessous).
    const allyAt = (v, turn) => (state.diplomacy.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties.includes(id) && t.parties.includes(v) && (t.started ?? 0) <= turn);
    const own = a => !isRealtime(state) || !PERS().heros.defendOwnOnly || a.victim === id || allyAt(a.victim, a.turn); // allié AU MOMENT de l'agression
    for (const a of recentAggressions(state, HERO_MEMORY_TURNS)) if (a.attacker !== id && own(a) && !pairTreaty(state, id, a.attacker, 'alliance') && !state.nations[a.attacker]?.eliminated && reachable(state, map, id,
      a.attacker) && !(charmOf(state, id, a.attacker) >= 3 && !pairWar(state, id, a.attacker))) out.add(a.attacker);
    const foe = isRealtime(state) ? heroFoe(state, map, id) : null;
    if (foe) out.add(foe);
  }
  if (arch === 'traitre') {
    const t = traitorState(state, map, id);
    // V17.5b : il profite des guerres des autres — une nation (non alliée) déjà en guerre ailleurs et plus faible que lui
    // devient une proie, de temps en temps (tirage par période) : la cible change selon l'occasion.
    if (isRealtime(state)) {
      const C = PERS().traitre;
      const busy = alive.filter(n => !pairTreaty(state, id, n, 'alliance') && !recentTruce(state, id, n) && reachable(state, map, id, n)
        && alive.some(x => x !== n && x !== id && pairWar(state, n, x)) && perceivedStrength(state, map, id, n) < temper(state, id, 'opp-ratio', C.opportunityRatio) * strengthOf(state, id));
      const pick = busy.length && chance(state, 'traitor-opp', id, state.turn) < temper(state, id, 'opp', C.opportunityChance) ? weightedPick(state, busy.map(n => ({ id: n, w: 1 })), 'traitor-opp-pick', id, state.turn) : null;
      if (pick) { out.add(pick); aiMemory(state, id).oppPick = { id: pick, turn: state.turn }; }
    }
    if (t.mark && state.turn >= t.strikeTurn && pairTreaty(state, id, t.mark, 'alliance')) out.add(t.mark);
    else if (t.mark && !pairTreaty(state, id, t.mark, 'alliance') && state.turn >= t.strikeTurn + 4) out.add(t.mark);
  }
  // Tension « au bord de la guerre » : risque de guerre chaque tour (décision mémorisée : rancune).
  mem.grudges ||= [];
  for (const n of alive) {
    if (out.has(n) || pairTreaty(state, id, n, 'alliance') || !reachable(state, map, id, n)) continue;
    const t = getTension(state, id, n);
    if (mem.grudges.includes(n)) { if (t >= 50) out.add(n); else mem.grudges = mem.grudges.filter(x => x !== n); continue; }
    if (t >= HOSTILITY_WARNING && chance(state, 'war-risk', state.turn, id, n) < (WAR_RISK[arch] ?? .08) * (1 + (t - HOSTILITY_WARNING) / 15)) { mem.grudges.push(n); out.add(n); }
  }
  addAmbition(state, map, id, arch, alive, out);
  if (arch === 'traitre' && isRealtime(state) && PERS().traitre.focus) traitorFocus(state, id, out);
  return out;
}
/**
 * V19.2 (traitre.focus ; Jack : « fausses alliances, troupes placées chez l'allié, puis trahison ») — mesuré en V19.1 : le Traître
 * attaquait autant que le Conquérant, en menant toutes les guerres qui passaient. Ses guerres sont désormais ses coups : sa
 * marque (la trahison, puis au plus strikeWarPeriods périodes de guerre : il garde ce qu'il a pris et demande la paix), l'occasion
 * tirée cette période (une nation déjà en guerre ailleurs), et la riposte à une agression récente contre lui. Les autres guerres
 * (vieille guerre, rancune), il s'y défend et en sort dès qu'il peut (aiDiplomacy). L'aide promise et la coalition s'ajoutent
 * ensuite dans aiPlan, comme pour tous.
 */
function traitorFocus(state, id, out) {
  const mem = aiMemory(state, id), mark = mem.mark, C = PERS().traitre;
  if (mark && pairWar(state, id, mark)) { if (mem.markWar?.mark !== mark) mem.markWar = { mark, since: state.turn }; }
  else if (mem.markWar && mem.markWar.mark !== mark) mem.markWar = null;
  const markOn = n => n === mark && !(mem.markWar?.mark === n && state.turn - mem.markWar.since > C.strikeWarPeriods);
  const riposte = n => recentAggressions(state, HERO_MEMORY_TURNS).some(a => a.attacker === n && a.victim === id);
  // Une marque qu'il n'a pas su séduire (jamais alliée, pas en guerre) n'est pas attaquée de front : il en choisira une autre.
  const unseduced = n => n === mark && !pairTreaty(state, id, n, 'alliance') && !pairWar(state, id, n);
  for (const n of [...out]) if ((!markOn(n) || unseduced(n)) && !(mem.oppPick?.id === n && mem.oppPick.turn === state.turn) && !riposte(n)) out.delete(n);
}
/**
 * V15.1 : ambition. Le Conquérant et le Traître achèvent une nation affaiblie à leur portée ; en fin de partie, ils ne
 * s'endorment pas : ils visent le plus faible et la nation de tête à leur portée. Le Héros et le Bâtisseur gardent leur caractère.
 * Alliances et trêves récentes restent respectées.
 */
function addAmbition(state, map, id, arch, alive, out) {
  if (!levelOf(state).ambition) return; // V15.3 : Facile
  const free = n => !pairTreaty(state, id, n, 'alliance') && !recentTruce(state, id, n) && reachable(state, map, id, n);
  const count = n => map.provinces.filter(p => state.provinces[p.id].ownerId === n).length;
  // V19.2 : le Traître n'achève plus de lui-même une nation affaiblie (traitre.finishAmbition) — il était le « vautour » de toutes
  // les parties (mesuré : plus de la moitié de ses assauts) ; il garde ses occasions (guerres des autres) et ses trahisons.
  const finisher = arch === 'conquerant' || (arch === 'traitre' && !(isRealtime(state) && PERS().traitre.finishAmbition === false));
  if (finisher) for (const n of alive) if (count(n) <= scaledProvinces(state, RULES.ai.finishProvinces) && free(n)) out.add(n);
  // V19.2 : le Traître n'a plus cette ambition de fin de partie (lateAmbition) — sa manière reste la fausse alliance et la trahison.
  const late = arch === 'conquerant' || (arch === 'traitre' && !(isRealtime(state) && PERS().traitre.lateAmbition === false));
  if (state.turn >= scaleTurn(state, RULES.ai.lateTurn) && late) {
    const ranked = alive.filter(free).sort((a, b) => count(b) - count(a) || a.localeCompare(b));
    if (ranked.length) { out.add(ranked.at(-1)); if (out.size < 2) out.add(ranked[0]); }
  }
}
/** V15.1 : ce qui vaut d'être tenté d'abord : une capitale, ou la fin d'une nation affaiblie (si la simulation le permet). */
export function ambitionOf(state, map, toId) {
  const owner = state.provinces[toId]?.ownerId;
  if (state.nations[owner]?.capitalId === toId) return 2;
  return map.provinces.filter(p => state.provinces[p.id].ownerId === owner).length <= scaledProvinces(state, RULES.ai.finishProvinces) ? 1 : 0;
}
/** Le Traître choisit une cible (« marque »), la courtise, puis la frappe au moment opportun. */
function traitorState(state, map, id) {
  const mem = aiMemory(state, id);
  // V14.2 : coup porté (plus allié avec sa marque) → il passe à la suivante au bout de 6 tours (avant 12).
  if (mem.mark && (state.nations[mem.mark]?.eliminated || (state.turn > (mem.strikeTurn || 0) + 6 && !pairTreaty(state, id, mem.mark, 'alliance')))) {
    // V17.5b (temps réel) : après un coup, il se fait oublier un moment (restPeriods, tiré à la graine) : il trahit parfois, pas sans cesse.
    if (isRealtime(state) && !state.nations[mem.mark]?.eliminated) mem.restUntil = state.turn + between(state, PERS().traitre.restPeriods, 'traitor-rest', id, state.turn);
    mem.mark = null;
  }
  const resting = isRealtime(state) && state.turn < (mem.restUntil ?? -1);
  // V14.2 (Jack : « le traître peut trahir n'importe qui, autant de fois que c'est à son avantage ») : N'IMPORTE QUEL
  // allié devient la marque dès que c'est payant — allié depuis au moins 5 tours, et plus faible que lui : à moins de
  // 85 % de sa force s'il est occupé par une autre guerre, à moins de 60 % sinon. Même une ancienne victime peut être retrahie.
  // V17.5b (temps réel) : rapports de force propres à ce dirigeant (graine), et l'allié « mûr » tiré au sort parmi les
  // candidats (le plus faible a plus de chances, pas toutes) : sa cible n'est jamais fixe.
  const rt = isRealtime(state), C = PERS().traitre;
  const busyRatio = rt ? temper(state, id, 'busy-ratio', C.busyRatio) : .85, calmRatio = rt ? temper(state, id, 'calm-ratio', C.calmRatio) : .6;
  const ripe = aliveNations(state).filter(n => n !== id && pairTreaty(state, id, n, 'alliance') && reachable(state, map, id, n) && !humanSpared(state, n) // V17.19 : répit du Facile
    && state.turn - (state.diplomacy.treaties.find(t => t.active !== false && t.type === 'alliance' && t.parties.includes(id) && t.parties.includes(n))?.started ?? state.turn) >= 5
    && (aliveNations(state).some(x => x !== id && x !== n && pairWar(state, n, x)) ? perceivedStrength(state, map, id, n) < busyRatio * strengthOf(state, id) : perceivedStrength(state, map, id, n) < calmRatio * strengthOf(state, id)))
    .sort((a, b) => perceivedStrength(state, map, id, a) - perceivedStrength(state, map, id, b) || a.localeCompare(b));
  if (ripe.length && !resting && (!mem.mark || !pairTreaty(state, id, mem.mark, 'alliance') || state.turn < (mem.strikeTurn || 0) - 3)) {
    const chosen = rt ? (ripe.includes(mem.mark) ? mem.mark : weightedPick(state, ripe.map((n, i) => ({ id: n, w: Math.max(1, 3 - i) })), 'traitor-ripe', id, state.turn)) : ripe[0];
    if (mem.mark !== chosen) { mem.mark = chosen; mem.strikeTurn = state.turn; }
  }
  if (!mem.mark && !resting) {
    const cand = aliveNations(state).filter(n => n !== id && reachable(state, map, id, n) && !pairWar(state, id, n) && !humanSpared(state, n));
    if (cand.length) {
      mem.mark = pickFrom(state, cand.sort(), 'traitor-mark', id, state.turn);
      // V14.2 : un allié déjà en place se trahit plus vite (pas besoin de le courtiser).
      mem.strikeTurn = state.turn + (pairTreaty(state, id, mem.mark, 'alliance') ? 3 : 7) + Math.floor(chance(state, 'traitor-strike', id, state.turn) * 6);
    }
  }
  state.ai.traitorMark ||= {};
  state.ai.traitorMark[id] = mem.mark || null;
  // Moment opportun : la cible est déjà occupée par une autre guerre.
  if (mem.mark && pairTreaty(state, id, mem.mark, 'alliance') && aliveNations(state).some(n => n !== id && pairWar(state, mem.mark, n)) && state.turn >= mem.strikeTurn - 3) mem.strikeTurn = Math.min(mem.strikeTurn, state.turn);
  return mem;
}
const pendingDiplo = (state, id, target) => (state.orders || []).some(o => o.kind === 'diplomacy' && openOrder(o) && o.nationId === id && o.target === target); // V17.5 : en attente de réponse compris
/** Diplomatie IA (B9) : alliances et trêves proposées selon la personnalité. */
function aiDiplomacy(state, map, id, arch, targets, helpTargets = new Set()) {
  const alive = aliveNations(state).filter(n => n !== id), mem = aiMemory(state, id), rt0 = isRealtime(state);
  const propose = (target, action, level = .25) => {
    if (pendingDiplo(state, id, target) || state.nations[target]?.eliminated) return;
    if (action === 'alliance' && inCoalitionAgainst(state, id, target)) return; // V15.2 : on ne courtise pas celle qu'on combat
    if (action === 'alliance' && recentlyBroke(state, id, target)) return; // V19.2 : rupture de moins d'un an, ou abandon (une fois par paire)
    const key = `${action}:${target}`; mem.lastOffer ||= {};
    if (state.turn - (mem.lastOffer[key] ?? -99) < 5) return;
    // V13.2 : face au joueur, une offre refusée n'est pas reproposée avant 6 tours ; après deux refus, l'IA
    // n'insiste plus, sauf si elle est en train de s'effondrer (moins de la moitié de la force du joueur).
    if (state.controllers?.[target] === 'human') {
      const r = refusalsOf(state, id, target, action);
      if (r.count && state.turn - r.turn < 6) return;
      if (r.count >= 2 && !(action === 'ceasefire' && strengthOf(state, id) < .5 * strengthOf(state, target))) return;
    }
    const r = queueDiplomaticOrder(state, { nationId: id, target, action, ...(action === 'ceasefire' ? { offerLevel: level } : {}) });
    if (r.ok) { mem.lastOffer[key] = state.turn; reputation(state, id).offers++; }
  };
  for (const n of alive) {
    const war = pairWar(state, id, n), ally = pairTreaty(state, id, n, 'alliance');
    if (war) {
      if (helpTargets.has(n)) continue; // V13 : engagé aux côtés d'un allié, il ne demande pas la paix
      const losing = strengthOf(state, id) < .7 * perceivedStrength(state, map, id, n), since = state.turn - (state.diplomacy.wars.find(w => w.participants.includes(id) && w.participants.includes(n))?.started ?? state.turn);
      if (arch === 'batisseur' && since >= 2) propose(n, 'ceasefire', .25);
      else if (arch === 'conquerant' && ((losing && since >= 4) || (rt0 && aiMemory(state, id).tired && since >= 2))) propose(n, 'ceasefire', .25); // V17.19 : épuisé, il souffle
      else if (arch === 'heros' && since >= 6 && !recentAggressions(state, 8).some(a => a.attacker === n)) propose(n, 'ceasefire', .25);
      else if (arch === 'traitre' && losing && since >= 3) propose(n, 'ceasefire', .25);
      // V17.17 (temps réel) : son coup porté, le Traître se fait oublier — il demande la paix à ses anciennes victimes (pour
      // mieux leur proposer, plus tard, une nouvelle alliance… qu'il rompra). Ses guerres ne s'éternisent plus.
      else if (arch === 'traitre' && rt0 && state.turn < (mem.restUntil ?? -1) && since >= PERS().traitre.peacePeriods) propose(n, 'ceasefire', .25);
      // V19.2 (traitre.focus) : une guerre qui n'est pas son coup (pas sa marque), il en sort dès qu'il peut.
      else if (arch === 'traitre' && rt0 && PERS().traitre.focus && (n !== mem.mark ? since >= PERS().traitre.peacePeriods : since > PERS().traitre.strikeWarPeriods)) propose(n, 'ceasefire', .25);
      continue;
    }
    if (ally) continue;
    // V14.2 : le Traître courtise sa marque, mais aussi tout voisin calme (tension < 40) : chaque alliance est une
    // trahison possible plus tard, « autant de fois que c'est à son avantage ». Au plus 2 alliés à la fois, et pas avant
    // le tour 10 (sinon il « endort » le Conquérant dès le début et retarde les premières guerres).
    const rt = isRealtime(state), allies = alive.filter(x => pairTreaty(state, id, x, 'alliance')).length;
    if (arch === 'traitre') {
      const t = traitorState(state, map, id);
      if (n === t.mark && state.turn >= 2 && state.turn < t.strikeTurn) {
        const asked = (state.orders || []).length;
        propose(n, 'alliance');
        if (rt && (state.orders || []).length > asked && PERS().traitre.courtCharm) addTension(state, n, id, -PERS().traitre.courtCharm, 'traitor-charm'); // V17.19
      }
      else if (rt) {
        // V17.5b : il « s'allie » volontiers contre un ennemi commun (la menace publique, ou une nation avec qui il est en
        // guerre) : Héros, joueur, Bâtisseur… selon l'occasion. Chaque alliance est une trahison possible plus tard.
        const C = PERS().traitre, menace = publicMenace(state, id);
        const common = alive.some(x => x !== n && (x === menace || pairWar(state, id, x)) && pairWar(state, n, x));
        if (state.turn >= between(state, C.courtFromPeriod, 'traitor-court-from', id) && allies < C.maxAllies && reachable(state, map, id, n) && getTension(state, id, n) < (common ? 55 : 40)
          && chance(state, 'traitor-court', state.turn, id, n) < temper(state, id, 'court', C.courtChance) * (common ? 1.6 : 1)) {
          // V17.19 (Jack : « multiplier les fausses alliances ») : il enrobe chaque proposition de belles paroles — la tension de
          // l'autre envers lui baisse de courtCharm, même s'il refuse : la fois suivante, il dira peut-être oui.
          const asked = (state.orders || []).length;
          propose(n, 'alliance');
          if ((state.orders || []).length > asked && C.courtCharm) addTension(state, n, id, -C.courtCharm, 'traitor-charm');
        }
      } else if (state.turn >= scaleTurn(state, 10) && allies < 2 && reachable(state, map, id, n) && getTension(state, id, n) < 40 && chance(state, 'traitor-court', state.turn, id, n) < .35) propose(n, 'alliance');
    }
    // V17.17 (temps réel) : remplacé par la règle des 2 victimes ci-dessous (une agression isolée ne déclenche plus d'alliance).
    // V19.2 (Jack, 15/12) : le Conquérant propose lui-même une alliance contre un ennemi commun (une fois sur allyChance par
    // période) ; pour couvrir son flanc, il accepte celle qu'on lui propose (leaders.js) mais ne la cherche pas — mesuré : en la
    // cherchant, il se liait à tous ses voisins et 30 % des parties courtes finissaient sans une seule conquête.
    if (arch === 'conquerant' && rt && reachable(state, map, id, n) && alive.some(x => x !== n && pairWar(state, id, x) && pairWar(state, n, x)) && conquerorAllianceUseful(state, id, n) && getTension(state, id, n) < 40
      && chance(state, 'conq-ally', state.turn, id, n) < PERS().conquerant.allyChance) propose(n, 'alliance');
    if (arch === 'heros' && !(rt && PERS().heros.noVictimAlliance) && recentAggressions(state, 6).some(a => a.victim === n && a.attacker !== id) && getTension(state, id, n) < 40) propose(n, 'alliance');
    if (arch === 'heros' && rt) {
      // V17.17 : contre une nation belliqueuse (ou la menace publique), le Héros propose son alliance à chacune de ses victimes
      // (allyVictimChance par période), puis à ceux qui la combattent ; jamais à la nation belliqueuse elle-même.
      const foe = warmonger(state, id) || publicMenace(state, id);
      if (foe && n !== foe && getTension(state, id, n) < 55) {
        const victim = (aggressorVictims(state, id)[foe] || new Set()).has(n), against = victim || pairWar(state, n, foe);
        if (chance(state, 'hero-coalition', state.turn, id, n) < temper(state, id, 'coalition', against ? PERS().heros.allyVictimChance : PERS().heros.coalitionChance * .5)) propose(n, 'alliance');
      }
    }
    if (arch === 'batisseur' && state.turn >= scaleTurn(state, 6) && getTension(state, id, n) < 15 && archetypeOf(state, n) === 'heros' && state.controllers?.[n] === 'ai') propose(n, 'alliance');
    // V17.17 (Jack) : face à une nation extrêmement dangereuse (dangerousNation : l'équivalent de 2 nations conquises, joueur
    // compris), le Bâtisseur cherche des alliés pour la contrer — le Héros d'abord, puis ceux qu'elle combat — sans attendre.
    if (arch === 'batisseur' && rt) {
      const C = PERS().batisseur, danger = dangerousNation(state, id);
      if (danger && n !== danger && !pairTreaty(state, n, danger, 'alliance') && allies < C.dangerMaxAllies && getTension(state, id, n) < 55) {
        const counter = archetypeOf(state, n) === 'heros' || pairWar(state, n, danger);
        if (chance(state, 'builder-danger', state.turn, id, n) < temper(state, id, 'danger', C.dangerChance) * (counter ? 1.6 : .6)) propose(n, 'alliance');
      }
    }
    // V17.5b : le Bâtisseur cherche des alliés (tout voisin calme), pour bâtir en paix.
    if (arch === 'batisseur' && rt && state.turn >= scaleTurn(state, 4) && allies < PERS().batisseur.maxAllies && reachable(state, map, id, n) && getTension(state, id, n) < 30
      && chance(state, 'builder-ally', state.turn, id, n) < temper(state, id, 'ally', PERS().batisseur.allyChance)) propose(n, 'alliance');
  }
}
/**
 * V15.3 : la fin de partie du Bâtisseur. Il a bâti pendant que les autres se battaient ; passé RULES.ai.builderLateTurn, s'il pèse
 * au moins autant que le plus faible de ceux qu'il peut atteindre, sa richesse devient une armée, et il joue comme un Conquérant.
 * S'il a été saigné entre-temps, il reste prudent. Mêmes règles et mêmes ordres que tout le monde.
 */
export function builderAwake(state, map, id) {
  if (archetypeOf(state, id) !== 'batisseur' || state.turn < scaleTurn(state, RULES.ai.builderLateTurn)) return false;
  // V19.2 (Jack : le Bâtisseur est le MOINS offensif) : en temps réel, il ne se « réveille » plus en Conquérant (batisseur.awake).
  if (isRealtime(state) && PERS().batisseur.awake === false) return false;
  const near = aliveNations(state).filter(n => n !== id && !pairTreaty(state, id, n, 'alliance') && reachable(state, map, id, n));
  return near.some(n => strengthOf(state, id) >= RULES.ai.builderLateStrength * perceivedStrength(state, map, id, n));
}
function aiPlan(state, map, nationId) {
  const owned = map.provinces.filter(p => state.provinces[p.id].ownerId === nationId);
  if (!owned.length) return;
  const awake = builderAwake(state, map, nationId);
  // Réveillé, le Bâtisseur fait la guerre comme un Conquérant ; son économie et ses forteresses restent les siennes (`nature`).
  const nature = archetypeOf(state, nationId) || 'batisseur', arch = awake ? 'conquerant' : nature;
  const base = navalBase(map, state, owned);
  const targets = warTargets(state, map, nationId, arch);
  // V17.19 (Facile) : la première année, le joueur n'est la cible d'aucune IA (sauf guerre déjà ouverte entre eux).
  const spared = x => humanSpared(state, x, pairWar(state, nationId, x));
  for (const x of [...targets]) if (spared(x)) targets.delete(x);
  // V13 : engagements pris auprès d'un allié (demande d'aide acceptée) : guerre déclarée et attaques contre X.
  // V14.0 (relecture) : une trêve signée depuis moins de 10 tours est respectée, même pour aider un allié — sinon l'IA
  // deviendrait « traître » malgré elle (rompre une trêve récente est une trahison).
  const helpTargets = new Set([...helpWarTargets(state, map, nationId)].filter(x => !recentTruce(state, nationId, x) && !spared(x)));
  for (const x of helpTargets) {
    targets.add(x);
    if (!pairWar(state, nationId, x) && !pendingDiplo(state, nationId, x)) queueDiplomaticOrder(state, { nationId, target: x, action: 'war' });
  }
  // V19 : le Traître voisin d'une nation envahie par les Barbares en profite (guerre ouverte, attaques à sa marge habituelle).
  const prey = arch === 'traitre' && state.barbarians ? traitorPreyOfInvasion(state, map, nationId) : null;
  if (prey && !spared(prey) && !recentTruce(state, nationId, prey)) {
    targets.add(prey);
    if (!pairWar(state, nationId, prey) && !pendingDiplo(state, nationId, prey)) queueDiplomaticOrder(state, { nationId, target: prey, action: 'war' });
  }
  // V15.1 : membre de la coalition à portée : la nation dominante passe avant tout, et pas de nouvelle guerre entre membres.
  const foe = coalitionTargetFor(state, map, nationId);
  if (foe && !recentTruce(state, nationId, foe) && !spared(foe)) {
    for (const x of [...targets]) if (coalitionPartners(state, nationId, x) && !pairWar(state, nationId, x)) targets.delete(x);
    targets.add(foe); helpTargets.add(foe);
    if (!pairWar(state, nationId, foe) && !pairTreaty(state, nationId, foe, 'alliance') && !pendingDiplo(state, nationId, foe)) queueDiplomaticOrder(state, { nationId, target: foe, action: 'war' });
  }
  // V15.1 : le Conquérant et le Traître ne se laissent plus endormir : passé le délai d'une trêve, ils la dénoncent pour
  // achever une nation affaiblie ou, en fin de partie, pour continuer à gagner du terrain (déclaration ordinaire, visible).
  if (arch === 'conquerant' || arch === 'traitre') for (const n of targets) {
    const count = map.provinces.filter(p => state.provinces[p.id].ownerId === n).length;
    if ((count <= scaledProvinces(state, RULES.ai.finishProvinces) || state.turn >= scaleTurn(state, RULES.ai.lateTurn)) && pairTreaty(state, nationId, n, 'ceasefire') && !recentTruce(state, nationId, n) && !pairWar(state, nationId, n) && !pendingDiplo(state, nationId, n)) queueDiplomaticOrder(state, { nationId, target: n, action: 'war' });
  }
  abandonDoomedAlly(state, map, nationId, nature); // V19.2 : lâcher un allié en perdition et payer la paix (avant la diplomatie ordinaire)
  aiDiplomacy(state, map, nationId, arch, targets, helpTargets);
  if (nature === 'conquerant' && arch === 'conquerant') conquerorOutgrowsAlliance(state, map, nationId, targets); // V19.2
  graceStrike(state, map, nationId, arch); // V17.19 : rupture sans guerre, compte à rebours en cours
  const lastStrike = arch === 'traitre' && traitorLastStrike(state, map, nationId); // V17.20 : avant la victoire en alliance
  if (!lastStrike) noCrowning(state, map, nationId, arch); // V18.2 : super-continent, pas de victoire offerte au joueur
  // V17.19 : l'aide piégée du Traître (troupes envoyées chez sa marque, puis guerre de l'intérieur).
  // V18.0.1 : jamais le même jour que le dernier coup (sinon deux ordres « rupture + guerre », ou une aide envoyée chez celui
  // qu'il vient de trahir).
  const plant = arch === 'traitre' && !lastStrike ? traitorPlant(state, map, nationId, owned) : null;
  // Troupes en route ou en place : il garde son masque (sauf si son coup tarde trop : 12 périodes après le délai prévu).
  if (arch === 'traitre' && !lastStrike && plant !== 'strike' && !(plant === 'wait' && isRealtime(state) && state.turn < (aiMemory(state, nationId).strikeTurn || 0) + 12)) traitorPrepare(state, nationId, map);
  // V17.5 : en temps réel, marge d'attaque corrigée par RULES.realtime.ai.marginAdd (la bataille en 3 assauts, les renforts
  // et les réactions de l'IA favorisent la défense : réglage d'équilibre, pas une règle nouvelle).
  const base0 = levelOf(state), level = isRealtime(state) ? { ...base0, marginAdd: (base0.marginAdd || 0) + RULES.realtime.ai.marginAdd } : base0;
  const treasury = () => spendableTreasury(state, nationId);
  // V17.4 : en temps réel, la ferme passe avant tout achat (cahier §4.5 ; refonte de l'IA en V17.5).
  // Faute d'or pour la ferme nécessaire, elle épargne : ni recrutement ni banque à cette décision.
  const farm = aiFarmOrders(state, nationId), hungry = Boolean(farm && farm.needed && !farm.ok);
  // V17.5 : en temps réel, le ballon passe avant les recrutements (épargne raisonnable : RULES.realtime.ai.balloonReserve).
  if (isRealtime(state) && !hungry) aiBalloonBuild(state, map, nationId, RULES.realtime.ai.balloonReserve);
  // V17.5 : recruter au plus une fois par fenêtre de RULES.realtime.ai.pace.recruit jours (toujours au tour par tour).
  const recruitsBefore = recruitCount(state, nationId), canRecruit = paceReady(state, nationId, 'recruit', isRealtime(state) && nature === 'conquerant' ? PERS().conquerant.recruitPace : undefined);
  const factory = owned.find(p => state.provinces[p.id].buildings.factory);
  const source = factory || base || owned[0];
  // Le Conquérant (et le Traître qui prépare son coup) arment d'abord la flotte ; les autres construisent l'économie.
  // V15.1 : le Héros défend et punit. Une guerre qui traîne sans agression récente de l'adversaire ne le fait plus attaquer
  // (sauf pour en finir avec un ennemi à bout de forces, ou si un allié le lui demande) : il garde son caractère en fin de partie.
  // V17.17 : la nation belliqueuse contre laquelle il est intervenu reste sa cible (heroFoe) ; la guerre est déclarée ouvertement.
  const heroFoeId = arch === 'heros' && isRealtime(state) ? aiMemory(state, nationId).heroFoe : null;
  if (arch === 'heros') for (const n of [...targets]) if (n !== heroFoeId && !helpTargets.has(n) && !recentAggressions(state, HERO_MEMORY_TURNS).some(a => a.attacker === n) && map.provinces.filter(p => state.provinces[p.id].ownerId === n).length > scaledProvinces(state, RULES.ai.finishProvinces)) targets.delete(n);
  if (heroFoeId && targets.has(heroFoeId) && !pairWar(state, nationId, heroFoeId) && !pairTreaty(state, nationId, heroFoeId, 'ceasefire') && !pendingDiplo(state, nationId, heroFoeId)) queueDiplomaticOrder(state, { nationId, target: heroFoeId, action: 'war' });
  const warlike = arch === 'conquerant' || arch === 'traitre' || targets.size > 0;
  aiIslandOrders(state, map, nationId, targets, archMargin(state, nationId, arch) + level.marginAdd); // V16.2 : l'île mystérieuse
  if (warlike) aiNavalOrders(state, map, nationId, owned, base, archMargin(state, nationId, arch) + level.marginAdd, owner => targets.has(owner), arch, helpTargets);
  // Épargne pour la flotte : sans au moins 2 navires (en service ou en chantier), une nation belliqueuse
  // n'achète ni infanterie ni banque (sinon le trésor ne permet jamais d'armer un navire : IA passive de la V10).
  const ships = owned.reduce((n, p) => n + (state.provinces[p.id].warships || 0), 0) + (state.transports || []).filter(t => t.nationId === nationId).reduce((n, t) => n + (t.warships || 0), 0)
    + (state.productionQueue || []).filter(q => q.kind === 'unit' && q.type === 'warship' && q.nationId === nationId).reduce((n, q) => n + q.amount, 0)
    + (state.orders || []).filter(o => o.kind === 'recruitment' && o.type === 'warship' && o.nationId === nationId && o.status === 'pending').reduce((n, o) => n + o.amount, 0);
  // V17.17 (temps réel) : le Conquérant n'attend plus d'avoir 2 navires pour recruter (il passait souvent 1 an sans une recrue,
  // et ses premières attaques vidaient son armée de départ) : un navire lui suffit, et sans navire il recrute quand même s'il
  // lui reste de quoi payer un navire ensuite (fleetFirstGold).
  const conqRt = isRealtime(state) && nature === 'conquerant' && arch === 'conquerant';
  const saving = hungry || (warlike && base && ships < (arch === 'conquerant' && !isRealtime(state) ? 3 : conqRt ? PERS().conquerant.saveShips : 2) && !owned.some(p => landThreat(map, state, nationId, p.id) > 0));
  if (!factory && treasury() >= RULES.buildings.factory.cost) queueConstruction(state, { nationId, provinceId:source.id, type:'factory' });
  // V19.5 (bêta de Jack du 20/12 : « les autres nations construisent très peu d'usines ») : une seule usine avant (sauf le
  // Bâtisseur en paix) ; désormais, selon le caractère, RULES.ai.factoryTarget usines (capitale et provinces les plus sûres
  // d'abord), quand le trésor le permet et sans épargne en cours. Les usines rapportent aussi de l'or (RULES.factoryIncome).
  const factoryGoal = RULES.ai.factoryTarget?.[nature] || 1;
  if (factory && !saving && !hungry && owned.length >= RULES.ai.factoryMinProvinces) {
    const have = owned.filter(p => hasOrQueued(state, p.id, 'factory')).length;
    const cap = state.nations[nationId].capitalId;
    const at = owned.filter(p => !hasOrQueued(state, p.id, 'factory') && !isMysteryIsland(p.id) && !isBarbarianProvince(state, p.id))
      .sort((a, b) => Number(b.id === cap) - Number(a.id === cap) || landThreat(map, state, nationId, a.id) - landThreat(map, state, nationId, b.id) || a.id.localeCompare(b.id))[0];
    if (have < factoryGoal && at && treasury() >= RULES.buildings.factory.cost + RULES.ai.factoryReserve) { if (queueConstruction(state, { nationId, provinceId: at.id, type: 'factory' }).ok) reputation(state, nationId).builds++; }
  }
  const banks = nature === 'batisseur' ? owned : owned.filter(p => p.id !== source.id);
  const bankProvince = banks.find(p => !hasOrQueued(state, p.id, 'bank'));
  if (bankProvince && !saving && treasury() >= RULES.buildings.bank.cost + (warlike ? 40 : 0)) { if (queueConstruction(state, { nationId, provinceId:bankProvince.id, type:'bank' }).ok) reputation(state, nationId).builds++; }
  if (nature === 'batisseur' || nature === 'heros') {
    // Défense : fortifie la capitale puis la base navale quand la tension monte ou à mesure que le trésor grossit.
    const worry = aliveNations(state).some(n => n !== nationId && getTension(state, nationId, n) >= 50);
    for (const p of [owned.find(x => state.nations[nationId].capitalId === x.id), base].filter(Boolean)) {
      const lvl = buildingCount(state, p.id, 'fort');
      if (lvl < 3 && (worry || nature === 'batisseur') && treasury() >= RULES.buildings.fort.costs[lvl] + 40) { if (queueConstruction(state, { nationId, provinceId: p.id, type: 'fort' }).ok) reputation(state, nationId).builds++; break; }
    }
  }
  // V17.5b (temps réel) : le Bâtisseur couvre ses provinces — une forteresse (jusqu'au niveau fortMax) puis une ferme de plus
  // dans une autre province à chaque décision, s'il lui reste de quoi (réserve) : la cible la plus riche, la plus dure à prendre.
  if (nature === 'batisseur' && isRealtime(state) && !saving) {
    const C = PERS().batisseur, cap = state.nations[nationId].capitalId;
    const spots = owned.filter(p => p.id !== cap && p.id !== base?.id).sort((a, b) => buildingCount(state, a.id, 'fort') - buildingCount(state, b.id, 'fort') || a.id.localeCompare(b.id));
    const fortAt = spots.find(p => buildingCount(state, p.id, 'fort') < C.fortMax && buildingCount(state, p.id, 'fort') === (state.provinces[p.id].buildings.fort || 0));
    if (fortAt && treasury() >= RULES.buildings.fort.costs[buildingCount(state, fortAt.id, 'fort')] + C.reserve) { if (queueConstruction(state, { nationId, provinceId: fortAt.id, type: 'fort' }).ok) reputation(state, nationId).builds++; }
    const farmAt = owned.filter(p => buildingCount(state, p.id, 'farm') < C.farmsPerProvince && buildingCount(state, p.id, 'farm') === (state.provinces[p.id].buildings.farm || 0)).sort((a, b) => buildingCount(state, a.id, 'farm') - buildingCount(state, b.id, 'farm') || a.id.localeCompare(b.id))[0];
    const farmCost = farmAt ? RULES.realtime.food.farmCosts[buildingCount(state, farmAt.id, 'farm')] : Infinity;
    if (farmAt && treasury() >= farmCost + C.reserve + 20) { if (queueConstruction(state, { nationId, provinceId: farmAt.id, type: 'farm' }).ok) reputation(state, nationId).builds++; }
    // Puis une usine dans chaque province (revenus), et le port de chaque province qui peut en avoir un.
    for (const type of ['factory', 'port']) {
      const at = owned.find(p => !hasOrQueued(state, p.id, type) && (type !== 'port' || state.provinces[p.id].portSite) && !isMysteryIsland(p.id));
      if (at && treasury() >= RULES.buildings[type].cost + C.reserve + 30) { if (queueConstruction(state, { nationId, provinceId: at.id, type }).ok) { reputation(state, nationId).builds++; break; } }
    }
  }
  // V17.5b (temps réel) : en paix et sans tension, le Bâtisseur préfère bâtir — il ne recrute qu'une fenêtre sur deux environ.
  const calmBuilder = isRealtime(state) && nature === 'batisseur' && !awake && !aliveNations(state).some(n => n !== nationId && (pairWar(state, nationId, n) || getTension(state, nationId, n) >= 50))
    && chance(state, 'builder-recruit', nationId, state.turn) < PERS().batisseur.skipRecruit;
  const recruit = !saving && canRecruit && !calmBuilder;
  // V19.5 : l'IA recrute TOUTES les troupes (avant : fantassins, et un blindé une fois sur 3) — elle complète le type le plus
  // en retard sur son mélange visé (RULES.ai.recruitMix), aux prix des règles (aucun prix écrit en dur : aiRecruitType).
  // Elle épargne pour la troupe qui lui manque (bêta du 20/12) : une armée ennemie en route vers elle est traitée à part, par
  // les renforts et les recrues d'urgence (realtime/ai-schedule.js), qui ne dépendent pas de cette épargne.
  if (recruit && treasury() >= RULES.units.infantry.cost) { const type = aiRecruitType(state, nationId, Boolean(factory), treasury(), { save: true, nature }); if (type) queueRecruitment(state, { nationId, provinceId: source.id, type }); }
  // V19.5 : lots « lourds » en plus (avant : blindés seulement) = la troupe d'usine la plus en retard (artillerie ou blindés).
  const heavy = () => aiRecruitType(state, nationId, true, treasury() - RULES.ai.heavyReserve, { heavy: true, save: true, nature });
  if (arch === 'conquerant' && recruit && factory) { const type = heavy(); if (type) queueRecruitment(state, { nationId, provinceId: source.id, type }); }
  // V15.3 : le trésor accumulé du Bâtisseur réveillé part en blindés ; en Difficile, toutes les IA dépensent mieux leur trésor.
  // V17.5b (temps réel) : le Conquérant arme davantage (extraLots blindés de plus quand le trésor le permet).
  const conqLots = isRealtime(state) && nature === 'conquerant' ? PERS().conquerant.extraLots : 0;
  if (factory && recruit) for (let i = 0; i < Math.max(awake ? RULES.ai.builderSpendLots : 0, level.spendLots, conqLots); i++) { const type = heavy(); if (!type || !queueRecruitment(state, { nationId, provinceId: source.id, type }).ok) break; }
  if (recruitCount(state, nationId) > recruitsBefore) notePace(state, nationId, 'recruit');
  if (!warlike) aiNavalOrders(state, map, nationId, owned, base, archMargin(state, nationId, arch) + level.marginAdd, owner => targets.has(owner), arch, helpTargets);
  const attacks = owned.flatMap(p => legalDestinations(map, state, p.id).filter(d => {
    const target=state.provinces[d.id],owner=target?.ownerId;
    return owner&&owner!==nationId&&d.type==='land'&&targets.has(owner)&&(!pairTreaty(state,nationId,owner,'ceasefire')||(arch==='conquerant'&&(isRealtime(state)?conqTruceOver(state,nationId,owner):!recentTruce(state,nationId,owner))))&&(!pairTreaty(state,nationId,owner,'alliance')||arch==='traitre');
  }).map(d => ({ from:p, to:d.id, owner:state.provinces[d.id].ownerId, atWar:pairWar(state,nationId,state.provinces[d.id].ownerId) })));
  attacks.sort((a,b)=>Number(helpTargets.has(b.owner))-Number(helpTargets.has(a.owner))||ambitionOf(state,map,b.to)-ambitionOf(state,map,a.to)||Number(b.atWar)-Number(a.atWar)||defenseOf(state,a.to,map,nationId)-defenseOf(state,b.to,map,nationId)||a.to.localeCompare(b.to)||a.from.id.localeCompare(b.from.id));
  // V10 : l'IA évalue l'attaque en simulant le vrai combat (déterministe) contre la garnison majorée d'une marge
  // selon sa personnalité ; elle engage la plus petite part de ses forces disponibles qui gagne, en gardant de quoi tenir.
  const threshold = archMargin(state, nationId, arch) + level.marginAdd;
  // V17.5 : en temps réel, le quota d'attaques terrestres vaut pour une fenêtre de RULES.realtime.ai.pace.attack jours
  // (Facile : une seule attaque par 30 jours), pas pour chacune des 3 décisions d'une période.
  // V19.2 : le Bâtisseur (même réveillé : c'est sa nature) et le Traître n'attaquent qu'une fois par fenêtre de attackPaceDays
  // jours de leur caractère (RULES.realtime.ai.personality). Le coup de l'intérieur du Traître (troupes stationnées) n'est pas compté.
  const ownPace = isRealtime(state) && (nature === 'batisseur' || nature === 'traitre') && !level.oneAttack ? PERS()[nature].attackPaceDays || 0 : 0;
  let launched = attacksInPace(state, nationId, level.oneAttack ? RULES.realtime.diplomacy.easyAttackEveryDays : Math.max(RULES.realtime.ai.pace.attack, ownPace));
  const tired = isRealtime(state) && nature === 'conquerant' && arch === 'conquerant' && aiMemory(state, nationId).tired; // V17.19 : épuisé, une attaque à la fois
  const quota = attackQuota(state, isRealtime(state) && nature === 'conquerant' ? (tired ? 1 : PERS().conquerant.attacks) : isRealtime(state) && nature === 'batisseur' ? PERS().batisseur.attacks ?? ARCH_ATTACKS[arch] : ARCH_ATTACKS[arch] || 1); // V17.5b : 3 pour le Conquérant ; V19.2 : Bâtisseur, même réveillé : batisseur.attacks
  // V19 : les terres fertiles des Barbares intéressent d'abord le Bâtisseur (avant toute autre attaque).
  // V19.1 : victoire retenue par les Barbares (5 capitales tenues, ou plus personne d'autre) : les soumettre d'abord, quel que soit le caractère.
  const finishing = Boolean(state.barbarians) && mustSubdueBarbarians(state, nationId);
  const barb = { nature, arch, quota, oneAttack: level.oneAttack, finishing };
  if (state.barbarians && (nature === 'batisseur' || finishing)) launched += aiBarbarianAttacks(state, map, nationId, { ...barb, launched });
  for (const x of attacks) {
    // V15.1 : pour le Conquérant et le Traître, achever une nation ou prendre une capitale ne compte pas dans le quota du tour.
    // V15.2 : le Héros et le Bâtisseur restent dans leur quota, comme le dit le cahier (mesuré : pas d'effet sur les cibles).
    if (launched && level.oneAttack) break; // V15.3 : Facile
    // V19.2 : avec sa fenêtre (attackPaceDays), le Traître n'a plus ce passe-droit.
    if (launched >= quota && !((arch === 'conquerant' || (arch === 'traitre' && !ownPace)) && ambitionOf(state, map, x.to))) break;
    if (launched && state.orders.some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === nationId && (o.fromId === x.from.id || o.toId === x.to))) continue;
    // V14.2 : en guerre, le Conquérant se contente d'un avantage minime (0,8 au lieu de 0,85).
    // V19.2 : en guerre, le Bâtisseur (non réveillé) ne baisse pas sa garde de 0,2 comme les autres, seulement de batisseur.warMarginCut.
    const cut = isRealtime(state) && nature === 'batisseur' && !awake ? PERS().batisseur.warMarginCut ?? .2 : .2;
    const margin = (x.atWar ? Math.max((arch === 'conquerant' ? (isRealtime(state) ? temper(state, nationId, 'war-margin', PERS().conquerant.warMargin) : .8) : .85) + level.marginAdd, threshold - cut) : threshold) + (tired ? PERS().conquerant.tiredMargin : 0);
    const units = aiAttackSlice(state, map, nationId, x.from.id, x.to, margin, 'land');
    if (!units) continue;
    if (queueMoveOrder(state, map, { nationId, fromId:x.from.id, toId:x.to, units }).ok) { launched++; noteAttack(state, nationId); }
    else if (arch !== 'conquerant') break; // comportement V14.1 conservé pour les autres personnalités
  }
  // V19 : les autres caractères attaquent les Barbares après leurs cibles (le Conquérant : seulement s'il n'a rien lancé).
  if (state.barbarians && nature !== 'batisseur' && !finishing) launched += aiBarbarianAttacks(state, map, nationId, { ...barb, launched });
  // V22 (super-carte) : îles barbares et île des Gardiens, par la mer (mêmes règles que les Barbares à terre).
  if (state.barbarians && isRealtime(state)) launched += aiSeaWildAttacks(state, map, nationId, { launched, quota, finishing });
  recallStationed(state, map, nationId, owned); // V14.0 : rappel des troupes stationnées chez un allié
  if (activeHelpPacts(state, nationId).some(p => p.kind === 'defend')) helpReinforce(state, map, nationId, owned, base);
  helpStation(state, map, nationId, owned); // V13.4 : droit de passage — stationner chez un allié menacé
  if (state.barbarians && arch === 'heros') heroHelpsInvaded(state, map, nationId); // V19 : défendre l'allié envahi
  redeployInterior(state, map, nationId, owned, base); // après l'aide aux alliés : on ne marche qu'avec ce qui reste libre
  // V19 : sans cible de guerre, l'armée se rassemble face aux Barbares (terres à prendre).
  if (state.barbarians && isRealtime(state) && nature === 'batisseur' && !awake && !targets.size && !finishing) stageToWild(state, map, nationId, marchShare); // le Bâtisseur seul (terres fertiles d'abord)
  if (finishing && isRealtime(state) && !targets.size) gatherAgainstBarbarians(state, map, nationId, marchShare); // V19.1 : victoire retenue, on rassemble face aux Barbares
  if (state.barbarians && isRealtime(state) && !targets.size && (nature === 'batisseur' || finishing || awake || nature === 'conquerant')) stageToSea(state, map, nationId); // V22 : vers les îles à prendre
  if (isRealtime(state) && (nature === 'conquerant' || ((arch === 'traitre' || arch === 'heros' || awake) && targets.size))) stageToFront(state, map, nationId, owned, base, targets);
  if (arch === 'traitre') traitorStrike(state, nationId);
}
/** V15.1 : au-dessous de cette valeur (fantassins équivalents), une garnison de l'intérieur ne vaut pas le déplacement. */
export const INTERIOR_STACK_INFANTRY = 60;
export const INTERIOR_MARCH_SHARE = .85;
/**
 * V17.9b (temps réel) : part des troupes qui quitte une province de l'intérieur (redéploiement, marche vers le front). La
 * capitale garde au moins RULES.realtime.ai.capitalGuard fantassins équivalents : sinon Valmorne (seule capitale sans
 * port) vidait sa capitale dès le 10e jour et la perdait au premier débarquement voisin (mesuré : V17.9b, batterie finale).
 */
export function marchShare(state, nationId, provinceId, available) {
  const guard = isRealtime(state) ? RULES.realtime.ai.capitalGuard : 0;
  if (!guard || state.nations[nationId]?.capitalId !== provinceId) return INTERIOR_MARCH_SHARE;
  const value = combatValue({ units: available }), keep = combatValue({ units: { infantry: guard } });
  return value <= keep ? 0 : Math.min(INTERIOR_MARCH_SHARE, (value - keep) / value);
}
/**
 * V15.1 (cause du retard de Valmorne, docs/V15-cahier-des-charges.md) : Arken est un archipel, on n'attaque et on ne
 * s'embarque que depuis un point de port. Une armée dans une province sans route maritime, sans ennemi voisin, ne sert à
 * rien : elle marche vers le point de port voisin (la base navale d'abord). Valmorne est la seule nation dont la capitale,
 * où naît son armée, n'est pas un point de port. Mêmes ordres que le joueur : un déplacement ordinaire.
 */
function redeployInterior(state, map, nationId, owned, base) {
  for (const p of owned) {
    if (isPortPoint(map, p.id) || landThreat(map, state, nationId, p.id) > 0) continue;
    const available = availableForces(state, p.id);
    if (combatValue({ units: available }) < combatValue({ units: { infantry: INTERIOR_STACK_INFANTRY } })) continue;
    const to = (p.landConnections || []).filter(id => state.provinces[id]?.ownerId === nationId && isPortPoint(map, id))
      .sort((a, b) => Number(b === base?.id) - Number(a === base?.id) || a.localeCompare(b))[0];
    if (!to) continue;
    const units = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * marchShare(state, nationId, p.id, available))]));
    if (LAND_UNIT_TYPES.some(k => units[k])) queueMoveOrder(state, map, { nationId, fromId: p.id, toId: to, units });
  }
}
/**
 * V17.5b (temps réel) : une armée qui attend loin du front ne sert à rien. Les troupes d'une province qui ne touche aucune
 * cible par la terre marchent vers la province voisine à soi qui en touche une (une seule marche par décision ; la base
 * navale reste en place si une cible est à portée de mer). Mêmes ordres que le joueur : un déplacement ordinaire. Mesuré :
 * le Conquérant lançait ses attaques depuis des provinces frontalières presque vides (8 réussites sur 4 050 essais).
 */
function stageToFront(state, map, nationId, owned, base, targets) {
  const hostile = id => targets.has(state.provinces[id]?.ownerId);
  const front = p => (p.landConnections || []).some(hostile);
  const seaTarget = base && seaDestinations(map, base.id).some(d => hostile(d.id));
  for (const p of owned) {
    if (front(p) || (p.id === base?.id && seaTarget) || landThreat(map, state, nationId, p.id) > 0 || isMysteryIsland(p.id)) continue;
    const available = availableForces(state, p.id);
    if (combatValue({ units: available }) < combatValue({ units: { infantry: INTERIOR_STACK_INFANTRY } })) continue;
    const to = (p.landConnections || []).filter(id => state.provinces[id]?.ownerId === nationId && front(map.provinces.find(d => d.id === id)))
      .sort((a, b) => a.localeCompare(b))[0];
    if (!to) continue;
    const units = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * marchShare(state, nationId, p.id, available))]));
    if (LAND_UNIT_TYPES.some(k => units[k]) && queueMoveOrder(state, map, { nationId, fromId: p.id, toId: to, units }).ok) return true;
  }
  return false;
}
/**
 * Le coup du Traître : une invasion part vers son allié (ou le délai est largement dépassé) → il rompt l'alliance
 * par une déclaration de guerre résolue dans le même inter-tour (TRAHISON publique, Traître révélé).
 */
// V13 : pas de guerre entre alliés — le Traître ROMPT d'abord l'alliance (ordre 'break' préparé avant ses attaques,
// pour qu'il puisse viser son allié), puis frappe dans le même inter-tour : c'est la trahison (V11 conservé).
function traitorPrepare(state, nationId, map) {
  const mem = aiMemory(state, nationId), mark = mem.mark;
  if (!mark || !pairTreaty(state, nationId, mark, 'alliance') || state.turn < mem.strikeTurn || humanSpared(state, mark)) return; // V17.19 : répit du Facile
  state.orders = state.orders.filter(o => !(o.kind === 'diplomacy' && openOrder(o) && o.nationId === nationId && o.target === mark));
  // Délai largement dépassé : rupture + déclaration de guerre, même sans invasion prête.
  const r = queueDiplomaticOrder(state, { nationId, target: mark, action: 'break' });
  // V19.2 (Jack, 21/12 : « une trahison, c'est une attaque ») : seulement s'il a une armée qui peut frapper sa marque tout de suite ;
  // sinon pas de guerre (traitorStrike annule la rupture sans invasion : il garde son masque).
  if (r.ok && state.turn >= mem.strikeTurn + 6 && (!isRealtime(state) || canStrikeNow(state, map, nationId, mark) === 'army')) state.orders.find(o => o.id === r.orderId).war = true;
}
/** V17.19 : les troupes de `nationId` stationnées dans `provinceId` prendraient-elles la province (garnison réelle × marge) ? */
function insideWins(state, nationId, provinceId, margin) {
  const mine = stationedForce(state, provinceId, nationId);
  if (!LAND_UNIT_TYPES.some(k => mine.units[k] > 0)) return false;
  let defense = provinceForce(state.provinces[provinceId]);
  for (const e of (state.stationed || []).filter(x => x.provinceId === provinceId && x.nationId !== nationId)) defense = mergeForce(defense, legacyForce(e));
  defense.units.warship = 0; defense.wounds.warship = 0;
  return resolveCombat({ attacker: mine, defender: scaleForce(defense, margin), fortLevel: state.provinces[provinceId].buildings.fort || 0, mode: 'land', fortBreach: fortBreach(state, provinceId) }).captured;
}
/**
 * V17.19 (Jack, 01/12/2026 : « le Traître doit utiliser sa meilleure arme : alliance maintenue quelques mois, troupes envoyées
 * chez l'allié, puis guerre de l'intérieur ») — l'aide piégée. Allié de sa marque depuis `plantAfterPeriods` périodes, le Traître
 * « offre son aide » : une armée part stationner chez elle (sa capitale si elle est à portée, sinon la province la moins
 * gardée qu'il atteint), par le droit de passage, comme une vraie aide (verrou de 90 jours compris). Quand ses troupes y sont
 * depuis `plantWaitDays` jours (tiré à la graine) et que la simulation dit qu'elles prendraient la province, il rompt et
 * déclare la guerre dans le même ordre : ses troupes attaquent sur place (V17.16.1). Sinon il complète son armée.
 * Mêmes ordres que le joueur ; rien n'est révélé avant le coup (caractère secret).
 */
function traitorPlant(state, map, id, owned) {
  if (!isRealtime(state)) return null;
  const C = PERS().traitre, mem = aiMemory(state, id), mark = mem.mark;
  if (!C.plant || !mark || state.nations[mark]?.eliminated || !pairTreaty(state, id, mark, 'alliance') || state.turn < (mem.restUntil ?? -1) || humanSpared(state, mark)) return null; // V17.19 : répit du Facile
  const pact = (state.diplomacy.treaties || []).find(t => t.active !== false && t.type === 'alliance' && t.parties.includes(id) && t.parties.includes(mark));
  if (!pact || state.turn - (pact.started ?? state.turn) < C.plantAfterPeriods || homeDanger(state, id)) return null;
  const inside = (state.stationed || []).filter(e => e.nationId === id && state.provinces[e.provinceId]?.ownerId === mark).map(e => e.provinceId);
  // Il ne frappe (et n'envoie de troupes) que s'il peut tenir la guerre ensuite : sa marque pèse moins que plantStrength fois sa
  // force, ou elle est déjà occupée par une autre guerre. Sinon, pas d'aide piégée : il garde ses troupes chez lui.
  const able = perceivedStrength(state, map, id, mark) < C.plantStrength * strengthOf(state, id) || aliveNations(state).some(n => n !== id && n !== mark && pairWar(state, mark, n));
  // Pas d'aide piégée quand lui ou sa marque se battent déjà ailleurs : ses troupes doivent d'abord défendre ses terres, et une
  // aide chez un allié en guerre resterait bloquée à combattre pour lui (verrou V17.16.1, guerre automatique de qui se défend).
  const fighting = n => aliveNations(state).some(x => x !== n && pairWar(state, n, x));
  if (!inside.length && (!able || fighting(id) || fighting(mark))) return null;
  if (inside.length) {
    mem.plantedDay ??= state.day;
    const wait = between(state, C.plantWaitDays, 'traitor-plant-wait', id, mem.plantedDay);
    const ripe = inside.filter(pid => insideWins(state, id, pid, temper(state, id, 'plant-margin', C.plantMargin)));
    if (state.day - mem.plantedDay >= wait && ripe.length && able && !pendingDiplo(state, id, mark)) {
      // Le coup : rupture + déclaration de guerre (trahison publique) ; les troupes stationnées attaquent sur place.
      state.orders = state.orders.filter(o => !(o.kind === 'diplomacy' && openOrder(o) && o.nationId === id && o.target === mark));
      const r = queueDiplomaticOrder(state, { nationId: id, target: mark, action: 'break' });
      if (r.ok) { Object.assign(state.orders.find(o => o.id === r.orderId), { war: true, stationedStrike: true }); mem.strikeTurn = state.turn; mem.plantedDay = null; state.ai.rtStats ||= {}; state.ai.rtStats.traitorPlants = (state.ai.rtStats.traitorPlants || 0) + 1; return 'strike'; }
      return null;
    }
    const abroad = (state.stationed || []).filter(e => e.nationId === id && state.provinces[e.provinceId]?.ownerId === mark).reduce((n, e) => n + combatValue(legacyForce(e)), 0);
    // Délai écoulé sans que l'intérieur l'emporte : il reprend son coup habituel (rupture avec invasion ; ses troupes sur place
    // attaqueront aussi, V17.16.1). Sinon il attend, ou complète son armée.
    if (state.day - mem.plantedDay >= wait && !ripe.length) return null;
    if (ripe.length || stationedCountAt(state, id, mark) >= C.plantMaxUnits || abroad >= C.plantExposure * strengthOf(state, id)) return 'wait';
  } else mem.plantedDay = null;
  if ((state.orders || []).some(o => o.kind === 'move' && o.status === 'pending' && o.nationId === id && state.provinces[o.toId]?.ownerId === mark)
    || [...(state.marches || []), ...(state.transports || [])].some(x => x.nationId === id && !x.returning && state.provinces[x.toId]?.ownerId === mark)) return 'wait';
  // Où « aider » : là où ses troupes sont déjà, sinon la province de la marque la moins gardée à portée (la capitale d'abord si
  // elle n'est pas plus gardée que ce qu'il peut y envoyer).
  const capital = state.nations[mark]?.capitalId;
  const options = owned.flatMap(p => legalDestinations(map, state, p.id).filter(d => state.provinces[d.id]?.ownerId === mark && !isMysteryIsland(d.id)).map(d => ({ from: p, to: d.id })));
  if (!options.length) return null;
  const value = pid => combatValue(garrisonForce(state, pid));
  const sent = x => C.plantShare * combatValue({ units: availableForces(state, x.from.id) });
  const capFirst = x => x.to === capital && value(x.to) <= sent(x) ? 1 : 0;
  options.sort((a, b) => Number(inside.includes(b.to)) - Number(inside.includes(a.to)) || capFirst(b) - capFirst(a) || value(a.to) - value(b.to)
    || combatValue({ units: availableForces(state, b.from.id) }) - combatValue({ units: availableForces(state, a.from.id) }) || a.to.localeCompare(b.to) || a.from.id.localeCompare(b.from.id));
  for (const x of options) {
    const available = availableForces(state, x.from.id);
    const units = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor((available[k] || 0) * C.plantShare)]));
    if (combatValue({ units }) < combatValue({ units: { infantry: INTERIOR_STACK_INFANTRY } })) continue;
    const kept = normalizeForce({ units: Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, (state.provinces[x.from.id].units[k] || 0) - units[k]])) });
    const threat = landThreatForce(map, state, id, x.from.id);
    if (threat && !holds(kept, threat, state.provinces[x.from.id].buildings.fort || 0)) continue;
    const r = queueMoveOrder(state, map, { nationId: id, fromId: x.from.id, toId: x.to, units, warships: x.from.id === x.to ? 0 : Math.min(availableForces(state, x.from.id).warships || 0, 2) });
    if (r.ok) { state.ai.rtStats ||= {}; state.ai.rtStats.traitorAids = (state.ai.rtStats.traitorAids || 0) + 1; return 'plant'; }
  }
  return null;
}
/**
 * V17.19 : rupture d'alliance sans guerre — pendant le compte à rebours, le Conquérant et le Traître dont les troupes sont encore
 * chez l'ex-allié déclarent la guerre si elles prendraient la province (elles attaquent alors sur place).
 */
function graceStrike(state, map, id, arch) {
  if (!isRealtime(state) || !(arch === 'conquerant' || arch === 'traitre')) return;
  for (const g of stationGraces(state, id).filter(x => x.mine)) {
    if (pairWar(state, id, g.host) || pendingDiplo(state, id, g.host) || recentTruce(state, id, g.host) || humanSpared(state, g.host)) continue; // V17.19 : répit du Facile
    if (g.provinceIds.some(pid => insideWins(state, id, pid, archMargin(state, id, arch)))) queueDiplomaticOrder(state, { nationId: id, target: g.host, action: 'war' });
  }
}
/**
 * V17.20 (cahier V17.20 §2, « voulu ») — le dernier coup du Traître : il ne reste en jeu que le joueur et ses alliés, et le
 * compte des 15 jours de la victoire en alliance a commencé (end.js, state.endOffer.allianceSince). Le Traître allié du joueur
 * ne partage pas la victoire : s'il pèse au moins autant que le joueur (perçu, × lastStrikeRatio), il rompt et déclare la
 * guerre dans le même ordre (trahison) ; ses troupes stationnées chez le joueur attaquent sur place. Sinon il garde son masque.
 * Répit du Facile respecté. Renvoie true s'il frappe.
 */
/**
 * V19.2 (Jack, 21/12/2026) — l'IA peut-elle attaquer `target` tout de suite ? Une attaque gagnante en simulation depuis une de ses
 * provinces (terre ou débarquement) — 'army' — ou ses troupes stationnées chez lui (elles attaquent sur place) — 'stationed'.
 * Sans cela, elle ne trahit pas.
 */
export function canStrikeNow(state, map, id, target) {
  // Une attaque que la simulation du vrai combat donne gagnante (marge de son caractère), par la terre ou par la mer (escorte).
  const margin = archMargin(state, id, archetypeOf(state, id) || 'batisseur') + (levelOf(state).marginAdd || 0) + RULES.realtime.ai.marginAdd;
  const wins = (p, d) => d.type === 'land' ? aiAttackSlice(state, map, id, p.id, d.id, margin, 'land')
    : aiAttackSlice(state, map, id, p.id, d.id, margin + RULES.ai.landingExtraMargin, 'landing', availableForces(state, p.id).warships || 0, d.via);
  if (map.provinces.some(p => state.provinces[p.id]?.ownerId === id && legalDestinations(map, state, p.id).some(d => state.provinces[d.id]?.ownerId === target && wins(p, d)))) return 'army';
  if ((state.stationed || []).some(e => e.nationId === id && state.provinces[e.provinceId]?.ownerId === target && LAND_UNIT_TYPES.some(k => (e.units?.[k] || 0) > 0))) return 'stationed';
  return false;
}
/** V19.2 : ordre de trahison justifié par les seules troupes stationnées — à la résolution, sans elles, simple rupture (diplomacy.js). */
const markStationedOnly = (state, orderId, how) => { if (how === 'stationed') state.orders.find(x => x.id === orderId).stationedStrike = true; };
function traitorLastStrike(state, map, id) {
  const me = state.playerNationId, o = state.endOffer;
  if (!isRealtime(state) || !me || me === id || state.controllers?.[me] !== 'human' || state.nations[me]?.eliminated) return false;
  if (!(Number.isFinite(o?.allianceSince) || Number.isFinite(o?.allianceOfferDay)) || !pairTreaty(state, id, me, 'alliance') || humanSpared(state, me)) return false;
  if (!(perceivedStrength(state, map, id, me) <= PERS().traitre.lastStrikeRatio * strengthOf(state, id))) return false;
  state.orders = state.orders.filter(x => !(x.kind === 'diplomacy' && openOrder(x) && x.nationId === id && x.target === me));
  const r = queueDiplomaticOrder(state, { nationId: id, target: me, action: 'break' });
  if (!r.ok) return false;
  // V19.2 (Jack, 21/12 : « une trahison, c'est une attaque ») : la guerre seulement s'il a de quoi frapper tout de suite ; sinon,
  // simple rupture (le joueur ne gagne pas en alliance pour autant).
  const how = canStrikeNow(state, map, id, me);
  if (how) { state.orders.find(x => x.id === r.orderId).war = true; markStationedOnly(state, r.orderId, how); }
  const mem = aiMemory(state, id); mem.mark = me; mem.strikeTurn = state.turn; mem.plantedDay = null;
  state.ai.rtStats ||= {}; state.ai.rtStats.traitorLastStrikes = (state.ai.rtStats.traitorLastStrikes || 0) + 1;
  return true;
}
/**
 * V18.2 (super-continent, bêta de Jack du 11/12/2026) — « personne ne couronne le joueur » : pendant les 15 jours de la victoire
 * en alliance (il ne reste que le joueur et ses alliés), un allié IA dont le caractère est dans `crownBreak` (Normal et
 * Difficile : Conquérant et Bâtisseur) rompt l'alliance ; le Conquérant déclare aussi la guerre s'il pèse au moins
 * `crownWarRatio` fois le joueur (perçu). Le Héros reste fidèle ; le Traître a son dernier coup. Renvoie true s'il rompt.
 */
function noCrowning(state, map, id, arch) {
  const c = continentTuning(state), me = state.playerNationId, o = state.endOffer;
  if (!c?.crownBreak?.includes(arch) || !me || me === id || state.controllers?.[me] !== 'human' || state.nations[me]?.eliminated) return false;
  if (!(Number.isFinite(o?.allianceSince) || Number.isFinite(o?.allianceOfferDay)) || !pairTreaty(state, id, me, 'alliance')) return false;
  if ((state.orders || []).some(x => x.kind === 'diplomacy' && openOrder(x) && x.nationId === id && x.target === me && x.action === 'break')) return false;
  state.orders = state.orders.filter(x => !(x.kind === 'diplomacy' && openOrder(x) && x.nationId === id && x.target === me));
  const r = queueDiplomaticOrder(state, { nationId: id, target: me, action: 'break' });
  if (!r.ok) return false;
  const how = arch === 'conquerant' && perceivedStrength(state, map, id, me) <= c.crownWarRatio * strengthOf(state, id) ? canStrikeNow(state, map, id, me) : false;
  if (how) { state.orders.find(x => x.id === r.orderId).war = true; markStationedOnly(state, r.orderId, how); }
  state.ai.rtStats ||= {}; state.ai.rtStats.crownBreaks = (state.ai.rtStats.crownBreaks || 0) + 1;
  return true;
}
/** Sans invasion lancée contre son allié (et avant la limite), le Traître garde son masque : rupture annulée. */
function traitorStrike(state, nationId) {
  const mem = aiMemory(state, nationId), mark = mem.mark;
  const brk = (state.orders || []).find(o => o.kind === 'diplomacy' && o.action === 'break' && o.status === 'pending' && o.nationId === nationId && o.target === mark);
  if (!brk || brk.war || humanSpared(state, mark)) return;
  // V17.19 : des troupes déjà stationnées chez sa marque qui la prendraient de l'intérieur : la rupture devient une trahison.
  if (isRealtime(state) && (state.stationed || []).some(e => e.nationId === nationId && state.provinces[e.provinceId]?.ownerId === mark && insideWins(state, nationId, e.provinceId, PERS().traitre.plantMargin))) { brk.war = true; brk.stationedStrike = true; return; }
  const invading = state.orders.some(o => o.kind === 'move' && o.status === 'pending' && !o.passage && o.nationId === nationId && state.provinces[o.toId]?.ownerId === mark);
  if (!invading) state.orders.splice(state.orders.indexOf(brk), 1);
}
/** Plus petite part (35 %, 50 %, 70 %) des forces disponibles qui prend la cible en simulation, ou null. */
export function aiAttackSlice(state, map, nationId, fromId, toId, margin, mode, warships = 0, via = null) {
  const available = availableForces(state, fromId), target = state.provinces[toId];
  // Débarquement : flotte ennemie qui peut intercepter au port d'arrivée (navires à quai, en guerre ou cible du débarquement).
  const harbor = via ? state.provinces[via] : null;
  // V13 : l'IA ne voit que ce que sa vision lui montre (vision.js) ; sinon elle suppose une garnison prudente.
  const seen = visibleProvinces(state, map, nationId);
  const harborShips = harbor ? perceivedForce(state, map, nationId, via, seen).units.warship : 0;
  const interceptors = harbor && harbor.ownerId !== nationId && harbor.buildings?.port && harborShips > 0 && (pairWar(state, nationId, harbor.ownerId) || harbor.ownerId === target.ownerId)
    ? scaleForce(legacyForce({ warships: harborShips }), Math.max(1, margin)) : null;
  // V14.1 : province invisible mais garnison vue lors d'un assaut repoussé récent : on retient la plus forte des deux.
  // V19.1 (relecture de la V19.0.1) : une garnison barbare est connue de tous — sa valeur réelle, jamais un vieux souvenir
  // d'assaut (les provinces barbares ne sont plus dans `seen` : le souvenir sans expiration la surestimait).
  const barbarian = isBarbarianProvince(state, toId);
  const perceived = barbarian ? garrisonForce(state, toId) : perceivedForce(state, map, nationId, toId, seen), recalled = barbarian || seen.has(toId) ? null : rememberedGarrison(state, nationId, toId);
  // V17.5 : renforts du défenseur visibles en route vers la cible (temps réel) : ils défendront aussi.
  const support = state.marches?.length ? incomingSupport(state, map, nationId, toId, seen) : null;
  const known = recalled && combatValue(recalled) > combatValue(perceived) ? recalled : perceived;
  // V17.19 (Facile) : une garnison du joueur est estimée humanDefense fois plus forte (1 ailleurs : rien ne change).
  const human = isRealtime(state) && state.controllers?.[target.ownerId] === 'human' ? levelOf(state).humanDefense : 1;
  const defense = scaleForce(support ? mergeForce(known, support) : known, Math.max(1, margin) * human);
  const home = provinceForce(state.provinces[fromId]);
  // V16.2 : depuis l'île mystérieuse, l'IA garde toujours au moins RULES.mysteryIsland.aiKeepShare de ses troupes sur l'île.
  for (const share of RULES.ai.attackShares.filter(x => !isMysteryIsland(fromId) || x <= 1 - RULES.mysteryIsland.aiKeepShare)) {
    const units = Object.fromEntries(LAND_UNIT_TYPES.map(k => [k, Math.floor(available[k] * share)]));
    if (!LAND_UNIT_TYPES.some(k => units[k])) continue;
    let { taken, rest } = splitForce(home, { ...units, warship: warships });
    if (interceptors) {
      const sea = resolveBattle({ defender: taken, attackers: [{ id: 'x', force: interceptors }], naval: true });
      taken = sea.defender;
      if (!hasCombatUnits(taken, true)) continue;
    }
    // Navires à quai dans la province visée : ils défendent aussi (comptés dans la garnison, sauf s'ils ont déjà intercepté).
    const r = resolveCombat({ attacker: taken, defender: interceptors && via === toId ? (() => { const d = normalizeForce(defense); d.units.warship = 0; d.wounds.warship = 0; return d; })() : defense, fortLevel: target.buildings.fort || 0, mode, fortBreach: fortBreach(state, toId) });
    if (!r.captured) continue;
    // Garder chez soi de quoi tenir face à la menace terrestre voisine.
    // V17.9b (temps réel) : la province visée ne compte plus dans la menace quand la simulation dit qu'elle tombe (sa
    // garnison est alors battue) : l'IA refusait 2 attaques terrestres gagnables sur 3 en se croyant menacée par sa cible.
    const threat = landThreatForce(map, state, nationId, fromId, mode === 'land' && isRealtime(state) && RULES.realtime.ai.threatExceptTarget ? toId : null);
    if (threat && !holds(rest, threat, state.provinces[fromId].buildings.fort || 0)) continue;
    return units;
  }
  return null;
}
/** V14.1 : mémoire des garnisons vues lors d'une attaque repoussée (state.ai.seenGarrisons[nation][province]). */
export const GARRISON_MEMORY_TURNS = 80; // une partie entière (tant que la province n’a pas changé de main)
export function rememberGarrison(state, nationId, provinceId, force) {
  state.ai ||= {}; state.ai.seenGarrisons ||= {};
  const mem = (state.ai.seenGarrisons[nationId] ||= {});
  mem[provinceId] = { turn: state.turn, owner: state.provinces[provinceId]?.ownerId, units: Object.fromEntries(COMBAT_TYPES.map(k => [k, force.units[k] || 0])) };
}
/** Garnison dont `nationId` se souvient (même propriétaire, moins de GARRISON_MEMORY_TURNS tours), sinon null. */
export function rememberedGarrison(state, nationId, provinceId) {
  const m = state.ai?.seenGarrisons?.[nationId]?.[provinceId];
  if (!m || state.turn - m.turn > GARRISON_MEMORY_TURNS || m.owner !== state.provinces[provinceId]?.ownerId) return null;
  return normalizeForce({ units: m.units });
}
export const holds = (garrison, threat, fortLevel) => !resolveCombat({ attacker: scaleForce(threat, .9), defender: garrison, fortLevel }).captured;
export function planAIOrders(state, map, { only = null } = {}) {
  state.ai ||= { memories:{}, replay:[], traits:{} };
  ensureLeaders(state);
  // V17.1 : en temps réel, UNE nation décide un jour donné (realtime/day.js) ; même logique de décision, rythmée en jours.
  if (only) {
    if (state.controllers[only] === 'ai' && !state.nations[only]?.eliminated) { aiPlan(state,map,only); aiBalloonOrders(state,map,only); }
    aiIslandHelpers(state, map);
    return state.orders.filter(o => o.nationId === only);
  }
  if (state.ai.plannedTurn === state.turn) return state.orders.filter(o => o.nationId !== state.playerNationId);
  for (const id of Object.keys(state.nations).sort()) if (state.controllers[id] === 'ai' && !state.nations[id].eliminated) { aiPlan(state,map,id); aiBalloonOrders(state,map,id); } // V16.1 : ballons
  aiIslandHelpers(state, map); // V16.2 : un allié engagé pour l'île embarque le même tour que le demandeur
  state.ai.plannedTurn=state.turn;
  return state.orders.filter(o => o.nationId !== state.playerNationId);
}


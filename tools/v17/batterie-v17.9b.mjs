// V17.9b — Batterie finale : centaines de parties complètes sur le vrai moteur temps réel, avec contrôle des invariants.
//
//   node tools/v17/batterie-v17.9b.mjs [parties=500] [préfixe=v179b] [--carte=continent] [--fichier=chemin.json] [--courte] [--joueur] [--processus=2] [--cle=nom] [--trahisons]
//
// V17.16.1 : invariants de l'aide bloquée (verrou ≤ helpMission.days jours, pas de verrou éternel, aucune aide repartie avant la
// fin hors retour anticipé annoncé) ; --trahisons : une guerre forcée tous les 97 jours entre une nation et l'allié qui l'héberge.
//
// V17.17 : --difficulte=facile|normal|difficile ; assauts par caractère, interventions du Héros, alliances du Bâtisseur
// contre une nation dangereuse, alliances et ruptures du Traître.
// V17.19 : --joueur-niveau=normal — le joueur simulé (--joueur) décide comme une IA Normale, quel que soit le niveau des IA
// (avant, en Facile, il jouait lui aussi « facile » : la mesure du niveau Facile était biaisée). Mesure aussi le temps réel
// d'une partie (1 jour = 1 seconde à la vitesse normale).
// V17.20 (cahier V17.20 §5) : la ligne de commande joue par défaut une VRAIE partie — le joueur + 4 IA (`--joueur` implicite ;
// `--ia-seules` pour l'ancienne mesure à 5 IA) — avec un joueur simulé OFFENSIF (`--joueur-style=offensif`, défaut en ligne
// de commande) : il décide tous les 5 jours (`--joueur-rythme=`, un humain réagit plus vite qu'une IA) ; il se défend et
// s'allie comme un Héros tant qu'il n'est pas le plus fort, puis conquiert comme un Conquérant dès qu'il pèse 1,2 fois la plus
// forte des autres nations (essais sur 40 parties : un Conquérant d'emblée est éliminé 80 à 90 fois sur 100, voir le cahier
// V17.20). `--joueur-style=caractere` = l'ancien joueur simulé (caractère caché tiré pour lui) ; `--joueur-style=heros|
// conquerant|traitre|batisseur` = caractère imposé. Il accepte la
// victoire en alliance quand elle lui est proposée (« Terminer »). Bilan : part des parties finies par une victoire totale
// du joueur, une victoire en alliance, une défaite, le chrono, ou une conquête du monde par une IA.
// playBattery (tests) garde ses défauts d'avant : IA seules sauf `player: true`, joueur « caractère ».
// --courte : parties de 7 ans. --joueur : la nation du joueur reste « humaine » (fins réservées au joueur : paix générale,
// défaite) mais elle est jouée par une IA de niveau Normal (son plan est fait les jours où elle déciderait) ; elle accepte
// la paix générale si elle est première du classement, sinon elle refuse.
// Résumé dans tools/v17/resultats-v17.9b.json (clé « --cle » ou « <parties> parties[ courtes][ joueur] »).
//
// Mesures : tout ce que donne partie-jours.mjs (summarize), plus : type de fin, durée des parties finies par conquête,
// îles prises (jour, preneur, ancien maître), éliminations (jour, par qui), victoires par nation et par caractère,
// conquêtes / pertes par nation, débarquements reçus par nation, trahisons et cibles, alliances, exceptions.
// Invariants (chaque jour) : aucune valeur négative ni fractionnaire (troupes, navires, trésor), report d'or dans [0, 60[,
// vivres dans [0, grenier], aucune bataille plus longue que RULES.realtime.battle.maxDays (+ marge), aucune marche ou
// traversée en retard sur son jour d'arrivée, troupes conservées (tout écart expliqué par une livraison, une perte
// déclarée par un combat, une désertion), sauvegarde / reprise identique (2 jours tirés à la graine par partie : la
// partie relue et l'originale jouent 30 jours, les sauvegardes doivent être identiques), Math.random jamais appelé.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { mapById, newGameMap, ISLANDS_MAP_ID, CONTINENT_MAP_ID, SUPERCARTE_MAP_ID } from '../../src/map/maps.js';
// V18 : --carte=continent fait jouer les parties sur le super-continent (sinon : la carte des îles, comme avant).
// V19 : --carte=sauvage = le super-continent des nouvelles parties, avec les Terres sauvages des Barbares ; --carte=continent
// reste la carte de la V18.1 (parties commencées avant la V19, sans Barbares : la référence « avant »).
const CARTE = process.argv.find(a => a.startsWith('--carte='))?.split('=')[1] || null;
// V22 : --carte=supercarte = la super-carte (Mer intérieure, Gardiens).
const map = CARTE === 'supercarte' ? mapById(SUPERCARTE_MAP_ID) : CARTE === 'sauvage' ? newGameMap(CONTINENT_MAP_ID) : mapById(CARTE === 'continent' ? CONTINENT_MAP_ID : ISLANDS_MAP_ID);
import { RULES } from '../../src/domain/constants.js';
import * as ENGINE from '../../src/domain/game-engine.js';
import { advanceDay, aiNationOfDay, answerPeaceOffer, answerSeaContact, createRealtimeGame, gameDaysOf, peaceOfferPending, pendingSeaContacts, queueDiplomaticOrder, realtimeRanking } from '../../src/domain/game-engine.js';
import { archetypeOf, strengthOf } from '../../src/domain/leaders.js';
import { aiReact } from '../../src/domain/realtime/ai-schedule.js';
import { nextAiDays } from '../../src/domain/realtime/clock.js';
import { granaryOf } from '../../src/domain/realtime/food.js';
import { aidCountAt } from '../../src/domain/realtime/help-missions.js';
import { decodeRealtimeSave, encodeSave } from '../../src/persistence/save-codec.js';
import { armyGoldByNation } from './partie-jours.mjs';
import { fonceur } from '../v18/fonceur.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const NATIONS = map.nations.map(n => n.id);
const TYPES = ['infantry', 'cavalry', 'armor', 'artillery'];
const mean = a => a.length ? a.reduce((n, x) => n + x, 0) / a.length : 0;
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const hash = str => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Toutes les piles de troupes (où qu'elles soient), pour les invariants. */
function* piles(s) {
  for (const [id, p] of Object.entries(s.provinces)) yield { where: id, nationId: p.ownerId, units: p.units, warships: p.warships };
  for (const e of s.stationed || []) yield { where: 'stationed', nationId: e.nationId, units: e.units, warships: e.warships };
  for (const t of s.transports || []) yield { where: 'convoy', nationId: t.nationId, units: t.units, warships: t.warships };
  for (const m of s.marches || []) yield { where: 'march', nationId: m.nationId, units: m.units, warships: m.warships };
  for (const b of s.battles || []) for (const e of b.attackers || []) yield { where: 'battle', nationId: e.nationId, units: e.units, warships: e.warships };
}
const totalTroops = s => { let n = 0; for (const p of piles(s)) { for (const k of TYPES) n += p.units?.[k] || 0; n += p.warships || 0; } return n; };
const sumLosses = l => Object.values(l || {}).reduce((n, x) => n + Object.values(x || {}).reduce((a, b) => a + (Number(b) || 0), 0), 0);

/** Contrôle des invariants du jour ; renvoie la liste des violations (texte court). */
function checkDay(s, ctx) {
  const bad = [];
  const isNat = x => Number.isInteger(x) && x >= 0;
  for (const p of piles(s)) {
    for (const k of TYPES) if (p.units && p.units[k] !== undefined && !isNat(p.units[k])) bad.push(`troupes ${p.where} ${k}=${p.units[k]}`);
    if (p.warships !== undefined && !isNat(p.warships || 0)) bad.push(`navires ${p.where}=${p.warships}`);
  }
  for (const [id, n] of Object.entries(s.nations)) {
    if (!isNat(n.treasury)) bad.push(`trésor ${id}=${n.treasury}`);
    if (!(n.goldCarry >= 0 && n.goldCarry < RULES.realtime.incomeDays)) bad.push(`report ${id}=${n.goldCarry}`);
    if (!n.eliminated && n.food) {
      const g = granaryOf(s, id);
      if (!(n.food.reserve >= 0) || !Number.isInteger(n.food.reserve)) bad.push(`vivres ${id}=${n.food.reserve}`);
      else if (n.food.reserve > Math.max(g, ctx.lastGranary[id] ?? g)) bad.push(`vivres ${id} ${n.food.reserve} > grenier ${g}`);
      ctx.lastGranary[id] = g;
    }
  }
  const maxB = RULES.realtime.battle.maxDays + RULES.realtime.battle.assaultEveryDays + 1;
  for (const b of s.battles || []) {
    const start = ctx.battleStart.get(b.id) ?? (ctx.battleStart.set(b.id, s.day), s.day);
    if (s.day - start > maxB) bad.push(`bataille ${b.id} en ${b.provinceId} depuis ${s.day - start} j`);
  }
  for (const id of [...ctx.battleStart.keys()]) if (!(s.battles || []).some(b => b.id === id)) ctx.battleStart.delete(id);
  for (const m of s.marches || []) if (Number.isFinite(m.arriveDay) && m.arriveDay < s.day) bad.push(`marche ${m.id} en retard (arrivée ${m.arriveDay}, jour ${s.day})`);
  for (const t of s.transports || []) if (Number.isFinite(t.arriveDay) && t.arriveDay < s.day) bad.push(`convoi ${t.id} en retard (arrivée ${t.arriveDay}, jour ${s.day})`);
  // V17.16.1 : aide bloquée — jamais plus de helpMission.days jours devant soi, jamais de mission d'IA échue qui traîne
  // (verrou éternel), une seule mission par paire, jamais de troupes stationnées chez un non-allié.
  const H = RULES.realtime.helpMission, seen = new Set();
  for (const m of s.helpMissions || []) {
    const key = `${m.nationId}>${m.host}`;
    if (seen.has(key)) bad.push(`mission en double ${key}`); seen.add(key);
    if (m.until - s.day > H.days) bad.push(`verrou ${key} trop long (${m.until - s.day} j)`);
    if (s.controllers[m.nationId] === 'ai' && !m.leaving && s.day > m.until + 1) bad.push(`verrou éternel ${key} (échu le ${m.until})`);
    if (m.leaving && !m.noRoute && s.day - m.leftDay > 120) bad.push(`retour sans fin ${key} (parti le ${m.leftDay})`);
  }
  for (const e of s.stationed || []) {
    const owner = s.provinces[e.provinceId]?.ownerId;
    // V18.2 : rupture SANS guerre (V17.19) : les troupes restent le délai de grâce (breakGrace) avant de rentrer — permis.
    const grace = (s.stationGrace || []).some(g => g.nationId === e.nationId && g.host === owner && s.day <= g.until + 1);
    if (owner !== e.nationId && !grace && !(s.diplomacy.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties.includes(owner) && t.parties.includes(e.nationId))) bad.push(`troupes ${e.nationId} stationnées chez ${owner} sans alliance`);
  }
  return bad;
}
/** V17.16.1 : départs du jour qui font sortir une aide encore bloquée des terres de l'allié (hors retour anticipé annoncé). */
// V18.0.1 : propriétaires d'AVANT la journée (`owners`) : un départ vers une province de l'allié prise plus tard dans la même
// journée (conquête après les départs) n'est pas une aide repartie (faux positif mesuré sur le super-continent).
function earlyAidDepartures(s, locks, events, day, owners = {}) {
  const bad = [];
  const ownerAtDeparture = id => owners[id] ?? s.provinces[id]?.ownerId;
  for (const e of events) {
    if (e.type !== 'march-departed' && e.type !== 'convoy-departed') continue;
    const m = locks.find(x => x.nationId === e.nationId && x.until > day && x.host === ownerAtDeparture(e.fromId));
    if (!m || ownerAtDeparture(e.toId) === m.host) continue;
    // Troupes de passage ou en surplus : libres. Violation seulement si ce départ laisse moins que les troupes bloquées.
    if (aidCountAt(s, e.nationId, m.host) >= Math.min(m.locked ?? 0, m.lockedBefore ?? Infinity)) continue;
    if (events.some(x => x.type === 'aid-leave' && x.reason === 'danger' && x.nationId === e.nationId)) continue;
    if (!(s.diplomacy.treaties || []).some(t => t.active !== false && t.type === 'alliance' && t.parties.includes(m.host) && t.parties.includes(e.nationId))) continue; // alliance rompue : règle existante
    bad.push(`aide ${e.nationId} repartie de chez ${m.host} avant la fin (verrou jusqu'au ${m.until})`);
  }
  return bad;
}

/** V17.17 : nations qui ont agressé au moins 2 nations différentes (agressions des 12 dernières périodes, guerres en cours qu'elles ont ouvertes). Mesure de l'outil, indépendante du moteur. */
function warmongers(s) {
  const victims = {}, alive = new Set(NATIONS.filter(id => !s.nations[id].eliminated));
  for (const a of s.ai?.aggressions || []) if (a.turn >= s.turn - 12 && alive.has(a.attacker) && alive.has(a.victim)) (victims[a.attacker] ||= new Set()).add(a.victim);
  for (const w of s.diplomacy.wars || []) if (w.active !== false && !w.auto && !w.hostility && alive.has(w.participants[0]) && alive.has(w.participants[1])) (victims[w.participants[0]] ||= new Set()).add(w.participants[1]);
  return Object.fromEntries(Object.entries(victims).filter(([, v]) => v.size >= 2));
}
/** V17.17 : nation « extrêmement dangereuse » pour la mesure : au moins 9 provinces (plus du double de son départ) ou 2 nations éliminées par elle. */
function dangerousNations(s, elimBy) {
  const count = id => Object.values(s.provinces).filter(p => p.ownerId === id).length;
  return NATIONS.filter(id => !s.nations[id].eliminated && (count(id) >= 9 || (elimBy[id] || 0) >= 2));
}
// V17.20 : victoire en alliance (absente des versions d'avant : la batterie mesure aussi l'« avant »).
const allianceOfferPending = s => typeof ENGINE.allianceVictoryPending === 'function' && ENGINE.allianceVictoryPending(s);
export function playBattery(seed, { short = false, nation = NATIONS[0], player = false, passive = false, saveChecks = 2, invariants = true, difficulty, betray = false, playerLevel = null, playerStyle = null, playerEvery = null, onDay = null } = {}) {
  if (passive) player = true;
  const sim = { passive, playerLevel, style: player && !passive ? playerStyle : null, every: player && !passive ? playerEvery : null };
  const s = createRealtimeGame({ map, playerNationId: nation, seed, gameLength: short ? 40 : undefined, difficulty });
  for (const id of NATIONS) s.controllers[id] = player && id === nation ? 'human' : 'ai';
  const days = gameDaysOf(s), quarter = Math.ceil(days / 4);
  const saveDays = Array.from({ length: saveChecks }, (_, i) => 30 + hash(`${seed}-save-${i}`) % (days - 90));
  const ctx = { battleStart: new Map(), lastGranary: {} };
  const g = { seed, player: player ? nation : null, passive, conquestsByQuarter: [0, 0, 0, 0], island: [], eliminations: [], betrayals: [], alliances: 0, landingsBy: {}, landingsOn: {},
    conquestsBy: Object.fromEntries(NATIONS.map(id => [id, 0])), lostBy: Object.fromEntries(NATIONS.map(id => [id, 0])), conqMatrix: {},
    violations: [], violationCount: 0, troopDrift: 0, troopDriftDays: 0, saveChecks: 0, saveMismatch: [], error: null, peaceOffers: 0, peaceRefused: 0, allianceOffers: 0,
    attacksBy: Object.fromEntries(NATIONS.map(id => [id, 0])), heroWars: 0, heroAlliances: 0, heroWarsOnPlayer: 0, builderDangerAlliances: 0, traitorBreaks: 0, traitorAlliances: 0, elimBy: {},
    aid: { locks: 0, extends: 0, done: 0, danger: 0, unlocks: 0, betrayalAttacks: 0, betrayalsForced: 0, longestStay: 0 }, aidStart: {},
    battles: 0, assaults: 0, fieldBattles: 0, interceptions: 0, landings: 0, balloonsBuilt: 0, balloonsShot: 0, famine: Object.fromEntries(NATIONS.map(id => [id, { days: 0, longest: 0, run: 0, deserted: 0 }])) };
  const note = v => { g.violationCount++; if (g.violations.length < 20) g.violations.push(`j${s.day} ${v}`); };
  let ledger = totalTroops(s);
  try {
    while (!s.gameOver) {
      const day = s.day, before = Object.fromEntries(Object.entries(s.provinces).map(([id, p]) => [id, p.ownerId])), ev = s.events.length;
      const warsBefore = new Set((s.diplomacy.wars || []).filter(w => w.active !== false).map(w => [...w.participants].sort().join('|')));
      const mongers = warmongers(s), danger = dangerousNations(s, g.elimBy);
      if (player && peaceOfferPending(s)) {
        g.peaceOffers++;
        const first = realtimeRanking(s)[0]?.nationId;
        if (first === nation && !passive) answerPeaceOffer(s, true); else { answerPeaceOffer(s, false); g.peaceRefused++; }
        if (s.gameOver) break;
      }
      if (player && allianceOfferPending(s)) { g.allianceOffers++; ENGINE.answerAllianceVictory(s, true); if (s.gameOver) break; }
      if (saveDays.includes(day)) {
        const copy = decodeRealtimeSave(encodeSave(s)).state, twin = structuredClone(s);
        if (!copy) g.saveMismatch.push(`j${day} relecture impossible`);
        else {
          for (let i = 0; i < 30 && !copy.gameOver; i++) advanceDayAs(copy, copy.day, sim);
          for (let i = 0; i < 30 && !twin.gameOver; i++) advanceDayAs(twin, twin.day, sim);
          g.saveChecks++;
          if (encodeSave(copy) !== encodeSave(twin)) g.saveMismatch.push(`j${day}`);
        }
      }
      // V17.16.1 (--trahisons) : tous les 97 jours, une guerre éclate entre une nation et l'allié chez qui elle a des troupes
      // (une fois l'invité, une fois l'hôte) : ses troupes stationnées doivent attaquer sur place, sans perte ni doublon.
      if (betray && day % 97 === 0) {
        const e = (s.stationed || []).find(x => !s.nations[x.nationId].eliminated && s.provinces[x.provinceId]?.ownerId !== x.nationId && TYPES.some(k => x.units?.[k] > 0));
        if (e) { const host = s.provinces[e.provinceId].ownerId, [a, b] = g.aid.betrayalsForced % 2 ? [host, e.nationId] : [e.nationId, host];
          s.orders = s.orders.filter(o => !(o.kind === 'diplomacy' && o.nationId === a && o.target === b));
          if (queueDiplomaticOrder(s, { nationId: a, target: b, action: 'break', war: true }).ok) g.aid.betrayalsForced++; }
      }
      const locks = (s.helpMissions || []).map(m => ({ ...m, lockedBefore: aidCountAt(s, m.nationId, m.host) }));
      advanceDayAs(s, day, sim);
      if (onDay) onDay(s, g, day); // équilibrage V18 : mesures supplémentaires (coalitions…), sans effet sur la partie
      if (invariants) for (const v of earlyAidDepartures(s, locks, s.events.slice(ev), day, before)) note(v);
      // V17.16.1 (relecture) : une armée en escale n'est jamais de l'aide — aucune étape ne doit être refusée par le verrou.
      if (invariants) for (const e of s.events.slice(ev)) if (e.type === 'route-stopped' && /Aide bloquée/.test(String(e.reason))) note(`armée de passage ${e.nationId} retenue à ${e.provinceId} par le verrou d'aide`);
      // Comptes de la partie
      for (const [id, p] of Object.entries(s.provinces)) if (p.ownerId !== before[id]) {
        g.conquestsByQuarter[Math.min(3, Math.floor((day - 1) / quarter))]++;
        if (g.conquestsBy[p.ownerId] !== undefined) g.conquestsBy[p.ownerId]++;
        if (g.lostBy[before[id]] !== undefined) { g.lostBy[before[id]]++; (g.lastTaker ||= {})[before[id]] = p.ownerId; }
        const k = `${p.ownerId}>${before[id] || 'neutre'}`; g.conqMatrix[k] = (g.conqMatrix[k] || 0) + 1;
        if (id === 'p21') g.island.push({ day, by: p.ownerId, from: before[id] || null, byArch: archetypeOf(s, p.ownerId) });
      }
      // V17.17 : interventions du Héros (nouvelle guerre contre une nation qui en agresse au moins 2, alliance avec une de ses victimes).
      const heroOf = id => s.controllers[id] === 'ai' && archetypeOf(s, id) === 'heros';
      for (const w of s.diplomacy.wars || []) {
        if (w.active === false || warsBefore.has([...w.participants].sort().join('|'))) continue;
        const [a, b] = w.participants;
        for (const [h, x] of [[a, b], [b, a]]) if (heroOf(h) && mongers[x] && !mongers[x].has(h)) { g.heroWars++; if (x === nation && player) g.heroWarsOnPlayer++; }
      }
      let explained = 0;
      for (const e of s.events.slice(ev)) {
        if (e.type === 'march-departed' && e.hostile && g.attacksBy[e.nationId] !== undefined) g.attacksBy[e.nationId]++;
        if (e.type === 'stationed-betrayal' && (!e.betrayer || e.betrayer === e.nationId) && g.attacksBy[e.nationId] !== undefined) g.attacksBy[e.nationId]++; // V17.19 : trahison de l'intérieur
        if (e.type === 'convoy-departed' && !e.returning) { const t = (s.transports || []).find(x => x.id === e.convoyId), owner = before[e.toId]; if (t && !t.passage && owner && owner !== e.nationId && g.attacksBy[e.nationId] !== undefined) g.attacksBy[e.nationId]++; }
        if (e.type === 'diplomatic-action' && e.action === 'alliance' && e.accepted === true) {
          const pair = [e.nationId, e.target];
          for (const [h, v] of [pair, [...pair].reverse()]) if (heroOf(h) && Object.entries(mongers).some(([m, vs]) => m !== v && vs.has(v))) g.heroAlliances++;
          for (const [b, o] of [pair, [...pair].reverse()]) if (s.controllers[b] === 'ai' && archetypeOf(s, b) === 'batisseur' && danger.some(d => d !== b && d !== o)) g.builderDangerAlliances++;
          if (pair.some(id => s.controllers[id] === 'ai' && archetypeOf(s, id) === 'traitre')) g.traitorAlliances++;
        }
        if ((e.type === 'alliance-broken' || (e.type === 'betrayal' && !e.truce)) && s.controllers[e.nationId] === 'ai' && archetypeOf(s, e.nationId) === 'traitre') g.traitorBreaks++; // alliance rompue par le Traître lui-même (simple rupture ou trahison)
        if (e.type === 'elimination') { e.by ??= g.lastTaker?.[e.nationId]; if (e.by) g.elimBy[e.by] = (g.elimBy[e.by] || 0) + 1; }
        if ((e.type === 'battle' || e.type === 'conquest') && e.defender && !g.firstWar) g.firstWar = { day, pair: `${e.attacker}>${e.defender}`, arch: `${archetypeOf(s, e.attacker)}>${archetypeOf(s, e.defender) || 'joueur'}` };
        if (e.type === 'diplomatic-action' && e.action === 'alliance' && e.accepted === true && !g.firstAlliance) g.firstAlliance = [e.nationId, e.target].sort().join('+');
        if (e.type === 'battle' || e.type === 'conquest') { g.battles++; if (e.naval) { g.landings++; g.landingsBy[e.attacker] = (g.landingsBy[e.attacker] || 0) + 1; g.landingsOn[e.defender || 'neutre'] = (g.landingsOn[e.defender || 'neutre'] || 0) + 1; } }
        else if (e.type === 'assault') g.assaults++;
        else if (e.type === 'field-battle') g.fieldBattles++;
        else if (e.type === 'interception') g.interceptions++;
        else if (e.type === 'production-complete' && e.kind === 'balloon') g.balloonsBuilt++;
        else if (e.type === 'balloon-shot') g.balloonsShot++;
        else if (e.type === 'betrayal') g.betrayals.push({ day, by: e.nationId, byArch: archetypeOf(s, e.nationId), target: e.target, targetArch: archetypeOf(s, e.target) });
        else if (e.type === 'diplomatic-action' && e.action === 'alliance' && e.accepted === true) g.alliances++;
        else if (e.type === 'elimination') g.eliminations.push({ day, id: e.nationId, arch: archetypeOf(s, e.nationId), by: e.by || null });
        else if (e.type === 'aid-lock') { g.aid.locks++; const k = `${e.nationId}>${e.target}`; if (g.aidStart[k] === undefined) g.aidStart[k] = day; }
        else if (e.type === 'aid-extend') g.aid.extends++;
        else if (e.type === 'aid-leave') { g.aid[e.reason === 'danger' ? 'danger' : 'done']++; const k = `${e.nationId}>${e.target}`; if (g.aidStart[k] !== undefined) { g.aid.longestStay = Math.max(g.aid.longestStay, day - g.aidStart[k]); delete g.aidStart[k]; } }
        else if (e.type === 'aid-unlock') g.aid.unlocks++;
        else if (e.type === 'stationed-betrayal') g.aid.betrayalAttacks++;
        else if (e.type === 'famine-desertion') g.famine[e.nationId].deserted += Object.values(e.deserted || {}).reduce((a, b) => a + b, 0);
        if (e.lossesByNation) explained -= sumLosses(e.lossesByNation);
        if (e.type === 'production-complete' && e.kind === 'unit') explained += e.amount || 0;
        if (e.type === 'retreat-lost' || e.type === 'stationed-lost') explained -= e.amount || 0;
        if (e.type === 'bombardment' && e.harbor) explained -= (e.harbor.attackerLost || 0) + (e.harbor.defenderLost || 0);
        if (e.type === 'famine-desertion') explained -= Object.values(e.deserted || {}).reduce((a, b) => a + b, 0);
      }
      for (const m of s.helpMissions || []) if (m.noRoute) g.aid.noRouteDays = (g.aid.noRouteDays || 0) + 1;
      for (const id of NATIONS) { const f = g.famine[id]; if (!s.nations[id].eliminated && s.nations[id].food?.famine) { f.days++; f.run++; f.longest = Math.max(f.longest, f.run); } else f.run = 0; }
      if (invariants) {
        for (const v of checkDay(s, ctx)) note(v);
        ledger += explained;
        if (!(s.battles || []).length) {
          const actual = totalTroops(s);
          if (actual !== ledger) { g.troopDriftDays++; g.troopDrift += actual - ledger; if (g.violations.length < 20) g.violations.push(`j${day} troupes ${actual} au lieu de ${ledger}`); ledger = actual; }
        }
      }
    }
  } catch (err) { g.error = `j${s.day} ${err?.stack?.split('\n').slice(0, 3).join(' | ') || err}`; }
  const gold = armyGoldByNation(s), alive = NATIONS.filter(id => !s.nations[id].eliminated);
  const provincesOf = id => Object.values(s.provinces).filter(p => p.ownerId === id).length;
  Object.assign(g, {
    endDay: s.day, reason: s.gameOver?.reason || 'erreur', winnerId: s.gameOver?.winnerId || null, winnerArch: s.gameOver ? archetypeOf(s, s.gameOver.winnerId) : null,
    leaders: Object.fromEntries(NATIONS.map(id => [id, archetypeOf(s, id)])), conquests: g.conquestsByQuarter.reduce((a, b) => a + b, 0),
    eliminated: NATIONS.length - alive.length, biggestArmyGold: Math.round(Math.max(0, ...alive.map(id => gold[id]))),
    provinces: Object.fromEntries(NATIONS.map(id => [id, provincesOf(id)])),
    alive: Object.fromEntries(NATIONS.map(id => [id, g.eliminations.find(e => e.id === id)?.day ?? s.day])),
    playerRank: player ? (s.gameOver?.ranking || []).findIndex(r => r.nationId === nation) + 1 : null,
    rtStats: { ...(s.ai?.rtStats || {}) }, graces: s.events.filter(e => e.type === 'station-grace').length, graceRecalls: s.events.filter(e => e.type === 'stationed-recalled' && e.afterGrace).length
  });
  for (const f of Object.values(g.famine)) delete f.run;
  delete g.aidStart;
  return g;
}
// V17.20 : styles du joueur simulé = caractère imposé les jours où il décide (« caractere » : celui tiré pour lui).
// « offensif » (défaut, proche d'un humain qui gagne) : il se défend et s'allie comme un Héros tant qu'il n'est pas le plus
// fort, puis conquiert comme un Conquérant dès qu'il pèse `OFFENSIVE_LEAD` fois la plus forte des autres nations en jeu.
const OFFENSIVE_LEAD = 1.2;
const STYLE_ARCH = { offensif: s => offensiveArch(s), opportuniste: s => opportunistArch(s), conquerant: 'conquerant', traitre: 'traitre', heros: 'heros', batisseur: 'batisseur' };
function offensiveArch(s) {
  const me = s.playerNationId, others = NATIONS.filter(id => id !== me && !s.nations[id].eliminated);
  return strengthOf(s, me) >= OFFENSIVE_LEAD * Math.max(0, ...others.map(id => strengthOf(s, id))) ? 'conquerant' : 'heros';
}
// Équilibrage V18 : « opportuniste » — se défend et s'allie (Héros), mais attaque (Conquérant) dès que deux autres nations
// sont en guerre entre elles, ou dès qu'il est nettement le plus fort.
function opportunistArch(s) {
  const me = s.playerNationId, alive = new Set(NATIONS.filter(id => id !== me && !s.nations[id].eliminated));
  const othersAtWar = (s.diplomacy.wars || []).some(w => w.active !== false && w.participants.every(id => alive.has(id)));
  return othersAtWar || offensiveArch(s) === 'conquerant' ? 'conquerant' : 'heros';
}
const archOfStyle = (s, style) => typeof STYLE_ARCH[style] === 'function' ? STYLE_ARCH[style](s) : STYLE_ARCH[style];
/** Un jour, la nation du joueur simulé décidant comme une IA Normale les jours où elle déciderait. */
function advanceDayAs(s, day, { passive = false, playerLevel = null, style = null, every = null } = {}) {
  // V17.16 : rencontre en mer avec une nation neutre — le joueur simulé laisse passer (comme l'IA), sinon le temps n'avance plus.
  for (const c of [...pendingSeaContacts(s)]) answerSeaContact(s, { contactId: c.id, engage: false });
  const me = s.playerNationId, human = s.controllers[me] === 'human' && !passive;
  // V18.2 : joueur « fonceur » (stratégie de Jack : ne construit rien, tout en infanterie, attaque en masse) — script à part,
  // jamais le planificateur de l'IA (qui construirait).
  if (human && (style === 'fonceur' || style === 'fonceur-pur')) {
    if (!s.nations[me].eliminated && day % (every || 5) === 0) fonceur(s, map, ENGINE, { diplomate: style === 'fonceur' });
    advanceDay(s, map);
    return;
  }
  if (human) { s.controllers[me] = 'ai'; if (aiNationOfDay(s, day) !== me) s.controllers[me] = 'human'; }
  // V17.20 : joueur simulé plus réactif qu'une IA (un humain regarde la carte bien plus souvent que tous les 10 jours) :
  // `every` = il décide aussi tous les `every` jours entre ses jours d'IA (réactions comprises), avant que le jour passe.
  if (human && every && s.controllers[me] === 'human' && !s.nations[me].eliminated) {
    const own = nextAiDaysOf(s, me, day);
    if ((own - day) % every === 0 && own !== day) extraDecision(s, me, style);
  }
  // V17.19 : le jour où le joueur simulé décide, il joue au niveau demandé (les IA gardent celui de la partie).
  const level = s.difficulty, swap = playerLevel && human && s.controllers[me] === 'ai';
  if (swap) s.difficulty = playerLevel;
  // V17.20 : joueur simulé offensif — le jour où il décide, il pense en Conquérant (son dirigeant est remis tel quel après).
  const hadLeader = s.leaders && me in s.leaders, leader = s.leaders?.[me], offensive = STYLE_ARCH[style] && human && s.controllers[me] === 'ai';
  if (offensive) (s.leaders ||= {})[me] = { archetype: archOfStyle(s, style), revealed: false };
  try { advanceDay(s, map); } finally {
    if (human) s.controllers[me] = 'human'; if (swap) { if (level === undefined) delete s.difficulty; else s.difficulty = level; }
    if (offensive) { if (hadLeader) s.leaders[me] = leader; else delete s.leaders[me]; }
  }
}

/** Prochain jour de décision « IA » de la nation `id` à partir de `day`. */
function nextAiDaysOf(s, id, day) { return nextAiDays(s, day)[id]; }
/** Une décision de plus du joueur simulé (comme une IA de son style), hors de son jour d'IA. */
function extraDecision(s, me, style) {
  const hadLeader = s.leaders && me in s.leaders, leader = s.leaders?.[me];
  s.controllers[me] = 'ai';
  if (STYLE_ARCH[style]) (s.leaders ||= {})[me] = { archetype: archOfStyle(s, style), revealed: false };
  try { aiReact(s, map, me); ENGINE.planAIOrders(s, map, { only: me }); }
  finally { s.controllers[me] = 'human'; if (STYLE_ARCH[style]) { if (hadLeader) s.leaders[me] = leader; else delete s.leaders[me]; } }
}
/** Résumé de la batterie (en plus de summarize de partie-jours.mjs, qui lit les champs communs). */
export function summarizeBattery(games) {
  const ok = games.filter(x => !x.error), n = ok.length || 1;
  const conquestEnds = ok.filter(x => x.reason === 'capitals' || x.reason === 'last-nation');
  const archOf = (x, id) => x.leaders[id];
  const winByArch = {}, heldByArch = {};
  for (const x of ok) { for (const id of NATIONS) heldByArch[archOf(x, id)] = (heldByArch[archOf(x, id)] || 0) + 1; if (x.winnerArch) winByArch[x.winnerArch] = (winByArch[x.winnerArch] || 0) + 1; }
  const isl = ok.flatMap(x => x.island), elim = ok.flatMap(x => x.eliminations), bet = ok.flatMap(x => x.betrayals);
  const count = (a, f) => a.reduce((o, x) => { const k = f(x); o[k] = (o[k] || 0) + 1; return o; }, {});
  const matrix = {};
  for (const x of ok) for (const [k, v] of Object.entries(x.conqMatrix)) matrix[k] = (matrix[k] || 0) + v;
  return {
    parties: games.length, erreurs: games.filter(x => x.error).length, premieresErreurs: games.filter(x => x.error).slice(0, 5).map(x => `${x.seed} : ${x.error}`),
    conquetesParPartie: round(mean(ok.map(x => x.conquests))), conquetesParQuart: [0, 1, 2, 3].map(q => round(mean(ok.map(x => x.conquestsByQuarter[q])))),
    conquetesMinMediane: [Math.min(...ok.map(x => x.conquests)), median(ok.map(x => x.conquests)), Math.max(...ok.map(x => x.conquests))],
    nationsElimineesParPartie: round(mean(ok.map(x => x.eliminated)), 2),
    partiesAvecEliminationAvant2Ans: ok.filter(x => x.eliminations.some(e => e.day <= 730)).length,
    partiesAvecEliminationsEnChaineAvant2Ans: ok.filter(x => x.eliminations.filter(e => e.day <= 730).length >= 2).length,
    eliminationsParNation: count(elim, e => e.id), eliminationsParCaractere: count(elim, e => e.arch), jourEliminationMediane: median(elim.map(e => e.day)),
    plusGrandeArmeeFinaleOr: { mediane: median(ok.map(x => x.biggestArmyGold)), max: Math.max(...ok.map(x => x.biggestArmyGold)) },
    famine: (() => { const f = ok.flatMap(x => Object.values(x.famine)), hit = f.filter(z => z.days > 0); return { taux: round(100 * hit.length / Math.max(1, f.length), 1), nations: `${hit.length} sur ${f.length}`, joursMediane: median(hit.map(z => z.days)), plusLongue: Math.max(0, ...hit.map(z => z.longest)) }; })(),
    ballonsConstruits: round(mean(ok.map(x => x.balloonsBuilt)), 1), ballonsAbattus: round(mean(ok.map(x => x.balloonsShot)), 1),
    ile: { prisesParPartie: round(mean(ok.map(x => x.island.length)), 2), partiesAvecPrise: ok.filter(x => x.island.length).length, premierePriseJourMediane: median(ok.filter(x => x.island.length).map(x => x.island[0].day)),
      preneurs: count(isl, i => i.by), preneursParCaractere: count(isl, i => i.byArch), reprisesAUneNation: isl.filter(i => i.from).length },
    fins: count(ok, x => x.reason), dureeDesConquetesJours: conquestEnds.map(x => x.endDay).sort((a, b) => a - b), conquetesDuMondeAvant5Ans: conquestEnds.filter(x => x.endDay < 1826).length,
    vainqueurParNation: Object.fromEntries(NATIONS.map(id => [id, ok.filter(x => x.winnerId === id).length])),
    vainqueurParNationPct: Object.fromEntries(NATIONS.map(id => [id, round(100 * ok.filter(x => x.winnerId === id).length / n)])),
    vainqueurParCaractere: winByArch, vainqueurParCaracterePct: Object.fromEntries(Object.entries(winByArch).map(([k, v]) => [k, round(100 * v / n)])),
    tauxDeVictoireParCaractereTenu: Object.fromEntries(Object.entries(heldByArch).map(([k, v]) => [k, round(100 * (winByArch[k] || 0) / v)])),
    conquetesParNation: Object.fromEntries(NATIONS.map(id => [id, round(mean(ok.map(x => x.conquestsBy[id])))])),
    pertesParNation: Object.fromEntries(NATIONS.map(id => [id, round(mean(ok.map(x => x.lostBy[id])))])),
    provincesFinalesParNation: Object.fromEntries(NATIONS.map(id => [id, round(mean(ok.map(x => x.provinces[id])))])),
    debarquementsLancesParNation: Object.fromEntries(NATIONS.map(id => [id, round(mean(ok.map(x => x.landingsBy[id] || 0)))])),
    debarquementsRecusParNation: Object.fromEntries(NATIONS.map(id => [id, round(mean(ok.map(x => x.landingsOn[id] || 0)))])),
    matriceDesConquetes: Object.fromEntries(Object.entries(matrix).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, round(v / n, 2)])),
    batailles: round(mean(ok.map(x => x.battles))), debarquements: round(mean(ok.map(x => x.landings))), assauts: round(mean(ok.map(x => x.assaults))),
    rencontresEnChemin: round(mean(ok.map(x => x.fieldBattles)), 2), interceptions: round(mean(ok.map(x => x.interceptions)), 2),
    trahisonsParPartie: round(mean(ok.map(x => x.betrayals.length)), 2), trahisonsParCaractere: count(bet, b => b.byArch), ciblesDesTrahisons: count(bet, b => b.targetArch),
    alliancesParPartie: round(mean(ok.map(x => x.alliances)), 2),
    // V17.17 : assauts lancés (marches et convois hostiles) par caractère : moyenne par nation tenue, et par année de vie.
    assautsParCaractere: (() => { const o = {}; for (const a of ['conquerant', 'traitre', 'heros', 'batisseur']) { const ns = ok.flatMap(x => NATIONS.filter(id => x.leaders[id] === a && x.player !== id).map(id => ({ n: x.attacksBy?.[id] || 0, days: x.alive?.[id] || x.endDay }))); o[a] = { parNation: round(mean(ns.map(z => z.n))), parAnDeVie: round(ns.reduce((t, z) => t + z.n, 0) / Math.max(1, ns.reduce((t, z) => t + z.days, 0) / 365), 2) }; } return o; })(),
    interventionsDuHerosParPartie: { guerres: round(mean(ok.map(x => x.heroWars || 0)), 2), alliances: round(mean(ok.map(x => x.heroAlliances || 0)), 2), guerresContreLeJoueur: round(mean(ok.map(x => x.heroWarsOnPlayer || 0)), 2) },
    alliancesDuBatisseurContreUnDangereuxParPartie: round(mean(ok.map(x => x.builderDangerAlliances || 0)), 2),
    traitre: { alliancesParPartie: round(mean(ok.map(x => x.traitorAlliances || 0)), 2), rupturesParLuiMemeParPartie: round(mean(ok.map(x => x.traitorBreaks || 0)), 2),
      // V17.19 : aide piégée (troupes envoyées chez sa marque) et coups portés de l'intérieur, par partie.
      aidesPiegeesParPartie: round(mean(ok.map(x => x.rtStats?.traitorAids || 0)), 2), trahisonsDeLInterieurParPartie: round(mean(ok.map(x => x.rtStats?.traitorPlants || 0)), 2) },
    // V17.19 : Conquérant épuisé (passages en « souffle ») ; ruptures sans guerre avec troupes sur place (renvoi différé).
    conquerantEpuiseParPartie: round(mean(ok.map(x => x.rtStats?.conqTired || 0)), 2),
    renvoisDifferes: { parPartie: round(mean(ok.map(x => x.graces || 0)), 2), retoursApresDelai: round(mean(ok.map(x => x.graceRecalls || 0)), 2) },
    aideAlliee: Object.fromEntries(['locks', 'extends', 'done', 'danger', 'unlocks', 'betrayalAttacks', 'betrayalsForced', 'noRouteDays'].map(k => [k, ok.reduce((a, x) => a + (x.aid?.[k] || 0), 0)]).concat([['plusLongSejourJours', Math.max(0, ...ok.map(x => x.aid?.longestStay || 0))]])),
    victoiresDuJoueur: ok[0]?.player ? ok.filter(x => x.winnerId === x.player).length : null,
    vainqueurIAParCaracterePct: ok[0]?.player ? (() => { const w = ok.filter(x => x.winnerId !== x.player); const c = {}; for (const x of w) c[x.winnerArch] = (c[x.winnerArch] || 0) + 1; return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, round(100 * v / Math.max(1, ok.length))])); })() : null,
    variete: (() => {
      const top = (a) => { const c = count(a.filter(Boolean), x => x); const e = Object.entries(c).sort((x, y) => y[1] - x[1]); return { differents: e.length, plusFrequent: e[0] ? `${e[0][0]} (${round(100 * e[0][1] / n)} %)` : null }; };
      return { premiereGuerre: top(ok.map(x => x.firstWar?.pair)), premiereGuerreJourMediane: median(ok.filter(x => x.firstWar).map(x => x.firstWar.day)), premiereGuerreCaracteres: top(ok.map(x => x.firstWar?.arch)),
        premiereAlliance: top(ok.map(x => x.firstAlliance)), premiereEliminee: top(ok.map(x => x.eliminations[0]?.id)), vainqueur: top(ok.map(x => x.winnerId)),
        cibleDePremiereTrahison: top(ok.map(x => x.betrayals[0] ? `${x.betrayals[0].by}>${x.betrayals[0].target}` : null)),
        conquetesEcartType: round(Math.sqrt(mean(ok.map(x => (x.conquests - mean(ok.map(y => y.conquests))) ** 2))), 1),
        partiesIdentiques: ok.length - new Set(ok.map(x => JSON.stringify([x.winnerId, x.conquests, x.provinces, x.eliminations]))).size };
    })(),
    // V17.20 : comment finissent les parties du joueur (en % des parties).
    bilanJoueur: ok[0]?.player ? (() => { const p = k => round(100 * ok.filter(k).length / n); const total = x => (x.reason === 'capitals' || x.reason === 'last-nation');
      return { victoireTotale: p(x => total(x) && x.winnerId === x.player), victoireEnAlliance: p(x => x.reason === 'alliance'), defaite: p(x => x.reason === 'player-eliminated'),
        conqueteParUneIA: p(x => total(x) && x.winnerId !== x.player), chrono: p(x => x.reason === 'turn-limit'), chronoGagne: p(x => x.reason === 'turn-limit' && x.winnerId === x.player),
        paix: p(x => x.reason === 'peace'), offresAlliance: ok.reduce((a, x) => a + (x.allianceOffers || 0), 0),
        // V18.2 : durée des victoires du joueur (totale ou en alliance), en jours de jeu (365 = 1 an).
        victoiresJours: (() => { const w = ok.filter(x => x.reason === 'alliance' || (total(x) && x.winnerId === x.player)).map(x => x.endDay).sort((a, b) => a - b);
          return { nombre: w.length, moyenne: Math.round(mean(w)), mediane: median(w), min: w[0] ?? null, avant3Ans: w.filter(d => d < 3 * 365).length }; })() }; })() : null,
    joueur: ok[0]?.player ? { rangMoyen: round(mean(ok.map(x => x.playerRank)), 2), rangs: count(ok, x => x.playerRank), offresDePaix: ok.reduce((a, x) => a + x.peaceOffers, 0), refus: ok.reduce((a, x) => a + x.peaceRefused, 0) } : null,
    invariants: { violations: ok.reduce((a, x) => a + x.violationCount, 0), partiesTouchees: ok.filter(x => x.violationCount).length, exemples: ok.flatMap(x => x.violations.map(v => `${x.seed} ${v}`)).slice(0, 15),
      joursAvecEcartDeTroupes: ok.reduce((a, x) => a + x.troopDriftDays, 0), ecartDeTroupesTotal: ok.reduce((a, x) => a + x.troopDrift, 0),
      sauvegardesVerifiees: ok.reduce((a, x) => a + x.saveChecks, 0), sauvegardesDifferentes: ok.flatMap(x => x.saveMismatch.map(m => `${x.seed} ${m}`)) }
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  Math.random = () => { throw new Error('Math.random appelé pendant une simulation'); };
  const args = process.argv.slice(2), plain = args.filter(a => !a.startsWith('--')), opt = k => args.find(a => a.startsWith(`--${k}=`))?.split('=')[1];
  const short = args.includes('--courte'), betray = args.includes('--trahisons'), passive = args.includes('--passif'), noInv = args.includes('--sans-invariants');
  // V17.20 : joueur + 4 IA par défaut ; `--ia-seules` pour 5 IA. Joueur simulé offensif par défaut.
  const player = !args.includes('--ia-seules') || args.includes('--joueur') || passive, style = player && !passive ? (opt('joueur-style') || 'offensif') : null;
  // V17.20 : le joueur offensif décide tous les 5 jours (un humain réagit plus vite qu'une IA) ; `--joueur-rythme=10` = comme une IA.
  const rythme = style ? Number(opt('joueur-rythme')) || (style === 'offensif' ? 5 : style?.startsWith('fonceur') ? 3 : null) : null;
  const raw = opt('brut');
  if (raw) {
    const [from, to] = raw.split(':').map(Number), out = [];
    for (let i = from; i < to; i++) out.push(playBattery(`${plain[1] || 'v179b'}-${i}`, { short, player, passive, betray, nation: NATIONS[i % 5], invariants: !noInv, saveChecks: noInv ? 0 : 2, difficulty: opt('difficulte'), playerLevel: opt('joueur-niveau') || null, playerStyle: style === 'caractere' ? null : style, playerEvery: rythme }));
    writeFileSync(opt('sortie'), JSON.stringify(out));
  } else {
    const [parties = 500, prefixe = 'v179b'] = plain, n = Number(parties), w = Number(opt('processus') || 2), t0 = performance.now();
    const step = Math.ceil(n / w);
    const part = (from, to) => new Promise((resolve, reject) => {
      const out = join(tmpdir(), `arken-v179b-${prefixe}${CARTE ? '-' + CARTE : ''}-${from}-${to}${short ? '-c' : ''}${player ? '-j' + (style || '') : ''}${opt('difficulte') ? '-' + opt('difficulte') : ''}${opt('joueur-niveau') ? '-jn' : ''}${rythme ? '-r' + rythme : ''}.json`);
      const p = spawn(process.execPath, ['--max-old-space-size=3000', fileURLToPath(import.meta.url), '0', prefixe, `--brut=${from}:${to}`, `--sortie=${out}`, ...args.filter(a => ['--courte', '--joueur', '--ia-seules', '--passif', '--sans-invariants', '--trahisons'].includes(a) || a.startsWith('--difficulte=') || a.startsWith('--carte=') || a.startsWith('--joueur-niveau=') || a.startsWith('--joueur-style=') || a.startsWith('--joueur-rythme='))], { stdio: ['ignore', 'inherit', 'inherit'] });
      p.on('close', code => code ? reject(new Error(`parties ${from}-${to} : code ${code}`)) : resolve(JSON.parse(readFileSync(out, 'utf8'))));
    });
    const games = (await Promise.all(Array.from({ length: w }, (_, i) => part(i * step, Math.min(n, (i + 1) * step))).filter((_, i) => i * step < n))).flat();
    const summary = { prefixe, carte: map.id, courte: short, difficulte: opt('difficulte') || 'normal', joueur: passive ? 'passif' : player, joueurStyle: style, joueurRythme: rythme, joueurNiveau: opt('joueur-niveau') || null, secondes: round((performance.now() - t0) / 1000), ...summarizeBattery(games),
      jourDeFin: { min: Math.min(...games.map(x => x.endDay)), mediane: median(games.map(x => x.endDay)), max: Math.max(...games.map(x => x.endDay)) },
      // V17.19 : durée réelle à la vitesse normale (1 jour par seconde), en minutes.
      dureeReelleMinutes: { mediane: round(median(games.map(x => x.endDay)) / 60), moyenne: round(mean(games.map(x => x.endDay)) / 60) } };
    const key = opt('cle') || `${CARTE ? CARTE + ' ' : ''}${n} parties${short ? ' courtes' : ''}${passive ? ' joueur passif' : player ? ` joueur ${style}` : ''}${opt('joueur-niveau') ? ' niveau ' + opt('joueur-niveau') : ''}${opt('difficulte') ? ' ' + opt('difficulte') : ''}`;
    const file = opt('fichier') ? resolve(opt('fichier')) : join(HERE, 'resultats-v17.9b.json'), all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    all[key] = summary;
    writeFileSync(file, JSON.stringify(all, null, 1));
    writeFileSync(join(tmpdir(), `arken-v179b-brut-${key.replace(/\W+/g, '_')}.json`), JSON.stringify(games));
    console.log(JSON.stringify(summary, null, 1));
  }
}

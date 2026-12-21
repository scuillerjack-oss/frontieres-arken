// V17.3 — Interface temps réel : ce qu'on montre, calculé sans DOM (docs/V17-cahier-des-charges.md §1, §6, §8, §12).
// Module pur, testé sous Node : position des icônes des troupes en route (char, navire) jour par jour, textes de date et de
// durée, bandeaux d'alerte, message d'événement. L'interface (src/presentation/ui/realtime-ui.js, ui/map-units-layer.js)
// ne fait que dessiner ce qui sort d'ici.
//
// Vision (§8) : une armée en marche est vue de la nation qui voit sa province de départ OU d'arrivée (on voit toujours ce
// qui vient chez soi) ; sa composition seulement si la province de départ est visible (ou si c'est soi / un allié).
// Les convois sont vus de tous en mer ; composition pour soi, ses alliés, ou si les troupes du port de départ sont connues.

import { ECHANGES, visibleJournalEntries } from './echanges-view.js';
import { victoryRemainingText } from '../domain/victory-texts.js';
import { LAND_UNIT_TYPES, RULES } from '../domain/constants.js';
import { barbarianEventText } from '../domain/barbarian-texts.js';
import { formatDate, formatShortDate } from '../domain/realtime/clock.js';
import { landTravelDays } from '../domain/realtime/marches.js';
import { provinceIntel, visionSharers } from '../domain/vision.js';
import { convoySeaPath, pointAlong } from './map-orders-view.js';
import { foodEventText } from './food-view.js';
import { MYSTERY_ISLAND_ID } from '../domain/mystery-island.js';

const R = RULES.realtime;
const clamp01 = x => Math.max(0, Math.min(1, x));
const num = x => Number(x) || 0;
const deOf = name => /^[AEIOUYÉÈÊÎÏÔÖÛÜÀÂ]/i.test(String(name)) ? `d’${name}` : `de ${name}`; // « d’Oroël », « de Valmorne »

// --- Dates et durées -----------------------------------------------------------------------------------------------
/** « 12 mars 2027 » (date affichée en bas à droite). */
export const dateText = day => formatDate(day);
/** « 12/03/2027 » (journal, fiches). */
export const shortDateText = day => formatShortDate(day);
/** Jours restants avant `targetDay` : « aujourd’hui », « demain », « dans 18 jours ». */
export function daysLeftText(targetDay, day) {
  const n = Math.max(0, Math.round(num(targetDay) - num(day)));
  return n === 0 ? 'aujourd’hui' : n === 1 ? 'demain' : `dans ${n} jours`;
}
/** V17.18 (Jack, 01/12/2026, 8 h 02) : « Arrivée dans 23 jours — le 12 mars 2027 » (avant tout déplacement, et sur une armée en route). */
export function arrivalText(days, day) {
  const n = Math.max(0, Math.round(num(days)));
  return n === 0 ? 'Arrivée aujourd’hui' : `Arrivée dans ${n} jour${n > 1 ? 's' : ''} — le ${formatDate(num(day) + n)}`;
}
/** Durée en jours, lisible : « 30 jours », « 1 jour ». */
export const durationText = days => { const n = Math.max(0, Math.round(num(days))); return `${n} jour${n > 1 ? 's' : ''}`; };
/** Durée d'une production en jours (cahier §2.2) ; `turns` = durée au tour par tour (repli : 30 jours par tour). */
export function productionDays(kind, type, turns = 1) {
  const d = R.durations;
  if (kind === 'unit') return d.units[type] ?? num(turns) * R.daysPerPeriod;
  if (kind === 'building') return d.buildings[type] ?? num(turns) * R.daysPerPeriod;
  if (kind === 'balloon') return d.balloon;
  return num(turns) * R.daysPerPeriod;
}
/** Durée d'un trajet par mer en jours : la carte la donne « en tours » (2 = 60 j, 4 = 120 j). */
export const seaDays = turns => Math.max(1, num(turns)) * R.durations.landPerSeaTurn;
/** V17.5b : texte de la durée d'une marche entre deux provinces voisines (selon la distance ; cavalerie seule plus rapide). */
export const landMarchText = (map, fromId, toId) => `${landTravelDays({ infantry: 1 }, map, fromId, toId)} jours de marche (${landTravelDays({ cavalry: 1 }, map, fromId, toId)} en cavalerie seule)`;
/** Revenu affiché par mois (§3.1) : revenu « par tour » × 30 ÷ RULES.realtime.incomeDays (V17.9b : 50 jours, donc × 0,6). « +9,6 or / mois ». */
export function monthlyIncomeText(perTurn) {
  const v = Math.round(num(perTurn) * R.daysPerPeriod / R.incomeDays * 10) / 10;
  return `${v >= 0 ? '+' : '−'}${String(Math.abs(v)).replace('.', ',')} or / mois`;
}

// --- Icônes des troupes en route --------------------------------------------------------------------------------
/** Avancement d'un trajet le jour `day` : 0 au départ, 1 à l'arrivée ; il ne change qu'une fois par jour (à-coups). */
export function routeFraction(startDay, arriveDay, day) {
  const span = num(arriveDay) - num(startDay);
  if (span <= 0) return 1;
  return clamp01((Math.floor(num(day)) - num(startDay)) / span);
}
/**
 * Point d'une icône sur un trajet `points` à l'avancement `f`. Les extrémités sont raccourcies (`trim` unités de carte
 * de chaque côté) pour que l'icône ne cache pas la ville de départ ni celle d'arrivée.
 */
export function tokenPoint(points, f, trim = 70, startTrim = trim) {
  if (!points?.length) return null;
  if (points.length === 1) return { ...points[0] };
  const total = points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
  if (!total) return { ...points[0] };
  // V17.18 : `startTrim` = 0 pour un convoi qui a changé de cap en pleine mer (il part du point exact où il était).
  const t = Math.min(trim, total * .3) / total, t0 = Math.min(startTrim, total * .3) / total, g = t0 + (1 - t0 - t) * clamp01(f);
  const at = pointAlong(points, g);
  return { x: Math.round(at.x), y: Math.round(at.y), g };
}
/** Trajet restant devant l'icône : sa position, puis les étapes encore à venir jusqu'à l'arrivée. */
export function pointsAhead(points, g, here) {
  const total = points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
  let run = 0; const out = [here];
  for (let i = 1; i < points.length; i++) {
    run += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    if (total && run / total > g + 1e-9) out.push({ x: Math.round(points[i].x), y: Math.round(points[i].y) });
  }
  if (out.length < 2) out.push({ ...points.at(-1) });
  return out;
}
/** Cap (degrés) du segment où se trouve l'icône, pour orienter le char ou le navire. */
export function headingAt(points, f) {
  if (!points || points.length < 2) return 0;
  const total = points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
  let left = clamp01(f) * total;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    if (left <= d || i === points.length - 1) return Math.round(Math.atan2(points[i].y - points[i - 1].y, points[i].x - points[i - 1].x) * 180 / Math.PI);
    left -= d;
  }
  return 0;
}
const anchorOf = (map, id) => map.provinces.find(p => p.id === id)?.markerAnchor || null;
const unitsTotal = x => LAND_UNIT_TYPES.reduce((n, k) => n + num(x.units?.[k]), 0);
const UNIT_WORDS = { infantry: ['fantassin', 'fantassins'], cavalry: ['cavalier', 'cavaliers'], armor: ['blindé', 'blindés'], artillery: ['artilleur', 'artilleurs'] };
/** « 100 fantassins · 5 cavaliers · 2 navires » (composition connue). */
export function compositionText(x) {
  const parts = LAND_UNIT_TYPES.filter(k => num(x.units?.[k]) > 0).map(k => `${x.units[k]} ${UNIT_WORDS[k][x.units[k] > 1 ? 1 : 0]}`);
  if (num(x.warships) > 0) parts.push(`${x.warships} navire${x.warships > 1 ? 's' : ''} de guerre`);
  return parts.join(' · ') || 'aucune troupe';
}
/**
 * Composition d'une armée ou d'un convoi connue ? Pour soi et ses alliés ; sinon seulement si les troupes de la province de
 * DÉPART sont connues selon la vision (provinceIntel : voisinage, ballon, forteresse) — jamais à cause de l'arrivée
 * (une armée qui vient chez moi se voit, sa composition non).
 */
export const compositionKnown = (state, map, me, rel, fromId, visible) => rel !== 'foreign' || Boolean(provinceIntel(state, map, me, fromId, visible)?.troopsKnown);
const relationOf = (state, me, nationId) => nationId === me ? 'own' : visionSharers(state, me).has(nationId) ? 'ally' : 'foreign';

/**
 * Armées en marche que le joueur voit, avec leur position du jour. `visible` = provinces visibles du joueur
 * (visibleProvinces). Une marche cachée n'apparaît pas du tout (aucune fuite).
 */
export function marchTokens(state, map, me, visible) {
  const out = [];
  for (const m of state.marches || []) {
    const rel = relationOf(state, me, m.nationId), seesFrom = visible.has(m.fromId), seesTo = visible.has(m.toId);
    if (rel === 'foreign' && !seesFrom && !seesTo) continue;
    const a = anchorOf(map, m.fromId), b = anchorOf(map, m.toId);
    if (!a || !b) continue;
    const path = [a, b], f = routeFraction(m.startDay, m.arriveDay, state.day), at = tokenPoint(path, f);
    const known = compositionKnown(state, map, me, rel, m.fromId, visible);
    out.push({
      id: m.id, kind: 'march', nationId: m.nationId, relation: rel, own: rel === 'own', fromId: m.fromId, toId: m.toId, path, x: at.x, y: at.y, ahead: pointsAhead(path, at.g, { x: at.x, y: at.y }),
      heading: headingAt(path, f), fraction: f, startDay: m.startDay, arriveDay: m.arriveDay, returning: Boolean(m.returning),
      hostile: Boolean(m.hostile), known, composition: known ? compositionText(m) : null, units: known ? unitsTotal(m) + num(m.warships) : null,
      recallable: rel === 'own' && !m.returning, redirectable: rel === 'own' // V17.18 : toute armée à soi en mouvement, retour compris
    });
  }
  return out;
}
/** Convois en mer : vus de tous (§8) ; position sur leur route maritime selon les jours passés en mer. */
export function convoyTokens(state, map, me, visible) {
  const out = [];
  for (const t of state.transports || []) {
    const path = convoySeaPath(map, t);
    if (!path.length) continue;
    const turns = Math.max(1, num(t.turns)), start = Number.isFinite(t.departDay) ? t.departDay : state.day - num(t.stage);
    const arrive = Number.isFinite(t.arriveDay) ? t.arriveDay : start + turns;
    const f = Number.isFinite(t.departDay) && Number.isFinite(t.arriveDay) ? routeFraction(start, arrive, state.day) : clamp01(num(t.stage) / turns);
    const rel = relationOf(state, me, t.nationId), known = compositionKnown(state, map, me, rel, t.fromId, visible);
    const at = tokenPoint(path, f, 30, t.seaStart ? 0 : 30);
    out.push({
      id: t.id, kind: 'convoy', nationId: t.nationId, relation: rel, own: rel === 'own', fromId: t.fromId, toId: t.toId, path, x: at.x, y: at.y, ahead: pointsAhead(path, at.g, { x: at.x, y: at.y }),
      heading: headingAt(path, f), fraction: f, startDay: start, arriveDay: arrive, returning: Boolean(t.returning), known,
      hostile: state.provinces[t.toId]?.ownerId !== t.nationId && !t.passage && !t.returning,
      composition: known ? compositionText(t) : null, units: known ? unitsTotal(t) + num(t.warships) : null, recallable: rel === 'own' && !t.returning, redirectable: rel === 'own'
    });
  }
  return out;
}
/**
 * Ballon en vol (V16.1, sauts de 60 jours comptés par périodes de 30 jours en V17.1) : avancement sur le saut en cours,
 * jour par jour (périodes déjà passées + jours écoulés dans la période en cours).
 */
export function balloonHopFraction(legTurns, day, hopTurns = RULES.balloon.hopTurns) {
  const into = (Math.max(1, Math.floor(num(day))) - 1) % R.daysPerPeriod;
  return clamp01((num(legTurns) * R.daysPerPeriod + into) / (Math.max(1, hopTurns) * R.daysPerPeriod));
}
/**
 * V17.5 : avancement d'un ballon sur son saut en cours, en jours (`legDays` ÷ RULES.realtime.durations.balloonHop) ;
 * ancienne sauvegarde sans `legDays` : calcul par périodes ci-dessus.
 */
export function balloonLegFraction(balloon, day) {
  if (balloon && Number.isFinite(balloon.legDays)) return clamp01(balloon.legDays / Math.max(1, R.durations.balloonHop));
  return balloonHopFraction(balloon?.legTurns, day);
}
/**
 * V17.5 : ordre du joueur en attente de la réponse d'une IA (proposition d'alliance, trêve, demande d'aide), ou null.
 * `kind` : 'diplomacy' (cible `target`) ou 'help' (allié `target`).
 */
export function awaitingOrder(state, nationId, target, kind = 'diplomacy') {
  return (state.orders || []).find(o => o.status === 'awaiting' && o.nationId === nationId && o.kind === kind && (kind === 'help' ? o.to : o.target) === target) || null;
}
/** « En attente de réponse — au plus tard le 14 mars 2027 » (la réponse se lit le lendemain du jour où l'IA décide). */
export const awaitingText = o => `En attente de réponse — au plus tard le ${formatDate(num(o.answerDay) + 1)}`;
/**
 * V18.2 (bêta de Jack du 11/12/2026) : combats en chemin (deux armées ennemies qui se sont croisées) des CLASH_DAYS derniers
 * jours, à leur point de rencontre sur la carte : un ⚔ y reste affiché quelques jours. Vus si le joueur (ou un allié qui
 * partage sa vision) y était, ou si l'une des provinces de la route est visible.
 */
export const CLASH_DAYS = 3;
export function clashMarks(state, map, me, visible) {
  const share = visionSharers(state, me), out = [];
  for (const e of state.events || []) {
    if (e.type !== 'field-battle' || !e.at || !Number.isFinite(e.day) || state.day - e.day > CLASH_DAYS) continue;
    const mine = [e.attacker, e.defender].some(id => id === me || share.has(id));
    if (!mine && ![e.fromId, e.provinceId, e.otherFromId, e.otherToId].some(id => id && visible.has(id))) continue;
    out.push({ x: e.at.x, y: e.at.y, mine, day: e.day, attacker: e.attacker, defender: e.defender });
  }
  return out;
}
/** Toutes les icônes du jour (marches puis convois). */
export const unitTokens = (state, map, me, visible) => [...marchTokens(state, map, me, visible), ...convoyTokens(state, map, me, visible)];
/** Petite étiquette sous l'icône : jours restants (« 18 j »), « ↩ 6 j » au retour. */
export const tokenTag = (token, day) => `${token.returning ? '↩ ' : ''}${Math.max(0, Math.round(token.arriveDay - day))} j`;
/**
 * V17.18 : texte de confirmation d'une redirection. `plan` = planRedirect ({ start:{ at, days, how }, days }) ; `rel` = relation
 * avec le propriétaire de la destination ('own' | 'alliance' | 'war' | 'truce' | 'neutral' | 'island').
 */
export function redirectSummary({ token, toId, plan, rel, day, names }) {
  const how = plan.start.how, at = names.province(plan.start.at), dest = names.province(toId), sea = token.kind === 'convoy';
  const first = plan.start.days === 0 ? `Vos troupes sont encore à ${at} : elles repartent d’ici aujourd’hui.`
    : how === 'on' ? `${sea ? 'Le convoi' : 'L’armée'} continue jusqu’à ${at} (${durationText(plan.start.days)})${plan.start.at === toId ? '' : ', puis repart vers la nouvelle destination'}.`
    : how === 'back' ? `L’armée fait demi-tour vers ${at} (${durationText(plan.start.days)}, le temps déjà parcouru)${plan.start.at === toId ? '' : ', puis repart vers la nouvelle destination'}.`
    : `Le convoi change de cap en pleine mer et file droit vers ${at} (${durationText(plan.start.days)})${plan.start.at === toId ? '' : ', puis repart vers la nouvelle destination'}.`;
  const what = rel === 'own' ? 'renfort' : rel === 'alliance' ? 'stationnement chez votre allié' : rel === 'war' ? (sea ? 'débarquement (attaque)' : 'attaque')
    : rel === 'island' ? (sea ? 'débarquement sur l’île mystérieuse' : 'attaque de l’île mystérieuse') : 'attaque';
  const warn = rel === 'neutral' ? '⚠ Nation neutre : y entrer, c’est lui déclarer la guerre.' : rel === 'truce' ? '⚠ Trêve en cours : l’attaquer viole la trêve (trahison).' : '';
  return { title: `🧭 Rediriger vers ${dest}`, first, what, arrival: arrivalText(plan.days, day), warn };
}
/** Fiche d'une icône touchée : lignes de texte (la fenêtre ajoute « Rappeler » si `recallable`). */
export function tokenSheet(token, day, names) {
  const what = token.kind === 'convoy' ? (token.returning ? 'Convoi qui rentre' : 'Convoi en mer') : (token.returning ? 'Armée qui rentre' : 'Armée en marche');
  const who = token.own ? 'Vos troupes' : token.relation === 'ally' ? `Troupes alliées · ${names.nation(token.nationId)}` : `Troupes de ${names.nation(token.nationId)}`;
  return {
    title: what, kicker: who,
    route: `${names.province(token.fromId)} → ${names.province(token.toId)}`,
    arrival: `Arrivée prévue le ${dateText(token.arriveDay)} (${daysLeftText(token.arriveDay, day)})`,
    composition: token.known ? token.composition : 'Composition inconnue : leur province de départ est hors de vue.'
  };
}

// --- Bandeaux d'alerte (ils n'arrêtent JAMAIS le temps, §1.1) ------------------------------------------------------
/**
 * Bandeaux tirés des événements d'un ou plusieurs jours. Chaque bandeau : { key, kind, tone, icon, text, action } ;
 * `action` dit à l'interface quelle fenêtre ouvrir quand on touche le bandeau.
 * kinds : conquest (prise / perte), capital, battle (assaut n/3, V17.2 ; chantier suspendu, V17.5b), sea, balloon, famine, final,
 * island (phare de l'île mystérieuse, V17.5b).
 */
export function eventBanners(events, me, names) {
  const out = [];
  for (const e of events || []) {
    // V19 : les Barbares — préavis et invasion annoncés à tous ; siège, assauts, prises et fin de campagne : à la nation visée.
    if (String(e.type).startsWith('barbarian-')) {
      const t = barbarianEventText(e, me, names.nation, names.province);
      const forAll = e.type === 'barbarian-notice' || e.type === 'barbarian-invasion' || e.type === 'barbarian-capital' || e.type === 'barbarian-remaining'; // V19.1 : victoire retenue par les Barbares
      if (t && (forAll || t.mine)) out.push({ key: `${e.type}:${e.provinceId || ''}:${e.day ?? e.turn}:${e.assault || ''}`, kind: 'barbarians', tone: t.tone, icon: t.icon, text: t.text.replace(/^🪓 /, ''), short: t.short,
        action: (e.provinceId || e.provinceIds?.[0]) ? { type: 'province', provinceId: e.provinceId || e.provinceIds[0] } : { type: 'journal' } });
      continue;
    }
    // V19.6 : victoire solo retenue (capitales tenues ou dernière nation, mais tout le territoire n'est pas pris) : pour tous.
    if (e.type === 'victory-remaining') {
      const t = victoryRemainingText(e, me, names.nation, names.province);
      out.push({ key: `victory-remaining:${e.nationId}:${e.left}:${e.day ?? e.turn}`, kind: 'barbarians', tone: t.tone, icon: t.icon, text: t.text.replace(/^🏁 /, ''), short: t.short,
        action: e.provinceIds?.[0] ? { type: 'province', provinceId: e.provinceIds[0] } : { type: 'journal' } });
      continue;
    }
    if (e.type === 'conquest' && (e.defender === me || (e.newOwnerId || e.attacker) === me)) {
      const won = (e.newOwnerId || e.attacker) === me;
      out.push({ key: `conquest:${e.provinceId}:${e.day ?? e.turn}`, kind: 'conquest', tone: won ? 'good' : 'bad', icon: won ? '🏴' : '⚠',
        text: won ? `${names.province(e.provinceId)} est à vous !` : `${names.province(e.provinceId)} est tombée aux mains de ${names.nation(e.newOwnerId || e.attacker)}`,
        action: { type: 'province', provinceId: e.provinceId } });
    } else if (e.type === 'assault' && !e.captured && ([...(e.attackers || []), e.attacker].includes(me) || e.defender === me)) {
      const defending = e.defender === me, n = `${num(e.assault)}/${num(e.assaults)}`;
      out.push({ key: `assault:${e.battleId}:${e.assault}`, kind: 'battle', tone: defending ? 'bad' : 'info', icon: '⚔',
        text: e.over ? `Bataille de ${names.province(e.provinceId)} : assaut ${n}, ${defending ? 'nous tenons la province' : 'la province résiste'}`
          : `Bataille de ${names.province(e.provinceId)} : assaut ${n}${defending ? ' contre nous' : ''} · prochain le ${shortDateText(num(e.nextAssaultDay) + 1)}`,
        action: { type: 'battle', battleId: e.battleId, provinceId: e.provinceId } });
    } else if (e.type === 'capital-plunder' && (e.attacker === me || e.defender === me)) {
      out.push({ key: `capital:${e.provinceId}:${e.day ?? e.turn}`, kind: 'capital', tone: e.attacker === me ? 'good' : 'bad', icon: '👑',
        text: e.attacker === me ? `Capitale prise : ${names.province(e.provinceId)} · touchez pour le butin` : `Notre capitale ${names.province(e.provinceId)} est tombée · touchez pour voir`,
        action: { type: 'capital', event: e } });
    } else if (e.type === 'balloon-spotted' && e.nationId === me) {
      out.push({ key: `balloon:${e.balloonId}:${e.over}:${e.turn}`, kind: 'balloon', tone: 'warn', icon: '🎈',
        text: `Ballon ${names.nation(e.owner)} au-dessus de chez vous · Détruire ou laisser passer ?`, action: { type: 'balloon', balloonId: e.balloonId } });
    } else if (e.type === 'lighthouse' && e.nationId === me) {
      // V17.5b : phare de l'île mystérieuse (propriétaire et co-propriétaire seulement).
      out.push({ key: `lighthouse:${e.convoyId}`, kind: 'island', tone: 'warn', icon: '🗼',
        text: `Flotte de ${names.nation(e.target)} en route vers l’île, arrivée le ${Number.isFinite(e.arriveDay) ? shortDateText(e.arriveDay) : '?'}`, action: { type: 'province', provinceId: e.provinceId } });
    } else if (e.type === 'production-suspended' && e.nationId === me) {
      out.push({ key: `suspended:${e.provinceId}:${e.productionType}:${e.day ?? e.turn}`, kind: 'battle', tone: 'warn', icon: '🚧',
        text: `${names.province(e.provinceId)} est attaquée : chantier suspendu jusqu’à la fin de la bataille`, action: { type: 'province', provinceId: e.provinceId } });
    } else if (e.type === 'food-alert' && e.nationId === me) {
      out.push({ key: `food:${e.day ?? e.turn}`, kind: 'famine', tone: 'warn', icon: '🌾',
        text: `Famine à venir : vivres pour ${Math.max(0, num(e.daysLeft))} jour${num(e.daysLeft) > 1 ? 's' : ''}`, action: { type: 'food' } });
    } else if (e.type === 'famine-start' && e.nationId === me) {
      out.push({ key: `famine:${e.day ?? e.turn}`, kind: 'famine', tone: 'bad', icon: '🌾', text: 'Famine ! Vos troupes se battent moins bien et désertent', action: { type: 'food' } });
    } else if (e.type === 'famine-end' && e.nationId === me) {
      out.push({ key: `famine-end:${e.day ?? e.turn}`, kind: 'famine', tone: 'good', icon: '🌾', text: 'Les vivres sont revenus', action: { type: 'food' } });
    } else if (e.type === 'sea-ambush' && e.target === me) {
      // V17.17 : laissé passer, l'autre convoi attaque quand même.
      out.push({ key: `ambush:${e.contactId}`, kind: 'sea', tone: 'bad', icon: '⚔',
        text: `Le convoi de ${names.nation(e.nationId)} attaque quand même : c’est la guerre`, action: { type: 'journal' } });
    } else if (e.type === 'field-battle' && (e.attacker === me || e.defender === me)) {
      // V18.2 (bêta de Jack du 11/12/2026) : troupes ennemies qui se croisent en marche = combat automatique, annoncé.
      const other = e.attacker === me ? e.defender : e.attacker, lost = num(e.lossesByNation?.[me] ? Object.values(e.lossesByNation[me]).reduce((n, x) => n + num(x), 0) : 0);
      out.push({ key: `field:${e.day ?? e.turn}:${e.provinceId}:${e.fromId}:${other}`, kind: 'battle', tone: 'warn', icon: '⚔',
        text: `Combat en chemin : vos troupes ont croisé l’armée ${deOf(names.nation(other))} entre ${names.province(e.fromId)} et ${names.province(e.provinceId)}${lost ? ` · ${lost} pertes` : ''}`,
        action: { type: 'province', provinceId: e.provinceId } });
    } else if (e.type === 'final-days') {
      const text = e.alert === 'year' ? 'Il reste 1 an avant la fin de la partie' : e.alert === 'half-year' ? 'Il reste 6 mois avant la fin de la partie' : 'Dernier mois de la partie';
      out.push({ key: `final:${e.alert}`, kind: 'final', tone: 'warn', icon: '⏳', text, action: { type: 'journal' } });
    }
  }
  return out;
}
/**
 * Famine qui dure (V17.4 : des désertions chaque jour) : un seul bandeau au début (famine-start, eventBanners), puis au plus
 * un rappel tous les 30 jours, pour ne pas masquer les bandeaux de conquête. `lastDay` = jour du dernier bandeau de famine.
 */
export const FAMINE_REMINDER_DAYS = 30;
export function famineReminder(events, me, lastDay) {
  const e = (events || []).filter(x => x.type === 'famine-desertion' && x.nationId === me).at(-1);
  if (!e || (Number.isFinite(lastDay) && num(e.day) - lastDay < FAMINE_REMINDER_DAYS)) return null;
  return { key: `famine-reminder:${e.day}`, kind: 'famine', tone: 'bad', icon: '🌾', day: num(e.day),
    text: `Famine toujours en cours : ${foodEventText(e).replace(/^🌾 Famine : /, '')}`, action: { type: 'food' } };
}
/** Bandeaux « fenêtre mer » (convoi perdu, débarquement repoussé…) : un par fenêtre seaFatePopups. */
export const seaBanners = (popups, day) => (popups || []).map((c, i) => ({ key: `sea:${day}:${i}:${c.title}`, kind: 'sea', tone: 'bad', icon: '⚓', text: c.title, action: { type: 'sea', popup: c } }));
/** Armées et convois ennemis en route vers une de mes provinces (§6 : le défenseur les voit arriver). Une fois par trajet. */
export function incomingBanners(state, tokens, me, names, seen = new Set()) {
  const out = [];
  for (const t of tokens) {
    if (t.relation !== 'foreign' || t.returning || state.provinces[t.toId]?.ownerId !== me) continue;
    if (t.toId === MYSTERY_ISLAND_ID) continue; // V17.9 : une flotte vers l'île = un seul bandeau, celui du phare 🗼
    const key = `incoming:${t.kind}:${t.id}`;
    if (seen.has(key)) continue;
    out.push({ key, kind: 'attack', tone: 'bad', icon: t.kind === 'convoy' ? '⛵' : '⚔',
      text: `${t.kind === 'convoy' ? 'Flotte' : 'Armée'} de ${names.nation(t.nationId)} en route vers ${names.province(t.toId)} · arrivée le ${dateText(t.arriveDay)}`,
      short: `${names.nation(t.nationId)} → ${names.province(t.toId)}`, // V18.4 : notification d'une ligne (le message entier : appui ou Journal)
      action: { type: 'unit', kind: t.kind, id: t.id } });
  }
  return out;
}
/** Propositions reçues (alliance, cessez-le-feu) : un bandeau par proposition, une fois. */
export function proposalBanners(proposals, names, seen = new Set()) {
  return (proposals || []).map(p => ({ p, key: `proposal:${p.from}:${p.action}:${p.turn}` })).filter(x => !seen.has(x.key)).map(({ p, key }) => ({
    key, kind: 'proposal', tone: 'info', icon: p.action === 'alliance' ? '🤝' : '🕊',
    text: `${names.nation(p.from)} vous propose ${p.action === 'alliance' ? 'une alliance' : 'un cessez-le-feu'} · touchez pour répondre`,
    short: `${names.nation(p.from)} propose ${p.action === 'alliance' ? 'une alliance' : 'un cessez-le-feu'}`,
    action: { type: 'proposal', from: p.from }
  }));
}
/**
 * Durée d'affichage d'une notification (ms de temps réel) : ensuite elle se range dans le Journal (« À décider » s'il faut répondre).
 * V18.2 (bêta de Jack du 11/12/2026 : « les messages en temps réel prennent presque la moitié de l'écran ») : petites
 * notifications d'une ligne dans le coin, qui disparaissent seules (7 s au lieu de 9) ; un appui ouvre le message complet.
 */
export const BANNER_MS = 7000;
/** V18.2 : au plus NOTE_MAX notifications empilées à l'écran (les plus récentes). V18.4 (bêta de Jack du 12/12/2026 :
 *  « on ne voit plus la carte ») : 2 au lieu de 3, plus étroites, contre le bord droit. */
export const NOTE_MAX = 2;
export const visibleBanners = (list, now, max = NOTE_MAX) => (list || []).filter(b => !b.dismissed && now - b.at < BANNER_MS).slice(-max);
/** V18.2 : bouton de la fenêtre « message complet » d'une notification (null : aucun, le message se suffit). */
export function noteActionLabel(action) {
  switch (action?.type) {
    case 'province': return 'Voir sur la carte';
    case 'battle': return 'Voir la bataille';
    case 'capital': return 'Voir le butin';
    case 'balloon': return 'Décider';
    case 'proposal': return 'Répondre';
    case 'food': return 'Voir les vivres';
    case 'unit': return 'Voir les troupes';
    case 'sea': return 'Voir le détail';
    default: return null;
  }
}

/**
 * Textes du journal écrits pour le tour par tour (moteur, journal.js) relus en temps réel : les durées de convoi sont déjà en
 * jours dans le moteur (stage / turns), les délais « en tours » sont des périodes de 30 jours, les revenus un récapitulatif
 * mensuel. Rien n'est changé dans le moteur : seulement les mots affichés.
 */
export function realtimeText(text) {
  return String(text ?? '')
    .replace(/(\d+) tours? en mer/g, '$1 jours en mer')
    .replace(/\((\d+) tours?\)/g, '($1 jours)')
    .replace(/(\d+) unités, (\d+) tours\)/g, '$1 unités, $2 jours)')
    .replace(/Revenus du tour/g, 'Revenus du mois')
    .replace(/à chaque tour/g, 'sur leurs revenus')
    .replace(/\(à partir du prochain tour\)/g, '(dans les 30 prochains jours)')
    .replace(/pour ce tour/g, 'pour l’instant').replace(/ce tour-ci/g, 'aujourd’hui')
    .replace(/il y a (\d+) tours?/g, (_, n) => `il y a environ ${Number(n) * R.daysPerPeriod} jours`)
    .replace(/\b([Aa])u tour (\d+)/g, (_, a, n) => `${a === 'A' ? 'E' : 'e'}n ${formatDate((Number(n) - 1) * R.daysPerPeriod + 1).replace(/^\S+ /, '')}`)
    .replace(/prochain tour/g, 'mois prochain')
    // Ordres immédiats en temps réel (diplomatie, messages) et rythmes « par tour » devenus « par mois ».
    .replace(/à l’inter-tour/g, 'immédiatement').replace(/au début (?:du prochain|de l’)inter-tour/g, 'immédiatement')
    .replace(/(?:dans )?le même tour/g, 'le même jour')
    .replace(/ajoutée? aux ordres du tour/g, 'donnée : elle part tout de suite')
    .replace(/Elle s’applique à la fin du tour/g, 'Elle s’applique tout de suite')
    .replace(/([Rr])éponse à la fin du tour/g, '$1éponse à sa prochaine décision (10 jours au plus)')
    .replace(/répond à la fin du tour/g, 'répond à sa prochaine décision (10 jours au plus)') // V18.0.1 : demande d'aide (parcours Chrome)
    .replace(/(partira|part) à la fin du tour/g, '$1 à la fin du mois de jeu')
    .replace(/(\d+(?:,\d+)?) or par tour/g, (_, n) => `${String(Math.round(Number(n.replace(',', '.')) * R.daysPerPeriod / R.incomeDays * 10) / 10).replace('.', ',')} or par mois`)
    .replace(/plus de (\d+) tours/g, (_, n) => `plus de ${Number(n) * R.daysPerPeriod} jours`)
    .replace(/\bce tour\b/g, 'ce mois-ci')
    // Reste : un délai « en tours » du moteur est une période de 30 jours.
    .replace(/(\d+) tours?\b/g, (_, n) => `${Number(n) * R.daysPerPeriod} jours`);
}

// --- Message d'événement (en haut au centre) ------------------------------------------------------------------------
/** Dernier fait marquant connu du joueur ; à défaut, une consigne. `paused` : rappel de la pause. */
export function tickerText(state, me, { paused = false, mine = 0, coming = 0, battle = '', chatter = ECHANGES.chatter } = {}) {
  // V17.10.2 : texte court (bandeau de 2 lignes sur téléphone en paysage) ; `open` = ce que le toucher du bandeau ouvre.
  if (paused) return { icon: '⏸', text: 'En pause — touchez ▶ pour reprendre', open: 'journal' };
  if (battle) return { icon: '⚔', text: battle };
  if (coming) return { icon: '⚠', text: `${coming} armée${coming > 1 ? 's' : ''} étrangère${coming > 1 ? 's' : ''} en route vers vos provinces` };
  // Temps réel : le journal permanent se remplit chaque jour (le récapitulatif « Récent » du moteur, lui, une fois par période).
  // V19.3 : blabla masqué (ECHANGES.chatter) — le bandeau ne cite jamais un message du fil public.
  const shown = list => visibleJournalEntries(list, { chatter });
  const last = state.mode === 'realtime' ? shown(state.chronicle || []).at(-1) : shown(state.turnJournal || [])[0];
  if (last?.text) return { icon: '📜', text: realtimeText(String(last.text).split('\n')[0]), open: last.category === 'talk' ? 'talk' : 'journal' };
  if (mine) return { icon: '⚔', text: `${mine} troupe${mine > 1 ? 's' : ''} en route · touchez la date pour les voir ou les rappeler` };
  return { icon: '🧭', text: 'Touchez une de vos provinces pour donner un ordre : il part tout de suite.' };
}

/**
 * V17.18.1 (bêta de Jack : « une demande d'action ne marche pas, je dois retourner sur la carte et recommencer ») : en temps
 * réel, carte et fiche de province étaient redessinées à chaque jour (toutes les secondes, ou ½ s en ×2). Un toucher qui
 * tombait sur ce redessin perdait son bouton (« Recruter », « Confirmer », une province…) entre le doigt posé et le doigt
 * levé : aucun clic. Le redessin quotidien attend donc que le doigt soit levé (et le clic qui suit : `settleMs`), sans jamais
 * attendre plus de `maxHoldMs` (doigt « fantôme » jamais levé : on redessine quand même).
 * `press` = { down: nombre de doigts posés, lastDown, lastUp } (horodatages en ms) ; renvoie true si l'on peut redessiner.
 */
export const PRESS_GUARD = Object.freeze({ settleMs: 180, maxHoldMs: 2500 });
export function refreshAllowed(press, now, guard = PRESS_GUARD) {
  const down = Number(press?.down) || 0, lastDown = Number(press?.lastDown) || 0, lastUp = Number(press?.lastUp) || 0;
  if (down > 0) return now - lastDown >= guard.maxHoldMs;
  return now - lastUp >= guard.settleMs;
}

/**
 * V17.19 (Jack, 01/12/2026) : compte à rebours du renvoi des troupes après une rupture d'alliance sans guerre. `graces` :
 * stationGraces(state, joueur) ; `speed` : vitesse de l'horloge (1 ou 2). Une ligne par ex-allié, en secondes réelles.
 */
export function graceRows(graces, names, provinceName, speed = 1) {
  return (graces || []).map(g => {
    const sec = Math.ceil(g.daysLeft / (speed === 2 ? 2 : 1)), when = sec > 0 ? `dans ${sec} s` : 'dans un instant';
    const where = (g.provinceIds || []).map(provinceName).join(', ');
    const text = g.mine
      ? `Alliance rompue avec ${names(g.other)} : vos ${g.amount} troupes à ${where} rentrent ${when}. Touchez pour déclarer la guerre (elles attaqueraient sur place).`
      : `Alliance rompue avec ${names(g.other)} : ses ${g.amount} troupes à ${where} quittent vos terres ${when}. Touchez pour déclarer la guerre (elles attaqueraient sur place).`;
    return { key: `grace:${g.nationId}:${g.host}`, other: g.other, seconds: Math.max(0, sec), text };
  });
}

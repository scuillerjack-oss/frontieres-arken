// V17.5b — Personnalités plus vivantes et moins prévisibles (demande de Jack, 19-20/11/2026). Module pur, déterministe :
// tout aléa vient de la graine de la partie (chance de leaders.js), jamais du hasard du navigateur. Ne sert qu'en temps réel.
//
//  - Tempérament : chaque dirigeant tire, à la graine, de petites variations de ses seuils (marges d'attaque, délais,
//    rapports de force) : ±RULES.realtime.ai.personality.jitter. Deux parties ne se ressemblent pas.
//  - Choix pondérés : une cible n'est pas « la plus faible » à coup sûr ; elle est tirée au sort, les plus faibles et les
//    plus proches ayant plus de chances (`weightedPick`). Le tirage change de période en période.
//  - Menace publique (`publicMenace`) : ce que tout le monde voit (agressions récentes, Conquérant démasqué), jamais le
//    caractère caché d'un dirigeant. Le Traître s'en sert de prétexte.
//  - V17.17 (Jack, 30/11/2026) : « belliqueux » (`warmonger`) — une nation en guerre contre au moins deux autres qu'elle a
//    attaquées (en même temps, ou l'une après l'autre dans l'année) : le Héros intervient contre elle, joueur compris.
//    « Extrêmement dangereuse » (`dangerousNation`) — une nation qui tient l'équivalent de 2 nations conquises : le Bâtisseur
//    cherche des alliés pour la contrer.
import { scaledProvinces } from '../map-scale.js';
import { RULES } from '../constants.js';
import { aliveNations, atWar, chance, recentAggressions } from '../leaders.js';

const P = () => RULES.realtime.ai.personality;

/** Valeur `base` variée de ±spread (à la graine) pour ce dirigeant et cette clé : la même pendant toute la partie. */
export function temper(state, nationId, key, base, spread = P().jitter) {
  return base * (1 + (chance(state, 'temper', nationId, key) * 2 - 1) * spread);
}
/** Entier tiré entre lo et hi (inclus), à la graine, pour ce dirigeant et ces clés. */
export function between(state, [lo, hi], ...keys) {
  return lo + Math.floor(chance(state, 'between', ...keys) * (hi - lo + 1));
}
/** Tirage pondéré dans [{ id, w }] (w > 0), à la graine et aux clés ; null si la liste est vide. */
export function weightedPick(state, items, ...keys) {
  const list = items.filter(x => x.w > 0).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const total = list.reduce((n, x) => n + x.w, 0);
  if (!total) return null;
  let r = chance(state, 'pick', ...keys) * total;
  for (const x of list) { r -= x.w; if (r < 0) return x.id; }
  return list.at(-1).id;
}
/**
 * La nation qui menace Arken aux yeux de `viewer`, d'après ce qui est PUBLIC : un Conquérant démasqué, ou la nation qui a
 * agressé le plus de victimes différentes récemment (au moins `menaceVictims`). Jamais `viewer` lui-même. null sinon.
 */
export function publicMenace(state, viewer) {
  const cfg = P().heros, alive = new Set(aliveNations(state));
  const revealed = [...alive].filter(id => id !== viewer && state.leaders?.[id]?.revealed && state.leaders[id].archetype === 'conquerant').sort();
  if (revealed.length) return revealed[0];
  const victims = {};
  for (const a of recentAggressions(state, cfg.menaceMemory)) if (a.attacker !== viewer && alive.has(a.attacker)) (victims[a.attacker] ||= new Set()).add(a.victim);
  const ranked = Object.entries(victims).filter(([, v]) => v.size >= cfg.menaceVictims).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
  return ranked[0]?.[0] || null;
}
/**
 * V17.17 — Victimes d'agression de chaque nation vivante (hors `viewer`) : les nations qu'elle a attaquées dans les
 * `warMemory` dernières périodes (l'une après l'autre), et celles qu'elle a attaquées plus tôt et qu'elle combat encore (en
 * même temps). Une riposte (guerre « justifiée », défense, aide à un allié) n'est jamais une agression : le Héros qui
 * intervient ne devient pas lui-même belliqueux. Seulement ce qui est public.
 */
export function aggressorVictims(state, viewer = null) {
  const cfg = P().heros, alive = new Set(aliveNations(state)), out = {};
  for (const a of state.ai?.aggressions || []) {
    if (a.attacker === viewer || !alive.has(a.attacker) || !alive.has(a.victim) || a.attacker === a.victim) continue;
    if (a.turn >= state.turn - cfg.warMemory || atWar(state, a.attacker, a.victim)) (out[a.attacker] ||= new Set()).add(a.victim);
  }
  return out;
}
/** V17.17 — La nation belliqueuse (au moins `warVictims` victimes, la plus belliqueuse d'abord), jamais `viewer`, sinon null. */
export function warmonger(state, viewer) {
  const ranked = Object.entries(aggressorVictims(state, viewer)).filter(([, v]) => v.size >= P().heros.warVictims)
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
  return ranked[0]?.[0] || null;
}
const provinceCount = (state, id) => Object.values(state.provinces || {}).filter(p => p.ownerId === id).length;
/**
 * V17.17 — La nation « extrêmement dangereuse » aux yeux de `viewer` : celle qui tient au moins `dangerProvinces` provinces
 * (l'équivalent de 2 nations conquises en plus des siennes ; la carte compte 4 provinces par nation), la plus grande
 * d'abord. Public (qui possède quoi). Jamais `viewer`, joueur compris.
 */
export function dangerousNation(state, viewer) {
  const min = scaledProvinces(state, P().batisseur.dangerProvinces);
  const ranked = aliveNations(state).filter(id => id !== viewer).map(id => [id, provinceCount(state, id)]).filter(([, n]) => n >= min)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return ranked[0]?.[0] || null;
}

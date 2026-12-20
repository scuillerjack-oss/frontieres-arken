// V19.4 — Fiche « Troupes » ouverte en touchant la pastille de troupes d'une province (docs/V19.4-cahier-des-charges.md).
// Bêta de Jack du 15/12/2026 : « En temps réel on n'a pas le temps : les PV et la puissance d'attaque sont trop petits ».
// Module PUR (aucun DOM) : ce que la fiche affiche, du point de vue de `viewer`, en respectant la vision (docs/V13-vision.md) :
// rien de caché ne fuite (troupes hors de vue ou retranchées : « inconnues » ; garnison barbare : arrondie, comme sa pastille).
import { provinceIntel } from '../domain/vision.js';
import { regimentStats, legacyForce, mergeForce, emptyForce, COMBAT_TYPES } from '../domain/combat.js';
import { navalBonusFactor } from '../domain/boosts.js';
import { isBarbarianProvince } from '../domain/barbarians.js';
import { provinceTroopBreakdown } from './vision-view.js';

export const TROOP_NAMES = Object.freeze({ infantry: ['fantassin', 'fantassins'], cavalry: ['cavalier', 'cavaliers'], armor: ['blindé', 'blindés'],
  artillery: ['artilleur', 'artilleurs'], warship: ['navire', 'navires'] });
const plural = (k, n) => TROOP_NAMES[k][n > 1 ? 1 : 0];
const roundTo = (n, step) => Math.max(step, Math.round(n / step) * step);
/** Nombre lisible à la française (1 234 → « 1 234 »). */
export const frNumber = n => Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/ /g, ' ');

/** Lignes par type (nombre, PV, PV max, dégâts par assaut) et total d'une force. */
export function forceLines(force, { warshipFactor = 1 } = {}) {
  const rows = COMBAT_TYPES.filter(k => force.units[k] > 0).map(k => {
    const f = emptyForce(); f.units[k] = force.units[k]; f.wounds[k] = force.wounds[k];
    const s = regimentStats(f, { warshipFactor });
    return { key: k, count: force.units[k], name: plural(k, force.units[k]), hp: s.hp, maxHp: s.maxHp, damage: s.damage };
  });
  const t = regimentStats(force, { warshipFactor });
  return { rows, total: { count: rows.reduce((n, r) => n + r.count, 0), hp: t.hp, maxHp: t.maxHp, damage: t.damage, wounded: t.maxHp - t.hp } };
}
const composition = f => COMBAT_TYPES.filter(k => f.units[k] > 0).map(k => `${f.units[k]} ${plural(k, f.units[k])}`).join(' · ');

/**
 * @returns {{ provinceId, kind:'own'|'ally'|'enemy'|'neutral'|'barbarian', known:boolean, approx:boolean, note:string,
 *   ownerId, rows:Array<{key,count,name,hp,maxHp,damage}>, total:{count,hp,maxHp,damage,wounded},
 *   free:number, leaving:number, departures:Array, allies:Array<{nationId,count,text}>, mine:null|{count,text,rows,total} }}
 *   kind      : à qui est la province (vue du joueur) ;
 *   rows/total: la garnison du propriétaire (chez soi : vos troupes ; chez un allié : les siennes ; ailleurs : ce qui est vu) ;
 *   free      : chez soi, troupes libres de partir ; leaving : engagées dans un départ à venir (➜) ;
 *   allies    : renforts d'autres nations stationnés là (🤝), chez soi ou chez un allié ;
 *   mine      : vos troupes stationnées chez un allié (petite pastille verte).
 */
export function troopSheetView(state, map, provinceId, viewer = state.playerNationId) {
  const p = state.provinces?.[provinceId];
  const empty = { rows: [], total: { count: 0, hp: 0, maxHp: 0, damage: 0, wounded: 0 } };
  const base = { provinceId, ownerId: p?.ownerId ?? null, known: false, approx: false, note: '', free: 0, leaving: 0, departures: [], allies: [], mine: null, ...empty };
  if (!p) return { ...base, kind: 'neutral' };
  if (isBarbarianProvince(state, provinceId)) {
    // Garnison barbare : toujours visible, mais arrondie (comme la pastille « ≈ » et la fiche barbare) — jamais l'effectif exact.
    const f = legacyForce({ units: p.units }), lines = forceLines(f);
    const rows = lines.rows.map(r => ({ ...r, count: roundTo(r.count, 5), hp: roundTo(r.hp, 50), maxHp: roundTo(r.maxHp, 50), damage: roundTo(r.damage, 10) }));
    rows.forEach(r => { r.name = plural(r.key, r.count); });
    return { ...base, kind: 'barbarian', known: true, approx: true, rows,
      total: { count: rows.reduce((n, r) => n + r.count, 0), hp: roundTo(lines.total.hp, 50), maxHp: roundTo(lines.total.maxHp, 50), damage: roundTo(lines.total.damage, 10), wounded: 0 } };
  }
  const intel = provinceIntel(state, map, viewer, provinceId);
  const kind = p.ownerId === viewer ? 'own' : intel?.friendly ? 'ally' : p.ownerId == null ? 'neutral' : 'enemy';
  if (!intel?.troopsKnown) return { ...base, kind,
    note: intel?.entrenched ? 'Troupes retranchées dans la forteresse : effectif inconnu' : 'Hors de vue : aucune de vos troupes (ou de vos alliés) dans une province voisine par la terre' };
  const factor = navalBonusFactor(state, p.ownerId), garrison = intel.force;
  const stationed = (state.stationed || []).filter(e => e.provinceId === provinceId);
  const others = stationed.filter(e => e.nationId !== viewer && e.nationId !== p.ownerId);
  const mineE = stationed.filter(e => e.nationId === viewer && p.ownerId !== viewer);
  if (kind === 'enemy' || kind === 'neutral') {
    // Chez un étranger visible : ses renforts stationnés défendent aussi (même total que la fiche de province, V13.4).
    const force = others.reduce((f, e) => mergeForce(f, legacyForce(e)), garrison);
    return { ...base, kind, known: true, ...forceLines(force, { warshipFactor: factor }),
      allies: others.map(e => ({ nationId: e.nationId, count: forceLines(legacyForce(e)).total.count, text: composition(legacyForce(e)) })) };
  }
  const own = forceLines(garrison, { warshipFactor: factor });
  const t = provinceTroopBreakdown(state, provinceId, viewer);
  const allies = others.map(e => ({ nationId: e.nationId, count: forceLines(legacyForce(e)).total.count, text: composition(legacyForce(e)) }));
  let mine = null;
  if (mineE.length) {
    const f = mineE.reduce((acc, e) => mergeForce(acc, legacyForce(e)), emptyForce()), l = forceLines(f, { warshipFactor: navalBonusFactor(state, viewer) });
    mine = { count: l.total.count, text: composition(f), ...l };
  }
  return { ...base, kind, known: true, ...own, free: kind === 'own' ? t.free : (mine ? t.free : 0), leaving: t.leaving, departures: t.departures, allies, mine };
}

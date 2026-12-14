// V13 — Affichage de la vision (brouillard de guerre) et des PV lisibles. Règles : docs/V13-vision.md.
import { provinceIntel, visibleProvinces } from '../domain/vision.js';
import { regimentText, regimentStats, mergeForce, legacyForce } from '../domain/combat.js';
import { navalBonusFactor } from '../domain/boosts.js';
import { LAND_UNIT_TYPES } from '../domain/constants.js';
import { availableForces } from '../domain/engine/orders.js';

const SHORT = { infantry: ['fantassin', 'fantassins'], cavalry: ['cavalier', 'cavaliers'], armor: ['blindé', 'blindés'], artillery: ['artilleur', 'artilleurs'], warship: ['navire', 'navires'] };

/**
 * Ce que la fiche de province affiche des troupes, du point de vue du joueur.
 * @returns {{ known:boolean, entrenched:boolean, visible:boolean, empty:boolean, wounded:boolean,
 *             text:string, composition:string, note:string }}
 *   text        : une seule ligne « Régiment : 344 PV · 52 dégâts par assaut » ou « Régiment : effectif inconnu » ;
 *   composition : effectifs en chiffres (« 200 fantassins · 6 blindés »), vide si inconnu ;
 *   note        : raison de l'inconnu (forteresse ou hors de vue).
 */
export function provinceTroopView(state, map, provinceId, nationId = state.playerNationId) {
  const intel = provinceIntel(state, map, nationId, provinceId);
  if (!intel) return { known: false, entrenched: false, visible: false, empty: false, wounded: false, text: regimentText(null), composition: '', note: '' };
  if (!intel.troopsKnown) return {
    known: false, entrenched: intel.entrenched, visible: intel.visible, empty: false, wounded: false, text: regimentText(null), composition: '',
    note: intel.entrenched ? 'Troupes retranchées dans la forteresse : effectif inconnu' : 'Hors de vue : aucune de vos troupes (ou de vos alliés) dans une province voisine par la terre'
  };
  // V13.4 (relecture) : chez une nation étrangère, les renforts de SES alliés stationnés là défendent aussi —
  // ils sont comptés dans le régiment affiché (sinon le joueur attaquerait en sous-estimant la garnison).
  const guests = intel.friendly ? [] : (state.stationed || []).filter(e => e.provinceId === provinceId && e.nationId !== nationId);
  const force = guests.reduce((f, e) => mergeForce(f, legacyForce(e)), intel.force);
  const regiment = guests.length ? regimentStats(force, { warshipFactor: navalBonusFactor(state, intel.ownerId) }) : intel.regiment;
  const counts = { ...force.units };
  const composition = Object.keys(SHORT).filter(k => counts[k] > 0).map(k => `${counts[k]} ${SHORT[k][counts[k] > 1 ? 1 : 0]}`).join(' · ');
  const empty = !composition;
  const allies = [...new Set(guests.map(e => e.nationId))];
  return { known: true, entrenched: false, visible: true, empty, wounded: regiment.wounded, text: empty ? 'Régiment : aucune troupe' : regimentText(regiment), composition, note: '',
    guests: allies, guestNote: allies.length ? `Dont renforts alliés stationnés : ${guests.map(e => `${Object.entries(e.units || {}
      ).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${SHORT[k]?.[n > 1 ? 1 : 0] || k}`).concat(e.warships ? [`${e.warships} navire${e.warships>1?'s':''}`] : []).join(' · ')}`).join(' ; ')}` : '' };
}

const forceCount = f => Object.values(f?.units || {}).reduce((n, x) => n + (Number(x) || 0), 0);
/**
 * V19.1.1 (bêta de Jack du 14/12/2026 : « on m'annonce 280 troupes alors que je n'en ai plus ») : ce que `viewer` a VRAIMENT
 * dans une province, séparé de ce qui appartient aux autres. Avant, la pastille verte « vos troupes » additionnait les renforts
 * alliés stationnés, et les troupes déjà engagées dans un ordre (groupe ⚑ qui attend son jour de départ) passaient pour libres.
 * @returns {{ mine:number, free:number, leaving:number, others:number, departures:Array<{ amount, departDay, toId, group }> }}
 *   mine     : ses troupes présentes (unités terrestres + navires), chez soi ou stationnées chez un allié ;
 *   free     : celles qu'il peut encore envoyer (= availableForces) ;
 *   leaving  : mine − free, engagées dans un ordre pas encore parti (départ différé d'un groupe ⚑, ordre du tour) ;
 *   others   : les troupes des autres nations présentes (garnison du propriétaire et renforts stationnés) ;
 *   departures : les ordres en question (nombre de troupes, jour de départ, destination, groupe).
 */
export function provinceTroopBreakdown(state, provinceId, viewer = state.playerNationId) {
  const p = state.provinces?.[provinceId];
  if (!p) return { mine: 0, free: 0, leaving: 0, others: 0, departures: [] };
  const owner = p.ownerId === viewer && viewer != null;
  const ownStationed = (state.stationed || []).filter(e => e.provinceId === provinceId && e.nationId === viewer).reduce((n, e) => n + forceCount(legacyForce(e)), 0);
  const othersStationed = (state.stationed || []).filter(e => e.provinceId === provinceId && e.nationId !== viewer).reduce((n, e) => n + forceCount(legacyForce(e)), 0);
  const garrison = LAND_UNIT_TYPES.reduce((n, k) => n + (Number(p.units?.[k]) || 0), 0) + (Number(p.warships) || 0);
  // Chez soi : la garnison est à soi ; chez un allié : seules ses troupes stationnées le sont.
  const base = owner ? garrison : ownStationed, avail = availableForces(state, provinceId, viewer);
  const freeBase = Math.min(base, Object.values(avail).reduce((n, x) => n + (Number(x) || 0), 0));
  const mine = owner ? garrison + ownStationed : ownStationed, free = owner ? freeBase + ownStationed : freeBase;
  const departures = mine ? (state.orders || []).filter(o => (o.kind === 'move' || o.kind === 'bombard') && o.status === 'pending' && o.fromId === provinceId && o.nationId === viewer)
    .map(o => ({ amount: LAND_UNIT_TYPES.reduce((n, k) => n + (Number(o.units?.[k]) || 0), 0) + (Number(o.warships) || 0), departDay: Number.isFinite(o.departDay) ? o.departDay : null,
      toId: o.finalId || o.toId, group: o.group || null, kind: o.kind })).filter(d => d.amount > 0) : [];
  return { mine, free, leaving: mine - free, others: (owner ? 0 : garrison) + othersStationed, departures };
}

/**
 * V19.1.1 : ligne de la fiche d'une de ses provinces quand des troupes y sont engagées dans un départ à venir (sinon '').
 * « ➜ 200 troupes partent le 21 janvier 2027 vers Brumefange (groupe ⚑) · elles défendent la province d'ici là · libres ici : 80 ».
 * `names.province(id)`, `when(day)` (date lisible) ; `breakdown` = provinceTroopBreakdown.
 */
export function departuresText(breakdown, names, when) {
  if (!breakdown?.leaving) return '';
  const plural = n => `${n} troupe${n > 1 ? 's' : ''}`;
  const parts = breakdown.departures.map(d => `${plural(d.amount)} ${d.kind === 'bombard' ? 'au bombardement depuis le port' : `${Number.isFinite(d.departDay) ? `partent le ${when(d.departDay)}` : 'partent'} vers ${names.province(d.toId)}${d.group ? ' (groupe ⚑)' : ''}`}`);
  return `➜ ${parts.join(' ; ') || `${plural(breakdown.leaving)} en partance`} · elles défendent la province d’ici là · libres ici : ${breakdown.free}`;
}

/** Ensemble des provinces dont le joueur voit les troupes (pour les icônes de la carte). */
export function knownTroopProvinces(state, map, nationId = state.playerNationId) {
  const seen = visibleProvinces(state, map, nationId);
  return new Set(map.provinces.map(d => d.id).filter(id => provinceIntel(state, map, nationId, id, seen)?.troopsKnown));
}

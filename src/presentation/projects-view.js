// V19.4 (bêta de Jack du 20/12/2026) : « Quand des troupes sont en train d'être recrutées, que ça dure 30 jours ou 60 jours, il
// faudrait que ce soit noté quand on clique sur la province ; pareil quand il y a une construction en cours. »
// Module PUR (aucun DOM) : ce qui est EN COURS dans une province pour une nation — recrutements (type, quantité, jours restants
// sur la durée totale), constructions (bâtiment, niveau visé, jours restants), ballon — lu dans la file de production du moteur
// (state.productionQueue) et dans les commandes du jour pas encore mises en chantier (state.orders, statut 'pending').
import { RULES } from '../domain/constants.js';
import { projectDuration } from '../domain/engine/production.js';

const UNIT_NAMES = { infantry: ['fantassin', 'fantassins'], cavalry: ['cavalier', 'cavaliers'], armor: ['blindé', 'blindés'], artillery: ['artilleur', 'artilleurs'], warship: ['navire de guerre', 'navires de guerre'] };
export const BUILDING_LABELS = { bank: 'Banque', factory: 'Usine', fort: 'Forteresse', port: 'Port', farm: 'Ferme' };
const LEVELED = new Set(['fort', 'farm']); // bâtiments qui se cumulent (niveau 1, 2, 3…)

/**
 * @returns {Array<{ kind:'unit'|'building'|'balloon', type, amount, label, daysLeft:number|null, total:number|null, started:boolean, suspended:boolean, text }>}
 *   text : une ligne prête à afficher (« ⏳ 40 fantassins en formation : encore 12 j sur 30 »). Jours en temps réel, tours sinon.
 */
export function provinceProjects(state, provinceId, nationId = state.playerNationId) {
  const rt = state.mode === 'realtime', unit = n => rt ? `${n} j` : `${n} tour${n > 1 ? 's' : ''}`;
  const p = state.provinces?.[provinceId];
  const levelOf = type => (Number(p?.buildings?.[type]) || 0);
  const out = [];
  const queued = (state.productionQueue || []).filter(q => q.provinceId === provinceId && q.nationId === nationId);
  const pending = (state.orders || []).filter(o => o.status === 'pending' && o.provinceId === provinceId && o.nationId === nationId && (o.kind === 'recruitment' || o.kind === 'construction' || o.kind === 'balloon-build'));
  const items = [
    ...queued.map(q => ({ kind: q.kind, type: q.type, amount: q.amount || 1, daysLeft: Math.max(0, Number(q.remaining) || 0), started: true, suspended: Boolean(q.suspended),
      total: Math.max(Number(q.remaining) || 0, projectDuration(state, { duration: q.kind === 'building' ? RULES.buildings[q.type]?.turns || 1 : RULES.units[q.type]?.turns || 1 }, q.kind, q.type)) })),
    ...pending.map(o => { const kind = o.kind === 'construction' ? 'building' : o.kind === 'balloon-build' ? 'balloon' : 'unit', type = kind === 'balloon' ? 'balloon' : o.type;
      const total = projectDuration(state, o, kind, type); return { kind, type, amount: o.amount || 1, daysLeft: total, total, started: false, suspended: false }; })
  ];
  // niveaux visés : chaque chantier du même bâtiment ajoute un niveau (forteresse 2 puis 3…)
  const nextLevel = {};
  for (const it of items.sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0))) {
    let label, icon;
    if (it.kind === 'unit') { label = `${it.amount} ${UNIT_NAMES[it.type]?.[it.amount > 1 ? 1 : 0] || it.type}`; icon = '⏳'; }
    else if (it.kind === 'balloon') { label = 'Ballon d’observation'; icon = '🎈'; }
    else { nextLevel[it.type] = (nextLevel[it.type] ?? levelOf(it.type)) + 1; it.level = nextLevel[it.type];
      label = `${BUILDING_LABELS[it.type] || it.type}${LEVELED.has(it.type) ? ` niveau ${it.level}` : ''}`; icon = '🏗'; }
    const what = it.kind === 'unit' ? `${label} en formation` : `${label} en construction`;
    const when = it.started ? `encore ${unit(it.daysLeft)} sur ${unit(it.total)}` : `commandé, démarre au prochain ${rt ? 'jour' : 'tour'} (${unit(it.total)})`;
    out.push({ ...it, label, text: `${icon} ${what} : ${when}${it.suspended ? ' · suspendu pendant la bataille' : ''}` });
  }
  return out;
}

/** Pastille HTML de la fiche (vide s'il n'y a rien en cours). `cls` permet de filtrer (fiche Troupes : recrutements seulement). */
export function projectsChipsHtml(projects) {
  if (!projects.length) return '';
  return `<span class="info-chip projects-chip" data-projects><b>En cours</b>${projects.map(x => `<span class="project-line" data-project="${x.kind}:${x.type}">${x.text}${x.total ? `<i class="project-bar"><i style="width:${Math.round(100 * (1 - (x.daysLeft || 0) / x.total))}%"></i></i>` : ''}</span>`).join('')}</span>`;
}

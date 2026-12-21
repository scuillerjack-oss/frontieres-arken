// V19.4 (bêta de Jack du 20/12/2026) : « parfois ça met mission réussie mais on n'a pas l'affichage des missions possibles ou
// des missions en cours ; il faudrait un petit logo mission, comme le petit logo Journal : on clique dessus, on voit les 5
// missions. » Module PUR (aucun DOM) : contenu de la fenêtre « 🎯 Missions », lu dans missionStatus (domain/profile.js).
// Les missions sont celles DU JOUR (5, nouvelles à minuit) : la progression compte sur toutes les parties de la journée.
import { missionStatus, DAILY_REWARD_TOKENS } from '../domain/profile.js';

const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** État lisible d'une mission : 'done' (réussie), 'progress' (en cours), 'todo' (à faire). */
export const missionState = m => m.done ? 'done' : m.progress > 0 ? 'progress' : 'todo';
export const MISSION_STATE_TEXT = Object.freeze({ done: '✔ Réussie', progress: '◐ En cours', todo: '○ À faire' });

/** Résumé pour le bouton (« 2/5 »). */
export function missionsBadge(profile, date) { const s = missionStatus(profile, date); return { done: s.done, total: s.total, text: `${s.done}/${s.total}` }; }

/** Fenêtre « Missions » : les 5 missions du jour, leur état, leur progression, et la récompense. */
export function missionsPanelHtml(profile, date) {
  const s = missionStatus(profile, date);
  const rows = s.missions.map(m => {
    const st = missionState(m);
    return `<div class="mission mission-${st}${m.ad ? ' ad' : ''}" data-mission="${m.id}" data-mission-state="${st}"><span class="mission-main"><b>${esc(m.label)}</b>`
      + `<span class="mission-bar"><i style="width:${Math.round(100 * m.progress / m.target)}%"></i></span></span>`
      + `<span class="mission-side"><span class="mission-state">${MISSION_STATE_TEXT[st]}</span><span class="mission-count">${m.progress}/${m.target}</span></span></div>`;
  }).join('');
  const reward = s.rewarded ? `Jeton du jour reçu ✔` : `${s.total}/${s.total} réussies = +${DAILY_REWARD_TOKENS} jeton d’atout`;
  return `<p class="missions-summary"><b>${s.done}/${s.total} réussies</b> · ${reward}</p><div class="mission-list">${rows}</div>`
    + '<p class="v12-note">Missions du jour : elles comptent sur toutes tes parties de la journée et changent à minuit. La mission publicité (facultative) se fait dans ✦ Atouts.</p>';
}

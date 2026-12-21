// V19.4 (bêta de Jack du 20/12/2026) : « parfois ça met mission réussie mais on n'a pas l'affichage des missions possibles ou
// des missions en cours ; il faudrait un petit logo mission, comme le petit logo Journal : on clique dessus, on voit les 5
// missions. » Module PUR (aucun DOM) : contenu de la fenêtre « 🎯 Missions », lu dans missionStatus (domain/profile.js).
// V21 : les missions sont celles DE LA PARTIE (5, nouvelles à chaque partie), plus journalières.
import { missionStatus, GAME_REWARD_TOKENS, DAILY_LIMIT_TEXT } from '../domain/profile.js';

const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** État lisible d'une mission : 'done' (réussie), 'progress' (en cours), 'todo' (à faire). */
/** V21.0.1 : fin du message « Mission accomplie » (jetons gagnés, ou plafond du jour atteint). */
export const missionRewardSuffix = res => res?.tokens ? ` — 5/5 : +${res.tokens} jetons !` : res?.limited ? ` — 5/5 : ${DAILY_LIMIT_TEXT}` : '';
export const missionState = m => m.done ? 'done' : m.progress > 0 ? 'progress' : 'todo';
export const MISSION_STATE_TEXT = Object.freeze({ done: '✔ Réussie', progress: '◐ En cours', todo: '○ À faire' });

/** Résumé pour le bouton (« 2/5 »). */
export function missionsBadge(profile, gameId) { const s = missionStatus(profile, gameId); return { done: s.done, total: s.total, text: `${s.done}/${s.total}` }; }

/** Fenêtre « Missions » : les 5 missions de la partie, leur état, leur progression, et la récompense. */
export function missionsPanelHtml(profile, gameId) {
  const s = missionStatus(profile, gameId);
  if (!s.missions.length) return `<p class="missions-summary" data-no-game-missions>Lance une partie : elle aura ses 5 missions (+${GAME_REWARD_TOKENS} jetons si tu les réussis toutes).</p>`;
  const rows = s.missions.map(m => {
    const st = missionState(m);
    return `<div class="mission mission-${st}${m.ad ? ' ad' : ''}" data-mission="${m.id}" data-mission-state="${st}"><span class="mission-main"><b>${esc(m.label)}</b>`
      + `<span class="mission-bar"><i style="width:${Math.round(100 * m.progress / m.target)}%"></i></span></span>`
      + `<span class="mission-side"><span class="mission-state">${MISSION_STATE_TEXT[st]}</span><span class="mission-count">${m.progress}/${m.target}</span></span></div>`;
  }).join('');
  const reward = s.rewarded ? `Jetons de la partie reçus ✔` : s.limited ? `<span data-daily-limit>${DAILY_LIMIT_TEXT}</span>` : `${s.total}/${s.total} réussies = +${GAME_REWARD_TOKENS} jetons d’atout`;
  return `<p class="missions-summary"><b>${s.done}/${s.total} réussies</b> · ${reward}</p><div class="mission-list">${rows}</div>`
    + '<p class="v12-note">Missions de la partie : 5 par partie, nouvelles à chaque nouvelle partie. Jetons des missions : 2 parties récompensées par jour au plus. La mission publicité est facultative : une 🎁 regardée en entier, ou le bouton dans ✦ Atouts.</p>';
}

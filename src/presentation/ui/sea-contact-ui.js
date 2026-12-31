// Interface — V17.16 : rencontre en mer avec une nation NEUTRE (demande de Jack). Le moteur enregistre la rencontre
// (state.pendingSeaContacts, engine/convoys.js) et n'avance plus le temps ; ici, le jeu passe en pause et une fenêtre demande
// « ⚠ Attention, troupes détectées — Engager le combat ? ». « Engager le combat » déclare la guerre (règles existantes) et livre
// la bataille navale tout de suite ; « Laisser passer » : rien, les deux convois continuent. Une seule question par paire.
// V17.17 : après « Laisser passer », le dirigeant IA de l'autre convoi peut attaquer quand même (engine/convoys.js seaAmbushReason).

import { answerSeaContact, pendingSeaContacts, unitWord } from '../../domain/game-engine.js';
import { $, nation, province, toast } from './base.js';
import { save, state } from './session.js';

let onDone = null, shownId = null;
const de = name => /^[AEIOUYÉÈÊÎÏÔÖÛÜÀÂ]/i.test(name) ? `d’${name}` : `de ${name}`;

/** Texte de la fenêtre (exporté pour être lisible et vérifiable). */
export function seaContactHtml(c) {
  const who = nation(c.nationId).short;
  const ships = c.warships > 0 ? `, dont ${c.warships} navire${c.warships > 1 ? 's' : ''} de guerre` : ', sans navire de guerre';
  const notes = [
    // V19.0.1 (règle de Jack du 14/12/2026) : même sans navire de guerre, les troupes embarquées se battent entre elles.
    !c.warships && !c.myWarships ? 'Aucun des deux convois n’a de navire de guerre : ce sont les troupes embarquées qui se battraient, sans bonus pour personne.' : '',
    c.truce ? `Une trêve vous lie à ${who} : l’attaquer maintenant peut être vu comme une trahison.` : ''
  ].filter(Boolean).map(t => `<p class="help-intro">${t}</p>`).join('');
  return `<p>Un convoi ${de(who)} (≈ ${c.amount} ${unitWord(c.amount)}${ships}) croise le vôtre en mer, sur la route ${province(c.fromId).name} → ${province(c.toId).name}.</p>\
<p><b>Engager le combat ?</b> Engager déclare la guerre à ${who} et livre la bataille navale tout de suite. Laisser passer : vous ne tirez pas — mais son dirigeant peut décider d’attaquer quand même.</p>${notes}`;
}
/**
 * Ouvre la fenêtre de la première rencontre en attente (si elle n'est pas déjà ouverte). `done(result)` est appelé après la
 * réponse (pour reprendre le temps, sauvegarder, afficher les bandeaux). Renvoie true si une question est affichée.
 */
export function offerSeaContactIfDue(done) {
  const d = $('#seaContactDialog');
  if (!d || !state || state.mode !== 'realtime') return false;
  const [c] = pendingSeaContacts(state);
  if (!c) { if (d.open) d.close(); return false; }
  onDone = done;
  if (d.open && shownId === c.id) return true;
  shownId = c.id;
  $('#seaContactTitle').textContent = '⚠ Attention, troupes détectées';
  $('#seaContactBody').innerHTML = seaContactHtml(c);
  if (!d.open) d.showModal();
  return true;
}
function answer(engage) {
  const d = $('#seaContactDialog'), id = shownId, c = pendingSeaContacts(state).find(x => x.id === id) || {};
  shownId = null;
  const r = answerSeaContact(state, { contactId: id, engage });
  d.close();
  if (!r.ok) toast(r.error);
  // V17.17 : laissé passer, l'autre convoi peut attaquer quand même (le journal l'explique).
  else toast(engage ? (r.battles ? 'Guerre déclarée : combat en mer engagé' : 'Guerre déclarée (les convois se sont déjà éloignés)') : r.ambushed ? `⚔ Le convoi ${de(nation(c.nationId).short)} attaque quand même : bataille navale !` : 'Vous laissez passer le convoi');
  save();
  onDone?.(r);
}
export function installSeaContact() {
  $('#seaEngage')?.addEventListener('click', () => answer(true));
  $('#seaLetPass')?.addEventListener('click', () => answer(false));
  // Pas de fermeture par « retour » : c'est une décision (Engager le combat ou Laisser passer).
  $('#seaContactDialog')?.addEventListener('cancel', event => event.preventDefault());
}

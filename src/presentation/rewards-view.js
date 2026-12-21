// V21 — Fenêtre de choix de la pub récompensée 🎁 (docs/V21-modele-economique.md §3). Module PUR (aucun DOM) : HTML lu
// dans rewardOffer / rewardRefusal (domain/rewards.js). Le joueur choisit d'abord son bonus, puis regarde la pub ; le bonus
// ne vaut que pour la partie en cours.
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const months = days => `${Math.round(days / 30)} mois`;

/** Les quatre bonus proposés, dans l'ordre de la fenêtre. */
export function rewardCards(offer) {
  return [
    { kind: 'production', icon: '📈', title: `Production +${offer.production.pct} %`, text: `Revenus en or +${offer.production.pct} % pendant ${months(offer.production.days)} de jeu${offer.production.active ? ` (encore ${months(offer.production.active)} en cours : ça s’ajoute)` : ''}` },
    { kind: 'troops', icon: '⚔', title: `+${offer.troops.infantry} fantassins`, text: 'Livrés tout de suite à votre capitale (ou dans votre province la mieux gardée)' },
    { kind: 'gold', icon: '◉', title: `+${offer.gold} or`, text: 'Un mois de revenus, versé tout de suite au trésor' },
    { kind: 'building', icon: '⚒', title: 'Bâtiment gratuit', text: `Posé tout de suite, sans payer ni attendre (fiche Construire)${offer.building.stock ? ` · ${offer.building.stock} déjà en réserve` : ''}` }
  ];
}
/** Contenu de la fenêtre : un bouton par bonus (désactivé avec sa raison s'il n'est pas possible), et « Plus tard ». */
export function rewardChoicesHtml(offer, refusals = {}) {
  const cards = rewardCards(offer).map(c => {
    const why = refusals[c.kind];
    return `<button type="button" class="reward-card" data-reward="${c.kind}" ${why ? 'disabled' : ''}><span class="reward-icon" aria-hidden="true">${c.icon}</span>`
      + `<span><b>${esc(c.title)}</b><small>${esc(why || c.text)}</small></span></button>`;
  }).join('');
  return `<p class="gift-offer">Choisissez un bonus <b>pour cette partie</b>, puis regardez une courte publicité jusqu’au bout.</p>`
    + `<div class="reward-list">${cards}</div>`
    + '<p class="help-intro">Le temps du jeu s’arrête pendant la pub. Facultatif : « Plus tard » garde l’icône, et refuser ne déclenche jamais de pub. Prochain bonus : 5 min de jeu après celui-ci.</p>'
    + '<div class="confirm-actions"><button class="cancel" id="giftLater">Plus tard</button></div>';
}
/** Message affiché quand le bonus est versé. */
export function rewardDoneText(res) {
  if (res.kind === 'gold') return `🎁 +${res.gold} or ajoutés au trésor`;
  if (res.kind === 'production') return `🎁 Production +${res.pct} % pendant ${months(res.days)} de jeu`;
  if (res.kind === 'troops') return `🎁 +${res.infantry} fantassins livrés`;
  return `🎁 Bâtiment gratuit en réserve (${res.stock}) : touchez une province, Construire, « 🎁 Gratuit »`;
}

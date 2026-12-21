// V22 — Seuils « en nombre de provinces » à l'échelle de la carte. Module pur.
// Les seuils de l'IA et de la coalition (RULES.coalition, RULES.ai.finishProvinces, personnalités) sont écrits pour 4 provinces par
// nation au départ. Sur la super-carte (7 par nation, `state.provincesPerNation`), ils sont multipliés par 7 / 4 (arrondi) :
// sinon chaque nation déclencherait une coalition dès le premier jour. Absent (toutes les autres cartes) : seuils inchangés.
export const provinceScale = state => (Number(state?.provincesPerNation) || 4) / 4;
/** Un seuil écrit pour 4 provinces par nation, ramené à la carte de la partie (identique ailleurs). */
export const scaledProvinces = (state, n) => provinceScale(state) === 1 ? n : Math.round(n * provinceScale(state));

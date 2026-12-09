# FRONTIÈRES: ARKEN — liste des tâches

Mise à jour : 09/12/2026 (V18.1). Le jeu est en **temps réel** depuis la V17 (le tour par tour n'est plus jouable) ;
deux cartes depuis la V18 (les îles, le super-continent). Une session lancée par Jack passe avant cette liste. Quand un point
est fini, on le déplace dans « Fait » avec sa preuve. Toujours respecter `CLAUDE.md` : aucun changement de règle du jeu ni de
modèle économique sans demande de Jack.

## Reste à faire
1. **Version anglaise** du jeu, à la fin (consigne de Jack). Textes à traduire déjà listés dans les cahiers V17.19, V17.20,
   V18 et V18.0.1 (fenêtre de victoire en alliance, bilan de fin, jetons de victoire, aides, étapes du tutoriel).
2. **Avant toute publication** : réécrire les fiches Google Play (française puis anglaise : deux cartes, temps réel, 20 ans,
   victoire en alliance, jetons de victoire, plus de lignes maritimes) et mettre à jour la fiche de rentabilité
   (`docs/RENTABILITE-ARKEN.md`) avec les vrais chiffres disponibles.
3. **Sondage « version en ligne »** (multijoueur) : seulement quand le jeu aura quelques milliers de joueurs.
4. **Continents décoratifs « Terres inconnues »** : accessibles un jour (idée de Jack, non planifiée). Depuis la V18.1, les
   deux grands continents de la carte des îles forment le super-continent ; la carte du super-continent a ses propres
   « Terres inconnues ».
5. **MURPHY** (jeu du studio, code perdu chez ChatGPT) : reporté, hors de ce dépôt.

## Attend Jack
- Ranger les 4 secrets `PLAY_UPLOAD_*` (`docs/GUIDE-GOOGLE-PLAY-TEST-INTERNE.md`, partie A) : sans eux, aucun AAB.
- Bêta sur téléphone de la V18.1 : nouvelle forme du super-continent (fusion des « Terres inconnues », plus de Monts du
  Cœur), voisinages et bonus de position ; carte des îles sans lignes maritimes, jetons de victoire, rappel / redirection.
- Questions ouvertes (voir `docs/V18-cahier-des-charges.md`, section « V18.0.1 ») : victoire par domination ? (parties qui
  s'enlisent après 10 ans, aucune victoire en simulation).
- Play Console et AdMob, publication : décision de Jack.

## Fait (les plus récents d'abord)
- 09/12/2026 : V18.1 — nouvelle forme du super-continent (demande de Jack : « une pizza ») : fusion des deux « Terres
  inconnues », Monts du Cœur retirés, 1 à 3 voisines selon la géographie, bonus de position mesuré
  (`docs/V18.1-cahier-des-charges.md`).
- 07/12/2026 : V18.0.1 — campagne de contrôle (batteries îles + continent, 3 niveaux, trahisons, IA seules ; parcours
  Chrome mobile), corrections des relectures V17.18 / V17.20 / V18, jetons de victoire, lignes maritimes invisibles.
- 07/12/2026 : V18 fusionnée (PR #66) — deuxième carte, le super-continent.
- 07/12/2026 : V17.20 fusionnée (PR #65) — parties de 20 ans, victoire en alliance, bilan de fin.
- 01-02/12/2026 : V17.18, V17.18.1, V17.19 fusionnées (PR #62 à #64) — redirection des troupes, ⚑ groupé, voile noir,
  Facile simplifié, Traître, renvoi après rupture.
- Novembre 2026 : V17.0 à V17.17 — passage au temps réel (voir `docs/V17-cahier-des-charges.md`).
- 04/11/2026 : V15.5 fusionnée (Pull Request #26) ; 06/11/2026 : relecture indépendante de V15.1 à V15.5.

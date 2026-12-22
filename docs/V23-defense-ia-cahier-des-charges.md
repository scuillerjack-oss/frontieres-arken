# V23 — Défense de l'IA

Branche `v23-defense-ia`, version **23.0.0** (depuis main 852c46c, V22.0.1). Commune aux 3 cartes (îles, super-continent, super-carte).

## Problème (V22.0.1)
Un joueur « fonceur » (tout en infanterie, une seule masse, `tools/v18/fonceur.mjs`) finissait 1er dans **86 %** des parties de la
super-carte (objectif 35-50 %) : il avalait une nation voisine en ~4 mois dès la 1re année. Cause observée : l'IA gardait ses
troupes étalées, recrutait peu les 2 premières années, et ne renforçait une province attaquée que depuis UNE voisine directe,
à sa décision (tous les 10 jours) — `aiDefend`, commun aux 3 cartes.

## Décisions (choix de Claude, à valider par Jack)
Nouveau module pur `src/domain/realtime/ai-defense.js` (remplace l'`aiDefend` de la V17.5, réexporté par `ai-schedule.js`),
réglages `RULES.realtime.ai.defense` :
1. **Alerte le jour même** (`aiAlerts`, appelé chaque jour par `day.js` après la décision du jour) : une IA visée par une NOUVELLE
   armée hostile en route vers une de ses provinces réagit aussitôt (une fois par armée), sans attendre sa décision. L'armée est
   visible car elle marche vers sa propre province (même règle que le joueur).
2. **Renfort depuis plusieurs provinces** (`maxDonors` = 2), par le chemin le plus court (ordre « Aller jusqu'à » comme le joueur,
   `itineraryTree` / `queueRouteOrder`), les plus proches d'abord, seulement celles qui arrivent avant le dernier assaut. Chaque
   province qui donne garde de quoi tenir face à SES voisins hostiles ; la capitale garde sa garde (`capitalGuard`).
3. **Pas de sacrifice** : si, même tout rassemblé, la province tomberait largement (rapport < `hopeless` = 0,5), l'IA n'y envoie
   personne (sauf pour sa capitale) et garde ses troupes pour la suite.
4. **Menace massée à la frontière** (à la décision) : armée d'au moins `menaceMin` (100) fantassins équivalents, telle que l'IA la
   voit (brouillard : estimation prudente), d'une nation **dangereuse pour elle** (en guerre contre elle, ou qui a attaqué quelqu'un
   dans les 12 dernières périodes), que la province ne tiendrait pas → **regroupement** vers cette frontière (2 provinces menacées
   au plus par décision) et **recrues défensives** sur place.
5. **Recrues défensives** : infanterie (30 jours), seulement si elles sont livrées à temps, payées avec son or (au plus 70 % de l'or
   dépensable par décision, 10 lots au plus) et si les vivres suivent (production ≥ consommation prévue). Aussi pendant les 2
   premières années, hors de la fenêtre de recrutement ordinaire. **Aucun or gratuit, aucune vision en plus.**
6. **Intact** : caractères des dirigeants (attaques, alliances, trahisons du Traître, Conquérant, Bâtisseur : `engine/ai.js` non
   modifié), Barbares et Gardiens (la horde reste une menace pour `incomingThreat`), tutoriel V20 (contrôleurs « human », et
   `state.tutorialMode` vérifié), modèle économique V21 (aucun code d'interface ni de pub touché), tour par tour.

### Réglages essayés (sondes de 20 parties, fonceur, Normal — bruit ± 10 à 20 points)
| Réglage | Super-continent | Super-carte |
|---|---|---|
| Avant (V22.0.1) | 30 % (élim. 50 %) | 86 % (batterie V22.0.1) |
| Sans aucune défense (contrôle) | 40 % (élim. 30 %) | — |
| Proche de l'ancienne + alerte (1 donneuse, sans menace) | 15 % | **95 %** : l'alerte seule ne change rien sur la super-carte |
| Complet, 4 donneuses (1er essai, 10 parties) | 0 % (élim. 80 %) | 50 % (élim. 20 %) |
| 1 donneuse + menace + recrues | 10 % (élim. 70 %) | **55 %** (élim. 20 %) |
| Menace « en guerre » seulement | 5 % | — |
Lecture : sur la super-carte, ce sont la **menace et les recrues défensives** qui font baisser le fonceur ; le super-continent est
très sensible à toute défense (le fonceur y gagnait déjà peu, 15 à 30 % selon les mesures V19.5-V19.6). Réglage retenu : 2 donneuses,
marge 1, menace et recrues (compromis entre « plusieurs provinces » demandé et le super-continent).

## Mesure avant / après (batterie `tools/v22/supercarte.mjs`, Normal, 100 parties par carte et par profil)
À compléter : voir « Réalisé ».

## Réalisé
- `src/domain/realtime/ai-defense.js` (nouveau, ajouté à `sw.js` et `tests/helpers/sources.js`), `ai-schedule.js` (réexport,
  mémoire des alertes à la décision), `day.js` (alerte quotidienne), `rules.js` (`ai.defense`), version 23.0.0.
- Outils : `ARKEN_DEFENSE='{…}'` dans `tools/v22/supercarte.mjs` (essayer un réglage sans toucher le jeu, `setDefenseTuning`) ;
  `tools/v23/parcours-playwright.mjs` (une partie sur chaque carte, temps accéléré, 915 × 412).
- Tests : `tests/v23-defense-ia.test.js` (8 tests : branchements, renfort de plusieurs provinces qui tient, alerte le jour même
  et une seule fois, par le vrai calendrier, pas de sacrifice / capitale toujours défendue, menace → regroupement et recrues
  payées, sans or ou sans vivres rien, pas de menace sans nation dangereuse ni contre un allié, tutoriel et humains exclus,
  3 ans entre IA déterministes) ; versions → 23.0.0 ; empreinte de la sauvegarde V17.11 (`after400v23`).

## Reprise
- Batterie « avant » : worktree détaché `/home/claude/arken-avant` (main 852c46c), relancer à l'identique (reprend les morceaux déjà
  faits dans `/tmp/arken-v22-v23-avant`) :
  `node tools/v22/supercarte.mjs --n=100 --processus=2 --etiquette=v23-avant --cartes=supercarte,sauvage,iles --profils=fonceur,batisseur,opportuniste --difficultes=normal`
- Batterie « après » : même commande dans `/home/claude/arken-v23` avec `--etiquette=v23-apres`. Résultats : `tools/v22/resultats-*.json`
  (à copier dans `tools/v23/`), puis remplir le tableau ci-dessus.
- Restant : tableau avant/après, parcours Playwright, `npm test`, PR vers main (ne pas fusionner).

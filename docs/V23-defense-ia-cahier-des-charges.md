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

## Mesure avant / après (batterie `tools/v22/supercarte.mjs`, Normal, 100 parties par carte et par profil, 1 800 parties, 0 erreur)
Avant = main V22.0.1 (`tools/v23/resultats-v23-avant.json`), après = V23.0.0 (`tools/v23/resultats-v23-apres.json`). Mêmes graines.
Bruit : ± 10 points à 100 parties, ± 20 à 20 parties (par nation).

| Carte | Profil | 1er du joueur avant → **après** | Éliminé | Rang moyen | Durée médiane |
|---|---|---|---|---|---|
| Super-carte | Fonceur | 91 → **72 %** | 1 → 8 % | 1,23 → 1,67 | 30 ans (chrono) |
| Super-carte | Bâtisseur | 25 → **31 %** | 0 → 1 % | 2,84 → 2,42 | 30 ans |
| Super-carte | Opportuniste | 32 → **20 %** | 1 → 3 % | 2,42 → 2,97 | 30 ans |
| Super-continent | Fonceur | 16 → **3 %** | 60 → 74 % | 3,82 → 4,49 | 9,1 → 6,1 ans |
| Super-continent | Bâtisseur | 28 → **31 %** | 14 → 8 % | 2,84 → 2,54 | 20 ans |
| Super-continent | Opportuniste | 27 → **22 %** | 28 → 22 % | 3,02 → 3,02 | 20 ans |
| Îles | Fonceur | 0 → **0 %** | 58 → 62 % | 4,56 → 4,58 | 11,7 → 11,4 ans |
| Îles | Bâtisseur | 26 → **27 %** | 2 → 2 % | 2,69 → 2,59 | 20 ans |
| Îles | Opportuniste | 27 → **27 %** | 8 → 7 % | 2,71 → 2,69 | 20 ans |

**Équité par nation de départ (après, 20 parties par nation)** — super-carte fonceur : Valmorne 85, Roc-Épine 90, Noireflamme 35,
Oroël 65, Solmara 85 ; bâtisseur 25 à 35 partout ; opportuniste 15 à 25 partout. Super-continent bâtisseur 15 à 50, opportuniste
10 à 30 (dispersion déjà présente avant, sans ordre stable). Îles : bâtisseur 20 à 45, opportuniste 10 à 40.

### Lecture honnête
- **Super-carte** : le fonceur passe de 91 à **72 %** (8 % éliminé) — net progrès, **cible 35-55 % pas atteinte**. Bâtisseur et
  opportuniste restent au-dessus de 15 % (31 et 20 %).
- **Super-continent** : le fonceur y gagnait déjà peu AVANT (16 %, éliminé 60 %) ; la défense le fait tomber à **3 %** (74 % éliminé).
  Il ne sait pas se défendre (script : tout à l'attaque) : une IA qui le repousse puis contre-attaque l'élimine.
- **Îles** : le fonceur scripté ne gagne jamais (0 % avant comme après : il ne sait pas jouer la mer) — la cible 35-55 % n'y est pas
  atteignable en renforçant l'IA ; c'est le joueur simulé qu'il faudrait améliorer.
- Conclusion : une même défense pour les 3 cartes ne peut pas mettre le fonceur dans 35-55 % partout, car il part de 0, 16 et 91 %.
  Le levier propre est un **réglage de défense par carte** (même principe que les réglages d'IA par carte de la V22.0.1) : voir V23.0.0 bis.

### Réglage par carte (ajouté après la batterie)
- `map.aiDefense` (lu à chaque décision, rien dans la sauvegarde) : **super-carte** = 4 provinces donneuses, parts [0,85 ; 0,7 ; 0,5 ;
  0,35], marge 1,1, abandon sous 0,6, 3 menaces par décision, recrues jusqu'à 80 % de l'or. Îles et super-continent : réglage commun.
- Super-carte, fonceur, 100 parties (`tools/v23/resultats-v23-supercarte-fonceur.json`, essayé avec `ARKEN_DEFENSE` = mêmes valeurs,
  donc mêmes parties) : **46 %** 1er (éliminé 24 %, rang 2,0) ; par nation : Valmorne 35, Roc-Épine 60, Noireflamme 50, Oroël 25, Solmara 60.
- Super-continent, essai d'un réglage plus léger (alerte + 1 donneuse, sans menace ni recrues, 100 parties,
  `tools/v23/resultats-v23-essai-continent-leger.json`) : fonceur **8 %** (contre 3 % avec le commun et 16 % avant) : écart faible, le
  réglage commun est gardé (une défense crédible partout, demandée par la mission).

### Tableau final V23.0.0 (100 parties par profil, Normal, 0 erreur)
| Carte | Fonceur 1er (éliminé) | Bâtisseur 1er | Opportuniste 1er |
|---|---|---|---|
| Super-carte (réglage propre) | 91 → **46 %** (1 → 24 %) | 25 → **27 %** | 32 → **19 %** |
| Super-continent (commun) | 16 → **3 %** (60 → 74 %) | 28 → **31 %** | 27 → **22 %** |
| Îles (commun) | 0 → **0 %** (58 → 62 %) | 26 → **27 %** | 27 → **27 %** |
Super-carte (`tools/v23/resultats-v23-apres-supercarte.json` + fonceur ci-dessus) : bâtisseur par nation 15 à 50 %, opportuniste 10 à
35 % (± 20 points à 20 parties) ; Gardiens pris dans 61 à 95 % des parties, îles barbares 99-100 % ; toutes au chrono (30 ans).
Les lignes super-continent et îles sont celles de la batterie `v23-apres` (code commun inchangé depuis).

### À décider par Jack
1. **Super-continent** : le fonceur scripté y tombe de 16 à 3 % (74 % éliminé). Il était déjà sous la cible avant. Garder une IA qui
   se défend vraiment (recommandé : un humain se défend, lui) ou alléger la défense sur cette carte (8 % mesuré, voir ci-dessus) ?
2. **Îles** : 0 % avant comme après — c'est le joueur simulé qui ne sait pas jouer la mer, pas l'IA ; la bêta dira.
3. Super-carte : 46 % pour le fonceur, mais **24 % éliminé** (avant : 1 %) — « parfois éliminé » est atteint, peut-être un peu fort.

## Réalisé
- `src/map/arken-v22-supercarte.js` (`aiDefense`). `src/domain/realtime/ai-defense.js` (nouveau, ajouté à `sw.js` et `tests/helpers/sources.js`), `ai-schedule.js` (réexport,
  mémoire des alertes à la décision), `day.js` (alerte quotidienne), `rules.js` (`ai.defense`), version 23.0.0.
- Parcours Playwright (915 × 412, `dist/` sous `/frontieres-arken/`) : une partie sur chaque carte (îles / Oroël, super-continent /
  Valmorne, super-carte / Solmara), 180 s de jeu chacune en vitesse ×1 (×2 réservé à Premium) = jusqu'au 13 juillet 2027, **aucune
  erreur de page** ; captures `docs/assets/v23-iles-915x412.jpg`, `v23-continent-915x412.jpg`, `v23-supercarte-915x412.jpg`.
- Outils : `ARKEN_DEFENSE='{…}'` dans `tools/v22/supercarte.mjs` (essayer un réglage sans toucher le jeu, `setDefenseTuning`) ;
  `tools/v23/parcours-playwright.mjs` (une partie sur chaque carte, temps accéléré, 915 × 412).
- Tests : `tests/v23-defense-ia.test.js` (9 tests : branchements, renfort de plusieurs provinces qui tient, alerte le jour même
  et une seule fois, par le vrai calendrier, pas de sacrifice / capitale toujours défendue, menace → regroupement et recrues
  payées, sans or ou sans vivres rien, pas de menace sans nation dangereuse ni contre un allié, tutoriel et humains exclus,
  3 ans entre IA déterministes, réglage propre à la super-carte) ; versions → 23.0.0 ; empreinte de la sauvegarde V17.11 (`after400v23`).

## V23.0.1 — après la relecture de la PR #88 (rien de bloquant)
Demandes traitées sur la même branche, version **23.0.1** :
1. **Facile** : contre un joueur humain, défense allégée — `RULES.difficulty.facile.defense = { maxDonors: 1, menace: false,
   recruit: false }` (alerte gardée), fusionné par `rulesAgainst(state, map, foes)` : seulement quand la menace vient d'un humain
   (armée en route ou masse à la frontière), super-carte comprise ; entre IA, ou en Normal / Difficile, rien ne change.
2. **Donneuses — demande essayée puis NON retenue (mesures)**. Sondes super-carte, fonceur, **40 mêmes parties** (V23.0.0 : 47,5 % 1er,
   reproduit à l'identique par le code final) :
   | Essai | Fonceur 1er (éliminé) |
   |---|---|
   | V23.0.0 / code final 23.0.1 en Normal | **47,5 %** (22,5 %) |
   | Donneuse tient à `holdMargin` (1,1) face à tout voisin hostile | 67,5 % (15 %) |
   | … seulement face aux nations dangereuses | 70 % (17,5 %) |
   | Même marge 0,9 pour la donneuse ET pour déclencher une menace | 77,5 % (5 %) |
   | Sans les petites parts (< 20 fantassins) | 67,5 % (17,5 %) |
   | 6 donneuses, 4 menaces, 15 lots, 90 jours (pour compenser) | 67,5 % (15 %) |
   Lecture : les troupes qui « tournent » près du front (une donneuse peut redevenir menacée et être renforcée à son tour) défendent
   mieux que des donneuses prudentes ; et de petites armées parties d'une province que l'ennemi ne voit pas sont estimées « prudemment »
   par lui (brouillard, `vision.js`) et le dissuadent. Les deux restent (règle 0,9 de la V17.5, nommée `donorMargin`) ; **à juger par
   Jack/la relecture** : si ces allers-retours ou ces petites marches gênent à l'écran, il faudra un autre levier pour garder le fonceur
   sous ~55 %. Ajouté : test qu'une donneuse garde de quoi tenir à `donorMargin` et qu'aucun renfort ne repart vers elle à la décision suivante.
3. **Marge de la super-carte 1,1 → 1,0 : non retenue** — sonde de 40 parties : fonceur 1er **70 %** (éliminé 17,5 %), hors de 40-55 %.
   Marge 1,1 gardée (47,5 % / 22,5 % sur ces 40 parties ; 46 % / 24 % sur 100).
4. **Suites de la V19.6** : `redirect.js` ajoute `crossings` à la liste DROP (une armée redirigée — ordre sans `allowWar` — ne garde
   jamais les traversées en guerre de son ancien ordre) ; fenêtre d'envoi : `truceWarnings` (`src/presentation/truce-warning.js`)
   avertit pour la cible ET pour chaque nation traversée en trêve (un avertissement par nation, les Barbares exclus), dans la fenêtre
   et dans la confirmation.

### Réalisé 23.0.1
- Code : `src/domain/realtime/ai-defense.js` (`rulesAgainst`, marge des donneuses), `src/domain/constants.js` (`difficulty.facile.defense`),
  `src/domain/realtime/redirect.js`, `src/presentation/truce-warning.js`, `src/presentation/ui/province-sheet.js` ; version 23.0.1.
- Tests (+3 dans `tests/v23-defense-ia.test.js`) : Facile allégé contre un humain (et pas contre une IA, ni en Normal), traversée en
  trêve avertie (un avertissement par nation, pas pour les Barbares), redirection sans traversées ; `tests/v14-0.test.js` (motif de la
  fenêtre d'envoi), versions → 23.0.1. Empreinte de la sauvegarde V17.11 inchangée (vérifiée).
- Normal / Difficile : parties identiques à la V23.0.0 (sonde de contrôle : mêmes 40 parties, même résultat) → les tableaux de la
  V23.0.0 restent valables. Facile : mesuré seulement par les tests (pas de batterie).
- Résultats des sondes : `/tmp/arken-v22-sonde-2301-*` (non versionnés, chiffres ci-dessus).
- `npm test` : 1 392 tests, 0 échec. Parcours Playwright court (915 × 412, 60 s de jeu par carte, jusqu'au 2 mars 2027 sur les 3
  cartes) : aucune erreur de page. Script corrigé : il ne clique plus que les boutons visibles (une bulle d'aide cachée bloquait le
  parcours), et signale un parcours interrompu ; `CARTES=…` pour une seule carte.

## Reprise
- Batterie « avant » : worktree détaché `/home/claude/arken-avant` (main 852c46c), relancer à l'identique (reprend les morceaux déjà
  faits dans `/tmp/arken-v22-v23-avant`) :
  `node tools/v22/supercarte.mjs --n=100 --processus=2 --etiquette=v23-avant --cartes=supercarte,sauvage,iles --profils=fonceur,batisseur,opportuniste --difficultes=normal`
- Batterie « après » : même commande dans `/home/claude/arken-v23` avec `--etiquette=v23-apres`. Résultats : `tools/v22/resultats-*.json`
  (à copier dans `tools/v23/`), puis remplir le tableau ci-dessus.
- Tout est fait (batteries, tests, parcours, PR #88). Restant : relecture indépendante et décision de Jack (ne pas fusionner sans lui).

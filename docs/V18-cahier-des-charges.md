# V18 — Deuxième carte : le super-continent

Demande de Jack du 01/12/2026, confirmée le 02/12/2026. Gros chantier à lancer le **dimanche matin**, après la réinitialisation
du quota hebdomadaire. Rien n'est codé à ce stade. Ordre prévu : V18 (carte), puis V17.20 si le quota le permet ;
la version anglaise et la réécriture des fiches Google Play viendront à la fin.

## But
Une deuxième carte pour que le joueur ne se lasse pas.

## La carte
- Un **super-continent terrestre** : le joueur + 4 IA, entouré de mer.
- Sur cette carte uniquement : **aucun port, aucun navire de guerre, aucun accès à l'eau**. Toute la guerre se fait par la terre.
- Même objectif que la carte actuelle (mêmes règles de victoire, y compris la victoire en alliance de la V17.20 quand elle existera).
- Même style visuel que la carte actuelle (référence d'ergonomie : AM 3 Simulator) ; carte claire et lisible au dézoom.
- Aucune nation avantagée par sa position : frontières et distances équilibrées, vérifiées en simulation.

## Menu
- Choix de la carte au menu avant la partie : carte actuelle (îles) ou super-continent.

## Points d'attention
- Tout ce qui suppose la mer doit être neutralisé proprement sur cette carte : construction de port, recrutement naval,
  convois, rencontres en mer, bombardement des forteresses par la mer, île mystérieuse, aides et tutoriel qui en parlent.
- Les IA (Héros, Traître, Conquérant, Bâtisseur) doivent rester cohérentes sans la mer.
- Identifiants existants inchangés (nations, provinces p01…p20 de la carte actuelle, clé de sauvegarde) ;
  la sauvegarde doit retenir la carte jouée, les anciennes sauvegardes restent sur la carte actuelle.
- Tutoriel : une étape (ou variante) pour la nouvelle carte.

## Règles habituelles
Tests, npm test vert, Playwright, relecture indépendante, version 18.0.0, cahier mis à jour avec ce qui a été fait.

## Avancement (tenu à jour pendant le chantier)
- [x] Carte : générateur `tools/carte/continent-v18.py` → image `assets/carte-arken-v18-continent.jpg`, données
  `tools/carte/arken-v18-continent-carte.json` et module généré `src/map/arken-v18-continent-data.js`.
- [x] Module de carte `src/map/arken-v18-continent.js` et registre des cartes `src/map/maps.js` (carte « en cours » de l'interface).
- [x] Menu : choix de la carte ; sauvegarde qui retient sa carte ; anciennes sauvegardes sur les îles.
- [x] Mer neutralisée (moteur, IA, interface, aides, introduction, ballon, attaque commune).
- [x] Tutoriel : étape « Deux cartes ».
- [x] Équilibre mesuré (batteries de 100 à 300 parties) ; tests `tests/v18-continent.test.js` ; version 18.0.0.
- [x] Vérification Playwright (915 × 412 et 800 × 360).
- [x] Fusion de `origin/main` après la V17.20 (victoire en alliance) et test de la victoire en alliance sur le super-continent (07/12).
- [x] PR et APK de bêta (07/12). Relecture indépendante : par le chef de projet avant la fusion.

## Réalisé (06/12/2026)

### La carte
- **Forme** : un continent unique (rayon ~700 px) au milieu du même cadre que la carte des îles (1826 × 1900) ; mer tout autour.
  Même cadre = même zoom, même bouclage horizontal (« globe »), mêmes continents décoratifs « Terres inconnues » entre deux
  répétitions, même fond de mer : **aucun vide noir** (mesuré dans Chrome mobile : 0 % de pixels noirs au lancement, au
  dézoom complet, après un glisser au dézoom et au zoom maximal, en 915 × 412 et 800 × 360).
- **Découpage** : 5 parts identiques autour d'un massif central infranchissable, les **Monts du Cœur** (décor, nommé sur la
  carte). Chaque nation : 4 provinces — sa **capitale** sur la côte, entourée de ses 3 autres provinces (aucune frontière
  étrangère) ; deux **flancs** (chacun touche le flanc d'une voisine) ; un **intérieur** au pied du massif (touche les
  intérieurs des deux voisines). Chaque nation a donc **2 voisines** (les mêmes que sur la couronne des îles :
  Valmorne–Oroël–Noireflamme–Solmara–Roc-Épine) et **4 frontières** (2 par voisine). Deux nations non voisines ne se touchent
  pas : il faut traverser une voisine (5 nations ne peuvent pas toutes se toucher sur un plan).
- **Style** : relief ombré de la même famille que les continents décoratifs (V17.13), teintes des biomes des îles (forêt de
  Valmorne, neiges d'Oroël, roches sombres de Noireflamme, plaines de Solmara, ocres de Roc-Épine), frontières claires fines,
  liseré clair des côtes. Les couleurs, les grands noms de nations, pastilles, drapeaux et ★ sont ceux de la carte des îles.
- **Identifiants** : nations inchangées ; provinces **c01…c20** (4 par nation, capitale en premier : Valmorne c01,
  Roc-Épine c05 Faucongris, Noireflamme c09 Cendrelac, Oroël c13 Tréfond, Solmara c17 Clairazur — mêmes noms de capitales
  que sur les îles) ; carte `arken-v18-continent`. p01…p20 (et p21), `arken-v9-leonardo` et la clé de sauvegarde
  `frontieres-arken-v2-save` ne changent pas.
- **Durées de marche** : même règle (20 jours × distance ÷ référence, bornée à 15-30 jours), avec une référence propre à la
  carte (`landDistanceReference` = 274 au lieu de 183,75) pour que la marche moyenne entre voisines dure **20 jours, comme sur
  les îles** (20,3) : flanc ↔ capitale 17 j, flanc ↔ flanc voisin 16 j, capitale ↔ intérieur 21 j, intérieur ↔ intérieur
  voisin 22 j, flanc ↔ intérieur 23 j. Les îles gardent leur référence (aucune durée ne change chez elles).

### Aucune nation avantagée
- **Par construction** : la rotation d'un cinquième de tour envoie chaque nation sur la suivante et chaque province sur celle de
  même rôle, voisinages et distances compris (test) : même nombre de frontières, mêmes durées de marche (même liste de durées
  pour les 5 nations), mêmes trajets de capitale à capitale (voisine / non voisine). Seuls les tracés (côte, frontières
  sinueuses) varient, pour l'œil.
- **« Bonus juste » retiré sur cette carte** (`map.realtimeStart`) : l'or de départ en plus de la V17.17 compensait la
  géographie des îles ; ici les 5 parts sont identiques, tout le monde part avec le même trésor.
- **Bonus d'Oroël** : « Marins du Nord » (navires +10 %) ne sert à rien sans mer ; sur le super-continent seulement, Oroël
  reçoit **« Fourrures du Nord » : +4 % sur ses revenus en or** (comme Solmara ; `RULES.mapNationBonus`). Les 4 autres bonus et
  tous les bonus des îles sont inchangés.
- **Mesuré** (batterie V17.9b avec `--carte=continent`, 5 IA, partie de 15 ans, résultats dans `tools/v18/resultats-v18.json`) :

| Réglage | Parties | Victoires Valmorne / Roc-Épine / Noireflamme / Oroël / Solmara | Éliminées / partie | Fins |
|---|---|---|---|---|
| Avant (or de départ des îles, Oroël « naval ») | 100 | 20 / 13 / **31** / 14 / 22 % | 2,03 | 97 chrono, 3 conquêtes |
| Sans or de départ, Oroël +4 % d'or | 200 | 21 / 20,5 / 17,5 / 19,5 / 21,5 % | 1,91 | 197 chrono, 3 conquêtes |
| Final (+ l'aide rentre à pied, voir IA) | 200 | 22,5 / 13,5 / 23,5 / 15 / 25,5 % | 2,03 | 193 chrono, 7 conquêtes |

  Lecture : sans le « bonus juste » des îles, aucun écart ne dépasse le bruit d'un échantillon (± 3 points pour 200 parties :
  Oroël et Solmara, même bonus et même géographie, varient autant entre deux échantillons). Avant correction, Noireflamme
  (+45 or de départ) gagnait 31 % des parties.
- Caractères (final, 200 parties) : assauts par nation Conquérant 19,2, Traître 22,2, Héros 10, Bâtisseur 10,1 ; victoires
  Héros 52 %, Conquérant 19 %, Bâtisseur 16,5 %, Traître 12,5 % ; 2 nations éliminées par partie ; ~28 conquêtes par partie.
  0 erreur, 0 écart de troupes, sauvegardes / reprises identiques.

### Menu, sauvegarde, interface
- **Menu « Nouvelle partie »** : une rangée **CARTE** en premier (« Les îles » / « Super-continent », avec une phrase
  d'explication), puis niveau, durée et nation. La dernière carte choisie est présélectionnée (clé d'appareil
  `frontieres-arken-derniere-carte`). Le bonus affiché sous chaque nation suit la carte choisie.
- **Sauvegarde** : `state.mapId` (écrit depuis la V9) retient la carte. Au chargement, l'interface passe sur la carte de la
  sauvegarde (`setActiveMap`) ; une ancienne sauvegarde porte `arken-v9-leonardo` et reste sur les îles ; seule une carte
  inconnue (V6) est refusée comme avant. Schéma de sauvegarde inchangé. L'île mystérieuse n'est jamais ajoutée à une partie
  du super-continent (`ensureMysteryIsland` ne vise que les îles).
- **Interface** : les écrans lisent la carte « en cours » (`src/map/maps.js`, liaison vivante) au lieu de la carte des îles ;
  image de fond changée avec la carte ; nom du massif ; noms de nations découpés par groupes de provinces reliées (une nation
  aux provinces dispersées a un nom sur chaque groupe, au lieu d'un seul au milieu d'une autre nation).

### Tout ce qui suppose la mer, neutralisé
- Aucune province n'a de port ni de point de port, aucune route maritime : pas de convoi, pas de débarquement, pas de rencontre
  en mer, pas d'interception, pas de bombardement (il faut des navires), pas de phare, pas d'île mystérieuse ni de super
  banque, pas de « Prends l'île avec moi ».
- **Refus clairs** si on essaie quand même (moteur) : port et navire de guerre → « Super-continent : aucun accès à la mer, ni
  port ni navire de guerre. Toute la guerre se fait par la terre. »
- **Interface** : « Port » absent de la construction, « Navire de guerre » absent du recrutement et de l'armée totale.
- **Aides (?)** : sur le super-continent, « Routes maritimes » et « Île mystérieuse » retirées ; « Construire », « Alertes et
  journal », « Troupes en route » et « Ballon » réécrites sans mer ; une aide « Le super-continent » ajoutée. Les îles gardent
  leurs aides à l'identique. **Introduction** : « Les cinq couronnes d'Arken se partagent un même continent… Ici, ni port ni
  navire : toute guerre se fait par la terre. »
- **Ballon d'observation** : il survole les terres d'une nation et passe chez une **nation voisine** en 60 jours (voisines par la
  terre ; sur les îles, rien ne change : aucune frontière terrestre ne relie deux îles).
- **Attaque commune** : le point de rassemblement ⚑ est une province frontalière de la cible, chez le demandeur ou l'allié
  (sur les îles : un port, comme avant).

### IA sans la mer
- Sans point de port, pas de base navale : aucune épargne pour des navires, aucun ordre naval, aucun convoi (mesuré : 0 convoi,
  0 navire, 0 port sur 700 parties) ; toute l'armée et tout l'or vont à la terre. Héros, Traître, Conquérant et Bâtisseur
  gardent leurs règles (proie « à portée » = par la terre ; le Bâtisseur ne cherche plus de port).
- **Aide qui rentre à pied** (`engine/ai-help.js`, super-continent seulement) : une aide stationnée au fond des terres d'un
  allié (aucune province à soi voisine, aucun port d'où rembarquer) restait bloquée chez lui pour toujours (mesuré : 372 000
  jours-contingents « sans route » sur 200 parties). Elle rentre désormais par un itinéraire terrestre à travers les terres de
  l'allié (vers la province menacée, sinon la capitale, sinon la plus proche) : 381 jours-contingents sur 200 parties.
- **Verrou d'aide pendant une marche chez l'allié** : un contingent qui marchait d'une province de l'allié à une autre quand
  son verrou échoyait gardait le verrou jusqu'à son arrivée (jusqu'à ~23 jours de plus ; « verrou éternel » de la batterie) ;
  la mission passe désormais « sur le retour » ce jour-là (règle générale, sans effet mesurable sur les îles : tests et
  empreintes inchangés).

### Tutoriel
- Le tutoriel se joue toujours sur la carte des îles (partie scriptée). Nouvelle étape **« Deux cartes »** avant la 🎁 :
  « Au menu « Nouvelle partie », choisissez la carte : les îles (comme ici) ou le super-continent, un seul continent sans port
  ni navire où toute la guerre se fait par la terre. Chaque nation y a deux voisines. » `TUTO_VERSION` 194 après la fusion de la V17.20 (les deux branches étaient à 193).
- Première partie sur le super-continent : l'introduction présente la carte (toujours affichée, sans dépendre des bulles).

### Vérifié dans Chrome mobile simulé (Playwright, 915 × 412 et 800 × 360, tactile, échelle 2)
Menu : 2 cartes, texte, bonus d'Oroël qui change avec la carte ; partie Valmorne sur le super-continent : 20 provinces, 0 port,
0 route, 0 île, image et massif ; 0 % de noir au lancement, au dézoom complet, après glisser et au zoom max ; construction sans
port, recrutement sans navire ; Boisclair → Ocrepierre (Roc-Épine) : destinations vertes par la terre, « Arrivée dans 16
jours », l'armée part et avance ; aide sans mer ; retour à l'accueil, sauvegarde `arken-v18-continent`, reprise sur le
continent ; puis nouvelle partie sur les îles : 21 provinces, île mystérieuse, 5 ports, navire de guerre au recrutement,
« Marins du Nord ». **0 erreur console.** Captures : `docs/assets/v18-menu-800x360.jpg`,
`docs/assets/v18-continent-dezoom-915x412.jpg`.

### Tests
`tests/v18-continent.test.js` (16 tests) : carte valide, aucun accès à l'eau, symétrie (rotation), durées égales et moyenne de
20 jours, registre des cartes et liaison vivante, nouvelle partie et sauvegarde (carte retenue, anciennes sauvegardes sur les
îles), bonus d'Oroël, refus de tout ce qui suppose la mer (îles inchangées), ballon par la terre, point de rassemblement
frontalier, 2 ans d'IA sans navire ni convoi, aides et introduction sans mer, noms de nations par groupe relié, image et cache
hors ligne, menu, étape du tutoriel. Modifiés : versions (18.0.0), parcours du tutoriel (`v17-9`, une étape de plus).

### Limites connues
- Au dézoom complet, le continent paraît plus petit que les continents décoratifs « Terres inconnues » (il est dessiné à la même
  échelle que les îles). À faire juger par Jack sur téléphone.
- Batterie : 2 cas sur 200 parties où une armée de passage chez un allié se mêle à une aide bloquée chez ce même allié
  (étape refusée par le verrou, ou départ compté comme une aide partie trop tôt). Sans effet sur les règles ; existait déjà
  sur les îles, en plus rare.

## Après la fusion de la V17.20 (07/12/2026)

### Fusion
- `origin/main` (V17.20, commit b835f1f) fusionné dans la branche. Conflits résolus : version gardée à **18.0.0** (et les tests de
  version, dont `v17-20`) ; tutoriel : étape « La fin de la partie » de la V17.20 (20 ans, victoire en alliance) **et** étape
  « Deux cartes » juste après, `TUTO_VERSION` **194** ; `ranking-ui.js` : carte « en cours » de la V18 + fenêtre de victoire en
  alliance de la V17.20 ; batterie `tools/v17/batterie-v17.9b.mjs` : `--carte=continent` et `--fichier=` de la V18 **et** le
  joueur + 4 IA (offensif, `--joueur-style`, `--joueur-rythme`, `--ia-seules`) de la V17.20 ; cahier V17.20 : celui de `main`.
- Empreintes de sauvegarde (`tests/v17-12`) : **inchangées**, rien à regénérer.

### La V17.20 sur le super-continent
- Rien de ce que la V17.20 a ajouté ne suppose la mer : la victoire en alliance ne regarde que les nations en jeu, les
  alliances et les guerres ; la durée et le bilan de fin ne dépendent pas de la carte. Aucun code à ajouter.
- Tests ajoutés à `tests/v18-continent.test.js` (6) : partie de 20 ans sur le continent (fin le 31 décembre 2046, bilan « Fin
  au chrono ») ; victoire en alliance avec un allié voisin (offre au 15e jour, Terminer → fin `alliance`, bilan, aucun port) ;
  avec un allié **non voisin** (Noireflamme), guerre qui remet à zéro, sauvegarde / reprise sur le continent, Continuer ;
  non-allié en jeu et IA seules : jamais ; avec un vrai allié IA (Héros) qui joue par la terre : offre au 15e jour ; aide
  « Fin de partie » à jour sur les deux cartes, étape « Deux cartes » juste après « La fin de la partie ».
- **Mesure** (batterie joueur + 4 IA de la V17.20, joueur offensif, 100 parties de 20 ans, mêmes graines `v1720` que la mesure
  des îles de la V17.20 ; `tools/v18/resultats-v18.json`) :

| | Continent Normal | Îles Normal (V17.20) | Continent Facile | Îles Facile (V17.20) |
|---|---|---|---|---|
| Victoire totale du joueur | 0 % | 0 % | 0 % | 0 % |
| Victoire en alliance | 0 % | 0 % | 0 % | 0 % |
| Défaite (joueur éliminé) | 10 % | 15 % | 1 % | 5 % |
| Fin au chrono | 90 % | 85 % | 99 % | 95 % |
| dont joueur en tête au chrono | 43 % | 39 % | 41 % | 48 % |
| Rang moyen du joueur | 2,06 | 2,09 | 2,05 | 1,92 |
| Nations éliminées par partie | 1,90 | 1,92 | 1,34 | 1,71 |
| Durée réelle médiane (×1) | 2 h 02 | 2 h 02 | 2 h 02 | 2 h 02 |

  Vainqueur par nation (Normal) : Valmorne 21, Roc-Épine 21, Noireflamme 15, Oroël 25, Solmara 18 % (bruit d'un échantillon de
  100 parties : ± 4 points). 0 erreur, 0 violation d'invariant, 0 écart de troupes, sauvegardes relues identiques, 0 navire,
  0 débarquement. Lecture : le super-continent se joue comme les îles ; comme sur les îles, aucune partie simulée ne finit en
  victoire en alliance (les IA ne s'éliminent pas jusqu'au dernier) : ce sont les vrais joueurs qui la feront.

### Vérifié dans Chrome mobile simulé (Playwright, Pixel 7 portrait et paysage, 07/12)
- Menu : « Les îles » / « Super-continent », texte de la carte, bonus d'Oroël « Fourrures du Nord » (continent) / « Marins du
  Nord » (îles).
- Partie Valmorne sur le super-continent : sauvegarde `arken-v18-continent`, 20 provinces, 0 port ; construction et recrutement
  sans port ni navire ; **0 % de pixels noirs** au départ, au dézoom complet, après un glisser au dézoom et au zoom maximal.
- Partie sur les îles : `arken-v9-leonardo`, 21 provinces, ports présents. Sauvegarde fabriquée avec le code de `main` (V17.20,
  îles) : « Continuer » la reprend sur les îles (21 provinces).
- Victoire en alliance sur le super-continent (il ne reste que Valmorne et son allié Roc-Épine) : fenêtre « Félicitations !
  Vous et votre allié êtes les derniers survivants. » au 16 janvier 2027, temps « ARRÊTÉ » ; Terminer → « Victoire en
  alliance ! », bilan « 🤝 Victoire en alliance · fin en 2027 ». **0 erreur de script.**

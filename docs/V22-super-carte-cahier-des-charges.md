# V22 — La super-carte

Branche `v22-super-carte`, version **22.0.0** (intègre main : V20 tutoriel, PR #82). Une **3e carte** au menu « Nouvelle partie » ;
les îles et le super-continent ne changent pas (aucune carte supprimée, anciennes parties inchangées).

## Décisions de Jack (21/12/2026)
- 5 nations (mêmes identifiants, mêmes caractères), **plus de provinces par nation (7)** et des **provinces plus grandes**
  (lisibilité : seuils tactiles de la V19.4 respectés largement).
- Visuellement **clair et propre**, pas de fouillis. « **Tout continent visible est exploitable** » : aucune terre décorative.
- Un continent principal avec la **ceinture barbare** (6e « dirigeant » muet, règles V19.1 / V19.6 inchangées) + une **partie
  maritime bien pensée** (mer, ports, îles exploitables, convois et navires utiles, routes cohérentes avec les distances).
- L'**île mystérieuse** plus grande (2 ou 3 provinces), peuplée d'un **7e « dirigeant » muet** : ils n'envahissent jamais personne,
  pas de diplomatie, mais soldats, banques et forteresses ; faibles au début, plus forts avec le temps ; les prendre rapporte gros.
- Parties plus longues sur cette carte : **30 ans** au lieu de 20.
- Idées qui améliorent drastiquement la carte : autorisées (2-3 au plus, simples et lisibles).
- Précision de 22 h 01 : la partie maritime doit être **équitable entre les 5 dirigeants** (pistes : toutes les îles aux Barbares,
  ou une île par dirigeant et le reste aux Barbares). Décision : **une île par nation**, symétrique, + des îles barbares à égale
  distance des nations, l'île des Gardiens au centre, à égale distance de tous.

## La carte (choix de Claude)
**Le continent d'Arken fait le tour de la Mer intérieure.** Générateur : `python3 tools/carte/supercarte-v22.py` (≈ 1 min,
déterministe) → `assets/carte-arken-v22-supercarte.jpg` (rendu à 1,5 × : net une fois agrandi), `assets/supercarte-ocean.jpg`,
`tools/carte/arken-v22-supercarte-carte.json`, `src/map/arken-v22-supercarte-data.js` (généré). Module : `src/map/arken-v22-supercarte.js`.

- **5 nations × 7 provinces** (`s01`…`s35`, 7 par nation dans l'ordre valmorne, roc-epine, noireflamme, oroel, aurel ; capitale en
  premier, puis le port, 4 provinces du continent, et l'**île de la nation** en dernier). Chaque nation : 6 provinces sur le continent
  (capitale côté large, entourée de sa nation ; port côté Mer intérieure, voisin de la capitale ; deux colonnes de deux provinces) +
  son île, face à son port. **Deux nations voisines** chacune (même couronne que les îles : Valmorne–Oroël–Noireflamme–Solmara–Roc-Épine).
- **Barbares** : 5 bandes longues et étroites sur la côte du large (`s39`…`s43`), **chacune à cheval sur une frontière** (chaque nation
  touche 2 bandes, aucune place forte) + **5 îles barbares** dans la Mer intérieure (`s44`…`s48`), face aux frontières : chacune à une
  route de deux îles de nation.
- **Île mystérieuse des Gardiens** au centre : 3 provinces (`s36` Phare des Brumes, `s37` Grève-aux-Runes, `s38` Sanctuaire), en tiers égaux.
- **Équité par construction** : les 5 parts sont la MÊME construction tournée d'un cinquième de tour (mêmes graines de provinces,
  même bruit de frontières tourné avec la nation, même île tournée, mêmes îles barbares) ; seuls les tracés de côte varient.
  Le générateur vérifie que les voisinages relatifs sont identiques pour les 5 nations ; les tests aussi (graphe maritime identique).
- **Mer** (« toute la mer passe par les îles », lignes invisibles comme partout depuis la V18.0.1) : un port par nation (décision de
  Jack V17.15). Routes, **toutes de 40 jours** (longueurs 64 à 213 unités, sous 2 étapes de 150) : port ↔ île de la nation ; île de la
  nation ↔ les 2 îles barbares voisines ; île de la nation ↔ sa province de l'île des Gardiens (Oroël et Noireflamme → Phare des
  Brumes, Solmara et Roc-Épine → Grève-aux-Runes, Valmorne → Sanctuaire : 5 routes sur 3 provinces, répartition 2-2-1 inévitable).
  Depuis une île barbare prise, on rejoint l'île voisine (et donc la nation voisine) : la mer est un vrai raccourci vers une nation
  non voisine… qui passe par une île à tenir.
- **Durées de marche** : référence propre à la carte (207) pour une moyenne de 20 jours entre voisines, comme partout.
- **Taille à l'écran** : 48 provinces dans le même cadre que les autres cartes (1826 × 1900, zoom et défilement inchangés), carte
  **agrandie × 2** (`viewScale`, mécanisme de la V19.4 : provinces 2 fois plus grandes, icônes de même taille). Mesures (paysage
  915 × 412, zoom de lancement, `measureTouch`) : aire médiane **35 800 px²** (V19.1 : 23 500), minimum 18 000 (îles) ; carré
  touchable minimum 48 px (seuil 36) ; surface touchable minimum 14 500 px² (seuil 7 744, × 1,9) ; libre minimum 9 800 px² (seuil 3 872).
- **Bande du défilement** : océan seul (aucun « Terres inconnues » sur cette carte).

## Les Gardiens de l'île (7e « dirigeant » muet)
Module pur `src/domain/guardians.js`, réglages `RULES.realtime.guardians`.
- Comme les Barbares : sans propriétaire, pas une nation (ni diplomatie, ni classement), garnison toujours visible (arrondie),
  on ne peut que les attaquer. Techniquement leurs provinces sont dans `state.barbarians.lands` (combats, vision, victoire et IA
  d'attaque communs) et listées dans `state.barbarians.guardians`.
- Différences : **ils n'envahissent jamais** (les invasions ne partent que des terres des Barbares eux-mêmes), **les attaquer n'est
  pas une guerre avec les Barbares**, leurs terres ne sont pas « sauvages » (vivres et or normaux).
- **Faibles au début** : 150 par province, 250 au Sanctuaire (× le niveau, comme les Barbares). **Plus forts avec le temps** : chaque
  1er janvier +20 % de la garnison de départ (plafond × 5, atteint en 20 ans : 750 / 1 250), forteresse niveau 1 en 2030 (an 3),
  2 en 2036 (an 9), 3 en 2043 (an 16), une banque dans chaque province en 2032 (le Sanctuaire l'a dès le départ).
- **Les prendre rapporte gros** : super banque **par province** (+3 or / mois ; le Sanctuaire +6), en plus de leurs bâtiments, qui
  restent (banque, forteresse).
- **Requis pour la victoire « tout le territoire »** — décision et raison : « tout continent visible est exploitable » ; la règle
  de la V19.6 dit « tout le territoire » ; la victoire en alliance attend aussi la dernière terre muette (comme les Barbares).
  Ils ne menacent personne, donc les garder pour la fin est un choix… qui coûte cher (ils grossissent).

## Chrono et seuils
- **30 ans** (fin le 31/12/2056), partie courte **10 ans** (même rapport ; Jack n'en a pas parlé : à valider). Écrit dans la sauvegarde
  à la création (`state.gameDays`) : une partie garde sa durée. Menu, aide « Fin de partie », écran du classement, palmarès
  (« 30 ans (super-carte) ») lisent la carte. Les autres cartes : 20 / 7 ans, inchangés.
- **Seuils « en provinces » à l'échelle** (`src/domain/map-scale.js`, × 7 / 4, seulement si `state.provincesPerNation` existe) :
  coalition (12 provinces et 5 d'avance, dissoute à 9), nation « à achever » (5), nation « extrêmement dangereuse » (18). Sans ça,
  chaque nation déclencherait une coalition dès le premier jour.
- Réglages des alliances avec le joueur du super-continent (V18.2, `continentTuning`) appliqués aussi ici (un seul continent).
- Barbares propres à la carte : bandes à 200 (× 0,8), îles à 150 (× 0,6), **horde × 0,6** (`map.wild`) — voir la batterie.

## IA
- `src/domain/engine/ai-sea-lands.js` : l'IA débarque sur une terre muette (île barbare, province des Gardiens) au bout d'une route
  depuis un point de port à elle, seulement avec 1,5 × la garnison (même règle que les Barbares à terre, simulation du vrai combat),
  escorte si une flotte ennemie menace, jamais en guerre dangereuse ni en famine. Sinon, si la cible est à sa portée (troupes libres
  du port, de ses voisines et déjà sur l'île), elle **rassemble** : convoi port → île, marche voisine → port (au plus un de chaque par
  décision). Une fois une province de l'île des Gardiens prise, les autres se prennent par la terre (IA des Barbares, inchangée).
- Joueur simulé « fonceur » (batterie) : mêmes fonctions quand il chasse les terres muettes au-delà de la mer.

## Idées ajoutées (autorisées par Jack, 3)
1. **« Toute la mer passe par les îles »** : chaque nation a son île face à son port, reliée aux 2 îles barbares voisines et à une
   province des Gardiens ; aucune route directe entre nations. Lisible (pas de toile de routes), chaque île devient un enjeu, et la mer
   devient le raccourci vers une nation non voisine… à condition de tenir les îles entre les deux.
2. **Les Gardiens paient province par province** (super banque sur chacune, le double au Sanctuaire, leurs bâtiments restent) : une
   prise partielle rapporte déjà, ce qui pousse à y aller tôt, quand ils sont faibles — et récompense la mer.
3. **Lisibilité** : pas de grand nom sur les petites îles barbares (la pastille ≈150 suffit), pas d'ancre de port sur les îles sans
   maître, un seul nom « ÎLE MYSTÉRIEUSE », pastilles violettes pour les Gardiens, mer intérieure plus claire que l'océan.

## Batterie (`tools/v22/supercarte.mjs`, Normal, joueur simulé + 4 IA, parties complètes de 30 ans)
Résultats bruts : `tools/v22/resultats-v22-final.json` (**300 parties**, 100 par profil, 20 par nation de départ, 0 erreur ; code
de la V22 avant l'intégration de main, qui n'a apporté que le tutoriel V20). Bruit : ± 10 points à 100 parties, ± 22 à 20.
Essai préalable (60 parties, horde à 40 %) : `tools/v22/resultats-v22-essai1.json`.

| Profil | Victoires du joueur | Éliminé | Rang moyen | Fins | Invasions / partie | Provinces perdues / invasion (> 4) |
|---|---|---|---|---|---|---|
| Fonceur | **91 %** | 0 % | 1,19 | 100 % au chrono | 1,95 | 3,0 (11,8 %) |
| Bâtisseur | **22 %** | 0 % | 2,94 | 100 % au chrono | 0,94 | 3,0 (24,5 %) |
| Opportuniste | **35 %** | 1 % | 2,38 | 99 % au chrono | 1,77 | 2,4 (18,1 %) |

- **Durée** : toutes les parties vont au bout des 30 ans (fin au classement) ; **aucune victoire par conquête** (tout le territoire
  = 48 provinces dont 13 terres muettes et 10 îles) ni en alliance. Le joueur simulé « fonceur » ne sait pas finir les îles (script
  terrestre) : amélioré en fin de chantier (débarquements, voir « Fonceur et la mer »), sans que ça suffise. **Point n° 1 à juger par
  Jack** : 30 ans suffisent-ils à un vrai joueur pour tout prendre ?
- **Invasions** (horde × 0,6 sur cette carte) : 0,9 à 2 par partie, cible = 1re au classement 100 %, 2,4 à 3 provinces perdues en
  moyenne. Avec la horde à 40 % (essai) : 4,6 à 4,9 provinces et plus de 4 dans 31 à 60 % des invasions → réglage × 0,6.
- **Îles barbares** : au moins une prise dans 99 à 100 % des parties, 1re prise médiane **2,6 à 3 ans** ; 3,5 à 4,3 tenues à la fin.
- **Île des Gardiens** : au moins une province prise dans **60 à 97 %** des parties (fonceur 97, bâtisseur 90, opportuniste 60),
  1re prise médiane **6,7 à 7,9 ans** ; par le joueur 7 à 53 % ; provinces tenues à la fin 0,8 à 2,7 sur 3 ; les 3 dans 4 à 88 %.
- **IA contre les terres muettes** : 0 à 0,2 % d'attaques perdues (la règle 1,5 × la garnison tient, sur terre comme par la mer).

### Équité par nation de départ (60 parties par nation, 3 profils)
| Nation | Fonceur | Bâtisseur | Opportuniste | Moyenne | Rang moyen |
|---|---|---|---|---|---|
| Valmorne | 95 % | 35 % | 40 % | 56,7 % | 1,92 |
| Roc-Épine | 95 % | 15 % | 25 % | 45 % | 2,42 |
| Noireflamme | 100 % | 15 % | 25 % | 46,7 % | 2,07 |
| Oroël | 95 % | 25 % | 40 % | 53,3 % | 2,27 |
| Solmara | 70 % | 20 % | 45 % | 45 % | 2,18 |

Lecture : écart de 45 à 57 % pour un bruit de ± 13 points à 60 parties, et aucun ordre stable d'un profil à l'autre (Solmara la
plus basse en fonceur, la plus haute en opportuniste). La carte est symétrique par construction : **pas de bonus de position**
(`RULES.mapPositionBonus` n'a pas d'entrée pour la super-carte ; bonus de nation habituels, dont « Marins du Nord » d'Oroël, utile ici).

### Équité de la mer (mesurée par les tests, identique pour les 5 nations)
| Par nation | Valeur |
|---|---|
| Port → son île | 1 route, 40 jours |
| Son île → îles barbares | 2 îles, 40 jours chacune (80 jours depuis le port) |
| Son île → île des Gardiens | 1 province, 40 jours (80 depuis le port) |
| Son île → île d'une nation voisine | par une île barbare : 80 jours (120 depuis le port) |
| Bandes barbares au contact | 2 (aucune place forte) |

### Fonceur et la mer
Le joueur simulé « fonceur » (stratégie de Jack, `tools/v18/fonceur.mjs`) ne prenait que par la terre : il s'arrêtait devant les îles
(une nation réduite à son île n'était plus une proie). Corrigé : quand rien n'est à prendre par la terre, il débarque (marge 1,2) ou
rassemble ses troupes vers le point de départ. **Mesure de contrôle** (`tools/v22/resultats-v22-fonceur-mer.json`, 40 parties, code
final) : 90 % de victoires, 0 % éliminé, **toujours 100 % au chrono** — le script ne finit toujours pas les dernières îles (il
disperse ses débarquements) ; Gardiens pris dans 80 % des parties (médiane 7,6 ans), îles barbares 95 % (2,9 ans). La batterie ne
peut donc pas dire si un humain gagne « tout le territoire » en 30 ans : c'est à la bêta de le dire. Le rassemblement de l'IA vers un
port pris sur le continent (ses voisines le nourrissent) a été ajouté après la batterie des 300 parties ; il est compris dans ces 40.

## Réalisé (21-22/12/2026)
### Fichiers
- Carte : `tools/carte/supercarte-v22.py` (générateur, contrôles d'équité ; `--controle` → `tools/carte/controle-v22.png`),
  `assets/carte-arken-v22-supercarte.jpg` (2739 × 2850, 470 Ko), `assets/supercarte-ocean.jpg`, `src/map/arken-v22-supercarte-data.js`
  (généré), `src/map/arken-v22-supercarte.js` ; registre `src/map/maps.js` (3e choix du menu), `src/map/validate-map.js`
  (`provincesPerNation`, provinces des Gardiens).
- Moteur (sans DOM) : `src/domain/guardians.js`, `src/domain/map-scale.js`, `src/domain/engine/ai-sea-lands.js` ; `barbarians.js`
  (Gardiens dans l'état des Barbares, `hordeProvinces`, `isHordeLand`, garnisons et horde propres à la carte), `realtime/invasions.js`
  (Barbares seuls, croissance des Gardiens chaque 1er janvier), `realtime/battles.js` (pas de guerre avec les Barbares en attaquant les
  Gardiens), `engine/income.js` (super banque), `realtime/clock.js` + `realtime/create.js` + `game-length.js` (`state.gameDays`),
  `realtime/end.js` (Gardiens comptés à part dans « il reste N provinces »), `engine/coalition.js`, `engine/ai.js`, `leaders.js`,
  `realtime/personalities.js` (seuils à l'échelle), `palmares.js`, `victory-texts.js`, `barbarian-texts.js`, `engine/journal.js` +
  `engine/shared.js` (combats contre « Gardiens de l'île », pas « Barbares »), `state/create-game-state.js`.
- Interface : menu (durée qui suit la carte), `map-touch.js` (`viewScale` par carte), `map-am3-view.js` (nom « ÎLE MYSTÉRIEUSE »,
  pas de nom sur les petites îles barbares, pastille `guardian`, noms des nations découpés par terres reliées), `ui/map-view.js`
  (ville et couleur des Gardiens, pas d'ancre sur les îles sans maître), `barbarians-view.js` (fiche des Gardiens, attaque depuis un
  point de port), `ui/province-sheet.js`, `ui/base.js`, `guide-input.js` (aides « La super-carte », « Les Gardiens de l'île »,
  « Routes maritimes », « Les Barbares », « Fin de partie » de la carte), `alliances-view.js` (introduction), `tutorial.js` (bulle
  « gardiens », format V20), `ui/tutorials.js` (bulle « fin » de la carte), `ranking-view.js`, `palmares-view.js`, `coalition-view.js`, `v5.css`.
- Hors ligne : `sw.js` (modules, carte, océan). Batterie : `tools/v22/supercarte.mjs`, `tools/v17/batterie-v17.9b.mjs`
  (`--carte=supercarte`), `tools/v18/fonceur.mjs` (la mer). Parcours Chrome : `tools/v22/parcours-playwright.mjs`.

### Sauvegardes
Nouvelle carte = nouvel identifiant (`arken-v22-supercarte`) et nouveaux identifiants de provinces (`s01`…`s48`) ; champs nouveaux
écrits seulement sur cette carte (`gameDays`, `provincesPerNation`, `barbarians.guardians`, `barbarians.sanctuary`,
`barbarians.hordeScale`). Les parties des îles et du super-continent ne changent pas (tests : aucun champ nouveau, chrono 20 ans).

### Tests
`tests/v22-supercarte.test.js` (18 tests) : carte valide (48 provinces, identifiants sans collision, voisinages symétriques,
capitale entourée, 2 voisines et 2 bandes par nation, îles d'un seul tenant), mer équitable (même graphe et mêmes durées pour les 5
nations, 40 jours partout, chaque île barbare à une route de 2 nations, les 3 provinces des Gardiens couvrent les 5 nations), marches
~20 jours, seuils tactiles dépassés (surface touchable ≥ 1,5 × le seuil), registre et sauvegarde, départ (garnisons, chrono 30 / 10 ans,
autres cartes inchangées), seuils à l'échelle (pas de coalition au départ), croissance des Gardiens (forteresse, banque, plafond),
pas d'invasion depuis l'île, pas de guerre avec les Barbares, super banque, victoire « tout le territoire » qui exige les Gardiens,
IA par la mer (attaque et rassemblement), 6 ans de partie entre IA, textes (30 ans, aides, introduction, bulle), carte à l'écran
(pastille violette, un nom « ÎLE MYSTÉRIEUSE », un nom par bande), fiche des Gardiens, journal (« Gardiens », pas « Barbares »),
fichiers hors ligne et pureté. Tests adaptés : `v18-continent` (3 cartes au menu), `v18-3` (bulle « fin »), `v17-11` (ancres),
versions → 22.0.0.

### Vérifié dans Chrome mobile simulé (Playwright, 915 × 412, tactile, `dist/` sous `/frontieres-arken/`)
Menu (3 cartes, « 30 ans » / « Courte · 10 ans », fin le 31/12/2056) ; nouvelle partie Solmara sur la super-carte : 48 provinces,
5 noms de nations + 5 « TERRES SAUVAGES » + « ÎLE MYSTÉRIEUSE », 3 pastilles violettes, 10 ancres (les îles sans maître n'en ont
pas) ; dézoom complet (monde entier, océan seul autour) ; zoom moyen ; fiche du Sanctuaire (garnison ≈250, croissance, super banque,
pas de guerre avec les Barbares, victoire) ; fiche de l'Île aux Crânes (barbare) avec « ⚔ Attaquer » depuis l'Île du Soleil ;
débarquement réel (« Préparer un débarquement », 40 jours, confirmation) puis le temps avance : le convoi ⛵ est en mer (« 32 j ») ;
aide (« La super-carte », « Les Gardiens de l'île », « Les Barbares », « Routes maritimes »…). Aucune erreur de script (seul
`/favicon.ico` absent du serveur local).
Captures (`docs/assets/`) : `v22-menu-915x412.jpg`, `v22-introduction-915x412.jpg`, `v22-lancement-915x412.jpg`,
`v22-dezoom-915x412.jpg`, `v22-zoom-moyen-915x412.jpg`, `v22-fiche-s38-915x412.jpg` (Sanctuaire), `v22-fiche-s46-915x412.jpg`
(île barbare), `v22-attaque-ile-915x412.jpg`, `v22-confirmer-915x412.jpg`, `v22-convoi-915x412.jpg`, `v22-fiche-s35-915x412.jpg`
(île de Solmara), `v22-aide-915x412.jpg`.

### CI et PR
PR **#87**. `npm test` local : 1 375 tests, 0 échec (main V20 + V21 intégré). Workflow `Tests` : vert. `APK Android de bêta`
(lancé à la main sur la branche, il ne tourne seul que sur `main` / `mission/**`) : 1er essai en échec (téléchargement de
`kotlin-stdlib` refusé par Maven, réseau), relancé : vert. Relecture indépendante : à faire par le chef de projet.

### À faire valider par Jack (bêta)
1. **La forme** : un continent en anneau autour de la Mer intérieure (imposé par l'équité stricte qu'il a demandée : 5 parts
   identiques). Lisible et propre au téléphone ? Trop « rond » (souvenir de la « pizza » de la V18) ?
2. **30 ans** : toutes les parties simulées vont au chrono, aucune conquête totale (48 provinces dont 13 terres muettes et 10 îles).
   Un vrai joueur y arrive-t-il ? Sinon : moins de terres muettes, Gardiens moins forts en fin de partie, ou 35-40 ans.
3. **Partie courte à 10 ans** (même rapport que 20 / 7) : à confirmer.
4. **Les Gardiens** : 150 au départ, × 5 en 20 ans, forteresse 3 en 2043 ; requis pour gagner seul. Pris en médiane vers 7-8 ans.
   Bon rythme ? Super banque +3 or / mois par province (+6 au Sanctuaire) : assez « gros » ?
5. **Le fonceur gagne 91 % au classement** (bâtisseur 22 %, opportuniste 35 %) : le jeu est-il trop facile en attaquant sans
   relâche sur cette carte ? (sur l'anneau de la V19.1 : 29 % de victoires et 46 % éliminé). Levier possible : marge d'attaque des IA
   propre à la carte.
6. La répartition 2-2-1 des routes vers l'île des Gardiens (Valmorne seule face au Sanctuaire) : équitable à l'usage ?

## V22.0.1 — après la relecture de la PR #87 (22/12/2026)
**Relecture indépendante (chef de projet) : rien de bloquant.** Demandes traitées, sur la même branche, version **22.0.1** :
1. **Textes** : le message « il reste N terres à soumettre » (victoire en alliance retenue, `barbarian-remaining`) compte à part les
   provinces des Gardiens (« 1 terre barbare et 3 provinces des Gardiens » ; titre 👁 GARDIENS s'il ne reste qu'eux) ; refus de la
   victoire en alliance : « Il reste des Gardiens… » ; le liseré rouge « en guerre avec les Barbares » n'entoure plus l'île des Gardiens.
2. **Équilibrage** demandé : seuils en provinces × 1,5 (au lieu de 7/4 : coalition à 11 provinces et 5 d'avance, dissoute à 8 ;
   nation à achever 5) ; horde × 0,8 (au lieu de 0,6) ; seuils de phase de l'IA étirés à la durée de la partie (183 × 30 / 20 périodes).
   Leviers supplémentaires essayés (sondes de 10 parties fonceur, 80-90 % de victoires dans tous les cas) puis **retirés** car sans effet
   mesurable : marge d'attaque des IA − 0,15, quota d'attaques × 1,75 (pire : 90 %), recrutement + 2 lots, garnisons de départ 80.
   Le code des 3 leviers d'IA reste (à 0 sur la carte : `aiMarginAdd`, `aiAttackScale`, `aiSpendLots`).
3. **Conquête totale** : nouvelle ligne à l'écran 🏆 « 🏁 Conquête totale : vous tenez X provinces sur 48 — encore N, dont M sans maître ».
4. **Image** : rendue à 1,1 × le cadre → **2008 × 2090** (330 Ko, avant 2739 × 2850 et 470 Ko) ; netteté vérifiée en zoom moyen
   (capture `v22-zoom-moyen-915x412.jpg`) ; données de la carte identiques (seul `imagePixels` change).

### Batterie V22.0.1 (`tools/v22/resultats-v2201-final.json`, 150 parties, 50 par profil, Normal, 30 ans, 0 erreur)
| Profil | Victoires V22.0 → **V22.0.1** | Éliminé | Rang moyen | Provinces du joueur à la fin (sur 48) | Invasions : provinces perdues (> 4) |
|---|---|---|---|---|---|
| Fonceur | 91 → **86 %** | 0 → 2 % | 1,19 → 1,40 | moyenne 24, médiane 27, max 32 | 3,0 → 3,3 (24 %) |
| Bâtisseur | 22 → **24 %** | 0 → 0 % | 2,94 → 2,76 | moyenne 9, max 20 | 3,0 → 4,1 (44 %) |
| Opportuniste | 35 → **30 %** | 1 → 0 % | 2,38 → 2,58 | moyenne 10, max 25 | 2,4 → 3,5 (45 %) |

- **Objectif « fonceur 1er dans 35-50 % » non atteint** (86 %). Diagnostic (parties suivies mois par mois) : le fonceur prend une
  nation voisine en 4 mois dès la 1re année (Valmorne de 7 à 1 province) ; l'IA garde ses troupes étalées sur 7 provinces, ne recrute
  presque pas les 2 premières années et ne renforce une province attaquée que depuis ses voisines directes, avec une décision tous les
  10 jours. C'est la défense générale de l'IA (`aiDefend`, commune aux 3 cartes), pas un réglage de la carte : à décider avec Jack.
- **Conquête totale** : toujours aucune en 30 ans ; le joueur le plus actif finit avec 27 provinces en médiane (max 32 sur 48 ;
  0 partie à 40 ou plus). Règle inchangée, comme demandé ; la ligne 🏆 permet au joueur de voir où il en est.
- Équité par nation (50 par profil, ± 14 points) : fonceur 70 % en Solmara contre 90 % ailleurs (déjà 70 % en V22.0 : à surveiller) ;
  bâtisseur et opportuniste dispersés sans ordre stable. Gardiens pris dans 68 à 94 % des parties (médiane 6,6 à 7,9 ans), îles barbares en ~2,7 ans.

### Réalisé V22.0.1
Tests : `tests/v22-supercarte.test.js` (+3 : seuils/horde/phases, textes Gardiens et liseré, ligne 🏆) ; `npm test` 1 378 tests, 0 échec.
Parcours Chrome refait (915 × 412) : menu, partie, dézoom, zoom moyen (image 2008 px nette), fiches, débarquement, **écran 🏆** (« vous
tenez 7 provinces sur 48 — encore 41, dont 13 sans maître »), aide ; aucune erreur de script. Nouvelle capture `v22-classement-915x412.jpg`.

## Reprise
- Si une session reprend ce chantier : branche `v22-super-carte` ; batterie `node tools/v22/supercarte.mjs --n=100 --processus=2
  --etiquette=v22-final --cartes=supercarte --profils=fonceur,batisseur,opportuniste --difficultes=normal` (lancée depuis une copie du
  dépôt pour ne pas mélanger deux versions du code) ; parcours Chrome : `tools/v22/parcours-playwright.mjs`.

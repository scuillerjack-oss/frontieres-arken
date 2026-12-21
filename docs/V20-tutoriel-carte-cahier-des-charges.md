# V20 — Tutoriel jouable sur sa propre mini-carte

Demande de Jack (15/12/2026, 7 h 35) — retour reçu plusieurs fois des bêta-testeurs, **point faible n°1 du jeu** :
« 90 % des joueurs ne liront pas en entier. Le jeu est un peu complexe : si le joueur n'y comprend rien, il abandonne en
5 minutes. Il faut un tutoriel jouable et rejouable à n'importe quel moment, sur une mini-carte qui réunit les deux cartes.
Le tutoriel dit « cliquez ici » et **montre** : un point s'affiche, le joueur clique sur le point. Quand il faut aller
ailleurs, **la carte bouge toute seule** jusqu'au bon endroit. Il doit faire un peu tout ce qui est possible : déplacer des
troupes de A à B, recruter, construire, déclarer la guerre, faire une alliance, prendre la mer, faire des bateaux,
affronter les barbares… C'est presque le tutoriel qui joue. » Priorité : juste après les V19.2 et V19.3.

Base : le tutoriel V18.3 (4 chapitres, 23 étapes, contour vert `tuto-target`, sur la carte des îles) — on garde le moteur
d'étapes, les chapitres, la sauvegarde à part, la règle « pas de pub », et on le refait sur une carte dédiée.

## 1. La mini-carte du tutoriel
- Carte **dédiée** (`arken-tuto`), petite : ~10-12 provinces, générée par les outils de `tools/carte/` dans le style des
  vraies cartes. Elle réunit : une **partie continentale** (4-5 provinces du joueur + 1 voisin), **une bande barbare**,
  et **une petite île** de l'autre côté d'un bras de mer avec un port (alliance, convoi, navire de guerre).
- 3 nations seulement : le joueur, un voisin ennemi, un allié possible sur l'île. Caractères fixes, scriptés pour que
  chaque étape réussisse (pas de hasard qui fait échouer le joueur). Identifiants propres (`t01`…), jamais mélangés aux
  sauvegardes réelles.

## 2. Montrer au lieu d'expliquer
- **Point pulsant** (gros, visible, animé) posé exactement sur ce qu'il faut toucher : province, bouton, ligne d'une fenêtre.
  Le reste de l'écran est légèrement assombri ; seul l'élément visé est touchable (un toucher ailleurs ne casse rien).
- **La caméra bouge seule** : avant chaque étape, la carte glisse et zoome toute seule vers la cible (ex. de la province
  de départ à la province d'arrivée, puis vers le port, puis vers l'île). Le joueur ne cherche jamais.
- **Bulle d'une phrase** (≤ 15 mots) : quoi faire. Le « pourquoi » en une demi-phrase, ou au ✓ de réussite.
  Exemple : « Touchez Haut-Bois. » → ✓ « Voilà votre armée : elle protège la province. »
- Le temps n'avance que quand l'étape le demande (« regardez votre armée marcher ») et en accéléré.

## 3. Les chapitres (courts, chacun ~1 min, chacun jouable seul)
1. **Premiers pas** : toucher sa capitale · ▶ / ⏸ · lire or et vivres.
2. **Développer** : construire une ferme (vivres) · une banque (or) · recruter dans une autre province.
3. **Bouger** : déplacer des troupes de A à B · regrouper deux armées avec **Grouper** et un point de rendez-vous.
4. **La guerre** : déclarer la guerre / attaquer le voisin · regarder la bataille 
5. **Les Barbares** : la bande sauvage, ses terres fertiles, la prendre · on ne gagne pas tant qu'il reste des Barbares.
6. **La mer et les alliés** : proposer une alliance (Échanges : Oui/Non) · construire un navire · envoyer un convoi vers l'île.
- **Obligatoire au premier lancement : chapitres 1 à 4** (de quoi jouer une vraie partie). 5 et 6 proposés ensuite, et
  rappelés par une bulle la 1re fois que le joueur rencontre les Barbares ou la mer en vraie partie.
- Menu 🎓 Tutoriel (accueil et ⚙) : reprendre, ou rejouer n'importe quel chapitre à tout moment.
- Barre de progression simple « Chapitre 3/6 » ; écran de fin de chapitre (Continuer / Plus tard).

## 3 bis. Fonctions, pas détails (Jack, 15/12, 7 h 44)
- On apprend les **fonctions** du jeu et comment il marche ; pas les détails que le joueur découvre seul en jouant
  (ex. : des armées ennemies qui se croisent se battent — inutile de l'expliquer).
- Une info utile (durée d'une construction, durée d'un recrutement : 30 j, 60 j…) est **entourée en vert une seule fois**,
  au moment où le joueur fait l'action (ex. il touche Recruter → la durée est entourée), avec un petit bouton « Suivant ».
- Chapitres à ajuster en conséquence : le chapitre 4 n'enseigne pas les rencontres en chemin.

## 4. Règle permanente
**Chaque nouvelle règle du jeu passe par le tutoriel** (étape jouable ou bulle de vraie partie), jamais par un pavé de texte.
Les bulles contextuelles de vraie partie (V18.3 §3) restent, au même format : une phrase + le point sur l'élément concerné.

## 5. Contraintes
- Sauvegarde de tutoriel distincte (nouvelle version, `TUTO_VERSION` monte) ; la vraie partie n'est jamais touchée.
- Un joueur qui a fini l'ancien tutoriel n'est pas obligé de refaire le nouveau (« Tutoriel (nouveau) » sur l'accueil).
- Aucune pub, Premium ou 🎁 pendant le tutoriel. Lisible en paysage 915 × 412.
- Moteur : réutiliser le vrai moteur (pas de faux écrans), seuls le scénario et la carte sont propres au tutoriel.

## 6. Contrôles
Tests : chaque chapitre se joue de bout en bout avec le vrai moteur ; aucune bulle > 15 mots ; chaque étape a une cible
visible à l'écran après le mouvement de caméra. Parcours Playwright complet des 6 chapitres avec captures et une courte
vidéo/GIF du chapitre 3 (caméra qui bouge, point pulsant). Relecture indépendante. Version 20.0.0.

## Réalisé
- **Mini-carte `arken-tuto`** générée par `tools/carte/tuto-v20.py` (même cadre 1826 × 1900 et même rendu que les vraies cartes :
  relief, forêts de Valmorne, neiges d'Oroël, ocres de Roc-Épine, landes sombres des Barbares) → `assets/carte-arken-tuto.jpg`,
  `src/map/arken-tuto-data.js`, `src/map/arken-tuto-map.js`. 11 provinces `t01…t11` : Valmorne (4, port Port-Clair), Oroël (2),
  bande sauvage (2), île de Roc-Épine (3, port Port-Ocre), une route maritime. `validate-map.js` : dérogation `tutorial: true`
  (3 nations, nombre libre de provinces) qui ne relâche jamais les vraies cartes. `maps.js` : carte connue (reprise) mais jamais
  au menu. Marches courtes (≈ 15 jours).
- **Scénario** (`src/presentation/tutorial.js`, `TUTO_VERSION` 200, sauvegarde `frontieres-arken-tutoriel-save` à part) : aucune
  IA, tout est scripté pour réussir — garnison de Gué-du-Loup réglée sur l'armée de Marche-Sud au moment d'attaquer
  (`tutorialSetup` 'battle-garrison' : la bataille dure quelques assauts et se gagne), terre sauvage faible, **Roc-Épine propose
  l'alliance** (vraie proposition du moteur, Oui / Non ; refusée, elle revient), troupes remises au port si le groupe l'a vidé.
- **6 chapitres** (obligatoires 1 à 4 au premier lancement ; 5 et 6 ensuite) : Premiers pas (capitale, ▶, ⏸, or, vivres) ·
  Développer (ferme, banque, recruter à Boisclair) · Bouger (Valmorne → Marche-Sud, regarder la marche, **＋ Grouper** Boisclair +
  Port-Clair au rendez-vous) · La guerre (attaquer Gué-du-Loup = déclarer la guerre, ⚔ la bataille, les assauts) · Les Barbares
  (toucher la terre sauvage, l'attaquer, « aucune terre barbare ne doit rester ») · La mer et les alliés (Oui à l'alliance,
  navire de guerre, convoi vers l'île). Pas d'étape sur les rencontres en chemin (« fonctions, pas détails »).
- **Montrer** (`src/presentation/ui/tutorials.js`, `v5.css`, `index.html`) : point pulsant `#tutoDot` posé sur la cible (sur le
  repère de la province pour la carte), voile `#tutoShade` qui assombrit le reste ; **seul l'élément visé est touchable**
  (`guardTouch` : un toucher ailleurs ne fait rien, le point « tressaute » ; la bulle, ✕, Annuler et ⏸ restent touchables). Chaque
  cible a sa phrase (« Touchez Valmorne. » → « Touchez « Construire ». » → …). **Caméra** : `glideTo` (map-view.js) glisse et zoome
  en 0,9 s vers les provinces de l'étape, puis vers la destination quand elle sort du cadre ; calcul pur `tutorialCamera`, le même
  dans les tests. ✓ de réussite avec son « pourquoi » (3,5 s). Étapes « regarder » en accéléré (×4, vitesse réservée au tutoriel,
  `realtime-clock.js`). Barre de chapitres sur l'écran de fin de chapitre ; progression « Chapitre 3/6 ».
- **Info entourée une seule fois** avec « Suivant » : durée du chantier (ferme), durée de formation (fantassins), durée du navire
  (`data-duration` dans les fenêtres Construire et Recruter ; lue dans les règles ; retenue dans `tutorialRun.infos`).
- Menu 🎓 (accueil, ⚙) : reprendre ou rejouer chacun des 6 chapitres ; un joueur qui avait fini l'ancien tutoriel n'est pas forcé
  (accueil « 🎓 Tutoriel (nouveau) »). Aucune pub, Premium ni 🎁 (règles existantes inchangées). « ＋ Grouper » n'est plus masqué
  dans le tutoriel.
- **Bulles de vraie partie** (`TUTORIAL_TIPS`) : une phrase (≤ 15 mots) + le point sur l'élément quand il est à l'écran ; nouvelles
  bulles « Barbares » (renvoie au chapitre 5) et « La mer » (1er port touché, renvoie au chapitre 6). Le détail (20 ans, points du
  classement…) reste dans l'aide « ? ».
- Échanges (V19.3, PR #79 pas encore fusionnée au 20/12) : la cible « Oui » de la ligne Échanges (`[data-answer-from][data-accept="1"]`)
  est déjà prévue ; en attendant, la fenêtre de proposition Oui / Non s'ouvre seule.
- **Tests** : `tests/v20-tutoriel.test.js` (12 tests : carte, moteur sur la mini-carte, chaque chapitre joué seul et tout d'affilée
  avec le vrai moteur, aucune bulle > 15 mots — étapes, cibles, ✓, variantes, bulles de vraie partie —, info entourée une fois,
  point / voile / blocage / caméra, cible visible en 915 × 412 après la caméra, sauvegarde à part, ancien tutoriel non forcé, pas de
  pub, vitesse ×4, scénario réglé) ; `tests/helpers/tutorial-play.js` refait ; anciens tests du tutoriel (v17-9, v18-3, v17-17…v19-1)
  adaptés au nouveau contenu ; version 20.0.0.
- **Parcours Playwright** (Chrome mobile simulé 915 × 412, en touchant uniquement le point, `/home/claude/pw/v20.mjs`) : 1er
  lancement → tutoriel obligatoire, **6 chapitres joués jusqu'au bout sans aucune étape passée de force**, aucune cible hors de
  l'écran, aucune erreur (hors favicon), sauvegarde du tutoriel effacée à la fin, vraie partie jamais écrite. Captures
  `docs/assets/v20-ch1-…` à `v20-ch6-…`, `v20-fin-chapitre-4.jpg`, et 8 images successives du chapitre 3 (`v20-ch3-camera-08…15`,
  la caméra qui glisse de Valmorne à Marche-Sud puis au groupe).
- Défauts trouvés au parcours et corrigés : la phrase de la bulle était cachée dans les fenêtres (règle paysage de la V17.9 : seule
  la mission se cache désormais) ; une 2e fenêtre de proposition s'ouvrait après le Oui ; port vidé par le groupe → convoi impossible.
- Relecture indépendante (rien de bloquant), retouches : le bandeau du temps affiche la vraie vitesse du tutoriel (« TUTORIEL · 4 J/S »,
  `daysPerSecond`) ; ce que disaient les anciennes bulles longues reste dans l'aide « ? » (nouvelles entrées `build-more`, `joint`,
  `help-lock`, `rupture` ; fin de partie déjà dans `endgame`) ; le point d'une bulle de vraie partie disparaît à sa fermeture
  (`clearTipTarget`). `npm test` : 1235/1235.
- Intégration de main (21/12, 19.6.7 : V19.2 à V19.6) : chapitre « Bouger » par la **pastille de troupes touchable** (V19.4 :
  `troopTapOptions.inTutorial = 'troops'`, cible `#mapWorld .troop-hit[data-troops=…]`, puis « Déplacer / Attaquer » et
  « ＋ Grouper » de la fiche Troupes) ; **alliance dans Échanges** (V19.3 : le point montre « Échanges », puis « Oui » sur la
  ligne « À répondre ») ; but du jeu et bulle « fin » lus dans `victory-texts.js` (V19.6 : tout le territoire) ; prix et forces
  des unités lus dans les règles (V19.5) ; vivres de départ ramenés à ≈ +19 / jour (fermes niveau 1) : l'étape « ferme » reste
  crédible. Version 20.0.0 gardée. Parcours Playwright complet repassé (6 chapitres, aucune étape passée de force, aucune cible
  hors écran), captures mises à jour (+ `v20-ch3-pastille.jpg`).

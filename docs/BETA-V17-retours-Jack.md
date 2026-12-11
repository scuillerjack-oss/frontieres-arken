# Bêta V17 (temps réel) — retours de Jack

Fichier vivant : chaque retour de Jack est ajouté ici **dès qu'il arrive**, puis coché quand il est corrigé
(version + Pull Request). Ce fichier est la mémoire entre les conversations : ne jamais garder un retour
seulement dans une conversation ou dans un fichier local.

Version testée : `v17.10.1+947c86f` (APK de bêta, téléphone Xiaomi, paysage).

## Note du 22/11/2026
Un premier fichier de retours, créé dans une autre conversation, n'a jamais été poussé sur GitHub : il est perdu.
Les phrases de Jack de cette conversation-là sont à lui redemander ; elles seront recopiées ici mot pour mot.

## Retours reçus le 22/11/2026 (captures d'écran, 8 h 22 – 8 h 30)
Constatés sur les 4 captures envoyées avec le retour bêta :

- [ ] R1 — Diplomatie : Oroël écrit « La tension entre nous atteint 10 % » alors que la fenêtre de réponse
      affiche « TENSION 30 % (TENDU) ». Les deux chiffres doivent être les mêmes (ou le message doit dire
      clairement de quel moment il parle).
- [ ] R2 — Bandeau d'annonces tronqué : « En pause — touchez ▶ pour faire avancer le… »,
      « Roc-Épine → vous : « Vous avez toute ma… » ». Le texte doit être lisible en entier (2 lignes, défilement
      ou toucher pour lire).
- [ ] R3 — Vivres affichés avec une décimale (« 922,5 ») : afficher un nombre entier.
- [ ] R4 — Les grands noms de nations (OROËL, VALMORNE, SOLMARA…) passent sous / sur les boutons (roue des
      réglages, drapeaux, étoiles de capitale, effectifs « 218 ») et les masquent. Boutons, drapeaux et chiffres
      doivent toujours rester lisibles au-dessus des noms.

## Retours écrits de Jack (à recopier mot pour mot)

### 22/11/2026 — 8 h 36
> Petite incohérence dans le message que je reçois. Le conquérant me parle lui-même de la tension, mais surtout des
> pourcentages de tension. À la limite qu'ils me disent que nos deux pays commencent à être tendus, alors qu'en réalité
> 10% c'est encore très faible, mais dans l'idée pourquoi pas. En revanche qu'ils me parlent de pourcentage, c'est assez
> incohérent. Dans la vraie vie, le président de la France ne va pas aller voir le président italien pour lui dire
> « Nos tensions sont de 45%, tu vois ? » Ensuite, il y a un espèce de drapeau sur ma nation, je ne sais pas ce que c'est.
> Ensuite, il faut réellement pouvoir dézoomer, parce que là, on est trop zoomé, il y a trop d'informations d'un coup.
> C'est compliqué d'arriver à trier et donc à jouer. Ça fait mal au cerveau, ça fait mal aux yeux, c'est pas précis.
> Autre élément super important, n'oublie pas la distance entre l'île mystérieuse et les autres nations, de préférence
> égale. Pour le schéma des traits en pointillés qui désignent les lignes maritimes, en soi c'est pas compliqué. Chaque
> nation est reliée par un trait direct, qui ne tourne pas, qui est droit, qui est direct, à une autre nation, et chaque
> nation possède deux ports, qui sont reliés les uns aux autres dans une forme de grand cercle, comme ça. Au milieu, il y
> a l'île mystérieuse, beaucoup plus petite. Chaque port est relié à cette île mystérieuse. En ligne droite, pareil, pas
> de virage.

Traduit en tâches :
- [ ] R1 (remplacé) — Les dirigeants ne citent **jamais** de pourcentage de tension dans leurs messages : des mots
      (« nos relations se tendent », « la tension monte entre nous »…), adaptés au niveau réel (10 % = encore faible :
      pas de « tension » dramatique). Les pourcentages restent seulement dans l'interface (en-tête, conséquences).
- [ ] R5 — Drapeau sur la nation du joueur incompris : c'est l'emblème posé sur la capitale. Le rendre compréhensible
      (fiche/aide au toucher, ou le retirer si l'étoile de capitale suffit).
- [ ] R6 — Pouvoir vraiment dézoomer : voir tout le monde d'un coup, moins d'informations à la fois, plus lisible et précis.
- [ ] R7 — Routes maritimes : traits droits, sans virage. Chaque nation a 2 ports ; les ports relient les nations voisines
      en un grand cercle ; l'île mystérieuse, beaucoup plus petite, est au centre et chaque port y est relié en ligne
      droite. Distance (durée de trajet) île mystérieuse ↔ chaque nation : égale.

### 22/11/2026 — 8 h 38 (dont phrases retrouvées du rapport commencé dans l'autre conversation)
> Par exemple, dans cette partie, j'ai Solmara. Je suis même pas sûr de savoir quelles sont mes deux provinces qui
> possèdent un port d'entrée de jeu. Car le logo du port n'a plus l'air d'être présent.
>
> Ok, d'accord, j'ai compris. Visuellement, il faut espacer un petit peu tout ça, parce que là, ça fait très brouillon.
> Et les traits en pointillé qui désignent les lignes maritimes se croisent, c'est pas très propre. Je sais que mon
> croquis s'était fait sur un morceau de béton avec un crayon à main levée. Je vais essayer de te faire un truc un petit
> peu plus propre pour que tu comprennes ce que j'ai en tête. Mais dans tous les cas, dans un premier temps, tu peux les
> espacer un peu. Il faut que l'île mystérieuse soit vraiment un genre d'îlot central. Visuellement, il faut qu'on
> comprenne aussi au premier coup d'œil que c'est plus long d'aller à l'île mystérieuse que d'aller sur une autre nation.
> Là, on a l'impression que c'est pareil. On a même l'impression que l'île mystérieuse est plus proche de certaines îles
> que d'autres. Par exemple, on a l'impression que Noir Flamme est plus loin que Rogue Épine.
>
> Petite photo histoire que tu comprennes bien, là je suis dézoomé au maximum donc je vois pas du tout l'ensemble de la
> carte. Et j'ai l'impression d'avoir deux fois le même ennemi autour de moi tellement que les territoires sont
> rapprochés. Donc il faut vraiment faire quelque chose. Ensuite, le nom de l'île du milieu. J'ai l'impression
> qu'actuellement c'est Noir Flamme. Je voulais l'appeler île mystérieuse pour qu'elle ait un nom vraiment différent des
> autres nations. Puisque c'est pas une nation, c'est juste une île avec une seule province. Alors je l'ai peut-être mal
> vu parce que justement je peux pas dézoomer comme il faut. Mais au cas où je le redis, l'île mystérieuse c'est juste
> une seule province, visuellement beaucoup plus petite que les 5 autres nations. Et qui porte le nom de île mystérieuse.
>
> J'ai commencé la bêta, je vais te faire plusieurs rapports, comme ça tu peux bosser au fur et à mesure dessus. Il
> faudrait qu'on puisse dézoomer un peu plus pour pouvoir voir la carte dans son ensemble. Et il faudrait justement
> que... Comment je peux expliquer ? En gros, par exemple, les deux territoires de Valmore visibles, donc le même
> territoire mais plusieurs fois sur la même carte, puisque c'est ce qu'on voulait, que la carte puisse défiler, ils
> sont trop proches. On a l'impression qu'il y a 15 territoires en fait. Donc il faut qu'ils soient quand même un peu
> éloignés. Je sais pas comment expliquer. Il faut que visuellement on n'ait pas l'impression qu'il y ait deux
> territoires de Valmorne, etc. Il faut que déjà ce soit visible quand on dézoome. Alors évidemment il faut que ce soit
> visible quand on zoome, mais alors il faudrait tourner un petit peu quand même, tu vois.

Traduit en tâches :
- [ ] R8 — Ports invisibles : l'icône de port doit apparaître sur les 2 provinces portuaires de chaque nation (dès le début).
- [ ] R9 — Espacer les nations (aspect brouillon) ; routes maritimes qui ne se croisent pas.
- [ ] R10 — Île mystérieuse = vrai îlot central, à égale distance de toutes les nations, et visiblement plus loin
      (et plus longue à rejoindre) qu'une nation voisine.
- [ ] R11 — Île mystérieuse : une seule province, beaucoup plus petite que les nations, nommée « Île mystérieuse »
      (vérifier qu'aucun nom de nation, ex. Noireflamme, ne s'affiche dessus).
- [ ] R12 — Carte qui boucle : les copies d'une même nation sont trop proches (« on a l'impression qu'il y a 15
      territoires ») ; plus d'océan entre deux répétitions, pour qu'on ne voie jamais deux fois la même nation à l'écran
      en même temps, ou presque. Avec R6 (dézoom).
- Plus tard : Jack enverra un schéma plus propre du plan des routes.

### 22/11/2026 — 8 h 42 — schéma des routes (`docs/assets/schema-routes-jack-2026-11-22.jpg`)
> Je te fais un schéma de ce que j'aimerais. C'est à main levée, évidemment. Mais au moins, tu comprendras un petit peu
> mieux. Chaque espèce de cercle dessiné à main levée, volontairement pas droit, et coupé en 4, sont les nations. Le
> cercle au milieu est l'île mystérieuse. C'est à main levée, donc l'échelle n'est pas bonne. C'est juste pour que tu
> comprennes les axes maritimes que j'aimerais. Sur mon schéma, je vais les faire de 2 couleurs pour que tu puisses les
> voir du premier coup d'œil. En rouge, ce sont les axes maritimes, les routes maritimes entre nations. Et en vert, ce
> qui permet d'aller à l'île mystérieuse. Comme tu peux le voir, même sans passer par l'île mystérieuse, chaque nation
> sont reliées les unes aux autres. Je me fiche que ça fasse la forme d'un triangle, d'un rectangle, ou de que sais-je.
> Du moment que chaque port est relié à l'île mystérieuse, et comme tu le sais, il y a 2 ports par nation.

Lecture du schéma (précise R7/R9/R10) : 5 nations (4 provinces chacune) disposées en couronne autour de l'île.
Chaque nation a 2 ports, un à chaque extrémité, tourné vers sa voisine. **Rouge** : routes courtes port à port entre
nations voisines (5 routes, l'anneau). **Vert** : 10 routes droites, une par port, vers l'île mystérieuse au centre
(longues, toutes de même longueur). Aucun croisement.

### 22/11/2026 — 8 h 46 (`docs/assets/beta-v17-zoom-max-2026-11-22.jpg`)
> Une autre "preuve" que de zoomer est indispensable ! Comme tu peux le voir sur la photo, je suis dézoomé au maximum.
> Je ne vois même pas les informations complètes de mon pays. Je ne parle même pas de celles des autres.

→ Confirme R6 (priorité haute). Sur la capture : au zoom minimal, Solmara ne tient même pas à l'écran ; une armée
en marche (« 30 j ») est cachée sous la barre du temps en bas ; vivres encore à virgule (R3).

### 30/11/2026 — 9 h 22 — bêta V17.12 (traité en V17.13)
Retours de Jack (résumés) :
1. En glissant à droite ou à gauche pour regarder la carte, parfois ça dézoome. → **corrigé** (doigt « fantôme »).
2. Attaque de l'île mystérieuse avec un allié : il ne rejoint que quand il reste ~80 troupes à tuer. → **corrigé** (départ
   commun le même jour).
3. 1 300 soldats contre 1 000 sur l'île et « je me suis fait déglinguer » ; l'île finalement prise. → **issue probable**
   affichée avant d'attaquer (la garnison compte 18 blindés : 15 330 PV contre 13 000).
4. Idée : **point de rassemblement** pour attaquer avec un allié (l'île ou une nation), sur le port de la nation concernée
   si les deux territoires sont opposés. → **fait**.
5. Les caractères des dirigeants ne changent pas d'une partie à l'autre (« si le Traître est Noireflamme à la 1re partie,
   il ne peut pas l'être à la 2e »). → **fait** (jamais le même caractère que la partie précédente).
6. « La capitale d'Oroël est sur le port, c'est la seule nation comme ça. » → **vérifié, non modifié** : 4 capitales sur 5
   sont des provinces portuaires (Roc-Épine, Noireflamme, Oroël, Solmara) ; seule Valmorne a sa capitale à l'intérieur.
   Question posée à Jack.
7. Déplacement de plusieurs provinces en une seule action, même à l'autre bout de la carte. → **fait** (itinéraires).
8. Dézoom complet : du vide à gauche et à droite → **continents décoratifs** (« Terres inconnues »), accessibles un jour
   dans une mise à jour.

### 30/11/2026 — 15 h 24 — capitales (traité en V17.14)
« Déplace les capitales en dehors des ports pour chaque nation. » → **fait** : Faucongris, Cendrelac, Tréfond, Clairazur
(Valmorne inchangée).

### 30/11/2026 — 15 h 46 — recrutement, routes, vitesse (traité en V17.15)
1. Recrutement classé du moins puissant (en haut) au plus puissant (en bas), prix cohérents ; l'artillerie trop faible pour
   son prix → la rendre un peu plus puissante plutôt que moins chère.
2. Routes maritimes pour que chaque nation puisse aller chez chaque nation ; un seul port par nation.
3. Vitesse : le ×2 actuel devient la vitesse normale, et le futur ×2 vaut le ×4 actuel (gagner de l'or plus vite, joueur
   plus accro).

### 30/11/2026 — 20 h 57 — caractères, Valmorne, tutoriel (traité en V17.17)
1. Valmorne : le bonus retiré en V17.16 doit être remplacé par un bonus juste — Valmorne ne doit pas être lésée par
   rapport aux autres nations, surtout quand le joueur choisit sa nation.
2. Héros : ne pas le rendre plus lent à se liguer (réglage V17.16 à retirer). Règle voulue : dès qu'une nation est en
   guerre contre deux autres (en même temps ou l'une après l'autre), le Héros essaie d'intervenir.
3. Traître : propose des alliances qu'il annule lui-même ; il reste un traître.
4. Conquérant : veut conquérir la carte, donc agressif. Il n'a pas besoin de gagner toutes les parties : bons ou mauvais
   choix selon les parties, mais toujours agressif. Cohérent avec la difficulté (facile, normal, difficile).
5. Bâtisseur : construit avant tout ; mais face à une nation extrêmement dangereuse (qui a envahi 2 ou 3 nations, joueur
   compris), il peut s'allier, par exemple avec le Héros, pour la contrer.
6. Rencontre en mer : la pause et la question sont parfaites (même 5 minutes réelles, pas de problème). Si le joueur
   « laisse passer » mais que l'autre dirigeant décide d'attaquer quand même, le combat a lieu, avec un message au journal.
7. Tutoriel : à mettre à jour à chaque nouvelle version (très important) ; OBLIGATOIRE au premier lancement, rejouable à
   tout moment. Retour bêta : une fois lancé, le jeu devient facile et addictif, mais un joueur qui l'aurait téléchargé
   l'aurait désinstallé, trop complexe au début.

### 30/11/2026 — 20 h 58 — aide alliée qui repart aussitôt (traité en V17.16.1)
« Un allié m'a envoyé des troupes par la mer pour m'aider ; les troupes sont arrivées puis sont reparties instantanément. »
→ **corrigé** : l'aide envoyée chez un allié reste bloquée 90 jours (IA comme joueur, décision de Jack de 21 h 02), prolongée
tant que la guerre contre l'agresseur dure ; retour anticipé seulement si la capitale de l'aidant est en grand danger. En plus
(Jack, 21 h 12) : une guerre entre l'invité et l'hôte fait attaquer les troupes stationnées sur place (« ⚔ Trahir »).

### 01/12/2026 — 7 h 44 — rediriger les troupes (traité en V17.18)
« Quand des troupes sont en déplacement, peu importe qu'elles soient en train d'attaquer, en train de revenir, etc., il faut que
le joueur puisse déplacer ses troupes à n'importe quel moment. […] Ça fait 80 jours que les troupes sont parties pour attaquer
Y ; il préfère attaquer Z alors que les troupes sont encore en mer : il attaquera Z. […] Si les troupes sont renvoyées à la
maison parce qu'une alliance a été rompue et que le joueur décide de les envoyer ailleurs, il faut qu'il puisse cliquer dessus
et les envoyer ailleurs. Évidemment, les autres dirigeants (IA) doivent pouvoir le faire également. »
→ **fait** : bouton « 🧭 Rediriger » sur toute armée ou tout convoi à soi en mouvement (aller, retour, rappel, itinéraire,
convoi renvoyé) ; en mer, le convoi change de cap là où il est. Les IA redirigent aussi. Règles : cahier V17, section V17.18.

### 01/12/2026 — 8 h 02 — durée des trajets (traité en V17.18)
« Avant de valider tout déplacement, le joueur voit clairement le nombre de jours que ça prendra. Quand une armée est en route et
qu'on clique dessus : les jours restants avant d'arriver. » → **fait** : « ⏱ Arrivée dans N jours — le … » dans la fenêtre
d'ordre (renfort, aide chez un allié, attaque, débarquement, itinéraire, envoi au point de rassemblement), dans sa confirmation,
dans l'attaque groupée ⚑ (chaque armée et l'arrivée commune) et dans la redirection (jours restants actuels + durée vers la
nouvelle cible) ; fiche d'une armée en route et « Troupes en route » : jours restants jusqu'à la destination finale, mis à jour
chaque jour. Le compte à rebours de renvoi après une rupture d'alliance est traité par l'équipe V17.19.

### 01/12/2026 — 8 h 06 — point de rassemblement ⚑ sans allié (traité en V17.18)
« Le point de rassemblement doit aussi servir sans allié : avec des troupes éparpillées, le joueur choisit un point, y envoie
plusieurs armées, puis lance une grosse attaque groupée (ou toutes partent pour arriver le même jour). » → **fait** selon la précision
de Jack (8 h 30, sélection multiple) : « ＋ Grouper » sur une province ou une armée en route, toucher d'autres troupes (ajouter /
retirer, compteur, annuler), puis la destination : « ⚑ Rassembler » (toutes arrivent le même jour, chez soi ou chez l'adversaire)
ou « ⚔ Chacune de son côté » (arrivées différentes, affichées).

### 01/12/2026 — 8 h 30 — sélection multiple pour le rassemblement (traité en V17.18)
Toucher une de ses troupes → « ＋ Grouper » → toucher d'autres troupes → destination : point de rassemblement ⚑ ou attaque
directe (arrivées à des moments différents, affichées). → **fait** (voir 8 h 06).

### 01/12/2026 — bêta (APK, Xiaomi, paysage) — trois bugs urgents (traités en V17.18.1)
1. « Parfois il y a comme un voile noir qui prend la moitié de l'écran, qui disparaît quand on zoome et réapparaît quand on
   dézoome. » → **corrigé** : au zoom minimal la carte n'occupait que 72 % de la hauteur et la glisse verticale pouvait la
   pousser vers le bas ou le haut : jusqu'à ~45 % de l'écran n'était plus couvert (fond noir sur le téléphone). Fond de mer
   autour de la carte (dans le même calque) : l'écran est couvert à tout zoom, à toute position, raccord de la boucle compris.
   La carte n'est plus gardée en permanence en « calque figé » (redessinée à l'échelle du zoom après chaque zoom).
2. « Une demande d'action (ex. recruter x blindés) ne marche pas, je dois retourner sur la carte et recommencer. » →
   **corrigé** : les refus (trésor insuffisant, usine requise, province assiégée, « choisis au moins un lot »…) s'affichaient
   SOUS la fenêtre ouverte, donc invisibles : ils s'affichent maintenant dans la fenêtre. La commande est vérifiée en entier
   avant de payer (plus de commande à moitié passée), la province est fixée à l'ouverture, une province assiégée est annoncée
   dès l'ouverture, et la carte / la fiche ne sont plus redessinées pendant qu'un doigt touche l'écran.
3. « Lorsqu'on attaque une nation, les navires de guerre repartent d'où ils viennent […] il faudrait qu'ils restent dans le port
   qu'ils viennent de prendre (s'ils ont gagné la bataille évidemment). » → **corrigé** pour le joueur et les IA : après une
   victoire, l'escorte reste au point de port conquis (port construit ou non) ; défaite : retour au port de départ comme avant.

### 01/12/2026 — décisions de Jack : Facile, caractères, rupture, durée (traitées en V17.19)
1. « Seul le niveau facile est à simplifier » (un bêta-testeur a enfin gagné en Facile après beaucoup d'essais) → **fait** :
   un an sans être attaqué, IA plus prudentes contre le joueur, Héros et coalition moins prompts, trêves plus faciles. Normal et
   Difficile identiques (empreintes 40 / 40). Joueur simulé en Facile : 13 → 24 victoires sur 100, éliminé 47 → 39.
2. Conquérant agressif mais pas précipité, qui souffle s'il s'épuise → **fait** (2 fronts au plus, marges plus sûres, « épuisé »).
3. Traître : alliance maintenue, troupes envoyées chez l'allié, guerre de l'intérieur, plus de fausses alliances → **fait**
   (aide piégée ; 6,1 → 9,2 alliances par partie). Caractères secrets et tirés au hasard (vérifié).
4. Rupture sans guerre : renvoi après ~10 secondes réelles avec compte à rebours visible, joueur et IA → **fait** (10 jours en
   ×1, 20 en ×2 ; bandeau ⏳ qui ouvre la Diplomatie, fiche, journal).
5. Durée de partie (8 h 06) → **non allongée** : les parties ne sont pas trop rapides (1 h 31 en ×1, presque toutes au chrono) et
   allonger ne les ferait pas finir par une victoire. Question posée : une victoire par domination ?

### 02/12/2026 — débat du matin : durée, victoire en alliance, bilan, simulations (traités en V17.20)
1. « Une partie doit finir parce qu'on a gagné ou perdu ; le chrono n'est qu'un garde-fou » → **fait** : 20 ans au lieu de 15
   (fin le 31 décembre 2046, ≈ 2 h en ×1) ; l'IA garde le rythme des parties de 15 ans.
2. Victoire en alliance pour le joueur seulement → **fait** : il ne reste que vous et vos alliés, 15 jours sans guerre →
   « Félicitations ! Vous et votre allié êtes les derniers survivants. » (Terminer / Continuer, temps arrêté). Compte comme une
   victoire ; la victoire totale garde le titre « Maître d'Arken ». Le Traître, dernier allié, peut trahir pendant les 15 jours.
3. Pas de domination ni de capitulation → **respecté** (rien ajouté).
4. Bilan de fin → **fait** : une ligne en tête de l'écran de fin (victoire totale / en alliance / défaite / chrono + année).
5. Simulations « joueur + 4 IA », joueur plus offensif → **fait** ; mesuré franchement : l'IA comme joueur simulé perd d'autant
   plus qu'elle attaque, et aucune partie simulée ne finit en victoire en alliance (85 % au chrono, avant comme après). Ce sont
   les vrais joueurs qui diront si les 20 ans suffisent.

### 01/12/2026 — deuxième carte, le super-continent (traité en V18)
- « Une deuxième carte pour que le joueur ne se lasse pas » → **fait** : au menu, « Les îles » ou « Super-continent » (un seul
  continent, sans port ni navire, toute la guerre par la terre, chaque nation a deux voisines). Mêmes règles de victoire, y
  compris la victoire en alliance de la V17.20 (vérifiée sur le continent). Détails : `docs/V18-cahier-des-charges.md`.

### 11/12/2026 — bêta du super-continent (traité en V18.2)
1. « Des troupes ennemies se sont croisées en marche, aucun combat. » → **corrigé** : seules deux armées sur la même frontière
   en sens opposés se rencontraient ; désormais toute paire d'armées ennemies dont les icônes se croisent (rattrapage, routes
   qui se coupent ou se rejoignent, envahisseur contre renfort) se bat aussitôt ; ⚔ sur la carte, notification, Journal.
2. « Gagné en Normal en un peu plus de 2 ans sans construire un seul bâtiment. » → **corrigé** (super-continent, Normal et
   Difficile) : la victoire venait des alliances (3 IA alliées, une nation tombe → victoire en alliance). Une IA refuse d'être
   la 3e alliée du joueur (2e en Difficile), aucune n'offre la victoire en alliance, Conquérant et Bâtisseur rompent pendant
   les 15 jours. Joueur simulé « fonceur » : 43 % → 21 % de victoires, 2,7 → 7,1 ans en médiane. Détails :
   `docs/V18.2-cahier-des-charges.md`.
3. « Les messages en temps réel prennent presque la moitié de l'écran. » → **fait** : notifications d'une ligne dans le coin
   en haut à droite (3 au plus, 7 s), message complet au toucher, Journal inchangé ; fenêtre « troupes détectées » compacte.

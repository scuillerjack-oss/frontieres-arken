# V21 — Modèle économique d'ARKEN (temps réel)

Décisions de Jack du 21/12/2026, après le passage du tour par tour au temps réel. Ce cahier remplace les règles de pub de la
V17.7 (« moment calme »). Version du jeu : **21.0.0**. Tout reste **en mode test** : emplacements de pub de test, achats de
test gratuits ; **aucune vraie clé AdMob, aucun vrai produit Play Billing n'est créé ni activé**.

## 1. Les durées réelles (base de tous les calculs)

Le moteur compte **1 jour de jeu = 1 seconde** en vitesse normale (×1) et 0,5 s en ×2 (Premium).

| Partie | Vitesse ×1 (sans Premium) | Vitesse ×2 (Premium) |
|---|---|---|
| 1 an de jeu | ~6 min | ~3 min |
| 2 ans | ~12 min | ~6 min |
| 5 ans | ~30 min | ~15 min |
| 10 ans | ~1 h | ~30 min |
| 15 ans | ~1 h 30 | ~45 min |
| 20 ans (fin au chrono) | ~2 h | ~1 h |

⚠ **À faire valider par Jack** : il avait en tête « 20 ans ≈ 1 h 30 ». Avec le moteur actuel, 20 ans à vitesse normale font
~2 h de jeu actif (1 h en ×2) ; 1 h 30 correspond à ~15 ans à ×1. Une partie se finit souvent avant le chrono (victoire,
défaite). Les calculs ci-dessous partent des vraies durées du moteur.

## 2. Pub imposée (interstitielle)

Règles codées (`src/presentation/ad-timer.js`, valeurs dans `RULES.realtime.ads`) :

1. **Jamais au lancement d'une partie** : une nouvelle partie remet le compteur à zéro → il faut **10 min de jeu actif** avant
   la première pub de la partie. Plus de pub « de début de partie ».
2. **Au plus une toutes les 10 minutes de jeu actif**. Le minuteur ne compte que le temps où les jours avancent : la pause,
   les menus, la pub elle-même, le tutoriel et l'appli en arrière-plan ne comptent pas.
3. **Seulement déclenchée par une action du joueur** : quand il touche **Recruter** ou **Construire** dans la fiche d'une
   province. La pub passe *avant* que la fenêtre s'ouvre, puis la fenêtre s'ouvre normalement. Jamais toute seule : si le
   joueur ne touche pas l'écran, aucune pub, même après 1 h. Les anciennes pubs « moment calme » (⏸, menu, retour dans le jeu,
   retour à l'accueil) sont **supprimées**.
4. **Jamais pendant une bataille du joueur ni une décision en cours** (choix d'une destination, fenêtre d'ordre, offre de paix,
   victoire en alliance proposée, rencontre en mer…). Dans ce cas l'action s'ouvre sans pub et la pub attend la prochaine action.
5. **Jamais dans le tutoriel**, jamais pour un joueur **Premium / Pack débutant**, jamais sur une partie terminée.
6. **2 minutes de grâce** après chaque ouverture de l'appli (reprise d'une partie) : pas de pub dès les premiers gestes.
7. **Jamais de pub quand le joueur dit non** : une pub récompensée fermée avant la fin = plus aucune pub imposée jusqu'au
   prochain lancement (règle V17.7 conservée). Regarder une 🎁 en entier remet le compteur de 10 min à zéro.

Pubs imposées par partie (jouée d'une traite à ×1 ; un Premium n'en a aucune) :

| Partie | Durée réelle | Maximum | Attendues (bas / central / haut) |
|---|---|---|---|
| 1 an | ~6 min | 0 | 0 |
| 2 ans | ~12 min | 1 | 0,6 / 0,7 / 0,8 |
| 5 ans | ~30 min | 3 | 1,7 / 2,1 / 2,5 |
| 10 ans | ~1 h | 6 | 3,3 / 4,2 / 5,1 |
| 15 ans (~1 h 30) | ~1 h 30 | 9 | 5 / 6,3 / 7,6 |
| 20 ans | ~2 h | 12 | 6,6 / 8,4 / 10,2 |

« Attendues » : il faut que le joueur touche Recruter ou Construire hors bataille après les 10 min (55 / 70 / 85 % des fenêtres).

## 3. Pubs récompensées 🎁

- Facultatives, illimitées sur la durée, **jamais de pub imposée si le joueur refuse**. Icône discrète sur le bord gauche de la carte.
- **Délai minimal : 5 minutes de jeu actif** entre deux récompenses (avant : 5 à 10 min tirées au hasard). L'icône reste tant
  qu'elle n'a pas été regardée en entier. Une partie de 1 h 30 permet au plus ~18 bonus.
- Le joueur **choisit son bonus avant la pub** ; il ne vaut **que pour la partie en cours** (écrit dans la partie, jamais dans le profil) :

| Bonus | Valeur | Repère |
|---|---|---|
| 📈 Production | **+20 % de revenus en or pendant 6 mois de jeu** (~3 min), cumulable jusqu'à 12 mois d'avance | ≈ 1,2 mois de revenus |
| ⚔ Troupes | **des fantassins pour la valeur d'un mois de revenus** (lots de 20 à 20 or, 20 à 200), livrés tout de suite à la capitale (ou dans la province la mieux gardée qui n'est pas attaquée) | ≈ 1 mois de revenus |
| ◉ Or | **un mois de revenus** (10 or au moins), versé tout de suite ; calculé sur le revenu de base, **sans** le bonus de production 🎁 ni les atouts (V21.0.1) | 1 mois de revenus |
| ⚒ Bâtiment gratuit | **1 bâtiment posé tout de suite, sans payer ni attendre** (bouton « 🎁 Gratuit » de la fiche Construire), mêmes règles qu'une construction (province à soi, pas attaquée, maximum, un niveau de fort/ferme à la fois) ; 3 en réserve au plus | 20 à 50 or + 60 à 90 jours |

Équilibre : 1 bonus toutes les 5 min de jeu ≈ 1 mois de revenus toutes les ~10 mois de jeu, soit **~+10 % de ressources** si le
joueur les prend toutes. Ça aide sans faire gagner : le jeu est hors ligne, aucune IA n'est lésée, et **on n'achète jamais d'or
ni de troupes avec de l'argent réel** (les pubs se regardent, elles ne se paient pas).

## 4. Missions : 5 par partie

- **5 missions par partie** (plus journalières), tirées à partir de la graine de la partie ; nouvelles à chaque nouvelle partie,
  jamais dans le tutoriel. Bouton 🎯 en bas de l'écran et écran ✦ Atouts.
- Toujours une mission de durée (**tenir 3 ou 5 ans**, ~18 à 30 min), plus 3 ou 4 parmi : recruter 200/400 fantassins,
  25/50 cavaliers, lancer 3/5 constructions, conquérir 2/4 provinces, gagner 3/6 combats, envoyer 2 messages diplomatiques.
  7 parties sur 10, la 5e est « Regarder 1 pub récompensée 🎁 (facultatif) » (une 🎁 regardée compte).
- **5/5 = 2 jetons d'atout**, une seule fois par partie. La mission de durée empêche de gagner des jetons en relançant des
  parties de 2 minutes.
- **V21.0.1 : au plus 2 parties récompensées par jour** (date locale du téléphone), soit **4 jetons par jour au plus** par les
  missions, pour ne pas tuer la vente de jetons. Une 3e partie réussie le même jour garde ses 5/5 et affiche « Jetons du jour
  déjà gagnés, reviens demain » ; ses 2 jetons sont versés le lendemain (dès que la partie avance, ou à l'ouverture de 🎯 / ✦).
  Compteur dans le profil (`rewardDay`), absent des anciens profils : compteur à zéro, rien de perdu.
  Le plafond s'appuie sur la **date locale du téléphone** : il est contournable en changeant la date du téléphone. Accepté
  (jeu hors ligne, aucun serveur, 0 € de coût) : c'est un garde-fou pour la majorité des joueurs, pas une protection absolue.
- **V21.0.2 :** le versement du lendemain paie **toutes** les parties gardées à 5/5 non payées (pas seulement la partie en
  cours), dès l'ouverture de 🎯 / ✦ ou quand la partie avance ; une partie 5/5 non payée n'est jamais oubliée (payée en sortant
  de la liste si le plafond le permet, sinon gardée, 10 parties au plus).
- **V21.0.1 : la progression des 3 dernières parties est gardée** : alterner deux sauvegardes ne remet plus les missions à zéro.
- Progression des atouts plus rapide qu'avec les missions du jour (accepté par Jack : on ajoutera des atouts par mise à jour).
  Repère : tout maximiser = 50 jetons ≈ 25 parties réussies (moins avec les victoires et la pub bonus), au lieu de ~7 semaines ;
  avec le plafond, au moins 13 jours de missions (un joueur moyen joue moins d'une partie par jour : il ne le sent pas).

## 5. Ce qui ne change pas

- **Premium** 1,99 € (achat unique) : vitesse ×2 + plus aucune pub imposée ; gratuit (achat de test) pendant les bêtas internes,
  payant à la publication. **Pack débutant** 2,99 € = Premium + 3 jetons.
- **Atouts** : 5 catégories, +1 % par niveau jusqu'à +10 %, 1 jeton par niveau.
- **Achat de jetons** : 0,49 € (1), 1,99 € (5), 3,99 € (12). **Pub bonus** de l'écran Atouts : 3 pubs = 1 jeton.
- **Victoire** totale = 2 jetons, en alliance = 1 jeton (une fois par partie).
- **Les cartes ne deviennent pas payantes** (cœur du jeu).

## 6. Rentabilité (mise à jour V21)

Calcul : `node tools/v21/economie-v21.mjs` (lit les règles du jeu). Mêmes hypothèses de marché que la V14.4/V17 : gain pour
1 000 pubs plein écran 1,50 / 3 / 5 €, pubs vidéo 4 / 8 / 14 €, remplissage 60 / 80 / 90 %, consentement 40 / 55 / 70 %.

Hypothèses propres à la V21 (bas / central / haut) : 4 / 8 / 14 jours de jeu par mois × 12 / 20 / 30 min ; parties de 40 / 60 /
90 min ; action déclenchante hors bataille dans 55 / 70 / 85 % des fenêtres de 10 min ; 2 min de grâce par ouverture et ~5 min
de compteur perdues à chaque nouvelle partie ; 🎁 regardées 8 / 15 / 25 % ; Premium 0,5 / 1,5 / 3 %, Pack 0,2 / 0,5 / 1 % ;
achats de jetons réduits de 30 / 25 / 20 % (jetons gratuits plus faciles) ; rétention 88 / 92 / 96 % (pubs moins intrusives).

| Pour 10 000 joueurs actifs / mois | Prudent (bas) | Central | Optimiste (haut) |
|---|---|---|---|
| Pubs imposées (sur action) | 9 € | 143 € | 1 062 € |
| Pubs récompensées 🎁 | 10 € | 207 € | 2 086 € |
| Premium + Pack (net) | 113 € | 317 € | 635 € |
| Jetons (net) | 30 € | 95 € | 202 € |
| **Total net par mois** | **162 €** | **762 €** | **3 986 €** |
| Environ après cotisations (~22 %) | ~126 € | ~594 € | ~3 109 € |
| Joueurs pour 1 000 € nets | ~62 000 | ~13 100 | ~2 500 |
| Coût de fonctionnement | 0 € | 0 € | 0 € |

**Seuil de rentabilité : 1 joueur** — 0 € de coût de fonctionnement (pas de serveur, pas d'abonnement, rien de payant activé).

Lecture honnête :
1. Par rapport à la V17.7 (184 / 856 / 4 074 €), on perd ~10 % : la pub ne part plus aux moments calmes ni au retour dans
   le jeu, la première pub d'une partie attend 10 min, et les jetons gratuits plus faciles freinent un peu les achats. C'est le
   prix d'un jeu moins agaçant, ce qui compte le plus pour la rétention.
2. Le scénario prudent dépend surtout des achats (Premium) : les pubs y rapportent moins de 20 €.
3. Une bataille en cours bloque la pub imposée : en pleine guerre, peu de pubs. C'est voulu (« jamais pendant une bataille »).
4. Tout est à remplacer par les vrais chiffres d'AdMob et de la Play Console dès le test fermé.
5. V21.0.1 : le plafond de 4 jetons/jour par les missions ne change pas ces chiffres (dans les 3 scénarios, un joueur fait
   moins d'une partie par jour de jeu) ; il protège la vente de jetons chez les très gros joueurs. Hypothèse « achats de jetons
   réduits de 30 / 25 / 20 % » gardée telle quelle (prudente).

## 7. Réalisé (V21.0.0)

- `RULES.realtime.ads` : `forcedTriggers` (recruit, build), `forcedGraceMinutes` (2), 🎁 toutes les 5 min, table `rewards`.
- `src/presentation/ad-timer.js` : `forcedAdCheck({ trigger, … })` (raisons : premium, tutorial, refused, no-trigger,
  game-over, action, grace, too-soon), `newGameStarted`, grâce de 2 min à l'ouverture. `CALM_MOMENTS` supprimé.
- `src/presentation/ui/ad-ui.js` : `actionAd(trigger)` (seul endroit qui montre une pub imposée), choix du bonus 🎁, une 🎁 vue
  en entier compte pour la mission publicité ; plus de pub au retour à l'accueil. `realtime-ui.js` : plus de pub à la pause, au
  menu ni au retour dans le jeu. `province-sheet.js` : Recruter / Construire passent par `afterAd`, bouton « 🎁 Gratuit ».
- `src/domain/rewards.js` (nouveau, pur) : les 4 bonus, `applyReward`, bonus de production lu par `goldBonus` ;
  `placeRewardBuilding` / `constructionCheck` dans `engine/orders.js` ; `state.rewards` nettoyé au chargement (`save-codec.js`).
- `src/domain/profile.js` : missions par partie (`gameMissions`, `missionStatus(profile, gameId)`, 5/5 = 2 jetons, une fois par
  partie), champs `game` et `rewardedGames` ; profils existants conservés (jetons, atouts, achats, Premium).
- `src/presentation/rewards-view.js` (nouveau, pur) : fenêtre de choix. Textes : aide 🎁, nouvelles aides « Missions 🎯 » et
  « Publicités », bulle 🎁, écrans Missions et Atouts.
- Missions : un bâtiment gratuit compte pour « Lancer N constructions » ; les fantassins offerts ne comptent pas comme un recrutement.
- `tools/v21/economie-v21.mjs` et `tests/v21-economie.test.js` ; projection V17 figée (historique).
- Main intégrée (V19.3, PR #79 ; V20 tutoriel, PR #82 : bulle 🎁 raccourcie à 15 mots, aucune pub dans le tutoriel). Version 21.0.0.
- Vérifié dans un Chrome mobile simulé (Playwright, 915×412, `?pub-test=60`) : nouvelle partie → Recruter tout de suite =
  aucune pub ; 11 min de jeu sans toucher l'écran = aucune pub ; puis Recruter = pub de test, puis la fenêtre Recrutement
  s'ouvre ; Construire juste après = pas de pub (10 min) ; 🎁 → 4 choix → « or » = +10 or au trésor ; 2e 🎁 5 min plus tard →
  « bâtiment » → bouton « 🎁 Gratuit » → banque construite tout de suite, mission « Lancer 3 constructions » à 1/3 ;
  écran 🎯 Missions : les 5 missions de la partie (la mission pub réussie grâce à la 🎁). Aucune erreur de page.

## 8. Réalisé (V21.0.1, retouches après relecture)

- Plafond de jetons des missions : `GAME_REWARDS_PER_DAY = 2` (4 jetons/jour), compteur `rewardDay` dans le profil (nettoyé,
  compatible avec les anciens profils), `missionStatus(...).limited`, `claimGameReward` (versement du lendemain à l'ouverture de
  🎯 / ✦), message « Jetons du jour déjà gagnés, reviens demain » (toast, fenêtre 🎯, écran Atouts). Date : `todayLocal()`.
- Missions : progression gardée pour les 3 dernières parties (`game` + `otherGames`, 2 au plus).
- 🎁 « Or » et « Troupes » : `giftIncome` (revenu de base, sans bonus de production 🎁), utilisé par `ad-ui.js`. Le calcul
  passait déjà par `incomeFor` (sans bonus) : c'est désormais explicite et testé.
- `province-sheet.js` : commentaire V21 en double remis sur la bonne ligne.
- `tools/v21/economie-v21.mjs` : affiche le plafond (4 jetons/jour, ≥ 13 jours pour tout maximiser) ; chiffres inchangés.
- Tests : `tests/v21-0-1-retouches.test.js`. Version 21.0.1.

## 9. Réalisé (V21.0.2, relecture de la V21.0.1)

- Bug corrigé : une partie plafonnée n'était payée que si on la rechargeait (perdue si elle sortait des 3 parties gardées).
  `claimPendingRewards(profile, date)` (pur, `src/domain/profile.js`) parcourt la partie en cours et les précédentes ; appelée à
  l'ouverture de 🎯 / ✦ et après chaque progression (`boosts-ui.js`). `ensureGame` paie (ou garde) une partie 5/5 non payée au
  lieu de l'évincer ; `sanitizeProfile` la garde aussi. Tests dans `tests/v21-0-1-retouches.test.js`. Version 21.0.2.
- Note : le plafond suit la date locale du téléphone (contournable, accepté : pas de serveur).

## Reprise

(À remplir si le travail s'arrête en cours de route.)

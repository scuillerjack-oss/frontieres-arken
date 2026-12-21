# Planning ARKEN — décembre 2026 (à relire en premier en cas de reprise)

Décisions de Jack du 15/12/2026 (7 h 23 → 7 h 50). Ordre et organisation laissés à Claude. Fusions autorisées
(3 conditions de CLAUDE.md). Quota : aller jusqu'à 100 % (réinitialisation hebdomadaire dimanche matin). Plus de
check-up programmé : si tout s'arrête, Jack relance ; on reprend depuis ce fichier.

| # | Version | Branche / PR | Contenu | État au 15/12 7 h 50 |
|---|---|---|---|---|
| 1 | V19.2 caractères | `v19.2-caracteres` / #78 | Conquérant +offensif, Bâtisseur −offensif ; **pas de limite au nombre d'alliances** (intérêt de l'alliance dans le caractère, délais pour se réallier) ; rupture « idleBreak » seulement avec un allié plus faible devenu proie, pas de réalliance 1 an (daté à la rupture effective) ; **abandon d'un allié en perdition** (sauf Héros) + cessez-le-feu avec tribut 25 % (≤ 300 or) ; **on peut s'allier à une nation en perdition**, mais pas d'abandon dans les 6 mois après signature et **un seul abandon par paire et par partie** ; graine de contrôle `v192-iles-opportuniste-9` | corrections en cours, puis relecture, fusion |
| 2 | V19.3 Échanges | `v19.3-echanges` / #79 | Échanges = propositions (Oui/Non) + annonces guerres/alliances ; blabla masqué (`ECHANGES.chatter`) ; propositions valables **60 jours** ; sauvegarde après Oui/Non | prête ; fusion après #78 (intégrer main, garder 19.3.0) ; vérifier le test v17-9b assoupli |
| 3 | V19.4 carte et pastilles | à créer | **Pastille de troupes touchable** (ouvre les troupes : nombre, PV, attaque en gros + Déplacer) ; le reste de la province ouvre la fiche ; pastille un peu plus grosse ; **agrandir les plus petites provinces** (capitale de Valmorne en premier ; mesurer toutes les provinces, taille minimale touchable, quitte à agrandir toute la carte) ; **PV et attaque en gros** (fiche des troupes, menu Recruter) | à lancer |
| 4 | V19.5 unités | à créer | Menu Recruter du plus faible au plus fort, chaque ligne plus forte ET plus chère que celle du dessus ; fantassins inchangés (20 or, 200 PV / 100 dégâts par lot) ; départ : cavaliers 25 or ≈ 250/125, artilleurs 30 or ≈ 200/160, blindés 40 or ≈ 320/200 (le plus fort) ; à calibrer par batterie | à lancer (validé par Jack « pile ce que j'avais en tête ») |
| 5 | V20 tutoriel | `v20-tutoriel-carte` | Cahier `docs/V20-tutoriel-carte-cahier-des-charges.md` : mini-carte dédiée (continent + bande barbare + île), point pulsant, caméra qui bouge seule, bulles d'une phrase, 6 chapitres jouables, rejouable. **Priorité n°1 de Jack.** Principe : apprendre les FONCTIONS, pas les détails (pas besoin d'expliquer les armées qui se croisent) ; une info utile (durée de construction / de recrutement) est entourée en vert UNE fois au moment de l'action, avec un bouton « Suivant » | à lancer |

## Plus tard (ne pas faire maintenant)
- **Super-carte** : un jour, réunir le super-continent et la carte des îles en une grande carte (plus de dirigeants ou plus
  de provinces par nation). Ne rien supprimer en attendant. Jack et son bêta-testeur jouent surtout le super-continent.
- Proposition 1 d'équilibrage (Facile : or des IA −15 %) : attend l'accord de Jack.
- À surveiller en bêta : victoires du Conquérant face à un joueur passif sur le super-continent (~54-61 %, cible 30-35 %) ;
  durée « ménage des Barbares » pour un joueur fonceur (~6 ans) ; équité Solmara/Noireflamme ; lisibilité des petites
  pastilles « ➜ » / « 🤝 ».

## Fin
Quand 1 à 5 sont fusionnés : un seul message récapitulatif à Jack (il ne veut pas de message à chaque fusion).

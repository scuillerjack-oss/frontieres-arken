// V17.1 — Toutes les valeurs du temps réel (docs/V17-cahier-des-charges.md). Les équipes V17.2 à V17.10 ne font que les
// LIRE (RULES.realtime, branché dans constants.js) : changer un chiffre ne demande pas de code. Module pur, sans import.
//
// Deux conversions seulement (§2.1) : un « tour de délai » = 30 jours ; un « tour d'économie » (revenus) = 60 jours.
// Le compteur `state.turn` d'une partie temps réel devient la PÉRIODE de 30 jours en cours (§2.2, Technique) : toutes les
// mémoires et délais exprimés en tours dans le moteur se convertissent donc tout seuls. Ne sont écrites en jours ici que
// les durées d'action et les rythmes.

const freezeDeep = o => { for (const v of Object.values(o)) if (v && typeof v === 'object') freezeDeep(v); return Object.freeze(o); };

export const REALTIME_RULES = freezeDeep({
  // §1 Le temps
  clock: {
    // V17.15 (Jack, 30/11/2026 : « le ×2 actuel devient la vitesse normale, et le ×2 vaut le ×4 actuel ») : 2 s → 1 s, 1 s → 0,5 s.
    msPerDay: 1000,          // 1 jour = 1 s en ×1
    fastMsPerDay: 500,       // ×2 (Premium) : 0,5 s par jour
    tickMs: 250,             // l'interface compte le temps écoulé tous les 250 ms
    maxDaysPerTick: 4        // au plus 4 jours rattrapés d'un coup (téléphone lent)
  },
  // §1.2 Date : jour 1 = 1er janvier 2027 (une seule constante à décaler si la sortie glisse)
  startDate: Object.freeze({ year: 2027, month: 1, day: 1 }),
  // §1.3 Durée : V17.20 (Jack, 02/12/2026 : « une partie doit finir parce qu'on a gagné ou perdu ; le chrono n'est qu'un
  // garde-fou ») 20 ans, fin le 31/12/2046 (avant : 15 ans, 5 479 jours, fin le 31/12/2041) ; partie courte 7 ans (31/12/2033).
  gameDays: { normal: 7305, short: 2557 },
  // V18.0.1 : durée d'une partie complète AVANT la V17.20 (15 ans, fin le 31/12/2041) — palmarès des anciennes parties et repère
  // de l'estimation des garnisons (vision.referenceDays). Une seule constante au lieu de 5479 écrit en dur.
  formerGameDays: 5479,
  // V22 : chrono de la super-carte (map.realtimeYears 30 / 10 ans, state.gameDays) — palmarès : parties complètes à part.
  superMapGameDays: { normal: 10958, short: 3653 },
  // Longueur en périodes de 30 jours (gameLengthOf d'une partie temps réel)
  gamePeriods: { normal: 244, short: 86 },
  // V17.20 : longueur de RÉFÉRENCE des seuils de phase de l'IA (scaleTurn : fin de partie de l'IA, coalition…) — celle des
  // parties de 15 ans : allonger le chrono ne retarde pas l'IA (les 15 premières années se jouent comme en V17.19).
  phasePeriods: { normal: 183, short: 86 },
  // Alertes de fin (§1.3) : en années / mois avant la fin (date calculée par clock.js)
  endAlerts: { normal: [{ id: 'year', months: 12 }, { id: 'month', days: 30 }], short: [{ id: 'half-year', months: 6 }, { id: 'month', days: 30 }] },
  // §2 Conversion
  daysPerPeriod: 30,         // 1 « tour de délai » = 30 jours ; state.turn = période en cours
  // V17.9b (Jack : économie légèrement plus généreuse) : 1 « tour d'économie » = 50 jours (avant 60), soit +20 % de revenus
  // pour toutes les nations ; revenu par jour = revenu par tour ÷ 50 (report exact, §3.1). Textes « or / mois » : × 30 ÷ 50.
  incomeDays: 50,
  phaseReferenceTurns: 80,   // seuils de phase écrits pour une partie de 80 tours (jour = tour × 5 479 ÷ 80)
  // §2.2 Durées d'action (jours)
  durations: {
    units: { infantry: 30, cavalry: 30, armor: 60, artillery: 60, warship: 90 },
    buildings: { bank: 90, factory: 90, port: 90, fort: 60, farm: 60 },
    balloon: 60,             // construction d'un ballon
    balloonHop: 60,          // un saut d'île en île
    // V17.5b (Jack : la province attaquée a moins le temps de se préparer, même vitesse pour tous, plus loin = plus long) :
    // trajets raccourcis d'un tiers (30 → 20 jours ; mer 60 → 40, île 120 → 80), mesuré : docs/V17 « Réalisé V17.5b ».
    land: 20,                // province voisine par la terre (voisin à la distance de référence)
    cavalryLand: 13,         // armée composée uniquement de cavalerie (même proportion qu'avant : 20 / 30)
    // V17.11 : les îles sont dessinées à l'échelle 0,75 (carte espacée) : la référence suit (245 × 0,75), durées inchangées.
    landDistance: { reference: 183.75, min: .75, max: 1.5 }, // × distance entre les repères des 2 provinces ÷ référence, borné (15 à 30 j)
    // V17.11 (schéma de Jack) : routes droites, TOUTES égales par type : les 5 routes de l'anneau = sea, les 10 routes
    // port → île mystérieuse = islandSea (une par point de port, 2 par nation). L'île est plus loin que la voisine.
    sea: 40,                 // mer, entre deux nations voisines (anneau) : RULES.naval.ringTurns × landPerSeaTurn
    islandSea: 80,           // vers / depuis l'île mystérieuse, depuis le port de chaque nation (V17.15 : 1 par nation) : routeTurns × landPerSeaTurn
    farSea: 60,              // V17.15 : entre deux nations non voisines sur la couronne : RULES.naval.farTurns × landPerSeaTurn
    interceptDaysLeft: 20,   // interception par le port d'arrivée quand il reste 20 jours de traversée
    landPerSeaTurn: 20       // conversion des durées maritimes « en tours » de la carte (2 tours = 40 j, 4 = 80 j)
  },
  // V17.9b : troupes de départ du temps réel (le tour par tour garde START_UNITS). Une valeur absente = START_UNITS.
  // `nation` : complément par nation et par province (déséquilibre de la carte), ajouté aux troupes de départ.
  // Valmorne (seule capitale sans port, ses deux points de port face à deux voisins ; 14 % des victoires, la plus éliminée) :
  // +40 fantassins à Sylvaren et Branvale, et une ferme à Valmorne pour les nourrir (vivres : +42 / jour, 33,5 mangés).
  // V17.16 : bonus retiré — toutes les capitales sont désormais à l'intérieur des terres (V17.14) avec un seul port (V17.16) ;
  // avec lui, Valmorne gagnait 31 % des parties d'IA (relecture V17.14 et batterie V17.16).
  // V17.17 (Jack : « un bonus juste ») : mesuré sur 100 parties d'IA, Valmorne n'est plus lésée sans bonus — elle gagnait le
  // plus (29 %, la moins éliminée). Le bonus juste compense donc les 4 autres : un peu d'or de départ (`gold`), le plus pour
  // les deux nations les moins gagnantes (des fantassins aux ports rendaient tous les débarquements plus durs). Mesures :
  // docs/V17 « V17.17 ».
  start: { capital: null, province: null, nation: { 'roc-epine': { gold: 5 }, noireflamme: { gold: 45 }, oroel: { gold: 30 }, aurel: { gold: 15 } } },
  // §3 Économie (coûts inchangés) : revenus « par mois » affichés = revenu par tour ÷ 2
  // V17.9b : revenus par mois (30 jours) = revenu par tour × 30 ÷ incomeDays (50) — affichés tels quels par l'interface.
  income: { perMonth: { province: 2.4, bank: 3, factory: 1.8, port: 1.2, islandBank: 6 }, recapEveryDays: 30 },
  // §4 Nourriture (V17.4) — tout en centièmes de vivre dans le moteur
  // V19.5 : 1 vivre pour 7 or de troupes (avant 6) — cavaliers, artillerie et blindés coûtent plus cher (la consommation suit le
  // prix) : sans cela, la capitale de départ mangeait plus et les 5 nations connaissaient la famine la 1re année (mesuré, cahier V19.5).
  food: {
    hundredths: 100, provinceDaily: 22, islandDaily: 0, farmDaily: 12, farmMax: 5, farmCosts: [20, 25, 30, 35, 40], farmDays: 60,
    goldPerRation: 7, startReserve: 1500, granaryDays: 60, alertDays: 10, alertRepeatDays: 30,
    famineFireFactor: .7, famineDesertPct: 1, noFaminePointDays: 50,
    aiTargetMargin: 1.1, aiGoldReserve: 10, aiReserveDays: 15, aiFarmParallel: 2
  },
  // §5 Combats (V17.2)
  battle: {
    assaults: 3, assaultEveryDays: 3, maxDays: 6, noHealDays: 10,
    retreatLandDays: 20,     // repli par la terre : même durée que l'aller (durations.land × distance ; cavalerie seule : cavalryLand)
    meetSameDirectionDays: 1, // deux convois ennemis dans le même sens à moins d'un jour l'un de l'autre se rencontrent
    // V18.2 (bêta de Jack du 11/12/2026) : deux armées ennemies en marche se rencontrent quand leurs icônes se croisent sur la
    // carte : à moins de `radius` unités de carte (une icône fait ~66 × 50), le long du même tracé que l'interface (droite
    // entre les repères des deux provinces, extrémités raccourcies de `trim`, au plus 30 % du trajet).
    // V19.0.1 (bêta de Jack et d'un testeur, 14/12/2026 : « des armées ennemies se croisent et ne se battent pas ») : 40 était
    // plus petit qu'une icône — deux icônes qui se chevauchaient à l'écran (ex. 44 unités sur la carte, routes qui se coupent)
    // passaient sans combat. Désormais : contact dès que les icônes se touchent (largeur d'une icône, 66).
    meet: { radius: 66, trim: 70 }
  },
  // §2.2 Guérison, réparations, bombardement (V17.2)
  recovery: { healEveryDays: 10, healPctPer30: 10, shipRepairDays: [90, 120, 150], fieldRepairPctPer30: 5 },
  bombard: { everyDays: 10, breachPerShip: 4, maxPerTick: 10, repairEveryDays: 30, repairAmount: 10 },
  // §2.2 Délais diplomatiques et mémoires (en jours ; dans le moteur : tours × 30 via state.turn)
  diplomacy: {
    truceBetrayalDays: 300, proposalDays: 60 /* V19.3 (Jack, 15/12/2026) : 2 mois au lieu de 6 */, pendingDays: 180, helpDays: 150, stationMinDays: 150,
    provocationDays: 240, charmDays: 360, refusalDays: 600, heroMemoryDays: 150,
    traitorStrikeDays: [90, 210], traitorExtraMaxDays: 150, traitorWarDays: 180, easyWarDelayDays: 240,
    easyAttackEveryDays: 30, aiAnswerMaxDays: 10
  },
  // §7 IA : une décision complète tous les 10 jours par nation, décalées de 2 jours ((jour + 2 i) % 10 = 0)
  // V17.5 : l'IA raisonne en jours. Une règle « par tour » du tour par tour s'applique au plus une fois par fenêtre
  // (`pace`, en jours) au lieu d'une fois par décision (3 décisions par période) : recrutements, navires, débarquements,
  // attaques terrestres (quota ARCH_ATTACKS × attacksPerPace par fenêtre ; Facile : une seule par fenêtre, cahier §2.2).
  ai: {
    decisionEveryDays: 10, offsetDays: 2, talkEveryDays: 30, slowDayMs: 200,
    pace: { recruit: 30, ship: 30, landing: 30, attack: 30 },
    attacksPerPace: 1,
    marginAdd: -.1,          // correction de la marge d'attaque de l'IA en temps réel (équilibre, mesuré : §15 V17.5)
    balloonReserve: 20,      // or gardé après l'achat d'un ballon (tour par tour : RULES.balloon.aiReserve = 60)
    recallMargin: .6,        // une attaque en route est rappelée si la simulation (garnison vue × marge) dit qu'elle échoue
    // V17.9b : base navale choisie à la graine entre les points de port de même valeur (port, usine, routes, capitale) dont
    // la côte visée est au plus `baseTieSpread` fois plus défendue que la plus faible (100 = n'importe lequel) : chaque partie
    // une autre pression, au lieu de toujours viser la côte la plus faible (Noireflamme n'était jamais menacée).
    baseTieBreak: true, baseTieSpread: 100,
    // V17.9b : la capitale garde au moins ces fantassins équivalents quand l'IA redéploie ses troupes de l'intérieur (0 = non).
    capitalGuard: 100,
    // V17.9b : une attaque terrestre gagnante en simulation ne compte plus sa cible dans la menace sur la province de départ.
    threatExceptTarget: true,
    reinforceShares: [.35, .5, .7], // parts des troupes d'une province voisine envoyées défendre une province menacée
    emergencyRecruit: true,  // menacée sans voisin qui puisse aider : un lot de fantassins sur place s'il arrive à temps
    // V23 (docs/V23-defense-ia-cahier-des-charges.md, realtime/ai-defense.js) : défense crédible. alert : réaction le jour même
    // à une nouvelle armée hostile ; renforts depuis maxDonors provinces (shares : parts essayées, la plus grande qui laisse la
    // province tenir), holdMargin : la province doit tenir face à la menace × cette marge ; hopeless : en dessous de ce rapport
    // (même tout rassemblé), pas de sacrifice (sauf la capitale) ; menace : armée massée à la frontière par une nation en guerre
    // contre elle ou qui a attaqué dans les aggressorPeriods dernières périodes (au moins menaceMin fantassins équivalents),
    // menaceProvinces traitées par décision, renforts à moins de stageDays jours ; recrues défensives : au plus recruitShare de
    // l'or dépensable par décision, maxLots lots, si les vivres suivent. V23.0.1 : donorMargin = ce que garde une
    // province qui donne (tient face à ses voisins hostiles à cette marge ; essai à holdMargin : défense nettement moins bonne, cahier).
    defense: { alert: true, holdMargin: 1, maxDonors: 2, shares: [.7, .5, .35], minSend: 20, hopeless: .5, menace: true, menaceMin: 100,
      aggressorPeriods: 12, donorMargin: .9, menaceProvinces: 2, stageDays: 60, recruit: true, recruitShare: .7, maxLots: 10 },
    // V17.5b (Jack : personnalités plus vivantes, jamais la même partie) : realtime/personalities.js, engine/ai.js.
    // jitter : variation (±) des seuils de chaque dirigeant, tirée à la graine de la partie. Périodes = 30 jours.
    personality: {
      jitter: .12,
      // V17.9b (Jack : le Conquérant gagne le plus souvent, ~30-35 % face à un joueur passif) : marge 0,85, recrute tous les
      // 10 jours avec 3 lots de blindés de plus, une proie à la fois (2e dès 1,6 fois sa force), trêves rompues après 8 à 14 périodes.
      // V17.19 (Jack, 01/12/2026 : « agressif mais pas précipité ; objectif toujours conquérir le monde ; peut ralentir s'il
      // s'épuise ») : marges un peu plus sûres (0,85 → 0,92 ; en guerre 0,78 → 0,84), premières guerres à 5-8 périodes ; pas plus
      // de maxFronts guerres à la fois sauf s'il pèse frontsStrength fois ses ennemis réunis ; épuisé (force < tiredBelow × sa
      // meilleure force, qui s'érode de peakDecay par décision), il souffle jusqu'à restedAbove (engine/ai.js, conquerorTired).
      conquerant: { margin: .92, warMargin: .84, attacks: 3, extraLots: 3, shipPace: 15, fleetBonus: 4, recruitPace: 10, landingPace: 15, landingWarFloor: .9, startPeriods: [5, 8], truceBreakPeriods: [8, 14], preyPeriods: [3, 8], secondPrey: 1.6, saveShips: 4, anyPrey: true, capitalMargin: .1, avoidGuarded: .8, guardedFallback: 1.5, guardedIdlePeriods: 12, maxAllies: 9, flankStrength: 1.1, allyChance: .5, maxInvasions: 2, ignoreBlind: false,
        idleBreak: { afterPeriods: 4, ratio: 1 }, refuseAfterBreakPeriods: 12, maxFronts: 2, frontsStrength: 1.3, tiredBelow: .6, restedAbove: .85, peakDecay: .02, tiredMargin: .15 },
      // V17.17 (Jack : « dès qu'une nation est en guerre contre deux autres, le Héros essaie d'intervenir ») : réglage V17.16
      // retiré (3 victimes, 35 %, 80 % de sa force → 2, 60 %, 50 %). warVictims : victimes qui font une nation belliqueuse
      // (agressions des warMemory dernières périodes, ou guerres qu'elle a ouvertes et mène encore) ; coalitionChance : chance,
      // par période, que le Héros entre en guerre contre elle s'il a au moins strikeMenaceStrength de sa force (ou un allié
      // parmi ses victimes) ; il propose son alliance à chaque victime (allyVictimChance par période). defendOwnOnly : pour UNE
      // agression isolée, il ne riposte que si la victime est lui-même ou son allié (le reste passe par la règle des 2 victimes).
      heros: { menaceVictims: 2, menaceMemory: 12, coalitionChance: .6, strikeMenaceStrength: .5, warVictims: 2, warMemory: 12, allyVictimChance: .8, defendOwnOnly: true, noVictimAlliance: false },
      // V17.19 (Jack, 01/12/2026 : « sa meilleure arme : alliance maintenue quelques mois, troupes envoyées chez l'allié, puis
      // guerre de l'intérieur » et « multiplier les fausses alliances ») : plus d'alliances (3 alliés, courtise plus tôt et plus
      // souvent, repos plus court, belles paroles : chaque proposition baisse de courtCharm la tension de l'autre envers lui ; démasqué, on ne se méfie de lui que distrustPeriods (1 an)
      // périodes après sa dernière trahison) ; aide piégée (engine/ai.js, traitorPlant) : allié depuis plantAfterPeriods périodes, il envoie
      // plantShare de ses troupes stationner chez sa marque (au plus plantMaxUnits unités et plantExposure de sa force), attend plantWaitDays jours, puis
      // frappe de l'intérieur si ses troupes prendraient la province (garnison × plantMargin) et
      // s'il peut tenir la guerre ensuite (marque à moins de plantStrength fois sa force, ou déjà en guerre ailleurs).
      traitre: { opportunityChance: .2, opportunityRatio: .8, courtChance: .7, courtFromPeriod: [3, 7], busyRatio: .85, calmRatio: .6, maxAllies: 3, restPeriods: [6, 15], peacePeriods: 3,
        plant: true, plantAfterPeriods: 2, plantShare: .4, plantWaitDays: [20, 50], plantMargin: .8, plantMaxUnits: 400, plantExposure: .35, plantStrength: .9, courtCharm: 10, distrustPeriods: 12,
        // V17.20 : dernier coup — le joueur et ses seuls alliés restent, la victoire en alliance approche (15 jours) : le
        // Traître allié du joueur rompt et lui déclare la guerre si le joueur ne pèse pas plus que lastStrikeRatio × sa force.
        lastStrikeRatio: 1, lateAmbition: false, finishAmbition: false, attackPaceDays: 60, focus: true, strikeWarPeriods: 2 },
      // V17.9b : le Bâtisseur recrute moins en paix (85 % des fenêtres sautées) et garde 60 or (il gagnait 1 partie sur 3).
      // V17.17 (Jack : face à une nation extrêmement dangereuse, il peut s'allier, par exemple avec le Héros, pour la contrer) :
      // dangerProvinces : provinces tenues qui font une nation « extrêmement dangereuse » ; dangerChance : chance par période de
      // proposer son alliance à chaque nation qui peut la contrer (le Héros et ceux qu'elle combat d'abord), jusqu'à dangerMaxAllies.
      batisseur: { allyChance: .2, maxAllies: 2, fortMax: 3, farmsPerProvince: 3, reserve: 60, skipRecruit: .85, dangerProvinces: 10, dangerChance: .5, dangerMaxAllies: 3, dangerFight: false, attackPaceDays: 120, warMarginCut: 0, attacks: 1, awake: false },
      // V19.2 (Jack, 14/12/2026, 21 h 50) — abandonner un allié en perdition. C, en guerre contre A aux côtés de son allié B :
      // B a perdu sa capitale, ou lostShare de ses provinces de départ, ou n'en a plus qu'une ; A pèse au moins strongRatio × C
      // (Traître : traitorRatio, il lâche le plus volontiers) ou mène le classement. C rompt l'alliance (sans guerre) et propose
      // à A un cessez-le-feu en payant tributeShare de son trésor (au plus tributeMax). Le Héros n'abandonne jamais un allié.
      // minAllyPeriods : jamais dans les 6 mois qui suivent la signature (on savait dans quoi on s'engageait) ; une fois par paire :
      // après un abandon, plus jamais d'alliance entre C et B dans la partie (Jack, 15/12/2026).
      abandon: { lostShare: .7, strongRatio: 1.3, traitorRatio: 1.1, tributeShare: .25, tributeMax: 300, minAllyPeriods: 6, never: ['heros'] },
      // V18.2 (bêta de Jack du 11/12/2026 : gagné en Normal sur le super-continent en un peu plus de 2 ans sans construire) :
      // réglages propres au SUPER-CONTINENT (la carte des îles n'en lit aucun). Mesuré (batterie, joueur « fonceur ») : 43 % de
      // victoires en alliance, médiane 2,7 ans — le joueur s'alliait à 3 IA sur 4 et attendait qu'une nation tombe.
      // humanMaxAllies : alliés IA au plus du joueur (par niveau) ; au-delà, une IA refuse son alliance (et ne la lui propose pas).
      // noCrowning : une IA refuse l'alliance qui laisserait le joueur allié de TOUS les survivants (victoire en alliance offerte).
      // crownBreak : pendant les 15 jours de la victoire en alliance, ces caractères alliés du joueur rompent (le Conquérant
      // déclare aussi la guerre s'il pèse au moins crownWarRatio × le joueur perçu) ; le Héros reste fidèle, le Traître a son
      // dernier coup (traitre.lastStrikeRatio).
      continent: { humanMaxAllies: { facile: 9, normal: 2, difficile: 1 }, noCrowning: { facile: false, normal: true, difficile: true },
        crownBreak: { facile: [], normal: ['conquerant', 'batisseur'], difficile: ['conquerant', 'batisseur'] }, crownWarRatio: 1 }
    }
  },
  // §7 Rythmes du monde
  world: { coalitionEveryDays: 10, eliminationEveryDays: 10, tensionEveryDays: 30, balloonReportEveryDays: 30 },
  // §2.2 Phases de partie (jours) — repères ; le moteur passe par scaleTurn (périodes)
  phases: { coalitionDay: 685, lateDay: 3081, builderRevealDay: 1370, traitorCourtDay: 685, builderHeroDay: 411 },
  // §2.2 Garnison estimée : × (1 + growthAtEnd × jour ÷ 5 479) (V17.0 : 2,37, comme au tour par tour)
  // V17.5b : estimation prudente d'une garnison invisible moins gonflée en fin de partie (× 2 au lieu de × 3,37) : l'IA
  // n'écartait plus que des attaques gagnables (mesuré : +3 conquêtes par partie, docs/V17 « Réalisé V17.5b »).
  // V18.0.1 : avec les parties de 20 ans (V17.20), le facteur est plafonné à son niveau de fin des 15 ans (× 2, la règle écrite) :
  // les 15 premières années ne changent pas au bit près ; ensuite l'estimation ne gonfle plus (avant : × 2,33 au 31/12/2046).
  vision: { growthAtEnd: 1, referenceDays: 5479, capAtReference: true },
  // §9 Fin de partie et classement (V17.8)
  ranking: { province: 100, capital: 150, troopGoldPerPoint: 20, treasuryGoldPerPoint: 20, noFamineDaysPerPoint: 50, refreshEveryDays: 10 },
  // V17.20 : `allianceDays` = jours sans guerre ni combat entre survivants (le joueur et ses seuls alliés) avant la
  // victoire en alliance (cahier V17.20 §2).
  end: { peaceDays: 90, reofferDays: 180, allianceDays: 15 },
  // V17.16.1 (retour de bêta du 30/11/2026 : « l'aide arrive puis repart aussitôt » ; Jack, 21 h 02 : verrou symétrique) :
  // toute aide envoyée chez un allié (IA → joueur, joueur → IA, IA → IA) y reste bloquée `days` jours ; chaque nouvelle
  // arrivée relance le compte. Fin du verrou : l'aide d'une IA rentre seule (prolongée de `extendDays` tant que dure la guerre
  // contre l'agresseur, au plus `maxDays` depuis son arrivée) ; celle du joueur redevient libre. `cooldownDays` : une IA dont
  // l'aide vient de rentrer n'en renvoie pas avant ce délai. Règles : docs/V17-cahier-des-charges.md, section V17.16.1.
  helpMission: { days: 90, extendDays: 30, maxDays: 180, cooldownDays: 30 },
  // V17.19 (Jack, 01/12/2026) : alliance rompue SANS guerre → les troupes stationnées chez l'ex-allié (dans les deux sens)
  // restent `seconds` secondes RÉELLES (converties en jours selon la vitesse : 10 jours en ×1, 20 en ×2) avant d'être renvoyées
  // chez elles, pour laisser le temps de déclarer la guerre ; compte à rebours affiché au joueur. Joueur et IA.
  breakGrace: { seconds: 10 },
  // V19 — Les Barbares des Terres sauvages (super-continent, docs/V19-barbares-cahier-des-charges.md ; module barbarians.js).
  // garrison : troupes d'une province barbare au départ (fantassins et cavaliers), strongholds : les 3 places fortes ;
  // growthPct : +10 % de la garnison de départ par an (le 1er janvier), plafond growthCap × la garnison de départ ;
  // retakenShare : une province prise par une invasion repart à la moitié de la garnison de départ ; difficulty : × garnisons.
  // food / gold : une province sauvage conquise produit 3 × les vivres (66 / jour) et la moitié de l'or d'une province.
  // invasion : 1re pas avant la 3e année (firstDay, tirée dans firstSpread jours), puis tous les everyDays (tirage à la graine) ;
  // cible = la 1re au classement si elle pèse au moins dominance × la 2e (sinon report de postponeDays) ; taille = share × la
  // valeur de combat de l'armée de la cible (au moins minTroops) ; préavis noticeDays ; campagne de campaignDays au plus.
  // ai : une IA n'attaque une province barbare qu'avec margin × la garnison (Conquérant : conquerorMargin, « facile »).
  // V19.1 : tant qu'il reste une province barbare, aucune victoire par conquête (realtime/end.js) ; minTroops 250 (V19 : 400).
  barbarians: {
    // V19.1 (Jack, 14/12/2026 : « trop nombreux de base ») : 250 par province (V19 : 400), une seule place forte à 500 (V19 : 3 à 800).
    garrison: { infantry: 225, cavalry: 25 }, stronghold: { infantry: 450, cavalry: 50 },
    growthPct: 10, growthCap: 2, retakenShare: .5, difficulty: { facile: .7, normal: 1, difficile: 1.2 },
    foodFactor: 3, goldFactor: .5,
    invasion: { firstDay: 731, firstSpread: 365, everyDays: [730, 1095], dominance: 1.35, postponeDays: 365,
      share: { facile: .25, normal: .4, difficile: .5 }, minTroops: 250, cavalryShare: .2, noticeDays: 30, campaignDays: 365 },
    ai: { margin: 1.5, conquerorMargin: 2, dangerRatio: .7, heroShare: .3 }
  },
  // V22 — Les Gardiens de l'île mystérieuse (super-carte, src/domain/guardians.js). Peuple muet : ni invasion, ni diplomatie.
  // garrison / sanctuary : garnison de départ d'une province / du Sanctuaire (× le niveau, comme les Barbares) — faibles au début ;
  // growthPct : + ce % de la garnison de départ chaque 1er janvier, plafond growthCap × la garnison de départ (atteint en 20 ans) ;
  // forts : [année, niveau] — leurs forteresses montent avec le temps ; bankYear : chaque province bâtit sa banque cette année-là
  // (le Sanctuaire l'a dès le départ) ; superBank / sanctuaryBank : or par « tour d'économie » (50 jours) en plus pour la nation qui
  // tient la province (une province ordinaire : 4) — « les prendre rapporte gros ».
  guardians: { garrison: { infantry: 135, cavalry: 15 }, sanctuary: { infantry: 225, cavalry: 25 }, growthPct: 20, growthCap: 5,
    forts: [[3, 1], [9, 2], [16, 3]], bankYear: 5, superBank: 5, sanctuaryBank: 10 },
  // §10 Pubs et Premium (V17.7) — V21 (décisions de Jack du 21/12/2026, docs/V21-modele-economique.md) :
  // - pub imposée : au plus 1 toutes les `forcedEveryMinutes` minutes de jeu ACTIF, déclenchée SEULEMENT quand le joueur touche
  //   une des actions `forcedTriggers` ; jamais dans les `forcedGraceMinutes` premières minutes de jeu d'une session (lancement
  //   de l'appli) ; une nouvelle partie remet le compteur à zéro (10 min de jeu avant la 1re) : jamais de pub au lancement ;
  // - pub récompensée 🎁 : délai minimal `rewardedMinMinutes` (= max) de jeu actif entre deux récompenses ; récompenses
  //   POUR LA PARTIE EN COURS, au choix (`rewards`), toutes calibrées autour d'un mois de revenus.
  ads: { rewardedMinMinutes: 5, rewardedMaxMinutes: 5, forcedEveryMinutes: 10, forcedGraceMinutes: 2, forcedTriggers: ['recruit', 'build'],
    rewardMinGold: 10, rewardRoundTo: 5,
    rewards: {
      gold: { months: 1 },                                 // un mois de revenus (10 or au moins)
      production: { pct: 20, days: 180, maxDays: 360 },    // +20 % de revenus pendant 6 mois de jeu (cumulable jusqu'à 12 mois)
      troops: { goldPerLot: 20, minLots: 1, maxLots: 10 },  // fantassins (lots de 20) pour la valeur d'un mois de revenus, à la capitale
      building: { maxStock: 3 }                            // 1 bâtiment posé tout de suite, sans coût ni délai (3 en réserve au plus)
    } },
  premium: { priceEur: 1.99, starterPackEur: 2.99, starterPackTokens: 3 },
  // §11 Sauvegarde
  save: { everyDays: 10, minIntervalMs: 1000, schema: 13 }
});

// Point d'entrée du moteur : réexporte l'API publique, découpée par thème dans src/domain/engine/ (V15.0).
// Aucun DOM ici ni dans engine/ : tout se teste sous Node.

export { resolveBattle, resolveCombat, provinceForce, combatValue } from './combat.js';
export { visibleProvinces, provinceIntel, perceivedForce, perceivedStrength, prudentEstimate, visionSharers } from './vision.js';
export { hasPassage, stationedAt, stationedForce, guestsAt, stationedOf, garrisonForce, PASSAGE_TEXT } from './passage.js';
export { adviserText, spendableTreasury, unitWord } from './engine/shared.js';
// V21 : récompenses des pubs récompensées (partie en cours)
export { REWARD_KINDS, applyReward, giftIncome, monthGold, rewardBuildingsLeft, rewardOffer, rewardProductionDaysLeft, rewardProductionPct, rewardRefusal, troopsFor } from './rewards.js';
export { buildingIncome, incomeBreakdown, incomeFor, landPower, navalPower } from './engine/income.js';
export {
  embarkStatus, isPortPoint, landingCoast, legalDestinations, seaMoveRefusal, seaRoutesFrom, seaTravelTurns
} from './engine/sea-routes.js';
export {
  FORT_IN_PROGRESS, availableForces, buildingCount, constructionCheck, placeRewardBuilding, moveForce, queueConstruction, queueMoveOrder, queueRecruitment, recruitmentBatchRefusal, recruitmentRefusal
} from './engine/orders.js';
export {
  CEASEFIRE_PROPOSAL_BONUS, TRUCE_BETRAYAL_TURNS, activeProposal, aiCeasefireGold, ceasefireChance,
  maxCeasefireDemand, proposalsToAnswer, queueDiplomaticOrder, recentTruce, recordDiplomaticAction, refusalsOf,
  respondToProposal, setRelation, truceBreakStatus
} from './engine/diplomacy.js';
export {
  BALLOON_ORDER_KINDS, balloonBuildStatus, balloonById, balloonDestinations, balloonMax, balloonPath, balloonReport,
  balloonSeenProvinces, balloonShootStatus, balloonViewers, balloonsInConstruction, balloonsOf, cancelBalloonOrder,
  foreignBalloonsOver, islandNeighbors, islandProvinces, pendingBalloonOrders, queueBalloonBuild, queueBalloonSend,
  queueBalloonShoot, visibleBalloons
} from './engine/balloons.js';
export { bombardPreview, bombardStatus, bombardTargets, cancelBombardOrder, fortBreach, queueBombard } from './engine/bombard.js';
export { SHIP_FIELD_REPAIR, SHIP_REPAIR_TURNS, shipRepairInfo, shipRepairTurnsFor } from './engine/recovery.js';
export { NAVAL_IDLE_CAP, NAVAL_STRIKE_MARGIN } from './engine/ai-naval.js';
export { STATION_MIN_TURNS } from './engine/ai-help.js';
export { coalitionTargetFor, dominantNation, joinsCoalition, updateCoalition } from './engine/coalition.js';
export { GARRISON_MEMORY_TURNS, planAIOrders, rememberedGarrison } from './engine/ai.js';
export {
  buildPermanentJournal, buildTurnJournal, eventInvolvesNation, eventKnownToPlayer, journalEntry
} from './engine/journal.js';
export { capitalsVictor, checkGameOver, gameRanking, nextTurn, resolveInterturn } from './engine/turn.js';


// V17.1 : temps réel (src/domain/realtime/, docs/V17-cahier-des-charges.md).
export { advanceDay, advanceDays, executePendingOrders } from './realtime/day.js';
export {
  aiNationOfDay, dateOfDay, dayOfDate, endAlertDays, formatDate, formatShortDate, gameDaysOf, gamePeriodsOf, isRealtime, periodOfDay
} from './realtime/clock.js';
export { landTravelDays, recallConvoy, recallMarch } from './realtime/marches.js';
export { checkRedirect, convoyPoint, currentGoal, movingArmy, planRedirect, queueRedirectOrder, redirectArmy, redirectDestinations } from './realtime/redirect.js'; // V17.18
export { answerSeaContact, pendingSeaContacts, seaContactPending } from './engine/convoys.js'; // V17.16 : rencontres en mer
export { createRealtimeGame } from './realtime/create.js';
// V17.13 : itinéraires en un seul ordre, attaques communes et points de rassemblement, issue probable d'une attaque.
export { planItinerary, queueRouteOrder, reachableProvinces, STOPOVER_DAYS } from './realtime/itinerary.js';
export { allyContribution, attackForecast, exactTravelDays, groupedAttacksOf, hasDueOrders, jointAllies, planGroup, planGroupedAttack, queueGroup, queueGroupedAttack, ralliesOf, rallyPointFor, waitingDeparture } from './realtime/joint.js';
export { homeDanger, lockDaysLeft, lockedAt, missionOf, stationedCountAt } from './realtime/help-missions.js'; // V17.16.1
// V17.8 : fin de partie et classement à points du temps réel.
export { famineTotal, nationScore, nextRankingDay, noFamineDays, rankingSnapshot, realtimeRanking, refreshRanking, troopGold } from './realtime/ranking.js';
export { aliveNations, allAllied, answerPeaceOffer, combatBetweenAlive, dailyEnd, endRealtimeGame, peaceDays, peaceOfferPending } from './realtime/end.js';
// V17.20 : victoire en alliance (proposée au joueur seul).
export { allianceDays, allianceGroup, allianceVictoryPending, answerAllianceVictory, noWarBetweenAlive, barbariansBlockingVictory, noteBarbariansLeft, conquestVictor, provincesLeftToConquer, victoryBlockers } from './realtime/end.js';
export { FARM_IN_PROGRESS, FARM_REALTIME_ONLY } from './engine/orders.js';
export {
  aiFarmOrders, dailyFood, desertion, farmCost, farmLevel, fireFactorFor, foodConsumption, foodOf, foodProduction, foodStatus,
  granaryOf, provinceFoodHundredths, rationOf
} from './realtime/food.js';
export { battleAt, battleForecast, battleSummary, battlesOf, besieged, retreatFromBattle } from './realtime/battles.js';

// v309 izole motorunun tek giriş noktası.
// v308 üretim dosyalarına YAZMAZ; yalnızca okur (scoring / race-context).

import { BASE, FULL_FLAGS, BASELINE_FLAGS, configFor } from './config.ts';
import { buildIndex, surfaceKey, conditionKey, distanceBand } from './context.ts';
import { orchestrateRace, softmax, simulateWins, compareV309, MAIDEN_WEIGHTS } from './masterOrchestrator.ts';
import { computeSpeedFigures, horseKey } from './workoutSpeedRobot.ts';
import { buildPaceField } from './paceTrackPostRobot.ts';
import { computePedigree } from './pedigreeClassRobot.ts';
import { computeJockeyTrainer } from './jockeyTrainerRobot.ts';
import { computeAmbush, parseFormPlaces, placesToQuality, rankAmbush, ambushBonus } from './ambushValueRobot.ts';
import { fillBudget } from './budgetMathRobot.ts';
import { hedgeCrossCoupon, legConfidence, isSurpriseCandidate } from './crossCouponInsurance.ts';
import { auditPostRace, attributeFailure, modelOrder, REFERENCE_BAND } from './postRaceAudit.ts';
import { createRng, fnv1a, raceSeed } from './prng.ts';

const VERSION = BASE.version;

export {
  VERSION,
  BASE,
  FULL_FLAGS,
  BASELINE_FLAGS,
  configFor,
  buildIndex,
  orchestrateRace,
  softmax,
  simulateWins,
  compareV309,
  MAIDEN_WEIGHTS,
  computeSpeedFigures,
  buildPaceField,
  computePedigree,
  computeJockeyTrainer,
  computeAmbush,
  parseFormPlaces,
  placesToQuality,
  rankAmbush,
  ambushBonus,
  fillBudget,
  hedgeCrossCoupon,
  legConfidence,
  isSurpriseCandidate,
  auditPostRace,
  attributeFailure,
  modelOrder,
  REFERENCE_BAND,
  createRng,
  fnv1a,
  raceSeed,
  horseKey,
  surfaceKey,
  conditionKey,
  distanceBand
};

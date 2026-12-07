const test = require('node:test');
const assert = require('node:assert/strict');
const { createModelMemoryHandler } = require('./lib/serverless/model-memory');
const { robotMemory, raceHistory, modelTrainingRuns } = require('./lib/db/schema');
const { MODEL_VERSION } = require('./lib/model-version');
const { clearArchiveQualitySummaryCache } = require('./lib/archive-quality-summary');

test('model memory GET returns the current snapshot without writing to the database', async () => {
  clearArchiveQualitySummaryCache();
  const archive = {
    raceCount: 12,
    completedRaceCount: 10,
    distinctRaceDays: 9,
    firstDate: '2026-01-01',
    lastDate: '2026-01-12'
  };
  const automaticModel = { model: MODEL_VERSION, weights: { form: 1 } };
  const latestTrainingRun = { id: 4, modelVersion: 'previous-model', accepted: false };
  const trainingRuns = [{ id: 3, modelVersion: MODEL_VERSION, accepted: true }];
  let queryIndex = 0;
  let writes = 0;
  const completeRows = Array.from({ length: 12 }, (_, index) => ({
    program: { runners: [{ no: index * 2 + 1 }, { no: index * 2 + 2 }] },
    results: { runners: [{ no: index * 2 + 1, finishPosition: 1 }, { no: index * 2 + 2, finishPosition: 2 }] }
  }));
  const database = {
    select() {
      const currentQuery = queryIndex++;
      return {
        from(table) {
          if (currentQuery === 0) {
            assert.equal(table, raceHistory);
            return Promise.resolve([archive]);
          }
          if (currentQuery === 1) {
            assert.equal(table, raceHistory);
            return Promise.resolve(completeRows);
          }
          if (currentQuery === 2) {
            assert.equal(table, robotMemory);
            return {
              where: () => ({
                limit: async (limit) => {
                  assert.equal(limit, 1);
                  return [{ memoryValue: automaticModel }];
                }
              })
            };
          }
          if (currentQuery === 3) {
            assert.equal(table, modelTrainingRuns);
            return {
              orderBy: () => ({
                limit: async (limit) => {
                  assert.equal(limit, 1);
                  return [latestTrainingRun];
                }
              })
            };
          }
          assert.equal(currentQuery, 4);
          assert.equal(table, modelTrainingRuns);
          return {
            where: () => ({
              orderBy: () => ({
                limit: async (limit) => {
                  assert.equal(limit, 5);
                  return trainingRuns;
                }
              })
            })
          };
        }
      };
    },
    insert() {
      writes += 1;
      throw new Error('GET must not write');
    }
  };
  const response = {
    headers: {},
    statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; }
  };

  await createModelMemoryHandler({ database })({ method: 'GET' }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.body.raceCount, 12);
  assert.equal(response.body.completedRaceCount, 10);
  assert.equal(response.body.analysisEligibleRaces, 12);
  assert.equal(response.body.qualityExcludedRaces, 0);
  assert.deepEqual(response.body.qualitySummary, { auditedCount: 12, needsReview: 0, analysisEligible: 12, issueCounts: {} });
  assert.equal(response.body.distinctRaceDays, 9);
  assert.equal(response.body.automaticModel, automaticModel);
  assert.equal(response.body.model, MODEL_VERSION);
  assert.equal(response.body.source, 'official-tjk-archive');
  assert.equal(response.body.latestTrainingRun, latestTrainingRun);
  assert.deepEqual(response.body.recentTrainingRuns, trainingRuns);
  assert.equal(writes, 0);
});

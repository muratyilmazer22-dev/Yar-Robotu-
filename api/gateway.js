// Single entry point for the light read-only routes (see lib/serverless/gateway.js).
// vercel.json rewrites /api/race-history, /api/history, /api/model-memory,
// /api/firebase-config, /api/workouts and /api/shadow-signals here, so the public URLs
// stay unchanged while the deployment keeps one Serverless Function for all of them.
module.exports = require('../lib/serverless/gateway');

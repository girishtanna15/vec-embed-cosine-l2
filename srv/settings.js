// Settings shared by the policy agent and the charts

// The model name is ignored on SQLite (the local @cap-js/ai model is used) and used on SAP HANA
const MODEL = 'SAP_GXY.20250407'

// Matches weaker than this are not shown. The model returns vectors of length 1,
// so L2 distance = √(2 − 2 × cosine) and both limits mean the same thing.
const MIN_COSINE = 0.3
const MAX_L2 = Math.sqrt(2 - 2 * MIN_COSINE) // about 1.18

module.exports = { MODEL, MIN_COSINE, MAX_L2 }

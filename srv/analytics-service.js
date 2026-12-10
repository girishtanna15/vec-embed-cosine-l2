const cds = require('@sap/cds')
const { MODEL, MIN_COSINE, MAX_L2 } = require('./settings')

// PCA (from the CAP video): project N×D matrix to N×2 using the top 2 principal components
function pca2d(rows) {
  const N = rows.length
  const D = rows[0].length

  // center
  const mean = new Array(D).fill(0)
  for (const row of rows) for (let d = 0; d < D; d++) mean[d] += row[d] / N
  const centered = rows.map(row => row.map((v, d) => v - mean[d]))

  // power iteration for top 2 PCs
  function powerIter(vecs, initVec) {
    let v = initVec.slice()
    for (let iter = 0; iter < 100; iter++) {
      // v = (X^T X) v  = X^T (X v)
      const Xv = vecs.map(row => row.reduce((s, x, d) => s + x * v[d], 0))
      const newV = new Array(D).fill(0)
      for (let i = 0; i < N; i++) for (let d = 0; d < D; d++) newV[d] += vecs[i][d] * Xv[i]
      const norm = Math.sqrt(newV.reduce((s, x) => s + x * x, 0)) || 1
      for (let d = 0; d < D; d++) v[d] = newV[d] / norm
    }
    return v
  }

  // seeded init to keep projection deterministic
  const seed1 = new Array(D).fill(0).map((_, d) => Math.sin(d + 1))
  const norm1 = Math.sqrt(seed1.reduce((s, x) => s + x * x, 0))
  const pc1 = powerIter(centered, seed1.map(x => x / norm1))

  // deflate: remove pc1 component
  const deflated = centered.map(row => {
    const proj = row.reduce((s, x, d) => s + x * pc1[d], 0)
    return row.map((x, d) => x - proj * pc1[d])
  })

  const seed2 = new Array(D).fill(0).map((_, d) => Math.cos(d + 1))
  const norm2 = Math.sqrt(seed2.reduce((s, x) => s + x * x, 0))
  const pc2 = powerIter(deflated, seed2.map(x => x / norm2))

  const xs = centered.map(row => row.reduce((s, x, d) => s + x * pc1[d], 0))
  const ys = centered.map(row => row.reduce((s, x, d) => s + x * pc2[d], 0))

  // Places a new vector (e.g. a question) on the same 2D chart
  const project = vector => {
    const c = vector.map((v, d) => v - mean[d])
    return [c.reduce((s, x, d) => s + x * pc1[d], 0), c.reduce((s, x, d) => s + x * pc2[d], 0)]
  }
  return { xs, ys, project }
}

// The database returns vectors as text like "[0.1,0.2,...]"
const toArray = vector => typeof vector === 'string' ? JSON.parse(vector) : vector

class AnalyticsService extends cds.ApplicationService {
  async init() {
    this.on('getEmbeddingProjection', async () => {
      const rows = await SELECT.from('policy.Chunks')
        .columns`ID, text, document.fileName as fileName, embedding`
        .where`embedding is not null`
        .orderBy`ID`
      if (!rows.length) return []

      const { xs, ys } = pca2d(rows.map(r => toArray(r.embedding)))

      return rows.map((r, i) => ({
        ID: r.ID,
        text: r.text,
        fileName: r.fileName,
        x: xs[i],
        y: ys[i],
      }))
    })

    // How close a question is to every passage: exact scores (CAP's similarity functions),
    // plus where the question lands on the same 2D chart as the passages
    this.on('compareQuestion', async req => {
      const { question } = req.data
      if (!question?.trim()) return req.reject(400, 'Please enter a question')

      const rows = await SELECT.from('policy.Chunks')
        .columns`ID, text, document.fileName as fileName, page, embedding,
          cosine_similarity(embedding, vector_embedding(${question}, 'QUERY', ${MODEL})) as score,
          l2distance(embedding, vector_embedding(${question}, 'QUERY', ${MODEL})) as distance,
          vector_embedding(${question}, 'QUERY', ${MODEL}) as questionEmbedding`
        .where`embedding is not null`
        .orderBy`ID` // same order as getEmbeddingProjection, so the chart looks the same
      if (!rows.length) return { minCosine: MIN_COSINE, maxL2: MAX_L2, passages: [] }

      const { xs, ys, project } = pca2d(rows.map(r => toArray(r.embedding)))
      const [x, y] = project(toArray(rows[0].questionEmbedding))

      return {
        x, y,
        minCosine: MIN_COSINE,
        maxL2: MAX_L2,
        passages: rows.map((r, i) => ({
          ID: r.ID,
          text: r.text,
          fileName: r.fileName,
          page: r.page,
          score: r.score,
          distance: r.distance,
          x: xs[i],
          y: ys[i],
        })),
      }
    })

    return super.init()
  }
}

module.exports = { AnalyticsService }

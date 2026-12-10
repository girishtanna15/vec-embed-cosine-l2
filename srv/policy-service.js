const cds = require('@sap/cds')
const { buffer } = require('node:stream/consumers')
const { MODEL, MIN_COSINE, MAX_L2 } = require('./settings')

class PolicyService extends cds.ApplicationService {
  async init() {

    const { Chunks, SimilarChunks } = this.entities
    const db = cds.entities('policy') // database entities, which include the embedding

    // Show only the 3 most similar passages (same as SimilarIncidents in the video)
    this.before('READ', Chunks, req => {
      const similar = req.query.SELECT.columns?.find(c => c?.ref?.[0] === 'similar')
      if (!similar) return
      similar.orderBy = [{ ref: ['score'], sort: 'desc' }]
      similar.limit = { rows: { val: 3 } }
    })

    // Best match first. The UI asks for 3 rows ($top=3). A fixed limit here would
    // break OData paging: clients asking for more would get the same 3 rows forever.
    this.before('READ', SimilarChunks, req => {
      req.query.SELECT.orderBy = [{ ref: ['score'], sort: 'desc' }]
    })

    // Upload step 2: turn the file into passages
    this.on('processDocument', async req => {
      const { ID } = req.data
      const doc = await SELECT.one.from(db.Documents, ID).columns('fileName', 'content')
      if (!doc?.content) return req.reject(404, 'Document not found')

      const file = await buffer(doc.content) // CAP returns file content as a stream
      const isPdf = doc.fileName.toLowerCase().endsWith('.pdf')
      const pages = isPdf ? await readPdf(file) : [file.toString('utf8')]

      // Headers/footers repeat on every page and would make all passages look alike.
      // Remove them from the pages and keep them once as their own passage.
      const { cleanPages, repeated } = removeRepeatedLines(pages)
      const chunks = cleanPages.flatMap((text, i) =>
        splitIntoChunks(text).map(text => ({ document_ID: ID, page: i + 1, text })))
      if (repeated.length) chunks.push({ document_ID: ID, text: 'Document info: ' + repeated.join(' · ') })
      if (!chunks.length) return req.reject(400, 'No text found. Scanned PDFs are not supported.')

      // A new upload replaces older copies of the same file
      await DELETE.from(db.Documents).where({ fileName: doc.fileName, ID: { '!=': ID } })
      await DELETE.from(db.Chunks).where({ document_ID: ID })
      await INSERT.into(db.Chunks).entries(chunks)
      return chunks.length
    })

    // The policy agent (like searchIncidents in the CAP sample)
    this.on('searchChunks', async req => {
      const { question, method = 'cosine' } = req.data
      if (!question?.trim()) return req.reject(400, 'Please enter a question')

      const matches = method === 'l2'
        ? await SELECT.from(db.Chunks)
          .columns`ID, text, document.fileName as fileName, page,
            l2distance(embedding, vector_embedding(${question}, 'QUERY', ${MODEL})) as score`
          .orderBy`score asc`.limit(3)
          .then(rows => rows.filter(row => row.score <= MAX_L2))
        : await SELECT.from(db.Chunks)
          .columns`ID, text, document.fileName as fileName, page,
            cosine_similarity(embedding, vector_embedding(${question}, 'QUERY', ${MODEL})) as score`
          .orderBy`score desc`.limit(3)
          .then(rows => rows.filter(row => row.score >= MIN_COSINE))
      if (matches.length) return matches

      // Embeddings are weak at single names like "Girish",
      // so fall back to passages that contain a word of the question (5+ letters)
      const words = question.match(/\p{L}{5,}/gu) || []
      if (!words.length) return []
      const query = SELECT.from(db.Chunks).columns('ID', 'text', 'document.fileName as fileName', 'page', 'null as score').limit(3)
      words.forEach((word, i) => {
        const condition = { text: { like: `%${word}%` } }
        i === 0 ? query.where(condition) : query.or(condition)
      })
      return query
    })

    return super.init()
  }
}

// Returns the text of each PDF page
async function readPdf(file) {
  const { extractText } = await import('unpdf')
  const { text } = await extractText(new Uint8Array(file), { mergePages: false })
  return text
}

// Finds lines that appear on at least half of the pages (headers, footers) and removes them.
// Only letters are compared, so "Page 1 / 7" and "Page 2 / 7" count as the same line.
function removeRepeatedLines(pages) {
  if (pages.length < 3) return { cleanPages: pages, repeated: [] }

  const key = line => line.replace(/[^\p{L}]/gu, '').toLowerCase()
  const pageCount = {}
  for (const page of pages)
    for (const k of new Set(page.split('\n').map(key)))
      if (k) pageCount[k] = (pageCount[k] || 0) + 1

  const repeatedKeys = Object.keys(pageCount).filter(k => pageCount[k] >= pages.length / 2)
  // Also catch a shortened copy of a repeated line, e.g. a last page without "Swipe >"
  const isRepeated = line => {
    const k = key(line)
    return k && repeatedKeys.some(r => r === k || (k.length >= 10 && r.startsWith(k)))
  }

  // Keep the repeated lines once, without page numbers like "1 / 7" or "Page 1 of 3"
  const repeated = [...new Set(pages[0].split('\n').filter(isRepeated)
    .map(line => line.replace(/(page\s*)?\d+\s*(\/|of)\s*\d+|swipe\s*>/gi, '').trim())
    .filter(Boolean))]
  const cleanPages = pages.map(page => page.split('\n').filter(line => !isRepeated(line)).join('\n'))
  return { cleanPages, repeated }
}

// Groups sentences into passages of about 500 characters
function splitIntoChunks(text, size = 50) {
  const parts = text
    .split(/\n\s*\n|(?<=[.!?])\s+/)          // blank lines and sentence ends
    .map(part => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  const chunks = []
  let current = ''
  for (const part of parts) {
    if (current && current.length + part.length > size) {
      chunks.push(current)
      current = ''
    }
    current = current ? `${current} ${part}` : part
  }
  if (current) chunks.push(current)

  // Cut anything longer than the database column
  return chunks.flatMap(chunk => chunk.match(/.{1,2000}/g))
}

module.exports = { PolicyService }

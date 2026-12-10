const cds = require('@sap/cds')
const { readFileSync } = require('node:fs')

// Never touch the real db.sqlite: run the tests on a fresh in-memory database
process.env.CDS_REQUIRES_DB_CREDENTIALS_URL = ':memory:'

// Same style as test/embeddings.test.js in github.com/capire/incidents-app
describe('Policy agent (@cap-js/ai embeddings)', () => {

  const { GET, POST, PUT, DELETE, expect } = cds.test(__dirname + '/..')

  // Safety check: stop before any test uploads or deletes something in a real database
  before(() => {
    if (cds.db.options.credentials.url !== ':memory:') throw new Error('Tests must run on an in-memory database')
  })

  const Policy = '/odata/v4/policy'
  const Analytics = '/odata/v4/analytics'
  const literal = text => `'${encodeURIComponent(text.replace(/'/g, "''"))}'`
  const search = (question, method = 'cosine') =>
    GET(`${Policy}/searchChunks(question=${literal(question)},method=${literal(method)})`)
  const compare = question => GET(`${Analytics}/compareQuestion(question=${literal(question)})`)
  const passagesOf = async document => (await GET(`${Policy}/Chunks?$filter=document_ID eq ${document.ID}`)).data.value

  // Uploads a file the same way the UI does: create the entry, upload the file, split it into passages
  async function upload(fileName, mediaType, content) {
    const { data: { ID } } = await POST(`${Policy}/Documents`, { fileName, mediaType })
    await PUT(`${Policy}/Documents(${ID})/content`, content, { headers: { 'Content-Type': mediaType } })
    const { data } = await POST(`${Policy}/processDocument`, { ID })
    return { ID, passages: data.value }
  }

  const LEAVE_POLICY = [
    'Annual leave. Every employee gets 24 days of paid vacation per year. Up to 5 unused vacation days can be carried over to the next year. Vacation requests must be approved by your manager at least two weeks in advance.',
    'Sick leave. If you are ill, tell your manager before 10 am. A medical certificate is required after three days of absence.',
    'Parental leave. New parents can take up to 16 weeks of paid parental leave within the first year after the birth or adoption of a child.',
  ].join('\n\n')

  let leave, security

  it('splits an uploaded text file into passages', async () => {
    leave = await upload('leave-policy.txt', 'text/plain', LEAVE_POLICY)
    expect(leave.passages).to.be.greaterThan(1)
  })

  it('removes headers and footers that repeat on every PDF page, and keeps them once', async () => {
    security = await upload('it-security-policy.pdf', 'application/pdf', readFileSync(__dirname + '/fixtures/it-security-policy.pdf'))
    const passages = await passagesOf(security)
    const withHeader = passages.filter(p => p.text.includes('Northwind'))
    expect(withHeader).to.have.length(1)
    expect(withHeader[0].text).to.equal('Document info: Northwind Traders - IT Security Policy')
    expect(passages.some(p => /Page \d of 3/.test(p.text))).to.be.false
  })

  it('does not expose the embedding over the API', async () => {
    const [passage] = await passagesOf(leave)
    expect(passage).to.not.have.property('embedding')
  })

  it('finds the right passage with cosine similarity and with L2 distance', async () => {
    for (const method of ['cosine', 'l2']) {
      const { data: holidays } = await search('How many vacation days do I get?', method)
      expect(holidays.value[0].fileName).to.equal('leave-policy.txt')
      expect(holidays.value[0].text).to.match(/vacation/)

      const { data: laptop } = await search('My laptop was stolen, what should I do?', method)
      expect(laptop.value[0].fileName).to.equal('it-security-policy.pdf')
      expect(laptop.value[0].page).to.equal(2)
    }
  })

  it('sorts best match first: highest cosine similarity, lowest L2 distance', async () => {
    const question = 'Who has to approve my vacation?'
    const scores = async method => (await search(question, method)).data.value.map(match => match.score)
    const cosine = await scores('cosine'), l2 = await scores('l2')
    expect(cosine).to.eql([...cosine].sort((a, b) => b - a))
    expect(l2).to.eql([...l2].sort((a, b) => a - b))
  })

  it('answers nothing when no passage is close enough', async () => {
    const { data } = await search('Who won the football championship?')
    expect(data.value).to.have.length(0)
  })

  it('falls back to a word match for names', async () => {
    const { data } = await search('Northwind')
    expect(data.value[0].text).to.match(/^Document info: Northwind/)
  })

  it('rejects an empty question', async () => {
    await expect(search('   ')).to.be.rejectedWith(/Please enter a question/)
  })

  it('shows the 3 most similar passages without repeating rows', async () => {
    const [passage] = await passagesOf(leave)
    const similar = `${Policy}/Chunks(${passage.ID})/similar`

    // What the UI asks for: the best 3, and no "next page" link
    const { data: top3 } = await GET(`${similar}?$top=3`)
    expect(top3.value).to.have.length(3)
    expect(top3).to.not.have.property('@odata.nextLink')
    const scores = top3.value.map(row => row.score)
    expect(scores).to.eql([...scores].sort((a, b) => b - a))

    // The next page must hold other rows. A fixed server limit once returned the
    // same 3 rows for every page, so the UI kept loading them forever.
    const { data: page2 } = await GET(`${similar}?$skip=3&$top=3`)
    const top3IDs = top3.value.map(row => row.ID)
    expect(page2.value.some(row => top3IDs.includes(row.ID))).to.be.false

    // Asking for everything returns every other passage exactly once, in one page
    const { data: all } = await GET(similar)
    const { data: count } = await GET(`${Policy}/Chunks/$count`)
    const IDs = all.value.map(row => row.ID)
    expect(IDs).to.have.length(count - 1)
    expect(new Set(IDs).size).to.equal(IDs.length)
    expect(IDs).to.not.include(passage.ID)
    expect(all).to.not.have.property('@odata.nextLink')

    // $expand (like Similar Incidents in the CAP video) also returns the best 3
    const { data: expanded } = await GET(`${Policy}/Chunks(${passage.ID})?$expand=similar`)
    expect(expanded.similar.map(row => row.ID)).to.eql(top3.value.map(row => row.ID))
  })

  it('compares a question with every passage for the charts', async () => {
    const question = 'How many vacation days do I get?'
    const { data } = await compare(question)
    const { data: count } = await GET(`${Policy}/Chunks/$count`)
    expect(data.passages).to.have.length(count)
    expect(Number.isFinite(data.x) && Number.isFinite(data.y)).to.be.true

    // Vectors have length 1, so L2 distance = √(2 − 2 × cosine): both cutoffs mean the same
    for (const p of data.passages) expect(Math.abs(p.distance - Math.sqrt(2 - 2 * p.score))).to.be.lessThan(0.001)
    expect(Math.abs(data.maxL2 - Math.sqrt(2 - 2 * data.minCosine))).to.be.lessThan(0.001)

    // The closest passage in the chart is the agent's first answer
    const closest = data.passages.reduce((a, b) => a.score > b.score ? a : b)
    const { data: answer } = await search(question)
    expect(closest.ID).to.equal(answer.value[0].ID)
  })

  it('places every passage on the cluster chart', async () => {
    const { data } = await GET(`${Analytics}/getEmbeddingProjection()`)
    const { data: count } = await GET(`${Policy}/Chunks/$count`)
    expect(data.value).to.have.length(count)
    expect(data.value.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).to.be.true
  })

  it('replaces the older copy when the same file is uploaded again', async () => {
    const again = await upload('leave-policy.txt', 'text/plain', LEAVE_POLICY)
    const { data } = await GET(`${Policy}/Documents?$filter=fileName eq 'leave-policy.txt'`)
    expect(data.value.map(d => d.ID)).to.eql([again.ID])
    expect(await passagesOf(leave)).to.have.length(0)
  })

  it('deletes the passages together with their document', async () => {
    await DELETE(`${Policy}/Documents(${security.ID})`)
    expect(await passagesOf(security)).to.have.length(0)
  })
})

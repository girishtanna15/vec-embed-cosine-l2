sap.ui.define([
  'sap/ui/core/mvc/Controller',
  'sap/ui/model/json/JSONModel',
  'sap/m/MessageToast',
  'sap/m/MessageBox',
  'policy/charts'
], function (Controller, JSONModel, MessageToast, MessageBox, charts) {
  'use strict'

  const POLICY = '/odata/v4/policy'
  const ANALYTICS = '/odata/v4/analytics'

  // Call a CAP service and report errors
  async function call(url, options) {
    const response = await fetch(url, options)
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      throw new Error(body?.error?.message || response.statusText)
    }
    return response.status === 204 ? null : response.json()
  }

  const post = data => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })

  // Text as an OData string literal for a function call URL
  const literal = text => `'${encodeURIComponent(text.replace(/'/g, "''"))}'`

  return Controller.extend('policy.Main', {

    onInit: function () {
      this.getView().setModel(new JSONModel({ tab: 'ask', question: '', method: 'cosine', messages: [] }), 'ui')
    },

    formatScore: function (value) {
      return value == null ? '' : Number(value).toFixed(3)
    },

    // ---------- Upload ----------

    onUpload: async function (event) {
      const file = event.getParameter('files')[0]
      if (!file) return
      const type = file.type || 'text/plain'
      const page = this.byId('page')
      page.setBusy(true)

      let ID
      try {
        // 1. create the entry, 2. upload the file, 3. split it into passages
        ID = (await call(`${POLICY}/Documents`, post({ fileName: file.name, mediaType: type }))).ID
        await call(`${POLICY}/Documents(${ID})/content`, { method: 'PUT', headers: { 'Content-Type': type }, body: file })
        const { value } = await call(`${POLICY}/processDocument`, post({ ID }))
        MessageToast.show(`${file.name} added (${value} passages)`)
      } catch (error) {
        if (ID) await call(`${POLICY}/Documents(${ID})`, { method: 'DELETE' }).catch(() => {})
        MessageBox.error(error.message)
      } finally {
        page.setBusy(false)
        this.byId('uploader').clear()
        this._refreshDocuments()
      }
    },

    // ---------- 1. Ask ----------

    onAsk: async function () {
      const ui = this.getView().getModel('ui')
      const question = ui.getProperty('/question').trim()
      const method = ui.getProperty('/method')
      if (!question) return

      this._addMessage('You', question)
      ui.setProperty('/question', '')

      const name = method === 'cosine' ? 'Cosine similarity' : 'L2 distance'
      const label = method === 'cosine' ? 'similarity' : 'distance'
      try {
        // The answer, and how close the question is to every passage (for the charts)
        const [{ value }, comparison] = await Promise.all([
          call(`${POLICY}/searchChunks(question=${literal(question)},method=${literal(method)})`),
          call(`${ANALYTICS}/compareQuestion(question=${literal(question)})`)
        ])
        const answer = value.map(match => {
          const score = match.score === null ? 'word match' : `${label} ${match.score.toFixed(3)}`
          const page = match.page ? `, page ${match.page}` : ''
          return `${match.text}\n— ${match.fileName}${page} (${score})`
        }).join('\n\n')
        const chart = charts.questionCharts(comparison, method, value.map(match => match.ID))
        this._addMessage(`Policy Agent · ${name}`, answer ||
          'I could not find anything about that in your policies. Try other words, or upload a policy that covers it.', chart)
      } catch (error) {
        MessageBox.error(error.message)
      }
    },

    _addMessage: function (author, text, chart = '') {
      const ui = this.getView().getModel('ui')
      const list = this.byId('messages')

      // Scroll to the new message once it is on screen
      list.attachEventOnce('updateFinished', () => {
        const items = list.getItems()
        this.byId('page').scrollToElement(items[items.length - 1], 300)
      })
      ui.setProperty('/messages', [...ui.getProperty('/messages'), { author, text, chart }])
    },

    // ---------- 2. Documents ----------

    onDocumentSelect: function (event) {
      this.byId('passages').setBindingContext(event.getParameter('listItem').getBindingContext())
      this.byId('similar').setBindingContext(null)
    },

    onPassageSelect: function (event) {
      this.byId('similar').setBindingContext(event.getParameter('listItem').getBindingContext())
    },

    onDelete: async function (event) {
      try {
        await event.getSource().getBindingContext().delete()
        this.byId('passages').setBindingContext(null)
        this.byId('similar').setBindingContext(null)
      } catch (error) {
        MessageBox.error(error.message)
      }
    },

    _refreshDocuments: function () {
      this.byId('documents').getBinding('items').refresh()
      this.byId('passages').setBindingContext(null)
      this.byId('similar').setBindingContext(null)
    },

    // ---------- 3. Clusters ----------

    onTabSelect: function (event) {
      if (event.getParameter('key') === 'clusters') this._drawChart()
    },

    _drawChart: async function () {
      const chart = this.byId('chart')
      let points
      try {
        points = (await call(`${ANALYTICS}/getEmbeddingProjection()`)).value
      } catch (error) {
        return MessageBox.error(error.message)
      }
      if (points.length < 2) return chart.setContent('<div class="sapUiSmallMarginTop">Upload a policy to see the chart.</div>')
      chart.setContent(charts.clusterMap(points))
    }
  })
})

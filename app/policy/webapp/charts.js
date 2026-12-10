// Small SVG charts for the policy agent. Each function returns an HTML string.
sap.ui.define([], function () {
  'use strict'

  const COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#a35bd6', '#d6a12a', '#d62a6b']
  const BLUE = '#2a78d6', GRAY = '#c3c2b7', RED = '#e34948', TEXT = '#52514e', MUTED = '#898781'

  const escape = text => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  const shorten = (text, length) => text.length > length ? text.slice(0, length - 1) + '…' : text
  const label = p => (p.page ? `p.${p.page} ` : '') + p.text

  // Scales numbers to the range 0..1
  function scale(values) {
    const min = Math.min(...values), range = (Math.max(...values) - min) || 1
    return values.map(v => (v - min) / range)
  }

  /**
   * Bar chart: how close the question is to its 8 nearest passages, with the agent's cutoff.
   * Cosine: longer bar = closer. L2 distance: shorter bar = closer.
   */
  function similarityBars(comparison, method, answerIDs) {
    const cosine = method === 'cosine'
    const value = p => cosine ? p.score : p.distance
    const cutoff = cosine ? comparison.minCosine : comparison.maxL2
    const max = cosine ? 1 : 2 // cosine is at most 1; L2 distance between length-1 vectors is at most 2
    const passes = p => cosine ? p.score >= cutoff : p.distance <= cutoff

    const rows = [...comparison.passages]
      .sort((a, b) => cosine ? b.score - a.score : a.distance - b.distance)
      .slice(0, 8)

    const W = 520, LEFT = 210, BAR = W - LEFT - 50, ROW = 24, TOP = 22
    const H = TOP + rows.length * ROW + 6
    const x = v => LEFT + Math.max(0, Math.min(v, max)) / max * BAR

    const bars = rows.map((p, i) => {
      const y = TOP + i * ROW
      const end = x(value(p))
      return `<g>
        <title>${escape(p.fileName)}\n\n${escape(p.text)}</title>
        <text x="${LEFT - 8}" y="${y + 13}" text-anchor="end" font-size="11" fill="${TEXT}"
          font-weight="${answerIDs.includes(p.ID) ? 700 : 400}">${escape(shorten(label(p), 34))}</text>
        <rect x="${LEFT}" y="${y + 3}" width="${Math.max(end - LEFT, 1)}" height="14" rx="2" fill="${passes(p) ? BLUE : GRAY}"/>
        <text x="${end + 4}" y="${y + 14}" font-size="11" fill="${TEXT}">${value(p).toFixed(3)}</text>
      </g>`
    }).join('')

    const cut = x(cutoff)
    return `<div>
      <div style="font-size:12px;font-weight:600;margin-bottom:4px">
        ${cosine ? 'Cosine similarity to your question (longer = closer)' : 'L2 distance from your question (shorter = closer)'}
      </div>
      <svg viewBox="0 0 ${W} ${H}" width="${W}" style="max-width:100%;background:#fff;border:1px solid #e1e0d9;border-radius:8px">
        ${bars}
        <line x1="${cut}" y1="${TOP - 4}" x2="${cut}" y2="${H - 4}" stroke="${RED}" stroke-dasharray="4 3"/>
        <text x="${cut}" y="${TOP - 8}" text-anchor="middle" font-size="10" fill="${RED}">cutoff ${cutoff.toFixed(2)}</text>
      </svg>
      <div style="font-size:11px;color:${MUTED};margin-top:2px">Blue = good enough to answer. Bold = shown in the answer. Hover a bar to read the passage.</div>
    </div>`
  }

  /**
   * Map: all passages (dots) and the question (★) on the same 2D chart as the Clusters tab,
   * with lines to the passages used in the answer.
   */
  function questionMap(comparison, answerIDs) {
    const points = comparison.passages
    const W = 320, H = 22 + 220, M = 18

    // Scale the question together with the passages, so it always fits on the chart
    const xs = scale([...points.map(p => p.x), comparison.x])
    const ys = scale([...points.map(p => p.y), comparison.y])
    const px = i => M + xs[i] * (W - 2 * M)
    const py = i => 22 + M + (1 - ys[i]) * (H - 22 - 2 * M)
    const q = points.length // the question is the last entry in xs/ys

    const lines = points.map((p, i) => answerIDs.includes(p.ID)
      ? `<line x1="${px(q)}" y1="${py(q)}" x2="${px(i)}" y2="${py(i)}" stroke="${BLUE}" stroke-width="1.5" stroke-opacity="0.6"/>`
      : '').join('')

    const dots = points.map((p, i) => {
      const inAnswer = answerIDs.includes(p.ID)
      return `<circle cx="${px(i)}" cy="${py(i)}" r="${inAnswer ? 7 : 5}" fill="${inAnswer ? BLUE : GRAY}" stroke="#fff">
        <title>${escape(p.fileName)}\n\n${escape(p.text)}</title>
      </circle>`
    }).join('')

    return `<div>
      <div style="font-size:12px;font-weight:600;margin-bottom:4px">Where your question lands</div>
      <svg viewBox="0 0 ${W} ${H}" width="${W}" style="max-width:100%;background:#fff;border:1px solid #e1e0d9;border-radius:8px">
        ${lines}${dots}
        <text x="${px(q)}" y="${py(q)}" text-anchor="middle" dominant-baseline="central" font-size="22" fill="${RED}">★
          <title>Your question</title></text>
        <text x="8" y="16" font-size="10" fill="${MUTED}">★ question · ● passage · blue = in the answer</text>
      </svg>
      <div style="font-size:11px;color:${MUTED};margin-top:2px;max-width:${W}px">
        Approximate: each embedding is squeezed into 2 numbers. The bars show the exact scores.
      </div>
    </div>`
  }

  /** Both charts side by side, for one answer in the chat */
  function questionCharts(comparison, method, answerIDs) {
    if (!comparison.passages.length) return ''
    return `<div style="display:flex;flex-wrap:wrap;gap:16px;margin-top:12px">
      ${similarityBars(comparison, method, answerIDs)}
      ${questionMap(comparison, answerIDs)}
    </div>`
  }

  /** Clusters tab: all passages, colored by document (PCA chart from the CAP video) */
  function clusterMap(points) {
    const W = 800, H = 480, M = 30
    const xs = scale(points.map(p => p.x))
    const ys = scale(points.map(p => p.y))

    const files = [...new Set(points.map(p => p.fileName))]
    const color = fileName => COLORS[files.indexOf(fileName) % COLORS.length]

    const dots = points.map((p, i) => `
      <circle cx="${M + xs[i] * (W - 2 * M)}" cy="${M + (1 - ys[i]) * (H - 2 * M)}" r="8"
        fill="${color(p.fileName)}" fill-opacity="0.8" stroke="#fff">
        <title>${escape(p.fileName)}\n\n${escape(p.text)}</title>
      </circle>`).join('')

    const legend = files.map(f =>
      `<span style="margin-right:16px"><span style="color:${color(f)}">●</span> ${escape(f)}</span>`).join('')

    return `<div class="sapUiSmallMarginTop">
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:${W}px;background:#fff;border:1px solid #e1e0d9;border-radius:8px">
        <text x="${W / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="${MUTED}">PC 1</text>
        <text x="12" y="${H / 2}" text-anchor="middle" font-size="11" fill="${MUTED}" transform="rotate(-90 12 ${H / 2})">PC 2</text>
        ${dots}
      </svg>
      <div style="font-size:13px;margin-top:8px">${legend}</div>
    </div>`
  }

  return { questionCharts, clusterMap }
})

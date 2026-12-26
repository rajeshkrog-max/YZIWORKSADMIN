// Renders the candidate PDF from the stored report JSON — same sections and
// order as the report page, never the transcript. Pure: no env, no network —
// the caller passes the logo and font bytes (loadReportPdfAssets in
// pdfAssets.node.js on the server; seraReportService in the DEV browser mock).
// Works in Node and in the browser.
//
// A4, light page in the report page's light theme colours (src/index.css,
// data-theme="light"): soft brand glows, white rounded cards, the gradient
// score gauge and bars, brand colour stripe along the top, logo + "SERA
// INTERVIEW REPORT" on every page, "Prepared by Sera · YZI Works" + "PAGE X OF
// Y" in the footer, the AI notice at the end.
// English only: Noto Sans (₹, accented Latin). Non-Latin characters are dropped;
// a name with no Latin letters shows as "Candidate".
import { LineCapStyle, PDFDocument, PDFString, StandardFonts, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { COMMUNITY_LINK_TEXT, COMMUNITY_NAME, COMMUNITY_URL } from '../../../src/config/community.js'
import { EVIDENCE_LABELS, SCORE_BANDS } from '../../../src/config/seraRubric.js'
import { GROWTH_KIND_LABELS as GROWTH_KIND_LABEL, ROUND_LABELS, reportFinePrint, formatTimestamp, reportSections } from '../../../src/shared/seraReportSchema.js'

const A4 = [595.28, 841.89]
const M = 48 // side margin
const W = A4[0] - 2 * M // content width
const LOGO_W = 78 // logo.png is 520×354
const LOGO_H = (LOGO_W * 354) / 520
const HEADER_TOP = 16 // logo distance from the top edge
const FOOTER_Y = 40 // footer rule

const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const hex = (h) => rgb(...rgbOf(h))

// Light theme tokens (src/index.css :root[data-theme="light"]).
const BG = hex('#F7F7FB') // --theme-surface
const PANEL = hex('#FFFFFF') // --theme-card
const TILE = hex('#F5F5F9') // bg-fg/[0.03] on a card
const EDGE = hex('#E4E2EE') // card border
const TRACK = hex('#E7E7EC') // bg-fg/10
const INK = hex('#0B0B14') // --theme-fg, headings
const TEXT = hex('#2B2B35') // text-fg/85
const MUTED = hex('#5E5E68') // text-fg/55
const LABEL = hex('#7C7C86') // section labels, text-fg/50
const MARK = hex('#3A3A44') // expected level mark, bg-fg/80
// Brand colours, for fills only (stripe, bars, gauge, glows).
const ORANGE = hex('#FF5E00')
const PINK = hex('#FF008A')
const PURPLE = hex('#8B5CF6')
const BLUE = hex('#3B82F6')
const BRIGHT_CYAN = hex('#22D3EE')
const STRIPE = [ORANGE, PINK, PURPLE, BLUE, BRIGHT_CYAN]
// Text versions of the brand colours, dark enough to read on white.
const CYAN = hex('#0E7490') // --theme-accent-cyan-fg
const ORANGE_FG = hex('#C2410C') // --theme-accent-orange-fg
const PINK_FG = hex('#C8006C')
const PURPLE_FG = hex('#6D28D9')
const LIME_FG = hex('#4D7C0F')
const GREEN_FG = hex('#047857')
const AMBER_FG = hex('#B45309')
const NAME = hex('#EA580C')
const ACCENTS = [ORANGE_FG, PINK_FG, CYAN, PURPLE_FG, LIME_FG]
const accent = (i) => ACCENTS[i % ACCENTS.length]
// Gradients as on the report page: [position, [r, g, b]].
const stops = (...list) => list.map(([at, h]) => [at, rgbOf(h)])
const GAUGE_GRADIENT = stops([0, '#FF5E00'], [0.45, '#FF008A'], [0.75, '#8B5CF6'], [1, '#22D3EE'])
const ROUND_GRADIENT = stops([0, '#FF5E00'], [0.5, '#FF008A'], [1, '#8B5CF6'])
const SKILL_GRADIENT = stops([0, '#22D3EE'], [1, '#8B5CF6'])
const mix = (list, t) => {
  const k = Math.min(Math.max(t, 0), 1)
  const i = Math.max(1, list.findIndex(([at]) => at >= k))
  const [a, ca] = list[i - 1]
  const [b, cb] = list[i]
  const f = b === a ? 0 : (k - a) / (b - a)
  return rgb(...ca.map((c, j) => c + (cb[j] - c) * f))
}
// Soft colour glows behind the content, like the page's glass blobs.
const GLOWS = [
  { x: 0.34, y: 0.95, rx: 230, ry: 120, color: hex('#FFB38A'), peak: 0.16 },
  { x: 0.72, y: 0.9, rx: 270, ry: 170, color: hex('#FF7AC0'), peak: 0.13 },
  { x: 0.95, y: 0.5, rx: 210, ry: 260, color: hex('#A78BFA'), peak: 0.11 },
  { x: 0.05, y: 0.22, rx: 210, ry: 230, color: hex('#93C5FD'), peak: 0.1 },
]

const HORIZON = { '30d': 'Next 30 days', '1-3m': '1–3 months', '6-12m': '6–12 months' }
const BAND_LABEL = Object.fromEntries(SCORE_BANDS.map((b) => [b.id, b.label]))
const BAND_COLOR = { needs_work: AMBER_FG, getting_there: CYAN, ready: GREEN_FG }
const BAND_TINT = { needs_work: hex('#FEF3C7'), getting_there: hex('#E0F7FB'), ready: hex('#D1FAE5') }
const BANDS_TEXT = SCORE_BANDS.map((b, i) => {
  const next = SCORE_BANDS[i + 1]
  return i === 0 ? `Below ${next.min} = ${b.label}` : next ? `${b.min}–${next.min - 1} = ${b.label}` : `${b.min}+ = ${b.label}`
}).join(' · ')

// The name as printed: its Latin part, or "Candidate" if it has none.
export const pdfName = (name) =>
  String(name ?? '')
    .replace(/[^\p{Script=Latin}\s'.-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s'.-]+|[\s'.-]+$/g, '') || 'Candidate'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const formatDate = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}
const formatDuration = (s) => `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`

// assets: { logoPng?, logoJpeg?, fonts?: { regular, bold, italic } } (bytes).
// logoPng is logo_pdf_light.png (transparent, dark "WORKS") for the light page; logoJpeg is the old
// white-background logo, used only when no PNG is given.
// Without fonts it falls back to Helvetica (₹ → "Rs").
export async function renderReportPdf(report, { logoPng = null, logoJpeg = null, fonts = null } = {}) {
  const doc = await PDFDocument.create()
  const name = pdfName(report.firstName)
  doc.setTitle(`Sera Interview Report — ${name}`)
  doc.setAuthor('Sera · YZI Works')
  doc.setCreator('Sera (YZI Works)')
  doc.setSubject('Practice interview report')

  // ── Fonts ──
  let face
  if (fonts?.regular) {
    doc.registerFontkit(fontkit)
    // Full embedding: pdf-lib's subsetting drops glyphs from Noto fonts.
    const embed = (bytes) => doc.embedFont(bytes, { subset: false })
    const [regular, bold, italic] = await Promise.all([fonts.regular, fonts.bold ?? fonts.regular, fonts.italic ?? fonts.regular].map(embed))
    face = { regular: [regular], bold: [bold], italic: [italic] }
  } else {
    const [regular, bold, italic] = await Promise.all(
      [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique].map((f) => doc.embedFont(f)),
    )
    face = { regular: [regular], bold: [bold], italic: [italic] }
  }
  const charsets = new Map()
  const supports = (font, ch) => {
    if (!charsets.has(font)) charsets.set(font, new Set(font.getCharacterSet()))
    return charsets.get(font).has(ch.codePointAt(0))
  }
  // Text → runs [{ text, font }] (one Latin font; unsupported characters dropped).
  const runs = (str, [latin]) => {
    const text = [...String(str ?? '').replace(/₹\s?/g, supports(latin, '₹') ? '₹' : 'Rs ')].filter((ch) => supports(latin, ch)).join('')
    return text ? [{ text, font: latin }] : []
  }
  const widthOf = (str, f, size) => runs(str, f).reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0)

  const logo = logoPng ? await doc.embedPng(logoPng) : logoJpeg ? await doc.embedJpg(logoJpeg) : null
  const dateLabel = formatDate(report.interviewDate).toUpperCase()

  // ── Layout engine. `measuring` runs the same code without drawing, so a
  // block's height is known before it's placed (nothing splits awkwardly).
  const pages = []
  let page = null
  let y = 0
  let measuring = false
  const newPage = () => {
    page = doc.addPage(A4)
    pages.push(page)
    page.drawRectangle({ x: 0, y: 0, width: A4[0], height: A4[1], color: BG })
    // Each glow: stacked ellipses, faint each, so the centre builds to `peak`.
    const steps = 18
    for (const g of GLOWS) {
      const opacity = 1 - (1 - g.peak) ** (1 / steps)
      for (let k = 0; k < steps; k++) {
        const s = 1 - k / steps
        page.drawEllipse({ x: A4[0] * g.x, y: A4[1] * g.y, xScale: g.rx * s, yScale: g.ry * s, color: g.color, opacity })
      }
    }
    STRIPE.forEach((color, i) => page.drawRectangle({ x: (A4[0] * i) / STRIPE.length, y: A4[1] - 3.5, width: A4[0] / STRIPE.length + 0.3, height: 3.5, color }))
    const logoBottom = A4[1] - HEADER_TOP - LOGO_H
    if (logo && logoPng) page.drawImage(logo, { x: M, y: logoBottom, width: LOGO_W, height: LOGO_H })
    else if (logo) {
      // logo_light.jpeg is 1000×1000; the mark sits at x 196–716, y 313–667 on white.
      const s = LOGO_W / 520
      page.drawImage(logo, { x: M - 196 * s, y: logoBottom + 667 * s - 1000 * s, width: 1000 * s, height: 1000 * s })
    } else {
      page.drawText('YZI Works', { x: M, y: logoBottom + 18, size: 18, font: face.bold[0], color: INK })
    }
    const right = (str, yy, f, size, color) =>
      page.drawText(str, { x: M + W - f[0].widthOfTextAtSize(str, size), y: yy, size, font: f[0], color })
    right('SERA INTERVIEW REPORT', A4[1] - 34, face.regular, 7, MUTED)
    right(dateLabel, A4[1] - 45, face.regular, 7, MUTED)
    y = logoBottom - 2
  }
  const bottom = FOOTER_Y + 16
  const measure = (fn) => {
    const [saveY, saveMeasuring] = [y, measuring]
    measuring = true
    fn()
    const h = saveY - y
    y = saveY
    measuring = saveMeasuring
    return h
  }
  const ensure = (h) => {
    if (!measuring && y - h < bottom) newPage()
  }
  const block = (fn) => {
    ensure(measure(fn))
    fn()
  }
  const space = (h) => {
    y -= h
  }

  const draw = (str, { f = face.regular, size = 10, color = TEXT, x = M }) => {
    let cx = x
    for (const r of runs(str, f)) {
      page.drawText(r.text, { x: cx, y, size, font: r.font, color })
      cx += r.font.widthOfTextAtSize(r.text, size)
    }
  }
  const drawCenter = (str, cx, { f = face.regular, size = 10, color = TEXT }) => draw(str, { f, size, color, x: cx - widthOf(str, f, size) / 2 })
  const wrap = (str, f, size, width) => {
    const lines = []
    for (const para of String(str ?? '').split('\n')) {
      let line = ''
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word
        if (line && widthOf(next, f, size) > width) {
          lines.push(line)
          line = word
        } else line = next
      }
      if (line) lines.push(line)
    }
    return lines
  }
  // Paragraph; `lead` = line height factor.
  const text = (str, { f = face.regular, size = 10, color = TEXT, x = M, width = M + W - x, lead = 1.45 } = {}) => {
    for (const line of wrap(str, f, size, width)) {
      space(size * lead)
      if (!measuring) draw(line, { f, size, color, x })
    }
  }
  // One line of differently styled parts: [[str, font, color], …]. Wraps as
  // separate paragraphs when it doesn't fit.
  const spans = (parts, { size = 10, x = M, width = M + W - x, lead = 1.45 } = {}) => {
    const total = parts.reduce((w, [str, f]) => w + widthOf(str, f, size), 0)
    if (total > width) {
      parts.forEach(([str, f, color]) => text(str.trim(), { f, size, color, x, width, lead }))
      return
    }
    space(size * lead)
    if (measuring) return
    let cx = x
    for (const [str, f, color] of parts) {
      draw(str, { f, size, color, x: cx })
      cx += widthOf(str, f, size)
    }
  }
  const rect = (props) => !measuring && page.drawRectangle(props)
  // Rounded rectangle; (x, yb) is its bottom-left corner.
  const roundPath = (x, yb, w, h, r) => {
    const t = -(yb + h)
    const b = -yb
    // drawSvgPath flips y: draw in SVG space relative to the page origin.
    return `M ${x + r} ${t} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${t + r} V ${b - r} A ${r} ${r} 0 0 1 ${x + w - r} ${b} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${b - r} V ${t + r} A ${r} ${r} 0 0 1 ${x + r} ${t} Z`
  }
  // A card has a faint lavender shadow, like the page's shadow-[…rgba(76,29,149,0.1)].
  const roundRect = (x, yb, w, h, r, { fill = PANEL, border = EDGE, borderWidth = 0.8, opacity = 1, shadow = false } = {}) => {
    if (measuring) return
    if (shadow) page.drawSvgPath(roundPath(x, yb - 2, w, h, r), { x: 0, y: 0, color: hex('#4C1D95'), opacity: 0.045 })
    page.drawSvgPath(roundPath(x, yb, w, h, r), { x: 0, y: 0, color: fill, opacity, ...(border ? { borderColor: border, borderWidth } : {}) })
  }
  const CARD = { fill: PANEL, opacity: 0.86, shadow: true }
  // A bar filled with a gradient along its own length; round ends.
  const gradientBar = (x, yb, w, h, gradient) => {
    if (measuring || w <= 0) return
    const r = h / 2
    page.drawCircle({ x: x + r, y: yb + r, size: r, color: mix(gradient, 0) })
    page.drawCircle({ x: x + w - r, y: yb + r, size: r, color: mix(gradient, 1) })
    const inner = w - h
    const n = Math.max(1, Math.ceil(inner / 1.5))
    for (let i = 0; i < n; i++) {
      const sx = x + r + (inner * i) / n
      page.drawRectangle({ x: sx, y: yb, width: Math.min(inner / n + 0.4, x + w - r - sx), height: h, color: mix(gradient, (sx - x + inner / n / 2) / w) })
    }
  }
  // A rounded card; `fn(x, width)` draws its content.
  const card = (fn, { x = M, width = W, pad = 12, ...style } = {}) => {
    const inner = () => {
      space(pad - 5)
      fn(x + pad, width - 2 * pad)
      space(pad)
    }
    const h = measure(inner)
    roundRect(x, y - h, width, h, 10, { ...CARD, ...style })
    inner()
  }
  // Cards side by side, all as tall as the tallest.
  const columns = (list, render, { gap = 8, pad = 11 } = {}) => {
    const cw = (W - gap * (list.length - 1)) / list.length
    const body = (item, i) => () => {
      space(pad - 5)
      render(item, i, M + i * (cw + gap) + pad, cw - 2 * pad)
      space(pad)
    }
    const h = Math.max(...list.map((item, i) => measure(body(item, i))))
    const top = y
    list.forEach((item, i) => {
      roundRect(M + i * (cw + gap), top - h, cw, h, 10, CARD)
      y = top
      body(item, i)()
    })
    y = top - h
  }
  // A row of rounded tiles, like the report page's fact tiles: [[value, label, valueColor]].
  const cells = (list, { h = 40, x = M, width = W, gap = 8, style = CARD } = {}) => {
    space(h)
    if (measuring) return
    const cw = (width - gap * (list.length - 1)) / list.length
    const base = y
    list.forEach(([value, label, color = INK], i) => {
      const cx = x + i * (cw + gap)
      roundRect(cx, base, cw, h, 9, style)
      y = base + h - 17
      draw(value, { f: face.bold, size: 11, color, x: cx + 10 })
      y = base + h - 30
      draw(wrap(label, face.regular, 8, cw - 18)[0] ?? '', { size: 8, color: MUTED, x: cx + 10 })
    })
    y = base
  }
  const link = (x, yb, w, h, url) => {
    if (measuring) return
    const annot = doc.context.register(doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [x, yb, x + w, yb + h],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
    }))
    page.node.addAnnot(annot)
  }
  const label = (str, opts = {}) => text(str.toUpperCase(), { f: face.bold, size: 7.5, color: LABEL, ...opts })
  const moment = (m) => `${ROUND_LABELS[m.round]} · ${formatTimestamp(m.timestamp)}`
  const skillLabel = Object.fromEntries((report.skills ?? []).map((s) => [s.id, s.label.toLowerCase()]))

  // Section heading, kept on the same page as the section's first block.
  const section = (eyebrow, title, first) => {
    const heading = () => {
      space(14)
      label(eyebrow)
      text(title, { f: face.bold, size: 19, color: INK, lead: 1.4 })
      space(6)
    }
    ensure(measure(heading) + (first ? measure(first) : 0))
    heading()
  }
  // Section of cards, one per item, 8 pt apart.
  const items = (eyebrow, title, list, render) => {
    if (!list.length) return
    const one = (item, i) => () => (i ? space(8) : null, card((x, w) => render(item, i, x, w)))
    section(eyebrow, title, one(list[0], 0))
    list.forEach((item, i) => block(one(item, i)))
  }

  const show = reportSections(report)
  newPage()

  // ── Title ──
  label(`Sera's readiness report / ${dateLabel}`, { color: CYAN })
  text('Your interview report,', { f: face.bold, size: 24, color: INK, lead: 1.25 })
  text(`${name}.`, { f: face.bold, size: 24, color: NAME, lead: 1.25 })
  space(4)
  text(
    `3-round interview · about ${report.interviewMinutes} minutes${report.chosenOffer ? ` · ${report.chosenOffer.practice ? 'Prepare for' : 'Practice offer:'} ${report.chosenOffer.company} · ${report.chosenOffer.role}` : ''}`,
    { size: 9.5 },
  )
  if (report.level) text(`Judged at your level from your resume: ${report.level.label}`, { size: 8.5, color: MUTED })
  space(12)

  // ── Score + summary: one panel, gauge left, summary and fact tiles right ──
  const pad = 16
  const leftW = 150
  const summaryX = M + pad + leftW + 14
  const summaryW = M + W - pad - summaryX
  const summaryLines = show.summary ? wrap(report.overall.summary, face.regular, 9.5, summaryW) : []
  const tilesH = 38
  const rightH = 40 + summaryLines.length * 14.5 + 12 + tilesH + pad
  const boxH = Math.max(160, rightH)
  const boxTop = y
  roundRect(M, boxTop - boxH, W, boxH, 14, CARD)
  y = boxTop - 22
  draw('SUMMARY', { f: face.bold, size: 7.5, color: LABEL, x: M + pad })
  const gx = M + pad + leftW / 2 // gauge centre
  const R = 52
  const gy = boxTop - 40 - R
  if (show.gauge && !measuring) {
    const score = Math.min(Math.max(report.overall.score, 0), 100)
    const at = (t) => {
      const a = Math.PI * (1 - t / 100)
      return { x: gx + R * Math.cos(a), y: gy + R * Math.sin(a) }
    }
    const arc = (from, to, colorAt) => {
      for (let t = from; t < to; t += 0.5) {
        const start = at(t)
        const end = at(Math.min(t + 0.5, to))
        page.drawLine({ start, end, thickness: 9, color: colorAt(start.x), lineCap: LineCapStyle.Round })
      }
    }
    arc(0, 100, () => TRACK)
    if (score > 0) arc(0, score, (x) => mix(GAUGE_GRADIENT, (x - (gx - R)) / (2 * R)))
    for (const b of SCORE_BANDS.slice(1)) page.drawCircle({ ...at(b.min), size: 1.6, color: MARK })
    const num = String(report.overall.score)
    const numW = widthOf(num, face.bold, 30)
    const outW = widthOf('/100', face.regular, 9)
    y = gy + 1
    draw(num, { f: face.bold, size: 30, color: INK, x: gx - (numW + outW) / 2 })
    draw('/100', { size: 9, color: MUTED, x: gx - (numW + outW) / 2 + numW + 1 })
    // Band names under the gauge, the reached one darker.
    y = gy - 18
    const rowX = M + pad
    const rowW = leftW
    SCORE_BANDS.forEach((b, i) => {
      const str = b.label.toUpperCase()
      const w = widthOf(str, face.bold, 6)
      const x = i === 0 ? rowX : i === SCORE_BANDS.length - 1 ? rowX + rowW - w : rowX + rowW / 2 - w / 2
      draw(str, { f: face.bold, size: 6, color: b.id === report.overall.band ? INK : hex('#B4B4BC'), x })
    })
    // Verdict pill.
    const band = report.overall.band
    if (BAND_LABEL[band]) {
      const str = BAND_LABEL[band]
      const w = widthOf(str, face.bold, 8.5) + 20
      roundRect(gx - w / 2, gy - 48, w, 17, 8.5, { fill: BAND_TINT[band], border: BAND_COLOR[band], borderWidth: 0.6 })
      y = gy - 42.5
      drawCenter(str, gx, { f: face.bold, size: 8.5, color: BAND_COLOR[band] })
    }
  } else if (!show.gauge) {
    y = gy
    drawCenter('Not enough to score', gx, { size: 9, color: MUTED })
  }
  y = boxTop - 26
  for (const line of summaryLines) {
    y -= 14.5
    draw(line, { size: 9.5, x: summaryX })
  }
  y -= 12
  const f = report.facts
  cells(
    [
      [formatDuration(f.secondsSpoken), 'Time you spoke'],
      [String(f.questionsAnswered), 'Questions answered'],
      [`${f.roundsCompleted} of ${f.roundsTotal}`, 'Rounds completed'],
    ],
    { h: tilesH, x: summaryX, width: summaryW, gap: 7, style: { fill: TILE, border: EDGE, borderWidth: 0.6 } },
  )
  y = boxTop - boxH

  const howScored = () => {
    space(6)
    text(
      `How Sera scores: each answer is rated 1–5 per skill against a written rubric, at your experience level; the scores are then computed in code. Sera rates the evidence in your answers, not their polish. A 3 (adequate, relevant evidence for the role at your level) is 60. ${BANDS_TEXT}. A score is practice feedback, not a hiring decision.`,
      { size: 7.5, color: MUTED, lead: 1.4 },
    )
  }

  // ── Round scores ──
  if (show.rounds) {
    items('Round by round', 'How each round went', report.rounds, (r, i, x, w) => {
      const score = r.score !== null ? `${r.score}/100` : 'Not enough to score'
      spans([[r.label.toUpperCase(), face.bold, accent(i)], [`  ${score} · ${formatTimestamp(r.durationSeconds)}`, face.bold, MUTED]], { size: 10.5, x, width: w })
      if (r.score !== null) {
        space(8)
        roundRect(x, y, w, 4, 2, { fill: TRACK, border: null })
        if (r.score > 0) gradientBar(x, y, Math.max((w * r.score) / 100, 4), 4, ROUND_GRADIENT)
        space(1)
      }
      if (r.note) text(r.note, { size: 9.5, x, width: w })
    })
  }
  block(howScored)

  // ── Skills ──
  if (show.skills) {
    const skills = report.skills.filter((s) => show.skillBar(s))
    const cov = report.coverage
    const note = () =>
      text(
        `The dark mark on each bar is the expected level for this role (YZI's own target): a guide, not a pass mark.${cov ? ` ${cov.skillsAssessed} of ${cov.skillsTotal} skills assessed, from ${cov.ratedAnswers} rated answers.` : ''}`,
        { size: 8.5, color: MUTED },
      )
    const skill = (s) => {
      space(12)
      text(s.label, { f: face.bold, size: 10.5, color: INK })
      if (!measuring) {
        const right = `${s.score}/100`
        draw(right, { f: face.bold, size: 9.5, color: MUTED, x: M + W - widthOf(right, face.bold, 9.5) })
      }
      space(9)
      roundRect(M, y, W, 5, 2.5, { fill: TRACK, border: null })
      if (s.score > 0) gradientBar(M, y, Math.max((W * s.score) / 100, 5), 5, SKILL_GRADIENT)
      rect({ x: M + (W * s.expected) / 100 - 0.7, y: y - 2.5, width: 1.4, height: 10, color: MARK })
      const ev = s.evidence
        ? `${EVIDENCE_LABELS[s.evidence.level]} · ${s.evidence.answers} answer${s.evidence.answers === 1 ? '' : 's'}${s.evidence.rounds > 1 ? ` across ${s.evidence.rounds} rounds` : ''}`
        : null
      space(6)
      if (s.quote) {
        card((x, w) => {
          text(`“${s.quote.text}”`, { size: 9.5, x, width: w })
          text([moment(s.quote), ev].filter(Boolean).join(' · '), { size: 7.5, color: MUTED, x, width: w })
        }, { pad: 10 })
      } else if (ev) text(ev, { size: 7.5, color: MUTED })
    }
    section('Skills, with what you said', 'Where you stand on each skill', () => (note(), skill(skills[0])))
    note()
    skills.forEach((s) => block(() => skill(s)))
    const missing = report.skills.filter((s) => !show.skillBar(s)).map((s) => s.label)
    if (missing.length) block(() => (space(8), text(`Not enough evidence yet (unproven, not a low score): ${missing.join(', ')}.`, { size: 8.5, color: MUTED })))
  }

  // ── What worked: cards side by side ──
  if (show.strengths) {
    const row = () =>
      columns(report.strengths, (item, i, x, w) => {
        text(String(i + 1).padStart(2, '0'), { f: face.bold, size: 10.5, color: accent(i + 2), x, width: w })
        text(item.text, { size: 9, x, width: w, lead: 1.4 })
        text(moment(item.moment), { size: 7.5, color: MUTED, x, width: w })
      })
    section('What worked', 'Strengths you showed', row)
    row()
  }

  // ── What to work on ──
  if (show.growth) {
    items('What to work on', 'Where to grow next', report.growth, (item, i, x, w) => {
      spans([[`${String(i + 1).padStart(2, '0')}  `, face.bold, accent(i)], [GROWTH_KIND_LABEL[item.kind] ?? 'Next step', face.bold, INK]], { size: 10.5, x, width: w })
      text(item.text, { size: 9.5, x, width: w })
      text(moment(item.moment), { size: 7.5, color: MUTED, x, width: w })
    })
  }

  // ── One answer, improved: question, then a two-column table ──
  if (show.rewrite) {
    const rw = report.rewrite
    const pad = 12
    const cw = W / 2
    const cols = [
      ['You said', `“${rw.youSaid}”`],
      ['A stronger answer', rw.stronger],
    ]
    const colBody = (str, x) => () => (space(pad - 4), text(str, { size: 9.5, x: x + pad, width: cw - 2 * pad }), space(pad))
    const body = () => {
      text(`Sera's question · ${moment(rw)}`, { size: 9.5 })
      text(`“${rw.question}”`, { size: 10, color: INK })
      space(8)
      const headH = 26
      const bodyH = Math.max(...cols.map(([, str], i) => measure(colBody(str, M + i * cw))))
      space(headH + bodyH)
      if (!measuring) {
        const base = y
        roundRect(M, base, W, headH + bodyH, 10, CARD)
        rect({ x: M + cw, y: base, width: 0.8, height: headH + bodyH, color: EDGE })
        rect({ x: M, y: base + bodyH, width: W, height: 0.8, color: EDGE })
        cols.forEach(([head, str], i) => {
          y = base + bodyH + 10
          draw(head.toUpperCase(), { f: face.bold, size: 7.5, color: LABEL, x: M + i * cw + pad })
          y = base + bodyH
          colBody(str, M + i * cw)()
        })
        y = base
      }
      text('Not your words: an example built from what you said and your resume.', { size: 7.5, color: MUTED })
    }
    section('One answer, improved', 'Same facts, told better', body)
    body()
  }

  // ── From your resume ──
  if (show.resumeLinks) {
    items('From your resume', 'Worth bringing up next time', report.resumeLinks, (item, i, x, w) => {
      text(`“${item.fact}”`, { f: face.bold, size: 10, color: INK, x, width: w })
      text(item.tip, { size: 9.5, x, width: w })
    })
    block(() => (space(4), text('Experience your resume shows that did not come up where it would have helped. Not part of your score.', { size: 7.5, color: MUTED })))
  }

  // ── Offer fit ──
  if (show.offerFit) {
    items(report.offerFit.practice ? 'Job fit' : 'Offer fit', report.offerFit.practice ? `Fit for the ${report.offerFit.role} job at ${report.offerFit.company}` : `Fit for the ${report.offerFit.company} offer`, report.offerFit.items, (item, i, x, w) => {
      spans(
        [
          [item.requirement.toUpperCase(), face.bold, accent(i + 2)],
          [item.shown ? ' · SHOWN IN THE INTERVIEW' : ' · NOT SHOWN YET', face.bold, item.shown ? GREEN_FG : MUTED],
        ],
        { size: 10, x, width: w },
      )
      if (item.quote) {
        text(`“${item.quote.text}”`, { size: 9.5, x, width: w })
        text(moment(item.quote), { size: 7.5, color: MUTED, x, width: w })
      }
    })
  }

  // ── How you spoke ──
  if (show.speaking) {
    const sp = report.speaking
    const body = () => {
      space(4)
      cells(
        [
          [`${sp.avgAnswerSeconds} s`, 'Average answer length', ORANGE_FG],
          [`${sp.fillersPerMinute}/min`, `Filler words (${sp.fillerWords} in total)`, PINK_FG],
          [`${Math.round(sp.talkShare * 100)}%`, 'Share of the time you spoke', CYAN],
        ],
        { h: 46 },
      )
      text('For your own practice only: none of these numbers are part of your score.', { size: 7.5, color: MUTED })
    }
    section('How you spoke', 'Measured from the interview', body)
    body()
  }

  // ── Your plan ──
  if (show.plan) {
    items('Your plan', 'What to do next', report.plan, (step, i, x, w) => {
      text(HORIZON[step.horizon].toUpperCase(), { f: face.bold, size: 7.5, color: accent(i), x, width: w })
      text(step.title, { f: face.bold, size: 11, color: INK, x, width: w })
      text(step.text, { size: 9.5, x, width: w })
      text(`Skills: ${step.skills.map((s) => skillLabel[s] ?? s).join(', ')}`, { size: 7.5, color: MUTED, x, width: w })
    })
  }

  // ── Closing: community panel, channel link, the AI notice ──
  const linkText = COMMUNITY_LINK_TEXT.replace(/\s*→\s*$/, '')
  block(() => {
    space(14)
    const leftW = 140
    const pad = 14
    const rx = M + leftW + 4
    const rw = M + W - rx - pad
    const right = () => {
      space(pad - 4)
      text(`The ${COMMUNITY_NAME} connects you with real work and people who can help you build these skills.`, { size: 10, x: rx, width: rw })
      text(linkText, { size: 10, color: CYAN, x: rx, width: rw })
      space(pad - 2)
    }
    const h = measure(right)
    const top = y
    roundRect(M, top - h, W, h, 12, { ...CARD, border: CYAN, borderWidth: 1 })
    const leftLines = wrap('WANT HELP GETTING THERE?', face.bold, 7.5, leftW - pad)
    y = top - h / 2 + (leftLines.length * 10.5) / 2 - 7.5
    leftLines.forEach((line, i) => {
      if (!measuring) draw(line, { f: face.bold, size: 7.5, color: CYAN, x: M + pad })
      if (i < leftLines.length - 1) y -= 10.5
    })
    y = top
    right()
    link(rx, y + pad - 5, widthOf(linkText, face.regular, 10), 13, COMMUNITY_URL)
    y = top - h
  })
  block(() => {
    space(10)
    label('WhatsApp channel', { size: 8 })
    text(COMMUNITY_URL, { size: 8, color: CYAN })
    link(M, y - 2, widthOf(COMMUNITY_URL, face.regular, 8), 11, COMMUNITY_URL)
  })
  block(() => {
    space(6)
    label('Important note', { size: 8 })
    text(reportFinePrint(report), { size: 7.5, color: MUTED, lead: 1.4 })
  })

  // ── Footer on every page ──
  const small = face.regular[0]
  pages.forEach((p, i) => {
    p.drawRectangle({ x: M, y: FOOTER_Y, width: W, height: 0.6, color: EDGE })
    p.drawText('Prepared by Sera · YZI Works', { x: M, y: FOOTER_Y - 14, size: 7, font: small, color: MUTED })
    const pageLabel = `PAGE ${i + 1} OF ${pages.length}`
    p.drawText(pageLabel, { x: M + W - small.widthOfTextAtSize(pageLabel, 7), y: FOOTER_Y - 14, size: 7, font: small, color: MUTED })
  })

  return doc.save()
}

// "Sera-Report-Priya-2026-09-29.pdf"
export const reportFilename = (report) =>
  `Sera-Report-${pdfName(report.firstName).replace(/[^A-Za-z0-9-]+/g, '') || 'Candidate'}-${report.interviewDate}.pdf`

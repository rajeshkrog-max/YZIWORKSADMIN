// Renders the candidate PDF from the stored report JSON — same sections and
// order as the report page, never the transcript. Pure: no env, no network —
// the caller passes the logo and font bytes (loadReportPdfAssets in
// pdfAssets.node.js on the server; seraReportService in the DEV browser mock).
// Works in Node and in the browser.
//
// A4, dark page, brand colour stripe along the top, logo + "SERA INTERVIEW
// REPORT" on every page, cyan section labels, rounded cards, "Prepared by
// Sera · YZI Works" + "PAGE X OF Y" in the footer, the AI notice at the end.
// English only: Noto Sans (₹, accented Latin). Non-Latin characters are dropped;
// a name with no Latin letters shows as "Candidate".
import { PDFDocument, PDFString, StandardFonts, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { COMMUNITY_LINK_TEXT, COMMUNITY_NAME, COMMUNITY_URL } from '../../../src/config/community.js'
import { EVIDENCE_LABELS, SCORE_BANDS } from '../../../src/config/seraRubric.js'
import { GROWTH_KIND_LABELS as GROWTH_KIND_LABEL, REPORT_FINE_PRINT, ROUND_LABELS, formatTimestamp, reportSections } from '../../../src/shared/seraReportSchema.js'

const A4 = [595.28, 841.89]
const M = 48 // side margin
const W = A4[0] - 2 * M // content width
const LOGO_W = 78 // logo.png is 520×354
const LOGO_H = (LOGO_W * 354) / 520
const HEADER_TOP = 16 // logo distance from the top edge
const FOOTER_Y = 40 // footer rule

const BG = rgb(0.016, 0.02, 0.035)
const PANEL = rgb(0.063, 0.075, 0.102)
const EDGE = rgb(0.16, 0.175, 0.21)
const TRACK = rgb(0.17, 0.19, 0.23)
const WHITE = rgb(0.97, 0.98, 0.99)
const TEXT = rgb(0.84, 0.86, 0.89)
const MUTED = rgb(0.56, 0.59, 0.64)
const CYAN = rgb(0, 0.78, 0.88)
const ORANGE = rgb(1, 0.42, 0)
const PINK = rgb(1, 0.12, 0.56)
const PURPLE = rgb(0.545, 0.235, 0.965)
const BLUE = rgb(0.12, 0.48, 1)
const LIME = rgb(0.72, 0.88, 0)
const GREEN = rgb(0.17, 0.85, 0.62)
const STRIPE = [ORANGE, PINK, PURPLE, BLUE, CYAN]
const ACCENTS = [ORANGE, PINK, CYAN, PURPLE, LIME]
const accent = (i) => ACCENTS[i % ACCENTS.length]

const HORIZON = { '30d': 'Next 30 days', '1-3m': '1–3 months', '6-12m': '6–12 months' }
const BAND_LABEL = Object.fromEntries(SCORE_BANDS.map((b) => [b.id, b.label]))
const BAND_COLOR = { needs_work: ORANGE, getting_there: PINK, ready: GREEN }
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
// logoPng (transparent, white "WORKS") suits the dark page; logoJpeg is the old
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
    STRIPE.forEach((color, i) => page.drawRectangle({ x: (A4[0] * i) / STRIPE.length, y: A4[1] - 3.5, width: A4[0] / STRIPE.length + 0.3, height: 3.5, color }))
    const logoBottom = A4[1] - HEADER_TOP - LOGO_H
    if (logo && logoPng) page.drawImage(logo, { x: M, y: logoBottom, width: LOGO_W, height: LOGO_H })
    else if (logo) {
      // logo_light.jpeg is 1000×1000; the mark sits at x 196–716, y 313–667 on white.
      const s = LOGO_W / 520
      page.drawImage(logo, { x: M - 196 * s, y: logoBottom + 667 * s - 1000 * s, width: 1000 * s, height: 1000 * s })
    } else {
      page.drawText('YZI Works', { x: M, y: logoBottom + 18, size: 18, font: face.bold[0], color: WHITE })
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
  const roundRect = (x, yb, w, h, r, { fill = PANEL, border = EDGE, borderWidth = 0.8 } = {}) => {
    if (measuring) return
    const t = -(yb + h)
    const b = -yb
    // drawSvgPath flips y: draw in SVG space relative to the page origin.
    const path = `M ${x + r} ${t} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${t + r} V ${b - r} A ${r} ${r} 0 0 1 ${x + w - r} ${b} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${b - r} V ${t + r} A ${r} ${r} 0 0 1 ${x + r} ${t} Z`
    page.drawSvgPath(path, { x: 0, y: 0, color: fill, ...(border ? { borderColor: border, borderWidth } : {}) })
  }
  // A rounded card; `fn(x, width)` draws its content.
  const card = (fn, { x = M, width = W, pad = 11, ...style } = {}) => {
    const inner = () => {
      space(pad - 5)
      fn(x + pad, width - 2 * pad)
      space(pad)
    }
    const h = measure(inner)
    roundRect(x, y - h, width, h, 6, style)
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
      roundRect(M + i * (cw + gap), top - h, cw, h, 6)
      y = top
      body(item, i)()
    })
    y = top - h
  }
  // A row of square cells: [[value, label, valueColor]].
  const cells = (list, { h = 40 } = {}) => {
    space(h)
    if (measuring) return
    const cw = W / list.length
    const base = y
    rect({ x: M, y: base, width: W, height: h, color: PANEL, borderColor: EDGE, borderWidth: 0.8 })
    list.forEach(([value, label, color = TEXT], i) => {
      if (i) rect({ x: M + i * cw, y: base, width: 0.8, height: h, color: EDGE })
      const cx = M + i * cw + cw / 2
      y = base + h - 16
      drawCenter(value, cx, { size: 9.5, color })
      y = base + h - 30
      drawCenter(wrap(label, face.regular, 9, cw - 16)[0] ?? '', cx, { size: 9, color: MUTED })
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
  const label = (str, opts = {}) => text(str.toUpperCase(), { f: face.bold, size: 7.5, color: CYAN, ...opts })
  const moment = (m) => `${ROUND_LABELS[m.round]} · ${formatTimestamp(m.timestamp)}`
  const skillLabel = Object.fromEntries((report.skills ?? []).map((s) => [s.id, s.label.toLowerCase()]))

  // Section heading, kept on the same page as the section's first block.
  const section = (eyebrow, title, first) => {
    const heading = () => {
      space(14)
      label(eyebrow)
      text(title, { f: face.bold, size: 19, color: WHITE, lead: 1.4 })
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
  label(`Sera's readiness report / ${dateLabel}`)
  text('Your interview report,', { f: face.bold, size: 24, color: WHITE, lead: 1.25 })
  text(`${name}.`, { f: face.bold, size: 24, color: ORANGE, lead: 1.25 })
  space(4)
  text(
    `3-round interview · about ${report.interviewMinutes} minutes${report.chosenOffer ? ` · ${report.chosenOffer.practice ? 'Practice for' : 'Practice offer:'} ${report.chosenOffer.company} · ${report.chosenOffer.role}` : ''}`,
    { size: 9.5 },
  )
  if (report.level) text(`Judged at your level from your resume: ${report.level.label}`, { size: 8.5, color: MUTED })
  space(12)

  // ── Score + summary ──
  const leftW = 120
  const summaryX = M + leftW + 12
  const summaryW = M + W - summaryX - 12
  const summaryLines = show.summary ? wrap(report.overall.summary, face.regular, 9.5, summaryW) : []
  const boxH = Math.max(104, 36 + summaryLines.length * 14 + 14)
  const boxTop = y
  rect({ x: M, y: boxTop - boxH, width: W, height: boxH, color: PANEL, borderColor: EDGE, borderWidth: 0.8 })
  rect({ x: M + leftW, y: boxTop - boxH, width: 0.8, height: boxH, color: EDGE })
  y = boxTop - 22
  draw('OVERALL SCORE', { f: face.bold, size: 7.5, color: CYAN, x: M + 12 })
  if (show.gauge) {
    y = boxTop - 58
    draw(String(report.overall.score), { f: face.bold, size: 30, color: WHITE, x: M + 12 })
    y = boxTop - 76
    draw((BAND_LABEL[report.overall.band] ?? '').toUpperCase(), { f: face.bold, size: 10.5, color: BAND_COLOR[report.overall.band] ?? WHITE, x: M + 12 })
    y = boxTop - 91
    draw('out of 100', { size: 8, color: MUTED, x: M + 12 })
  } else {
    y = boxTop - 50
    draw('Not enough to score', { size: 9, color: MUTED, x: M + 12 })
  }
  y = boxTop - 22
  draw('SUMMARY', { f: face.bold, size: 7.5, color: CYAN, x: summaryX })
  y -= 2
  for (const line of summaryLines) {
    y -= 14
    draw(line, { size: 9.5, x: summaryX })
  }
  y = boxTop - boxH
  space(8)
  const f = report.facts
  cells([
    [formatDuration(f.secondsSpoken), 'Time you spoke'],
    [String(f.questionsAnswered), 'Questions answered'],
    [`${f.roundsCompleted} of ${f.roundsTotal}`, 'Rounds completed'],
  ])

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
        `The white mark on each bar is the expected level for this role (YZI's own target): a guide, not a pass mark.${cov ? ` ${cov.skillsAssessed} of ${cov.skillsTotal} skills assessed, from ${cov.ratedAnswers} rated answers.` : ''}`,
        { size: 8.5, color: MUTED },
      )
    const skill = (s, i) => {
      space(12)
      text(s.label, { f: face.bold, size: 10.5, color: WHITE })
      if (!measuring) {
        const right = `${s.score}/100`
        draw(right, { f: face.bold, size: 9.5, color: MUTED, x: M + W - widthOf(right, face.bold, 9.5) })
      }
      space(9)
      roundRect(M, y, W, 4.5, 2.25, { fill: TRACK, border: null })
      if (s.score > 0) roundRect(M, y, Math.max((W * s.score) / 100, 4.5), 4.5, 2.25, { fill: accent(i), border: null })
      rect({ x: M + (W * s.expected) / 100 - 0.6, y: y - 2.5, width: 1.2, height: 9.5, color: WHITE })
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
    section('Skills, with what you said', 'Where you stand on each skill', () => (note(), skill(skills[0], 0)))
    note()
    skills.forEach((s, i) => block(() => skill(s, i)))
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
      spans([[`${String(i + 1).padStart(2, '0')}  `, face.bold, accent(i)], [GROWTH_KIND_LABEL[item.kind] ?? 'Next step', face.bold, WHITE]], { size: 10.5, x, width: w })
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
      text(`“${rw.question}”`, { size: 10, color: WHITE })
      space(8)
      const headH = 26
      const bodyH = Math.max(...cols.map(([, str], i) => measure(colBody(str, M + i * cw))))
      space(headH + bodyH)
      if (!measuring) {
        const base = y
        rect({ x: M, y: base, width: W, height: headH + bodyH, color: PANEL, borderColor: EDGE, borderWidth: 0.8 })
        rect({ x: M + cw, y: base, width: 0.8, height: headH + bodyH, color: EDGE })
        rect({ x: M, y: base + bodyH, width: W, height: 0.8, color: EDGE })
        cols.forEach(([head, str], i) => {
          y = base + bodyH + 10
          draw(head.toUpperCase(), { f: face.bold, size: 7.5, color: CYAN, x: M + i * cw + pad })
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
      text(`“${item.fact}”`, { f: face.bold, size: 10, color: WHITE, x, width: w })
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
          [item.shown ? ' · SHOWN IN THE INTERVIEW' : ' · NOT SHOWN YET', face.bold, item.shown ? GREEN : MUTED],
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
          [`${sp.avgAnswerSeconds} s`, 'Average answer length', ORANGE],
          [`${sp.fillersPerMinute}/min`, `Filler words (${sp.fillerWords} in total)`, PINK],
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
      text(step.title, { f: face.bold, size: 11, color: WHITE, x, width: w })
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
    rect({ x: M, y: top - h, width: W, height: h, color: PANEL, borderColor: CYAN, borderWidth: 1 })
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
    text(REPORT_FINE_PRINT, { size: 7.5, color: MUTED, lead: 1.4 })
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

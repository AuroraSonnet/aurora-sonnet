/**
 * Server-side PDF generator for Alo Wiza DJ quotes and invoices using pdf-lib.
 * Strictly branded for Alo Wiza — zero Aurora Sonnet references.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { DJ_BRAND } from './djBrand.js'
import { formatEventLabel, roundMoney } from './djDb.js'

const PAGE_W = 612
const PAGE_H = 792
const MARGIN = 50
const CONTENT_W = PAGE_W - MARGIN * 2

const COLOR_DARK = rgb(0.09, 0.1, 0.09)
const COLOR_MUTED = rgb(0.42, 0.42, 0.42)
const COLOR_BORDER = rgb(0.86, 0.86, 0.85)
const COLOR_SOFT_BG = rgb(0.96, 0.96, 0.95)
const COLOR_ACCENT = rgb(0.16, 0.17, 0.16)

// Standard PDF WinAnsi fonts reject smart quotes / em dashes in some inputs; sanitize cleanly.
function safePdfText(value) {
  return String(value ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '')
}

function formatMoney(amount) {
  const n = roundMoney(amount)
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function wrapLines(text, font, size, maxWidth) {
  const paragraphs = safePdfText(text).split(/\r?\n/)
  const out = []
  for (const para of paragraphs) {
    if (!para.trim()) {
      out.push('')
      continue
    }
    const words = para.split(/\s+/).filter(Boolean)
    let line = ''
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w
      if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
        out.push(line)
        line = w
      } else {
        line = candidate
      }
    }
    if (line) out.push(line)
  }
  return out
}

function createWriter(pdf, regular, bold) {
  let page = pdf.addPage([PAGE_W, PAGE_H])
  let y = PAGE_H - MARGIN

  const ensureSpace = (needed) => {
    if (y - needed < MARGIN + 36) {
      drawFooter(page, regular)
      page = pdf.addPage([PAGE_W, PAGE_H])
      y = PAGE_H - MARGIN
    }
  }

  const drawText = (text, { x = MARGIN, size = 10, font = regular, color = COLOR_DARK } = {}) => {
    page.drawText(safePdfText(text), { x, y, size, font, color })
  }

  const drawRightText = (text, { rightX = PAGE_W - MARGIN, size = 10, font = regular, color = COLOR_DARK } = {}) => {
    const clean = safePdfText(text)
    const w = font.widthOfTextAtSize(clean, size)
    page.drawText(clean, { x: rightX - w, y, size, font, color })
  }

  const drawRule = (topGap = 6, bottomGap = 10) => {
    y -= topGap
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_W - MARGIN, y },
      thickness: 0.75,
      color: COLOR_BORDER,
    })
    y -= bottomGap
  }

  return {
    get page() {
      return page
    },
    get y() {
      return y
    },
    set y(val) {
      y = val
    },
    ensureSpace,
    drawText,
    drawRightText,
    drawRule,
    finish() {
      drawFooter(page, regular)
    },
  }
}

function drawFooter(page, regular) {
  const parts = [DJ_BRAND.name, DJ_BRAND.location, DJ_BRAND.email, DJ_BRAND.website]
  if (DJ_BRAND.phone) parts.push(DJ_BRAND.phone)
  const footer = safePdfText(parts.join('  ·  '))
  page.drawLine({
    start: { x: MARGIN, y: MARGIN - 6 },
    end: { x: PAGE_W - MARGIN, y: MARGIN - 6 },
    thickness: 0.5,
    color: COLOR_BORDER,
  })
  page.drawText(footer, {
    x: MARGIN,
    y: MARGIN - 20,
    size: 8.5,
    font: regular,
    color: COLOR_MUTED,
  })
}

function drawBrandHeader(writer, regular, bold, docLabel, docNumber, metaLines) {
  writer.drawText('ALO WIZA', { size: 20, font: bold, color: COLOR_ACCENT })
  writer.drawRightText(docLabel, { size: 16, font: bold, color: COLOR_DARK })
  writer.y -= 16

  const contactBits = [DJ_BRAND.location, DJ_BRAND.email, DJ_BRAND.website]
  if (DJ_BRAND.phone) contactBits.push(DJ_BRAND.phone)
  writer.drawText(contactBits.join(' · '), { size: 9, font: regular, color: COLOR_MUTED })
  writer.drawRightText(docNumber, { size: 10.5, font: bold, color: COLOR_DARK })
  writer.y -= 14

  for (const line of metaLines) {
    writer.drawRightText(line, { size: 9, font: regular, color: COLOR_MUTED })
    writer.y -= 12
  }
  writer.drawRule(6, 14)
}

function drawClientAndEventBlock(writer, regular, bold, doc) {
  writer.ensureSpace(78)
  const startY = writer.y
  const midX = MARGIN + CONTENT_W * 0.52

  writer.drawText('CLIENT', { x: MARGIN, size: 8.5, font: bold, color: COLOR_MUTED })
  writer.drawText('EVENT', { x: midX, size: 8.5, font: bold, color: COLOR_MUTED })
  writer.y -= 14

  const leftLines = [doc.clientName, doc.clientEmail, doc.clientPhone].filter(Boolean)
  const eventLabel = formatEventLabel(doc.eventType, doc.eventSubtype)
  const rightLines = [
    eventLabel,
    doc.eventDate ? `Date: ${doc.eventDate}` : 'Date: To be confirmed',
    doc.location ? `Location: ${doc.location}` : 'Location: To be confirmed',
  ]

  const rows = Math.max(leftLines.length, rightLines.length)
  for (let i = 0; i < rows; i++) {
    if (leftLines[i]) {
      writer.drawText(leftLines[i], {
        x: MARGIN,
        size: 10,
        font: i === 0 ? bold : regular,
        color: i === 0 ? COLOR_DARK : COLOR_MUTED,
      })
    }
    if (rightLines[i]) {
      writer.drawText(rightLines[i], {
        x: midX,
        size: 10,
        font: i === 0 ? bold : regular,
        color: i === 0 ? COLOR_DARK : COLOR_MUTED,
      })
    }
    writer.y -= 14
  }

  if (writer.y > startY - 56) writer.y = startY - 56
  writer.drawRule(6, 14)
}

function drawLineItemsTable(writer, regular, bold, lineItems) {
  writer.ensureSpace(50)
  const colDesc = MARGIN + 6
  const colQtyRight = MARGIN + CONTENT_W * 0.63
  const colUnitRight = MARGIN + CONTENT_W * 0.81
  const colTotalRight = PAGE_W - MARGIN - 6

  // Header band
  writer.page.drawRectangle({
    x: MARGIN,
    y: writer.y - 5,
    width: CONTENT_W,
    height: 20,
    color: COLOR_SOFT_BG,
  })
  writer.drawText('SERVICE', { x: colDesc, size: 8.5, font: bold, color: COLOR_MUTED })
  writer.drawRightText('QTY', { rightX: colQtyRight, size: 8.5, font: bold, color: COLOR_MUTED })
  writer.drawRightText('PRICE', { rightX: colUnitRight, size: 8.5, font: bold, color: COLOR_MUTED })
  writer.drawRightText('TOTAL', { rightX: colTotalRight, size: 8.5, font: bold, color: COLOR_MUTED })
  writer.y -= 22

  const descMaxW = CONTENT_W * 0.54
  for (const item of lineItems || []) {
    const wrapped = wrapLines(item.description, regular, 10, descMaxW)
    const rowH = Math.max(1, wrapped.length) * 14 + 8
    writer.ensureSpace(rowH)

    const lineTotal = roundMoney((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0))
    writer.drawText(wrapped[0] || '', { x: colDesc, size: 10, font: regular, color: COLOR_DARK })
    writer.drawRightText(String(item.quantity), { rightX: colQtyRight, size: 10, font: regular, color: COLOR_DARK })
    writer.drawRightText(formatMoney(item.unitPrice), { rightX: colUnitRight, size: 10, font: regular, color: COLOR_DARK })
    writer.drawRightText(formatMoney(lineTotal), { rightX: colTotalRight, size: 10, font: bold, color: COLOR_DARK })
    writer.y -= 14

    for (let i = 1; i < wrapped.length; i++) {
      writer.drawText(wrapped[i], { x: colDesc, size: 10, font: regular, color: COLOR_DARK })
      writer.y -= 14
    }

    writer.page.drawLine({
      start: { x: MARGIN, y: writer.y + 4 },
      end: { x: PAGE_W - MARGIN, y: writer.y + 4 },
      thickness: 0.4,
      color: COLOR_BORDER,
    })
    writer.y -= 6
  }
}

export async function renderDjQuotePdf(quote) {
  const pdf = await PDFDocument.create()
  const regular = await pdf.embedStandardFont(StandardFonts.Helvetica)
  const bold = await pdf.embedStandardFont(StandardFonts.HelveticaBold)
  const writer = createWriter(pdf, regular, bold)

  const dateLine = quote.sentAt
    ? `Sent: ${String(quote.sentAt).slice(0, 10)}`
    : `Created: ${String(quote.createdAt || new Date().toISOString()).slice(0, 10)}`

  drawBrandHeader(writer, regular, bold, 'QUOTE', quote.quoteNumber, [dateLine])
  drawClientAndEventBlock(writer, regular, bold, quote)
  drawLineItemsTable(writer, regular, bold, quote.lineItems)

  // Total row
  writer.ensureSpace(36)
  writer.y -= 6
  writer.drawRightText(`Total:  ${formatMoney(quote.totalAmount)}`, {
    rightX: PAGE_W - MARGIN - 6,
    size: 13,
    font: bold,
    color: COLOR_DARK,
  })
  writer.y -= 24

  if (quote.personalMessage && String(quote.personalMessage).trim()) {
    writer.drawRule(2, 14)
    writer.ensureSpace(40)
    writer.drawText('MESSAGE', { size: 8.5, font: bold, color: COLOR_MUTED })
    writer.y -= 15
    const lines = wrapLines(quote.personalMessage, regular, 10, CONTENT_W)
    for (const line of lines) {
      writer.ensureSpace(16)
      if (line) writer.drawText(line, { size: 10, font: regular, color: COLOR_DARK })
      writer.y -= 14
    }
  }

  writer.finish()
  return Buffer.from(await pdf.save())
}

const INVOICE_STATUS_LABELS = {
  draft: 'Draft',
  sent: 'Sent',
  partially_paid: 'Partially paid',
  paid: 'Paid',
}

export async function renderDjInvoicePdf(invoice) {
  const pdf = await PDFDocument.create()
  const regular = await pdf.embedStandardFont(StandardFonts.Helvetica)
  const bold = await pdf.embedStandardFont(StandardFonts.HelveticaBold)
  const writer = createWriter(pdf, regular, bold)

  const statusLabel = INVOICE_STATUS_LABELS[invoice.status] || invoice.status || 'Draft'
  const metaLines = [
    `Status: ${statusLabel}`,
    `Issue date: ${invoice.issueDate || '-'}`,
    `Due date: ${invoice.dueDate || '-'}`,
  ]
  if (invoice.paidAt) metaLines.push(`Paid: ${invoice.paidAt}`)

  drawBrandHeader(writer, regular, bold, 'INVOICE', invoice.invoiceNumber, metaLines)
  drawClientAndEventBlock(writer, regular, bold, invoice)
  drawLineItemsTable(writer, regular, bold, invoice.lineItems)

  // Summary block
  writer.ensureSpace(96)
  writer.y -= 6
  const summaryLabelX = MARGIN + CONTENT_W * 0.56
  const summaryRightX = PAGE_W - MARGIN - 6

  const drawSummaryRow = (label, value, { isBold = false, size = 10.5 } = {}) => {
    writer.drawText(label, { x: summaryLabelX, size, font: isBold ? bold : regular, color: COLOR_DARK })
    writer.drawRightText(value, { rightX: summaryRightX, size, font: isBold ? bold : regular, color: COLOR_DARK })
    writer.y -= 16
  }

  drawSummaryRow('Total', formatMoney(invoice.totalAmount), { isBold: true })
  if (Number(invoice.depositAmount) > 0) {
    drawSummaryRow('Deposit', formatMoney(invoice.depositAmount))
  }
  drawSummaryRow('Payments recorded', formatMoney(invoice.amountPaid))
  writer.page.drawLine({
    start: { x: summaryLabelX, y: writer.y + 8 },
    end: { x: PAGE_W - MARGIN, y: writer.y + 8 },
    thickness: 0.75,
    color: COLOR_DARK,
  })
  writer.y -= 4
  drawSummaryRow('Remaining balance', formatMoney(invoice.remainingBalance), { isBold: true, size: 12 })

  if (Array.isArray(invoice.payments) && invoice.payments.length > 0) {
    writer.drawRule(8, 14)
    writer.ensureSpace(36)
    writer.drawText('RECORDED PAYMENTS', { size: 8.5, font: bold, color: COLOR_MUTED })
    writer.y -= 15
    for (const p of invoice.payments) {
      writer.ensureSpace(16)
      const detail = [p.paymentDate, p.method, p.note].filter(Boolean).join(' · ')
      writer.drawText(detail || 'Payment', { size: 9.5, font: regular, color: COLOR_DARK })
      writer.drawRightText(formatMoney(p.amount), { rightX: summaryRightX, size: 9.5, font: bold, color: COLOR_DARK })
      writer.y -= 14
    }
  }

  if (invoice.notes && String(invoice.notes).trim()) {
    writer.drawRule(8, 14)
    writer.ensureSpace(36)
    writer.drawText('NOTES', { size: 8.5, font: bold, color: COLOR_MUTED })
    writer.y -= 15
    const lines = wrapLines(invoice.notes, regular, 10, CONTENT_W)
    for (const line of lines) {
      writer.ensureSpace(16)
      if (line) writer.drawText(line, { size: 10, font: regular, color: COLOR_DARK })
      writer.y -= 14
    }
  }

  writer.finish()
  return Buffer.from(await pdf.save())
}

/**
 * Express routes for Alo Wiza — DJ.
 * - Public endpoint: POST /api/dj/inquiry (CORS restricted to allowed website origins, rate-limited, honeypot + validation)
 * - Authenticated CRM endpoints: /api/dj/* (protected by existing requireAuth session middleware)
 */
import defaultDb from './db.js'
import {
  DJ_BRAND,
  DJ_CANONICAL_EXTRAS,
  DJ_CONFIRMATION_MESSAGE,
  DJ_INQUIRY_STATUSES,
  DJ_INVOICE_STATUSES,
  getDjAllowedOrigins,
  isDjOriginAllowed,
} from './djBrand.js'
import {
  createDjInquiry,
  getDjWorkspaceData,
  getDjEventDetail,
  updateDjEventAndClient,
  createDjQuote,
  getDjQuoteById,
  updateDjQuote,
  deleteDjQuote,
  recordDjQuoteSendResult,
  createDjInvoiceFromQuote,
  getDjInvoiceById,
  updateDjInvoice,
  deleteDjInvoice,
  addDjInvoicePayment,
  deleteDjInvoicePayment,
  recordDjInvoiceSendResult,
} from './djDb.js'
import { renderDjQuotePdf, renderDjInvoicePdf } from './djPdf.js'
import { createDjMailer } from './djMailer.js'

const DJ_INQUIRY_WINDOW_MS = 5 * 60 * 1000
const DJ_INQUIRY_MAX_PER_WINDOW = 10

function getClientIp(req) {
  return (
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    req.socket?.remoteAddress ||
    'unknown'
  )
}

export function registerDjRoutes(app, options = {}) {
  const db = options.db || defaultDb
  const mailer = options.mailer || createDjMailer()
  const rateLimitMax = options.rateLimitMax ?? DJ_INQUIRY_MAX_PER_WINDOW
  const rateLimitWindowMs = options.rateLimitWindowMs ?? DJ_INQUIRY_WINDOW_MS
  const rateMap = new Map()

  function checkDjInquiryRateLimit(req, res, next) {
    if (req.method !== 'POST') return next()
    const now = Date.now()
    for (const [k, entry] of rateMap.entries()) {
      if (now - entry.start > rateLimitWindowMs) rateMap.delete(k)
    }
    const ip = getClientIp(req)
    const entry = rateMap.get(ip) || { count: 0, start: now }
    entry.count += 1
    rateMap.set(ip, entry)
    if (entry.count > rateLimitMax) {
      return res.status(429).json({
        error: 'Too many inquiries submitted from this connection. Please wait a few minutes and try again.',
      })
    }
    next()
  }

  function applyPublicDjCors(req, res, next) {
    const origin = req.headers.origin
    if (origin) {
      if (!isDjOriginAllowed(origin)) {
        return res.status(403).json({ error: 'Origin not permitted.' })
      }
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept')
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    next()
  }

  // --- Public website inquiry endpoint ---
  app.options('/api/dj/inquiry', applyPublicDjCors)
  app.post('/api/dj/inquiry', applyPublicDjCors, checkDjInquiryRateLimit, (req, res) => {
    try {
      const result = createDjInquiry(req.body, db)
      if (!result.ok) {
        return res.status(400).json({ error: result.error })
      }
      return res.status(result.duplicate ? 200 : 201).json({
        ok: true,
        duplicate: result.duplicate,
        message: DJ_CONFIRMATION_MESSAGE,
        clientId: result.client.id,
        eventId: result.event.id,
      })
    } catch (err) {
      console.error('[DJ] Failed to save website inquiry:', err?.message || err)
      return res.status(500).json({
        error: 'Could not save your inquiry right now. Please try again.',
      })
    }
  })

  // --- Authenticated CRM endpoints ---
  app.get('/api/dj/workspace', (_req, res) => {
    try {
      const data = getDjWorkspaceData(db)
      res.json({
        brand: {
          name: DJ_BRAND.name,
          legalName: DJ_BRAND.legalName,
          email: DJ_BRAND.email,
          website: DJ_BRAND.website,
          location: DJ_BRAND.location,
          phone: DJ_BRAND.phone,
        },
        mailer: mailer.getStatus(),
        allowedOrigins: getDjAllowedOrigins(),
        inquiryStatuses: DJ_INQUIRY_STATUSES,
        invoiceStatuses: DJ_INVOICE_STATUSES,
        canonicalExtras: DJ_CANONICAL_EXTRAS,
        ...data,
      })
    } catch (err) {
      console.error('[DJ] Failed to load workspace:', err?.message || err)
      res.status(500).json({ error: 'Failed to load Alo Wiza DJ workspace.' })
    }
  })

  app.get('/api/dj/events/:id', (req, res) => {
    try {
      const detail = getDjEventDetail(req.params.id, db)
      if (!detail) return res.status(404).json({ error: 'Inquiry not found.' })
      res.json(detail)
    } catch (err) {
      console.error('[DJ] Failed to load event detail:', err?.message || err)
      res.status(500).json({ error: 'Failed to load inquiry details.' })
    }
  })

  app.patch('/api/dj/events/:id', (req, res) => {
    try {
      const result = updateDjEventAndClient(req.params.id, req.body || {}, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.json(result.detail)
    } catch (err) {
      console.error('[DJ] Failed to update event:', err?.message || err)
      res.status(500).json({ error: 'Failed to update inquiry.' })
    }
  })

  // --- Quotes ---
  app.post('/api/dj/events/:id/quotes', (req, res) => {
    try {
      const result = createDjQuote(req.params.id, req.body || {}, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.status(201).json(result.quote)
    } catch (err) {
      console.error('[DJ] Failed to create quote:', err?.message || err)
      res.status(500).json({ error: 'Failed to create quote.' })
    }
  })

  app.get('/api/dj/quotes/:id', (req, res) => {
    try {
      const quote = getDjQuoteById(req.params.id, db)
      if (!quote) return res.status(404).json({ error: 'Quote not found.' })
      res.json(quote)
    } catch (err) {
      res.status(500).json({ error: 'Failed to load quote.' })
    }
  })

  app.patch('/api/dj/quotes/:id', (req, res) => {
    try {
      const result = updateDjQuote(req.params.id, req.body || {}, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.json(result.quote)
    } catch (err) {
      console.error('[DJ] Failed to update quote:', err?.message || err)
      res.status(500).json({ error: 'Failed to update quote.' })
    }
  })

  app.delete('/api/dj/quotes/:id', (req, res) => {
    try {
      const result = deleteDjQuote(req.params.id, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.json({ ok: true })
    } catch (err) {
      res.status(500).json({ error: 'Failed to delete quote.' })
    }
  })

  app.get('/api/dj/quotes/:id/pdf', async (req, res) => {
    try {
      const quote = getDjQuoteById(req.params.id, db)
      if (!quote) return res.status(404).json({ error: 'Quote not found.' })
      const useSent = req.query.version === 'sent' && quote.sentSnapshot
      const doc = useSent ? quote.sentSnapshot : quote
      const pdfBuffer = await renderDjQuotePdf(doc)
      const safeName = `${quote.quoteNumber}${useSent ? '-sent' : ''}.pdf`.replace(/[^A-Za-z0-9._-]/g, '-')
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`)
      res.send(pdfBuffer)
    } catch (err) {
      console.error('[DJ] Failed to generate quote PDF:', err?.message || err)
      res.status(500).json({ error: 'Failed to generate quote PDF.' })
    }
  })

  app.post('/api/dj/quotes/:id/send', async (req, res) => {
    try {
      const quote = getDjQuoteById(req.params.id, db)
      if (!quote) return res.status(404).json({ error: 'Quote not found.' })
      const { to, subject, message } = req.body || {}
      const sendResult = await mailer.sendQuoteEmail(quote, { to, subject, message })
      const updated = recordDjQuoteSendResult(quote.id, sendResult, db)
      if (!sendResult.ok) {
        return res.status(503).json({
          ok: false,
          error: sendResult.error,
          quote: updated,
        })
      }
      return res.json({ ok: true, quote: updated })
    } catch (err) {
      console.error('[DJ] Unexpected error sending quote:', err?.message || err)
      return res.status(500).json({ error: 'Failed to send quote email.' })
    }
  })

  // --- Invoices ---
  app.post('/api/dj/quotes/:id/invoices', (req, res) => {
    try {
      const result = createDjInvoiceFromQuote(req.params.id, req.body || {}, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.status(201).json(result.invoice)
    } catch (err) {
      console.error('[DJ] Failed to create invoice:', err?.message || err)
      res.status(500).json({ error: 'Failed to create invoice.' })
    }
  })

  app.get('/api/dj/invoices/:id', (req, res) => {
    try {
      const invoice = getDjInvoiceById(req.params.id, db)
      if (!invoice) return res.status(404).json({ error: 'Invoice not found.' })
      res.json(invoice)
    } catch (err) {
      res.status(500).json({ error: 'Failed to load invoice.' })
    }
  })

  app.patch('/api/dj/invoices/:id', (req, res) => {
    try {
      const result = updateDjInvoice(req.params.id, req.body || {}, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.json(result.invoice)
    } catch (err) {
      console.error('[DJ] Failed to update invoice:', err?.message || err)
      res.status(500).json({ error: 'Failed to update invoice.' })
    }
  })

  app.delete('/api/dj/invoices/:id', (req, res) => {
    try {
      const result = deleteDjInvoice(req.params.id, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.json({ ok: true })
    } catch (err) {
      res.status(500).json({ error: 'Failed to delete invoice.' })
    }
  })

  app.post('/api/dj/invoices/:id/payments', (req, res) => {
    try {
      const result = addDjInvoicePayment(req.params.id, req.body || {}, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.status(201).json(result.invoice)
    } catch (err) {
      console.error('[DJ] Failed to record payment:', err?.message || err)
      res.status(500).json({ error: 'Failed to record payment.' })
    }
  })

  app.delete('/api/dj/invoices/:id/payments/:paymentId', (req, res) => {
    try {
      const result = deleteDjInvoicePayment(req.params.id, req.params.paymentId, db)
      if (!result.ok) return res.status(result.status || 400).json({ error: result.error })
      res.json(result.invoice)
    } catch (err) {
      console.error('[DJ] Failed to delete payment:', err?.message || err)
      res.status(500).json({ error: 'Failed to delete payment.' })
    }
  })

  app.get('/api/dj/invoices/:id/pdf', async (req, res) => {
    try {
      const invoice = getDjInvoiceById(req.params.id, db)
      if (!invoice) return res.status(404).json({ error: 'Invoice not found.' })
      const useSent = req.query.version === 'sent' && invoice.sentSnapshot
      const doc = useSent ? invoice.sentSnapshot : invoice
      const pdfBuffer = await renderDjInvoicePdf(doc)
      const safeName = `${invoice.invoiceNumber}${useSent ? '-sent' : ''}.pdf`.replace(/[^A-Za-z0-9._-]/g, '-')
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`)
      res.send(pdfBuffer)
    } catch (err) {
      console.error('[DJ] Failed to generate invoice PDF:', err?.message || err)
      res.status(500).json({ error: 'Failed to generate invoice PDF.' })
    }
  })

  app.post('/api/dj/invoices/:id/send', async (req, res) => {
    try {
      const invoice = getDjInvoiceById(req.params.id, db)
      if (!invoice) return res.status(404).json({ error: 'Invoice not found.' })
      const { to, subject, message } = req.body || {}
      const sendResult = await mailer.sendInvoiceEmail(invoice, { to, subject, message })
      const updated = recordDjInvoiceSendResult(invoice.id, sendResult, db)
      if (!sendResult.ok) {
        return res.status(503).json({
          ok: false,
          error: sendResult.error,
          invoice: updated,
        })
      }
      return res.json({ ok: true, invoice: updated })
    } catch (err) {
      console.error('[DJ] Unexpected error sending invoice:', err?.message || err)
      return res.status(500).json({ error: 'Failed to send invoice email.' })
    }
  })
}

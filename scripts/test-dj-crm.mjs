/**
 * End-to-end tests for Alo Wiza — DJ CRM workflow.
 * Runs against an isolated in-memory SQLite DB with zero real emails sent.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import express from 'express'
import { initDjSchema } from '../server/djDb.js'
import { registerDjRoutes } from '../server/djRoutes.js'
import { createDjMailer, getDjMailerStatus } from '../server/djMailer.js'
import { DJ_CONFIRMATION_MESSAGE } from '../server/djBrand.js'
import { isPublicApiRoute } from '../server/auth.js'

function createTestServer({ mailer, rateLimitMax = 20 } = {}) {
  const db = new Database(':memory:')
  initDjSchema(db)
  // Minimal Aurora Sonnet tables in the same DB to verify zero cross-brand leakage
  db.exec(`
    CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL);
    CREATE TABLE projects (id TEXT PRIMARY KEY, clientId TEXT NOT NULL, title TEXT NOT NULL);
    CREATE TABLE proposals (id TEXT PRIMARY KEY, projectId TEXT NOT NULL, title TEXT NOT NULL);
    CREATE TABLE invoices (id TEXT PRIMARY KEY, projectId TEXT, projectTitle TEXT NOT NULL);
  `)

  const app = express()
  app.use(express.json())
  registerDjRoutes(app, { db, mailer, rateLimitMax })

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      const baseUrl = `http://127.0.0.1:${port}`
      resolve({
        db,
        baseUrl,
        close: () => new Promise((done) => server.close(done)),
      })
    })
  })
}

test('auth rules: only POST /api/dj/inquiry is public; CRM routes require auth', () => {
  assert.equal(isPublicApiRoute('POST', '/api/dj/inquiry'), true)
  assert.equal(isPublicApiRoute('GET', '/api/dj/workspace'), false)
  assert.equal(isPublicApiRoute('PATCH', '/api/dj/events/dje_1'), false)
  assert.equal(isPublicApiRoute('POST', '/api/dj/quotes/djq_1/send'), false)
  assert.equal(isPublicApiRoute('POST', '/api/dj/invoices/dji_1/send'), false)
})

test('mailer isolation: ignores Aurora Sonnet SMTP_* and reports missing DJ_SMTP_*', () => {
  const fakeEnv = {
    SMTP_HOST: 'smtp.aurorasonnet.example',
    SMTP_PORT: '465',
    SMTP_USER: 'hello@aurorasonnet.com',
    SMTP_PASS: 'aurora-secret',
    SMTP_FROM: 'hello@aurorasonnet.com',
  }
  const status = getDjMailerStatus(fakeEnv)
  assert.equal(status.configured, false)
  assert.deepEqual(status.missingVars, [
    'DJ_SMTP_HOST',
    'DJ_SMTP_PORT',
    'DJ_SMTP_USER',
    'DJ_SMTP_PASS',
    'DJ_SMTP_FROM',
  ])
})

test('full DJ workflow: inquiry → dedupe → returning client → quote → invoice → payments → snapshots → PDF', async () => {
  // First server uses unconfigured mailer (with Aurora Sonnet SMTP vars present to prove no fallback)
  const unconfiguredMailer = createDjMailer({
    env: {
      SMTP_HOST: 'smtp.aurora.test',
      SMTP_PORT: '465',
      SMTP_USER: 'info@aurorasonnet.com',
      SMTP_PASS: 'secret',
      SMTP_FROM: 'info@aurorasonnet.com',
    },
  })

  const sentMails = []
  const mockMailer = createDjMailer({
    transport: {
      async sendMail(mail) {
        sentMails.push(mail)
        return { messageId: 'mock-id' }
      },
    },
  })

  // --- Phase A: Unconfigured mailer + inquiry/dedupe/validation/CORS/spam ---
  const srvA = await createTestServer({ mailer: unconfiguredMailer, rateLimitMax: 25 })
  try {
    // 1. CORS rejection for unpermitted origin
    const badOriginRes = await fetch(`${srvA.baseUrl}/api/dj/inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ name: 'Test', email: 'test@example.com', event: 'Wedding' }),
    })
    assert.equal(badOriginRes.status, 403)

    // 2. Honeypot spam rejection
    const spamRes = await fetch(`${srvA.baseUrl}/api/dj/inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://alowiza.com' },
      body: JSON.stringify({
        name: 'Bot User',
        email: 'bot@example.com',
        event: 'Wedding',
        website: 'http://spam.example',
      }),
    })
    assert.equal(spamRes.status, 400)

    // 3. Validation: Phone call requires phone, Private event requires subtype
    const missingPhone = await fetch(`${srvA.baseUrl}/api/dj/inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://alowiza.com' },
      body: JSON.stringify({
        name: 'Maya Lin',
        email: 'maya@example.com',
        event: 'Wedding',
        call: 'Phone call',
      }),
    })
    assert.equal(missingPhone.status, 400)

    const missingSubtype = await fetch(`${srvA.baseUrl}/api/dj/inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://alowiza.com' },
      body: JSON.stringify({
        name: 'Maya Lin',
        email: 'maya@example.com',
        event: 'Private event',
      }),
    })
    assert.equal(missingSubtype.status, 400)

    // 4. Valid website submission from https://alowiza.com
    const payload1 = {
      submissionKey: 'sub-key-001',
      name: 'Maya Lin',
      email: 'maya@example.com',
      phone: '212-555-0199',
      event: 'Private event',
      privateEventType: 'Birthday',
      date: '2027-06-19',
      location: 'Williamsburg Rooftop, Brooklyn',
      call: 'Phone call',
      extras: ['Sound system', 'Dance floor lighting', 'Live saxophone'],
      message: 'Disco house and 90s R&B, 8pm–midnight.',
    }
    const sub1 = await fetch(`${srvA.baseUrl}/api/dj/inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://alowiza.com' },
      body: JSON.stringify(payload1),
    })
    assert.equal(sub1.status, 201)
    assert.equal(sub1.headers.get('access-control-allow-origin'), 'https://alowiza.com')
    const sub1Body = await sub1.json()
    assert.equal(sub1Body.ok, true)
    assert.equal(sub1Body.duplicate, false)
    assert.equal(sub1Body.message, DJ_CONFIRMATION_MESSAGE)

    // 5. Retry with same submissionKey does not duplicate
    const retry1 = await fetch(`${srvA.baseUrl}/api/dj/inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://alowiza.com' },
      body: JSON.stringify(payload1),
    })
    assert.equal(retry1.status, 200)
    const retry1Body = await retry1.json()
    assert.equal(retry1Body.duplicate, true)
    assert.equal(retry1Body.eventId, sub1Body.eventId)
    assert.equal(retry1Body.clientId, sub1Body.clientId)

    // 6. Returning client submits a brand-new DJ-only event
    const sub2 = await fetch(`${srvA.baseUrl}/api/dj/inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://www.alowiza.com' },
      body: JSON.stringify({
        submissionKey: 'sub-key-002',
        name: 'Maya Lin',
        email: 'MAYA@example.com',
        event: 'Wedding',
        date: '2027-10-10',
        location: 'Hudson Valley',
        call: 'Google Meet',
        djOnly: true,
        extras: [],
        message: 'Ceremony + reception.',
      }),
    })
    assert.equal(sub2.status, 201)
    const sub2Body = await sub2.json()
    assert.equal(sub2Body.clientId, sub1Body.clientId, 'returning client linked to same client record')
    assert.notEqual(sub2Body.eventId, sub1Body.eventId, 'returning client gets a new event record')

    // 7. Workspace lists both events, normalized extras, and Aurora Sonnet tables remain empty
    const ws = await (await fetch(`${srvA.baseUrl}/api/dj/workspace`)).json()
    assert.equal(ws.clients.length, 1)
    assert.equal(ws.events.length, 2)
    assert.equal(ws.mailer.configured, false)
    const firstEv = ws.events.find((e) => e.id === sub1Body.eventId)
    assert.deepEqual(firstEv.extras, ['Sound system', 'DJ lighting', 'Live saxophone'])
    assert.equal(firstEv.djOnly, false)
    const secondEv = ws.events.find((e) => e.id === sub2Body.eventId)
    assert.deepEqual(secondEv.extras, [])
    assert.equal(secondEv.djOnly, true)

    assert.equal(srvA.db.prepare('SELECT COUNT(*) AS c FROM clients').get().c, 0)
    assert.equal(srvA.db.prepare('SELECT COUNT(*) AS c FROM projects').get().c, 0)

    // 8. Create prefilled quote from first inquiry (prices default to $0 — never invented)
    const qRes = await fetch(`${srvA.baseUrl}/api/dj/events/${sub1Body.eventId}/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal(qRes.status, 201)
    const quote = await qRes.json()
    assert.equal(quote.quoteNumber, 'AW-Q-001')
    assert.equal(quote.totalAmount, 0)
    assert.deepEqual(
      quote.lineItems.map((i) => i.description),
      ['DJ performance fee', 'Sound system', 'DJ lighting', 'Live saxophone']
    )

    // 9. Sending quote fails cleanly when DJ_SMTP_* is missing and records failure
    const failSend = await fetch(`${srvA.baseUrl}/api/dj/quotes/${quote.id}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: quote.clientEmail }),
    })
    assert.equal(failSend.status, 503)
    const failBody = await failSend.json()
    assert.equal(failBody.ok, false)
    assert.match(failBody.error, /DJ_SMTP_HOST/)
    assert.equal(failBody.quote.status, 'draft')
    assert.equal(failBody.quote.lastSendStatus, 'failed')
  } finally {
    await srvA.close()
  }

  // --- Phase B: Full quote -> send -> invoice -> payments -> snapshot preservation ---
  const srvB = await createTestServer({ mailer: mockMailer, rateLimitMax: 25 })
  try {
    const sub = await (
      await fetch(`${srvB.baseUrl}/api/dj/inquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://alowiza.com' },
        body: JSON.stringify({
          submissionKey: 'sub-b-1',
          name: 'Alex Rivera',
          email: 'alex@example.com',
          phone: '917-555-0101',
          event: 'Wedding',
          date: '2027-08-21',
          location: 'Brooklyn Winery',
          call: 'Google Meet',
          extras: ['Sound system', 'Photo booth'],
          message: 'Afro house and classics.',
        }),
      })
    ).json()

    // Edit internal notes & status -> Contacted
    const detail = await (
      await fetch(`${srvB.baseUrl}/api/dj/events/${sub.eventId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'contacted', internalNotes: 'Great call on Tuesday.' }),
      })
    ).json()
    assert.equal(detail.event.status, 'contacted')
    assert.equal(detail.event.internalNotes, 'Great call on Tuesday.')

    // Create & edit quote
    const createdQuote = await (
      await fetch(`${srvB.baseUrl}/api/dj/events/${sub.eventId}/quotes`, { method: 'POST' })
    ).json()
    const editedQuote = await (
      await fetch(`${srvB.baseUrl}/api/dj/quotes/${createdQuote.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lineItems: [
            { description: 'DJ performance fee', quantity: 1, unitPrice: 2200 },
            { description: 'Sound system', quantity: 1, unitPrice: 500 },
            { description: 'Photo booth', quantity: 1, unitPrice: 650 },
          ],
        }),
      })
    ).json()
    assert.equal(editedQuote.totalAmount, 3350)

    // Download Quote PDF
    const qPdfRes = await fetch(`${srvB.baseUrl}/api/dj/quotes/${editedQuote.id}/pdf`)
    assert.equal(qPdfRes.status, 200)
    assert.equal(qPdfRes.headers.get('content-type'), 'application/pdf')
    const qPdfBuf = Buffer.from(await qPdfRes.arrayBuffer())
    assert.equal(qPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-')

    // Explicit Send Quote (mocked Alo Wiza transport)
    const sentQuoteRes = await (
      await fetch(`${srvB.baseUrl}/api/dj/quotes/${editedQuote.id}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: 'alex@example.com' }),
      })
    ).json()
    assert.equal(sentQuoteRes.ok, true)
    assert.equal(sentQuoteRes.quote.status, 'sent')
    assert.equal(sentQuoteRes.quote.sentSnapshot.totalAmount, 3350)
    assert.equal(sentMails.length, 1)
    assert.equal(sentMails[0].from, '"Alo Wiza" <info@alowiza.com>')
    assert.equal(sentMails[0].attachments[0].filename, 'AW-Q-001.pdf')
    assert.doesNotMatch(sentMails[0].text, /Aurora Sonnet/i)

    // Inquiry status moved to quote_sent — NEVER booked!
    const afterQuoteDetail = await (await fetch(`${srvB.baseUrl}/api/dj/events/${sub.eventId}`)).json()
    assert.equal(afterQuoteDetail.event.status, 'quote_sent')

    // Create Invoice directly from Quote without retyping
    const inv = await (
      await fetch(`${srvB.baseUrl}/api/dj/quotes/${editedQuote.id}/invoices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issueDate: '2027-01-15', dueDate: '2027-08-01', depositAmount: 1000 }),
      })
    ).json()
    assert.equal(inv.invoiceNumber, 'AW-INV-001')
    assert.equal(inv.status, 'draft')
    assert.equal(inv.totalAmount, 3350)
    assert.equal(inv.depositAmount, 1000)
    assert.equal(inv.amountPaid, 0)
    assert.equal(inv.remainingBalance, 3350)
    assert.equal(inv.lineItems.length, 3)

    // Reject marking invoice paid without a recorded payment
    const illegalPaid = await fetch(`${srvB.baseUrl}/api/dj/invoices/${inv.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'paid' }),
    })
    assert.equal(illegalPaid.status, 400)

    // Send invoice -> status Sent
    const sendInv = await (
      await fetch(`${srvB.baseUrl}/api/dj/invoices/${inv.id}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: 'alex@example.com' }),
      })
    ).json()
    assert.equal(sendInv.ok, true)
    assert.equal(sendInv.invoice.status, 'sent')
    assert.equal(sentMails.length, 2)
    assert.equal(sentMails[1].from, '"Alo Wiza" <info@alowiza.com>')
    assert.doesNotMatch(sentMails[1].text, /Aurora Sonnet/i)

    // Record partial payment (deposit) -> Partially paid, remaining balance 2350
    const partial = await (
      await fetch(`${srvB.baseUrl}/api/dj/invoices/${inv.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: 1000, paymentDate: '2027-01-20', method: 'Zelle', note: 'Deposit' }),
      })
    ).json()
    assert.equal(partial.status, 'partially_paid')
    assert.equal(partial.amountPaid, 1000)
    assert.equal(partial.remainingBalance, 2350)

    // Record final payment -> Paid, remaining balance 0
    const paid = await (
      await fetch(`${srvB.baseUrl}/api/dj/invoices/${inv.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: 2350, paymentDate: '2027-07-25', method: 'Bank transfer', note: 'Balance' }),
      })
    ).json()
    assert.equal(paid.status, 'paid')
    assert.equal(paid.amountPaid, 3350)
    assert.equal(paid.remainingBalance, 0)
    assert.equal(paid.paidAt, '2027-07-25')

    // Invoice PDF (current + sent snapshot)
    const iPdfRes = await fetch(`${srvB.baseUrl}/api/dj/invoices/${inv.id}/pdf`)
    assert.equal(iPdfRes.status, 200)
    const iSentPdfRes = await fetch(`${srvB.baseUrl}/api/dj/invoices/${inv.id}/pdf?version=sent`)
    assert.equal(iSentPdfRes.status, 200)

    // Update client & event details AFTER sending -> preserves sent quote & invoice!
    await fetch(`${srvB.baseUrl}/api/dj/events/${sub.eventId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientName: 'Alex & Jordan Rivera', location: 'The Foundry, LIC' }),
    })

    const preservedQuote = await (await fetch(`${srvB.baseUrl}/api/dj/quotes/${editedQuote.id}`)).json()
    const preservedInv = await (await fetch(`${srvB.baseUrl}/api/dj/invoices/${inv.id}`)).json()
    assert.equal(preservedQuote.clientName, 'Alex Rivera')
    assert.equal(preservedQuote.location, 'Brooklyn Winery')
    assert.equal(preservedInv.clientName, 'Alex Rivera')
    assert.equal(preservedInv.location, 'Brooklyn Winery')

    // New quote prefills with the updated client & event details
    const newQuote = await (
      await fetch(`${srvB.baseUrl}/api/dj/events/${sub.eventId}/quotes`, { method: 'POST' })
    ).json()
    assert.equal(newQuote.quoteNumber, 'AW-Q-002')
    assert.equal(newQuote.clientName, 'Alex & Jordan Rivera')
    assert.equal(newQuote.location, 'The Foundry, LIC')
  } finally {
    await srvB.close()
  }
})

test('rate limiting protects POST /api/dj/inquiry from spam bursts', async () => {
  const srv = await createTestServer({ rateLimitMax: 2 })
  try {
    for (let i = 1; i <= 2; i++) {
      const r = await fetch(`${srv.baseUrl}/api/dj/inquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://alowiza.com' },
        body: JSON.stringify({
          submissionKey: `rl-${i}`,
          name: `Client ${i}`,
          email: `c${i}@example.com`,
          event: 'Wedding',
        }),
      })
      assert.equal(r.status, 201)
    }
    const blocked = await fetch(`${srv.baseUrl}/api/dj/inquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://alowiza.com' },
      body: JSON.stringify({
        submissionKey: 'rl-3',
        name: 'Client 3',
        email: 'c3@example.com',
        event: 'Wedding',
      }),
    })
    assert.equal(blocked.status, 429)
  } finally {
    await srv.close()
  }
})

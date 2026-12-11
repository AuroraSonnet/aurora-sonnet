/**
 * Dedicated SQLite data layer for Alo Wiza — DJ inside aurora.db.
 * Uses separate dj_* tables so Aurora Sonnet records, automations, and metrics
 * remain completely isolated and untouched.
 */
import { randomUUID } from 'node:crypto'
import defaultDb from './db.js'
import {
  DJ_INQUIRY_STATUS_IDS,
  normalizeDjExtrasList,
} from './djBrand.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DEDUPE_WINDOW_MS = 10 * 60 * 1000

export function roundMoney(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function computeLineItemsTotal(lineItems) {
  if (!Array.isArray(lineItems)) return 0
  let sum = 0
  for (const li of lineItems) {
    const qty = Number(li.quantity) || 0
    const price = Number(li.unitPrice) || 0
    sum += qty * price
  }
  return roundMoney(sum)
}

export function validateLineItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, error: 'At least one line item is required.' }
  }
  const normalized = []
  for (let i = 0; i < rawItems.length; i++) {
    const li = rawItems[i]
    const description = String(li?.description ?? '').trim()
    if (!description) {
      return { ok: false, error: `Line item ${i + 1}: description is required.` }
    }
    if (description.length > 300) {
      return { ok: false, error: `Line item ${i + 1}: description is too long.` }
    }
    const quantity = Number(li?.quantity)
    const unitPrice = Number(li?.unitPrice)
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000) {
      return { ok: false, error: `Line item ${i + 1}: quantity must be greater than 0.` }
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1000000) {
      return { ok: false, error: `Line item ${i + 1}: unit price must be 0 or greater.` }
    }
    normalized.push({
      description,
      quantity: roundMoney(quantity),
      unitPrice: roundMoney(unitPrice),
    })
  }
  return { ok: true, lineItems: normalized, totalAmount: computeLineItemsTotal(normalized) }
}

export function formatEventLabel(eventType, eventSubtype) {
  const t = String(eventType || '').trim()
  const sub = String(eventSubtype || '').trim()
  if (t && sub) return `${t} — ${sub}`
  return t || sub || 'DJ Event'
}

export function initDjSchema(db = defaultDb) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dj_clients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      emailNormalized TEXT NOT NULL UNIQUE,
      phone TEXT,
      preferredContact TEXT,
      notes TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dj_events (
      id TEXT PRIMARY KEY,
      clientId TEXT NOT NULL,
      submissionKey TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'new',
      eventType TEXT NOT NULL,
      eventSubtype TEXT,
      eventDate TEXT,
      location TEXT,
      preferredContact TEXT,
      djOnly INTEGER NOT NULL DEFAULT 0,
      extrasJson TEXT NOT NULL DEFAULT '[]',
      details TEXT,
      internalNotes TEXT,
      source TEXT NOT NULL DEFAULT 'website',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (clientId) REFERENCES dj_clients(id)
    );
    CREATE INDEX IF NOT EXISTS idx_dj_events_clientId ON dj_events(clientId);
    CREATE INDEX IF NOT EXISTS idx_dj_events_createdAt ON dj_events(createdAt);

    CREATE TABLE IF NOT EXISTS dj_quotes (
      id TEXT PRIMARY KEY,
      quoteNumber TEXT NOT NULL UNIQUE,
      clientId TEXT NOT NULL,
      eventId TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      clientName TEXT NOT NULL,
      clientEmail TEXT NOT NULL,
      clientPhone TEXT,
      eventType TEXT NOT NULL,
      eventSubtype TEXT,
      eventDate TEXT,
      location TEXT,
      personalMessage TEXT,
      lineItemsJson TEXT NOT NULL DEFAULT '[]',
      totalAmount REAL NOT NULL DEFAULT 0,
      sentAt TEXT,
      sentTo TEXT,
      sentSnapshotJson TEXT,
      lastSendStatus TEXT,
      lastSendError TEXT,
      lastSendAttemptAt TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (clientId) REFERENCES dj_clients(id),
      FOREIGN KEY (eventId) REFERENCES dj_events(id)
    );
    CREATE INDEX IF NOT EXISTS idx_dj_quotes_eventId ON dj_quotes(eventId);
    CREATE INDEX IF NOT EXISTS idx_dj_quotes_clientId ON dj_quotes(clientId);

    CREATE TABLE IF NOT EXISTS dj_invoices (
      id TEXT PRIMARY KEY,
      invoiceNumber TEXT NOT NULL UNIQUE,
      clientId TEXT NOT NULL,
      eventId TEXT NOT NULL,
      quoteId TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      clientName TEXT NOT NULL,
      clientEmail TEXT NOT NULL,
      clientPhone TEXT,
      eventType TEXT NOT NULL,
      eventSubtype TEXT,
      eventDate TEXT,
      location TEXT,
      issueDate TEXT NOT NULL,
      dueDate TEXT NOT NULL,
      lineItemsJson TEXT NOT NULL DEFAULT '[]',
      totalAmount REAL NOT NULL DEFAULT 0,
      depositAmount REAL NOT NULL DEFAULT 0,
      notes TEXT,
      sentAt TEXT,
      sentTo TEXT,
      sentSnapshotJson TEXT,
      lastSendStatus TEXT,
      lastSendError TEXT,
      lastSendAttemptAt TEXT,
      paidAt TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY (clientId) REFERENCES dj_clients(id),
      FOREIGN KEY (eventId) REFERENCES dj_events(id),
      FOREIGN KEY (quoteId) REFERENCES dj_quotes(id)
    );
    CREATE INDEX IF NOT EXISTS idx_dj_invoices_eventId ON dj_invoices(eventId);
    CREATE INDEX IF NOT EXISTS idx_dj_invoices_clientId ON dj_invoices(clientId);
    CREATE INDEX IF NOT EXISTS idx_dj_invoices_quoteId ON dj_invoices(quoteId);

    CREATE TABLE IF NOT EXISTS dj_invoice_payments (
      id TEXT PRIMARY KEY,
      invoiceId TEXT NOT NULL,
      amount REAL NOT NULL,
      paymentDate TEXT NOT NULL,
      method TEXT,
      note TEXT,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (invoiceId) REFERENCES dj_invoices(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_dj_invoice_payments_invoiceId ON dj_invoice_payments(invoiceId);
  `)
}

// Initialize on module load against default aurora.db
initDjSchema(defaultDb)

function safeParseJson(str, fallback) {
  if (!str) return fallback
  try {
    return JSON.parse(str)
  } catch {
    return fallback
  }
}

function hydrateClient(row) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    preferredContact: row.preferredContact || '',
    notes: row.notes || '',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function hydrateEvent(row) {
  if (!row) return null
  const extras = safeParseJson(row.extrasJson, [])
  return {
    id: row.id,
    clientId: row.clientId,
    submissionKey: row.submissionKey || null,
    status: row.status,
    eventType: row.eventType,
    eventSubtype: row.eventSubtype || '',
    eventDate: row.eventDate || '',
    location: row.location || '',
    preferredContact: row.preferredContact || '',
    djOnly: Boolean(row.djOnly) || extras.length === 0,
    extras,
    details: row.details || '',
    internalNotes: row.internalNotes || '',
    source: row.source || 'website',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function hydrateQuote(row) {
  if (!row) return null
  const lineItems = safeParseJson(row.lineItemsJson, [])
  const sentSnapshot = safeParseJson(row.sentSnapshotJson, null)
  return {
    id: row.id,
    quoteNumber: row.quoteNumber,
    clientId: row.clientId,
    eventId: row.eventId,
    status: row.status,
    clientName: row.clientName,
    clientEmail: row.clientEmail,
    clientPhone: row.clientPhone || '',
    eventType: row.eventType,
    eventSubtype: row.eventSubtype || '',
    eventDate: row.eventDate || '',
    location: row.location || '',
    personalMessage: row.personalMessage || '',
    lineItems,
    totalAmount: roundMoney(row.totalAmount),
    sentAt: row.sentAt || null,
    sentTo: row.sentTo || null,
    sentSnapshot,
    lastSendStatus: row.lastSendStatus || null,
    lastSendError: row.lastSendError || null,
    lastSendAttemptAt: row.lastSendAttemptAt || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function hydratePayment(row) {
  return {
    id: row.id,
    invoiceId: row.invoiceId,
    amount: roundMoney(row.amount),
    paymentDate: row.paymentDate,
    method: row.method || '',
    note: row.note || '',
    createdAt: row.createdAt,
  }
}

function hydrateInvoice(row, payments = []) {
  if (!row) return null
  const lineItems = safeParseJson(row.lineItemsJson, [])
  const sentSnapshot = safeParseJson(row.sentSnapshotJson, null)
  const totalAmount = roundMoney(row.totalAmount)
  const depositAmount = roundMoney(row.depositAmount)
  const amountPaid = roundMoney(payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0))
  const remainingBalance = Math.max(0, roundMoney(totalAmount - amountPaid))
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    clientId: row.clientId,
    eventId: row.eventId,
    quoteId: row.quoteId || null,
    status: row.status,
    clientName: row.clientName,
    clientEmail: row.clientEmail,
    clientPhone: row.clientPhone || '',
    eventType: row.eventType,
    eventSubtype: row.eventSubtype || '',
    eventDate: row.eventDate || '',
    location: row.location || '',
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    lineItems,
    totalAmount,
    depositAmount,
    amountPaid,
    remainingBalance,
    payments,
    notes: row.notes || '',
    sentAt: row.sentAt || null,
    sentTo: row.sentTo || null,
    sentSnapshot,
    lastSendStatus: row.lastSendStatus || null,
    lastSendError: row.lastSendError || null,
    lastSendAttemptAt: row.lastSendAttemptAt || null,
    paidAt: row.paidAt || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function nextSequenceNumber(db, table, column, prefix) {
  const rows = db
    .prepare(`SELECT ${column} AS num FROM ${table} WHERE ${column} GLOB ?`)
    .all(`${prefix}[0-9]*`)
  let max = 0
  for (const r of rows) {
    const suffix = String(r.num || '').slice(prefix.length)
    const n = parseInt(suffix, 10)
    if (Number.isFinite(n) && n > max) max = n
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`
}

export function validateDjInquiryPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Invalid request body.' }
  }

  // Honeypot spam trap: real visitors never fill hidden trap fields.
  const honeypot = String(body.website ?? body.company_url ?? body._hp ?? '').trim()
  if (honeypot) {
    return { ok: false, spam: true, error: 'Invalid submission.' }
  }

  const name = String(body.name ?? '').trim()
  const email = String(body.email ?? '').trim()
  const phone = String(body.phone ?? '').trim()
  const rawEventType = String(body.eventType ?? body.event ?? '').trim()
  const rawPrivateType = String(body.eventSubtype ?? body.privateEventType ?? '').trim()
  const rawCustomType = String(body.customEventType ?? '').trim()
  const eventDate = String(body.eventDate ?? body.date ?? '').trim()
  const location = String(body.location ?? body.venue ?? '').trim()
  const preferredContact = String(body.preferredContact ?? body.call ?? '').trim() || 'Google Meet'
  const details = String(body.details ?? body.message ?? '').trim()
  const submissionKeyRaw = String(body.submissionKey ?? body.idempotencyKey ?? '').trim()
  const submissionKey = submissionKeyRaw ? submissionKeyRaw.slice(0, 120) : null

  if (!name || name.length < 2) {
    return { ok: false, error: 'Please enter your name.' }
  }
  if (name.length > 120) {
    return { ok: false, error: 'Name is too long.' }
  }
  if (!email || !EMAIL_RE.test(email) || email.length > 200) {
    return { ok: false, error: 'Please enter a valid email address.' }
  }
  if (!rawEventType) {
    return { ok: false, error: 'Please choose an event type.' }
  }
  if (rawEventType.length > 100) {
    return { ok: false, error: 'Event type is too long.' }
  }

  let eventSubtype = ''
  if (rawEventType.toLowerCase() === 'private event') {
    if (!rawPrivateType) {
      return { ok: false, error: 'Please select the type of private event.' }
    }
    if (rawPrivateType.toLowerCase() === 'other') {
      if (!rawCustomType) {
        return { ok: false, error: 'Please describe your event.' }
      }
      eventSubtype = rawCustomType.slice(0, 200)
    } else {
      eventSubtype = rawPrivateType.slice(0, 200)
    }
  } else if (rawPrivateType) {
    eventSubtype = (rawPrivateType.toLowerCase() === 'other' && rawCustomType ? rawCustomType : rawPrivateType).slice(0, 200)
  }

  if (eventDate && !ISO_DATE_RE.test(eventDate)) {
    return { ok: false, error: 'Event date must be in YYYY-MM-DD format.' }
  }
  if (location.length > 250) {
    return { ok: false, error: 'Location is too long.' }
  }
  if (preferredContact.length > 80) {
    return { ok: false, error: 'Preferred contact method is too long.' }
  }
  if (preferredContact.toLowerCase() === 'phone call' && !phone) {
    return { ok: false, error: 'Phone number is required when requesting a phone call.' }
  }
  if (phone.length > 50) {
    return { ok: false, error: 'Phone number is too long.' }
  }
  if (details.length > 5000) {
    return { ok: false, error: 'Event details are too long.' }
  }

  const extras = normalizeDjExtrasList(body.extras)
  const djOnlyFlag = body.djOnly === true || body.djOnly === 'true' || extras.length === 0

  return {
    ok: true,
    data: {
      name,
      email,
      emailNormalized: email.toLowerCase(),
      phone,
      eventType: rawEventType,
      eventSubtype,
      eventDate,
      location,
      preferredContact,
      djOnly: djOnlyFlag && extras.length === 0,
      extras,
      details,
      submissionKey,
      source: String(body.source || 'website').trim().slice(0, 40) || 'website',
    },
  }
}

export function createDjInquiry(rawPayload, db = defaultDb) {
  const validated = validateDjInquiryPayload(rawPayload)
  if (!validated.ok) return validated

  const d = validated.data
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    // 1. Exact idempotency key deduplication (retries of same submission attempt)
    if (d.submissionKey) {
      const existingByKey = db
        .prepare('SELECT * FROM dj_events WHERE submissionKey = ?')
        .get(d.submissionKey)
      if (existingByKey) {
        const clientRow = db.prepare('SELECT * FROM dj_clients WHERE id = ?').get(existingByKey.clientId)
        return {
          ok: true,
          duplicate: true,
          client: hydrateClient(clientRow),
          event: hydrateEvent(existingByKey),
        }
      }
    }

    // 2. Find or create returning client by normalized email
    let clientRow = db
      .prepare('SELECT * FROM dj_clients WHERE emailNormalized = ?')
      .get(d.emailNormalized)

    if (!clientRow) {
      const clientId = `djc_${randomUUID()}`
      db.prepare(
        `INSERT INTO dj_clients (id, name, email, emailNormalized, phone, preferredContact, notes, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)`
      ).run(clientId, d.name, d.email, d.emailNormalized, d.phone || null, d.preferredContact || null, now, now)
      clientRow = db.prepare('SELECT * FROM dj_clients WHERE id = ?').get(clientId)
    } else {
      // Update client contact fields only when newly supplied (preserve existing phone if omitted)
      const nextPhone = d.phone || clientRow.phone || null
      const nextPref = d.preferredContact || clientRow.preferredContact || null
      db.prepare(
        `UPDATE dj_clients SET name = ?, email = ?, phone = ?, preferredContact = ?, updatedAt = ? WHERE id = ?`
      ).run(d.name, d.email, nextPhone, nextPref, now, clientRow.id)
      clientRow = db.prepare('SELECT * FROM dj_clients WHERE id = ?').get(clientRow.id)
    }

    // 3. Fallback retry deduplication within 10 minutes when payload is identical
    const extrasJson = JSON.stringify(d.extras)
    const cutoffIso = new Date(Date.now() - DEDUPE_WINDOW_MS).toISOString()
    const recentSame = db
      .prepare(
        `SELECT * FROM dj_events
         WHERE clientId = ?
           AND eventType = ?
           AND COALESCE(eventSubtype, '') = ?
           AND COALESCE(eventDate, '') = ?
           AND COALESCE(location, '') = ?
           AND extrasJson = ?
           AND COALESCE(details, '') = ?
           AND createdAt >= ?
         ORDER BY createdAt DESC LIMIT 1`
      )
      .get(
        clientRow.id,
        d.eventType,
        d.eventSubtype,
        d.eventDate,
        d.location,
        extrasJson,
        d.details,
        cutoffIso
      )

    if (recentSame) {
      return {
        ok: true,
        duplicate: true,
        client: hydrateClient(clientRow),
        event: hydrateEvent(recentSame),
      }
    }

    // 4. Create new event/inquiry record linked to the client
    const eventId = `dje_${randomUUID()}`
    db.prepare(
      `INSERT INTO dj_events (
        id, clientId, submissionKey, status, eventType, eventSubtype, eventDate, location,
        preferredContact, djOnly, extrasJson, details, internalNotes, source, createdAt, updatedAt
      ) VALUES (?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`
    ).run(
      eventId,
      clientRow.id,
      d.submissionKey,
      d.eventType,
      d.eventSubtype || null,
      d.eventDate || null,
      d.location || null,
      d.preferredContact || null,
      d.djOnly ? 1 : 0,
      extrasJson,
      d.details || null,
      d.source,
      now,
      now
    )
    const eventRow = db.prepare('SELECT * FROM dj_events WHERE id = ?').get(eventId)
    return {
      ok: true,
      duplicate: false,
      client: hydrateClient(clientRow),
      event: hydrateEvent(eventRow),
    }
  })

  return tx()
}

export function getDjWorkspaceData(db = defaultDb) {
  const clients = db
    .prepare('SELECT * FROM dj_clients ORDER BY updatedAt DESC')
    .all()
    .map(hydrateClient)

  const events = db
    .prepare('SELECT * FROM dj_events ORDER BY createdAt DESC')
    .all()
    .map(hydrateEvent)

  const quotes = db
    .prepare('SELECT * FROM dj_quotes ORDER BY createdAt DESC')
    .all()
    .map(hydrateQuote)

  const paymentRows = db
    .prepare('SELECT * FROM dj_invoice_payments ORDER BY paymentDate ASC, createdAt ASC')
    .all()
  const paymentsByInvoice = new Map()
  for (const p of paymentRows) {
    const list = paymentsByInvoice.get(p.invoiceId) || []
    list.push(hydratePayment(p))
    paymentsByInvoice.set(p.invoiceId, list)
  }

  const invoices = db
    .prepare('SELECT * FROM dj_invoices ORDER BY createdAt DESC')
    .all()
    .map((row) => hydrateInvoice(row, paymentsByInvoice.get(row.id) || []))

  return { clients, events, quotes, invoices }
}

export function getDjEventDetail(eventId, db = defaultDb) {
  const eventRow = db.prepare('SELECT * FROM dj_events WHERE id = ?').get(eventId)
  if (!eventRow) return null
  const clientRow = db.prepare('SELECT * FROM dj_clients WHERE id = ?').get(eventRow.clientId)
  const quoteRows = db
    .prepare('SELECT * FROM dj_quotes WHERE eventId = ? ORDER BY createdAt DESC')
    .all(eventId)
  const invoiceRows = db
    .prepare('SELECT * FROM dj_invoices WHERE eventId = ? ORDER BY createdAt DESC')
    .all(eventId)
  const invoices = invoiceRows.map((row) => {
    const payments = db
      .prepare('SELECT * FROM dj_invoice_payments WHERE invoiceId = ? ORDER BY paymentDate ASC, createdAt ASC')
      .all(row.id)
      .map(hydratePayment)
    return hydrateInvoice(row, payments)
  })
  const clientEvents = db
    .prepare('SELECT * FROM dj_events WHERE clientId = ? ORDER BY createdAt DESC')
    .all(eventRow.clientId)
    .map(hydrateEvent)

  return {
    event: hydrateEvent(eventRow),
    client: hydrateClient(clientRow),
    quotes: quoteRows.map(hydrateQuote),
    invoices,
    clientEvents,
  }
}

export function updateDjEventAndClient(eventId, body, db = defaultDb) {
  const existingEvent = db.prepare('SELECT * FROM dj_events WHERE id = ?').get(eventId)
  if (!existingEvent) return { ok: false, status: 404, error: 'Inquiry / event not found.' }
  const existingClient = db.prepare('SELECT * FROM dj_clients WHERE id = ?').get(existingEvent.clientId)
  if (!existingClient) return { ok: false, status: 404, error: 'Client not found.' }

  const now = new Date().toISOString()

  if (body.status !== undefined) {
    const status = String(body.status).trim()
    if (!DJ_INQUIRY_STATUS_IDS.has(status)) {
      return { ok: false, status: 400, error: 'Invalid inquiry status.' }
    }
  }

  if (body.eventDate !== undefined) {
    const d = String(body.eventDate || '').trim()
    if (d && !ISO_DATE_RE.test(d)) {
      return { ok: false, status: 400, error: 'Event date must be YYYY-MM-DD.' }
    }
  }

  const nextClientName = body.clientName !== undefined ? String(body.clientName).trim() : existingClient.name
  const nextClientEmail = body.clientEmail !== undefined ? String(body.clientEmail).trim() : existingClient.email
  const nextClientPhone = body.clientPhone !== undefined ? String(body.clientPhone).trim() : (existingClient.phone || '')
  const nextPreferredContact =
    body.preferredContact !== undefined ? String(body.preferredContact).trim() : (existingEvent.preferredContact || '')

  if (!nextClientName) return { ok: false, status: 400, error: 'Client name is required.' }
  if (!nextClientEmail || !EMAIL_RE.test(nextClientEmail)) {
    return { ok: false, status: 400, error: 'Valid client email is required.' }
  }

  const nextEmailNormalized = nextClientEmail.toLowerCase()
  const emailConflict = db
    .prepare('SELECT id FROM dj_clients WHERE emailNormalized = ? AND id != ?')
    .get(nextEmailNormalized, existingClient.id)
  if (emailConflict) {
    return { ok: false, status: 409, error: 'Another DJ client already uses that email address.' }
  }

  const nextEventType = body.eventType !== undefined ? String(body.eventType).trim() : existingEvent.eventType
  if (!nextEventType) return { ok: false, status: 400, error: 'Event type is required.' }
  const nextEventSubtype =
    body.eventSubtype !== undefined ? String(body.eventSubtype).trim() : (existingEvent.eventSubtype || '')
  const nextEventDate =
    body.eventDate !== undefined ? String(body.eventDate || '').trim() : (existingEvent.eventDate || '')
  const nextLocation =
    body.location !== undefined ? String(body.location || '').trim() : (existingEvent.location || '')
  const nextDetails =
    body.details !== undefined ? String(body.details || '').trim() : (existingEvent.details || '')
  const nextInternalNotes =
    body.internalNotes !== undefined ? String(body.internalNotes || '') : (existingEvent.internalNotes || '')
  const nextStatus = body.status !== undefined ? String(body.status).trim() : existingEvent.status

  let nextExtras = safeParseJson(existingEvent.extrasJson, [])
  let nextDjOnly = Boolean(existingEvent.djOnly)
  if (body.extras !== undefined || body.djOnly !== undefined) {
    nextExtras = body.extras !== undefined ? normalizeDjExtrasList(body.extras) : nextExtras
    nextDjOnly = body.djOnly === true || nextExtras.length === 0
    if (body.djOnly === true) nextExtras = []
  }

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE dj_clients
       SET name = ?, email = ?, emailNormalized = ?, phone = ?, preferredContact = ?, updatedAt = ?
       WHERE id = ?`
    ).run(
      nextClientName,
      nextClientEmail,
      nextEmailNormalized,
      nextClientPhone || null,
      nextPreferredContact || null,
      now,
      existingClient.id
    )

    db.prepare(
      `UPDATE dj_events
       SET status = ?, eventType = ?, eventSubtype = ?, eventDate = ?, location = ?,
           preferredContact = ?, djOnly = ?, extrasJson = ?, details = ?, internalNotes = ?, updatedAt = ?
       WHERE id = ?`
    ).run(
      nextStatus,
      nextEventType,
      nextEventSubtype || null,
      nextEventDate || null,
      nextLocation || null,
      nextPreferredContact || null,
      nextDjOnly ? 1 : 0,
      JSON.stringify(nextExtras),
      nextDetails || null,
      nextInternalNotes,
      now,
      eventId
    )
  })
  tx()

  // Note: Previously created/sent quotes and invoices keep their own stored details untouched.
  return { ok: true, detail: getDjEventDetail(eventId, db) }
}

export function buildDefaultQuoteFromEvent(eventId, db = defaultDb) {
  const detail = getDjEventDetail(eventId, db)
  if (!detail) return null
  const { client, event } = detail
  const firstName = (client.name || '').split(/\s+/)[0] || 'there'
  const eventLabel = formatEventLabel(event.eventType, event.eventSubtype)

  // Prefill DJ performance fee + selected extras at $0 (never invent prices, payment terms, or availability).
  const lineItems = [{ description: 'DJ performance fee', quantity: 1, unitPrice: 0 }]
  for (const extra of event.extras) {
    lineItems.push({ description: extra, quantity: 1, unitPrice: 0 })
  }

  const personalMessage =
    `Hi ${firstName},\n\n` +
    `Thank you for reaching out about your ${eventLabel.toLowerCase()}. ` +
    `Here is your quote with the services we discussed. Please let me know if you have any questions or would like to adjust any details.\n\n` +
    `Best,\nAlo Wiza`

  return {
    clientId: client.id,
    eventId: event.id,
    clientName: client.name,
    clientEmail: client.email,
    clientPhone: client.phone,
    eventType: event.eventType,
    eventSubtype: event.eventSubtype,
    eventDate: event.eventDate,
    location: event.location,
    personalMessage,
    lineItems,
    totalAmount: 0,
  }
}

export function createDjQuote(eventId, overrides = {}, db = defaultDb) {
  const prefill = buildDefaultQuoteFromEvent(eventId, db)
  if (!prefill) return { ok: false, status: 404, error: 'Inquiry / event not found.' }

  const clientName = String(overrides.clientName ?? prefill.clientName).trim()
  const clientEmail = String(overrides.clientEmail ?? prefill.clientEmail).trim()
  const clientPhone = String(overrides.clientPhone ?? prefill.clientPhone).trim()
  const eventType = String(overrides.eventType ?? prefill.eventType).trim()
  const eventSubtype = String(overrides.eventSubtype ?? prefill.eventSubtype).trim()
  const eventDate = String(overrides.eventDate ?? prefill.eventDate).trim()
  const location = String(overrides.location ?? prefill.location).trim()
  const personalMessage = String(overrides.personalMessage ?? prefill.personalMessage)
  const rawLineItems = overrides.lineItems !== undefined ? overrides.lineItems : prefill.lineItems

  if (!clientName) return { ok: false, status: 400, error: 'Client name is required.' }
  if (!clientEmail || !EMAIL_RE.test(clientEmail)) {
    return { ok: false, status: 400, error: 'Valid client email is required.' }
  }
  if (!eventType) return { ok: false, status: 400, error: 'Event type is required.' }
  if (eventDate && !ISO_DATE_RE.test(eventDate)) {
    return { ok: false, status: 400, error: 'Event date must be YYYY-MM-DD.' }
  }

  const itemsCheck = validateLineItems(rawLineItems)
  if (!itemsCheck.ok) return { ok: false, status: 400, error: itemsCheck.error }

  const id = `djq_${randomUUID()}`
  const quoteNumber = nextSequenceNumber(db, 'dj_quotes', 'quoteNumber', 'AW-Q-')
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO dj_quotes (
      id, quoteNumber, clientId, eventId, status, clientName, clientEmail, clientPhone,
      eventType, eventSubtype, eventDate, location, personalMessage, lineItemsJson, totalAmount,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    quoteNumber,
    prefill.clientId,
    prefill.eventId,
    clientName,
    clientEmail,
    clientPhone || null,
    eventType,
    eventSubtype || null,
    eventDate || null,
    location || null,
    personalMessage,
    JSON.stringify(itemsCheck.lineItems),
    itemsCheck.totalAmount,
    now,
    now
  )

  const row = db.prepare('SELECT * FROM dj_quotes WHERE id = ?').get(id)
  return { ok: true, quote: hydrateQuote(row) }
}

export function getDjQuoteById(quoteId, db = defaultDb) {
  const row = db.prepare('SELECT * FROM dj_quotes WHERE id = ?').get(quoteId)
  return hydrateQuote(row)
}

export function updateDjQuote(quoteId, body, db = defaultDb) {
  const existing = db.prepare('SELECT * FROM dj_quotes WHERE id = ?').get(quoteId)
  if (!existing) return { ok: false, status: 404, error: 'Quote not found.' }

  const clientName = body.clientName !== undefined ? String(body.clientName).trim() : existing.clientName
  const clientEmail = body.clientEmail !== undefined ? String(body.clientEmail).trim() : existing.clientEmail
  const clientPhone = body.clientPhone !== undefined ? String(body.clientPhone).trim() : (existing.clientPhone || '')
  const eventType = body.eventType !== undefined ? String(body.eventType).trim() : existing.eventType
  const eventSubtype = body.eventSubtype !== undefined ? String(body.eventSubtype).trim() : (existing.eventSubtype || '')
  const eventDate = body.eventDate !== undefined ? String(body.eventDate || '').trim() : (existing.eventDate || '')
  const location = body.location !== undefined ? String(body.location || '').trim() : (existing.location || '')
  const personalMessage =
    body.personalMessage !== undefined ? String(body.personalMessage) : (existing.personalMessage || '')

  if (!clientName) return { ok: false, status: 400, error: 'Client name is required.' }
  if (!clientEmail || !EMAIL_RE.test(clientEmail)) {
    return { ok: false, status: 400, error: 'Valid client email is required.' }
  }
  if (!eventType) return { ok: false, status: 400, error: 'Event type is required.' }
  if (eventDate && !ISO_DATE_RE.test(eventDate)) {
    return { ok: false, status: 400, error: 'Event date must be YYYY-MM-DD.' }
  }

  let lineItems = safeParseJson(existing.lineItemsJson, [])
  let totalAmount = roundMoney(existing.totalAmount)
  if (body.lineItems !== undefined) {
    const itemsCheck = validateLineItems(body.lineItems)
    if (!itemsCheck.ok) return { ok: false, status: 400, error: itemsCheck.error }
    lineItems = itemsCheck.lineItems
    totalAmount = itemsCheck.totalAmount
  }

  const now = new Date().toISOString()
  // Note: sentSnapshotJson is NEVER overwritten here — it preserves the previously sent version.
  db.prepare(
    `UPDATE dj_quotes
     SET clientName = ?, clientEmail = ?, clientPhone = ?,
         eventType = ?, eventSubtype = ?, eventDate = ?, location = ?,
         personalMessage = ?, lineItemsJson = ?, totalAmount = ?, updatedAt = ?
     WHERE id = ?`
  ).run(
    clientName,
    clientEmail,
    clientPhone || null,
    eventType,
    eventSubtype || null,
    eventDate || null,
    location || null,
    personalMessage,
    JSON.stringify(lineItems),
    totalAmount,
    now,
    quoteId
  )

  return { ok: true, quote: getDjQuoteById(quoteId, db) }
}

export function recordDjQuoteSendResult(quoteId, { ok, to, error }, db = defaultDb) {
  const existing = getDjQuoteById(quoteId, db)
  if (!existing) return null
  const now = new Date().toISOString()

  if (!ok) {
    db.prepare(
      `UPDATE dj_quotes
       SET lastSendStatus = 'failed', lastSendError = ?, lastSendAttemptAt = ?, updatedAt = ?
       WHERE id = ?`
    ).run(String(error || 'Failed to send email.'), now, now, quoteId)
    return getDjQuoteById(quoteId, db)
  }

  const snapshot = {
    quoteNumber: existing.quoteNumber,
    clientName: existing.clientName,
    clientEmail: existing.clientEmail,
    clientPhone: existing.clientPhone,
    eventType: existing.eventType,
    eventSubtype: existing.eventSubtype,
    eventDate: existing.eventDate,
    location: existing.location,
    personalMessage: existing.personalMessage,
    lineItems: existing.lineItems,
    totalAmount: existing.totalAmount,
    sentAt: now,
    sentTo: to,
  }

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE dj_quotes
       SET status = 'sent', sentAt = ?, sentTo = ?, sentSnapshotJson = ?,
           lastSendStatus = 'sent', lastSendError = NULL, lastSendAttemptAt = ?, updatedAt = ?
       WHERE id = ?`
    ).run(now, to, JSON.stringify(snapshot), now, now, quoteId)

    // Move inquiry from New/Contacted -> Quote sent (NEVER mark Booked merely because a quote was sent).
    db.prepare(
      `UPDATE dj_events
       SET status = 'quote_sent', updatedAt = ?
       WHERE id = ? AND status IN ('new', 'contacted')`
    ).run(now, existing.eventId)
  })
  tx()

  return getDjQuoteById(quoteId, db)
}

export function deleteDjQuote(quoteId, db = defaultDb) {
  const existing = db.prepare('SELECT id FROM dj_quotes WHERE id = ?').get(quoteId)
  if (!existing) return { ok: false, status: 404, error: 'Quote not found.' }
  db.prepare('UPDATE dj_invoices SET quoteId = NULL WHERE quoteId = ?').run(quoteId)
  db.prepare('DELETE FROM dj_quotes WHERE id = ?').run(quoteId)
  return { ok: true }
}

function recalculateInvoiceStatusRow(invoiceId, db) {
  const row = db.prepare('SELECT * FROM dj_invoices WHERE id = ?').get(invoiceId)
  if (!row) return null
  const payments = db
    .prepare('SELECT * FROM dj_invoice_payments WHERE invoiceId = ? ORDER BY paymentDate ASC, createdAt ASC')
    .all(invoiceId)
    .map(hydratePayment)

  const totalAmount = roundMoney(row.totalAmount)
  const amountPaid = roundMoney(payments.reduce((s, p) => s + p.amount, 0))

  let nextStatus = row.sentAt ? 'sent' : 'draft'
  let nextPaidAt = null

  if (amountPaid > 0) {
    if (totalAmount > 0 && amountPaid >= totalAmount) {
      nextStatus = 'paid'
      nextPaidAt = payments[payments.length - 1]?.paymentDate || new Date().toISOString().slice(0, 10)
    } else {
      nextStatus = 'partially_paid'
    }
  }

  if (nextStatus !== row.status || nextPaidAt !== (row.paidAt || null)) {
    db.prepare('UPDATE dj_invoices SET status = ?, paidAt = ?, updatedAt = ? WHERE id = ?').run(
      nextStatus,
      nextPaidAt,
      new Date().toISOString(),
      invoiceId
    )
  }

  const updated = db.prepare('SELECT * FROM dj_invoices WHERE id = ?').get(invoiceId)
  return hydrateInvoice(updated, payments)
}

export function createDjInvoiceFromQuote(quoteId, overrides = {}, db = defaultDb) {
  const quote = getDjQuoteById(quoteId, db)
  if (!quote) return { ok: false, status: 404, error: 'Quote not found.' }

  const today = new Date().toISOString().slice(0, 10)
  const issueDate = String(overrides.issueDate ?? today).trim()
  const dueDate = String(overrides.dueDate ?? quote.eventDate ?? today).trim() || today

  if (!ISO_DATE_RE.test(issueDate)) return { ok: false, status: 400, error: 'Issue date must be YYYY-MM-DD.' }
  if (!ISO_DATE_RE.test(dueDate)) return { ok: false, status: 400, error: 'Due date must be YYYY-MM-DD.' }

  const clientName = String(overrides.clientName ?? quote.clientName).trim()
  const clientEmail = String(overrides.clientEmail ?? quote.clientEmail).trim()
  const clientPhone = String(overrides.clientPhone ?? quote.clientPhone).trim()
  const eventType = String(overrides.eventType ?? quote.eventType).trim()
  const eventSubtype = String(overrides.eventSubtype ?? quote.eventSubtype).trim()
  const eventDate = String(overrides.eventDate ?? quote.eventDate).trim()
  const location = String(overrides.location ?? quote.location).trim()
  const notes = String(overrides.notes ?? '')
  const rawLineItems = overrides.lineItems !== undefined ? overrides.lineItems : quote.lineItems

  if (!clientName) return { ok: false, status: 400, error: 'Client name is required.' }
  if (!clientEmail || !EMAIL_RE.test(clientEmail)) {
    return { ok: false, status: 400, error: 'Valid client email is required.' }
  }
  if (!eventType) return { ok: false, status: 400, error: 'Event type is required.' }
  if (eventDate && !ISO_DATE_RE.test(eventDate)) {
    return { ok: false, status: 400, error: 'Event date must be YYYY-MM-DD.' }
  }

  const itemsCheck = validateLineItems(rawLineItems)
  if (!itemsCheck.ok) return { ok: false, status: 400, error: itemsCheck.error }

  const depositAmount = overrides.depositAmount !== undefined ? roundMoney(overrides.depositAmount) : 0
  if (!Number.isFinite(depositAmount) || depositAmount < 0) {
    return { ok: false, status: 400, error: 'Deposit must be 0 or greater.' }
  }
  if (depositAmount > itemsCheck.totalAmount) {
    return { ok: false, status: 400, error: 'Deposit cannot exceed the invoice total.' }
  }

  const id = `dji_${randomUUID()}`
  const invoiceNumber = nextSequenceNumber(db, 'dj_invoices', 'invoiceNumber', 'AW-INV-')
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO dj_invoices (
      id, invoiceNumber, clientId, eventId, quoteId, status,
      clientName, clientEmail, clientPhone,
      eventType, eventSubtype, eventDate, location,
      issueDate, dueDate, lineItemsJson, totalAmount, depositAmount, notes,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    invoiceNumber,
    quote.clientId,
    quote.eventId,
    quote.id,
    clientName,
    clientEmail,
    clientPhone || null,
    eventType,
    eventSubtype || null,
    eventDate || null,
    location || null,
    issueDate,
    dueDate,
    JSON.stringify(itemsCheck.lineItems),
    itemsCheck.totalAmount,
    depositAmount,
    notes,
    now,
    now
  )

  return { ok: true, invoice: getDjInvoiceById(id, db) }
}

export function getDjInvoiceById(invoiceId, db = defaultDb) {
  const row = db.prepare('SELECT * FROM dj_invoices WHERE id = ?').get(invoiceId)
  if (!row) return null
  const payments = db
    .prepare('SELECT * FROM dj_invoice_payments WHERE invoiceId = ? ORDER BY paymentDate ASC, createdAt ASC')
    .all(invoiceId)
    .map(hydratePayment)
  return hydrateInvoice(row, payments)
}

export function updateDjInvoice(invoiceId, body, db = defaultDb) {
  const existing = db.prepare('SELECT * FROM dj_invoices WHERE id = ?').get(invoiceId)
  if (!existing) return { ok: false, status: 404, error: 'Invoice not found.' }

  if (body.status === 'paid') {
    return {
      ok: false,
      status: 400,
      error: 'Record a payment to mark this invoice paid.',
    }
  }

  const clientName = body.clientName !== undefined ? String(body.clientName).trim() : existing.clientName
  const clientEmail = body.clientEmail !== undefined ? String(body.clientEmail).trim() : existing.clientEmail
  const clientPhone = body.clientPhone !== undefined ? String(body.clientPhone).trim() : (existing.clientPhone || '')
  const eventType = body.eventType !== undefined ? String(body.eventType).trim() : existing.eventType
  const eventSubtype = body.eventSubtype !== undefined ? String(body.eventSubtype).trim() : (existing.eventSubtype || '')
  const eventDate = body.eventDate !== undefined ? String(body.eventDate || '').trim() : (existing.eventDate || '')
  const location = body.location !== undefined ? String(body.location || '').trim() : (existing.location || '')
  const issueDate = body.issueDate !== undefined ? String(body.issueDate).trim() : existing.issueDate
  const dueDate = body.dueDate !== undefined ? String(body.dueDate).trim() : existing.dueDate
  const notes = body.notes !== undefined ? String(body.notes) : (existing.notes || '')

  if (!clientName) return { ok: false, status: 400, error: 'Client name is required.' }
  if (!clientEmail || !EMAIL_RE.test(clientEmail)) {
    return { ok: false, status: 400, error: 'Valid client email is required.' }
  }
  if (!eventType) return { ok: false, status: 400, error: 'Event type is required.' }
  if (eventDate && !ISO_DATE_RE.test(eventDate)) {
    return { ok: false, status: 400, error: 'Event date must be YYYY-MM-DD.' }
  }
  if (!ISO_DATE_RE.test(issueDate)) return { ok: false, status: 400, error: 'Issue date must be YYYY-MM-DD.' }
  if (!ISO_DATE_RE.test(dueDate)) return { ok: false, status: 400, error: 'Due date must be YYYY-MM-DD.' }

  let lineItems = safeParseJson(existing.lineItemsJson, [])
  let totalAmount = roundMoney(existing.totalAmount)
  if (body.lineItems !== undefined) {
    const itemsCheck = validateLineItems(body.lineItems)
    if (!itemsCheck.ok) return { ok: false, status: 400, error: itemsCheck.error }
    lineItems = itemsCheck.lineItems
    totalAmount = itemsCheck.totalAmount
  }

  const depositAmount =
    body.depositAmount !== undefined ? roundMoney(body.depositAmount) : roundMoney(existing.depositAmount)
  if (!Number.isFinite(depositAmount) || depositAmount < 0) {
    return { ok: false, status: 400, error: 'Deposit must be 0 or greater.' }
  }
  if (depositAmount > totalAmount) {
    return { ok: false, status: 400, error: 'Deposit cannot exceed the invoice total.' }
  }

  const now = new Date().toISOString()
  // Note: sentSnapshotJson is preserved unchanged.
  db.prepare(
    `UPDATE dj_invoices
     SET clientName = ?, clientEmail = ?, clientPhone = ?,
         eventType = ?, eventSubtype = ?, eventDate = ?, location = ?,
         issueDate = ?, dueDate = ?, lineItemsJson = ?, totalAmount = ?, depositAmount = ?,
         notes = ?, updatedAt = ?
     WHERE id = ?`
  ).run(
    clientName,
    clientEmail,
    clientPhone || null,
    eventType,
    eventSubtype || null,
    eventDate || null,
    location || null,
    issueDate,
    dueDate,
    JSON.stringify(lineItems),
    totalAmount,
    depositAmount,
    notes,
    now,
    invoiceId
  )

  return { ok: true, invoice: recalculateInvoiceStatusRow(invoiceId, db) }
}

export function addDjInvoicePayment(invoiceId, body, db = defaultDb) {
  const existing = getDjInvoiceById(invoiceId, db)
  if (!existing) return { ok: false, status: 404, error: 'Invoice not found.' }

  const amount = roundMoney(body?.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 400, error: 'Payment amount must be greater than 0.' }
  }
  const paymentDate = String(body?.paymentDate || new Date().toISOString().slice(0, 10)).trim()
  if (!ISO_DATE_RE.test(paymentDate)) {
    return { ok: false, status: 400, error: 'Payment date must be YYYY-MM-DD.' }
  }
  const method = String(body?.method || '').trim().slice(0, 80)
  const note = String(body?.note || '').trim().slice(0, 300)

  const id = `djp_${randomUUID()}`
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO dj_invoice_payments (id, invoiceId, amount, paymentDate, method, note, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, invoiceId, amount, paymentDate, method || null, note || null, now)

  return { ok: true, invoice: recalculateInvoiceStatusRow(invoiceId, db) }
}

export function deleteDjInvoicePayment(invoiceId, paymentId, db = defaultDb) {
  const existing = db
    .prepare('SELECT id FROM dj_invoice_payments WHERE id = ? AND invoiceId = ?')
    .get(paymentId, invoiceId)
  if (!existing) return { ok: false, status: 404, error: 'Payment record not found.' }
  db.prepare('DELETE FROM dj_invoice_payments WHERE id = ?').run(paymentId)
  return { ok: true, invoice: recalculateInvoiceStatusRow(invoiceId, db) }
}

export function recordDjInvoiceSendResult(invoiceId, { ok, to, error }, db = defaultDb) {
  const existing = getDjInvoiceById(invoiceId, db)
  if (!existing) return null
  const now = new Date().toISOString()

  if (!ok) {
    db.prepare(
      `UPDATE dj_invoices
       SET lastSendStatus = 'failed', lastSendError = ?, lastSendAttemptAt = ?, updatedAt = ?
       WHERE id = ?`
    ).run(String(error || 'Failed to send email.'), now, now, invoiceId)
    return getDjInvoiceById(invoiceId, db)
  }

  const snapshot = {
    invoiceNumber: existing.invoiceNumber,
    clientName: existing.clientName,
    clientEmail: existing.clientEmail,
    clientPhone: existing.clientPhone,
    eventType: existing.eventType,
    eventSubtype: existing.eventSubtype,
    eventDate: existing.eventDate,
    location: existing.location,
    issueDate: existing.issueDate,
    dueDate: existing.dueDate,
    lineItems: existing.lineItems,
    totalAmount: existing.totalAmount,
    depositAmount: existing.depositAmount,
    amountPaid: existing.amountPaid,
    remainingBalance: existing.remainingBalance,
    payments: existing.payments,
    notes: existing.notes,
    sentAt: now,
    sentTo: to,
  }

  db.prepare(
    `UPDATE dj_invoices
     SET sentAt = ?, sentTo = ?, sentSnapshotJson = ?,
         lastSendStatus = 'sent', lastSendError = NULL, lastSendAttemptAt = ?, updatedAt = ?
     WHERE id = ?`
  ).run(now, to, JSON.stringify(snapshot), now, now, invoiceId)

  return recalculateInvoiceStatusRow(invoiceId, db)
}

export function deleteDjInvoice(invoiceId, db = defaultDb) {
  const existing = db.prepare('SELECT id FROM dj_invoices WHERE id = ?').get(invoiceId)
  if (!existing) return { ok: false, status: 404, error: 'Invoice not found.' }
  db.prepare('DELETE FROM dj_invoice_payments WHERE invoiceId = ?').run(invoiceId)
  db.prepare('DELETE FROM dj_invoices WHERE id = ?').run(invoiceId)
  return { ok: true }
}

const API = '/api/dj'

function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetch(input, { credentials: 'include', ...init })
}

export type DjInquiryStatus = 'new' | 'contacted' | 'quote_sent' | 'booked' | 'closed'
export type DjInvoiceStatus = 'draft' | 'sent' | 'partially_paid' | 'paid'

export interface DjBrand {
  name: string
  legalName: string
  email: string
  website: string
  location: string
  phone: string
}

export interface DjMailerStatus {
  configured: boolean
  missingVars: string[]
  fromEmail: string | null
  fromName: string
  fromHeader: string | null
  replyTo: string | null
  brandEmail: string
}

export interface DjClient {
  id: string
  name: string
  email: string
  phone: string
  preferredContact: string
  notes: string
  createdAt: string
  updatedAt: string
}

export interface DjEvent {
  id: string
  clientId: string
  submissionKey: string | null
  status: DjInquiryStatus
  eventType: string
  eventSubtype: string
  eventDate: string
  location: string
  preferredContact: string
  djOnly: boolean
  extras: string[]
  details: string
  internalNotes: string
  source: string
  createdAt: string
  updatedAt: string
}

export interface DjLineItem {
  description: string
  quantity: number
  unitPrice: number
}

export interface DjQuoteSnapshot {
  quoteNumber: string
  clientName: string
  clientEmail: string
  clientPhone: string
  eventType: string
  eventSubtype: string
  eventDate: string
  location: string
  personalMessage: string
  lineItems: DjLineItem[]
  totalAmount: number
  sentAt: string
  sentTo: string
}

export interface DjQuote {
  id: string
  quoteNumber: string
  clientId: string
  eventId: string
  status: 'draft' | 'sent'
  clientName: string
  clientEmail: string
  clientPhone: string
  eventType: string
  eventSubtype: string
  eventDate: string
  location: string
  personalMessage: string
  lineItems: DjLineItem[]
  totalAmount: number
  sentAt: string | null
  sentTo: string | null
  sentSnapshot: DjQuoteSnapshot | null
  lastSendStatus: 'sent' | 'failed' | null
  lastSendError: string | null
  lastSendAttemptAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DjInvoicePayment {
  id: string
  invoiceId: string
  amount: number
  paymentDate: string
  method: string
  note: string
  createdAt: string
}

export interface DjInvoiceSnapshot {
  invoiceNumber: string
  clientName: string
  clientEmail: string
  clientPhone: string
  eventType: string
  eventSubtype: string
  eventDate: string
  location: string
  issueDate: string
  dueDate: string
  lineItems: DjLineItem[]
  totalAmount: number
  depositAmount: number
  amountPaid: number
  remainingBalance: number
  payments: DjInvoicePayment[]
  notes: string
  sentAt: string
  sentTo: string
}

export interface DjInvoice {
  id: string
  invoiceNumber: string
  clientId: string
  eventId: string
  quoteId: string | null
  status: DjInvoiceStatus
  clientName: string
  clientEmail: string
  clientPhone: string
  eventType: string
  eventSubtype: string
  eventDate: string
  location: string
  issueDate: string
  dueDate: string
  lineItems: DjLineItem[]
  totalAmount: number
  depositAmount: number
  amountPaid: number
  remainingBalance: number
  payments: DjInvoicePayment[]
  notes: string
  sentAt: string | null
  sentTo: string | null
  sentSnapshot: DjInvoiceSnapshot | null
  lastSendStatus: 'sent' | 'failed' | null
  lastSendError: string | null
  lastSendAttemptAt: string | null
  paidAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DjWorkspaceResponse {
  brand: DjBrand
  mailer: DjMailerStatus
  allowedOrigins: string[]
  inquiryStatuses: Array<{ id: DjInquiryStatus; label: string }>
  invoiceStatuses: Array<{ id: DjInvoiceStatus; label: string }>
  canonicalExtras: string[]
  clients: DjClient[]
  events: DjEvent[]
  quotes: DjQuote[]
  invoices: DjInvoice[]
}

export interface DjEventDetailResponse {
  event: DjEvent
  client: DjClient
  quotes: DjQuote[]
  invoices: DjInvoice[]
  clientEvents: DjEvent[]
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`)
  }
  return data as T
}

export async function fetchDjWorkspace(): Promise<DjWorkspaceResponse> {
  const res = await apiFetch(`${API}/workspace`)
  return parseJson<DjWorkspaceResponse>(res)
}

export async function fetchDjEventDetail(eventId: string): Promise<DjEventDetailResponse> {
  const res = await apiFetch(`${API}/events/${encodeURIComponent(eventId)}`)
  return parseJson<DjEventDetailResponse>(res)
}

export async function updateDjEvent(
  eventId: string,
  payload: Partial<{
    status: DjInquiryStatus
    clientName: string
    clientEmail: string
    clientPhone: string
    preferredContact: string
    eventType: string
    eventSubtype: string
    eventDate: string
    location: string
    djOnly: boolean
    extras: string[]
    details: string
    internalNotes: string
  }>
): Promise<DjEventDetailResponse> {
  const res = await apiFetch(`${API}/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return parseJson<DjEventDetailResponse>(res)
}

export async function createDjQuote(eventId: string): Promise<DjQuote> {
  const res = await apiFetch(`${API}/events/${encodeURIComponent(eventId)}/quotes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  return parseJson<DjQuote>(res)
}

export async function updateDjQuote(
  quoteId: string,
  payload: Partial<{
    clientName: string
    clientEmail: string
    clientPhone: string
    eventType: string
    eventSubtype: string
    eventDate: string
    location: string
    personalMessage: string
    lineItems: DjLineItem[]
  }>
): Promise<DjQuote> {
  const res = await apiFetch(`${API}/quotes/${encodeURIComponent(quoteId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return parseJson<DjQuote>(res)
}

export async function deleteDjQuote(quoteId: string): Promise<void> {
  const res = await apiFetch(`${API}/quotes/${encodeURIComponent(quoteId)}`, {
    method: 'DELETE',
  })
  await parseJson<{ ok: boolean }>(res)
}

export async function sendDjQuote(
  quoteId: string,
  payload: { to?: string; subject?: string; message?: string }
): Promise<{ ok: boolean; quote: DjQuote; error?: string }> {
  const res = await apiFetch(`${API}/quotes/${encodeURIComponent(quoteId)}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    quote?: DjQuote
    error?: string
  }
  if (!res.ok) {
    return {
      ok: false,
      error: data.error || `Failed to send quote (${res.status})`,
      quote: data.quote as DjQuote,
    }
  }
  return { ok: true, quote: data.quote as DjQuote }
}

export function getDjQuotePdfUrl(quoteId: string, version?: 'sent'): string {
  const base = `${API}/quotes/${encodeURIComponent(quoteId)}/pdf`
  return version === 'sent' ? `${base}?version=sent` : base
}

export async function createDjInvoiceFromQuote(quoteId: string): Promise<DjInvoice> {
  const res = await apiFetch(`${API}/quotes/${encodeURIComponent(quoteId)}/invoices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  return parseJson<DjInvoice>(res)
}

export async function updateDjInvoice(
  invoiceId: string,
  payload: Partial<{
    clientName: string
    clientEmail: string
    clientPhone: string
    eventType: string
    eventSubtype: string
    eventDate: string
    location: string
    issueDate: string
    dueDate: string
    lineItems: DjLineItem[]
    depositAmount: number
    notes: string
  }>
): Promise<DjInvoice> {
  const res = await apiFetch(`${API}/invoices/${encodeURIComponent(invoiceId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return parseJson<DjInvoice>(res)
}

export async function deleteDjInvoice(invoiceId: string): Promise<void> {
  const res = await apiFetch(`${API}/invoices/${encodeURIComponent(invoiceId)}`, {
    method: 'DELETE',
  })
  await parseJson<{ ok: boolean }>(res)
}

export async function addDjInvoicePayment(
  invoiceId: string,
  payload: { amount: number; paymentDate: string; method?: string; note?: string }
): Promise<DjInvoice> {
  const res = await apiFetch(`${API}/invoices/${encodeURIComponent(invoiceId)}/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return parseJson<DjInvoice>(res)
}

export async function deleteDjInvoicePayment(invoiceId: string, paymentId: string): Promise<DjInvoice> {
  const res = await apiFetch(
    `${API}/invoices/${encodeURIComponent(invoiceId)}/payments/${encodeURIComponent(paymentId)}`,
    { method: 'DELETE' }
  )
  return parseJson<DjInvoice>(res)
}

export async function sendDjInvoice(
  invoiceId: string,
  payload: { to?: string; subject?: string; message?: string }
): Promise<{ ok: boolean; invoice: DjInvoice; error?: string }> {
  const res = await apiFetch(`${API}/invoices/${encodeURIComponent(invoiceId)}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    invoice?: DjInvoice
    error?: string
  }
  if (!res.ok) {
    return {
      ok: false,
      error: data.error || `Failed to send invoice (${res.status})`,
      invoice: data.invoice as DjInvoice,
    }
  }
  return { ok: true, invoice: data.invoice as DjInvoice }
}

export function getDjInvoicePdfUrl(invoiceId: string, version?: 'sent'): string {
  const base = `${API}/invoices/${encodeURIComponent(invoiceId)}/pdf`
  return version === 'sent' ? `${base}?version=sent` : base
}

export function formatMoney(value: number): string {
  const n = Number.isFinite(value) ? value : 0
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function formatEventTitle(eventType: string, eventSubtype?: string): string {
  const t = (eventType || '').trim()
  const sub = (eventSubtype || '').trim()
  if (t && sub) return `${t} — ${sub}`
  return t || sub || 'DJ Event'
}

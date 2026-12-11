/**
 * Alo Wiza — DJ brand constants, canonical enums, and allowed website origins.
 * Strictly isolated from Aurora Sonnet branding and configuration.
 */

export const DJ_BRAND = Object.freeze({
  name: 'Alo Wiza',
  legalName: 'Alo Wiza Music LLC',
  sectionLabel: 'Alo Wiza — DJ',
  email: 'info@alowiza.com',
  website: 'https://alowiza.com',
  location: 'New York',
  get phone() {
    return String(process.env.DJ_BRAND_PHONE || '').trim()
  },
})

export const DJ_INQUIRY_STATUSES = Object.freeze([
  { id: 'new', label: 'New' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'quote_sent', label: 'Quote sent' },
  { id: 'booked', label: 'Booked' },
  { id: 'closed', label: 'Closed' },
])

export const DJ_INQUIRY_STATUS_IDS = new Set(DJ_INQUIRY_STATUSES.map((s) => s.id))

export const DJ_INVOICE_STATUSES = Object.freeze([
  { id: 'draft', label: 'Draft' },
  { id: 'sent', label: 'Sent' },
  { id: 'partially_paid', label: 'Partially paid' },
  { id: 'paid', label: 'Paid' },
])

export const DJ_INVOICE_STATUS_IDS = new Set(DJ_INVOICE_STATUSES.map((s) => s.id))

export const DJ_CANONICAL_EXTRAS = Object.freeze([
  'Sound system',
  'DJ lighting',
  'Live saxophone',
  'Photo booth',
])

const EXTRA_ALIASES = new Map([
  ['sound system', 'Sound system'],
  ['sound', 'Sound system'],
  ['dj lighting', 'DJ lighting'],
  ['dance floor lighting', 'DJ lighting'],
  ['multicolour dj lighting', 'DJ lighting'],
  ['multicolor dj lighting', 'DJ lighting'],
  ['lighting', 'DJ lighting'],
  ['live saxophone', 'Live saxophone'],
  ['saxophone', 'Live saxophone'],
  ['photo booth', 'Photo booth'],
  ['photobooth', 'Photo booth'],
])

export function normalizeDjExtra(raw) {
  const cleaned = String(raw ?? '').trim()
  if (!cleaned) return null
  const alias = EXTRA_ALIASES.get(cleaned.toLowerCase())
  return alias || null
}

export function normalizeDjExtrasList(rawExtras) {
  const input = Array.isArray(rawExtras)
    ? rawExtras
    : typeof rawExtras === 'string' && rawExtras.trim()
      ? rawExtras.split(',')
      : []
  const seen = new Set()
  const result = []
  for (const item of input) {
    const canonical = normalizeDjExtra(item)
    if (canonical && !seen.has(canonical)) {
      seen.add(canonical)
      result.push(canonical)
    }
  }
  // Preserve canonical display order
  result.sort((a, b) => DJ_CANONICAL_EXTRAS.indexOf(a) - DJ_CANONICAL_EXTRAS.indexOf(b))
  return result
}

export const DJ_DEFAULT_ALLOWED_ORIGINS = Object.freeze([
  'https://alowiza.com',
  'https://www.alowiza.com',
])

export function getDjAllowedOrigins() {
  const envOrigins = String(process.env.DJ_ALLOWED_ORIGINS || '')
    .split(/[\s,]+/)
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean)
  const set = new Set([...DJ_DEFAULT_ALLOWED_ORIGINS, ...envOrigins])
  return Array.from(set)
}

export function isDjOriginAllowed(origin) {
  if (!origin) return true // non-browser / server-to-server / curl
  const normalized = String(origin).trim().replace(/\/$/, '')
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) return true
  return getDjAllowedOrigins().includes(normalized)
}

export const DJ_CONFIRMATION_MESSAGE =
  'Thank you! We’ve received your inquiry and will be in touch shortly!'

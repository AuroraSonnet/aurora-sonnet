import express from 'express'
import Stripe from 'stripe'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import nodemailer from 'nodemailer'
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import dotenv from 'dotenv'
import {
  getState,
  getClientByEmail,
  getClientById,
  createClient,
  updateClient,
  deleteClient,
  restoreClient,
  restoreProject,
  getDeletedClientIds,
  createInquiryInTransaction,
  appendPartnerReferralNote,
  appendProjectNote,
  createProject,
  findStoredProjectCopy,
  updateProject,
  deleteProject,
  createProposal,
  updateProposal,
  deleteProposal,
  createContract,
  updateContract,
  deleteContract,
  restoreContract,
  nextContractId,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  createExpense,
  updateExpense,
  deleteExpense,
  createCalendarReminder,
  updateCalendarReminder,
  deleteCalendarReminder,
  createContractTemplate,
  updateContractTemplate,
  deleteContractTemplate,
  createInvoiceTemplate,
  updateInvoiceTemplate,
  deleteInvoiceTemplate,
  createPipelineStage,
  updatePipelineStage,
  deletePipelineStage,
  createExperience,
  updateExperience,
  deleteExperience,
  createMusicSelection,
  getMusicSelectionById,
  updateMusicSelection,
  seedDb,
  getNextClientId,
  getNextProjectId,
  createShortLink,
  getShortLink,
  upsertContractPdfBlob,
  getContractPdfBlob,
  createPartnerReferral,
  updatePartnerReferral,
  deletePartnerReferral,
  getPartnerReferral,
  getPartnerReferralCommissionStatementPdf,
  getReferralPartnershipByVenueId,
  getReferralPartnershipByReferralToken,
  getReferralPartnershipAgreementPdf,
  listVenueActivity,
  getPartnershipContactByEmail,
  getPartnershipContactById,
  createPartnershipContact,
  updatePartnershipContact,
  deletePartnershipContact,
  createOutreachActivity,
  listOutreachActivityForContact,
  createEmailTemplate,
  updateEmailTemplate,
  deleteEmailTemplate,
  getEmailTemplateById,
  getNextCalendarReminderId,
  createOutreachSentMessage,
  createVenue,
  updateVenue,
  getVenueById,
  listVenues,
  deleteVenue,
  createVenueContact,
  updateVenueContact,
  getVenueContactById,
  listVenueContactsForVenue,
  deleteVenueContact,
  createVisit,
  updateVisit,
  getVisitById,
  listVisitsForDate,
  listVisitsForVenue,
  reorderVisitsForDate,
  completeVisitWithDebriefTx,
  getVisitDebriefByVisitId,
  listOutreachRegions,
  createOutreachRegion,
  updateOutreachRegion,
  getDailyVisitTarget,
  setAppSetting,
  getProjectReferralContext,
  suggestReferralForProject,
  linkReferralToProject,
  listAllReferralProjectLinks,
  listReferralProjectLinkReview,
  applyReferralProjectAction,
  getReferralProjectLink,
  unlinkReferralProject,
} from './db.js'
import {
  tryEnrollVenueAfterFirstOutreach,
  pauseSequence,
  resumeSequence,
  stopSequence,
  skipNextScheduledSend,
  handleContactStageChange,
  EMAIL_DELIVERY_FAILED_STAGE,
} from './outreachSequence.js'
import { enrollVenuePostVisitSequence, syncVenueSequenceStopConditions } from './venueOutreach.js'
import { runOutreachAutomationTick, verifyOutreachCronSecret } from './outreachCron.js'
import {
  buildSequencePanelState,
  getOutreachDashboardStats,
  getOutreachSystemStatus,
} from './outreachDashboard.js'
import { getOutreachScoreboard } from './outreachScoreboard.js'
import {
  VENUE_STAGES,
  VISIT_OUTCOMES,
  VISIT_NEXT_ACTIONS,
  VISIT_NEXT_ACTIONS_REQUIRING_DUE_DATE,
  VISIT_CLOSED_STATUSES,
  OBJECTION_TAGS,
  RELATIONSHIP_STRENGTH_VALUES,
  PARTNERSHIP_CONFIDENCE_VALUES,
} from './venuePipeline.js'
import {
  createReferralOffer,
  updateReferralOfferAgreement,
  uploadSignedAgreementPdf,
  regenerateOfferPdf,
  approveReferralAgreementOwner,
  approveReferralAgreementLegal,
  rejectReferralAgreementOwner,
  rejectReferralAgreementLegal,
  recordReferralAgreementExternalCounselReview,
} from './referralPartnership.js'
import { getAuroraOrganizationSettings, updateAuroraOrganizationSettings } from './referralOrganizationSettings.js'
import {
  canUserRecordOwnerApproval,
  canUserRecordLegalApproval,
  getOwnerApprovalAuthorizedUsernames,
  getLegalApprovalAuthorizedUsernames,
} from './referralLegalApprovalAuth.js'
import {
  listReferralDecisionsForOutreach,
  acceptPartnerReferralDecision,
  rejectPartnerReferralDecision,
  adjustPartnerReferralDecisionDeadline,
  generatePartnerReferralCommissionStatement,
  recordPartnerReferralCommissionStatementDelivery,
} from './partnerReferralDecisions.js'
import {
  attributeInquiryToReferralPartner,
  classifyIncomingCouple,
  savePublicCoupleReferral,
  submitPublicPartnerApplication,
} from './publicReferralPartner.js'
import { partnerLinkAdminNote, referralCreditDecision } from './referralDuplicate.js'
import {
  PORTAL_WELCOME_TOKEN_TTL_MS,
  consumePortalLoginToken,
  createPortalLoginToken,
  portalDashboard,
  resolvePortalAccessByEmail,
  resolvePortalAccessById,
} from './partnerPortal.js'
import { renderContinuePage, renderDashboardPage, renderSignedOutPage } from './partnerPortalPages.js'
import {
  assignReferralToSignedPartner,
  getSignedPublicPartnerAccount,
  listSignedPublicPartnerAccounts,
  normalizeSignedPartnerAssignment,
} from './partnerAccounts.js'
import { partnerMediaKitFile } from './partnerMediaKit.js'
import { normalizeMessageId, resolveManualOutreachRecipient, applyOutreachTestRoutingToMail } from './outreachMailer.js'
import { accelerateAndSendNextTestFollowUp, accelerateTestFollowUpScheduleOnly } from './outreachTestAccel.js'
import {
  seedClients,
  seedProjects,
  seedProposals,
  seedInvoices,
  seedContracts,
  seedExpenses,
} from './seedData.js'
import {
  validateAuthConfig,
  createSessionMiddleware,
  createPartnerSessionMiddleware,
  PARTNER_SESSION_COOKIE,
  loginRateLimitMiddleware,
  requireAuth,
  registerAuthRoutes,
  configurePasswordResetMail,
} from './auth.js'
import { registerDjRoutes } from './djRoutes.js'
import { isDjOriginAllowed } from './djBrand.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: join(__dirname, '.env') })
if (process.env.DATA_DIR) {
  dotenv.config({ path: join(process.env.DATA_DIR, '.env') })
}
// Fallback: load .env from cwd/server (e.g. when server is run from project root)
try {
  const cwdServerEnv = join(process.cwd(), 'server', '.env')
  if (existsSync(cwdServerEnv)) {
    dotenv.config({ path: cwdServerEnv })
  }
} catch (_) {}

const app = express()
const PORT = process.env.PORT || 3001
const isProductionDeploy =
  process.env.NODE_ENV === 'production' ||
  process.env.RENDER === 'true' ||
  Boolean((process.env.RENDER_EXTERNAL_URL || '').includes('onrender.com'))

if (isProductionDeploy) {
  app.set('trust proxy', 1)
}

if (!validateAuthConfig() && isProductionDeploy) {
  console.error('[AUTH] Refusing to start: authentication environment variables are missing or invalid.')
  process.exit(1)
}

let stripeSecret = process.env.STRIPE_SECRET_KEY
let stripe = stripeSecret ? new Stripe(stripeSecret) : null

// Calendar reminder email transport (Hostinger SMTP)
const SMTP_HOST = process.env.SMTP_HOST
const SMTP_PORT = Number(process.env.SMTP_PORT || 587)
const SMTP_USER = process.env.SMTP_USER
const SMTP_PASS = process.env.SMTP_PASS
const SMTP_FROM = process.env.SMTP_FROM || SMTP_USER
const REMINDER_EMAIL_TO = process.env.REMINDER_EMAIL_TO || SMTP_USER

let reminderTransporter = null
if (SMTP_HOST && SMTP_PORT && SMTP_USER && SMTP_PASS) {
  reminderTransporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    // Force IPv4 so Render can reach providers that only expose working IPv4 endpoints
    family: 4,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  })
}

// "Forgot username or password" recovery emails always go to a fixed address — never
// something a caller supplies — so this endpoint can stay public with no enumeration risk.
const ADMIN_RECOVERY_EMAIL = process.env.ADMIN_RECOVERY_EMAIL || REMINDER_EMAIL_TO || SMTP_USER
const APP_BASE_URL = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || 'https://aurora-sonnet-1.onrender.com').replace(
  /\/$/,
  ''
)
configurePasswordResetMail({
  transporter: reminderTransporter,
  mailFrom: SMTP_FROM || SMTP_USER,
  recoveryEmail: ADMIN_RECOVERY_EMAIL,
  appBaseUrl: APP_BASE_URL,
})

// Tagged logging so we can grep for [DB], [SMTP], [Stripe], [API]
function logError(tag, message, err) {
  const detail = err && (err.message || String(err))
  console.error(`[${tag}] ${message}${detail ? ': ' + detail : ''}`)
  if (err && err.stack) console.error(err.stack)
}

function logSmtpStatus() {
  if (reminderTransporter && (REMINDER_EMAIL_TO || SMTP_USER)) {
    console.log('[SMTP] configured — inquiry and reminder emails enabled')
    console.log('[SMTP] On inquiry submit, search logs for: INQUIRY-HIT, AGENCY-EMAIL, CLIENT-EMAIL (not only [SMTP])')
  } else {
    const where = process.env.DATA_DIR
      ? `For the Mac app, put a .env file in: ${process.env.DATA_DIR}`
      : `Put SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS in server/.env`
    console.log('SMTP: not configured — inquiry and reminder emails disabled.', where)
  }
}

// Match db.js: Mac app uses DATA_DIR; Render uses /tmp; local dev uses server dir.
// Contract PDFs live only in CONTRACTS_DIR (contracts/{id}.pdf). Templates live in TEMPLATES_CONTRACTS_DIR.
// Existing contracts get their own PDF at creation (from template or generated); template edits do not change them.
const isRender = process.env.RENDER === 'true' || (process.env.RENDER_EXTERNAL_URL && String(process.env.RENDER_EXTERNAL_URL).includes('onrender.com'))
const dataDir = process.env.DATA_DIR || (isRender ? '/tmp/aurora-sonnet-data' : __dirname)
const PAYMENTS_FILE = join(dataDir, 'payments.json')
const TEMPLATES_CONTRACTS_DIR = join(dataDir, 'templates', 'contracts')
const TEMPLATES_INVOICES_DIR = join(dataDir, 'templates', 'invoices')
const CONTRACTS_DIR = join(dataDir, 'contracts')

function ensureTemplatesDirs() {
  if (!existsSync(TEMPLATES_CONTRACTS_DIR)) mkdirSync(TEMPLATES_CONTRACTS_DIR, { recursive: true })
  if (!existsSync(TEMPLATES_INVOICES_DIR)) mkdirSync(TEMPLATES_INVOICES_DIR, { recursive: true })
}
function ensureContractsDir() {
  if (!existsSync(CONTRACTS_DIR)) mkdirSync(CONTRACTS_DIR, { recursive: true })
}
function saveContractPdf(contractId, result) {
  if (!result) return
  const buf = result.buffer ?? result
  if (!buf || !Buffer.isBuffer(buf)) return
  ensureContractsDir()
  writeFileSync(join(CONTRACTS_DIR, `${contractId}.pdf`), buf)
  try {
    upsertContractPdfBlob(contractId, buf)
  } catch (_) {}
  if (result.signaturePositions && (result.signaturePositions.client || result.signaturePositions.vendor)) {
    writeFileSync(join(CONTRACTS_DIR, `${contractId}.sig.json`), JSON.stringify(result.signaturePositions))
  }
}
ensureTemplatesDirs()
ensureContractsDir()

async function sendDueCalendarReminders() {
  if (!reminderTransporter || !REMINDER_EMAIL_TO) return { sent: 0, error: 'SMTP not configured. Set SMTP in Settings to send reminder emails.' }
  const state = getState()
  const nowIso = new Date().toISOString()
  const due = (state.calendarReminders || []).filter(
    (r) => r.reminderAt && !r.sentAt && r.reminderAt <= nowIso
  )
  if (!due.length) return { sent: 0 }

  let sentCount = 0
  for (const r of due) {
    const client = r.clientId ? state.clients.find((c) => c.id === r.clientId) : null
    const subject = `Reminder: ${r.title} (${r.date})`
    const lines = [
      `Reminder for ${r.date}`,
      '',
      r.title,
      '',
      r.notes || '',
      '',
    ]
    if (client) {
      lines.push(`Client: ${client.name}`)
      if (client.email) lines.push(`Client email: ${client.email}`)
    }
    const text = lines.filter(Boolean).join('\n')
    try {
      await reminderTransporter.sendMail({
        from: SMTP_FROM,
        to: REMINDER_EMAIL_TO,
        subject,
        text,
      })
      const sentAt = new Date().toISOString()
      updateCalendarReminder(r.id, { sentAt })
      sentCount += 1
    } catch (err) {
      logError('SMTP', 'Failed to send reminder email', err)
    }
  }
  return { sent: sentCount }
}

function readPayments() {
  if (!existsSync(PAYMENTS_FILE)) return {}
  try {
    return JSON.parse(readFileSync(PAYMENTS_FILE, 'utf8'))
  } catch {
    return {}
  }
}

function writePayment(invoiceId, paidAt) {
  const state = getState()
  const existingInvoice = state.invoices.find((i) => i.id === invoiceId)
  const wasAlreadyPaid = Boolean(existingInvoice?.paidAt || existingInvoice?.status === 'paid')
  const payments = readPayments()
  payments[invoiceId] = paidAt
  writeFileSync(PAYMENTS_FILE, JSON.stringify(payments, null, 2))
  try {
    updateInvoice(invoiceId, { status: 'paid', paidAt })
    ensureSecuredBookingCalendarDates()
    if (!wasAlreadyPaid) {
      sendInvoicePaidNotification(invoiceId, paidAt).catch((err) => {
        logError('SMTP', 'Failed to send invoice paid notification email', err)
      })
    }
  } catch (e) {
    logError('API', 'Failed to update invoice after payment', e)
  }
}

// Security headers (help prevent XSS, clickjacking, MIME sniffing)
// /embed/* is loaded in iframes on aurorasonnet.com — SAMEORIGIN would block that (different origin).
const embedFrameAncestors = [
  "'self'",
  'https://aurorasonnet.com',
  'https://www.aurorasonnet.com',
  ...(process.env.EMBED_FRAME_ANCESTORS || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean),
]
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const pathOnly = (req.path || '').split('?')[0]
  if (pathOnly.startsWith('/embed/')) {
    res.setHeader('Content-Security-Policy', `frame-ancestors ${embedFrameAncestors.join(' ')}`)
  } else {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  }
  res.setHeader('X-XSS-Protection', '1; mode=block')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})

// CORS: allow Vite dev, optional frontend origin, aurorasonnet.com (embed form), Render app URL, and public API endpoints from any HTTPS origin
const frontendOrigin = process.env.FRONTEND_ORIGIN
const renderExternalUrl = (process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/$/, '')
const allowedOrigins = [
  frontendOrigin,
  renderExternalUrl,
  'https://aurorasonnet.com',
  'https://www.aurorasonnet.com',
  'https://aurora-sonnet-1.onrender.com',
].filter(Boolean)
const publicEndpoints = ['/api/state', '/api/inquiry', '/api/music-selection', '/api/partner-referrals', '/api/partner-portal/request-link']
const clientBulkEndpoints = ['/api/clients/delete-all', '/api/clients/restore-all']
const desktopSyncEndpoints = ['/api/proposals/sync-for-accept', '/api/proposals', '/api/short-links']
app.use((req, res, next) => {
  const origin = req.headers.origin
  if (req.path === '/api/dj/inquiry') {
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
    return next()
  }
  const isStateGet = req.method === 'GET' && req.path === '/api/state'
  const isReferralPartnerPublic =
    (req.method === 'POST' && (req.path === '/api/referral-partners/apply' || req.path === '/api/referral-partners/refer-couple')) ||
    (req.method === 'GET' && req.path.startsWith('/api/referral-partners/by-token/'))
  const isPublicEndpoint =
    isReferralPartnerPublic || publicEndpoints.some((p) => req.path === p || req.path.startsWith(p + '?'))
  const isClientBulk = req.method === 'POST' && clientBulkEndpoints.includes(req.path)
  const isDesktopSync = desktopSyncEndpoints.some((p) => req.path === p || req.path.startsWith(p + '/'))
  const allow =
    (origin && (origin.includes('localhost') || origin.includes('127.0.0.1'))) ||
    (origin && allowedOrigins.includes(origin)) ||
    // Allow any HTTPS origin for public endpoints so the form can live on any site
    (origin && origin.startsWith('https://') && (isStateGet || isPublicEndpoint))
  if (allow) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
  } else if ((isStateGet || isDesktopSync) && (!origin || origin === 'null' || origin === 'file://' || !origin.startsWith('https://'))) {
    res.setHeader('Access-Control-Allow-Origin', '*')
  } else if (isClientBulk && (!origin || origin === 'null' || origin === 'file://')) {
    res.setHeader('Access-Control-Allow-Origin', '*')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept')
  if (req.method === 'OPTIONS') return res.sendStatus(200)
  next()
})

// Rate limiting: prevent abuse of public endpoints (inquiry form spam, /api/state scraping)
const rateLimitWindowMs = 60 * 1000
const rateLimitMaxInquiry = 15
const rateLimitMaxState = 60
const rateLimitMaxPartnerReferral = 12
const rateLimitInquiry = new Map()
const rateLimitState = new Map()
const rateLimitPartnerReferral = new Map()
function getClientKey(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown'
}
function cleanupRateLimit(map, windowMs) {
  const now = Date.now()
  for (const [key, data] of map.entries()) {
    if (now - data.start > windowMs) map.delete(key)
  }
}
app.use('/api/inquiry', (req, res, next) => {
  if (req.method === 'POST') {
    console.log('[INQUIRY-HIT] POST /api/inquiry reached this server (rate-limit middleware)', {
      ip: getClientKey(req),
      origin: req.headers.origin || null,
      ua: (req.headers['user-agent'] || '').slice(0, 80) || null,
    })
  }
  cleanupRateLimit(rateLimitInquiry, rateLimitWindowMs)
  const key = getClientKey(req)
  const data = rateLimitInquiry.get(key) || { count: 0, start: Date.now() }
  data.count++
  rateLimitInquiry.set(key, data)
  if (data.count > rateLimitMaxInquiry) {
    console.warn('[INQUIRY-HIT] rate limit 429 — too many POSTs from this IP', { ip: key })
    return res.status(429).json({ error: 'Too many requests. Please try again later.' })
  }
  next()
})
app.use('/api/state', (req, res, next) => {
  // The admin app re-reads state after every edit/delete; requireAuth still rejects forged cookies.
  if (/(?:^|;\s*)aurora_sid=/.test(req.headers.cookie || '')) return next()
  cleanupRateLimit(rateLimitState, rateLimitWindowMs)
  const key = getClientKey(req)
  const data = rateLimitState.get(key) || { count: 0, start: Date.now() }
  data.count++
  rateLimitState.set(key, data)
  if (data.count > rateLimitMaxState) {
    return res.status(429).json({ error: 'Too many requests.' })
  }
  next()
})

const rateLimitMaxReferralPartner = 12
const rateLimitReferralPartner = new Map()
app.use('/api/referral-partners', (req, res, next) => {
  cleanupRateLimit(rateLimitReferralPartner, rateLimitWindowMs)
  const key = getClientKey(req)
  const data = rateLimitReferralPartner.get(key) || { count: 0, start: Date.now() }
  data.count++
  rateLimitReferralPartner.set(key, data)
  if (data.count > rateLimitMaxReferralPartner) {
    return res.status(429).json({ error: 'Too many submissions. Please try again later.' })
  }
  next()
})

app.use('/api/partner-referrals', (req, res, next) => {
  if (req.method !== 'POST') return next()
  cleanupRateLimit(rateLimitPartnerReferral, rateLimitWindowMs)
  const key = getClientKey(req)
  const data = rateLimitPartnerReferral.get(key) || { count: 0, start: Date.now() }
  data.count++
  rateLimitPartnerReferral.set(key, data)
  if (data.count > rateLimitMaxPartnerReferral) {
    return res.status(429).json({ error: 'Too many submissions. Please try again later.' })
  }
  next()
})

// Partnership outreach send-email has no server-side auth (same as the rest of this CRM's API), and unlike
// the read/write data routes it can send real mail through the business's SMTP account — so it gets its own,
// stricter cap on top of the existing per-contact double-send guard, to bound damage if the endpoint is ever
// hit directly (not through the app UI) by something other than the business owner.
const rateLimitWindowMsHour = 60 * 60 * 1000
const rateLimitMaxOutreachEmailPerHour = 40
const rateLimitOutreachEmail = new Map()
app.use('/api/partnership-contacts/:id/send-email', (req, res, next) => {
  if (req.method !== 'POST') return next()
  cleanupRateLimit(rateLimitOutreachEmail, rateLimitWindowMsHour)
  const key = getClientKey(req)
  const data = rateLimitOutreachEmail.get(key) || { count: 0, start: Date.now() }
  data.count++
  rateLimitOutreachEmail.set(key, data)
  if (data.count > rateLimitMaxOutreachEmailPerHour) {
    return res.status(429).json({ error: 'Too many outreach emails sent recently from this connection. Please wait before sending more.' })
  }
  next()
})

// Webhook must get raw body for Stripe signature verification (register before express.json)
app.post(
  '/api/stripe-webhook',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    if (!stripe) return res.status(503).send('Stripe not configured')
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
    if (!webhookSecret) {
      return res.status(503).send('Webhook secret not configured')
    }
    const sig = req.headers['stripe-signature']
    let event
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret)
    } catch (err) {
      logError('Stripe', 'Webhook signature verification failed', err)
      return res.status(400).send(`Webhook signature verification failed: ${err.message}`)
    }
    try {
      if (event.type === 'checkout.session.completed') {
        const session = event.data.object
        const invoiceId = session.metadata?.invoiceId
        if (invoiceId) {
          const paidAt = new Date().toISOString().slice(0, 10)
          writePayment(invoiceId, paidAt)
        }
      }
      res.json({ received: true })
    } catch (err) {
      logError('Stripe', 'Webhook handler error', err)
      res.status(500).json({ error: err.message || 'Webhook processing failed' })
    }
  }
)

// Large limit so PDF template uploads (base64) don't get 413
app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ extended: true }))

const adminSession = createSessionMiddleware()
const partnerSession = createPartnerSessionMiddleware()
const isPartnerPortalPath = (p) => p === '/partner' || p.startsWith('/partner/') || p.startsWith('/api/partner-portal/')
app.use((req, res, next) => (isPartnerPortalPath(req.path) ? partnerSession : adminSession)(req, res, next))
app.use(loginRateLimitMiddleware)
app.use(requireAuth)
registerAuthRoutes(app)

// --- Inquiry (single handler: JSON for app, optional redirect when _next provided) ---
const PACKAGE_PRICES = {
  'signature-aria': 1850,
  'aria-plus': 2450,
  'grand-atelier': 3250,
  'signature-aria-duo': 3650,
  'aria-plus-duo': 4250,
  'grand-atelier-duo': 5250,
}

const PACKAGE_LABELS = {
  'signature-aria': 'Signature Aria',
  'aria-plus': 'Aria +',
  'grand-atelier': 'Grand Atelier',
  'signature-aria-duo': 'Signature Aria Duo',
  'aria-plus-duo': 'Aria + Duo',
  'grand-atelier-duo': 'Grand Atelier Duo',
}

function getPackageLabel(packageType) {
  return PACKAGE_LABELS[packageType] || packageType || ''
}

const REQUESTED_ARTIST_LABELS = {
  'dr-stephanie-susberich': 'Dr. Stephanie Susberich',
  'blake-friedman': 'Blake Friedman',
  aja: 'Aja',
  carina: 'Carina',
  'eli-liv': 'Eli & Liv',
  olice: 'Olice',
  'riley-richard': 'Riley',
  sydney: 'Sydney',
  'garrett-tamara': 'Garrett & Tamara',
}

function getRequestedArtistLabel(id) {
  if (!id || typeof id !== 'string' || !String(id).trim()) return ''
  return REQUESTED_ARTIST_LABELS[id] || id
}

function getProposalPackageLabel(proposal, project) {
  return (
    String(proposal?.customPackageName || '').trim() ||
    getPackageLabel(project?.packageType) ||
    String(project?.title || proposal?.title || '').trim()
  )
}

function parseAcceptedEnhancements(raw) {
  if (!raw) return []
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((item) => ({
        label: String(item?.label || '').trim(),
        amount: Number(item?.amount) || 0,
      }))
      .filter((item) => item.label && item.amount > 0)
  } catch {
    return []
  }
}

/** Full package line for PDF: base experience label + accepted add-on labels. */
function combinePackageExperienceAndEnhancements(packageExperienceName, enhancements) {
  const part = (enhancements || []).map((e) => e.label).join('; ')
  if (!part) return packageExperienceName || ''
  return packageExperienceName ? `${packageExperienceName} — ${part}` : part
}

/**
 * Canonical snapshot at proposal acceptance — one object for pre-generated contract PDF + deposit invoice.
 * Fields: proposal (customPackageName, clientName, title, acceptedEnhancements, value after accept),
 * project (venue, weddingDate, requestedArtist, packageType act id, clientName/title fallbacks),
 * client (email, phone).
 */
function buildAcceptedCommercialSnapshot(proposal, project, client, approvedTotalValue) {
  const enhancements = parseAcceptedEnhancements(proposal?.acceptedEnhancements)
  const packageExperienceName = getProposalPackageLabel(proposal, project) || ''
  const packageTypeFull = combinePackageExperienceAndEnhancements(packageExperienceName, enhancements)
  const eventTitle = (proposal.title || '').trim() || project.title || ''
  const clientName = (proposal.clientName || '').trim() || project.clientName || ''
  const clientEmail = (client?.email || '').trim()
  return {
    approvedTotalValue: Number(approvedTotalValue) || 0,
    acceptedEnhancements: enhancements,
    packageExperienceName,
    packageTypeFull,
    clientName,
    clientEmail,
    clientPhone: client?.phone || '',
    venue: project.venue ?? null,
    eventDate: project.weddingDate || '',
    requestedArtistId: project.requestedArtist ?? null,
    requestedArtistLabel: getRequestedArtistLabel(project.requestedArtist),
    actType: project.packageType ?? null,
    eventTitle,
  }
}

function buildDepositInvoiceLineItemsFromSnapshot(snapshot) {
  const packageLabel = snapshot.packageExperienceName || 'Performance package'
  const enhancements = snapshot.acceptedEnhancements || []
  const finalValue = snapshot.approvedTotalValue
  const enhancementTotal = enhancements.reduce((sum, item) => sum + item.amount, 0)
  const baseTotal = Math.max(0, Number(finalValue) - enhancementTotal)
  const sourceItems = [
    { description: packageLabel, amount: baseTotal },
    ...enhancements.map((item) => ({ description: item.label, amount: item.amount })),
  ].filter((item) => item.amount > 0)
  if (sourceItems.length === 0) {
    sourceItems.push({ description: packageLabel, amount: Number(finalValue) || 0 })
  }
  const depositTarget = Math.round((Number(finalValue) || 0) * 0.5)
  const lineItems = sourceItems.map((item) => ({
    description: `Retainer (50%) — ${item.description}`,
    quantity: 1,
    unitPrice: Math.round(item.amount * 0.5),
  }))
  const currentTotal = lineItems.reduce((sum, item) => sum + item.unitPrice, 0)
  const diff = depositTarget - currentTotal
  if (diff !== 0 && lineItems.length > 0) {
    lineItems[0].unitPrice += diff
  }
  return lineItems
}

/** Act Type / package line on contract PDF: base experience + accepted add-ons (sax, piano, etc.). */
function contractPackageTypeForPdf(proposal, project, override) {
  const base =
    override?.packageType != null && String(override.packageType).trim() !== ''
      ? String(override.packageType).trim()
      : getProposalPackageLabel(proposal, project) || ''
  const enh = parseAcceptedEnhancements(proposal?.acceptedEnhancements)
  return combinePackageExperienceAndEnhancements(base, enh)
}

function buildDepositInvoiceLineItems(proposal, project, finalValue) {
  const packageLabel = getProposalPackageLabel(proposal, project) || 'Performance package'
  const enhancements = parseAcceptedEnhancements(proposal?.acceptedEnhancements)
  const enhancementTotal = enhancements.reduce((sum, item) => sum + item.amount, 0)
  const baseTotal = Math.max(0, Number(finalValue) - enhancementTotal)
  const sourceItems = [
    { description: packageLabel, amount: baseTotal },
    ...enhancements.map((item) => ({ description: item.label, amount: item.amount })),
  ].filter((item) => item.amount > 0)
  if (sourceItems.length === 0) {
    sourceItems.push({ description: packageLabel, amount: Number(finalValue) || 0 })
  }

  const depositTarget = Math.round((Number(finalValue) || 0) * 0.5)
  const lineItems = sourceItems.map((item) => ({
    description: `Retainer (50%) — ${item.description}`,
    quantity: 1,
    unitPrice: Math.round(item.amount * 0.5),
  }))
  const currentTotal = lineItems.reduce((sum, item) => sum + item.unitPrice, 0)
  const diff = depositTarget - currentTotal
  if (diff !== 0 && lineItems.length > 0) {
    lineItems[0].unitPrice += diff
  }
  return lineItems
}

function buildBalanceInvoiceLineItems(proposal, project, finalValue, depositAmount) {
  const packageLabel = getProposalPackageLabel(proposal, project) || 'Performance package'
  const enhancements = parseAcceptedEnhancements(proposal?.acceptedEnhancements)
  const enhancementTotal = enhancements.reduce((sum, item) => sum + item.amount, 0)
  const baseTotal = Math.max(0, Number(finalValue) - enhancementTotal)
  const sourceItems = [
    { description: packageLabel, amount: baseTotal },
    ...enhancements.map((item) => ({ description: item.label, amount: item.amount })),
  ].filter((item) => item.amount > 0)
  if (sourceItems.length === 0) {
    sourceItems.push({ description: packageLabel, amount: Number(finalValue) || 0 })
  }

  const balanceTarget = Math.max(0, Math.round((Number(finalValue) || 0) - (Number(depositAmount) || 0)))
  const lineItems = sourceItems.map((item) => ({
    description: `Final balance — ${item.description}`,
    quantity: 1,
    unitPrice: Math.max(0, item.amount - Math.round(item.amount * 0.5)),
  }))
  const currentTotal = lineItems.reduce((sum, item) => sum + item.unitPrice, 0)
  const diff = balanceTarget - currentTotal
  if (diff !== 0 && lineItems.length > 0) {
    lineItems[0].unitPrice += diff
  }
  return lineItems
}

function daysBetweenIso(a, b) {
  const aDate = new Date(a)
  const bDate = new Date(b)
  if (Number.isNaN(aDate.getTime()) || Number.isNaN(bDate.getTime())) return NaN
  return Math.round((bDate.getTime() - aDate.getTime()) / (24 * 60 * 60 * 1000))
}

function shiftIsoDate(dateStr, days) {
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

function reminderAtForDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return null
  return `${dateStr}T12:00:00.000Z`
}

function mergeContractTemplateHtml(html, data) {
  const replacements = {
    client_name: data.clientName,
    client_email: data.clientEmail || '',
    client_phone: data.clientPhone || '',
    wedding_date: data.weddingDate || '',
    venue: data.venue || '',
    package_type: data.packageType || '',
    performance_fee: `$${Number(data.value || 0).toLocaleString()}`,
    project_title: data.title || '',
    requested_artist: data.requestedArtist || '',
    signature_client: '',
    signature_vendor: '',
  }
  let out = String(html || '')
  for (const [key, value] of Object.entries(replacements)) {
    out = out.split(`{{${key}}}`).join(value)
  }
  return out
}

function htmlToPlainText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function wrapTextLines(text, maxChars = 90) {
  const out = []
  const paragraphs = String(text || '').split('\n')
  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim()
    if (!trimmed) {
      out.push('')
      continue
    }
    const words = trimmed.split(/\s+/)
    let line = ''
    for (const word of words) {
      const next = line ? `${line} ${word}` : word
      if (next.length > maxChars) {
        if (line) out.push(line)
        line = word
      } else {
        line = next
      }
    }
    if (line) out.push(line)
  }
  return out
}

const SIGNATURE_LINE_PATTERN = /(?:Signature\s*:|\b(?:Artist|Agency|Client)\s+Signature):?\s*$/i
function createPdfFromEditorTemplate(contentHtml, mergeData) {
  const mergedHtml = mergeContractTemplateHtml(contentHtml, mergeData)
  const text = htmlToPlainText(mergedHtml)
  let lines = wrapTextLines(text, 92)
  const hasClientSigLine = lines.some((l) => /\b(Client|Artist)\s+Signature\s*:?\s*$/i.test(l))
  const hasAgencySigLine = lines.some((l) => /\bAgency\s+Signature\s*:?\s*$/i.test(l))
  if (!hasClientSigLine || !hasAgencySigLine) {
    lines = [...lines, '', 'Signatures', 'Client Signature:', '', '', '', 'Agency Signature:', '']
  }
  const signaturePositions = { client: null, vendor: null }
  const allMatches = []

  return (async () => {
    const pdf = await PDFDocument.create()
    const font = await pdf.embedStandardFont(StandardFonts.Helvetica)
    const fontSize = 11
    const lineHeight = 16
    const margin = 50
    const pageWidth = 595
    const pageHeight = 842
    let page = pdf.addPage([pageWidth, pageHeight])
    let pageIndex = 0
    let y = pageHeight - margin
    const pages = [page]

    for (const line of lines) {
      if (y < margin) {
        page = pdf.addPage([pageWidth, pageHeight])
        pages.push(page)
        pageIndex++
        y = pageHeight - margin
      }
      if (line) {
        const isSignatureLine = SIGNATURE_LINE_PATTERN.test(line)
        const isVendorLine = /\b(?:Agency|Vendor)\s+Signature:?\s*$/i.test(line)
        if (isSignatureLine) {
          allMatches.push({ page: pageIndex, y, isVendor: isVendorLine })
        }
        page.drawText(line, {
          x: margin,
          y,
          size: fontSize,
          font,
          color: rgb(0, 0, 0),
          maxWidth: pageWidth - margin * 2,
        })
      }
      y -= lineHeight
    }

    const vendorMatches = allMatches.filter((m) => m.isVendor)
    const clientMatches = allMatches.filter((m) => !m.isVendor)
    signaturePositions.vendor = vendorMatches.length > 0 ? { page: vendorMatches[vendorMatches.length - 1].page, y: vendorMatches[vendorMatches.length - 1].y } : null
    signaturePositions.client = clientMatches.length > 0 ? { page: clientMatches[clientMatches.length - 1].page, y: clientMatches[clientMatches.length - 1].y } : null
    const buffer = Buffer.from(await pdf.save())
    return { buffer, signaturePositions }
  })()
}

async function createContractPdfFromTemplate(template, proposal, project, client, override) {
  if (!template) return null
  const packageTypeMerged =
    override?.mergePackageTypeAsFinal && override?.packageType != null && String(override.packageType).trim() !== ''
      ? String(override.packageType).trim()
      : contractPackageTypeForPdf(proposal, project, override)
  const mergeData = {
    clientName: override?.clientName || client?.name || project?.clientName || proposal?.clientName || '',
    weddingDate: override?.weddingDate || project?.weddingDate || '',
    venue: override?.venue ?? project?.venue ?? '',
    packageType: packageTypeMerged,
    value: override?.value ?? project?.value ?? proposal?.value ?? 0,
    title: override?.title || project?.title || proposal?.title || '',
    clientEmail: override?.clientEmail || client?.email || '',
    clientPhone:
      override && Object.prototype.hasOwnProperty.call(override, 'clientPhone')
        ? String(override.clientPhone || '')
        : client?.phone || '',
    requestedArtist:
      override && Object.prototype.hasOwnProperty.call(override, 'requestedArtist')
        ? String(override.requestedArtist || '')
        : getRequestedArtistLabel(project?.requestedArtist),
  }
  if (template.contentHtml) {
    return createPdfFromEditorTemplate(template.contentHtml, mergeData)
  }
  if (template.fileName) {
    const templatePath = join(TEMPLATES_CONTRACTS_DIR, template.fileName)
    if (existsSync(templatePath)) {
      return { buffer: readFileSync(templatePath), signaturePositions: null }
    }
  }
  return null
}

/** Disambiguate multiple proposals per project: prefer contract.proposalId, else newest accepted (sentAt), else any proposal for project. */
function pickProposalForContract(state, projectId, contract) {
  const proposals = state.proposals || []
  const pid = contract?.proposalId
  if (pid) {
    const linked = proposals.find((p) => p.id === pid)
    if (linked && linked.projectId === projectId) return linked
  }
  const accepted = proposals.filter((p) => p.projectId === projectId && p.status === 'accepted')
  if (accepted.length === 1) return accepted[0]
  if (accepted.length > 1) {
    return accepted.sort((a, b) => {
      const ta = a.sentAt ? Date.parse(a.sentAt) : 0
      const tb = b.sentAt ? Date.parse(b.sentAt) : 0
      if (tb !== ta) return tb - ta
      return String(b.id).localeCompare(String(a.id))
    })[0]
  }
  return proposals.find((p) => p.projectId === projectId) || null
}

function findContractForProposalAccept(contracts, proposal) {
  const list = (contracts || []).filter((c) => c.projectId === proposal.projectId)
  return (
    list.find((c) => c.proposalId === proposal.id) ||
    list.find((c) => !c.proposalId) ||
    list[0] ||
    null
  )
}

function ensureDueFinalInvoices() {
  let state = getState()
  const today = new Date().toISOString().slice(0, 10)
  let created = 0

  for (const project of state.projects || []) {
    if (project.archivedAt) continue
    if (project.stage !== 'booked') continue
    if (!project.weddingDate) continue
    const daysUntil = daysBetweenIso(today, project.weddingDate)
    if (!Number.isFinite(daysUntil) || daysUntil < 0 || daysUntil > 30) continue

    const hasFinalInvoice = (state.invoices || []).some((inv) => inv.projectId === project.id && inv.type === 'balance')
    if (hasFinalInvoice) continue

    const depositInvoice = (state.invoices || []).find((inv) => inv.projectId === project.id && inv.type === 'deposit')
    const contract = (state.contracts || []).find((c) => c.projectId === project.id)
    const hasPaidDeposit = Boolean(depositInvoice?.paidAt || depositInvoice?.status === 'paid')
    const hasSignedContract = contract?.status === 'signed'
    if (!hasPaidDeposit || !hasSignedContract) continue

    const proposal = pickProposalForContract(state, project.id, contract)
    const client = (state.clients || []).find((c) => c.id === project.clientId)
    const totalValue = Number(project.value) || 0
    const depositAmount = depositInvoice ? Number(depositInvoice.amount) || 0 : Math.round(totalValue * 0.5)
    const balanceAmount = Math.max(0, totalValue - depositAmount)
    if (balanceAmount <= 0) continue

    createInvoice({
      id: nextId('i', state.invoices || []),
      projectId: project.id,
      clientName: project.clientName,
      clientEmail: client?.email || undefined,
      projectTitle: `${project.title} — Balance`,
      amount: balanceAmount,
      status: 'draft',
      dueDate: project.weddingDate,
      type: 'balance',
      lineItems: buildBalanceInvoiceLineItems(proposal, project, totalValue, depositAmount),
    })
    created += 1
    state = getState()
  }

  return { created }
}

function ensureSecuredBookingCalendarDates() {
  let state = getState()
  let created = 0

  for (const project of state.projects || []) {
    if (project.archivedAt) continue
    if (project.stage !== 'booked') continue
    if (!project.weddingDate) continue

    const contract = (state.contracts || []).find((c) => c.projectId === project.id)
    const depositInvoice = (state.invoices || []).find((inv) => inv.projectId === project.id && inv.type === 'deposit')
    const secured = contract?.status === 'signed' && (depositInvoice?.status === 'paid' || !!depositInvoice?.paidAt)
    if (!secured) continue

    const weddingDate = project.weddingDate
    const today = new Date().toISOString().slice(0, 10)
    const targetFinalInvoiceReminderDate = shiftIsoDate(weddingDate, -30)
    const finalInvoiceReminderDate =
      targetFinalInvoiceReminderDate && targetFinalInvoiceReminderDate < today
        ? today
        : (targetFinalInvoiceReminderDate || today)
    const existingByProject = (state.calendarReminders || []).filter((r) => r.projectId === project.id)
    const clientId = project.clientId || undefined

    const reminders = [
      {
        kind: 'wedding_day',
        date: weddingDate,
        title: `${project.title} — Wedding day`,
        notes: `${project.clientName}. Wedding date reminder.`,
        reminderAt: reminderAtForDate(weddingDate),
      },
      {
        kind: 'final_invoice',
        date: finalInvoiceReminderDate || today,
        title: `${project.title} — Send final invoice`,
        notes: 'Send the final invoice now. Final payment is due no later than 15 days before the wedding or the artist may not perform.',
        reminderAt: reminderAtForDate(finalInvoiceReminderDate || today),
      },
    ]

    for (const reminder of reminders) {
      const existing = existingByProject.find((r) =>
        reminder.kind === 'wedding_day'
          ? r.title.endsWith('— Wedding day')
          : r.title.endsWith('— Send final invoice')
      )
      if (existing) {
        if (
          existing.date !== reminder.date ||
          existing.title !== reminder.title ||
          (existing.notes || '') !== reminder.notes ||
          (existing.clientId || '') !== (clientId || '') ||
          (existing.reminderAt || '') !== (reminder.reminderAt || '')
        ) {
          updateCalendarReminder(existing.id, {
            date: reminder.date,
            title: reminder.title,
            notes: reminder.notes,
            clientId,
            reminderAt: reminder.reminderAt || undefined,
            sentAt: undefined,
          })
          state = getState()
        }
        continue
      }
      createCalendarReminder({
        id: nextId('cr', state.calendarReminders || []),
        date: reminder.date,
        title: reminder.title,
        notes: reminder.notes,
        clientId,
        projectId: project.id,
        reminderAt: reminder.reminderAt || undefined,
        createdAt: new Date().toISOString(),
      })
      created += 1
      state = getState()
    }
  }

  return { created }
}

function nextId(prefix, existing) {
  if (prefix === '') {
    const nums = existing.map((x) => parseInt(String(x.id).replace(/\D/g, ''), 10)).filter((n) => !isNaN(n))
    const max = nums.length ? Math.max(...nums, 0) : 0
    return String(max + 1)
  }
  const nums = existing.map((x) => parseInt(String(x.id).replace(/\D/g, ''), 10)).filter((n) => !isNaN(n))
  const max = nums.length ? Math.max(...nums, 0) : 0
  return `${prefix}${max + 1}`
}

// Allow redirect only to your site (prevents open-redirect attacks)
const ALLOWED_REDIRECT_ORIGINS = ['https://aurorasonnet.com', 'https://www.aurorasonnet.com']
function isAllowedRedirectUrl(url) {
  if (!url || typeof url !== 'string') return false
  try {
    const parsed = new URL(url.trim())
    return ALLOWED_REDIRECT_ORIGINS.some((origin) => parsed.origin === origin)
  } catch {
    return false
  }
}

const INQUIRY_NOTIFY_EMAIL = process.env.INQUIRY_NOTIFY_EMAIL || REMINDER_EMAIL_TO || SMTP_USER

async function sendContractSignedNotification(contractId, signedAt) {
  if (!reminderTransporter || !INQUIRY_NOTIFY_EMAIL) return
  const state = getState()
  const contract = state.contracts.find((c) => c.id === contractId)
  if (!contract) return
  const project = state.projects.find((p) => p.id === contract.projectId)
  const client = project ? state.clients.find((c) => c.id === project.clientId) : null
  const subject = `Contract signed: ${contract.title}`
  const lines = [
    'A client has signed their contract.',
    '',
    '— Contract —',
    `Event: ${contract.title}`,
    `Client: ${contract.clientName}`,
    ...(client?.email ? [`Client email: ${client.email}`] : []),
    ...(project?.weddingDate ? [`Wedding date: ${project.weddingDate}`] : []),
    ...(project?.venue ? [`Venue: ${project.venue}`] : []),
    ...(contract.packageType ? [`Package: ${contract.packageType}`] : []),
    `Signed on: ${signedAt}`,
  ]
  await reminderTransporter.sendMail({
    from: SMTP_FROM,
    to: INQUIRY_NOTIFY_EMAIL,
    subject,
    text: lines.join('\n'),
  })
}

/** When client + agency have both signed: email PDF to client and agency (separate messages, attachment each). */
async function sendFullySignedContractPdfEmails(contractId) {
  if (!reminderTransporter) return
  const state = getState()
  const contract = state.contracts.find((c) => c.id === contractId)
  if (!contract || !contract.signedAt || !contract.clientSignedAt) return
  const project = state.projects.find((p) => p.id === contract.projectId)
  const client = project ? state.clients.find((c) => c.id === project.clientId) : null
  const buf = loadContractPdfBuffer(contract, state)
  const base = (contract.title || 'contract').replace(/[^\w\- .]+/g, '').trim().slice(0, 80) || 'contract'
  const filename = `Aurora-Sonnet-Agreement-${base.replace(/\s+/g, '-')}.pdf`
  const attachments =
    buf && Buffer.isBuffer(buf) ? [{ filename, content: buf, contentType: 'application/pdf' }] : []
  const clientTo = (client?.email || '').trim()
  const agencyTo = (INQUIRY_NOTIFY_EMAIL || '').trim()
  const subject = `Your signed agreement — ${contract.title}`
  const clientText = `Thank you. Your agreement for "${contract.title}" is fully signed.\n${attachments.length ? 'A PDF copy is attached.' : 'We could not attach the PDF; reply to this email if you need a copy.'}\n\n— Aurora Sonnet`
  const agencyText = `Fully executed agreement (client and Aurora Sonnet have signed).\n\nEvent: ${contract.title}\nClient: ${contract.clientName}\n${attachments.length ? 'PDF attached for your records.' : 'Warning: PDF file was not on disk; re-export from the app if needed.'}`

  const sendOne = async (to, text) => {
    if (!to) return
    await reminderTransporter.sendMail({
      from: SMTP_FROM,
      to,
      subject,
      text,
      attachments,
    })
  }

  try {
    if (clientTo && agencyTo && clientTo.toLowerCase() === agencyTo.toLowerCase()) {
      await sendOne(clientTo, `${clientText}\n\n---\n${agencyText}`)
    } else {
      await sendOne(clientTo, clientText)
      await sendOne(agencyTo, agencyText)
    }
  } catch (err) {
    logError('SMTP', 'Failed to send fully signed contract PDF emails', err)
  }
}

async function sendInvoicePaidNotification(invoiceId, paidAt) {
  if (!reminderTransporter || !INQUIRY_NOTIFY_EMAIL) return
  const state = getState()
  const invoice = state.invoices.find((i) => i.id === invoiceId)
  if (!invoice) return
  const subject = `Invoice paid: ${invoice.projectTitle}`
  const lines = [
    'An invoice has been paid.',
    '',
    '— Invoice —',
    `Title: ${invoice.projectTitle}`,
    `Client: ${invoice.clientName}`,
    ...(invoice.clientEmail ? [`Client email: ${invoice.clientEmail}`] : []),
    `Amount: $${Number(invoice.amount || 0).toLocaleString()}`,
    ...(invoice.type ? [`Type: ${invoice.type}`] : []),
    ...(invoice.invoiceNumber ? [`Invoice number: ${invoice.invoiceNumber}`] : []),
    `Paid on: ${paidAt}`,
  ]
  await reminderTransporter.sendMail({
    from: SMTP_FROM,
    to: INQUIRY_NOTIFY_EMAIL,
    subject,
    text: lines.join('\n'),
  })
}

async function sendProposalAcceptedNotification(proposalId) {
  if (!reminderTransporter || !INQUIRY_NOTIFY_EMAIL) return
  const state = getState()
  const proposal = state.proposals.find((p) => p.id === proposalId)
  if (!proposal) return
  const project = state.projects.find((p) => p.id === proposal.projectId)
  const client = project ? state.clients.find((c) => c.id === project.clientId) : null
  const enhancements = proposal.acceptedEnhancements ? (() => { try { return JSON.parse(proposal.acceptedEnhancements) } catch { return [] } })() : []
  const subject = `Proposal accepted: ${proposal.title}`
  const lines = [
    'A client has accepted their proposal!',
    '',
    '— Proposal —',
    `Event: ${proposal.title}`,
    `Client: ${proposal.clientName}`,
    ...(client?.email ? [`Client email: ${client.email}`] : []),
    ...(project?.weddingDate ? [`Wedding date: ${project.weddingDate}`] : []),
    ...(project?.venue ? [`Venue: ${project.venue}`] : []),
    `Value: $${Number(proposal.value || 0).toLocaleString()}`,
    ...(enhancements.length > 0 ? ['', 'Enhancements:', ...enhancements.map((e) => `  • ${e.label} — $${Number(e.amount || 0).toLocaleString()}`)] : []),
    '',
    'Next steps: The contract and retainer invoice have been auto-created. The client will receive signing and payment links.',
  ]
  await reminderTransporter.sendMail({
    from: SMTP_FROM,
    to: INQUIRY_NOTIFY_EMAIL,
    subject,
    text: lines.join('\n'),
  })
  console.log('[SMTP] Proposal accepted notification sent for', proposalId)
}

async function sendInquiryNotification(payload) {
  console.log('[AGENCY-EMAIL] sendInquiryNotification invoked', {
    hasTransporter: Boolean(reminderTransporter),
    hasNotifyTo: Boolean(INQUIRY_NOTIFY_EMAIL),
  })
  if (!reminderTransporter || !INQUIRY_NOTIFY_EMAIL) {
    console.log('[AGENCY-EMAIL] skipped: SMTP not configured or INQUIRY_NOTIFY_EMAIL missing')
    return
  }
  const {
    name,
    email,
    phone,
    title,
    isGeneral,
    weddingDate,
    venue,
    packageId,
    message,
    requestedArtist,
    performanceMoment,
  } = payload
  const typeLabel = isGeneral ? 'General contact' : 'Artist / wedding inquiry'
  const subject = `New inquiry: ${name} — ${typeLabel}`
  const lines = [
    `You received a new ${typeLabel}.`,
    '',
    '— Contact —',
    `Name: ${name}`,
    `Email: ${email}`,
    ...(phone ? [`Phone: ${phone}`] : []),
    '',
    '— Details —',
    `Inquiry type: ${title}`,
    ...(weddingDate ? [`Wedding/event date: ${weddingDate}`] : []),
    ...(venue ? [`Venue: ${venue}`] : []),
    ...(packageId ? [`Package: ${packageId}`] : []),
    ...(requestedArtist ? [`Requested artist: ${requestedArtist}`] : []),
    ...(performanceMoment ? ['', '— Performance moments —', performanceMoment] : []),
    ...(message ? ['', '— Message —', message] : []),
  ]
  const text = lines.join('\n')
  try {
    await reminderTransporter.sendMail({
      from: SMTP_FROM,
      to: INQUIRY_NOTIFY_EMAIL,
      subject,
      text,
    })
    console.log('[AGENCY-EMAIL] sendMail OK — inquiry notification sent to', INQUIRY_NOTIFY_EMAIL)
  } catch (err) {
    console.error('[AGENCY-EMAIL] sendMail failed', { message: err && err.message, response: err && err.response })
    logError('SMTP', 'Failed to send inquiry notification email', err)
  }
}

/** Partner-facing confirmation — same From + logging pattern as sendInquiryClientConfirmation (smtpFromAddress, not raw SMTP_FROM). */
async function sendPartnerReferralPartnerConfirmation(partnerEmail, data) {
  const mailFrom = smtpFromAddress()
  console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] sendPartnerReferralPartnerConfirmation invoked', {
    hasTransporter: Boolean(reminderTransporter),
    partnerEmailLen: partnerEmail != null ? String(partnerEmail).length : 0,
    mailFromLen: mailFrom.length,
  })
  if (!reminderTransporter) {
    console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] skipped: no reminderTransporter (check SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS)')
    return
  }
  if (!mailFrom) {
    console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] skipped: no From address (set SMTP_FROM or SMTP_USER)')
    return
  }
  const to = String(partnerEmail || '').trim()
  if (!to) {
    console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] skipped: partner email empty after trim')
    return
  }
  const ref = String(data.referralReference || '').trim() || '—'
  const clientName = String(data.clientName || '').trim() || 'your referred client'
  const first = inquiryFirstNameFromFullName(data.partnerName)
  const greeting = first ? `Dear ${first},` : 'Hello,'
  if (data.partnerNotice) {
    const noticeText = [
      greeting,
      '',
      String(data.partnerNotice),
      '',
      'Warmly,',
      'Lisa Dubocquet',
      'Aurora Sonnet LLC',
      'aurorasonnet.com',
    ].join('\n')
    console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] sendMail attempt', { from: mailFrom, to, uncredited: true })
    try {
      const info = await reminderTransporter.sendMail({
        from: mailFrom,
        to,
        subject: 'We received your referral',
        text: noticeText,
      })
      console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] sendMail resolved', {
        to,
        uncredited: true,
        messageId: info && info.messageId,
        response: info && info.response,
        accepted: info && info.accepted,
        rejected: info && info.rejected,
      })
    } catch (err) {
      console.error('[PARTNER-REFERRAL-PARTNER-EMAIL] sendMail threw', {
        to,
        responseCode: err && err.responseCode,
        response: err && err.response,
        command: err && err.command,
        message: err && err.message,
      })
      logError('SMTP', 'Failed to send partner referral confirmation email', err)
    }
    return
  }
  const eventDateTrim = data.eventDate ? String(data.eventDate).trim() : ''
  const subject = `We received your referral — ${ref}`
  const lines = [
    greeting,
    '',
    data.source === 'partner_link'
      ? `Good news: ${clientName} contacted Aurora Sonnet through your partner link, and the referral has been credited to you. Thank you for recommending us.`
      : `Thank you for referring ${clientName} to Aurora Sonnet. We have received your referral and are grateful for your trust in us.`,
    '',
    `Your referral reference number is ${ref}. Please keep it for your records when corresponding with our team.`,
  ]
  if (eventDateTrim) {
    lines.push('', `We've recorded the event date you shared: ${eventDateTrim}.`)
  }
  lines.push(
    '',
    'Aurora Sonnet will follow up with the client directly to explore how we can serve their celebration.',
    '',
    'Please note: referral fees apply to confirmed bookings only, in line with our partner arrangements.',
    '',
    'Warmly,',
    'Lisa Dubocquet',
    'Aurora Sonnet LLC',
    'aurorasonnet.com',
  )
  const text = lines.join('\n')
  console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] sendMail attempt', { from: mailFrom, to })
  try {
    const info = await reminderTransporter.sendMail({
      from: mailFrom,
      to,
      subject,
      text,
    })
    console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] sendMail resolved', {
      to,
      referralReference: ref,
      messageId: info && info.messageId,
      response: info && info.response,
      accepted: info && info.accepted,
      rejected: info && info.rejected,
    })
    if (info && Array.isArray(info.rejected) && info.rejected.length > 0) {
      console.error('[PARTNER-REFERRAL-PARTNER-EMAIL] server rejected recipient(s)', info.rejected)
    }
  } catch (err) {
    const code = err && err.responseCode
    const resp = err && err.response
    console.error('[PARTNER-REFERRAL-PARTNER-EMAIL] sendMail threw', {
      to,
      responseCode: code,
      response: resp,
      command: err && err.command,
      message: err && err.message,
    })
    logError('SMTP', 'Failed to send partner referral confirmation email', err)
  }
}

async function sendPublicPartnerLinkEmail(to, data) {
  const mailFrom = smtpFromAddress()
  if (!reminderTransporter || !mailFrom) return
  const recipient = String(to || '').trim()
  if (!recipient || !data?.referralLink) return
  const first = inquiryFirstNameFromFullName(data.partnerName)
  const greeting = first ? `Dear ${first},` : 'Hello,'
  const text = [
    greeting,
    '',
    data.signedPdf
      ? 'Welcome to the Aurora Sonnet referral partner program. Your Partner Referral Agreement is signed and your partnership is active. A copy of your signed agreement is attached for your records.'
      : 'Here is your Aurora Sonnet partner link, as requested.',
    '',
    'Your partner link:',
    data.referralLink,
    '',
    'Share this link with couples. When they contact Aurora Sonnet through it, the referral is credited to you automatically. You do not need to submit each couple yourself.',
    '',
    ...(data.portalLink
      ? [
          'Access Your Partner Portal (track your referrals and earnings):',
          data.portalLink,
          '',
          'This sign-in link works once and expires in 72 hours. Afterwards, use Partner Login on aurorasonnet.com.',
          '',
        ]
      : []),
    'Warmly,',
    'Lisa Dubocquet',
    'Aurora Sonnet LLC',
    'aurorasonnet.com',
  ].join('\n')
  await reminderTransporter.sendMail({
    from: mailFrom,
    to: recipient,
    subject: data.signedPdf ? 'Welcome to the Aurora Sonnet partner program' : 'Your Aurora Sonnet partner link',
    text,
    ...(data.signedPdf
      ? { attachments: [{ filename: 'Aurora-Sonnet-Partner-Referral-Agreement-signed.pdf', content: data.signedPdf, contentType: 'application/pdf' }] }
      : {}),
  })
}

/** One partner email for Refer a Couple: account link, plus the couple result. Not sent in addition to the welcome email. */
async function sendReferCouplePartnerEmail(to, data) {
  const mailFrom = smtpFromAddress()
  if (!reminderTransporter || !mailFrom) return
  const recipient = String(to || '').trim()
  if (!recipient || !data?.referralLink) return
  const first = inquiryFirstNameFromFullName(data.partnerName)
  const greeting = first ? `Dear ${first},` : 'Hello,'
  const clientName = String(data.clientName || '').trim() || 'the couple'
  const ref = String(data.referralReference || '').trim()
  const lines = [greeting, '']
  if (!data.reused) {
    lines.push(
      'Welcome to the Aurora Sonnet referral partner program. Your Partner Referral Agreement is signed and your partnership is active. A copy of your signed agreement is attached for your records.',
      ''
    )
  }
  lines.push(
    'Your partner link:',
    data.referralLink,
    '',
    'Share this link with couples. When they contact Aurora Sonnet through it, the referral is credited to you automatically.'
  )
  if (data.portalLink) {
    lines.push(
      '',
      'Access Your Partner Portal (track your referrals and earnings):',
      data.portalLink,
      '',
      'This sign-in link works once and expires in 72 hours. Afterwards, use Partner Login on aurorasonnet.com.'
    )
  } else if (data.reused) {
    lines.push('', 'To review your referrals, use Partner Login on aurorasonnet.com.')
  }
  lines.push('')
  if (data.partnerNotice) {
    lines.push(String(data.partnerNotice))
  } else if (ref) {
    lines.push(`We received your referral for ${clientName}. Your referral reference number is ${ref}.`)
  }
  lines.push('', 'Warmly,', 'Lisa Dubocquet', 'Aurora Sonnet LLC', 'aurorasonnet.com')
  await reminderTransporter.sendMail({
    from: mailFrom,
    to: recipient,
    subject: data.reused ? (ref ? `We received your referral — ${ref}` : 'We received your referral') : 'Welcome to the Aurora Sonnet partner program',
    text: lines.join('\n'),
    ...(!data.reused && data.signedPdf
      ? { attachments: [{ filename: 'Aurora-Sonnet-Partner-Referral-Agreement-signed.pdf', content: data.signedPdf, contentType: 'application/pdf' }] }
      : {}),
  })
}

/** Agency notification when someone signs the public Partner Referral Agreement on the website. */
async function sendPublicPartnerAgencyNotification(data) {
  if (!reminderTransporter || !INQUIRY_NOTIFY_EMAIL) return
  const lines = [
    'A new referral partner signed the Partner Referral Agreement on the website. The partnership is active.',
    '',
    '— Partner —',
    `Name: ${data.partnerName}`,
    `Email: ${data.partnerEmail}`,
    ...(data.partnerPhone ? [`Phone: ${data.partnerPhone}`] : []),
    `Business / company: ${data.companyName}`,
    ...(data.businessType ? [`Type of business: ${data.businessType}`] : []),
    '',
    `Partner link: ${data.referralLink}`,
    `Partnership ID (internal): ${data.partnershipId}`,
    '',
    'The signed agreement is attached and saved under Partner Referrals in the app.',
  ]
  await reminderTransporter.sendMail({
    from: SMTP_FROM,
    to: INQUIRY_NOTIFY_EMAIL,
    subject: `New referral partner: ${data.partnerName} — ${data.companyName}`,
    text: lines.join('\n'),
    ...(data.signedPdf
      ? { attachments: [{ filename: `Partner-Referral-Agreement-${String(data.companyName || 'partner').replace(/[^A-Za-z0-9]+/g, '-')}-signed.pdf`, content: data.signedPdf, contentType: 'application/pdf' }] }
      : {}),
  })
}

/** Agency notification when a partner submits the website referral form (same SMTP / INQUIRY_NOTIFY_EMAIL as inquiries). */
async function sendPartnerReferralAgencyNotification(referralId, data) {
  if (!reminderTransporter || !INQUIRY_NOTIFY_EMAIL) {
    console.log('[PARTNER-REFERRAL-EMAIL] skipped: SMTP not configured or INQUIRY_NOTIFY_EMAIL missing')
    return
  }
  const ref = String(data.referralReference || '').trim() || '—'
  const uncredited = Boolean(data.partnerNotice)
  const subject = uncredited
    ? `Partner submission not credited: ${data.partnerName} → ${data.clientName}`
    : ref !== '—'
      ? `New partner referral — Referral Reference: ${ref}`
      : `New partner referral: ${data.partnerName} → ${data.clientName}`
  const lines = [
    uncredited
      ? 'A Refer a Couple submission was saved. Referral credit was not applied.'
      : data.source === 'partner_link'
        ? 'A client inquired through a partner referral link. The referral was attributed to the partner automatically.'
        : 'A new partner referral was submitted via the website form.',
    ...(uncredited ? ['', data.partnerNotice] : []),
    '',
    `Referral Reference: ${ref}`,
    ...(data.termsLabel ? [`Terms: ${data.termsLabel}`] : []),
    '',
    `Record ID (internal): ${referralId}`,
    '',
    '— Partner —',
    `Name: ${data.partnerName}`,
    ...(data.partnerEmail ? [`Email: ${data.partnerEmail}`] : []),
    ...(data.companyName ? [`Company: ${data.companyName}`] : []),
    '',
    '— Referred client —',
    `Name: ${data.clientName}`,
    `Email: ${data.clientEmail}`,
    ...(data.clientPhone ? [`Phone: ${data.clientPhone}`] : []),
    ...(data.eventDate ? [`Event date: ${data.eventDate}`] : []),
    ...(data.eventLocation ? [`Event location: ${data.eventLocation}`] : []),
    ...(data.notes ? ['', '— Notes —', data.notes] : []),
  ]
  try {
    await reminderTransporter.sendMail({
      from: SMTP_FROM,
      to: INQUIRY_NOTIFY_EMAIL,
      subject,
      text: lines.join('\n'),
    })
    console.log('[PARTNER-REFERRAL-EMAIL] agency notification sent to', INQUIRY_NOTIFY_EMAIL)
  } catch (err) {
    console.error('[PARTNER-REFERRAL-EMAIL] sendMail failed', { message: err && err.message, response: err && err.response })
    logError('SMTP', 'Failed to send partner referral notification email', err)
  }
}

/** First word of full name for greeting; empty if missing. */
function inquiryFirstNameFromFullName(fullName) {
  const s = String(fullName || '').trim()
  if (!s) return ''
  return (s.split(/\s+/)[0] || '').trim()
}

/** Same rules as ClientDetail.tsx `songLines` / `splitSpecialRequest` so email matches CRM display. */
function musicSelectionSplitSpecialRequestLine(line) {
  const marker = /Special requests:/i
  const m = line.match(marker)
  if (!m || m.index == null) return [line]
  const i = m.index
  const songPart = line.slice(0, i).replace(/,\s*$/, '').trim()
  const requestPart = line.slice(i).trim()
  const out = []
  if (songPart) out.push(songPart)
  if (requestPart) out.push(requestPart)
  return out.length ? out : [line]
}

function musicSelectionSongLinesFromStoredText(songsText) {
  const raw = songsText != null ? String(songsText).trim() : ''
  if (!raw) return []
  const parts = raw.split(',').map((s) => s.trim()).filter(Boolean)
  const lines = []
  let current = ''

  for (const part of parts) {
    if (!current) {
      current = part
      continue
    }

    const currentHasArtist = current.includes(' — ')
    const partHasArtist = part.includes(' — ')

    if (!currentHasArtist) {
      current = `${current}, ${part}`
      continue
    }

    if (partHasArtist) {
      lines.push(current)
      current = part
    } else {
      current = `${current}, ${part}`
    }
  }

  if (current) lines.push(current)

  const result = []
  for (const line of lines) {
    result.push(...musicSelectionSplitSpecialRequestLine(line))
  }
  return result
}

function isSoloOperaRepertoireSubmission(ms) {
  const ids = Array.isArray(ms.songIds) ? ms.songIds : []
  if (ids.length === 0) return false
  return ids.every((x) => typeof x === 'string' && x.startsWith('op-'))
}

/** Duo / wedding repertoire embed track ids (Hostinger music-selection embed), not opera (`op-`). */
const DUO_REPERTOIRE_SONG_ID_RE = /^(ga|pr|rc|ch|fd|pd|hl)-[A-Za-z0-9-]+$/

function isDuoRepertoireSubmission(ms) {
  const ids = Array.isArray(ms.songIds) ? ms.songIds : []
  if (ids.length === 0) return false
  return ids.every(
    (x) => typeof x === 'string' && !x.startsWith('op-') && DUO_REPERTOIRE_SONG_ID_RE.test(x)
  )
}

/** Same From address logic as agency inquiry mail (Hostinger often requires a real mailbox here). */
function smtpFromAddress() {
  const a = SMTP_FROM != null ? String(SMTP_FROM).trim() : ''
  const b = SMTP_USER != null ? String(SMTP_USER).trim() : ''
  return a || b || ''
}

/** Client confirmation for solo opera repertoire only; uses saved row (CRM) as source of truth. */
async function sendOperaRepertoireClientConfirmation(saved) {
  const mailFrom = smtpFromAddress()
  console.log('[OPERA-REPERTOIRE-CLIENT-EMAIL] sendOperaRepertoireClientConfirmation invoked', {
    hasTransporter: Boolean(reminderTransporter),
    id: saved && saved.id,
    mailFromLen: mailFrom.length,
  })
  if (!reminderTransporter) {
    console.log('[OPERA-REPERTOIRE-CLIENT-EMAIL] skipped: no reminderTransporter')
    return
  }
  if (!mailFrom) {
    console.log('[OPERA-REPERTOIRE-CLIENT-EMAIL] skipped: no From address')
    return
  }
  const to = String(saved.submitterEmail || '').trim()
  if (!to) {
    console.log('[OPERA-REPERTOIRE-CLIENT-EMAIL] skipped: empty submitter email')
    return
  }

  const first = inquiryFirstNameFromFullName(saved.submitterName)
  const greetingLine = first ? `Hi ${first},` : 'Hi there,'
  const subject = 'We received your song selections'

  const allLines = musicSelectionSongLinesFromStoredText(saved.songsText)
  const specialMarker = /^special requests:/i
  const selectedLines = allLines.filter((l) => !specialMarker.test(l.trim()))
  const specialRaw = allLines
    .filter((l) => specialMarker.test(l.trim()))
    .map((l) => l.replace(/^special requests:\s*/i, '').trim())
    .filter(Boolean)
    .join('\n\n')

  const bodyLines = [
    greetingLine,
    '',
    'Thank you for submitting your song selections.',
    '',
    'We received the following selections:',
    '',
  ]
  if (selectedLines.length > 0) {
    for (const s of selectedLines) bodyLines.push(`• ${s}`)
    bodyLines.push('')
  }
  if (specialRaw) {
    bodyLines.push('Special request songs:')
    bodyLines.push(specialRaw)
    bodyLines.push('')
  }
  bodyLines.push('We will review everything and be in touch shortly.')
  bodyLines.push('')
  bodyLines.push('Warmly,')
  bodyLines.push('Lisa Dubocquet')

  const text = bodyLines.join('\n')

  console.log('[OPERA-REPERTOIRE-CLIENT-EMAIL] sendMail attempt', { from: mailFrom, to })
  try {
    const info = await reminderTransporter.sendMail({
      from: mailFrom,
      to,
      subject,
      text,
    })
    console.log('[OPERA-REPERTOIRE-CLIENT-EMAIL] sendMail resolved', {
      to,
      messageId: info && info.messageId,
      accepted: info && info.accepted,
      rejected: info && info.rejected,
    })
    if (info && Array.isArray(info.rejected) && info.rejected.length > 0) {
      console.error('[OPERA-REPERTOIRE-CLIENT-EMAIL] server rejected recipient(s)', info.rejected)
    }
  } catch (err) {
    console.error('[OPERA-REPERTOIRE-CLIENT-EMAIL] sendMail threw', {
      to,
      message: err && err.message,
    })
    logError('SMTP', 'Failed to send opera repertoire client confirmation email', err)
  }
}

/** Agency notification for solo opera repertoire only; uses saved row (CRM) as source of truth. */
async function sendOperaRepertoireAgencyNotification(saved) {
  console.log('[OPERA-REPERTOIRE-AGENCY-EMAIL] sendOperaRepertoireAgencyNotification invoked', {
    hasTransporter: Boolean(reminderTransporter),
    hasNotifyTo: Boolean(INQUIRY_NOTIFY_EMAIL),
    id: saved && saved.id,
  })
  if (!reminderTransporter || !INQUIRY_NOTIFY_EMAIL) {
    console.log('[OPERA-REPERTOIRE-AGENCY-EMAIL] skipped: SMTP not configured or INQUIRY_NOTIFY_EMAIL missing')
    return
  }
  const submitterName = String(saved.submitterName || '').trim() || '—'
  const submitterEmail = String(saved.submitterEmail || '').trim() || '—'
  const labelTrim = saved.label ? String(saved.label).trim() : ''

  const allLines = musicSelectionSongLinesFromStoredText(saved.songsText)
  const specialMarker = /^special requests:/i
  const selectedLines = allLines.filter((l) => !specialMarker.test(l.trim()))
  const specialRaw = allLines
    .filter((l) => specialMarker.test(l.trim()))
    .map((l) => l.replace(/^special requests:\s*/i, '').trim())
    .filter(Boolean)
    .join('\n\n')

  const ids = Array.isArray(saved.songIds) ? saved.songIds : []
  const idsLine = ids.length ? ids.join(', ') : '—'

  const lines = [
    'A new solo opera repertoire submission was saved in CRM.',
    '',
    '— Record —',
    `Submission ID: ${saved.id}`,
    ...(saved.clientId ? [`Client ID: ${saved.clientId}`] : []),
    `Song IDs: ${idsLine}`,
    '',
    '— Submitter —',
    `Name: ${submitterName}`,
    `Email: ${submitterEmail}`,
    ...(labelTrim ? [`Label: ${labelTrim}`] : []),
    '',
    '— Selected songs —',
  ]
  if (selectedLines.length > 0) {
    for (const s of selectedLines) lines.push(`• ${s}`)
  } else {
    lines.push('• (No titles parsed from stored songsText — see CRM row.)')
  }
  if (specialRaw) {
    lines.push('', '— Special request songs —', specialRaw)
  }

  const subject = `New opera repertoire selections — ${submitterName}`
  const text = lines.join('\n')
  try {
    await reminderTransporter.sendMail({
      from: SMTP_FROM,
      to: INQUIRY_NOTIFY_EMAIL,
      subject,
      text,
    })
    console.log('[OPERA-REPERTOIRE-AGENCY-EMAIL] sendMail OK — sent to', INQUIRY_NOTIFY_EMAIL)
  } catch (err) {
    console.error('[OPERA-REPERTOIRE-AGENCY-EMAIL] sendMail failed', {
      message: err && err.message,
      response: err && err.response,
    })
    logError('SMTP', 'Failed to send opera repertoire agency notification email', err)
  }
}

/** Client confirmation for duo / wedding repertoire only; uses saved row (CRM) as source of truth. */
async function sendDuoRepertoireClientConfirmation(saved) {
  const mailFrom = smtpFromAddress()
  console.log('[DUO-REPERTOIRE-CLIENT-EMAIL] sendDuoRepertoireClientConfirmation invoked', {
    hasTransporter: Boolean(reminderTransporter),
    id: saved && saved.id,
    mailFromLen: mailFrom.length,
  })
  if (!reminderTransporter) {
    console.log('[DUO-REPERTOIRE-CLIENT-EMAIL] skipped: no reminderTransporter')
    return
  }
  if (!mailFrom) {
    console.log('[DUO-REPERTOIRE-CLIENT-EMAIL] skipped: no From address')
    return
  }
  const to = String(saved.submitterEmail || '').trim()
  if (!to) {
    console.log('[DUO-REPERTOIRE-CLIENT-EMAIL] skipped: empty submitter email')
    return
  }

  const fullName = String(saved.submitterName || '').trim()
  const first = inquiryFirstNameFromFullName(fullName)
  const greetingLine = first ? `Hi ${first},` : 'Hi there,'
  const subject = 'We received your song selections'
  const labelTrim = saved.label ? String(saved.label).trim() : ''

  const allLines = musicSelectionSongLinesFromStoredText(saved.songsText)
  const specialMarker = /^special requests:/i
  const selectedLines = allLines.filter((l) => !specialMarker.test(l.trim()))
  const specialRaw = allLines
    .filter((l) => specialMarker.test(l.trim()))
    .map((l) => l.replace(/^special requests:\s*/i, '').trim())
    .filter(Boolean)
    .join('\n\n')

  const bodyLines = [
    greetingLine,
    '',
    'Thank you for submitting your song selections.',
    '',
  ]
  if (labelTrim) {
    bodyLines.push(`Selection label: ${labelTrim}`)
    bodyLines.push('')
  }
  bodyLines.push('We received the following selections:')
  bodyLines.push('')
  if (selectedLines.length > 0) {
    for (const s of selectedLines) bodyLines.push(`• ${s}`)
    bodyLines.push('')
  }
  if (specialRaw) {
    bodyLines.push('Special request songs:')
    bodyLines.push(specialRaw)
    bodyLines.push('')
  }
  bodyLines.push('We will review everything and be in touch shortly.')
  bodyLines.push('')
  bodyLines.push('Warmly,')
  bodyLines.push('Lisa Dubocquet')

  const text = bodyLines.join('\n')

  console.log('[DUO-REPERTOIRE-CLIENT-EMAIL] sendMail attempt', { from: mailFrom, to })
  try {
    const info = await reminderTransporter.sendMail({
      from: mailFrom,
      to,
      subject,
      text,
    })
    console.log('[DUO-REPERTOIRE-CLIENT-EMAIL] sendMail resolved', {
      to,
      messageId: info && info.messageId,
      accepted: info && info.accepted,
      rejected: info && info.rejected,
    })
    if (info && Array.isArray(info.rejected) && info.rejected.length > 0) {
      console.error('[DUO-REPERTOIRE-CLIENT-EMAIL] server rejected recipient(s)', info.rejected)
    }
  } catch (err) {
    console.error('[DUO-REPERTOIRE-CLIENT-EMAIL] sendMail threw', {
      to,
      message: err && err.message,
    })
    logError('SMTP', 'Failed to send duo repertoire client confirmation email', err)
  }
}

/** Agency notification for duo / wedding repertoire only; uses saved row (CRM) as source of truth. */
async function sendDuoRepertoireAgencyNotification(saved) {
  console.log('[DUO-REPERTOIRE-AGENCY-EMAIL] sendDuoRepertoireAgencyNotification invoked', {
    hasTransporter: Boolean(reminderTransporter),
    hasNotifyTo: Boolean(INQUIRY_NOTIFY_EMAIL),
    id: saved && saved.id,
  })
  if (!reminderTransporter || !INQUIRY_NOTIFY_EMAIL) {
    console.log('[DUO-REPERTOIRE-AGENCY-EMAIL] skipped: SMTP not configured or INQUIRY_NOTIFY_EMAIL missing')
    return
  }
  const submitterName = String(saved.submitterName || '').trim() || '—'
  const submitterEmail = String(saved.submitterEmail || '').trim() || '—'
  const labelTrim = saved.label ? String(saved.label).trim() : ''

  const allLines = musicSelectionSongLinesFromStoredText(saved.songsText)
  const specialMarker = /^special requests:/i
  const selectedLines = allLines.filter((l) => !specialMarker.test(l.trim()))
  const specialRaw = allLines
    .filter((l) => specialMarker.test(l.trim()))
    .map((l) => l.replace(/^special requests:\s*/i, '').trim())
    .filter(Boolean)
    .join('\n\n')

  const ids = Array.isArray(saved.songIds) ? saved.songIds : []
  const idsLine = ids.length ? ids.join(', ') : '—'

  const lines = [
    'A new duo / wedding repertoire submission was saved in CRM.',
    '',
    '— Record —',
    `Submission ID: ${saved.id}`,
    ...(saved.clientId ? [`Client ID: ${saved.clientId}`] : []),
    `Song IDs: ${idsLine}`,
    '',
    '— Submitter —',
    `Name: ${submitterName}`,
    `Email: ${submitterEmail}`,
    ...(labelTrim ? [`Label: ${labelTrim}`] : []),
    '',
    '— Selected songs —',
  ]
  if (selectedLines.length > 0) {
    for (const s of selectedLines) lines.push(`• ${s}`)
  } else {
    lines.push('• (No titles parsed from stored songsText — see CRM row.)')
  }
  if (specialRaw) {
    lines.push('', '— Special request songs —', specialRaw)
  }

  const subject = `New duo repertoire selections — ${submitterName}`
  const text = lines.join('\n')
  try {
    await reminderTransporter.sendMail({
      from: SMTP_FROM,
      to: INQUIRY_NOTIFY_EMAIL,
      subject,
      text,
    })
    console.log('[DUO-REPERTOIRE-AGENCY-EMAIL] sendMail OK — sent to', INQUIRY_NOTIFY_EMAIL)
  } catch (err) {
    console.error('[DUO-REPERTOIRE-AGENCY-EMAIL] sendMail failed', {
      message: err && err.message,
      response: err && err.response,
    })
    logError('SMTP', 'Failed to send duo repertoire agency notification email', err)
  }
}

/** Client-facing confirmation immediately after any inquiry form (solo / duo / general). */
function isHomepageQuoteInquiry(body, inquiryMessage) {
  const source = String((body && body.source) || '').trim().toLowerCase()
  if (source === 'homepage-quote' || source === 'quote') return true
  return /^homepage quote request/i.test(String(inquiryMessage || ''))
}

function accompanimentFromQuoteMessage(message) {
  const m = String(message || '').match(/^Accompaniment:\s*(.+)$/im)
  return m ? String(m[1] || '').trim() : ''
}

function formatQuoteWeddingDate(raw) {
  const s = String(raw || '').trim()
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return s
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ]
  const month = months[Number(m[2]) - 1]
  if (!month) return s
  return `${month} ${Number(m[3])}, ${m[1]}`
}

function quoteSoundPhrase(label) {
  const s = String(label || '').trim()
  if (!s) return ''
  const key = s.toLowerCase()
  if (key === 'self-accompanied' || key === 'self accompanied') return 'self-accompanied'
  if (key === 'backing track' || key === 'backing-track') return 'with a backing track'
  if (key === 'piano') return 'with piano'
  if (key === 'guitar') return 'with guitar'
  return `with ${s.charAt(0).toLowerCase()}${s.slice(1)}`
}

function quoteThankYouLine(options) {
  const artist = String((options && options.requestedArtist) || '').trim()
  const soundPhrase = quoteSoundPhrase((options && options.accompaniment) || '')
  const date = formatQuoteWeddingDate((options && options.weddingDate) || '')
  let forWhat = ''
  if (artist && soundPhrase === 'self-accompanied') forWhat = `${artist}, self-accompanied`
  else if (artist && soundPhrase) forWhat = `${artist} ${soundPhrase}`
  else if (artist) forWhat = artist
  else if (soundPhrase === 'self-accompanied') forWhat = 'a self-accompanied performance'
  else if (soundPhrase) forWhat = soundPhrase.replace(/^with /, '')
  if (forWhat && date) return `Thank you for requesting a quote for ${forWhat} on ${date}.`
  if (forWhat) return `Thank you for requesting a quote for ${forWhat}.`
  if (date) return `Thank you for requesting a quote for your wedding on ${date}.`
  return "Thank you. We've received your quote request."
}

async function sendInquiryClientConfirmation(fullName, clientEmail, options) {
  const isQuote = Boolean(options && options.isQuote)
  console.log('[CLIENT-EMAIL] sendInquiryClientConfirmation invoked', {
    hasTransporter: Boolean(reminderTransporter),
    clientEmailLen: clientEmail != null ? String(clientEmail).length : 0,
    nameLen: fullName != null ? String(fullName).length : 0,
    isQuote,
  })
  const mailFrom = smtpFromAddress()
  if (!reminderTransporter) {
    console.log('[CLIENT-EMAIL] skipped: no reminderTransporter (check SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS)')
    return
  }
  if (!mailFrom) {
    console.log('[CLIENT-EMAIL] skipped: no From address (set SMTP_FROM or SMTP_USER)')
    return
  }
  const to = String(clientEmail || '').trim()
  if (!to) {
    console.log('[CLIENT-EMAIL] skipped: recipient email empty after trim')
    return
  }
  console.log('[CLIENT-EMAIL] sendMail attempt', { from: mailFrom, to, isQuote })
  const first = inquiryFirstNameFromFullName(fullName)
  const greetingLine = first ? `Hi ${first},` : 'Hi there,'
  const subject = isQuote ? "We've received your quote request" : 'We Received Your Inquiry'
  const text = isQuote
    ? [
        greetingLine,
        '',
        quoteThankYouLine(options),
        '',
        "We're reviewing your selections now and will be in touch shortly with your quote.",
        '',
        'Warmly,',
        'Lisa Dubocquet',
        'Aurora Sonnet LLC',
        'aurorasonnet.com',
      ].join('\n')
    : [
        greetingLine,
        '',
        'Thank you for reaching out to Aurora Sonnet. We\'ve received your inquiry and are so glad to hear from you.',
        '',
        'We\'ll be in touch shortly to learn more about your wedding and help guide you toward the right vocal experience for your day.',
        '',
        'If you\'d prefer, you\'re also welcome to schedule a short consultation here: https://calendar.app.google/APPAKGdYYG8mAzsdA',
        '',
        'Warmly,',
        'Lisa Dubocquet',
        'Aurora Sonnet LLC',
        'aurorasonnet.com',
      ].join('\n')
  try {
    const info = await reminderTransporter.sendMail({
      from: mailFrom,
      to,
      subject,
      text,
    })
    console.log('[CLIENT-EMAIL] sendMail resolved', {
      to,
      messageId: info && info.messageId,
      response: info && info.response,
      accepted: info && info.accepted,
      rejected: info && info.rejected,
    })
    if (info && Array.isArray(info.rejected) && info.rejected.length > 0) {
      console.error('[CLIENT-EMAIL] server rejected recipient(s)', info.rejected)
    }
  } catch (err) {
    const code = err && err.responseCode
    const resp = err && err.response
    console.error('[CLIENT-EMAIL] sendMail threw', {
      to,
      responseCode: code,
      response: resp,
      command: err && err.command,
      message: err && err.message,
    })
    logError('SMTP', 'Failed to send inquiry client confirmation email', err)
  }
}

app.post('/api/inquiry', async (req, res) => {
  console.log('[INQUIRY-HIT] handler start POST /api/inquiry', {
    ip: getClientKey(req),
    origin: req.headers.origin || null,
    contentType: req.headers['content-type'] || null,
    bodyKeys: req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? Object.keys(req.body) : [],
  })
  try {
    const body = req.body || {}
    const name = String(body.name ?? '').trim()
    const email = String(body.email ?? '').trim()
    const rawNext = (body._next != null && body._next !== '') ? String(body._next).trim() : null
    const nextUrl = isAllowedRedirectUrl(rawNext) ? rawNext : null
    if (!name || !email) {
      console.log('[INQUIRY-HIT] validation failed: missing name or email', {
        nameLen: name.length,
        emailLen: email.length,
        nextUrl: Boolean(nextUrl),
      })
      if (nextUrl) {
        return res.redirect(303, nextUrl + (nextUrl.includes('?') ? '&' : '?') + 'error=missing')
      }
      return res.status(400).json({ error: 'Name and email required' })
    }
    console.log('[INQUIRY-HIT] validation OK, creating inquiry', { email, nameLen: name.length })
    const today = new Date().toISOString().slice(0, 10)
    const weddingDate = (body.weddingDate || '').trim() || today
    const venue = (body.venue || '').trim() || undefined
    const packageId = body.packageId || undefined
    const value = packageId && PACKAGE_PRICES[packageId] != null ? PACKAGE_PRICES[packageId] : 0
    const isGeneral = !venue && !packageId
    const phone = String(body.phone ?? '').trim()
    if (isGeneral && !phone) {
      console.log('[INQUIRY-HIT] validation failed: general inquiry requires phone')
      if (nextUrl) {
        return res.redirect(303, nextUrl + (nextUrl.includes('?') ? '&' : '?') + 'error=missing')
      }
      return res.status(400).json({ error: 'Phone number required' })
    }
    const title = isGeneral ? 'General inquiry' : (venue ? `${venue} Wedding` : 'Wedding inquiry')
    const inquiryMessage = (body.message || '').trim() || undefined
    const requestedArtist = (body.requestedArtist || '').trim() || undefined
    const rawPerf = body.performanceMoment
    const performanceMoment = Array.isArray(rawPerf)
      ? rawPerf.filter((x) => x && String(x).trim()).map((x) => String(x).trim())
      : (rawPerf && typeof rawPerf === 'string' ? [rawPerf.trim()].filter(Boolean) : [])

    let referralAttribution = null
    const partnerToken = String(body.partnerToken || body.partner || '').trim()
    const coupleMatch = partnerToken ? classifyIncomingCouple({ email, phone, name }) : null

    const { clientId, projectId } = createInquiryInTransaction({
      name,
      email,
      phone: phone || undefined,
      today,
      weddingDate,
      venue: venue || undefined,
      packageType: packageId || undefined,
      value,
      title,
      clientName: name,
      dueDate: weddingDate,
      notes: inquiryMessage,
      requestedArtist: requestedArtist || undefined,
      performanceMoment: performanceMoment.length > 0 ? performanceMoment : undefined,
      existingClientId:
        coupleMatch && (coupleMatch.kind === 'existing_client' || coupleMatch.kind === 'existing_referral')
          ? coupleMatch.clientId
          : undefined,
    })

    if (partnerToken) {
      try {
        referralAttribution = attributeInquiryToReferralPartner({
          partnerToken,
          clientName: name,
          clientEmail: email,
          clientPhone: phone || null,
          eventDate: String(body.weddingDate || '').trim() || null,
          eventLocation: venue || null,
          linkedProjectId: projectId,
          priorMatch: coupleMatch,
        })
      } catch (attrErr) {
        logError('DB', 'Partner link attribution failed', attrErr)
        referralAttribution = { status: 'error' }
      }
      const heldNote = partnerLinkAdminNote(referralAttribution?.status)
      if (heldNote) {
        const partnershipRef = referralAttribution.linkPartnershipId || referralAttribution.partnershipId
        appendProjectNote(
          projectId,
          [
            partnershipRef ? `${heldNote} Partner link partnership ${partnershipRef}.` : heldNote,
            `Submitted email ${email}.`,
            phone ? `Submitted phone ${phone}.` : '',
          ].filter(Boolean).join(' ')
        )
        if (
          (referralAttribution.status === 'existing' || referralAttribution.status === 'already_referred') &&
          referralAttribution.referralId
        ) {
          appendPartnerReferralNote(
            referralAttribution.referralId,
            `Inquiry ${projectId} recorded. Existing attribution kept. No additional referral credit.`
          )
        }
      }
      if (referralAttribution?.status === 'created') {
        const notifyPayload = {
          partnerName: referralAttribution.partnerName,
          partnerEmail: referralAttribution.partnerEmail,
          companyName: referralAttribution.companyName,
          clientName: name,
          clientEmail: email,
          clientPhone: phone || undefined,
          referralReference: referralAttribution.referralReference,
          eventDate: String(body.weddingDate || '').trim() || undefined,
          eventLocation: venue || undefined,
          source: 'partner_link',
          termsLabel: 'Partner Referral Agreement (10%, no minimum)',
        }
        sendPartnerReferralAgencyNotification(referralAttribution.referralId, notifyPayload).catch((err) =>
          logError('SMTP', 'Partner link agency notification', err)
        )
        sendPartnerReferralPartnerConfirmation(referralAttribution.partnerEmail, notifyPayload).catch((err) =>
          logError('SMTP', 'Partner link partner notification', err)
        )
      }
    }

    // Fire-and-forget email so the form response isn't blocked by slow SMTP
    console.log('[AGENCY-EMAIL] before sendInquiryNotification (scheduling)')
    const heldNote = partnerLinkAdminNote(referralAttribution?.status)
    sendInquiryNotification({
      name,
      email,
      phone: phone || undefined,
      title,
      isGeneral,
      weddingDate,
      venue,
      packageId,
      message: [inquiryMessage, heldNote].filter(Boolean).join('\n\n') || undefined,
      requestedArtist,
      performanceMoment: performanceMoment.length > 0 ? performanceMoment.join(', ') : undefined,
    })
      .then(() => console.log('[AGENCY-EMAIL] after sendInquiryNotification (promise settled)'))
      .catch((err) => {
        console.error('[AGENCY-EMAIL] promise rejection', err && err.message)
        logError('SMTP', 'Inquiry notification (non-blocking)', err)
      })

    const isQuote = isHomepageQuoteInquiry(body, inquiryMessage)
    const submittedWeddingDate = String(body.weddingDate ?? '').trim()
    console.log('[CLIENT-EMAIL] before sendInquiryClientConfirmation (scheduling)', { to: email, isQuote })
    sendInquiryClientConfirmation(name, email, {
      isQuote,
      requestedArtist,
      accompaniment: accompanimentFromQuoteMessage(inquiryMessage),
      weddingDate: submittedWeddingDate || undefined,
    })
      .then(() => console.log('[CLIENT-EMAIL] after sendInquiryClientConfirmation (promise settled)'))
      .catch((err) => {
        console.error('[CLIENT-EMAIL] promise rejection (unexpected)', err && err.message, err)
        logError('SMTP', 'Inquiry client confirmation (non-blocking)', err)
      })

    if (referralAttribution) {
      console.log('[PARTNER-LINK] inquiry attribution', {
        status: referralAttribution.status,
        referralId: referralAttribution.referralId || null,
        projectId,
      })
    }
    if (nextUrl) {
      return res.redirect(303, nextUrl)
    }
    return res.status(201).json({ clientId, projectId })
  } catch (err) {
    const msg = err && typeof err.message === 'string' ? err.message : 'Failed to create inquiry'
    console.error('[DB] Inquiry failed:', msg)
    if (err && err.stack) console.error(err.stack)
    logError('DB', 'Failed to create inquiry', err)
    const body = req.body || {}
    const rawNext = (body._next != null && body._next !== '') ? String(body._next).trim() : null
    const nextUrl = isAllowedRedirectUrl(rawNext) ? rawNext : null
    if (nextUrl) {
      return res.redirect(303, nextUrl + (nextUrl.includes('?') ? '&' : '?') + 'error=server')
    }
    res.setHeader('Content-Type', 'application/json')
    return res.status(500).json({ error: 'Failed to create inquiry', detail: msg })
  }
})

// --- Music selection (from Hostinger embed) ---
app.post('/api/music-selection', (req, res) => {
  try {
    const body = req.body || {}
    const name = String(body.name ?? '').trim()
    const email = String(body.email ?? '').trim()
    const label = String(body.label ?? '').trim() || undefined
    let songIds = body.songIds
    if (!Array.isArray(songIds)) songIds = []
    const songsText = Array.isArray(body.songsText) ? body.songsText.join(', ') : (body.songsText && typeof body.songsText === 'string' ? body.songsText : undefined)

    if (!name || !email) {
      return res.status(400).json({ error: 'Name and email required' })
    }
    const state = getState()
    const emailLower = email.toLowerCase()
    const existingClient = state.clients.find((c) => (c.email || '').toLowerCase() === emailLower)
    let clientId = existingClient ? existingClient.id : null
    if (!existingClient) {
      clientId = getNextClientId()
      createClient({
        id: clientId,
        name,
        email,
        phone: undefined,
        partnerName: undefined,
        createdAt: new Date().toISOString().slice(0, 10),
      })
    }
    const id = `ms${Date.now()}`
    createMusicSelection({
      id,
      clientId,
      submitterName: name,
      submitterEmail: email,
      label,
      songIds,
      songsText,
      createdAt: new Date().toISOString(),
    })
    const saved = getMusicSelectionById(id)
    if (saved && isSoloOperaRepertoireSubmission(saved)) {
      sendOperaRepertoireClientConfirmation(saved).catch((err) =>
        logError('SMTP', 'Opera repertoire client confirmation promise rejected', err)
      )
      sendOperaRepertoireAgencyNotification(saved).catch((err) =>
        logError('SMTP', 'Opera repertoire agency notification promise rejected', err)
      )
    } else if (saved && isDuoRepertoireSubmission(saved)) {
      sendDuoRepertoireClientConfirmation(saved).catch((err) =>
        logError('SMTP', 'Duo repertoire client confirmation promise rejected', err)
      )
      sendDuoRepertoireAgencyNotification(saved).catch((err) =>
        logError('SMTP', 'Duo repertoire agency notification promise rejected', err)
      )
    }
    return res.status(201).json({ id, clientId })
  } catch (err) {
    logError('DB', 'Failed to create music selection', err)
    return res.status(500).json({ error: 'Failed to save selection' })
  }
})

app.patch('/api/music-selection/:id', (req, res) => {
  try {
    const id = req.params.id
    const body = req.body || {}
    const label = body.label !== undefined ? String(body.label).trim() || null : undefined
    if (label === undefined) return res.status(400).json({ error: 'No updates provided' })
    updateMusicSelection(id, { label })
    return res.status(200).json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update music selection', err)
    return res.status(500).json({ error: 'Failed to update' })
  }
})

// --- SQLite API (full state + CRUD) ---
app.get('/api/state', (req, res) => {
  try {
    ensureDueFinalInvoices()
    ensureSecuredBookingCalendarDates()
    const state = getState()
    res.json({
      ...state,
      config: { publicAppUrl: process.env.APP_URL || '' },
    })
  } catch (err) {
    logError('DB', 'Failed to load state', err)
    res.status(500).json({ error: 'Failed to load state' })
  }
})

// Proxy remote /api/state so the desktop app can sync without CORS (fetch goes to local server, server fetches Render).
// Timeout 30s so Render cold start has time to wake.
const PROXY_STATE_TIMEOUT_MS = 90000
app.get('/api/proxy-remote-state', async (req, res) => {
  try {
    const base = (req.query.base || '').toString().trim().replace(/\/$/, '')
    if (!base || !base.startsWith('https://')) {
      return res.status(400).json({ error: 'Missing or invalid base URL (use ?base=https://...)' })
    }
    const url = `${base}/api/state`
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), PROXY_STATE_TIMEOUT_MS)
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timeoutId))
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return res.status(response.status).json(data && typeof data === 'object' ? data : { error: 'Remote server error' })
    }
    if (!Array.isArray(data.clients) || !Array.isArray(data.projects)) {
      return res.status(502).json({ error: 'Remote server did not return valid state (missing clients or projects). It may be starting up — try again in a minute.' })
    }
    res.json(data)
  } catch (err) {
    if (err.name === 'AbortError') {
      return res.status(504).json({ error: 'Request timed out. The remote server may be waking up — try again in 1–2 minutes.' })
    }
    logError('API', 'Proxy remote state failed', err)
    res.status(502).json({ error: err.message || 'Could not reach remote server' })
  }
})

app.post('/api/proxy-sync-proposal', async (req, res) => {
  try {
    const { base, payload } = req.body || {}
    const baseUrl = (base || '').toString().trim().replace(/\/$/, '')
    if (!baseUrl || !baseUrl.startsWith('https://')) {
      return res.status(400).json({ error: 'Missing or invalid base URL' })
    }
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), PROXY_STATE_TIMEOUT_MS)
    const response = await fetch(`${baseUrl}/api/proposals/sync-for-accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeoutId))
    const data = await response.json().catch(() => ({}))
    if (!response.ok) return res.status(response.status).json(data)
    res.json(data)
  } catch (err) {
    if (err.name === 'AbortError') return res.status(504).json({ error: 'Timeout reaching remote server' })
    logError('API', 'Proxy sync proposal failed', err)
    res.status(502).json({ error: err.message || 'Could not reach remote server' })
  }
})

app.post('/api/proposals/:id/push-to-render', async (req, res) => {
  try {
    const { id } = req.params
    const baseUrl = ((req.body && req.body.baseUrl) || '').toString().trim().replace(/\/$/, '')
    if (!baseUrl || !baseUrl.startsWith('http')) {
      return res.status(400).json({ error: 'Missing or invalid baseUrl' })
    }
    const state = getState()
    const proposal = state.proposals.find((p) => p.id === id)
    if (!proposal) return res.status(404).json({ error: 'Proposal not found locally' })
    if (!proposal.acceptToken) return res.status(400).json({ error: 'Proposal has no accept token' })
    const project = state.projects.find((p) => p.id === proposal.projectId)
    if (!project) return res.status(404).json({ error: 'Project not found locally' })
    const client = state.clients.find((c) => c.id === project.clientId)
    if (!client) return res.status(404).json({ error: 'Client not found locally' })
    const payload = {
      client: { id: client.id, name: client.name, email: client.email, phone: client.phone, partnerName: client.partnerName, createdAt: client.createdAt },
      project: { id: project.id, clientId: project.clientId, clientName: project.clientName, title: project.title, stage: project.stage, value: project.value, weddingDate: project.weddingDate, venue: project.venue, packageType: project.packageType, dueDate: project.dueDate, createdAt: project.createdAt, notes: project.notes, requestedArtist: project.requestedArtist, cloudProjectId: project.cloudProjectId },
      proposal: { id: proposal.id, projectId: proposal.projectId, clientName: proposal.clientName, title: proposal.title, status: proposal.status, value: proposal.value, sentAt: proposal.sentAt, acceptToken: proposal.acceptToken },
    }
    const syncUrl = `${baseUrl}/api/proposals/sync-for-accept`
    let lastErr = null
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), PROXY_STATE_TIMEOUT_MS)
        const response = await fetch(syncUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        }).finally(() => clearTimeout(timeoutId))
        const data = await response.json().catch(() => ({}))
        if (response.ok) return res.json({ ok: true })
        lastErr = `Render returned ${response.status}: ${JSON.stringify(data)}`
        console.error(`[Push] attempt ${attempt + 1}: ${lastErr}`)
      } catch (e) {
        lastErr = e.name === 'AbortError' ? 'Timeout' : (e.message || 'Unknown error')
        console.error(`[Push] attempt ${attempt + 1}: ${lastErr}`)
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 5000))
    }
    res.status(502).json({ error: lastErr || 'Could not reach Render after 3 attempts' })
  } catch (err) {
    console.error('[Push] Failed to push proposal to Render:', err.message || err)
    res.status(502).json({ error: err.message || 'Could not reach Render' })
  }
})

app.post('/api/clients', (req, res) => {
  try {
    const { id: requestedId, name, phone, partnerName, createdAt } = req.body
    const email = (req.body.email != null && req.body.email !== '') ? String(req.body.email).trim() : ''
    if (!name || !createdAt) return res.status(400).json({ error: 'Missing fields (name, createdAt required)' })
    if (email) {
      const existing = getClientByEmail(email)
      if (existing) return res.status(409).json({ error: 'A contact with this email already exists.' })
    }
    const id = requestedId && !getClientById(String(requestedId)) ? String(requestedId) : getNextClientId()
    createClient({ id, name, email, phone, partnerName, createdAt })
    res.json({ id })
  } catch (err) {
    logError('DB', 'Failed to create client', err)
    res.status(500).json({ error: 'Failed to create client' })
  }
})

app.patch('/api/clients/:id', (req, res) => {
  try {
    const { email } = req.body
    if (email !== undefined && email !== null) {
      const existing = getClientByEmail(email)
      if (existing && existing.id !== req.params.id) return res.status(409).json({ error: 'A contact with this email already exists.' })
    }
    updateClient(req.params.id, req.body)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update client', err)
    res.status(500).json({ error: 'Failed to update client' })
  }
})

app.delete('/api/clients/:id', (req, res) => {
  try {
    const id = req.params.id
    const client = getClientById(id)
    if (!client) return res.status(404).json({ error: 'Client not found' })
    if (client.deletedAt) return res.status(400).json({ error: 'Client already deleted' })
    deleteClient(id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete client', err)
    res.status(500).json({ error: 'Failed to delete client' })
  }
})

app.post('/api/clients/:id/restore', (req, res) => {
  try {
    const id = req.params.id
    const client = getClientById(id)
    if (!client) return res.status(404).json({ error: 'Client not found' })
    if (!client.deletedAt) return res.status(400).json({ error: 'Client is not deleted' })
    restoreClient(id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to restore client', err)
    res.status(500).json({ error: 'Failed to restore client' })
  }
})

app.post('/api/clients/restore-all', (req, res) => {
  try {
    const ids = getDeletedClientIds()
    for (const id of ids) restoreClient(id)
    res.json({ ok: true, restored: ids.length })
  } catch (err) {
    logError('DB', 'Failed to restore clients', err)
    res.status(500).json({ error: 'Failed to restore clients' })
  }
})

app.post('/api/clients/delete-all', (req, res) => {
  try {
    const state = getState()
    const list = state.clients || []
    for (const c of list) deleteClient(c.id)
    res.json({ ok: true, deleted: list.length })
  } catch (err) {
    logError('DB', 'Failed to delete all clients', err)
    res.status(500).json({ error: 'Failed to delete all clients' })
  }
})

app.post('/api/projects', (req, res) => {
  try {
    const p = req.body
    if (!p.id || !p.clientId || !p.clientName || !p.title || !p.stage || p.value == null || !p.weddingDate || !p.dueDate)
      return res.status(400).json({ error: 'Missing fields' })
    const copiedFrom = findStoredProjectCopy(p.cloudProjectId)
    if (copiedFrom) return res.status(409).json({ error: 'This booking is already saved.', id: copiedFrom })
    createProject(p)
    res.json({ id: p.id })
  } catch (err) {
    logError('DB', 'Failed to create project', err)
    res.status(500).json({ error: 'Failed to create project' })
  }
})

app.patch('/api/projects/:id', (req, res) => {
  try {
    if (req.body.stage != null) {
      const validStageIds = new Set(getState().pipelineStages.map((s) => s.id))
      if (!validStageIds.has(req.body.stage)) {
        return res.status(400).json({ error: 'Invalid stage' })
      }
    }
    updateProject(req.params.id, req.body)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update project', err)
    res.status(500).json({ error: 'Failed to update project' })
  }
})

app.get('/api/projects/:id/referral', (req, res) => {
  try {
    const ctx = getProjectReferralContext(req.params.id)
    if (!ctx) return res.status(404).json({ error: 'Project not found' })
    res.json(ctx)
  } catch (err) {
    logError('DB', 'Failed to load project referral', err)
    res.status(500).json({ error: 'Failed to load project referral' })
  }
})

app.post('/api/projects/:id/referral-link', (req, res) => {
  try {
    const referralId = String(req.body?.referralId || '').trim()
    const suggestion = suggestReferralForProject(req.params.id)
    if (suggestion.kind !== 'suggestion' || suggestion.referralId !== referralId) {
      return res.status(409).json({ error: 'This referral is no longer the suggested match for this project.' })
    }
    const result = linkReferralToProject(referralId, req.params.id, 'admin')
    if (result.error) return res.status(409).json({ error: result.error })
    res.json(getProjectReferralContext(req.params.id))
  } catch (err) {
    logError('DB', 'Failed to link project to referral', err)
    res.status(500).json({ error: 'Failed to link project to referral' })
  }
})

app.get('/api/referral-projects', (_req, res) => {
  try {
    res.json({ links: listAllReferralProjectLinks(), review: listReferralProjectLinkReview() })
  } catch (err) {
    logError('DB', 'Failed to list referral projects', err)
    res.status(500).json({ error: 'Failed to list referral projects' })
  }
})

app.post('/api/referral-projects/:id/action', (req, res) => {
  try {
    const { action, ...payload } = req.body || {}
    const result = applyReferralProjectAction(req.params.id, String(action || ''), payload)
    if (result.error) return res.status(400).json({ error: result.error })
    res.json(getProjectReferralContext(result.link.projectId) || { link: result.link })
  } catch (err) {
    logError('DB', 'Failed to update referral project', err)
    res.status(500).json({ error: 'Failed to update referral project' })
  }
})

app.delete('/api/referral-projects/:id', (req, res) => {
  try {
    const link = getReferralProjectLink(req.params.id)
    const result = unlinkReferralProject(req.params.id)
    if (result.error) return res.status(400).json({ error: result.error })
    res.json(getProjectReferralContext(link.projectId) || { ok: true })
  } catch (err) {
    logError('DB', 'Failed to unlink referral project', err)
    res.status(500).json({ error: 'Failed to unlink referral project' })
  }
})

app.delete('/api/projects/:id', (req, res) => {
  try {
    deleteProject(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete project', err)
    res.status(500).json({ error: 'Failed to delete project' })
  }
})

app.post('/api/proposals', (req, res) => {
  try {
    const p = req.body
    if (!p.id || !p.projectId || !p.clientName || !p.title || !p.status || p.value == null)
      return res.status(400).json({ error: 'Missing fields' })
    createProposal(p)
    res.json({ id: p.id })
  } catch (err) {
    logError('DB', 'Failed to create proposal', err)
    res.status(500).json({ error: 'Failed to create proposal' })
  }
})

app.patch('/api/proposals/:id', (req, res) => {
  try {
    updateProposal(req.params.id, req.body)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update proposal', err)
    res.status(500).json({ error: 'Failed to update proposal' })
  }
})

app.delete('/api/proposals/:id', (req, res) => {
  try {
    deleteProposal(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete proposal', err)
    res.status(500).json({ error: 'Failed to delete proposal' })
  }
})

function randomAcceptToken() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`
}

app.post('/api/proposals/:id/ensure-accept-token', (req, res) => {
  try {
    const id = req.params.id
    const state = getState()
    const proposal = state.proposals.find((p) => p.id === id)
    if (!proposal) return res.status(404).json({ error: 'Proposal not found' })
    let token = proposal.acceptToken
    if (!token) {
      token = randomAcceptToken()
      updateProposal(id, { acceptToken: token })
    }
    res.json({ acceptToken: token })
  } catch (err) {
    logError('DB', 'Failed to ensure accept token', err)
    res.status(500).json({ error: 'Failed to ensure accept token' })
  }
})

// Sync proposal + project + client from Mac app so accept link works on Render (remote DB).
app.post('/api/proposals/sync-for-accept', (req, res) => {
  try {
    const { client, project, proposal } = req.body || {}
    if (!proposal || !proposal.id || !proposal.acceptToken || !project || !client) {
      return res.status(400).json({ error: 'Missing client, project, or proposal with id and acceptToken' })
    }
    const state = getState()
    const now = new Date().toISOString().slice(0, 10)
    if (!getClientById(client.id)) {
      createClient({
        id: client.id,
        name: String(client.name || '').trim() || 'Client',
        email: String(client.email || '').trim() || 'noreply@example.com',
        phone: client.phone ?? null,
        partnerName: client.partnerName ?? null,
        createdAt: client.createdAt || now,
      })
    } else {
      updateClient(client.id, {
        name: String(client.name || '').trim() || 'Client',
        email: String(client.email || '').trim() || 'noreply@example.com',
        phone: client.phone ?? null,
        partnerName: client.partnerName ?? null,
      })
    }
    if (!state.projects.find((p) => p.id === project.id)) {
      createProject({
        id: project.id,
        clientId: project.clientId,
        clientName: String(project.clientName || '').trim() || 'Project',
        title: String(project.title || '').trim() || 'Booking',
        stage: project.stage || 'proposal',
        value: Number(project.value) || 0,
        weddingDate: project.weddingDate || now,
        venue: project.venue ?? null,
        packageType: project.packageType ?? null,
        dueDate: project.dueDate || now,
        createdAt: project.createdAt ?? null,
        notes: project.notes ?? null,
        requestedArtist: project.requestedArtist ?? null,
        cloudProjectId: project.cloudProjectId ?? null,
      })
    }
    const existing = getState().proposals.find((p) => p.id === proposal.id)
    if (!existing) {
      createProposal({
        id: proposal.id,
        projectId: proposal.projectId,
        clientName: String(proposal.clientName || '').trim() || 'Client',
        title: String(proposal.title || '').trim() || 'Proposal',
        status: proposal.status || 'draft',
        value: Number(proposal.value) || 0,
        sentAt: proposal.sentAt ?? null,
        emailBody: proposal.emailBody ?? null,
        customPackageName: proposal.customPackageName ?? null,
        customPackageDetails: proposal.customPackageDetails ?? null,
        customPriceBreakdown: proposal.customPriceBreakdown ?? null,
        acceptToken: proposal.acceptToken,
      })
    } else {
      // Preserve accepted state (status, value, acceptedEnhancements) when client already accepted on Render
      const updates = {
        acceptToken: proposal.acceptToken,
        title: String(proposal.title || '').trim() || existing.title,
        clientName: String(proposal.clientName || '').trim() || existing.clientName,
        emailBody: proposal.emailBody ?? existing.emailBody,
        customPackageName: proposal.customPackageName ?? existing.customPackageName,
        customPackageDetails: proposal.customPackageDetails ?? existing.customPackageDetails,
        customPriceBreakdown: proposal.customPriceBreakdown ?? existing.customPriceBreakdown,
      }
      if (existing.status !== 'accepted') {
        updates.value = Number(proposal.value) || existing.value
        updates.status = proposal.status || existing.status
      }
      updateProposal(proposal.id, updates)
    }
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to sync proposal for accept', err)
    res.status(500).json({ error: err.message || 'Failed to sync' })
  }
})

app.get('/api/proposals/:id/accept-info', (req, res) => {
  try {
    const { token, d } = req.query
    const tokenStr = token ? String(token).trim() : null
    console.log(`[accept-info] id=${req.params.id} token=${tokenStr ? 'yes' : 'no'} d=${d ? `yes(${String(d).length}chars)` : 'no'}`)
    // When we have d + token, create or update proposal to match link (fixes stale/missing data)
    if (d && tokenStr) {
      try {
        const raw = JSON.parse(Buffer.from(String(d), 'base64').toString('utf-8'))
        const decoded = {
          title: raw.t || raw.title || 'Proposal',
          clientName: raw.n || raw.clientName || 'Client',
          value: Number(raw.v ?? raw.value) || 0,
          projectId: raw.p || raw.projectId,
          clientId: raw.ci || raw.clientId,
          clientEmail: raw.ce || raw.clientEmail,
          weddingDate: raw.w || raw.weddingDate,
          venue: raw.ve || raw.venue,
          projectTitle: raw.projectTitle,
          status: raw.s || raw.status || 'sent',
          sentAt: raw.sentAt,
        }
        const proposalId = req.params.id
        if (decoded.projectId) {
          if (decoded.clientId) {
            const existingClient = getClientById(decoded.clientId)
            if (!existingClient) {
              try { createClient({ id: decoded.clientId, name: decoded.clientName, email: decoded.clientEmail || 'noreply@example.com', phone: null, partnerName: null, createdAt: new Date().toISOString().slice(0, 10) }) } catch (_) {}
            }
            try { restoreClient(decoded.clientId) } catch (_) {}
          }
          const projectExists = getState().projects.find((p) => p.id === decoded.projectId)
          if (!projectExists) {
            try {
              createProject({ id: decoded.projectId, clientId: decoded.clientId || 'unknown', clientName: decoded.clientName, title: decoded.projectTitle || decoded.title, stage: 'proposal', value: decoded.value, weddingDate: decoded.weddingDate || new Date().toISOString().slice(0, 10), venue: decoded.venue || null, packageType: null, dueDate: new Date().toISOString().slice(0, 10), createdAt: new Date().toISOString().slice(0, 10), notes: null, requestedArtist: null, cloudProjectId: null })
            } catch (_) {}
          }
          try {
            createProposal({ id: proposalId, projectId: decoded.projectId, clientName: decoded.clientName, title: decoded.title, status: decoded.status || 'sent', value: decoded.value, sentAt: decoded.sentAt || null, emailBody: null, customPackageName: null, customPackageDetails: null, customPriceBreakdown: null, acceptToken: tokenStr })
          } catch (_) {
            const existing = getState().proposals.find((p) => p.id === proposalId)
            const updates = { acceptToken: tokenStr, clientName: decoded.clientName, title: decoded.title }
            // When d says 'sent' or 'draft', trust it (link was generated for acceptance) — override stale 'accepted' on Render
            if (!existing || existing.status !== 'accepted' || decoded.status === 'sent' || decoded.status === 'draft') {
              updates.status = decoded.status || 'sent'
              updates.value = decoded.value
            }
            updateProposal(proposalId, updates)
          }
        }
      } catch (err) { console.error('[accept-info] d param error:', err.message || err) }
    }
    const state = getState()
    let proposal = state.proposals.find((p) => p.id === req.params.id)
    if (!proposal) return res.status(404).json({ error: 'Proposal not found' })
    if (!tokenStr || proposal.acceptToken !== tokenStr) return res.status(403).json({ error: 'Invalid or expired link' })
    // When d says 'draft' or 'sent', trust the link — return form data immediately (bypass DB state)
    if (d && tokenStr) {
      try {
        const raw = JSON.parse(Buffer.from(String(d), 'base64').toString('utf-8'))
        const s = raw.s || raw.status
        if (s === 'draft' || s === 'sent') {
          return res.json({
            id: proposal.id,
            title: raw.t || raw.title || proposal.title,
            clientName: raw.n || raw.clientName || proposal.clientName,
            value: Number(raw.v ?? raw.value) || proposal.value || 0,
            alreadyAccepted: false,
          })
        }
      } catch (_) {}
    }
    if (proposal.status === 'accepted') return res.json({ ...proposal, alreadyAccepted: true })
    res.json({
      id: proposal.id,
      title: proposal.title,
      clientName: proposal.clientName,
      value: proposal.value,
      alreadyAccepted: false,
    })
  } catch (err) {
    logError('API', 'Failed to get accept info', err)
    res.status(500).json({ error: 'Failed to load proposal' })
  }
})

app.post('/api/proposals/:id/accept', async (req, res) => {
  try {
    const id = req.params.id
    const { token, d, acceptedTotal: bodyAcceptedTotal, selectedEnhancements: bodySelectedEnhancements } = req.body || {}
    const state = getState()
    let proposal = state.proposals.find((p) => p.id === id)
    if (!proposal) return res.status(404).json({ error: 'Proposal not found' })
    // Fix token mismatch via d param (same as accept-info)
    if (token && proposal.acceptToken !== token && d) {
      try {
        const raw = JSON.parse(Buffer.from(String(d), 'base64').toString('utf-8'))
        if (raw && (raw.p || raw.projectId || raw.t)) {
          updateProposal(id, { acceptToken: String(token) })
          proposal = getState().proposals.find((p) => p.id === id)
        }
      } catch (_) {}
    }
    if (!token || proposal.acceptToken !== token) return res.status(403).json({ error: 'Invalid or expired link' })
    if (proposal.status === 'accepted') return res.status(400).json({ error: 'Proposal already accepted' })

    let project = state.projects.find((p) => p.id === proposal.projectId)
    if (!project) {
      try {
        restoreProject(proposal.projectId)
        project = getState().projects.find((p) => p.id === proposal.projectId)
      } catch (_) {}
      if (!project) return res.status(400).json({ error: 'Project not found' })
    }
    const client = state.clients.find((c) => c.id === project.clientId)
    const baseUrl = (req.body && req.body.baseUrl) || process.env.APP_URL || ''

    const finalValue = Number(bodyAcceptedTotal) > 0 ? Number(bodyAcceptedTotal) : proposal.value
    const acceptedEnhancementsJson = Array.isArray(bodySelectedEnhancements) && bodySelectedEnhancements.length > 0
      ? JSON.stringify(bodySelectedEnhancements)
      : null
    updateProposal(id, { status: 'accepted', value: finalValue, acceptedEnhancements: acceptedEnhancementsJson })
    updateProject(proposal.projectId, { value: finalValue })
    let s = getState()
    proposal = s.proposals.find((p) => p.id === id)
    project = s.projects.find((p) => p.id === proposal.projectId)

    const acceptedSnapshot = buildAcceptedCommercialSnapshot(proposal, project, client, finalValue)
    const contractPackageTypeStored =
      (acceptedSnapshot.packageExperienceName && String(acceptedSnapshot.packageExperienceName).trim()) ||
      project.packageType ||
      ''

    let contract = findContractForProposalAccept(s.contracts, proposal)
    const hadContractBefore = Boolean(contract)
    const pdfMergeOverride = {
      clientName: acceptedSnapshot.clientName,
      title: acceptedSnapshot.eventTitle,
      value: acceptedSnapshot.approvedTotalValue,
      weddingDate: acceptedSnapshot.eventDate,
      venue: acceptedSnapshot.venue,
      packageType: acceptedSnapshot.packageTypeFull,
      clientEmail: acceptedSnapshot.clientEmail,
      clientPhone: acceptedSnapshot.clientPhone,
      requestedArtist: acceptedSnapshot.requestedArtistLabel,
      mergePackageTypeAsFinal: true,
    }
    if (!contract) {
      const template = (s.contractTemplates || []).find((t) => /performance/i.test(t.name)) || (s.contractTemplates || [])[0]
      const contractId = nextContractId()
      const signToken = randomAcceptToken()
      createContract({
        id: contractId,
        projectId: project.id,
        clientName: acceptedSnapshot.clientName,
        title: acceptedSnapshot.eventTitle,
        status: 'sent',
        value: acceptedSnapshot.approvedTotalValue,
        weddingDate: acceptedSnapshot.eventDate,
        venue: acceptedSnapshot.venue,
        packageType: contractPackageTypeStored,
        signedAt: null,
        createdAt: new Date().toISOString().slice(0, 10),
        templateId: template ? template.id : null,
        signToken,
        clientSignedAt: null,
        lastReminderSentAt: null,
        proposalId: id,
      })
      const contractPdf = await createContractPdfFromTemplate(template, proposal, project, client, pdfMergeOverride)
      if (contractPdf) {
        saveContractPdf(contractId, contractPdf)
      }
      s = getState()
      contract = s.contracts.find((c) => c.id === contractId)
    } else if (contract.status !== 'sent' || !contract.signToken) {
      const signToken = randomAcceptToken()
      updateContract(contract.id, { status: 'sent', signToken, proposalId: id })
      s = getState()
      contract = s.contracts.find((c) => c.id === contract.id)
    }
    if (
      contract &&
      (contract.value !== acceptedSnapshot.approvedTotalValue ||
        contract.packageType !== contractPackageTypeStored ||
        contract.clientName !== acceptedSnapshot.clientName ||
        contract.title !== acceptedSnapshot.eventTitle ||
        contract.proposalId !== id ||
        (contract.weddingDate || '') !== (acceptedSnapshot.eventDate || '') ||
        String(contract.venue ?? '') !== String(acceptedSnapshot.venue ?? ''))
    ) {
      updateContract(contract.id, {
        value: acceptedSnapshot.approvedTotalValue,
        packageType: contractPackageTypeStored,
        clientName: acceptedSnapshot.clientName,
        title: acceptedSnapshot.eventTitle,
        weddingDate: acceptedSnapshot.eventDate,
        venue: acceptedSnapshot.venue,
        proposalId: id,
      })
      s = getState()
      contract = s.contracts.find((c) => c.id === contract.id)
    }
    const signUrl = contract && contract.status === 'sent' && contract.signToken
      ? `${baseUrl.replace(/\/$/, '')}/sign/${contract.id}?token=${encodeURIComponent(contract.signToken)}`
      : ''

    let invoice = (s.invoices || []).find((inv) => inv.projectId === proposal.projectId && (inv.type === 'deposit' || inv.type === 'other'))
    const retainer = Math.round(acceptedSnapshot.approvedTotalValue * 0.5)
    const lineItems = buildDepositInvoiceLineItemsFromSnapshot(acceptedSnapshot)
    if (!invoice) {
      const invoiceId = nextId('i', s.invoices || [])
      createInvoice({
        id: invoiceId,
        projectId: project.id,
        clientName: acceptedSnapshot.clientName,
        clientEmail: acceptedSnapshot.clientEmail || undefined,
        projectTitle: `${acceptedSnapshot.eventTitle} — Retainer`,
        amount: retainer,
        status: 'sent',
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        type: 'deposit',
        lineItems,
      })
      s = getState()
      invoice = s.invoices.find((i) => i.id === invoiceId)
    } else if (invoice.type === 'deposit' && !invoice.paidAt && invoice.status !== 'paid') {
      updateInvoice(invoice.id, {
        amount: retainer,
        clientEmail: acceptedSnapshot.clientEmail || undefined,
        clientName: acceptedSnapshot.clientName,
        projectTitle: `${acceptedSnapshot.eventTitle} — Retainer`,
        lineItems,
        status: invoice.status === 'draft' ? 'sent' : invoice.status,
      })
      s = getState()
      invoice = s.invoices.find((i) => i.id === invoice.id)
    }
    if (hadContractBefore && contract) {
      s = getState()
      const cRow = s.contracts.find((x) => x.id === contract.id)
      const templateForPdf =
        (cRow?.templateId && (s.contractTemplates || []).find((t) => t.id === cRow.templateId)) ||
        (s.contractTemplates || []).find((t) => /performance/i.test(t.name)) ||
        (s.contractTemplates || [])[0]
      const cl2 = s.clients.find((x) => x.id === project.clientId)
      if (templateForPdf?.contentHtml && cRow) {
        const pdfAgain = await createContractPdfFromTemplate(templateForPdf, proposal, project, cl2, pdfMergeOverride)
        if (pdfAgain) saveContractPdf(cRow.id, pdfAgain)
      }
    }
    const invoiceViewUrl = invoice && baseUrl
      ? `${baseUrl.replace(/\/$/, '')}/invoices/view/${invoice.id}`
      : ''

    sendProposalAcceptedNotification(id).catch((err) => {
      logError('SMTP', 'Failed to send proposal accepted notification', err)
    })

    res.json({
      ok: true,
      contractId: contract?.id,
      invoiceId: invoice?.id,
      signUrl: signUrl || null,
      invoiceViewUrl: invoiceViewUrl || null,
    })
  } catch (err) {
    logError('API', 'Failed to accept proposal', err)
    res.status(500).json({ error: err.message || 'Failed to accept proposal' })
  }
})

app.post('/api/contracts', (req, res) => {
  try {
    const body = req.body
    if (!body.projectId || !body.clientName || !body.title || !body.status || body.value == null || !body.weddingDate || !body.createdAt)
      return res.status(400).json({ error: 'Missing fields' })
    const id = nextContractId()
    const c = { ...body, id }
    createContract(c)
    res.json({ id })
  } catch (err) {
    logError('DB', 'Failed to create contract', err)
    res.status(500).json({ error: 'Failed to create contract' })
  }
})

app.post('/api/contracts/:id/restore', (req, res) => {
  try {
    restoreContract(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to restore contract', err)
    res.status(500).json({ error: 'Failed to restore contract' })
  }
})

app.patch('/api/contracts/:id', (req, res) => {
  try {
    updateContract(req.params.id, req.body)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update contract', err)
    res.status(500).json({ error: 'Failed to update contract' })
  }
})

/** Load contract PDF: prefer contract's own file in CONTRACTS_DIR; fallback to template only for legacy contracts that never had a copy. Pass state when caller already has it to avoid extra getState(). */
function loadContractPdfBuffer(contract, state) {
  const signedPath = join(CONTRACTS_DIR, `${contract.id}.pdf`)
  if (existsSync(signedPath)) return readFileSync(signedPath)
  try {
    const fromDb = getContractPdfBlob(contract.id)
    if (fromDb && fromDb.length > 0) {
      try {
        ensureContractsDir()
        writeFileSync(signedPath, fromDb)
      } catch (_) {}
      return fromDb
    }
  } catch (_) {}
  // Once anyone has signed, never fall back to the raw template — stamping that would drop the other party's signature.
  if (contract?.signedAt || contract?.clientSignedAt) return null
  const templateId = contract.templateId
  if (!templateId) return null
  const s = state || getState()
  const t = s.contractTemplates.find((x) => x.id === templateId)
  if (!t || !t.fileName) return null
  const templatePath = join(TEMPLATES_CONTRACTS_DIR, t.fileName)
  if (!existsSync(templatePath)) return null
  return readFileSync(templatePath)
}

const SIGNATURE_PAGE_SIZE = [595, 842]

/** Stamp a signature: under template "Client/Agency Signature:" lines on the contract page, or under printed titles on a fallback signature page (file-based templates). */
async function stampSignature(pdfBuffer, signatureDataUrl, label, signedDate, slot = 'client', contractId = null) {
  const pdf = await PDFDocument.load(pdfBuffer)
  const pages = pdf.getPages()
  if (pages.length === 0) return pdf.save()
  const margin = 50
  let page = pages[Math.max(0, pages.length - 1)]
  let x = margin
  let y = slot === 'vendor' ? 30 : 95
  let positionFromTemplate = false

  if (contractId) {
    try {
      const sigPath = join(CONTRACTS_DIR, `${contractId}.sig.json`)
      if (existsSync(sigPath)) {
        const pos = JSON.parse(readFileSync(sigPath, 'utf8'))
        const slotPos = slot === 'vendor' ? pos.vendor : pos.client
        if (slotPos && slotPos.page >= 0 && slotPos.page < pages.length) {
          page = pages[slotPos.page]
          y = slotPos.y
          positionFromTemplate = true
        }
      }
    } catch (_) {}
  }

  const base64 = signatureDataUrl.replace(/^data:image\/png;base64,/, '')
  const imgBytes = Buffer.from(base64, 'base64')
  const img = await pdf.embedPng(imgBytes)
  const imgW = Math.min(120, img.width)
  const imgH = (img.height / img.width) * imgW

  if (positionFromTemplate) {
    // Label baseline from PDF text flow — image sits directly under the title line.
    y = Math.max(margin, y - imgH - 14)
  } else if (contractId) {
    const markerPath = join(CONTRACTS_DIR, `${contractId}.sig-page.json`)
    let layout = null
    if (existsSync(markerPath)) {
      try {
        layout = JSON.parse(readFileSync(markerPath, 'utf8'))
      } catch (_) {}
    }
    const allPages = pdf.getPages()
    const pIdx = layout?.page
    const hasHoneyBookLayout =
      layout &&
      pIdx != null &&
      pIdx >= 0 &&
      pIdx < allPages.length &&
      typeof layout.clientY === 'number' &&
      typeof layout.agencyY === 'number'

    if (hasHoneyBookLayout) {
      page = allPages[pIdx]
      const labelY = slot === 'vendor' ? layout.agencyY : layout.clientY
      y = Math.max(margin, labelY - imgH - 14)
      x = margin
    } else if (pIdx != null && pIdx >= 0 && pIdx < allPages.length) {
      // Legacy marker: page only (no printed titles)
      page = allPages[pIdx]
      x = margin
      y = slot === 'vendor' ? 280 : 460
      y = Math.max(margin + imgH + 28, Math.min(y, SIGNATURE_PAGE_SIZE[1] - margin - imgH))
    } else {
      page = pdf.addPage(SIGNATURE_PAGE_SIZE)
      const newIdx = pdf.getPages().length - 1
      const font = await pdf.embedFont(StandardFonts.Helvetica)
      const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold)
      const PH = SIGNATURE_PAGE_SIZE[1]
      let bl = PH - margin - 28
      page.drawText('Signatures', { x: margin, y: bl, size: 12, font: fontBold, color: rgb(0.22, 0.22, 0.22) })
      bl -= 36
      page.drawText('Client Signature:', { x: margin, y: bl, size: 11, font, color: rgb(0, 0, 0) })
      const clientLabelY = bl
      bl -= 130
      page.drawText('Agency Signature:', { x: margin, y: bl, size: 11, font, color: rgb(0, 0, 0) })
      const agencyLabelY = bl
      try {
        ensureContractsDir()
        writeFileSync(markerPath, JSON.stringify({ page: newIdx, clientY: clientLabelY, agencyY: agencyLabelY }))
      } catch (_) {}
      const labelY = slot === 'vendor' ? agencyLabelY : clientLabelY
      y = Math.max(margin, labelY - imgH - 14)
      x = margin
    }
  }

  page.drawImage(img, { x, y, width: imgW, height: imgH })
  const gray = { type: 'RGB', red: 0.4, green: 0.4, blue: 0.4 }
  page.drawText(label || '', { x, y: y - 14, size: 9, color: gray })
  if (signedDate) page.drawText(`Signed: ${signedDate}`, { x, y: y - 26, size: 8, color: gray })
  return pdf.save()
}

/** Re-stamp client signature after regenerating contract PDF from template (same idea as vendor-sig.json). */
async function applyStoredClientSignature(contractId, contract, pdfBuffer) {
  try {
    const p = join(CONTRACTS_DIR, `${contractId}.client-sig.json`)
    if (!existsSync(p)) return pdfBuffer
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    const signatureDataUrl = raw.signatureDataUrl
    const signedAt = raw.signedAt ? String(raw.signedAt) : ''
    if (!signatureDataUrl || typeof signatureDataUrl !== 'string') return pdfBuffer
    const label = contract?.clientName ? `${String(contract.clientName).trim()} (Client)` : 'Client'
    const stamped = await stampSignature(pdfBuffer, signatureDataUrl, label, signedAt, 'client', contractId)
    return Buffer.from(stamped)
  } catch (_) {
    return pdfBuffer
  }
}

/** Re-stamp agency signature after regenerating contract PDF from template (Render sign-info / sync fallback). */
async function applyStoredVendorSignature(contractId, pdfBuffer) {
  try {
    const p = join(CONTRACTS_DIR, `${contractId}.vendor-sig.json`)
    if (!existsSync(p)) return pdfBuffer
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    const signatureDataUrl = raw.signatureDataUrl
    const signedAt = raw.signedAt ? String(raw.signedAt) : ''
    if (!signatureDataUrl || typeof signatureDataUrl !== 'string') return pdfBuffer
    const stamped = await stampSignature(pdfBuffer, signatureDataUrl, 'Aurora Sonnet (Agency)', signedAt, 'vendor', contractId)
    return Buffer.from(stamped)
  } catch (_) {
    return pdfBuffer
  }
}

app.get('/api/contracts/:id/file', (req, res) => {
  try {
    const state = getState()
    const contract = state.contracts.find((c) => c.id === req.params.id)
    if (!contract) return res.status(404).json({ error: 'Contract not found' })
    const token = req.query.token
    if (token != null && token !== '') {
      if (!contract.signToken || contract.signToken !== token) {
        return res.status(403).json({ error: 'Invalid or expired link' })
      }
    }
    const buf = loadContractPdfBuffer(contract, state)
    if (!buf) {
      const missingSigned =
        contract.signedAt && contract.clientSignedAt
          ? 'Signed PDF is missing on this server (try re-syncing from the machine where signing finished).'
          : 'Contract PDF not available'
      return res.status(404).json({ error: missingSigned })
    }
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Cache-Control', 'private, no-store, must-revalidate')
    res.send(buf)
  } catch (err) {
    logError('API', 'Failed to read contract file', err)
    res.status(500).json({ error: err.message || 'Failed to read contract' })
  }
})

app.put('/api/contracts/:id/file', (req, res) => {
  try {
    const state = getState()
    const contract = state.contracts.find((c) => c.id === req.params.id)
    if (!contract) return res.status(404).json({ error: 'Contract not found' })
    if (contract.signedAt && contract.clientSignedAt) {
      return res.status(409).json({ error: 'Fully signed contract PDF cannot be replaced.' })
    }
    const { fileBase64 } = req.body
    if (!fileBase64 || typeof fileBase64 !== 'string') return res.status(400).json({ error: 'fileBase64 required' })
    ensureContractsDir()
    const filePath = join(CONTRACTS_DIR, `${contract.id}.pdf`)
    const buf = Buffer.from(fileBase64, 'base64')
    writeFileSync(filePath, buf)
    try {
      upsertContractPdfBlob(contract.id, buf)
    } catch (_) {}
    res.json({ ok: true })
  } catch (err) {
    logError('API', 'Failed to save contract file', err)
    res.status(500).json({ error: err.message || 'Failed to save contract file' })
  }
})

app.post('/api/contracts/:id/generate-pdf-from-template', async (req, res) => {
  try {
    const state = getState()
    const contract = state.contracts.find((c) => c.id === req.params.id)
    if (!contract) return res.status(404).json({ error: 'Contract not found' })
    const { contentHtml, mergeData } = req.body || {}
    if (!contentHtml || typeof contentHtml !== 'string') return res.status(400).json({ error: 'contentHtml required' })
    const proj = state.projects.find((p) => p.id === contract.projectId)
    const data = {
      clientName: mergeData?.clientName ?? contract.clientName ?? '',
      weddingDate: mergeData?.weddingDate ?? contract.weddingDate ?? '',
      venue: mergeData?.venue ?? contract.venue ?? '',
      packageType: mergeData?.packageType ?? contract.packageType ?? '',
      value: mergeData?.value ?? contract.value ?? 0,
      title: mergeData?.title ?? contract.title ?? '',
      clientEmail: mergeData?.clientEmail ?? '',
      clientPhone: mergeData?.clientPhone ?? '',
      requestedArtist:
        mergeData?.requestedArtist != null && String(mergeData.requestedArtist).trim() !== ''
          ? String(mergeData.requestedArtist)
          : getRequestedArtistLabel(proj?.requestedArtist),
    }
    const result = await createPdfFromEditorTemplate(contentHtml, data)
    if (!result?.buffer) return res.status(500).json({ error: 'Failed to generate PDF' })
    saveContractPdf(contract.id, result)
    res.json({ ok: true })
  } catch (err) {
    logError('API', 'Failed to generate contract PDF', err)
    res.status(500).json({ error: err.message || 'Failed to generate PDF' })
  }
})

app.post('/api/contracts/sync-for-sign', async (req, res) => {
  try {
    const { client, project, contract, template, contractFileBase64, vendorSigFileBase64, clientSigFileBase64, sigPageMarkerBase64 } = req.body || {}
    if (!contract || !contract.id) return res.status(400).json({ error: 'contract required' })
    const now = new Date().toISOString().slice(0, 10)
    const state = getState()

    if (client && client.id) {
      if (!getClientById(client.id)) {
        try { createClient({ id: client.id, name: client.name || 'Client', email: client.email || '', phone: client.phone ?? null, partnerName: client.partnerName ?? null, createdAt: client.createdAt || now }) } catch (_) {}
      }
      try { restoreClient(client.id) } catch (_) {}
    }
    if (project && project.id) {
      if (!getState().projects.find((p) => p.id === project.id)) {
        try { createProject({ id: project.id, clientId: project.clientId || client?.id || 'unknown', clientName: project.clientName || '', title: project.title || '', stage: project.stage || 'booked', value: Number(project.value) || 0, weddingDate: project.weddingDate || now, venue: project.venue ?? null, packageType: project.packageType ?? null, dueDate: project.dueDate || now, createdAt: project.createdAt || now, notes: project.notes ?? null, requestedArtist: project.requestedArtist ?? null, cloudProjectId: project.cloudProjectId ?? null }) } catch (_) {}
      }
      try { restoreProject(project.id) } catch (_) {}
    }

    if (template && template.id) {
      const existingT = getState().contractTemplates.find((t) => t.id === template.id)
      if (!existingT) {
        try { createContractTemplate({ id: template.id, name: template.name || 'Performance Agreement', fileName: template.fileName || '', createdAt: template.createdAt || now, contentHtml: template.contentHtml ?? null }) } catch (_) {}
      } else if (template.contentHtml && !existingT.contentHtml) {
        try { updateContractTemplate(template.id, { name: template.name || existingT.name, contentHtml: template.contentHtml }) } catch (_) {}
      }
    }

    const existing = getState().contracts.find((c) => c.id === contract.id)
    if (!existing) {
      createContract({
        id: contract.id, projectId: contract.projectId, clientName: contract.clientName || '', title: contract.title || '',
        status: contract.status || 'sent', value: Number(contract.value) || 0, weddingDate: contract.weddingDate || '',
        venue: contract.venue ?? null, packageType: contract.packageType ?? null, signedAt: contract.signedAt ?? null,
        createdAt: contract.createdAt || now, templateId: contract.templateId ?? template?.id ?? null,
        signToken: contract.signToken ?? null, clientSignedAt: contract.clientSignedAt ?? null, lastReminderSentAt: null,
        proposalId: contract.proposalId ?? null,
      })
    } else {
      updateContract(contract.id, {
        projectId: contract.projectId || existing.projectId,
        signToken: contract.signToken || existing.signToken,
        status: contract.status || existing.status,
        value: Number(contract.value) || existing.value,
        clientName: contract.clientName || existing.clientName,
        title: contract.title || existing.title,
        templateId: contract.templateId ?? template?.id ?? existing.templateId,
        weddingDate: contract.weddingDate || existing.weddingDate,
        venue: contract.venue ?? existing.venue,
        packageType: contract.packageType ?? existing.packageType,
        signedAt: contract.signedAt ?? existing.signedAt,
        clientSignedAt: contract.clientSignedAt ?? existing.clientSignedAt,
        proposalId: contract.proposalId ?? existing.proposalId ?? null,
      })
    }

    if (vendorSigFileBase64 && typeof vendorSigFileBase64 === 'string' && contract.id) {
      try {
        ensureContractsDir()
        writeFileSync(join(CONTRACTS_DIR, `${contract.id}.vendor-sig.json`), Buffer.from(vendorSigFileBase64, 'base64'))
      } catch (_) {}
    }

    if (clientSigFileBase64 && typeof clientSigFileBase64 === 'string' && contract.id) {
      try {
        ensureContractsDir()
        writeFileSync(join(CONTRACTS_DIR, `${contract.id}.client-sig.json`), Buffer.from(clientSigFileBase64, 'base64'))
      } catch (_) {}
    }

    if (sigPageMarkerBase64 && typeof sigPageMarkerBase64 === 'string' && contract.id) {
      try {
        ensureContractsDir()
        writeFileSync(join(CONTRACTS_DIR, `${contract.id}.sig-page.json`), Buffer.from(sigPageMarkerBase64, 'base64'))
      } catch (_) {}
    }

    if (contractFileBase64 && typeof contractFileBase64 === 'string') {
      try {
        saveContractPdf(contract.id, Buffer.from(contractFileBase64, 'base64'))
      } catch (_) {}
    } else if (template && template.contentHtml) {
      const c = getState().contracts.find((x) => x.id === contract.id)
      if (c) {
        const t = getState().contractTemplates.find((x) => x.id === c.templateId)
        if (t) {
          const proj = getState().projects.find((p) => p.id === c.projectId)
          const proposal = pickProposalForContract(getState(), c.projectId, c)
          const cl = client?.id ? getClientById(client.id) : null
          const override = {
            clientName: contract.clientName,
            clientEmail: client?.email,
            weddingDate: contract.weddingDate,
            venue: contract.venue,
            packageType: contract.packageType,
            value: contract.value,
            title: contract.title,
          }
          const pdfResult = await createContractPdfFromTemplate(t, proposal, proj, cl, override)
          if (pdfResult) {
            let buf = pdfResult.buffer
            buf = await applyStoredClientSignature(c.id, c, buf)
            buf = await applyStoredVendorSignature(c.id, buf)
            saveContractPdf(c.id, { ...pdfResult, buffer: buf })
          }
        }
      }
    }

    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to sync contract for sign', err)
    res.status(500).json({ error: err.message || 'Failed to sync' })
  }
})

app.post('/api/contracts/:id/push-to-render', async (req, res) => {
  try {
    const { id } = req.params
    const baseUrl = ((req.body && req.body.baseUrl) || '').toString().trim().replace(/\/$/, '')
    if (!baseUrl || !baseUrl.startsWith('http')) return res.status(400).json({ error: 'Missing or invalid baseUrl' })
    const state = getState()
    const contract = state.contracts.find((c) => c.id === id)
    if (!contract) return res.status(404).json({ error: 'Contract not found locally' })
    const project = state.projects.find((p) => p.id === contract.projectId)
    const client = project ? state.clients.find((c) => c.id === project.clientId) : null
    const template = contract.templateId ? state.contractTemplates.find((t) => t.id === contract.templateId) : (state.contractTemplates || [])[0]
    const payload = {
      client: client ? { id: client.id, name: client.name, email: client.email, phone: client.phone, partnerName: client.partnerName, createdAt: client.createdAt } : undefined,
      project: project ? { id: project.id, clientId: project.clientId, clientName: project.clientName, title: project.title, stage: project.stage, value: project.value, weddingDate: project.weddingDate, venue: project.venue, packageType: project.packageType, dueDate: project.dueDate, createdAt: project.createdAt, notes: project.notes, requestedArtist: project.requestedArtist, cloudProjectId: project.cloudProjectId } : undefined,
      contract: { id: contract.id, projectId: contract.projectId, clientName: contract.clientName, title: contract.title, status: contract.status, value: contract.value, weddingDate: contract.weddingDate, venue: contract.venue, packageType: contract.packageType, signedAt: contract.signedAt, createdAt: contract.createdAt, templateId: contract.templateId, signToken: contract.signToken, clientSignedAt: contract.clientSignedAt, proposalId: contract.proposalId },
      contractFileBase64: (() => {
        const buf = loadContractPdfBuffer(contract, state)
        return buf ? buf.toString('base64') : undefined
      })(),
      vendorSigFileBase64: (() => {
        const p = join(CONTRACTS_DIR, `${id}.vendor-sig.json`)
        if (!existsSync(p)) return undefined
        try {
          return readFileSync(p).toString('base64')
        } catch (_) {
          return undefined
        }
      })(),
      clientSigFileBase64: (() => {
        const p = join(CONTRACTS_DIR, `${id}.client-sig.json`)
        if (!existsSync(p)) return undefined
        try {
          return readFileSync(p).toString('base64')
        } catch (_) {
          return undefined
        }
      })(),
      sigPageMarkerBase64: (() => {
        const p = join(CONTRACTS_DIR, `${id}.sig-page.json`)
        if (!existsSync(p)) return undefined
        try {
          return readFileSync(p).toString('base64')
        } catch (_) {
          return undefined
        }
      })(),
      template: template ? { id: template.id, name: template.name, fileName: template.fileName, createdAt: template.createdAt, contentHtml: template.contentHtml } : undefined,
    }
    const syncUrl = `${baseUrl}/api/contracts/sync-for-sign`
    let lastErr = null
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), PROXY_STATE_TIMEOUT_MS)
        const response = await fetch(syncUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload), signal: controller.signal,
        }).finally(() => clearTimeout(timeoutId))
        const data = await response.json().catch(() => ({}))
        if (response.ok) return res.json({ ok: true })
        lastErr = `Render returned ${response.status}: ${JSON.stringify(data)}`
        console.error(`[ContractPush] attempt ${attempt + 1}: ${lastErr}`)
      } catch (e) {
        lastErr = e.name === 'AbortError' ? 'Timeout' : (e.message || 'Unknown error')
        console.error(`[ContractPush] attempt ${attempt + 1}: ${lastErr}`)
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 5000))
    }
    res.status(502).json({ error: lastErr || 'Could not reach Render after 3 attempts' })
  } catch (err) {
    console.error('[ContractPush] Failed:', err.message || err)
    res.status(502).json({ error: err.message || 'Could not reach Render' })
  }
})

app.post('/api/invoices/sync-for-view', (req, res) => {
  try {
    const { client, project, invoice } = req.body || {}
    if (!invoice || !invoice.id) return res.status(400).json({ error: 'invoice required' })
    const now = new Date().toISOString().slice(0, 10)
    const state = getState()
    if (client?.id) {
      if (!getClientById(client.id)) {
        try { createClient({ id: client.id, name: client.name || 'Client', email: client.email || '', phone: client.phone ?? null, partnerName: client.partnerName ?? null, createdAt: client.createdAt || now }) } catch (_) {}
      }
      try { restoreClient(client.id) } catch (_) {}
    }
    if (project?.id) {
      if (!getState().projects.find((p) => p.id === project.id)) {
        try { createProject({ id: project.id, clientId: project.clientId || client?.id || 'unknown', clientName: project.clientName || '', title: project.title || '', stage: project.stage || 'booked', value: Number(project.value) || 0, weddingDate: project.weddingDate || now, venue: project.venue ?? null, packageType: project.packageType ?? null, dueDate: project.dueDate || now, createdAt: project.createdAt || now, notes: null, requestedArtist: null, cloudProjectId: null }) } catch (_) {}
      }
      try { restoreProject(project.id) } catch (_) {}
    }
    const existing = getState().invoices.find((i) => i.id === invoice.id)
    if (!existing) {
      createInvoice({
        id: invoice.id, projectId: invoice.projectId || null, clientName: invoice.clientName || '', clientEmail: invoice.clientEmail || '', projectTitle: invoice.projectTitle || '',
        amount: Number(invoice.amount) || 0, status: invoice.status || 'sent', dueDate: invoice.dueDate || now, type: invoice.type || 'deposit',
        lineItems: invoice.lineItems || [{ description: 'Retainer', quantity: 1, unitPrice: Number(invoice.amount) || 0 }],
      })
    } else {
      updateInvoice(invoice.id, { amount: Number(invoice.amount) || existing.amount, clientEmail: invoice.clientEmail ?? existing.clientEmail, projectTitle: invoice.projectTitle ?? existing.projectTitle, lineItems: invoice.lineItems ?? existing.lineItems, status: invoice.status || existing.status })
    }
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to sync invoice for view', err)
    res.status(500).json({ error: err.message || 'Failed to sync' })
  }
})

app.post('/api/invoices/:id/push-to-render', async (req, res) => {
  try {
    const { id } = req.params
    const baseUrl = ((req.body && req.body.baseUrl) || '').toString().trim().replace(/\/$/, '')
    if (!baseUrl || !baseUrl.startsWith('http')) return res.status(400).json({ error: 'Missing or invalid baseUrl' })
    const state = getState()
    const invoice = state.invoices.find((i) => i.id === id)
    if (!invoice) return res.status(404).json({ error: 'Invoice not found locally' })
    const project = state.projects.find((p) => p.id === invoice.projectId)
    const client = project ? state.clients.find((c) => c.id === project.clientId) : null
    const payload = {
      client: client ? { id: client.id, name: client.name, email: client.email, phone: client.phone, partnerName: client.partnerName, createdAt: client.createdAt } : undefined,
      project: project ? { id: project.id, clientId: project.clientId, clientName: project.clientName, title: project.title, stage: project.stage, value: project.value, weddingDate: project.weddingDate, venue: project.venue, packageType: project.packageType, dueDate: project.dueDate, createdAt: project.createdAt, notes: project.notes, requestedArtist: project.requestedArtist, cloudProjectId: project.cloudProjectId } : undefined,
      invoice: { id: invoice.id, projectId: invoice.projectId, clientName: invoice.clientName, clientEmail: invoice.clientEmail, projectTitle: invoice.projectTitle, amount: invoice.amount, status: invoice.status, dueDate: invoice.dueDate, type: invoice.type, lineItems: invoice.lineItems },
    }
    const syncUrl = `${baseUrl}/api/invoices/sync-for-view`
    let lastErr = null
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), PROXY_STATE_TIMEOUT_MS)
        const response = await fetch(syncUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload), signal: controller.signal,
        }).finally(() => clearTimeout(timeoutId))
        const data = await response.json().catch(() => ({}))
        if (response.ok) return res.json({ ok: true })
        lastErr = `Render returned ${response.status}: ${JSON.stringify(data)}`
        console.error(`[InvoicePush] attempt ${attempt + 1}: ${lastErr}`)
      } catch (e) {
        lastErr = e.name === 'AbortError' ? 'Timeout' : (e.message || 'Unknown error')
        console.error(`[InvoicePush] attempt ${attempt + 1}: ${lastErr}`)
      }
      if (attempt < 2) await new Promise((r) => setTimeout(r, 5000))
    }
    res.status(502).json({ error: lastErr || 'Could not reach Render after 3 attempts' })
  } catch (err) {
    console.error('[InvoicePush] Failed:', err.message || err)
    res.status(502).json({ error: err.message || 'Could not reach Render' })
  }
})

app.get('/api/contracts/:id/sign-info', async (req, res) => {
  try {
    const { token, d } = req.query
    let state = getState()
    let contract = state.contracts.find((c) => c.id === req.params.id)

    if ((!contract || contract.signToken !== String(token)) && d) {
      try {
        const raw = JSON.parse(Buffer.from(String(d), 'base64').toString('utf-8'))
        const decoded = {
          clientName: raw.n || raw.clientName || '',
          title: raw.ti || raw.title || '',
          projectId: raw.p || raw.projectId || '',
          value: Number(raw.v ?? raw.value) || 0,
          weddingDate: raw.w || raw.weddingDate || '',
          venue: raw.ve || raw.venue || '',
          packageType: raw.pk || raw.packageType || '',
          templateId: raw.tm || raw.templateId || null,
          templateHtml: raw.th || raw.templateHtml || null,
          templateName: raw.tn || raw.templateName || null,
          clientId: raw.ci || raw.clientId || null,
          clientEmail: raw.ce || raw.clientEmail || null,
          signedAt: raw.sa || raw.signedAt || null,
        }
        const now = new Date().toISOString().slice(0, 10)
        const contractId = req.params.id
        const signToken = String(token)

        if (decoded.clientId) {
          const existingClient = getClientById(decoded.clientId)
          if (!existingClient) {
            try { createClient({ id: decoded.clientId, name: decoded.clientName, email: decoded.clientEmail || '', phone: null, partnerName: null, createdAt: now }) } catch (_) {}
          } else {
            updateClient(decoded.clientId, { name: decoded.clientName || existingClient.name, email: decoded.clientEmail ?? existingClient.email ?? '' })
          }
          try { restoreClient(decoded.clientId) } catch (_) {}
        }
        if (decoded.projectId) {
          const existingProject = getState().projects.find((p) => p.id === decoded.projectId)
          if (!existingProject) {
            try { createProject({ id: decoded.projectId, clientId: decoded.clientId || 'unknown', clientName: decoded.clientName, title: decoded.title, stage: 'booked', value: decoded.value, weddingDate: decoded.weddingDate || now, venue: decoded.venue || null, packageType: decoded.packageType || null, dueDate: now, createdAt: now, notes: null, requestedArtist: null, cloudProjectId: null }) } catch (_) {}
          } else {
            updateProject(decoded.projectId, { clientName: decoded.clientName || existingProject.clientName, title: decoded.title || existingProject.title, value: decoded.value ?? existingProject.value, weddingDate: decoded.weddingDate || existingProject.weddingDate, venue: decoded.venue ?? existingProject.venue })
          }
          try { restoreProject(decoded.projectId) } catch (_) {}
        }
        if (decoded.templateId && decoded.templateHtml) {
          const existingT = getState().contractTemplates.find((t) => t.id === decoded.templateId)
          if (!existingT) {
            try { createContractTemplate({ id: decoded.templateId, name: decoded.templateName || 'Performance Agreement', fileName: '', createdAt: now, contentHtml: decoded.templateHtml }) } catch (_) {}
          }
        }

        if (!contract) {
          try {
            createContract({
              id: contractId,
              projectId: decoded.projectId,
              clientName: decoded.clientName,
              title: decoded.title,
              status: 'sent',
              value: decoded.value,
              weddingDate: decoded.weddingDate || now,
              venue: decoded.venue || null,
              packageType: decoded.packageType || null,
              signedAt: decoded.signedAt || null,
              createdAt: now,
              templateId: decoded.templateId,
              signToken,
              clientSignedAt: null,
              lastReminderSentAt: null,
              proposalId: null,
            })
          } catch (_) {
            updateContract(contractId, {
              signToken,
              status: 'sent',
              templateId: decoded.templateId || undefined,
              clientSignedAt: null,
              clientName: decoded.clientName,
              title: decoded.title,
              weddingDate: decoded.weddingDate || now,
              venue: decoded.venue || null,
              ...(decoded.signedAt ? { signedAt: decoded.signedAt } : {}),
            })
          }
        } else {
          updateContract(contractId, {
            signToken,
            status: 'sent',
            templateId: decoded.templateId || contract.templateId,
            clientSignedAt: null,
            clientName: decoded.clientName || contract.clientName,
            title: decoded.title || contract.title,
            weddingDate: decoded.weddingDate || contract.weddingDate,
            venue: decoded.venue ?? contract.venue,
            ...(decoded.signedAt ? { signedAt: decoded.signedAt } : {}),
          })
        }

        state = getState()
        contract = state.contracts.find((c) => c.id === contractId)

        // Regenerate PDF from d only when none on disk — avoids wiping agency-signed PDF from sync.
        const pdfPath = join(CONTRACTS_DIR, `${contractId}.pdf`)
        if (contract && !existsSync(pdfPath)) {
          const t = state.contractTemplates.find((x) => x.id === contract.templateId)
          if (t && (t.contentHtml || t.fileName)) {
            const proj = state.projects.find((p) => p.id === contract.projectId)
            const proposal = pickProposalForContract(state, contract.projectId, contract)
            const cl = decoded.clientId ? getClientById(decoded.clientId) : null
            const override = { clientName: decoded.clientName, clientEmail: decoded.clientEmail, weddingDate: decoded.weddingDate, venue: decoded.venue, packageType: decoded.packageType, value: decoded.value, title: decoded.title }
            const pdfResult = await createContractPdfFromTemplate(t, proposal, proj, cl, override)
            if (pdfResult) {
              let buf = pdfResult.buffer
              buf = await applyStoredClientSignature(contract.id, contract, buf)
              buf = await applyStoredVendorSignature(contract.id, buf)
              saveContractPdf(contract.id, { ...pdfResult, buffer: buf })
            }
          }
        }
      } catch (err) { console.error('[sign-info] d param error:', err.message || err) }
    }

    // When d is present and contract has clientSignedAt, clear it so client can sign (fixes stale Render state)
    if (d && contract && contract.clientSignedAt) {
      updateContract(req.params.id, { clientSignedAt: null })
      contract = getState().contracts.find((c) => c.id === req.params.id)
    }

    if (!contract) return res.status(404).json({ error: 'Contract not found' })
    if (contract.status !== 'sent' || !contract.signToken || contract.signToken !== String(token)) {
      return res.status(403).json({ error: 'Invalid or expired signing link' })
    }
    if (contract.clientSignedAt) {
      return res.json({ ...contract, awaiting: 'vendor', message: 'Client has signed. Awaiting vendor signature.' })
    }
    // Agency must sign before the client so the PDF they receive already includes Aurora Sonnet's signature.
    if (!contract.signedAt) {
      return res.json({
        ...contract,
        awaiting: 'pending_agency',
        message:
          'Aurora Sonnet will sign this agreement first. Please use this link again after they notify you, or contact them if you need help.',
      })
    }
    let pdfBuf = loadContractPdfBuffer(contract, state)
    if (!pdfBuf) {
      try {
        const proj = state.projects.find((p) => p.id === contract.projectId)
        const cl = proj ? getClientById(proj.clientId) : null
        const basicHtml = `<h1>Performance Agreement</h1><p>Client: ${contract.clientName}</p><p>Event: ${contract.title}</p><p>Date: ${contract.weddingDate || 'TBD'}</p><p>Venue: ${contract.venue || 'TBD'}</p><p>Investment: $${(contract.value || 0).toLocaleString()}</p><p>Package: ${contract.packageType || proj?.packageType || 'Standard'}</p>`
        const fallbackResult = await createPdfFromEditorTemplate(basicHtml, { clientName: cl?.name || contract.clientName, clientEmail: cl?.email || '', weddingDate: contract.weddingDate, venue: contract.venue, packageType: contract.packageType, value: contract.value, title: contract.title })
        if (fallbackResult?.buffer) { saveContractPdf(contract.id, fallbackResult); pdfBuf = fallbackResult.buffer }
      } catch (_) {}
    }
    if (!pdfBuf) {
      return res.status(400).json({ error: 'Contract PDF not available. Please ask the sender to generate the contract first.' })
    }
    res.json({ ...contract, awaiting: 'client', message: 'Please sign below.' })
  } catch (err) {
    logError('DB', 'Failed to load signing info', err)
    res.status(500).json({ error: err.message || 'Failed to load signing info' })
  }
})

app.post('/api/contracts/:id/sign-client', async (req, res) => {
  try {
    const { token, signatureDataUrl } = req.body
    if (!token || !signatureDataUrl) return res.status(400).json({ error: 'token and signatureDataUrl required' })
    const state = getState()
    const contract = state.contracts.find((c) => c.id === req.params.id)
    if (!contract) return res.status(404).json({ error: 'Contract not found' })
    if (contract.status !== 'sent' || contract.signToken !== token) {
      return res.status(403).json({ error: 'Invalid or expired signing link' })
    }
    if (contract.clientSignedAt) return res.status(400).json({ error: 'Client has already signed' })
    if (!contract.signedAt) {
      return res.status(403).json({
        error: 'Signing is not open yet. Aurora Sonnet must sign the agreement before you can sign.',
      })
    }
    const buf = loadContractPdfBuffer(contract, state)
    if (!buf) return res.status(400).json({ error: 'Contract PDF not available' })
    ensureContractsDir()
    const clientSignedAt = new Date().toISOString().slice(0, 10)
    const signedPdf = await stampSignature(buf, signatureDataUrl, `${contract.clientName} (Client)`, clientSignedAt, 'client', contract.id)
    writeFileSync(join(CONTRACTS_DIR, `${contract.id}.pdf`), signedPdf)
    try {
      upsertContractPdfBlob(contract.id, signedPdf)
    } catch (_) {}
    try {
      ensureContractsDir()
      writeFileSync(
        join(CONTRACTS_DIR, `${contract.id}.client-sig.json`),
        JSON.stringify({ signatureDataUrl, signedAt: clientSignedAt }),
      )
    } catch (_) {}
    const fullySigned = Boolean(contract.signedAt)
    updateContract(contract.id, { clientSignedAt, ...(fullySigned ? { status: 'signed' } : {}) })
    if (fullySigned) ensureSecuredBookingCalendarDates()
    if (fullySigned) {
      sendFullySignedContractPdfEmails(contract.id).catch((err) => {
        logError('SMTP', 'Failed to send fully signed contract PDF emails', err)
      })
    } else {
      sendContractSignedNotification(contract.id, clientSignedAt).catch((err) => {
        logError('SMTP', 'Failed to send contract signed notification email', err)
      })
    }
    res.json({
      ok: true,
      clientSignedAt,
      agencySignedAt: contract.signedAt || null,
      fullySigned,
    })
  } catch (err) {
    logError('API', 'Failed to sign (client)', err)
    res.status(500).json({ error: err.message || 'Failed to sign' })
  }
})

app.post('/api/contracts/:id/sign-vendor', async (req, res) => {
  try {
    const { signatureDataUrl } = req.body
    if (!signatureDataUrl) return res.status(400).json({ error: 'signatureDataUrl required' })
    const state = getState()
    const contract = state.contracts.find((c) => c.id === req.params.id)
    if (!contract) return res.status(404).json({ error: 'Contract not found' })
    // Allow vendor to sign before or after client (agency-sign-first workflow)
    const buf = loadContractPdfBuffer(contract, state)
    if (!buf) return res.status(400).json({ error: 'Contract PDF not available' })
    ensureContractsDir()
    const signedAt = new Date().toISOString().slice(0, 10)
    const signedPdf = await stampSignature(buf, signatureDataUrl, 'Aurora Sonnet (Agency)', signedAt, 'vendor', contract.id)
    writeFileSync(join(CONTRACTS_DIR, `${contract.id}.pdf`), signedPdf)
    try {
      upsertContractPdfBlob(contract.id, signedPdf)
    } catch (_) {}
    try {
      ensureContractsDir()
      writeFileSync(join(CONTRACTS_DIR, `${contract.id}.vendor-sig.json`), JSON.stringify({ signatureDataUrl, signedAt }))
    } catch (_) {}
    const fullySigned = Boolean(contract.clientSignedAt)
    updateContract(contract.id, { signedAt, ...(fullySigned ? { status: 'signed' } : {}) })
    ensureSecuredBookingCalendarDates()
    if (fullySigned) {
      sendFullySignedContractPdfEmails(contract.id).catch((err) => {
        logError('SMTP', 'Failed to send fully signed contract PDF emails', err)
      })
    }
    res.json({ ok: true, signedAt })
  } catch (err) {
    logError('API', 'Failed to sign (vendor)', err)
    res.status(500).json({ error: err.message || 'Failed to sign' })
  }
})

const CONTRACT_REMINDER_THROTTLE_DAYS = 3
async function sendContractReminderEmail(contractId, baseUrl = '') {
  if (!reminderTransporter) return { sent: false, error: 'SMTP not configured' }
  const state = getState()
  const contract = state.contracts.find((c) => c.id === contractId)
  if (!contract) return { sent: false, error: 'Contract not found' }
  if (contract.status !== 'sent' || contract.clientSignedAt) return { sent: false, error: 'Contract not awaiting client signature' }
  let project = state.projects.find((p) => p.id === contract.projectId)
  if (!project) project = state.projects.find((p) => p.cloudProjectId === contract.projectId)
  if (!project) project = state.projects.find((p) => p.clientName === contract.clientName && p.title === contract.title)
  if (!project) {
    const clientByContract = state.clients.find((c) => c.name === contract.clientName || (contract.clientName && contract.clientName.includes(c.name)))
    if (clientByContract) project = state.projects.find((p) => p.clientId === clientByContract.id && (p.title === contract.title || p.clientName === contract.clientName))
  }
  const client = project ? state.clients.find((c) => c.id === project.clientId) : null
  const toEmail = (client?.email || '').trim()
  if (!toEmail) return { sent: false, error: 'No client email for this contract. Add the client email in their contact details.' }
  const lastSent = contract.lastReminderSentAt || ''
  if (lastSent) {
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - CONTRACT_REMINDER_THROTTLE_DAYS)
    if (lastSent.slice(0, 10) >= cutoff.toISOString().slice(0, 10)) return { sent: false, error: 'Reminder already sent recently. Wait a few days before sending again.' }
  }
  const signUrl = baseUrl ? `${baseUrl.replace(/\/$/, '')}/sign/${contract.id}?token=${encodeURIComponent(contract.signToken || '')}` : ''
  const firstName = (contract.clientName || '').split(/\s+/)[0] || 'there'
  const subject = `Please sign your contract: ${contract.title}`
  const text =
    `Hi ${firstName},\n\nThis is a friendly reminder to sign your contract for ${contract.title}.\n\n` +
    (signUrl ? `Sign here: ${signUrl}\n\n` : '') +
    `Thank you!\n\nBest,\nAurora Sonnet`
  await reminderTransporter.sendMail({
    from: SMTP_FROM,
    to: toEmail,
    subject,
    text,
  })
  const sentAt = new Date().toISOString()
  updateContract(contractId, { lastReminderSentAt: sentAt })
  return { sent: true, sentAt }
}

app.post('/api/contracts/:id/send-reminder', async (req, res) => {
  try {
    const { id } = req.params
    const baseUrl = (req.body && req.body.baseUrl) || process.env.APP_URL || ''
    const result = await sendContractReminderEmail(id, baseUrl)
    if (!result.sent) {
      const status = result.error === 'SMTP not configured' ? 503 : 400
      return res.status(status).json({ ok: false, error: result.error })
    }
    res.json({ ok: true, sentAt: result.sentAt })
  } catch (err) {
    logError('SMTP', 'Failed to send contract reminder', err)
    res.status(500).json({ error: 'Failed to send reminder email' })
  }
})

app.delete('/api/contracts/:id', (req, res) => {
  try {
    const id = req.params.id
    // Soft-delete only: keep PDF/signature files so Undo can restore the same agreement.
    deleteContract(id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete contract', err)
    res.status(500).json({ error: 'Failed to delete contract' })
  }
})

app.get('/api/invoices/:id', (req, res) => {
  try {
    const inv = getState().invoices.find((i) => i.id === req.params.id)
    if (!inv) return res.status(404).json({ error: 'Invoice not found' })
    res.json(inv)
  } catch (err) {
    logError('API', 'Failed to get invoice', err)
    res.status(500).json({ error: err.message || 'Failed to get invoice' })
  }
})

app.post('/api/invoices', (req, res) => {
  try {
    const i = req.body
    if (!i.id || !i.clientName || !i.projectTitle || i.amount == null || !i.status || !i.dueDate)
      return res.status(400).json({ error: 'Missing fields' })
    const amount = Number(i.amount)
    if (Number.isNaN(amount) || amount < 0)
      return res.status(400).json({ error: 'Amount must be a non-negative number' })
    if (Array.isArray(i.lineItems) && i.lineItems.length > 0) {
      for (let idx = 0; idx < i.lineItems.length; idx++) {
        const li = i.lineItems[idx]
        if (!li || typeof li.description !== 'string' || String(li.description).trim() === '')
          return res.status(400).json({ error: `Line item ${idx + 1}: description required` })
        const qty = Number(li.quantity)
        const price = Number(li.unitPrice)
        if (Number.isNaN(qty) || qty < 0 || Number.isNaN(price) || price < 0)
          return res.status(400).json({ error: `Line item ${idx + 1}: quantity and unit price must be non-negative numbers` })
      }
    }
    const result = createInvoice({ ...i, amount })
    res.json({ id: result.id, invoiceNumber: result.invoiceNumber })
  } catch (err) {
    logError('DB', 'Failed to create invoice', err)
    res.status(500).json({ error: 'Failed to create invoice' })
  }
})

app.patch('/api/invoices/:id', (req, res) => {
  try {
    const previousInvoice = getState().invoices.find((i) => i.id === req.params.id)
    const updates = { ...req.body }
    if (updates.amount != null) {
      const amount = Number(updates.amount)
      if (Number.isNaN(amount) || amount < 0)
        return res.status(400).json({ error: 'Amount must be a non-negative number' })
      updates.amount = amount
    }
    if (Array.isArray(updates.lineItems) && updates.lineItems.length > 0) {
      for (let idx = 0; idx < updates.lineItems.length; idx++) {
        const li = updates.lineItems[idx]
        if (!li || typeof li.description !== 'string' || String(li.description).trim() === '')
          return res.status(400).json({ error: `Line item ${idx + 1}: description required` })
        const qty = Number(li.quantity)
        const price = Number(li.unitPrice)
        if (Number.isNaN(qty) || qty < 0 || Number.isNaN(price) || price < 0)
          return res.status(400).json({ error: `Line item ${idx + 1}: quantity and unit price must be non-negative numbers` })
      }
    }
    updateInvoice(req.params.id, updates)
    if (updates.status === 'paid' || updates.paidAt) {
      ensureSecuredBookingCalendarDates()
      const wasAlreadyPaid = Boolean(previousInvoice?.paidAt || previousInvoice?.status === 'paid')
      if (!wasAlreadyPaid) {
        const paidAt = typeof updates.paidAt === 'string' && updates.paidAt ? updates.paidAt : new Date().toISOString().slice(0, 10)
        sendInvoicePaidNotification(req.params.id, paidAt).catch((err) => {
          logError('SMTP', 'Failed to send invoice paid notification email', err)
        })
      }
    }
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update invoice', err)
    res.status(500).json({ error: 'Failed to update invoice' })
  }
})

app.delete('/api/invoices/:id', (req, res) => {
  try {
    deleteInvoice(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete invoice', err)
    res.status(500).json({ error: 'Failed to delete invoice' })
  }
})

// Send overdue "please pay" reminder email to client (uses SMTP)
const REMINDER_THROTTLE_DAYS = 5
function isOverdue(inv) {
  if (!inv || inv.status === 'paid') return false
  if (inv.status !== 'sent') return false
  const today = new Date().toISOString().slice(0, 10)
  return inv.dueDate && inv.dueDate < today
}
async function sendInvoiceReminderEmail(invoiceId, baseUrl = '') {
  if (!reminderTransporter) return { sent: false, error: 'SMTP not configured' }
  const state = getState()
  const inv = state.invoices.find((i) => i.id === invoiceId)
  if (!inv) return { sent: false, error: 'Invoice not found' }
  if (inv.status === 'paid') return { sent: false, error: 'Invoice already paid' }
  const toEmail = (inv.clientEmail || '').trim()
  if (!toEmail) return { sent: false, error: 'No client email on invoice' }
  const viewUrl = baseUrl ? `${baseUrl.replace(/\/$/, '')}/invoices/view/${inv.id}` : ''
  const firstName = (inv.clientName || '').split(/\s+/)[0] || 'there'
  const subject = `Friendly reminder: Invoice for ${inv.projectTitle} is past due`
  const text =
    `Hi ${firstName},\n\nThis is a friendly reminder that the following invoice is past due:\n\n` +
    `Invoice: ${inv.projectTitle}\nAmount: $${Number(inv.amount).toLocaleString()}\nDue date: ${inv.dueDate}\n\n` +
    (viewUrl ? `Pay with card (view invoice and pay securely): ${viewUrl}\n\n` : '') +
    `If you've already paid, please disregard this message. Thank you!\n\nBest,\nAurora Sonnet`
  await reminderTransporter.sendMail({
    from: SMTP_FROM,
    to: toEmail,
    subject,
    text,
  })
  const sentAt = new Date().toISOString()
  updateInvoice(invoiceId, { lastReminderSentAt: sentAt })
  return { sent: true, sentAt }
}

async function sendOverdueInvoiceReminders() {
  if (!reminderTransporter) return { sent: 0 }
  const baseUrl = process.env.APP_URL || ''
  const state = getState()
  const today = new Date().toISOString().slice(0, 10)
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - REMINDER_THROTTLE_DAYS)
  const cutoffIso = cutoff.toISOString().slice(0, 10)
  const overdue = (state.invoices || []).filter((inv) => {
    if (!isOverdue(inv)) return false
    if (!(inv.clientEmail || '').trim()) return false
    const last = inv.lastReminderSentAt || ''
    return !last || last.slice(0, 10) < cutoffIso
  })
  let sent = 0
  for (const inv of overdue) {
    const result = await sendInvoiceReminderEmail(inv.id, baseUrl)
    if (result.sent) sent += 1
  }
  return { sent }
}

app.post('/api/invoices/:id/send-reminder', async (req, res) => {
  try {
    const { id } = req.params
    const baseUrl = (req.body && req.body.baseUrl) || process.env.APP_URL || ''
    const result = await sendInvoiceReminderEmail(id, baseUrl)
    if (!result.sent) {
      const status = result.error === 'SMTP not configured' ? 503 : 400
      return res.status(status).json({ ok: false, error: result.error })
    }
    res.json({ ok: true, sentAt: result.sentAt })
  } catch (err) {
    logError('SMTP', 'Failed to send invoice reminder', err)
    res.status(500).json({ error: 'Failed to send reminder email' })
  }
})

app.post('/api/expenses', (req, res) => {
  try {
    const e = req.body
    if (!e.id || !e.date || !e.description || e.amount == null || !e.category)
      return res.status(400).json({ error: 'Missing fields' })
    createExpense(e)
    res.json({ id: e.id })
  } catch (err) {
    logError('DB', 'Failed to create expense', err)
    res.status(500).json({ error: 'Failed to create expense' })
  }
})

app.patch('/api/expenses/:id', (req, res) => {
  try {
    const { date, description, amount, category } = req.body || {}
    if (date !== undefined && typeof date !== 'string') return res.status(400).json({ error: 'Invalid date' })
    if (description !== undefined && typeof description !== 'string') return res.status(400).json({ error: 'Invalid description' })
    if (amount !== undefined && (typeof amount !== 'number' || isNaN(amount) || amount <= 0)) return res.status(400).json({ error: 'Invalid amount' })
    if (category !== undefined && typeof category !== 'string') return res.status(400).json({ error: 'Invalid category' })
    const updated = updateExpense(req.params.id, { date, description, amount, category })
    if (!updated) return res.status(404).json({ error: 'Expense not found' })
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update expense', err)
    res.status(500).json({ error: 'Failed to update expense' })
  }
})

app.delete('/api/expenses/:id', (req, res) => {
  try {
    deleteExpense(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete expense', err)
    res.status(500).json({ error: 'Failed to delete expense' })
  }
})

function applyAdminReferralCreateFields(b, payload) {
  if (b.referralStatus != null && String(b.referralStatus).trim()) {
    payload.referralStatus = String(b.referralStatus).trim()
  }
  if (b.payoutStatus != null && String(b.payoutStatus).trim()) {
    const requestedPayout = String(b.payoutStatus).trim()
    if (['paid', 'completed'].includes(requestedPayout.toLowerCase())) {
      return 'A new referral cannot start with a payout of Paid or Completed. Create it first, then record payment through the payout workflow.'
    }
    payload.payoutStatus = requestedPayout
  }
  if (b.submissionDate != null && String(b.submissionDate).trim()) {
    payload.submissionDate = String(b.submissionDate).trim()
  }
  if (b.bookingAmount != null && b.bookingAmount !== '') {
    const n = Math.round(Number(b.bookingAmount))
    if (Number.isFinite(n)) payload.bookingAmount = Math.max(0, n)
  }
  if (Array.isArray(b.expenseLineItems)) {
    payload.expenseLineItems = b.expenseLineItems
  }
  if (b.travelExpenseAmount != null && b.travelExpenseAmount !== '') {
    const n = Math.round(Number(b.travelExpenseAmount))
    if (Number.isFinite(n)) payload.travelExpenseAmount = Math.max(0, n)
  }
  if (b.hotelExpenseAmount != null && b.hotelExpenseAmount !== '') {
    const n = Math.round(Number(b.hotelExpenseAmount))
    if (Number.isFinite(n)) payload.hotelExpenseAmount = Math.max(0, n)
  }
  if (Object.prototype.hasOwnProperty.call(b, 'commissionableOverrideAmount')) {
    const v = b.commissionableOverrideAmount
    if (v === null || v === undefined || v === '') payload.commissionableOverrideAmount = null
    else {
      const n = Math.round(Number(v))
      if (Number.isFinite(n)) payload.commissionableOverrideAmount = Math.max(0, n)
    }
  }
  if (Object.prototype.hasOwnProperty.call(b, 'payoutOverrideAmount')) {
    const v = b.payoutOverrideAmount
    if (v === null || v === undefined || v === '') payload.payoutOverrideAmount = null
    else {
      const n = Math.round(Number(v))
      if (Number.isFinite(n)) payload.payoutOverrideAmount = Math.max(0, n)
    }
  }
  return null
}

app.post('/api/partner-referrals', (req, res) => {
  try {
    const b = req.body || {}
    const partnerName = String(b.partnerName || '').trim()
    const partnerEmail = String(b.partnerEmail || '').trim()
    const clientName = String(b.clientName || '').trim()
    const clientEmail = String(b.clientEmail || '').trim()
    if (!partnerName || !partnerEmail || !clientName || !clientEmail) {
      return res.status(400).json({
        error: 'Missing required fields: partnerName, partnerEmail, clientName, clientEmail',
      })
    }
    const payload = {
      partnerName,
      partnerEmail,
      clientName,
      clientEmail,
      companyName: String(b.companyName || '').trim() || null,
      clientPhone: String(b.clientPhone || '').trim() || null,
      eventDate: String(b.eventDate || '').trim() || null,
      eventLocation: String(b.eventLocation || '').trim() || null,
      notes: String(b.notes || '').trim() || null,
    }
    // Public route: anonymous callers get only the fields above; status and payout stay at the server defaults.
    const isAdmin = Boolean(req.session?.authenticated)
    if (isAdmin) {
      const adminFieldError = applyAdminReferralCreateFields(b, payload)
      if (adminFieldError) return res.status(400).json({ error: adminFieldError })
    }
    const referralProgram = String(b.referralProgram || '').trim()
    const partnerToken = String(b.partnerToken || '').trim()
    if (referralProgram === 'public_10') {
      const accepted =
        b.termsAccepted === true || b.termsAccepted === 'true' || b.termsAccepted === 1 || b.termsAccepted === '1'
      if (!accepted) {
        return res.status(400).json({ error: 'Partner Referral Terms must be accepted.' })
      }
      if (!payload.companyName) {
        return res.status(400).json({ error: 'Business / company is required.' })
      }
      payload.referralProgram = 'public_10'
      payload.termsAcceptedAt = new Date().toISOString()
    }
    if (partnerToken) payload.partnerToken = partnerToken
    if (referralProgram === 'public_10') {
      const match = classifyIncomingCouple({ email: clientEmail, phone: payload.clientPhone, name: clientName })
      const decision = referralCreditDecision(match)
      if (decision.action !== 'credit') {
        const today = new Date().toISOString().slice(0, 10)
        const adminNote =
          decision.action === 'already_registered'
            ? 'Refer a Couple submission received. Not credited: couple already registered with Aurora Sonnet.'
            : 'Refer a Couple submission received. Needs admin review before referral credit.'
        const recorded = createInquiryInTransaction({
          name: clientName,
          email: clientEmail,
          phone: payload.clientPhone || undefined,
          today,
          weddingDate: payload.eventDate || today,
          venue: payload.eventLocation || undefined,
          value: 0,
          title: 'Referral submission',
          clientName,
          dueDate: payload.eventDate || today,
          notes: [
            payload.notes,
            `Submitted by ${partnerName} <${partnerEmail}>.`,
            `Couple email ${clientEmail}.`,
            payload.clientPhone ? `Couple phone ${payload.clientPhone}.` : '',
            adminNote,
          ].filter(Boolean).join('\n'),
          existingClientId: decision.action === 'already_registered' ? match.clientId : undefined,
        })
        if (match.kind === 'existing_referral' && match.referralId) {
          appendPartnerReferralNote(
            match.referralId,
            `Inquiry ${recorded.projectId} recorded from a Refer a Couple submission. Existing attribution kept. No additional referral credit.`
          )
        }
        const uncreditedPayload = { ...payload, partnerNotice: decision.partnerNotice }
        sendPartnerReferralAgencyNotification('uncredited', uncreditedPayload).catch((err) => {
          logError('SMTP', 'Uncredited partner referral agency email (non-blocking)', err)
        })
        sendPartnerReferralPartnerConfirmation(partnerEmail, uncreditedPayload).catch((err) => {
          logError('SMTP', 'Uncredited partner referral confirmation (non-blocking)', err)
        })
        return res.json({ recorded: true, projectId: recorded.projectId, partnerNotice: decision.partnerNotice })
      }
    }
    if (isAdmin) {
      if (b.venueId != null && String(b.venueId).trim()) payload.venueId = String(b.venueId).trim()
      if (b.referringContactId != null && String(b.referringContactId).trim()) {
        payload.referringContactId = String(b.referringContactId).trim()
      }
      if (b.id != null && String(b.id).trim()) {
        if (getPartnerReferral(String(b.id).trim())) {
          return res.status(409).json({ error: 'Referral id already exists' })
        }
        payload.id = String(b.id).trim()
      } else if (b.skipPartnerConfirmation === true) {
        // CRM / Electron manual create: avoid pref-* collision with Render (separate DBs reuse the same id sequence).
        payload.id = `pref-crm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      }
    }
    let assignment = null
    if (isAdmin && Object.prototype.hasOwnProperty.call(b, 'partnershipId')) {
      assignment = normalizeSignedPartnerAssignment(b.partnershipId)
      if (assignment.error) return res.status(assignment.status).json({ error: assignment.error })
    }
    const created = createPartnerReferral(payload)
    if (assignment) {
      const assigned = assignReferralToSignedPartner(created.id, assignment.partnershipId)
      if (assigned.error) return res.status(assigned.status).json({ error: assigned.error })
    }
    // Partner confirmation: send for all public/website creates (id pref-<n>). Omit only for CRM path above
    // (pref-crm-*) — do not rely on referralSource or skip flags alone (proxies/old embeds can strip or mis-send them).
    const omitPartnerConfirmationEmail = String(created.id || '').startsWith('pref-crm-')
    // Payload check: embed must send partnerEmail (not email). Logs help confirm live body without printing full address.
    console.log('[PARTNER-REFERRAL-HIT] POST /api/partner-referrals', {
      ip: getClientKey(req),
      origin: req.headers.origin || null,
      createdId: created.id,
      bodyHasPartnerEmailKey: Object.prototype.hasOwnProperty.call(b, 'partnerEmail'),
      bodyHasEmailKey: Object.prototype.hasOwnProperty.call(b, 'email'),
      partnerEmailLen: partnerEmail.length,
      vendorMailDomain: partnerEmail.includes('@') ? partnerEmail.split('@').pop() : null,
      referralSource: b.referralSource ?? null,
      skipPartnerConfirmation: b.skipPartnerConfirmation ?? null,
      omitPartnerConfirmationEmail,
      willSendPartnerConfirmation: !omitPartnerConfirmationEmail,
    })
    const notifyPayload = {
      ...payload,
      referralReference: created.referralReference,
      termsLabel: getPartnerReferral(created.id)?.agreementTermsSnapshot?.label || null,
    }
    // Same as inquiry: non-blocking SMTP so response is not tied to mail latency / lifecycle.
    sendPartnerReferralAgencyNotification(created.id, notifyPayload)
      .then(() => console.log('[PARTNER-REFERRAL-EMAIL] after agency notification (promise settled)'))
      .catch((err) => {
        console.error('[PARTNER-REFERRAL-EMAIL] agency promise rejection', err && err.message)
        logError('SMTP', 'Partner referral agency email (non-blocking)', err)
      })
    if (!omitPartnerConfirmationEmail) {
      console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] scheduling (same pattern as CLIENT-EMAIL)', { to: partnerEmail })
      sendPartnerReferralPartnerConfirmation(partnerEmail, notifyPayload)
        .then(() =>
          console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] after sendPartnerReferralPartnerConfirmation (promise settled)')
        )
        .catch((err) => {
          console.error('[PARTNER-REFERRAL-PARTNER-EMAIL] promise rejection (unexpected)', err && err.message, err)
          logError('SMTP', 'Partner referral partner confirmation (non-blocking)', err)
        })
    } else {
      console.log('[PARTNER-REFERRAL-PARTNER-EMAIL] omitted: CRM row (id pref-crm-*)')
    }
    res.json({ id: created.id, referralReference: created.referralReference })
  } catch (err) {
    logError('DB', 'Failed to create partner referral', err)
    res.status(500).json({ error: 'Failed to create partner referral' })
  }
})

app.post('/api/referral-partners/apply', async (req, res) => {
  try {
    const body = req.body || {}
    const result = await submitPublicPartnerApplication(body, {
      ip: getClientKey(req),
      userAgent: req.headers['user-agent'],
    })
    if (result.error) return res.status(result.status || 400).json({ error: result.error })
    let signedPdf = null
    if (!result.reused) {
      try {
        signedPdf = getReferralPartnershipAgreementPdf(result.agreementId, 'signed')
      } catch (pdfErr) {
        logError('DB', 'Load signed partner agreement for email', pdfErr)
      }
    }
    const partnerName = String(body.fullName || body.partnerName || '').trim()
    const partnerEmail = String(body.email || body.partnerEmail || '').trim()
    let portalLink = null
    if (!result.reused) {
      try {
        portalLink = partnerPortalVerifyUrl(createPortalLoginToken(result.partnershipId, PORTAL_WELCOME_TOKEN_TTL_MS))
      } catch (tokenErr) {
        logError('DB', 'Create partner portal welcome link', tokenErr)
      }
    }
    sendPublicPartnerLinkEmail(partnerEmail, {
      partnerName,
      referralLink: result.referralLink,
      signedPdf,
      portalLink,
    }).catch((err) => logError('SMTP', 'Public partner link email', err))
    if (!result.reused) {
      sendPublicPartnerAgencyNotification({
        partnerName,
        partnerEmail,
        partnerPhone: String(body.phone || body.partnerPhone || '').trim() || null,
        companyName: String(body.companyName || '').trim(),
        businessType: String(body.businessType || '').trim(),
        referralLink: result.referralLink,
        partnershipId: result.partnershipId,
        signedPdf,
      }).catch((err) => logError('SMTP', 'Public partner agency notification', err))
    }
    if (result.reused) {
      // Anyone can type an existing partner's email, so the link only goes to that inbox.
      return res.status(200).json({ reused: true, status: result.status })
    }
    res.status(201).json(result)
  } catch (err) {
    logError('DB', 'Failed to submit public partner application', err)
    res.status(500).json({ error: 'Failed to submit partner application' })
  }
})

app.post('/api/referral-partners/refer-couple', async (req, res) => {
  try {
    const body = req.body || {}
    const clientName = String(body.clientName || '').trim()
    const clientEmail = String(body.clientEmail || '').trim()
    const clientPhone = String(body.clientPhone || '').trim() || null
    if (!clientName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail)) {
      return res.status(400).json({ error: 'A couple name and valid email are required.' })
    }
    let couple = null
    const result = await submitPublicPartnerApplication(
      {
        fullName: body.partnerName || body.fullName,
        email: body.partnerEmail || body.email,
        phone: body.phone || body.partnerPhone,
        companyName: body.companyName,
        signaturePngBase64: body.signaturePngBase64 || body.signature,
      },
      {
        ip: getClientKey(req),
        userAgent: req.headers['user-agent'],
        allowBlankBusinessType: true,
        beforeCommit(saved) {
          couple = savePublicCoupleReferral({
            partnerName: saved.partnerName,
            partnerEmail: saved.partnerEmail,
            companyName: saved.companyName,
            referralToken: saved.referralToken,
            clientName,
            clientEmail,
            clientPhone,
          })
        },
      }
    )
    if (result.error) return res.status(result.status || 400).json({ error: result.error })
    const partnerEmail = String(body.partnerEmail || body.email || '').trim()
    if (result.reused) {
      const existing = getReferralPartnershipByReferralToken(result.referralToken)
      couple = savePublicCoupleReferral({
        partnerName: existing?.partnerName || String(body.partnerName || body.fullName || '').trim(),
        partnerEmail: existing?.partnerEmail || partnerEmail,
        companyName: existing?.companyName || String(body.companyName || '').trim() || null,
        referralToken: result.referralToken,
        clientName,
        clientEmail,
        clientPhone,
      })
    }
    const partnerName = String(body.partnerName || body.fullName || '').trim()
    const companyName = String(body.companyName || '').trim() || null
    const referralReference = couple?.referralReference || null
    const partnerNotice = couple?.partnerNotice || null
    if (partnerNotice) {
      sendPartnerReferralAgencyNotification('uncredited', {
        partnerName,
        partnerEmail,
        companyName,
        clientName,
        clientEmail,
        clientPhone,
        partnerNotice,
      }).catch((err) => logError('SMTP', 'Uncredited refer-a-couple agency email', err))
    } else if (couple?.referralId) {
      sendPartnerReferralAgencyNotification(couple.referralId, {
        partnerName,
        partnerEmail,
        companyName,
        clientName,
        clientEmail,
        clientPhone,
        referralReference,
        termsLabel: getPartnerReferral(couple.referralId)?.agreementTermsSnapshot?.label || null,
      }).catch((err) => logError('SMTP', 'Refer-a-couple agency email', err))
    }

    let signedPdf = null
    let portalLink = null
    if (!result.reused) {
      try {
        signedPdf = getReferralPartnershipAgreementPdf(result.agreementId, 'signed')
      } catch (pdfErr) {
        logError('DB', 'Load signed partner agreement for refer-a-couple email', pdfErr)
      }
      try {
        portalLink = partnerPortalVerifyUrl(createPortalLoginToken(result.partnershipId, PORTAL_WELCOME_TOKEN_TTL_MS))
      } catch (tokenErr) {
        logError('DB', 'Create partner portal welcome link', tokenErr)
      }
      sendPublicPartnerAgencyNotification({
        partnerName,
        partnerEmail,
        companyName,
        businessType: null,
        referralLink: result.referralLink,
        partnershipId: result.partnershipId,
        signedPdf,
      }).catch((err) => logError('SMTP', 'Refer-a-couple partner notification', err))
    }
    sendReferCouplePartnerEmail(partnerEmail, {
      partnerName,
      referralLink: result.referralLink,
      portalLink,
      signedPdf,
      clientName,
      referralReference,
      partnerNotice,
      reused: !!result.reused,
    }).catch((err) => logError('SMTP', 'Refer-a-couple partner email', err))

    res.status(result.reused ? 200 : 201).json({
      reused: !!result.reused,
      status: result.status,
      ...(result.reused ? {} : { referralLink: result.referralLink }),
      ...(referralReference ? { referralReference } : {}),
      ...(partnerNotice ? { partnerNotice } : {}),
    })
  } catch (err) {
    logError('DB', 'Failed to submit refer-a-couple', err)
    res.status(500).json({ error: 'Failed to submit referral' })
  }
})

// --- Partner Portal V1 (read-only window into existing referral data; see server/partnerPortal.js) ---
const PARTNER_PORTAL_BASE_URL = String(process.env.PARTNER_PORTAL_URL || APP_BASE_URL).replace(/\/$/, '')
function partnerPortalVerifyUrl(token) {
  return `${PARTNER_PORTAL_BASE_URL}/partner/verify?token=${encodeURIComponent(token)}`
}

const PORTAL_RATE_WINDOW_MS = 15 * 60 * 1000
const portalRateLimits = { ip: new Map(), email: new Map(), verify: new Map() }
function portalRateLimited(map, key, max) {
  cleanupRateLimit(map, PORTAL_RATE_WINDOW_MS)
  const data = map.get(key) || { count: 0, start: Date.now() }
  data.count += 1
  map.set(key, data)
  return data.count > max
}

async function sendPartnerPortalLoginEmail(to, data) {
  const mailFrom = smtpFromAddress()
  if (!reminderTransporter || !mailFrom) return
  const first = inquiryFirstNameFromFullName(data.partnerName)
  const text = [
    first ? `Dear ${first},` : 'Hello,',
    '',
    'Here is your secure link to the Aurora Sonnet Partner Portal:',
    data.link,
    '',
    'The link works once and expires in 30 minutes. If you did not request it, you can ignore this email.',
    '',
    'Warmly,',
    'Aurora Sonnet',
  ].join('\n')
  await reminderTransporter.sendMail({ from: mailFrom, to, subject: 'Your Aurora Sonnet Partner Portal link', text })
}

const PORTAL_LINK_SENT_MESSAGE = 'If this email belongs to an Aurora Sonnet partner, a login link is on its way.'

app.post('/api/partner-portal/request-link', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' })
  }
  if (portalRateLimited(portalRateLimits.ip, getClientKey(req), 10)) {
    return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes.' })
  }
  const emailLimited = portalRateLimited(portalRateLimits.email, email, 3)
  res.json({ ok: true, message: PORTAL_LINK_SENT_MESSAGE })
  if (emailLimited) return
  setImmediate(() => {
    try {
      const access = resolvePortalAccessByEmail(email)
      if (!access) return
      const link = partnerPortalVerifyUrl(createPortalLoginToken(access.partnership.id))
      sendPartnerPortalLoginEmail(access.partnership.partnerEmail, {
        partnerName: access.partnership.partnerName,
        link,
      }).catch((err) => logError('SMTP', 'Partner portal login email', err))
    } catch (err) {
      logError('DB', 'Partner portal login link', err)
    }
  })
})

app.post('/api/partner-portal/verify', (req, res) => {
  if (portalRateLimited(portalRateLimits.verify, getClientKey(req), 20)) {
    return res.status(429).json({ error: 'Too many attempts. Please try again in a few minutes.' })
  }
  const partnershipId = consumePortalLoginToken(req.body?.token)
  const access = partnershipId ? resolvePortalAccessById(partnershipId) : null
  if (!access) {
    return res.status(400).json({ error: 'This login link has expired or was already used. Please request a new one.' })
  }
  req.session.regenerate((err) => {
    if (err) {
      logError('API', 'Partner portal session', err)
      return res.status(500).json({ error: 'Could not sign you in. Please try again.' })
    }
    req.session.partnerPortal = { partnershipId: access.partnership.id, loginAt: Date.now() }
    req.session.save((saveErr) => {
      if (saveErr) {
        logError('API', 'Partner portal session save', saveErr)
        return res.status(500).json({ error: 'Could not sign you in. Please try again.' })
      }
      res.json({ ok: true })
    })
  })
})

/** Identity comes only from the partner session; no endpoint accepts a partner, referral, or agreement id. */
function requirePortalPartner(req, res, next) {
  res.setHeader('Cache-Control', 'no-store')
  const access = resolvePortalAccessById(req.session?.partnerPortal?.partnershipId)
  if (!access) {
    if (req.session?.partnerPortal) delete req.session.partnerPortal
    return res.status(401).json({ error: 'Please log in again.' })
  }
  req.portalAccess = access
  next()
}

app.get('/api/partner-portal/me', requirePortalPartner, (req, res) => {
  res.json(portalDashboard(req.portalAccess))
})

app.get('/api/partner-portal/agreement.pdf', requirePortalPartner, (req, res) => {
  const pdf = getReferralPartnershipAgreementPdf(req.portalAccess.agreement.id, 'signed')
  if (!pdf) return res.status(404).json({ error: 'Signed agreement not found.' })
  const disposition = req.query.download === '1' ? 'attachment' : 'inline'
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `${disposition}; filename="Aurora-Sonnet-Partner-Referral-Agreement.pdf"`)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.send(Buffer.from(pdf))
})

app.get('/api/partner-accounts', (_req, res) => {
  res.json({ accounts: listSignedPublicPartnerAccounts() })
})

app.get('/api/partner-accounts/:id', (req, res) => {
  const account = getSignedPublicPartnerAccount(req.params.id)
  if (!account) return res.status(404).json({ error: 'Partner account not found.' })
  res.json(account)
})

app.get('/api/partner-portal/media-kit/:fileId', requirePortalPartner, (req, res) => {
  const file = partnerMediaKitFile(req.params.fileId)
  if (!file) return res.status(404).json({ error: 'File not found.' })
  const disposition = req.query.download === '1' ? 'attachment' : 'inline'
  res.setHeader('Content-Type', file.contentType)
  res.setHeader('Content-Disposition', `${disposition}; filename="${file.downloadName}"`)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.send(file.bytes)
})

app.get('/partner/verify', (req, res) => renderContinuePage(res))

app.get('/partner', (req, res) => {
  const access = resolvePortalAccessById(req.session?.partnerPortal?.partnershipId)
  if (!access) return renderSignedOutPage(res)
  renderDashboardPage(res, portalDashboard(access))
})

app.post('/api/partner-portal/logout', (req, res) => {
  const done = () => {
    res.clearCookie(PARTNER_SESSION_COOKIE)
    res.json({ ok: true })
  }
  if (!req.session) return done()
  req.session.destroy(() => done())
})

app.get('/api/referral-partners/by-token/:token', (req, res) => {
  try {
    const partnership = getReferralPartnershipByReferralToken(req.params.token)
    if (!partnership || partnership.status !== 'active' || !partnership.referralToken) {
      return res.status(404).json({ active: false })
    }
    res.json({
      active: true,
      partnerName: partnership.partnerName || null,
      companyName: partnership.companyName || null,
      businessType: partnership.businessType || null,
    })
  } catch (err) {
    logError('DB', 'Failed to look up referral partner', err)
    res.status(500).json({ error: 'Failed to look up partner' })
  }
})

app.patch('/api/partner-referrals/:id', (req, res) => {
  try {
    const body = req.body || {}
    if (Object.prototype.hasOwnProperty.call(body, 'partnershipId')) {
      const assignment = normalizeSignedPartnerAssignment(body.partnershipId)
      if (assignment.error) return res.status(assignment.status).json({ error: assignment.error })
      body.partnershipId = assignment.partnershipId
    }
    const updated = updatePartnerReferral(req.params.id, body)
    if (!updated) return res.status(404).json({ error: 'Partner referral not found' })
    res.json(updated)
  } catch (err) {
    if (err instanceof Error && /snapshot|payout|Agreement/i.test(err.message)) {
      return res.status(400).json({ error: err.message })
    }
    logError('DB', 'Failed to update partner referral', err)
    res.status(500).json({ error: 'Failed to update partner referral' })
  }
})

app.delete('/api/partner-referrals/:id', (req, res) => {
  try {
    const ok = deletePartnerReferral(req.params.id)
    if (!ok) return res.status(404).json({ error: 'Partner referral not found' })
    res.json({ ok: true })
  } catch (err) {
    if (err?.message?.includes('kept as history')) return res.status(409).json({ error: err.message })
    logError('DB', 'Failed to delete partner referral', err)
    res.status(500).json({ error: 'Failed to delete partner referral' })
  }
})

app.get('/api/partner-referrals/decisions-due', (req, res) => {
  try {
    const approachingDays = Math.max(0, parseInt(String(req.query.approachingDays || '2'), 10) || 2)
    const referrals = listReferralDecisionsForOutreach({ approachingDays })
    res.json({ referrals })
  } catch (err) {
    logError('PARTNER-REFERRAL', 'List decisions due failed', err)
    res.status(500).json({ error: 'Failed to list referral decisions' })
  }
})

app.post('/api/partner-referrals/:id/accept-decision', (req, res) => {
  try {
    const b = req.body || {}
    const result = acceptPartnerReferralDecision(req.params.id, {
      actor: req.session?.username || 'crm',
      notes: b.notes || null,
    })
    if (!result.ok) return res.status(400).json({ error: result.error })
    res.json(result.referral)
  } catch (err) {
    logError('PARTNER-REFERRAL', 'Accept decision failed', err)
    res.status(500).json({ error: 'Failed to accept referral' })
  }
})

app.post('/api/partner-referrals/:id/reject-decision', (req, res) => {
  try {
    const b = req.body || {}
    const result = rejectPartnerReferralDecision(req.params.id, {
      actor: req.session?.username || 'crm',
      notes: b.notes || b.rejectionNotes || '',
    })
    if (!result.ok) return res.status(400).json({ error: result.error })
    res.json(result.referral)
  } catch (err) {
    logError('PARTNER-REFERRAL', 'Reject decision failed', err)
    res.status(500).json({ error: 'Failed to reject referral' })
  }
})

app.patch('/api/partner-referrals/:id/decision-deadline', (req, res) => {
  try {
    const b = req.body || {}
    const result = adjustPartnerReferralDecisionDeadline(req.params.id, {
      actor: req.session?.username || '',
      newDeadline: b.newDeadline || b.deadline,
      reason: b.reason || b.adjustReason,
    })
    if (!result.ok) return res.status(result.error?.includes('authorized') ? 403 : 400).json({ error: result.error })
    res.json(result.referral)
  } catch (err) {
    logError('PARTNER-REFERRAL', 'Adjust deadline failed', err)
    res.status(500).json({ error: 'Failed to adjust decision deadline' })
  }
})

app.post('/api/partner-referrals/:id/commission-statement', async (req, res) => {
  try {
    const b = req.body || {}
    const result = await generatePartnerReferralCommissionStatement(req.params.id, {
      paymentDate: b.paymentDate || null,
      paymentMethod: b.paymentMethod || null,
      paymentReference: b.paymentReference || null,
    })
    if (!result.ok) return res.status(400).json({ error: result.error })
    res.json(result.referral)
  } catch (err) {
    logError('PARTNER-REFERRAL', 'Generate commission statement failed', err)
    res.status(500).json({ error: 'Failed to generate commission statement' })
  }
})

app.post('/api/partner-referrals/:id/commission-statement/delivery', (req, res) => {
  try {
    const b = req.body || {}
    const result = recordPartnerReferralCommissionStatementDelivery(req.params.id, {
      method: b.method || b.deliveryMethod,
      reference: b.reference || b.deliveryReference,
      actor: req.session?.username || 'crm',
    })
    if (!result.ok) return res.status(400).json({ error: result.error })
    res.json(result.referral)
  } catch (err) {
    logError('PARTNER-REFERRAL', 'Record statement delivery failed', err)
    res.status(500).json({ error: 'Failed to record statement delivery' })
  }
})

app.get('/api/partner-referrals/:id/commission-statement/pdf', (req, res) => {
  try {
    const pdf = getPartnerReferralCommissionStatementPdf(req.params.id)
    if (!pdf || !pdf.length) return res.status(404).json({ error: 'Commission statement not found' })
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="commission-statement-${req.params.id}.pdf"`)
    res.send(pdf)
  } catch (err) {
    logError('PARTNER-REFERRAL', 'Serve commission statement PDF failed', err)
    res.status(500).json({ error: 'Failed to load commission statement' })
  }
})

// Referral partnerships (1:1 with venues) — MVP: manual offer prep, external signing, no auto-send.
app.post('/api/referral-partnerships/offer', async (req, res) => {
  try {
    const b = req.body || {}
    const venueId = String(b.venueId || '').trim()
    if (!venueId) return res.status(400).json({ error: 'venueId is required' })
    const result = await createReferralOffer({
      venueId,
      primaryContactId: b.primaryContactId || null,
      authorizedSignatoryContactId: b.authorizedSignatoryContactId || null,
      signatoryName: b.signatoryName || null,
      signatoryTitle: b.signatoryTitle || null,
      termsJson: b.termsJson || undefined,
      contentHtml: b.contentHtml || null,
      createdBy: req.session?.username || 'crm',
    })
    res.status(result.reusedDraft ? 200 : 201).json(result)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'Create offer failed', err)
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create referral offer' })
  }
})

app.patch('/api/referral-partnership-agreements/:id', async (req, res) => {
  try {
    const b = req.body || {}
    const patch = {}
    for (const key of [
      'status',
      'contentHtml',
      'signatoryName',
      'signatoryTitle',
      'authorizedSignatoryContactId',
      'partnerSignerName',
      'partnerSignerTitle',
      'partnerSignedDate',
      'agencySignerName',
      'agencySignedDate',
    ]) {
      if (Object.prototype.hasOwnProperty.call(b, key)) patch[key] = b[key]
    }
    if (Object.prototype.hasOwnProperty.call(b, 'termsJson')) {
      patch.termsJson = typeof b.termsJson === 'string' ? b.termsJson : JSON.stringify(b.termsJson)
    }
    const result = await updateReferralOfferAgreement(req.params.id, patch, req.session?.username || 'crm')
    if (!result) return res.status(404).json({ error: 'Agreement not found' })
    if (result.error) return res.status(400).json({ error: result.error })
    let updated = result.agreement
    if (b.regeneratePdf) {
      updated = await regenerateOfferPdf(req.params.id)
      if (updated?.error) return res.status(400).json({ error: updated.error })
    }
    res.json(updated)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'Update agreement failed', err)
    res.status(500).json({ error: 'Failed to update agreement' })
  }
})

app.post('/api/referral-partnership-agreements/:id/signed-pdf', (req, res) => {
  try {
    const b = req.body || {}
    const raw = b.pdfBase64 || b.pdf
    if (!raw || typeof raw !== 'string') {
      return res.status(400).json({ error: 'pdfBase64 is required' })
    }
    const pdfBuffer = Buffer.from(raw.replace(/^data:application\/pdf;base64,/, ''), 'base64')
    if (!pdfBuffer.length) return res.status(400).json({ error: 'Invalid PDF data' })
    const result = uploadSignedAgreementPdf(
      req.params.id,
      pdfBuffer,
      {
        partnerSignerName: b.partnerSignerName,
        partnerSignerTitle: b.partnerSignerTitle,
        partnerSignedDate: b.partnerSignedDate,
        agencySignerName: b.agencySignerName,
        agencySignedDate: b.agencySignedDate,
        status: b.status,
      },
      req.session?.username || 'crm'
    )
    if (!result.ok) return res.status(result.error?.includes('Owner') || result.error?.includes('signature') || result.error?.includes('approval') ? 400 : 404).json({ error: result.error })
    res.json(result.agreement)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'Upload signed PDF failed', err)
    res.status(500).json({ error: 'Failed to upload signed PDF' })
  }
})

app.post('/api/referral-partnership-agreements/:id/owner-approval', (req, res) => {
  try {
    const actor = req.session?.username || ''
    if (!canUserRecordOwnerApproval(actor)) {
      return res.status(403).json({ error: 'You are not authorized to record Owner Approval for referral agreements.' })
    }
    const b = req.body || {}
    const result = approveReferralAgreementOwner(req.params.id, {
      notes: b.notes || b.ownerApprovalNotes || b.legalApprovalNotes || null,
      actor,
    })
    if (!result.ok) return res.status(result.error?.includes('not found') ? 404 : 400).json({ error: result.error })
    res.json(result.agreement)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'Owner approval failed', err)
    res.status(500).json({ error: 'Failed to record Owner Approval' })
  }
})

app.post('/api/referral-partnership-agreements/:id/legal-approval', (req, res) => {
  try {
    const actor = req.session?.username || ''
    if (!canUserRecordLegalApproval(actor)) {
      return res.status(403).json({ error: 'You are not authorized to record Owner Approval for referral agreements.' })
    }
    const b = req.body || {}
    const result = approveReferralAgreementLegal(req.params.id, {
      legalReviewerName: b.legalReviewerName || b.reviewerName || '',
      notes: b.notes || b.legalApprovalNotes || null,
      actor,
    })
    if (!result.ok) return res.status(result.error?.includes('not found') ? 404 : 400).json({ error: result.error })
    res.json(result.agreement)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'Legal approval failed', err)
    res.status(500).json({ error: 'Failed to record Owner Approval' })
  }
})

app.post('/api/referral-partnership-agreements/:id/external-counsel-review', (req, res) => {
  try {
    const actor = req.session?.username || ''
    if (!canUserRecordOwnerApproval(actor)) {
      return res.status(403).json({ error: 'You are not authorized to record external counsel review.' })
    }
    const b = req.body || {}
    const result = recordReferralAgreementExternalCounselReview(req.params.id, {
      reviewerName: b.reviewerName || b.externalCounselReviewerName || '',
      notes: b.notes || b.externalCounselReviewNotes || null,
      actor,
    })
    if (!result.ok) return res.status(result.error?.includes('not found') ? 404 : 400).json({ error: result.error })
    res.json(result.agreement)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'External counsel review failed', err)
    res.status(500).json({ error: 'Failed to record external counsel review' })
  }
})

app.post('/api/referral-partnership-agreements/:id/legal-rejection', (req, res) => {
  try {
    const actor = req.session?.username || ''
    if (!canUserRecordLegalApproval(actor)) {
      return res.status(403).json({ error: 'You are not authorized to record rejection for referral agreements.' })
    }
    const b = req.body || {}
    const result = rejectReferralAgreementLegal(req.params.id, {
      rejectionNotes: b.rejectionNotes || b.notes || '',
      actor,
    })
    if (!result.ok) return res.status(result.error?.includes('not found') ? 404 : 400).json({ error: result.error })
    res.json(result.agreement)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'Legal rejection failed', err)
    res.status(500).json({ error: 'Failed to record rejection' })
  }
})

app.post('/api/referral-partnership-agreements/:id/owner-rejection', (req, res) => {
  try {
    const actor = req.session?.username || ''
    if (!canUserRecordOwnerApproval(actor)) {
      return res.status(403).json({ error: 'You are not authorized to record rejection for referral agreements.' })
    }
    const b = req.body || {}
    const result = rejectReferralAgreementOwner(req.params.id, {
      rejectionNotes: b.rejectionNotes || b.notes || '',
      actor,
    })
    if (!result.ok) return res.status(result.error?.includes('not found') ? 404 : 400).json({ error: result.error })
    res.json(result.agreement)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'Owner rejection failed', err)
    res.status(500).json({ error: 'Failed to record rejection' })
  }
})

app.get('/api/settings/referral-organization', (req, res) => {
  try {
    res.json({ organization: getAuroraOrganizationSettings() })
  } catch (err) {
    res.status(500).json({ error: 'Failed to load organization settings' })
  }
})

app.patch('/api/settings/referral-organization', (req, res) => {
  try {
    const b = req.body || {}
    const organization = updateAuroraOrganizationSettings({
      legalName: b.legalName,
      legalAddress: b.legalAddress,
      signatoryName: b.signatoryName,
      signatoryTitle: b.signatoryTitle,
      noticeEmail: b.noticeEmail,
    })
    res.json({ organization })
  } catch (err) {
    res.status(500).json({ error: 'Failed to update organization settings' })
  }
})

app.get('/api/referral-partnership-agreements/:id/pdf', (req, res) => {
  try {
    const kind = req.query.kind === 'signed' ? 'signed' : 'generated'
    const pdf = getReferralPartnershipAgreementPdf(req.params.id, kind)
    if (!pdf) return res.status(404).json({ error: 'PDF not found' })
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="referral-agreement-${req.params.id}.pdf"`)
    res.send(pdf)
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'Get PDF failed', err)
    res.status(500).json({ error: 'Failed to load PDF' })
  }
})

app.get('/api/venues/:id/activity', (req, res) => {
  try {
    res.json({ activity: listVenueActivity(req.params.id) })
  } catch (err) {
    logError('REFERRAL-PARTNERSHIP', 'List venue activity failed', err)
    res.status(500).json({ error: 'Failed to list venue activity' })
  }
})

app.get('/api/venues/:id/referral-partnership', (req, res) => {
  try {
    const partnership = getReferralPartnershipByVenueId(req.params.id)
    res.json({ partnership: partnership || null })
  } catch (err) {
    res.status(500).json({ error: 'Failed to load partnership' })
  }
})

// ---------------------------------------------------------------------------
// Partnership Outreach module (cold outreach to venues/planners/photographers/etc.)
// CRUD only in this phase — no email sending yet.
// ---------------------------------------------------------------------------

const PARTNERSHIP_CONTACT_TYPES = ['venue', 'planner', 'photographer', 'hotel', 'private_club', 'florist', 'other']
const EMAIL_OUTREACH_STAGES = [
  'not_contacted',
  'first_email_sent',
  'follow_up_1',
  'follow_up_2',
  'follow_up_3',
  'replied',
  'meeting_scheduled',
  'partner',
  'not_interested',
  'archived_no_response',
  'email_delivery_failed',
]
const FORM_OUTREACH_STAGES = [
  'form_to_contact',
  'form_submitted',
  'form_follow_up_1',
  'form_follow_up_2',
  'form_follow_up_3',
  'form_replied',
  'form_meeting_scheduled',
  'form_partner',
  'form_not_interested',
  'form_archived_no_response',
]
const PARTNERSHIP_CONTACT_STAGES = [...EMAIL_OUTREACH_STAGES, ...FORM_OUTREACH_STAGES]
const PARTNERSHIP_CONTACT_FIT_LEVELS = ['high', 'medium', 'low']
const FORM_CONTACT_PLACEHOLDER_DOMAIN = '@partnership.placeholder'
// email_sent and stage_change are written automatically by the server (send-email route, stage updates);
// manual entries via POST /:id/activity are limited to these so the log can't be faked.
const MANUAL_OUTREACH_ACTIVITY_TYPES = ['note', 'reply', 'meeting', 'demo']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isValidEmailFormat(email) {
  return typeof email === 'string' && EMAIL_RE.test(email.trim())
}

function isPlaceholderFormEmail(email) {
  return typeof email === 'string' && email.endsWith(FORM_CONTACT_PLACEHOLDER_DOMAIN)
}

function isSendableContactEmail(email) {
  return isValidEmailFormat(email) && !isPlaceholderFormEmail(email)
}

function normalizeOutreachMethod(value) {
  return value === 'website_contact_form' ? 'website_contact_form' : 'email'
}

app.post('/api/partnership-contacts', (req, res) => {
  try {
    const b = req.body || {}
    const companyName = String(b.companyName || '').trim()
    const email = String(b.email || '').trim()
    const outreachMethod = normalizeOutreachMethod(b.outreachMethod)
    if (!companyName) return res.status(400).json({ error: 'companyName is required' })
    if (!email) return res.status(400).json({ error: 'email is required' })
    if (outreachMethod === 'website_contact_form') {
      if (!isValidEmailFormat(email) && !isPlaceholderFormEmail(email)) {
        return res.status(400).json({ error: 'email is not valid for a website contact form contact' })
      }
    } else if (!isValidEmailFormat(email)) {
      return res.status(400).json({ error: 'email is not a valid email address' })
    }

    const website = String(b.website || '').trim() || undefined
    const contactFormUrl = String(b.contactFormUrl || '').trim() || undefined
    if (outreachMethod === 'website_contact_form' && !website && !contactFormUrl) {
      return res.status(400).json({ error: 'website or contactFormUrl is required for website contact form outreach' })
    }

    const partnerType = b.partnerType != null && String(b.partnerType).trim() ? String(b.partnerType).trim() : undefined
    let stage = b.stage != null && String(b.stage).trim() ? String(b.stage).trim() : undefined
    if (!stage) stage = outreachMethod === 'website_contact_form' ? 'form_to_contact' : 'not_contacted'
    if (stage && !PARTNERSHIP_CONTACT_STAGES.includes(stage)) {
      return res.status(400).json({ error: `stage must be one of: ${PARTNERSHIP_CONTACT_STAGES.join(', ')}` })
    }
    const fitLevel = b.fitLevel != null && String(b.fitLevel).trim() ? String(b.fitLevel).trim() : undefined
    if (fitLevel && !PARTNERSHIP_CONTACT_FIT_LEVELS.includes(fitLevel)) {
      return res.status(400).json({ error: `fitLevel must be one of: ${PARTNERSHIP_CONTACT_FIT_LEVELS.join(', ')}` })
    }

    const existing = getPartnershipContactByEmail(email)
    if (existing && !isPlaceholderFormEmail(email)) {
      return res.status(409).json({ error: 'A partnership contact with this email already exists', existingId: existing.id })
    }

    let id
    if (b.id != null && String(b.id).trim()) {
      id = String(b.id).trim()
      if (getPartnershipContactById(id)) return res.status(409).json({ error: 'Contact id already exists' })
    }

    const createdId = createPartnershipContact({
      id,
      companyName,
      email,
      partnerType,
      contactName: String(b.contactName || '').trim() || undefined,
      jobTitle: String(b.jobTitle || '').trim() || undefined,
      website,
      instagram: String(b.instagram || '').trim() || undefined,
      city: String(b.city || '').trim() || undefined,
      region: String(b.region || '').trim() || undefined,
      fitLevel,
      notes: String(b.notes || '').trim() || undefined,
      stage,
      source: String(b.source || '').trim() || 'manual',
      outreachMethod,
      contactFormUrl,
    })
    res.json({ id: createdId })
  } catch (err) {
    logError('DB', 'Failed to create partnership contact', err)
    res.status(500).json({ error: 'Failed to create partnership contact' })
  }
})

app.patch('/api/partnership-contacts/:id', (req, res) => {
  try {
    const id = req.params.id
    const existing = getPartnershipContactById(id)
    if (!existing) return res.status(404).json({ error: 'Partnership contact not found' })
    if (existing.deletedAt) return res.status(400).json({ error: 'Partnership contact is deleted' })

    const b = req.body || {}
    const updates = {}

    if (b.companyName !== undefined) {
      const companyName = String(b.companyName || '').trim()
      if (!companyName) return res.status(400).json({ error: 'companyName cannot be empty' })
      updates.companyName = companyName
    }
    if (b.email !== undefined) {
      const email = String(b.email || '').trim()
      if (!email) return res.status(400).json({ error: 'email cannot be empty' })
      const method = b.outreachMethod !== undefined ? normalizeOutreachMethod(b.outreachMethod) : (existing.outreachMethod || 'email')
      if (method === 'website_contact_form') {
        if (!isValidEmailFormat(email) && !isPlaceholderFormEmail(email)) {
          return res.status(400).json({ error: 'email is not valid for a website contact form contact' })
        }
      } else if (!isValidEmailFormat(email)) {
        return res.status(400).json({ error: 'email is not a valid email address' })
      }
      if (!isPlaceholderFormEmail(email)) {
        const dupe = getPartnershipContactByEmail(email)
        if (dupe && dupe.id !== id) {
          return res.status(409).json({ error: 'Another partnership contact already uses this email', existingId: dupe.id })
        }
      }
      updates.email = email
    }
    if (b.partnerType !== undefined) {
      const partnerType = String(b.partnerType || '').trim()
      updates.partnerType = partnerType || undefined
    }
    if (b.fitLevel !== undefined) {
      const fitLevel = String(b.fitLevel || '').trim()
      if (fitLevel && !PARTNERSHIP_CONTACT_FIT_LEVELS.includes(fitLevel)) {
        return res.status(400).json({ error: `fitLevel must be one of: ${PARTNERSHIP_CONTACT_FIT_LEVELS.join(', ')}` })
      }
      updates.fitLevel = fitLevel || undefined
    }
    let stageChanged = false
    if (b.stage !== undefined) {
      const stage = String(b.stage || '').trim()
      if (!stage || !PARTNERSHIP_CONTACT_STAGES.includes(stage)) {
        return res.status(400).json({ error: `stage must be one of: ${PARTNERSHIP_CONTACT_STAGES.join(', ')}` })
      }
      if (stage !== existing.stage) stageChanged = true
      updates.stage = stage
    }
    for (const field of ['contactName', 'jobTitle', 'website', 'instagram', 'city', 'region', 'notes', 'contactFormUrl']) {
      if (b[field] !== undefined) updates[field] = String(b[field] || '').trim() || undefined
    }
    if (b.outreachMethod !== undefined) updates.outreachMethod = normalizeOutreachMethod(b.outreachMethod)

    const updated = updatePartnershipContact(id, updates)
    if (stageChanged) {
      createOutreachActivity({
        partnershipContactId: id,
        type: 'stage_change',
        body: `Stage changed from "${existing.stage}" to "${updated.stage}"`,
      })
      try {
        handleContactStageChange(id, updated.stage)
      } catch (seqErr) {
        logError('OUTREACH-SEQUENCE', 'stage-change sequence stop failed', seqErr)
      }
    }
    res.json(updated)
  } catch (err) {
    logError('DB', 'Failed to update partnership contact', err)
    res.status(500).json({ error: 'Failed to update partnership contact' })
  }
})

app.delete('/api/partnership-contacts/:id', (req, res) => {
  try {
    const id = req.params.id
    const existing = getPartnershipContactById(id)
    if (!existing) return res.status(404).json({ error: 'Partnership contact not found' })
    if (existing.deletedAt) return res.status(400).json({ error: 'Partnership contact already deleted' })
    deletePartnershipContact(id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete partnership contact', err)
    res.status(500).json({ error: 'Failed to delete partnership contact' })
  }
})

// Manual timeline entries only (note/reply/meeting/demo). email_sent and stage_change are
// written by the server itself elsewhere so the log always reflects what actually happened.
app.post('/api/partnership-contacts/:id/activity', (req, res) => {
  try {
    const id = req.params.id
    const contact = getPartnershipContactById(id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })
    if (contact.deletedAt) return res.status(400).json({ error: 'Partnership contact is deleted' })

    const b = req.body || {}
    const type = String(b.type || '').trim()
    if (!type || !MANUAL_OUTREACH_ACTIVITY_TYPES.includes(type)) {
      return res.status(400).json({ error: `type must be one of: ${MANUAL_OUTREACH_ACTIVITY_TYPES.join(', ')}` })
    }
    const subject = String(b.subject || '').trim() || undefined
    const body = String(b.body || '').trim() || undefined
    if (!subject && !body) return res.status(400).json({ error: 'Provide a subject or body for the activity entry' })

    const activityId = createOutreachActivity({ partnershipContactId: id, type, subject, body })
    res.json({ id: activityId })
  } catch (err) {
    logError('DB', 'Failed to log partnership outreach activity', err)
    res.status(500).json({ error: 'Failed to log partnership outreach activity' })
  }
})

app.post('/api/email-templates', (req, res) => {
  try {
    const b = req.body || {}
    const name = String(b.name || '').trim()
    const subject = String(b.subject || '').trim()
    const body = String(b.body || '').trim()
    if (!name) return res.status(400).json({ error: 'name is required' })
    if (!subject) return res.status(400).json({ error: 'subject is required' })
    if (!body) return res.status(400).json({ error: 'body is required' })
    const id = createEmailTemplate({
      name,
      subject,
      body,
      category: String(b.category || '').trim() || undefined,
      templateType: String(b.templateType || '').trim() || undefined,
    })
    res.json({ id })
  } catch (err) {
    logError('DB', 'Failed to create email template', err)
    res.status(500).json({ error: 'Failed to create email template' })
  }
})

app.patch('/api/email-templates/:id', (req, res) => {
  try {
    const b = req.body || {}
    const updates = {}
    if (b.name !== undefined) {
      const name = String(b.name || '').trim()
      if (!name) return res.status(400).json({ error: 'name cannot be empty' })
      updates.name = name
    }
    if (b.subject !== undefined) {
      const subject = String(b.subject || '').trim()
      if (!subject) return res.status(400).json({ error: 'subject cannot be empty' })
      updates.subject = subject
    }
    if (b.body !== undefined) {
      const body = String(b.body || '').trim()
      if (!body) return res.status(400).json({ error: 'body cannot be empty' })
      updates.body = body
    }
    if (b.category !== undefined) updates.category = String(b.category || '').trim() || undefined
    if (b.templateType !== undefined) updates.templateType = String(b.templateType || '').trim() || undefined
    const updated = updateEmailTemplate(req.params.id, updates)
    if (!updated) return res.status(404).json({ error: 'Email template not found' })
    res.json(updated)
  } catch (err) {
    logError('DB', 'Failed to update email template', err)
    res.status(500).json({ error: 'Failed to update email template' })
  }
})

app.delete('/api/email-templates/:id', (req, res) => {
  try {
    const ok = deleteEmailTemplate(req.params.id)
    if (!ok) return res.status(404).json({ error: 'Email template not found' })
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete email template', err)
    res.status(500).json({ error: 'Failed to delete email template' })
  }
})

// Blocks a second send to the same contact within this window, to absorb double-clicks/retries.
// Deliberately short — sending a genuine follow-up hours or days later is never blocked.
const OUTREACH_EMAIL_DEDUP_WINDOW_MS = 10_000

// Sends one outreach email (single contact only in this phase — no bulk sending).
// Subject/body arrive already merged and possibly hand-edited by the sender; the server sends exactly
// what it's given and logs that exact text, so the timeline always reflects what actually went out.
app.post('/api/partnership-contacts/:id/send-email', async (req, res) => {
  try {
    const id = req.params.id
    const contact = getPartnershipContactById(id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })
    if (contact.deletedAt) return res.status(400).json({ error: 'Partnership contact is deleted' })

    if (!reminderTransporter) {
      return res.status(503).json({ error: 'Email is not configured. Set SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS in server settings.' })
    }
    const mailFrom = SMTP_FROM || SMTP_USER
    if (!mailFrom) {
      return res.status(503).json({ error: 'No sending address configured (set SMTP_FROM or SMTP_USER).' })
    }

    const b = req.body || {}
    const subject = String(b.subject || '').trim()
    const body = String(b.body || '').trim()
    if (!subject) return res.status(400).json({ error: 'subject is required' })
    if (!body) return res.status(400).json({ error: 'body is required' })

    const templateId = b.templateId != null && String(b.templateId).trim() ? String(b.templateId).trim() : undefined
    if (templateId && !getEmailTemplateById(templateId)) {
      return res.status(400).json({ error: 'templateId does not exist' })
    }

    // Double-send guard
    const recentActivity = listOutreachActivityForContact(id)
    const justSent = recentActivity.find(
      (a) => a.type === 'email_sent' && Date.now() - new Date(a.createdAt).getTime() < OUTREACH_EMAIL_DEDUP_WINDOW_MS
    )
    if (justSent) {
      return res.status(429).json({ error: 'An email was just sent to this contact moments ago. Wait a few seconds before sending another.' })
    }

    const intendedTo = String(contact.email || '').trim()
    if (!isSendableContactEmail(intendedTo)) {
      return res.status(400).json({ error: 'This contact does not have a valid email address. Add an email before sending, or use Visit Contact Form for website form outreach.' })
    }

    const { to, originalTo, isTestOverride } = resolveManualOutreachRecipient(intendedTo)
    let outboundSubject = subject
    let outboundBody = body
    ;({ subject: outboundSubject, body: outboundBody } = applyOutreachTestRoutingToMail({
      subject,
      body,
      originalTo,
      isTestOverride,
    }))

    const overrideHardBounce = b.overrideHardBounce === true
    if (contact.stage === EMAIL_DELIVERY_FAILED_STAGE && !overrideHardBounce) {
      return res.status(409).json({
        error:
          'This address previously hard bounced. Update the email if the venue gave you a new address, or send with explicit override.',
        code: 'hard_bounce_blocked',
      })
    }

    console.log('[PARTNERSHIP-OUTREACH-EMAIL] sendMail attempt', { from: mailFrom, to, intendedTo: originalTo, isTestOverride, templateId, contactId: id })
    let mailInfo
    try {
      mailInfo = await reminderTransporter.sendMail({ from: mailFrom, to, subject: outboundSubject, text: outboundBody })
      console.log('[PARTNERSHIP-OUTREACH-EMAIL] sendMail resolved', {
        to,
        messageId: mailInfo && mailInfo.messageId,
        accepted: mailInfo && mailInfo.accepted,
        rejected: mailInfo && mailInfo.rejected,
      })
    } catch (err) {
      logError('PARTNERSHIP-OUTREACH-EMAIL', 'sendMail threw', err)
      return res.status(502).json({ error: 'Failed to send email. Check SMTP settings and try again.' })
    }

    const now = new Date().toISOString()
    if (overrideHardBounce && contact.stage === EMAIL_DELIVERY_FAILED_STAGE) {
      createOutreachActivity({
        partnershipContactId: id,
        type: 'note',
        body: `Manual send override: sender acknowledged previous hard bounce to ${to} and chose to send anyway.`,
      })
    }
    const activityId = createOutreachActivity({ partnershipContactId: id, type: 'email_sent', subject, body, templateId })

    if (mailInfo?.messageId) {
      createOutreachSentMessage({
        partnershipContactId: id,
        messageId: normalizeMessageId(mailInfo.messageId),
        subject,
        toEmail: to,
        sentAt: now,
      })
    }

    const contactUpdates = { lastEmailSentAt: now }
    if (!contact.firstEmailSentAt) contactUpdates.firstEmailSentAt = now
    if (contact.stage === 'not_contacted') contactUpdates.stage = 'first_email_sent'
    const updatedContact = updatePartnershipContact(id, contactUpdates)
    if (contactUpdates.stage && contactUpdates.stage !== contact.stage) {
      createOutreachActivity({
        partnershipContactId: id,
        type: 'stage_change',
        body: `Stage changed from "${contact.stage}" to "${contactUpdates.stage}" (automatic — email sent)`,
      })
    }

    // Optional auto-created follow-up reminder, reusing the existing calendar_reminders system so it
    // shows up in the same Calendar page and send-due reminder job as any other reminder.
    let reminder = null
    const r = b.reminder
    if (r && r.date) {
      const reminderId = getNextCalendarReminderId()
      const title = String(r.title || '').trim() || `Follow up with ${contact.companyName}`
      createCalendarReminder({
        id: reminderId,
        date: String(r.date),
        title,
        notes: r.notes != null && String(r.notes).trim() ? String(r.notes).trim() : undefined,
        reminderAt: r.reminderAt != null && String(r.reminderAt).trim() ? String(r.reminderAt).trim() : undefined,
        partnershipContactId: id,
        createdAt: now,
      })
      reminder = { id: reminderId, date: r.date, title, partnershipContactId: id }
    }

    let sequenceEnrollment = null
    try {
      sequenceEnrollment = tryEnrollVenueAfterFirstOutreach({
        contactId: id,
        contact: updatedContact,
        templateId,
        anchorAt: now,
      })
    } catch (seqErr) {
      logError('OUTREACH-SEQUENCE', 'auto-enrollment failed', seqErr)
      sequenceEnrollment = { enrolled: false, reason: 'enrollment_error' }
    }

    res.json({ ok: true, activityId, contact: updatedContact, reminder, sequenceEnrollment })
  } catch (err) {
    logError('DB', 'Failed to send partnership outreach email', err)
    res.status(500).json({ error: 'Failed to send email' })
  }
})

// Outreach sequence controls (enrollment/scheduling only — no auto-send in Phase 2)
app.get('/api/outreach-sequence/dashboard', (req, res) => {
  try {
    res.json(getOutreachDashboardStats())
  } catch (err) {
    logError('OUTREACH-DASHBOARD', 'Failed to load dashboard stats', err)
    res.status(500).json({ error: 'Failed to load outreach dashboard' })
  }
})

app.get('/api/outreach-sequence/system-status', (req, res) => {
  try {
    const smtpConfigured = Boolean(reminderTransporter && (SMTP_FROM || SMTP_USER))
    res.json(getOutreachSystemStatus({ smtpConfigured }))
  } catch (err) {
    logError('OUTREACH-DASHBOARD', 'Failed to load system status', err)
    res.status(500).json({ error: 'Failed to load outreach system status' })
  }
})

app.get('/api/outreach-sequence/contacts/:id', (req, res) => {
  try {
    const contact = getPartnershipContactById(req.params.id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })
    const state = buildSequencePanelState(req.params.id)
    if (!state) return res.status(404).json({ error: 'No outreach sequence for this contact' })
    res.json(state)
  } catch (err) {
    logError('OUTREACH-SEQUENCE', 'Failed to load sequence state', err)
    res.status(500).json({ error: 'Failed to load outreach sequence' })
  }
})

app.post('/api/outreach-sequence/contacts/:id/pause', (req, res) => {
  try {
    const contact = getPartnershipContactById(req.params.id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })
    const sequence = pauseSequence(req.params.id)
    if (!sequence) return res.status(400).json({ error: 'No running outreach sequence to pause' })
    res.json({ ok: true, sequence, state: buildSequencePanelState(req.params.id) })
  } catch (err) {
    logError('OUTREACH-SEQUENCE', 'Failed to pause sequence', err)
    res.status(500).json({ error: 'Failed to pause outreach sequence' })
  }
})

app.post('/api/outreach-sequence/contacts/:id/resume', (req, res) => {
  try {
    const contact = getPartnershipContactById(req.params.id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })
    const sequence = resumeSequence(req.params.id)
    if (!sequence) return res.status(400).json({ error: 'No paused outreach sequence to resume' })
    res.json({ ok: true, sequence, state: buildSequencePanelState(req.params.id) })
  } catch (err) {
    logError('OUTREACH-SEQUENCE', 'Failed to resume sequence', err)
    res.status(500).json({ error: 'Failed to resume outreach sequence' })
  }
})

app.post('/api/outreach-sequence/contacts/:id/stop', (req, res) => {
  try {
    const contact = getPartnershipContactById(req.params.id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })
    const stopReason = req.body?.stopReason != null ? String(req.body.stopReason).trim() : 'manual_stop'
    const result = stopSequence(req.params.id, stopReason || 'manual_stop')
    if (!result) return res.status(400).json({ error: 'No active outreach sequence to stop' })
    res.json({ ok: true, ...result, state: buildSequencePanelState(req.params.id) })
  } catch (err) {
    logError('OUTREACH-SEQUENCE', 'Failed to stop sequence', err)
    res.status(500).json({ error: 'Failed to stop outreach sequence' })
  }
})

app.post('/api/outreach-sequence/contacts/:id/skip-next', (req, res) => {
  try {
    const contact = getPartnershipContactById(req.params.id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })
    const result = skipNextScheduledSend(req.params.id)
    if (!result) return res.status(400).json({ error: 'No active outreach sequence to skip' })
    res.json({ ok: true, ...result, state: buildSequencePanelState(req.params.id) })
  } catch (err) {
    logError('OUTREACH-SEQUENCE', 'Failed to skip next scheduled send', err)
    res.status(500).json({ error: 'Failed to skip next scheduled send' })
  }
})

app.post('/api/outreach-sequence/contacts/:id/test-accelerate-schedule', (req, res) => {
  try {
    const contact = getPartnershipContactById(req.params.id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })

    const result = accelerateTestFollowUpScheduleOnly({
      partnershipContactId: req.params.id,
    })

    if (!result.ok) {
      const status = result.error?.includes('not configured') ? 503 : 400
      return res.status(status).json(result)
    }

    res.json({
      ...result,
      state: buildSequencePanelState(req.params.id),
    })
  } catch (err) {
    logError('OUTREACH-TEST', 'Failed to accelerate test follow-up schedule', err)
    res.status(500).json({ error: 'Failed to accelerate test follow-up schedule' })
  }
})

app.post('/api/outreach-sequence/contacts/:id/test-send-next', async (req, res) => {
  try {
    const contact = getPartnershipContactById(req.params.id)
    if (!contact) return res.status(404).json({ error: 'Partnership contact not found' })

    const mailFrom = SMTP_FROM || SMTP_USER
    if (!reminderTransporter || !mailFrom) {
      return res.status(503).json({ error: 'SMTP is not configured on this server' })
    }

    const result = await accelerateAndSendNextTestFollowUp({
      partnershipContactId: req.params.id,
      transporter: reminderTransporter,
      mailFrom,
    })

    if (!result.ok) {
      const status = result.error?.includes('not configured') ? 503 : 400
      return res.status(status).json(result)
    }

    if (result.outcome !== 'sent' && result.outcome !== 'recovered') {
      return res.status(409).json({
        ...result,
        state: buildSequencePanelState(req.params.id),
        error: result.reason || `Follow-up was not sent (${result.outcome})`,
      })
    }

    res.json({
      ...result,
      state: buildSequencePanelState(req.params.id),
    })
  } catch (err) {
    logError('OUTREACH-TEST', 'Failed to send accelerated test follow-up', err)
    res.status(500).json({ error: 'Failed to send accelerated test follow-up' })
  }
})

async function handleOutreachSequenceTick(req, res) {
  try {
    const auth = verifyOutreachCronSecret(req)
    if (!auth.ok) {
      if (auth.reason === 'secret_not_configured') {
        return res.status(503).json({ error: 'Outreach cron secret not configured' })
      }
      return res.status(401).json({ error: 'Unauthorized' })
    }

    const mailFrom = SMTP_FROM || SMTP_USER
    const result = await runOutreachAutomationTick({
      force: req.body?.force === true || req.query?.force === 'true',
      transporter: reminderTransporter,
      mailFrom,
    })

    if (result.error === 'smtp_not_configured') {
      return res.status(503).json(result)
    }
    if (result.error === 'outreach_send_blocked') {
      return res.status(503).json(result)
    }

    res.json(result)
  } catch (err) {
    logError('OUTREACH-SCHEDULER', 'tick failed', err)
    res.status(500).json({ error: 'Outreach scheduler tick failed' })
  }
}

// Outreach scheduler + IMAP poll tick — external cron only (no in-process setInterval).
app.post('/api/outreach-sequence/tick', handleOutreachSequenceTick)
app.get('/api/outreach-sequence/tick', handleOutreachSequenceTick)

// ---------------------------------------------------------------------------
// Venue relationship pipeline (visit-first workflow) — rebuilt Partnership Outreach.
// Relationship stage/strength live on venues; email-sequence progress stays in outreach_sequences
// (keyed by a linked shadow partnership_contacts row — see server/venueOutreach.js for why).
// ---------------------------------------------------------------------------

function isValidEmailFormatLoose(email) {
  return !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())
}

app.post('/api/venues', (req, res) => {
  try {
    const b = req.body || {}
    const companyName = String(b.companyName || '').trim()
    if (!companyName) return res.status(400).json({ error: 'companyName is required' })
    if (b.stage != null && !VENUE_STAGES.includes(b.stage)) {
      return res.status(400).json({ error: `stage must be one of: ${VENUE_STAGES.join(', ')}` })
    }
    if (b.relationshipStrength != null && !RELATIONSHIP_STRENGTH_VALUES.includes(Number(b.relationshipStrength))) {
      return res.status(400).json({ error: `relationshipStrength must be one of: ${RELATIONSHIP_STRENGTH_VALUES.join(', ')}` })
    }
    const id = createVenue({
      companyName,
      partnerType: b.partnerType || undefined,
      website: b.website || undefined,
      instagram: b.instagram || undefined,
      phone: b.phone || undefined,
      officialContactFormUrl: b.officialContactFormUrl || undefined,
      address: b.address || undefined,
      neighborhood: b.neighborhood || undefined,
      borough: b.borough || undefined,
      city: b.city || undefined,
      regionId: b.regionId || undefined,
      fitLevel: b.fitLevel || undefined,
      notes: b.notes || undefined,
      stage: b.stage || 'target',
      relationshipStrength: b.relationshipStrength != null ? Number(b.relationshipStrength) : undefined,
      source: b.source || 'manual',
    })
    res.json({ id, venue: getVenueById(id) })
  } catch (err) {
    logError('DB', 'Failed to create venue', err)
    res.status(500).json({ error: 'Failed to create venue' })
  }
})

const VENUE_PATCH_FIELDS = [
  'companyName', 'partnerType', 'website', 'instagram', 'phone', 'officialContactFormUrl', 'address',
  'neighborhood', 'borough', 'city', 'regionId', 'sourceUrl', 'lastVerifiedAt', 'preferredMusicalStyle',
  'typicalWeddingBudget', 'weddingsPerYearApprox', 'existingVendors', 'commonCoupleRequests', 'bestTimeToVisit',
  'coordinatorNotes', 'teamStructure', 'referralProcess', 'preferredVendorProcess', 'openToShowcase',
  'showcaseHistory', 'referralPotential', 'fitLevel', 'operatorGroup', 'notes', 'dailyVisitTargetOverride',
]

app.patch('/api/venues/:id', (req, res) => {
  try {
    const existing = getVenueById(req.params.id)
    if (!existing) return res.status(404).json({ error: 'Venue not found' })
    if (existing.deletedAt) return res.status(400).json({ error: 'Venue is deleted' })

    const b = req.body || {}
    const updates = {}
    for (const field of VENUE_PATCH_FIELDS) {
      if (b[field] !== undefined) updates[field] = b[field] === '' ? undefined : b[field]
    }
    let stageChanged = false
    if (b.stage !== undefined) {
      if (!VENUE_STAGES.includes(b.stage)) {
        return res.status(400).json({ error: `stage must be one of: ${VENUE_STAGES.join(', ')}` })
      }
      if (b.stage !== existing.stage) stageChanged = true
      updates.stage = b.stage
    }
    if (b.relationshipStrength !== undefined) {
      if (b.relationshipStrength !== null && !RELATIONSHIP_STRENGTH_VALUES.includes(Number(b.relationshipStrength))) {
        return res.status(400).json({ error: `relationshipStrength must be one of: ${RELATIONSHIP_STRENGTH_VALUES.join(', ')}` })
      }
      updates.relationshipStrength = b.relationshipStrength != null ? Number(b.relationshipStrength) : null
    }
    if (b.doNotContact !== undefined) updates.doNotContact = Boolean(b.doNotContact)

    const updated = updateVenue(req.params.id, updates)
    if (stageChanged || updates.doNotContact) {
      try {
        syncVenueSequenceStopConditions(updated)
      } catch (seqErr) {
        logError('VENUE-OUTREACH', 'stop-condition sync failed', seqErr)
      }
    }
    res.json(updated)
  } catch (err) {
    logError('DB', 'Failed to update venue', err)
    res.status(500).json({ error: 'Failed to update venue' })
  }
})

app.delete('/api/venues/:id', (req, res) => {
  try {
    const ok = deleteVenue(req.params.id)
    if (!ok) return res.status(404).json({ error: 'Venue not found' })
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete venue', err)
    res.status(500).json({ error: 'Failed to delete venue' })
  }
})

app.post('/api/venues/:venueId/contacts', (req, res) => {
  try {
    const venue = getVenueById(req.params.venueId)
    if (!venue) return res.status(404).json({ error: 'Venue not found' })
    const b = req.body || {}
    if (b.email && !isValidEmailFormatLoose(b.email)) {
      return res.status(400).json({ error: 'email is not a valid email address' })
    }
    const id = createVenueContact({
      venueId: req.params.venueId,
      name: b.name || undefined,
      jobTitle: b.jobTitle || undefined,
      email: b.email || undefined,
      phone: b.phone || undefined,
      businessCardCollected: Boolean(b.businessCardCollected),
      isDecisionMaker: Boolean(b.isDecisionMaker),
      preferredCommunicationMethod: b.preferredCommunicationMethod || undefined,
      notes: b.notes || undefined,
    })
    res.json({ id, contact: getVenueContactById(id) })
  } catch (err) {
    logError('DB', 'Failed to create venue contact', err)
    res.status(500).json({ error: 'Failed to create venue contact' })
  }
})

app.patch('/api/venue-contacts/:id', (req, res) => {
  try {
    const existing = getVenueContactById(req.params.id)
    if (!existing) return res.status(404).json({ error: 'Venue contact not found' })
    const b = req.body || {}
    if (b.email !== undefined && b.email && !isValidEmailFormatLoose(b.email)) {
      return res.status(400).json({ error: 'email is not a valid email address' })
    }
    const updated = updateVenueContact(req.params.id, b)
    res.json(updated)
  } catch (err) {
    logError('DB', 'Failed to update venue contact', err)
    res.status(500).json({ error: 'Failed to update venue contact' })
  }
})

app.delete('/api/venue-contacts/:id', (req, res) => {
  try {
    const ok = deleteVenueContact(req.params.id)
    if (!ok) return res.status(404).json({ error: 'Venue contact not found' })
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete venue contact', err)
    res.status(500).json({ error: 'Failed to delete venue contact' })
  }
})

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

app.post('/api/visits', (req, res) => {
  try {
    const b = req.body || {}
    const venue = getVenueById(b.venueId)
    if (!venue) return res.status(400).json({ error: 'venueId does not exist' })
    if (!DATE_RE.test(String(b.plannedDate || ''))) {
      return res.status(400).json({ error: 'plannedDate must be YYYY-MM-DD' })
    }
    const visit = createVisit({
      venueId: b.venueId,
      plannedDate: b.plannedDate,
      visitTime: b.visitTime || undefined,
      status: 'planned',
    })
    if (venue.stage === 'target') updateVenue(venue.id, { stage: 'visit_planned' })
    res.json({ id: visit.id, visit })
  } catch (err) {
    logError('DB', 'Failed to create visit', err)
    res.status(500).json({ error: 'Failed to create visit' })
  }
})

app.patch('/api/visits/:id', (req, res) => {
  try {
    const existing = getVisitById(req.params.id)
    if (!existing) return res.status(404).json({ error: 'Visit not found' })
    const b = req.body || {}
    const updates = {}
    if (b.plannedDate !== undefined) {
      if (!DATE_RE.test(String(b.plannedDate))) return res.status(400).json({ error: 'plannedDate must be YYYY-MM-DD' })
      updates.plannedDate = b.plannedDate
    }
    if (b.visitTime !== undefined) updates.visitTime = b.visitTime || undefined
    if (b.status !== undefined) {
      if (!['planned', 'completed', 'skipped', 'cancelled'].includes(b.status)) {
        return res.status(400).json({ error: 'Invalid status' })
      }
      updates.status = b.status
    }
    res.json(updateVisit(req.params.id, updates))
  } catch (err) {
    logError('DB', 'Failed to update visit', err)
    res.status(500).json({ error: 'Failed to update visit' })
  }
})

app.get('/api/visits/by-date/:date', (req, res) => {
  try {
    if (!DATE_RE.test(req.params.date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' })
    res.json(listVisitsForDate(req.params.date))
  } catch (err) {
    logError('DB', 'Failed to load visits for date', err)
    res.status(500).json({ error: 'Failed to load visits' })
  }
})

app.get('/api/venues/:venueId/visits', (req, res) => {
  try {
    res.json(listVisitsForVenue(req.params.venueId))
  } catch (err) {
    logError('DB', 'Failed to load visits for venue', err)
    res.status(500).json({ error: 'Failed to load visits' })
  }
})

app.post('/api/visits/reorder', (req, res) => {
  try {
    const b = req.body || {}
    if (!DATE_RE.test(String(b.plannedDate || ''))) return res.status(400).json({ error: 'plannedDate must be YYYY-MM-DD' })
    if (!Array.isArray(b.orderedIds)) return res.status(400).json({ error: 'orderedIds must be an array' })
    res.json(reorderVisitsForDate(b.plannedDate, b.orderedIds))
  } catch (err) {
    logError('DB', 'Failed to reorder visits', err)
    res.status(500).json({ error: 'Failed to reorder visits' })
  }
})

// Mandatory post-visit debrief — server-side completion gate. A visit can never become "completed"
// without saving a debrief that has every required field (playbook requirement).
app.post('/api/visits/:id/debrief', (req, res) => {
  try {
    const visit = getVisitById(req.params.id)
    if (!visit) return res.status(404).json({ error: 'Visit not found' })

    const b = req.body || {}
    const outcomes = Array.isArray(b.outcomes) ? b.outcomes.filter((o) => VISIT_OUTCOMES.includes(o)) : []
    if (outcomes.length === 0) {
      return res.status(400).json({ error: `outcomes is required — choose at least one of: ${VISIT_OUTCOMES.join(', ')}` })
    }

    const confidence = Number(b.partnershipConfidenceScore)
    if (!PARTNERSHIP_CONFIDENCE_VALUES.includes(confidence)) {
      return res.status(400).json({ error: `partnershipConfidenceScore is required and must be one of: ${PARTNERSHIP_CONFIDENCE_VALUES.join(', ')}` })
    }

    const nextAction = String(b.nextAction || '').trim()
    if (!VISIT_NEXT_ACTIONS.includes(nextAction)) {
      return res.status(400).json({ error: `nextAction is required and must be one of: ${VISIT_NEXT_ACTIONS.join(', ')}` })
    }

    let closedStatus
    let noFurtherActionReason
    let nextActionDueDate
    if (nextAction === 'no_further_action') {
      closedStatus = String(b.closedStatus || '').trim()
      if (!VISIT_CLOSED_STATUSES.includes(closedStatus)) {
        return res.status(400).json({ error: `closedStatus is required when nextAction is no_further_action, and must be one of: ${VISIT_CLOSED_STATUSES.join(', ')}` })
      }
      noFurtherActionReason = String(b.noFurtherActionReason || '').trim()
      if (!noFurtherActionReason) {
        return res.status(400).json({ error: 'noFurtherActionReason is required when nextAction is no_further_action' })
      }
    } else if (VISIT_NEXT_ACTIONS_REQUIRING_DUE_DATE.has(nextAction)) {
      nextActionDueDate = String(b.nextActionDueDate || '').trim()
      if (!DATE_RE.test(nextActionDueDate)) {
        return res.status(400).json({ error: 'nextActionDueDate is required (YYYY-MM-DD) for this next action' })
      }
    }

    if (b.objectionTag != null && String(b.objectionTag).trim() && !OBJECTION_TAGS.includes(b.objectionTag)) {
      return res.status(400).json({ error: `objectionTag must be one of: ${OBJECTION_TAGS.join(', ')}` })
    }

    const debriefInput = {
      outcomes,
      partnershipConfidenceScore: confidence,
      contactsMetIds: Array.isArray(b.contactsMetIds) ? b.contactsMetIds.filter((x) => typeof x === 'string') : [],
      nextAction,
      nextActionDueDate: nextActionDueDate || undefined,
      nextActionOtherNote: nextAction === 'other' ? String(b.nextActionOtherNote || '').trim() || undefined : undefined,
      noFurtherActionReason,
      closedStatus,
      whatWentWell: b.whatWentWell != null ? String(b.whatWentWell).trim() || undefined : undefined,
      whatCouldGoBetter: b.whatCouldGoBetter != null ? String(b.whatCouldGoBetter).trim() || undefined : undefined,
      objectionTag: b.objectionTag || undefined,
      objectionNotes: b.objectionNotes != null ? String(b.objectionNotes).trim() || undefined : undefined,
      whatLearned: b.whatLearned != null ? String(b.whatLearned).trim() || undefined : undefined,
      whatDoDifferently: b.whatDoDifferently != null ? String(b.whatDoDifferently).trim() || undefined : undefined,
      whatWouldChangeOverall: b.whatWouldChangeOverall != null ? String(b.whatWouldChangeOverall).trim() || undefined : undefined,
      whatInterestedThem: b.whatInterestedThem != null ? String(b.whatInterestedThem).trim() || undefined : undefined,
      generalNotes: b.generalNotes != null ? String(b.generalNotes).trim() || undefined : undefined,
      materialsLeft: b.materialsLeft != null ? String(b.materialsLeft).trim() || undefined : undefined,
      permissionToFollowUp: Boolean(b.permissionToFollowUp),
      agreedNextStep: b.agreedNextStep != null ? String(b.agreedNextStep).trim() || undefined : undefined,
    }

    const result = completeVisitWithDebriefTx(req.params.id, debriefInput)
    res.json({ ok: true, ...result })
  } catch (err) {
    if (err && (err.message === 'visit_not_found' || err.message === 'venue_not_found')) {
      return res.status(404).json({ error: 'Visit or venue not found' })
    }
    logError('DB', 'Failed to save visit debrief', err)
    res.status(500).json({ error: 'Failed to save visit debrief' })
  }
})

app.get('/api/visits/:id/debrief', (req, res) => {
  try {
    const debrief = getVisitDebriefByVisitId(req.params.id)
    if (!debrief) return res.status(404).json({ error: 'No debrief for this visit' })
    res.json(debrief)
  } catch (err) {
    logError('DB', 'Failed to load visit debrief', err)
    res.status(500).json({ error: 'Failed to load visit debrief' })
  }
})

// Personalized same-day email — always manually reviewed and sent (Decision B). Optionally
// activates the automatic 3-email follow-up sequence once this send succeeds.
app.post('/api/visits/:id/send-same-day-email', async (req, res) => {
  try {
    const visit = getVisitById(req.params.id)
    if (!visit) return res.status(404).json({ error: 'Visit not found' })
    const venue = getVenueById(visit.venueId)
    if (!venue) return res.status(404).json({ error: 'Venue not found' })

    if (!reminderTransporter) {
      return res.status(503).json({ error: 'Email is not configured. Set SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS in server settings.' })
    }
    const mailFrom = SMTP_FROM || SMTP_USER
    if (!mailFrom) return res.status(503).json({ error: 'No sending address configured (set SMTP_FROM or SMTP_USER).' })

    const b = req.body || {}
    const contactId = b.contactId ? String(b.contactId).trim() : null
    const contact = contactId ? getVenueContactById(contactId) : null
    const intendedTo = String(b.to || contact?.email || '').trim()
    if (!intendedTo || !isValidEmailFormatLoose(intendedTo)) {
      return res.status(400).json({ error: 'A valid recipient email is required (pick a venue contact or set "to").' })
    }

    const subject = String(b.subject || '').trim()
    const body = String(b.body || '').trim()
    if (!subject) return res.status(400).json({ error: 'subject is required' })
    if (!body) return res.status(400).json({ error: 'body is required' })

    const { to, originalTo, isTestOverride } = resolveManualOutreachRecipient(intendedTo)
    let outboundSubject = subject
    let outboundBody = body
    ;({ subject: outboundSubject, body: outboundBody } = applyOutreachTestRoutingToMail({
      subject,
      body,
      originalTo,
      isTestOverride,
    }))

    let mailInfo
    try {
      mailInfo = await reminderTransporter.sendMail({ from: mailFrom, to, subject: outboundSubject, text: outboundBody })
    } catch (err) {
      logError('VENUE-SAME-DAY-EMAIL', 'sendMail threw', err)
      return res.status(502).json({ error: 'Failed to send email. Check SMTP settings and try again.' })
    }

    const now = new Date().toISOString()
    updateVisit(visit.id, { sameDayEmailSentAt: now })

    let sequenceEnrollment = null
    if (b.startSequence === true) {
      try {
        sequenceEnrollment = enrollVenuePostVisitSequence({
          venueId: venue.id,
          visitId: visit.id,
          contactId,
          anchorAt: now,
        })
        if (sequenceEnrollment.enrolled) {
          updateVisit(visit.id, { sequenceStartedAt: now })
        }
      } catch (seqErr) {
        logError('VENUE-OUTREACH', 'post-visit enrollment failed', seqErr)
        sequenceEnrollment = { enrolled: false, reason: 'enrollment_error' }
      }
    }

    res.json({ ok: true, sentAt: now, messageId: mailInfo?.messageId, sequenceEnrollment })
  } catch (err) {
    logError('DB', 'Failed to send visit same-day email', err)
    res.status(500).json({ error: 'Failed to send email' })
  }
})

app.get('/api/outreach-scoreboard', (req, res) => {
  try {
    const startDate = String(req.query.start || '').trim()
    const endDate = String(req.query.end || '').trim()
    if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
      return res.status(400).json({ error: 'start and end query params are required (YYYY-MM-DD)' })
    }
    res.json(getOutreachScoreboard({ startDate, endDate }))
  } catch (err) {
    logError('OUTREACH-SCOREBOARD', 'Failed to compute scoreboard', err)
    res.status(500).json({ error: 'Failed to compute outreach scoreboard' })
  }
})

app.patch('/api/outreach-settings', (req, res) => {
  try {
    const b = req.body || {}
    if (b.dailyVisitTarget !== undefined) {
      const n = Number(b.dailyVisitTarget)
      if (!Number.isFinite(n) || n <= 0) return res.status(400).json({ error: 'dailyVisitTarget must be a positive number' })
      setAppSetting('dailyVisitTarget', Math.round(n))
    }
    res.json({ dailyVisitTarget: getDailyVisitTarget() })
  } catch (err) {
    logError('DB', 'Failed to update outreach settings', err)
    res.status(500).json({ error: 'Failed to update outreach settings' })
  }
})

app.post('/api/outreach-regions', (req, res) => {
  try {
    const b = req.body || {}
    const name = String(b.name || '').trim()
    if (!name) return res.status(400).json({ error: 'name is required' })
    const id = b.id ? String(b.id).trim() : name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    res.json(createOutreachRegion({ id, name }))
  } catch (err) {
    logError('DB', 'Failed to create outreach region', err)
    res.status(500).json({ error: 'Failed to create outreach region' })
  }
})

app.patch('/api/outreach-regions/:id', (req, res) => {
  try {
    const b = req.body || {}
    const updates = {}
    if (b.name !== undefined) updates.name = String(b.name || '').trim()
    if (b.active !== undefined) updates.active = Boolean(b.active)
    if (b.sortOrder !== undefined) updates.sortOrder = Number(b.sortOrder)
    const updated = updateOutreachRegion(req.params.id, updates)
    if (!updated) return res.status(404).json({ error: 'Region not found' })
    res.json(updated)
  } catch (err) {
    logError('DB', 'Failed to update outreach region', err)
    res.status(500).json({ error: 'Failed to update outreach region' })
  }
})

app.post('/api/calendar-reminders', (req, res) => {
  try {
    const r = req.body
    if (!r.id || !r.date || !r.title || !r.createdAt) {
      return res.status(400).json({ error: 'Missing id, date, title, or createdAt' })
    }
    createCalendarReminder({
      id: r.id,
      date: r.date,
      title: r.title,
      notes: r.notes ?? null,
      clientId: r.clientId ?? null,
      projectId: r.projectId ?? null,
      reminderAt: r.reminderAt ?? null,
      createdAt: r.createdAt,
    })
    res.status(201).json(getState().calendarReminders.find((x) => x.id === r.id))
  } catch (err) {
    logError('DB', 'Failed to create calendar reminder', err)
    res.status(500).json({ error: 'Failed to create calendar reminder' })
  }
})

app.patch('/api/calendar-reminders/:id', (req, res) => {
  try {
    updateCalendarReminder(req.params.id, req.body)
    const updated = getState().calendarReminders.find((r) => r.id === req.params.id)
    if (updated) res.json(updated)
    else res.status(404).json({ error: 'Calendar reminder not found' })
  } catch (err) {
    logError('DB', 'Failed to update calendar reminder', err)
    res.status(500).json({ error: 'Failed to update calendar reminder' })
  }
})

app.delete('/api/calendar-reminders/:id', (req, res) => {
  try {
    deleteCalendarReminder(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete calendar reminder', err)
    res.status(500).json({ error: 'Failed to delete calendar reminder' })
  }
})

app.post('/api/experiences', (req, res) => {
  try {
    const r = req.body
    if (!r.name || typeof r.name !== 'string' || !r.name.trim()) {
      return res.status(400).json({ error: 'Name is required' })
    }
    const id = createExperience({
      name: String(r.name).trim(),
      description: r.description != null ? String(r.description).trim() : '',
      bullets: Array.isArray(r.bullets) ? r.bullets : [],
      fromPrice: typeof r.fromPrice === 'number' ? r.fromPrice : parseInt(r.fromPrice, 10) || 0,
      imageUrl: r.imageUrl != null ? String(r.imageUrl).trim() || null : null,
      sortOrder: typeof r.sortOrder === 'number' ? r.sortOrder : parseInt(r.sortOrder, 10) || 0,
    })
    const created = getState().experiences.find((e) => e.id === id)
    res.status(201).json(created)
  } catch (err) {
    logError('DB', 'Failed to create experience', err)
    res.status(500).json({ error: 'Failed to create experience' })
  }
})

app.patch('/api/experiences/:id', (req, res) => {
  try {
    const r = req.body
    const updates = {}
    if (r.name !== undefined) updates.name = String(r.name).trim()
    if (r.description !== undefined) updates.description = String(r.description).trim()
    if (r.bullets !== undefined) updates.bullets = Array.isArray(r.bullets) ? r.bullets : []
    if (r.fromPrice !== undefined) updates.fromPrice = typeof r.fromPrice === 'number' ? r.fromPrice : parseInt(r.fromPrice, 10) || 0
    if (r.imageUrl !== undefined) updates.imageUrl = r.imageUrl == null || r.imageUrl === '' ? null : String(r.imageUrl).trim()
    if (r.sortOrder !== undefined) updates.sortOrder = typeof r.sortOrder === 'number' ? r.sortOrder : parseInt(r.sortOrder, 10) || 0
    updateExperience(req.params.id, updates)
    const updated = getState().experiences.find((e) => e.id === req.params.id)
    if (updated) res.json(updated)
    else res.status(404).json({ error: 'Experience not found' })
  } catch (err) {
    logError('DB', 'Failed to update experience', err)
    res.status(500).json({ error: 'Failed to update experience' })
  }
})

app.delete('/api/experiences/:id', (req, res) => {
  try {
    deleteExperience(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete experience', err)
    res.status(500).json({ error: 'Failed to delete experience' })
  }
})

// Send due calendar reminders (reminderAt <= now, sentAt not set). Safe for cron: each reminder gets sentAt only after successful send, so no double-send.
app.post('/api/calendar-reminders/send-due', async (req, res) => {
  try {
    const result = await sendDueCalendarReminders()
    if (result.error && result.sent === 0) {
      return res.status(503).json({ sent: 0, error: result.error })
    }
    res.json(result)
  } catch (err) {
    logError('SMTP', 'Failed to send due calendar reminders', err)
    res.status(500).json({ error: 'Failed to send due calendar reminders' })
  }
})

// Test SMTP — always return HTML so browser shows something; API clients can use Accept: application/json
function htmlPage(title, body) {
  const safe = (s) => String(s).replace(/</g, '&lt;').replace(/&/g, '&amp;')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${safe(title)}</title></head><body style="font-family:system-ui,sans-serif;max-width:32em;margin:2rem auto;padding:0 1rem;"><h1>${safe(title)}</h1><p>${safe(body)}</p></body></html>`
}
app.get('/api/test-email', async (req, res) => {
  const wantsJson = req && req.get && /application\/json/i.test(req.get('Accept'))
  const to = REMINDER_EMAIL_TO || INQUIRY_NOTIFY_EMAIL || SMTP_USER
  if (!reminderTransporter || !to) {
    const body = 'SMTP not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (and REMINDER_EMAIL_TO or SMTP_USER) on Render.'
    if (wantsJson) return res.status(503).json({ ok: false, error: body })
    return res.status(503).set('Content-Type', 'text/html; charset=utf-8').send(htmlPage('SMTP not configured', body))
  }
  try {
    await reminderTransporter.sendMail({
      from: SMTP_FROM,
      to,
      subject: 'Aurora Sonnet — test email',
      text: 'If you got this, inquiry notification emails are working.',
    })
    const message = 'Test email sent to ' + to
    if (wantsJson) return res.json({ ok: true, message })
    return res.set('Content-Type', 'text/html; charset=utf-8').send(htmlPage('Test email sent', message))
  } catch (err) {
    logError('SMTP', 'Test email failed', err)
    const msg = err.response ? `${err.message} ${err.response}` : (err.message || String(err))
    if (wantsJson) return res.status(500).json({ ok: false, error: msg })
    return res.status(500).set('Content-Type', 'text/html; charset=utf-8').send(htmlPage('SMTP error', msg))
  }
})

app.post('/api/seed', (req, res) => {
  try {
    const state = getState()
    const empty =
      state.clients.length === 0 &&
      state.projects.length === 0 &&
      state.proposals.length === 0 &&
      state.invoices.length === 0 &&
      state.contracts.length === 0 &&
      state.expenses.length === 0
    if (!empty) return res.status(400).json({ error: 'Database already has data. Seed only runs on empty DB.' })
    seedDb({
      clients: seedClients,
      projects: seedProjects,
      proposals: seedProposals,
      invoices: seedInvoices,
      contracts: seedContracts,
      expenses: seedExpenses,
    })
    res.json(getState())
  } catch (err) {
    logError('DB', 'Failed to seed', err)
    res.status(500).json({ error: 'Failed to seed' })
  }
})

// --- Stripe ---
app.get('/api/payment-status', (req, res) => {
  try {
    const payments = readPayments()
    res.json(payments)
  } catch (err) {
    logError('API', 'Failed to read payment status', err)
    res.status(500).json({ error: 'Failed to read payment status' })
  }
})

app.get('/api/settings/stripe', (req, res) => {
  res.json({ configured: !!process.env.STRIPE_SECRET_KEY })
})

app.post('/api/settings/stripe', (req, res) => {
  try {
    const { stripeSecretKey, stripeWebhookSecret } = req.body
    if (!stripeSecretKey || typeof stripeSecretKey !== 'string') {
      return res.status(400).json({ error: 'Stripe Secret Key is required' })
    }
    const key = stripeSecretKey.trim()
    if (key.startsWith('pk_')) {
      return res.status(400).json({
        error: 'That looks like a Publishable key (pk_...). Use your Secret key (sk_...) instead. Find it at dashboard.stripe.com/apikeys',
      })
    }
    if (!key.startsWith('sk_')) {
      return res.status(400).json({
        error: 'Stripe Secret Key should start with sk_ (e.g. sk_test_... or sk_live_...). Check dashboard.stripe.com/apikeys',
      })
    }
    const envPath = join(dataDir, '.env')
    const existing = readEnvLines()
    const stripeLines = [
      `STRIPE_SECRET_KEY=${stripeSecretKey.trim()}`,
      stripeWebhookSecret && typeof stripeWebhookSecret === 'string'
        ? `STRIPE_WEBHOOK_SECRET=${stripeWebhookSecret.trim()}`
        : '',
    ].filter(Boolean)
    const other = existing.filter((line) => !line.startsWith('STRIPE_SECRET_KEY=') && !line.startsWith('STRIPE_WEBHOOK_SECRET='))
    writeFileSync(envPath, [...other, ...stripeLines].join('\n') + '\n')
    stripeSecret = key
    stripe = new Stripe(stripeSecret)
    res.json({ ok: true })
  } catch (err) {
    logError('API', 'Failed to save Stripe settings', err)
    res.status(500).json({ error: err.message || 'Failed to save Stripe settings' })
  }
})

function readEnvLines() {
  const envPath = join(dataDir, '.env')
  if (!existsSync(envPath)) return []
  return readFileSync(envPath, 'utf8').split(/\r?\n/).filter(Boolean)
}
function writeEnvWithAppUrl(publicAppUrl) {
  const envPath = join(dataDir, '.env')
  const lines = readEnvLines()
  const key = 'APP_URL'
  const newLine = `${key}=${String(publicAppUrl).trim()}`
  const rest = lines.filter((line) => !line.startsWith(key + '='))
  const out = [...rest, newLine].join('\n') + '\n'
  writeFileSync(envPath, out)
  process.env.APP_URL = String(publicAppUrl).trim()
}

app.get('/api/settings/public-url', (req, res) => {
  res.json({ publicAppUrl: process.env.APP_URL || '' })
})

app.post('/api/settings/public-url', (req, res) => {
  try {
    const { publicAppUrl } = req.body
    const url = typeof publicAppUrl === 'string' ? publicAppUrl.trim() : ''
    writeEnvWithAppUrl(url)
    res.json({ ok: true, publicAppUrl: url })
  } catch (err) {
    logError('API', 'Failed to save public URL', err)
    res.status(500).json({ error: err.message || 'Failed to save' })
  }
})

app.post('/api/confirm-payment', async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Stripe not configured' })
  const { sessionId } = req.body
  if (!sessionId) return res.status(400).json({ error: 'sessionId required' })
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    if (session.payment_status === 'paid' && session.metadata?.invoiceId) {
      const paidAt = new Date().toISOString().slice(0, 10)
      writePayment(session.metadata.invoiceId, paidAt)
    }
    res.json({ ok: true })
  } catch (err) {
    logError('Stripe', 'Failed to confirm payment', err)
    res.status(500).json({ error: err.message || 'Failed to confirm payment' })
  }
})

// --- Document templates (contract & invoice PDFs) ---
function nextTemplateId(prefix, existing) {
  const nums = existing.map((x) => parseInt(x.id.replace(/\D/g, ''), 10)).filter((n) => !isNaN(n))
  const max = nums.length ? Math.max(...nums, 0) : 0
  return `${prefix}${max + 1}`
}

app.post('/api/templates/contracts', (req, res) => {
  try {
    const state = getState()
    const id = nextTemplateId('ct', state.contractTemplates)
    const { name, fileBase64, contentHtml } = req.body
    if (!name || typeof name !== 'string') {
      return res.status(400).json({ error: 'name required' })
    }
    const isEditorTemplate = contentHtml != null && typeof contentHtml === 'string'
    if (!isEditorTemplate && (!fileBase64 || typeof fileBase64 !== 'string')) {
      return res.status(400).json({ error: 'fileBase64 (PDF) or contentHtml required' })
    }
    if (isEditorTemplate) {
      createContractTemplate({
        id,
        name: name.trim(),
        fileName: '',
        createdAt: new Date().toISOString(),
        contentHtml: contentHtml || null,
      })
    } else {
      ensureTemplatesDirs()
      const fileName = `${id}.pdf`
      const filePath = join(TEMPLATES_CONTRACTS_DIR, fileName)
      const buf = Buffer.from(fileBase64, 'base64')
      writeFileSync(filePath, buf)
      createContractTemplate({
        id,
        name: name.trim(),
        fileName,
        createdAt: new Date().toISOString(),
      })
    }
    res.json({ id })
  } catch (err) {
    logError('API', 'Failed to save contract template', err)
    res.status(500).json({ error: err.message || 'Failed to save template' })
  }
})

app.get('/api/templates/contracts/:id/file', (req, res) => {
  try {
    const state = getState()
    const t = state.contractTemplates.find((x) => x.id === req.params.id)
    if (!t) return res.status(404).json({ error: 'Template not found' })
    if (!t.fileName) return res.status(404).json({ error: 'Editor template has no PDF file' })
    const filePath = join(TEMPLATES_CONTRACTS_DIR, t.fileName)
    if (!existsSync(filePath)) return res.status(404).json({ error: 'File not found' })
    res.setHeader('Content-Type', 'application/pdf')
    res.send(readFileSync(filePath))
  } catch (err) {
    logError('API', 'Failed to read contract template file', err)
    res.status(500).json({ error: 'Failed to read file' })
  }
})

app.patch('/api/templates/contracts/:id', (req, res) => {
  try {
    const { name, contentHtml } = req.body
    if (name !== undefined && typeof name !== 'string') return res.status(400).json({ error: 'Invalid name' })
    if (contentHtml !== undefined && typeof contentHtml !== 'string') return res.status(400).json({ error: 'Invalid contentHtml' })
    updateContractTemplate(req.params.id, { name, contentHtml })
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update contract template', err)
    res.status(500).json({ error: err.message || 'Failed to update' })
  }
})

app.put('/api/templates/contracts/:id/file', (req, res) => {
  try {
    const state = getState()
    const t = state.contractTemplates.find((x) => x.id === req.params.id)
    if (!t) return res.status(404).json({ error: 'Template not found' })
    const { fileBase64 } = req.body
    if (!fileBase64 || typeof fileBase64 !== 'string') return res.status(400).json({ error: 'fileBase64 required' })
    ensureTemplatesDirs()
    const filePath = join(TEMPLATES_CONTRACTS_DIR, t.fileName)
    const buf = Buffer.from(fileBase64, 'base64')
    writeFileSync(filePath, buf)
    res.json({ ok: true })
  } catch (err) {
    logError('API', 'Failed to replace contract template file', err)
    res.status(500).json({ error: err.message || 'Failed to replace file' })
  }
})

app.delete('/api/templates/contracts/:id', (req, res) => {
  try {
    const state = getState()
    const t = state.contractTemplates.find((x) => x.id === req.params.id)
    if (t) {
      const filePath = join(TEMPLATES_CONTRACTS_DIR, t.fileName)
      if (existsSync(filePath)) unlinkSync(filePath)
    }
    deleteContractTemplate(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('API', 'Failed to delete contract template', err)
    res.status(500).json({ error: err.message || 'Failed to delete' })
  }
})

app.post('/api/templates/invoices', (req, res) => {
  try {
    const state = getState()
    const id = nextTemplateId('it', state.invoiceTemplates)
    const { name, fileBase64 } = req.body
    if (!name || typeof name !== 'string' || !fileBase64 || typeof fileBase64 !== 'string') {
      return res.status(400).json({ error: 'name and fileBase64 (PDF) required' })
    }
    ensureTemplatesDirs()
    const fileName = `${id}.pdf`
    const filePath = join(TEMPLATES_INVOICES_DIR, fileName)
    const buf = Buffer.from(fileBase64, 'base64')
    writeFileSync(filePath, buf)
    createInvoiceTemplate({
      id,
      name: name.trim(),
      fileName,
      createdAt: new Date().toISOString(),
    })
    res.json({ id })
  } catch (err) {
    logError('API', 'Failed to save invoice template', err)
    res.status(500).json({ error: err.message || 'Failed to save template' })
  }
})

app.get('/api/templates/invoices/:id/file', (req, res) => {
  try {
    const state = getState()
    const t = state.invoiceTemplates.find((x) => x.id === req.params.id)
    if (!t) return res.status(404).json({ error: 'Template not found' })
    const filePath = join(TEMPLATES_INVOICES_DIR, t.fileName)
    if (!existsSync(filePath)) return res.status(404).json({ error: 'File not found' })
    res.setHeader('Content-Type', 'application/pdf')
    res.send(readFileSync(filePath))
  } catch (err) {
    logError('API', 'Failed to read invoice template file', err)
    res.status(500).json({ error: 'Failed to read file' })
  }
})

app.patch('/api/templates/invoices/:id', (req, res) => {
  try {
    const { name } = req.body
    if (name !== undefined && typeof name !== 'string') return res.status(400).json({ error: 'Invalid name' })
    if (name !== undefined && !String(name).trim()) return res.status(400).json({ error: 'Template name cannot be empty' })
    updateInvoiceTemplate(req.params.id, { name })
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to update invoice template', err)
    res.status(500).json({ error: err.message || 'Failed to update' })
  }
})

app.put('/api/templates/invoices/:id/file', (req, res) => {
  try {
    const state = getState()
    const t = state.invoiceTemplates.find((x) => x.id === req.params.id)
    if (!t) return res.status(404).json({ error: 'Template not found' })
    const { fileBase64 } = req.body
    if (!fileBase64 || typeof fileBase64 !== 'string') return res.status(400).json({ error: 'fileBase64 required' })
    ensureTemplatesDirs()
    const filePath = join(TEMPLATES_INVOICES_DIR, t.fileName)
    const buf = Buffer.from(fileBase64, 'base64')
    writeFileSync(filePath, buf)
    res.json({ ok: true })
  } catch (err) {
    logError('API', 'Failed to replace invoice template file', err)
    res.status(500).json({ error: err.message || 'Failed to replace file' })
  }
})

app.delete('/api/templates/invoices/:id', (req, res) => {
  try {
    const state = getState()
    const t = state.invoiceTemplates.find((x) => x.id === req.params.id)
    if (t) {
      const filePath = join(TEMPLATES_INVOICES_DIR, t.fileName)
      if (existsSync(filePath)) unlinkSync(filePath)
    }
    deleteInvoiceTemplate(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('API', 'Failed to delete invoice template', err)
    res.status(500).json({ error: err.message || 'Failed to delete' })
  }
})

// Pipeline stages (customizable booking pipeline columns)
app.post('/api/pipeline-stages', (req, res) => {
  try {
    const { label } = req.body
    if (!label || typeof label !== 'string' || !label.trim()) {
      return res.status(400).json({ error: 'label is required' })
    }
    const state = getState()
    const maxOrder = state.pipelineStages.length
      ? Math.max(...state.pipelineStages.map((s) => s.sortOrder), 0)
      : 0
    const id = `stage_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
    createPipelineStage({ id, label: label.trim(), sortOrder: maxOrder + 1 })
    res.status(201).json(getState().pipelineStages.find((s) => s.id === id))
  } catch (err) {
    logError('DB', 'Failed to create pipeline stage', err)
    res.status(500).json({ error: err.message || 'Failed to create pipeline stage' })
  }
})

app.patch('/api/pipeline-stages/:id', (req, res) => {
  try {
    const state = getState()
    const stage = state.pipelineStages.find((s) => s.id === req.params.id)
    if (!stage) return res.status(404).json({ error: 'Pipeline stage not found' })
    const { label, sortOrder } = req.body
    const updates = {}
    if (typeof label === 'string' && label.trim()) updates.label = label.trim()
    if (typeof sortOrder === 'number') updates.sortOrder = sortOrder
    if (Object.keys(updates).length) updatePipelineStage(req.params.id, updates)
    const updated = getState().pipelineStages.find((s) => s.id === req.params.id)
    res.json(updated)
  } catch (err) {
    logError('DB', 'Failed to update pipeline stage', err)
    res.status(500).json({ error: err.message || 'Failed to update pipeline stage' })
  }
})

app.delete('/api/pipeline-stages/:id', (req, res) => {
  try {
    const state = getState()
    const stage = state.pipelineStages.find((s) => s.id === req.params.id)
    if (!stage) return res.status(404).json({ error: 'Pipeline stage not found' })
    if (state.pipelineStages.length <= 1) {
      return res.status(400).json({ error: 'Cannot delete the last pipeline stage' })
    }
    deletePipelineStage(req.params.id)
    res.json({ ok: true })
  } catch (err) {
    logError('DB', 'Failed to delete pipeline stage', err)
    res.status(500).json({ error: err.message || 'Failed to delete pipeline stage' })
  }
})

app.post('/api/create-checkout-session', async (req, res) => {
  if (!stripe) {
    return res.status(503).json({
      error: 'Stripe is not configured. Go to Settings to add your Stripe keys.',
    })
  }
  if (stripeSecret && stripeSecret.startsWith('pk_')) {
    return res.status(503).json({
      error: 'Wrong key type: the app is using a Publishable key (pk_...). In Settings → Stripe, paste your Secret key (sk_...) from dashboard.stripe.com/apikeys',
    })
  }
  const { invoiceId, amount, clientEmail, description } = req.body
  if (!invoiceId || amount == null || amount < 0) {
    return res.status(400).json({ error: 'invoiceId and amount (in dollars) are required' })
  }
  const amountCents = Math.round(Number(amount) * 100)
  if (amountCents < 50) {
    return res.status(400).json({ error: 'Amount must be at least $0.50' })
  }
  const origin = req.headers.origin || `http://localhost:${PORT}`
  const successUrl = `${origin}/invoices?payment_success=1&invoice_id=${encodeURIComponent(invoiceId)}&session_id={CHECKOUT_SESSION_ID}`
  const cancelUrl = `${origin}/invoices?payment_cancelled=1`

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: description || 'Invoice payment',
              description: `Invoice ${invoiceId}`,
            },
            unit_amount: amountCents,
          },
          quantity: 1,
        },
      ],
      metadata: { invoiceId },
      success_url: successUrl,
      cancel_url: cancelUrl,
      ...(clientEmail && { customer_email: clientEmail }),
    })
    res.json({ url: session.url })
  } catch (err) {
    logError('Stripe', 'Failed to create checkout session', err)
    res.status(500).json({ error: err.message || 'Failed to create checkout session' })
  }
})

// Short proposal links: /a/abc123 redirects to full accept-proposal URL
app.get('/a/:shortId', (req, res) => {
  try {
    const row = getShortLink(req.params.shortId)
    if (!row) return res.status(404).send('Link not found or expired.')
    const url = `/accept-proposal/${row.proposalId}?token=${encodeURIComponent(row.token)}&d=${encodeURIComponent(row.d)}`
    res.redirect(302, url)
  } catch (err) {
    logError('API', 'Short link redirect failed', err)
    res.status(500).send('Link error')
  }
})

app.post('/api/short-links', express.json(), (req, res) => {
  try {
    const { proposalId, token, d } = req.body || {}
    if (!proposalId || !token || !d) return res.status(400).json({ error: 'proposalId, token, and d required' })
    const shortId = createShortLink(proposalId, token, d)
    res.json({ shortId })
  } catch (err) {
    logError('API', 'Failed to create short link', err)
    res.status(500).json({ error: err.message || 'Failed to create short link' })
  }
})

// Alo Wiza — DJ (isolated brand tables, mailer, PDFs, and public inquiry endpoint)
registerDjRoutes(app)

// Serve built frontend in production (after all API routes). SPA fallback: non-API GET gets index.html.
const distPath = join(__dirname, '..', 'dist')
if (existsSync(distPath)) {
  app.use(express.static(distPath, {
    maxAge: 0,
    etag: true,
    lastModified: true,
  }))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next()
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
    res.setHeader('Pragma', 'no-cache')
    res.sendFile(join(distPath, 'index.html'), (err) => {
      if (err) next(err)
    })
  })
}

/** Poll Render for proposal status changes (e.g. client accepted) and update local DB.
 *  Only runs on non-Render instances (Mac app / local dev) so it doesn't poll itself. */
async function pollRemoteProposalStatuses() {
  if (isRender) return { updated: 0 }
  const remoteBase = (process.env.APP_URL || 'https://aurora-sonnet-1.onrender.com').replace(/\/$/, '')
  if (!remoteBase || remoteBase.startsWith('http://localhost')) return { updated: 0 }
  try {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 15000)
    const res = await fetch(`${remoteBase}/api/state`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timeoutId))
    if (!res.ok) return { updated: 0 }
    const remote = await res.json()
    const remoteProposals = remote.proposals || []
    const local = getState()
    let updated = 0
    for (const rp of remoteProposals) {
      const lp = (local.proposals || []).find((p) => p.id === rp.id)
      if (!lp) continue
      if (lp.status !== 'accepted' && rp.status === 'accepted') {
        updateProposal(lp.id, {
          status: 'accepted',
          value: rp.value ?? lp.value,
          acceptedEnhancements: rp.acceptedEnhancements ?? lp.acceptedEnhancements,
        })
        if (lp.projectId) {
          updateProject(lp.projectId, { value: rp.value ?? lp.value })
        }
        updated++
        console.log(`[Sync] Proposal ${lp.id} marked as accepted (from remote)`)
      }
    }
    return { updated }
  } catch {
    return { updated: 0 }
  }
}

/** One-time migration: remove static "Date: ____" lines from contract template HTML (signature date is captured at sign time). */
function stripDateLinesFromContractTemplates() {
  const state = getState()
  for (const t of state.contractTemplates || []) {
    const html = t.contentHtml
    if (!html || typeof html !== 'string') continue
    const cleaned = html.replace(/<p>Date:\s*[_.\s\-]+<\/p>/gi, '').replace(/(<p>\s*<\/p>){2,}/g, '<p></p>').trim()
    if (cleaned !== html) {
      updateContractTemplate(t.id, { contentHtml: cleaned })
    }
  }
}

app.listen(PORT, () => {
  console.log(`Aurora Sonnet API running on http://localhost:${PORT}`)
  if (existsSync(distPath)) console.log('Serving frontend from /dist')
  if (!stripeSecret) console.log('Warning: STRIPE_SECRET_KEY not set. Payment endpoints will return 503.')
  logSmtpStatus()
  stripDateLinesFromContractTemplates()
  const initialFinalInvoices = ensureDueFinalInvoices()
  if (initialFinalInvoices.created > 0) {
    console.log(`Created ${initialFinalInvoices.created} final invoice(s) due within 30 days`)
  }
  const initialCalendarDates = ensureSecuredBookingCalendarDates()
  if (initialCalendarDates.created > 0) {
    console.log(`Created ${initialCalendarDates.created} secured-booking calendar reminder(s)`)
  }
  const FINAL_INVOICE_INTERVAL_MS = 24 * 60 * 60 * 1000
  setInterval(() => {
    const { created } = ensureDueFinalInvoices()
    if (created > 0) console.log(`Created ${created} final invoice(s) due within 30 days`)
  }, FINAL_INVOICE_INTERVAL_MS)
  console.log('Final invoice automation: will check every 24 hours')
  setInterval(() => {
    const { created } = ensureSecuredBookingCalendarDates()
    if (created > 0) console.log(`Created ${created} secured-booking calendar reminder(s)`)
  }, FINAL_INVOICE_INTERVAL_MS)
  console.log('Secured booking calendar automation: will check every 24 hours')
  // Poll Render for accepted proposals every 60 seconds (Mac app only)
  if (!isRender) {
    const PROPOSAL_POLL_MS = 60 * 1000
    pollRemoteProposalStatuses().then(({ updated }) => {
      if (updated > 0) console.log(`[Sync] Updated ${updated} proposal(s) from remote on startup`)
    }).catch(() => {})
    setInterval(() => {
      pollRemoteProposalStatuses().catch(() => {})
    }, PROPOSAL_POLL_MS)
    console.log('Proposal status sync: polling remote every 60 seconds')
  }
  // Send due calendar reminder emails every 15 minutes when SMTP is configured
  if (reminderTransporter) {
    const REMINDER_INTERVAL_MS = 15 * 60 * 1000
    setInterval(() => {
      sendDueCalendarReminders().then(({ sent }) => {
        if (sent > 0) console.log(`Sent ${sent} calendar reminder email(s)`)
      })
    }, REMINDER_INTERVAL_MS)
    console.log('Calendar reminder emails: will check every 15 minutes')
    // Automated overdue invoice "please pay" reminders once per day (throttled: max once per 5 days per invoice)
    const OVERDUE_INTERVAL_MS = 24 * 60 * 60 * 1000
    setInterval(() => {
      sendOverdueInvoiceReminders().then(({ sent }) => {
        if (sent > 0) console.log(`Sent ${sent} overdue invoice reminder(s)`)
      })
    }, OVERDUE_INTERVAL_MS)
    console.log('Overdue invoice reminders: will check every 24 hours')
  }
})

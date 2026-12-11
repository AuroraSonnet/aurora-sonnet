/**
 * Strictly isolated email sender for Alo Wiza — DJ.
 * Reads ONLY DJ_SMTP_* environment variables and NEVER falls back to
 * Aurora Sonnet's SMTP_* credentials or sender identity.
 */
import nodemailer from 'nodemailer'
import { DJ_BRAND } from './djBrand.js'
import { formatEventLabel, roundMoney } from './djDb.js'
import { renderDjQuotePdf, renderDjInvoicePdf } from './djPdf.js'

const REQUIRED_DJ_SMTP_VARS = [
  'DJ_SMTP_HOST',
  'DJ_SMTP_PORT',
  'DJ_SMTP_USER',
  'DJ_SMTP_PASS',
  'DJ_SMTP_FROM',
]

export function getDjMailerStatus(env = process.env) {
  const missingVars = REQUIRED_DJ_SMTP_VARS.filter((k) => !String(env[k] || '').trim())
  const host = String(env.DJ_SMTP_HOST || '').trim()
  const port = Number(env.DJ_SMTP_PORT || 0)
  const user = String(env.DJ_SMTP_USER || '').trim()
  const pass = String(env.DJ_SMTP_PASS || '').trim()
  const fromEmail = String(env.DJ_SMTP_FROM || '').trim()
  const fromName = String(env.DJ_SMTP_FROM_NAME || DJ_BRAND.name).trim() || DJ_BRAND.name
  const replyTo = String(env.DJ_SMTP_REPLY_TO || fromEmail || DJ_BRAND.email).trim()

  const configured = Boolean(host && Number.isFinite(port) && port > 0 && user && pass && fromEmail)
  const fromHeader = fromEmail
    ? fromEmail.includes('<')
      ? fromEmail
      : `"${fromName.replace(/"/g, '')}" <${fromEmail}>`
    : ''

  return {
    configured,
    missingVars,
    fromEmail: fromEmail || null,
    fromName,
    fromHeader: fromHeader || null,
    replyTo: replyTo || null,
    brandEmail: DJ_BRAND.email,
  }
}

export function createDjMailer(options = {}) {
  const env = options.env || process.env
  const injectedTransport = options.transport || null

  function getTransport() {
    if (injectedTransport) {
      return {
        ok: true,
        transport: injectedTransport,
        fromHeader: options.fromHeader || `"${DJ_BRAND.name}" <${DJ_BRAND.email}>`,
        replyTo: options.replyTo || DJ_BRAND.email,
      }
    }
    const status = getDjMailerStatus(env)
    if (!status.configured) {
      return {
        ok: false,
        error:
          `Alo Wiza email sender is not configured (missing: ${status.missingVars.join(', ')}). ` +
          `Add dedicated DJ_SMTP_* credentials for ${DJ_BRAND.email} on the server. Aurora Sonnet’s email sender is never used for DJ emails.`,
      }
    }
    const port = Number(env.DJ_SMTP_PORT)
    const transport = nodemailer.createTransport({
      host: String(env.DJ_SMTP_HOST).trim(),
      port,
      secure: port === 465,
      family: 4,
      auth: {
        user: String(env.DJ_SMTP_USER).trim(),
        pass: String(env.DJ_SMTP_PASS).trim(),
      },
    })
    return {
      ok: true,
      transport,
      fromHeader: status.fromHeader,
      replyTo: status.replyTo,
    }
  }

  async function sendQuoteEmail(quote, { to, subject, message } = {}) {
    const recipient = String(to || quote.clientEmail || '').trim()
    if (!recipient) return { ok: false, error: 'Recipient email is required.' }

    const setup = getTransport()
    if (!setup.ok) return { ok: false, error: setup.error }

    const eventLabel = formatEventLabel(quote.eventType, quote.eventSubtype)
    const mailSubject =
      String(subject || '').trim() || `Alo Wiza — Quote ${quote.quoteNumber} (${eventLabel})`
    const bodyText =
      String(message ?? quote.personalMessage ?? '').trim() ||
      `Hi ${quote.clientName},\n\nPlease find your DJ quote attached.\n\nBest,\n${DJ_BRAND.name}`

    const linesSummary = (quote.lineItems || [])
      .map((li) => `- ${li.description}: $${roundMoney(li.quantity * li.unitPrice).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
      .join('\n')

    const text =
      `${bodyText}\n\n` +
      `Quote ${quote.quoteNumber}\n` +
      `Event: ${eventLabel}\n` +
      (quote.eventDate ? `Date: ${quote.eventDate}\n` : '') +
      (quote.location ? `Location: ${quote.location}\n` : '') +
      `\nServices:\n${linesSummary}\n` +
      `Total: $${roundMoney(quote.totalAmount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n\n` +
      `${DJ_BRAND.name} · ${DJ_BRAND.location}\n${DJ_BRAND.email} · ${DJ_BRAND.website}`

    try {
      const pdfBuffer = await renderDjQuotePdf(quote)
      await setup.transport.sendMail({
        from: setup.fromHeader,
        replyTo: setup.replyTo,
        to: recipient,
        subject: mailSubject,
        text,
        attachments: [
          {
            filename: `${quote.quoteNumber}.pdf`,
            content: pdfBuffer,
            contentType: 'application/pdf',
          },
        ],
      })
      return { ok: true, to: recipient }
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? `Email send failed: ${err.message}` : 'Email send failed.',
      }
    }
  }

  async function sendInvoiceEmail(invoice, { to, subject, message } = {}) {
    const recipient = String(to || invoice.clientEmail || '').trim()
    if (!recipient) return { ok: false, error: 'Recipient email is required.' }

    const setup = getTransport()
    if (!setup.ok) return { ok: false, error: setup.error }

    const eventLabel = formatEventLabel(invoice.eventType, invoice.eventSubtype)
    const mailSubject =
      String(subject || '').trim() || `Alo Wiza — Invoice ${invoice.invoiceNumber} (${eventLabel})`
    const customIntro = String(message || '').trim()
    const intro =
      customIntro ||
      `Hi ${(invoice.clientName || '').split(/\s+/)[0] || 'there'},\n\nPlease find your invoice attached for your ${eventLabel.toLowerCase()}.`

    const fmt = (n) => `$${roundMoney(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    const text =
      `${intro}\n\n` +
      `Invoice: ${invoice.invoiceNumber}\n` +
      `Issue date: ${invoice.issueDate}\n` +
      `Due date: ${invoice.dueDate}\n` +
      `Total: ${fmt(invoice.totalAmount)}\n` +
      (Number(invoice.depositAmount) > 0 ? `Deposit: ${fmt(invoice.depositAmount)}\n` : '') +
      `Payments recorded: ${fmt(invoice.amountPaid)}\n` +
      `Remaining balance: ${fmt(invoice.remainingBalance)}\n\n` +
      `Please reply to this email if you have any questions.\n\n` +
      `${DJ_BRAND.name} · ${DJ_BRAND.location}\n${DJ_BRAND.email} · ${DJ_BRAND.website}`

    try {
      const pdfBuffer = await renderDjInvoicePdf(invoice)
      await setup.transport.sendMail({
        from: setup.fromHeader,
        replyTo: setup.replyTo,
        to: recipient,
        subject: mailSubject,
        text,
        attachments: [
          {
            filename: `${invoice.invoiceNumber}.pdf`,
            content: pdfBuffer,
            contentType: 'application/pdf',
          },
        ],
      })
      return { ok: true, to: recipient }
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? `Email send failed: ${err.message}` : 'Email send failed.',
      }
    }
  }

  return {
    getStatus: () => getDjMailerStatus(env),
    sendQuoteEmail,
    sendInvoiceEmail,
  }
}

import { useState, useEffect } from 'react'
import {
  type DjBrand,
  type DjInvoice,
  type DjLineItem,
  type DjMailerStatus,
  addDjInvoicePayment,
  deleteDjInvoice,
  deleteDjInvoicePayment,
  formatEventTitle,
  formatMoney,
  getDjInvoicePdfUrl,
  sendDjInvoice,
  updateDjInvoice,
} from '../api/dj'
import styles from '../pages/DjWorkspace.module.css'

const STATUS_LABEL: Record<DjInvoice['status'], string> = {
  draft: 'Draft',
  sent: 'Sent',
  partially_paid: 'Partially paid',
  paid: 'Paid',
}

interface Props {
  invoice: DjInvoice
  brand: DjBrand
  mailer: DjMailerStatus
  onClose: () => void
  onSaved: (updated: DjInvoice) => void
  onDeleted: (invoiceId: string) => void
}

export default function DjInvoiceModal({
  invoice,
  brand,
  mailer,
  onClose,
  onSaved,
  onDeleted,
}: Props) {
  const [tab, setTab] = useState<'edit' | 'preview'>('edit')
  const [clientName, setClientName] = useState(invoice.clientName)
  const [clientEmail, setClientEmail] = useState(invoice.clientEmail)
  const [clientPhone, setClientPhone] = useState(invoice.clientPhone)
  const [eventType, setEventType] = useState(invoice.eventType)
  const [eventSubtype, setEventSubtype] = useState(invoice.eventSubtype)
  const [eventDate, setEventDate] = useState(invoice.eventDate)
  const [location, setLocation] = useState(invoice.location)
  const [issueDate, setIssueDate] = useState(invoice.issueDate)
  const [dueDate, setDueDate] = useState(invoice.dueDate)
  const [depositAmount, setDepositAmount] = useState(invoice.depositAmount)
  const [notes, setNotes] = useState(invoice.notes)
  const [lineItems, setLineItems] = useState<DjLineItem[]>(
    invoice.lineItems.length ? invoice.lineItems.map((i) => ({ ...i })) : [{ description: 'DJ performance fee', quantity: 1, unitPrice: 0 }]
  )

  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10))
  const [payMethod, setPayMethod] = useState('Bank transfer')
  const [payNote, setPayNote] = useState('')
  const [recordingPay, setRecordingPay] = useState(false)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [showSendBox, setShowSendBox] = useState(false)
  const [sendTo, setSendTo] = useState(invoice.clientEmail)
  const [sendSubject, setSendSubject] = useState(
    `Alo Wiza — Invoice ${invoice.invoiceNumber} (${formatEventTitle(invoice.eventType, invoice.eventSubtype)})`
  )
  const [sendMessage, setSendMessage] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    setSendTo(clientEmail)
  }, [clientEmail])

  const liveTotal =
    Math.round(
      lineItems.reduce((s, li) => s + (Number(li.quantity) || 0) * (Number(li.unitPrice) || 0), 0) * 100
    ) / 100
  const amountPaid = invoice.amountPaid
  const liveRemaining = Math.max(0, Math.round((liveTotal - amountPaid) * 100) / 100)

  const persistInvoice = async (): Promise<DjInvoice | null> => {
    setError(null)
    setNotice(null)
    setSaving(true)
    try {
      const updated = await updateDjInvoice(invoice.id, {
        clientName,
        clientEmail,
        clientPhone,
        eventType,
        eventSubtype,
        eventDate,
        location,
        issueDate,
        dueDate,
        lineItems,
        depositAmount: Number(depositAmount) || 0,
        notes,
      })
      onSaved(updated)
      setNotice('Invoice saved.')
      return updated
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save invoice.')
      return null
    } finally {
      setSaving(false)
    }
  }

  const handleRecordPayment = async () => {
    const amount = Number(payAmount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a payment amount greater than 0.')
      return
    }
    setError(null)
    setNotice(null)
    setRecordingPay(true)
    try {
      const updated = await addDjInvoicePayment(invoice.id, {
        amount,
        paymentDate: payDate,
        method: payMethod,
        note: payNote,
      })
      onSaved(updated)
      setPayAmount('')
      setPayNote('')
      setNotice(`Recorded payment of ${formatMoney(amount)}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment.')
    } finally {
      setRecordingPay(false)
    }
  }

  const handleDeletePayment = async (paymentId: string) => {
    if (!window.confirm('Remove this recorded payment?')) return
    setError(null)
    try {
      const updated = await deleteDjInvoicePayment(invoice.id, paymentId)
      onSaved(updated)
      setNotice('Payment removed and balance updated.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove payment.')
    }
  }

  const handleSend = async () => {
    const saved = await persistInvoice()
    if (!saved) return
    setSending(true)
    setError(null)
    setNotice(null)
    try {
      const result = await sendDjInvoice(saved.id, {
        to: sendTo.trim(),
        subject: sendSubject.trim(),
        message: sendMessage,
      })
      if (result.invoice) onSaved(result.invoice)
      if (!result.ok) {
        setError(result.error || 'Failed to send invoice.')
      } else {
        setNotice(`Invoice sent to ${sendTo.trim()} from ${brand.name}.`)
        setShowSendBox(false)
      }
    } finally {
      setSending(false)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm(`Delete invoice ${invoice.invoiceNumber}?`)) return
    setError(null)
    try {
      await deleteDjInvoice(invoice.id)
      onDeleted(invoice.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete invoice.')
    }
  }

  const updateLine = (idx: number, patch: Partial<DjLineItem>) => {
    setLineItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
  }

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div>
            <h2>
              Invoice {invoice.invoiceNumber}{' '}
              <span className={`${styles.badge} ${styles[`status_${invoice.status}`]}`}>
                {STATUS_LABEL[invoice.status]}
              </span>
            </h2>
            <p className={styles.modalSub}>
              {brand.name} · {brand.email}
              {invoice.sentAt ? ` · Last sent ${invoice.sentAt.slice(0, 10)} to ${invoice.sentTo || invoice.clientEmail}` : ''}
              {invoice.paidAt ? ` · Paid ${invoice.paidAt}` : ''}
            </p>
          </div>
          <div className={styles.modalHeaderRight}>
            <div className={styles.segmented}>
              <button
                type="button"
                className={tab === 'edit' ? styles.segActive : styles.segBtn}
                onClick={() => setTab('edit')}
              >
                Edit &amp; Payments
              </button>
              <button
                type="button"
                className={tab === 'preview' ? styles.segActive : styles.segBtn}
                onClick={() => setTab('preview')}
              >
                Preview
              </button>
            </div>
            <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
        </div>

        {error && <div className={styles.errorBanner}>{error}</div>}
        {notice && <div className={styles.successBanner}>{notice}</div>}
        {invoice.lastSendStatus === 'failed' && invoice.lastSendError && !error && (
          <div className={styles.errorBanner}>
            Last send attempt failed ({invoice.lastSendAttemptAt?.slice(0, 16).replace('T', ' ')}):{' '}
            {invoice.lastSendError}
          </div>
        )}
        {invoice.sentSnapshot && (
          <div className={styles.infoBanner}>
            Sent version preserved ({invoice.sentSnapshot.sentAt.slice(0, 10)}, total{' '}
            {formatMoney(invoice.sentSnapshot.totalAmount)}).{' '}
            <a href={getDjInvoicePdfUrl(invoice.id, 'sent')} target="_blank" rel="noreferrer" className={styles.inlineLink}>
              Download sent PDF
            </a>
          </div>
        )}

        <div className={styles.summaryStrip}>
          <div>
            <span>Total</span>
            <strong>{formatMoney(liveTotal)}</strong>
          </div>
          <div>
            <span>Deposit</span>
            <strong>{formatMoney(Number(depositAmount) || 0)}</strong>
          </div>
          <div>
            <span>Paid</span>
            <strong>{formatMoney(amountPaid)}</strong>
          </div>
          <div>
            <span>Remaining</span>
            <strong>{formatMoney(liveRemaining)}</strong>
          </div>
        </div>

        <div className={styles.modalBody}>
          {tab === 'edit' ? (
            <div className={styles.formStack}>
              <div className={styles.grid3}>
                <label className={styles.field}>
                  <span>Client name</span>
                  <input value={clientName} onChange={(e) => setClientName(e.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>Client email</span>
                  <input type="email" value={clientEmail} onChange={(e) => setClientEmail(e.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>Client phone</span>
                  <input value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} />
                </label>
              </div>

              <div className={styles.grid4}>
                <label className={styles.field}>
                  <span>Event type</span>
                  <input value={eventType} onChange={(e) => setEventType(e.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>Event subtype</span>
                  <input value={eventSubtype} onChange={(e) => setEventSubtype(e.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>Event date</span>
                  <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>Location</span>
                  <input value={location} onChange={(e) => setLocation(e.target.value)} />
                </label>
              </div>

              <div className={styles.grid3}>
                <label className={styles.field}>
                  <span>Issue date</span>
                  <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>Due date</span>
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>Deposit ($) — optional</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(Number(e.target.value))}
                  />
                </label>
              </div>

              <div className={styles.sectionBox}>
                <div className={styles.sectionBoxHeader}>
                  <strong>Services &amp; Pricing (no tax assumed)</strong>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setLineItems((prev) => [...prev, { description: '', quantity: 1, unitPrice: 0 }])}
                  >
                    + Add line item
                  </button>
                </div>
                <table className={styles.lineTable}>
                  <thead>
                    <tr>
                      <th>Service</th>
                      <th style={{ width: 85 }}>Qty</th>
                      <th style={{ width: 130 }}>Unit price ($)</th>
                      <th style={{ width: 115, textAlign: 'right' }}>Total</th>
                      <th style={{ width: 42 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {lineItems.map((li, idx) => (
                      <tr key={idx}>
                        <td>
                          <input
                            value={li.description}
                            onChange={(e) => updateLine(idx, { description: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            value={li.quantity}
                            onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={li.unitPrice}
                            onChange={(e) => updateLine(idx, { unitPrice: Number(e.target.value) })}
                          />
                        </td>
                        <td className={styles.numCell}>
                          {formatMoney((Number(li.quantity) || 0) * (Number(li.unitPrice) || 0))}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={styles.iconBtn}
                            disabled={lineItems.length <= 1}
                            onClick={() => setLineItems((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className={styles.sectionBox}>
                <div className={styles.sectionBoxHeader}>
                  <strong>Recorded Payments</strong>
                  <span className={styles.mutedSmall}>
                    Invoice marks Partially paid / Paid automatically from recorded payments.
                  </span>
                </div>
                {invoice.payments.length > 0 ? (
                  <ul className={styles.paymentList}>
                    {invoice.payments.map((p) => (
                      <li key={p.id}>
                        <div>
                          <strong>{formatMoney(p.amount)}</strong> · {p.paymentDate}
                          {p.method ? ` · ${p.method}` : ''}
                          {p.note ? ` — ${p.note}` : ''}
                        </div>
                        <button
                          type="button"
                          className={styles.dangerLink}
                          onClick={() => handleDeletePayment(p.id)}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.mutedSmall}>No payments recorded yet.</p>
                )}

                <div className={styles.paymentForm}>
                  <input
                    type="number"
                    min={0.01}
                    step={0.01}
                    placeholder={liveRemaining > 0 ? `Amount (rem. ${liveRemaining})` : 'Amount ($)'}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                  <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                    <option value="Bank transfer">Bank transfer</option>
                    <option value="Zelle">Zelle</option>
                    <option value="Venmo">Venmo</option>
                    <option value="Check">Check</option>
                    <option value="Cash">Cash</option>
                    <option value="Other">Other</option>
                  </select>
                  <input
                    placeholder="Note (e.g. Deposit)"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                  />
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={handleRecordPayment}
                    disabled={recordingPay}
                  >
                    {recordingPay ? 'Saving…' : 'Record payment'}
                  </button>
                </div>
              </div>

              <label className={styles.field}>
                <span>Invoice notes / payment instructions</span>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional payment instructions or notes"
                />
              </label>
            </div>
          ) : (
            <div className={styles.docPreview}>
              <div className={styles.docPreviewHeader}>
                <div>
                  <div className={styles.docBrand}>ALO WIZA</div>
                  <div className={styles.docBrandMeta}>
                    {brand.location} · {brand.email} · {brand.website}
                    {brand.phone ? ` · ${brand.phone}` : ''}
                  </div>
                </div>
                <div className={styles.docMetaRight}>
                  <div className={styles.docType}>INVOICE</div>
                  <div>{invoice.invoiceNumber}</div>
                  <div className={styles.mutedSmall}>Status: {STATUS_LABEL[invoice.status]}</div>
                  <div className={styles.mutedSmall}>Issue: {issueDate} · Due: {dueDate}</div>
                </div>
              </div>
              <div className={styles.docTwoCol}>
                <div>
                  <div className={styles.docLabel}>CLIENT</div>
                  <strong>{clientName}</strong>
                  <div>{clientEmail}</div>
                  {clientPhone && <div>{clientPhone}</div>}
                </div>
                <div>
                  <div className={styles.docLabel}>EVENT</div>
                  <strong>{formatEventTitle(eventType, eventSubtype)}</strong>
                  <div>Date: {eventDate || 'To be confirmed'}</div>
                  <div>Location: {location || 'To be confirmed'}</div>
                </div>
              </div>
              <table className={styles.docTable}>
                <thead>
                  <tr>
                    <th>Service</th>
                    <th style={{ textAlign: 'right' }}>Qty</th>
                    <th style={{ textAlign: 'right' }}>Price</th>
                    <th style={{ textAlign: 'right' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lineItems.map((li, i) => (
                    <tr key={i}>
                      <td>{li.description}</td>
                      <td style={{ textAlign: 'right' }}>{li.quantity}</td>
                      <td style={{ textAlign: 'right' }}>{formatMoney(li.unitPrice)}</td>
                      <td style={{ textAlign: 'right' }}>
                        {formatMoney((Number(li.quantity) || 0) * (Number(li.unitPrice) || 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className={styles.docSummary}>
                <div>
                  <span>Total</span>
                  <strong>{formatMoney(liveTotal)}</strong>
                </div>
                {Number(depositAmount) > 0 && (
                  <div>
                    <span>Deposit</span>
                    <span>{formatMoney(Number(depositAmount))}</span>
                  </div>
                )}
                <div>
                  <span>Payments recorded</span>
                  <span>{formatMoney(amountPaid)}</span>
                </div>
                <div className={styles.docBalance}>
                  <span>Remaining balance</span>
                  <strong>{formatMoney(liveRemaining)}</strong>
                </div>
              </div>
              {notes.trim() && (
                <div className={styles.docMessage}>
                  <div className={styles.docLabel}>NOTES</div>
                  <p>{notes}</p>
                </div>
              )}
              <div className={styles.docFooter}>
                {brand.name} · {brand.location} · {brand.email} · {brand.website}
              </div>
            </div>
          )}

          {showSendBox && (
            <div className={styles.sendPanel}>
              <strong>Send Invoice via Alo Wiza ({mailer.fromHeader || brand.email})</strong>
              {!mailer.configured && (
                <div className={styles.warnBanner}>
                  Alo Wiza email sender is not configured yet (missing: {mailer.missingVars.join(', ')}).
                  Clicking Send will record a failed attempt and will NOT use Aurora Sonnet’s email.
                </div>
              )}
              <div className={styles.grid2}>
                <label className={styles.field}>
                  <span>To</span>
                  <input type="email" value={sendTo} onChange={(e) => setSendTo(e.target.value)} />
                </label>
                <label className={styles.field}>
                  <span>Subject</span>
                  <input value={sendSubject} onChange={(e) => setSendSubject(e.target.value)} />
                </label>
              </div>
              <label className={styles.field}>
                <span>Optional personal message</span>
                <textarea
                  rows={2}
                  value={sendMessage}
                  onChange={(e) => setSendMessage(e.target.value)}
                  placeholder="Optional intro message before invoice summary"
                />
              </label>
              <div className={styles.sendActions}>
                <button type="button" className={styles.primaryBtn} onClick={handleSend} disabled={sending || !sendTo.trim()}>
                  {sending ? 'Sending…' : 'Confirm & Send Invoice'}
                </button>
                <button type="button" className={styles.secondaryBtn} onClick={() => setShowSendBox(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        <div className={styles.modalFooter}>
          <button type="button" className={styles.dangerLink} onClick={handleDelete}>
            Delete invoice
          </button>
          <div className={styles.modalFooterRight}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={saving}
              onClick={async () => {
                const saved = await persistInvoice()
                if (saved) window.open(getDjInvoicePdfUrl(saved.id), '_blank', 'noopener')
              }}
            >
              Download PDF
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={persistInvoice} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className={styles.primaryBtn} onClick={() => setShowSendBox((v) => !v)}>
              Send Invoice
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

import { useState, useEffect } from 'react'
import {
  type DjBrand,
  type DjLineItem,
  type DjMailerStatus,
  type DjQuote,
  formatEventTitle,
  formatMoney,
  getDjQuotePdfUrl,
  sendDjQuote,
  updateDjQuote,
  deleteDjQuote,
} from '../api/dj'
import styles from '../pages/DjWorkspace.module.css'

interface Props {
  quote: DjQuote
  brand: DjBrand
  mailer: DjMailerStatus
  onClose: () => void
  onSaved: (updated: DjQuote) => void
  onDeleted: (quoteId: string) => void
  onCreateInvoice: (quoteId: string) => Promise<void>
}

export default function DjQuoteModal({
  quote,
  brand,
  mailer,
  onClose,
  onSaved,
  onDeleted,
  onCreateInvoice,
}: Props) {
  const [tab, setTab] = useState<'edit' | 'preview'>('edit')
  const [clientName, setClientName] = useState(quote.clientName)
  const [clientEmail, setClientEmail] = useState(quote.clientEmail)
  const [clientPhone, setClientPhone] = useState(quote.clientPhone)
  const [eventType, setEventType] = useState(quote.eventType)
  const [eventSubtype, setEventSubtype] = useState(quote.eventSubtype)
  const [eventDate, setEventDate] = useState(quote.eventDate)
  const [location, setLocation] = useState(quote.location)
  const [personalMessage, setPersonalMessage] = useState(quote.personalMessage)
  const [lineItems, setLineItems] = useState<DjLineItem[]>(
    quote.lineItems.length ? quote.lineItems.map((i) => ({ ...i })) : [{ description: 'DJ performance fee', quantity: 1, unitPrice: 0 }]
  )
  const [saving, setSaving] = useState(false)
  const [creatingInv, setCreatingInv] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [showSendBox, setShowSendBox] = useState(false)
  const [sendTo, setSendTo] = useState(quote.clientEmail)
  const [sendSubject, setSendSubject] = useState(
    `Alo Wiza — Quote ${quote.quoteNumber} (${formatEventTitle(quote.eventType, quote.eventSubtype)})`
  )
  const [sending, setSending] = useState(false)

  useEffect(() => {
    setSendTo(clientEmail)
  }, [clientEmail])

  const liveTotal = Math.round(
    lineItems.reduce((s, li) => s + (Number(li.quantity) || 0) * (Number(li.unitPrice) || 0), 0) * 100
  ) / 100

  const persistDraft = async (): Promise<DjQuote | null> => {
    setError(null)
    setNotice(null)
    setSaving(true)
    try {
      const updated = await updateDjQuote(quote.id, {
        clientName,
        clientEmail,
        clientPhone,
        eventType,
        eventSubtype,
        eventDate,
        location,
        personalMessage,
        lineItems,
      })
      onSaved(updated)
      setNotice('Quote saved.')
      return updated
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save quote.')
      return null
    } finally {
      setSaving(false)
    }
  }

  const handleSend = async () => {
    const saved = await persistDraft()
    if (!saved) return
    setSending(true)
    setError(null)
    setNotice(null)
    try {
      const result = await sendDjQuote(saved.id, {
        to: sendTo.trim(),
        subject: sendSubject.trim(),
        message: personalMessage,
      })
      if (result.quote) onSaved(result.quote)
      if (!result.ok) {
        setError(result.error || 'Failed to send quote.')
      } else {
        setNotice(`Quote sent to ${sendTo.trim()} from ${brand.name}.`)
        setShowSendBox(false)
      }
    } finally {
      setSending(false)
    }
  }

  const handleCreateInvoice = async () => {
    const saved = await persistDraft()
    if (!saved) return
    setCreatingInv(true)
    setError(null)
    try {
      await onCreateInvoice(saved.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invoice.')
    } finally {
      setCreatingInv(false)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm(`Delete quote ${quote.quoteNumber}?`)) return
    setError(null)
    try {
      await deleteDjQuote(quote.id)
      onDeleted(quote.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete quote.')
    }
  }

  const updateLine = (idx: number, patch: Partial<DjLineItem>) => {
    setLineItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)))
  }

  const addLine = () => {
    setLineItems((prev) => [...prev, { description: '', quantity: 1, unitPrice: 0 }])
  }

  const removeLine = (idx: number) => {
    if (lineItems.length <= 1) return
    setLineItems((prev) => prev.filter((_, i) => i !== idx))
  }

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <div>
            <h2>
              Quote {quote.quoteNumber}{' '}
              <span className={`${styles.badge} ${styles[`status_${quote.status}`]}`}>
                {quote.status === 'sent' ? 'Sent' : 'Draft'}
              </span>
            </h2>
            <p className={styles.modalSub}>
              {brand.name} · {brand.email}
              {quote.sentAt ? ` · Last sent ${quote.sentAt.slice(0, 10)} to ${quote.sentTo || quote.clientEmail}` : ''}
            </p>
          </div>
          <div className={styles.modalHeaderRight}>
            <div className={styles.segmented}>
              <button
                type="button"
                className={tab === 'edit' ? styles.segActive : styles.segBtn}
                onClick={() => setTab('edit')}
              >
                Edit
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
        {quote.lastSendStatus === 'failed' && quote.lastSendError && !error && (
          <div className={styles.errorBanner}>
            Last send attempt failed ({quote.lastSendAttemptAt?.slice(0, 16).replace('T', ' ')}): {quote.lastSendError}
          </div>
        )}
        {quote.sentSnapshot && (
          <div className={styles.infoBanner}>
            Sent version preserved ({quote.sentSnapshot.sentAt.slice(0, 10)}, total{' '}
            {formatMoney(quote.sentSnapshot.totalAmount)}).{' '}
            <a href={getDjQuotePdfUrl(quote.id, 'sent')} target="_blank" rel="noreferrer" className={styles.inlineLink}>
              Download sent PDF
            </a>
          </div>
        )}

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

              <div className={styles.sectionBox}>
                <div className={styles.sectionBoxHeader}>
                  <strong>Services &amp; Pricing</strong>
                  <button type="button" className={styles.secondaryBtn} onClick={addLine}>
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
                            placeholder="Service description"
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
                            onClick={() => removeLine(idx)}
                            disabled={lineItems.length <= 1}
                            title="Remove line"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className={styles.totalRow}>
                  <span>Total</span>
                  <strong>{formatMoney(liveTotal)}</strong>
                </div>
              </div>

              <label className={styles.field}>
                <span>Personal message</span>
                <textarea
                  rows={5}
                  value={personalMessage}
                  onChange={(e) => setPersonalMessage(e.target.value)}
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
                  <div className={styles.docType}>QUOTE</div>
                  <div>{quote.quoteNumber}</div>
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
              <div className={styles.docTotal}>Total: {formatMoney(liveTotal)}</div>
              {personalMessage.trim() && (
                <div className={styles.docMessage}>
                  <div className={styles.docLabel}>MESSAGE</div>
                  <p>{personalMessage}</p>
                </div>
              )}
              <div className={styles.docFooter}>
                {brand.name} · {brand.location} · {brand.email} · {brand.website}
              </div>
            </div>
          )}

          {showSendBox && (
            <div className={styles.sendPanel}>
              <strong>Send Quote via Alo Wiza ({mailer.fromHeader || brand.email})</strong>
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
              <div className={styles.sendActions}>
                <button type="button" className={styles.primaryBtn} onClick={handleSend} disabled={sending || !sendTo.trim()}>
                  {sending ? 'Sending…' : 'Confirm & Send Quote'}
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
            Delete quote
          </button>
          <div className={styles.modalFooterRight}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={saving}
              onClick={async () => {
                const saved = await persistDraft()
                if (saved) window.open(getDjQuotePdfUrl(saved.id), '_blank', 'noopener')
              }}
            >
              Download PDF
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={persistDraft} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={handleCreateInvoice}
              disabled={creatingInv || saving}
            >
              {creatingInv ? 'Creating…' : 'Create Invoice'}
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => setShowSendBox((v) => !v)}
            >
              Send Quote
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

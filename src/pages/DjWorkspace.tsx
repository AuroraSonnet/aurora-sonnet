import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  type DjEvent,
  type DjInquiryStatus,
  type DjInvoice,
  type DjWorkspaceResponse,
  createDjInvoiceFromQuote,
  createDjQuote,
  fetchDjWorkspace,
  formatEventTitle,
  formatMoney,
  getDjInvoicePdfUrl,
  getDjQuotePdfUrl,
  updateDjEvent,
} from '../api/dj'
import DjQuoteModal from '../components/DjQuoteModal'
import DjInvoiceModal from '../components/DjInvoiceModal'
import styles from './DjWorkspace.module.css'

const INQUIRY_STATUS_LABEL: Record<DjInquiryStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  quote_sent: 'Quote sent',
  booked: 'Booked',
  closed: 'Closed',
}

const INVOICE_STATUS_LABEL: Record<DjInvoice['status'], string> = {
  draft: 'Draft',
  sent: 'Sent',
  partially_paid: 'Partially paid',
  paid: 'Paid',
}

type SectionTab = 'inquiries' | 'quotes' | 'invoices' | 'clients'

export default function DjWorkspace() {
  const { eventId } = useParams<{ eventId?: string }>()
  const navigate = useNavigate()

  const [data, setData] = useState<DjWorkspaceResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<SectionTab>('inquiries')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')

  const [activeQuoteId, setActiveQuoteId] = useState<string | null>(null)
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null)

  const [editSaving, setEditSaving] = useState(false)
  const [editNotice, setEditNotice] = useState<string | null>(null)
  const [editError, setEditError] = useState<string | null>(null)
  const [creatingQuote, setCreatingQuote] = useState(false)

  const [form, setForm] = useState({
    status: 'new' as DjInquiryStatus,
    clientName: '',
    clientEmail: '',
    clientPhone: '',
    preferredContact: 'Google Meet',
    eventType: 'Wedding',
    eventSubtype: '',
    eventDate: '',
    location: '',
    djOnly: false,
    extras: [] as string[],
    details: '',
    internalNotes: '',
  })

  const loadWorkspace = useCallback(async () => {
    setError(null)
    try {
      const ws = await fetchDjWorkspace()
      setData(ws)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Alo Wiza DJ workspace.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadWorkspace()
  }, [loadWorkspace])

  const clientsById = useMemo(() => {
    const map = new Map<string, DjWorkspaceResponse['clients'][number]>()
    for (const c of data?.clients || []) map.set(c.id, c)
    return map
  }, [data])

  const selectedEvent: DjEvent | null = useMemo(() => {
    if (!eventId || !data) return null
    return data.events.find((e) => e.id === eventId) || null
  }, [eventId, data])

  const selectedClient = selectedEvent ? clientsById.get(selectedEvent.clientId) || null : null

  useEffect(() => {
    if (!selectedEvent || !selectedClient) return
    setForm({
      status: selectedEvent.status,
      clientName: selectedClient.name,
      clientEmail: selectedClient.email,
      clientPhone: selectedClient.phone || '',
      preferredContact: selectedEvent.preferredContact || selectedClient.preferredContact || 'Google Meet',
      eventType: selectedEvent.eventType,
      eventSubtype: selectedEvent.eventSubtype || '',
      eventDate: selectedEvent.eventDate || '',
      location: selectedEvent.location || '',
      djOnly: selectedEvent.djOnly || selectedEvent.extras.length === 0,
      extras: [...selectedEvent.extras],
      details: selectedEvent.details || '',
      internalNotes: selectedEvent.internalNotes || '',
    })
    setEditNotice(null)
    setEditError(null)
  }, [selectedEvent, selectedClient])

  const activeQuote = useMemo(
    () => (activeQuoteId && data ? data.quotes.find((q) => q.id === activeQuoteId) || null : null),
    [activeQuoteId, data]
  )

  const activeInvoice = useMemo(
    () => (activeInvoiceId && data ? data.invoices.find((i) => i.id === activeInvoiceId) || null : null),
    [activeInvoiceId, data]
  )

  const filteredEvents = useMemo(() => {
    const list = data?.events || []
    const q = search.trim().toLowerCase()
    return list.filter((ev) => {
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false
      if (!q) return true
      const cl = clientsById.get(ev.clientId)
      const haystack = [
        cl?.name,
        cl?.email,
        cl?.phone,
        ev.eventType,
        ev.eventSubtype,
        ev.location,
        ev.eventDate,
        ev.extras.join(' '),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [data, search, statusFilter, clientsById])

  const handleSaveDetail = async () => {
    if (!selectedEvent) return
    setEditSaving(true)
    setEditError(null)
    setEditNotice(null)
    try {
      await updateDjEvent(selectedEvent.id, {
        status: form.status,
        clientName: form.clientName,
        clientEmail: form.clientEmail,
        clientPhone: form.clientPhone,
        preferredContact: form.preferredContact,
        eventType: form.eventType,
        eventSubtype: form.eventSubtype,
        eventDate: form.eventDate,
        location: form.location,
        djOnly: form.djOnly,
        extras: form.djOnly ? [] : form.extras,
        details: form.details,
        internalNotes: form.internalNotes,
      })
      await loadWorkspace()
      setEditNotice('Saved client & event details.')
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to save changes.')
    } finally {
      setEditSaving(false)
    }
  }

  const handleCreateQuote = async (targetEventId: string) => {
    setCreatingQuote(true)
    setEditError(null)
    try {
      const q = await createDjQuote(targetEventId)
      await loadWorkspace()
      setActiveQuoteId(q.id)
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to create quote.')
    } finally {
      setCreatingQuote(false)
    }
  }

  const handleCreateInvoiceFromQuote = async (quoteId: string) => {
    const inv = await createDjInvoiceFromQuote(quoteId)
    await loadWorkspace()
    setActiveQuoteId(null)
    setActiveInvoiceId(inv.id)
  }

  const toggleExtra = (extra: string) => {
    setForm((prev) => {
      const exists = prev.extras.includes(extra)
      const next = exists ? prev.extras.filter((x) => x !== extra) : [...prev.extras, extra]
      return { ...prev, extras: next, djOnly: next.length === 0 }
    })
  }

  if (loading) {
    return <div className={styles.page}>Loading Alo Wiza — DJ…</div>
  }

  if (error || !data) {
    return (
      <div className={styles.page}>
        <div className={styles.errorBanner}>{error || 'Could not load DJ workspace.'}</div>
        <button type="button" className={styles.secondaryBtn} onClick={() => void loadWorkspace()}>
          Retry
        </button>
      </div>
    )
  }

  const eventQuotes = selectedEvent ? data.quotes.filter((q) => q.eventId === selectedEvent.id) : []
  const eventInvoices = selectedEvent ? data.invoices.filter((i) => i.eventId === selectedEvent.id) : []
  const otherClientEvents =
    selectedEvent && selectedClient
      ? data.events.filter((e) => e.clientId === selectedClient.id && e.id !== selectedEvent.id)
      : []

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1>Alo Wiza — DJ</h1>
          <p className={styles.subtitle}>
            {data.brand.location} · {data.brand.email} · {data.brand.website}
          </p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={styles.secondaryBtn} onClick={() => void loadWorkspace()}>
            Refresh
          </button>
        </div>
      </div>

      {!data.mailer.configured && (
        <div className={styles.warnBanner}>
          <strong>Alo Wiza email sender pending setup:</strong> missing{' '}
          <code>{data.mailer.missingVars.join(', ')}</code> on the server. Inquiry saving, editing, previews, and PDF
          downloads work now; sending emails is blocked until configured (Aurora Sonnet’s email is never used).
        </div>
      )}

      {selectedEvent && selectedClient ? (
        <div>
          <div className={styles.backRow}>
            <button type="button" className={styles.secondaryBtn} onClick={() => navigate('/dj')}>
              ← All DJ Inquiries
            </button>
            <div className={styles.docActions}>
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => void handleCreateQuote(selectedEvent.id)}
                disabled={creatingQuote}
              >
                {creatingQuote ? 'Creating quote…' : '+ Create Quote'}
              </button>
            </div>
          </div>

          {editError && <div className={styles.errorBanner}>{editError}</div>}
          {editNotice && <div className={styles.successBanner}>{editNotice}</div>}

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <h2>
                  {selectedClient.name} — {formatEventTitle(selectedEvent.eventType, selectedEvent.eventSubtype)}
                </h2>
                <span className={styles.mutedSmall}>
                  Received {selectedEvent.createdAt.slice(0, 10)} · Source: {selectedEvent.source}
                </span>
              </div>
              <label className={styles.field} style={{ minWidth: 170 }}>
                <span>Inquiry status</span>
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as DjInquiryStatus }))}
                >
                  {data.inquiryStatuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className={styles.formStack}>
              <div className={styles.grid4}>
                <label className={styles.field}>
                  <span>Client name</span>
                  <input
                    value={form.clientName}
                    onChange={(e) => setForm((f) => ({ ...f, clientName: e.target.value }))}
                  />
                </label>
                <label className={styles.field}>
                  <span>Email</span>
                  <input
                    type="email"
                    value={form.clientEmail}
                    onChange={(e) => setForm((f) => ({ ...f, clientEmail: e.target.value }))}
                  />
                </label>
                <label className={styles.field}>
                  <span>Phone</span>
                  <input
                    value={form.clientPhone}
                    onChange={(e) => setForm((f) => ({ ...f, clientPhone: e.target.value }))}
                    placeholder="Optional"
                  />
                </label>
                <label className={styles.field}>
                  <span>Preferred contact</span>
                  <select
                    value={form.preferredContact}
                    onChange={(e) => setForm((f) => ({ ...f, preferredContact: e.target.value }))}
                  >
                    <option value="Google Meet">Google Meet</option>
                    <option value="Phone call">Phone call</option>
                    <option value="Email">Email</option>
                    <option value="WhatsApp">WhatsApp</option>
                  </select>
                </label>
              </div>

              <div className={styles.grid4}>
                <label className={styles.field}>
                  <span>Event type</span>
                  <input
                    value={form.eventType}
                    onChange={(e) => setForm((f) => ({ ...f, eventType: e.target.value }))}
                  />
                </label>
                <label className={styles.field}>
                  <span>Event subtype</span>
                  <input
                    value={form.eventSubtype}
                    onChange={(e) => setForm((f) => ({ ...f, eventSubtype: e.target.value }))}
                    placeholder="e.g. Birthday, Corporate"
                  />
                </label>
                <label className={styles.field}>
                  <span>Event date</span>
                  <input
                    type="date"
                    value={form.eventDate}
                    onChange={(e) => setForm((f) => ({ ...f, eventDate: e.target.value }))}
                  />
                </label>
                <label className={styles.field}>
                  <span>Location / venue</span>
                  <input
                    value={form.location}
                    onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                  />
                </label>
              </div>

              <div className={styles.field}>
                <span>Extras</span>
                <div className={styles.extrasRow}>
                  {data.canonicalExtras.map((extra) => (
                    <label key={extra} className={styles.checkPill}>
                      <input
                        type="checkbox"
                        checked={!form.djOnly && form.extras.includes(extra)}
                        onChange={() => toggleExtra(extra)}
                      />
                      {extra}
                    </label>
                  ))}
                  <label className={styles.checkPill}>
                    <input
                      type="checkbox"
                      checked={form.djOnly}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          djOnly: e.target.checked,
                          extras: e.target.checked ? [] : f.extras,
                        }))
                      }
                    />
                    DJ only
                  </label>
                </div>
              </div>

              <div className={styles.grid2}>
                <label className={styles.field}>
                  <span>Event details &amp; music preferences (from client)</span>
                  <textarea
                    rows={4}
                    value={form.details}
                    onChange={(e) => setForm((f) => ({ ...f, details: e.target.value }))}
                  />
                </label>
                <label className={styles.field}>
                  <span>Internal notes (private)</span>
                  <textarea
                    rows={4}
                    value={form.internalNotes}
                    onChange={(e) => setForm((f) => ({ ...f, internalNotes: e.target.value }))}
                    placeholder="Call notes, logistics, gear notes…"
                  />
                </label>
              </div>

              <div className={styles.cardHeader} style={{ marginBottom: 0 }}>
                <span className={styles.mutedSmall}>
                  Updates prefill new quotes &amp; invoices. Previously sent documents stay preserved.
                </span>
                <button type="button" className={styles.primaryBtn} onClick={handleSaveDetail} disabled={editSaving}>
                  {editSaving ? 'Saving…' : 'Save Details'}
                </button>
              </div>
            </div>
          </div>

          <div className={styles.grid2}>
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3>Quotes ({eventQuotes.length})</h3>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => void handleCreateQuote(selectedEvent.id)}
                  disabled={creatingQuote}
                >
                  + New Quote
                </button>
              </div>
              {eventQuotes.length === 0 ? (
                <p className={styles.mutedSmall}>No quotes yet. Click “+ New Quote” to prefill from this inquiry.</p>
              ) : (
                <ul className={styles.docList}>
                  {eventQuotes.map((q) => (
                    <li key={q.id} className={styles.docListItem}>
                      <div>
                        <div className={styles.cellMain}>
                          {q.quoteNumber} · {formatMoney(q.totalAmount)}{' '}
                          <span className={`${styles.badge} ${styles[`status_${q.status}`]}`}>
                            {q.status === 'sent' ? 'Sent' : 'Draft'}
                          </span>
                        </div>
                        <div className={styles.cellSub}>
                          {q.sentAt ? `Sent ${q.sentAt.slice(0, 10)}` : `Created ${q.createdAt.slice(0, 10)}`}
                        </div>
                        {q.lastSendStatus === 'failed' && q.lastSendError && (
                          <div className={styles.failTag}>Send failed: {q.lastSendError}</div>
                        )}
                      </div>
                      <div className={styles.docActions}>
                        <button type="button" className={styles.secondaryBtn} onClick={() => setActiveQuoteId(q.id)}>
                          Edit / Send
                        </button>
                        <a
                          href={getDjQuotePdfUrl(q.id)}
                          target="_blank"
                          rel="noreferrer"
                          className={styles.secondaryBtn}
                        >
                          PDF
                        </a>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => void handleCreateInvoiceFromQuote(q.id)}
                        >
                          → Invoice
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3>Invoices ({eventInvoices.length})</h3>
              </div>
              {eventInvoices.length === 0 ? (
                <p className={styles.mutedSmall}>No invoices yet. Create one directly from a quote.</p>
              ) : (
                <ul className={styles.docList}>
                  {eventInvoices.map((inv) => (
                    <li key={inv.id} className={styles.docListItem}>
                      <div>
                        <div className={styles.cellMain}>
                          {inv.invoiceNumber} · {formatMoney(inv.totalAmount)}{' '}
                          <span className={`${styles.badge} ${styles[`status_${inv.status}`]}`}>
                            {INVOICE_STATUS_LABEL[inv.status]}
                          </span>
                        </div>
                        <div className={styles.cellSub}>
                          Due {inv.dueDate} · Paid {formatMoney(inv.amountPaid)} · Bal {formatMoney(inv.remainingBalance)}
                        </div>
                        {inv.lastSendStatus === 'failed' && inv.lastSendError && (
                          <div className={styles.failTag}>Send failed: {inv.lastSendError}</div>
                        )}
                      </div>
                      <div className={styles.docActions}>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => setActiveInvoiceId(inv.id)}
                        >
                          Edit / Payments
                        </button>
                        <a
                          href={getDjInvoicePdfUrl(inv.id)}
                          target="_blank"
                          rel="noreferrer"
                          className={styles.secondaryBtn}
                        >
                          PDF
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {otherClientEvents.length > 0 && (
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3>Other Events for {selectedClient.name}</h3>
              </div>
              <ul className={styles.docList}>
                {otherClientEvents.map((ev) => (
                  <li key={ev.id} className={styles.docListItem}>
                    <div>
                      <strong>{formatEventTitle(ev.eventType, ev.eventSubtype)}</strong> ·{' '}
                      {ev.eventDate || 'Date TBD'} · {ev.location || 'Location TBD'}
                    </div>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => navigate(`/dj/events/${ev.id}`)}
                    >
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className={styles.tabs}>
            <button
              type="button"
              className={tab === 'inquiries' ? styles.tabActive : styles.tab}
              onClick={() => setTab('inquiries')}
            >
              Inquiries ({data.events.length})
            </button>
            <button
              type="button"
              className={tab === 'quotes' ? styles.tabActive : styles.tab}
              onClick={() => setTab('quotes')}
            >
              Quotes ({data.quotes.length})
            </button>
            <button
              type="button"
              className={tab === 'invoices' ? styles.tabActive : styles.tab}
              onClick={() => setTab('invoices')}
            >
              Invoices ({data.invoices.length})
            </button>
            <button
              type="button"
              className={tab === 'clients' ? styles.tabActive : styles.tab}
              onClick={() => setTab('clients')}
            >
              Clients ({data.clients.length})
            </button>
          </div>

          {tab === 'inquiries' && (
            <>
              <div className={styles.toolbar}>
                <input
                  className={styles.search}
                  placeholder="Search client, event, location, extras…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  className={styles.select}
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="all">All statuses</option>
                  {data.inquiryStatuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {filteredEvents.length === 0 ? (
                <div className={styles.emptyState}>
                  No DJ inquiries yet. Submissions from <strong>alowiza.com</strong> will appear here automatically.
                </div>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Client</th>
                        <th>Event</th>
                        <th>Date &amp; Location</th>
                        <th>Services</th>
                        <th>Status</th>
                        <th>Docs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEvents.map((ev) => {
                        const cl = clientsById.get(ev.clientId)
                        const qCount = data.quotes.filter((q) => q.eventId === ev.id).length
                        const iCount = data.invoices.filter((i) => i.eventId === ev.id).length
                        return (
                          <tr
                            key={ev.id}
                            className={styles.clickableRow}
                            onClick={() => navigate(`/dj/events/${ev.id}`)}
                          >
                            <td>
                              <div className={styles.cellMain}>{cl?.name || 'Unknown'}</div>
                              <div className={styles.cellSub}>
                                {cl?.email}
                                {ev.preferredContact ? ` · ${ev.preferredContact}` : ''}
                              </div>
                            </td>
                            <td>
                              <div className={styles.cellMain}>{formatEventTitle(ev.eventType, ev.eventSubtype)}</div>
                              <div className={styles.cellSub}>Received {ev.createdAt.slice(0, 10)}</div>
                            </td>
                            <td>
                              <div>{ev.eventDate || 'TBD'}</div>
                              <div className={styles.cellSub}>{ev.location || 'Location TBD'}</div>
                            </td>
                            <td>
                              {ev.djOnly || ev.extras.length === 0 ? 'DJ only' : ev.extras.join(', ')}
                            </td>
                            <td>
                              <span className={`${styles.badge} ${styles[`status_${ev.status}`]}`}>
                                {INQUIRY_STATUS_LABEL[ev.status]}
                              </span>
                            </td>
                            <td className={styles.cellSub}>
                              {qCount}Q · {iCount}I
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {tab === 'quotes' && (
            data.quotes.length === 0 ? (
              <div className={styles.emptyState}>No DJ quotes yet. Open an inquiry to create a prefilled quote.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Quote #</th>
                      <th>Client &amp; Event</th>
                      <th>Total</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.quotes.map((q) => (
                      <tr key={q.id}>
                        <td className={styles.cellMain}>{q.quoteNumber}</td>
                        <td>
                          <div className={styles.cellMain}>{q.clientName}</div>
                          <div className={styles.cellSub}>
                            {formatEventTitle(q.eventType, q.eventSubtype)}
                            {q.eventDate ? ` · ${q.eventDate}` : ''}
                          </div>
                        </td>
                        <td className={styles.cellMain}>{formatMoney(q.totalAmount)}</td>
                        <td>
                          <span className={`${styles.badge} ${styles[`status_${q.status}`]}`}>
                            {q.status === 'sent' ? 'Sent' : 'Draft'}
                          </span>
                        </td>
                        <td>
                          <div className={styles.docActions}>
                            <button type="button" className={styles.secondaryBtn} onClick={() => setActiveQuoteId(q.id)}>
                              Open
                            </button>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              onClick={() => navigate(`/dj/events/${q.eventId}`)}
                            >
                              Event
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {tab === 'invoices' && (
            data.invoices.length === 0 ? (
              <div className={styles.emptyState}>No DJ invoices yet. Create an invoice from any quote.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Invoice #</th>
                      <th>Client &amp; Event</th>
                      <th>Due</th>
                      <th>Total</th>
                      <th>Paid / Remaining</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className={styles.cellMain}>{inv.invoiceNumber}</td>
                        <td>
                          <div className={styles.cellMain}>{inv.clientName}</div>
                          <div className={styles.cellSub}>{formatEventTitle(inv.eventType, inv.eventSubtype)}</div>
                        </td>
                        <td>{inv.dueDate}</td>
                        <td className={styles.cellMain}>{formatMoney(inv.totalAmount)}</td>
                        <td>
                          <div>{formatMoney(inv.amountPaid)} paid</div>
                          <div className={styles.cellSub}>{formatMoney(inv.remainingBalance)} left</div>
                        </td>
                        <td>
                          <span className={`${styles.badge} ${styles[`status_${inv.status}`]}`}>
                            {INVOICE_STATUS_LABEL[inv.status]}
                          </span>
                        </td>
                        <td>
                          <div className={styles.docActions}>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              onClick={() => setActiveInvoiceId(inv.id)}
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              onClick={() => navigate(`/dj/events/${inv.eventId}`)}
                            >
                              Event
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {tab === 'clients' && (
            data.clients.length === 0 ? (
              <div className={styles.emptyState}>No DJ clients yet.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Contact</th>
                      <th>Events</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.clients.map((cl) => {
                      const clEvents = data.events.filter((e) => e.clientId === cl.id)
                      return (
                        <tr key={cl.id}>
                          <td className={styles.cellMain}>{cl.name}</td>
                          <td>
                            <div>{cl.email}</div>
                            <div className={styles.cellSub}>
                              {cl.phone || 'No phone'}
                              {cl.preferredContact ? ` · Prefers ${cl.preferredContact}` : ''}
                            </div>
                          </td>
                          <td>{clEvents.length}</td>
                          <td>
                            {clEvents[0] && (
                              <button
                                type="button"
                                className={styles.secondaryBtn}
                                onClick={() => navigate(`/dj/events/${clEvents[0].id}`)}
                              >
                                Latest event
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )
          )}
        </>
      )}

      {activeQuote && (
        <DjQuoteModal
          quote={activeQuote}
          brand={data.brand}
          mailer={data.mailer}
          onClose={() => setActiveQuoteId(null)}
          onSaved={() => void loadWorkspace()}
          onDeleted={() => {
            setActiveQuoteId(null)
            void loadWorkspace()
          }}
          onCreateInvoice={handleCreateInvoiceFromQuote}
        />
      )}

      {activeInvoice && (
        <DjInvoiceModal
          invoice={activeInvoice}
          brand={data.brand}
          mailer={data.mailer}
          onClose={() => setActiveInvoiceId(null)}
          onSaved={() => void loadWorkspace()}
          onDeleted={() => {
            setActiveInvoiceId(null)
            void loadWorkspace()
          }}
        />
      )}
    </div>
  )
}

import React, { useState } from 'react'
import {
  Users,
  Search,
  ArrowUpRight,
  CalendarCheck2,
  Clock3,
  CalendarDays,
  ArrowRight,
  Globe2,
  Check,
  X,
  CalendarX2,
  LoaderCircle,
} from 'lucide-react'
import {
  api,
  useData,
  day,
  formatDate,
  interval,
  schedule,
  overlaps,
  span,
  selection,
  zone,
  ErrorLine,
  Photo,
  RoomInfo,
  Amenities,
  Modal,
  Field,
  SlotFields,
  time,
} from './shared'

function Empty({ children }) {
  return (
    <section className="empty">
      <CalendarX2 size={32} />
      {children}
    </section>
  )
}
function Zone() {
  return (
    <span className="zone">
      <Globe2 size={16} />
      {zone}
    </span>
  )
}
function Loading() {
  return (
    <div className="empty">
      <LoaderCircle className="spin" />
      Loading…
    </div>
  )
}
export function SearchBar({ query, setQuery }) {
  return (
    <label className="search">
      <Search size={17} />
      <input
        aria-label="Search rooms"
        placeholder="Search rooms"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {query && (
        <button className="icon" aria-label="Clear search" onClick={() => setQuery('')}>
          <X size={15} />
        </button>
      )}
    </label>
  )
}

export function Browse({ go }) {
  const [slot, update] = useState(selection)
  const [people, capacity] = useState(0)
  const [only, filter] = useState(false)
  const [query, setQuery] = useState('')
  const [chosen, pick] = useState(null)
  const [confirmed, setConfirmed] = useState(null)
  const [version, reload] = useState(0)
  const { data, error } = useData(schedule(slot.date), version)
  const range = interval(slot)
  const past = range.start <= new Date()
  const results = data?.filter(
    (r) =>
      r.capacity >= people &&
      (!only || !overlaps(r.busy, range)) &&
      [r.name, r.location, ...r.amenities].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const reset = () => {
    update(selection())
    capacity(0)
    filter(false)
    setQuery('')
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>Find a room</h1>
          <p>Check availability and reserve a space for your team.</p>
        </div>
        <Zone />
      </div>
      <div className="filters">
        <SlotFields slot={slot} update={update} />
        <Field Icon={Users} label="Capacity" text={people ? people + '+ seats' : 'Any size'}>
          <select aria-label="Capacity" value={people} onChange={(e) => capacity(+e.target.value)}>
            {[0, 2, 4, 6, 8, 10, 12, 16, 20].map((n) => (
              <option key={n} value={n}>
                {n ? n + '+ seats' : 'Any size'}
              </option>
            ))}
          </select>
        </Field>
        <button className="reset" onClick={reset}>
          Reset
        </button>
      </div>
      {past && (
        <div className="warning">
          This start time has passed.{' '}
          <button className="link" onClick={() => update(selection())}>
            Use next slot
          </button>
        </div>
      )}
      <div className="toolbar">
        <h2>
          Meeting rooms <span className="count">{results?.length ?? '–'}</span>
        </h2>
        <button className="switch" role="switch" aria-checked={only} onClick={() => filter(!only)}>
          <i />
          Available only
        </button>
        <SearchBar query={query} setQuery={setQuery} />
      </div>
      <ErrorLine error={error} />
      {!data && !error && <Loading />}
      {results?.length === 0 && (
        <Empty>
          <h3>No rooms match these filters</h3>
          <button className="outline" onClick={reset}>
            Clear filters
          </button>
        </Empty>
      )}
      <section className="cards">
        {results?.map((room) => {
          const busy = overlaps(room.busy, range)
          return (
            <button
              key={room.id}
              className="room-card"
              aria-label={'View ' + room.name}
              onClick={() => pick(room)}
            >
              <div className="picture">
                <Photo room={room} />
                <span className={'badge ' + (busy || past ? 'taken' : '')}>
                  <i />
                  {past ? 'Past time' : busy ? 'Booked' : 'Available'}
                </span>
              </div>
              <div className="card-body">
                <div className="card-title">
                  <h3>{room.name}</h3>
                  <span className="go">
                    <ArrowUpRight size={20} />
                  </span>
                </div>
                <RoomInfo room={room} />
                <div className="card-bottom">
                  <Amenities room={room} />
                  <strong>{busy || past ? 'See times' : 'Book room'}</strong>
                </div>
              </div>
            </button>
          )
        })}
      </section>
      {chosen && (
        <Book
          room={chosen}
          initial={slot}
          close={() => {
            pick(null)
            reload((v) => v + 1)
          }}
          done={(booking, newSlot) => {
            setConfirmed({ ...booking, room: chosen })
            update(newSlot)
            pick(null)
            reload((v) => v + 1)
          }}
        />
      )}
      {confirmed && (
        <Modal small close={() => setConfirmed(null)}>
          <section className="modal-pad success">
            <span className="success-icon">
              <Check size={30} />
            </span>
            <h2 id="dialog-title">Booking confirmed</h2>
            <p>
              {confirmed.room.name} · {confirmed.room.location}
            </p>
            <strong>
              {formatDate(confirmed.start)} · {span(confirmed)}
            </strong>
            <button className="primary wide" onClick={() => go('bookings')}>
              View my bookings
              <ArrowRight size={18} />
            </button>
            <button className="link" onClick={() => setConfirmed(null)}>
              Back to rooms
            </button>
          </section>
        </Modal>
      )}
    </>
  )
}
function Book({ room, initial, close, done }) {
  const [slot, update] = useState(initial)
  const [title, setTitle] = useState('')
  const [pending, setPending] = useState(false)
  const [error, fail] = useState('')
  const [version, reload] = useState(0)
  const { data, error: network } = useData(schedule(slot.date), version)
  const current = data?.find((r) => r.id === room.id)
  const range = interval(slot)
  const busy = current && overlaps(current.busy, range)
  const passed = range.start <= new Date()
  const occupied = current?.busy.filter(
    (b) => day(new Date(b.start)) <= slot.date && new Date(b.end) > new Date(slot.date + 'T00:00:00'),
  )
  async function submit(e) {
    e.preventDefault()
    setPending(true)
    fail('')
    try {
      const booked = await api('/bookings', 'POST', {
        roomId: room.id,
        title: title.trim() || 'Meeting',
        ...range,
      })
      done(booked, slot)
    } catch (e) {
      fail(e.message)
      reload((v) => v + 1)
      setPending(false)
    }
  }
  return (
    <Modal close={close} busy={pending}>
      <div className="banner">
        <Photo room={room} />
      </div>
      <form className="modal-pad" onSubmit={submit}>
        <h2 id="dialog-title">{room.name}</h2>
        <RoomInfo room={room} />
        <Amenities room={room} />
        <div className="slot-line">
          <strong>Reservation time</strong>
          <Zone />
        </div>
        <div className="filters compact">
          <SlotFields
            slot={slot}
            update={(s) => {
              update(s)
              fail('')
            }}
          />
        </div>
        <div className="occupied">
          {data && !current ? (
            'Room no longer available.'
          ) : !current ? (
            'Checking availability…'
          ) : !occupied.length ? (
            'No bookings on this date.'
          ) : (
            <>
              Booked on {formatDate(slot.date + 'T12:00:00')}:{' '}
              {occupied
                .map(
                  (b) =>
                    (day(new Date(b.start)) < slot.date ? '12:00 AM' : time(b.start)) +
                    ' – ' +
                    (day(new Date(b.end)) > slot.date ? 'midnight' : time(b.end)),
                )
                .join(', ')}
            </>
          )}
        </div>
        <label className="input">
          Meeting title <span>(optional)</span>
          <input
            placeholder="e.g. Design review"
            value={title}
            maxLength={100}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <ErrorLine
          error={
            error ||
            network ||
            (passed
              ? 'Choose a future start time.'
              : busy
                ? 'This slot overlaps a booking. Choose another time.'
                : '')
          }
        />
        <div className="actions">
          <strong>{span(range)}</strong>
          <button className="primary" disabled={!current || pending || busy || passed}>
            {pending ? 'Reserving…' : 'Confirm booking'}
            <CalendarCheck2 size={18} />
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function Bookings({ go, notify }) {
  const [tab, select] = useState('Upcoming')
  const [version, reload] = useState(0)
  const { data, error } = useData('/bookings', version)
  const [chosen, pick] = useState(null)
  const [pending, setPending] = useState(false)
  const [message, fail] = useState('')
  const status = (b) =>
    b.status === 'cancelled' ? 'Cancelled' : new Date(b.end) <= new Date() ? 'Past' : 'Upcoming'
  const list = data?.filter((b) => status(b) === tab)
  if (list && tab !== 'Upcoming') list.reverse()
  async function cancel() {
    setPending(true)
    try {
      await api('/bookings/' + chosen.id, 'DELETE')
      pick(null)
      reload((v) => v + 1)
      notify('Booking cancelled')
    } catch (e) {
      fail(e.message)
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <div className="heading">
        <div>
          <h1>My bookings</h1>
          <p>View your schedule and manage reservations.</p>
        </div>
        <button className="primary" onClick={() => go('rooms')}>
          Find a room <ArrowRight size={17} />
        </button>
      </div>
      <div className="tabs">
        {['Upcoming', 'Past', 'Cancelled'].map((t) => (
          <button aria-pressed={t === tab} onClick={() => select(t)} key={t}>
            {t}
          </button>
        ))}
        <Zone />
      </div>
      <ErrorLine error={error} />
      {!data && !error && <Loading />}
      {list?.length === 0 && (
        <Empty>
          <h3>No {tab.toLowerCase()} bookings</h3>
          {tab === 'Upcoming' && (
            <button className="outline" onClick={() => go('rooms')}>
              Browse rooms
            </button>
          )}
        </Empty>
      )}
      <div className="rows">
        {list?.map((b) => (
          <article className="row" key={b.id}>
            <div className="thumb">
              <Photo room={b} />
            </div>
            <div className="row-details">
              <h3>{b.title}</h3>
              <p>
                {b.room} · {b.location}
              </p>
            </div>
            <div className="when">
              <span>
                <CalendarDays />
                {formatDate(b.start, { weekday: 'short', month: 'short', year: 'numeric', day: 'numeric' })}
              </span>
              <span>
                <Clock3 />
                {span(b)}
              </span>
            </div>
            {tab === 'Upcoming' && new Date(b.start) > new Date() ? (
              <button
                className="outline danger"
                onClick={() => {
                  fail('')
                  pick(b)
                }}
              >
                Cancel booking
              </button>
            ) : (
              <span className="pill">{tab === 'Upcoming' ? 'In progress' : tab}</span>
            )}
          </article>
        ))}
      </div>
      {chosen && (
        <Modal small close={() => pick(null)} busy={pending}>
          <div className="modal-pad">
            <h2 id="dialog-title">Cancel this booking?</h2>
            <p>
              {chosen.room} · {formatDate(chosen.start)} · {span(chosen)}
            </p>
            <p>The room will be available to others.</p>
            <ErrorLine error={message} />
            <div className="actions">
              <button disabled={pending} className="outline" onClick={() => pick(null)}>
                Keep booking
              </button>
              <button disabled={pending} className="primary red" onClick={cancel}>
                Yes, cancel
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

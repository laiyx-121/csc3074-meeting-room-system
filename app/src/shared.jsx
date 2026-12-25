import React, { useState, useEffect, useRef } from 'react'
import {
  X,
  Users,
  MapPin,
  DoorOpen,
  CalendarDays,
  Clock3,
  Hourglass,
  ChevronDown,
  AlertCircle,
  Monitor,
  Video,
  Presentation,
  Projector,
  Mic,
} from 'lucide-react'

export async function api(path, method = 'GET', body) {
  const file = body instanceof File
  const res = await fetch('/api' + path, {
    method,
    headers: {
      'X-Roomly': '1',
      ...(body ? { 'Content-Type': file ? body.type : 'application/json' } : {}),
    },
    body: file ? body : JSON.stringify(body),
  })
  if (res.status === 204) return
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event('expired'))
    throw Object.assign(Error(json.error || 'Connection failed. Please try again.'), { status: res.status })
  }
  return json
}
export function useData(path, version = 0) {
  const [state, set] = useState({})
  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const data = await api(path)
        if (active) set({ path, data })
      } catch (e) {
        if (active) set({ path, error: e.message })
      }
    }
    refresh()
    const timer = setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [path, version])
  return state.path === path ? state : {}
}

export const pad = (n) => String(n).padStart(2, '0')
export const day = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
export const formatDate = (d, opts = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  new Date(d).toLocaleDateString('en-US', opts)
export const time = (d) =>
  new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ')
export const selection = () => {
  let start = new Date(Math.ceil((Date.now() + 120000) / 900000) * 900000)
  if (start.getHours() >= 22) {
    start.setDate(start.getDate() + 1)
    start.setHours(9, 0, 0, 0)
  }
  return { date: day(start), time: pad(start.getHours()) + ':' + pad(start.getMinutes()), minutes: 60 }
}
export function interval(slot) {
  const start = new Date(slot.date + 'T' + slot.time + ':00')
  const end = new Date(+start + slot.minutes * 60000)
  return { start, end }
}
export function schedule(date) {
  const from = new Date(date + 'T00:00:00'),
    to = new Date(from)
  to.setDate(to.getDate() + 2)
  return '/rooms?' + new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })
}
export const overlaps = (busy, { start, end }) =>
  busy.some((b) => new Date(b.start) < end && new Date(b.end) > start)
export const span = ({ start, end }) =>
  time(start) + ' – ' + time(end) + (day(new Date(end)) !== day(new Date(start)) ? ' (+1 day)' : '')
export const facilities = {
  Display: Monitor,
  Whiteboard: Presentation,
  'Video call': Video,
  Projector: Projector,
  Speakerphone: Mic,
}
export function Brand() {
  return (
    <div className="brand">
      <img width="36" alt="" src="/mark.svg" />
      Roomly
    </div>
  )
}
export function ErrorLine({ error }) {
  return error ? (
    <div className="warning" role="alert">
      <AlertCircle size={17} />
      {error}
    </div>
  ) : null
}
export function Photo({ room }) {
  const [failed, set] = useState('')
  return room.image && failed !== room.image ? (
    <img
      className="room-image"
      alt={room.name || room.room}
      src={room.image}
      onError={() => set(room.image)}
    />
  ) : (
    <div className="blank-photo">
      <DoorOpen size={36} />
      <span>{room.image ? 'Photo unavailable' : 'No photo'}</span>
    </div>
  )
}
export function RoomInfo({ room }) {
  return (
    <div className="meta">
      <span>
        <MapPin />
        {room.location}
      </span>
      <span>
        <Users />
        {room.capacity} seats
      </span>
    </div>
  )
}
export function Amenities({ room }) {
  return (
    <div className="amenities">
      {room.amenities.map((item) => {
        const Icon = facilities[item] || Monitor
        return (
          <span key={item}>
            <Icon />
            {item}
          </span>
        )
      })}
    </div>
  )
}
export function Modal({ children, close, busy = false, small = false }) {
  const ref = useRef(null)
  useEffect(() => {
    const element = ref.current
    element.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      element.close()
      document.body.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      aria-labelledby="dialog-title"
      className={small ? 'small' : ''}
      ref={ref}
      onClick={(e) => {
        if (e.target === ref.current && !busy) close()
      }}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="modal-content">
        <button className="icon close" disabled={busy} type="button" aria-label="Close" onClick={close}>
          <X size={19} />
        </button>
        {children}
      </div>
    </dialog>
  )
}
export function Field({ Icon, label, text, children }) {
  return (
    <label className="picker">
      <Icon className="field-icon" size={20} />
      <span className="value">
        <small>{label}</small>
        <strong>{text}</strong>
      </span>
      <ChevronDown size={16} />
      {children}
    </label>
  )
}
export function SlotFields({ slot, update }) {
  const { date, time: clock, minutes } = slot
  const today = new Date(),
    limit = new Date(+today + 365 * 86400000)
  const times = Array.from({ length: 96 }, (_, i) => pad(Math.floor(i / 4)) + ':' + pad((i % 4) * 15))
  return (
    <>
      <Field Icon={CalendarDays} label="Date" text={formatDate(date + 'T12:00:00')}>
        <input
          aria-label="Date"
          type="date"
          min={day(today)}
          max={day(limit)}
          value={date}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker()
            } catch {}
          }}
          onChange={(e) => {
            const d = e.target.value
            if (!d || d < day(today) || d > day(limit)) return
            const next = { ...slot, date: d }
            if (interval(next).start <= new Date()) {
              const available = times.find((time) => interval({ ...next, time }).start > new Date())
              if (available) next.time = available
            }
            update(next)
          }}
        />
      </Field>
      <Field Icon={Clock3} label="Start time" text={time(interval(slot).start)}>
        <select
          aria-label="Start time"
          value={clock}
          onChange={(e) => update({ ...slot, time: e.target.value })}
        >
          {times.map((v) => {
            const start = new Date(date + 'T' + v)
            return (
              <option key={v} value={v} disabled={start <= today}>
                {time(start)}
              </option>
            )
          })}
        </select>
      </Field>
      <Field Icon={Hourglass} label="Duration" text={duration(minutes)}>
        <select
          aria-label="Duration"
          value={minutes}
          onChange={(e) => update({ ...slot, minutes: +e.target.value })}
        >
          {[15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 420, 480].map((n) => (
            <option key={n} value={n}>
              {duration(n)}
            </option>
          ))}
        </select>
      </Field>
    </>
  )
}
function duration(n) {
  if (n < 60) return n + ' min'
  return Math.floor(n / 60) + (n >= 120 ? ' hours' : ' hour') + (n % 60 ? ' ' + (n % 60) + ' min' : '')
}

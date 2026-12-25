import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
  UserRound,
  LogOut,
  LayoutGrid,
  CalendarDays,
  Settings2,
  ChevronDown,
  CheckCircle2,
  LoaderCircle,
  MapPin,
} from 'lucide-react'
import { api, Brand, ErrorLine } from './shared'
import { Browse, Bookings } from './rooms'
import { Admin } from './admin'
import './style.css'

function Login({ demo, done, notice }) {
  const [show, setShow] = useState(false)
  const [error, setError] = useState(notice)
  const [busy, setBusy] = useState(false)
  async function signIn(details) {
    setBusy(true)
    setError('')
    try {
      done(await api('/login', 'POST', details))
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  const quick = (name) => signIn({ email: name + '@roomly.test', password: 'Roomly-demo-24' })
  return (
    <main className="login">
      <section className="sign-side">
        <Brand />
        <div className="sign-card">
          <h1>Welcome back</h1>
          <p>Sign in to find and book a meeting room.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              signIn(Object.fromEntries(new FormData(e.currentTarget)))
            }}
          >
            <label className="input">
              Work email
              <input
                name="email"
                type="email"
                autoComplete="username"
                placeholder="you@company.com"
                required
                maxLength={190}
              />
            </label>
            <label className="input">
              Password
              <div className="password">
                <input
                  name="password"
                  type={show ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  maxLength={128}
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
              </div>
            </label>
            <ErrorLine error={error} />
            <button className="primary wide" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
              <ArrowRight size={18} />
            </button>
          </form>
          {demo && (
            <>
              <div className="divider">Local demo</div>
              <div className="quick">
                <button disabled={busy} onClick={() => quick('alex')}>
                  <UserRound />
                  Employee
                </button>
                <button disabled={busy} onClick={() => quick('admin')}>
                  <ShieldCheck />
                  Admin
                </button>
              </div>
            </>
          )}
        </div>
        <div className="footnote">Roomly &nbsp; / &nbsp; Workplace reservations</div>
      </section>
      <section className="cover" aria-label="Meeting room interior">
        <div className="cover-copy">
          <div>
            <MapPin size={17} /> Kuala Lumpur
          </div>
          <h2>
            Space to
            <br />
            come together.
          </h2>
        </div>
      </section>
    </main>
  )
}

function Dashboard({ user, logout }) {
  const [page, go] = useState(user.role === 'admin' ? 'manage' : 'rooms')
  const [menu, setMenu] = useState(false)
  const [toast, notify] = useState('')
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => notify(''), 4400)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    const close = () => setMenu(false)
    const key = (e) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('click', close)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', key)
    }
  }, [])
  const pages = [
    ['rooms', 'Find a room', LayoutGrid],
    ['bookings', 'My bookings', CalendarDays],
  ]
  if (user.role === 'admin') pages.push(['manage', 'Manage rooms', Settings2])
  const props = { notify, go }
  return (
    <>
      <header>
        <div className="shell navbar">
          <Brand />
          <nav>
            {pages.map(([key, text, Icon]) => (
              <button key={key} aria-current={page === key ? 'page' : undefined} onClick={() => go(key)}>
                <Icon />
                {text}
              </button>
            ))}
          </nav>
          <div className="account">
            <button
              className="profile"
              aria-expanded={menu}
              aria-label="Account menu"
              onClick={(e) => {
                e.stopPropagation()
                setMenu(!menu)
              }}
            >
              <span className="avatar">
                {user.name
                  .split(' ')
                  .slice(0, 2)
                  .map((s) => s[0])
                  .join('')
                  .toUpperCase()}
              </span>
              <span className="profile-name">{user.name}</span>
              <ChevronDown size={16} />
            </button>
            {menu && (
              <div className="menu">
                <strong>{user.name}</strong>
                <span>{user.email}</span>
                <small>{user.role}</small>
                <button onClick={logout}>
                  <LogOut size={17} />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="shell workspace">
        {page === 'rooms' ? (
          <Browse {...props} />
        ) : page === 'bookings' ? (
          <Bookings {...props} />
        ) : (
          <Admin {...props} />
        )}
      </main>
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={19} />
          {toast}
        </div>
      )}
    </>
  )
}
function App() {
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api('/session')
      .then(setSession)
      .catch((e) => setError(e.message))
    const expired = () =>
      setSession((old) => ({ ...old, user: null, notice: 'Your session expired. Please sign in again.' }))
    window.addEventListener('expired', expired)
    return () => window.removeEventListener('expired', expired)
  }, [])
  if (error)
    return (
      <div className="empty">
        <ErrorLine error={error} />
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    )
  if (!session)
    return (
      <div className="empty">
        <LoaderCircle className="spin" />
        Opening Roomly…
      </div>
    )
  async function logout() {
    try {
      await api('/logout', 'POST')
      setSession({ demo: session.demo, user: null })
    } catch (e) {
      setError(e.message)
    }
  }
  return session.user ? (
    <Dashboard user={session.user} logout={logout} />
  ) : (
    <Login {...session} done={(user) => setSession({ ...session, user })} />
  )
}
createRoot(document.getElementById('root')).render(<App />)

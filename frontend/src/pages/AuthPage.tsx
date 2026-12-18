import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowRight, Check, Eye, EyeOff, Loader2, X } from 'lucide-react'
import { emailError, nameError, passwordChecks, passwordError, passwordStrength, useAuth } from '../lib/auth'
import { cn } from '../lib/utils'

type Mode = 'signin' | 'signup'

const STRENGTH = ['', 'Weak', 'Fair', 'Good', 'Strong']
const STRENGTH_COLOR = ['bg-slate-200', 'bg-red-500', 'bg-amber-500', 'bg-lime-500', 'bg-emerald-600']

function Field({ id, label, error, children, aside }: {
  id: string; label: string; error?: string | null; children: React.ReactNode; aside?: React.ReactNode
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor={id} className="text-[13px] font-medium text-neutral-800">{label}</label>
        {aside}
      </div>
      {children}
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs text-red-600">
          <AlertCircle className="mt-px size-3.5 shrink-0" />{error}
        </p>
      )}
    </div>
  )
}

const inputCls = (bad: boolean) => cn(
  'h-11 w-full rounded-xl border bg-white px-3.5 text-[15px] text-neutral-900 placeholder:text-neutral-400 transition',
  'focus:outline-none focus:ring-4',
  bad ? 'border-red-400 focus:border-red-500 focus:ring-red-500/10' : 'border-neutral-300 focus:border-neutral-900 focus:ring-neutral-900/5',
)

export default function AuthPage({ mode }: { mode: Mode }) {
  const { login, signup, google } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const from = (loc.state as { from?: string } | null)?.from ?? '/'

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [agree, setAgree] = useState(false)
  const [showPw, setShowPw] = useState(false)
  const [caps, setCaps] = useState(false)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [serverErr, setServerErr] = useState<string | null>(null)
  const firstRef = useRef<HTMLInputElement>(null)

  const isUp = mode === 'signup'

  useEffect(() => {
    setTouched({}); setSubmitted(false); setServerErr(null); setPw(''); setPw2('')
    firstRef.current?.focus()
  }, [mode])

  const errs = {
    name: isUp ? nameError(name) : null,
    email: emailError(email),
    pw: isUp ? passwordError(pw, email) : (pw ? null : 'Enter your password.'),
    pw2: isUp ? (!pw2 ? 'Confirm your password.' : pw2 !== pw ? "Passwords don't match." : null) : null,
    agree: isUp && !agree ? 'Please accept the terms to continue.' : null,
  }
  const show = (k: keyof typeof errs) => (submitted || touched[k]) ? errs[k] : null
  // an empty field only complains after a submit attempt, not just for losing focus
  const vals: Record<string, string> = { name, email, pw, pw2 }
  const blur = (k: string) => () => { if (vals[k]) setTouched((t) => ({ ...t, [k]: true })) }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.('CapsLock') ?? false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSubmitted(true)
    setServerErr(null)
    if (Object.values(errs).some(Boolean)) {
      const first = (['name', 'email', 'pw', 'pw2'] as const).find((k) => errs[k])
      if (first) document.getElementById(`f-${first}`)?.focus()
      return
    }
    setBusy(true)
    try {
      if (isUp) await signup(name, email, pw)
      else await login(email, pw)
      nav(from, { replace: true })
    } catch (err) {
      setServerErr(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  async function withGoogle() {
    setServerErr(null)
    setBusy(true)
    try {
      await google()
      nav(from, { replace: true })
    } catch (err) {
      setServerErr(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const strength = passwordStrength(pw)

  return (
    <div className="flex min-h-full flex-col bg-white lg:flex-row">
      {/* left: brand panel */}
      <aside className="relative flex min-h-[220px] items-center justify-center overflow-hidden bg-black px-8 py-10 text-white lg:min-h-screen lg:w-1/2 lg:px-14 lg:py-14">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.18]"
          style={{ background: 'radial-gradient(60% 50% at 30% 20%, #ffffff 0%, transparent 60%)' }} />
        <svg aria-hidden viewBox="0 0 800 200" className="pointer-events-none absolute left-0 top-0 h-40 w-full rotate-180 opacity-[0.12] lg:h-64" preserveAspectRatio="none">
          <path d="M0 200 L120 90 L190 140 L300 40 L410 130 L500 70 L610 150 L700 60 L800 120 L800 200 Z" fill="#fff" />
        </svg>
        <div className="relative mx-auto flex flex-col items-center text-center">
          <p className="text-xs font-medium uppercase tracking-[0.3em] text-neutral-400">Trip planner for Pakistan</p>
          <h1 className="mt-3 text-6xl font-semibold tracking-tight sm:text-7xl lg:text-8xl">Musafir</h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-neutral-400">
            Tell it where you want to go. An AI agent checks the roads, the weather and your budget, then plans every day.
          </p>
        </div>
      </aside>

      {/* right: form */}
      <main className="flex flex-1 items-center justify-center px-6 py-12 lg:w-1/2">
        <div className="w-full max-w-[380px]">
          <h2 className="text-[28px] font-semibold tracking-tight text-neutral-900">
            {isUp ? 'Create your account' : 'Sign in'}
          </h2>
          <p className="mt-1.5 text-sm text-neutral-500">
            {isUp ? 'Already have one? ' : 'New to Musafir? '}
            <Link to={isUp ? '/signin' : '/signup'} state={loc.state} className="font-medium text-neutral-900 underline-offset-4 hover:underline">
              {isUp ? 'Sign in' : 'Create an account'}
            </Link>
          </p>

          {serverErr && (
            <div role="alert" className="mt-6 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{serverErr}</span>
            </div>
          )}

          <button type="button" onClick={withGoogle} disabled={busy}
            className="mt-7 flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-neutral-300 bg-white text-[15px] font-medium text-neutral-900 transition hover:bg-neutral-50 disabled:opacity-60">
            <svg aria-hidden viewBox="0 0 48 48" className="size-5">
              <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
              <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
              <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
            </svg>
            Continue with Google
          </button>
          <div className="my-5 flex items-center gap-3 text-xs text-neutral-400">
            <span className="h-px flex-1 bg-neutral-200" />or use your email<span className="h-px flex-1 bg-neutral-200" />
          </div>

          <form noValidate onSubmit={submit} className="space-y-4">
            {isUp && (
              <Field id="f-name" label="Full name" error={show('name')}>
                <input id="f-name" ref={firstRef} autoComplete="name" maxLength={60} value={name}
                  onChange={(e) => setName(e.target.value)} onBlur={blur('name')}
                  aria-invalid={!!show('name')} aria-describedby={show('name') ? 'f-name-err' : undefined}
                  className={inputCls(!!show('name'))} placeholder="Ayesha Khan" />
              </Field>
            )}

            <Field id="f-email" label="Email" error={show('email')}>
              <input id="f-email" ref={isUp ? undefined : firstRef} type="email" inputMode="email" autoComplete="email"
                autoCapitalize="none" spellCheck={false} maxLength={254} value={email}
                onChange={(e) => setEmail(e.target.value.replace(/\s/g, ''))} onBlur={blur('email')}
                aria-invalid={!!show('email')} aria-describedby={show('email') ? 'f-email-err' : undefined}
                className={inputCls(!!show('email'))} placeholder="name@example.com" />
            </Field>

            <Field id="f-pw" label="Password" error={show('pw')}
              aside={caps ? <span className="text-xs font-medium text-amber-600">Caps Lock is on</span> : null}>
              <div className="relative">
                <input id="f-pw" type={showPw ? 'text' : 'password'} autoComplete={isUp ? 'new-password' : 'current-password'}
                  maxLength={128} value={pw} onChange={(e) => setPw(e.target.value)} onBlur={blur('pw')}
                  onKeyUp={onKey} onKeyDown={onKey}
                  aria-invalid={!!show('pw')} aria-describedby={show('pw') ? 'f-pw-err' : undefined}
                  className={cn(inputCls(!!show('pw')), 'pr-11')} placeholder={isUp ? 'At least 8 characters' : 'Your password'} />
                <button type="button" onClick={() => setShowPw((s) => !s)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-neutral-400 hover:text-neutral-700">
                  {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {isUp && pw && (
                <div className="mt-2.5">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className={cn('h-1 flex-1 rounded-full transition-colors', i <= strength ? STRENGTH_COLOR[strength] : 'bg-neutral-200')} />
                    ))}
                  </div>
                  <p className="mt-1 text-xs text-neutral-500">Strength: <span className="font-medium text-neutral-700">{STRENGTH[strength] || 'Too short'}</span></p>
                  <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {passwordChecks(pw).map((c) => (
                      <li key={c.label} className={cn('flex items-center gap-1.5 text-xs', c.ok ? 'text-emerald-700' : 'text-neutral-500')}>
                        {c.ok ? <Check className="size-3.5" /> : <X className="size-3.5" />}{c.label}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Field>

            {isUp && (
              <Field id="f-pw2" label="Confirm password" error={show('pw2')}>
                <input id="f-pw2" type={showPw ? 'text' : 'password'} autoComplete="new-password" maxLength={128}
                  value={pw2} onChange={(e) => setPw2(e.target.value)} onBlur={blur('pw2')}
                  onPaste={(e) => e.preventDefault()}
                  aria-invalid={!!show('pw2')} aria-describedby={show('pw2') ? 'f-pw2-err' : undefined}
                  className={inputCls(!!show('pw2'))} placeholder="Type it again" />
              </Field>
            )}

            {isUp && (
              <div>
                <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-neutral-600">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-neutral-300 accent-black" />
                  <span>I understand Musafir gives cost estimates only and never books or takes payments.</span>
                </label>
                {show('agree') && <p role="alert" className="mt-1.5 text-xs text-red-600">{errs.agree}</p>}
              </div>
            )}

            <button type="submit" disabled={busy}
              className="group mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-black text-[15px] font-medium text-white transition hover:bg-neutral-800 disabled:opacity-60">
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {busy ? (isUp ? 'Creating account' : 'Signing in') : (isUp ? 'Create account' : 'Continue')}
              {!busy && <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />}
            </button>
          </form>

          <p className="mt-8 text-center text-xs leading-relaxed text-neutral-400">
            Sign in is handled by Firebase. Your password is never stored by Musafir.
          </p>
        </div>
      </main>
    </div>
  )
}

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { ApiError } from './api'

export interface Account {
  user_id: string
  email: string
  name: string
  created_at: string
}

const TOKEN_KEY = 'musafir.token'

export const getToken = () => localStorage.getItem(TOKEN_KEY)

async function authReq<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    const token = getToken()
    res = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new ApiError(0, "Can't reach the server. Make sure the backend is running.")
  }
  if (!res.ok) {
    let msg = res.statusText
    try {
      const body = await res.json()
      msg = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail ?? body)
    } catch { /* keep statusText */ }
    throw new ApiError(res.status, msg)
  }
  return res.json() as Promise<T>
}

// ---- client-side checks (the server runs the same rules again) ----

const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$/
const NAME_RE = /^[A-Za-z][A-Za-z .'-]{1,59}$/
const COMMON = new Set(['password', 'password1', '12345678', '123456789', 'qwerty123', 'iloveyou', '11111111',
  'abc12345', 'pakistan', 'pakistan1', 'password123', 'musafir1'])

export function emailError(v: string): string | null {
  const e = v.trim()
  if (!e) return 'Enter your email address.'
  if (e.length > 254 || !EMAIL_RE.test(e) || e.includes('..')) return 'Enter a valid email address, like name@example.com.'
  return null
}

export function nameError(v: string): string | null {
  const n = v.trim().replace(/\s+/g, ' ')
  if (!n) return 'Enter your name.'
  if (!NAME_RE.test(n)) return "Name must be 2 to 60 letters (spaces, . ' - allowed)."
  return null
}

export interface PwCheck { label: string; ok: boolean }

export function passwordChecks(pw: string): PwCheck[] {
  return [
    { label: 'At least 8 characters', ok: pw.length >= 8 && pw.length <= 128 },
    { label: 'A letter and a number', ok: /[A-Za-z]/.test(pw) && /\d/.test(pw) },
    { label: 'No spaces at the start or end', ok: pw.length > 0 && pw === pw.trim() },
    { label: 'Not a common password', ok: pw.length > 0 && !COMMON.has(pw.toLowerCase()) },
  ]
}

export function passwordError(pw: string, email = ''): string | null {
  if (!pw) return 'Enter a password.'
  const failed = passwordChecks(pw).find((c) => !c.ok)
  if (failed) return `Password: ${failed.label.toLowerCase()}.`
  const local = email.split('@')[0]?.toLowerCase() ?? ''
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return "Password can't contain your email name."
  return null
}

export function passwordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  if (!pw) return 0
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++
  return Math.min(4, s) as 0 | 1 | 2 | 3 | 4
}

// ---- context ----

interface AuthCtx {
  user: Account | null
  ready: boolean
  login: (email: string, password: string) => Promise<void>
  signup: (name: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Account | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!getToken()) { setReady(true); return }
    authReq<Account>('/api/auth/me')
      .then(setUser)
      .catch((e) => { if (e instanceof ApiError && e.status === 401) localStorage.removeItem(TOKEN_KEY) })
      .finally(() => setReady(true))
  }, [])

  const finish = (r: { token: string; user: Account }) => {
    localStorage.setItem(TOKEN_KEY, r.token)
    setUser(r.user)
  }

  const login = useCallback(async (email: string, password: string) => {
    finish(await authReq('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) }))
  }, [])

  const signup = useCallback(async (name: string, email: string, password: string) => {
    finish(await authReq('/api/auth/signup', {
      method: 'POST', body: JSON.stringify({ name: name.trim().replace(/\s+/g, ' '), email: email.trim(), password }),
    }))
  }, [])

  const logout = useCallback(async () => {
    try { await authReq('/api/auth/logout', { method: 'POST' }) } catch { /* sign out locally anyway */ }
    localStorage.removeItem(TOKEN_KEY)
    setUser(null)
  }, [])

  return <Ctx.Provider value={{ user, ready, login, signup, logout }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth outside AuthProvider')
  return c
}

export { authReq }

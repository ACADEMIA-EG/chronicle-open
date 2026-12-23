/**
 * All API calls go to same-origin /api:
 *  - dev:  Vite proxies /api → Core Engine (vite.config.ts), adding the key from .env.local
 *  - prod: server.js proxies /api → Core Engine, adding the key server-side
 * The API key is never part of the browser bundle.
 */

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const LOGIN_BOUNCE_KEY = 'chronos.loginBounce'

/** The session cookie expired (or was never set): go to the sign-in page, at most once per 10 s to avoid loops. */
function bounceToLogin() {
  if (location.pathname.startsWith('/login')) return
  try {
    const last = Number(sessionStorage.getItem(LOGIN_BOUNCE_KEY) ?? 0)
    if (Date.now() - last < 10_000) return
    sessionStorage.setItem(LOGIN_BOUNCE_KEY, String(Date.now()))
  } catch { /* private mode: still bounce once per page load */ }
  location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`)
}

const TIMEOUT_MS = 20_000
const SLOW_TIMEOUT_MS = 65_000 // a written answer from the language model
const giveUp = (ms: number, signal?: AbortSignal | null) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms))

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(path, { ...init, signal: giveUp(init.method === 'POST' ? SLOW_TIMEOUT_MS : TIMEOUT_MS, init.signal) })
  if (res.status === 401) bounceToLogin()
  return res
}

/** Fetch JSON; throws ApiError carrying the server's `detail` on non-2xx. */
export async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init)
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const detail = body && typeof body === 'object' && 'detail' in body ? String(body.detail) : `HTTP ${res.status}`
    throw new ApiError(res.status, detail)
  }
  return body as T
}


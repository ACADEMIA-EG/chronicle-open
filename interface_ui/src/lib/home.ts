/**
 * "Home": the visitor's own location, used to show the weather and the satellite passes where they are.
 * It lives only in this browser (localStorage) for 30 days, then it is forgotten; it is rounded to ~1 km, and is sent to the server only for those two lookups,
 * which use it for that request and store nothing.
 */
const KEY = 'chronos.home'

/** Home is remembered for this long, then forgotten (setting it again starts a new 30 days). */
export const HOME_DAYS = 30
const DAY_MS = 24 * 3600 * 1000

export interface Home { lat: number; lon: number; /** When it was saved (ms since 1970); older saves without it are dated from their first read. */ savedAt?: number }

export const homeExpiresAt = (h: Home): number => (h.savedAt ?? Date.now()) + HOME_DAYS * DAY_MS
export const homeExpired = (h: Home, now = Date.now()): boolean => h.savedAt != null && now >= homeExpiresAt(h)
/** "Saved until 9 Nov", for the card. */
export const homeUntilText = (h: Home): string => new Date(homeExpiresAt(h)).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

export function loadHome(now = Date.now()): Home | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Home | null
    if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) return null
    if (homeExpired(v, now)) { localStorage.removeItem(KEY); return null }
    if (v.savedAt == null) { v.savedAt = now; localStorage.setItem(KEY, JSON.stringify(v)) } // a Home saved before expiry existed starts its 30 days now
    return v
  } catch {
    return null
  }
}

export function saveHome(h: Home | null): void {
  try {
    if (h) localStorage.setItem(KEY, JSON.stringify({ ...h, savedAt: Date.now() }))
    else localStorage.removeItem(KEY)
  } catch { /* private mode: Home just won't be remembered */ }
}

/** Ask the browser for the current position (the user is prompted). Resolves to a ~1 km-rounded point, or rejects with a readable reason. */
export function locate(): Promise<Home> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This browser cannot share a location.'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100 }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED
        ? 'Location is blocked for this site. Allow it in your browser\'s site settings (on Android: Settings → Apps → your browser → Permissions → Location, and the lock icon by the address), then try again.'
        : 'Could not get your location. Check that location is switched on, then try again.')),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 },
    )
  })
}

/** Temperature → colour for the weather dots (cold blue … hot red). */
export function tempColor(t: number | null): string {
  if (t == null) return '#888'
  return t < -10 ? '#6aa8ff' : t < 5 ? '#4fd1ff' : t < 15 ? '#5ee6b0' : t < 25 ? '#f5e663' : t < 35 ? '#ffa94d' : '#ff5a4d'
}

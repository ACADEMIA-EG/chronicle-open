import { useCallback, useSyncExternalStore } from 'react'

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((cb: () => void) => {
    const mql = window.matchMedia(query)
    mql.addEventListener('change', cb)
    return () => mql.removeEventListener('change', cb)
  }, [query])
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false)
}

/** Phone layout: one viewport at a time with a bottom tab bar. Keep in sync with index.css. */
export const PHONE_QUERY = '(max-width: 743px), (max-height: 500px) and (pointer: coarse)'

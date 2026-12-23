import { useContext, useEffect, useRef } from 'react'
import { PanelActiveContext, RefreshContext } from '../lib/refresh'

/**
 * Run `fn` now and every `intervalMs` while the page is visible.
 * Pauses in background tabs / locked phones (and while its phone bottom sheet is closed) and refreshes immediately on return.
 * Changing `resetKey` restarts the cycle with an immediate run (e.g. a filter changed).
 */
export function usePolling(
  fn: (signal: AbortSignal) => void | Promise<void>,
  intervalMs: number,
  enabled = true,
  resetKey?: unknown,
) {
  const fnRef = useRef(fn)
  const refreshNonce = useContext(RefreshContext)
  const panelActive = useContext(PanelActiveContext)
  const on = enabled && panelActive
  useEffect(() => {
    fnRef.current = fn
  })

  useEffect(() => {
    if (!on) return
    let timer: number | undefined
    let ctrl: AbortController | undefined

    let busy = false
    // A tick that finds the last request still on its way skips its turn: cancelling and asking again would never finish on a slow connection.
    const run = () => {
      if (busy) return
      const mine = new AbortController()
      ctrl = mine
      busy = true
      Promise.resolve(fnRef.current(mine.signal)).catch(() => {}).finally(() => { busy = false })
    }
    const start = () => {
      if (timer !== undefined) return
      run()
      timer = window.setInterval(run, intervalMs)
    }
    const stop = () => {
      window.clearInterval(timer)
      timer = undefined
    }
    const onVisibility = () => (document.hidden ? stop() : start())

    if (!document.hidden) start()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', run)
    return () => {
      stop()
      ctrl?.abort()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', run)
    }
  }, [intervalMs, on, resetKey, refreshNonce])
}

/**
 * iPhone home-screen apps can end up with a layout viewport ~60px shorter than the screen (the size of the status bar): a pinned app then
 * stops above the bottom edge and nothing is painted under the tab bar. WebKit recomputes the viewport when a full-height element is
 * hidden and shown again (the documented workaround), so that is done on launch, on coming back to the app and after the keyboard closes,
 * only when the viewport really is short, and at most every couple of seconds.
 *
 * `?viewport=1` shows the numbers behind the layout on screen (inner/screen/visual size, safe-area insets, whether it runs as a home-screen
 * app), so a report from a real phone says exactly what the browser claims instead of a guess.
 */
export const isIphone = () => /iPhone|iPod/.test(navigator.userAgent)
const isStandalone = () => (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches

export function showViewportDebug(): void {
  if (!new URLSearchParams(window.location.search).has('viewport')) return
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  const box = document.createElement('pre')
  box.style.cssText = 'position:fixed;left:6px;top:50%;z-index:99999;margin:0;padding:8px;font:11px/1.4 ui-monospace,monospace;color:#0f0;background:rgba(0,0,0,.85);border:1px solid #0f0;pointer-events:none;white-space:pre'
  document.body.append(probe, box)
  const paint = () => {
    const cs = getComputedStyle(probe)
    const vv = window.visualViewport
    const nav = document.querySelector('.mobile-tab-nav')?.getBoundingClientRect()
    box.textContent = [
      `inner      ${window.innerWidth} x ${window.innerHeight}`,
      `screen     ${window.screen.width} x ${window.screen.height}`,
      `visual     ${vv ? `${Math.round(vv.width)} x ${Math.round(vv.height)}` : 'n/a'}`,
      `html       ${document.documentElement.clientHeight}`,
      `safe t/b   ${cs.paddingTop} / ${cs.paddingBottom}`,
      `standalone ${isStandalone()}   iphone ${isIphone()}`,
      `tab bar    ${nav ? `${Math.round(nav.top)} to ${Math.round(nav.bottom)}` : 'n/a'}`,
    ].join('\n')
  }
  paint()
  window.addEventListener('resize', paint)
  window.setInterval(paint, 1000)
}

/** The screen's height in the current orientation (CSS pixels). */
function screenHeight(): number {
  const portrait = window.matchMedia('(orientation: portrait)').matches
  return portrait ? Math.max(window.screen.width, window.screen.height) : Math.min(window.screen.width, window.screen.height)
}

/** True when the layout height is clearly (more than 20px) shorter than the screen. */
export const viewportIsShort = (innerHeight: number, screenH: number): boolean => screenH - innerHeight > 20

export function keepViewportFull(): void {
  if (!isIphone() || !isStandalone()) return
  let last = 0
  const nudge = () => {
    if (!viewportIsShort(window.innerHeight, screenHeight()) || Date.now() - last < 2000) return
    last = Date.now()
    const el = document.querySelector<HTMLElement>('.oracle-root, .ws')
    if (!el) return
    el.style.display = 'none'
    void el.offsetHeight            // a synchronous reflow with nothing painted in between: WebKit re-measures the viewport
    el.style.display = ''
  }
  for (const ms of [300, 1200, 3000]) window.setTimeout(nudge, ms)
  window.addEventListener('pageshow', () => window.setTimeout(nudge, 100))
  window.addEventListener('orientationchange', () => window.setTimeout(nudge, 400))
  document.addEventListener('visibilitychange', () => { if (!document.hidden) window.setTimeout(nudge, 100) })
  document.addEventListener('focusout', () => window.setTimeout(nudge, 140))   // after the keyboard closes
  window.addEventListener('resize', () => window.setTimeout(nudge, 200))
}

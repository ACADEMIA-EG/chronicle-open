/** Service worker lifecycle: offer reload when a new version is deployed. */
import { useRegisterSW } from 'virtual:pwa-register/react'

const UPDATE_CHECK_MS = 30 * 60 * 1000
let updateTimer: number | undefined // one timer per page, however many times registration re-fires

export default function UpdateToast() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (reg) {
        window.clearInterval(updateTimer)
        updateTimer = window.setInterval(() => { void reg.update() }, UPDATE_CHECK_MS)
      }
    },
  })

  if (!needRefresh) return null
  return (
    <div className="toast" role="status">
      <span>New version available.</span>
      <button className="btn btn--primary" onClick={() => updateServiceWorker(true)}>Reload</button>
      <button className="icon-btn" onClick={() => setNeedRefresh(false)} aria-label="Dismiss">✕</button>
    </div>
  )
}

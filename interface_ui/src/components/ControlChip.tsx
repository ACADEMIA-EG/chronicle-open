/** Small controls that show an icon (and the name too, if the person chose that in Settings). The name is always the tooltip and the accessible name. */
import type { ReactNode } from 'react'
import { useControlLabels } from '../lib/prefs'
import { cycleOrbitSpeed, ORBIT_SPEED_LABEL, useOrbitSpeed } from '../lib/orbitClock'
import { SCENES } from '../lib/scenes'
import type { EpochId } from '../state'

export function ControlChip({ icon, label, pressed, onClick, title, className = '', disabled }: {
  icon: ReactNode; label: string; pressed?: boolean; onClick: () => void; title?: string; className?: string; disabled?: boolean
}) {
  const text = useControlLabels() === 'text'
  return (
    <button type="button" className={`chip${text ? '' : ' chip--icon'} ${className}`} aria-pressed={pressed} aria-label={text ? undefined : label} title={title ?? label} disabled={disabled} onClick={onClick}>
      <span className="chip__icon" aria-hidden="true">{icon}</span>
      {text && <span>{label}</span>}
    </button>
  )
}

const PATHS: Record<EpochId, ReactNode> = {
  // the Sun with a planet on its orbit
  CURRENT: <><circle cx="12" cy="12" r="2.6" fill="currentColor" /><ellipse cx="12" cy="12" rx="9" ry="4.2" fill="none" stroke="currentColor" strokeWidth="1.5" transform="rotate(-20 12 12)" /><circle cx="19" cy="9" r="1.5" fill="currentColor" /></>,
  // a globe
  HARDWARE: <><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><ellipse cx="12" cy="12" rx="3.6" ry="8.5" fill="none" stroke="currentColor" strokeWidth="1.3" /><path d="M3.8 9.5h16.4M3.8 14.5h16.4" stroke="currentColor" strokeWidth="1.2" /></>,
  // a satellite on an orbit arc
  VALIDATION: <><path d="M3 18a11 11 0 0 1 18-8" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="2 2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" transform="rotate(45 12 12)" fill="currentColor" /><path d="M5.5 5.5 8 8M16 16l2.5 2.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></>,
  // a crescent moon and a star
  ANCIENT: <><path d="M15.5 4.2A8 8 0 1 0 19.8 15 6.6 6.6 0 0 1 15.5 4.2Z" fill="currentColor" /><path d="m19 4 .7 1.6 1.6.7-1.6.7L19 8.6l-.7-1.6-1.6-.7 1.6-.7Z" fill="currentColor" /></>,
  // the void: a point with a faint ring where everything begins
  PRIMORDIAL: <><circle cx="12" cy="12" r="1.8" fill="currentColor" /><circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeDasharray="1.5 2.5" /><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="1 4" /></>,
}

/** One icon per scene; tap to switch. Used on the home scene and in the workspace. */
export function SceneSwitcher({ epoch, onChange, className = '' }: { epoch: EpochId; onChange: (e: EpochId) => void; className?: string }) {
  const text = useControlLabels() === 'text'
  return (
    <div className={`scene-switch ${className}`} role="group" aria-label="Scene">
      {SCENES.map((s) => (
        <button key={s.id} type="button" className={`scene-btn${epoch === s.id ? ' is-on' : ''}`} aria-pressed={epoch === s.id} aria-label={s.label} title={`${s.label}: ${s.hint}`} onClick={() => onChange(s.id)}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">{PATHS[s.id]}</svg>
          {text && <span>{s.label}</span>}
        </button>
      ))}
    </div>
  )
}

const SPEED_ICON = { pause: '⏸', slow: '🐢', normal: '▷', fast: '⏩' } as const

/** How fast the planets and moons go round. Tap to step: paused, slow, normal, fast. */
export function SpeedChip() {
  const speed = useOrbitSpeed()
  return <ControlChip icon={SPEED_ICON[speed]} label={`Orbit speed: ${ORBIT_SPEED_LABEL[speed]}`} pressed={speed === 'pause'} onClick={cycleOrbitSpeed} title={`Orbit speed: ${ORBIT_SPEED_LABEL[speed]}. Tap to change (paused, slow, normal, fast)`} />
}

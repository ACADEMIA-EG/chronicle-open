/**
 * Viewport 1 — Temporal Position
 * The Universal Age slider from -13.8 billion years to Now, and epoch navigation.
 */

import { useMemo } from 'react'
import type { EpochId } from '../state'
import { EPOCH_INFO } from '../lib/epochInfo'

interface TemporalPositionProps {
  currentEpoch: EpochId
  universalAge: number
  onEpochChange: (epoch: EpochId) => void
  onAgeChange: (age: number) => void
}

const EPOCHS: Array<{ id: EpochId; label: string; color: string; range: string }> = [
  { id: 'PRIMORDIAL', label: 'I · Primordial', color: '#ff3333', range: '13.8 → 4.6 billion years ago' },
  { id: 'ANCIENT', label: 'II · Ancient', color: '#ff9d00', range: '5000 → 500 BCE' },
  { id: 'HARDWARE', label: 'III · Earth', color: '#ffffff', range: 'The living planet' },
  { id: 'CURRENT', label: 'IV · Current', color: '#0077c8', range: 'Now, live from space data' },
  { id: 'VALIDATION', label: 'V · Validation', color: '#00d26a', range: 'Checked against the sky' },
]

function describeAge(universalAge: number): string {
  const yearsAgo = 13.8e9 * (1 - universalAge)
  if (yearsAgo > 1e9) return `${(yearsAgo / 1e9).toFixed(2)}B years ago`
  if (yearsAgo > 1e6) return `${(yearsAgo / 1e6).toFixed(1)}M years ago`
  if (yearsAgo > 1e3) return `${(yearsAgo / 1e3).toFixed(0)}K years ago`
  if (yearsAgo > 1) return `${yearsAgo.toFixed(0)} years ago`
  return 'Present'
}

export default function TemporalPosition({ currentEpoch, universalAge, onEpochChange, onAgeChange }: TemporalPositionProps) {
  const ageLabel = useMemo(() => describeAge(universalAge), [universalAge])
  const epochLabel = EPOCHS.find((e) => e.id === currentEpoch)?.label ?? 'Unknown'

  return (
    <div className="temporal">
      <div>
        <div className="temporal__epoch-label">{epochLabel}</div>
        <div className="temporal__age">Position: <span>{ageLabel}</span></div>
        <div className="temporal__age temporal__age--sub">System Age: <span>13.8 billion years</span></div>
      </div>

      <div className="temporal__epochs" role="radiogroup" aria-label="Epoch">
        {EPOCHS.map((epoch) => {
          const active = currentEpoch === epoch.id
          return (
            <button
              key={epoch.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`temporal__epoch-item ${active ? 'temporal__epoch-item--active' : ''}`}
              style={{ '--epoch-color': epoch.color } as React.CSSProperties}
              onClick={() => onEpochChange(epoch.id)}
              title={`${EPOCH_INFO[epoch.id].short} ${EPOCH_INFO[epoch.id].shows}`}
            >
              <span className="temporal__epoch-name">{epoch.label}</span>
              <span className="temporal__epoch-range">{epoch.range}</span>
            </button>
          )
        })}
      </div>

      <div className="temporal__slider-container">
        <input
          type="range"
          className="temporal__slider"
          min={0}
          max={1}
          step={0.001}
          value={universalAge}
          aria-label="Universal age"
          aria-valuetext={ageLabel}
          onChange={(e) => onAgeChange(parseFloat(e.target.value))}
        />
        <div className="temporal__slider-labels" aria-hidden="true">
          <span>−13.8B</span>
          <span>−4.6B</span>
          <span>−5K</span>
          <span>NOW</span>
        </div>
      </div>
    </div>
  )
}

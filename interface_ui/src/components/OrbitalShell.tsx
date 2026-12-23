/**
 * Viewport 4 — Orbital Shell
 * Kinetic nodes in Earth's orbital shell, with live ISS telemetry.
 */

import { useState } from 'react'
import { apiJson } from '../config'
import { usePolling } from '../hooks/usePolling'
import type { RegistryNode, TelemetryStats } from '../types'
import { SHELL_COLOR, useOrbitalCatalog, type Shell } from '../lib/orbit'
import { searchSats } from '../lib/satsearch'

type Status = 'active' | 'tumbling'

const STATUS_COLOR: Record<Status, string> = {
  active: 'var(--epoch-green)',
  tumbling: 'var(--alert-red)',
}

const TYPE_LABEL: Record<string, string> = {
  signal_emitting_kinetic_node: 'SAT',
  KINETIC_ORBITAL: 'SAT',
  orphaned_kinetic_node: 'DEB',
  peripheral_device: 'MOON',
}

function formatAltitude(km: number): string {
  if (km < 1000) return `${km.toFixed(1)} km`
  if (km < 1_000_000) return `${(km / 1000).toFixed(0)}K km`
  return `${(km / 1_000_000).toFixed(2)}M km`
}

function formatFreq(mhz: number): string {
  return mhz < 1000 ? `${mhz} MHz` : `${(mhz / 1000).toFixed(1)} GHz`
}

export default function OrbitalShell({ onShowGlobe, onFlyToSat }: { onShowGlobe?: () => void; onFlyToSat?: (norad: number) => void }) {
  const catalog = useOrbitalCatalog(true)
  const [query, setQuery] = useState('')
  const matches = catalog?.ready ? searchSats(catalog.sats, query) : []
  const [nodes, setNodes] = useState<RegistryNode[]>([])
  const [stats, setStats] = useState<TelemetryStats | null>(null)

  usePolling(async (signal) => {
    const [orbital, s] = await Promise.all([
      apiJson<{ nodes: RegistryNode[] }>('/api/nodes/orbital', { signal }),
      apiJson<TelemetryStats>('/api/telemetry/stats', { signal }),
    ])
    setNodes(orbital.nodes)
    setStats(s)
  }, 10_000)

  const synced = stats?.iss_last_sync ? new Date(stats.iss_last_sync) : null

  return (
    <div className="orbital-info">
      <div className="orbital-info__counter">
        <div className="orbital-info__count">{catalog?.ready ? catalog.count.toLocaleString() : stats ? nodes.length : '—'}</div>
        <div className="orbital-info__count-label">Tracked Objects in Orbit</div>
      </div>

      {catalog?.ready && onFlyToSat && (
        <div className="orbital-info__search">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a satellite (name or NORAD number)"
            aria-label="Find a satellite" autoComplete="off" autoCapitalize="off" spellCheck={false}
            onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { onFlyToSat(matches[0].norad); setQuery('') } }} />
          {query.trim() !== '' && (
            <ul className="orbital-info__results" role="listbox" aria-label="Matching satellites">
              {matches.length === 0 && <li className="orbital-info__none">No satellite by that name in the catalogue.</li>}
              {matches.map((m) => (
                <li key={m.norad}>
                  <button type="button" role="option" aria-selected="false" onClick={() => { onFlyToSat(m.norad); setQuery('') }}>
                    <i style={{ background: SHELL_COLOR[m.shell] }} />
                    <span className="orbital-info__result-name">{m.name}</span>
                    <span className="orbital-info__result-meta">{m.shell} · ~{Math.round(m.altKm).toLocaleString()} km · fly to ›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {catalog?.ready && (
        <div className="orbital-info__shells" aria-label="Objects per orbital shell">
          {(Object.keys(SHELL_COLOR) as Shell[]).filter((s) => (catalog.shells[s] ?? 0) > 0).map((s) => (
            <span key={s} className="orbital-info__shell"><i style={{ background: SHELL_COLOR[s] }} />{s} <strong>{catalog.shells[s]}</strong></span>
          ))}
          {onShowGlobe && <button type="button" className="chip" onClick={onShowGlobe}>See them on the globe</button>}
        </div>
      )}
      {catalog && !catalog.ready && <div className="orbital-info__groups">Loading the orbital catalogue…</div>}

      {stats?.iss_velocity_kmh != null && (
        <div className="orbital-info__live" aria-label="ISS live telemetry">
          <div><span className="orbital-info__live-label">ISS ALT</span>{stats.iss_altitude_km?.toFixed(1)} km</div>
          <div><span className="orbital-info__live-label">VEL</span>{Math.round(stats.iss_velocity_kmh).toLocaleString()} km/h</div>
          {synced && <div><span className="orbital-info__live-label">SYNC</span>{synced.toISOString().slice(11, 19)}Z</div>}
        </div>
      )}

      <ul className="orbital-info__list">
        {nodes.map((node) => {
          const status: Status = node.node_type === 'orphaned_kinetic_node' ? 'tumbling' : 'active'
          const color = STATUS_COLOR[status]
          return (
            <li key={node.node_id} className="orbital-info__item">
              <span
                className="orbital-info__item-signal"
                style={{ background: color, boxShadow: `0 0 4px ${color}`, animationDuration: status === 'active' ? '2s' : '0.8s' }}
              />
              <div className="orbital-info__item-body">
                <div className="orbital-info__item-name">{node.name}</div>
                <div className="orbital-info__item-meta">
                  <span>{TYPE_LABEL[node.node_type] ?? 'OBJ'}</span>
                  {node.altitude_km != null && node.altitude_km > 0 && <span>{formatAltitude(node.altitude_km)}</span>}
                  {node.signal_frequency_mhz != null && <span>{formatFreq(node.signal_frequency_mhz)}</span>}
                </div>
              </div>
              <span className="orbital-info__item-status" style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}>
                {status}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

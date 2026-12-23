/** What each panel's info bubble says. */
import { EPOCH_INFO } from '../lib/epochInfo'
import { useOrbitalCatalog, SHELL_COLOR, type Shell } from '../lib/orbit'
import { GROUP_PLAIN, SHELL_PLAIN } from '../lib/satsearch'

export function TimeInfo({ epoch }: { epoch: string; label?: string }) {
  const info = EPOCH_INFO[epoch]
  if (!info) return <p>Pick an epoch to see what it shows.</p>
  return (
    <>
      <p><strong>This epoch:</strong> {info.short}</p>
      <p>{info.shows}</p>
      <p className="info-card__dim">The slider below the epoch list moves along the whole 13.8 billion years.</p>
    </>
  )
}

export function EarthInfo() {
  return (
    <>
      <p><strong>The Earth panel:</strong> a live picture of the planet, with four sections under the globe.</p>
      <p><strong>Quakes</strong>: every earthquake in the last day. Tap a dot or a row to zoom to it.</p>
      <p><strong>Heat</strong>: places that lit up from space where nothing had been seen for four days. Heat alone cannot tell a blast from a fire or a new flare. "Show small ones" adds the minor ones by region.</p>
      <p><strong>Weather</strong>: your own spot (nothing is stored) and the next passes of the space station and weather satellites over you.</p>
      <p><strong>Inside</strong>: the core, mantle, crust and magnetic field, animated.</p>
    </>
  )
}

export function OrbitalInfo() {
  const catalog = useOrbitalCatalog(true)
  const shells = (Object.keys(SHELL_COLOR) as Shell[]).filter((s) => (catalog?.shells[s] ?? 0) > 0)
  return (
    <>
      <p><strong>The orbital shell:</strong> every dot is a real satellite or piece of space hardware, moved along its real orbit.</p>
      {shells.map((s) => (
        <p key={s}><strong style={{ color: SHELL_COLOR[s] }}>{s}</strong> · {catalog?.shells[s]} — {SHELL_PLAIN[s]}.</p>
      ))}
      {catalog?.ready && (
        <p className="info-card__dim">
          In the catalogue: {Object.entries(catalog.groups).map(([g, n]) => `${g.toLowerCase()} ${n}${GROUP_PLAIN[g] ? ` (${GROUP_PLAIN[g]})` : ''}`).join(' · ')}.
        </p>
      )}
    </>
  )
}

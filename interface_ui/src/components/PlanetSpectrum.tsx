/** "What its air does to starlight": a planet's measured transmission spectrum, drawn from published results in the NASA Exoplanet Archive. */
import { chartGeometry, chartSummary, formatDepth, formatWavelength, spectraFor, type Spectrum } from '../lib/spectra'

const W = 320, H = 176

function Chart({ name, spectrum }: { name: string; spectrum: Spectrum }) {
  const g = chartGeometry(spectrum, W, H)
  const line = g.points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  const lo = Math.min(...spectrum.points.map((p) => p[1])), hi = Math.max(...spectrum.points.map((p) => p[1]))
  return (
    <figure className="transit">
      <figcaption className="transit__title"><strong>{name}</strong>: starlight through its air</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="transit__svg" role="img" aria-label={chartSummary(name, spectrum)}>
        {g.yTicks.map((t) => <g key={t.label}><line x1={g.leftX} x2={g.rightX} y1={t.y} y2={t.y} className="transit__base" /><text x={g.leftX + 2} y={t.y - 3} className="transit__label">{t.label}</text></g>)}
        {g.points.map((p, i) => <line key={`e${i}`} x1={p.x} x2={p.x} y1={p.yTop} y2={p.yBottom} className="transit__err" />)}
        {g.points.length > 1 && <path d={line} className="transit__line" />}
        {g.points.map((p, i) => <circle key={`p${i}`} cx={p.x} cy={p.y} r="1.9" className="transit__pt" />)}
        <line x1={g.leftX} x2={g.rightX} y1={g.bottomY} y2={g.bottomY} className="transit__axis" />
        {g.xTicks.map((t) => <g key={t.label}><line x1={t.x} x2={t.x} y1={g.bottomY} y2={g.bottomY + 4} className="transit__axis" /><text x={t.x} y={g.bottomY + 16} textAnchor="middle" className="transit__label">{t.label}</text></g>)}
        <text x={g.rightX} y={H - 2} textAnchor="end" className="transit__label">wavelength, µm</text>
      </svg>
      <p className="transit__text">
        Each dot is how much of the star’s light this planet blocks at one colour, from {formatWavelength(spectrum.wavelengthMin)} to {formatWavelength(spectrum.wavelengthMax)}: between {formatDepth(lo)} and {formatDepth(hi)}.
        Where the air absorbs a colour the planet looks slightly bigger, so the dots rise. Reading which gases do that is work for specialists; this chart only shows what was measured.
      </p>
      <details className="transit__more">
        <summary>About these numbers</summary>
        <p>{spectrum.points.length} points from {spectrum.reference}, as listed in the NASA Exoplanet Archive{spectrum.link ? <> (<a href={spectrum.link} target="_blank" rel="noopener noreferrer">paper</a>)</> : null}. One published measurement per planet; the depth is the planet-to-star size ratio squared. Bars show each point’s uncertainty. Dense datasets are averaged into at most 80 points.</p>
      </details>
    </figure>
  )
}

export default function PlanetSpectrum({ id }: { id: string | null | undefined }) {
  const list = spectraFor(id)
  if (!list.length) return null
  return <section className="transit-wrap" aria-label="Planet spectrum">{list.map((x) => <Chart key={x.name} name={x.name} spectrum={x.spectrum} />)}</section>
}

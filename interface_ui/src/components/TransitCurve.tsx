/** "Watch it pass in front of its star": the measured dip in a star's brightness when one of its planets crosses it (Kepler or TESS), drawn from the data. */
import { chartGeometry, chartSummary, curvesFor, formatDepth, formatPeriod, type LightCurve } from '../lib/lightcurves'

const W = 320, H = 176

function Chart({ name, curve }: { name: string; curve: LightCurve }) {
  const g = chartGeometry(curve, W, H)
  const line = g.points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  const pct = formatDepth(curve.depthPpm)
  return (
    <figure className="transit">
      <figcaption className="transit__title"><strong>{name}</strong> crossing {curve.host}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="transit__svg" role="img" aria-label={chartSummary(name, curve)}>
        <rect x={g.dipEdges[0]} y={g.topY} width={g.dipEdges[1] - g.dipEdges[0]} height={g.bottomY - g.topY} className="transit__dip" />
        <line x1={g.leftX} x2={g.rightX} y1={g.baselineY} y2={g.baselineY} className="transit__base" />
        <text x={g.rightX} y={g.baselineY - 4} textAnchor="end" className="transit__label">normal brightness</text>
        {g.points.map((p, i) => <line key={`e${i}`} x1={p.x} x2={p.x} y1={p.yTop} y2={p.yBottom} className="transit__err" />)}
        <path d={line} className="transit__line" />
        {g.points.map((p, i) => <circle key={`p${i}`} cx={p.x} cy={p.y} r="1.9" className="transit__pt" />)}
        <line x1={g.leftX} x2={g.rightX} y1={g.bottomY} y2={g.bottomY} className="transit__axis" />
        {g.ticks.map((t) => <g key={t.label}><line x1={t.x} x2={t.x} y1={g.bottomY} y2={g.bottomY + 4} className="transit__axis" /><text x={t.x} y={g.bottomY + 16} textAnchor="middle" className="transit__label">{t.label}</text></g>)}
        <text x={(g.dipEdges[0] + g.dipEdges[1]) / 2} y={Math.min(g.bottomY - 4, Math.max(...g.points.map((p) => p.y)) + 14)} textAnchor="middle" className="transit__depth">−{pct}</text>
      </svg>
      <p className="transit__text">
        Each dot is the star’s measured brightness, averaged over {curve.transits.toLocaleString('en-US')} transits seen by {curve.mission}. When the planet crosses the star it blocks about {pct} of its light,
        for about {+curve.durationHours.toFixed(1)} hours, once every {formatPeriod(curve.periodDays)}. A bigger planet blocks more.
      </p>
      <details className="transit__more">
        <summary>About these numbers</summary>
        <p>Data: {curve.files} {curve.mission === 'Kepler' ? 'Kepler quarters' : 'TESS sectors'} from the MAST archive (STScI), flattened to remove the star’s slow changes and folded on the planet’s orbit (period and mid-transit time from the NASA Exoplanet Archive). The dip is measured at about {Math.round(curve.snr).toLocaleString('en-US')} times its noise.{curve.archiveDepthPct != null ? ` The Archive lists a depth of ${+curve.archiveDepthPct.toFixed(3)}%.` : ''} Bars show each bin’s uncertainty.</p>
      </details>
    </figure>
  )
}

export default function TransitCurve({ id }: { id: string | null | undefined }) {
  const list = curvesFor(id)
  if (!list.length) return null
  return <section className="transit-wrap" aria-label="Transit light curve">{list.map((x) => <Chart key={x.name} name={x.name} curve={x.curve} />)}</section>
}

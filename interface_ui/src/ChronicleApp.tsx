/**
 * Chronicle — the open edition: live, read-only, no account. Four panels (Space, Time, Earth, Orbital) over the same scenes, catalogues and
 * open API as the full app.
 */
import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import AskKronos, { type GuideAction } from './components/AskKronos'
import DashboardHandles from './components/DashboardHandles'
import EntityLifecycle from './components/EntityLifecycle'
import FoldIcon from './components/FoldIcon'
import InfoBubble, { InfoToggle } from './components/InfoBubble'
import { EarthInfo, OrbitalInfo, TimeInfo } from './components/InfoContent'
import LocalNode from './components/LocalNode'
import OrbitalShell from './components/OrbitalShell'
import PanelHeader from './components/PanelHeader'
import RefreshButton from './components/RefreshButton'
import Splash from './components/Splash'
import TemporalPosition from './components/TemporalPosition'
import type { TourLayers } from './components/Tour'
import UpdateToast from './components/UpdateToast'
import { ApiError, apiJson } from './config'
import { useOnline } from './hooks/useOnline'
import { usePageVisible } from './hooks/usePageVisible'
import { tabFromUrl, usePanels, type TabKey } from './hooks/usePanels'
import { usePolling } from './hooks/usePolling'
import type { CoreLayer } from './lib/core'
import { PanelActiveContext, RefreshContext } from './lib/refresh'
import { resolveTarget } from './lib/target'
import type { TourStep } from './lib/tour'
import type { EpochId } from './state'
import type { SeismicEvent } from './types'

const Tour = lazy(() => import('./components/Tour'))
const MilkyWayMap = lazy(() => import('./components/MilkyWayMap'))

const TABS: { key: TabKey; icon: string; label: string }[] = [
  { key: 'entity', icon: '✦', label: 'Space' },
  { key: 'temporal', icon: '◷', label: 'Time' },
  { key: 'earth', icon: '⊕', label: 'Earth' },
  { key: 'orbital', icon: '◎', label: 'Orbital' },
]
const TAB_KEYS = TABS.map((t) => t.key)
const EPOCH_TITLE: Record<EpochId, string> = { PRIMORDIAL: 'I · Primordial', ANCIENT: 'II · Ancient', HARDWARE: 'III · Earth', CURRENT: 'IV · Current', VALIDATION: 'V · Validation' }
const LAYERS = ['inner', 'outer', 'mantle', 'crust', 'field']
const INITIAL_HREF = window.location.href
type Spot = { name: string; lat: number; lon: number; key: number }

export default function ChronicleApp({ login = false }: { login?: boolean }) {
  const panels = usePanels(TAB_KEYS)
  const { tab, changeTab, isPhone, arrange, dash, mainRef, sheetFrac, viewportProps, headerProps, gridProps, sheetGrab, panelOn } = panels
  const online = useOnline()
  const visible = usePageVisible()
  const [epoch, setEpoch] = useState<EpochId>('CURRENT')
  const [age, setAge] = useState(1.0)
  const [selected, setSelected] = useState<string | null>(null)
  const [skyYear, setSkyYear] = useState(-2560)
  const [quake, setQuake] = useState<string | null>(null)
  const [hazard, setHazard] = useState<string | null>(null)
  const [heat, setHeat] = useState<string | null>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const [sat, setSat] = useState<{ norad: number; key: number } | null>(null)
  const [coreLayer, setCoreLayer] = useState<CoreLayer | null>(null)
  const [tourOpen, setTourOpen] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [askOpen, setAskOpen] = useState(false)
  const [tourLayers, setTourLayers] = useState<TourLayers | null>(null)
  const [dataDown, setDataDown] = useState(false)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const noData = dataDown || !online

  usePolling(async (signal) => {
    try {
      const h = await apiJson<{ components?: { database?: string } }>('/api/health', { signal })
      setDataDown(h.components?.database !== 'online')
    } catch (e) {
      if (signal.aborted || (e instanceof ApiError && e.status === 429)) return
      setDataDown(true)
    }
  }, 30_000)

  const refreshAll = useCallback(() => {
    setRefreshNonce((n) => n + 1)
    setRefreshing(true)
    window.setTimeout(() => setRefreshing(false), 1200)
    if ('serviceWorker' in navigator) void navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {})
  }, [])

  /** Phone: bring the scene into view. */
  const revealScene = useCallback(() => { if (isPhone) changeTab('entity') }, [changeTab, isPhone])

  /** Something picked on the Earth panel: the scene turns to it and shows only that one, until it is deselected. */
  const focusEarth = useCallback((what: { quake?: string; hazard?: string; heat?: string }, name: string, lat: number, lon: number) => {
    setQuake(what.quake ?? null)
    setHazard(what.hazard ?? null)
    setHeat(what.heat ?? null)
    setSpot({ name, lat, lon, key: Date.now() })
    setEpoch('HARDWARE')
    revealScene()
  }, [revealScene])
  const clearEarth = useCallback(() => { setQuake(null); setHazard(null); setHeat(null); setSpot(null) }, [])
  const inspectQuake = useCallback((q: SeismicEvent) => {
    if (q.latitude != null && q.longitude != null) focusEarth({ quake: q.id }, q.place ?? 'Earthquake', q.latitude, q.longitude)
  }, [focusEarth])
  const showQuake = useCallback((id: string) => { setQuake(id); setEpoch('HARDWARE'); revealScene() }, [revealScene])
  const showLayer = useCallback((layer: CoreLayer) => { setCoreLayer(layer); setEpoch('HARDWARE'); revealScene() }, [revealScene])
  const flyToSat = useCallback((norad: number) => { setEpoch('VALIDATION'); setSat({ norad, key: Date.now() }); changeTab('entity') }, [changeTab])
  const applyTourStep = useCallback((st: TourStep) => {
    setEpoch(st.epoch)
    setSelected(st.select ?? null)
    if (st.skyYear !== undefined) setSkyYear(st.skyYear)
    setCoreLayer(st.coreLayer ?? null)
    setQuake(null)
    revealScene()
  }, [revealScene])

  const closeAsk = useCallback(() => setAskOpen(false), [])
  /** Kronos named something: take the scene to it. */
  const showAnswer = useCallback((a: GuideAction) => {
    clearEarth()
    if (a.type === 'place') { setSpot({ name: a.name, lat: a.lat, lon: a.lon, key: Date.now() }); setEpoch('HARDWARE') }
    else if (a.type === 'epoch') { setSkyYear(Math.round(a.year)); setEpoch('ANCIENT') }
    else void resolveTarget(a.name).then((t) => { if (t) { setEpoch(t.epoch); setSelected(t.id) } })
    revealScene()
    if (isPhone) setAskOpen(false)
  }, [clearEarth, isPhone, revealScene])

  // A shared link can point at one thing: ?quake=<id>, ?hazard=<event>, ?layer=inner|outer|mantle|crust|field.
  useEffect(() => {
    const q = new URL(INITIAL_HREF).searchParams
    const id = q.get('quake'), hz = q.get('hazard'), layer = q.get('layer')
    if (!id && !hz && !layer) return
    const url = new URL(window.location.href)
    ;['quake', 'hazard', 'layer'].forEach((k) => url.searchParams.delete(k))
    window.history.replaceState(null, '', url)
    const t = window.setTimeout(() => { // after first paint, so the scene it points at is mounted
      changeTab(tabFromUrl(TAB_KEYS, INITIAL_HREF))
      if (id) showQuake(id)
      else if (hz) { setHazard(hz); setEpoch('HARDWARE'); revealScene() }
      else if (layer && LAYERS.includes(layer)) showLayer(layer as CoreLayer)
    }, 400)
    return () => window.clearTimeout(t)
  }, [changeTab, revealScene, showLayer, showQuake])

  const toggleFold = dash.toggleFold
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]') || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape') setSelected(null)
      else if (arrange && (e.key === '[' || e.key === ']')) toggleFold(e.key === '[' ? 'left' : 'right')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [arrange, toggleFold])

  const feedDot = <span className={`status-bar__dot${noData ? ' status-bar__dot--warning' : ''}`} />
  const fold = (side: 'left' | 'right') => {
    if (!arrange) return null
    const hidden = side === 'left' ? dash.prefs.hideLeft : dash.prefs.hideRight
    const what = `${hidden ? 'Show' : 'Hide'} the ${side} panels`
    return <button type="button" className="icon-btn icon-btn--sm fold-btn" onClick={() => toggleFold(side)} aria-label={what} title={`${what} (${side === 'left' ? '[' : ']'})`}><FoldIcon side={side} folded={hidden} /></button>
  }

  return (
    <RefreshContext.Provider value={refreshNonce}>
    <div className="oracle-root">
      <header className="status-bar">
        <div className="status-bar__left">
          <span className="status-bar__title">◈ Chronicle</span>
          <div className="status-bar__indicator" aria-live="polite">
            {feedDot}<span className={noData ? undefined : 'status-bar__label--ok'}>{!online ? 'OFFLINE' : dataDown ? 'NO LIVE DATA' : 'LIVE'}</span>
          </div>
        </div>
        <div className="status-bar__right">
          <nav className="status-bar__links" aria-label="About the data">
            <a href="/methods.html">Methods &amp; data</a>
            <a href="/lesson-moving-pole.html">Lesson</a>
          </nav>
          <div className="status-bar__icons">
            <button type="button" className="btn btn--sm status-bar__ask" aria-expanded={askOpen} onClick={() => setAskOpen((v) => !v)}>Ask Kronos</button>
            <RefreshButton onRefresh={refreshAll} refreshing={refreshing} />
            {login && <a className="status-bar__signin" href="/login?next=/">Sign in</a>}
          </div>
        </div>
      </header>

      {dataDown && online && (
        <div className="conn-banner" role="status">⊘ Live data is not available right now. The sky still works; live panels refill by themselves.</div>
      )}

      <main ref={mainRef} {...gridProps}>
        <section {...viewportProps('temporal')}>
          {sheetGrab}
          <PanelHeader id="temporal" icon="◷" name="Time" alias="Temporal Position" drag={headerProps('temporal')}><InfoToggle id="time" /></PanelHeader>
          <div className="viewport__content viewport__content--scroll">
            <PanelActiveContext.Provider value={panelOn('temporal')}>
              <TemporalPosition currentEpoch={epoch} universalAge={age} onEpochChange={setEpoch} onAgeChange={setAge} />
            </PanelActiveContext.Provider>
          </div>
          <InfoBubble id="time" title={EPOCH_TITLE[epoch]}><TimeInfo epoch={epoch} label={EPOCH_TITLE[epoch]} /></InfoBubble>
        </section>

        <section {...viewportProps('entity')}>
          <PanelHeader id="entity" icon="✦" name="Space" alias="Entity Lifecycle" before={fold('left')} after={fold('right')}>{null}</PanelHeader>
          <div className="viewport__content">
            <EntityLifecycle
              currentEpoch={epoch}
              selectedNode={selected}
              onNodeSelect={(id) => setSelected(id || null)}
              active={visible && !mapOpen && (!isPhone || tab === 'entity' || sheetFrac < 0.9)}
              showVectors
              selectedQuake={quake}
              onSelectQuake={setQuake}
              skyYear={skyYear}
              onSkyYear={setSkyYear}
              coreLayer={coreLayer}
              onCoreLayer={setCoreLayer}
              focusHazard={hazard}
              focusSat={sat}
              focusPlace={spot}
              focusHeat={heat}
              onClearEarth={clearEarth}
              onEpoch={setEpoch}
              onTour={() => { revealScene(); setMapOpen(false); setTourOpen(true) }}
              onMap={() => { revealScene(); setTourOpen(false); setMapOpen(true) }}
              tourActive={tourOpen || mapOpen}
              tourLayers={tourLayers}
              overlay={tourOpen ? <Suspense fallback={null}><Tour onStep={applyTourStep} onLayers={setTourLayers} onClose={() => setTourOpen(false)} /></Suspense>
                : mapOpen ? <Suspense fallback={null}><MilkyWayMap onClose={() => setMapOpen(false)} onFly={(id) => { setMapOpen(false); setEpoch('CURRENT'); setSelected(id) }} /></Suspense> : null}
            />
          </div>
        </section>

        <section {...viewportProps('earth')}>
          {sheetGrab}
          <PanelHeader id="earth" icon="⊕" name="Earth" alias="Local Node" drag={headerProps('earth')}><InfoToggle id="earth" />{feedDot}{noData ? 'NO DATA' : 'LIVE'}</PanelHeader>
          <div className="viewport__content viewport__content--scroll">
            <PanelActiveContext.Provider value={panelOn('earth')}>
              <LocalNode focusPlace={null} onInspect={inspectQuake} onShow3D={(q) => showQuake(q.id)} onRelease={clearEarth} onLayer={showLayer}
                onInspectHeat={(t) => focusEarth({ heat: t.id }, t.name, t.latitude, t.longitude)}
                onInspectHazard={(h) => focusEarth({ hazard: h.event }, h.name, h.latitude, h.longitude)} />
            </PanelActiveContext.Provider>
          </div>
          <InfoBubble id="earth" title="About the Earth panel"><EarthInfo /></InfoBubble>
        </section>

        <section {...viewportProps('orbital')}>
          {sheetGrab}
          <PanelHeader id="orbital" icon="◎" name="Satellites" alias="Orbital Shell" drag={headerProps('orbital')}><InfoToggle id="orbital" />{feedDot}{noData ? 'NO DATA' : 'LIVE'}</PanelHeader>
          <div className="viewport__content viewport__content--scroll">
            <PanelActiveContext.Provider value={panelOn('orbital')}>
              <OrbitalShell onShowGlobe={() => { setEpoch('VALIDATION'); changeTab('entity') }} onFlyToSat={flyToSat} />
            </PanelActiveContext.Provider>
          </div>
          <InfoBubble id="orbital" title="About the satellites"><OrbitalInfo /></InfoBubble>
        </section>

        {arrange && <DashboardHandles mainRef={mainRef} lite hideLeft={dash.prefs.hideLeft} hideRight={dash.prefs.hideRight} version={JSON.stringify(dash.prefs)}
          onColumns={dash.setColumns} onSplit={dash.setSplit} onResetColumns={dash.resetColumns} onResetSplit={dash.resetSplit} />}
      </main>

      <nav className="mobile-tab-nav" aria-label="Panels">
        <div className="mobile-tab-nav__inner" role="tablist">
          {TABS.map((t) => (
            <button key={t.key} id={`tab-${t.key}`} role="tab" aria-selected={tab === t.key} aria-controls={`vp-${t.key}`}
              className={`mobile-tab-nav__btn ${tab === t.key ? 'active' : ''}`} onClick={() => panels.onTabPress(t.key)}>
              <span className="mobile-tab-nav__icon" aria-hidden="true">{t.icon}</span>{t.label}
            </button>
          ))}
        </div>
      </nav>

      <AskKronos open={askOpen} onClose={closeAsk} onAction={showAnswer} />
      <UpdateToast />
      <Splash lines={[]} done />
    </div>
    </RefreshContext.Provider>
  )
}

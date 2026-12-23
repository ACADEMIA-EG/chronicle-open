/**
 * The panel shell both editions share: tabs and bottom sheets on a phone, a rearrangeable grid on a desktop with a mouse.
 * It owns which panel is open and how the panels are laid out; what is inside them is up to the app.
 */
import { useCallback, useRef, useState, type CSSProperties, type DragEvent, type HTMLAttributes } from 'react'
import { columnOf, gridArea, gridTemplates, slotOf, type PanelKey } from '../lib/dashboard'
import { useDashboard } from './useDashboard'
import { PHONE_QUERY, useMediaQuery } from './useMediaQuery'
import { useSheetDrag } from './useSheetDrag'

export type TabKey = 'entity' | PanelKey

export function tabFromUrl(tabs: readonly TabKey[], url: string = window.location.href): TabKey {
  const t = new URL(url).searchParams.get('tab') as TabKey
  return tabs.includes(t) ? t : 'entity'
}

type PanelProps = HTMLAttributes<HTMLElement> & { 'data-active': boolean; 'data-sheet'?: boolean; 'data-open'?: boolean }

export function usePanels(tabs: readonly TabKey[]) {
  const open = !tabs.includes('synthesis') // the open edition has three side panels instead of four
  const [tab, setTab] = useState<TabKey>(() => tabFromUrl(tabs))
  const isPhone = useMediaQuery(PHONE_QUERY)
  // Desktop with a mouse: panels can be swapped (drag a header onto another panel) and the grid resized (drag the seams); saved in this browser.
  const arrange = useMediaQuery('(min-width: 1024px) and (pointer: fine)')
  const dash = useDashboard(open)
  const [dragPanel, setDragPanel] = useState<PanelKey | null>(null)
  const [dropOn, setDropOn] = useState<PanelKey | null>(null)
  // Phone: the side panels are bottom sheets over the always-visible scene; this is the sheet height as a fraction of the screen area.
  const mainRef = useRef<HTMLElement>(null)
  const [sheetFrac, setSheetFrac] = useState(0.5)
  const [sheetDragging, setSheetDragging] = useState(false)

  const changeTab = useCallback((next: TabKey) => {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === 'entity') url.searchParams.delete('tab')
    else url.searchParams.set('tab', next)
    window.history.replaceState(null, '', url)
  }, [])

  // Drag moves are written straight to a CSS variable, at most once per frame, with no React render until release.
  const sheetRaf = useRef(0)
  const onSheetChange = useCallback((f: number, final: boolean) => {
    window.cancelAnimationFrame(sheetRaf.current)
    if (final) {
      mainRef.current?.style.setProperty('--sheet-frac', String(f))
      setSheetFrac(f)
    } else {
      sheetRaf.current = window.requestAnimationFrame(() => mainRef.current?.style.setProperty('--sheet-frac', String(f)))
    }
  }, [])
  const sheetDrag = useSheetDrag({ areaRef: mainRef, frac: sheetFrac, onChange: onSheetChange, onDragging: setSheetDragging })

  /** Phone tab bar: tapping the open sheet's tab closes it (back to the full scene). */
  const onTabPress = useCallback((key: TabKey) => changeTab(isPhone && key === tab ? 'entity' : key), [changeTab, isPhone, tab])

  /** Desktop: a panel in a folded side column is not drawn (its column is 0 wide). */
  const folded = (key: PanelKey) => arrange && (columnOf(slotOf(dash.order, key, open)) === 'left' ? dash.prefs.hideLeft : dash.prefs.hideRight)

  const viewportProps = (key: TabKey): PanelProps => ({
    className: `viewport viewport--${key}${key !== 'entity' && dragPanel === key ? ' viewport--dragging' : ''}${key !== 'entity' && dropOn === key ? ' viewport--drop' : ''}`,
    'data-active': tab === key,
    id: `vp-${key}`,
    role: isPhone ? 'tabpanel' : 'region',
    'aria-labelledby': isPhone ? `tab-${key}` : `vp-${key}-title`,
    // Phone: the scene is always there; every other viewport is a sheet that slides over it.
    ...(isPhone && key !== 'entity' ? { 'data-sheet': true, 'data-open': tab === key, 'aria-hidden': tab !== key ? true : undefined } : {}),
    // Desktop: a customised arrangement places each panel in its slot, and a dragged header can be dropped on any panel to swap places.
    ...(arrange && key !== 'entity' ? {
      style: {
        ...(dash.prefs.order ? gridArea(slotOf(dash.order, key, open)) : {}),
        ...(folded(key) ? { display: 'none' } : {}),
      },
      onDragOver: (e: DragEvent) => { if (dragPanel && dragPanel !== key) { e.preventDefault(); setDropOn(key) } },
      onDragLeave: () => setDropOn((p) => (p === key ? null : p)),
      onDrop: (e: DragEvent) => { e.preventDefault(); if (dragPanel && dragPanel !== key) dash.swap(dragPanel, key); setDragPanel(null); setDropOn(null) },
    } : {}),
  })

  /** Header props for a panel: the phone's sheet drag, or on desktop the drag-to-swap handle. */
  const headerProps = (key: PanelKey): HTMLAttributes<HTMLElement> => (arrange ? {
    draggable: true,
    title: 'Drag onto another panel to swap places',
    onDragStart: (e: DragEvent) => { e.dataTransfer.setData('text/plain', key); e.dataTransfer.effectAllowed = 'move'; setDragPanel(key) },
    onDragEnd: () => { setDragPanel(null); setDropOn(null) },
  } : isPhone ? sheetDrag : {})

  const tmpl = gridTemplates(dash.prefs, window.matchMedia('(max-width: 1199px)').matches ? { left: 260, right: 280 } : { left: 300, right: 300 })
  const gridProps = {
    className: `viewport-grid${open ? ' viewport-grid--lite' : ''}${arrange ? ' viewport-grid--arrange' : ''}${sheetDragging ? ' viewport-grid--dragging' : ''}`,
    style: { '--sheet-frac': sheetFrac, ...(arrange ? { gridTemplateColumns: tmpl.columns, gridTemplateRows: tmpl.rows } : {}) } as CSSProperties,
  }

  /** Drag strip shown at the top of each phone sheet (the header drags too). */
  const sheetGrab = isPhone ? <div className="sheet-grab" aria-hidden="true" {...sheetDrag}><span /></div> : null
  /** On phones only the open sheet polls; elsewhere every panel is on screen. */
  const panelOn = (key: TabKey) => !isPhone || tab === key

  return { open, tab, changeTab, onTabPress, isPhone, arrange, dash, mainRef, sheetFrac, setSheetFrac, viewportProps, headerProps, gridProps, sheetGrab, panelOn }
}

import { createContext } from 'react'

/** Bumped by the refresh buttons; every poller restarts (and fetches immediately) when it changes. */
export const RefreshContext = createContext(0)

/** False while a phone bottom sheet is closed: its pollers pause, then fetch fresh data the moment it opens. */
export const PanelActiveContext = createContext(true)

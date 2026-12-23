/** A panel's title bar: the plain name first, the app's own name for it second (dropped when there is no room). */
import type { HTMLAttributes, ReactNode } from 'react'

interface PanelHeaderProps {
  id: string
  icon: string
  name: string
  alias?: string
  drag?: HTMLAttributes<HTMLElement>
  before?: ReactNode
  after?: ReactNode
  children: ReactNode
}

export default function PanelHeader({ id, icon, name, alias, drag, before, after, children }: PanelHeaderProps) {
  return (
    <div className="viewport__header" {...drag}>
      {before}
      <h2 className="viewport__title" id={`vp-${id}-title`}>
        <span className="viewport__title-icon" aria-hidden="true">{icon}</span>{name}
        {alias && <span className="viewport__title-alias">{alias}</span>}
      </h2>
      <span className="viewport__status">{children}</span>
      {after}
    </div>
  )
}

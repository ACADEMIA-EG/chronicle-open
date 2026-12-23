/** ⟳ — re-fetch everything now, and check for a new app version. Used in the status bar and in viewport headers. */
interface RefreshButtonProps {
  onRefresh: () => void
  refreshing: boolean
  small?: boolean
}

export default function RefreshButton({ onRefresh, refreshing, small }: RefreshButtonProps) {
  return (
    <button
      type="button"
      className={`icon-btn ${small ? 'icon-btn--sm' : ''} refresh-btn ${refreshing ? 'refresh-btn--spin' : ''}`}
      onClick={onRefresh}
      aria-label="Refresh data"
      title="Refresh data"
      aria-busy={refreshing}
    >
      <svg viewBox="0 0 24 24" width={small ? 14 : 18} height={small ? 14 : 18} aria-hidden="true">
        <path d="M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z" fill="currentColor" />
      </svg>
    </button>
  )
}

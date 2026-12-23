/** Capitalise the first letter only: the plain-language glosses are written to sit inside a sentence, and several are shown on their own. */
export const cap = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** A seismic event's name: the standard one first, the Chronicle term after it ("Quarry blast (High-Energy Kinetic Pulse)"). */
export function eventTitle(e: { standard_name?: string; kind?: string; classification?: string }): string {
  const name = e.standard_name ?? cap(e.kind ?? 'earthquake')
  return e.classification ? `${name} (${e.classification.replace(/_/g, ' ')})` : name
}

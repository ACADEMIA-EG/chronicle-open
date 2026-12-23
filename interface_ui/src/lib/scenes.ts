/** The five scenes (epochs) with names a person would use, for the icon switcher. */
import type { EpochId } from '../state'

export const SCENES: Array<{ id: EpochId; label: string; hint: string }> = [
  { id: 'CURRENT', label: 'Deep space', hint: 'The Sun, planets, stars, galaxies and exoplanets, live' },
  { id: 'HARDWARE', label: 'Earth', hint: 'The planet: quakes, hazards, heat, weather and its layers' },
  { id: 'VALIDATION', label: 'Satellites', hint: 'The orbital swarm, checked against the sky' },
  { id: 'ANCIENT', label: 'Ancient sky', hint: 'The sky as it looked thousands of years ago' },
  { id: 'PRIMORDIAL', label: 'The void', hint: 'The first moments of the universe' },
]

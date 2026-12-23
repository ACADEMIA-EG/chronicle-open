
export const EPOCH_IDS = ['PRIMORDIAL', 'ANCIENT', 'HARDWARE', 'CURRENT', 'VALIDATION'] as const
export type EpochId = (typeof EPOCH_IDS)[number]
/** What the screen calls an epoch (the internal id of the Earth one is never shown). */
export const epochLabel = (e: EpochId): string => (e === 'HARDWARE' ? 'EARTH' : e)


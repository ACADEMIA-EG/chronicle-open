/** Where to put the middle of a 3D scene so it sits in the part of its panel that is actually free. Pure, so it can be unit-tested. */
export interface Obstacles {
  /** The info card, in viewport coordinates (null when it is closed or absent). */
  card?: { right: number; bottom: number; width: number } | null
  /** The open phone bottom sheet's top edge, in viewport coordinates (null when no sheet is open). */
  sheetTop?: number | null
}

/** How far (in px) to move the scene's centre from the middle of a W x H canvas whose top-left corner is at (boxLeft, boxTop). */
export function sceneShift(W: number, H: number, boxLeft: number, boxTop: number, o: Obstacles): { x: number; y: number } {
  let left = 0, top = 0, bottom = H
  if (o.card) {
    if (o.card.width < W * 0.85) left = Math.min(W * 0.5, o.card.right - boxLeft + 8) // a card at the side: centre in what is to its right
    else top = Math.min(H * 0.6, o.card.bottom - boxTop + 8) // a full-width card on top: centre below it
  }
  if (o.sheetTop != null) bottom = Math.max(H * 0.3, Math.min(H, o.sheetTop - boxTop))
  return { x: (left + W) / 2 - W / 2, y: (top + bottom) / 2 - H / 2 }
}

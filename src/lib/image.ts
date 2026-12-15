/**
 * Scale a phone photo down to a size the board can keep in the account.
 *
 * A modern phone photo is 3–8 MB. The board is saved with the rest of the
 * state, and the sync body is read against 1 MB, so a picture is re-encoded as
 * JPEG in a few steps until it fits its budget. A long edge of about 1000 px
 * keeps a picture sharp on a phone screen and is still readable when the board
 * is zoomed in.
 */

export type ShrunkImage = {
  /** A JPEG data URL. */
  src: string
  width: number
  height: number
}

const STEPS = [
  { max: 1000, quality: 0.74 },
  { max: 860, quality: 0.68 },
  { max: 720, quality: 0.62 },
  { max: 600, quality: 0.58 },
  { max: 480, quality: 0.52 },
  { max: 380, quality: 0.48 },
]

async function decode(file: Blob): Promise<{ image: CanvasImageSource; width: number; height: number } | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return { image: bitmap, width: bitmap.width, height: bitmap.height }
    } catch {
      /* Some browsers refuse HEIC here; the <img> path below may still work. */
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('bilden kunde inte läsas'))
      image.src = url
    })
    return { image, width: image.naturalWidth, height: image.naturalHeight }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Returns null when the picture cannot be read at all. A picture that stays
 * too big after the last step is still returned, and the caller decides.
 */
export async function shrinkImage(file: Blob, budget: number): Promise<ShrunkImage | null> {
  const decoded = await decode(file)
  if (!decoded) return null
  const { image, width, height } = decoded
  if (width <= 0 || height <= 0) return null

  let last: ShrunkImage | null = null
  for (const step of STEPS) {
    const scale = Math.min(step.max / width, step.max / height, 1)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) return last
    /* JPEG has no transparency, so a transparent PNG gets paper behind it
       instead of a black box. */
    context.fillStyle = '#faf7ef'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const src = canvas.toDataURL('image/jpeg', step.quality)
    last = { src, width: canvas.width, height: canvas.height }
    if (src.length <= budget) return last
  }
  return last
}

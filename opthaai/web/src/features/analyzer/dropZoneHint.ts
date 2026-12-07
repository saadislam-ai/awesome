/**
 * Hint text under the drop zone title, for every combination of input method
 * (touch or mouse), layout (compact or full) and whether pasting is offered.
 * Kept separate from DropZone.tsx so that each wording can be unit tested.
 * By Dr. Saad Islam
 */

export interface DropZoneHintOptions {
  /** Touch device: no drag and drop and no keyboard paste. */
  coarse: boolean
  /** Smaller layout once images were added. */
  compact: boolean
  /** Pasted images are accepted (the page-wide drop zone of the analyzer). */
  paste: boolean
}

const FORMATS = 'JPG, PNG, WebP, BMP or GIF.'
const SEVERAL = 'You can add several images at once.'

/**
 * Joins the ways to add an image as one sentence: "a or b" for two options,
 * "a, b or c" for three (no serial comma, like the rest of the site).
 */
function sentence(options: string[]): string {
  const list = options.length <= 1 ? options.join('') : `${options.slice(0, -1).join(', ')} or ${options[options.length - 1]}`
  return `${list.charAt(0).toUpperCase()}${list.slice(1)}.`
}

export function dropZoneHint({ coarse, compact, paste }: DropZoneHintOptions): string {
  if (coarse) {
    // Drag and drop and keyboard paste do not apply on touch devices.
    return compact
      ? 'Choose more image files.'
      : `Choose retinal photo or OCT scan files saved on this device. ${FORMATS} ${SEVERAL}`
  }
  if (compact) {
    return sentence(['drag and drop', 'choose files', ...(paste ? ['paste an image'] : [])])
  }
  const ways = sentence(['drag and drop images here', 'choose files', ...(paste ? ['paste an image (Ctrl+V or Cmd+V)'] : [])])
  return `${ways} ${FORMATS} ${SEVERAL}`
}

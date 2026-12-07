/**
 * Image drop zone: drag and drop, file picker (several images at once) and
 * paste from the clipboard.
 *
 * There is deliberately no "take a photo" (camera capture) button: a phone
 * camera cannot photograph the retina without a fundus adapter, and photos of
 * the front of the eye give meaningless results. On touch devices the hint
 * text leaves out drag and drop and keyboard paste, which do not apply there.
 *
 * Keyboard and screen reader users operate it through its real buttons; the
 * surrounding area also opens the picker on click and accepts dropped files.
 * With `pageWide`, files dropped anywhere on the page and images pasted with
 * Ctrl+V / Cmd+V are accepted too (used on the analyzer page).
 *
 * By Dr. Saad Islam
 */
import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { Button } from '../../components/ui/Button.tsx'
import { IconLock, IconUpload } from '../../components/ui/icons.tsx'
import { cn } from '../../lib/cn.ts'
import { FILE_INPUT_ACCEPT } from './files.ts'
import { useCoarsePointer } from './hooks.ts'
import type { ItemSource } from './model.ts'

export interface DropZoneProps {
  onFiles: (files: File[], source: ItemSource) => void
  /** Smaller layout once images were added. */
  compact?: boolean
  /** Accept drops anywhere on the page and pasted images. */
  pageWide?: boolean
  disabled?: boolean
  /** Heading level of the zone title. */
  headingLevel?: 'h2' | 'h3'
  className?: string
}

function hasFiles(e: { dataTransfer: DataTransfer | null }): boolean {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
}

function pastedName(file: File, n: number): string {
  const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '')
  const t = new Date()
  const p = (x: number) => String(x).padStart(2, '0')
  return `Pasted image ${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}${n > 0 ? `-${n + 1}` : ''}.${ext}`
}

export function DropZone({ onFiles, compact = false, pageWide = false, disabled = false, headingLevel = 'h2', className }: DropZoneProps) {
  const fileRef = useRef<HTMLInputElement>(null)
  const depth = useRef(0)
  const [over, setOver] = useState(false)
  const [pageDrag, setPageDrag] = useState(false)
  const coarse = useCoarsePointer()
  const titleId = useId()
  const hintId = useId()
  const Heading = headingLevel

  // Keep the latest callback for the window listeners without re-binding them.
  const onFilesRef = useRef(onFiles)
  useEffect(() => {
    onFilesRef.current = onFiles
  }, [onFiles])

  useEffect(() => {
    if (!pageWide || disabled) return
    let winDepth = 0
    function onWinDragEnter(e: globalThis.DragEvent) {
      if (!hasFiles(e)) return
      winDepth++
      setPageDrag(true)
    }
    function onWinDragLeave(e: globalThis.DragEvent) {
      if (!hasFiles(e)) return
      winDepth = Math.max(0, winDepth - 1)
      if (winDepth === 0) setPageDrag(false)
    }
    function onWinDragOver(e: globalThis.DragEvent) {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    function onWinDrop(e: globalThis.DragEvent) {
      winDepth = 0
      setPageDrag(false)
      if (!hasFiles(e) || e.defaultPrevented) return
      e.preventDefault()
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length) onFilesRef.current(files, 'drop')
    }
    function onPaste(e: ClipboardEvent) {
      const target = e.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
        if (!(target instanceof HTMLInputElement && target.type === 'file')) return
      }
      const files: File[] = []
      const items = e.clipboardData?.items
      if (items) {
        for (const it of Array.from(items)) {
          if (it.kind !== 'file') continue
          const f = it.getAsFile()
          if (f) files.push(f)
        }
      }
      if (files.length === 0) return
      e.preventDefault()
      onFilesRef.current(
        files.map((f, i) => new File([f], f.name && f.name !== 'image.png' ? f.name : pastedName(f, i), { type: f.type })),
        'paste',
      )
    }
    window.addEventListener('dragenter', onWinDragEnter)
    window.addEventListener('dragleave', onWinDragLeave)
    window.addEventListener('dragover', onWinDragOver)
    window.addEventListener('drop', onWinDrop)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('dragenter', onWinDragEnter)
      window.removeEventListener('dragleave', onWinDragLeave)
      window.removeEventListener('dragover', onWinDragOver)
      window.removeEventListener('drop', onWinDrop)
      window.removeEventListener('paste', onPaste)
    }
  }, [pageWide, disabled])

  function openPicker() {
    if (!disabled) fileRef.current?.click()
  }

  function onDragEnter(e: DragEvent<HTMLDivElement>) {
    if (disabled || !hasFiles(e)) return
    e.preventDefault()
    depth.current++
    setOver(true)
  }
  function onDragOver(e: DragEvent<HTMLDivElement>) {
    if (disabled || !hasFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  function onDragLeave() {
    depth.current = Math.max(0, depth.current - 1)
    if (depth.current === 0) setOver(false)
  }
  function onDrop(e: DragEvent<HTMLDivElement>) {
    depth.current = 0
    setOver(false)
    setPageDrag(false)
    if (disabled || !hasFiles(e)) return
    e.preventDefault()
    const files = Array.from(e.dataTransfer.files)
    if (files.length) onFiles(files, 'drop')
  }

  const active = over || pageDrag

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      aria-describedby={hintId}
      data-testid="drop-zone"
      data-dragging={active || undefined}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button,a,input,label,select')) return
        openPicker()
      }}
      className={cn(
        'relative flex cursor-pointer flex-col items-center justify-center rounded-(--radius-card) border-2 border-dashed text-center transition-colors',
        compact ? 'gap-3 px-4 py-6 sm:px-6' : 'gap-4 px-5 py-8 sm:px-8 sm:py-12',
        active ? 'border-brand-500 bg-brand-50' : 'border-navy-200 bg-navy-50/50 hover:border-brand-400 hover:bg-brand-50/40',
        disabled && 'pointer-events-none opacity-60',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex items-center justify-center rounded-2xl bg-white text-brand-700 shadow-card ring-1 ring-navy-100',
          compact ? 'h-11 w-11' : 'h-14 w-14',
        )}
      >
        <IconUpload size={compact ? 22 : 28} />
      </span>
      <div>
        <Heading id={titleId} className={cn('font-semibold tracking-tight', compact ? 'text-base' : 'text-xl')}>
          {active ? 'Drop the images to analyze them' : compact ? 'Add more images' : 'Add a fundus photo or OCT scan'}
        </Heading>
        <p id={hintId} className={cn('mx-auto mt-1.5 max-w-md text-navy-700', compact ? 'text-sm' : 'text-[0.95rem] leading-6')}>
          {coarse
            ? compact
              ? 'Choose more image files.'
              : 'Choose retinal photo or OCT scan files saved on this device. JPG, PNG, WebP, BMP or GIF. You can add several images at once.'
            : compact
              ? 'Drag and drop, choose files' + (pageWide ? ' or paste an image.' : '.')
              : `Drag and drop images here, choose files${pageWide ? ', or paste an image (Ctrl+V or Cmd+V)' : ''}. JPG, PNG, WebP, BMP or GIF. You can add several images at once.`}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <Button
          onClick={openPicker}
          disabled={disabled}
          size={compact ? 'md' : 'lg'}
          leftIcon={<IconUpload size={18} />}
          data-testid="choose-files"
        >
          Choose images
        </Button>
      </div>
      {!compact ? (
        <p className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-800">
          <IconLock size={15} />
          Your image never leaves this device.
        </p>
      ) : null}
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={FILE_INPUT_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="file-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) onFiles(files, 'file')
        }}
      />
    </div>
  )
}

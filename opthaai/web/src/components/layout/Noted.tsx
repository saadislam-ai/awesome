/**
 * Margin notes. A block of the reading column with a note beside it: at
 * 64rem and wider the note sits in the 16rem margin column, level with the
 * top of its block; narrower, it follows the block in the flow with a thin
 * rule on its left, no wider than the block (the 40rem reading measure).
 * Use at most three notes per page.
 *
 *   <Noted n={1} note={<>OpthaAI is an educational screening aid... <Link to="/disclaimer">Terms</Link>.</>}>
 *     <p>It is a way to learn about your eyes, not a diagnosis.<NoteRef n={1} /> ...</p>
 *   </Noted>
 *
 * By Dr. Saad Islam
 */
import type { ReactNode } from 'react'
import { cn } from '../../lib/cn.ts'

export interface NotedProps {
  /** The block of the reading column (40rem wide at most). */
  children: ReactNode
  /** The note. Inline content or paragraphs; with `n`, start it with text so the number sits on its first line. */
  note?: ReactNode
  /** Footnote number shown before the note, matching a <NoteRef n={...} /> in the block. */
  n?: number
  /** id of the note (target of NoteRef); defaults to "note-{n}" when `n` is set. */
  noteId?: string
  className?: string
  /** Extra classes for the note, e.g. "lg:mt-8" to line it up with a part of the block lower down. */
  noteClassName?: string
}

/** A reading-column block with its margin note (beside it at 64rem and up, under it below). */
export function Noted({ children, note, n, noteId, className, noteClassName }: NotedProps) {
  const id = noteId ?? (n ? `note-${n}` : undefined)
  return (
    <div className={cn('lg:grid lg:grid-cols-[40rem_16rem] lg:items-start lg:gap-x-12', className)}>
      <div className="min-w-0 max-w-[40rem]">{children}</div>
      {note ? (
        <div
          role="note"
          id={id}
          className={cn(
            'mt-3 max-w-[40rem] border-l-2 border-rule pl-3 font-serif text-[0.9375rem] leading-normal text-ink-2 [&_p+p]:mt-2',
            'lg:mt-0 lg:border-l-0 lg:pt-1 lg:pl-0',
            noteClassName,
          )}
        >
          {n ? <span className="mr-1 align-[0.35em] font-sans text-[0.75rem] leading-none font-bold text-ink">{n}</span> : null}
          {note}
        </div>
      ) : null}
    </div>
  )
}

/** Superscript reference to a margin note ("1"), for a note that belongs to one sentence. */
export function NoteRef({ n, noteId }: { n: number; noteId?: string }) {
  return (
    <sup className="ml-[0.05em] font-sans text-[0.7rem] font-bold">
      <a href={`#${noteId ?? `note-${n}`}`} className="px-[0.1em] no-underline" aria-label={`Note ${n}`}>
        {n}
      </a>
    </sup>
  )
}

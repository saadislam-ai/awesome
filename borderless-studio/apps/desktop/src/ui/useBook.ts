/**
 * Editing the open book's settings. Changes are applied to the book in
 * memory at once (so every screen shows them) and written to book.json after
 * a short pause, and again when the screen is left.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { Book, Project } from '@borderless/core';
import { useStore } from '../state/store';
import { markPending, trackSave } from '../state/saving';
import { saveBeforeClose } from '../editor/closeGuard';

let timer: number | null = null;
let pending: Project | null = null;
let guarded = false;

/** Write a change still in its pause now. Resolves to true when nothing is left unsaved. */
function flush(): Promise<boolean> {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  const project = pending;
  pending = null;
  if (!project) return Promise.resolve(true);
  // Shown by the "Saving...", "Saved" or "Not saved" sign in the top bar (ui/SaveSign.tsx).
  return trackSave('book', project.saveBook(), {
    what: "The latest change to the book's settings could not be saved.",
    retry: () => {
      pending = project;
      void flush();
    },
  });
}

export function useBookEditor(): { project: Project; book: Book; update: (change: (book: Book) => void) => void; rev: number } {
  const project = useStore((s) => s.project)!;
  const touch = useStore((s) => s.touch);
  const rev = useStore((s) => s.rev);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    // Closing the window writes a change still in its pause first (editor/closeGuard.ts).
    if (!guarded) {
      guarded = true;
      saveBeforeClose(flush);
    }
    return () => {
      mounted.current = false;
      void flush();
    };
  }, []);
  const update = useCallback((change: (book: Book) => void) => {
    change(project.book);
    touch();
    pending = project;
    markPending('book');
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(flush, 500);
  }, [project, touch]);
  return { project, book: project.book, update, rev };
}

/** Save pending book settings now (before a build reads them from memory or disk). Resolves to true when saved. */
export function saveBookNow(): Promise<boolean> {
  return flush();
}

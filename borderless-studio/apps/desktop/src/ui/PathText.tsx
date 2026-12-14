/**
 * A file path or a file name as text on screen. Paths are always read left
 * to right, folder by folder; a folder or file name in Hebrew, Arabic,
 * Persian or Urdu is kept whole in its own direction, so the parts of the
 * path never swap places. Copying the text gives the path exactly as it is.
 */
import type { ReactNode } from 'react';

/** The parts of a path: names and the slashes between them, in order (odd places hold the slashes). */
export function pathParts(path: string): string[] {
  return path.split(/([\\/])/);
}

export function PathText(props: { path: string; className?: string; title?: string }): ReactNode {
  return (
    <span className={props.className} title={props.title} dir="ltr" translate="no">
      {pathParts(props.path).map((part, i) => (i % 2 === 1 ? part : part ? <bdi key={i}>{part}</bdi> : null))}
    </span>
  );
}

/** A file name inside a sentence, kept apart from the words around it. */
export function FileName(props: { name: string }): ReactNode {
  return <bdi translate="no">{props.name}</bdi>;
}

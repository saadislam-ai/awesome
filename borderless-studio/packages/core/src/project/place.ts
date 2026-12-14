/**
 * Where a piece of text sits in the book, in words: "The Crossing, The River"
 * for a scene in a chapter in a part. A chapter made of one scene is named by
 * the chapter alone, as the writer thinks of it as one piece of text.
 */
import { findNode, findParent, type Binder, type BinderNode } from '../model/book';
import { KIND_TITLES } from './templates';

const nameOf = (n: BinderNode) => n.title || KIND_TITLES[n.kind] || 'Untitled';

/** The only scene of a chapter that has no text of its own, or null. */
export function onlySceneOf(node: BinderNode | null): BinderNode | null {
  if (!node || node.file || node.type !== 'chapter') return null;
  const kids = node.children ?? [];
  return kids.length === 1 && kids[0].type === 'doc' && kids[0].file ? kids[0] : null;
}

/** The names from the outermost part or chapter down to the item (the front, manuscript and back groups are left out). */
export function placeInBook(binder: Binder, id: string): string[] {
  let at: BinderNode | null = findNode(binder, id);
  if (!at) return [];
  const parent = findParent(binder, at.id);
  // The only scene of a chapter is named by its chapter.
  if (parent && onlySceneOf(parent)?.id === at.id) at = parent;
  const names: string[] = [];
  while (at && !at.role) {
    names.unshift(nameOf(at));
    at = findParent(binder, at.id);
  }
  return names;
}

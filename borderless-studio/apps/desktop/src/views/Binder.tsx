/**
 * The binder: the structure of the book as a tree. Front matter, the
 * manuscript (parts, chapters, scenes) and back matter. Items can be dragged
 * to reorder them, renamed in place, left out of exports, or moved to the
 * trash. The trash at the foot of the binder lists what was moved there, to
 * put back or, when asked twice, to delete for good.
 *
 * Keyboard: the tree is one stop for Tab; the arrows move, Enter opens, F2
 * renames, Shift+F10 or the Menu key opens the item's menu.
 */
import { useEffect, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { ArrowDown, ArrowUp, BookMarked, ChevronDown, ChevronRight, EyeOff, FileText, Layers, Plus, RotateCcw, Trash2, Wand2 } from 'lucide-react';
import {
  BACK_KINDS, FRONT_KINDS, GENERATED_KINDS, KIND_TITLES, findParent, walkBinder,
  type BinderNode, type NewNodeSpec, type SectionKind, type TrashItem,
} from '@borderless/core';
import { useStore } from '../state/store';
import { Menu, Modal, fmtNumber, onMenuKey, type MenuItem } from '../ui/kit';
import { chapterImportMenuItem } from './ImportWizard';
import { saveAll } from '../editor/closeGuard';

type DropPos = 'before' | 'after' | 'inside';

function sumWords(node: BinderNode, counts: Map<string, number>): number {
  let n = node.file ? (counts.get(node.id) ?? 0) : 0;
  for (const c of node.children ?? []) n += sumWords(c, counts);
  return n;
}

const UNIQUE_KINDS = new Set<SectionKind>(['half-title', 'title-page', 'copyright', 'toc', 'also-by', 'index', 'endnotes']);

function specForKind(kind: SectionKind): NewNodeSpec {
  const generated = GENERATED_KINDS.has(kind);
  return { type: 'doc', kind, title: KIND_TITLES[kind] ?? kind, generated, text: generated ? undefined : '' };
}

export function Binder(props: { counts: Map<string, number> }) {
  const project = useStore((s) => s.project)!;
  const activeId = useStore((s) => s.activeDocId);
  const selectDoc = useStore((s) => s.selectDoc);
  const touch = useStore((s) => s.touch);
  const toast = useStore((s) => s.toast);
  const toastError = useStore((s) => s.toastError);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; pos: DropPos } | null>(null);
  const rev = useStore((s) => s.rev);
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [trashOpen, setTrashOpen] = useState(false);
  const [forGood, setForGood] = useState<TrashItem | null>(null);
  // An item to give the keyboard focus to once it is on screen: the next item after one moved to the trash, one put back.
  // A group left empty gives it to its "Add to" button.
  const [focusAt, setFocusAt] = useState<{ id: string } | { group: string } | null>(null);
  const setFocusId = (id: string) => setFocusAt({ id });
  useEffect(() => {
    if (!focusAt) return;
    const el = 'id' in focusAt
      ? document.querySelector<HTMLElement>(`.binder .node[data-node-id="${CSS.escape(focusAt.id)}"]`)
      : document.querySelector<HTMLElement>(`.binder [data-group-id="${CSS.escape(focusAt.group)}"] .tree-group button`);
    if (el) {
      el.focus();
      setFocusAt(null);
    }
  });
  // The trash is read again whenever the binder changes (something moved there, or put back).
  useEffect(() => {
    let alive = true;
    void project.listTrash().then((list) => alive && setTrash(list), () => alive && setTrash([]));
    return () => {
      alive = false;
    };
  }, [project, rev]);

  /** Put an item from the trash back where it was, and open it. */
  const putBack = async (id: string, title: string) => {
    try {
      const node = await project.restoreFromTrash(id);
      touch();
      const doc = node.file ? node : node.children?.find((c) => c.file);
      if (doc) selectDoc(doc.id);
      setFocusId(node.id);
      toast('ok', `"${title}" is back in the binder.`);
    } catch (e) {
      toastError(`"${title}" could not be put back.`, e, { todo: 'It is still in the trash at the foot of the binder. Try again in a moment.' });
    }
  };
  const deleteForGood = async (item: TrashItem) => {
    setForGood(null);
    try {
      await project.deleteFromTrash(item.id);
      setTrash((list) => list.filter((x) => x.id !== item.id));
      toast('ok', `"${item.title}" was deleted for good.`);
    } catch (e) {
      toastError(`"${item.title}" was not deleted.`, e);
    }
  };

  const run = async (fn: () => Promise<unknown>, what = 'The change to the binder could not be made.') => {
    try {
      await fn();
      touch();
    } catch (e) {
      toastError(what, e);
    }
  };

  const add = (parentId: string, spec: NewNodeSpec, index?: number) =>
    run(async () => {
      const node = await project.addNode(parentId, spec, index);
      const target = node.file ? node : (node.children?.find((c) => c.file) ?? node);
      selectDoc(target.id);
      if (!GENERATED_KINDS.has(node.kind)) setRenaming(node.id);
    });

  const kindsMenu = (root: BinderNode, kinds: SectionKind[]): MenuItem[] => {
    const present = new Set((root.children ?? []).map((c) => c.kind));
    return kinds
      .filter((k) => !(UNIQUE_KINDS.has(k) && present.has(k)))
      .map((k) => ({ label: KIND_TITLES[k] ?? k, icon: GENERATED_KINDS.has(k) ? <Wand2 size={14} /> : <FileText size={14} />, onClick: () => void add(root.id, specForKind(k)) }));
  };

  const groupMenu = (root: BinderNode): MenuItem[] => {
    if (root.role === 'front') return [{ heading: 'Add to front matter' }, ...kindsMenu(root, FRONT_KINDS)];
    if (root.role === 'back') return [{ heading: 'Add to back matter' }, ...kindsMenu(root, BACK_KINDS)];
    return [
      { label: 'New chapter', hint: 'One piece of text', icon: <BookMarked size={14} />, onClick: () => void add(root.id, { type: 'chapter', kind: 'chapter', title: 'New chapter', numbered: true, text: '' }) },
      { label: 'New chapter in scenes', hint: 'Several pieces you can move about; a scene break is printed between them', icon: <BookMarked size={14} />, onClick: () => void add(root.id, { type: 'chapter', kind: 'chapter', title: 'New chapter', numbered: true, children: [{ type: 'doc', kind: 'scene', title: 'Scene 1', text: '' }] }) },
      { label: 'New part', icon: <Layers size={14} />, onClick: () => void add(root.id, { type: 'part', kind: 'part', title: 'New part' }) },
      chapterImportMenuItem(),
    ];
  };

  const nodeMenu = (node: BinderNode): MenuItem[] => {
    const parent = findParent(project.binder, node.id);
    const index = parent?.children?.indexOf(node) ?? 0;
    const items: MenuItem[] = [];
    if (node.type === 'part') {
      items.push({ label: 'New chapter in this part', hint: 'One piece of text', icon: <BookMarked size={14} />, onClick: () => void add(node.id, { type: 'chapter', kind: 'chapter', title: 'New chapter', numbered: true, text: '' }) });
      items.push({ label: 'New chapter in scenes in this part', hint: 'Several pieces you can move about; a scene break is printed between them', icon: <BookMarked size={14} />, onClick: () => void add(node.id, { type: 'chapter', kind: 'chapter', title: 'New chapter', numbered: true, children: [{ type: 'doc', kind: 'scene', title: 'Scene 1', text: '' }] }) });
    }
    if (node.type === 'chapter') {
      items.push({ label: 'New scene in this chapter', icon: <FileText size={14} />, onClick: () => void add(node.id, { type: 'doc', kind: 'scene', title: `Scene ${(node.children?.length ?? 0) + 1}`, text: '' }) });
      if (parent) items.push({ label: 'New chapter after this one', icon: <BookMarked size={14} />, onClick: () => void add(parent.id, { type: 'chapter', kind: 'chapter', title: 'New chapter', numbered: true, text: '' }, index + 1) });
    }
    if (node.type === 'doc' && node.kind === 'scene' && parent) {
      items.push({ label: 'New scene after this one', icon: <FileText size={14} />, onClick: () => void add(parent.id, { type: 'doc', kind: 'scene', title: 'New scene', text: '' }, index + 1) });
    }
    if (items.length) items.push({ separator: true });
    items.push({ label: 'Rename', onClick: () => setRenaming(node.id) });
    // Moving without the mouse (dragging does the same).
    const siblings = parent?.children ?? [];
    if (parent && index > 0) items.push({ label: 'Move up', icon: <ArrowUp size={14} />, onClick: () => void run(() => project.moveNode(node.id, parent.id, index - 1), 'The item was not moved.') });
    if (parent && index < siblings.length - 1) items.push({ label: 'Move down', icon: <ArrowDown size={14} />, onClick: () => void run(() => project.moveNode(node.id, parent.id, index + 2), 'The item was not moved.') });
    items.push({
      label: node.include === false ? 'Include in exports' : 'Leave out of exports',
      icon: <EyeOff size={14} />,
      onClick: () => void run(() => project.updateNode(node.id, { include: node.include === false })),
    });
    if (GENERATED_KINDS.has(node.kind) && node.kind !== 'toc' && node.kind !== 'index') {
      items.push(
        node.generated
          ? { label: 'Write this page by hand instead', onClick: () => void run(async () => { await project.setGenerated(node.id, false); selectDoc(node.id); }) }
          : { label: 'Build this page automatically again', onClick: () => void run(() => project.setGenerated(node.id, true)) },
      );
    }
    items.push({ separator: true });
    items.push({
      label: 'Move to trash',
      icon: <Trash2 size={14} />,
      danger: true,
      onClick: () =>
        void run(async () => {
          const title = node.title || KIND_TITLES[node.kind] || 'The item';
          // The open document may be the item itself or anywhere inside it (a scene in a chapter in a part).
          let open = false;
          if (activeId !== null) walkBinder([node], (n) => { if (n.id === activeId) open = true; });
          // Its latest words are saved first, so they go to the trash with it.
          if (open) await saveAll().catch(() => false);
          // The keyboard goes on to the next item (or the one before, or the item around it).
          const siblings = parent?.children ?? [];
          const at = siblings.indexOf(node);
          const next = siblings[at + 1] ?? siblings[at - 1] ?? (parent && parent.type !== 'group' ? parent : null);
          const id = await project.removeNode(node.id);
          if (open) selectDoc(null);
          if (next) setFocusId(next.id);
          else if (parent) setFocusAt({ group: parent.id });
          toast('info', `"${title}" was moved to the trash at the foot of the binder.`, { action: { label: 'Put it back', run: () => putBack(id, title) } });
        }, `"${node.title}" was not moved to the trash.`),
    });
    return items;
  };

  const onDragOver = (e: DragEvent, node: BinderNode) => {
    if (!dragId || dragId === node.id) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - rect.top) / rect.height;
    const container = node.type !== 'doc';
    const pos: DropPos = container ? (y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside') : y < 0.5 ? 'before' : 'after';
    if (!drop || drop.id !== node.id || drop.pos !== pos) setDrop({ id: node.id, pos });
  };

  const onDrop = (e: DragEvent, node: BinderNode) => {
    e.preventDefault();
    const d = drop;
    const id = dragId;
    setDrop(null);
    setDragId(null);
    if (!d || !id) return;
    void run(async () => {
      let ok: boolean;
      if (d.pos === 'inside') {
        ok = await project.moveNode(id, node.id, node.children?.length ?? 0);
        setCollapsed((c) => { const n = new Set(c); n.delete(node.id); return n; });
      } else {
        const parent = findParent(project.binder, node.id);
        if (!parent) return;
        const idx = parent.children!.indexOf(node) + (d.pos === 'after' ? 1 : 0);
        ok = await project.moveNode(id, parent.id, idx);
      }
      if (!ok) toast('warn', 'That item cannot be moved there.');
    });
  };

  // The keyboard reaches the tree at one item (the open document, or the first item); the arrow keys move from there.
  const visible: string[] = [];
  const walk = (nodes: BinderNode[]) => {
    for (const n of nodes) {
      visible.push(n.id);
      if (n.children?.length && !collapsed.has(n.id)) walk(n.children);
    }
  };
  for (const r of project.binder.roots) walk(r.children ?? []);
  const tabStop = activeId && visible.includes(activeId) ? activeId : visible[0];

  const onNodeKey = (e: KeyboardEvent<HTMLDivElement>, node: BinderNode, hasKids: boolean, open: boolean) => {
    if (e.target !== e.currentTarget) return;
    const all = [...(e.currentTarget.closest('.tree')?.querySelectorAll<HTMLElement>('.node[data-node-id]') ?? [])];
    const at = all.indexOf(e.currentTarget);
    const focus = (i: number) => all[Math.max(0, Math.min(all.length - 1, i))]?.focus();
    const toggle = (expand: boolean) => setCollapsed((c) => { const n = new Set(c); if (expand) n.delete(node.id); else n.add(node.id); return n; });
    if (e.key === 'ArrowDown') { e.preventDefault(); focus(at + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focus(at - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focus(0); }
    else if (e.key === 'End') { e.preventDefault(); focus(all.length - 1); }
    else if (e.key === 'ArrowRight' && hasKids && !open) { e.preventDefault(); toggle(true); }
    else if (e.key === 'ArrowLeft' && hasKids && open) { e.preventDefault(); toggle(false); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectDoc(node.id); }
    else if (e.key === 'F2') { e.preventDefault(); setRenaming(node.id); }
    else onMenuKey<HTMLDivElement>((x, y) => { selectDoc(node.id); setMenu({ x, y, items: nodeMenu(node) }); })(e);
  };

  const renderNode = (node: BinderNode, depth: number) => {
    const hasKids = (node.children?.length ?? 0) > 0;
    const open = !collapsed.has(node.id);
    const words = sumWords(node, props.counts);
    // A page built automatically shows the wand even when it still has a text file from a time it was written by hand.
    const Icon = node.type === 'part' ? Layers : node.type === 'chapter' ? BookMarked : node.generated ? Wand2 : FileText;
    const cls = ['node', node.type, activeId === node.id ? 'active' : '', node.include === false ? 'excluded' : '', drop?.id === node.id ? `drop-${drop.pos}` : ''].join(' ');
    return (
      <div key={node.id}>
        <div
          className={cls}
          style={{ paddingLeft: 6 + depth * 14 }}
          draggable={renaming !== node.id}
          onDragStart={(e) => { setDragId(node.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', node.id); }}
          onDragEnd={() => { setDragId(null); setDrop(null); }}
          onDragOver={(e) => onDragOver(e, node)}
          onDragLeave={() => drop?.id === node.id && setDrop(null)}
          onDrop={(e) => onDrop(e, node)}
          onClick={() => selectDoc(node.id)}
          onDoubleClick={() => setRenaming(node.id)}
          onContextMenu={(e: MouseEvent) => { e.preventDefault(); selectDoc(node.id); setMenu({ x: e.clientX, y: e.clientY, items: nodeMenu(node) }); }}
          onKeyDown={(e) => onNodeKey(e, node, hasKids, open)}
          title={node.include === false ? 'Left out of exports' : undefined}
          data-node-id={node.id}
          role="treeitem"
          aria-label={`${node.title || KIND_TITLES[node.kind] || 'Untitled'}${words > 0 ? `, ${fmtNumber(words)} words` : ''}${node.include === false ? ', left out of exports' : ''}`}
          aria-level={depth + 1}
          aria-selected={activeId === node.id}
          aria-expanded={hasKids ? open : undefined}
          tabIndex={node.id === tabStop ? 0 : -1}
        >
          <span
            className="twisty"
            onClick={(e) => {
              if (!hasKids) return;
              e.stopPropagation();
              setCollapsed((c) => { const n = new Set(c); if (n.has(node.id)) n.delete(node.id); else n.add(node.id); return n; });
            }}
          >
            {hasKids ? open ? <ChevronDown size={13} /> : <ChevronRight size={13} /> : null}
          </span>
          <Icon size={14} className="kind-icon" aria-hidden="true" />
          {renaming === node.id ? (
            <input
              className="rename"
              dir="auto"
              autoFocus
              defaultValue={node.title}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => { const v = e.currentTarget.value.trim(); setRenaming(null); if (v && v !== node.title) void run(() => project.updateNode(node.id, { title: v })); }}
              onKeyDown={(e) => {
                // Enter keeps the new name and Escape the old one; either way the keyboard stays on the item.
                const item = e.currentTarget.closest<HTMLElement>('.node');
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (item) item.focus();
                  else e.currentTarget.blur();
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setRenaming(null);
                  setFocusId(node.id);
                }
              }}
            />
          ) : (
            <span className="name">{node.title || KIND_TITLES[node.kind] || 'Untitled'}</span>
          )}
          {node.type === 'doc' && node.file && node.status && <span className={`status-dot ${node.status}`} title={`Status: ${node.status}`} />}
          {words > 0 && <span className="count">{fmtNumber(words)}</span>}
        </div>
        {hasKids && open && node.children!.map((c) => renderNode(c, depth + 1))}
      </div>
    );
  };

  return (
    <div className="pane binder">
      <div className="head">
        <h3 className="grow">Binder</h3>
      </div>
      <div className="tree">
        {project.binder.roots.map((root) => (
          <div key={root.id} data-group-id={root.id}>
            <div
              className={`tree-group${drop?.id === root.id ? ' drop-inside' : ''}`}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); setDrop({ id: root.id, pos: 'inside' }); } }}
              onDrop={(e) => onDrop(e, root)}
            >
              {root.title}
              <span className="count" style={{ fontWeight: 400, letterSpacing: 0 }}>{sumWords(root, props.counts) > 0 ? fmtNumber(sumWords(root, props.counts)) : ''}</span>
              <button aria-label={`Add to ${root.title.toLowerCase()}`}
                className="btn ghost icon small"
                title={`Add to ${root.title.toLowerCase()}`}
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, items: groupMenu(root) }); }}
              >
                <Plus size={14} />
              </button>
            </div>
            <div role="tree" aria-label={root.title}>{(root.children ?? []).map((c) => renderNode(c, 0))}</div>
            {(root.children ?? []).length === 0 && <div className="small faint" style={{ padding: '2px 10px 6px' }}>Nothing here yet.</div>}
          </div>
        ))}
        <div className="trash-place">
          <button className="tree-group trash-toggle" aria-expanded={trashOpen} onClick={() => setTrashOpen(!trashOpen)}
            title="Chapters, scenes and pages you moved to the trash. Put them back from here.">
            {trashOpen ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
            <Trash2 size={13} aria-hidden="true" />
            <span className="grow">Trash</span>
            <span className="count" style={{ fontWeight: 400, letterSpacing: 0 }}>{trash.length > 0 ? trash.length : ''}</span>
          </button>
          {trashOpen && (
            <ul className="trash-list" aria-label="Trash">
              {trash.length === 0 && <li className="small faint" style={{ padding: '2px 10px 6px' }}>The trash is empty.</li>}
              {trash.map((item) => (
                <li key={item.id} className="trash-item">
                  <div className="trash-name">{item.title || KIND_TITLES[item.kind] || 'Untitled'}</div>
                  <div className="small dim">
                    {trashDate(item.removedAt)}
                    {item.words > 0 ? `, ${fmtNumber(item.words)} word${item.words === 1 ? '' : 's'}` : ', no text'}
                    {item.from ? `, from ${item.from}` : ''}
                  </div>
                  <div className="row" style={{ gap: 4, marginTop: 3 }}>
                    <button className="btn small" onClick={() => void putBack(item.id, item.title)} aria-label={`Put back "${item.title}"`}>
                      <RotateCcw size={12} aria-hidden="true" /> Put back
                    </button>
                    <button className="btn small ghost danger" onClick={() => setForGood(item)} aria-label={`Delete "${item.title}" for good`}>
                      Delete for good
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {menu && <Menu x={menu.x} y={menu.y} items={menu.items} label="Binder" onClose={() => setMenu(null)} />}
      {forGood && (
        <Modal
          title={`Delete "${forGood.title}" for good?`}
          onClose={() => setForGood(null)}
          footer={
            <>
              <button className="btn" onClick={() => setForGood(null)}>Cancel</button>
              <button className="btn danger" onClick={() => void deleteForGood(forGood)}>Delete for good</button>
            </>
          }
        >
          <p>
            {forGood.words > 0
              ? `Its text (${fmtNumber(forGood.words)} word${forGood.words === 1 ? '' : 's'}) cannot be brought back after this.`
              : 'It cannot be brought back after this.'}
          </p>
          <p className="dim">To keep it, choose Cancel: it stays in the trash and does not appear in the book.</p>
        </Modal>
      )}
    </div>
  );
}

/** "14 Dec, 2:24 pm" for something moved to the trash this year; with the year otherwise. */
function trashDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Moved to the trash earlier';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `Moved ${d.toLocaleString('en-AU', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), hour: 'numeric', minute: '2-digit' })}`;
}

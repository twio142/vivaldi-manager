import type { TargetedDragEvent } from 'preact';
import type { WorkspaceIcon as Icon, MoveTabsArgs, StackColor, Tab } from '../protocol/types';
import type { Drop } from '../state/drop';
import type { Row } from '../state/rows';
import type { RowMatch } from '../state/search';
import type { TabsViewState } from '../state/tabsView';
import { useEffect, useRef, useState } from 'preact/hooks';
import { STACK_COLORS } from '../protocol/types';
import { draggedKeys as computeDraggedKeys, computeDrop } from '../state/drop';
import { rowTabs, tabKey } from '../state/rows';
import { Favicon } from './Favicon';
import { Highlight } from './Highlight';
import { IconClose } from './IconClose';

const fitted = new Map<string, string>();

/** Crops an SVG's viewBox to what it draws, so icons with and without built-in padding render at one size. */
function fit(svg: string): string {
  let out = fitted.get(svg);
  if (out !== undefined)
    return out;
  out = svg;
  const host = document.createElement('div');
  host.style.cssText = 'position: absolute; visibility: hidden';
  host.innerHTML = svg;
  const el = host.querySelector('svg');
  if (el) {
    // getBBox needs layout.
    document.body.append(host);
    const { x, y, width, height } = el.getBBox();
    host.remove();
    if (width > 0 && height > 0) {
      // getBBox leaves out strokes and anti-aliased edges, so a tight crop would clip them.
      const pad = Math.max(width, height) / 16;
      const side = Math.max(width, height) + 2 * pad;
      el.setAttribute('viewBox', `${x - (side - width) / 2} ${y - (side - height) / 2} ${side} ${side}`);
      out = el.outerHTML;
    }
  }
  fitted.set(svg, out);
  return out;
}

function WorkspaceIcon({ icon }: { icon: Icon }) {
  if ('emoji' in icon)
    return <span class="ws-icon">{icon.emoji}</span>;
  // Vivaldi's SVG icons are monochrome; a mask lets them take the text color.
  const url = `url("data:image/svg+xml,${encodeURIComponent(fit(icon.svg))}")`;
  return <span class="ws-icon svg" style={`mask-image: ${url}`} />;
}

function AudioIcon({ tab }: { tab: Tab }) {
  if (!tab.muted && !tab.audible)
    return null;
  const label = tab.muted ? 'Muted' : 'Playing audio';
  return (
    <svg class="audio" viewBox="0 0 16 16" role="img" aria-label={label}>
      <title>{label}</title>
      <path d="M2 6h2.5L8 3v10L4.5 10H2z" fill="currentColor" />
      {tab.muted
        ? (
            <path d="M10.5 6l4 4M14.5 6l-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none" />
          )
        : (
            <path d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.5 6.5 0 0 1 0 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none" />
          )}
    </svg>
  );
}

function PinIcon() {
  return (
    <svg class="pin" viewBox="2 0 11 16" role="img" aria-label="Pinned">
      <title>Pinned</title>
      <path d="M6 2h4l-.5 4 2.5 2.5v1H4v-1L6.5 6z" fill="currentColor" />
      <path d="M8 9.5V14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  );
}

function Dot({ color, chosen = false }: { color: StackColor | null, chosen?: boolean }) {
  const classes = ['dot', color === null && 'none', chosen && 'chosen'].filter(Boolean).join(' ');
  return (
    <span
      class={classes}
      style={color
        ? `background: ${STACK_COLORS[color].rgb}`
        : undefined}
      title={color ? STACK_COLORS[color].name : 'No color'}
    />
  );
}

function RenameInput({ draft, onDraft }: { draft: string, onDraft: (draft: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      class="title rename"
      value={draft}
      spellcheck={false}
      onInput={e => onDraft(e.currentTarget.value)}
    />
  );
}

/** How the focused stack row is being edited, if it is. */
type Editing
  = | { mode: 'rename', draft: string, onDraft: (draft: string) => void }
    | { mode: 'color', colors: (StackColor | null)[], index: number };

function RowContent({
  row,
  editing,
  match,
  onClose,
}: {
  row: Row
  editing?: Editing
  match?: RowMatch
  onClose: (tabIds: number[]) => void
}) {
  switch (row.kind) {
    case 'workspace':
      return (
        <>
          <WorkspaceIcon icon={row.workspace.icon} />
          <span class="title">{row.workspace.name}</span>
          <span class="count">{row.workspace.tabCount}</span>
        </>
      );
    case 'stack':
      return (
        <>
          <IconClose label="Close stack" onClose={() => onClose(row.stack.tabs.map(t => t.id))}>
            <Dot color={row.stack.color} />
          </IconClose>
          {editing?.mode === 'rename'
            ? (
                <RenameInput draft={editing.draft} onDraft={editing.onDraft} />
              )
            : editing?.mode === 'color'
              ? (
            // The color choices take the name's place.
                  <span class="title colors">
                    {editing.colors.map((color, i) => (
                      <Dot key={color ?? 'none'} color={color} chosen={i === editing.index} />
                    ))}
                  </span>
                )
              : (
                  <span class="title">
                    <Highlight text={row.stack.name} positions={match?.positions} />
                  </span>
                )}
          {row.stack.tabs.every(t => t.pinned) && <PinIcon />}
          <span class="count">{row.stack.tabs.length}</span>
        </>
      );
    case 'tab':
      return (
        <>
          <IconClose label="Close tab" onClose={() => onClose([row.tab.id])}>
            <Favicon pageUrl={row.tab.url} iconUrl={row.tab.favIconUrl} />
          </IconClose>
          <span class="title">
            <Highlight
              text={row.tab.title || row.tab.url}
              positions={match?.field === 'title'
                ? match.positions
                : undefined}
            />
          </span>
          {match?.field === 'url' && (
            // Matched by URL: show it, since the title alone wouldn't explain the match.
            <span class="url">
              <Highlight text={row.tab.url} positions={match.positions} />
            </span>
          )}
          <AudioIcon tab={row.tab} />
          {/* A stacked tab's pin already shows on its stack row. */}
          {row.tab.pinned && row.stackId === null && <PinIcon />}
        </>
      );
  }
}

const DRAG_TYPE = 'application/x-vivaldi-manager-row';

type DragHandler = (e: TargetedDragEvent<HTMLLIElement>) => void;

interface DragProps {
  draggable: boolean
  /** Being dragged: the row itself, or a tab of the dragged stack. */
  dragged: boolean
  /** Draw the drop line on this edge. */
  dropEdge: 'top' | 'bottom' | null
  onDragStart: DragHandler
  onDragOver: DragHandler
  onDrop: DragHandler
  onDragEnd: DragHandler
}

function RowItem({
  row,
  focused,
  selected,
  moving,
  editing,
  match,
  onClose,
  onActivate,
  drag,
}: {
  row: Row
  focused: boolean
  selected: boolean
  moving: boolean
  editing?: Editing
  match?: RowMatch
  onClose: (tabIds: number[]) => void
  onActivate: (tabId: number) => void
  drag: DragProps
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focused)
      ref.current?.scrollIntoView({ block: 'nearest' });
  }, [focused]);
  const classes = [
    'row',
    row.kind,
    row.kind === 'tab' && row.stackId !== null && 'stacked',
    row.kind === 'tab' && row.tab.active && 'active',
    row.kind === 'tab' && row.tab.discarded && 'discarded',
    row.kind === 'workspace' && row.workspace.tabCount === 0 && 'empty',
    focused && 'focused',
    selected && 'selected',
    moving && 'moving',
    drag.dragged && 'dragged',
    drag.dropEdge && `drop-${drag.dropEdge}`,
  ].filter(Boolean);
  return (
    <li
      ref={ref}
      class={classes.join(' ')}
      aria-selected={focused}
      draggable={drag.draggable}
      onDragStart={drag.onDragStart}
      onDragOver={drag.onDragOver}
      onDrop={drag.onDrop}
      onDragEnd={drag.onDragEnd}
      onClick={row.kind === 'tab'
        ? () => onActivate(row.tab.id)
        : undefined}
    >
      <RowContent row={row} editing={editing} match={match} onClose={onClose} />
    </li>
  );
}

const GHOST_ROWS = 4;

/**
 * The image under the pointer while several tabs are dragged: copies of the dragged rows (the first
 * few, then a count of the rest), instead of the browser's picture of the one row grabbed. The
 * browser snapshots it during `dragstart`, so it's removed right after.
 */
function setDragGhost(e: TargetedDragEvent<HTMLLIElement>, rows: Row[], keys: Set<string>) {
  const list = e.currentTarget.parentElement;
  if (!e.dataTransfer || !list)
    return;
  // List items line up with `rows` one to one.
  const dragged = rows.flatMap((row, i) => (keys.has(row.key)
    ? [
        { row, item: list.children[i]! },
      ]
    : []));
  const shown = dragged.slice(0, GHOST_ROWS);
  const ghost = document.createElement('ul');
  ghost.className = 'rows drag-ghost';
  ghost.style.width = `${list.clientWidth}px`;
  for (const { item } of shown) {
    const copy = item.cloneNode(true) as HTMLElement;
    copy.classList.remove('focused', 'dragged', 'drop-top', 'drop-bottom');
    ghost.append(copy);
  }
  const rest = dragged.slice(GHOST_ROWS).filter(({ row }) => row.kind === 'tab').length;
  if (rest > 0) {
    const more = document.createElement('li');
    more.className = 'row more';
    more.textContent = `+${rest} more`;
    ghost.append(more);
  }
  document.body.append(ghost);
  const rect = e.currentTarget.getBoundingClientRect();
  e.dataTransfer.setDragImage(ghost, e.clientX - rect.left, 10);
  setTimeout(() => ghost.remove());
}

export function TabsList({
  rows,
  matches,
  view,
  onDraft,
  onClose,
  onActivate,
  onMove,
}: {
  rows: Row[]
  /** Search matches, for highlighting. */
  matches?: ReadonlyMap<string, RowMatch>
  view: TabsViewState
  onDraft: (draft: string) => void
  onClose: (tabIds: number[]) => void
  onActivate: (tabId: number) => void
  /** `selection`: the selection was moved, not just the dragged row. */
  onMove: (args: MoveTabsArgs, selection: boolean) => void
}) {
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const endDrag = () => {
    setDragKey(null);
    setDrop(null);
  };
  // Dragging works on the full list only: not while searching (rows are filtered) or editing.
  const canDrag = view.mode === 'normal';
  const draggedKeys = dragKey === null
    ? new Set<string>()
    : computeDraggedKeys(rows, dragKey, view.selection);

  const dragProps = (row: Row): DragProps => ({
    draggable: canDrag && row.kind !== 'workspace',
    dragged: draggedKeys.has(row.key),
    dropEdge: drop?.indicator.key === row.key
      ? drop.indicator.edge
      : null,
    onDragStart: (e) => {
      if (!e.dataTransfer)
        return;
      e.dataTransfer.effectAllowed = 'move';
      // A private type, so the drag can't drop a URL into Vivaldi's tab bar or another app.
      e.dataTransfer.setData(DRAG_TYPE, row.key);
      const keys = computeDraggedKeys(rows, row.key, view.selection);
      if (rows.filter(r => r.kind === 'tab' && keys.has(r.key)).length > 1)
        setDragGhost(e, rows, keys);
      setDragKey(row.key);
    },
    onDragOver: (e) => {
      if (dragKey === null)
        return;
      const rect = e.currentTarget.getBoundingClientRect();
      const half = e.clientY < rect.top + rect.height / 2
        ? 'top'
        : 'bottom';
      const next = computeDrop(rows, dragKey, row.key, half, view.selection);
      if (next) {
        e.preventDefault();
        if (e.dataTransfer)
          e.dataTransfer.dropEffect = 'move';
      }
      // Dragover fires continuously; only re-render when the drop spot changes.
      if (JSON.stringify(next) !== JSON.stringify(drop))
        setDrop(next);
    },
    onDrop: (e) => {
      e.preventDefault();
      if (drop)
        onMove(drop.args, drop.selection);
      endDrag();
    },
    onDragEnd: endDrag,
  });

  // In move mode the moving rows are marked: the selection, else the focused row (a stack with all
  // its tabs, which move with it).
  const focusedRow = rows.find(r => r.key === view.focus);
  const moving = new Set<string>();
  if (view.mode === 'move' && view.selection.size > 0) {
    for (const r of rows) {
      if (r.kind !== 'workspace' && rowTabs(r).every(t => view.selection.has(t.id)))
        moving.add(r.key);
    }
  } else if (view.mode === 'move' && focusedRow) {
    moving.add(focusedRow.key);
    if (focusedRow.kind === 'stack') {
      for (const t of focusedRow.stack.tabs) moving.add(tabKey(t.id));
    }
  }
  const editing: Editing | undefined
    = view.mode === 'rename'
      ? { mode: 'rename', draft: view.draft, onDraft }
      : view.mode === 'color'
        ? { mode: 'color', colors: view.colors, index: view.colorIndex }
        : undefined;
  const isSelected = (row: Row) =>
    row.kind === 'tab'
      ? view.selection.has(row.tab.id)
      : row.kind === 'stack' && row.stack.tabs.every(t => view.selection.has(t.id));

  return (
    <ul class="rows" role="listbox">
      {rows.map(row => (
        <RowItem
          key={row.key}
          row={row}
          focused={row.key === view.focus}
          selected={isSelected(row)}
          moving={moving.has(row.key)}
          editing={row.key === view.focus
            ? editing
            : undefined}
          match={matches?.get(row.key)}
          onClose={onClose}
          onActivate={onActivate}
          drag={dragProps(row)}
        />
      ))}
    </ul>
  );
}

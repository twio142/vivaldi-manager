import type { MoveTabsArgs, Workspace, WorkspaceItem } from '../protocol/types';
import type { Row } from './rows';
import { mixesPinned, selectedRows, selectionAsRow } from './move';
import { rowTabs, stackKey, tabKey } from './rows';

// Drag and drop: where a dragged row (a tab, or a whole stack) lands when dropped on the top or
// bottom half of another row.
//
// - Loose tab: before or after it.
// - Tab inside a stack: before or after it, joining the stack (a stack is dropped after the whole
//   target stack instead, since stacks can't nest).
// - Stack row: top half goes before the stack. Bottom half joins it at the top (a tab), or goes
//   after the whole stack (a stack).
// - Workspace row: the top of that workspace, or into it when it's empty.
//
// Dragging a selected row drags the whole selection, like move mode: as that row when it's one tab
// or exactly one stack, otherwise as a block of loose tabs (`tabIds`) that lands like a single tab
// would. Dragging a row that isn't selected drags only that row.

export type Half = 'top' | 'bottom';

export interface Drop {
  args: MoveTabsArgs
  /** Where to draw the drop line: the edge of this row. */
  indicator: { key: string, edge: Half }
  /** The selection was dragged, not just the row under the pointer. */
  selection: boolean
}

/** What's being dragged. */
interface Dragged {
  moving: Pick<MoveTabsArgs, 'tabIds' | 'stackIds'>
  /** Every tab that moves, stacked or not. */
  ids: ReadonlySet<number>
  isStack: boolean
  fromSelection: boolean
}

const EMPTY = new Set<number>();

function workspaceTop(workspace: Workspace, moves: (item: WorkspaceItem) => boolean) {
  const first = workspace.items.find(item => !moves(item));
  if (!first) {
    return {
      target: { workspaceId: workspace.id },
      position: 'after',
      intoStack: false,
    } as const;
  }
  const target = first.type === 'stack'
    ? { stackId: first.id }
    : { tabId: first.id };
  return { target, position: 'before', intoStack: false } as const;
}

/** The rows that light up while `dragKey` is dragged. */
export function draggedKeys(rows: Row[], dragKey: string, selection: ReadonlySet<number> = EMPTY): Set<string> {
  const dragged = resolve(rows, dragKey, selection);
  if (!dragged)
    return new Set();
  return new Set(
    rows.flatMap((r) => {
      const tabs = rowTabs(r);
      return r.kind !== 'workspace' && tabs.length > 0 && tabs.every(t => dragged.ids.has(t.id))
        ? [r.key]
        : [];
    }),
  );
}

function resolve(rows: Row[], dragKey: string, selection: ReadonlySet<number>): Dragged | null {
  const row = rows.find(r => r.key === dragKey);
  if (!row || row.kind === 'workspace')
    return null;
  const fromSelection = selection.size > 0 && rowTabs(row).every(t => selection.has(t.id));
  const key = fromSelection
    ? selectionAsRow(rows, selection)
    : dragKey;
  const single = key === null
    ? undefined
    : rows.find(r => r.key === key);

  if (single?.kind === 'stack') {
    const ids = new Set(single.stack.tabs.map(t => t.id));
    return {
      moving: {
        stackIds: [single.stack.id],
      },
      ids,
      isStack: true,
      fromSelection,
    };
  }
  if (single?.kind === 'tab') {
    return {
      moving: {
        tabIds: [single.tab.id],
      },
      ids: new Set([single.tab.id]),
      isStack: false,
      fromSelection,
    };
  }

  const selected = selectedRows(rows, selection);
  if (selected.length === 0 || mixesPinned(selected))
    return null;
  const ids = selected.map(r => r.tab.id);
  return {
    moving: { tabIds: ids },
    ids: new Set(ids),
    isStack: false,
    fromSelection,
  };
}

/** Whether a drop with these args has somewhere to go once the dragged tabs are taken out. */
function lands(rows: Row[], args: MoveTabsArgs, ids: ReadonlySet<number>): boolean {
  const { target } = args;
  if ('tabId' in target)
    return !ids.has(target.tabId);
  if ('stackId' in target) {
    const stack = rows.find(r => r.key === stackKey(target.stackId));
    return stack?.kind === 'stack' && stack.stack.tabs.some(t => !ids.has(t.id));
  }
  return true;
}

export function computeDrop(
  rows: Row[],
  dragKey: string,
  overKey: string,
  half: Half,
  selection: ReadonlySet<number> = EMPTY,
): Drop | null {
  const dragged = resolve(rows, dragKey, selection);
  const over = rows.find(r => r.key === overKey);
  if (!dragged || !over)
    return null;
  // Onto the dragged tabs themselves (a stack's row or tabs included).
  if (over.kind !== 'workspace' && rowTabs(over).every(t => dragged.ids.has(t.id)))
    return null;

  const drop = place(rows, dragged, over, half);
  if (!drop || !lands(rows, drop.args, dragged.ids))
    return null;
  return { ...drop, selection: dragged.fromSelection };
}

function place(rows: Row[], dragged: Dragged, over: Row, half: Half): Omit<Drop, 'selection'> | null {
  const { moving, ids } = dragged;
  const position = half === 'top'
    ? 'before'
    : 'after';
  const at = (key: string, edge: Half) => ({ key, edge });

  switch (over.kind) {
    case 'workspace': {
      const moves = (item: WorkspaceItem) =>
        item.type === 'stack'
          ? item.tabs.every(t => ids.has(t.id))
          : ids.has(item.id);
      return {
        args: {
          ...moving,
          ...workspaceTop(over.workspace, moves),
        },
        indicator: at(over.key, 'bottom'),
      };
    }

    case 'stack':
      if (half === 'top') {
        return {
          args: {
            ...moving,
            target: { stackId: over.stack.id },
            position: 'before',
            intoStack: false,
          },
          indicator: at(over.key, 'top'),
        };
      }
      if (dragged.isStack) {
        const last = over.stack.tabs.at(-1)!;
        return {
          args: {
            ...moving,
            target: { stackId: over.stack.id },
            position: 'after',
            intoStack: false,
          },
          indicator: at(tabKey(last.id), 'bottom'),
        };
      }
      {
        // Join at the top: before its first tab that isn't being dragged.
        const first = over.stack.tabs.find(t => !ids.has(t.id));
        if (!first)
          return null;
        return {
          args: {
            ...moving,
            target: { tabId: first.id },
            position: 'before',
            intoStack: true,
          },
          indicator: at(over.key, 'bottom'),
        };
      }

    case 'tab':
      if (over.stackId === null) {
        return {
          args: {
            ...moving,
            target: { tabId: over.tab.id },
            position,
            intoStack: false,
          },
          indicator: at(over.key, half),
        };
      }
      if (dragged.isStack) {
        const stack = rows.find(r => r.key === stackKey(over.stackId!));
        const last = stack?.kind === 'stack'
          ? stack.stack.tabs.at(-1)!
          : over.tab;
        return {
          args: {
            ...moving,
            target: { stackId: over.stackId },
            position: 'after',
            intoStack: false,
          },
          indicator: at(tabKey(last.id), 'bottom'),
        };
      }
      return {
        args: {
          ...moving,
          target: { tabId: over.tab.id },
          position,
          intoStack: true,
        },
        indicator: at(over.key, half),
      };
  }
}

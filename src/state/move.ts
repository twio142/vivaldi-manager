import type { MoveTabsArgs, MoveTarget, Workspace, WorkspaceItem } from '../protocol/types';
import type { Row, TabRow } from './rows';
import { stackKey, tabKey } from './rows';

// Move mode: which `moveTabs` call one `j`/`k` (or `J`/`K`) press makes. Each press moves the
// focused row one visual step:
//
// - into a stack when passing its edge (`J`/`K` jump over it instead),
// - out of its stack when at the stack's first or last tab,
// - into the neighbouring workspace when at the edge of its own (an empty one included).
//
// Returns null when there's nowhere to go (top or bottom of the list). Moves don't wrap.
//
// With a selection, the selected tabs move instead of the focused row (see `selectionMover`).

function itemTarget(item: WorkspaceItem): MoveTarget {
  return item.type === 'stack'
    ? { stackId: item.id }
    : { tabId: item.id };
}

/** Entering `workspace` from above (`dir` 1) lands at its top; from below, at its bottom. */
function workspaceEdge(workspace: Workspace, dir: 1 | -1): Omit<MoveTabsArgs, 'tabIds' | 'stackIds'> {
  const item = dir === 1
    ? workspace.items[0]
    : workspace.items.at(-1);
  if (!item) {
    return {
      target: { workspaceId: workspace.id },
      position: 'after',
      intoStack: false,
    };
  }
  return {
    target: itemTarget(item),
    position: dir === 1
      ? 'before'
      : 'after',
    intoStack: false,
  };
}

/** What moves as one: a single row, or a run of adjacent tabs sharing a stack (or all loose). */
interface Unit {
  /** Row indices of the unit's first and last rows (a stack's last tab, for a stack). */
  start: number
  end: number
  moving: Pick<MoveTabsArgs, 'tabIds' | 'stackIds'>
  /** A whole stack, which can't enter another one. */
  isStack: boolean
  /** The stack the unit's tabs are in, for tabs. */
  stackId: string | null
}

function stepUnit(rows: Row[], unit: Unit, dir: 1 | -1, over: boolean): MoveTabsArgs | null {
  const { start, end, moving } = unit;
  const neighbor = rows[dir === 1
    ? end + 1
    : start - 1];
  if (!neighbor)
    return null;
  const position = dir === 1
    ? 'after'
    : 'before';

  // Tabs inside a stack reorder within it, or step out past the stack's edge.
  if (!unit.isStack && unit.stackId !== null) {
    if (neighbor.kind === 'tab' && neighbor.stackId === unit.stackId) {
      return {
        ...moving,
        target: { tabId: neighbor.tab.id },
        position,
        intoStack: true,
      };
    }
    return {
      ...moving,
      target: { stackId: unit.stackId },
      position,
      intoStack: false,
    };
  }

  if (neighbor.kind === 'workspace') {
    // Going down, the neighbour is the next workspace. Going up, it's our own: look one further.
    const workspace
      = dir === 1
        ? neighbor.workspace
        : rows.slice(0, start - 1).findLast(r => r.kind === 'workspace')?.workspace;
    return workspace
      ? {
          ...moving,
          ...workspaceEdge(workspace, dir),
        }
      : null;
  }

  // Stacks can't nest, so a whole stack always jumps over another one.
  const jumpOver = unit.isStack || over;

  // Going down onto a stack's row: join at its top.
  if (neighbor.kind === 'stack') {
    return jumpOver
      ? {
          ...moving,
          target: { stackId: neighbor.stack.id },
          position: 'after',
          intoStack: false,
        }
      : {
          ...moving,
          target: { tabId: neighbor.stack.tabs[0]!.id },
          position: 'before',
          intoStack: true,
        };
  }

  // Going up onto a stack's last tab: join at its bottom.
  if (neighbor.stackId !== null) {
    return jumpOver
      ? {
          ...moving,
          target: { stackId: neighbor.stackId },
          position: 'before',
          intoStack: false,
        }
      : {
          ...moving,
          target: { tabId: neighbor.tab.id },
          position: 'after',
          intoStack: true,
        };
  }

  return {
    ...moving,
    target: { tabId: neighbor.tab.id },
    position,
    intoStack: false,
  };
}

function rowUnit(rows: Row[], key: string): Unit | null {
  const start = rows.findIndex(r => r.key === key);
  const row = rows[start];
  if (!row || row.kind === 'workspace')
    return null;
  return row.kind === 'stack'
    ? {
        start,
        end: start + row.stack.tabs.length,
        moving: {
          stackIds: [row.stack.id],
        },
        isStack: true,
        stackId: null,
      }
    : {
        start,
        end: start,
        moving: {
          tabIds: [row.tab.id],
        },
        isStack: false,
        stackId: row.stackId,
      };
}

export function computeMove(rows: Row[], key: string, dir: 1 | -1, over = false): MoveTabsArgs | null {
  const unit = rowUnit(rows, key);
  return unit && stepUnit(rows, unit, dir, over);
}

/** Selected tab rows in display order. */
export function selectedRows(rows: Row[], selection: ReadonlySet<number>): TabRow[] {
  return rows.filter((r): r is TabRow => r.kind === 'tab' && selection.has(r.tab.id));
}

/**
 * The row a selection moves as, when it is one: a single tab, or exactly the tabs of one stack
 * (which then moves as that stack, staying stacked). Null for any other selection.
 */
export function selectionAsRow(rows: Row[], selection: ReadonlySet<number>): string | null {
  const selected = selectedRows(rows, selection);
  const first = selected[0];
  if (!first)
    return null;
  if (selected.length === 1)
    return first.key;
  const stackId = first.stackId;
  if (stackId === null || selected.some(r => r.stackId !== stackId))
    return null;
  const whole = rows.filter(r => r.kind === 'tab' && r.stackId === stackId).length === selected.length;
  return whole
    ? stackKey(stackId)
    : null;
}

/** Pinned and unpinned tabs can't be gathered into one block: Vivaldi keeps pinned ones first. */
export function mixesPinned(selected: TabRow[]) {
  return selected.some(r => r.tab.pinned) && selected.some(r => !r.tab.pinned);
}

/**
 * One press of move mode with tabs selected. A selection that is one tab or one whole stack moves
 * like that row. Otherwise the selected tabs move as loose tabs (`tabIds`), never as stacks:
 *
 * - Adjacent tabs that share a stack (or are all loose) move one step together, like one tab.
 * - Anything else is gathered first: the press pulls every selected tab next to the last one
 *   (`j`) or the first one (`k`), in display order, and into that tab's stack if it's in one. The
 *   gathered block then moves on with the following presses.
 *
 * Null when there's nowhere to go, or the selection mixes pinned and unpinned tabs.
 */
export function computeSelectionMove(
  rows: Row[],
  selection: ReadonlySet<number>,
  dir: 1 | -1,
  over = false,
): MoveTabsArgs | null {
  const asRow = selectionAsRow(rows, selection);
  if (asRow !== null)
    return computeMove(rows, asRow, dir, over);

  const selected = selectedRows(rows, selection);
  if (selected.length === 0 || mixesPinned(selected))
    return null;
  const ids = selected.map(r => r.tab.id);
  const indices = selected.map(r => rows.indexOf(r));
  const stackId = selected[0]!.stackId;
  const adjacent = indices.every((index, i) => i === 0 || index === indices[i - 1]! + 1);
  const sameStack = selected.every(r => r.stackId === stackId);

  if (adjacent && sameStack) {
    const unit = {
      start: indices[0]!,
      end: indices.at(-1)!,
      moving: { tabIds: ids },
      isStack: false,
      stackId,
    };
    return stepUnit(rows, unit, dir, over);
  }

  const anchor = (dir === 1
    ? selected.at(-1)
    : selected[0])!;
  return {
    tabIds: ids.filter(id => id !== anchor.tab.id),
    target: { tabId: anchor.tab.id },
    position: dir === 1
      ? 'before'
      : 'after',
    intoStack: anchor.stackId !== null,
  };
}

/** The row to focus when move mode starts with a selection: the first selected one. */
export function selectionFocus(rows: Row[], selection: ReadonlySet<number>): string | null {
  const asRow = selectionAsRow(rows, selection);
  if (asRow !== null)
    return asRow;
  const first = selectedRows(rows, selection)[0];
  return first
    ? tabKey(first.tab.id)
    : null;
}

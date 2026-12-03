import { describe, expect, it } from 'vitest';
import { sampleSnapshot } from '../protocol/fixture';
import { computeMove, computeSelectionMove } from './move';
import { buildRows } from './rows';

const READING = 1700000000003;
const STACK_A = '6f1c2a9e-0000-4000-8000-000000000001';
const STACK_B = '6f1c2a9e-0000-4000-8000-000000000002';

// Rows: Default [1, 2, 3] · Work [10, A(11, 12, 13), B(14, 15), 16] · Games [20, 21] · Reading []
const rows = buildRows(sampleSnapshot());
const move = (key: string, dir: 1 | -1, over = false) => computeMove(rows, key, dir, over);

describe('computeMove', () => {
  it('swaps loose tabs', () => {
    expect(move('tab:2', 1)).toEqual({
      tabIds: [2],
      target: { tabId: 3 },
      position: 'after',
      intoStack: false,
    });
    expect(move('tab:3', -1)).toEqual({
      tabIds: [3],
      target: { tabId: 2 },
      position: 'before',
      intoStack: false,
    });
  });

  it('enters a stack from above at its top, or jumps over it with J', () => {
    expect(move('tab:10', 1)).toEqual({
      tabIds: [10],
      target: { tabId: 11 },
      position: 'before',
      intoStack: true,
    });
    expect(move('tab:10', 1, true)).toEqual({
      tabIds: [10],
      target: { stackId: STACK_A },
      position: 'after',
      intoStack: false,
    });
  });

  it('enters a stack from below at its bottom, or jumps over it with K', () => {
    expect(move('tab:16', -1)).toEqual({
      tabIds: [16],
      target: { tabId: 15 },
      position: 'after',
      intoStack: true,
    });
    expect(move('tab:16', -1, true)).toEqual({
      tabIds: [16],
      target: { stackId: STACK_B },
      position: 'before',
      intoStack: false,
    });
  });

  it('reorders inside a stack', () => {
    expect(move('tab:11', 1)).toEqual({
      tabIds: [11],
      target: { tabId: 12 },
      position: 'after',
      intoStack: true,
    });
    expect(move('tab:12', -1)).toEqual({
      tabIds: [12],
      target: { tabId: 11 },
      position: 'before',
      intoStack: true,
    });
  });

  it('leaves a stack past its edge', () => {
    expect(move('tab:13', 1)).toEqual({
      tabIds: [13],
      target: { stackId: STACK_A },
      position: 'after',
      intoStack: false,
    });
    expect(move('tab:11', -1)).toEqual({
      tabIds: [11],
      target: { stackId: STACK_A },
      position: 'before',
      intoStack: false,
    });
  });

  it('moves a whole stack over its neighbours, never into a stack', () => {
    expect(move(`stack:${STACK_A}`, 1)).toEqual({
      stackIds: [STACK_A],
      target: { stackId: STACK_B },
      position: 'after',
      intoStack: false,
    });
    expect(move(`stack:${STACK_B}`, -1)).toEqual({
      stackIds: [STACK_B],
      target: { stackId: STACK_A },
      position: 'before',
      intoStack: false,
    });
    expect(move(`stack:${STACK_A}`, -1)).toEqual({
      stackIds: [STACK_A],
      target: { tabId: 10 },
      position: 'before',
      intoStack: false,
    });
  });

  it('crosses into the next workspace at its top', () => {
    expect(move('tab:3', 1)).toEqual({
      tabIds: [3],
      target: { tabId: 10 },
      position: 'before',
      intoStack: false,
    });
  });

  it('crosses into the previous workspace at its bottom', () => {
    expect(move('tab:20', -1)).toEqual({
      tabIds: [20],
      target: { tabId: 16 },
      position: 'after',
      intoStack: false,
    });
  });

  it('stops in an empty workspace', () => {
    expect(move('tab:21', 1)).toEqual({
      tabIds: [21],
      target: { workspaceId: READING },
      position: 'after',
      intoStack: false,
    });
  });

  it('doesn\'t wrap', () => {
    expect(move('tab:1', -1)).toBeNull();
    expect(computeMove(rows.slice(0, -1), 'tab:21', 1)).toBeNull();
  });
});

describe('computeSelectionMove', () => {
  const sel = (ids: number[], dir: 1 | -1, over = false) => computeSelectionMove(rows, new Set(ids), dir, over);

  it('moves one selected tab, or one whole stack, like its row', () => {
    expect(sel([2], 1)).toEqual(move('tab:2', 1));
    expect(sel([11, 12, 13], 1)).toEqual(move(`stack:${STACK_A}`, 1));
  });

  it('steps adjacent loose tabs together', () => {
    expect(sel([2, 3], 1)).toEqual({
      tabIds: [2, 3],
      target: { tabId: 10 },
      position: 'before',
      intoStack: false,
    });
    expect(sel([2, 3], -1)).toEqual({
      tabIds: [2, 3],
      target: { tabId: 1 },
      position: 'before',
      intoStack: false,
    });
  });

  it('steps adjacent stacked tabs within their stack, and out past its edge', () => {
    expect(sel([11, 12], 1)).toEqual({
      tabIds: [11, 12],
      target: { tabId: 13 },
      position: 'after',
      intoStack: true,
    });
    expect(sel([12, 13], 1)).toEqual({
      tabIds: [12, 13],
      target: { stackId: STACK_A },
      position: 'after',
      intoStack: false,
    });
  });

  it('crosses workspaces as a block', () => {
    expect(sel([20, 21], -1)).toEqual({
      tabIds: [20, 21],
      target: { tabId: 16 },
      position: 'after',
      intoStack: false,
    });
  });

  it('gathers scattered tabs at the last one going down, the first one going up', () => {
    expect(sel([2, 10, 16], 1)).toEqual({
      tabIds: [2, 10],
      target: { tabId: 16 },
      position: 'before',
      intoStack: false,
    });
    expect(sel([2, 10, 16], -1)).toEqual({
      tabIds: [10, 16],
      target: { tabId: 2 },
      position: 'after',
      intoStack: false,
    });
  });

  it('gathers into the anchor\'s stack when it\'s in one', () => {
    expect(sel([10, 12], 1)).toEqual({
      tabIds: [10],
      target: { tabId: 12 },
      position: 'before',
      intoStack: true,
    });
    // A whole stack plus another tab is gathered too, never sent as a stack.
    expect(sel([11, 12, 13, 16], -1)).toEqual({
      tabIds: [12, 13, 16],
      target: { tabId: 11 },
      position: 'after',
      intoStack: true,
    });
  });

  it('gathers tabs of one stack that aren\'t adjacent within it', () => {
    expect(sel([11, 13], 1)).toEqual({
      tabIds: [11],
      target: { tabId: 13 },
      position: 'before',
      intoStack: true,
    });
  });

  it('refuses to mix pinned and unpinned tabs', () => {
    expect(sel([1, 2], 1)).toBeNull();
    expect(sel([1, 3], 1)).toBeNull();
  });

  it('stops in an empty workspace, and doesn\'t wrap', () => {
    expect(sel([20, 21], 1)?.target).toEqual({ workspaceId: READING });
    expect(computeSelectionMove(rows.slice(0, -1), new Set([20, 21]), 1)).toBeNull();
  });
});

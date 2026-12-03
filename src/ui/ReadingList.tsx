import type { ComponentChildren } from 'preact';
import type { ReadingListEntry } from '../protocol/types';
import type { EntryMatch, ReadingListViewState } from '../state/readingListView';
import { useEffect, useRef } from 'preact/hooks';
import {
  SORT_LABELS,
  visibleEntries,
} from '../state/readingListView';
import { Favicon } from './Favicon';
import { Highlight } from './Highlight';
import { IconClose } from './IconClose';
import { SortIcon } from './icons';
import { SearchInput } from './SearchInput';

function domain(url: string): string {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'file:'
      ? 'file'
      : hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function EntryItem({
  entry,
  focused,
  match,
  onRemove,
  onOpen,
}: {
  entry: ReadingListEntry
  focused: boolean
  match?: EntryMatch
  onRemove: (url: string) => void
  onOpen: (url: string) => void
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focused)
      ref.current?.scrollIntoView({ block: 'nearest' });
  }, [focused]);
  const classes = [
    'row',
    'entry',
    entry.read && 'read',
    focused && 'focused',
  ].filter(Boolean);
  return (
    <li ref={ref} class={classes.join(' ')} aria-selected={focused} onClick={() => onOpen(entry.url)}>
      <IconClose label="Remove from reading list" onClose={() => onRemove(entry.url)}>
        <Favicon pageUrl={entry.url} />
      </IconClose>
      <span class="title">
        <Highlight
          text={entry.title || entry.url}
          positions={match?.field === 'title'
            ? match.positions
            : undefined}
        />
      </span>
      {match?.field === 'url'
        ? (
            <span class="url">
              <Highlight text={entry.url} positions={match.positions} />
            </span>
          )
        : (
            <span class="domain">{domain(entry.url)}</span>
          )}
      <span class="read-state" title={entry.read ? 'Read' : 'Unread'}>
        {entry.read ? '' : '●'}
      </span>
    </li>
  );
}

/** A toolbar button that never takes focus, so keys keep going to the list. */
function ToolButton({
  label,
  title,
  pressed,
  onClick,
  children,
}: {
  label: string
  title?: string
  pressed?: boolean
  onClick: () => void
  children?: ComponentChildren
}) {
  return (
    <button
      tabIndex={-1}
      class={pressed ? 'tool pressed' : 'tool'}
      title={title}
      aria-pressed={pressed}
      onMouseDown={e => e.preventDefault()}
      onClick={onClick}
    >
      {label}
      {children}
    </button>
  );
}

export function ReadingList({
  entries: all,
  view,
  onQuery,
  onKey,
  onRemove,
  onOpen,
}: {
  entries: ReadingListEntry[]
  view: ReadingListViewState
  onQuery: (query: string) => void
  /** Runs a key as if pressed; the toolbar buttons are shortcuts for `s`, `h` and `/`. */
  onKey: (key: string) => boolean
  onRemove: (url: string) => void
  onOpen: (url: string) => void
}) {
  const { entries, matches } = visibleEntries(all, view);
  const searching = view.mode === 'search';
  return (
    <>
      <div class="toolbar">
        <SearchInput
          value={view.query}
          active={searching}
          onInput={onQuery}
          onFocus={() => {
            if (!searching)
              onKey('/');
          }}
        />
        <ToolButton label={SORT_LABELS[view.sort]} title="Sort" onClick={() => onKey('s')}>
          <SortIcon />
        </ToolButton>
        <ToolButton label="Hide read" pressed={view.hideRead} onClick={() => onKey('h')} />
      </div>
      {entries.length === 0
        ? (
            <p class="notice">
              {searching && view.query.trim() !== ''
                ? 'No matches.'
                : all.length === 0
                  ? 'The reading list is empty.'
                  : 'No unread pages.'}
            </p>
          )
        : (
            <ul class="rows" role="listbox">
              {entries.map(entry => (
                <EntryItem key={entry.url} entry={entry} focused={entry.url === view.focus} match={matches.get(entry.url)} onRemove={onRemove} onOpen={onOpen} />
              ))}
            </ul>
          )}
    </>
  );
}

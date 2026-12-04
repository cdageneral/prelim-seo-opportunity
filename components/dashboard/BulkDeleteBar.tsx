'use client';

/**
 * BulkDeleteBar — v7.584. The action strip above the Client Projects list once
 * one or more rows are ticked.
 *
 *   idle       → "N selected · Clear · Delete selected"
 *   confirming → names the projects, says it cannot be undone, Cancel / Delete N
 *   running    → determinate progress "Deleting X of N", current project, ETA
 *                measured from the deletes already finished (Const IV.2 / IV.3)
 *   done       → only shown when something failed; failures stay selected
 *
 * Deletes run ONE AT A TIME through the existing DELETE /api/projects/[id] route,
 * so each one passes the same access gate and writes the same activity-log row
 * as a single delete. Nothing here decides who may delete — the route does.
 *
 * Theme (Const IV.6 / V.5): theme-mapped `orbit-*` tokens only; the destructive
 * button is `bg-orbit-red` + white, the same pairing ProjectRow's confirm uses.
 */

import { useEffect, useRef, useState } from 'react';

export interface BulkProject { id: string; clientName: string }
export interface BulkDeleteResult { deleted: string[]; failed: string[] }

interface Props {
  selected:  BulkProject[];
  onClear:   () => void;
  deleteOne: (id: string) => Promise<boolean>;
  onDone:    (r: BulkDeleteResult) => void;
}

type Phase = 'idle' | 'confirming' | 'running' | 'done';

const NAMES_SHOWN = 5;

/** ETA in whole seconds from the measured average of finished deletes; null until one has finished. */
export function bulkEtaSeconds(done: number, total: number, elapsedMs: number): number | null {
  if (done <= 0 || done >= total) return null;
  return Math.max(1, Math.round((elapsedMs / done) * (total - done) / 1000));
}

function fmtSecs(s: number): string {
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export default function BulkDeleteBar({ selected, onClear, deleteOne, onDone }: Props) {
  const [phase, setPhase]     = useState<Phase>('idle');
  const [done, setDone]       = useState(0);
  const [total, setTotal]     = useState(0);
  const [current, setCurrent] = useState('');
  const [failedNames, setFailedNames] = useState<string[]>([]);
  const [deletedCount, setDeletedCount] = useState(0);
  const [now, setNow]         = useState(0);
  const startRef = useRef(0);

  // Tick once a second while running so elapsed time / ETA keep moving.
  useEffect(() => {
    if (phase !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // Once the user changes the selection after a run with failures, drop the
  // failure note and go back to idle. The left-over failures ARE the selection.
  const selKey = selected.map(p => p.id).slice().sort().join(',');
  const doneKey = useRef('');
  useEffect(() => {
    if (phase === 'done' && selKey !== doneKey.current) setPhase('idle');
  }, [selKey, phase]);

  async function run() {
    const batch = selected.slice();
    setTotal(batch.length);
    setDone(0);
    setPhase('running');
    startRef.current = Date.now();
    setNow(startRef.current);
    const deleted: string[] = [];
    const failed: string[] = [];
    const fNames: string[] = [];
    for (let i = 0; i < batch.length; i++) {
      setCurrent(batch[i].clientName);
      const ok = await deleteOne(batch[i].id);
      if (ok) deleted.push(batch[i].id);
      else { failed.push(batch[i].id); fNames.push(batch[i].clientName); }
      setDone(i + 1);
      setNow(Date.now());
    }
    doneKey.current = failed.slice().sort().join(',');
    setDeletedCount(deleted.length);
    setFailedNames(fNames);
    onDone({ deleted, failed });
    setPhase(failed.length ? 'done' : 'idle');
  }

  const n = selected.length;
  const plural = (k: number) => (k === 1 ? 'project' : 'projects');
  const strip = 'flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-orbit-border bg-orbit-accent/10 animate-fade-in';

  if (phase === 'running') {
    const elapsed = Math.max(0, now - startRef.current);
    const eta = bulkEtaSeconds(done, total, elapsed);
    const pct = total ? Math.round((done / total) * 100) : 0;
    return (
      <div className={strip} role="status" aria-live="polite" data-bulk-phase="running">
        <span className="text-orbit-primary text-sm font-medium">
          Deleting {Math.min(done + 1, total)} of {total}
        </span>
        <span className="text-orbit-secondary text-xs truncate max-w-[16rem]">{current}</span>
        <div className="flex-1 min-w-[8rem] h-1.5 rounded-full bg-orbit-muted overflow-hidden">
          <div className="h-full bg-orbit-accent transition-all" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-orbit-secondary text-xs whitespace-nowrap">
          {eta !== null ? `~${fmtSecs(eta)} left` : `${fmtSecs(Math.round(elapsed / 1000))} elapsed`}
        </span>
      </div>
    );
  }

  if (phase === 'confirming') {
    const shown = selected.slice(0, NAMES_SHOWN).map(p => p.clientName);
    const more = n - shown.length;
    return (
      <div className={strip} data-bulk-phase="confirming">
        <div className="min-w-0">
          <p className="text-orbit-primary text-sm font-medium">
            Delete {n} {plural(n)}?
          </p>
          <p className="text-orbit-secondary text-xs mt-0.5">
            {shown.join(', ')}{more > 0 ? ` and ${more} more` : ''}. This removes all analyses and data. Cannot be undone.
          </p>
        </div>
        <div className="flex gap-2 ml-auto">
          <button
            onClick={() => setPhase('idle')}
            className="px-4 py-1.5 text-xs border border-orbit-border text-orbit-secondary hover:text-orbit-primary rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={run}
            className="px-4 py-1.5 text-xs bg-orbit-red hover:opacity-90 text-white rounded-lg transition-opacity"
          >
            Delete {n} {plural(n)}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={strip} data-bulk-phase={phase}>
      <span className="text-orbit-primary text-sm font-medium">{n} selected</span>
      {phase === 'done' && failedNames.length > 0 && (
        // Ink is primary, not red: orbit-red on the accent tint is 4.31:1 in dark
        // (v7.584 render check). The red dot carries the signal instead.
        <span className="flex items-center gap-1.5 text-orbit-primary text-xs">
          <span className="w-2 h-2 rounded-full bg-orbit-red shrink-0" aria-hidden="true" />
          Deleted {deletedCount}. Couldn&rsquo;t delete {failedNames.join(', ')} &mdash; still selected.
        </span>
      )}
      <div className="flex gap-2 ml-auto">
        <button
          onClick={onClear}
          className="px-4 py-1.5 text-xs border border-orbit-border text-orbit-secondary hover:text-orbit-primary rounded-lg transition-colors"
        >
          Clear selection
        </button>
        <button
          onClick={() => setPhase('confirming')}
          className="flex items-center gap-1.5 px-4 py-1.5 text-xs bg-orbit-red hover:opacity-90 text-white rounded-lg transition-opacity"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3M4 7h16" />
          </svg>
          Delete selected
        </button>
      </div>
    </div>
  );
}

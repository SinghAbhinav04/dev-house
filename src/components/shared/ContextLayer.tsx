'use client';

import { useEffect, useState } from 'react';

interface OmniStatus {
  installed: boolean;
  project: string | null;
  store: boolean;
  dashboard: string;
}

/**
 * Where the team's project knowledge comes from, shown next to the run settings.
 *
 * Team memory is always on. OmniMemory is the verified layer underneath it:
 * git-anchored facts ranked per turn, and the place the team's own findings
 * are written back to. This row says which of the two a run will get.
 */
export function ContextLayer({
  projectDir,
  variant = 'page',
}: {
  projectDir?: string | null;
  variant?: 'page' | 'terminal';
}) {
  const [status, setStatus] = useState<OmniStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const query = projectDir ? `?projectDir=${encodeURIComponent(projectDir)}` : '';
    fetch(`/api/omni-memory${query}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setStatus(data.error ? null : data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [projectDir]);

  async function openDashboard() {
    setError(null);
    // Open the tab NOW, inside the click: a window.open after an await is no
    // longer a user gesture and the browser silently blocks it.
    const tab = window.open('about:blank', '_blank');
    const r = await fetch('/api/omni-memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'dashboard', projectDir: projectDir || undefined }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      tab?.close();
      setError(data.error || 'Could not open the dashboard.');
      return;
    }
    // The server needs a moment to bind before the first request.
    setTimeout(() => {
      if (tab && !tab.closed) {
        tab.opener = null;
        tab.location.href = data.url;
      } else {
        window.location.assign(data.url);
      }
    }, 900);
  }

  const connected = !!status?.installed && status.store;
  const dot = connected ? 'bg-signal-ok' : status?.installed ? 'bg-signal-warn' : 'bg-[var(--ink-faint)]';
  const label = !status
    ? 'Checking…'
    : connected
    ? 'OmniMemory + team memory'
    : status.installed
    ? 'Team memory · OmniMemory has no store for this project'
    : 'Team memory only';
  const hint = connected
    ? 'Each turn gets the verified, git-anchored facts relevant to it; what the team records is written back.'
    : status?.installed
    ? 'Run `omni-memory build` in the project to give members verified context.'
    : '`pip install omni-memory-agent` adds a verified, git-anchored context layer.';

  if (variant === 'terminal') {
    // Matches the 3D studio's command terminal cards.
    return (
      <div className="rounded-xl border border-[rgba(244,236,226,0.08)] bg-[#262019]/50 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#8a7a6b]">Context Layer</div>
          {connected && (
            <button
              type="button"
              onClick={openDashboard}
              className="rounded-md border border-[rgba(244,236,226,0.12)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#c4b5a5] transition-all hover:border-[#7fa8a0] hover:text-[#f4ece2]"
            >
              Open memory map ↗&#xFE0E;
            </button>
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-xs font-bold text-[#f4ece2]">
          <span className={`inline-block h-2 w-2 rounded-full ${connected ? 'bg-[#8fae60]' : status?.installed ? 'bg-[#d98b4d]' : 'bg-[#8a7a6b]'}`} />
          {label}
        </div>
        <p className="mt-1.5 text-[10px] text-[#c4b5a5]">{error || hint}</p>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <div className="mb-1 text-[10px] uppercase tracking-wider text-ink-faint">Context Layer</div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 rounded-lg border border-line bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-ink">
          <span className={`inline-block h-2 w-2 rounded-full ${dot}`} />
          {label}
        </span>
        {connected && (
          <button
            onClick={openDashboard}
            className="rounded-lg border border-line px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-faint)] transition-all hover:border-accent-cool hover:text-ink"
          >
            Open memory map ↗&#xFE0E;
          </button>
        )}
        <span className="text-[10px] text-ink-faint">{error || hint}</span>
      </div>
    </div>
  );
}

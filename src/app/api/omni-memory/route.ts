import { spawn } from 'node:child_process';
import { NextRequest, NextResponse } from 'next/server';

import { projectDirFromRequest } from '@/lib/project-dir';
import { checkRequest } from '@/lib/request-guard';
import { findLatestProject } from '@/lib/state-source';
import { hasOmniStore, resolveOmniBin } from '@/lib/team/omni-memory';

/**
 * The OmniMemory context layer, as the dashboard sees it.
 *
 * GET  → is the CLI installed, does the current project have a memory store.
 * POST → { action: 'dashboard' } opens OmniMemory's own dashboard for that
 *        project (memory map, code map, integrity, token savings).
 *
 * Both are read-only toward the project: nothing here writes memory. Members do
 * that through the orchestrator, between turns.
 */

/** Fixed, so repeated clicks reuse one dashboard instead of spawning a server each time. */
const DASHBOARD_PORT = 7788;

function currentProject(param: string | null): { ok: true; dir: string | null } | { ok: false; error: string } {
  const choice = projectDirFromRequest(param ?? undefined);
  if (!choice.ok) return { ok: false, error: choice.error };
  if (choice.projectDir) return { ok: true, dir: choice.projectDir };
  try {
    return { ok: true, dir: findLatestProject() ?? null };
  } catch {
    return { ok: true, dir: null };
  }
}

export async function GET(request: NextRequest) {
  const project = currentProject(request.nextUrl.searchParams.get('projectDir'));
  if (!project.ok) return NextResponse.json({ error: project.error }, { status: 400 });

  const bin = resolveOmniBin();
  return NextResponse.json({
    installed: !!bin,
    project: project.dir,
    store: project.dir ? hasOmniStore(project.dir) : false,
    dashboard: `http://127.0.0.1:${DASHBOARD_PORT}/`,
  });
}

export async function POST(request: NextRequest) {
  // Starts a process, so it answers only to the page it ships with.
  const verdict = checkRequest(request);
  if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: verdict.status });

  let body: { action?: unknown; projectDir?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body.' }, { status: 400 });
  }
  if (body.action !== 'dashboard') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });

  const project = currentProject(typeof body.projectDir === 'string' ? body.projectDir : null);
  if (!project.ok) return NextResponse.json({ error: project.error }, { status: 400 });
  if (!project.dir) return NextResponse.json({ error: 'No project yet.' }, { status: 409 });

  const bin = resolveOmniBin();
  if (!bin) return NextResponse.json({ error: 'OmniMemory is not installed.' }, { status: 409 });
  if (!hasOmniStore(project.dir)) {
    return NextResponse.json({ error: 'This project has no OmniMemory yet — run `omni-memory build` in it.' }, { status: 409 });
  }

  // Detached: the dashboard outlives this request. If one is already on the
  // port, the new process exits at once and the existing one keeps serving.
  const child = spawn(bin.cmd, [...bin.args, 'ui', '--port', String(DASHBOARD_PORT)], {
    cwd: project.dir,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, PYTHONUTF8: '1', OMNI_MEMORY_NO_BROWSER: '1' },
  });
  child.on('error', () => {});
  child.unref();

  return NextResponse.json({ url: `http://127.0.0.1:${DASHBOARD_PORT}/` });
}

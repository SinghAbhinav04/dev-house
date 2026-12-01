/**
 * OmniMemory bridge — the project's verified context layer.
 *
 * Team memory (`.squad/memory`) is what members told each other during a run:
 * short, cheap, and only as true as the member who wrote it. OmniMemory is what
 * is true about the codebase itself — facts anchored to git blob SHAs, ranked by
 * relevance to the turn, flagged ⚠STALE when the code they describe moves.
 *
 * This file joins the two:
 *
 *   read  — before a member's turn, ask OmniMemory for the slice relevant to
 *           that turn (`omni-memory inject`) and append it after the team block.
 *           OmniMemory does the selection: BM25F over symbols/files/text, a boost
 *           for memories anchored near the files in play, a relative relevance
 *           floor, and a hard character budget. So a member gets a handful of
 *           cited facts, not the knowledge base.
 *
 *   write — when the orchestrator folds the team inbox into the index, each new
 *           fact is also recorded in OmniMemory (`omni-memory remember --file …`),
 *           so what one run learned becomes anchored, staleness-checked memory
 *           for every later run, every member, and any other IDE on the project.
 *
 * Everything here is optional. No CLI, no store, a timeout, a crash: the turn
 * runs exactly as it would have without OmniMemory. Memory is an optimisation,
 * never a reason to fail a turn.
 *
 * Configuration (environment):
 *   OMNI_MEMORY_BIN        path to the `omni-memory` executable (else PATH)
 *   DEVHOUSE_OMNI_MEMORY   'off' disables the bridge entirely
 *   DEVHOUSE_OMNI_INIT     '1' bootstraps a missing store at run start
 *                          (`omni-memory build --no-ai`: code graph + docs only)
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { MemoryEntry, MemoryKind } from './memory.ts';

/** Injected block ceiling. OmniMemory budgets itself (~1400 chars); this is the backstop. */
export const MAX_OMNI_BLOCK_CHARS = 2200;

/** How much of a turn's prompt is used as the retrieval query. */
const MAX_QUERY_CHARS = 600;

/** Python start-up plus a git refresh; a turn never waits longer than this for context. */
const INJECT_TIMEOUT_MS = 12_000;

const BLOCK_START = '=== VERIFIED PROJECT MEMORY (OmniMemory) ===';
const BLOCK_END = '=== END MEMORY ===';

export interface OmniBin {
  cmd: string;
  /** Prepended to every call — lets a test point the bridge at a stub script. */
  args: string[];
}

let cachedBin: OmniBin | null | undefined;

/** Locate the CLI once per process. `null` means "not installed": skip quietly. */
export function resolveOmniBin(env: NodeJS.ProcessEnv = process.env): OmniBin | null {
  if (env.DEVHOUSE_OMNI_MEMORY === 'off') return null;
  if (cachedBin !== undefined && env === process.env) return cachedBin;

  const candidates = [env.OMNI_MEMORY_BIN, 'omni-memory'].filter(Boolean) as string[];
  let found: OmniBin | null = null;
  for (const cmd of candidates) {
    const probe = spawnSync(cmd, ['--version'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    if (probe.status === 0 && /\d+\.\d+/.test(probe.stdout || '')) {
      found = { cmd, args: [] };
      break;
    }
  }
  if (env === process.env) cachedBin = found;
  return found;
}

/** For tests: forget the cached lookup. */
export function resetOmniBinCache(): void {
  cachedBin = undefined;
}

export function omniStorePath(projectDir: string): string {
  return join(projectDir, '.omni-memory', 'omni.db');
}

export function hasOmniStore(projectDir: string): boolean {
  return existsSync(omniStorePath(projectDir));
}

function run(bin: OmniBin, projectDir: string, args: string[], timeout: number) {
  return spawnSync(bin.cmd, [...bin.args, ...args], {
    cwd: projectDir,
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    // The block carries ✓ ⚠ ↳; without UTF-8 mode Python on Windows writes cp1252
    // and the member receives mojibake.
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
}

// ── Read: context for a turn ─────────────────────────────────────────

/** Repo-relative paths a prompt names, used as "files in play" for proximity ranking. */
export function filesNamedIn(text: string, limit = 6): string[] {
  const out = new Set<string>();
  const re = /(?:^|[\s`'"(])((?:[\w.-]+\/)+[\w.-]+\.[A-Za-z][A-Za-z0-9]{0,4})\b/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) && out.size < limit) {
    const path = match[1].replace(/^\.\//, '');
    if (!path.startsWith('..') && !path.startsWith('/')) out.add(path);
  }
  return [...out];
}

/** The retrieval query for a turn: what the slot is doing and the head of its brief. */
export function omniQueryFor(slot: string, phase: string, prompt: string): string {
  const head = prompt.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_CHARS);
  return [slot, phase.replace(/-/g, ' '), head].filter(Boolean).join(' ');
}

/** `[id]`s cited in a block, so a resumed session is not re-sent what it already has. */
export function omniBlockIds(block: string): string[] {
  const ids: string[] = [];
  for (const line of block.split('\n')) {
    const match = /^(?:↳ )?\[([0-9a-f]{6,})\]/.exec(line.trim());
    if (match) ids.push(match[1]);
  }
  return ids;
}

export interface OmniContext {
  block: string;
  ids: string[];
}

const EMPTY: OmniContext = { block: '', ids: [] };

/**
 * The verified slice of project memory for one turn, or nothing.
 *
 * `exclude` holds ids this session has already been shown; if every memory the
 * ranker picks is one of them, the block is dropped rather than re-sent.
 */
export function omniContext(
  projectDir: string,
  options: { query: string; files?: string[]; exclude?: string[]; bin?: OmniBin | null }
): OmniContext {
  const bin = options.bin === undefined ? resolveOmniBin() : options.bin;
  if (!bin || !hasOmniStore(projectDir)) return EMPTY;

  const args = ['inject', options.query];
  for (const file of options.files ?? []) args.push('--file', file);

  const result = run(bin, projectDir, args, INJECT_TIMEOUT_MS);
  const stdout = result.status === 0 ? result.stdout || '' : '';
  const start = stdout.indexOf(BLOCK_START);
  const end = stdout.indexOf(BLOCK_END, start);
  if (start === -1 || end === -1) return EMPTY;

  let block = stdout.slice(start, end + BLOCK_END.length);
  const ids = omniBlockIds(block);
  if (ids.length === 0) return EMPTY;

  const seen = new Set(options.exclude ?? []);
  if (ids.every((id) => seen.has(id))) return EMPTY;

  if (block.length > MAX_OMNI_BLOCK_CHARS) {
    // Cut whole lines, never mid-fact, and keep the closer so the block still parses.
    const lines = block.split('\n');
    const kept: string[] = [];
    let size = BLOCK_END.length + 1;
    for (const line of lines.slice(0, -1)) {
      if (size + line.length + 1 > MAX_OMNI_BLOCK_CHARS) break;
      kept.push(line);
      size += line.length + 1;
    }
    block = [...kept, BLOCK_END].join('\n');
  }

  return { block, ids: omniBlockIds(block) };
}

// ── Write: what the team learned becomes anchored project memory ─────

/** Team kinds → OmniMemory kinds. `interface` is a component contract there. */
const KIND_MAP: Record<MemoryKind, string> = {
  decision: 'decision',
  flow: 'flow',
  gotcha: 'gotcha',
  fact: 'fact',
  interface: 'component',
};

/**
 * Record one ingested team fact in OmniMemory. Anchored to its files, so it is
 * re-verified against git from now on instead of being trusted forever.
 * Returns the OmniMemory id, or null when nothing was written.
 */
export function mirrorToOmni(
  projectDir: string,
  entry: Pick<MemoryEntry, 'claim' | 'kind' | 'files'>,
  bin: OmniBin | null = resolveOmniBin()
): string | null {
  if (!bin || !hasOmniStore(projectDir)) return null;

  const args = ['remember', entry.claim, '--kind', KIND_MAP[entry.kind] ?? 'fact'];
  for (const file of entry.files) {
    // Only anchors that resolve: a path that is not in the tree cannot be hashed,
    // and OmniMemory would (rightly) treat the memory as unverifiable.
    if (existsSync(join(projectDir, file))) args.push('--file', file);
  }

  const result = run(bin, projectDir, args, INJECT_TIMEOUT_MS);
  if (result.status !== 0) return null;
  return /\[([0-9a-f]{6,})\]/.exec(result.stdout || '')?.[1] ?? 'ok';
}

// ── Run start ────────────────────────────────────────────────────────

export interface OmniStatus {
  available: boolean;
  store: boolean;
  /** One line for the run log. */
  summary: string;
}

/**
 * What the run log should say about the context layer, and bootstrap the store
 * if the user asked for that (`DEVHOUSE_OMNI_INIT=1`).
 */
export function prepareOmni(projectDir: string, env: NodeJS.ProcessEnv = process.env): OmniStatus {
  const bin = resolveOmniBin(env);
  if (!bin) {
    return {
      available: false,
      store: false,
      summary:
        env.DEVHOUSE_OMNI_MEMORY === 'off'
          ? 'OmniMemory context layer is off (DEVHOUSE_OMNI_MEMORY=off).'
          : 'OmniMemory not installed — members get team memory only. `pip install omni-memory-agent` adds verified project context.',
    };
  }

  if (!hasOmniStore(projectDir) && env.DEVHOUSE_OMNI_INIT === '1') {
    run(bin, projectDir, ['build', '--no-ai'], 180_000);
  }

  if (!hasOmniStore(projectDir)) {
    return {
      available: true,
      store: false,
      summary: 'OmniMemory is installed but this project has no memory yet — run `omni-memory build` in it (or set DEVHOUSE_OMNI_INIT=1).',
    };
  }

  return {
    available: true,
    store: true,
    summary: 'OmniMemory connected: each member turn gets the verified, git-anchored facts relevant to it, and what the team records is written back.',
  };
}

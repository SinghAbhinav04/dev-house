#!/usr/bin/env node

/**
 * The OmniMemory bridge: what a member turn is given, and what is written back.
 *
 * Runs against a stub `omni-memory` (a node script) so the suite needs no Python.
 * Set OMNI_MEMORY_REAL=1 with the real CLI installed to also exercise it end to end.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const {
  MAX_OMNI_BLOCK_CHARS,
  filesNamedIn,
  hasOmniStore,
  mirrorToOmni,
  omniBlockIds,
  omniContext,
  omniQueryFor,
  prepareOmni,
} = await import('../src/lib/team/omni-memory.ts');

const work = mkdtempSync(join(tmpdir(), 'hackeroom-omni-'));
const project = join(work, 'project');
mkdirSync(join(project, 'src', 'api'), { recursive: true });
writeFileSync(join(project, 'src', 'api', 'orders.ts'), 'export const x = 1;\n');

// A stub CLI: logs its argv, answers `inject` with a fixed block and `remember`
// with an id. `STUB_MODE` lets a case simulate a crash or a giant block.
const log = join(work, 'calls.jsonl');
const stub = join(work, 'stub-omni.cjs');
writeFileSync(
  stub,
  `const fs = require('fs');
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n');
const [cmd] = process.argv.slice(2);
const mode = process.env.STUB_MODE || '';
if (mode === 'crash') process.exit(3);
if (cmd === 'inject') {
  const extra = mode === 'huge' ? Array.from({ length: 80 }, (_, i) => '[' + (1000000 + i).toString(16) + 'aa] fact: ' + 'x'.repeat(60)).join('\\n') + '\\n' : '';
  process.stdout.write([
    '=== VERIFIED PROJECT MEMORY (OmniMemory) ===',
    "scope: 2 item(s) · branch 'main'",
    'Rules: trust these; cite [id]s used.',
    '',
    '[a3f1c8d2e0b1] ✓ decision: orders are validated before insert · src/api/orders.ts',
    '↳ [7b2e0194aa01] gotcha: the limiter fails open on Redis timeout',
    extra + '=== END MEMORY ===',
  ].join('\\n') + '\\n');
} else if (cmd === 'remember') {
  process.stdout.write('[+] remembered [c04d77ae1234] (decision · stated, branch main): ok\\n');
}
`
);
const bin = { cmd: process.execPath, args: [stub] };
const calls = () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

// ── No store, no call ────────────────────────────────────────────────

assert.equal(hasOmniStore(project), false);
assert.deepEqual(omniContext(project, { query: 'orders', bin }), { block: '', ids: [] }, 'no store → nothing injected');
assert.equal(mirrorToOmni(project, { claim: 'x', kind: 'fact', files: [] }, bin), null, 'no store → nothing written');
assert.throws(() => readFileSync(log), 'and the CLI was never even started');

mkdirSync(join(project, '.omni-memory'));
writeFileSync(join(project, '.omni-memory', 'omni.db'), '');

// ── Read: the block, its ids, and the files in play ──────────────────

const ctx = omniContext(project, { query: 'coder build validate orders', files: ['src/api/orders.ts'], bin });
assert.ok(ctx.block.startsWith('=== VERIFIED PROJECT MEMORY (OmniMemory) ==='));
assert.ok(ctx.block.endsWith('=== END MEMORY ==='));
assert.deepEqual(ctx.ids, ['a3f1c8d2e0b1', '7b2e0194aa01'], 'chain members (↳) count as cited ids too');
assert.deepEqual(calls().at(-1), ['inject', 'coder build validate orders', '--file', 'src/api/orders.ts']);

// a resumed session that has already seen every picked id is not re-sent the block
assert.equal(omniContext(project, { query: 'q', exclude: ctx.ids, bin }).block, '');
// but one new id is enough to send it
assert.notEqual(omniContext(project, { query: 'q', exclude: ['a3f1c8d2e0b1'], bin }).block, '');

// a failing CLI degrades to "no context", never to a failed turn
process.env.STUB_MODE = 'crash';
assert.deepEqual(omniContext(project, { query: 'q', bin }), { block: '', ids: [] });
// an oversized block is cut on whole lines and still closes
process.env.STUB_MODE = 'huge';
const huge = omniContext(project, { query: 'q', bin });
assert.ok(huge.block.length <= MAX_OMNI_BLOCK_CHARS, 'the backstop holds');
assert.ok(huge.block.endsWith('=== END MEMORY ==='), 'and the block still parses');
assert.deepEqual(huge.ids, omniBlockIds(huge.block), 'ids describe only what was actually sent');
delete process.env.STUB_MODE;

// ── Write: anchored when the file exists, unanchored paths dropped ───

const id = mirrorToOmni(
  project,
  { claim: 'Orders are validated in orders.ts', kind: 'interface', files: ['src/api/orders.ts', 'src/missing.ts'] },
  bin
);
assert.equal(id, 'c04d77ae1234');
assert.deepEqual(calls().at(-1), [
  'remember', 'Orders are validated in orders.ts', '--kind', 'component', '--file', 'src/api/orders.ts',
], 'interface maps to component; a path not in the tree is not offered as an anchor');

// ── Query + file extraction ──────────────────────────────────────────

assert.deepEqual(
  filesNamedIn('Fix `src/api/orders.ts` and ./lib/db.py, not ../secret.ts or v1.2 or e.g. foo'),
  ['src/api/orders.ts', 'lib/db.py']
);
const q = omniQueryFor('coder', 'build-phase', 'Implement   ticket T3:\n  add validation ' + 'z'.repeat(2000));
assert.ok(q.startsWith('coder build phase Implement ticket T3: add validation'));
assert.ok(q.length < 700, 'a long brief does not become a 2k-char query');

// ── Run-start status ─────────────────────────────────────────────────

assert.match(prepareOmni(project, { DEVHOUSE_OMNI_MEMORY: 'off' }).summary, /off/);
assert.equal(prepareOmni(project, { OMNI_MEMORY_BIN: join(work, 'nope') , PATH: '' }).available, false);

// ── Optional: the real CLI ───────────────────────────────────────────

if (process.env.OMNI_MEMORY_REAL === '1') {
  const { resolveOmniBin, resetOmniBinCache } = await import('../src/lib/team/omni-memory.ts');
  resetOmniBinCache();
  const real = resolveOmniBin();
  assert.ok(real, 'OMNI_MEMORY_REAL=1 needs omni-memory on PATH or OMNI_MEMORY_BIN');
  console.log('  real CLI:', real.cmd);
}

rmSync(work, { recursive: true, force: true });
console.log('omni-memory bridge: all assertions passed');

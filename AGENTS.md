<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- OMNI-MEMORY:START — auto-generated; edit outside this block only -->
## Project memory (OmniMemory)

_Auto-generated 2026-12-01 · 73 verified memories · default branch `main`._

This project has a persistent, branch-aware memory layer that stays fresh automatically (rebuilt at session start and after commits). **It is a reliable source of truth — pull it instead of guessing.** It is NOT force-fed into every prompt (that wastes tokens); fetch it when relevant.

- **Pull on demand:** before assuming any architecture — or when you need a decision, flow, gotcha, endpoint, or DB schema — run `omni-memory inject "<what you need>"` for the ranked **VERIFIED PROJECT MEMORY** block, and cite the `[id]`s you rely on. (`omni-memory recall "<q>"` is a lighter search.)
- The snapshot below orients you; treat it and pulled memory as verified truth. If something isn't in memory or the code, say "not in memory" — do not invent endpoints, params, DB tables, or flows.
- When you learn a durable decision/flow/gotcha, run `omni-memory remember "<one sentence>" --kind <decision|flow|gotcha|fact>`.
- Full knowledge base: `.omni-memory/MEMORY.md` · dashboard: `omni-memory ui`.

**Key decisions**
- While a run is live, UI ticket actions are queued as files under <project>/.claude/ticket-ops/ and drained by the orchestrator, because it owns the state file; with no live run they are applied directly.  `[9d4cb148c6bf]` — `src/lib/workflow-store.ts`
- HostRunner is the default execution path; DockerRunner exists for narrow cases but is not the default because Claude subscription auth inside containers is unreliable, and a run that needs isolation it cannot get pauses (isolationPolicy 'ask') or fails ('required') instead of falling back to the host.  `[7e4e343b809f]` — `pipeline/runner.ts`
- All three CLIs go through one capability manifest and gate; gate-opencode.mjs and gate-antigravity.mjs are thin translators installed by installGates() in front of the same rules.  `[ff7fa7a29099]` — `src/lib/cli/gates.ts`
- The PreToolUse hook pipeline/.claude/hooks/approval-gate.mjs is a Node port of the old bash/jq script, so it runs on Windows; it denies by default and reads <project>/.claude/team-manifest.json written by writeTeamManifest at run start.  `[b53fe6b6379a]` — `pipeline/.claude/hooks/approval-gate.mjs`

**Gotchas**
- next dev rewrites the nextjs-agent-rules block in AGENTS.md, so removing it from a diff only recreates the change; the repo's guidance is to commit it with your work.  `[7e785cbe31a6]` — `AGENTS.md`
- pipeline/build-plan-template.md, checklist-template.md and pipelinebuildarchitecture.md still use the old fixed-squad letters (S, A, B, C, D, E) and the old Security Audit toggle; the current model is roster slots, and the audit runs whenever the auditor slot is filled.  `[006635e91ab3]` — `pipeline/build-plan-template.md`
- The Bash filters in the gate are pattern matches on the command string and are a guardrail, not a sandbox: python3 -c, eval and base64|sh bypass them, and hardlinks are not detected.  `[b0ef036ab06d]` — `SECURITY.md`

**Flows**
- Orchestrator runs the existing deploy block (A's deploy message → git commit → open file → BUILD COMPLETE).  `[44784ad2dd89]` — `pipeline/checklist-template.md`
- OpenCode has been driven through a complete plan → code → test → audit build with every member on it — planner, reviewer, coder, tester and auditor — and the tool it produced passed its own 14 tests.  `[e87f556c7567]` — `README.md`

**API map**
- Anything scripted against the API has to send `Content-Type: application/json` on every POST, including ones with no body, such as `/api/stop-pipeline`.  `[7c797b07ab33]` — `CHANGELOG.md`
- The one route that checked before, `/api/cli-providers`, accepted any localhost origin, so a page served by another local app on another port could post to it.  `[dd768b905a24]` — `CHANGELOG.md`

<!-- OMNI-MEMORY:END -->

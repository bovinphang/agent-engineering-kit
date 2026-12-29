# Agent Engineering Kit (AEK)

An **evidence-driven, cross-agent AI-native software engineering workflow toolkit** for greenfield projects and existing software repositories.

V0.3.0-rc.0 adds team approvals, a web console, read-only MCP and CI verification. See the [host matrix](docs/09-delivery/compatibility.md) for live test coverage.

[团队接入](docs/09-delivery/v0.3-team.md) · [服务端](apps/server/README.md) · [Web](apps/web/README.md) · [升级与回滚](docs/09-delivery/v0.3-package.md)

Read [the comprehensive Chinese guide](README.zh-CN.md), [quick start](docs/09-delivery/quickstart.md), [compatibility](docs/09-delivery/compatibility.md), and [security model](docs/07-verification/security-model.md).

## 60-second CLI intro

Requires Node 22+ and Git. The ZIP includes built JavaScript in `dist/`.

```bash
node ./bin/ai-engineering.mjs --help
node ./bin/ai-engineering.mjs init --project /path/to/repo --kind feature
node ./bin/ai-engineering.mjs install codex --project /path/to/repo --dry-run
node ./bin/ai-engineering.mjs install codex --project /path/to/repo
node ./bin/ai-engineering.mjs start "Add batch attachment downloads to the mail client" --project /path/to/repo
```

Ask the host Agent: “Use `ai-start` to implement this feature.” The host does the LLM work; AEK validates stage transitions, contracts, traceability, and test evidence.

Install targets include codex, claude, cursor, opencode and gemini. Only codex, claude and cursor have execution adapters.

## Development

```bash
npm install
npm run check
```

Built assets are included for offline use. There is no `package-lock.json` because the build environment had no npm registry access; generate and commit a lockfile before public npm publication.

## Scope limitations

Local HMAC evidence is **not a hardened trust boundary** against an agent with unrestricted local file access. Reviewer independence relies on external attestation, and full Agent-specific end-to-end smoke tests remain pending. See [security model](docs/07-verification/security-model.md).

License: MIT.

## V0.2 Agent subprocess and supervised E2E driver

The `agent-stage`, `agent-review`, and `drive` commands invoke your **locally installed and authenticated** Codex / Claude Code / Cursor Agent CLI. They are not an embedded hosted model or unattended cloud service. `drive` pauses for unresolved human decisions, protected Git branches, failing verification, and regulated delivery authorization. Auto-commit is opt-in and restricted to one task contract on a non-protected feature branch. The independent reviewer runs in a fresh temporary Git worktree, not the implementer's context.

```bash
node bin/ai-engineering.mjs agent-check codex
node bin/ai-engineering.mjs agent-check claude
node bin/ai-engineering.mjs agent-check cursor
node bin/ai-engineering.mjs drive --project /path/to/feature-repo --agent codex --reviewer claude --allow-agent-exec --allow-writes --allow-tests --auto-commit --max-fix-attempts 2
```

See [host acceptance guide](docs/09-delivery/v0.2-live-agent-acceptance.md), [runtime architecture and security](docs/03-architecture/v0.2-agent-runtime.md), and [local verification report](docs/09-delivery/v0.2-verification-report.md).

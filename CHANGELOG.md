# Changelog

## 0.3.0-rc.0 候选版（未发布）

- 增加团队服务、中文工作台、OIDC 验证、独立审批、审计导出和 GitHub 提交状态回写，详见[团队接入](docs/09-delivery/v0.3-team.md)。
- CLI 增加 team-sync、team-status、只读 mcp，以及 OpenCode、Gemini CLI 资产安装，保留现有本地项目行为。
- 修复 Windows Claude 原生入口与参数分隔、Codex 超时重连事件误判。见[验收范围](docs/09-delivery/v0.3-verification.md)。

- 新增 `typescript`、`c-cpp`、`android`、`ios` 和 `harmonyos` 五个内置技术栈包。项目可显式启用，手动 Skill、阶段 Agent 和独立审查均可读取对应指南。
- 任务契约新增可选的 `verification.timeout_ms`，默认每条命令仍为 30000 毫秒。
- npm 归档已验证五份完整指南。真实样例结果见[TypeScript](docs/09-delivery/technology-profile-packs-verification.md#typescript)、[C/C++](docs/09-delivery/technology-profile-packs-verification.md#c-cpp)、[Android](docs/09-delivery/technology-profile-packs-verification.md#android)、[iOS](docs/09-delivery/technology-profile-packs-verification.md#ios)和 [HarmonyOS](docs/09-delivery/technology-profile-packs-verification.md#harmonyos)验收记录，含各自待验证项。

## 0.1.0 - 2026-11-17 (local MVP preview)

- Nine-stage recoverable workflow with atomic state and append-only events.
- Guided human decision contract with blocking questions.
- FR/AC task traceability and executable JSON contracts with DAG and scoped paths.
- Git-bound local verification, detached logs, HMAC signatures, stale detection, and review records.
- Codex, Claude Code, Cursor Skill/Rule installers with dry-run, conflict preservation and safe uninstall.
- 12 Agent Skills, nine stage prompts, reference templates, CI starter and bilingual quick starts.
- 22 local Node unit/integration/E2E tests; target-host live model tests pending.

## 0.2.0 - 2026-11-17 (local integration beta)

- Added real subprocess adapters for `codex exec --json`, `claude -p --output-format json`, and `cursor-agent -p --output-format json`.
- Added `aek agent-check`, `agent-stage`, `agent-review` and resumable `drive` orchestration commands.
- Added short structured decision ingestion and blocking human DEC gates.
- Added explicit write/test authorization, branch-protected single-task auto-commits, bounded Agent self-repair, and actual command re-verification.
- Added fresh Git worktree reviewer process with JSON verdict validation, transcript audit, and mutation detection.
- Fixed Git status porcelain leading-whitespace parsing, transcript Git ignore, and same-commit verification evidence retry ordering.
- Added end-to-end simulated Agent fixture, fail-closed tests, and real-host acceptance manual.
- 3 commercial Agent CLI installations were **not** available here; live model end-to-end validation remains pending.

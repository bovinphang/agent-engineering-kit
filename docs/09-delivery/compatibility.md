# Agent 兼容性矩阵（V0.3，本地资产与 CLI 子进程协议验证结果）

**S1 = 生成标准 Skill；S2 = 项目规则与命令适配；S3 = 在目标 Agent 宿主完成全流程真实冒烟。** 已建立 S1/S2 文件验证以及 CLI 启动参数/结果协议的模拟 Agent 子进程测试，均不代表 S3。这里的“实现”仅指本包适配代码，不等于目标平台官方认证。

| 目标 | 项目安装位置 | 规则位置 | 本包实现 | 目标宿主实测 |
|---|---|---|---|---|
| Codex | `.agents/skills/` | `AGENTS.md` | S1 + S2 + CLI 模拟协议测试 | 待真实模型实测 |
| Claude Code | `.claude/skills/` | `CLAUDE.md` | S1 + S2 + CLI 模拟协议测试 | 待真实模型实测 |
| Cursor | `.cursor/skills/` | `.cursor/rules/ai-engineering.mdc` | S1 + S2 + CLI 模拟协议测试 | 待真实模型实测 |
| OpenCode | `.opencode/skills/` | `AGENTS.md` | S1 + S2，仅安装与文件校验 | 未实测 |
| Windsurf | 待适配 | 待适配 | 未实现 | 未实测 |
| Kilo | 待适配 | 待适配 | 未实现 | 未实测 |
| Gemini CLI | `.gemini/skills/` | `GEMINI.md` | S1 + S2，仅安装与文件校验 | 未实测 |
| GitHub Copilot | 待适配 | 待适配 | 未实现 | 未实测 |
| Antigravity | 待适配 | 待适配 | 未实现 | 未实测 |
| Augment | 待适配 | 待适配 | 未实现 | 未实测 |
| TRAE | 待适配 | 待适配 | 未实现 | 未实测 |
| CodeBuddy / WorkBuddy | 待区分两套插件模型 | 待适配 | 未实现 | 未实测 |
| Cline | 待适配 | 待适配 | 未实现 | 未实测 |
| Qoder | 待适配 | 待适配 | 未实现 | 未实测 |

## OpenCode 和 Gemini CLI 的项目安装

在已执行 `aek init` 的项目中，选择 `opencode` 或 `gemini`。下例以 OpenCode 为例。

~~~sh
aek install opencode --dry-run
aek install opencode
aek adapter-check opencode
aek uninstall opencode --dry-run
~~~

安装跳过一致文件，保留冲突内容。`adapter-check` 将与包内模板不同的规则和技能列为 `modified`，自定义规则需人工检查。卸载仅移除由工具安装且未修改的宿主资产。Codex 和 OpenCode 共享 `AGENTS.md`，若该文件由 AEK 安装，卸载任意一方会保留另一方使用的规则。项目原有的同内容文件也不会被接管。

`aek doctor` 的 `skills` 列出安装目标，`executionAgents` 列出允许执行的宿主。新目标尚未完成 S3，`agent-check`、`agent-stage`、`agent-review` 和 `drive` 均不接受这两个目标。实际工作区的技能发现、授权和触发方式仍需在对应宿主中确认。

## 适配路径参考

- OpenCode [技能目录](https://opencode.ai/docs/skills/)与[项目指令](https://opencode.ai/docs/instructions/)
- Gemini CLI [工作区技能](https://geminicli.com/docs/cli/using-agent-skills/)与[上下文文件](https://geminicli.com/docs/cli/gemini-md/)

- Codex：https://learn.chatgpt.com/docs/build-skills
- Claude Code：https://support.claude.com/en/articles/14554922-claude-code-user-faq
- Cursor：https://cursor.com/docs/skills

平台版本发生变动时，应使用对应平台官方文档重验 Skills 入口、规则行为和命令能力。应对每个 Agent 分别记录：安装验证、可发现 Skill、短提示词触发、文件读写、CLI 执行、门禁阻断、恢复能力、独立审查与交付审批，不能将单一静态文件检查当作完整适配。

V0.2 的实际操作命令及验收证据清单：[`v0.2-live-agent-acceptance.md`](v0.2-live-agent-acceptance.md)。本环境执行 `agent-check`：Codex、Claude、Cursor 均返回 `available: false`（未安装），不能将它们列为宿主实测成功。

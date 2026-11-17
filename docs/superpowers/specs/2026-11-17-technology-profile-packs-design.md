# 技术栈 Profile Packs 设计

日期：2026-11-17

## 目标与交付范围

同一批发布 TypeScript、C/C++、Android、iOS 和 HarmonyOS 五个内置技术栈包。已初始化的项目可以显式启用一个或多个包，手动工作流、阶段 Agent 和独立审查都能读取已选的规则。已有项目默认使用空列表，继续现有工作流。

现有 [PRD](../../01-requirements/prd.md) 将技术栈交给 Profile Packs 扩展。`profiles/` 下已有项目类型和流程门禁配置。本期在 `profiles/technology/` 放置技术栈资源，保留现有项目类型、风险配置和审批机制。React/Vue、Spring Boot、Go、Rust、Python、Tauri/Electron、Flutter/React Native 仍属于 PRD 中的扩展范围。

## 包内容与支持范围

每个包由目录索引中的元数据和一份 Markdown 指南组成。元数据包含稳定 ID、显示名称和摘要。指南包含环境要求、仓库识别线索、构建和验证建议、审查关注点以及应记录的验收结果。识别线索供 Agent 阅读与核对，例如 `tsconfig.json`、`CMakeLists.txt`、Gradle Wrapper、Xcode 工程和 `hvigorfile.ts`。用户通过 CLI 选择启用的包。

| ID | 首版基线 | 构建、验证和审查关注点 |
| --- | --- | --- |
| `typescript` | TypeScript 库、SDK 或 Node.js CLI，也可与框架项目叠加 | 识别仓库的包管理器和已有脚本，检查类型和测试，审查公开类型、运行时边界和声明文件。 |
| `c-cpp` | 使用 CMake / CTest 的 C 和 C++ 项目 | 使用仓库已有的构建预设或配置，分别检查 C/C++ 标准，关注资源生命周期、ABI 和编译器诊断。 |
| `android` | Kotlin + Jetpack Compose，兼顾 Java / Views 存量项目 | 识别 Gradle 模块和构建变体。区分 JVM 单测和设备或模拟器测试，审查生命周期、权限和配置变更。 |
| `ios` | Swift + SwiftUI，兼顾 UIKit / Objective-C 存量项目 | 识别 Xcode 工程或工作区、scheme 和目标设备。区分单元测试与 UI 测试，审查生命周期、并发和权限声明。 |
| `harmonyos` | HarmonyOS Stage 模型下的 ArkTS + ArkUI | 识别 SDK、模块和 Hvigor 构建入口，使用仓库已有的构建和测试任务，审查应用生命周期、权限和设备适配。 |

首版覆盖的是表中的工具链基线。Java / Views 和 UIKit / Objective-C 提供存量场景指引，单独记录实际验证范围。

## CLI 与数据流

- `aek profile list` 列出发行包中的五个内置技术栈包。在已初始化项目中同时显示启用状态。
- `aek profile show <id>` 展示该包的元数据和指南。`aek profile show --enabled` 展示当前项目已启用的指南，供安装后的手动规划、实现和审查工作流读取。
- `aek profile enable <id>...` 在已初始化项目中追加选择。先验证整批 ID，再在项目锁内原子更新 `.ai-engineering/config.json` 的 `technologyProfiles`。按启用顺序去重，保留其他配置字段。已全部启用时跳过写入。提示用户把选中的包随项目配置提交，以便团队和独立审查使用同一组规则。
- CLI 和两种 Agent 上下文通过同一个技术栈包读取模块解析发行资源。阶段 Agent 在提示中附上已启用的指南和来源 ID，独立审查使用待审提交对应的项目配置。每份指南限制为 8 KiB，五份合计最多 40 KiB，资源校验检查该上限。
- 包指南提供建议。项目内已有规则和用户确认的决策决定具体做法。对于同时启用多个包的仓库，按当前任务涉及的模块使用相应工具链。

## 执行与失败处理

任务规划把适合当前仓库的命令整理成 `verification.commands` 参数数组。沿用现有 `aek verify --allow-exec`、路径审计、退出码、日志、签名证据及阶段门禁。包启用只写项目配置。依赖安装、SDK 配置和测试运行由原有工作流与执行授权控制。

现有验证执行器以项目根为工作目录，禁用 shell。为容纳长时移动端构建，在任务契约增加可选的 `verification.timeout_ms`，作为每条命令的超时，范围为 1 到 900000 的整数，默认仍为 30000。CLI 验证和 `drive` 共用执行逻辑，现有契约哈希覆盖该配置。Windows 验收验证 Java 启动项目已提交的 Gradle Wrapper JAR 的方式，示例和文档以通过真实构建的参数为准，继续使用参数数组和 `shell: false`。

未知 ID、非法资源或缺失的项目配置给出具体错误，整批启用失败时配置无写入。缺少工具链、设备、模拟器或有效的命令入口时，报告具体依赖和受影响的检查。任务契约中的必需检查执行失败或超时，继续按现有门禁阻断。外部工具链验收缺少运行环境时，状态为待验证，记录补测所需环境。

## 验收计划

1. **基础回归**。执行仓库现有 `npm run check`。用旧项目配置和空包列表验证现有工作流。覆盖多包启用、重复启用、未知 ID 的整批失败、并发启用和配置路径安全。验证自定义超时、非法超时值和旧契约默认行为。
2. **发行与工作流集成**。从生成的 npm 包执行 `list`、`show` 和 `enable`。对五个包逐一验证手动读取、阶段 Agent 输入和独立审查输入。验证只启用所需的包，并保留现有任务契约证据和审查行为。用可控的 Agent 测试替身检查实际交给 CLI 子进程的上下文。
3. **五套真实样例**。TypeScript 样例运行类型检查与测试。C/C++ 样例编译两种语言并运行 CTest。Android 样例用 Gradle 构建并运行 JVM 单测，补验 Windows 的执行入口。iOS 样例在 macOS + Xcode 上运行模拟器构建和测试。HarmonyOS 样例在配好 SDK 的环境运行 Hvigor 构建和测试。每项记录宿主环境、工具链版本、命令、退出码和证据路径。设备测试和存量框架的验证状态单列。
4. **文档交付**。更新 PRD、快速入门和发行说明，给出显式启用、组合使用、执行验证与补测方法。发布说明按包列出真实样例结果和待验证项。

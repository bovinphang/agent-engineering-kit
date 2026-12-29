# 技术栈 Profile Packs 实施计划

> **执行技能**　逐项执行时使用 `superpowers:subagent-driven-development` 或 `superpowers:executing-plans`。用复选框记录每一步。

**目标**　同批发布 `typescript`、`c-cpp`、`android`、`ios`、`harmonyos` 五个可组合的技术栈包，并验证从发布产物、项目配置到 Agent 上下文和任务证据的完整链路。

**架构**　发行资源提供目录和指南，Core 统一负责读取、校验和启用。CLI 和 Agent 共用解析结果，现有任务契约继续作为验证命令入口。

**技术栈**　TypeScript、Node.js 22+、Node 原生测试、Git 和 npm。宿主样例使用 TypeScript、CMake/CTest、Android Gradle、Xcode 和 Hvigor。

**批准的设计**　[技术栈 Profile Packs 设计](../specs/2026-11-17-technology-profile-packs-design.md)

---

## 文件与依赖

| 任务 | 文件与职责 | 依赖 |
| --- | --- | --- |
| 1. 发行目录 | `profiles/technology/{index.json,typescript.md,c-cpp.md,android.md,ios.md,harmonyos.md}` 存放目录和指南。 `packages/core/src/technology-profiles.ts` 解析资源，`tests/technology-profiles.test.mjs` 覆盖实际资源和非法输入。 | 无 |
| 2. 项目启用与 CLI | `packages/core/src/technology-profiles.ts` 处理配置读写，`packages/cli/src/index.ts` 提供公开命令。 `tests/technology-profiles.test.mjs` 覆盖 CLI、并发和路径安全。 | 1 |
| 3. 三条工作流接入 | `packages/agents/src/runtime.ts` 生成阶段与独立审查上下文，`skills/{ai-plan,ai-build,ai-review}/SKILL.md` 引导手动读取，`tests/agent-runtime.test.mjs` 验证子进程接收的内容。 | 2 |
| 4. 命令超时 | `schemas/task-contract.schema.json`、`packages/core/src/validation.ts` 和 `packages/core/src/engine.ts` 声明、检查并执行超时配置。 `tests/flow.test.mjs` 验证失败和证据。 | 无，可在 3 后实施 |
| 5. 打包与真实工具链验收 | 运行真实发行归档冒烟，并在 `docs/09-delivery/technology-profile-packs-verification.md` 记录五个样例的验收状态。更新 `docs/01-requirements/prd.md`、`docs/09-delivery/quickstart.md`、`CHANGELOG.md`。 | 1–4 |

每个代码任务在第一次执行测试前先运行 `npm run build`，使测试加载的 `dist/` 对应当前源码。代码任务提交时包含相应的已跟踪构建产物和新增运行时模块。最终运行 `npm run check`。Windows 上用 Git 按 LF 检出以满足现有 lint，符号链接测试在有权限的 Windows 环境或 Linux 中验证。

## 任务 1　内置目录与读取

- [x] **添加目录测试。** 导入 `loadTechnologyCatalog`，读取发行资源，断言 ID 顺序和五份指南的固定标题。使用测试临时目录构造重复 ID、路径分隔符、缺失文档、空内容和超过 8192 UTF-8 字节的指南。

```js
const catalog = await loadTechnologyCatalog();
assert.deepEqual(catalog.map(pack => pack.id),
  ['typescript', 'c-cpp', 'android', 'ios', 'harmonyos']);
assert.ok(catalog.every(pack => Buffer.byteLength(pack.guide, 'utf8') <= 8192));
```

- [x] 运行 `npm run build` 和 `node --test tests/technology-profiles.test.mjs`，确认新模块尚未存在导致测试失败。
- [x] **实现目录格式和加载。** `index.json` 的顶层为数组，条目形如 `{"id":"android","name":"Android 原生","summary":"Kotlin、Jetpack Compose 与 Gradle"}`。指南文件由通过 `/^[a-z][a-z0-9-]*$/` 校验的 ID 生成，目录只读。逐项检查重复 ID、缺失或非空字符串字段，并在读入后检查指南长度。默认路径从模块的 `import.meta.url` 推导，沿用 `runtime.ts` 的发行根相对路径。

```ts
export interface TechnologyPack {
  id: string;
  name: string;
  summary: string;
  guide: string;
}
export async function loadTechnologyCatalog(
  directory = bundledTechnologyProfilesDirectory,
): Promise<TechnologyPack[]> {
  const index: unknown = JSON.parse(await readFile(join(directory, 'index.json'), 'utf8'));
  const entries = validateTechnologyIndex(index);
  return Promise.all(entries.map(async entry => {
    const guide = await readFile(join(directory, entry.id + '.md'), 'utf8');
    if (!guide.trim() || Buffer.byteLength(guide, 'utf8') > 8192) {
      throw new Error(`Invalid technology profile guide: ${entry.id}`);
    }
    return { ...entry, guide };
  }));
}
```

- [x] **一次编写五份指南。** 每份使用“环境、识别线索、构建与验证、独立审查、证据”五个小节。TypeScript 按锁文件和已有脚本识别包管理器，覆盖类型检查与公开类型。C/C++ 覆盖 CMake configure/build、CTest、编译标准和资源生命周期。Android 覆盖 Variant、JVM/设备测试、Kotlin/Compose 和 Java/Views。iOS 覆盖 scheme、模拟器、SwiftUI/UIKit/Objective-C 和签名环境。HarmonyOS 覆盖 DevEco SDK、ArkTS/ArkUI、Hvigor、Stage 和项目中的测试入口。每份指南记录命令、退出码和日志，补充各自的环境或设备信息。
- [x] 重跑任务测试。执行 `npm run lint`、`npm run typecheck`，提交 `feat: 添加五类内置技术栈目录`。

## 任务 2　启用与查询

- [x] **添加 CLI 测试。** 用 `execFileSync(process.execPath, [cliPath, ...args])` 调真实 CLI。在临时目录执行 `init`。断言新启用按输入顺序去重，`list` 在初始化前也能列目录，`show android` 返回指南，`show --enabled` 返回启用顺序。执行 `enable ios nonexistent` 后逐字节比较配置。用两个并行 CLI 进程启用不同包，断言都保存。路径测试在 Windows 使用目录 junction 覆盖 `.ai-engineering`，Linux 同时覆盖文件符号链接和目录符号链接。

```js
cli('profile', 'enable', 'c-cpp', 'android', 'android');
assert.deepEqual(cli('profile', 'show', '--enabled').map(pack => pack.id),
  ['c-cpp', 'android']);
const before = await readFile(configPath, 'utf8');
assert.throws(() => cli('profile', 'enable', 'ios', 'nonexistent'), /nonexistent/);
assert.equal(await readFile(configPath, 'utf8'), before);
```

- [x] 运行 `node --test tests/technology-profiles.test.mjs`，确认 CLI 子命令缺失。
- [x] **增加配置入口。** 在 `technology-profiles.ts` 实现以下三个入口。配置读取区分 ENOENT 与其他错误。已存在的配置缺少 `technologyProfiles` 时按空列表处理。非字符串数组、未知 ID 或非安全路径报出具体错误。对启用操作，在建锁前检查目录和 config，锁内再次校验并读取最新内容，拒绝符号链接和非文件目标。使用 `withLock` 和 `writeAtomic` 保留其他配置字段。先解析整批 ID，再修改配置。

```ts
export type TechnologyPackSummary = Omit<TechnologyPack, 'guide'>;
export async function listTechnologyProfiles(root: string):
  Promise<Array<TechnologyPackSummary & { enabled: boolean }>>;
export async function getEnabledTechnologyProfiles(root: string):
  Promise<TechnologyPack[]>;
export async function enableTechnologyProfiles(root: string, ids: string[]):
  Promise<{ enabled: string[]; changed: boolean }>;
```

  对已启用的条目保留原顺序，新值使用 `[...new Set([...current, ...ids])]` 合并。为没有配置的独立审查旧夹具提供空列表，CLI 的 `show --enabled` 和 `enable` 在未初始化时明确提示 `aek init`。对 `show <id>` 从完整目录按精确 ID 匹配。CLI 支持 `aek profile --project <path> enable android` 和 `aek profile enable android --project <path>`。解析时只移除项目选项和它的值，保留全部 ID。拒绝无效选项、缺失参数、`--enabled` 与 ID 混用和多余参数。 `enable` 输出 `enabled`、`changed` 和提交配置的提示。
- [x] 运行 `npm run build`、`node --test tests/technology-profiles.test.mjs`、`npm run lint`、`npm run typecheck`。提交 `feat: 支持查询和启用技术栈包`。

## 任务 3　阶段 Agent、独立审查与手动工作流

- [x] **扩展子进程测试。** 为 `readyReview` 增加可选的 ID 列表，在完成基线提交前启用包，只把 `.ai-engineering/config.json` 加入基线提交。保留缺配置的旧夹具覆盖。以两组 `['typescript','c-cpp','android']` 和 `['ios','harmonyos']` 测试每个 ID 两次可见性，第一组启用时第二组必须无对应来源段落，反向同理。让测试替身在子进程内核对末尾提示参数，避免用与运行时相同的渲染函数测试自身。

```js
const prompt = process.argv.at(-1);
for (const id of expectedIds) {
  if (!prompt.includes('### Profile: ' + id + '\n')) process.exit(21);
}
for (const id of excludedIds) {
  if (prompt.includes('### Profile: ' + id + '\n')) process.exit(22);
}
```

- [x] 运行 `node --test tests/agent-runtime.test.mjs`，确认 Agent 提示缺少启用包而失败。
- [x] **接入共用渲染。** 在 `runtime.ts` 加入 `technologyProfileContext(root)`，从 `getEnabledTechnologyProfiles` 读取。列表为空返回空字符串，其余按配置顺序拼接完整指南，标题为 `### Profile: <id>`。阶段从工作项目读取，在 `promptForStage` 合入。审查从 `freshReviewWorkspace` 的 `dir` 读取，在现有 `try/finally` 里每次审查运行只解析一次。保留审查提示中的契约、Spec、证据和 diff。

```ts
async function technologyProfileContext(root: string): Promise<string> {
  const packs = await getEnabledTechnologyProfiles(root);
  if (!packs.length) return '';
  const guides = packs.map(({ id, guide }) => `### Profile: ${id}\n${guide.trim()}`);
  return `\n\n## Technology Profiles\nUse them as guidance alongside project rules and approved decisions.\n${guides.join('\n\n')}`;
}
```

  在 Windows 用五包同时启用和较长审查 diff 做子进程回归。Windows 的估算按 UTF-16 计，把可执行文件路径、代理参数和完整提示逐项按 `2 * value.length + 3` 累计，以 32000 为保守上限。先保留来源标题、指南、任务契约和证据摘要，再用剩余空间容纳可截取的 Spec 和 diff。预算测试使用带引号和反斜杠的长输入，覆盖 Windows 参数转义产生的额外长度。固定信息本身超出可启动长度时返回解释明确的错误。
- [x] **接入手动工作流。** 在 `ai-plan`、`ai-build` 和 `ai-review` 的读取步骤加入 `aek profile list` 和 `aek profile show --enabled`。将包建议用于相应模块。规划时明确使用仓库自身入口生成契约参数数组。
- [x] 运行 `npm run build`、`node --test tests/agent-runtime.test.mjs tests/skills.test.mjs`、`npm run lint` 和 `npm run typecheck`。提交 `feat: 向阶段和独立审查提供技术栈指南`。

## 任务 4　可选验证超时

- [x] **补充契约测试和执行测试。** 在 `tests/flow.test.mjs` 的现有契约校验夹具上测试边界，复用现有的 verify 阶段夹具。阻塞命令用 `[process.execPath, '-e', 'setInterval(() => {}, 1000)']` 和 `timeout_ms: 100`，断言 `passed === false`、退出码 124、日志包括超时、阶段依旧无法前进。既有成功测试继续覆盖缺省契约。

```js
for (const timeout_ms of [null, '1000', -1, 0, 1.5, 900001]) {
  const invalid = { ...contract, verification: { ...contract.verification, timeout_ms } };
  assert.match(validateContracts([invalid], sampleSpec).errors.join('\n'), /timeout_ms/);
}
for (const timeout_ms of [1, 900000]) {
  const valid = { ...contract, verification: { ...contract.verification, timeout_ms } };
  assert.equal(validateContracts([valid], sampleSpec).ok, true);
}
```

- [x] 用 `node --test --test-name-pattern 'verification timeout|timeout_ms' tests/flow.test.mjs` 确认旧实现失败。先跑参数校验用例，避免在旧 runner 上等待默认 30 秒。
- [x] **实现字段与执行。** Schema 在 `verification.properties` 增加 `"timeout_ms":{"type":"integer","minimum":1,"maximum":900000}`。TS 在 `TaskContract.verification` 增加 `timeout_ms?: number`。运行时验证非法值，错误包含任务 ID。 `verifyTasks` 将 `task.verification.timeout_ms` 传给现有 `execute`，保留缺省值、执行授权与证据签名。计时器触发时记录超时文本和状态、终止子进程，并释放它的 stdout/stderr 读取句柄，避免构建工具子进程持有管道时拖住主验证。成功退出与超时竞争时，定时器已触发的结果始终为 124。

```ts
const timeout = task.verification?.timeout_ms;
if (timeout !== undefined && (!Number.isInteger(timeout) || timeout < 1 || timeout > 900000)) {
  errors.push(`${task.id}: verification.timeout_ms must be an integer from 1 to 900000`);
}
// verifyTasks
const result = await execute(root, command, task.verification.timeout_ms);
```

- [x] 运行 `npm run build`、`node --test tests/flow.test.mjs tests/agent-runtime.test.mjs`、`npm run lint`、`npm run typecheck`。提交 `feat: 支持任务契约设置验证超时`。

## 任务 5　实际包验证与交付

- [x] **验证发布产物。** 在临时目录执行 `npm pack --ignore-scripts --pack-destination <临时目录> --json`，用返回的 `filename` 执行 `tar -xzf <包路径> -C <临时目录>`。对解包后的 `package/bin/ai-engineering.mjs` 执行五包的 `profile list`、`profile show`、`init`、`profile enable typescript c-cpp android ios harmonyos` 和 `profile show --enabled`。核对完整指南、启用顺序、发行包中无本机 SDK 或证书。
- [x] **用真实工具链验证四套样例并记录第五套样例的补测步骤。** 把生成或安装大型 SDK 的步骤留在样例工作目录，仓库版本记录使用 `docs/09-delivery/technology-profile-packs-verification.md`。可直接复用 AEK 验收夹具的 Git/阶段推进步骤，但命令必须调用真实工具。每条命令以字符串数组写入样例的任务契约，用 `aek verify --allow-exec` 执行并记录日志引用。样例仓库把构建输出加入自己的忽略规则。

| 包 | 最小工程与断言 | 命令和判定 |
| --- | --- | --- |
| TypeScript | 小型库导出 `add(a: number, b: number)`，测试 `add(2, 3) === 5`。 `tsconfig.json` 开启 `strict` 并输出到已忽略的 `dist/`。 | 用 `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` 检查类型，用同一工具省略 `--noEmit` 编译，执行 `node --test test/add.test.mjs`。三条退出码须为 0。 |
| C/C++ | `CMakeLists.txt` 同时启用 `C` 和 `CXX`。C 函数返回 5，C++ 测试用 `extern "C"` 声明调用它，经 `add_test` 注册。 | `cmake -S . -B build`、`cmake --build build --config Debug`、`ctest --test-dir build -C Debug --output-on-failure`，必须实际运行并通过一个测试。 |
| Android | 在已装 SDK 的宿主用 Android Studio 的 Compose 空工程模板，加一个不依赖设备的 Kotlin JVM 测试， `assertEquals(5, 2 + 3)`。 | POSIX 主机验证 `./gradlew --no-daemon :app:assembleDebug :app:testDebugUnitTest`。Windows 验证 `java -classpath gradle/wrapper/gradle-wrapper.jar org.gradle.wrapper.GradleWrapperMain --no-daemon :app:assembleDebug :app:testDebugUnitTest`，用任务契约的参数数组表达。核对 APK 和 JVM 测试 XML。 `connectedDebugAndroidTest` 单列。 |
| iOS | 在 macOS 用 Xcode 建 `ProfileSample` SwiftUI App 和 Unit Test target。增加带断言的 Swift 单测。 | 用 `xcodebuild -list` 与 `xcodebuild -showdestinations -scheme ProfileSample` 选实际 scheme 和模拟器 ID，执行 `xcodebuild -project ProfileSample.xcodeproj -scheme ProfileSample -destination "id=<模拟器 ID>" -derivedDataPath .build/xcode -resultBundlePath .build/profile.xcresult test`。核对构建、测试数和结果包。 |
| HarmonyOS | 在已装 SDK 的宿主用 DevEco Studio 创建 Stage / ArkTS 空应用与单元测试模板。新增带断言的样例测试。 | 用项目自带 Hvigor 入口执行 `tasks`，从该工程配置或 IDE 构建/测试任务输出获取构建及测试的完整 argv。执行实际组装和测试，核对应用产物及确实运行了样例断言。文档记录 SDK 版本、任务路径、完整 argv 及测试是否依赖设备。 |

- [x] **填充验收证据。** 记录包 ID、样例来源或可复现创建步骤、OS/SDK 和版本、argv、证据文件、结果。任何必需命令失败记失败。宿主缺少 macOS、SDK、模拟器或设备时记待验证，并写明谁接手时需要怎样的环境和上述哪条命令。Android 设备测试、Java/Views 和 iOS UIKit/Objective-C 按实际完成情况单列。
- [x] **更新面对用户的文档。** PRD 增加本次五类及首版基线。快速入门加入 `aek profile list`、`aek profile show android`、`aek profile enable android c-cpp`、`aek profile show --enabled`、`aek verify --allow-exec`，解释应提交项目配置，列出 Windows Gradle 验证结果和可选契约超时。说明已安装的技能可以直接运行 `aek profile show --enabled`。需要更新技能文件时先查看 `aek uninstall <agent> --dry-run`，按现有文档处理自定义文件，再重新安装。发行说明链接各包的真实验证状态。
- [x] Android Linux Wrapper 已通过 Kotlin/Compose 和 Java/Views 两套样例的 Debug 构建与 JVM 单测。HarmonyOS 模拟器直接运行 Hypium 通过 1/1。
- [x] Android 官方 Java/Views 存量工程适配后测试通过 9/9，HarmonyOS 模拟器解锁后通过 AEK 验证。
- [x] Android 11 模拟器界面测试通过 1/1，SwiftUI 模拟器单测和 UI 测试通过 2/2，UIKit/Objective-C 存量工程通过 73/73。
- [ ] 补测 iOS、HarmonyOS 真机测试。当前暂无已配置调试签名的专用真机。主机和样例要求见[实际验收记录](../../09-delivery/technology-profile-packs-verification.md)。
- [x] Ubuntu 上运行 `npm run check`，77 项通过、2 项按平台跳过。Windows 上通过 `npm run lint`、`npm run typecheck`、`npm pack --dry-run --ignore-scripts` 和 `git diff --check`，复核打包冒烟与工具链证据。交付提交使用 `docs: 发布五类 Profile Packs 使用和验收说明`。

## 交付检查

五个包在同一发行产物可查询、启用和读取，各入口使用同一份包内容。旧项目及旧契约继续工作。超时和缺失工具链保留真实失败证据。五类各有工具链验收记录，待验证结果及补测条件可在发行说明中定位。

# 技术栈 Profile Packs 验收记录

首次验收日期为 2026-12-04，移动端于 2026-12-28、2026-12-29 补测，CLI 包版本为 0.2.0。五份指南均通过 npm 归档验证，五类样例用各自真实工具链运行并通过 AEK 验证门禁。

| 包 | 首版样例结果 |
| --- | --- |
| [typescript](#typescript) | Windows 上类型检查、构建和 Node 单测通过。 |
| [c-cpp](#c-cpp) | Windows 上 CMake 配置、C11/C++17 构建和 CTest 通过。 |
| [android](#android) | Windows 上 Gradle Wrapper JAR 构建 Debug APK 并通过 Kotlin JVM 单测。Linux Wrapper 下 Compose 和 Java/Views 样例均通过。官方 BasicSample 适配后 JVM 测试通过 9/9。Android 11 模拟器界面测试通过 1/1。 |
| [ios](#ios) | UIKit/Objective-C 存量工程通过 73/73。SwiftUI 模拟器通过 2/2，真机待验证。 |
| [harmonyos](#harmonyos) | Windows 上 Hvigor 构建 Stage 应用的未签名 HAP 并通过 ArkTS 本地单测。模拟器 AEK 验证通过，Hypium 通过 1/1，真机待验证。 |

## npm 发行包

在 Windows 10（19045）、Node.js 24.15.0 和 npm 11.12.1 下，从仓库执行 `npm pack --ignore-scripts --pack-destination <临时目录> --json`。生成 `agent-engineering-kit-0.2.0.tgz`，再执行 `tar -xzf <归档> -C <临时目录>`。这两个命令均退出 `0`。

在另一个空临时项目中，用绝对路径运行解包后的入口。以下九次 CLI 调用均退出 `0`。用 `tar -tzf <归档>` 同时检查归档路径，确认无本机 SDK、应用构建产物、证书或私钥。五个包的目录与 Markdown 指南均在归档内。

~~~text
node <临时目录>/package/bin/ai-engineering.mjs profile list
node <临时目录>/package/bin/ai-engineering.mjs profile show typescript
node <临时目录>/package/bin/ai-engineering.mjs profile show c-cpp
node <临时目录>/package/bin/ai-engineering.mjs profile show android
node <临时目录>/package/bin/ai-engineering.mjs profile show ios
node <临时目录>/package/bin/ai-engineering.mjs profile show harmonyos
node <临时目录>/package/bin/ai-engineering.mjs init
node <临时目录>/package/bin/ai-engineering.mjs profile enable typescript c-cpp android ios harmonyos
node <临时目录>/package/bin/ai-engineering.mjs profile show --enabled
~~~

比对 `profile list` 与仓库 `profiles/technology/index.json` 的目录顺序、名称和摘要，初始 `enabled` 均为 `false`。逐包比对 `profile show <id>` 的 `guide` 字段与该包源文件全文，包括换行。最后核对 `profile show --enabled` 的完整输出等于五次逐包查询的结果，且 `.ai-engineering/config.json` 的 `technologyProfiles` 等于上例的启用顺序。

## 样例通用步骤

1. 为每个样例创建独立 Git 仓库，准备对应工具链与最小工程。把依赖目录、本机配置和构建输出加入项目自身的忽略规则。运行 `aek init --kind feature`、`aek profile enable <id>`，提交样例基线、`.ai-engineering/config.json` 和初始化生成的 `.ai-engineering/.gitignore`。
2. 运行 `aek start "验证技术栈样例" --mode feature`，依次编写 `docs/01-requirements/analysis.md`、`docs/01-requirements/spec.md` 和 `docs/03-architecture/design.md`，每完成一项运行 `aek advance`。Spec 使用 `## FR-001 样例通过验证` 和 `AC-FR-001-01: 样例构建成功且断言通过。`。
3. 复制 AEK 发行目录中的 `templates/contracts/task-contract.json` 至 `docs/06-tasks/contracts/TASK-001.json`。引用上述 FR 和 AC，将 `allowed_paths` 设为实际修改的样例源码与测试范围，并把下文的参数数组按顺序写入 `verification.commands`。运行 `aek contract-check` 和 `aek advance`，将分析、规格、设计和批准的契约单独提交。
4. 再单独提交样例的源码或测试改动，确保最后一笔提交只包含 `allowed_paths` 内的文件。验证器以 `HEAD` 的提交差异审计改动范围。运行 `aek advance` 进入验证。
5. 在干净工作区运行 `aek verify --allow-exec`，查看日志和构建产物，再运行 `aek advance`。五类实测样例均进入 `review`。首次验收只有 Android 签名验证使用 600000 毫秒的超时，其余三套按默认 30000 毫秒运行。复测可按工具链实际耗时设置 `verification.timeout_ms`。下文的日志相对于各自样例根目录，取自 `.ai-engineering/state.json` 中的命令证据。每次复测产生新的日志文件名。

## TypeScript

**环境与工程。** Windows 10（19045）、Node.js 24.15.0、TypeScript 5.9.3。新建 `"type": "module"` 的 npm 项目，用 `npm install --save-dev --save-exact typescript@5.9.3` 安装编译器。`tsconfig.json` 启用 `strict`，设置 `target: ES2022`、`module: NodeNext`、`rootDir: src`、`outDir: dist`，包含 `src`。在 `src/add.ts` 导出带数字类型的 `add(a, b)`，返回两数之和。在 `test/add.test.mjs` 用 `node:test` 从 `../dist/add.js` 导入并断言 `add(2, 3) === 5`。忽略 `dist/` 和 `node_modules/`。

### 命令

~~~json
[
  ["node", "node_modules/typescript/bin/tsc", "--noEmit", "-p", "tsconfig.json"],
  ["node", "node_modules/typescript/bin/tsc", "-p", "tsconfig.json"],
  ["node", "--test", "test/add.test.mjs"]
]
~~~

| 检查 | 退出码 | AEK 耗时 | 日志 |
| --- | --- | --- | --- |
| 类型检查通过 | 0 | 8921 ms | `.ai-engineering/evidence/41d73236-1fa7-4811-bf4c-03d6dd6e2860.log` |
| 编译生成 `dist/add.js` | 0 | 7162 ms | `.ai-engineering/evidence/e63b6f63-84f5-4287-82bc-d968e73b3d33.log` |
| `adds integers` 测试通过，1/1 | 0 | 913 ms | `.ai-engineering/evidence/a14e326c-1ff7-406c-93b8-ace1af24abb6.log` |

<a name="c-cpp"></a>

## C/C++

**环境与工程。** Windows 10（19045）、CMake/CTest 3.29.2、GCC/G++ 13.2.0、Ninja 1.12.0。在 `CMakeLists.txt` 用 `project(ProfileSample LANGUAGES C CXX)` 声明双语言工程，将 `add.c` 加入 C11 静态库 `sample`。`add.c` 定义 `int add(int a, int b)` 并返回 `a + b`。把 `add_test.cpp` 编译为 C++17 可执行文件 `sample_test` 并链接 `sample`。测试经 `extern "C" int add(int a, int b);` 调用 C 函数，返回 `add(2, 3) == 5 ? 0 : 1`。调用 `enable_testing()`，用 `add_test(NAME add_c_from_cpp COMMAND sample_test)` 注册测试。忽略 `build/`。

### 命令

~~~json
[
  ["cmake", "-S", ".", "-B", "build", "-G", "Ninja", "-DCMAKE_C_COMPILER=gcc", "-DCMAKE_CXX_COMPILER=g++", "-DCMAKE_BUILD_TYPE=Debug"],
  ["cmake", "--build", "build", "--config", "Debug"],
  ["ctest", "--test-dir", "build", "-C", "Debug", "--output-on-failure"]
]
~~~

| 检查 | 退出码 | AEK 耗时 | 日志 |
| --- | --- | --- | --- |
| 配置识别 C 和 C++ 编译器 | 0 | 4085 ms | `.ai-engineering/evidence/4ef8e591-ce93-4822-b670-986c9356a63d.log` |
| 编译并链接 `build/libsample.a` 和 `build/sample_test.exe` | 0 | 4391 ms | `.ai-engineering/evidence/47024403-7c91-480c-a23d-5b2b0100e5e1.log` |
| `add_c_from_cpp` 测试通过，1/1。CTest 另写入 `build/Testing/Temporary/LastTest.log` | 0 | 1487 ms | `.ai-engineering/evidence/c75a12f5-0862-499b-b530-411eb3ef72ae.log` |

## Android

**环境与工程。** Windows 10（19045）、Temurin JDK 25.0.3、Gradle 9.1.0、Android Gradle Plugin 9.0.1、Kotlin/Compose 插件 2.2.10、Android SDK API 36、Build Tools 36.0.0。创建包含 `app` 模块的 Kotlin Compose 应用 `ProfileSample`，在 `settings.gradle` 配置 Google、Maven Central 和 Gradle Plugin Portal，保留 Gradle 9.1.0 Wrapper。模块的 `compileSdk` 和 `targetSdk` 为 36，`minSdk` 为 24，启用 `buildFeatures.compose`，依赖 `androidx.activity:activity-compose:1.10.1`、`androidx.compose.material3:material3:1.3.2` 和 `junit:junit:4.13.2`。将 `example.profiles.MainActivity` 注册为启动 Activity，在 `setContent` 中展示 `add(2, 3)`，在 `app/src/test/java/example/profiles/AddTest.kt` 用 JUnit 断言其结果为 `5`。忽略 `local.properties`、`.gradle/`、`.kotlin/` 和各模块的 `build/`。

按宿主配置 JDK 与 SDK。验证使用本地 Gradle 9.1.0 发行 ZIP，复测也可用 Wrapper 的官方发行 URL。先运行同一 JAR 入口的两个任务预热依赖和 Gradle 发行包，首次命令省略 `--offline`。签名验证执行以下参数，契约超时为 `600000` 毫秒。

~~~json
[
  ["D:/Program Files/Eclipse Adoptium/jdk-25.0.3.9-hotspot/bin/java.exe", "-classpath", "gradle/wrapper/gradle-wrapper.jar", "org.gradle.wrapper.GradleWrapperMain", "--offline", "--no-daemon", "--rerun-tasks", ":app:assembleDebug", ":app:testDebugUnitTest"]
]
~~~

| 检查 | 退出码 | AEK 耗时 | 日志 |
| --- | --- | --- | --- |
| `:app:assembleDebug` 生成 `app/build/outputs/apk/debug/app-debug.apk`，`:app:testDebugUnitTest` 通过 1/1。XML 报告位于 `app/build/test-results/testDebugUnitTest/TEST-example.profiles.AddTest.xml` | 0 | 78099 ms | `.ai-engineering/evidence/7b44d8dd-b0c6-4681-a526-b86e21dea274.log` |

### Linux Wrapper 补测

在 WSL2 的 Ubuntu 26.04.1 上使用 Zulu JDK 25.0.3，沿用 Gradle 9.1.0、AGP 9.0.1 和 SDK 36。使用 Linux Build Tools 36.0.0，并在临时 Gradle 用户目录的 `gradle.properties` 中设置 `android.aapt2FromMavenOverride` 指向 Linux AAPT2 9.0.1-14304508，以补齐 Windows 依赖缓存缺少的 Linux 工具。

保留 Kotlin/Compose 样例，另建 Java/Views 样例。后者用 `Activity.setContentView` 加载 `res/layout/activity_main.xml`，将加法结果写入 `TextView`，在 `AddTest.java` 中断言 `MainActivity.add(2, 3)` 等于 5。两个工程使用相同的可执行 Wrapper 入口。

~~~json
["./gradlew", "--offline", "--no-daemon", "--rerun-tasks", ":app:assembleDebug", ":app:testDebugUnitTest"]
~~~

先预热依赖缓存，将 Wrapper 的 `distributionUrl` 指向已核对官方 SHA-256 的本地 Gradle 发行包（`file:///`），契约设 `verification.timeout_ms = 600000`。两次均以 AEK `435fcf8` 验证并进入 `review`。APK 与 XML 相对路径同 Windows 样例，两份 XML 均无失败、错误或跳过。

| 样例及临时提交 | Debug APK 字节数 | JUnit | 退出码 | 耗时 | AEK 证据 |
| --- | ---: | --- | ---: | ---: | --- |
| Kotlin/Compose `f26038f` | 8708828 | `addsTwoNumbers` 1/1 | 0 | 143851 ms | `.ai-engineering/evidence/2edabf06-e245-4682-a1c3-6e2b78aacfb4.log` |
| Java/Views `c7bbe6e` | 842538 | `addsIntegers` 1/1 | 0 | 145586 ms | `.ai-engineering/evidence/55d72d94-4d43-433a-8031-e163e5c7c066.log` |

### Android 模拟器

[2026-12-29 设备测试运行记录](https://github.com/bovinphang/agent-engineering-kit/actions/runs/52461682653)使用 [Java/Views 工程](https://github.com/bovinphang/agent-engineering-kit/tree/6d929ea/android-sample)、Ubuntu、Temurin 21、Gradle 9.1.0 和 Android 11（API 30，default x86_64）。先前系统镜像无法加载旧版 InstrumentationTestRunner，改用 AndroidX Test Runner 1.6.2 和 Core 1.6.1。执行 `./gradlew --no-daemon :app:assembleDebug :app:connectedDebugAndroidTest` 退出 0。ActivityScenario 启动 MainActivity 后断言 TextView 显示 5，`app/build/outputs/androidTest-results/connected/` 的 XML 经脚本核对，`testDisplayedResult` 通过 1/1。该次为直接 Gradle 验证。

### Java/Views 存量工程

2026-12-29 使用 [Android 官方 BasicSample](https://github.com/android/testing-samples/tree/8c9df3a534ef99e44d481d96c00a5fc1970f7c70/unit/BasicSample)，保留 Java 源码、布局及测试断言。将 AGP 7.3.0-alpha07 升至 9.0.1，compileSdk 从 30 升至 36，清单 package 转为 namespace，保留 minSdk 14 和 targetSdk 30。使用 JUnit 4.13.2。Mockito 4.11.0 缺少旧版 Runner，改用 Mockito 3.12.4、Byte Buddy 和 Agent 1.17.8、Objenesis 3.3。

沿用上文 Linux 环境及离线 Wrapper 命令。临时提交 `4a5f834` 用 AEK `435fcf8` 进入 `review`，退出 0，55945 ms，日志 `.ai-engineering/evidence/b1812b91-0655-4732-ad6f-ea2e4197ec90.log`。Debug APK 为 885188 字节，`app/build/test-results/testDebugUnitTest/` 下的 EmailValidatorTest 通过 7/7、SharedPreferencesHelperTest 通过 2/2，无跳过。结果仅覆盖适配后的构建链。

## iOS

**SwiftUI 模拟器基线通过。** [2026-12-29 第二次运行](https://github.com/bovinphang/agent-engineering-kit/actions/runs/52462293665/attempts/2)使用 macOS 26.7.3、Xcode 26.6、iOS SDK 26.5 和 iPhone 17 Pro（iOS 26.4.1）。在[独立分支样例](https://github.com/bovinphang/agent-engineering-kit/tree/d84fa8b/ios-sample)运行 `xcodegen generate` 创建 SwiftUI App `ProfileSample`、单元测试与 UI 测试 target 和共享 scheme。添加可由应用访问的加法函数，并在测试 target 中用 `XCTAssertEqual(ProfileSample.add(2, 3), 5)` 验证结果。忽略 `.build/` 和 Xcode 的 `xcuserdata/`。

先列出工程中的 scheme 和该 scheme 支持的运行目标，用实际模拟器 ID 替换以下占位符。在新样例中执行测试，复测时使用尚不存在的结果包路径。根据 Xcode 实测耗时设置 `verification.timeout_ms`。

~~~json
[
  ["xcodebuild", "-list", "-project", "ProfileSample.xcodeproj"],
  ["xcodebuild", "-showdestinations", "-project", "ProfileSample.xcodeproj", "-scheme", "ProfileSample"]
]
~~~

~~~json
[
  ["xcodebuild", "-project", "ProfileSample.xcodeproj", "-scheme", "ProfileSample", "-destination", "id=<模拟器 ID>", "-derivedDataPath", ".build/xcode", "-resultBundlePath", ".build/profile.xcresult", "test"]
]
~~~

先运行列表和目标查询，契约仅执行 `xcodebuild test`，超时 900000 ms。首次编译时 `add` 与 XCTestCase 的方法同名，改用模块限定名后 AEK 验证退出 0 并进入 `review`。`.ai-engineering/evidence/6fa42a3d-b4e3-47ad-9e30-6cbf4193a3c5.log` 仅保留部分构建输出。以 `xcrun xcresulttool get test-results summary --path .build/profile.xcresult` 核对结果，2/2 通过，失败和跳过均为 0。下载的 `simulator-results` 结果包中包含加法单测 `testTwoPlusThree` 和验证界面显示 5 的 `testSum`。

### UIKit/Objective-C 存量工程

[2026-12-29 验收运行](https://github.com/bovinphang/agent-engineering-kit/actions/runs/52460881305)使用 [PureLayout 固定版本](https://github.com/PureLayout/PureLayout/tree/8849cc9918c4d72c072cd4dd3827c2c1025697ab)、macOS 26.7.3、Xcode 26.6、iOS SDK 26.5 和 iPhone 17 Pro 模拟器（iOS 26.4.1）。旧 Demo 依赖部署目标为 iOS 11 及以上时被隐藏的布局方法。仅在 CI 临时副本中将 `ALView+PureLayout.h` 和 `.m` 中对应的 `#if __IPHONE_OS_VERSION_MIN_REQUIRED < __IPHONE_11_0` 改为 `#if 1`，保留原有测试。

~~~sh
xcodebuild -project PureLayout.xcodeproj -scheme PureLayout_iOS -destination "id=$id" -derivedDataPath .build/xcode -resultBundlePath .build/legacy.xcresult IPHONEOS_DEPLOYMENT_TARGET=15.0 SWIFT_VERSION=5.0 test
xcrun xcresulttool get test-results summary --path .build/legacy.xcresult
~~~

直接执行退出 0，结果包 `legacy-results` 显示 73/73 通过，失败和跳过均为 0。

### 真机

**真机测试待验证。** 准备设备、项目要求的签名配置，以及可运行的 UI Test target，按相应 scheme 和设备 destination 执行，记录结果包及设备信息。

## HarmonyOS

**环境与工程。** Windows 10（19045）、DevEco Studio 随附 Node.js 18.20.1、Hvigor 5.19.7、HarmonyOS 5.1.1 SDK（API 19，5.1.1.212）、`@ohos/hypium` 1.0.21。将 DevEco Studio 安装目录下的 `plugins/codegenie-plugin/previewProjectTemplate` 复制到样例目录，保留 Stage/ArkUI 的 `entry` 模块、`default` 产品与目标。该模板的 `compatibleSdkVersion` 为 `5.0.0(12)`。将 `DEVECO_SDK_HOME` 指向 DevEco Studio 安装目录下的 `sdk/`，在根 `oh-package.json5` 的 `devDependencies` 加入 `"@ohos/hypium": "1.0.21"`，再运行 `ohpm install --all`。用下列 DevEco 随附的 Node/Hvigor 入口执行 `tasks` 确认任务。用 `entry/src/test/LocalUnit.test.ets` 提供 `localUnitTest#assertContain`，断言 `'abc'` 包含 `'b'`，由模板的 `List.test.ets` 注册。忽略 `local.properties`、`.hvigor/` 以及各模块的 `build/`、`.test/` 和 `oh_modules/`。

### 命令

~~~json
[
  ["D:/Program Files/Huawei/DevEco Studio/tools/node/node.exe", "D:/Program Files/Huawei/DevEco Studio/tools/hvigor/bin/hvigorw.js", "test", "-p", "module=entry", "-p", "scope=localUnitTest#assertContain", "--no-daemon"],
  ["D:/Program Files/Huawei/DevEco Studio/tools/node/node.exe", "D:/Program Files/Huawei/DevEco Studio/tools/hvigor/bin/hvigorw.js", "--mode", "module", "-p", "module=entry@default", "-p", "product=default", "-p", "buildMode=debug", "assembleHap", "--no-daemon"]
]
~~~

| 检查 | 退出码 | AEK 耗时 | 日志 |
| --- | --- | --- | --- |
| 本地 Hypium 单测 `assertContain` 通过，1/1，可离机运行。报告位于 `entry/.test/default/intermediates/test/coverage_data/test_result.txt` | 0 | 22787 ms | `.ai-engineering/evidence/92bc94f0-b3d8-4f15-bbac-63dc058f9c13.log` |
| 组装 `entry/build/default/outputs/default/entry-default-unsigned.hap` | 0 | 21495 ms | `.ai-engineering/evidence/743e514e-fa8a-4486-9628-57d6a264119e.log` |

原始预览模板在首次试跑时报 `@ohos/hypium` 依赖解析失败。补齐根目录测试依赖后重新运行，上表记录最终通过 AEK 门禁的两条命令。

### HarmonyOS 模拟器

在独立的 HarmonyOS 5.1.1（API 19，phone x86）模拟器上直接运行 Hypium。默认的 `onDeviceTest` 因缺少 `entry-default-signed.hap` 退出 1（`00507001`）。随后分别组装应用和测试模块，将两份未签名 HAP 安装到该模拟器。下列命令中的 `hvigorw` 代表上文的 Node 和 Hvigor 入口，HAP 路径和 HDC 目标请按实际输出替换。

~~~sh
hvigorw --mode module -p module=entry@default -p product=default -p buildMode=debug assembleHap --no-daemon
hvigorw --mode module -p module=entry@ohosTest -p product=default -p buildMode=test assembleHap --no-daemon
hdc -t 127.0.0.1:15149 install -r "<应用 HAP 路径>"
hdc -t 127.0.0.1:15149 install -r "<测试 HAP 路径>"
hdc -t 127.0.0.1:15149 shell aa test -b com.example.myapplication -m entry_test -s unittest OpenHarmonyTestRunner -s class "ActsAbilityTest#assertContain"
~~~

模板的 `entry/src/ohosTest/ets/test/Ability.test.ets` 中有 1 项断言实际执行。控制台输出 `test=assertContain`、`Tests run: 1, Failure: 0, Error: 0, Pass: 1, Ignore: 0` 和 `TestFinished-ResultCode: 0`。此次仅记录直接执行结果，未核实模拟器流程的 AEK 签名证据。

**2026-12-28 模拟器 AEK 复测未通过。** 契约超时为 600000 ms。前两条命令沿用上面的组装参数，第三条为 `node verify-harmony-emulator.mjs "D:/Program Files/Huawei/DevEco Studio/sdk/default/openharmony/toolchains/hdc.exe"`。临时脚本把两个未签名 HAP 放入 `entry/build/aek-emulator-haps`，用 `hdc -t 127.0.0.1:15159 install -r entry/build/aek-emulator-haps` 安装，再对同一目标执行上面的 `aa test`。安装成功，测试启动时模拟器已锁屏，返回 `10106102` 和 `TestFinished-ResultCode: -3`，未执行断言。样例仍停留在 `verify`，复测前需确认模拟器已启动且处于解锁状态。

| 命令 | 退出码 | 耗时 | AEK 证据 |
| --- | ---: | ---: | --- |
| 应用组装 | 0 | 50465 ms | `.ai-engineering/evidence/0b184104-08c3-482b-97b5-bd1cfa4dc63f.log` |
| 测试组装 | 0 | 69792 ms | `.ai-engineering/evidence/4db9bc8a-401f-47cb-a508-52f19d74ea8e.log` |
| 安装与测试 | 1 | 37582 ms | `.ai-engineering/evidence/b2ac94ac-d059-4a60-b725-01b689ebc66a.log` |

**2026-12-29 模拟器复测通过。** 仅在无密码的独立测试实例上执行下列步骤。将上次的 `hypium-result.txt` 移出安装目录，只保留两份 HAP，避免目录安装报错 9568269。

~~~sh
hdc -t 127.0.0.1:15159 shell power-shell timeout -o 600000
hdc -t 127.0.0.1:15159 shell power-shell wakeup
sleep 2
hdc -t 127.0.0.1:15159 shell uitest uiInput swipe 400 1300 400 100 3200
sleep 5
~~~

临时提交 `aaf1c89` 重跑相同契约后进入 `review`。Hypium 的 assertContain 通过 1/1，失败、错误和忽略均为 0，`TestFinished-ResultCode: 0`。已执行 `hdc -t 127.0.0.1:15159 shell power-shell timeout -r` 恢复设置并关闭实例。

| 命令 | 退出码 | 耗时 | AEK 证据 |
| --- | ---: | ---: | --- |
| 应用组装 | 0 | 16077 ms | `.ai-engineering/evidence/31687517-c58e-4c66-afbf-855fd1aaa5eb.log` |
| 测试组装 | 0 | 10840 ms | `.ai-engineering/evidence/12101536-3532-4a19-b72e-a8b99e106e33.log` |
| 安装与测试 | 0 | 2976 ms | `.ai-engineering/evidence/b4b642b2-0363-44f4-84fc-96a31b896697.log` |

**真机待验证。** 配置调试签名后，在兼容真机上复测并记录设备型号、SDK、测试日志和实际测试数。

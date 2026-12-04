# Android 原生

## 环境

确认仓库要求的 JDK、Gradle Wrapper、Android Gradle Plugin 与 Android SDK。需要设备测试时确认模拟器或实体设备和 API 级别。

## 识别线索

从 `settings.gradle(.kts)` 和模块的 `build.gradle(.kts)` 识别目标模块、产品风味、构建类型与 Variant。通过源集、依赖和 UI 入口识别 Kotlin 与 Jetpack Compose，以及 Java 与 XML Views。

## 构建与验证

使用仓库的 Gradle Wrapper 和已有任务构建目标模块的 Variant。用对应的 `test<Variant>UnitTest` 验证本地 JVM 测试，用 `connected<Variant>AndroidTest` 在设备或模拟器上运行插桩测试。使用项目任务列表确认实际名称。

## 独立审查

检查 Activity 或 Fragment 生命周期、配置变更和状态恢复。核对 Compose 副作用或 Views 监听器清理，检查权限声明、请求时机及拒绝路径。

## 证据

记录宿主系统、JDK、Gradle 与 SDK 版本、模块和 Variant、设备或模拟器及 API 级别、命令、退出码、构建与测试日志路径，以及测试报告路径。

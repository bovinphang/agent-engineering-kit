# HarmonyOS

## 环境

确认仓库要求的 DevEco Studio、HarmonyOS SDK 与 API 级别、Hvigor 和依赖安装方式。需要设备测试时确认设备或模拟器与目标 SDK 的兼容性。

## 识别线索

从 `build-profile.json5`、`hvigorfile.ts` 和模块配置识别产品、模块和构建目标。检查 `module.json5`、UIAbility 和 `.ets` 页面，确认 Stage 模型下的 ArkTS 与 ArkUI 入口。

## 构建与验证

使用项目或 CI 中的 Hvigor 入口与现有任务构建目标模块和产品。按项目已有的本地测试入口与 `ohosTest` 配置运行对应测试，标明执行位置及覆盖范围。

## 独立审查

检查 UIAbility 与页面生命周期、状态恢复和资源清理。核对模块权限声明与拒绝路径，并检查项目支持的设备形态、窗口尺寸及 SDK API 兼容性。

## 证据

记录宿主系统、SDK 与 Hvigor 版本、模块和产品、设备或模拟器与 API 级别、实际命令、退出码、构建与测试日志路径，以及测试报告路径。

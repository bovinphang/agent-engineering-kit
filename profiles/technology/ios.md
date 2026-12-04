# iOS 原生

## 环境

确认 macOS、Xcode、iOS SDK 与已安装的模拟器运行时。需要真机验证时确认仓库要求的签名、授权能力与描述文件。

## 识别线索

从 `.xcworkspace` 或 `.xcodeproj`、共享 scheme 及 CI 确认目标、构建配置和测试计划。识别 Swift 与 SwiftUI，以及 UIKit、Objective-C 和桥接头的相关入口。

## 构建与验证

优先使用仓库脚本或 CI 中的 `xcodebuild` 参数，指定对应的工程或工作区、scheme 和模拟器 destination。用 `build` 与 `test` 验证受影响的目标，分别记录单元测试和 UI 测试。需要设备能力的路径按项目约定在真机验证。

## 独立审查

检查界面生命周期、状态恢复、主线程隔离、异步取消和 Swift 与 Objective-C 边界。核对权限用途说明、拒绝路径、entitlements 和目标签名配置。

## 证据

记录宿主与 Xcode 版本、scheme、目标设备或模拟器及运行时版本、实际命令、退出码、构建与测试日志路径，以及 `.xcresult` 测试报告路径。

import SwiftUI

func add(_ a: Int, _ b: Int) -> Int { a + b }

@main
struct ProfileSampleApp: App {
    var body: some Scene {
        WindowGroup {
            Text(String(add(2, 3))).accessibilityIdentifier("sum")
        }
    }
}

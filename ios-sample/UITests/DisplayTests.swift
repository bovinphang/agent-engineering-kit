import XCTest

final class DisplayTests: XCTestCase {
    func testSum() {
        let app = XCUIApplication()
        app.launch()
        let sum = app.staticTexts["sum"]
        XCTAssertTrue(sum.waitForExistence(timeout: 10))
        XCTAssertEqual(sum.label, "5")
    }
}

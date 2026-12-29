import XCTest
@testable import ProfileSample

final class AdditionTests: XCTestCase {
    func testAddition() { XCTAssertEqual(ProfileSample.add(2, 3), 5) }
}

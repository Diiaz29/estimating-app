import XCTest

final class Features: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "com.spotonbid.app")
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() { continueAfterFailure = false }

    private func picture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func test1SavedJobsWithNoSignal() {
        app.launch()
        XCTAssertTrue(app.staticTexts["Willow Creek Library"].waitForExistence(timeout: 30), app.debugDescription)
        XCTAssertTrue(app.staticTexts["No signal"].exists)
        XCTAssertTrue(app.staticTexts["Alex Rivera"].exists)
        picture("no-signal")
    }

    func test2IconShortcuts() {
        app.terminate()
        XCUIDevice.shared.press(.home)
        // Icons on the other home screen pages are listed too, with a place outside the screen.
        func iconInView() -> XCUIElement? {
            home.icons.matching(identifier: "SpotOn Bid").allElementsBoundByIndex.first {
                let place = $0.frame
                return !place.isEmpty && home.frame.contains(CGPoint(x: place.midX, y: place.midY))
            }
        }
        sleep(2)
        for _ in 0..<4 where iconInView() == nil { home.swipeLeft(); sleep(1) }
        guard let icon = iconInView() else { return XCTFail("No icon: \(home.debugDescription)") }
        icon.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)).press(forDuration: 1.5)
        for name in ["Add receipt", "Calendar", "Dashboard"] {
            XCTAssertTrue(home.buttons[name].waitForExistence(timeout: 10), "\(name): \(home.debugDescription)")
        }
        picture("shortcuts")
        home.buttons["Add receipt"].tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20))
    }

    func test3ShareAPhoto() {
        let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")
        photos.launch()
        let start = photos.buttons["Continue"]
        if start.waitForExistence(timeout: 8) { start.tap() }
        let newest = photos.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo'")).allElementsBoundByIndex.last
        XCTAssertNotNil(newest, photos.debugDescription)
        newest?.tap()
        let share = photos.buttons["Share"].firstMatch
        XCTAssertTrue(share.waitForExistence(timeout: 15), photos.debugDescription)
        share.tap()
        let ours = photos.cells["SpotOn Bid"].firstMatch
        XCTAssertTrue(ours.waitForExistence(timeout: 20), photos.debugDescription)
        picture("share-sheet")
        ours.tap()
        let saved = NSPredicate(format: "label BEGINSWITH 'Saved. Open SpotOn Bid'")
        XCTAssertTrue(photos.staticTexts.matching(saved).firstMatch.waitForExistence(timeout: 20), photos.debugDescription)
        picture("shared")
        photos.buttons["Done"].firstMatch.tap()
    }
}

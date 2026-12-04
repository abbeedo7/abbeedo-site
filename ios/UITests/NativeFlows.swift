import XCTest

final class NativeFlows: XCTestCase {
    func testMovieAndSeriesPlayback() throws {
        let app=XCUIApplication()
        app.launch()
        if app.buttons["language-ar"].waitForExistence(timeout:2){app.buttons["language-ar"].tap()}
        app.buttons["demo-login"].tap()
        app.buttons["home-movie"].tap()
        let movie=app.buttons.containing(NSPredicate(format:"label CONTAINS %@", "رحلة الضوء")).firstMatch
        XCTAssertTrue(movie.waitForExistence(timeout:8));movie.tap()
        app.buttons["تشغيل"].tap()
        XCTAssertTrue(app.descendants(matching:.any)["decoded-video"].waitForExistence(timeout:18))
        app.buttons["إغلاق المشغل"].tap()
        app.buttons["رجوع"].tap()
        app.buttons["رجوع"].tap()
        app.buttons["home-series"].tap()
        let series=app.buttons.containing(NSPredicate(format:"label CONTAINS %@", "حكايات المدينة")).firstMatch
        XCTAssertTrue(series.waitForExistence(timeout:8));series.tap()
        let play=app.buttons["تشغيل الحلقة الأولى"]
        XCTAssertTrue(play.waitForExistence(timeout:8));play.tap()
        XCTAssertTrue(app.descendants(matching:.any)["decoded-video"].waitForExistence(timeout:18))
    }

    func testOfflineJourney() throws {
        let app=XCUIApplication()
        app.launch()
        if app.buttons["language-ar"].waitForExistence(timeout:2){app.buttons["language-ar"].tap()}
        XCTAssertTrue(app.buttons["demo-login"].waitForExistence(timeout:10))
        let login=XCTAttachment(screenshot:app.screenshot());login.name="Login";login.lifetime = .keepAlways;add(login)
        app.buttons["demo-login"].tap()
        XCTAssertTrue(app.buttons["home-live"].waitForExistence(timeout:5))
        let home=XCTAttachment(screenshot:app.screenshot());home.name="Home";home.lifetime = .keepAlways;add(home)
        app.buttons["home-live"].tap()
        let first=app.buttons.containing(NSPredicate(format:"label CONTAINS %@", "قناة التجربة الأولى")).firstMatch
        XCTAssertTrue(first.waitForExistence(timeout:8));first.tap()
        XCTAssertTrue(app.buttons["إغلاق المشغل"].waitForExistence(timeout:5))
        XCTAssertTrue(app.descendants(matching:.any)["decoded-video"].waitForExistence(timeout:18))
        app.buttons["player-favorite"].tap()
        app.buttons["إغلاق المشغل"].tap()
        app.buttons["رجوع"].tap()
        app.buttons["الإعدادات"].tap()
        let profiles=app.buttons["setting-profiles"]
        XCTAssertTrue(profiles.waitForExistence(timeout:8));profiles.tap()
        app.textFields["profile-name"].tap();app.textFields["profile-name"].typeText("Fahad")
        app.buttons["إضافة ملف"].tap()
        XCTAssertTrue(app.buttons["Fahad"].exists)
        app.buttons["رجوع"].tap()
        app.buttons["رجوع"].tap()
        app.buttons["المفضلة"].tap()
        XCTAssertTrue(app.staticTexts["لا توجد عناصر في هذا الملف حتى الآن."].waitForExistence(timeout:5))
        app.buttons["رجوع"].tap()
        app.buttons["الإعدادات"].tap()
        app.buttons["setting-profiles"].tap()
        app.buttons["الافتراضي"].tap()
        app.buttons["رجوع"].tap()
        app.buttons["رجوع"].tap()
        app.buttons["المفضلة"].tap()
        XCTAssertTrue(app.buttons.containing(NSPredicate(format:"label CONTAINS %@", "قناة التجربة الأولى")).firstMatch.waitForExistence(timeout:5))
    }
}


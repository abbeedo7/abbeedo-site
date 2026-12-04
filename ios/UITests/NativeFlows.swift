import XCTest
import CoreImage
import CryptoKit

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

    func testSearchAndSwitchInterfaceLanguage() throws {
        let app = XCUIApplication()
        app.launch()
        if app.buttons["language-ar"].waitForExistence(timeout:2) { app.buttons["language-ar"].tap() }
        app.buttons["الإعدادات"].tap()
        app.buttons["setting-language"].tap()
        let search = app.textFields["language-search"]
        search.tap(); search.typeText("French")
        app.buttons["language-fr"].tap()
        XCTAssertTrue(app.staticTexts["Paramètres"].waitForExistence(timeout:6))
        app.terminate(); app.launch()
        XCTAssertTrue(app.buttons["Paramètres"].waitForExistence(timeout:6))
        app.buttons["Paramètres"].tap(); app.buttons["setting-language"].tap(); app.buttons["language-ar"].tap()
    }

    func testZPairFromTheLoginScreen() throws {
        let app = XCUIApplication()
        app.launch()
        if app.buttons["language-ar"].waitForExistence(timeout:2) { app.buttons["language-ar"].tap() }
        app.buttons["إضافة عبر QR"].tap()
        let qr = app.images["pair-qr"]
        XCTAssertTrue(qr.waitForExistence(timeout:5))
        let picture = try XCTUnwrap(CIImage(image:qr.screenshot().image))
        let detector = CIDetector(ofType:CIDetectorTypeQRCode,context:nil,options:[CIDetectorAccuracy:CIDetectorAccuracyHigh])
        let feature = try XCTUnwrap(detector?.features(in:picture).first as? CIQRCodeFeature)
        let raw = try XCTUnwrap(feature.messageString)
        let fragment = try XCTUnwrap(URLComponents(string:raw)?.fragment)
        let items = try XCTUnwrap(URLComponents(string:"?"+fragment)?.queryItems)
        let id = try XCTUnwrap(items.first(where:{$0.name=="id"})?.value)
        let key = try XCTUnwrap(items.first(where:{$0.name=="key"})?.value)
        let bytes = try XCTUnwrap(Data(base64Encoded:key.replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/")+"="))
        let payload = Data(#"{"type":"direct","server":"https://example.invalid/test.m3u8"}"#.utf8)
        let sealed = try AES.GCM.seal(payload,using:SymmetricKey(data:bytes))
        func encode(_ d:Data) -> String { d.base64EncodedString().replacingOccurrences(of:"=",with:"").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"+",with:"-") }
        let iv = sealed.nonce.withUnsafeBytes { encode(Data($0)) }
        let reply = ["ABP1",id,iv,encode(sealed.ciphertext + sealed.tag)].joined(separator:".")
        app.buttons["لصق رمز التأكيد"].tap()
        let input = app.textFields["pair-response"]
        input.tap();input.typeText(reply+"\n")
        app.buttons["تأكيد"].tap()
        XCTAssertTrue(app.buttons["home-live"].waitForExistence(timeout:8))
    }
}


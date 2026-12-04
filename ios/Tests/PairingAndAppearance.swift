import XCTest
import SwiftUI
import CryptoKit
@testable import Abonasser

final class PairingAndAppearance: XCTestCase {
    func testConfirmationBelongsToOneUnexpiredInvitation() throws {
        let ticket = try PairTicket.create()
        let fields = try XCTUnwrap(URLComponents(url:ticket.url,resolvingAgainstBaseURL:false)?.fragment)
        let components = URLComponents(string:"?"+fields)?.queryItems
        let raw = try XCTUnwrap(components?.first(where:{$0.name=="key"})?.value)
        let key = try SymmetricKey(data:XCTUnwrap(Data(url64:raw)))
        let test = Data(#"{"type":"xtream","server":"https://example.invalid","username":"test-only","password":"sample"}"#.utf8)
        let sealed = try AES.GCM.seal(test,using:key)
        let iv = sealed.nonce.withUnsafeBytes { Data($0).url64 }
        let cipher = (sealed.ciphertext + sealed.tag).url64
        let reply = ["ABP1",ticket.id,iv,cipher].joined(separator:".")
        XCTAssertEqual(try ticket.confirmation(reply).username, "test-only")
        XCTAssertThrowsError(try PairTicket.create().confirmation(reply))
        XCTAssertThrowsError(try ticket.confirmation(["ABP1",ticket.id,iv,Data(repeating:0,count:64).url64].joined(separator:".")))
        let expired = PairTicket(id:ticket.id,token:ticket.token,key:ticket.key,url:ticket.url,until:.distantPast)
        XCTAssertThrowsError(try expired.confirmation(reply))
        XCTAssertNil(ticket.url.query)
        XCTAssertNotNil(ticket.qr)
    }

    @MainActor func testGlitchUsesColorAndChangesBetweenFrames() throws {
        func render(_ time:Double) throws -> Data {
            let image = ImageRenderer(content:ZStack { Color.black; GlitchFrame(elapsed:time) }.frame(width:112,height:112))
            let raw = try XCTUnwrap(image.cgImage)
            let n = raw.width * raw.height
            var bytes = [UInt8](repeating:0,count:n*4)
            let rendered: Bool = bytes.withUnsafeMutableBytes { pixels in
                guard let bitmap = CGContext(data:pixels.baseAddress,width:raw.width,height:raw.height,bitsPerComponent:8,bytesPerRow:raw.width*4,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
                bitmap.draw(raw,in:CGRect(x:0,y:0,width:raw.width,height:raw.height));return true
            }
            XCTAssertTrue(rendered)
            if time < 0.3 {
                XCTAssertTrue(stride(from:0,to:bytes.count,by:4).contains { Int(bytes[$0]) > Int(bytes[$0+1])+15 })
                XCTAssertTrue(stride(from:0,to:bytes.count,by:4).contains { Int(bytes[$0+1]) > Int(bytes[$0])+15 })
            }
            return Data(bytes)
        }
        XCTAssertNotEqual(try render(0.09),try render(0.17))
        XCTAssertNotEqual(try render(0.15),try render(0.31))
    }

    func testLocalizedBundlesAndLayoutDirections() throws {
        XCTAssertGreaterThan(AppLanguage.ids.count,175)
        XCTAssertEqual(AppLanguage.direction("fr"),.leftToRight)
        XCTAssertEqual(AppLanguage.direction("he"),.rightToLeft)
        for (language,title) in [("fr","Paramètres"),("en","Settings"),("ar","الإعدادات"),("ko","설정")] {
            let path = try XCTUnwrap(Bundle.main.path(forResource:language,ofType:"lproj"))
            XCTAssertEqual(Bundle(path:path)?.localizedString(forKey:"الإعدادات",value:nil,table:nil),title)
        }
    }
}

import Foundation
import CryptoKit
import CoreImage.CIFilterBuiltins
import UIKit
import UserNotifications

enum Site {
    static let root=URL(string:"https://www.abbeedo.com")!
    static func call(_ path:String, method:String="GET",token:String?=nil,body:Object?=nil) async throws -> Object {
        var req=URLRequest(url:root.appendingPathComponent(path))
        req.httpMethod=method;req.timeoutInterval=12
        if let token {req.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")}
        if let body {req.httpBody=try JSONSerialization.data(withJSONObject:body);req.setValue("application/json",forHTTPHeaderField:"Content-Type")}
        let (data,res)=try await HTTP.session.data(for:req)
        if let r=res as? HTTPURLResponse, r.statusCode==503 {throw Problem.message("خدمة الموقع غير متاحة حاليًا. حاول لاحقًا.")}
        try HTTP.verify(res)
        if data.isEmpty{return [:]}
        guard let result=try JSONSerialization.jsonObject(with:data) as? Object else {throw Problem.message("تعذّر قراءة رد الخدمة.")}
        return result
    }
}
extension Data {
    var url64:String {base64EncodedString().replacingOccurrences(of:"+",with:"-").replacingOccurrences(of:"/",with:"_").replacingOccurrences(of:"=",with:"")}
    init?(url64:String) {var s=url64.replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/");s += String(repeating:"=",count:(4-s.count%4)%4);self.init(base64Encoded:s)}
}
struct PairTicket {
    let id:String,token:String,key:SymmetricKey,url:URL,until:Date
    static let root="api/device-pairings"
    private static func bytes(_ n:Int)throws->Data {var b=[UInt8](repeating:0,count:n);guard SecRandomCopyBytes(kSecRandomDefault,n,&b)==errSecSuccess else {throw Problem.message("تعذّر إنشاء رمز آمن.")};return Data(b)}
    static func create() throws -> PairTicket {
        let id = try bytes(16).url64, token = try bytes(32).url64, raw = try bytes(32)
        let until = Date().addingTimeInterval(20 * 60)
        var link = URLComponents(url: Site.root.appendingPathComponent("iphone-pair.html"), resolvingAgainstBaseURL: false)!
        let language = UserDefaults.standard.string(forKey:"abbeedo.language") ?? "ar"
        let locale = Bundle.main.localizations.contains(language) ? language : "ar"
        link.fragment = "id=\(id)&token=\(token)&key=\(raw.url64)&until=\(Int(until.timeIntervalSince1970 * 1000))&lang=\(locale)"
        guard let url = link.url else { throw Problem.message("تعذّر إنشاء رابط الربط.") }
        return PairTicket(id:id, token:token, key:SymmetricKey(data:raw), url:url, until:until)
    }
    func register() async throws {
        let mac = "00:1A:79:" + (try Self.bytes(3)).map { String(format:"%02X",$0) }.joined(separator:":")
        let result = try await Site.call(Self.root, method:"POST", body:["id":id, "tokenHash":digest(token), "deviceName":"ابوناصر TV · iPhone", "deviceId":try Self.bytes(16).url64, "mac":mac])
        guard string(result["id"]) == id else { throw Problem.message("تعذّر إنشاء رابط الربط.") }
    }
    func confirmation(_ text: String) throws -> Subscription {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard value.utf8.count <= 12000 else { throw Problem.message("رمز التأكيد غير صالح لهذه الجلسة.") }
        let parts = value.components(separatedBy: ".")
        guard parts.count == 4, parts[0] == "ABP1", parts[1] == id else { throw Problem.message("رمز التأكيد غير صالح لهذه الجلسة.") }
        return try decrypt(["iv":parts[2], "ciphertext":parts[3]])
    }
    func poll()async throws -> Subscription? {
        guard Date()<until else{throw Problem.message("انتهى رمز الربط. أنشئ رمزًا جديدًا.")}
        let r=try await Site.call(Self.root+"/"+id,token:token)
        guard string(r["status"])=="submitted",let p=r["payload"] as? Object else{return nil}
        return try decrypt(p)
    }
    private func decrypt(_ p:Object) throws -> Subscription {
        guard Date() < until else { throw Problem.message("انتهت جلسة الربط. أنشئ رمزًا جديدًا.") }
        guard let iv=Data(url64:string(p["iv"])),iv.count==12,let bytes=Data(url64:string(p["ciphertext"])),bytes.count>=16,bytes.count<=8192 else{throw Problem.message("بيانات الربط غير صالحة.")}
        let box=try AES.GCM.SealedBox(nonce:AES.GCM.Nonce(data:iv),ciphertext:bytes.dropLast(16),tag:bytes.suffix(16))
        let data=try AES.GCM.open(box,using:key)
        guard let obj=try JSONSerialization.jsonObject(with:data) as? Object else{throw Problem.message("تعذّر قراءة الاشتراك.")}
        let mode=string(obj["mode"] ?? obj["type"])
        guard let type=Source(rawValue:mode),type != .demo else{throw Problem.message("نوع الاشتراك غير متوافق.")}
        return Subscription(source:type,server:string(obj["server"] ?? obj["url"]),username:string(obj["username"] ?? obj["user"]),password:string(obj["password"]),mac:string(obj["mac"]))
    }
    func acknowledge() async throws { _ = try await Site.call(Self.root+"/"+id+"/ack",method:"POST",token:token,body:[:]) }
    func close() async { _ = try? await Site.call(Self.root+"/"+id,method:"DELETE",token:token) }
    var qr:UIImage? {
        let filter=CIFilter.qrCodeGenerator();filter.message=Data(url.absoluteString.utf8);filter.correctionLevel="M"
        guard let output=filter.outputImage?.transformed(by:CGAffineTransform(scaleX:8,y:8)),let image=CIContext().createCGImage(output,from:output.extent) else{return nil}
        return UIImage(cgImage:image)
    }
}
struct WatchRoom {
    var id:String, token:String, invitation:URL
    static func open(_ item:Title,url:URL,position:Double,playing:Bool,rate:Double) async throws -> WatchRoom {
        let media=url.isFileURL ? Site.root.appendingPathComponent("watch-demo.mp4") : url
        let r=try await Site.call("api/watch/rooms",method:"POST",body:["kind":item.kind.rawValue,"title":item.name,"url":media.absoluteString,"playing":playing,"positionMs":Int(max(0,position)*1000),"durationMs":0,"liveOffsetMs":-1,"speed":rate])
        let id=string(r["id"]),token=string(r["hostToken"]),inviteToken=string(r["inviteToken"])
        guard UUID(uuidString:id) != nil, token.count==64,inviteToken.count==64,token != inviteToken else{throw Problem.message("رابط الدعوة غير صالح.")}
        let direct=string(r["directInviteUrl"]),prefix="http://iphone.abbeedo.com/w/#id="+id+"&invite="
        if direct.hasPrefix(prefix),direct.dropFirst(prefix.count).range(of:#"^[A-Za-z0-9_-]{40,512}$"#,options:.regularExpression) != nil,let url=URL(string:direct) {return WatchRoom(id:id,token:token,invitation:url)}
        guard let url=URL(string:"https://www.abbeedo.com/watch.html#id="+id+"&token="+inviteToken),string(r["watchUrl"])==url.absoluteString else{throw Problem.message("رابط الدعوة غير صالح.")}
        return WatchRoom(id:id,token:token,invitation:url)
    }
    func sync(position:Double,duration:Double,playing:Bool,rate:Double,changedMedia:Object?=nil)async throws{
        var state:Object=["positionMs":Int(position*1000),"durationMs":Int(duration*1000),"playing":playing,"liveOffsetMs":-1,"speed":rate]
        if let changedMedia{state["media"]=changedMedia}
        _ = try await Site.call("api/watch/rooms/"+id+"/state",method:"PUT",token:token,body:state)
    }
    func close()async { _ = try? await Site.call("api/watch/rooms/"+id,method:"DELETE",token:token) }
}
struct Release:Decodable {
    var version:String,build:Int,bundleIdentifier:String,minimumOS:String,downloadURL:URL,sha256:String,notesAR:String?
}
enum Updates {
    private struct Feed:Decodable {var schemaVersion:Int;var latest:Release?}
    static func check(notify:Bool)async throws -> Release? {
        let json=try await HTTP.data(Site.root.appendingPathComponent("ios-updates.json"))
        let feed=try JSONDecoder().decode(Feed.self,from:json)
        guard feed.schemaVersion==1 else{throw Problem.message("صيغة ملف التحديث غير مدعومة.")}
        guard let r=feed.latest,r.bundleIdentifier==Bundle.main.bundleIdentifier,r.build>(Int(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0") ?? 0) else{return nil}
        let os=UIDevice.current.systemVersion
        guard os.compare(r.minimumOS,options:.numeric) != .orderedAscending,r.sha256.range(of:#"^[a-fA-F0-9]{64}$"#,options:.regularExpression) != nil,r.downloadURL.scheme=="https",r.downloadURL.host=="github.com",r.downloadURL.path.hasPrefix("/abbeedo7/abbeedo-site/releases/download/") else{return nil}
        if notify && UserDefaults.standard.integer(forKey:"ios.notifiedBuild") != r.build {
            let content=UNMutableNotificationContent();content.title="تحديث ابوناصر TV";content.body="يتوفر إصدار "+r.version;content.sound = .default
            try await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier:"release-\(r.build)",content:content,trigger:nil))
            UserDefaults.standard.set(r.build,forKey:"ios.notifiedBuild")
        }
        return r
    }
}


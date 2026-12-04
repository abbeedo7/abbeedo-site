import SwiftUI
import Security
import UserNotifications

struct Preferences: Codable {
    var accent = "#ff242d", theme = "dark", motion = "standard"
    var reduced = false, contrast = false, scale = 1.0
    var seek = 10.0, buffer = 5.0, autoNext = true, aspect = "fit"
    var privacy = false, parental = false, alerts = false
    var homeOrder = ["series","live","movie"], refreshHours = 6.0
    var decoder = "auto", epgOffset = 0.0, saver = false
}
struct Shelf: Codable {
    var favorites:[Title]=[], watchlist:[Title]=[], history:[Title]=[], hidden:[Title]=[]
    var positions:[String:Double]=[:], downloaded:[String:String]=[:]
    var offline:[Title]=[]
}
struct Household: Codable {
    var current="الافتراضي"
    var shelves=["الافتراضي":Shelf()]
}
enum Route: Hashable { case settings, catalog(Kind), details(Title), shelf(String), profiles, account, guide, recent, recommended }
struct Playing: Identifiable { let id=UUID();var item:Title;var queue:[Title] }
enum Vault {
    static func read(_ key:String)->Data? {
        var item:CFTypeRef?
        let query:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.abbeedo.iptv.native",kSecAttrAccount as String:key,kSecReturnData as String:true]
        return SecItemCopyMatching(query as CFDictionary,&item)==errSecSuccess ? item as? Data:nil
    }
    static func write(_ key:String,_ data:Data?)throws {
        let query:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.abbeedo.iptv.native",kSecAttrAccount as String:key]
        guard let data else {let s=SecItemDelete(query as CFDictionary);guard s==errSecSuccess || s==errSecItemNotFound else{throw Problem.message("تعذّر مسح البيانات المحفوظة.")};return}
        let attrs:[String:Any]=[kSecValueData as String:data,kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var s=SecItemUpdate(query as CFDictionary,attrs as CFDictionary)
        if s==errSecItemNotFound {s=SecItemAdd(query.merging(attrs){_,b in b} as CFDictionary,nil)}
        guard s==errSecSuccess else{throw Problem.message("تعذّر حفظ البيانات في سلسلة مفاتيح الآيفون.")}
    }
}
@MainActor final class AppState:ObservableObject {
    @Published var prefs:Preferences { didSet { if let data=try? JSONEncoder().encode(prefs){UserDefaults.standard.set(data,forKey:"abbeedo.native.preferences")} } }
    @Published var subscription:Subscription?
    @Published var saved:[Subscription]=[]
    @Published var path:[Route]=[]
    @Published var house=Household()
    @Published var note:String?
    @Published var playing:Playing?
    @Published var accountInfo=""
    @Published var locked=false
    @Published var refreshID=UUID()
    @Published var checking=false
    var library=Library(.demo)
    private var attempt=UUID()
    init() {
        prefs=(UserDefaults.standard.data(forKey:"abbeedo.native.preferences").flatMap{try? JSONDecoder().decode(Preferences.self,from:$0)}) ?? Preferences()
        saved=Vault.read("subscriptions").flatMap{try? JSONDecoder().decode([Subscription].self,from:$0)} ?? []
        locked=Vault.read("app-pin") != nil
    }
    var shelf:Shelf {house.shelves[house.current] ?? Shelf()}
    var color:Color {Color(hex:prefs.accent)}
    func restore()async {
        guard let id=UserDefaults.standard.string(forKey:"abbeedo.selected"),let a=saved.first(where:{$0.scope==id}) else{return}
        do {try await signIn(a,remember:true)} catch {
            guard !Task.isCancelled else{return}
            if let network=error as? URLError,[.notConnectedToInternet,.networkConnectionLost,.timedOut,.cannotFindHost,.cannotConnectToHost].contains(network.code) {
                subscription=a;library=Library(a);loadHousehold()
                if !shelf.offline.isEmpty {path=[.shelf("التنزيلات")];return}
                signOut()
            }
            note=error.localizedDescription
        }
    }
    func signIn(_ initial:Subscription, remember:Bool)async throws {
        let ticket=UUID();attempt=ticket;checking=true
        defer {if attempt==ticket {checking=false}}
        var a=initial
        if a.source == .auto, let u=webURL(a.server) {
            let query=URLComponents(url:u,resolvingAgainstBaseURL:false)?.queryItems ?? []
            if let username=query.first(where:{$0.name=="username"})?.value, let pass=query.first(where:{$0.name=="password"})?.value {
                a.source = .xtream;a.username=username;a.password=pass
                var c=URLComponents(url:u.deletingLastPathComponent(),resolvingAgainstBaseURL:false);c?.query=nil;c?.fragment=nil;a.server=c?.url?.absoluteString ?? ""
            } else {a.source = ["mp4","ts","mkv","mov","m3u8"].contains(u.pathExtension.lowercased()) ? .direct:.m3u}
        }
        let service=Library(a), info=try await service.login()
        try Task.checkCancellation();guard attempt==ticket else{throw CancellationError()}
        if remember && a.source != .demo {
            let list=[a]+saved.filter{$0.scope != a.scope};try Vault.write("subscriptions",JSONEncoder().encode(list));saved=list
            UserDefaults.standard.set(a.scope,forKey:"abbeedo.selected")
        } else {UserDefaults.standard.removeObject(forKey:"abbeedo.selected")}
        library=service;subscription=a;accountInfo=info;loadHousehold()
        let start=UserDefaults.standard.string(forKey:"abbeedo.start") ?? "home"
        path=Kind(rawValue:start).map{[.catalog($0)]} ?? [];refreshID=UUID()
    }
    private func loadHousehold(){
        house=Household()
        if let url=try? storeURL(),let d=try? Data(contentsOf:url),let stored=try? JSONDecoder().decode(Household.self,from:d){house=stored}
    }
    func signOut(){attempt=UUID();checking=false;playing=nil;subscription=nil;library=Library(.demo);house=Household();path=[];UserDefaults.standard.removeObject(forKey:"abbeedo.selected")}
    func forget(_ account:Subscription) throws {
        let list=saved.filter{$0.scope != account.scope};try Vault.write("subscriptions",JSONEncoder().encode(list));saved=list
        if subscription?.scope==account.scope {signOut()}
    }
    func storeURL() throws -> URL {try Disk.folder("profiles").appendingPathComponent((subscription?.scope ?? "none")+".json")}
    func persist() {do {try JSONEncoder().encode(house).write(to:storeURL(),options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])} catch {note="تعذّر حفظ تغييرات الملف الشخصي."}}
    func edit(_ update:(inout Shelf)->Void){var value=shelf;update(&value);house.shelves[house.current]=value;persist()}
    func choose(_ name:String) {let name=name.trimmingCharacters(in:.whitespacesAndNewlines);guard !name.isEmpty, name.count<=60 else{return};if house.shelves[name]==nil {house.shelves[name]=Shelf()};house.current=name;persist()}
    func toggle(_ item:Title,_ key:WritableKeyPath<Shelf,[Title]>){edit{ s in if s[keyPath:key].contains(where:{$0.id==item.id}){s[keyPath:key].removeAll{$0.id==item.id}}else{s[keyPath:key].insert(item,at:0)} }}
    func allowed(_ item:Title)->Bool {(!prefs.parental || !item.adult) && !shelf.hidden.contains(where:{$0.id==item.id})}
    func play(_ item:Title,queue:[Title]=[]){
        guard allowed(item) else{note="هذا المحتوى محجوب لهذا الملف.";return}
        playing=Playing(item:item,queue:queue.filter(allowed))
        record(item)
    }
    func record(_ item:Title){if !prefs.privacy {edit{$0.history.removeAll{$0.id==item.id};$0.history.insert(item,at:0);if $0.history.count>250{$0.history.removeLast()}}}}
    func position(_ item:Title,_ elapsed:Double){guard !prefs.privacy,item.kind != .live,elapsed.isFinite else{return};edit{$0.positions[item.id]=elapsed}}
    func offlineURL(_ item:Title)->URL?{
        guard let file=shelf.downloaded[item.id],let dir=try? Disk.folder("downloads") else{return nil}
        let url=dir.appendingPathComponent(file);return FileManager.default.fileExists(atPath:url.path) ? url:nil
    }
    func download(_ item:Title) async throws {
        guard item.kind == .movie || item.kind == .episode else {throw Problem.message("التنزيل متاح للأفلام والحلقات.")}
        let scope=subscription?.scope, owner=house.current
        guard let url=try await library.streams(item).first, url.pathExtension.lowercased() != "m3u8" else{throw Problem.message("هذا المصدر يتيح المشاهدة عبر الإنترنت فقط.")}
        let name=UUID().uuidString+"."+url.pathExtension
        let dest=try Disk.folder("downloads").appendingPathComponent(name)
        if url.isFileURL {try FileManager.default.copyItem(at:url,to:dest)}
        else {let (tmp,res)=try await HTTP.session.download(from:url);try HTTP.verify(res);try FileManager.default.moveItem(at:tmp,to:dest)}
        guard subscription?.scope==scope,house.shelves[owner] != nil else {try? FileManager.default.removeItem(at:dest);return}
        var target=house.shelves[owner] ?? Shelf()
        if let old=target.downloaded[item.id] {try? FileManager.default.removeItem(at:dest.deletingLastPathComponent().appendingPathComponent(old))}
        target.downloaded[item.id]=name;target.offline.removeAll{$0.id==item.id};target.offline.append(item);house.shelves[owner]=target;persist()
    }
    func removeDownload(_ item:Title){if let url=offlineURL(item){try? FileManager.default.removeItem(at:url)};edit{$0.downloaded[item.id]=nil;$0.offline.removeAll{$0.id==item.id}}}
    func refresh()async {await library.reset();refreshID=UUID()}
}
extension Color {
    init(hex:String){let n=Int(hex.trimmingCharacters(in:CharacterSet(charactersIn:"#")),radix:16) ?? 0xf33838; self.init(red:Double((n>>16)&255)/255,green:Double((n>>8)&255)/255,blue:Double(n&255)/255)}
    var hex:String {var r:CGFloat=0,g:CGFloat=0,b:CGFloat=0,a:CGFloat=0;UIColor(self).getRed(&r,green:&g,blue:&b,alpha:&a);return String(format:"#%02X%02X%02X",Int(r*255),Int(g*255),Int(b*255))}
}


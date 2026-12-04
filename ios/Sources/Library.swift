import Foundation
import CryptoKit

enum Problem: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let text) = self { return text }; return nil }
}
enum Kind: String, Codable, CaseIterable, Identifiable {
    case movie, live, series, episode
    var id: Self { self }
    var title: String { switch self { case .movie: return "الأفلام"; case .live: return "البث المباشر"; case .series: return "المسلسلات"; case .episode: return "الحلقات" } }
    var symbol: String { switch self { case .movie: return "film"; case .series: return "play.rectangle.on.rectangle"; case .live: return "tv"; case .episode: return "play.rectangle" } }
}
enum Source: String, CaseIterable, Codable, Identifiable {
    case provider, xtream, m3u, direct, auto, stalker, demo
    var id: Self { self }
    var title: String { switch self { case .provider: return "اشتراك ابوناصر"; case .xtream: return "Xtream Codes"; case .m3u: return "رابط أو ملف M3U"; case .direct: return "رابط بث مباشر"; case .auto: return "التعرف على رابط الاشتراك تلقائيًا"; case .stalker: return "Stalker Portal"; case .demo: return "تجربة الواجهة" } }
}
struct Subscription: Codable, Equatable {
    var source = Source.provider
    var server = ""
    var username = ""
    var password = ""
    var mac = ""
    var localFile: String?
    var endpoint: String { source == .provider ? "http://maglobalxx.xyz:2052" : server }
    var scope: String { digest([source.rawValue, endpoint, username, mac, localFile ?? ""].joined(separator: "|")) }
    static let demo = Subscription(source: .demo)
}
func digest(_ value: String) -> String {
    SHA256.hash(data: Data(value.utf8)).map { String(format: "%02x", $0) }.joined()
}
struct Title: Identifiable, Codable, Hashable {
    var key: String
    var kind: Kind
    var name: String
    var group = ""
    var artwork: URL?
    var location: URL?
    var ext = ""
    var plot = ""
    var year = ""
    var rating = ""
    var cast = ""
    var added: Double = 0
    var command = ""
    var id: String { kind.rawValue + ":" + key }
    var adult: Bool {
        let text = (name + " " + group).lowercased()
        return ["xxx","18+","adult","للكبار"].contains { text.contains($0) }
    }
}
typealias Object = [String: Any]
func string(_ value: Any?) -> String {
    if let s = value as? String { return s }
    if let n = value as? NSNumber { return n.stringValue }
    return ""
}
func webURL(_ value: String) -> URL? {
    guard let c = URLComponents(string: value.trimmingCharacters(in: .whitespacesAndNewlines)),
          ["http","https"].contains(c.scheme?.lowercased() ?? ""), c.host?.isEmpty == false, c.user == nil, c.password == nil else { return nil }
    return c.url
}
enum Disk {
    static func folder(_ name: String) throws -> URL {
        let root = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let dir = root.appendingPathComponent("AbbeedoNative", isDirectory: true).appendingPathComponent(name, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        var settings = URLResourceValues(); settings.isExcludedFromBackup = true
        var target = dir; try target.setResourceValues(settings)
        return dir
    }
}
enum HTTP {
    static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 18
        config.timeoutIntervalForResource = 90
        config.httpCookieStorage = nil
        return URLSession(configuration: config)
    }()
    static func data(_ url: URL, headers: [String:String] = [:]) async throws -> Data {
        var req = URLRequest(url: url)
        for (k,v) in headers { req.setValue(v, forHTTPHeaderField: k) }
        let (bytes, response) = try await session.data(for: req)
        try verify(response); return bytes
    }
    static func verify(_ response: URLResponse) throws {
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw Problem.message("تعذّر الطلب (HTTP \(http.statusCode)).")
        }
    }
}
actor Library {
    private var cache: [Kind:(Date,[Title])] = [:]
    private var playlist: [Title]?
    private var token: String?
    private let sub: Subscription
    init(_ sub: Subscription) { self.sub = sub }
    func reset() { cache.removeAll(); playlist = nil }
    func login() async throws -> String {
        switch sub.source {
        case .demo: return "تجربة دون اشتراك · بيانات توضيحية فقط"
        case .direct:
            guard webURL(sub.endpoint) != nil else { throw Problem.message("أدخل رابط بث صالحًا.") }; return ""
        case .m3u, .auto:
            guard !(try await loadPlaylist()).isEmpty else { throw Problem.message("القائمة فارغة أو غير صالحة.") }; return ""
        case .stalker:
            guard sub.mac.range(of: #"^(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$"#, options: .regularExpression) != nil else { throw Problem.message("تحقق من عنوان MAC.") }
            let data = try await portal("stb","handshake")
            guard let t = (data as? Object)?["token"] as? String, !t.isEmpty else { throw Problem.message("رفضت البوابة بيانات الجهاز.") }; token = t
            _ = try await portal("stb","get_profile"); return ""
        case .provider,.xtream:
            let data = try await xtream("") as? Object
            guard let user = data?["user_info"] as? Object, string(user["auth"]) == "1",
                  ["", "active"].contains(string(user["status"]).lowercased()) else { throw Problem.message("تحقّق من بيانات الاشتراك وحالته.") }
            if let seconds = Double(string(user["exp_date"])) { return "تاريخ انتهاء الاشتراك · " + Date(timeIntervalSince1970: seconds).formatted(date: .abbreviated,time: .omitted) }
            return ""
        }
    }
    private func xtream(_ action: String, _ extra: [String:String] = [:]) async throws -> Any {
        guard let base = webURL(sub.endpoint), var url = URLComponents(url: base.appendingPathComponent("player_api.php"),resolvingAgainstBaseURL:false) else { throw Problem.message("تحقق من عنوان السيرفر.") }
        var query = extra; query["username"] = sub.username; query["password"] = sub.password
        if !action.isEmpty { query["action"] = action }
        url.queryItems = query.map { URLQueryItem(name:$0.key,value:$0.value) }
        // Xtream panels decode query strings as form data and treat bare plus as space.
        url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of:"+",with:"%2B")
        guard let address = url.url else { throw Problem.message("عنوان الاشتراك غير صالح.") }
        return try JSONSerialization.jsonObject(with: await HTTP.data(address))
    }
    private func portal(_ type: String,_ action: String,_ extra: [String:String] = [:]) async throws -> Any {
        guard let raw = webURL(sub.endpoint),var c = URLComponents(url:raw,resolvingAgainstBaseURL:false) else { throw Problem.message("عنوان البوابة غير صالح.") }
        var path=c.path
        for suffix in ["/server/load.php","/c/","/c","/"] where path.hasSuffix(suffix) { path.removeLast(suffix.count);break }
        c.path=path+"/server/load.php"
        var params=extra;params["type"]=type;params["action"]=action;params["JsHttpRequest"]="1-xml"
        c.queryItems=params.map { URLQueryItem(name:$0.key,value:$0.value) }
        c.percentEncodedQuery=c.percentEncodedQuery?.replacingOccurrences(of:"+",with:"%2B")
        guard let url=c.url else { throw Problem.message("عنوان البوابة غير صالح.") }
        var headers=["Cookie":"mac="+sub.mac+"; stb_lang=en; timezone=GMT"]
        if let token { headers["Authorization"]="Bearer "+token }
        let json=try JSONSerialization.jsonObject(with:await HTTP.data(url,headers:headers)) as? Object
        guard let value=json?["js"] else { throw Problem.message("تعذّر قراءة رد البوابة.") };return value
    }
    func catalog(_ kind: Kind, maxAge: Double = 21600) async throws -> [Title] {
        if let (time,items)=cache[kind], Date().timeIntervalSince(time)<maxAge { return items }
        let items: [Title]
        switch sub.source {
        case .demo:
            let names = kind == .live ? ["قناة التجربة الأولى","أخبار التجربة","عالم الأطفال · تجربة","أفلام التجربة","وثائقيات التجربة"] : kind == .series ? ["حكايات المدينة","مواسم الحكاية"] : ["رحلة الضوء","وقت الحكاية","نافذة على العالم","لحظات هادئة","دروب جديدة","حكاية مكان"]
            items = names.enumerated().map { Title(key:String($0.offset),kind:kind,name:$0.element,group:kind == .live ? ["رياضة","أخبار","أطفال","أفلام","وثائقي"][$0.offset] : "التجربة",plot:"مقطع تجريبي من مكتبة ابوناصر.") }
        case .direct:
            items = kind == .live ? [Title(key:"direct",kind:.live,name:"البث المباشر",location:webURL(sub.server))] : []
        case .m3u,.auto: items = try await loadPlaylist().filter { $0.kind == kind }
        case .stalker:
            let type = kind == .live ? "itv" : kind == .movie ? "vod" : "series"
            var rows: [Object] = []
            if kind == .live { rows = (try await portal(type,"get_all_channels") as? Object)?["data"] as? [Object] ?? [] }
            else {
                var page=1
                while true {
                    try Task.checkCancellation()
                    let result=try await portal(type,"get_ordered_list",["p":String(page)]) as? Object
                    let part=result?["data"] as? [Object] ?? [];rows += part
                    let total=Int(string(result?["total_items"])) ?? rows.count
                    if part.isEmpty || rows.count >= total { break };page += 1
                }
            }
            items = rows.map { Title(key:string($0["id"]),kind:kind,name:string($0["name"]),group:string($0["tv_genre_id"]),artwork:webURL(string($0["logo"])),command:string($0["cmd"])) }
        case .provider,.xtream:
            let prefix = kind == .live ? "live" : kind == .movie ? "vod" : "series"
            async let categories = xtream("get_"+prefix+"_categories")
            async let records = xtream(kind == .series ? "get_series" : "get_"+prefix+"_streams")
            let groups = (try? await categories as? [Object]) ?? []
            var labels:[String:String]=[:]
            for row in groups { labels[string(row["category_id"])]=string(row["category_name"]) }
            guard let rows = try await records as? [Object] else {throw Problem.message("صيغة فهرس المزود غير مدعومة.")}
            items = rows.compactMap { row in
                let id=string(row[kind == .series ? "series_id":"stream_id"])
                guard !id.isEmpty else{return nil}
                return Title(key:id,kind:kind,name:string(row["name"]),group:labels[string(row["category_id"])] ?? "",artwork:webURL(string(row["cover"] ?? row["stream_icon"])),ext:string(row["container_extension"]),plot:string(row["plot"]),year:string(row["year"]),rating:string(row["rating"]),cast:string(row["cast"]),added:Double(string(row["added"] ?? row["last_modified"])) ?? 0)
            }
        }
        try Task.checkCancellation();cache[kind]=(Date(),items);return items
    }
    private func loadPlaylist() async throws -> [Title] {
        if let playlist { return playlist }
        let data:Data
        var base:URL?
        if let file=sub.localFile { data=try Data(contentsOf:Disk.folder("playlists").appendingPathComponent(file)) }
        else {
            guard let url=webURL(sub.server) else{throw Problem.message("أدخل رابط القائمة.")};base=url;data=try await HTTP.data(url)
        }
        let body=String(decoding:data,as:UTF8.self)
        if body.hasPrefix("#EXTM3U") && body.contains("#EXT-X-TARGETDURATION") || body.contains("#EXT-X-STREAM-INF") {
            guard let base else { throw Problem.message("أدخل رابط بث HLS لتشغيل هذا الملف.") }
            return [Title(key:digest(base.absoluteString),kind:.live,name:"البث المباشر",location:base)]
        }
        var result:[Title]=[], name="",group="",art:URL?
        for line in body.components(separatedBy:.newlines) {
            let s=line.trimmingCharacters(in:.whitespacesAndNewlines)
            if s.hasPrefix("#EXTINF:") {
                name=String(s.components(separatedBy:",").dropFirst().joined(separator:","))
                func attr(_ k:String)->String { s.components(separatedBy:k+"=\"").dropFirst().first?.components(separatedBy:"\"").first ?? "" }
                group=attr("group-title");art=webURL(attr("tvg-logo")); continue
            }
            guard !s.isEmpty,!s.hasPrefix("#"),let relative=URL(string:s,relativeTo:base)?.absoluteURL,let url=webURL(relative.absoluteString) else { continue }
            let isSeries=url.path.contains("/series/"),isMovie=url.path.contains("/movie/") || ["mkv","mp4","mov","avi"].contains(url.pathExtension.lowercased())
            result.append(Title(key:digest(url.absoluteString),kind:isSeries ? .series : isMovie ? .movie : .live,name:name.isEmpty ? url.lastPathComponent:name,group:group,artwork:art,location:url))
            name="";group="";art=nil
        }
        playlist=result;return result
    }
    func details(_ item:Title) async throws -> (Title,[Title]) {
        if sub.source == .demo && item.kind == .series { return (item,(1...3).map { Title(key:item.key+"-"+String($0),kind:.episode,name:"\(item.name) · الحلقة \($0)",group:"الموسم 1") }) }
        if item.kind == .series, item.location != nil { var one=item;one.kind = .episode;return (item,[one]) }
        if sub.source == .stalker && item.kind == .series {
            let response = try await portal("series","get_ordered_list",["movie_id":item.key]) as? Object
            let seasons = response?["data"] as? [Object] ?? []
            return (item,seasons.flatMap { season -> [Title] in
                let seasonID=string(season["id"]),numbers=season["series"] as? [Any] ?? []
                return numbers.map { number in Title(key:seasonID+"-"+string(number),kind:.episode,name:"\(item.name) · \(string(number))",group:string(season["name"]),ext:string(number),command:string(season["cmd"] ?? item.command)) }
            })
        }
        guard [.xtream,.provider].contains(sub.source), [.series,.movie].contains(item.kind) else { return (item,[]) }
        let series=item.kind == .series
        let response=try await xtream(series ? "get_series_info":"get_vod_info",[series ? "series_id":"vod_id":item.key]) as? Object
        var detail=item;let info=response?["info"] as? Object ?? [:]
        detail.plot=string(info["plot"] ?? info["description"] ?? item.plot);detail.cast=string(info["cast"] ?? item.cast)
        detail.artwork=webURL(string(info["cover"] ?? info["movie_image"])) ?? item.artwork
        var episodes:[Title]=[]
        let seasons=response?["episodes"] as? [String:[Object]] ?? [:]
        for season in seasons.keys.sorted(by:{(Int($0) ?? 0)<(Int($1) ?? 0)}) {
            for row in seasons[season] ?? [] {
                let key=string(row["id"]);guard !key.isEmpty else{continue}
                episodes.append(Title(key:key,kind:.episode,name:string(row["title"]),group:"الموسم "+season,artwork:item.artwork,ext:string(row["container_extension"])))
            }
        }
        return (detail,episodes)
    }
    func streams(_ item: Title) async throws -> [URL] {
        if sub.source == .demo,let url=Bundle.main.url(forResource:"watch-demo",withExtension:"mp4"){return [url]}
        if let url=item.location { return [url] }
        if sub.source == .stalker {
            var args=["cmd":item.command];if item.kind == .episode {args["series"]=item.ext}
            let data=try await portal(item.kind == .live ? "itv":"vod","create_link",args) as? Object
            if let url=string(data?["cmd"]).components(separatedBy:" ").compactMap(webURL).last{return [url]}
            throw Problem.message("لم ترسل البوابة رابط تشغيل.")
        }
        guard let base=webURL(sub.endpoint) else{throw Problem.message("عنوان السيرفر غير صالح.")}
        let path=item.kind == .live ? "live":item.kind == .episode ? "series":"movie"
        let extensions=item.kind == .live ? ["m3u8","ts"] : [item.ext.isEmpty ? "mp4":item.ext]
        // Encode every credential as one path segment, including slashes and percent signs.
        var allowed=CharacterSet.alphanumerics;allowed.insert(charactersIn:"-._~")
        return extensions.compactMap { ext in
            var c=URLComponents(url:base,resolvingAgainstBaseURL:false)
            let parts=[path,sub.username,sub.password,item.key+"."+ext].map{$0.addingPercentEncoding(withAllowedCharacters:allowed) ?? ""}
            let prefix=(c?.percentEncodedPath ?? "").trimmingCharacters(in:CharacterSet(charactersIn:"/")).split(separator:"/").map(String.init).reduce(""){$0+"/"+$1}
            c?.percentEncodedPath=prefix+"/"+parts.joined(separator:"/")
            c?.query=nil;c?.fragment=nil;return c?.url
        }
    }
    func guide(_ item: Title) async throws -> [String] {
        guard [.provider,.xtream].contains(sub.source) else { return [] }
        let result=try await xtream("get_short_epg",["stream_id":item.key,"limit":"32"]) as? Object
        return (result?["epg_listings"] as? [Object] ?? []).map { row in
            let raw=string(row["title"]);let name=Data(base64Encoded:raw).flatMap { String(data:$0,encoding:.utf8) } ?? raw
            return string(row["start"])+"   "+name
        }
    }
}


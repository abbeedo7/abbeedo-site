import SwiftUI
import UserNotifications

struct ProfilesScreen:View{
    @EnvironmentObject var app:AppState
    @State var name=""
    var body:some View{ScrollView{VStack(spacing:10){
        ForEach(app.house.shelves.keys.sorted(),id:\.self){profile in Action(title:profile,icon:"profiles",selected:profile==app.house.current){app.choose(profile)}}
        TextField("اسم الملف الجديد",text:$name).fieldDesign().accessibilityIdentifier("profile-name");Action(title:"إضافة ملف"){app.choose(name);name=""}.disabled(name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
    }.padding().panel()}}
}
struct AccountsScreen:View{
    @EnvironmentObject var app:AppState
    @State var busy=false
    var body:some View{ScrollView{VStack(alignment:.leading,spacing:12){
        Text(app.subscription?.source.title ?? "لا يوجد اشتراك").brandFont(22)
        if let s=app.subscription,!s.username.isEmpty {Text(s.username)};Text(app.accountInfo)
        if app.subscription != nil {Action(title:"ملفات المستخدمين"){app.path.append(.profiles)}}
        ForEach(app.saved,id:\.scope){account in HStack{Button(account.username.isEmpty ? account.source.title:account.username){Task{busy=true;defer{busy=false};do{try await app.signIn(account,remember:true)}catch{app.note=error.localizedDescription}}};Spacer();Button("نسيان"){do{try app.forget(account)}catch{app.note=error.localizedDescription}}}}
        Action(title:"إضافة اشتراك"){app.signOut()};if app.subscription != nil{Action(title:"تسجيل الخروج"){app.signOut()}}
    }.padding().panel().disabled(busy)}}
}
struct PairScreen:View{
    @EnvironmentObject var app:AppState
    @Environment(\.dismiss) var dismiss
    @State var ticket:PairTicket?
    @State var status="جارٍ إنشاء جلسة الربط…"
    @State var revision=0
    var body:some View {VStack(spacing:16){Text("إضافة عبر QR").brandFont(24)
        if let ticket,let image=ticket.qr {Image(uiImage:image).interpolation(.none).resizable().scaledToFit().padding(15).background(.white).clipShape(RoundedRectangle(cornerRadius:16)).frame(maxWidth:290)
            Text("امسح الرمز بالجهاز الآخر وأدخل بيانات اشتراكك هناك.").multilineTextAlignment(.center);ShareLink(item:ticket.url){Label("مشاركة رابط الربط",systemImage:"square.and.arrow.up")}}
        Text(status).font(.footnote)
        Button("إنشاء رمز جديد"){revision+=1};Button("إغلاق"){dismiss()}
    }.padding().task(id:revision){
        var owned:PairTicket?
        do{let session=try await PairTicket.create();owned=session;try Task.checkCancellation();ticket=session;status="بانتظار بيانات الاشتراك…"
            while !Task.isCancelled {if let sub=try await session.poll(){try await app.signIn(sub,remember:true);try await session.acknowledge();dismiss();break};try await Task.sleep(for:.seconds(2))}
        }catch{if !Task.isCancelled{status=error.localizedDescription}}
        if let owned{await Task.detached{await owned.close()}.value;if ticket?.id==owned.id{ticket=nil}}
    }}
}
struct ContactScreen:View {
    @Environment(\.dismiss) var dismiss
    var body:some View{VStack(spacing:18){Image("brand").resizable().scaledToFit().frame(width:88,height:88);Text("اشتراك في التطبيق").brandFont(23);Text("للاشتراك أو الدعم الفني، تواصل مع ابوناصر.");Text("0571514382");Link("مراسلة واتساب",destination:URL(string:"https://wa.me/966571514382")!);Button("نسخ الرقم"){UIPasteboard.general.string="0571514382"};Button("إغلاق"){dismiss()}}.padding()}
}
struct ReleaseScreen:View {
    @EnvironmentObject var app:AppState
    @State var release:Release?
    @State var status="جارٍ التحقق…"
    @State var revision=0
    var body:some View{VStack(spacing:15){Text("تحديث التطبيق").brandFont(24);Text("الإصدار "+(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""));Text(status)
        if let release {Text(release.notesAR ?? "");Link("تنزيل التحديث",destination:release.downloadURL)};Button("التحقق من التحديثات"){revision+=1}
    }.padding().task(id:revision){do{release=try await Updates.check(notify:app.prefs.alerts);status=release.map{"يتوفر إصدار "+$0.version} ?? "لا يوجد تحديث متاح."}catch{status=error.localizedDescription}}}
}
struct NewsScreen:View {
    @EnvironmentObject var app:AppState
    @State var rows:[String]=[]
    @State var status="جارٍ التحميل…"
    var body:some View{VStack(spacing:14){Text("التنبيهات").brandFont(24); Text(status)
        ForEach(Array(rows.enumerated()),id:\.offset){Text($0.element)}
        Button(app.prefs.alerts ? "إيقاف تنبيهات التحديث":"تفعيل تنبيهات التحديث"){Task{if app.prefs.alerts{app.prefs.alerts=false}else{do{app.prefs.alerts=try await UNUserNotificationCenter.current().requestAuthorization(options:[.alert,.sound,.badge]);if !app.prefs.alerts{status="يمكنك السماح بالإشعارات في إعدادات الآيفون."}}catch{status=error.localizedDescription}}}}
    }.padding().task{do{let r=try await Site.call("api/announcements");let news=(r["announcements"] ?? r["messages"]) as? [Object] ?? [];rows=news.map{string($0["title"])+" "+string($0["body"] ?? $0["message"])};status=rows.isEmpty ? "لا توجد تنبيهات جديدة.":""}catch{status=error.localizedDescription}}}
}
struct SettingTile:Identifiable{var id:String;var name:String}
private let groups:[(String,[SettingTile])]=[
    ("الاشتراكات والحسابات",[("accounts","الاشتراكات المحفوظة"),("profiles","ملفات المستخدمين"),("account","حسابي"),("qr","إضافة اشتراك QR")]),
    ("المظهر وسهولة الوصول",[("language","اللغة"),("palette","لون التمييز"),("theme","الثيم"),("motion","حركة الخلفية"),("reduced","تقليل الحركة"),("text","حجم النص"),("contrast","التباين والتحديد"),("layout","ترتيب الرئيسية"),("start","شاشة البداية"),("screensaver","شاشة التوقف"),("timer","مهلة شاشة التوقف")]),
    ("المشاهدة والأداء",[("decoder","فك ترميز الفيديو"),("aspect","أبعاد الصورة"),("buffer","التخزين المؤقت"),("seek","التقديم والإرجاع"),("next","الحلقة التالية"),("data","توفير البيانات"),("categories","تصنيف القنوات"),("refresh","تحديث القنوات"),("guide","دليل البرامج")]),
    ("الخصوصية والتحكم",[("pin","قفل التطبيق"),("parental","الرقابة الأبوية"),("hidden","المحتوى المخفي"),("privacy","وضع الخصوصية"),("history","مسح سجل المشاهدة"),("delete","حذف بيانات الملف")]),
    ("المساعدة والتحديثات",[("support","الدعم الفني"),("network","الاتصال والأخطاء"),("setup","إعداد الاشتراك"),("demo","تجربة الواجهة"),("update","تحديث التطبيق"),("notifications","الإشعارات"),("logout","تسجيل الخروج")])
].map{($0.0,$0.1.map{SettingTile(id:$0.0,name:$0.1)})}
struct SettingsScreen:View{
    @EnvironmentObject var app:AppState
    @Binding var modal:Modal?
    @State private var selected:SettingTile?
    var body:some View{ScrollView{VStack(alignment:.leading,spacing:13){
        Text("تفضيلاتك، بالطريقة التي تناسبك.").brandFont(20)
        Text("إعدادات الجهاز والاشتراك في صفحة واحدة").font(.footnote)
        ForEach(groups.indices,id:\.self){i in VStack(alignment:.leading,spacing:8){Text(LocalizedStringKey(groups[i].0)).foregroundStyle(app.color).brandFont(17)
            LazyVGrid(columns:[GridItem(.adaptive(minimum:100))],spacing:8){ForEach(groups[i].1){tile in
                Button{open(tile)}label:{VStack(spacing:8){Art(name:tile.id,size:27).foregroundStyle(app.color);Text(LocalizedStringKey(tile.name)).multilineTextAlignment(.center).brandFont(13,app.prefs.scale)}
                    .padding(5).frame(maxWidth:.infinity,minHeight:84).panel()}
                    .buttonStyle(.plain).accessibilityIdentifier("setting-"+tile.id)
            }}
        }}
        Text("ابوناصر TV · 2.5.0").font(.caption).frame(maxWidth:.infinity)
    }}.sheet(item:$selected){tile in SettingEditor(tile:tile).environmentObject(app).presentationDetents([.medium,.large]).environment(\.layoutDirection,.rightToLeft)}}
    func open(_ t:SettingTile){switch t.id{
        case "profiles","hidden","guide":if app.subscription==nil{app.note="سجّل الدخول أو افتح تجربة الواجهة أولًا.";return};navigate(t)
        case "accounts","account":app.path.append(.account)
        case "qr":modal = .pair
        case "support":modal = .contact
        case "update":modal = .release
        case "notifications":modal = .notifications
        case "demo":Task{do{try await app.signIn(.demo,remember:false)}catch{app.note=error.localizedDescription}}
        case "logout":app.signOut()
        default:selected=t
    }}
    func navigate(_ t:SettingTile){if t.id=="profiles"{app.path.append(.profiles)}else if t.id=="hidden"{app.path.append(.shelf("المحتوى المخفي"))}else{app.path.append(.guide)}}
}
struct SettingEditor:View{
    let tile:SettingTile
    @EnvironmentObject var app:AppState
    @Environment(\.dismiss) var dismiss
    @State var pin=""
    @State var status=""
    @State var confirm=false
    @AppStorage("abbeedo.language") var language="ar"
    @AppStorage("abbeedo.start") var start="home"
    @AppStorage("abbeedo.screensaver") var screensaver=false
    @AppStorage("abbeedo.idleMinutes") var idle=10
    @AppStorage("abbeedo.groups") var categories=true
    var body:some View{NavigationStack{Form{controls;if !status.isEmpty{Text(status).font(.footnote)}}.navigationTitle(LocalizedStringKey(tile.name)).toolbar{Button("تم"){dismiss()}}}
        .confirmationDialog("تأكيد الحذف من الملف الحالي؟",isPresented:$confirm){Button("حذف",role:.destructive){if tile.id=="history"{app.edit{$0.history=[];$0.positions=[:]}}else{for item in app.shelf.offline{app.removeDownload(item)};app.edit{$0=Shelf()}};dismiss()}}}
    @ViewBuilder var controls:some View {switch tile.id{
        case "language":Picker(tile.name,selection:$language){Text("العربية").tag("ar");Text("English").tag("en")}
        case "palette":ColorPicker("اختيار لون",selection:Binding(get:{app.color},set:{app.prefs.accent=$0.hex}),supportsOpacity:false)
            LazyVGrid(columns:[GridItem(.adaptive(minimum:32))]){ForEach(["#ff242d","#ec4899","#f97316","#f59e0b","#22c55e","#14b8a6","#38bdf8","#3b82f6","#8b5cf6","#ffffff"],id:\.self){hex in Button{app.prefs.accent=hex}label:{Circle().fill(Color(hex:hex)).frame(width:30,height:30)}.buttonStyle(.plain).accessibilityLabel(hex)}}
        case "theme":Picker(tile.name,selection:$app.prefs.theme){Text("داكن").tag("dark");Text("فاتح").tag("light");Text("رياضي").tag("sport");Text("سينمائي").tag("cinema")}
        case "motion":Picker(tile.name,selection:$app.prefs.motion){Text("واضحة").tag("standard");Text("سريعة").tag("fast");Text("ثابتة").tag("off")}
        case "reduced":Toggle(tile.name,isOn:$app.prefs.reduced)
        case "text":Slider(value:$app.prefs.scale,in:0.8...1.4,step:0.05);Text("\(Int(app.prefs.scale*100))%")
        case "contrast":Toggle(tile.name,isOn:$app.prefs.contrast)
        case "layout":ForEach(app.prefs.homeOrder,id:\.self){key in HStack{Text(Kind(rawValue:key)?.title ?? key);Spacer();Button("تقديم"){if let i=app.prefs.homeOrder.firstIndex(of:key),i>0{app.prefs.homeOrder.swapAt(i,i-1)}}}}
        case "start":Picker(tile.name,selection:$start){Text("الرئيسية").tag("home");ForEach([Kind.movie,.live,.series]){Text($0.title).tag($0.rawValue)}}
        case "screensaver":Toggle(tile.name,isOn:$screensaver)
        case "timer":Picker(tile.name,selection:$idle){ForEach([1,5,10,20,30],id:\.self){Text("\($0) دقيقة").tag($0)}}
        case "decoder":Picker(tile.name,selection:$app.prefs.decoder){Text("تلقائي").tag("auto");Text("AVPlayer").tag("av");Text("MobileVLCKit").tag("vlc")}
        case "aspect":Picker(tile.name,selection:$app.prefs.aspect){Text("احتواء").tag("fit");Text("ملء الشاشة").tag("fill")}
        case "buffer":Picker(tile.name,selection:$app.prefs.buffer){Text("زمن أقل").tag(1.5);Text("متوازن").tag(5.0);Text("ثبات أعلى").tag(12.0)}
        case "seek":Picker(tile.name,selection:$app.prefs.seek){ForEach([5.0,10,15,30,60],id:\.self){Text("\(Int($0)) ثانية").tag($0)}}
        case "next":Toggle(tile.name,isOn:$app.prefs.autoNext)
        case "data":Toggle(tile.name,isOn:$app.prefs.saver)
        case "categories":Toggle(tile.name,isOn:$categories)
        case "refresh":Picker(tile.name,selection:$app.prefs.refreshHours){Text("يدوي").tag(0.0);ForEach([1.0,6,12,24],id:\.self){Text("\(Int($0)) ساعات").tag($0)}};Button("تحديث الآن"){Task{await app.refresh();status="تم تحديث القوائم."}}
        case "pin":SecureField("رمز PIN",text:$pin).keyboardType(.numberPad)
            Button(Vault.read("app-pin")==nil ? "تفعيل القفل":"إلغاء القفل"){do{if let old=Vault.read("app-pin"){guard old==Data(digest(pin).utf8) else{status="الرمز غير صحيح.";return};try Vault.write("app-pin",nil)}else{guard pin.range(of:#"^\d{4,12}$"#,options:.regularExpression) != nil else{status="أدخل ٤ إلى ١٢ رقمًا.";return};try Vault.write("app-pin",Data(digest(pin).utf8))};dismiss()}catch{status=error.localizedDescription}}
        case "parental":Toggle(tile.name,isOn:$app.prefs.parental)
        case "privacy":Toggle(tile.name,isOn:$app.prefs.privacy)
        case "history","delete":Button(tile.name,role:.destructive){confirm=true}
        case "network":Button("فحص اتصال الموقع"){Task{do{_ = try await HTTP.data(Site.root.appendingPathComponent("ios-updates.json"));status="تم الاتصال بالموقع."}catch{status=error.localizedDescription}}}
        default:Text("اشتراك ابوناصر يحتاج اسم المستخدم وكلمة المرور. لـ Xtream أدخل عنوان الخادم أيضًا. يمكنك اختيار قائمة M3U أو فتح رابط بث مباشر.")
    }}
}


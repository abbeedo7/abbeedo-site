import SwiftUI
import UniformTypeIdentifiers

struct Palette {
    let bg:Color,panel:Color,border:Color,ink:Color,muted:Color
    init(_ p:Preferences){
        let light=p.theme=="light"
        bg=Color(hex:light ? "#e9edf1":p.theme=="cinema" ? "#170c1b":p.theme=="sport" ? "#061b1b":"#0b1017")
        panel=Color(hex:light ? "#f6f8fc":p.theme=="cinema" ? "#211426":p.theme=="sport" ? "#09292e":"#101722")
        border=p.contrast ? (light ? .black:.white):Color(hex:light ? "#a8b1bd":"#3a4251")
        ink=light ? Color(hex:"#111722"):Color(hex:"#f5f6f8")
        muted=Color(hex:light ? "#505966":"#b6bbc6")
    }
}
struct Panel:ViewModifier {
    @EnvironmentObject var app:AppState
    var radius:CGFloat
    var selected:Bool
    func body(content:Content)->some View{
        let p=Palette(app.prefs)
        content.background(RoundedRectangle(cornerRadius:radius).fill(selected ? app.color.opacity(0.14):p.panel))
            .overlay(RoundedRectangle(cornerRadius:radius).strokeBorder(selected ? app.color:p.border,lineWidth:selected ? 1.8:1))
    }
}
extension View {
    func panel(_ radius:CGFloat=16,selected:Bool=false)->some View{modifier(Panel(radius:radius,selected:selected))}
    func brandFont(_ size:CGFloat,_ scale:Double=1)->some View{font(.custom("thmanyahserifdisplay-Bold",size:size*scale))}
}
struct Art:View {var name:String;var size:CGFloat=24
    var body:some View{Image("art-"+name).renderingMode(.template).resizable().scaledToFit().frame(width:size,height:size).accessibilityHidden(true)}}
struct Backdrop:View {
    @EnvironmentObject var app:AppState
    @Environment(\.accessibilityReduceMotion) var reduce
    var body:some View {
        let p=Palette(app.prefs), fast=app.prefs.motion=="fast"
        let paused=reduce || app.prefs.reduced || app.prefs.motion=="off"
        TimelineView(.animation(minimumInterval:1/30,paused:paused)){ timeline in
            Canvas {ctx,s in
                let t=paused ? 0:timeline.date.timeIntervalSinceReferenceDate
                let x=t.truncatingRemainder(dividingBy:fast ? 1.9:3.2)/(fast ? 1.9:3.2)*42
                let y=t.truncatingRemainder(dividingBy:fast ? 2.66:4.48)/(fast ? 2.66:4.48)*42
                let glow=sin(t * .pi / (fast ? 11:18)),rect=Path(CGRect(origin:.zero,size:s))
                ctx.fill(rect,with:.color(p.bg))
                ctx.fill(rect,with:.radialGradient(Gradient(colors:[app.color.opacity(0.29),.clear]),center:CGPoint(x:s.width*(0.83+0.07*glow),y:s.height*0.22),startRadius:0,endRadius:s.height*0.70))
                ctx.fill(rect,with:.radialGradient(Gradient(colors:[Color(hex:"#104931").opacity(0.44),.clear]),center:CGPoint(x:s.width*0.08,y:s.height*0.86),startRadius:0,endRadius:s.height*0.62))
                var lines=Path()
                for loc in stride(from:x-42,through:s.width,by:42){lines.move(to:CGPoint(x:loc,y:0));lines.addLine(to:CGPoint(x:loc,y:s.height))}
                for loc in stride(from:y-42,through:s.height,by:42){lines.move(to:CGPoint(x:0,y:loc));lines.addLine(to:CGPoint(x:s.width,y:loc))}
                ctx.stroke(lines,with:.color(p.ink.opacity(0.15)),lineWidth:0.7)
            }
        }.accessibilityHidden(true).ignoresSafeArea()
    }
}
struct Brand:View {
    @EnvironmentObject var app:AppState
    var body:some View {VStack(spacing:7){
        Image("brand").resizable().scaledToFit().frame(width:112,height:112).accessibilityHidden(true)
        (Text("ابوناصر ")+Text("TV").font(.custom("Georgia-Bold",size:30*app.prefs.scale)))
            .brandFont(30,app.prefs.scale).padding(.top,7)
        Text("عالمك من الترفيه").brandFont(20,app.prefs.scale).foregroundStyle(Palette(app.prefs).muted)
    }}
}
struct Action:View {
    @EnvironmentObject var app:AppState
    var title:String, icon:String?=nil, selected=false
    var height:CGFloat=44
    var action:()->Void
    var body:some View {Button(action:action){HStack(spacing:7){if let icon {Art(name:icon,size:18)};Text(LocalizedStringKey(title))}
        .brandFont(15,app.prefs.scale).frame(maxWidth:.infinity,minHeight:height).foregroundStyle(app.labelColor).panel(17,selected:selected)}.buttonStyle(.plain)}
}
struct CenterPage<Content:View>:View{
    @ViewBuilder var content:()->Content
    var body:some View{GeometryReader{g in ScrollView{VStack(spacing:15){content()}.frame(maxWidth:680).padding(.vertical,12).frame(maxWidth:.infinity,minHeight:g.size.height)}}.scrollDismissesKeyboard(.interactively)}
}
enum Modal:String,Identifiable {case pair,contact,release,notifications;var id:Self{self}}
@main struct AbonasserApp:App {
    @StateObject private var app=AppState()
    var body:some Scene{WindowGroup{Root().environmentObject(app)}}
}
struct Root:View {
    @EnvironmentObject var app:AppState
    @Environment(\.scenePhase) var phase
    @State var modal:Modal?
    @State var pin=""
    @AppStorage("abbeedo.language") var language="ar"
    @AppStorage("abbeedo.languageChosen") var languageChosen=false
    @AppStorage("abbeedo.screensaver") var saverEnabled=false
    @AppStorage("abbeedo.idleMinutes") var idleMinutes=10
    @State private var lastInput=Date()
    @State private var idleScreen=false
    var body:some View {ZStack{
        Backdrop()
        VStack(spacing:0){
            HStack(spacing:10){
                if let route=app.path.last {
                    Button{_ = app.path.popLast()}label:{Image(systemName:"chevron.forward").frame(width:42,height:42).panel()}.accessibilityLabel("رجوع")
                    Text(LocalizedStringKey(route.title)).brandFont(18);Spacer()
                } else {
                    Spacer()
                    Button{app.path.append(.settings)}label:{Text("الإعدادات").foregroundStyle(app.labelColor).frame(minWidth:86,minHeight:42).panel()}
                    Button{if app.subscription==nil {if let u=URL(string:"https://www.abbeedo.com/"){UIApplication.shared.open(u)}}else{app.path=[]}}label:{Text("الرئيسية").frame(minWidth:86,minHeight:42).panel()}
                }
            }.buttonStyle(.plain).frame(height:62)
            Group {
                if let route=app.path.last {
                    switch route {
                    case .settings: SettingsScreen(modal:$modal)
                    case .profiles: ProfilesScreen()
                    case .account: AccountsScreen()
                    case .catalog(let kind): CatalogScreen(kind:kind).id(kind)
                    case .details(let item): DetailsScreen(item:item).id(item.id)
                    case .shelf(let key): CollectionScreen(key:key)
                    case .recommended: DiscoverScreen(recommended:true)
                    case .recent: DiscoverScreen(recommended:false)
                    case .guide: GuideScreen()
                    }
                } else if app.subscription != nil { HomeScreen(modal:$modal) }
                else {LoginScreen(modal:$modal)}
            }.frame(maxWidth:.infinity,maxHeight:.infinity)
        }.padding(.horizontal,14).accessibilityHidden(!languageChosen)
        if !languageChosen {
            ZStack {
                Color.black.opacity(0.78).ignoresSafeArea()
                VStack(spacing:17) {
                    Image("brand").resizable().scaledToFit().frame(width:76,height:76)
                    Text("اختر لغتك · Choose your language").brandFont(21)
                    HStack(spacing:12){
                        ForEach(["ar","en"],id:\.self){code in
                            Button {language=code;languageChosen=true;lastInput=Date()} label: {
                                Text(verbatim:code=="ar" ? "العربية":"English").frame(maxWidth:.infinity,minHeight:54).panel(16,selected:true)
                            }.buttonStyle(.plain).accessibilityIdentifier("language-"+code)
                        }
                    }
                }.padding(22).panel(24).padding(.horizontal,16)
            }.zIndex(1)
        }
        if idleScreen && !app.locked {
            Button {lastInput=Date();idleScreen=false} label:{
                ZStack{Color.black.ignoresSafeArea();VStack(spacing:12){Text(Date.now,style:.time).font(.system(size:55,weight:.light));Text("اضغط للعودة")}.foregroundStyle(.white)}
            }.buttonStyle(.plain)
        }
        if app.locked {ZStack{Palette(app.prefs).bg.ignoresSafeArea();VStack(spacing:14){Image("brand").resizable().scaledToFit().frame(width:100,height:100);Text("التطبيق مقفل");SecureField("رمز PIN",text:$pin).keyboardType(.numberPad).padding().panel();Action(title:"فتح التطبيق"){if Vault.read("app-pin")==Data(digest(pin).utf8){app.locked=false}else{app.note="الرمز غير صحيح."};pin=""}}.padding(32)}}
    }.brandFont(15,app.prefs.scale).foregroundStyle(Palette(app.prefs).ink).tint(app.color)
        .preferredColorScheme(app.prefs.theme=="light" ? .light:.dark)
        .environment(\.layoutDirection,language=="en" ? .leftToRight:.rightToLeft)
        .sheet(item:$modal){ m in Group{switch m{case .pair:PairScreen();case .contact:ContactScreen();case .release:ReleaseScreen();case .notifications:NewsScreen()}}.environmentObject(app).environment(\.layoutDirection,language=="en" ? .leftToRight:.rightToLeft)}
        .fullScreenCover(item:$app.playing){ play in PlayerScreen(launch:play).environmentObject(app).environment(\.layoutDirection,language=="en" ? .leftToRight:.rightToLeft) }
        .alert("ابوناصر TV",isPresented:Binding(get:{app.note != nil},set:{if !$0{app.note=nil}})){Button("حسنًا"){app.note=nil}} message:{Text(app.note ?? "")}
        .environment(\.locale,Locale(identifier:language))
        .simultaneousGesture(DragGesture(minimumDistance:0).onChanged{_ in lastInput=Date()})
        .task(id:saverEnabled){guard saverEnabled else{idleScreen=false;return};while !Task.isCancelled {
            do{try await Task.sleep(for:.seconds(5))}catch{return}
            if app.playing != nil || phase != .active || modal != nil {lastInput=Date();continue}
            if Date().timeIntervalSince(lastInput)>Double(idleMinutes)*60 {idleScreen=true}
        }}
        .task{await app.restore()}
        .onChange(of:phase){_,value in if value == .background && Vault.read("app-pin") != nil {app.playing=nil;app.locked=true};if value == .active && app.prefs.alerts {Task{_ = try? await Updates.check(notify:true)}}}
    }
}
extension Route {var title:String{switch self{case .settings:return "الإعدادات";case .account:return "حسابي";case .profiles:return "ملفات المستخدمين";case .catalog(let k):return k.title;case .details:return "معلومات المحتوى";case .shelf(let k):return k;case .guide:return "دليل البرامج";case .recent:return "المضاف حديثًا";case .recommended:return "مقترحات محلية"}}}
struct LoginScreen:View {
    @EnvironmentObject var app:AppState
    @Binding var modal:Modal?
    @State private var form=Subscription()
    @State private var remember=true
    @State private var showPass=false
    @State private var files=false
    @State private var issue=""
    func submit(_ a:Subscription){issue="";Task{do{try await app.signIn(a,remember:remember)}catch{issue=error.localizedDescription}}}
    var body:some View{CenterPage{
        Brand()
        Text("أدخل اشتراكك لبدء المشاهدة").foregroundStyle(Palette(app.prefs).muted)
        VStack(spacing:7){
            Menu {Picker("طريقة إضافة الاشتراك",selection:$form.source){ForEach(Source.allCases.filter{$0 != .demo}){Text(LocalizedStringKey($0.title)).tag($0)}}
                Toggle("حفظ الاشتراك على هذا الجهاز (مشفر)",isOn:$remember)
            }label:{HStack{Text(LocalizedStringKey(form.source.title));Spacer();Image(systemName:"chevron.up.chevron.down")}.padding(.horizontal,10).frame(height:33)}
            if [.xtream,.stalker,.m3u,.auto,.direct].contains(form.source) {TextField([.m3u,.auto,.direct].contains(form.source) ? "رابط القائمة أو البث":"عنوان السيرفر",text:$form.server).keyboardType(.URL).fieldDesign()}
            if [.provider,.xtream].contains(form.source) {
                HStack(spacing:7){TextField("اسم المستخدم",text:$form.username).textContentType(.username).fieldDesign()
                    HStack{if showPass{TextField("كلمة المرور",text:$form.password)}else{SecureField("كلمة المرور",text:$form.password)};Button{showPass.toggle()}label:{Image(systemName:showPass ? "eye.slash":"eye")}.accessibilityLabel("إظهار كلمة المرور")}.fieldDesign().frame(maxWidth:145)}
            }
            if form.source == .stalker {TextField("00:1A:79:00:00:00",text:$form.mac).fieldDesign()}
            HStack{Action(title:"إضافة عبر QR",icon:"qr",height:36){modal = .pair};if form.source == .m3u {Action(title:"اختيار ملف M3U",icon:"upload"){files=true}}}
            if !issue.isEmpty {Text(issue).foregroundStyle(.red).font(.footnote)}
            Action(title:app.checking ? "جارٍ تسجيل الدخول…":"دخول",selected:true){submit(form)}.disabled(app.checking)
            Action(title:"تجربة الواجهة دون اشتراك"){submit(.demo)}.accessibilityIdentifier("demo-login")
        }.padding(12).panel(20).buttonStyle(.plain)
        Action(title:"اشتراك في التطبيق"){modal = .contact}
    }.fileImporter(isPresented:$files,allowedContentTypes:[.item]){result in
        do {let file=try result.get();let granted=file.startAccessingSecurityScopedResource();defer{if granted{file.stopAccessingSecurityScopedResource()}}
            let name=UUID().uuidString+".m3u";try FileManager.default.copyItem(at:file,to:Disk.folder("playlists").appendingPathComponent(name));var a=form;a.localFile=name;submit(a)
        }catch{issue=error.localizedDescription}
    }}
}
extension View{func fieldDesign()->some View{autocorrectionDisabled().textInputAutocapitalization(.never).padding(.horizontal,12).frame(minHeight:43).panel(15)}}
struct HomeScreen:View{
    @EnvironmentObject var app:AppState
    @Binding var modal:Modal?
    let tools=["تحديث","حسابي","المفضلة","أريد مشاهدته","متابعة المشاهدة","آخر قناة","المضاف حديثًا","مقترحات محلية","دليل البرامج","ملفات المستخدمين","التنزيلات","التنبيهات"]
    var body:some View{CenterPage{Brand()
        HStack(spacing:9){ForEach(app.prefs.homeOrder.compactMap(Kind.init(rawValue:)),id:\.self){kind in
            Button{app.path.append(.catalog(kind))}label:{VStack(spacing:11){Art(name:kind.rawValue,size:62).foregroundStyle(app.color).shadow(color:app.color.opacity(0.32),radius:6);Text(LocalizedStringKey(kind.title)).brandFont(16,app.prefs.scale)}.frame(maxWidth:.infinity,minHeight:125).panel(22)}
            .accessibilityIdentifier("home-"+kind.rawValue)
        }}.environment(\.layoutDirection,.leftToRight).buttonStyle(.plain)
        ScrollView(.horizontal,showsIndicators:false){HStack(spacing:7){ForEach(tools,id:\.self){label in Button(LocalizedStringKey(label)){select(label)}.foregroundStyle(app.labelColor).frame(minWidth:90,minHeight:42).panel()}}}.padding(.vertical,4)
        Text(app.subscription?.source == .demo ? "وضع التجربة · مقاطع اختبار مملوكة، دون اشتراك حقيقي":"المحتوى من اشتراكك · اضغط مطولًا للمفضلة والترتيب والإخفاء").font(.footnote)
        if !app.accountInfo.isEmpty {Text(app.accountInfo).font(.footnote)}
    }}
    private func select(_ name:String){switch name{
        case "تحديث":Task{await app.refresh();app.note="تم تحديث القوائم."}
        case "حسابي":app.path.append(.account)
        case "ملفات المستخدمين":app.path.append(.profiles)
        case "التنبيهات":modal = .notifications
        case "المضاف حديثًا":app.path.append(.recent)
        case "مقترحات محلية":app.path.append(.recommended)
        case "دليل البرامج":app.path.append(.guide)
        case "آخر قناة":if let item=app.shelf.history.first(where:{$0.kind == .live}){app.play(item)}else{app.note="ما شاهدت قناة في هذا الملف حتى الآن."}
        default:app.path.append(.shelf(name))
    }}
}


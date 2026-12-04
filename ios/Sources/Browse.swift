import SwiftUI

struct CatalogScreen:View {
    @EnvironmentObject var app:AppState
    @AppStorage("abbeedo.groups") private var showCategories=true
    let kind:Kind
    @State var items:[Title]=[]
    @State var groups:[String]=[]
    @State var selected=""
    @State var query=""
    @State var sort=0
    @State var onlyFavorites=false
    @State var pageSize=60
    @State var issue=""
    @State var loading=true
    @State var year=""
    @State var rated=false
    var filtered:[Title] {
        let hidden=Set(app.shelf.hidden.map(\.id)), favorites=Set(app.shelf.favorites.map(\.id))
        var rows=items.filter{!hidden.contains($0.id) && (!app.prefs.parental || !$0.adult) && (!onlyFavorites || favorites.contains($0.id)) && (!showCategories || selected.isEmpty || selected==$0.group) && (year.isEmpty || year==$0.year) && (!rated || (Double($0.rating) ?? 0)>=7) && (query.isEmpty || ($0.name+" "+$0.cast).localizedCaseInsensitiveContains(query))}
        if sort==1 {rows.sort{$0.name.localizedStandardCompare($1.name) == .orderedAscending}}
        if sort==2 {rows.sort{$0.added>$1.added}}
        return rows
    }
    var body:some View {VStack(spacing:9){
        HStack{ForEach([Kind.movie,.live,.series]){k in Action(title:k.title,selected:kind==k){if k != kind {_ = app.path.popLast();app.path.append(.catalog(k))}}}}
        HStack{TextField("ابحث عن عنوان أو ممثل…",text:$query).fieldDesign()
            Menu{Picker("ترتيب المحتوى",selection:$sort){Text("ترتيب المصدر").tag(0);Text("الاسم").tag(1);Text("الأحدث").tag(2)}
                if kind != .live {Toggle("التقييم ٧ فأعلى",isOn:$rated);Picker("السنة",selection:$year){Text("كل السنوات").tag("");ForEach(Set(items.map(\.year)).filter{!$0.isEmpty}.sorted(by:>),id:\.self){Text($0).tag($0)}}}
            }label:{Art(name:"sort",size:21)}
            Button{onlyFavorites.toggle()}label:{Art(name:"heart",size:21).foregroundStyle(onlyFavorites ? app.color:Palette(app.prefs).muted)}.accessibilityLabel("المفضلة")
            Button{Task{await app.refresh()}}label:{Art(name:"refresh",size:20)}.accessibilityLabel("تحديث القائمة")}
        if loading {ProgressView("جارٍ تحميل القائمة…").padding();Spacer()}
        else if !issue.isEmpty {Text(LocalizedStringKey(issue));Action(title:"إعادة المحاولة"){Task{await load()}};Spacer()}
        else {let rows=filtered
            HStack(alignment:.top,spacing:8){if showCategories {ScrollView{LazyVStack(spacing:7){ForEach([""]+groups,id:\.self){g in Button(g.isEmpty ? "الكل":g){selected=g;pageSize=60}.font(.footnote).padding(.horizontal,3).frame(maxWidth:.infinity,minHeight:35).panel(12,selected:selected==g)}}}.frame(width:82)}
                ScrollView{LazyVStack(alignment:.leading,spacing:8){Text("\(selected.isEmpty ? kind.title:selected) · \(rows.count)").font(.caption)
                    if rows.isEmpty{Text("لا توجد عناصر تطابق هذا الاختيار.").padding(.vertical)}
                    LazyVGrid(columns:Array(repeating:GridItem(.flexible(),spacing:8),count:kind == .live ? 1:2),spacing:8){
                        ForEach(rows.prefix(pageSize)){item in Tile(item:item, queue:kind == .live ? rows:[])}
                    }
                    if rows.count>pageSize {Action(title:"عرض المزيد"){pageSize += 60}}
                }}
            }
        }
    }.task(id:app.refreshID){await load()}.onChange(of:query){_,_ in pageSize=60}}
    private func load()async{loading=true;issue=""
        do {let rows=try await app.library.catalog(kind,maxAge:app.prefs.refreshHours == 0 ? .infinity:app.prefs.refreshHours*3600);try Task.checkCancellation();items=rows;groups=Array(Set(rows.map(\.group).filter{!$0.isEmpty})).sorted()}
        catch {if !Task.isCancelled{issue=error.localizedDescription}}
        if !Task.isCancelled{loading=false}
    }
}
struct Tile:View {
    @EnvironmentObject var app:AppState
    let item:Title;var queue:[Title]=[]
    var body:some View {Button{if item.kind == .live || item.kind == .episode {app.play(item,queue:queue)}else{app.path.append(.details(item))}}label:{
        VStack(spacing:6){
            if let url=item.artwork,!app.prefs.saver {AsyncImage(url:url){image in image.resizable().scaledToFit()}placeholder:{Art(name:item.kind.rawValue,size:30)}.frame(height:item.kind == .live ? 32:100)}
            else {Art(name:item.kind == .episode ? "movie":item.kind.rawValue,size:item.kind == .live ? 26:42).foregroundStyle(app.color)}
            Text(item.name).lineLimit(2).brandFont(14,app.prefs.scale);if !item.group.isEmpty{Text(item.group).font(.caption2).foregroundStyle(Palette(app.prefs).muted)}
        }.padding(8).frame(maxWidth:.infinity,minHeight:item.kind == .live ? 74:110).panel()
    }.buttonStyle(.plain).contextMenu{
        Button("المفضلة"){app.toggle(item,\.favorites)};Button("أريد مشاهدته"){app.toggle(item,\.watchlist)};Button("إخفاء المحتوى"){app.toggle(item,\.hidden)}
        if item.kind == .movie || item.kind == .episode {Button("تنزيل للمشاهدة لاحقًا"){Task{do{try await app.download(item);app.note="اكتمل التنزيل."}catch{app.note=error.localizedDescription}}}}
    }}
}
struct DetailsScreen:View {
    @EnvironmentObject var app:AppState
    let item:Title
    @State private var detail:Title?
    @State private var episodes:[Title]=[]
    @State private var issue=""
    @State private var busy=true
    @State private var revision=0
    var body:some View{ScrollView{VStack(alignment:.leading,spacing:12){
        if let url=(detail ?? item).artwork,!app.prefs.saver {AsyncImage(url:url){img in img.resizable().scaledToFit()}placeholder:{ProgressView()}.frame(maxWidth:.infinity).frame(height:180)}
        Text((detail ?? item).name).brandFont(25,app.prefs.scale);Text([item.year,item.group,item.rating].filter{!$0.isEmpty}.joined(separator:" · ")).font(.caption)
        if !(detail ?? item).plot.isEmpty{Text((detail ?? item).plot)};if !(detail ?? item).cast.isEmpty{Text((detail ?? item).cast).font(.caption)}
        if item.kind != .series {Action(title:"تشغيل",icon:"movie",selected:true){app.play(item)}}
        else if let first=episodes.first {Action(title:"تشغيل الحلقة الأولى",selected:true){app.play(first,queue:episodes)}}
        HStack{Action(title:"المفضلة",icon:"heart",selected:app.shelf.favorites.contains(item)){app.toggle(item,\.favorites)};Action(title:"أريد مشاهدته",icon:"bookmark",selected:app.shelf.watchlist.contains(item)){app.toggle(item,\.watchlist)}}
        if busy{ProgressView()};if !issue.isEmpty{Text(LocalizedStringKey(issue));Button("إعادة المحاولة"){revision+=1}}
        let seasons=Array(Set(episodes.map(\.group))).sorted{$0.localizedStandardCompare($1) == .orderedAscending}
        ForEach(seasons,id:\.self){season in DisclosureGroup(season){ForEach(episodes.filter{$0.group==season}){ep in Button(ep.name){app.play(ep,queue:episodes)}.frame(maxWidth:.infinity,alignment:.leading).padding(8)}}.padding().panel()}
        if !busy,item.kind == .series,episodes.isEmpty,issue.isEmpty{Text("لا توجد حلقات متاحة.")}
    }.padding(12).panel()}.task(id:revision){busy=true;issue="";do{let data=try await app.library.details(item);detail=data.0;episodes=data.1}catch{issue=error.localizedDescription};busy=false}}
}
struct CollectionScreen:View {
    @EnvironmentObject var app:AppState
    let key:String
    var items:[Title]{switch key{case "المفضلة":return app.shelf.favorites;case "أريد مشاهدته":return app.shelf.watchlist;case "التنزيلات":return app.shelf.offline;case "المحتوى المخفي":return app.shelf.hidden;default:return app.shelf.history}}
    var body:some View{ScrollView{if items.isEmpty{Text("لا توجد عناصر في هذا الملف حتى الآن.").padding()}
        LazyVGrid(columns:[GridItem(.adaptive(minimum:140))],spacing:8){ForEach(items){item in VStack{
            if key=="المحتوى المخفي"{Text(item.name);Button("إلغاء الإخفاء"){app.toggle(item,\.hidden)}}else {Tile(item:item,queue:items);if key=="التنزيلات"{Button("حذف التنزيل"){app.removeDownload(item)}}}
        }}}
    }}
}
struct DiscoverScreen:View {
    @EnvironmentObject var app:AppState
    let recommended:Bool
    @State private var items:[Title]=[]
    @State private var message="جارٍ التحميل…"
    var body:some View{ScrollView{if items.isEmpty {Text(LocalizedStringKey(message)).padding()};LazyVGrid(columns:[GridItem(.adaptive(minimum:135))]){ForEach(items){Tile(item:$0)}}}.task{do{
        async let movies=app.library.catalog(.movie);async let series=app.library.catalog(.series)
        var all=try await (movies+series).filter(app.allowed)
        let groups=Set(app.shelf.history.map(\.group))
        if recommended {all.sort{(groups.contains($0.group) ? 1:0,Double($0.rating) ?? 0) > (groups.contains($1.group) ? 1:0,Double($1.rating) ?? 0)}}else{all.sort{$0.added>$1.added}}
        items=Array(all.prefix(100));message="لا توجد عناصر متاحة."
    }catch{message=error.localizedDescription}}}
}
struct GuideScreen:View {
    @EnvironmentObject var app:AppState
    @State var channels:[Title]=[]
    @State var selected:Title?
    @State var rows:[String]=[]
    @State var status="جارٍ التحميل…"
    var body:some View{ScrollView{VStack{Menu{ForEach(channels){v in Button(v.name){selected=v}}}label:{Text(selected?.name ?? "اختر قناة").padding().panel()};Text(LocalizedStringKey(status)).font(.caption)
        ForEach(Array(rows.enumerated()),id:\.offset){row in Text(row.element).padding(8).frame(maxWidth:.infinity,alignment:.leading).panel()}
    }}.task{do{channels=try await app.library.catalog(.live).filter(app.allowed);selected=channels.first;status=""}catch{status=error.localizedDescription}}
        .task(id:selected?.id){guard let selected else{return};do{rows=try await app.library.guide(selected);status=rows.isEmpty ? "لم يرسل المصدر جدول برامج لهذه القناة.":""}catch{rows=[];status=error.localizedDescription}}}
}


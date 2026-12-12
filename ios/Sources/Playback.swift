import SwiftUI
import AVKit
import MediaPlayer

struct SystemVideo:UIViewControllerRepresentable{
    let player:AVPlayer;let fill:Bool
    func makeUIViewController(context:Context)->AVPlayerViewController{
        let vc=AVPlayerViewController();vc.player=player;vc.showsPlaybackControls=true;vc.allowsPictureInPicturePlayback=true
        vc.canStartPictureInPictureAutomaticallyFromInline=true;return vc
    }
    func updateUIViewController(_ vc:AVPlayerViewController,context:Context){vc.videoGravity=fill ? .resizeAspectFill:.resizeAspect}
}
struct DecoderSurface:UIViewRepresentable{
    let bridge:VLCBridge
    func makeUIView(context:Context)->UIView{bridge.surface}
    func updateUIView(_ uiView:UIView,context:Context){}
}
@MainActor final class Playback:ObservableObject{
    let av=AVPlayer(),vlc=VLCBridge()
    @Published var useVLC=false
    @Published var running=false
    @Published var waiting=true
    @Published var ended=false
    @Published var elapsed=0.0
    @Published var length=0.0
    @Published var speed=1.0
    @Published var issue=""
    private(set) var currentURL:URL?
    private var options:[URL]=[],index=0,started=Date(),active=false,intended=true,attemptedVLC=false
    private var buffer=5.0,decoder="auto",resumePosition=0.0
    private var lastProgress=0.0, stalledAt=Date()
    private var endObserver:NSObjectProtocol?
    func begin(_ urls:[URL],prefs:Preferences,resume:Double) {
        stop();options=urls;index=0;buffer=prefs.buffer;decoder=prefs.decoder;resumePosition=resume
        elapsed=0;length=0;ended=false;issue="";intended=true;speed=1;active=true
        try? AVAudioSession.sharedInstance().setCategory(.playback,mode:.moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        openCandidate()
    }
    private func openCandidate(){
        guard options.indices.contains(index) else {issue="تعذّر تشغيل المصدر. تحقق من اتصالك وحالة الاشتراك.";waiting=false;active=false;return}
        let url=options[index];currentURL=url
        started=Date();stalledAt=started;lastProgress=0;waiting=true
        useVLC=decoder=="vlc" || (decoder != "av" && ["ts","mkv","avi","flv"].contains(url.pathExtension.lowercased()))
        attemptedVLC=useVLC
        if useVLC {vlc.load(url,buffer:buffer);return}
        let item=AVPlayerItem(url:url);item.preferredForwardBufferDuration=buffer
        if let endObserver {NotificationCenter.default.removeObserver(endObserver)}
        endObserver=NotificationCenter.default.addObserver(forName:.AVPlayerItemDidPlayToEndTime,object:item,queue:.main){[weak self] _ in Task{@MainActor in self?.ended=true}}
        av.replaceCurrentItem(with:item);av.play()
    }
    func tick(){
        guard active,!ended else{return}
        let now=Date()
        if useVLC {elapsed=vlc.elapsed;length=vlc.duration;running=vlc.active;ended=vlc.finished
            if vlc.failed {fallback();return}
        }else{let t=av.currentTime().seconds,d=av.currentItem?.duration.seconds ?? 0
            elapsed=t.isFinite ? max(0,t):0;length=d.isFinite ? max(0,d):0;running=av.timeControlStatus == .playing
            if av.currentItem?.status == .failed {fallback();return}
        }
        if resumePosition>0 && length>0 {let target=resumePosition;resumePosition=0;if target<length-2{seek(target)}}
        if abs(elapsed-lastProgress)>0.06{lastProgress=elapsed;stalledAt=now;waiting=false}
        else if running && elapsed>0 {waiting = now.timeIntervalSince(stalledAt)>2.4}
        else {waiting=intended && (!running || elapsed==0)}
        if !useVLC && av.timeControlStatus == .paused && av.currentItem?.status == .readyToPlay && elapsed>0 {
            intended=false;waiting=false
        }else if running {intended=true}
        if waiting && intended && now.timeIntervalSince(stalledAt)>18 {fallback()}
    }
    private func fallback(){
        av.pause();av.replaceCurrentItem(with:nil)
        if !attemptedVLC && decoder=="auto",let url=currentURL {
            useVLC=true;attemptedVLC=true;started=Date();stalledAt=started;vlc.load(url,buffer:buffer);return
        }
        if useVLC {vlc.stop()};index+=1;openCandidate()
    }
    func toggle(){if running || (waiting && intended) {pause()}else{intended=true;stalledAt=Date();if useVLC{vlc.resume()}else{av.playImmediately(atRate:Float(speed))}}}
    func pause(){intended=false;waiting=false;if useVLC{vlc.pause()}else{av.pause()}}
    func seek(_ seconds:Double){let t=max(0,length>0 ? min(length,seconds):seconds);if useVLC{vlc.seek(t)}else{av.seek(to:CMTime(seconds:t,preferredTimescale:600))}}
    func rate(_ v:Double){speed=v;if useVLC{vlc.setSpeed(v)}else if running{av.rate=Float(v)}}
    func stop(){active=false;if let endObserver {NotificationCenter.default.removeObserver(endObserver);self.endObserver=nil};av.pause();av.replaceCurrentItem(with:nil);if useVLC{vlc.stop()};running=false;waiting=false;currentURL=nil}
}
struct SystemShare:UIViewControllerRepresentable{
    let url:URL
    func makeUIViewController(context:Context)->UIActivityViewController{UIActivityViewController(activityItems:[url],applicationActivities:nil)}
    func updateUIViewController(_ vc:UIActivityViewController,context:Context){}
}
private enum PlayerSheet:String,Identifiable {case channels,options,social,share,guide;var id:Self{self}}
struct PlayerScreen:View {
    let launch:Playing
    @EnvironmentObject var app:AppState
    @StateObject var engine=Playback()
    @State private var current:Title
    @State private var previous:Title?
    @State private var revision=0
    @State private var search=""
    @State private var timerEnd:Date?
    @State private var shareMessage=""
    @State private var sharedItemID=""
    @State private var feedback=""
    @State private var room:WatchRoom?
    @State private var creating=false
    @State private var guide:[String]=[]
    @State private var sheet:PlayerSheet?
    @State private var full=false
    init(launch:Playing){self.launch=launch;_current=State(initialValue:launch.item)}
    var body:some View {ZStack{Color.black.ignoresSafeArea()
        VStack(spacing:6){
            if !full {HStack{
                Button{app.playing=nil}label:{Image(systemName:"chevron.forward").padding(8)}.accessibilityLabel("إغلاق المشغل")
                VStack(alignment:.leading){Text(current.name).lineLimit(1);Text(LocalizedStringKey(current.kind.title)).font(.caption).foregroundStyle(app.color)}
                Spacer();Button{sheet = .social}label:{Image(systemName:"person.2").padding(8)}.accessibilityLabel("شاهد معي")
                Button{app.toggle(current,\.favorites)}label:{Image(systemName:app.shelf.favorites.contains(where:{$0.id==current.id}) ? "heart.fill":"heart").padding(8)}.accessibilityLabel("المفضلة").accessibilityIdentifier("player-favorite")
            }.padding(.horizontal)}
            ZStack{
                if engine.useVLC {DecoderSurface(bridge:engine.vlc)}else{SystemVideo(player:engine.av,fill:app.prefs.aspect=="fill")}
                if engine.waiting {ProgressView("جارٍ تحميل البث…").padding().background(.black.opacity(0.65),in:RoundedRectangle(cornerRadius:14)).allowsHitTesting(false)}
                if !engine.issue.isEmpty || !feedback.isEmpty {VStack{Text(LocalizedStringKey(feedback.isEmpty ? engine.issue:feedback));Button("إعادة المحاولة"){revision+=1}}.padding().background(.black.opacity(0.88),in:RoundedRectangle(cornerRadius:16))}
            }.accessibilityIdentifier("native-video")
            if engine.elapsed>0 && engine.issue.isEmpty {Text(time(engine.elapsed)).font(.caption2).accessibilityIdentifier("decoded-video")}
            if engine.useVLC {HStack{Button{engine.toggle()}label:{Image(systemName:engine.running ? "pause.fill":"play.fill")};if engine.length>0{Slider(value:Binding(get:{min(engine.elapsed,engine.length)},set:{engine.seek($0)}),in:0...engine.length)};Text(time(engine.elapsed)).font(.caption)}.padding(.horizontal)}
            if !full {ScrollView(.horizontal,showsIndicators:false){HStack{
                if current.kind == .live {control("السابقة","backward.end"){change(-1)};control("التالية","forward.end"){change(1)};control("آخر قناة","clock"){if let previous{select(previous)}};control("قائمة القنوات","list.bullet"){sheet = .channels};control("دليل البرامج","calendar"){sheet = .guide}}
                else{control("إرجاع","gobackward"){engine.seek(engine.elapsed-app.prefs.seek)};control("تقديم","goforward"){engine.seek(engine.elapsed+app.prefs.seek)};if current.kind == .episode {control("التالية","forward.end"){change(1)}}}
                control("خيارات المشغل","slider.horizontal.3"){sheet = .options};control("ملء الشاشة","arrow.up.left.and.arrow.down.right"){full=true}
            }.padding(.horizontal,8)}}
            if full {Button("إنهاء ملء الشاشة"){full=false}.font(.caption)}
        }
    }.brandFont(15).foregroundStyle(.white).tint(app.color).preferredColorScheme(.dark)
        .task(id:"\(current.id)-\(revision)"){await start()}
        .task{var count=0;while !Task.isCancelled {do{try await Task.sleep(for:.milliseconds(500))}catch{return};engine.tick();count+=1
            if let end=timerEnd,Date()>=end{engine.pause();timerEnd=nil}
            if engine.ended,current.kind == .episode,app.prefs.autoNext,let i=launch.queue.firstIndex(where:{$0.id==current.id}),i+1<launch.queue.count{select(launch.queue[i+1])}
            if count%20==0{app.position(current,engine.elapsed)}
        }}
        .task(id:room?.id){guard let r=room else{return};while !Task.isCancelled {do{try await Task.sleep(for:.seconds(2));guard let loaded=engine.currentURL else{continue}
                let item=current
                var media:Object?
                if sharedItemID != item.id {
                    let source=try await shareURL(for:item,loaded:loaded)
                    media=["url":source.absoluteString,"kind":item.kind.rawValue,"title":item.name]
                }
                try await r.sync(position:engine.elapsed,duration:engine.length,playing:engine.running,rate:engine.speed,changedMedia:media)
                sharedItemID=item.id}catch{if !Task.isCancelled{shareMessage="انقطع اتصال جلسة المشاهدة المشتركة.";room=nil;await r.close()};return}}}
        .onDisappear{app.position(current,engine.elapsed);engine.stop();endRoom()}
        .sheet(item:$sheet){page in sheetBody(page).presentationDetents([.medium,.large])}
    }
    private func time(_ sec:Double)->String{String(format:"%02d:%02d",Int(sec)/60,Int(sec)%60)}
    private func control(_ label:String,_ icon:String,_ action:@escaping ()->Void)->some View{Button(action:action){Label(LocalizedStringKey(label),systemImage:icon).padding(10).panel(15)}.buttonStyle(.plain)}
    private func start()async{
        feedback="";engine.stop()
        do {let urls:[URL];if let offline=app.offlineURL(current){urls=[offline]}else{urls=try await app.library.streams(current)}
            try Task.checkCancellation();engine.begin(urls,prefs:app.prefs,resume:app.shelf.positions[current.id] ?? 0)
        }catch{if !Task.isCancelled{feedback=error.localizedDescription}}
    }
    private func select(_ item:Title){guard current.id != item.id else{return};app.position(current,engine.elapsed);engine.stop();previous=current;current=item;app.record(item);sheet=nil}
    private func change(_ amount:Int){guard !launch.queue.isEmpty,let index=launch.queue.firstIndex(where:{$0.id==current.id}) else{return};let n=launch.queue.count;select(launch.queue[(index+amount+n)%n])}
    private func endRoom(){let old=room;room=nil;sharedItemID="";if let old{Task{await old.close()}}}
    @ViewBuilder private func sheetBody(_ page:PlayerSheet)->some View{
        switch page{
        case .channels:VStack{TextField("ابحث عن قناة أو رقمها",text:$search).textFieldStyle(.roundedBorder);List(Array(launch.queue.enumerated()).filter{search.isEmpty || $0.element.name.localizedCaseInsensitiveContains(search) || String($0.offset+1)==search},id:\.element.id){row in Button("\(row.offset+1) · \(row.element.name)"){select(row.element)}}}.padding()
        case .guide:List{Text("دليل البرامج");if guide.isEmpty {Text("لم يرسل المصدر جدول برامج.")};ForEach(Array(guide.enumerated()),id:\.offset){Text($0.element)}}.task{do{guide=try await app.library.guide(current)}catch{guide=[error.localizedDescription]}}
        case .options:Form{Picker("سرعة التشغيل",selection:Binding(get:{engine.speed},set:{engine.rate($0)})){ForEach([0.5,1,1.25,1.5,2.0],id:\.self){Text("\($0,specifier:"%.2g")×").tag($0)}}.disabled(current.kind == .live)
            Picker("أبعاد الصورة",selection:$app.prefs.aspect){Text("احتواء").tag("fit");Text("ملء").tag("fill")}
            Menu("مؤقت النوم"){Button("إلغاء المؤقت"){timerEnd=nil};ForEach([15,30,45,60,90],id:\.self){m in Button("\(m) دقيقة"){timerEnd=Date().addingTimeInterval(Double(m)*60)}}}
            if engine.useVLC {Menu("مسار الصوت"){ForEach(Array(engine.vlc.audioNames.enumerated()),id:\.offset){o in Button(o.element){engine.vlc.chooseAudio(o.offset)}}}
                Menu("الترجمة"){ForEach(Array(engine.vlc.subtitleNames.enumerated()),id:\.offset){o in Button(o.element){engine.vlc.chooseSubtitle(o.offset)}}}}
            else {Text("خيارات الصوت والترجمة وصورة داخل صورة متاحة في عناصر تحكم مشغّل الآيفون عندما يدعمها المصدر.").font(.footnote)}
        }
        case .social:VStack(spacing:16){Text("شاهد معي").brandFont(23)
            if let room {ShareLink(item:room.invitation){Label("مشاركة دعوة مع صديق",systemImage:"square.and.arrow.up")};Button("إنهاء الجلسة"){endRoom()}}
            else {Text("شارك رابطًا خاصًا لمشاهدة هذا المحتوى مع صديق.").font(.footnote);Button(creating ? "جارٍ إنشاء الدعوة…":"إنشاء دعوة مشاهدة"){Task{await invite()}}.disabled(creating)}
            if !shareMessage.isEmpty{Text(LocalizedStringKey(shareMessage)).font(.footnote)}
        }.padding()
        case .share:if let room{SystemShare(url:room.invitation)}
        }
    }
    private func shareURL(for item:Title,loaded:URL)async throws -> URL{
        guard loaded.isFileURL else{return loaded}
        if app.subscription?.source == .demo {return Site.root.appendingPathComponent("watch-demo.mp4")}
        guard let remote=try await app.library.streams(item).first,!remote.isFileURL else{throw Problem.message("هذا الملف المحلي لا يملك رابط مشاركة.")}
        return remote
    }
    private func invite() async {guard let url=engine.currentURL else{shareMessage="افتح المحتوى أولًا.";return};creating=true;shareMessage="";defer{creating=false}
        do{let source=try await shareURL(for:current,loaded:url)
            let r=try await WatchRoom.open(current,url:source,position:engine.elapsed,playing:engine.running,rate:engine.speed)
            guard app.playing != nil,engine.currentURL==url else{await r.close();return};sharedItemID=current.id;room=r
        }catch{shareMessage=error.localizedDescription}
    }
}


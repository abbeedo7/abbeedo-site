import SwiftUI
import AVFoundation

struct PairScreen: View {
    @EnvironmentObject private var app: AppState
    @Environment(\.dismiss) private var dismiss
    @State private var ticket: PairTicket?
    @State private var image: UIImage?
    @State private var message = ""
    @State private var paper = ""
    @State private var showPaste = false
    @State private var showScanner = false
    @State private var signingIn = false
    @State private var attempt: Task<Void, Never>?

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                Text("إضافة عبر QR").brandFont(24)
                if let ticket, let image {
                    Image(uiImage: image).interpolation(.none).resizable().scaledToFit()
                        .padding(18).background(.white).clipShape(RoundedRectangle(cornerRadius:16))
                        .frame(maxWidth:260).accessibilityLabel("جاهز للربط").accessibilityIdentifier("pair-qr")
                    Text("افتح الرابط على الجهاز الآخر ثم أرسل الاشتراك. إذا طلب منك رمز تأكيد، امسحه هنا.")
                        .multilineTextAlignment(.center)
                    ShareLink(item:ticket.url) { Label("مشاركة رابط الربط", systemImage:"square.and.arrow.up") }
                    Button("مسح رمز التأكيد") { showScanner = true }.buttonStyle(.borderedProminent)
                    Button("لصق رمز التأكيد") { showPaste.toggle() }
                    if showPaste {
                        TextField("أدخل رمز التأكيد", text:$paper).fieldDesign().accessibilityIdentifier("pair-response")
                        Button("تأكيد") { accept(paper) }.disabled(paper.isEmpty)
                    }
                }
                if signingIn { ProgressView() }
                if !message.isEmpty { Text(LocalizedStringKey(message)).font(.footnote) }
                Button("إنشاء رمز جديد") { renew() }.disabled(signingIn)
                Button("إغلاق") { dismiss() }
            }.padding(20)
        }
        .onAppear { if ticket == nil { renew() } }
        .task(id:ticket?.id) {
            guard let session = ticket else { return }
            var registered = false
            do {
                try await session.register()
                registered = true
                while !Task.isCancelled && Date() < session.until {
                    if !signingIn, let sub = try await session.poll() {
                        try Task.checkCancellation()
                        signIn(sub, session:session)
                        break
                    }
                    try await Task.sleep(for:.seconds(2))
                }
            } catch { /* Optical transfer remains available. */ }
            if registered && Task.isCancelled { await Task.detached { await session.close() }.value }
        }
        .task(id:ticket?.url) {
            guard let session = ticket else { return }
            do { try await Task.sleep(for:.seconds(max(0,session.until.timeIntervalSinceNow))) } catch { return }
            guard ticket?.id == session.id else { return }
            ticket = nil; image = nil; paper = ""; showScanner = false
            message = "انتهت جلسة الربط. أنشئ رمزًا جديدًا."
        }
        .onDisappear { attempt?.cancel(); if let ticket { Task { await ticket.close() } } }
        .sheet(isPresented:$showScanner) {
            VStack(spacing:12) {
                Text("وجّه الكاميرا نحو رمز التأكيد الظاهر على الجهاز الآخر.")
                ConfirmationCamera { code in
                    showScanner = false
                    if let code { accept(code) }
                    else { showPaste = true; message = "اسمح باستخدام الكاميرا من إعدادات الآيفون، أو الصق رمز التأكيد." }
                }
                Button("إغلاق") { showScanner = false }
            }.padding()
        }
    }
    private func renew() {
        if let old = ticket { Task { await old.close() } }
        do {
            let next = try PairTicket.create()
            ticket = next; image = next.qr; message = ""; paper = ""; showPaste = false
        } catch { message = error.localizedDescription }
    }
    private func accept(_ code: String) {
        guard let ticket else { return }
        do { signIn(try ticket.confirmation(code), session:ticket) }
        catch { message = "رمز التأكيد غير صالح لهذه الجلسة." }
    }
    private func signIn(_ sub: Subscription, session: PairTicket) {
        guard !signingIn, ticket?.id == session.id, Date() < session.until else { return }
        signingIn = true
        attempt = Task { @MainActor in
            defer { signingIn = false }
            do {
                try await app.signIn(sub, remember:true)
                guard !Task.isCancelled else { return }
                Task { try? await session.acknowledge(); await session.close() }
                dismiss()
            } catch { if !Task.isCancelled { message = error.localizedDescription } }
        }
    }
}

private struct ConfirmationCamera: UIViewControllerRepresentable {
    let receive: (String?) -> Void
    func makeUIViewController(context: Context) -> Reader { Reader(receive) }
    func updateUIViewController(_ controller: Reader, context: Context) {}
    static func dismantleUIViewController(_ controller: Reader, coordinator: ()) { controller.stop() }

    final class Reader: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
        private let capture = AVCaptureSession()
        private let queue = DispatchQueue(label:"com.abbeedo.confirmation-camera")
        private var preview: AVCaptureVideoPreviewLayer?
        private var receive: ((String?) -> Void)?
        init(_ receive: @escaping (String?) -> Void) { self.receive = receive; super.init(nibName:nil,bundle:nil) }
        required init?(coder:NSCoder) { nil }
        override func viewDidLoad() {
            super.viewDidLoad()
            let layer = AVCaptureVideoPreviewLayer(session:capture)
            layer.videoGravity = .resizeAspectFill; preview = layer; view.layer.addSublayer(layer)
            Task {
                guard await AVCaptureDevice.requestAccess(for:.video), receive != nil else { finish(nil); return }
                guard let camera = AVCaptureDevice.default(for:.video), let input = try? AVCaptureDeviceInput(device:camera) else { finish(nil); return }
                let output = AVCaptureMetadataOutput()
                guard capture.canAddInput(input) else { finish(nil); return }
                capture.addInput(input)
                guard capture.canAddOutput(output) else { finish(nil); return }
                capture.addOutput(output); output.setMetadataObjectsDelegate(self, queue:.main)
                guard output.availableMetadataObjectTypes.contains(.qr) else { finish(nil); return }
                output.metadataObjectTypes = [.qr]
                let session = capture
                queue.async { session.startRunning() }
            }
        }
        override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); preview?.frame = view.bounds }
        func stop() { receive = nil; let session = capture; queue.async { session.stopRunning() } }
        private func finish(_ value:String?) { let callback = receive; stop(); callback?(value) }
        func metadataOutput(_ output:AVCaptureMetadataOutput, didOutput metadataObjects:[AVMetadataObject], from connection:AVCaptureConnection) {
            if let text = (metadataObjects.first as? AVMetadataMachineReadableCodeObject)?.stringValue { finish(text) }
        }
    }
}

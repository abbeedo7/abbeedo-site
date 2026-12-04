import SwiftUI

// Timing, slice offsets and colors match the website's glitch.js.
struct BrandGlitch: View {
    @EnvironmentObject private var app: AppState
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase
    @State private var burst: Date?
    @State private var activation = 0
    let visible: Bool
    private var enabled: Bool {
        visible && phase == .active && app.playing == nil && !app.locked && !reduceMotion &&
            !app.prefs.reduced && app.prefs.motion != "off"
    }
    var body: some View {
        ZStack {
            Image("brand").resizable().scaledToFit()
            if let burst, enabled {
                TimelineView(.animation(minimumInterval:1/60)) { tick in
                    GlitchFrame(elapsed:max(0,tick.date.timeIntervalSince(burst)))
                }
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { if enabled && burst == nil { activation += 1 } }
        .task(id:enabled ? activation : -1) {
            burst = nil
            guard enabled else { return }
            do {
                if activation == 0 { try await Task.sleep(for:.milliseconds(180)) }
                while !Task.isCancelled {
                    burst = .now
                    try await Task.sleep(for:.milliseconds(300))
                    burst = nil
                    try await Task.sleep(for:.milliseconds(9700))
                }
            } catch { }
        }
        .accessibilityHidden(true)
    }
}

struct GlitchFrame: View {
    let elapsed: TimeInterval
    var body: some View {
        Canvas { context, size in

            guard elapsed < 0.3 else { return }
            let strength = CGFloat(sin(.pi * elapsed / 0.3))
            let fringe = max(1.5,size.width * 0.04) * strength
            let rect = CGRect(origin:.zero,size:size)
            let height = size.height / 11
            let frame = Int(elapsed / 0.034)
            let layers: [(Color, CGFloat, Double)] = [
                (Color(hex:"#ff164d"), fringe, 0.66),
                (Color(hex:"#00edda"), -fringe, 0.68),
                (.white, 0, 0.5)
            ]
            for row in 0..<11 {
                let seed = (frame * 17 + row * 13) & 31
                let shift = CGFloat(seed % 9 - 4) * size.width * 0.016 * strength
                var slice = context
                slice.clip(to:Path(CGRect(x:0,y:CGFloat(row)*height,width:size.width,height:height+0.5)))
                for (color, offset, alpha) in layers {
                    var mask = slice.resolve(Image("brand").renderingMode(.template))
                    mask.shading = .color(color)
                    slice.opacity = alpha * Double(strength)
                    slice.draw(mask,in:rect.offsetBy(dx:shift+offset,dy:0))
                }
            }
        }
    }
}

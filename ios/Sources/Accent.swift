import SwiftUI

private struct RGB {
    let r: Double, g: Double, b: Double
    init(_ r: Double, _ g: Double, _ b: Double) {self.r=r;self.g=g;self.b=b}
    init(_ hex: String) {
        let n = Int(hex.trimmingCharacters(in: CharacterSet(charactersIn:"#")),radix:16) ?? 0xff242d
        self.init(Double((n>>16)&255),Double((n>>8)&255),Double(n&255))
    }
    func mix(_ other: RGB, amount: Double) -> RGB {
        func blend(_ a:Double,_ b:Double) -> Double { (a*(1-amount)+b*amount).rounded() }
        return RGB(blend(r,other.r),blend(g,other.g),blend(b,other.b))
    }
    var luminance:Double {
        func linear(_ byte:Double)->Double {let v=byte/255;return v<=0.04045 ? v/12.92:pow((v+0.055)/1.055,2.4)}
        return 0.2126*linear(r)+0.7152*linear(g)+0.0722*linear(b)
    }
    var color:Color { Color(red:r/255,green:g/255,blue:b/255) }
}
extension AppState {
    var labelColor:Color {
        let palette=Palette(prefs),raw=RGB(prefs.accent),bg=RGB(palette.bg.hex),card=RGB(palette.panel.hex)
        let green=bg.mix(RGB("#104931"),amount:0.4)
        let surfaces=[bg,card,bg.mix(raw,amount:0.27),green,green.mix(raw,amount:0.27),card.mix(raw,amount:0.22)].map(\.luminance)
        func worst(_ c:RGB)->Double {surfaces.map{(max($0,c.luminance)+0.05)/(min($0,c.luminance)+0.05)}.min() ?? 1}
        guard worst(raw)<4.6 else{return raw.color}
        let black=RGB(0,0,0),white=RGB(255,255,255),target=worst(black)>=worst(white) ? black:white
        var low=0.0,high=1.0
        for _ in 0..<16 {let middle=(low+high)/2;if worst(raw.mix(target,amount:middle))>=4.6 {high=middle}else{low=middle}}
        return raw.mix(target,amount:high).color
    }
}

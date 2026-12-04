import SwiftUI

enum AppLanguage {
    static let ids: [String] = {
        let ids = Bundle.main.localizations.filter { $0 != "Base" && $0 != "ar" && $0 != "en" }
        return ["ar","en"] + ids.sorted { nativeName($0).localizedStandardCompare(nativeName($1)) == .orderedAscending }
    }()
    static func nativeName(_ id: String) -> String {
        Locale(identifier:id).localizedString(forIdentifier:id) ?? Locale(identifier:"en").localizedString(forIdentifier:id) ?? id
    }
    static func direction(_ id: String) -> LayoutDirection {
        Locale.Language(identifier:id).characterDirection == .rightToLeft ? .rightToLeft : .leftToRight
    }
}

struct LanguageList: View {
    let selected: String
    let select: (String) -> Void
    @State private var query = ""
    @Environment(\.locale) private var locale
    private var matches: [String] {
        let term = query.trimmingCharacters(in:.whitespacesAndNewlines)
        if term.isEmpty { return AppLanguage.ids }
        return AppLanguage.ids.filter { id in
            [id,AppLanguage.nativeName(id),locale.localizedString(forIdentifier:id) ?? "",Locale(identifier:"en").localizedString(forIdentifier:id) ?? ""]
                .contains { $0.localizedStandardContains(term) }
        }
    }
    var body: some View {
        VStack(spacing:8) {
            TextField("ابحث عن لغة",text:$query).textFieldStyle(.roundedBorder)
                .autocorrectionDisabled().textInputAutocapitalization(.never).accessibilityIdentifier("language-search")
            ScrollView {
                LazyVStack(spacing:0) {
                    ForEach(matches,id:\.self) { id in
                        Button { select(id) } label: {
                            HStack {
                                Text(verbatim:AppLanguage.nativeName(id)); Spacer()
                                if selected == id { Image(systemName:"checkmark") }
                            }.padding(.horizontal,6).frame(minHeight:44).contentShape(Rectangle())
                        }.buttonStyle(.plain).accessibilityIdentifier("language-"+id)
                        Divider()
                    }
                }
            }.scrollDismissesKeyboard(.immediately)
        }
    }
}

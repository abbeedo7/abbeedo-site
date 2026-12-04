import Foundation

@main enum ProviderCheck {
    static func main() async throws {
        let base = "http://127.0.0.1:" + CommandLine.arguments[1]
        let service = Library(Subscription(source: .xtream, server: base, username: "a/b", password: "p&+%"))
        _ = try await service.login()
        let live = try await service.catalog(.live)
        let movies = try await service.catalog(.movie)
        let series = try await service.catalog(.series)
        guard live.first?.group == "Sport", let channel = live.first, let movie = movies.first, let show = series.first else {
            throw Problem.message("Catalog fixture mismatch")
        }
        let streams = try await service.streams(channel)
        let movieURLs = try await service.streams(movie)
        let (detail, episodes) = try await service.details(show)
        let guide = try await service.guide(channel)
        guard streams.map(\.pathExtension) == ["m3u8", "ts"],
              streams[0].absoluteString.contains("/a%2Fb/p%26%2B%25/8."),
              movieURLs.first?.pathExtension == "mkv", detail.plot == "Fixture story",
              let episode = episodes.first, episode.key == "92", guide.first?.contains("Guide") == true else {
            throw Problem.message("Playback URL, episode or guide mismatch")
        }
        let episodeURLs = try await service.streams(episode)
        guard episodeURLs.first?.path.contains("/series/") == true else { throw Problem.message("Episode path mismatch") }
        let playlist = Library(Subscription(source:.m3u,server:base+"/playlist.m3u"))
        _ = try await playlist.login()
        let playlistLive = try await playlist.catalog(.live), playlistMovies = try await playlist.catalog(.movie)
        guard playlistLive.first?.name == "Test TV", playlistMovies.first?.location?.path == "/movie/file.mp4" else {
            throw Problem.message("M3U fixture mismatch")
        }
        do {
            _ = try await Library(Subscription(source:.xtream,server:base,username:"invalid",password:"invalid")).login()
        } catch {
            print("PASS: login and rejection, three catalogs, HLS/TS, movie, episode, EPG, M3U, credential encoding.")
            return
        }
        throw Problem.message("Invalid fixture subscription accepted")
    }
}

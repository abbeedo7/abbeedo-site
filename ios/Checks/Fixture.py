"""Local Xtream and M3U fixtures for the native provider integration check."""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path == '/playlist.m3u':
            content = '#EXTM3U\n#EXTINF:-1 group-title="Sport",Test TV\n/live/index.m3u8\n#EXTINF:-1,Test movie\n/movie/file.mp4\n'.encode()
        elif url.path == '/player_api.php':
            params = parse_qs(url.query)
            valid = params.get('username') == ['a/b'] and params.get('password') == ['p&+%']
            endpoints = {
                '': {'user_info': {'auth': int(valid), 'status': 'Active' if valid else 'Disabled'}},
                'get_live_categories': [{'category_id': '2', 'category_name': 'Sport'}],
                'get_vod_categories': [], 'get_series_categories': [],
                'get_live_streams': [{'stream_id': 8, 'name': 'Live fixture', 'category_id': '2'}],
                'get_vod_streams': [{'stream_id': 12, 'name': 'Movie fixture', 'container_extension': 'mkv'}],
                'get_series': [{'series_id': 15, 'name': 'Series fixture'}],
                'get_series_info': {'info': {'plot': 'Fixture story'}, 'episodes': {'1': [{'id': '92','title':'Episode 1','container_extension':'mp4'}]}},
                'get_short_epg': {'epg_listings': [{'title':'R3VpZGU=','start':'18:00'}]}
            }
            content = json.dumps(endpoints[params.get('action', [''])[0]]).encode()
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Length', str(len(content)))
        self.end_headers()
        self.wfile.write(content)


server = ThreadingHTTPServer(('127.0.0.1', 0), Fixture)
Path(sys.argv[1]).write_text(str(server.server_port))
server.serve_forever()

"""Read-only external smoke checks; no credentials, business writes or AI requests."""
import argparse
from html.parser import HTMLParser
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


def request(url):
    try:
        with urlopen(Request(url, headers={'User-Agent': 'SmartCampus-public-smoke/1'}), timeout=15) as result:
            return result.status, result.headers, result.read(512_000)
    except HTTPError as error:
        return error.code, error.headers, b''


class EntryParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.backend_modes = []
        self.app_script = False

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == 'meta' and attributes.get('name') == 'smartcampus-backend':
            self.backend_modes.append(attributes.get('content'))
        if tag == 'script' and attributes.get('src') in ('app.js', './app.js', '/app.js'):
            self.app_script = True


def formal_entry(headers, body):
    """Check markup, not an app.js string/comment that a static Mock entry has too."""
    if headers.get('Content-Type', '').split(';', 1)[0].strip().lower() != 'text/html':
        return False
    try:
        parser = EntryParser()
        parser.feed(body.decode('utf-8'))
    except (UnicodeError, ValueError):
        return False
    return parser.backend_modes == ['auth'] and parser.app_script


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='https://sc.afyer.cn')
    parser.add_argument('--allow-local-http', action='store_true')
    args = parser.parse_args()
    base = args.url.rstrip('/')
    parsed = urlparse(base)
    local_http = args.allow_local_http and parsed.scheme == 'http' and parsed.hostname in ('127.0.0.1', 'localhost')
    if parsed.username or parsed.password or parsed.path not in ('', '/') or parsed.query or parsed.fragment or (parsed.scheme != 'https' and not local_http):
        raise SystemExit('Use a root HTTPS URL (or explicitly allowed loopback HTTP)')
    checks = [('/', 200), ('/index.html', 200), ('/app.js', 200), ('/api/auth/session', 401), ('/api/booking-resources', 401),
              ('/.git/config', 404), ('/backend/config.local.yml', 404), ('/deploy/config/auth.example.yml', 404),
              ('/uploads/avatars/', 404), ('/backups/', 404)]
    failed = 0
    entries = {}
    try:
        for path, expected in checks:
            status, headers, body = request(base + path)
            ok = status == expected
            if path in ('/', '/index.html'):
                ok = ok and formal_entry(headers, body)
                entries[path] = body
            if parsed.scheme == 'https' and path in ('/', '/index.html'):
                ok = ok and headers.get('Strict-Transport-Security') is not None
            failed += int(not ok)
            print(f'{"PASS" if ok else "FAIL"} {path}: {status}')
    except (URLError, TimeoutError, OSError):
        raise SystemExit('Public transport/TLS check failed; no business requests were sent') from None
    consistent = entries.get('/') == entries.get('/index.html')
    failed += int(not consistent)
    print(f'{"PASS" if consistent else "FAIL"} HTML entry consistency')
    if failed:
        raise SystemExit(f'{failed} public checks failed')
    print('Public read-only smoke passed; authenticated journeys and restart/restore checks remain separate')


if __name__ == '__main__':
    main()

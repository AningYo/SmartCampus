"""Cloud entry regressions using synthetic responses; no network or credentials."""
from contextlib import redirect_stdout
import importlib.util
from io import StringIO
from pathlib import Path
import re
import unittest
from unittest.mock import patch


ROOT = Path(__file__).parents[1]
SPEC = importlib.util.spec_from_file_location('smoke_public', ROOT / 'scripts/smoke_public.py')
smoke = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(smoke)
HEADERS = {'Content-Type': 'text/html; charset=utf-8', 'Strict-Transport-Security': 'max-age=86400'}
HTML = b'<html><head><meta name="smartcampus-backend" content="auth"><script type="module" src="app.js"></script></head></html>'


class PublicEntryTests(unittest.TestCase):
    def test_entry_requires_real_unique_auth_marker_and_app_script(self):
        self.assertTrue(smoke.formal_entry(HEADERS, HTML))
        static_mock = HTML.replace(b'<meta name="smartcampus-backend" content="auth">', b'')
        comment_only = static_mock.replace(b'<head>', b'<head><!-- <meta name="smartcampus-backend" content="auth"> -->')
        for invalid in (static_mock, comment_only, HTML.replace(b'content="auth"', b'content="mock"'),
                        HTML.replace(b'<head>', b'<head><meta name="smartcampus-backend" content="mock">'),
                        HTML.replace(b'<script type="module" src="app.js"></script>', b'app.js')):
            with self.subTest(body=invalid):
                self.assertFalse(smoke.formal_entry(HEADERS, invalid))
        self.assertFalse(smoke.formal_entry({'Content-Type': 'application/json'}, HTML))

    def run_smoke(self, root=HTML, index=HTML, index_headers=HEADERS):
        paths = []

        def response(url):
            path = url.removeprefix('https://sc.afyer.cn')
            paths.append(path)
            if path == '/':
                return 200, HEADERS, root
            if path == '/index.html':
                return 200, index_headers, index
            if path == '/app.js':
                return 200, {}, b'synthetic app module'
            if path.startswith('/api/'):
                return 401, {}, b''
            return 404, {}, b''

        output = StringIO()
        with patch.object(smoke, 'request', side_effect=response), patch('sys.argv', ['smoke_public']), redirect_stdout(output):
            smoke.main()
        self.assertEqual(paths[:2], ['/', '/index.html'])
        self.assertTrue(all('?' not in path for path in paths))
        return output.getvalue()

    def test_both_default_entries_checked_without_pilot_override(self):
        self.assertIn('PASS HTML entry consistency', self.run_smoke())

    def test_old_static_mock_entry_cannot_false_pass(self):
        with self.assertRaisesRegex(SystemExit, 'public checks failed'):
            self.run_smoke(index=HTML.replace(b'content="auth"', b'content="mock"'))

    def test_entry_content_mismatch_fails_even_if_both_are_auth(self):
        with self.assertRaisesRegex(SystemExit, 'public checks failed'):
            self.run_smoke(index=HTML.replace(b'</html>', b'<p>different release</p></html>'))

    def test_both_https_entries_require_hsts(self):
        with self.assertRaisesRegex(SystemExit, 'public checks failed'):
            self.run_smoke(index_headers={'Content-Type': 'text/html'})

    def test_nginx_exact_entries_use_api_protection_and_keep_static_private_boundary(self):
        config = (ROOT / 'nginx/sc.afyer.cn.conf').read_text(encoding='utf-8')
        api = re.search(r'location \^~ /api/ \{([^{}]+)\}', config).group(1)
        protected_directives = [line.strip() for line in api.splitlines()
                                if line.strip().startswith(('proxy_',))]
        for path in ('/', '/index.html'):
            block = re.search(r'location = ' + re.escape(path) + r' \{([^{}]+)\}', config).group(1)
            for directive in protected_directives:
                self.assertIn(directive, block)
            self.assertNotIn('try_files', block)
        self.assertIn('try_files $uri $uri/ =404;', config)
        self.assertIn('location ~ (^|/)\\. {\n        return 404;', config)
        self.assertIn('location ~ ^/(backend|deploy|docs|uploads|backups|config|\\.runtime)(/|$)', config)


if __name__ == '__main__':
    unittest.main()

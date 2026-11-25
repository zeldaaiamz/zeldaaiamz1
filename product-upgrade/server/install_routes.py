#!/usr/bin/env python3
"""Idempotently patch /opt/sif-root-finder/cloud_server.py to add product-upgrade routes only."""
from pathlib import Path
import sys

TARGET = Path(sys.argv[1] if len(sys.argv) > 1 else '/opt/sif-root-finder/cloud_server.py')
MARKER = 'product-upgrade routes'

GET_SNIPPET = '''
        # product-upgrade routes
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path.startswith('/api/product-upgrade/'):
            self._handle_product_upgrade('GET', parsed)
            return
'''

POST_SNIPPET = '''
        # product-upgrade routes
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path.startswith('/api/product-upgrade/'):
            if not self.authorized():
                self.reply(401, {'error': '请先登录选品工具'})
                return
            try:
                length = int(self.headers.get('Content-Length', 0))
                if not 0 < length <= 200000:
                    raise ValueError()
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise ValueError()
            except ValueError:
                self.reply(400, {'error': '请求格式不对'})
                return
            self._handle_product_upgrade('POST', parsed, body)
            return
'''

METHOD = '''
    def _handle_product_upgrade(self, method, parsed, body=None):
        # product-upgrade routes
        if method == 'GET' and not self.authorized():
            self.reply(401, {'error': '请先登录选品工具'})
            return
        import product_upgrade as pu
        query = urllib.parse.parse_qs(parsed.query)
        deps = pu.live_deps(lambda _h: {'id': 'ok'})
        try:
            status, payload = pu.dispatch(method, parsed.path, dict(self.headers), query, body, deps)
        except Exception:
            log.exception('product-upgrade %s failed', parsed.path)
            self.reply(500, {'error': '产品升级服务暂时不可用'})
            return
        self.reply(status, payload)
'''

def main():
    text = TARGET.read_text()
    if MARKER in text and 'def _handle_product_upgrade' in text:
        print('already patched')
        return 0
    if 'import urllib.parse' not in text and 'urllib.parse' not in text:
        text = text.replace('import urllib.request', 'import urllib.parse\nimport urllib.request')
    # origins: allow local preview of the static site against this API
    if "http://127.0.0.1:8777" not in text:
        text = text.replace(
            "ORIGINS = {'https://zeldaaiamz.github.io', 'https://47.98.137.124'}",
            "ORIGINS = {'https://zeldaaiamz.github.io', 'https://47.98.137.124', 'http://127.0.0.1:8777', 'http://localhost:8777'}",
        )
    needle_get = '    def do_GET(self):\n'
    if needle_get not in text:
        raise SystemExit('do_GET not found')
    text = text.replace(needle_get, needle_get + GET_SNIPPET, 1)
    needle_post = '    def do_POST(self):\n'
    # insert at start of do_POST after origin check if present; safer: right after def line, origin check should run first.
    # Keep origin check first: find it and insert after that return block.
    origin_block_end = "            return\n        if self.path == '/api/category-check'"
    if origin_block_end in text:
        text = text.replace(origin_block_end, "            return\n" + POST_SNIPPET + "        if self.path == '/api/category-check'", 1)
    else:
        text = text.replace(needle_post, needle_post + POST_SNIPPET, 1)
    # append method before last line of class or before def do_OPTIONS if needed — add before `def do_OPTIONS`? After authorized is fine, end of class.
    if 'def _handle_product_upgrade' not in text:
        # insert before `def do_OPTIONS` if exists, else end of file
        if '    def do_OPTIONS(self):' in text:
            text = text.replace('    def do_OPTIONS(self):', METHOD + '\n    def do_OPTIONS(self):', 1)
        else:
            text += '\n' + METHOD
    TARGET.write_text(text)
    print('patched', TARGET)
    return 0

if __name__ == '__main__':
    raise SystemExit(main())

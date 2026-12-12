"""Serve the built distribution under a subpath, disconnect the browser, and exercise Layer 0."""
import functools
import http.server
import json
import threading
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

class SubpathServer(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
    def translate_path(self, path):
        from urllib.parse import urlsplit
        request = urlsplit(path).path
        if not request.startswith('/bench/'): return str(ROOT / 'dist' / '.missing')
        return super().translate_path(request[len('/bench'):])

def main():
    serve = functools.partial(SubpathServer, directory=str(ROOT / 'dist'))
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), serve)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f'http://127.0.0.1:{server.server_port}/bench/'
    try:
        with sync_playwright() as pw, TemporaryDirectory() as tmp:
            browser = pw.chromium.launch()
            ctx = browser.new_context(accept_downloads=True, reduced_motion='reduce')
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.add_init_script("localStorage.setItem('vibelens.guide.v2','done')")
            page.goto(url)
            page.evaluate('navigator.serviceWorker.ready')
            page.wait_for_function('navigator.serviceWorker.controller !== null')
            assets = page.evaluate("async () => (await (await caches.open((await caches.keys()).find(k=>k.includes('static:')))).keys()).map(x=>x.url)")
            assert any('parser.worker-' in x for x in assets)
            ctx.set_offline(True)
            page.reload(wait_until='domcontentloaded')
            page.get_by_role('button',name='命令面板',exact=True).click()
            page.get_by_role('combobox',name='搜索工作区').fill('XSS-001')
            page.locator('.cmd-scopes').get_by_role('button',name='规则',exact=True).click()
            assert page.get_by_role('option').count() == 1
            page.keyboard.press('Escape')
            page.locator('.sample-project', has_text='评论区').click()
            nav = page.get_by_role('navigation', name='工作区视图')
            nav.get_by_role('button', name='风险',exact=True).click()
            page.locator('.risk-master .checkbox').first.click()
            page.locator('.risk-master .inbox-open').first.click()
            nav.get_by_role('button',name='修复',exact=True).click()
            page.get_by_role('button',name='编译 TRAE SOLO 契约').click()
            with page.expect_download() as download:
                page.get_by_role('button',name='下载 ZIP').click()
            archive = Path(tmp)/'contract.zip'
            download.value.save_as(archive)
            from zipfile import ZipFile
            with ZipFile(archive) as z:
                names = z.namelist()
                assert any(n.endswith('.md') and 'spec' in n for n in names)
                assert any('rules' in n for n in names)
            page.keyboard.press('Control+k')
            page.get_by_role('combobox',name='搜索工作区').fill('XSS-001')
            page.locator('.cmd-scopes').get_by_role('button',name='规则',exact=True).click()
            page.locator('.cmd-input').press('Enter')
            assert page.get_by_role('searchbox',name='查找规则').input_value()=='XSS-001'
            assert page.locator('.vl-rule-list li').count()==1
            page.keyboard.press('Escape')
            nav.get_by_role('button',name='架构',exact=True).click()
            page.locator('[data-graph-id]').first.wait_for()
            page.reload(wait_until='domcontentloaded')
            page.locator('.recent-projects button').first.click()
            page.wait_for_function("document.querySelector('.rail-item[aria-current=page]')?.getAttribute('aria-label') === '架构'")
            assert not errors, errors
            print(json.dumps({'offlineAssets':len(assets),'contractFiles':names,'errors':errors,
                              'source':'bundled sample, offline after first install','resumed':'architecture'},ensure_ascii=False))
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()

if __name__ == '__main__': main()


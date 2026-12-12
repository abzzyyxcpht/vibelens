"""Run against a local VibeLens server. Requires Python Playwright (Chromium) and Pillow."""
import argparse
import io
import functools
import http.server
import threading
import json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SIZES = [(1920, 1080), (1440, 900), (1280, 720), (375, 812)]
STAMP = r"""
() => {
  const rows = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const modal = Array.from(document.querySelectorAll('[aria-modal=true]')).at(-1);
  const measure = (el, rect, label, color) => {
    if (!rect || !label || (modal && !modal.contains(el)) || el.closest('script,style,[aria-hidden=true],:disabled,[aria-disabled=true],.toast-host')) return;
    let left=Math.max(0,rect.left), right=Math.min(rect.right,innerWidth);
    let upper=Math.max(0,rect.top), lower=Math.min(rect.bottom,innerHeight);
    for (let a=el.parentElement; a; a=a.parentElement) {
      if (!(a instanceof HTMLElement)) continue;
      const style=getComputedStyle(a), box=a.getBoundingClientRect();
      if (/hidden|auto|scroll|clip/.test(style.overflowX)) {
        left=Math.max(left,box.left+a.clientLeft);
        right=Math.min(right,box.left+a.clientLeft+a.clientWidth);
      }
      if (/hidden|auto|scroll|clip/.test(style.overflowY)) {
        upper=Math.max(upper,box.top+a.clientTop);
        lower=Math.min(lower,box.top+a.clientTop+a.clientHeight);
      }
    }
    if (right-left<1 || lower-upper<1) return;
    const x=Math.floor((left+right)/2), y=Math.floor((upper+lower)/2);
    const top=document.elementFromPoint(x,y);
    if (!top || !(el.contains(top) || (el instanceof SVGElement && el.parentNode.contains(top)))) return;
    const s = getComputedStyle(el);
    const rgb = color.match(/[\d.]+/g)?.map(Number);
    if (!rgb || rgb.length<3 || s.visibility!=='visible') return;
    let alpha = rgb[3] ?? 1;
    for (let a=el; a; a=a.parentElement) alpha *= Number(getComputedStyle(a).opacity);
    if (alpha<.01) return;
    const scale = el instanceof SVGGraphicsElement ? Math.hypot(el.getScreenCTM().a,el.getScreenCTM().b) : 1;
    rows.push({x,y,rgb:rgb.slice(0,3),alpha,size:parseFloat(s.fontSize)*scale,weight:Number(s.fontWeight),text:label.slice(0,46),cls:el.getAttribute('class') || el.tagName});
  };
  let node;
  while (node=walk.nextNode()) {
    const el=node.parentElement, label=node.textContent.trim();
    if (!el || !label) continue;
    const range=document.createRange(); range.selectNodeContents(node);
    const rect=Array.from(range.getClientRects()).find(r=>r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth);
    const style=getComputedStyle(el);
    measure(el,rect,label,el instanceof SVGElement ? style.fill : style.color);
  }
  for (const el of document.querySelectorAll('input[placeholder],textarea[placeholder]')) {
    const text = el.value || el.placeholder;
    measure(el,el.getBoundingClientRect(),text,getComputedStyle(el,el.value ? null : '::placeholder').color);
  }
  for (const el of document.querySelectorAll('select')) {
    const label = el.selectedOptions[0]?.textContent || '';
    measure(el,el.getBoundingClientRect(),label,getComputedStyle(el).color);
  }
  return rows;
}
"""
HIDE_INK = """* { -webkit-text-fill-color: transparent !important; text-shadow:none !important; }
svg text, svg tspan { fill: transparent !important; }
input::placeholder, textarea::placeholder { color: transparent !important; }
input,textarea { caret-color:transparent !important; }"""


def luminance(rgb):
    v = [c / 255 for c in rgb]
    return sum(w * (x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4)
               for x, w in zip(v, (.2126, .7152, .0722)))


def run_case(args, size, theme):
    w, h = size
    case = f'{w}-{theme}'
    pages, errors = {}, []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce', service_workers='block')
        ctx.add_init_script(f"localStorage.setItem('vibelens.theme','{theme}');")
        ctx.route('**/*', lambda route: route.continue_() if route.request.url.startswith(args.url.rstrip('/') + '/') else route.abort())
        page = ctx.new_page()
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.set_default_timeout(7500)
        def collect(name):
            page.wait_for_function('expected => document.documentElement.dataset.theme === expected', arg=theme)
            page.evaluate('document.fonts.ready')
            settle = 'new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))'
            page.evaluate(settle)
            rows = page.evaluate(STAMP)
            hidden_ink = page.add_style_tag(content=HIDE_INK)
            try:
                page.evaluate(settle)
                assert page.evaluate("Array.from(document.querySelectorAll('svg text')).every(el => getComputedStyle(el).fill === 'rgba(0, 0, 0, 0)')")
                bg = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
            finally:
                hidden_ink.evaluate('el => el.remove()')
                page.evaluate(settle)
            failed, minimum = [], 22
            for row in rows:
                pixel = bg.getpixel((row['x'], row['y']))
                ink = [a*row['alpha'] + b*(1-row['alpha']) for a,b in zip(row['rgb'],pixel)]
                lights = sorted((luminance(pixel),luminance(ink)))
                ratio = (lights[1]+.05)/(lights[0]+.05)
                minimum = min(minimum,ratio)
                large = row['size']>=24 or row['size']>=18.66 and row['weight']>=700
                if ratio < (3 if large else 4.5):
                    failed.append({'text':row['text'],'element':row['cls'],'ratio':round(ratio,2),'point':[row['x'],row['y']]})
            pages[name] = {'samples':len(rows),'min':round(minimum,2),'contrastReview':failed,
                           'minTextPx':round(min((r['size'] for r in rows),default=0),2),
                           'smallText':[{'text':r['text'],'element':r['cls'],'px':round(r['size'],2)} for r in rows if r['size']<10.99],
                           'overflow':page.evaluate('document.documentElement.scrollWidth-innerWidth')}
            if w == 1440 or w == 375 and name in ('overview','architecture','source','repair'):
                page.screenshot(path=str(args.out/f'{name}-{case}.png'))
        page.goto(args.url,wait_until='networkidle')
        page.locator('.entry-hero').wait_for(timeout=30000)
        collect('landing')
        sample_names = page.locator('.sample-project .sample-name')
        assert sample_names.count() == 4
        assert sample_names.evaluate_all("""items => items.every(item => item.clientWidth > 0 &&
            item.scrollWidth <= item.clientWidth + 1)"""), 'Sample titles are clipped'
        page.get_by_role('button',name='粘贴代码片段',exact=True).click()
        editor = page.get_by_role('textbox',name='粘贴要分析的源码')
        editor.wait_for()
        collect('paste-placeholder')
        editor.fill('export const sum = (a, b) => a + b;')
        collect('paste-editor')
        page.keyboard.press('Escape')
        page.locator('.sample-project', has_text='评论区').click()
        nav = page.get_by_role('navigation', name='工作区视图')
        nav.wait_for(timeout=45000)
        page.locator('.brief-dimensions').wait_for()
        page.wait_for_function("document.querySelector('.brief-health-main')?.textContent.includes('阻断')", timeout=45000)
        for toast in page.locator('.toast-close').all(): toast.click()
        collect('overview')
        assert not page.locator('.vl-guide').is_visible(), 'Opening a sample must preserve the selected workspace'
        page.get_by_role('button', name='耦合象限', exact=True).click()
        page.locator('.quad-svg').wait_for()
        collect('overview-quadrant')
        page.get_by_role('button', name='分层方块', exact=True).click()
        page.keyboard.press('Control+k')
        page.get_by_role('combobox',name='搜索工作区').fill('打开演示')
        page.locator('.cmd-input').press('Enter')
        page.locator('.vl-guide').wait_for()
        collect('guide')
        page.get_by_role('button',name='关闭演示',exact=True).click()
        def view(label): nav.get_by_role('button', name=label, exact=True).click()
        view('风险')
        page.locator('.inbox-open').first.click()
        collect('risk')
        view('架构')
        page.locator('[data-graph-id]').first.wait_for()
        collect('architecture')
        page.get_by_role('button', name='依赖矩阵', exact=True).click()
        page.locator('.dsm-table').wait_for()
        collect('dsm-matrix')
        page.locator('.dsm-readout').get_by_role('button', name='TRAE 上下文包', exact=True).click()
        page.locator('.capsule-workbench').wait_for()
        collect('context-capsule')
        page.keyboard.press('Escape')
        page.get_by_role('button', name='拓扑图谱', exact=True).click()
        page.locator('[data-graph-id]').first.wait_for()
        if w == 375: page.get_by_role('button',name='缺陷与契约').click()
        for name, label in [('drawer-risks','缺陷溯源'),('drawer-blast','冲击波'),('drawer-contract','契约编译')]:
            page.locator('.inspector').get_by_role('tab',name=label).click()
            collect(name)
        view('风险')
        if w == 375:
            page.get_by_role('button',name='处理队列',exact=True).first.click()
        page.locator('.risk-master .checkbox').first.click()
        page.keyboard.press('Control+k')
        page.get_by_role('combobox',name='搜索工作区').fill('CommentBoard.jsx')
        page.locator('.cmd-scopes').get_by_role('button',name='文件',exact=True).click()
        collect('commands')
        page.locator('.cmd-input').press('Enter')
        page.locator('.lens-code').wait_for()
        collect('source')
        page.keyboard.press('Escape')
        view('修复')
        page.locator('.agent-workbench').wait_for()
        page.get_by_role('button',name='生成可视化修复方案',exact=True).click()
        page.locator('.agent-patch-card').first.wait_for()
        collect('repair-agent')
        page.get_by_role('button',name='编译 TRAE SOLO 契约',exact=True).click()
        page.get_by_role('button',name='下载 ZIP').wait_for()
        for toast in page.locator('.toast-close').all(): toast.click()
        collect('repair')
        view('时间')
        page.locator('.history-entry').first.wait_for()
        collect('timeline')
        page.get_by_role('button',name='更多',exact=True).click()
        page.get_by_role('menuitem',name='规则与扩展',exact=False).click()
        page.get_by_role('button',name='仅安全',exact=False).click()
        collect('rules')
        page.keyboard.press('Escape')
        chart = page.locator('.trend-svg')
        chart.wait_for()
        points = chart.get_by_role('button')
        point = points.first
        point.focus()
        selected = point.get_attribute('aria-pressed')
        point.press('Space')
        assert point.get_attribute('aria-pressed') != selected
        assert point.evaluate('el => el === document.activeElement')
        point.press('Enter')
        assert point.get_attribute('aria-pressed') == selected
        collect('timeline-trend')
        view('发射')
        collect('launch')
        page.get_by_role('button', name='打开健康护照').click()
        page.locator('.vl-overlay-card').wait_for()
        collect('passport')
        page.keyboard.press('Escape')
        view('总览')
        page.get_by_role('button', name='评分依据').click()
        page.locator('.vl-overlay-card').wait_for()
        collect('health')
        page.keyboard.press('Escape')
        view('架构')
        if w == 375: page.get_by_role('button',name='架构画布').click()
        page.locator('.explorer-tools').get_by_role('button',name='推演').click()
        page.get_by_role('button',name='运行推演').click()
        collect('simulation')
        page.keyboard.press('Escape')
        page.keyboard.press('?')
        page.locator('.keys-grid').wait_for()
        collect('shortcuts')
        page.keyboard.press('Escape')
        view('设置')
        page.locator('.settings-card').wait_for()
        collect('settings')
        page.get_by_role('tab',name='模型供应商').click()
        page.locator('.provider-grid').wait_for()
        collect('settings-model')
        page.get_by_role('tab',name='分析与隐私').click()
        collect('privacy')
        page.keyboard.press('Escape')
        ctx.close()
        browser.close()
    result = {'pages':pages,'errors':errors}
    (args.out/f'{case}.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    return case, result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url',default='http://127.0.0.1:5173')
    parser.add_argument('--production',action='store_true',help='Serve the existing dist on an ephemeral local port')
    parser.add_argument('--out',type=Path,default=ROOT/'.screenshots'/'workspace-ui')
    parser.add_argument('--width',type=int)
    parser.add_argument('--theme',choices=['gallery','darkroom'])
    args = parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    jobs = [(s,t) for s in SIZES if not args.width or s[0]==args.width
            for t in ['gallery','darkroom'] if not args.theme or t==args.theme]
    server = None
    if args.production:
        class Handler(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *args): pass
        server = http.server.ThreadingHTTPServer(('127.0.0.1',0), functools.partial(Handler,directory=str(ROOT/'dist')))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        args.url = f'http://127.0.0.1:{server.server_port}'
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(run_case,args,s,t) for s,t in jobs]
            report = {}
            for f in futures:
                name, result = f.result()
                print(name, len(result['pages']), 'states', flush=True)
                report[name] = result
    finally:
        if server:
            server.shutdown()
            server.server_close()
    (args.out/'runtime.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    if any(v['errors'] or any(p['overflow'] or p['contrastReview'] for p in v['pages'].values()) for v in report.values()):
        raise SystemExit('Review browser errors, contrast samples or document overflow in runtime.json')


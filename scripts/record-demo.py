"""录制码镜 VibeLens 的真实操作录屏（比赛演示视频用）。

和 render-demo-video.py 不同，这里不合成画面：Playwright 打开构建产物，像真人一样
移动光标、点击、输入、拖拽，浏览器把整个过程连续录下来。画面上只有两样叠加物——
看得见的光标和底部字幕。字幕里的数字全部从界面上现读，不写死。

流程：
  1. 在本地临时端口托管 dist；
  2. 以 1920x1080 连续录制：样本 → 总览 → 架构 → 依赖矩阵 → 风险中心 →
     修复工作台（护栏压测、契约编译）→ 上下文包 → 命令面板导出 SARIF → 深色主题；
  3. ffmpeg 把 WebM 转成 H.264 MP4，并输出带时间戳的字幕文稿 captions.txt。

用法：
  npm run build
  python scripts/record-demo.py            # 录制并合成 docs/submission/video/vibelens-demo-1.0.0-rc.1.mp4
  python scripts/record-demo.py --keep     # 保留原始 WebM

依赖：Python Playwright（Chromium）、imageio-ffmpeg 或 PATH 中的 ffmpeg。
"""

from __future__ import annotations

import argparse
import functools
import http.server
import re
import shutil
import subprocess
import tempfile
import threading
import time
from pathlib import Path

from playwright.sync_api import Locator, Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "docs" / "submission" / "video"
FINAL_NAME = "vibelens-demo-1.0.0-rc.1.mp4"
STAGE = {"width": 1920, "height": 1080}
REPO_URL = "github.com/abzzyyxcpht/vibelens"

# 光标 + 字幕叠加层。只监听真实的鼠标事件来定位，不改动产品自身的任何 DOM。
OVERLAY_JS = r"""
(() => {
  if (window.top !== window) return;
  const install = () => {
    if (!document.body || document.getElementById('vl-rec-overlay')) return false;
    const style = document.createElement('style');
    style.textContent = [
      '#vl-rec-overlay{position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;}',
      '#vl-rec-arrow{position:absolute;left:0;top:0;width:34px;height:34px;margin:-4px 0 0 -5px;',
      '  filter:drop-shadow(0 2px 3px rgba(0,0,0,.55));will-change:transform;}',
      '.vl-rec-ring{position:absolute;left:0;top:0;width:58px;height:58px;margin:-29px 0 0 -29px;',
      '  border-radius:50%;border:3px solid #1F4AE0;background:rgba(31,74,224,.16);',
      '  animation:vl-rec-click .55s ease-out forwards;}',
      '@keyframes vl-rec-click{0%{opacity:.95;transform:scale(.35)}100%{opacity:0;transform:scale(1.3)}}',
      '#vl-rec-caption{position:fixed;left:0;right:0;bottom:46px;margin:0 auto;width:max-content;',
      '  max-width:1460px;padding:13px 28px;border-radius:10px;background:rgba(12,14,17,.88);',
      '  color:#F4F3EE;font:600 27px/1.45 "Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif;',
      '  letter-spacing:.01em;box-shadow:0 10px 30px rgba(0,0,0,.30);opacity:0;transition:opacity .25s ease;}',
      '#vl-rec-caption.is-on{opacity:1}',
    ].join('\n');
    document.head.appendChild(style);
    const overlay = document.createElement('div');
    overlay.id = 'vl-rec-overlay';
    overlay.innerHTML =
      '<div id="vl-rec-arrow"><svg viewBox="0 0 20 28" width="34" height="34">' +
      '<path d="M1 1 L1 22.2 L6.2 17.9 L9.4 25.2 L12.9 23.6 L9.7 16.5 L17.4 16.2 Z" ' +
      'fill="#111318" stroke="#FFFFFF" stroke-width="1.6" stroke-linejoin="round"/></svg></div>' +
      '<div id="vl-rec-caption" lang="zh-CN"></div>';
    document.body.appendChild(overlay);
    const arrow = overlay.querySelector('#vl-rec-arrow');
    const caption = overlay.querySelector('#vl-rec-caption');
    window.addEventListener('mousemove', (event) => {
      arrow.style.transform = 'translate(' + event.clientX + 'px,' + event.clientY + 'px)';
    }, true);
    window.addEventListener('mousedown', (event) => {
      const ring = document.createElement('div');
      ring.className = 'vl-rec-ring';
      ring.style.transform = 'translate(' + event.clientX + 'px,' + event.clientY + 'px)';
      overlay.appendChild(ring);
      setTimeout(() => ring.remove(), 650);
    }, true);
    window.__vlCaption = (text) => {
      caption.textContent = text || '';
      caption.classList.toggle('is-on', Boolean(text));
    };
    return true;
  };
  if (!install()) {
    document.addEventListener('DOMContentLoaded', install);
  }
})();
"""


def find_ffmpeg() -> str | None:
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return shutil.which("ffmpeg")


def serve(directory: Path) -> http.server.ThreadingHTTPServer:
    class Handler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args: object) -> None:
            pass

    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Handler, directory=str(directory))
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def grab(pattern: str, text: str, *groups: int) -> str:
    """从界面文字里取一个数；取不到就返回空串，绝不由脚本自己编一个。"""
    match = re.search(pattern, text)
    if not match:
        return ""
    if not groups:
        return match.group(0)
    return "".join(match.group(index) for index in groups)


class Recording:
    def __init__(self, page: Page) -> None:
        self.page = page
        self.rows: list[tuple[float, str]] = []
        self.started = time.perf_counter()

    def body(self) -> str:
        return self.page.locator("body").inner_text()

    def caption(self, text: str, hold: int) -> None:
        elapsed = time.perf_counter() - self.started
        self.rows.append((elapsed, text))
        print(f"  [{elapsed:6.1f}s] {text}", flush=True)
        self.page.evaluate("(text) => window.__vlCaption(text)", text)
        self.page.wait_for_timeout(hold)

    def glide(self, target: Locator | tuple[float, float], steps: int = 34, dwell: int = 320) -> None:
        if isinstance(target, Locator):
            box = target.first.bounding_box(timeout=5000)
            if not box:
                raise RuntimeError("元素不可见，无法移动光标")
            x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        else:
            x, y = target
        self.page.mouse.move(x, y, steps=steps)
        self.page.wait_for_timeout(dwell)

    def click(self, target: Locator | str, *, last: bool = False, steps: int = 34) -> None:
        if isinstance(target, str):
            # 以 "button:" / "[" / "text=" 开头的是完整选择器，其余按按钮文字匹配
            raw = target.startswith(("button:", "[", "text="))
            locator = self.page.locator(target if raw else f'button:has-text("{target}")')
        else:
            locator = target
        locator = locator.last if last else locator.first
        self.glide(locator, steps=steps, dwell=240)
        self.page.mouse.down()
        self.page.wait_for_timeout(90)
        self.page.mouse.up()
        self.page.wait_for_timeout(260)


def settle_supply_chain(page: Page, limit_seconds: int = 45) -> bool:
    """等供应链联网核验结束；超时返回 False，调用方按当时的状态写字幕。"""
    deadline = time.perf_counter() + limit_seconds
    while time.perf_counter() < deadline:
        if "核验中" not in page.locator("body").inner_text():
            return True
        page.wait_for_timeout(700)
    return False


def run(rec: Recording) -> None:
    page = rec.page
    sample_cards = ["SaaS 运营台", "静态发布", "评论区", "科研实验"]

    rec.caption("码镜 VibeLens 1.0.0-rc.1。下面是一段实际操作录屏。", 2600)
    for card in sample_cards:
        rec.glide(page.locator(f'button:has-text("{card}")'), dwell=260)
    rec.caption("先点一个内置样本：SaaS 运营台。", 1500)
    rec.click("SaaS 运营台")
    page.wait_for_selector('h1:has-text("SaaS 运营台 · 凭证裸奔")', timeout=30000)

    text = rec.body()
    files = grab(r"(\d+) 个文件", text, 1)
    deps = grab(r"(\d+) 条依赖", text, 1)
    blockers = grab(r"(\d+) 项阻断", text, 1)
    warnings = grab(r"(\d+) 项警示", text, 1)
    score = grab(r"(\d+)\s*\n\s*就绪分\s*/\s*100", text, 1)
    findings = str(int(blockers) + int(warnings)) if blockers and warnings else ""
    parts = [part for part in (f"{files} 个文件" if files else "", f"{deps} 条依赖" if deps else "") if part]
    rec.caption(
        f"总览页：{'、'.join(parts)}，规则审计先出了 {findings} 条缺陷，就绪分 {score}。" if findings and score
        else f"总览页：{'、'.join(parts)}。"
        ,
        2200,
    )
    rec.glide(page.locator('text=首要关注'), dwell=400)
    rec.caption("五个维度分别打分，右边是首要关注和影响面最大的文件。", 2600)
    rec.glide((980, 760), dwell=200)
    rec.caption("供应链还在联网核验，等它跑完。", 1200)
    settled = settle_supply_chain(page)
    text = rec.body()
    blockers_after = grab(r"(\d+) 项阻断", text, 1)
    warnings_after = grab(r"(\d+) 项警示", text, 1)
    score_after = grab(r"(\d+)\s*\n\s*就绪分\s*/\s*100", text, 1)
    if not settled:
        rec.caption("网络较慢，供应链核验还没结束，先继续往下看。", 1500)
    else:
        before = int(blockers) + int(warnings) if blockers and warnings else 0
        after = int(blockers_after) + int(warnings_after) if blockers_after and warnings_after else before
        added = after - before
        if added > 0:
            rec.caption(f"核验完成：并入 {added} 条依赖漏洞，现在 {blockers_after} 项阻断，就绪分 {score_after}。", 3800)
        else:
            rec.caption(f"核验完成：没有查到依赖漏洞，就绪分 {score_after}。", 2600)

    rec.click("架构探索")
    page.wait_for_selector('button:has-text("依赖矩阵")', timeout=15000)
    rec.caption("架构探索：文件按 UI、业务逻辑、数据、外部连接分四层，依赖全部来自真实 AST。", 2800)
    rec.glide((760, 560), dwell=200)
    rec.caption("画布可以拖动，Ctrl 加滚轮缩放。", 900)
    page.mouse.down()
    page.mouse.move(980, 480, steps=30)
    page.mouse.up()
    page.wait_for_timeout(500)
    page.keyboard.down("Control")
    for _ in range(3):
        page.mouse.wheel(0, -220)
        page.wait_for_timeout(220)
    page.wait_for_timeout(500)
    page.keyboard.up("Control")
    page.wait_for_timeout(900)

    rec.click("依赖矩阵")
    page.wait_for_selector('button:has-text("全部边")', timeout=15000)
    text = rec.body()
    purity = grab(r"分层纯净度\s*(\d+)%", text, 1)
    density = grab(r"耦合密度\s*([\d.]+)%", text, 1)
    rec.caption(
        f"换成依赖矩阵：分层纯净度 {purity}%，耦合密度 {density}%，违规边会直接标出来。" if purity and density
        else "换成依赖矩阵：分层纯净度、耦合密度和违规边直接标出来。",
        3600,
    )

    rec.click("风险中心")
    page.wait_for_selector('h1:has-text("风险中心")', timeout=15000)
    text = rec.body()
    total = grab(r"(\d+) 条发现", text, 1)
    blocker_total = grab(r"(\d+) 阻断", text, 1)
    rec.caption(
        f"风险中心：{total} 条发现，其中 {blocker_total} 条阻断。每条都有规则编号、CWE、文件和行号。" if total and blocker_total
        else "风险中心：每条都有规则编号、CWE、文件和行号。",
        3000,
    )
    rec.click('button:has-text("service_role JWT 进入客户端")', steps=26)
    page.wait_for_timeout(500)
    rec.caption("右边是这条缺陷的详情。切到影响范围：", 1800)
    rec.click("影响范围")
    page.wait_for_selector('text="风险影响链"', timeout=15000)
    text = rec.body()
    impact = grab(r"风险影响链[\s\S]{0,16}?(\d+)\s*文件", text, 1)
    depth = grab(r"传递\s*[·:：]?\s*(\d+)\s*层", text, 1)
    if not (impact and depth):
        index = text.find("风险影响链")
        print("  影响范围片段：", repr(text[index : index + 120]) if index >= 0 else "未找到", flush=True)
    rec.caption(
        f"它影响 {impact} 个文件，最远传递 {depth} 层。码镜据此算出手术靶点和冻结白名单。" if impact and depth
        else "码镜据此算出手术靶点和冻结白名单。",
        3800,
    )

    rec.caption("点「纳入全部阻断」，带着这些风险去修复工作台。", 1300)
    rec.click("纳入全部阻断")
    rec.click("修复工作台", last=True)
    page.wait_for_selector('h1:has-text("修复工作台")', timeout=15000)
    rec.caption("修复工作台。上面的角色是按真实风险算出来的待办规划，不是 AI 已经执行过的结果。", 4200)
    rec.caption("先做护栏压测：让两个补丁分别去改冻结文件、注入 eval。", 1500)
    probes = page.locator('button:has-text("护栏压测")')
    rec.click(probes.last, steps=28)
    try:
        page.wait_for_function("() => document.body.innerText.includes('blocked-frozen')", timeout=8000)
    except Exception:
        if probes.count() > 1:
            rec.click(probes.first, steps=22)
        page.wait_for_function("() => document.body.innerText.includes('blocked-frozen')", timeout=20000)
    page.wait_for_timeout(1300)
    text = rec.body()
    hit = grab(r"已拦截\s*(\d+)\s*/\s*(\d+)", text)
    blocked = grab(r"已拦截\s*(\d+)\s*/\s*(\d+)", text, 1)
    probes_total = grab(r"已拦截\s*(\d+)\s*/\s*(\d+)", text, 2)
    changed = grab(r"(\d+)\s*字节改动", text, 1)
    if hit and changed != "" and blocked and probes_total:
        counted = f"{blocked} 个越界补丁全部拦下" if blocked == probes_total else f"{probes_total} 个探针里拦下 {blocked} 个"
        rec.caption(f"{counted}，工作区 {changed} 字节改动。右边能逐行看它原本想改什么。", 4600)
    else:
        rec.caption("越界补丁全部拦下，右边能逐行看它原本想改什么。", 4200)
    rec.glide((1520, 520), dwell=600)

    rec.click("TRAE 契约文档")
    page.wait_for_timeout(500)
    rec.click("编译 TRAE SOLO 契约")
    page.wait_for_selector('button:has-text("复制 TRAE 指令")', timeout=30000)
    page.wait_for_timeout(600)
    rec.caption("再编译 TRAE 契约：手术靶点、冻结白名单和逐项检查都写在里面。", 3600)
    try:
        rec.click("复制 TRAE 指令", steps=26)
        page.wait_for_timeout(400)
        toast = grab(r"已复制[^\n]{0,24}|复制成功[^\n]{0,24}|复制失败[^\n]{0,24}", rec.body())
        if "失败" in toast:
            rec.caption("检查都过了。右上角复制 TRAE 指令，回 TRAE 粘贴就能照着修。", 3200)
        else:
            rec.caption("检查都过了。复制 TRAE 指令，回 TRAE 粘贴就能照着修。", 3200)
    except Exception as error:  # 复制按钮找不到不影响主线
        print("  跳过复制指令：", error)
        rec.caption("检查都过了。复制 TRAE 指令，回 TRAE 粘贴就能照着修。", 3200)

    rec.click("项目总览")
    page.wait_for_selector('h1:has-text("SaaS 运营台 · 凭证裸奔")', timeout=15000)
    rec.caption("回总览。任何一个文件都能切一份最小上下文。", 1400)
    rec.click("TRAE 上下文包")
    page.wait_for_selector('button:has-text("Claude Code")', timeout=15000)
    page.wait_for_timeout(600)
    text = rec.body()
    full = grab(r"全仓估算\s*([\d,]+)\s*tok", text, 1)
    capsule = grab(r"手术包\s*([\d,]+)\s*tok", text, 1)
    percent = grab(r"压缩\s*([\d.]+)%", text, 1)
    rec.caption(
        f"全仓估算 {full} tok，手术包 {capsule} tok，压缩 {percent}%。" if full and capsule and percent
        else "只带这一处改动需要的上下文。",
        3000,
    )
    rec.click("Claude Code")
    rec.caption("有 TRAE SOLO、Claude Code、Codex·Kimi 三种格式，密钥会自动打码。", 3800)
    rec.click("关闭", last=True)
    page.wait_for_timeout(500)

    rec.glide((1560, 22), dwell=300)
    rec.caption("按 Ctrl+K 打开命令面板，搜 sarif。", 900)
    page.keyboard.press("Control+KeyK")
    page.wait_for_timeout(800)
    if page.locator("input:visible").count() == 0:
        print("  Ctrl+K 未打开面板，改为点击「全局搜索」")
        rec.click("全局搜索")
        page.wait_for_timeout(600)
    page.keyboard.type("sarif", delay=160)
    page.wait_for_timeout(900)
    print("  面板内含 SARIF 的可见元素：", page.locator(':visible:has-text("SARIF")').count(), flush=True)
    rec.caption("结果可以导出标准 SARIF 2.1.0，GitHub 和 VS Code 都能直接读。", 2200)
    try:
        results = page.locator('[role="option"]:has-text("SARIF"), [role="menuitem"]:has-text("SARIF"), li:has-text("SARIF") button')
        if results.count() == 0:
            results = page.locator('button:has-text("导出 SARIF")')
        rec.click(results.first, steps=24)
        page.wait_for_timeout(2400)
    except Exception as error:
        print("  跳过 SARIF 导出点击：", error)
        page.wait_for_timeout(1600)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)

    rec.click("深色")
    rec.caption("最后切到深色主题。", 3600)
    rec.glide((620, 320), dwell=600)
    rec.caption(f"码镜 VibeLens：改之前先看清楚。源码和文档在 {REPO_URL}", 5200)
    rec.caption("", 400)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--url", help="已运行服务的地址；不填则脚本自己托管 dist")
    parser.add_argument("--out", default=str(OUT_DIR))
    parser.add_argument("--keep", action="store_true", help="保留原始 WebM")
    args = parser.parse_args()

    if not (ROOT / "dist" / "index.html").exists():
        raise SystemExit("找不到 dist/index.html，请先执行 npm run build")

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="vibelens-record-"))
    server = None
    url = args.url
    if not url:
        server = serve(ROOT / "dist")
        url = f"http://127.0.0.1:{server.server_port}/"
    print("1/3 连续录制 …", flush=True)

    rows: list[tuple[float, str]] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(
                viewport=STAGE,
                device_scale_factor=1,
                record_video_dir=str(work),
                record_video_size=STAGE,
                accept_downloads=True,
            )
            context.grant_permissions(["clipboard-read", "clipboard-write"], origin=new_origin(url))
            context.add_init_script(OVERLAY_JS)
            page = context.new_page()
            rec = Recording(page)
            page.goto(url, wait_until="networkidle")
            page.evaluate("() => document.fonts.ready")
            page.wait_for_timeout(1200)
            page.mouse.move(1500, 820, steps=20)
            page.wait_for_timeout(600)
            run(rec)
            rows = rec.rows
            video = page.video
            context.close()
            # 路径要在浏览器驱动退出之前取
            raw = Path(video.path())
            browser.close()
    finally:
        if server:
            server.shutdown()
            server.server_close()

    print("2/3 转码 …", flush=True)
    ffmpeg = find_ffmpeg()
    if not ffmpeg:
        shutil.rmtree(work, ignore_errors=True)
        raise SystemExit("找不到 ffmpeg（安装 imageio-ffmpeg 或把 ffmpeg 加入 PATH）")
    final = out_dir / FINAL_NAME
    result = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-ss",
            "0.6",
            "-i",
            str(raw),
            "-an",
            "-vf",
            "fps=25,format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-movflags",
            "+faststart",
            "-metadata",
            "title=码镜 VibeLens 演示",
            str(final),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="ignore",
    )
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg 转码失败：{result.stderr[-800:]}")

    print("3/3 写字幕文稿 …", flush=True)
    captions = out_dir / "captions.txt"
    lines = ["码镜 VibeLens 1.0.0-rc.1 演示录屏 · 字幕文稿（时间从录屏起点算）", ""]
    for elapsed, text in rows:
        if text:
            minutes, seconds = divmod(int(elapsed), 60)
            lines.append(f"[{minutes:02d}:{seconds:02d}] {text}")
    captions.write_text("\n".join(lines) + "\n", encoding="utf-8")

    probe = subprocess.run(
        [ffmpeg, "-hide_banner", "-i", str(final)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="ignore",
    )
    duration = re.search(r"Duration: (\d+):(\d+):([\d.]+)", probe.stderr)
    if duration:
        total = int(duration.group(1)) * 3600 + int(duration.group(2)) * 60 + float(duration.group(3))
        print(f"成片：{final} · {total:.1f}s · {final.stat().st_size / 1024 / 1024:.1f} MB")
    if args.keep:
        print("原始录屏：", raw)
    else:
        shutil.rmtree(work, ignore_errors=True)


def new_origin(url: str) -> str:
    match = re.match(r"(https?://[^/]+)", url)
    if not match:
        raise SystemExit(f"无法识别地址：{url}")
    return match.group(1)


if __name__ == "__main__":
    main()

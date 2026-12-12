"""Exercise a delivered standalone HTML in an isolated, disconnected Chromium profile."""
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from playwright.sync_api import sync_playwright


def verify(html):
    base = html.resolve().as_uri()
    errors, unexpected, results = [], [], {}
    cases = {"saas-ops-console": 22, "ghpages-hollow-launch": 19,
             "xss-coupling-lab": 16, "ai-research-backend": 19}
    with sync_playwright() as pw, TemporaryDirectory() as tmp:
        browser = pw.chromium.launch()
        context = browser.new_context(offline=True, accept_downloads=True, reduced_motion="reduce")
        context.add_init_script("localStorage.setItem('vibelens.guide.v2','done')")
        page = context.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda req: unexpected.append(req.url[:160])
                if req.url.split("?")[0] != base and not req.url.startswith(("data:", "blob:")) else None)
        nav = page.get_by_role("navigation", name="工作区视图")
        page.goto(base)
        page.get_by_role("button", name="粘贴代码片段", exact=True).click()
        editor = page.get_by_role("textbox", name="粘贴要分析的源码")
        unfinished = "export function incomplete( {"
        editor.fill(unfinished)
        page.get_by_role("button", name="分析片段", exact=True).click()
        page.locator(".paste-lab [role=alert]").wait_for(timeout=10000)
        assert editor.input_value() == unfinished and not nav.count()
        editor.fill("export function twice(value) { return value * 2; }")
        page.get_by_role("button", name="分析片段", exact=True).click()
        nav.wait_for()
        for sample, expected_nodes in cases.items():
            page.goto(f"{base}?sample={sample}")
            nav.get_by_role("button", name="架构", exact=True).click()
            nodes = page.locator("[data-graph-id]")
            nodes.first.wait_for()
            node_count = nodes.count()
            assert node_count == expected_nodes, (sample, node_count, expected_nodes)
            nav.get_by_role("button", name="风险", exact=True).click()
            rows = page.locator(".risk-master .inbox-open")
            rows.first.wait_for()
            results[sample] = {"nodes": node_count, "displayedFindings": rows.count()}
            if sample == "xss-coupling-lab":
                page.locator(".risk-master .checkbox").first.click()
                nav.get_by_role("button", name="修复", exact=True).click()
                page.get_by_role("button", name="编译 TRAE SOLO 契约").click()
                with page.expect_download() as download:
                    page.get_by_role("button", name="下载 ZIP").click()
                archive = Path(tmp) / "contract.zip"
                download.value.save_as(archive)
                with ZipFile(archive) as z:
                    assert z.testzip() is None
                    assert {".trae/specs/vibe-fix-spec.md", ".trae/rules/vibe-guard.md"} <= set(z.namelist())
        browser.close()
    assert not errors and not unexpected, (errors, unexpected)
    print(json.dumps({"samples": results, "networkRequests": unexpected, "errors": errors}, ensure_ascii=False))


if __name__ == "__main__":
    verify(Path(sys.argv[1]))

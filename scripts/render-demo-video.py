"""用代码渲染码镜 VibeLens 演示视频（真实界面截图 + 动效 + 中文旁白）。

流程：
  1. Playwright 在 1920x1080 下真实操作产品，抓取 11 个关键状态截图与焦点坐标；
  2. 生成可逐帧定位的 HTML 时间线（Ken Burns、场景交叉淡化、焦点框、字幕、进度条、片尾）；
  3. 按 25fps 逐帧截图，Windows SAPI 生成中文旁白，ffmpeg 合成 H.264 MP4。

用法：
  python -m http.server 4173 --bind 127.0.0.1 --directory dist
  python scripts/render-demo-video.py
  python scripts/render-demo-video.py --smoke            # 只渲染前两个场景
  python scripts/render-demo-video.py --no-audio         # 无声版本
  python scripts/render-demo-video.py --keep             # 保留中间帧

依赖：Python Playwright（Chromium）、Windows SAPI（可选旁白）、imageio-ffmpeg 或 PATH 中的 ffmpeg。
输出：docs/submission/video/vibelens-demo-1.0.0-rc.1.mp4 与 narration.txt。
"""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from dataclasses import dataclass, field
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "docs" / "submission" / "video"
FINAL_NAME = "vibelens-demo-1.0.0-rc.1.mp4"
STAGE = {"width": 1920, "height": 1080}
FPS = 25
PAD_SECONDS = 1.1
TAIL_SECONDS = 0.6
END_SECONDS = 4.2
FADE_SECONDS = 0.35


@dataclass
class Scene:
    key: str
    title: str
    caption: str
    narration: str
    action: str = ""
    highlight: str | None = None
    image: str = ""
    box: list[float] | None = None
    chips: list[str] = field(default_factory=list)
    zoom: float = 1.055
    hook_num: str = ""
    hook_sub: str = ""
    duration: float = 0.0
    start: float = 0.0


SCENES: list[Scene] = [
    Scene(
        "hook",
        "先看结果",
        "两个越界补丁 · 全部拦截 · 0 字节修改",
        "先看结果。两个对抗补丁，一个越界改冻结文件，一个注入 eval，全部拦下，工作区零字节修改。",
        "hook",
        "text=blocked-frozen",
        zoom=1.02,
    ),
    Scene(
        "landing",
        "端侧解析",
        "端侧代码架构透视台 · 源码不出本机",
        "码镜 VibeLens，零 API Key、断网可用、源码不出本机。"
        "它解决三件事：结构看不懂、改一处崩三处、上线才发现风险。",
        "landing",
        'button:has-text("SaaS 运营台")',
    ),
    Scene(
        "overview",
        "项目总览",
        "项目总览 · 15 文件 / 20 依赖 / 7 缺陷",
        "载入真实样本，Worker 完成 AST 解析和规则审计：十五个文件、二十条依赖、七条缺陷，此时供应链还在联网核验，就绪分六十四。",
        "overview",
        'text="首要关注"',
    ),
    Scene(
        "architecture",
        "架构探索",
        "四层架构 · 全部来自真实 AST",
        "架构探索拆成四层：UI 门面、业务逻辑、数据存储、外部连接，全部来自真实 AST。",
        "architecture",
    ),
    Scene(
        "dsm",
        "依赖矩阵",
        "依赖矩阵 · 分层纯净度与违规边",
        "依赖矩阵能看出分层纯净度、耦合密度和哪些边是逆向的；点一个格子会选中这条依赖，从详情里能直接打开它的 import 行。",
        "dsm",
    ),
    Scene(
        "risk",
        "风险定位",
        "风险中心 · 规则 / CWE / 行号 / 脱敏证据",
        "风险中心按文件排队，每条都有规则、CWE、行号和脱敏后的证据；联网核验查到的依赖漏洞也会并列进来。第一条阻断影响八个文件。",
        "risk",
        'button:has-text("service_role JWT 进入客户端")',
        zoom=1.18,
    ),
    Scene(
        "impact",
        "影响范围",
        "影响范围 · 传递 4 层调用链",
        "影响范围展示四层调用链，码镜据此算出手术靶点和冻结白名单。",
        "impact",
        'text="风险影响链"',
    ),
    Scene(
        "contract",
        "修复契约",
        "TRAE 修复契约 · 靶点 / 冻结 / 质量检查",
        "把全部阻断纳入契约，生成 TRAE 可执行修复契约：靶点、冻结文件、逐项检查，复制指令或下载 ZIP。",
        "contract",
        'button:has-text("复制 TRAE 指令")',
        zoom=1.14,
    ),
    Scene(
        "guard",
        "护栏压测",
        "护栏压测 · 越界与 eval 注入均被拦截",
        "改之前先压测：越界改冻结文件、补丁注入 eval，两个探针全被拦下，工作区零字节修改。",
        "guard",
        'text=blocked-frozen',
        zoom=1.16,
    ),
    Scene(
        "capsule",
        "上下文手术包",
        "上下文手术包 · TRAE / Claude / Codex",
        "交给编码智能体前，生成上下文手术包：目标源码、上游契约、下游骨架、只读护栏，支持 TRAE、Claude、Codex。",
        "capsule",
        'button:has-text("Claude Code")',
        zoom=1.12,
    ),
    Scene(
        "export",
        "标准导出",
        "SARIF 2.1.0 + Mermaid 导出",
        "结果导出标准 SARIF 2.1.0，GitHub 和 VS Code 直接读；架构图复制成 Mermaid，贴进文档或论文。",
        "export",
        'text=导出 SARIF 2.1.0',
    ),
    Scene(
        "dark",
        "真实闭环",
        "交给 TRAE 之前，先把边界写清楚",
        "码镜不替代 TRAE。它做的是在把任务交出去之前，把改哪里、不碰哪里、改完怎么验写清楚。",
        "dark",
    ),
    Scene("end", "", "", "", "end"),
]

HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>码镜 VibeLens 演示</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: 1920px; height: 1080px; overflow: hidden;
    background: #0C0E11; color: #F0EFE9;
    font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif;
  }
  #stage { position: relative; width: 1920px; height: 1080px; overflow: hidden; }
  #stage::before {
    content: ""; position: absolute; inset: 0;
    background:
      radial-gradient(900px 500px at 18% 0%, rgba(31, 74, 224, 0.10), transparent 65%),
      radial-gradient(700px 420px at 88% 100%, rgba(168, 93, 42, 0.10), transparent 70%);
  }
  .grid {
    position: absolute; inset: 0; opacity: 0.35;
    background-image:
      linear-gradient(rgba(240, 239, 233, 0.035) 1px, transparent 1px),
      linear-gradient(90deg, rgba(240, 239, 233, 0.035) 1px, transparent 1px);
    background-size: 60px 60px;
  }
  .scene { position: absolute; inset: 0; opacity: 0; }
  .frame {
    position: absolute; left: 90px; top: 74px; width: 1740px; height: 979px;
    overflow: hidden; border: 1px solid #363A42; border-radius: 10px;
    background: #101216;
  }
  .shot {
    position: absolute; inset: 0; transform-origin: 50% 50%;
    transform: scale(1); will-change: transform;
  }
  .frame img {
    position: absolute; inset: 0; width: 100%; height: 100%;
    object-fit: cover;
  }
  .frame::after {
    content: ""; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(to bottom, rgba(12,14,17,0.26), transparent 13%, transparent 78%, rgba(12,14,17,0.58));
  }
  .title {
    position: absolute; left: 90px; top: 22px; display: flex; align-items: baseline; gap: 14px;
    font-size: 26px; letter-spacing: 0.06em; color: #F0EFE9;
  }
  .title .idx {
    font-family: Consolas, "Cascadia Mono", monospace; font-size: 18px; color: #D08A55;
    letter-spacing: 0.08em;
  }
  .brand {
    position: absolute; right: 90px; top: 24px; font-size: 17px; color: #8D9098;
    letter-spacing: 0.12em;
  }
  .brand b { color: #D08A55; font-weight: 600; }
  .caption {
    position: absolute; left: 50%; bottom: 34px; transform: translateX(-50%);
    max-width: 1320px; padding: 12px 26px; border-radius: 8px;
    background: rgba(12, 14, 17, 0.82); border: 1px solid rgba(54, 58, 66, 0.9);
    font-size: 27px; line-height: 1.45; letter-spacing: 0.03em; text-align: center;
    white-space: nowrap; color: #F0EFE9;
  }
  .caption::before {
    content: ""; display: inline-block; width: 7px; height: 7px; margin-right: 12px;
    vertical-align: 5px; background: #D08A55;
  }
  .hl {
    position: absolute; border: 2px solid #D08A55; border-radius: 8px;
    opacity: 0; pointer-events: none;
  }
  .chips {
    position: absolute; left: 50%; top: 16px; transform: translateX(-50%);
    display: flex; gap: 10px; z-index: 6;
  }
  .chip {
    padding: 8px 14px; border-radius: 6px;
    background: rgba(16, 18, 22, 0.92); border: 1px solid rgba(208, 138, 85, 0.62);
    color: #F0EFE9; font: 500 17px/1 Consolas, "Cascadia Mono", "Microsoft YaHei", monospace;
    letter-spacing: 0.04em; opacity: 0; transform: translateY(-6px);
  }
  .chip b { color: #D08A55; font-weight: 600; }
  .hook-veil {
    position: absolute; inset: 0;
    background: radial-gradient(720px 430px at 50% 46%, rgba(12,14,17,0.58), rgba(8,10,13,0.92));
  }
  .hook-stamp {
    position: absolute; left: 50%; top: 46%; transform: translate(-50%, -50%);
    padding: 34px 62px; text-align: center; border-radius: 10px;
    border: 1px solid rgba(208, 138, 85, 0.55); background: rgba(12, 14, 17, 0.74);
  }
  .hook-num {
    font: 700 124px/1 Consolas, "Cascadia Mono", monospace; color: #F0EFE9;
    letter-spacing: 0.04em;
  }
  .hook-num em { font-style: normal; color: #FF7B72; }
  .hook-label { margin-top: 14px; font-size: 34px; letter-spacing: 0.12em; color: #F0EFE9; }
  .hook-sub { margin-top: 12px; font-size: 20px; letter-spacing: 0.08em; color: #B6B8BE; }
  .hook-tag {
    position: absolute; right: 120px; bottom: 120px; padding: 8px 12px; border-radius: 4px;
    border: 1px solid rgba(255, 123, 114, 0.62); color: #FF7B72;
    font: 600 18px/1 Consolas, monospace; transform: rotate(-6deg);
  }
  .end-qr {
    margin-top: 26px; display: inline-flex; flex-direction: column; align-items: center;
    gap: 8px; padding: 10px; background: #FBFAF7; border-radius: 8px; opacity: 0;
  }
  .end-qr img { width: 132px; height: 132px; display: block; }
  .end-qr span { font-size: 14px; color: #45484E; letter-spacing: 0.08em; }
  .progress {
    position: absolute; left: 0; bottom: 0; height: 3px; width: 100%;
    background: rgba(240, 239, 233, 0.10);
  }
  .progress i {
    display: block; height: 100%; width: 100%; background: #D08A55;
    transform: scaleX(0); transform-origin: left center;
  }
  .end {
    display: flex; align-items: center; justify-content: center;
    background: radial-gradient(760px 460px at 50% 42%, rgba(31, 74, 224, 0.16), transparent 70%);
  }
  .end-inner { text-align: center; opacity: 0; transform: translateY(12px); }
  .end-mark { font-size: 92px; letter-spacing: 0.06em; font-weight: 600; color: #F0EFE9; }
  .end-mark span { color: #7C9BFF; }
  .end-rule {
    width: 0; height: 2px; margin: 30px auto 26px;
    background: linear-gradient(90deg, transparent, #D08A55 22%, #D08A55 78%, transparent);
  }
  .end-sub { font-size: 34px; color: #B6B8BE; letter-spacing: 0.18em; opacity: 0; }
  .end-tags { margin-top: 26px; font-size: 22px; color: #8D9098; letter-spacing: 0.08em; opacity: 0; }
  .end-url {
    margin-top: 44px; font-family: Consolas, "Cascadia Mono", monospace;
    font-size: 24px; color: #D08A55; letter-spacing: 0.04em; opacity: 0;
  }
  .end .progress { opacity: 0.7; }
</style>
</head>
<body>
<div id="stage">
  <div class="grid"></div>
  <div id="scenes"></div>
  <div class="progress"><i id="bar"></i></div>
</div>
<script>
  const SCENES = /*__DATA__*/;
  const FADE = /*__FADE__*/;
  const root = document.getElementById('scenes');
  const bar = document.getElementById('bar');
  let total = 0;
  SCENES.forEach((scene, index) => {
    const el = document.createElement('div');
    el.className = 'scene' + (scene.key === 'end' ? ' end' : '');
    if (scene.key === 'end') {
      el.innerHTML = '<div class="end-inner">' +
        '<div class="end-mark">码镜 <span>VibeLens</span></div>' +
        '<div class="end-rule"></div>' +
        '<div class="end-sub">端侧代码架构透视台</div>' +
        '<div class="end-tags">零 API Key · 断网可用 · 源码不出本机</div>' +
        '<div class="end-url">abzzyyxcpht.github.io/vibelens</div>' +
        '<div class="end-qr"><img src="qr.png" alt=""><span>扫码体验</span></div>' +
        '</div>';
    } else {
      const hl = scene.box ? '<div class="hl" style="' + scene.box + '"></div>' : '';
      const hook = scene.key === 'hook'
        ? '<div class="hook-veil"></div>' +
          '<div class="hook-stamp">' +
          '<div class="hook-num"><em>' + (scene.hookNum || '全部') + '</em>' + (scene.hookNum ? ' 拦截' : '拦截') + '</div>' +
          '<div class="hook-label">对抗补丁全部拦截</div>' +
          '<div class="hook-sub">' + (scene.hookSub || '') + '</div>' +
          '</div>' +
          '<div class="hook-tag">BLOCKED · 0 BYTES CHANGED</div>'
        : '';
      const chips = scene.key === 'hook' || !scene.chips || scene.chips.length === 0
        ? ''
        : '<div class="chips">' + scene.chips.map((text) => '<span class="chip">' + text + '</span>').join('') + '</div>';
      el.innerHTML =
        '<div class="frame"><div class="shot"><img src="' + scene.image + '" alt="">' + hl + '</div></div>' +
        hook +
        '<div class="title"><span class="idx">' + scene.idx + '</span>' + scene.title + '</div>' +
        '<div class="brand">码镜 <b>VibeLens</b></div>' +
        '<div class="caption">' + scene.caption + '</div>' +
        chips;
    }
    root.appendChild(el);
    scene.el = el;
    scene.start = total;
    total += scene.dur;
  });
  window.__duration = total;
  window.__seek = (time) => {
    const t = Math.max(0, Math.min(total - 0.001, time));
    bar.style.transform = 'scaleX(' + (t / total) + ')';
    let active = SCENES.length - 1;
    for (let i = 0; i < SCENES.length; i += 1) {
      if (t < SCENES[i].start + SCENES[i].dur) { active = i; break; }
    }
    SCENES.forEach((scene, index) => {
      const local = t - scene.start;
      let opacity = 0;
      if (index === active) {
        opacity = local < FADE ? 0.72 + 0.28 * (local / FADE) : 1;
        if (index === 0 && local <= 0) opacity = 1;
      }
      scene.el.style.opacity = opacity;
      if (index !== active) return;
      if (scene.key === 'end') {
        const inner = scene.el.querySelector('.end-inner');
        const a = Math.min(1, Math.max(0, local / 0.65));
        inner.style.opacity = a;
        inner.style.transform = 'translateY(' + (12 * (1 - a)) + 'px)';
        const rule = scene.el.querySelector('.end-rule');
        rule.style.width = (760 * Math.min(1, Math.max(0, (local - 0.2) / 0.72))) + 'px';
        const nodes = scene.el.querySelectorAll('.end-sub,.end-tags,.end-url,.end-qr');
        const starts = [0.2, 0.34, 0.48, 0.62];
        nodes.forEach((node, k) => {
          const q = Math.min(1, Math.max(0, (local - starts[k]) / 0.5));
          node.style.opacity = q;
          node.style.transform = 'translateY(' + (10 * (1 - q)) + 'px)';
        });
      } else {
        const shot = scene.el.querySelector('.shot');
        const progress = Math.min(1, Math.max(0, local / scene.dur));
        shot.style.transformOrigin = (scene.ox != null ? scene.ox : 50) + '% ' + (scene.oy != null ? scene.oy : 50) + '%';
        shot.style.transform = 'scale(' + (1 + (scene.zoom - 1) * progress) + ')';
        const hl = scene.el.querySelector('.hl');
        if (hl) {
          const pulse = 0.78 + 0.22 * Math.sin(local * 2.1 * Math.PI);
          hl.style.opacity = Math.max(0.45, Math.min(1, pulse));
        }
        scene.el.querySelectorAll('.chip').forEach((chip, k) => {
          const q = Math.min(1, Math.max(0, (local - 0.3 - k * 0.12) / 0.4));
          chip.style.opacity = q;
          chip.style.transform = 'translateY(' + (-6 * (1 - q)) + 'px)';
        });
        if (scene.key === 'hook') {
          const stamp = scene.el.querySelector('.hook-stamp');
          const q = Math.min(1, Math.max(0, local / 0.55));
          stamp.style.opacity = q;
          stamp.style.transform = 'translate(-50%, -50%) scale(' + (0.96 + 0.04 * q) + ')';
        }
      }
    });
  };
  window.__ready = true;
</script>
</body>
</html>
"""


def click_text(page: Page, text: str, *, last: bool = False) -> None:
    locator = page.locator(f'button:has-text("{text}")')
    if locator.count() == 0:
        raise RuntimeError(f"未找到按钮：{text}")
    (locator.last if last else locator.first).click()
    page.wait_for_timeout(200)


def capture_scene(page: Page, scene: Scene, out_dir: Path) -> None:
    action = scene.action
    if action == "landing":
        page.wait_for_timeout(700)
    elif action == "overview":
        click_text(page, "SaaS 运营台")
        page.wait_for_selector('h1:has-text("SaaS 运营台 · 凭证裸奔")', timeout=30000)
        page.wait_for_timeout(900)
    elif action == "architecture":
        click_text(page, "架构探索")
        page.wait_for_selector('button:has-text("依赖矩阵")', timeout=15000)
        page.wait_for_timeout(900)
    elif action == "dsm":
        click_text(page, "依赖矩阵")
        page.wait_for_selector('button:has-text("全部边")', timeout=15000)
        page.wait_for_timeout(900)
    elif action == "risk":
        click_text(page, "风险中心")
        page.wait_for_selector('h1:has-text("风险中心")', timeout=15000)
        page.locator('button:has-text("service_role JWT 进入客户端")').first.click()
        page.wait_for_timeout(900)
    elif action == "impact":
        click_text(page, "影响范围")
        page.wait_for_selector('text="风险影响链"', timeout=15000)
        page.wait_for_timeout(900)
    elif action == "contract":
        click_text(page, "纳入全部阻断")
        click_text(page, "修复工作台", last=True)
        click_text(page, "TRAE 契约文档")
        click_text(page, "编译 TRAE SOLO 契约")
        page.wait_for_selector('button:has-text("复制 TRAE 指令")', timeout=30000)
        page.wait_for_timeout(1000)
    elif action == "guard":
        click_text(page, "智能体可视化修复")
        page.wait_for_timeout(600)
        probes = page.locator('button:has-text("护栏压测")')
        if probes.count() == 0:
            raise RuntimeError("未找到护栏压测入口")
        probes.last.click()
        try:
            page.wait_for_function(
                "() => document.body.innerText.includes('blocked-frozen')", timeout=8000
            )
        except Exception:
            probes.first.click()
            page.wait_for_function(
                "() => document.body.innerText.includes('blocked-frozen')", timeout=20000
            )
        page.wait_for_timeout(1100)
    elif action == "capsule":
        click_text(page, "项目总览")
        click_text(page, "TRAE 上下文包")
        page.wait_for_selector('button:has-text("Claude Code")', timeout=15000)
        click_text(page, "Claude Code")
        page.wait_for_timeout(900)
    elif action == "export":
        click_text(page, "关闭", last=True)
        click_text(page, "全局搜索")
        page.wait_for_timeout(500)
        page.keyboard.type("sarif", delay=70)
        page.wait_for_timeout(700)
    elif action == "dark":
        page.keyboard.press("Escape")
        page.wait_for_timeout(500)
        click_text(page, "深色")
        page.wait_for_timeout(900)
    elif action in ("end", "hook"):
        return

    image = out_dir / f"scene-{scene.key}.png"
    page.screenshot(path=str(image))
    scene.image = image.name

    if scene.highlight:
        try:
            box = page.locator(scene.highlight).first.bounding_box(timeout=5000)
        except Exception:
            box = None
        if box:
            pad = 10
            left = max(0.0, box["x"] - pad)
            top = max(0.0, box["y"] - pad)
            width = min(1920.0 - left, box["width"] + pad * 2)
            height = min(1080.0 - top, box["height"] + pad * 2)
            scene.box = [
                round(left / 1920 * 100, 3),
                round(top / 1080 * 100, 3),
                round(width / 1920 * 100, 3),
                round(height / 1080 * 100, 3),
            ]

    body = page.locator("body").inner_text()
    if action == "guard":
        hit = re.search(r"已拦截\s*(\d+)\s*/\s*(\d+)", body)
        changed = re.search(r"(\d+)\s*字节改动", body)
        if hit:
            scene.chips.append(f"{hit.group(1)}/{hit.group(2)} 拦截")
        if changed:
            scene.chips.append(f"{changed.group(1)} 字节修改")
    elif action == "capsule":
        full = re.search(r"全仓估算\s*([\d,]+)\s*tok", body)
        capsule = re.search(r"手术包\s*([\d,]+)\s*tok", body)
        saved = re.search(r"节省\s*([\d.]+)%", body)
        if full and capsule:
            scene.chips.append(f"{full.group(1)} → {capsule.group(1)} tok")
        if saved:
            scene.chips.append(f"-{saved.group(1)}%")
    elif action == "contract":
        targets = re.search(r"(\d+)\s*个靶点", body)
        frozen = re.search(r"(\d+)\s*个冻结文件", body)
        if targets:
            scene.chips.append(f"{targets.group(1)} 靶点")
        if frozen:
            scene.chips.append(f"{frozen.group(1)} 冻结文件")


def capture(url: str, work: Path) -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport=STAGE, device_scale_factor=1)
        page.goto(url, wait_until="networkidle")
        page.evaluate("() => document.fonts.ready")
        page.wait_for_timeout(700)
        for scene in SCENES:
            print("抓取", scene.key)
            capture_scene(page, scene, work)
        browser.close()

    guard = next((scene for scene in SCENES if scene.key == "guard"), None)
    hook = next((scene for scene in SCENES if scene.key == "hook"), None)
    if guard and hook:
        hook.image = guard.image
        hook.box = guard.box
        hook.chips = list(guard.chips)
        if guard.chips:
            hook.hook_num = guard.chips[0].split(" ")[0]
            hook.hook_sub = (
                guard.chips[1] + " · 冻结文件与 eval 注入均被阻止"
                if len(guard.chips) > 1
                else "冻结文件与 eval 注入均被阻止"
            )


def tts_available() -> bool:
    if sys.platform != "win32" or not shutil.which("powershell"):
        return False
    probe = subprocess.run(
        ["powershell", "-NoProfile", "-Command", "Add-Type -AssemblyName System.Speech; 'ok'"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="ignore",
    )
    return probe.returncode == 0 and "ok" in probe.stdout


def synthesize(texts: list[str], work: Path) -> list[Path]:
    ps1 = work / "tts.ps1"
    ps1.write_text(
        "param($SsmlFile, $TextFile, $OutFile)\n"
        "Add-Type -AssemblyName System.Speech\n"
        "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer\n"
        "try { $synth.SelectVoice('Microsoft Huihui Desktop') } catch { }\n"
        "$synth.Rate = 1\n"
        "$synth.Volume = 100\n"
        "$ssml = Get-Content -Raw -Encoding UTF8 $SsmlFile\n"
        "$text = Get-Content -Raw -Encoding UTF8 $TextFile\n"
        "$synth.SetOutputToWaveFile($OutFile)\n"
        "try { $synth.SpeakSsml($ssml) } catch { $synth.Speak($text) }\n"
        "$synth.Dispose()\n",
        encoding="utf-8",
    )
    files: list[Path] = []
    for index, text in enumerate(texts):
        ssml_file = work / f"tts-{index:02d}.ssml"
        text_file = work / f"tts-{index:02d}.txt"
        wav_file = work / f"tts-{index:02d}.wav"
        ssml_file.write_text(
            "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'>"
            "<prosody rate='+10%' pitch='+5%'>" + xml_escape(text) + "</prosody></speak>",
            encoding="utf-8",
        )
        text_file.write_text(text, encoding="utf-8")
        result = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(ps1),
                str(ssml_file),
                str(text_file),
                str(wav_file),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="ignore",
        )
        if result.returncode != 0 or not wav_file.exists():
            raise RuntimeError(f"TTS 失败：{result.stderr[:400]}")
        files.append(wav_file)
    return files


def wav_info(path: Path) -> tuple[wave._wave_params, bytes, float]:
    with wave.open(str(path), "rb") as handle:
        params = handle.getparams()
        data = handle.readframes(handle.getnframes())
        duration = handle.getnframes() / float(handle.getframerate())
    return params, data, duration


def build_audio(files: list[Path], offsets: list[float], out: Path) -> float:
    params, _, _ = wav_info(files[0])
    chunks: list[bytes] = []
    cursor = 0.0
    for path, offset in zip(files, offsets):
        if offset > cursor:
            frames = int(params.framerate * (offset - cursor))
            chunks.append(b"\x00" * frames * params.sampwidth * params.nchannels)
            cursor = offset
        frames, data, duration = wav_info(path)
        if (
            frames.framerate != params.framerate
            or frames.nchannels != params.nchannels
            or frames.sampwidth != params.sampwidth
        ):
            raise RuntimeError("旁白片段音频参数不一致")
        chunks.append(data)
        cursor += duration
    with wave.open(str(out), "wb") as handle:
        handle.setnchannels(params.nchannels)
        handle.setsampwidth(params.sampwidth)
        handle.setframerate(params.framerate)
        handle.writeframes(b"".join(chunks))
    return cursor


def build_html(work: Path) -> tuple[Path, float]:
    try:
        import qrcode

        qr = qrcode.QRCode(box_size=6, border=2)
        qr.add_data("https://abzzyyxcpht.github.io/vibelens/")
        qr.make(fit=True)
        qr.make_image(fill_color="#15171A", back_color="#FBFAF7").save(work / "qr.png")
    except Exception as exc:  # pragma: no cover - 二维码仅用于片尾
        print("  QR 生成跳过：", exc)

    total = 0.0
    payload = []
    for index, scene in enumerate(SCENES):
        duration = scene.duration or END_SECONDS
        scene.start = total
        total += duration
        box = ""
        ox = 50.0
        oy = 50.0
        if scene.box:
            left, top, width, height = scene.box
            box = f"left:{left}%;top:{top}%;width:{width}%;height:{height}%"
            ox = round(left + width / 2, 2)
            oy = round(top + height / 2, 2)
        payload.append(
            {
                "key": scene.key,
                "idx": f"{index + 1:02d}",
                "title": html.escape(scene.title),
                "caption": html.escape(scene.caption),
                "image": scene.image,
                "box": box,
                "chips": [html.escape(item) for item in scene.chips],
                "zoom": round(scene.zoom, 4),
                "ox": ox,
                "oy": oy,
                "hookNum": html.escape(scene.hook_num),
                "hookSub": html.escape(scene.hook_sub),
                "dur": round(duration, 3),
                "start": round(scene.start, 3),
            }
        )
    page = HTML_TEMPLATE.replace("/*__DATA__*/", json.dumps(payload, ensure_ascii=False))
    page = page.replace("/*__FADE__*/", str(FADE_SECONDS))
    html_path = work / "demo.html"
    html_path.write_text(page, encoding="utf-8")
    return html_path, total


def render_frames(html_path: Path, work: Path, total: float) -> tuple[Path, int]:
    frames = work / "frames"
    frames.mkdir(exist_ok=True)
    count = int(round(total * FPS))
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport=STAGE, device_scale_factor=1)
        page.goto(html_path.as_uri(), wait_until="load")
        page.wait_for_function("() => window.__ready === true", timeout=15000)
        page.evaluate(
            "() => Promise.all(Array.from(document.images).map("
            "img => img.decode().catch(() => {})))"
        )
        page.wait_for_timeout(300)
        for index in range(count):
            page.evaluate("(t) => window.__seek(t)", index / FPS)
            page.screenshot(
                path=str(frames / f"frame-{index:05d}.jpg"),
                type="jpeg",
                quality=93,
            )
            if index % 250 == 0:
                print(f"  帧 {index}/{count}")
        browser.close()
    return frames, count


def build_music(duration: float, out: Path, marks: list[float]) -> float:
    """合成极简氛围垫乐与转场音效，音量压在旁白之下。"""
    import numpy as np

    sr = 22050
    n = int(duration * sr) + sr
    music = np.zeros(n, dtype=np.float64)
    rng = np.random.default_rng(7)
    chords = [
        (110.0, 130.81, 164.81),
        (87.31, 110.0, 130.81),
        (130.81, 164.81, 196.0),
        (98.0, 123.47, 146.83),
    ]
    seg = 8.0
    for index in range(int(np.ceil(duration / seg))):
        start = int(index * seg * sr)
        end = min(n, start + int(seg * sr))
        if end <= start:
            break
        local = np.arange(end - start) / sr
        env = np.minimum(1.0, local / 1.4) * np.minimum(
            1.0, np.maximum(0.0, (seg - local) / 1.8)
        )
        for freq in chords[index % 4]:
            music[start:end] += 0.045 * np.sin(2 * np.pi * freq * local) * env
            music[start:end] += 0.018 * np.sin(2 * np.pi * freq * 1.004 * local + 0.7) * env
    for beat in np.arange(0.0, duration, 4.0):
        start = int(beat * sr)
        end = min(n, start + int(0.35 * sr))
        local = np.arange(end - start) / sr
        music[start:end] += 0.05 * np.sin(2 * np.pi * 55 * local) * np.exp(-local * 9)
    for mark in marks:
        start = int(mark * sr)
        if start >= n:
            continue
        hit = 0.55 if mark < 0.01 else 0.32
        end = min(n, start + int(hit * sr))
        local_hit = np.arange(end - start) / sr
        noise = rng.standard_normal(end - start)
        noise = np.convolve(noise, np.ones(24) / 24, mode="same")
        env = np.sin(np.pi * np.clip(local_hit / hit, 0, 1)) ** 2
        music[start:end] += noise * env * (0.05 if mark < 0.01 else 0.03)
        if mark < 0.01:
            music[start:end] += 0.09 * np.sin(2 * np.pi * 58 * local_hit) * np.exp(-local_hit * 7)
            music[start:end] += 0.05 * np.sin(2 * np.pi * 1400 * local_hit) * np.exp(-local_hit * 28)
    music = np.convolve(music, np.ones(5) / 5, mode="same")
    fade_in = int(2.0 * sr)
    music[:fade_in] *= np.linspace(0, 1, fade_in)
    fade_out = int(4.0 * sr)
    music[-fade_out:] *= np.linspace(1, 0, fade_out)
    peak = float(np.max(np.abs(music))) or 1.0
    music = music / peak * 0.10
    with wave.open(str(out), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sr)
        handle.writeframes((music * 32767).astype("<i2").tobytes())
    return len(music) / sr


def polish_voice(ffmpeg: str, src: Path, dst: Path) -> bool:
    result = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-i",
            str(src),
            "-af",
            "highpass=f=90,lowpass=f=13000,equalizer=f=2800:t=q:w=1.1:g=2.2,"
            "acompressor=threshold=-18dB:ratio=3:attack=8:release=160,"
            "loudnorm=I=-16:TP=-2:LRA=9",
            "-ar",
            "22050",
            "-ac",
            "1",
            str(dst),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="ignore",
    )
    return result.returncode == 0 and dst.exists()


def mix_audio(voice_path: Path, music_path: Path, out: Path) -> float:
    import numpy as np

    params, voice, _ = wav_info(voice_path)
    _, music, _ = wav_info(music_path)
    samples_v = np.frombuffer(voice, dtype="<i2").astype(np.float32) / 32768.0
    samples_m = np.frombuffer(music, dtype="<i2").astype(np.float32) / 32768.0
    n = max(len(samples_v), len(samples_m))
    v = np.zeros(n, dtype=np.float32)
    m = np.zeros(n, dtype=np.float32)
    v[: len(samples_v)] = samples_v
    m[: len(samples_m)] = samples_m
    mixed = v * 0.92 + m * 0.55
    peak = float(np.max(np.abs(mixed))) or 1.0
    mixed = mixed / peak * 0.95
    with wave.open(str(out), "wb") as handle:
        handle.setnchannels(params.nchannels)
        handle.setsampwidth(params.sampwidth)
        handle.setframerate(params.framerate)
        handle.writeframes((mixed * 32767).astype("<i2").tobytes())
    return n / float(params.framerate)


def find_ffmpeg() -> str | None:
    try:
        import imageio_ffmpeg  # type: ignore

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return shutil.which("ffmpeg")


def mux(ffmpeg: str, frames: Path, audio: Path, out: Path, count: int) -> None:
    result = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-framerate",
            str(FPS),
            "-start_number",
            "0",
            "-i",
            str(frames / "frame-%05d.jpg"),
            "-i",
            str(audio),
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "22",
            "-vf",
            "scale=in_range=full:out_range=tv,format=yuv420p",
            "-color_range",
            "tv",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-af",
            "apad",
            "-shortest",
            "-movflags",
            "+faststart",
            "-metadata",
            "title=码镜 VibeLens 演示",
            str(out),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="ignore",
    )
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg 合成失败：{result.stderr[-800:]}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:4173")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--no-audio", action="store_true")
    parser.add_argument("--smoke", action="store_true", help="只渲染前两个场景")
    parser.add_argument("--keep", action="store_true", help="保留中间帧")
    parser.add_argument("--tts-only", action="store_true", help="只生成旁白并预估时长")
    args = parser.parse_args()

    if args.smoke:
        SCENES[:] = SCENES[:2]

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="vibelens-render-"))

    if args.tts_only:
        scenes = [scene for scene in SCENES if scene.narration]
        files = synthesize([scene.narration for scene in scenes], work)
        total = END_SECONDS
        for scene, wav in zip(scenes, files):
            _, _, seconds = wav_info(wav)
            scene.duration = max(5.0, seconds + PAD_SECONDS)
            total += scene.duration
            print(f"  {scene.key}: {seconds:.1f}s → {scene.duration:.1f}s")
        print(f"预估时间线 {total:.1f}s")
        shutil.rmtree(work, ignore_errors=True)
        return

    print("1/4 抓取真实界面 …")
    capture(args.url, work)

    audio_files: list[Path] = []
    narration = [scene for scene in SCENES if scene.narration]
    if not args.no_audio and tts_available():
        print("2/4 生成中文旁白 …")
        audio_files = synthesize([scene.narration for scene in narration], work)
        for scene, wav in zip(narration, audio_files):
            _, _, seconds = wav_info(wav)
            scene.duration = max(5.0, seconds + PAD_SECONDS)
            print(f"  {scene.key}: 旁白 {seconds:.1f}s → 场景 {scene.duration:.1f}s")
    else:
        print("2/4 跳过旁白，使用默认场景时长 …")
        for scene in SCENES:
            scene.duration = END_SECONDS if scene.key == "end" else 10.0

    print("3/4 渲染时间线 …")
    html_path, total = build_html(work)
    frames, count = render_frames(html_path, work, total)
    print(f"  时间线 {total:.1f}s · {count} 帧")

    ffmpeg = find_ffmpeg()
    if audio_files and ffmpeg:
        narration_wav = work / "narration.wav"
        offsets = [scene.start + 0.3 for scene in narration]
        seconds = build_audio(audio_files, offsets, narration_wav)
        print(f"  旁白轨 {seconds:.1f}s")

        final_audio = narration_wav
        polished = work / "voice-polished.wav"
        if polish_voice(ffmpeg, narration_wav, polished):
            final_audio = polished
            print("  旁白已做均衡与压缩")
        try:
            music = work / "music.wav"
            music_seconds = build_music(total, music, [scene.start for scene in SCENES])
            mixed = work / "mixed.wav"
            mix_audio(final_audio, music, mixed)
            final_audio = mixed
            print(f"  氛围垫乐 {music_seconds:.1f}s 已混音")
        except Exception as exc:
            print("  配乐跳过：", exc)

        print("4/4 合成 MP4 …")
        final = out_dir / ("vibelens-demo-smoke.mp4" if args.smoke else FINAL_NAME)
        mux(ffmpeg, frames, final_audio, final, count)
        print(f"成片：{final} · {final.stat().st_size / 1024 / 1024:.1f} MB")
        (out_dir / "narration.txt").write_text(
            "\n\n".join(
                f"[{i + 1:02d}] {scene.caption}\n{scene.narration}"
                for i, scene in enumerate(narration)
            ),
            encoding="utf-8",
        )
    else:
        print("跳过 MP4 合成（缺旁白或 ffmpeg）")

    if args.keep:
        print("中间产物：", work)
    else:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()

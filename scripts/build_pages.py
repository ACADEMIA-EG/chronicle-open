#!/usr/bin/env python3
"""Builds the site's reading pages from Markdown (docs/METHODS.md, lessons/*/README.md) into interface_ui/public/.

Standard library only, and only the Markdown those files use: headings, paragraphs, lists, tables, code blocks, bold, code and links.
`--check` fails when a page is out of date (used by the tests)."""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGES = {"methods.html": ROOT / "docs" / "METHODS.md", "lesson-moving-pole.html": ROOT / "lessons" / "moving-pole" / "README.md"}
CSS = """:root{color-scheme:dark}body{margin:0;background:#07080b;color:#d5d9e2;font:17px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif}
header,main{max-width:46rem;margin:0 auto;padding:0 20px}header{display:flex;flex-wrap:wrap;gap:6px 20px;align-items:center;padding-top:18px;padding-bottom:18px}
header img{width:32px;height:32px;border-radius:7px;vertical-align:middle;margin-right:8px}header a{color:#d5d9e2;text-decoration:none}header a:hover{text-decoration:underline}
main{padding-bottom:80px}h1{font-size:2rem;line-height:1.2;color:#fff;text-wrap:balance}h2{margin-top:2.6rem;font-size:1.35rem;color:#fff}h3{margin-top:1.8rem;font-size:1.08rem;color:#fff}
a{color:#7cc4ff}a:focus-visible{outline:2px solid #7cc4ff;outline-offset:2px}code{font:0.9em ui-monospace,Menlo,monospace;background:#171a21;padding:.1em .35em;border-radius:4px}
pre{background:#11141a;border:1px solid #262b36;border-radius:8px;padding:14px 16px;overflow-x:auto}pre code{background:none;padding:0}
.table{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:.94rem}th,td{text-align:left;vertical-align:top;padding:8px 14px 8px 0;border-bottom:1px solid #262b36}th{color:#fff}li{margin:.3em 0}"""


def inline(text: str) -> str:
    parts = re.split(r"(`[^`]+`)", text)
    out = []
    for p in parts:
        if p.startswith("`") and p.endswith("`") and len(p) > 2:
            out.append(f"<code>{html.escape(p[1:-1])}</code>")
            continue
        p = html.escape(p, quote=False)
        p = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+|/[^)\s]*)\)", lambda m: f'<a href="{m[2]}"{" download" if m[2].startswith("/api/") else ""}>{m[1]}</a>', p)
        out.append(re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", p))
    return "".join(out)


def cells(row: str) -> list[str]:
    return [c.strip() for c in row.strip().strip("|").split("|")]


def body(md: str) -> str:
    out: list[str] = []
    for block in re.findall(r"```.*?```|(?:(?!```)[^\n]+\n?)+", md, re.S):
        block = block.strip("\n")
        lines = block.split("\n")
        if block.startswith("```"):
            out.append(f"<pre><code>{html.escape(chr(10).join(lines[1:-1]))}</code></pre>")
            continue
        while lines and (h := re.match(r"(#{1,3}) (.+)", lines[0])):
            out.append(f"<h{len(h[1])}>{inline(h[2])}</h{len(h[1])}>")
            lines.pop(0)
        if not lines:
            continue
        if lines[0].startswith("|"):
            head, rows = cells(lines[0]), [cells(r) for r in lines[2:]]
            out.append('<div class="table"><table><thead><tr>' + "".join(f"<th>{inline(c)}</th>" for c in head) + "</tr></thead><tbody>"
                       + "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in rows) + "</tbody></table></div>")
        elif re.match(r"- ", lines[0]):
            out.append("<ul>" + "".join(f"<li>{inline(ln[2:])}</li>" for ln in lines) + "</ul>")
        elif re.match(r"\d+\. ", lines[0]):
            out.append("<ol>" + "".join(f"<li>{inline(re.sub(r'^[0-9]+[.] ', '', ln))}</li>" for ln in lines) + "</ol>")
        else:
            out.append(f"<p>{inline(' '.join(lines))}</p>")
    return "\n".join(out)


def page(md: str) -> str:
    title = re.search(r"^# (.+)$", md, re.M)[1]
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#000000" />
<title>{html.escape(title)} · Chronicle</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<style>
{CSS}
</style>
</head>
<body>
<header><a href="/"><img src="/icon.svg" alt="" />Chronicle</a><a href="/methods.html">Methods &amp; data</a><a href="/lesson-moving-pole.html">Lesson</a></header>
<main>
{body(md)}
</main>
</body>
</html>
"""


def main() -> int:
    stale = []
    for name, src in PAGES.items():
        target, new = ROOT / "interface_ui" / "public" / name, page(src.read_text(encoding="utf-8"))
        if "--check" in sys.argv:
            if not target.exists() or target.read_text(encoding="utf-8") != new:
                stale.append(name)
        else:
            target.write_text(new, encoding="utf-8")
            print("wrote", target.relative_to(ROOT))
    if stale:
        print("out of date, run python3 scripts/build_pages.py:", ", ".join(stale), file=sys.stderr)
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())

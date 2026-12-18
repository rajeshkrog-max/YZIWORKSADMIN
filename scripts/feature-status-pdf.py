"""Feature status PDF for YZI Works.

Reads the scope (docs/scope/index.md and every epic file it links) and each linked spec's status line, and
writes docs/status/feature-status.pdf: every feature, where it stands in the workflow (Design, Build, Verify,
Test, Review, Document), its next step, and the docs and code it points to. The scope files are the source of
truth, so run this again whenever you want a fresh picture:

    npm run status:pdf            (or: python scripts/feature-status-pdf.py)

Needs Python 3 with reportlab (pip install reportlab). Reads only; never edits the scope or specs.
"""

import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table,
                                TableStyle)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SCOPE_DIR = os.path.join(ROOT, "docs", "scope")
OUT = os.path.join(ROOT, "docs", "status", "feature-status.pdf")
IST = timezone(timedelta(hours=5, minutes=30))

STAGES = ["Design", "Build", "Verify", "Test", "Review", "Document"]

# ---------------------------------------------------------------- fonts and styles

def register_fonts():
    """Segoe UI (Windows) draws ₹, é and ·; fall back to Helvetica elsewhere."""
    fonts = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts")
    pairs = [("segoeui.ttf", "segoeuib.ttf"), ("arial.ttf", "arialbd.ttf")]
    for regular, bold in pairs:
        r, b = os.path.join(fonts, regular), os.path.join(fonts, bold)
        if os.path.exists(r) and os.path.exists(b):
            pdfmetrics.registerFont(TTFont("Body", r))
            pdfmetrics.registerFont(TTFont("Body-Bold", b))
            pdfmetrics.registerFontFamily("Body", normal="Body", bold="Body-Bold", italic="Body", boldItalic="Body-Bold")
            mono = os.path.join(fonts, "consola.ttf")
            if os.path.exists(mono):
                pdfmetrics.registerFont(TTFont("Mono", mono))
                return "Body", "Body-Bold", "Mono"
            return "Body", "Body-Bold", "Courier"
    return "Helvetica", "Helvetica-Bold", "Courier"


BODY, BOLD, MONO = register_fonts()
INK = colors.HexColor("#1f2933")
MUTED = colors.HexColor("#616e7c")
LINE = colors.HexColor("#d9dee4")
ACCENT = colors.HexColor("#1d4ed8")

STATUS_COLORS = {
    "done": ("#dcfce7", "#166534"),
    "in-progress": ("#dbeafe", "#1e40af"),
    "planned": ("#f1f5f9", "#475569"),
    "existing": ("#ccfbf1", "#115e59"),
    "dropped": ("#fee2e2", "#991b1b"),
}
STAGE_COLORS = {
    "done": ("#dcfce7", "#166534"),
    "partial": ("#fef3c7", "#92400e"),
    "todo": ("#ffffff", "#334155"),
    "na": ("#f8fafc", "#94a3b8"),
}


def style(name, size=9, font=None, color=INK, leading=None, space_after=0, space_before=0):
    return ParagraphStyle(name, fontName=font or BODY, fontSize=size, textColor=color,
                          leading=leading or size * 1.3, spaceAfter=space_after, spaceBefore=space_before,
                          alignment=TA_LEFT)


S_TITLE = style("title", 20, BOLD, leading=24, space_after=2)
S_SUB = style("sub", 9, color=MUTED, space_after=8)
S_H1 = style("h1", 14, BOLD, leading=18, space_before=10, space_after=6)
S_H2 = style("h2", 11, BOLD, leading=14, space_before=8, space_after=3)
S_BODY = style("body", 8.5)
S_SMALL = style("small", 7.5, color=MUTED)
S_CELL = style("cell", 7.8, leading=9.6)
S_CELL_B = style("cellb", 7.8, BOLD, leading=9.6)
S_HEAD = style("head", 7.5, BOLD, color=colors.white, leading=9)

# ---------------------------------------------------------------- markdown helpers

def esc(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def md(text):
    """Small markdown to reportlab markup: links to their text, **bold**, `code`."""
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    parts = re.split(r"(`[^`]*`)", text)
    out = []
    for p in parts:
        if p.startswith("`") and p.endswith("`") and len(p) >= 2:
            out.append(f'<font face="{MONO}" size="7.3">{esc(p[1:-1])}</font>')
        else:
            p = esc(p)
            p = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", p)
            out.append(p)
    return "".join(out)


def para(text, st=S_CELL):
    return Paragraph(md(text), st)

# ---------------------------------------------------------------- reading the scope

def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def parse_index():
    text = read(os.path.join(SCOPE_DIR, "index.md"))
    title = re.search(r"^# (.+)$", text, re.M).group(1)
    epics = re.findall(r"^- \[([^\]]+)\]\(([^)]+\.md)\)", text, re.M)
    rows = []
    in_table = False
    for line in text.splitlines():
        if line.startswith("| # |"):
            in_table = True
            continue
        if in_table:
            if not line.startswith("|"):
                break
            cells = [c.strip() for c in line.strip("|").split("|")]
            if set(cells[0]) <= {"-"}:
                continue
            rows.append({"id": cells[0], "name": cells[1], "phase": cells[2], "status": cells[3]})
    return title, epics, rows


def stage_of(label):
    if "(spec)" in label or label.startswith("Design it"):
        return "Design"
    for s in STAGES[1:]:
        if label.startswith(f"{s} it"):
            return s
    return None


def command_of(label):
    m = re.search(r"`([^`]+)`", label)
    return m.group(1) if m else ""


def parse_epic(path, epic_name):
    text = read(path)
    features, deferred = {}, []
    section = None
    current = None
    for line in text.splitlines():
        if line.startswith("## "):
            section = line[3:].strip()
            current = None
            continue
        m = re.match(r"^### (\w+)\. (.+)$", line)
        if m:
            fid, rest = m.group(1), m.group(2)
            parts = [p.strip() for p in rest.split(" · ")]
            current = {
                "id": fid, "title": parts[0], "tags": parts[1:], "epic": epic_name,
                "scope_file": os.path.relpath(path, ROOT).replace("\\", "/"), "section": section,
                "desc": [], "done_when": "", "specs": [], "code": "", "boxes": [],
            }
            features[fid] = current
            continue
        if section and section.lower().startswith("deferred") and line.startswith("- "):
            deferred.append({"epic": epic_name, "text": line[2:].strip()})
            continue
        if not current:
            continue
        box = re.match(r"^( *)- \[( |x)\] (.+)$", line)
        if box:
            indent, ticked, label = len(box.group(1)), box.group(2) == "x", box.group(3).strip()
            if indent == 0:
                current["boxes"].append({"label": label, "done": ticked, "stage": stage_of(label),
                                         "cmd": command_of(label), "milestones": []})
            elif current["boxes"]:
                current["boxes"][-1]["milestones"].append({"label": label, "done": ticked})
            continue
        if line.startswith("**Done when:**"):
            current["done_when"] = line[len("**Done when:**"):].strip()
            continue
        for num, link in re.findall(r"spec \[(\d{4})\]\(([^)]+)\)", line):
            spec_path = os.path.normpath(os.path.join(os.path.dirname(path), link))
            current["specs"].append({"num": num, "path": spec_path})
        code = re.search(r"code in (.+)$", line)
        if code and not line.startswith("- "):
            current["code"] = (current["code"] + "; " if current["code"] else "") + code.group(1).strip()
            line = line[:code.start()].rstrip(" ·")
        if line.strip() and not line.startswith(("spec ", "**", "- ", "_", "|", ">")) and not current["boxes"]:
            current["desc"].append(line.strip())
    return features, deferred


def spec_info(spec):
    path = spec["path"]
    info = {"num": spec["num"], "rel": os.path.relpath(path, ROOT).replace("\\", "/"), "status": "file missing",
            "title": "", "extra": []}
    if not os.path.exists(path):
        return info
    text = read(path)
    t = re.search(r"^# (.+)$", text, re.M)
    info["title"] = t.group(1).strip() if t else ""
    st = re.search(r"^\*\*Status\*\*:\s*(.+)$", text, re.M)
    info["status"] = st.group(1).strip() if st else "no status line"
    folder = os.path.dirname(path)
    if os.path.basename(path) == "index.md":
        for extra in ("rationale.md", "verify.md"):
            if os.path.exists(os.path.join(folder, extra)):
                info["extra"].append(os.path.relpath(os.path.join(folder, extra), ROOT).replace("\\", "/"))
    return info

# ---------------------------------------------------------------- where a feature stands

def stages_of(feature, status):
    """One cell per workflow stage: (state, text)."""
    cells = {}
    if not feature["boxes"]:
        word = "existing" if status == "existing" else "not tracked"
        return {s: ("na", word if s == "Build" else "") for s in STAGES}
    for box in feature["boxes"]:
        s = box["stage"]
        if not s:
            continue
        ms = box["milestones"]
        if s == "Build" and ms:
            done = sum(1 for m in ms if m["done"])
            if box["done"] or done == len(ms):
                cells[s] = ("done", f"done ({done}/{len(ms)})")
            elif done:
                cells[s] = ("partial", f"{done}/{len(ms)} done")
            else:
                cells[s] = ("todo", f"0/{len(ms)} done")
        else:
            cells[s] = ("done", "done") if box["done"] else ("todo", "to do")
    has_design = "Design" in cells
    for s in STAGES:
        if s not in cells:
            if s == "Design" and not has_design:
                cells[s] = ("na", "not needed")
            elif has_design and cells["Design"][0] == "todo":
                cells[s] = ("na", "after design")
            else:
                cells[s] = ("na", "not in tier")
    return cells


def next_step(feature, status):
    if status in ("done", "existing", "dropped"):
        return status, ""
    if not feature["boxes"]:
        return "no boxes of its own: the hardening features named in its text carry the work", ""
    for box in feature["boxes"]:
        if box["done"]:
            continue
        open_ms = next((m for m in box["milestones"] if not m["done"]), None)
        where = box["stage"] or box["label"].split(":")[0]
        if open_ms:
            label = open_ms["label"].split(": ")[0]  # the milestone's name, not its whole description
            label = re.sub(r"\s*\(AC-[^)]*\)\s*$", "", label)
            return f"{where}, milestone \"{label}\"", box["cmd"]
        return where, box["cmd"]
    return "all boxes ticked; mark it done when you are happy", ""


def where_it_is(feature, status):
    """A short phrase for the overview table."""
    cells = stages_of(feature, status)
    if not feature["boxes"]:
        return "existing, before the workflow" if status == "existing" else "no boxes of its own"
    current = next((f"{s}: {cells[s][1]}" for s in STAGES if cells[s][0] in ("todo", "partial")), None)
    if status == "done":
        return "done" + (f" (you marked it; {current})" if current else "")
    return current or "every box ticked"

# ---------------------------------------------------------------- PDF building

def chip(text, palette):
    bg, fg = palette
    return Paragraph(f'<font color="{fg}"><b>{esc(text)}</b></font>', style("chip", 7.5, leading=9)), bg


def git_line():
    def run(*args):
        try:
            return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, timeout=10).stdout.strip()
        except Exception:
            return ""
    branch, commit = run("rev-parse", "--abbrev-ref", "HEAD"), run("rev-parse", "--short", "HEAD")
    dirty = run("status", "--porcelain", "--", "docs/scope", "docs/specs")
    note = ", scope or specs have uncommitted edits (included)" if dirty else ""
    return f"branch {branch} at {commit}{note}" if commit else "not a git checkout"


def on_page(canvas, doc):
    canvas.saveState()
    canvas.setFont(BODY, 7)
    canvas.setFillColor(MUTED)
    canvas.drawString(15 * mm, 9 * mm, f"YZI Works feature status · generated {doc.generated}")
    canvas.drawRightString(A4[0] - 15 * mm, 9 * mm, f"page {doc.page}")
    canvas.restoreState()


def build():
    title, epics, rows = parse_index()
    features, deferred = {}, []
    for name, link in epics:
        f, d = parse_epic(os.path.join(SCOPE_DIR, link), name)
        features.update(f)
        deferred.extend(d)

    generated = datetime.now(IST).strftime("%d %b %Y, %H:%M IST")
    story = [Paragraph("YZI Works feature status", S_TITLE),
             Paragraph(esc(f"Generated {generated} from docs/scope ({git_line()}). "
                           "Run npm run status:pdf to refresh."), S_SUB)]

    # summary counts
    counts = {}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    order = ["done", "in-progress", "planned", "existing", "dropped"]
    cells, bgs = [], []
    for k in order + sorted(set(counts) - set(order)):
        if k in counts:
            p, bg = chip(f"{counts[k]}  {k}", STATUS_COLORS.get(k, ("#f1f5f9", "#334155")))
            cells.append(p)
            bgs.append(bg)
    t = Table([cells], colWidths=[30 * mm] * len(cells), hAlign="LEFT")
    t.setStyle(TableStyle([("BACKGROUND", (i, 0), (i, 0), colors.HexColor(bg)) for i, bg in enumerate(bgs)] +
                          [("LEFTPADDING", (0, 0), (-1, -1), 5), ("TOPPADDING", (0, 0), (-1, -1), 4),
                           ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
    story += [t, Spacer(1, 4),
              Paragraph(esc(f"{len(rows)} features in {len(epics)} epics. Each feature moves through Design (a spec "
                            "by /architect), Build (/develop, with milestones), then Verify, Test, Review and Document "
                            "as its workflow tier asks. \"Next step\" is the first unticked box in the scope."), S_SMALL),
              Spacer(1, 6)]

    # overview table, in the scope's recommended build order
    head = ["#", "Feature", "Epic · Phase", "Status", "Where it is", "Next step"]
    data = [[Paragraph(h, S_HEAD) for h in head]]
    styles = [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
              ("VALIGN", (0, 0), (-1, -1), "TOP"), ("GRID", (0, 0), (-1, -1), 0.3, LINE),
              ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
              ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5)]
    for i, r in enumerate(rows, start=1):
        f = features.get(r["id"], {"boxes": [], "tags": []})
        where, cmd = next_step(f, r["status"])
        now = where_it_is(f, r["status"])
        p, bg = chip(r["status"], STATUS_COLORS.get(r["status"], ("#f1f5f9", "#334155")))
        data.append([Paragraph(esc(r["id"]), S_CELL_B), para(r["name"], S_CELL), para(r["phase"], S_CELL), p,
                     para(now, S_CELL), para(f"`{cmd}`" if cmd else where, S_CELL)])
        styles.append(("BACKGROUND", (3, i), (3, i), colors.HexColor(bg)))
        if i % 2 == 0:
            styles.append(("BACKGROUND", (0, i), (2, i), colors.HexColor("#f8fafc")))
    t = Table(data, colWidths=[8 * mm, 46 * mm, 30 * mm, 19 * mm, 30 * mm, 47 * mm], repeatRows=1)
    t.setStyle(TableStyle(styles))
    story += [Paragraph("All features, in recommended build order", S_H1), t]

    # one card per feature, grouped by epic in file order
    for name, link in epics:
        story += [PageBreak(), Paragraph(f"Epic: {esc(name)}", S_H1),
                  Paragraph(esc(f"Source: docs/scope/{link}"), S_SMALL), Spacer(1, 4)]
        status_by_id = {r["id"]: r["status"] for r in rows}
        for fid, f in features.items():
            if f["epic"] != name:
                continue
            story.append(feature_card(f, status_by_id.get(fid, "unlisted")))

    if deferred:
        story += [PageBreak(), Paragraph("Deferred (kept so the plan stays honest)", S_H1)]
        for d in deferred:
            story.append(Paragraph("• " + md(d["text"]) + f' <font color="#616e7c">({esc(d["epic"])})</font>', S_BODY))
            story.append(Spacer(1, 2))

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    doc = SimpleDocTemplate(OUT, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=14 * mm,
                            bottomMargin=16 * mm, title="YZI Works feature status", author="YZI Works")
    doc.generated = generated
    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    return OUT, len(rows)


def feature_card(f, status):
    parts = []
    tags = [t for t in f["tags"] if t not in STATUS_COLORS]
    head = f'{esc(f["id"])}. {esc(f["title"])}'
    tag_txt = "".join(f'  <font size="8" color="#92400e">{esc(t)}</font>' for t in tags)
    p, bg = chip(status, STATUS_COLORS.get(status, ("#f1f5f9", "#334155")))
    ht = Table([[Paragraph(head + tag_txt, S_H2), p]], colWidths=[150 * mm, 30 * mm])
    ht.setStyle(TableStyle([("BACKGROUND", (1, 0), (1, 0), colors.HexColor(bg)), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                            ("LEFTPADDING", (0, 0), (-1, -1), 0), ("LEFTPADDING", (1, 0), (1, 0), 5),
                            ("LINEBELOW", (0, 0), (-1, 0), 0.6, ACCENT)]))
    parts.append(ht)

    # stage strip
    cells = stages_of(f, status)
    row1 = [Paragraph(s, style("sh", 7, BOLD, color=MUTED, leading=8.5)) for s in STAGES]
    row2, st = [], [("GRID", (0, 0), (-1, -1), 0.3, LINE), ("TOPPADDING", (0, 0), (-1, -1), 2),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 2), ("LEFTPADDING", (0, 0), (-1, -1), 3)]
    for i, s in enumerate(STAGES):
        state, text = cells[s]
        bg, fg = STAGE_COLORS[state]
        row2.append(Paragraph(f'<font color="{fg}">{esc(text) or "–"}</font>', style("sv", 7.5, leading=9)))
        st.append(("BACKGROUND", (i, 1), (i, 1), colors.HexColor(bg)))
    strip = Table([row1, row2], colWidths=[30 * mm] * 6)
    strip.setStyle(TableStyle(st))
    parts += [Spacer(1, 3), strip, Spacer(1, 3)]

    # facts
    facts = []
    if f["desc"]:
        facts.append(("What", " ".join(f["desc"])))
    if f["done_when"]:
        facts.append(("Done when", f["done_when"]))
    for spec in f["specs"]:
        info = spec_info(spec)
        docs = f"`{info['rel']}`" + "".join(f", `{e}`" for e in info["extra"])
        facts.append((f"Spec {info['num']}", f"**{info['status']}**. {docs}"))
    if f["code"]:
        facts.append(("Code", f["code"]))
    facts.append(("Scope", f"`{f['scope_file']}`, section {f['section']}"))
    where, cmd = next_step(f, status)
    facts.append(("Next step", where + (f". Run `{cmd}`" if cmd else "")))
    rows = [[Paragraph(k, style("fk", 7.5, BOLD, color=MUTED, leading=9.5)), para(v, S_CELL)] for k, v in facts]
    ft = Table(rows, colWidths=[22 * mm, 158 * mm])
    ft.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                            ("TOPPADDING", (0, 0), (-1, -1), 1.2), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.2)]))
    parts.append(ft)

    # milestones under Build
    for box in f["boxes"]:
        if box["milestones"]:
            ml = []
            for m in box["milestones"]:
                mark = '<font color="#166534"><b>done</b></font>' if m["done"] else '<font color="#92400e"><b>open</b></font>'
                ml.append([Paragraph(mark, S_CELL), para(m["label"], S_CELL)])
            mt = Table(ml, colWidths=[12 * mm, 146 * mm], hAlign="RIGHT")
            mt.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                                    ("TOPPADDING", (0, 0), (-1, -1), 0.8), ("BOTTOMPADDING", (0, 0), (-1, -1), 0.8)]))
            parts += [Paragraph("Build milestones", style("ml", 7.5, BOLD, color=MUTED, space_before=2)), mt]
    parts.append(Spacer(1, 8))
    return KeepTogether(parts)


def hook_wants_rebuild():
    """--hook mode (Claude Code PostToolUse): rebuild only when the edited file is a scope or spec markdown."""
    import json
    try:
        payload = json.load(sys.stdin)
    except Exception:
        return False
    tool_input = payload.get("tool_input") or {}
    path = (tool_input.get("file_path") or tool_input.get("path") or "").replace("\\", "/").lower()
    return path.endswith(".md") and ("/docs/scope/" in path or "/docs/specs/" in path)


if __name__ == "__main__":
    if "--hook" in sys.argv:
        # Never block or clutter the session: skip quietly unless a scope or spec file changed, and report a
        # failure as a one line warning instead of an error.
        if not hook_wants_rebuild():
            sys.exit(0)
        try:
            build()
        except Exception as e:
            print(f"feature-status-pdf: could not rebuild ({e})", file=sys.stderr)
        sys.exit(0)
    out, n = build()
    print(f"Wrote {os.path.relpath(out, ROOT)} ({n} features)")
    sys.exit(0)

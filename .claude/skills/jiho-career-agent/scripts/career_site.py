#!/usr/bin/env python3
"""웹사이트형 포트폴리오(assets/site.html)를 brief에서 만든다. career_packet.build가 부른다.

2026-11-30 사용자 결정: 16:9 슬라이드 포트폴리오와 함께 웹사이트형도 기본으로 만든다(구조는 'B 다크 제품 페이지' 시안).
회사 톤앤매너는 brief.portfolio.site로 맞춘다:
  {"mode": "dark"|"light", "accent": "#RRGGBB", "accent2": "#RRGGBB", "font": "sans"|"mono"|"serif",
   "shape": "soft"|"sharp", "tone_basis": "이 회사에 이 테마를 고른 근거(홈페이지·공고에서 본 것)"}
회사 로고·브랜드 색을 그대로 베끼지 않는다. 분위기(밝기·글꼴·모서리)만 맞춘다.
"""
import base64
import html
import json
import re
from pathlib import Path

SITE_TEMPLATE = Path(__file__).resolve().parent.parent / "assets" / "site.html"
MODES, FONTS, SHAPES = {"dark", "light"}, {"sans", "mono", "serif"}, {"soft": 18, "sharp": 6}
IMG_DIR = SITE_TEMPLATE.parent / "img"


def _shot(name) -> str:
    """프로젝트 화면 이미지를 data URI로. 파일이 없으면 빈 문자열(검수에서 걸린다)."""
    p = IMG_DIR / str(name or "")
    if not name or not p.is_file():
        return ""
    mime = "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
    return f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()


STACK = ["Java", "Spring", "JSP", "MyBatis", "Oracle", "MySQL", "Linux", "JavaScript", "Claude Code", "Claude API", "Gemini API", "SQLD", "ADsP", "네트워크관리사 2급"]


def esc(s) -> str:
    return html.escape(str(s if s is not None else ""), quote=True)


def eul(word: str) -> str:
    """목적격 조사: 받침이 있으면 '을', 없거나 한글이 아니면 '를'."""
    c = word[-1:] if word else ""
    return word + ("을" if "가" <= c <= "힣" and (ord(c) - 0xAC00) % 28 else "를")


def _mix(c: str, o: str, t: float) -> str:
    a, b = [int(c[i:i + 2], 16) for i in (1, 3, 5)], [int(o[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(a, b))


def site_config(brief: dict) -> dict:
    p = brief.get("portfolio", {})
    s = dict(p.get("site") or {})
    s.setdefault("mode", "dark")
    s.setdefault("accent", p.get("accent", "#2457d6"))
    s.setdefault("font", "sans")
    s.setdefault("shape", "soft")
    return s


def validate_site(brief: dict, rep) -> None:
    s = site_config(brief)
    if s["mode"] not in MODES:
        rep.err(f"portfolio.site.mode는 {sorted(MODES)} 중 하나입니다")
    if s["font"] not in FONTS:
        rep.err(f"portfolio.site.font는 {sorted(FONTS)} 중 하나입니다")
    if s["shape"] not in SHAPES:
        rep.err(f"portfolio.site.shape는 {sorted(SHAPES)} 중 하나입니다")
    for k in ("accent", "accent2"):
        if s.get(k) and not re.fullmatch(r"#[0-9a-fA-F]{6}", s[k]):
            rep.err(f"portfolio.site.{k}는 #RRGGBB 형식이어야 합니다")
    if not (brief.get("portfolio", {}).get("site") or {}).get("tone_basis"):
        rep.warn("portfolio.site.tone_basis가 없습니다. 웹사이트형 포트폴리오 테마를 회사 톤앤매너에 맞춘 근거를 적으세요")


def render_site(brief: dict, profile: dict, projects: list, deck_href: str = "portfolio.html") -> str:
    meta, p = brief["meta"], brief["portfolio"]
    s = site_config(brief)
    company = meta.get("company_display") or meta["company"]
    gen = meta.get("generic")  # 범용 패킷: 회사 이름 대신 직무로 부른다
    why_head = meta["role"] if gen else meta["company"]
    cov, hero, co = p.get("cover") or {}, p.get("hero") or {}, brief.get("company") or {}
    dark = s["mode"] == "dark"
    accent = s["accent"]
    a = _mix(accent, "#ffffff", .38) if dark else accent           # 어두운 배경에서는 밝게
    a2 = s.get("accent2") or ("#3ddc97" if dark else _mix(accent, "#000000", .35))
    if dark and s.get("accent2"):
        a2 = _mix(a2, "#ffffff", .3)

    h1 = "<br>".join(esc(x) for x in (cov.get("headline") or hero.get("title", "")).split("\n"))
    hl = cov.get("highlight")
    if hl and esc(hl) in h1:
        h1 = h1.replace(esc(hl), f"<span>{esc(hl)}</span>", 1)

    cards = [dict(profile["highlights"][k]) for k in p.get("highlights", [])[:4] if k in profile.get("highlights", {})]
    for c in cards:
        c["n"] = str(c["n"]).replace("{N}", str(len(projects)))
    kpis = (f'<div class="kpis rv" style="--n:{len(cards)}">' + "".join(
        f'<div><b>{esc(c["n"])}<small>{esc(c["u"])}</small></b><span>{esc(c["h"])} · {esc(c["p"])}</span></div>' for c in cards) + "</div>") if cards else ""

    srcs = co.get("sources", [])

    def src_tag(x):
        if x.get("type") == "interpretation":
            return "<small>제 해석 · 위 사실을 바탕으로</small>"
        ok = [srcs[j] for j in x.get("src", []) if isinstance(j, int) and 0 <= j < len(srcs)]
        return f'<small>출처 · {esc(" / ".join(o.get("title", "") for o in ok))}{" · " + esc(ok[0].get("read_on", "")) + " 확인" if ok else ""}</small>'
    why = ""
    if co.get("analysis"):
        why += (f'<h2 id="why">Why {esc(why_head)}</h2><p class="big">{esc(co.get("analysis_title") or eul(company) + " 이렇게 읽었습니다")}</p><div class="cards">'
                + "".join(f'<div class="card rv{" interp" if x.get("type") == "interpretation" else ""}"><h3>{esc(x.get("label"))}</h3><p>{esc(x.get("finding"))}</p>{src_tag(x)}</div>' for x in co["analysis"][:6]) + "</div>")
    lead = co.get("motivation") or (p.get("why") or {}).get("paragraphs", [])
    rows = cov.get("match") or [{"duty": r.get("duty"), "mine": r.get("experience")} for r in p.get("fit", [])[:3]]
    if lead or rows:
        if not why:
            why = f'<h2 id="why">Why {esc(why_head)}</h2>'
        why += (f'<p class="big" style="margin-top:44px">{esc((p.get("why") or {}).get("title", "지원 이유"))}</p><div class="why rv"><div class="lead">'
                + "".join(f"<p>{esc(x)}</p>" for x in lead) + '</div><ul class="match">'
                + "".join(f'<li><b>{esc(r.get("duty"))}</b><span>{esc(r.get("mine"))}</span></li>' for r in rows[:3]) + "</ul></div>")

    tabs, pdata = [], []
    for i, pr in enumerate(projects):
        base = profile["projects"][pr["id"]]
        tabs.append(f'<button role="tab" aria-selected="{"true" if i == 0 else "false"}" aria-controls="panel" data-i="{i}"><b>{esc(base["title"])}</b><span>{esc(base.get("stack", ""))}</span></button>')
        vis = base.get("visual") or {}
        pdata.append({"img": _shot(vis.get("img")), "img2": _shot(vis.get("img2")), "tall": vis.get("type") == "phone", "tall2": bool(vis.get("phone2")), "title": base["title"],
                      "kind": base.get("kind", ""), "headline": pr.get("headline") or base.get("headline", ""), "summary": pr.get("summary") or base.get("summary", ""),
                      "role": base.get("role", ""), "verify": pr.get("verify") or base.get("verify", []), "scope": base.get("scope_note", ""),
                      "links": [l for l in base.get("links", []) if str(l.get("url", "")).startswith("https://")]})

    career = []
    now = profile.get("now")
    for e in ([now] if now else []) + list(profile["experience"]):
        career.append(f'<article class="rv"><time class="mono">{esc(e["period"])}</time><h3>{esc(e["org"])} · {esc(e["title"])}</h3><ul>' + "".join(f"<li>{esc(x)}</li>" for x in e["points"]) + "</ul></article>")

    values = {
        "MODE": s["mode"], "FONT": s["font"], "RADIUS": str(SHAPES[s["shape"]]), "C_A": a, "C_A2": a2,
        "PAGE_TITLE": esc(f"김지호 · {meta['role']} 포트폴리오" if gen else f"김지호 · {company} {meta['role']} 지원 포트폴리오"), "DECK_HREF": esc(deck_href),
        "KICKER": esc(cov.get("kicker") or hero.get("eyebrow", "")), "H1": h1, "LEAD": esc(hero.get("lead", "")), "KPIS": kpis, "WHY": why,
        "TABS": "".join(tabs), "CAREER": "".join(career), "STACK": "".join(f"<span>{esc(x)}</span>" for x in STACK),
        "FOOT": esc(("" if gen else f"{company} {meta['role']} 지원을 위해 만들었습니다 · ") + f" AI·HTML 프로젝트는 개인 학습·실습 작업물이며 고객사와 데이터는 가상입니다 · 팀 프로젝트는 역할을 따로 적었습니다 · {meta['date']} 작성, 외부 스크립트·추적 코드 없음"),
        "PDATA": json.dumps(pdata, ensure_ascii=False).replace("</", "<\\/"),
    }
    out = SITE_TEMPLATE.read_text(encoding="utf-8")
    for k, v in values.items():
        out = out.replace("{{" + k + "}}", v)
    left = re.findall(r"\{\{[A-Z_0-9]+\}\}", out)
    if left:
        raise ValueError(f"site 템플릿 자리 표시자가 남았습니다: {left}")
    return out

#!/usr/bin/env python3
"""김지호 지원서 패킷 조립·검사 도구 (표준 라이브러리만 사용).

이 스크립트는 글을 쓰지 않는다. 공고 분석·자기소개서·포트폴리오 문장은 Claude가
brief JSON에 직접 쓰고, 이 도구는 그 내용을
  1) profile.json의 근거 ID·금지 주장·숫자 맥락·분량 규칙으로 검사하고
  2) 회사/직무/날짜/버전 폴더에 덮어쓰지 않고 파일로 조립한다.

사용법
  python3 career_packet.py check  BRIEF.json
  python3 career_packet.py build  BRIEF.json [--out DIR] [--attach FILE ...]
  python3 career_packet.py count  FILE.txt
"""
from __future__ import annotations

import argparse
import base64
import datetime as dt
import html
import json
import re
import shutil
import urllib.parse
import sys
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
PROFILE_PATH = SKILL_DIR / "references" / "profile.json"
TEMPLATE_PATH = SKILL_DIR / "assets" / "portfolio.html"
DEFAULT_OUT = Path.cwd() / "applications"

TRACKS = {"ax": "AX 개발", "onboarding": "온보딩·기술지원"}
DEFAULT_RANGE = (2000, 3000)  # 분량 제한이 없을 때 공백 포함 권장 범위
SECTION_RANGE = (500, 700)  # 문항(소제목)별 본문 공백 포함 권장 범위

# 근거 없이 쓰면 안 되는 표현. (패턴, 설명). 같은 문장에 부정 표현이 있으면 경고로 낮춘다.
BANNED = [
    (r"합격\s*(을\s*)?보장", "합격 보장 표현"),
    (r"최고의|최고\s*수준|완벽(한|하게)|혁신적|패러다임|시너지|극대화", "과장된 추상어"),
    (r"(AI|에이전트|자동화)\s*전문가", "전문가 페르소나"),
    (r"MCP\s*서버를?\s*(직접\s*)?(만들었|개발했|제작했|구축했|운영했)", "MCP 서버 제작 경험(미확인)"),
    (r"Claude\s*Team\s*(관리자|을\s*운영|운영)", "Claude Team 관리자 경험(미확인)"),
    (r"서브\s*에이전트를?\s*(직접\s*)?(만들었|제작했|운영했)", "서브에이전트 제작 경험(미확인)"),
    (r"수상|우승|입상|대상을\s*받", "해커톤 수상·순위(미확인)"),
    (r"정확도\s*100|100\s*%\s*정확", "정확도 100% 주장"),
    (r"(시간|업무|문의|비용)[^.。\n]{0,12}\d+\s*%\s*(절감|단축|감소|줄)", "측정되지 않은 성과 수치"),
    (r"만족도\s*\d|만족도가\s*(높|올)", "측정되지 않은 만족도"),
    (r"(PM|PL)\s*(으로서|로서|을\s*맡|로\s*총괄|총괄)", "공식 PM·PL 총괄 표현"),
    (r"(전체|모든)\s*(서비스|코드|기능)를?\s*(혼자|단독)", "팀 결과물 단독 개발 표현"),
    (r"DBA|튜닝\s*전문", "DBA 전문성(미확인)"),
    (r"반도체\s*장비를?\s*(제어|개발|다뤄\s*봤)", "반도체 장비 경험(미확인)"),
    (r"상용\s*(운영|서비스)\s*(중|하고|했)", "상용 운영 주장"),
    (r"벤치마킹(했|하였|을\s*진행)", "특정 기관 벤치마킹(미확인)"),
]
NEGATION = re.compile(r"없습니다|없었|않았|않습니다|아직|미확인|아닙니다|아니라|처음")

# 숫자 옆에 반드시 있어야 할 맥락 (숫자 패턴, 맥락 패턴, 설명)
NUMBER_CONTEXT = [
    (r"300\s*명", r"교육|시연|이용자|사용자", "약 300명은 교육 대상 규모"),
    (r"44\s*장", r"교육|자료|슬라이드", "44장은 교육자료 장수"),
    (r"13\s*개", r"도구", "13개는 에이전트 도구 수"),
    (r"172\s*건", r"시험|테스트", "172건은 팀 계산 엔진 시험"),
    (r"8\s*건", r"가상|시험|공고", "8건은 가상 공고 추출 시험"),
]

PRIVATE = [
    (r"01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}", "전화번호"),
    (r"[\w.+-]+@[\w-]+\.[\w.]+", "이메일"),
    (r"생년월일|주민등록", "생년월일·주민번호"),
    (r"공백기|퇴사\s*사유|계약\s*만료", "퇴사·공백 설명(공개 화면 금지)"),
]
INTERNAL_ONLY = [
    (r"미확인|확인\s*필요|근거\s*ID|fact\s*id", "내부 검토 표현"),
]


class Report:
    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []
        self.stats: dict[str, object] = {}

    def err(self, msg: str) -> None:
        self.errors.append(msg)

    def warn(self, msg: str) -> None:
        self.warnings.append(msg)

    @property
    def ok(self) -> bool:
        return not self.errors

    def text(self) -> str:
        out = []
        for k, v in self.stats.items():
            out.append(f"- {k}: {v}")
        out += [f"- 오류: {e}" for e in self.errors]
        out += [f"- 경고: {w}" for w in self.warnings]
        if not self.errors and not self.warnings:
            out.append("- 오류·경고 없음")
        return "\n".join(out)


def load_json(path: Path) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_profile() -> dict:
    return load_json(PROFILE_PATH)


def char_counts(text: str) -> tuple[int, int]:
    """(공백 포함, 공백 제외) 글자 수."""
    t = text.replace("\r", "")
    return len(t), len(re.sub(r"\s", "", t))


def letter_text(brief: dict, with_headings: bool = True) -> str:
    parts = []
    for s in brief.get("cover_letter", []):
        if with_headings:
            parts.append(s.get("heading", ""))
        parts.append(s.get("body", "").strip())
    return "\n\n".join(parts)


def sentences(text: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?。])\s+|\n+", text) if s.strip()]


def scan_banned(label: str, text: str, rep: Report) -> None:
    for sent in sentences(text):
        for pat, why in BANNED:
            m = re.search(pat, sent)
            if not m:
                continue
            if why == "측정되지 않은 성과 수치" and re.search(r"목표|겠습니다", sent):
                continue  # 입사 후 목표는 목표라고 밝히면 쓸 수 있다(2026-12-24 사용자 지시)
            msg = f"{label}: {why} - \"{sent.strip()[:70]}\""
            if NEGATION.search(sent):
                rep.warn(msg + " (부정 문맥이라 경고로 처리, 의도 확인)")
            else:
                rep.err(msg)


def scan_numbers(label: str, text: str, rep: Report) -> None:
    for num, ctx, why in NUMBER_CONTEXT:
        for m in re.finditer(num, text):
            window = text[max(0, m.start() - 45): m.end() + 45]
            if not re.search(ctx, window):
                rep.err(f"{label}: '{m.group(0)}' 주변에 맥락이 없습니다 ({why}) - \"{window.strip()}\"")


def scan_private(label: str, text: str, rep: Report, public: bool) -> None:
    for pat, why in PRIVATE:
        if re.search(pat, text):
            if public:
                rep.err(f"{label}: 공개 화면에 {why}가 들어 있습니다")
            elif why.startswith("퇴사"):
                rep.warn(f"{label}: {why} 언급. 공고가 묻지 않았다면 빼세요")
    if public:
        for pat, why in INTERNAL_ONLY:
            if re.search(pat, text, re.I):
                rep.err(f"{label}: 제출용 화면에 {why}가 섞였습니다")


AI_TELLS = [
    (r"가장 가깝다고 생각해 지원", 1, "'가장 가깝다고 생각해 지원했습니다' 공식 문장"),
    (r"(배웠습니다|알게 되었습니다|깨달았습니다)", 2, "'~배웠습니다'류 교훈 문장"),
    (r"을 통해|를 통해|에 있어서|함에 있어", 2, "번역투 표현(~을 통해, ~에 있어서)"),
    (r"(흐름|지점|역량|시너지|인사이트)", 6, "추상어(흐름·지점·역량 등)"),
]


def scan_ai_tells(brief: dict, rep: Report) -> None:
    """AI가 쓴 티가 나는 신호를 경고로 알린다(오류 아님). 기준은 writing-guide.md."""
    secs = brief.get("cover_letter", [])
    body = "\n".join(s.get("body", "") for s in secs)
    for pat, limit, why in AI_TELLS:
        n = len(re.findall(pat, body))
        if n > limit:
            rep.warn(f"AI 티: {why}가 {n}번 나옵니다(권장 {limit}번 이하)")
    dots = body.count("·")
    if secs and dots > 6 * len(secs):
        rep.warn(f"AI 티: 가운뎃점(·) 나열이 {dots}개로 많습니다")
    heads = [s.get("heading", "") for s in secs]
    if len(heads) >= 3 and all(h.endswith("습니다") for h in heads):
        rep.warn("AI 티: 소제목이 모두 '~습니다'로 끝나는 같은 모양입니다")
    ends = [re.findall(r"[^.]+[.]\s*$", s.get("body", "").strip())[-1:] for s in secs]
    tails = [e[0].strip()[-6:] for e in ends if e]
    if len(tails) >= 3 and len(set(tails)) < len(tails) - 1:
        rep.warn("AI 티: 여러 문단이 같은 말투로 끝납니다")


def _strings(x: object) -> list[str]:
    """dict·list 안의 글자만 모은다(근거 장 검사용). evidence ID는 글이 아니라서 뺀다."""
    if isinstance(x, str):
        return [x]
    if isinstance(x, list):
        return [t for v in x for t in _strings(v)]
    if isinstance(x, dict):
        return [t for k, v in x.items() if k not in ("evidence", "type") for t in _strings(v)]
    return []


def portfolio_texts(brief: dict) -> list[tuple[str, str]]:
    p = brief.get("portfolio", {})
    out: list[tuple[str, str]] = []
    hero = p.get("hero", {})
    for k in ("eyebrow", "title", "lead"):
        out.append((f"portfolio.hero.{k}", hero.get(k, "")))
    why = p.get("why", {})
    out.append(("portfolio.why.title", why.get("title", "")))
    for i, para in enumerate(why.get("paragraphs", [])):
        out.append((f"portfolio.why.paragraphs[{i}]", para))
    for i, row in enumerate(p.get("fit", [])):
        out.append((f"portfolio.fit[{i}]", row.get("duty", "") + " " + row.get("experience", "")))
    for i, row in enumerate((p.get("plan") or {}).get("items", [])):
        out.append((f"portfolio.plan[{i}]", " ".join(str(row.get(k, "")) for k in ("goal", "how", "measure", "basis", "duty", "stuck", "output"))
                    + " " + " ".join(f'{x.get("when", "")} {x.get("do", "")}' for x in row.get("steps", []))))
    flow = p.get("flow", {})
    out.append(("portfolio.flow", " ".join([flow.get("title", ""), flow.get("caption", "")] + [s.get("label", "") + " " + s.get("desc", "") for s in flow.get("steps", [])])))
    for i, pr in enumerate(p.get("projects", [])):
        out.append((f"portfolio.projects[{i}]", " ".join([pr.get("headline", ""), pr.get("summary", "")] + pr.get("verify", []))))
    out.append(("portfolio.closing", p.get("closing", "")))
    for i, pf in enumerate(p.get("proof", [])):
        out.append((f"portfolio.proof[{i}]", " ".join(_strings(pf))))
    cov = p.get("cover") or {}
    out.append(("portfolio.cover", " ".join([cov.get("kicker", ""), cov.get("headline", ""), cov.get("who", ""), cov.get("match_note", "")] + cov.get("keywords", []))))
    for i, r in enumerate(cov.get("match", [])):
        out.append((f"portfolio.cover.match[{i}]", r.get("duty", "") + " " + r.get("mine", "")))
    co = brief.get("company") or {}
    for i, x in enumerate(co.get("points", [])):
        out.append((f"company.points[{i}]", x))
    for i, a in enumerate(co.get("analysis", [])):
        out.append((f"company.analysis[{i}]", a.get("label", "") + " " + a.get("finding", "")))
    for i, x in enumerate(co.get("motivation", [])):
        out.append((f"company.motivation[{i}]", x))
    out.append(("company.title", co.get("title", "")))
    out.append(("company.public_basis", co.get("public_basis", "")))
    return out


# 채용 플랫폼 도메인. 기업 분석에는 이 밖의 출처(공식 홈페이지·기사·검색)가 하나 이상 있어야 한다.
JOB_BOARDS = ("jobkorea.co.kr", "saramin.co.kr", "wanted.co.kr", "rememberapp.co.kr", "incruit.com", "catch.co.kr", "jobplanet.co.kr")


def validate_company_research(brief: dict, rep: "Report") -> None:
    """기업 분석·지원 동기 규칙 (2026-11-30 사용자 결정: 자소서 첫 문항과 포트폴리오 앞부분에 기업 분석과 지원 이유를 넣는다)."""
    co = brief.get("company") or {}
    blocked = co.get("research_blocked")
    srcs = co.get("sources", [])
    outside = [s for s in srcs if s.get("url") and not any(b in s["url"] for b in JOB_BOARDS)]
    if not outside and not brief.get("meta", {}).get("generic"):  # 범용 패킷은 특정 회사가 없다
        msg = "company.sources에 채용 플랫폼 밖의 출처(공식 홈페이지·기사·검색 결과)가 없습니다. 스킬 1-1대로 조사하세요"
        (rep.warn if blocked else rep.err)(msg + (f" (조사 막힘: {blocked})" if blocked else ""))
    analysis = co.get("analysis", [])
    if len(analysis) < 3:
        (rep.warn if blocked else rep.err)("company.analysis(기업 분석)는 3개 이상이어야 합니다: 사업·제품, 고객·시장, 최근 움직임, 이 직무가 풀 문제")
    for i, a in enumerate(analysis):
        if not a.get("label") or not a.get("finding"):
            rep.err(f"company.analysis[{i}]: label과 finding이 필요합니다")
        if a.get("type", "fact") not in {"fact", "interpretation"}:
            rep.err(f"company.analysis[{i}].type은 fact 또는 interpretation입니다")
        idx = a.get("src", [])
        if a.get("type", "fact") == "fact" and not idx:
            rep.err(f"company.analysis[{i}]: 사실(fact)에는 출처 번호(src)가 필요합니다. 추론이면 type을 interpretation으로")
        for j in idx:
            if not isinstance(j, int) or not 0 <= j < len(srcs):
                rep.err(f"company.analysis[{i}]: 출처 번호 {j}가 company.sources 범위를 벗어납니다")
    if not co.get("motivation"):
        rep.err("company.motivation(지원 이유)이 비어 있습니다. 기업 분석에서 무엇을 보고 왜 지원하는지 2~3문장")
    cl = brief.get("cover_letter", [])
    fixed = (brief.get("meta", {}).get("limits") or {}).get("fixed_questions")
    if cl and fixed and not any(s.get("kind") == "motivation" for s in cl):
        rep.err("회사가 정한 문항(fixed_questions) 중 지원 동기 문항에 kind: motivation을 달고 기업 분석을 반영하세요")
    elif cl and not fixed and cl[0].get("kind") != "motivation":
        rep.err("cover_letter[0]은 기업 분석과 지원 이유를 담은 지원 동기 문항이어야 합니다(kind: motivation)")


def quoted(text: str) -> list[str]:
    """본문 따옴표 안의 문장(10자 이상). 짧은 강조 따옴표는 추천사로 보지 않는다."""
    return [q.strip() for q in re.findall(r'["“]([^"“”]{10,})["”]', text)]


def validate_reference(brief: dict, profile: dict, rep: "Report") -> None:
    """동료 추천사 문항(2026-12-30 사용자 지시). 실명이 붙는 남의 말이라 원문과 한 글자라도 다르면 막는다."""
    meta, refs = brief.get("meta", {}), profile.get("testimonials", [])
    secs = [c for c in brief.get("cover_letter", []) if c.get("kind") == "reference"]
    lim = meta.get("limits") or {}
    if not secs:
        if refs and str(meta.get("date", "")) >= "2026-12-30" and not (meta.get("generic") or lim.get("fixed_questions") or lim.get("cover_letter_chars")):
            rep.err("cover_letter: 동료 추천사 문항(kind: reference)이 없다")
        return
    for c in secs:
        qs = quoted(c.get("body", ""))
        if not qs:
            rep.err("추천사 문항에 따옴표로 인용한 추천사 원문이 없다")
        for q in qs:
            who = [r for r in refs if q in r["text"]]
            if not who:
                rep.err(f"추천사 인용이 원문(profile.testimonials)과 다르다: {q[:30]}…")
            elif who[0]["name"] not in c["body"]:
                rep.err(f"추천사를 쓴 사람의 이름({who[0]['name']})이 문항에 없다")
    for i in (brief.get("portfolio") or {}).get("testimonials", []):
        if i not in {r["id"] for r in refs}:
            rep.err(f"portfolio.testimonials: 알 수 없는 추천사 ID '{i}'")


def validate_stages(brief: dict, rep: "Report") -> None:
    """건너뛰기 방지(2026-12-23 사용자 지시: "앞으로 규칙을 절대 어기지마 왜 니마음대로 건너뛰어").
    이 날짜부터 쓰는 brief는 문서 재독·인재상 대조·합격 자소서 비교·30초 읽기 기록이 없으면 빌드되지 않는다."""
    meta = brief.get("meta", {})
    if meta.get("generic") or str(meta.get("date", "")) < "2026-12-23":
        return
    st = brief.get("stages") or {}
    if st.get("docs_read") != meta.get("date"):
        rep.err("stages.docs_read: 이 묶음을 쓰기 전에 SKILL.md, writing-guide.md, recruiter-review.md 전문을 다시 읽고 meta.date와 같은 날짜를 적는다")
    def blocked(x): return isinstance(x, dict) and len(str(x.get("blocked", ""))) >= 20
    v = st.get("values")
    if not (blocked(v) or (isinstance(v, list) and v and all(i.get("value") and i.get("where") for i in v))):
        rep.err("stages.values: 2단계 인재상 대조표가 없다 [{value, source, where}] (못 했으면 {blocked: 시도한 것과 막힌 이유})")
    p = st.get("pass_essays")
    if not (blocked(p) or (isinstance(p, list) and len(p) >= 3 and all(i.get("url") and i.get("spec") and i.get("takeaway") for i in p))):
        rep.err("stages.pass_essays: 4단계 스펙 낮은 합격 자소서 3편 이상이 없다 [{url, spec, takeaway}] (못 했으면 {blocked: 시도한 것과 막힌 이유})")
    if str(meta.get("date", "")) >= "2026-12-25":  # 2026-12-24 사용자 지시: 입사 후 개선할 것을 수치 목표로
        items = ((brief.get("portfolio") or {}).get("plan") or {}).get("items") or []
        if not (2 <= len(items) <= 3 and all(i.get(k) for i in items for k in ("area", "n", "goal", "how", "measure", "basis"))):
            rep.err("portfolio.plan.items: 입사 후 개선 목표 2~3개가 없다 [{area, n(목표 수치), goal, how, measure(재는 법), basis(목표의 근거)}]")
        goal = [b for b in (str(c.get("body", "")) for c in brief.get("cover_letter", [])) if ("목표" in b and "%" in b)
                or any("목표" in x and re.search(r"\d+\s*(?:%|건|회|분|시간)", x) for x in sentences(b))]
        if not goal:
            rep.err("cover_letter: 입사 후 개선 목표(몇 % 이상, 또는 누락 0건처럼 셀 수 있는 값, '목표'라고 밝힘)가 자기소개서에 없다")
        # 2026-12-30 사용자 지시: 직무를 더 자세히 분석해 무엇을 어떻게 줄일지 구체적으로
        if str(meta.get("date", "")) >= "2026-12-30":
            if not all(i.get("duty") and i.get("stuck") and i.get("output") and len(i.get("steps") or []) == 3
                       and all(x.get("when") and x.get("do") for x in i["steps"]) for i in items):
                rep.err("portfolio.plan.items: 업무별 실행 계획이 없다 [{duty(공고 업무 문장), stuck(막힐 만한 곳, 내 해석), steps 3개[{when, do}], output(남기는 것)}]")
            if not any(len(set(re.findall(r"첫 주|첫 달|(?:두|석|넉|여섯) 달|반년", b))) >= 2 for b in goal):
                rep.err("cover_letter: 개선안 문항에 언제 무엇을 할지가 없다(첫 주·첫 달·석 달·여섯 달 중 두 시점 이상)")
    r = st.get("read30") or {}
    if not (r.get("first_para") and len(r.get("questions") or []) >= 3):
        rep.err("stages.read30: 5단계 30초 읽기 결과(first_para, questions 3개 이상)가 없다")


WEAKNESS = re.compile(r"(?:경력|경험|적)[은이도]? (?:아직 )?(?:없|부족)|처음(?:이지만|입니다|부터 배)|써 보지 않|해 보지 않")


def first_look(brief: dict) -> str:
    """10초 시험에서 별도 에이전트에게 보여 줄 부분: 제목, 맨 위 세 줄, 소제목과 첫 문장만."""
    out = [brief.get("resume_title", ""), "", *(brief.get("lead") or [])]
    for s in brief.get("cover_letter", []):
        out += ["", s.get("heading", ""), (sentences(s.get("body", "")) or [""])[0]]
    return "\n".join(out)


def validate_first_look(brief: dict, rep: "Report") -> None:
    """10초 안에 강점이 보이게(2026-12-30 사용자 승인). 회사가 문항을 정한 공고는 세 줄 요약만 뺀다."""
    meta, lead, secs = brief.get("meta", {}), brief.get("lead") or [], brief.get("cover_letter", [])
    if meta.get("generic") or (str(meta.get("date", "")) < "2026-12-31" and not lead):
        return
    lim = meta.get("limits") or {}
    if not (lim.get("fixed_questions") or lim.get("cover_letter_chars")) and len(lead) != 3:
        rep.err("lead: 맨 위 세 줄(만든 것, 해 본 것, 입사 후 할 것)이 없다")
    for x in lead:
        if "\n" in x or len(x) > 60:
            rep.err(f"lead: 한 줄에 60자까지: {x[:30]}…")
    for i, s in enumerate(secs):
        head = s.get("heading", "")
        if len(head) > 30 and not lim.get("fixed_questions"):
            rep.warn(f"cover_letter[{i}]: 소제목이 {len(head)}자다. 25자 안팎으로 줄인다")
        if any(len(sentences(p)) > 3 for p in s.get("body", "").split("\n")):
            rep.err(f"cover_letter[{i}] '{head[:20]}': 두세 문장마다 줄을 바꾼다")
    if secs:
        ss = sentences(secs[0].get("body", ""))
        if any(WEAKNESS.search(x) for x in ss[:len(ss) // 2]):
            rep.warn("첫 문항 앞쪽 절반에 약점이 나온다. 근거, 회사 업무와의 연결, 약점 순으로 쓴다")
    t = (brief.get("stages") or {}).get("scan10") or {}
    if len(str(t.get("blocked", ""))) < 20 and not (t.get("who") and t.get("why") and t.get("more") is True):
        rep.err("stages.scan10: 10초 시험(who, why, more=true)을 통과한 기록이 없다. 더 읽고 싶지 않다는 답이면 고쳐서 다시 시험한다")


def validate(brief: dict, profile: dict | None = None) -> Report:
    profile = profile or load_profile()
    facts = profile["facts"]
    projects = profile["projects"]
    rep = Report()

    meta = brief.get("meta", {})
    for key in ("company", "role", "track", "date"):
        if not meta.get(key):
            rep.err(f"meta.{key}가 비어 있습니다")
    if meta.get("track") and meta["track"] not in TRACKS:
        rep.err(f"meta.track은 {list(TRACKS)} 중 하나여야 합니다: {meta.get('track')}")
    if meta.get("date") and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", meta["date"]):
        rep.err("meta.date는 YYYY-MM-DD 형식이어야 합니다")
    if not brief.get("resume_title"):
        rep.err("resume_title(이력서 제목)이 비어 있습니다")
    if not brief.get("posting", {}).get("duties"):
        rep.err("posting.duties(주요 업무)가 비어 있습니다")

    sections = brief.get("cover_letter", [])
    if len(sections) < 3:
        rep.err("cover_letter 소제목이 3개 미만입니다")
    hack_sections = 0
    for i, s in enumerate(sections):
        label = f"cover_letter[{i}] '{s.get('heading', '')[:20]}'"
        if not s.get("heading") or not s.get("body"):
            rep.err(f"{label}: heading/body가 비어 있습니다")
        ev = s.get("evidence", [])
        if not ev:
            rep.err(f"{label}: evidence(근거 ID)가 없습니다")
        for e in ev:
            if e not in facts:
                rep.err(f"{label}: 알 수 없는 근거 ID '{e}'")
        if any(e.startswith("hackathon") for e in ev):
            hack_sections += 1
            if i == 0:
                rep.err(f"{label}: 해커톤은 추가 경험입니다. 첫 소제목의 주인공으로 두지 마세요")
    if hack_sections == 0 and meta.get("track") == "ax":
        rep.warn("해커톤 근거를 쓴 문항이 없습니다. AI·개발 계열 공고면 한 문항으로 넣으세요(writing-guide '대충 쓰지 않는다')")
    if hack_sections > 1:
        rep.warn(f"해커톤 근거를 쓴 소제목이 {hack_sections}개입니다. 기존 경력 중심을 유지하세요")

    full = letter_text(brief)
    body_only = letter_text(brief, with_headings=False)
    scan_ai_tells(brief, rep)
    if not meta.get("tone"):
        rep.warn("meta.tone(회사 톤앤매너와 근거)이 비어 있습니다")
    validate_reference(brief, profile, rep)
    validate_first_look(brief, rep)
    lead = "\n".join(brief.get("lead") or [])
    said = full  # 원문 그대로인 추천사 인용은 남의 평가라 과장어 검사에서 뺀다
    for q in quoted(full):
        if any(q in r["text"] for r in profile.get("testimonials", [])):
            said = said.replace(q, "")
    scan_banned("자기소개서", said + "\n" + brief.get("resume_title", "") + "\n" + lead, rep)
    if str(meta.get("date", "")) >= "2026-12-25":  # 2026-12-24 사용자: 가운뎃점은 잡코리아에 입력되지 않는 문자
        for where, txt in (("이력서 제목", brief.get("resume_title", "")), ("맨 위 세 줄", lead), ("자기소개서", full)):
            bad = sorted(set(re.findall(r"[·ㆍ･‧∙•]", txt)))
            if bad:
                rep.err(f"{where}에 잡코리아에서 입력되지 않는 가운뎃점({' '.join(bad)})이 있습니다. '와/과', 쉼표, '/'로 바꾸세요")
    scan_numbers("자기소개서", full, rep)
    scan_numbers("맨 위 세 줄", lead, rep)
    scan_private("자기소개서", full, rep, public=False)

    with_sp, no_sp = char_counts(full)
    b_sp, b_no = char_counts(body_only)
    rep.stats["글자 수(소제목 포함)"] = f"공백 포함 {with_sp}자 / 공백 제외 {no_sp}자"
    rep.stats["글자 수(본문만)"] = f"공백 포함 {b_sp}자 / 공백 제외 {b_no}자"
    limits = meta.get("limits") or {}
    limit = limits.get("cover_letter_chars")
    if limit:
        counted = with_sp if limits.get("count_spaces", True) else no_sp
        if counted > limit:
            rep.err(f"글자 수 {counted}자가 제한 {limit}자를 넘습니다")
        elif counted < limit * 0.8:
            rep.warn(f"글자 수 {counted}자가 제한 {limit}자의 80% 미만입니다")
    else:
        lo, hi = DEFAULT_RANGE
        if any(c.get("kind") == "reference" for c in sections):
            hi += SECTION_RANGE[1]  # 추천사 문항 하나만큼 늘린다
        if not lo <= with_sp <= hi:
            rep.warn(f"분량 제한이 없을 때 권장 범위({lo}~{hi}자, 공백 포함)를 벗어났습니다: {with_sp}자")
        # 문항(소제목)마다 500~700자 (2026-11-26 사용자 요청). limits.section_chars: null 이면 끔
        sec_range = limits.get("section_chars", list(SECTION_RANGE))
        if sec_range:
            slo, shi = sec_range
            for i, sec in enumerate(brief.get("cover_letter", [])):
                n = char_counts(sec.get("body", ""))[0]
                if not slo <= n <= shi:
                    rep.warn(f"cover_letter[{i}] '{sec.get('heading', '')}': 문항 본문 {n}자, 권장 {slo}~{shi}자(공백 포함)")

    for i, row in enumerate(brief.get("mapping", [])):
        if row.get("status") not in {"match", "partial", "gap", "unknown"}:
            rep.err(f"mapping[{i}].status는 match/partial/gap/unknown 중 하나여야 합니다")
        for e in row.get("evidence", []):
            if e not in facts:
                rep.err(f"mapping[{i}]: 알 수 없는 근거 ID '{e}'")
        if row.get("status") in {"match", "partial"} and not row.get("evidence"):
            rep.err(f"mapping[{i}] '{row.get('item', '')[:20]}': 연결했다면 근거 ID가 필요합니다")
    if not brief.get("mapping"):
        rep.err("mapping(공고 요건과 경험 연결)이 비어 있습니다")
    if not brief.get("review"):
        rep.warn("review(채용 담당자 관점 검토 기록)가 비어 있습니다")
    if not brief.get("sources_read"):
        rep.warn("sources_read(이번에 실제로 읽은 저장소·파일)가 비어 있습니다")

    co = brief.get("company") or {}
    if co.get("points") and not co.get("sources"):
        rep.err("company.points(기업 정보)를 쓰려면 company.sources(출처·확인일)가 필요합니다")
    for i, src in enumerate(co.get("sources", [])):
        if not src.get("url") or not src.get("read_on"):
            rep.err(f"company.sources[{i}]: url과 read_on(확인일)이 필요합니다")
    if not co:
        rep.warn("company(기업 조사)가 비어 있습니다. 공고 외 기업 정보를 찾지 못했다면 company.note에 이유를 적으세요")
    validate_company_research(brief, rep)
    import career_site
    career_site.validate_site(brief, rep)

    p = brief.get("portfolio")
    if not p:
        rep.err("portfolio가 비어 있습니다")
    else:
        for key in ("hero", "why", "flow", "projects"):
            if not p.get(key):
                rep.err(f"portfolio.{key}가 비어 있습니다")
        for i, pr in enumerate(p.get("projects", [])):
            if pr.get("id") not in projects:
                rep.err(f"portfolio.projects[{i}]: 알 수 없는 프로젝트 ID '{pr.get('id')}'")
        for i, row in enumerate(p.get("fit", [])):
            for e in row.get("evidence", []):
                if e not in facts:
                    rep.err(f"portfolio.fit[{i}]: 알 수 없는 근거 ID '{e}'")
        for h in p.get("highlights", []):
            if h not in profile.get("highlights", {}):
                rep.err(f"portfolio.highlights: 알 수 없는 숫자 카드 ID '{h}' (profile.highlights에 있는 것만 사용)")
        if p.get("ui") not in (None, "console", "bento"):
            rep.err("portfolio.ui는 console(AI 개발 공고) 또는 bento(그 밖의 공고)만 됩니다")
        for i, pf in enumerate(p.get("proof", [])):
            if pf.get("type") not in ("match", "metric", "story", "split"):
                rep.err(f"portfolio.proof[{i}].type은 match·metric·story·split 중 하나여야 합니다")
            ev = pf.get("evidence") or []
            if not ev or any(e not in profile.get("facts", {}) for e in ev):
                rep.err(f"portfolio.proof[{i}].evidence: profile.facts에 있는 사실 카드 ID가 필요합니다(확인된 수치·일화만 그린다)")
        if len(p.get("highlights", [])) > 4:
            rep.warn("portfolio.highlights는 4개까지만 화면에 나옵니다")
        accent = p.get("accent", "#2457d6")
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", accent):
            rep.err("portfolio.accent는 #RRGGBB 형식이어야 합니다")
        for label, text in portfolio_texts(brief):
            scan_banned(label, text, rep)
            scan_numbers(label, text, rep)
            scan_private(label, text, rep, public=True)
    validate_stages(brief, rep)
    return rep


# ---------------------------------------------------------------- 출력 만들기

def esc(s: object) -> str:
    return html.escape(str(s or ""), quote=True)


def safe_url(url: str) -> str:
    url = str(url or "").strip()
    if url.startswith(("https://", "http://", "#", "mailto:")):
        return esc(url)
    return "#"


def flow_html(steps: list, caption: str = "", small: bool = False) -> str:
    """차례로 강조되는 단계 목록. 클릭 대상이 아니다(커서 기본, 탭 이동 없음)."""
    items = []
    for k, s in enumerate(steps, 1):
        if isinstance(s, str):
            s = {"label": s}
        say = s.get("say") or s.get("desc") or s.get("label")
        if small:
            items.append(f'<li data-say="{esc(say)}">{esc(s.get("label"))}</li>')
        else:
            desc = f"<small>{esc(s['desc'])}</small>" if s.get("desc") else ""
            more = f"<p>{esc(say)}</p>" if say not in (s.get("desc"), s.get("label")) else ""
            items.append(f'<li data-say="{esc(say)}"><span class="ic">{icon(s.get("icon") or ["doc", "tool", "check", "hand", "send", "db"][(k - 1) % 6])}</span>'
                         f'<span class="k">{k:02d}</span><b>{esc(s.get("label"))}</b>{desc}{more}</li>')
    cls = "pflow" if small else "flow"
    cap = f'<p class="cap">{esc(caption)}</p>' if caption else ""
    return (f'<div class="{cls}" style="--n:{len(steps)}">{cap}<ol>{"".join(items)}</ol>'
            f'<p class="status" aria-hidden="true"></p></div>')


def proof_html(pf: dict) -> str:
    """근거 장: 공고 ↔ 수치(match), 전후 수치(metric), 대화 일화(story), 요구 나누기(split).
    같은 HTML을 템플릿의 data-ui(console·bento) 스타일이 다르게 배치한다."""
    t, now = pf["type"], esc(pf.get("now_label") or "현장에서는")
    if t == "match":
        rows = pf["rows"][:3]
        lead = ('<div class="pf-lead" data-a><ol>' + "".join(f"<li>{esc(r['duty'])}</li>" for r in rows) + "</ol>"
                + (f"<p>{esc(pf['gap'])}</p>" if pf.get("gap") else "") + "</div>")
        th = f'<div class="pf-row pf-th" aria-hidden="true"><span>공고 요구</span><span>수치</span><span>내 근거</span><span>{now}</span></div>'
        body = "".join(
            f'<div class="pf-row r{k}" data-a><span class="duty">{esc(r["duty"])}</span><span class="n">{esc(r["n"])}</span>'
            f'<span class="ev"><b>{esc(r["title"])}</b>{esc(r.get("desc", ""))}</span><span class="now"><b>{now}</b>{esc(r.get("now", ""))}</span></div>'
            for k, r in enumerate(rows))
        return f'<div class="pf pf-match">{lead}{th}{body}</div>'
    nowc = f'<div class="pf-nowc" data-a><small>{now}</small><p>{esc(pf.get("now", ""))}</p></div>' if pf.get("now") else ""
    memo = f'<p class="pf-memo" data-a>{esc(pf["note"])}</p>' if pf.get("note") else ""

    def bars(b: dict, a: dict, u: str, cap: str) -> str:
        mx = max(b["value"], a["value"])
        row = lambda x, c: (f'<div class="pf-bar" title="{esc(x["label"])}: {x["value"]}{esc(u)}"><span>{esc(x["label"])}</span>'
                            f'<i class="{c}" style="--w:{x["value"] / mx * 100:.1f}%"></i><b>{x["value"]}{esc(u)}</b></div>')
        return f'<div class="pf-plot card" data-a><small>{esc(cap)}</small>{row(b, "b")}{row(a, "a")}</div>'
    if t == "metric":
        b, a, u = pf["before"], pf["after"], pf.get("unit", "")
        pct = round((b["value"] - a["value"]) / b["value"] * 100)
        pl, per = esc(pf.get("pct_label") or "줄어든 비율"), pf.get("per") or {}
        kp = [(b["label"], b["value"], u, ""), (a["label"], a["value"], u, ""), (pf.get("pct_label") or "줄어든 비율", pct, "%", " hi")]
        kp += [(per["label"], per["value"], per.get("unit", ""), "")] if per else []
        kpis = "".join(f'<div class="card kpi{c}" data-a><small>{esc(l)}</small><b>{esc(v)}<u>{esc(x)}</u></b></div>' for l, v, x, c in kp)
        per_t = f'<span>{esc(per["label"])} {esc(per["value"])}{esc(per.get("unit", ""))}</span>' if per else ""
        return (f'<div class="pf pf-metric"><div class="pf-kpis" style="--n:{len(kp)}">{kpis}</div>{bars(b, a, u, pf.get("caption", ""))}'
                f'<div class="pf-ring" data-a><small>{pl}</small><div class="ring" style="--p:{pct}"><b>{pct}%</b></div>{per_t}</div>'
                f'<div class="pf-how card" data-a><small>어떻게</small><p>{esc(pf.get("how", ""))}</p>{memo.replace(" data-a", "")}</div>{nowc}</div>')
    if t == "story":
        chat = "".join(f'<div class="pf-b {"me" if c.get("me") else "you"}" data-a><small>{esc(c["who"])}</small><p>{esc(c["text"])}</p></div>' for c in pf["chat"])
        bz = pf.get("bars")
        side = (bars(bz["before"], bz["after"], bz.get("unit", ""), bz.get("caption", "")) if bz else "") + memo + nowc
        return f'<div class="pf pf-story"><div class="pf-chat card">{chat}</div><div class="pf-side">{side}</div></div>'
    lanes = "".join(f'<div class="card lane" data-a><i class="t{k}">{esc(l["tag"])}</i><div><b>{esc(l["title"])}</b><p>{esc(l.get("desc", ""))}</p></div></div>'
                    for k, l in enumerate(pf["lanes"][:3]))
    return (f'<div class="pf pf-split"><div class="pf-ask card" data-a><b>{esc(pf["ask"]["title"])}</b><p>{esc(pf["ask"].get("desc", ""))}</p></div>'
            f'<div class="pf-lanes">{lanes}</div><div class="pf-result card" data-a><b>{esc(pf["result"])}</b><p>{esc(pf.get("result_desc", ""))}</p></div>'
            f'<div class="pf-side">{memo}{nowc}</div></div>')


def mix(hex_color: str, other: str, t: float) -> str:
    a = [int(hex_color[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(other[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(a, b))


def wave(d: str, color: str, n: int = 5, gap: int = 13, uid: str = "w") -> str:
    """장식용 물결선(aria-hidden, 클릭 불가). 저장소 포트폴리오 PPT의 표지 표현을 그대로 따른다."""
    m = ""
    for k in range(n, 0, -1):
        m += f'<path d="{d}" pathLength="1" stroke="#fff" stroke-width="{k * gap * 2 - gap + 5}"/>'
        m += f'<path d="{d}" pathLength="1" stroke="#000" stroke-width="{k * gap * 2 - gap - 5}"/>'
    return (f'<svg class="wave" viewBox="0 0 1920 1080" preserveAspectRatio="none" aria-hidden="true" focusable="false">'
            f'<defs><mask id="{uid}" maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080">{m}</mask></defs>'
            f'<rect width="1920" height="1080" fill="{color}" mask="url(#{uid})"/></svg>')


IMG_DIR = SKILL_DIR / "assets" / "img"


DG_ICON = {  # 동작 구조 장의 선 아이콘
    "ask": '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    "tool": '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    "doc": '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
    "check": '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
    "hand": '<path d="M12 3v9M8 6v7M16 6v7M5 12c0 6 3 9 7 9s7-3 7-9"/>',
    "db": '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
    "send": '<path d="M3 11l18-8-8 18-2-8z"/>',
}


def icon(k: str) -> str:
    return f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{DG_ICON.get(k, DG_ICON["doc"])}</svg>'


IC_CYCLE = ["db", "tool", "check", "doc", "hand", "send"]


def iso_html(n: str, unit: str) -> str:
    """숫자 카드 아래 점 그림: 점 하나가 1. 정수 600 이하일 때만 그린다(범위·전후 값은 그리지 않음)."""
    if not re.fullmatch(r"(약 )?\d+", n.strip()):
        return ""
    v = int(re.sub(r"\D", "", n))
    if not 0 < v <= 600:
        return ""
    d, g = (34, 10) if v <= 12 else (20, 8) if v <= 60 else (12, 5) if v <= 150 else (8, 4)
    return f'<div class="iso" style="--d:{d}px;--g:{g}px" aria-hidden="true">{"<i></i>" * v}</div><small class="isoc">점 하나가 1{esc(unit)}</small>'


def shot_html(v: dict, src: str, alt: str, url: str = "") -> str:
    """화면 중심 장(2026-12-23 사용자 선택 A안): 자르지 않은 화면 위에 번호 핀과 테두리. 좌표는 이미지 기준 %."""
    pins = "".join(
        f'<div class="hl{" ok" if p.get("ok") else ""}" style="left:{p["x"]}%;top:{p["y"]}%;width:{p["w"]}%;height:{p["h"]}%"><i>{k}</i></div>'
        for k, p in enumerate(v["pins"], 1))
    bar = f'<div class="bar"><b></b><b></b><b></b><span>{esc(url)}</span></div>' if url else ""
    return f'<div class="shot" data-a="left">{bar}<div class="im"><img src="{src}" alt="{alt}">{pins}</div></div>'


def diagram_html(dg: dict) -> str:
    """동작 구조 장(2026-12-23 사용자 선택 B안): 흐름도 + 확인된 숫자만 그린 그래프."""
    ico = icon
    boxes = '<em>→</em>'.join(
        f'<div class="card bx{" on" if st.get("on") else ""}" data-a>{ico(st.get("icon"))}<b>{esc(st["t"])}</b><p>{esc(st["d"])}</p></div>' for st in dg["steps"])
    out = [f'<div class="fl2">{boxes}</div>']
    if dg.get("back"):
        out.append(f'<p class="bk" data-a>↺ {esc(dg["back"])}</p>')
    cs = []
    for c in dg.get("charts", []):
        t = f'<h3>{esc(c["title"])}</h3>'
        if c["type"] == "stack":
            body = '<div class="stk">' + "".join(f'<span class="k{k}" style="flex:{g["n"]}">{esc(g.get("in", g["n"]))}</span>' for k, g in enumerate(c["parts"])) + '</div>' \
                   + '<div class="lg">' + "".join(f'<span><i class="k{k}"></i>{esc(g["label"])}</span>' for k, g in enumerate(c["parts"])) + '</div>'
        elif c["type"] == "dots":
            body = '<div class="dts">' + "<i></i>" * int(c["n"]) + '</div>'
        elif c["type"] == "bars":
            body = "".join(f'<div class="br"><span>{esc(r["label"])}</span><div><b style="width:{100 * r["n"] / r["of"]:.1f}%">{r["n"]}/{r["of"]}</b></div></div>' for r in c["rows"])
        else:  # lanes
            body = '<ul class="ln">' + "".join(f'<li><b>{esc(a)}</b><span>{esc(b)}</span></li>' for a, b in c["rows"]) + '</ul>'
        cs.append(f'<div class="card ch" data-a style="flex:{c.get("flex", 1)}">{t}{body}' + (f'<p class="nt">{esc(c["note"])}</p>' if c.get("note") else "") + '</div>')
    out.append(f'<div class="chs">{"".join(cs)}</div>')
    return f'<div class="dg">{"".join(out)}</div>'


def img_uri(name: str, cache: dict) -> str:
    if name not in cache:
        p = IMG_DIR / name
        if not p.exists():
            raise FileNotFoundError(f"프로젝트 이미지가 없습니다: {p}")
        mime = "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
        cache[name] = f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()
    return cache[name]


def all_projects(brief: dict, profile: dict) -> list:
    """brief에서 고른 강조 프로젝트를 앞에 두고, include_all_projects가 거짓이 아니면 나머지 프로젝트를 profile 순서대로 붙인다."""
    p = brief["portfolio"]
    chosen = [dict(x) for x in p.get("projects", [])]
    seen = {x["id"] for x in chosen}
    if p.get("include_all_projects", True):
        for pid, base in profile["projects"].items():
            if pid not in seen:
                chosen.append({"id": pid, "headline": base.get("headline", ""), "summary": base.get("summary", ""), "verify": base.get("verify", [])})
    return chosen


def render_portfolio(brief: dict, profile: dict) -> str:
    tpl = TEMPLATE_PATH.read_text(encoding="utf-8")
    meta, p = brief["meta"], brief["portfolio"]
    company = meta.get("company_display") or meta["company"]
    role = meta["role"]
    gen = meta.get("generic")  # 범용 패킷: 회사 이름 대신 직무로 부른다
    target = role if gen else f"{company} · {role}"
    an_label, duty_word = ("직무 분석", "이 직무") if gen else ("기업 분석", "공고 업무")
    accent = p.get("accent", "#2457d6")
    cache: dict = {}
    year_month = meta["date"][:7].replace("-", ".")

    S = []  # 장 목록: {title, cls, html} 또는 {title, sec, label, h, html, back, note}

    hero = p["hero"]
    cov = p.get("cover") or {}
    head_lines = [esc(x) for x in (cov.get("headline") or hero.get("title", "")).split("\n")]
    hl_word = cov.get("highlight")
    h1 = "<br>".join(head_lines)
    # 제목이 화면에서 3줄을 넘지 않을 때까지만 글자 크기를 줄인다(표지 폭 약 920px).
    # 너비 추정: 한글은 글자당 약 1em, 영문·공백은 약 0.55em
    widths = [sum(1.0 if ord(ch) > 0x2E80 else 0.55 for ch in html.unescape(x)) for x in head_lines]
    head_px = 98
    while head_px > 60 and sum(max(1, -(-int(w * head_px) // 920)) for w in widths) > 3:
        head_px -= 2
    if hl_word and esc(hl_word) in h1:
        h1 = h1.replace(esc(hl_word), f"<em>{esc(hl_word)}</em>", 1)
    kw = "".join(f"<span>{esc(k)}</span>" for k in cov.get("keywords", [])[:5])
    rows = cov.get("match") or [{"duty": r.get("duty"), "mine": r.get("experience")} for r in p.get("fit", [])[:3]]
    match = "".join(f'<li style="--k:{k}"><span class="d">{esc(r.get("duty"))}</span><span class="ln" aria-hidden="true"></span><span class="m">{esc(r.get("mine"))}</span></li>' for k, r in enumerate(rows[:3]))
    S.append({"title": "표지", "cls": "cover", "html": (
        '<div class="grid" aria-hidden="true"></div><div class="glow" aria-hidden="true"></div>'
        + f'<div class="top" data-a="fade"><span>KIM JIHO · PORTFOLIO</span><span class="tag">{esc(target)}</span></div>'
        + f'<div class="main"><div class="kicker" data-a>{esc(cov.get("kicker") or hero.get("eyebrow"))}</div>'
        + f'<h1 data-a style="font-size:{head_px}px">{h1}</h1>'
        + (f'<div class="kw" data-a>{kw}</div>' if kw else "")
        + f'<div class="who" data-a><b>김지호</b><span>{esc(cov.get("who") or "기술지원 · IT 사업 수행 · AI 에이전트 제작")}</span></div></div>'
        + (f'<div class="match" data-a="right"><h2><span>{"이 직무의 일" if gen else "공고 상세요강"}</span><span>제 경험</span></h2><ol>{match}</ol>'
           + (f'<small>{esc(cov.get("match_note"))}</small>' if cov.get("match_note") else "") + "</div>" if rows else "")
        + f'<div class="date" data-a="fade"><span>{esc(year_month)}</span><span>github.com/JIHOSW/jiho-agent</span></div>')})

    toc = {"title": "목차", "cls": "toc"}  # 내용은 장 번호가 정해진 뒤 채운다
    S.append(toc)
    # 지원 이유
    why = p["why"]
    co = brief.get("company") or {}
    co_html = ""
    if co.get("points"):
        co_html = (f'<div class="card co" data-a="right"><h3>{esc(co.get("title") or company + "에 대해 확인한 것")}</h3><ul>'
                   + "".join(f"<li>{esc(x)}</li>" for x in co["points"]) + "</ul>"
                   + (f'<small>{esc(co.get("public_basis"))}</small>' if co.get("public_basis") else "") + "</div>")
    analysis = co.get("analysis", [])
    if analysis:
        srcs = co.get("sources", [])

        def src_tag(a: dict) -> str:
            if a.get("type") == "interpretation":
                return '<small class="src">제 해석 · 위 사실을 바탕으로</small>'
            names = [srcs[j].get("title", "") for j in a.get("src", []) if isinstance(j, int) and 0 <= j < len(srcs)]
            day = next((srcs[j].get("read_on") for j in a.get("src", []) if isinstance(j, int) and 0 <= j < len(srcs)), "")
            return f'<small class="src">출처 · {esc(" / ".join(names))}{" · " + esc(day) + " 확인" if day else ""}</small>'
        S.append({"title": an_label, "sec": "01", "label": an_label, "h": co.get("analysis_title") or __import__("career_site").eul(company) + " 이렇게 읽었습니다", "html":
                  '<div class="fit analysis">' + "".join(
                      f'<div class="card{" interp" if a.get("type") == "interpretation" else ""}" data-a><h4><span class="ic">{icon("ask" if a.get("type") == "interpretation" else IC_CYCLE[k % 6])}</span>{esc(a.get("label"))}</h4><p>{esc(a.get("finding"))}</p>{src_tag(a)}</div>'
                      for k, a in enumerate(analysis[:6])) + "</div>"})
        # 기업 정보는 기업 분석 장에서 출처와 함께 보여 주고, 지원 이유 장 오른쪽에는 공고 업무와 내 경험의 연결을 둔다
        pairs = cov.get("match") or [{"duty": r.get("duty"), "mine": r.get("experience")} for r in p.get("fit", [])[:3]]
        co_html = ((f'<div class="wr" data-a="right"><h3>{duty_word}와 맞물리는 제 경험</h3>'
                    + "".join(f'<div class="card row"><span class="ic">{icon(IC_CYCLE[k % 6])}</span><b>{esc(r.get("duty"))}</b><p>{esc(r.get("mine"))}</p></div>' for k, r in enumerate(pairs[:3])) + "</div>")
                   if pairs else "")
    lead = co.get("motivation") or why.get("paragraphs", [])
    S.append({"title": "지원 이유", "sec": "01", "label": "지원 이유", "h": why.get("title", ""), "html":
              f'<div class="why"><div class="lead" data-a>{"".join(f"<p>{esc(x)}</p>" for x in lead)}</div>{co_html}</div>'})
    pl = p.get("plan") or {}
    if pl.get("items"):
        S.append({"title": "입사 후 개선 목표", "sec": "01", "label": "입사 후", "h": pl.get("title") or f"{company}에서 이렇게 줄이고 올리겠습니다", "html":
                  '<div class="plan">' + "".join(
                      f'<div class="card" data-a><small>{esc(r["area"])}</small><b class="n">{esc(r["n"])}</b><h4>{esc(r["goal"])}</h4>'
                      f'<p>{esc(r["how"])}</p><p class="ms"><i>재는 법</i>{esc(r["measure"])}</p><p class="ms"><i>목표의 근거</i>{esc(r["basis"])}</p></div>'
                      for r in pl["items"][:3]) + "</div>"
                  f'<p class="plan-note">{esc(pl.get("note") or "입사 전에 세운 목표입니다. 첫 달에 지금 걸리는 시간과 건수를 먼저 재고 숫자를 다시 맞추겠습니다.")}</p>'})
        if all(r.get("steps") for r in pl["items"][:3]):
            S.append({"title": "업무별 실행 계획", "sec": "01", "label": "입사 후", "h": pl.get("steps_title") or "언제 무엇을 할지까지 적었습니다", "html":
                      '<div class="dc do"><table><thead><tr data-a><th>공고 업무</th><th>막힐 만한 곳(제 해석)</th><th>하는 순서</th><th>남기는 것</th></tr></thead><tbody>' + "".join(
                          f'<tr data-a><th><b>{esc(r["n"])}</b><em>{esc(r["area"])}</em>{esc(r["duty"])}</th><td>{esc(r["stuck"])}</td><td class="st">'
                          + "".join(f'<p><i>{esc(x["when"])}</i>{esc(x["do"])}</p>' for x in r["steps"]) + f'</td><td>{esc(r["output"])}</td></tr>'
                          for r in pl["items"][:3]) + '</tbody></table></div>'})
    if p.get("fit"):
        S.append({"title": f"{duty_word}와 이어지는 경험", "sec": "01", "label": "지원 이유", "h": f"{duty_word}와 이어지는 경험", "html":
                  '<div class="fit">' + "".join(f'<div class="card" data-a><h4><span class="ic">{icon(IC_CYCLE[k % 6])}</span>{esc(r.get("duty"))}</h4><p>{esc(r.get("experience"))}</p></div>' for k, r in enumerate(p["fit"][:6])) + "</div>"})
    i_proof = len(S)
    # 근거: 확인된 수치와 일화 (UI는 공고 성격, 색은 회사 톤)
    for pf in p.get("proof", []):
        S.append({"title": pf["title"], "sec": "01", "label": pf.get("label") or "근거", "h": pf["title"], "html": proof_html(pf)})
    # 한눈에 보기
    n_proj = len(all_projects(brief, profile))
    hl = [{k: str(v).replace("{N}", str(n_proj)) for k, v in profile["highlights"][h].items()} for h in p.get("highlights", [])][:4]
    if hl:
        S.append({"title": "한눈에 보기", "sec": "02", "label": "한눈에 보기", "h": p.get("glance_title") or "숫자는 무엇의 수인지 함께 적었습니다", "html":
                  (f'<p class="lead2" data-a>{esc(hero.get("lead"))}</p>' if hero.get("lead") else "")
                  + f'<div class="stats" style="grid-template-columns:repeat({len(hl)},1fr)">'
                  + "".join(f'<div class="card stat" data-a><div class="n">{esc(h["n"])}<u>{esc(h["u"])}</u></div><h3>{esc(h["h"])}</h3><p>{esc(h["p"])}</p>{iso_html(h["n"], h["u"])}</div>' for h in hl)
                  + "</div>"})
    # 경력
    cards = []
    for e in reversed(profile["experience"]):
        cards.append(f'<div class="card" data-a><span class="ic">{icon("hand")}</span><div class="yr">{esc(e["period"])}</div><h3>{esc(e["org"])}</h3><h4>{esc(e["title"])}</h4><ul>'
                     + "".join(f"<li>{esc(x)}</li>" for x in e["points"]) + "</ul></div>")
    now = profile.get("now")
    if now:
        cards.append(f'<div class="card now" data-a><span class="ic">{icon("tool")}</span><div class="yr">{esc(now["period"])}</div><h3>{esc(now["org"])}</h3><h4>{esc(now["title"])}</h4><ul>'
                     + "".join(f"<li>{esc(x)}</li>" for x in now["points"]) + "</ul></div>")
    i_career = len(S)
    S.append({"title": "경력", "sec": "03", "label": "경력", "h": "운영하고, 설명하고, 개발자에게 전달하는 일을 해 왔습니다", "html":
              f'<div class="tl">{"".join(cards)}</div><div class="edu" data-a><b>교육·자격</b>' + "".join(f'<span class="card">{icon("check" if k == len(profile["education"]) - 2 else "doc")}{esc(x)}</span>' for k, x in enumerate(profile["education"][1:])) + '</div>'})
    # 동료 추천사 (brief의 portfolio.testimonials 순서가 먼저, 나머지는 profile 순서)
    order = p.get("testimonials", [])
    refs = sorted(profile.get("testimonials", []), key=lambda r: order.index(r["id"]) if r["id"] in order else len(order))
    if refs:
        S.append({"title": "동료 추천사", "sec": "03", "label": "함께 일한 사람들", "h": p.get("testimonials_title") or "같이 일한 동료들은 이렇게 말합니다", "html":
                  '<div class="refs">' + "".join(
                      f'<figure class="card" data-a><h4>{esc(r["point"])}</h4><blockquote>“{esc(r["text"])}”</blockquote><figcaption><b>{esc(r["name"])}</b>{esc(r["rel"])}</figcaption></figure>'
                      for r in refs[:4]) + "</div>"})
    # 일하는 순서
    flow = p["flow"]
    i_flow = len(S)
    S.append({"title": "일하는 순서", "sec": "04", "label": "일하는 순서", "h": flow.get("title", "일하는 순서"), "html":
              f'<div class="flowwrap" data-a>{flow_html(flow.get("steps", []), flow.get("caption", ""))}</div>'})
    # 프로젝트 한눈에 + 프로젝트 장 (brief의 강조 프로젝트 먼저, 나머지 저장소 프로젝트는 profile 기본 문구로 전부)
    projs = all_projects(brief, profile)
    n_feat = len(p.get("projects", []))  # 공고에 맞춰 고른 대표 프로젝트. 나머지는 '그 밖의 작업물' 장으로 간다
    details = []  # 프로젝트마다 설명 장 목록
    for pr in projs:
        start = len(S)
        base = profile["projects"][pr["id"]]
        v = base.get("visual", {})
        bar = lambda u: f'<div class="bar"><b></b><b></b><b></b><span>{esc(u)}</span></div>' if u else ""
        alt = esc(base["title"] + " 화면")
        if v.get("type") == "phone":
            vis = f'<div class="frame f2 plain ph solo-ph" data-a="right"><img src="{img_uri(v["img"], cache)}" alt="{alt}"></div>'
        elif v.get("type") == "solo":
            vis = f'<div class="frame solo" data-a="right">{bar(v.get("url"))}<img src="{img_uri(v["img"], cache)}" alt="{alt}"></div>'
        else:
            plain = " plain" if v.get("plain") else ""
            vis = (f'<div class="frame f1{plain}" data-a="right">{"" if v.get("plain") else bar(v.get("url"))}<img src="{img_uri(v["img"], cache)}" alt="{alt}"></div>'
                   + (f'<div class="frame f2 plain{" ph" if v.get("phone2") else ""}" data-a="right"><img src="{img_uri(v["img2"], cache)}" alt="{alt} 2"></div>' if v.get("img2") else ""))
        links = "".join(
            f'<a class="btn{" ghost" if k else ""}" href="{safe_url(l["url"])}" data-print="{esc(urllib.parse.unquote(l["url"]))}" target="_blank" rel="noopener">{esc(l["label"])} ↗</a>'
            for k, l in enumerate(base.get("links", [])))
        pts = "".join(f'<div class="card pt" data-a><i>{k}</i><p>{esc(t)}</p></div>' for k, t in enumerate(pr.get("verify", []), 1))
        no = f"{len(details) + 1:02d}"
        if v.get("pins"):
            caps = "".join(f'<div class="cap{" ok" if q.get("ok") else ""}" data-a><i>{k}</i><p><b>{esc(q["t"])}</b>{esc(q["d"])}</p></div>' for k, q in enumerate(v["pins"], 1))
            kp = "".join(f'<div class="card" data-a="pop"><b>{esc(a_)}</b><span>{esc(b_)}</span></div>' for a_, b_ in v.get("kpis", []))
            S.append({"title": base["title"], "sec": no, "label": f"프로젝트 · {base['kind']}", "h": base["title"], "back": True, "html":
                      f'<div class="pj pa">{shot_html(v, img_uri(v["img"], cache), alt, v.get("url", ""))}<div><p class="sub" data-a>{esc(pr.get("headline"))}</p>{caps}'
                      f'<div class="kp">{kp}</div><p class="role" data-a><b>본인 역할</b> · {esc(base["role"])}</p>'
                      f'<div class="scope" data-a><b>구현 범위</b>{esc(base["scope_note"])}</div><div class="links" data-a>{links}</div></div></div>'})
        else:
          S.append({"title": base["title"], "sec": no, "label": f"프로젝트 · {base['kind']}", "h": base["title"], "back": True, "html":
                  f'<div class="pj"><div><p class="sub" data-a>{esc(pr.get("headline"))}</p><p class="sum" data-a>{esc(pr.get("summary"))}</p>'
                  f'<p class="role" data-a><b>본인 역할</b> · {esc(base["role"])}</p>{pts}'
                  f'<div class="scope" data-a><b>구현 범위</b>{esc(base["scope_note"])}</div>'
                  f'<div data-a>{flow_html(base.get("flow", []), small=True)}</div>'
                  '<div class="chips" data-a>' + "".join('<span class="chip">' + esc(c) + '</span>' for c in base.get("chips", [])) + '</div>'
                  f'<div class="links" data-a>{links}</div></div><div class="vis">{vis}</div></div>'})
        if base.get("diagram"):
            S.append({"title": base["title"] + " · 동작 구조", "sec": no, "label": f"동작 구조 · {base['kind']}", "h": base["diagram"]["h"], "back": True, "html": diagram_html(base["diagram"])})
        cb = pr.get("contrib") or base.get("contrib")  # 맡은 범위(2026-12-30 사용자 지시: "프로젝트 부분 내가 한 게 뭔지 역할 상세히")
        if cb and cb.get("rows"):
            rest = "팀이 한 일" if base["kind"].startswith("팀") else "AI 코딩 도구로 구현"
            rows = "".join(f'<tr data-a><th>{esc(r["f"])}</th><td>{esc(r["mine"])}</td><td class="c">{esc(r["rest"])}</td></tr>' for r in cb["rows"][:4])
            S.append({"title": base["title"] + " · 맡은 범위", "sec": no, "label": f"맡은 범위 · {base['kind']}", "h": base["title"] + ", 제가 한 일", "back": True, "html":
                      f'<div class="dc"><p class="why" data-a><b>목적과 기술</b>{esc(cb["goal"])}</p>'
                      f'<table><thead><tr data-a><th>주요 기능</th><th>제가 한 일</th><th>{rest}</th></tr></thead><tbody>{rows}</tbody></table>'
                      f'<p class="ls" data-a><b>겪은 문제와 해결</b>{esc(cb["fix"])}</p></div>'})
        dc = pr.get("decisions") or base.get("decisions")  # 결정 기록(2026-12-23 사용자 선택 B안): 왜 만들었나 / 결정마다 얻은 것·포기한 것 / 배운 점
        if dc and dc.get("rows"):
            rows = "".join(f'<tr data-a><th>{esc(r["d"])}</th><td>{esc(r["gain"])}</td><td class="c">{esc(r["cost"])}</td></tr>' for r in dc["rows"][:5])
            S.append({"title": base["title"] + " · 결정 기록", "sec": no, "label": f"결정 기록 · {base['kind']}", "h": base["title"] + ", 왜 이렇게 만들었나", "back": True, "html":
                      '<div class="dc">' + (f'<p class="why" data-a><b>왜 만들었나</b>{esc(dc["why"])}</p>' if dc.get("why") else "")
                      + f'<table><thead><tr data-a><th>결정</th><th>얻은 것</th><th>포기한 것</th></tr></thead><tbody>{rows}</tbody></table>'
                      + (f'<p class="ls" data-a><b>배운 점</b>{esc(dc["lesson"])}</p>' if dc.get("lesson") else "") + '</div>'})
        details.append(S[start:])
        del S[start:]
    # 마무리
    S.append({"title": "마무리", "cls": "end", "html":
              wave("M 2000 280 H 1600 C 1450 280 1370 370 1370 500 V 680 C 1370 820 1460 900 1600 900 H 2000", mix(accent, "#ffffff", .15), uid="w-end")
              + f'<div class="in"><h2 data-a>감사합니다.</h2><p data-a>{esc(p.get("closing", ""))}</p><div class="ct">'
              + f'<div data-a><small>NAME</small><b>김지호</b></div><div data-a><small>POSITION</small><b>{esc(target)}</b></div>'
              + '<a data-a href="https://github.com/JIHOSW/jiho-agent" target="_blank" rel="noopener"><small>GITHUB</small><b>github.com/JIHOSW/jiho-agent</b></a></div>'
              + f'<p style="margin:28px 0 0"><a class="home-link" href="#s-1" data-a>처음으로 돌아가기</a></p></div>'
              + ('<div class="sum" data-a="right">' + "".join(f'<div><b>{esc(h["n"])}<u>{esc(h["u"])}</u></b><span>{esc(h["h"])}</span></div>' for h in hl[:3]) + '</div>' if hl else "")
              + f'<div class="fine" data-a="fade">AI·HTML 프로젝트는 개인 학습과 실습 작업물이며, 등장하는 고객사와 데이터는 가상입니다. 팀 프로젝트는 역할을 따로 적었습니다. {esc(meta["date"])} 작성, 외부 스크립트·추적 코드 없음.</div>'})

    # 순서(2026-12-30 사용자 결정: "A인데 주르륵 나오는게 아니라 클릭하면 프로젝트에 대한 설명이 나오는 게 좋을 거 같아"):
    # 표지 → 목차 → 대표 프로젝트 → 일하는 순서·근거 → 기업 분석·목표 → 경력·추천사 → 그 밖의 작업물 → 마무리.
    # 프로젝트 설명 장(grp)은 자기 지도 장 바로 뒤에 두되, 넘길 때는 건너뛰고 카드를 눌러야 열린다.
    feat = {"title": "대표 프로젝트", "label": "프로젝트", "h": p.get("projects_title") or "먼저 볼 프로젝트"}
    rest = {"title": "그 밖의 작업물", "label": "프로젝트", "h": f"그 밖의 작업물 {len(projs) - n_feat}개"}
    company_part, proof_part, career_part, flow_part, end = S[2:i_proof], S[i_proof:i_career], S[i_career:i_flow], S[i_flow:-1], S[-1]
    for home, group in ((feat, details[:n_feat]), (rest, details[n_feat:])):
        for d in group:
            for k, x in enumerate(d):
                x.update(home=home, grp=d[0]["sec"], step=f"{k + 1} / {len(d)}")
    parts = [("AX 프로젝트", "카드를 누르면 설명이 열립니다", [feat]), ("일하는 순서·근거", "AI와 일하는 방법과 숫자", flow_part + proof_part),
             (f"{an_label}·지원 이유" if analysis else "지원 이유", "직무를 읽은 방식" if gen else "입사 후 개선 목표까지", company_part),
             ("경력", "실무 경력·교육·동료 추천사" if refs else "실무 경력·교육", career_part)]
    if len(projs) > n_feat:
        parts.append(("그 밖의 작업물", f"{len(projs) - n_feat}개, 눌러서 보기", [rest]))
    for k, (_, _, part) in enumerate(parts, 1):
        for x in part:
            x["sec"] = f"{k:02d}"
    S = [S[0], toc]
    for _, _, part in parts:
        S += part
        S += [x for d in (details[:n_feat] if part == [feat] else details[n_feat:] if part == [rest] else []) for x in d]
    S.append(end)
    at = {id(x): i + 1 for i, x in enumerate(S)}  # 장 번호

    toc["html"] = ('<div class="l">' + wave("M -60 900 H 300 C 420 900 480 840 480 730 C 480 620 560 560 660 560 H 1000", mix(accent, "#000000", .15), 4, 12, uid="w-toc")
                + f'<h2 data-a="left">Contents.</h2><p data-a="left">{esc(role + " 직무에 맞춰" if gen else company + " " + role + " 지원을 위해, 공고 업무와")} 이어지는 경험과 작업물을 골라 담았습니다.</p></div>'
                + '<div class="r"><ol>' + "".join(f'<li data-a><a href="#s-{at[id(part[0])]}"><span>{k:02d}</span>{esc(name)}<em>{esc(sub)}</em></a></li>' for k, (name, sub, part) in enumerate(parts, 1)) + "</ol></div>")

    def card(k: int, big: bool) -> str:
        pr, d = projs[k], details[k]
        base = profile["projects"][pr["id"]]
        text = pr.get("headline") if big else base.get("short", "")
        return (f'<a class="card mc" data-a="pop" href="#s-{at[id(d[0])]}"><div class="th" style="background-image:url({img_uri(base["visual"]["img"], cache)})"><span>{k + 1:02d} · {esc(base.get("cat", ""))}</span></div>'
                f'<h3>{esc(base["title"])}</h3><p>{esc(text)}</p>' + (f'<b class="open">눌러서 설명 보기 · {len(d)}장</b>' if big else "") + "</a>")

    guide = lambda t: f'<p class="guide" data-a>{icon("hand")}<span>{t}</span></p>'
    scope = "AI 프로젝트는 개인 학습·실습 작업물이며 고객사와 데이터는 가상입니다. 팀 프로젝트는 역할을 따로 적었습니다."
    feat.update(note=scope, html=guide("<b>카드를 누르면 그 프로젝트의 설명이 열립니다.</b> ‘작업물 목록으로’를 누르면 여기로 돌아오고, 그냥 넘기면 다음 주제로 갑니다.")
                + f'<div class="map feat n{n_feat}">' + "".join(card(k, True) for k in range(n_feat)) + "</div>")
    n_rest = len(projs) - n_feat
    cols = 4 if n_rest <= 12 else 5 if n_rest <= 15 else 6 if n_rest <= 18 else 7 if n_rest <= 21 else 8  # 3줄을 넘으면 넘친다
    rest.update(note=scope, html=guide("<b>궁금한 카드를 누르면 설명이 열립니다.</b> 누르지 않고 넘기면 마무리로 갑니다.")
                + f'<div class="map many" style="--cols:{cols}">' + "".join(card(k, False) for k in range(n_feat, len(projs))) + "</div>")

    total = sum(1 for s in S if not s.get("grp"))
    out_slides = []
    main_no, labels = 0, []
    for i, s in enumerate(S):
        main_no += not s.get("grp")
        labels.append(f'{s["grp"]} · {s["step"]}' if s.get("grp") else f"{main_no:02d}")
        data = f' data-grp="{s["grp"]}" data-home="{at[id(s["home"])]}" data-step="{s["step"]}"' if s.get("grp") else ""
        if s.get("cls"):
            inner = s["html"]
        else:
            back = f'<a class="back" href="#s-{at[id(s["home"])]}">▦ 작업물 목록으로</a>' if s.get("back") else ""
            note = f'<div class="note">{esc(s["note"])}</div>' if s.get("note") else ""
            inner = (f'<div class="brand">KIM JIHO · {esc(role if gen else company)}</div>'
                     f'<div class="hd" data-a><div class="no">{esc(s["sec"])}</div><div><small>{esc(s["label"])}</small><h2>{esc(s["h"])}</h2></div>{back}</div>'
                     f'<div class="body">{s["html"]}</div>{note}<div class="pg">{"프로젝트 " + labels[i] if data else f"{main_no:02d} / {total:02d}"}</div>')
        out_slides.append(f'<section class="slide {s.get("cls", "")}{" det" if data else ""}" id="s-{i + 1}"{data} tabindex="-1" aria-label="{i + 1}. {esc(s["title"])}">{inner}</section>')
    overview = "".join(f'<li><a href="#s-{i + 1}"><i>{labels[i]}</i>{esc(s["title"])}</a></li>' for i, s in enumerate(S))

    values = {"PAGE_TITLE": f"김지호 · {role} 포트폴리오" if gen else f"김지호 · {company} {role} 지원 포트폴리오", "C_MAIN": accent, "C_D": mix(accent, "#000000", .2),
              "C_DD": mix(accent, "#000000", .4), "C_L": mix(accent, "#ffffff", .8), "C_LL": mix(accent, "#ffffff", .92),
              # 본문 UI: AI 개발 공고는 console, 그 밖은 bento(2026-12-23 사용자 결정). 어두운 화면은 회사 톤이 어두울 때만
              "UI": p.get("ui") or ("console" if meta.get("track") == "ax" else "bento"),
              "DARK": "1" if (p.get("tone") or {}).get("dark") else "0"}
    tone = p.get("tone") or {}
    # 어두운 톤은 템플릿의 data-dark 색을 쓰므로 밝은 톤일 때만 바탕·글자색을 덮어쓴다
    tone_css = "" if tone.get("dark") else "".join(f"--{k}:{tone[k]};" for k in ("bg", "ink") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(tone.get(k, ""))))
    tpl = tpl.replace("{{TONE}}", tone_css)
    out = tpl
    for k, v in values.items():
        out = out.replace("{{" + k + "}}", esc(v))
    out = out.replace("{{SLIDES}}", "\n".join(out_slides)).replace("{{OVERVIEW}}", overview)
    left = re.findall(r"\{\{[A-Z_]+\}\}", out)
    if left:
        raise ValueError(f"템플릿 자리 표시자가 남았습니다: {left}")
    return out


def render_letter_md(brief: dict, rep: Report) -> str:
    meta = brief["meta"]
    lines = [f"# {meta.get('company_display') or meta['company']} · {meta['role']} 자기소개서", "",
             f"- 흐름: {TRACKS[meta['track']]}", f"- 작성일: {meta['date']}",
             f"- {rep.stats.get('글자 수(소제목 포함)')}", "",
             "## 이력서 제목", "", brief["resume_title"], ""]
    lines += [f"- {x}" for x in brief.get("lead") or []] + [""]
    for s in brief["cover_letter"]:
        lines += [f"## {s['heading']}", "", s["body"].strip(), ""]
    return "\n".join(lines)


def render_letter_txt(brief: dict) -> str:
    out = [f"[이력서 제목] {brief['resume_title']}", *(brief.get("lead") or []), ""]
    for s in brief["cover_letter"]:
        out += [s["heading"], s["body"].strip(), ""]
    return "\n".join(out).rstrip() + "\n"


STATUS_KO = {"match": "충족", "partial": "일부 관련", "gap": "부족", "unknown": "미확인"}
KIND_KO = {"duty": "주요 업무", "required": "필수", "preferred": "우대", "condition": "근무 조건"}


def render_analysis(brief: dict, profile: dict) -> str:
    meta, post = brief["meta"], brief["posting"]
    src = meta.get("posting_source", {})
    L = [f"# 공고분석 · {meta.get('company_display') or meta['company']} {meta['role']}", "",
         f"- 선택한 흐름: {TRACKS[meta['track']]} ({meta.get('track_reason', '')})",
         f"- 공고 출처: {src.get('type', '')} · {src.get('detail', '')}",
         f"- 상태 메모: {src.get('status_note', '')}", ""]
    if post.get("summary"):
        L += ["## 회사·직무 요약", "", post["summary"], ""]
    co = brief.get("company") or {}
    if co:
        L += ["## 기업 조사", ""]
        L += [f"- {x}" for x in co.get("points", [])]
        if co.get("note"):
            L += ["", f"메모: {co['note']}"]
        if co.get("sources"):
            L += ["", "| 출처 | 확인일 | 확인 방법 |", "|---|---|---|"]
            L += [f"| [{s.get('title', s['url'])}]({s['url']}) | {s.get('read_on', '')} | {s.get('how', '')} |" for s in co["sources"]]
        if co.get("analysis"):
            L += ["", "### 기업 분석", "", "| 항목 | 내용 | 구분 | 출처 |", "|---|---|---|---|"]
            for a in co["analysis"]:
                kind = "해석" if a.get("type") == "interpretation" else "사실"
                L.append(f"| {a.get('label', '')} | {a.get('finding', '')} | {kind} | {', '.join(str(j) for j in a.get('src', [])) or '-'} |")
        if co.get("motivation"):
            L += ["", "### 지원 이유", ""] + [f"- {x}" for x in co["motivation"]]
        if co.get("research_blocked"):
            L += ["", f"조사 막힘: {co['research_blocked']}"]
        if co.get("use_in_letter"):
            L += ["", f"자기소개서·포트폴리오 반영: {co['use_in_letter']}"]
        L.append("")
    for key, title in (("duties", "주요 업무"), ("required", "필수 요건"), ("preferred", "우대 사항"), ("conditions", "근무 조건")):
        if post.get(key):
            L += [f"## {title}", ""] + [f"- {x}" for x in post[key]] + [""]
    if post.get("period"):
        L += [f"- 모집기간(공고 기재): {post['period']}", ""]
    L += ["## 요건과 경험 연결", "", "| 구분 | 공고 항목 | 판단 | 관련 근거 | 메모 |", "|---|---|---|---|---|"]
    for r in brief.get("mapping", []):
        ev = ", ".join(r.get("evidence", [])) or "-"
        L.append(f"| {KIND_KO.get(r.get('kind'), r.get('kind', ''))} | {r.get('item', '')} | {STATUS_KO[r['status']]} | {ev} | {r.get('note', '')} |")
    gaps = [r for r in brief.get("mapping", []) if r["status"] in {"gap", "unknown"}]
    L += ["", "## 부족·미확인 사항", ""]
    L += [f"- **{r.get('item')}** ({STATUS_KO[r['status']]}): {r.get('note', '')}" for r in gaps] or ["- 없음"]
    if brief.get("questions_for_user"):
        L += ["", "## 사용자에게 확인할 것 (한 번에 묶어서)", ""] + [f"- {q}" for q in brief["questions_for_user"]]
    return "\n".join(L) + "\n"


def render_evidence(brief: dict, profile: dict, rep: Report, out_dir: Path) -> str:
    facts, meta = profile["facts"], brief["meta"]
    L = [f"# 근거검토 (비공개) · {meta.get('company_display') or meta['company']} {meta['role']}", "",
         "제출하지 않는 내부 문서입니다. 자기소개서와 포트폴리오의 주장마다 근거와 표현 한계를 적었습니다.", "",
         "## 문단별 근거", ""]
    for i, s in enumerate(brief["cover_letter"], 1):
        L += [f"### {i}. {s['heading']}", ""]
        for e in s["evidence"]:
            f = facts[e]
            L.append(f"- `{e}` ({', '.join(f['sources'])}): {f['text']}")
            L.append(f"  - 표현 한계: {f['limit']}")
        L.append("")
    L += ["## 포트폴리오에 쓴 프로젝트", ""]
    for pr in brief["portfolio"]["projects"]:
        base = profile["projects"][pr["id"]]
        L.append(f"- **{base['title']}** ({base['kind']}): 근거 {', '.join('`'+e+'`' for e in base['evidence'])}; 저장소 파일 {', '.join(base.get('source_files', []))}")
    L += ["", "## 이번에 실제로 읽은 자료", "", "| 저장소 | ref | commit | 읽은 날 | 파일 |", "|---|---|---|---|---|"]
    for s in brief.get("sources_read", []):
        L.append(f"| {s.get('repo')} | {s.get('ref', '')} | {s.get('commit', '')} | {s.get('read_on', '')} | {'<br>'.join(s.get('files', []))} |")
    if not brief.get("sources_read"):
        L.append("| (기록 없음: 2026-11-24 스냅샷 프로필만 사용) | | | | |")
    L += ["", "## 실행한 검사", ""]
    L += [f"- {c.get('what')}: {c.get('result')}" for c in brief.get("checks_run", [])] or ["- 없음"]
    L += [f"- career_packet.py 규칙 검사 ({dt.datetime.now().strftime('%Y-%m-%d %H:%M')}):", rep.text().replace("\n", "\n  ").join(["  ", ""]),
          "- 브라우저 화면 검수: `scripts/check_portfolio.mjs` 실행 결과가 아래 절에 추가됩니다. 이 절이 없으면 아직 검수하지 않은 것입니다.", ""]
    L += ["## 채용 담당자 관점 검토 기록", ""]
    L += [f"{i}. 문제: {r.get('issue')}\n   - 고친 내용: {r.get('fix')}" for i, r in enumerate(brief.get("review", []), 1)] or ["- 기록 없음"]
    L += ["", "## 쓰지 않은 미확인 사항 (프로필 unresolved)", ""] + [f"- {u}" for u in profile.get("unresolved", [])]
    if profile.get("repo_discrepancies"):
        L += ["", "## 저장소 문서와 프로필의 차이", ""] + [f"- {u}" for u in profile["repo_discrepancies"]]
    return "\n".join(L) + "\n"


def slug(s: str) -> str:
    s = re.sub(r"[\\/:*?\"<>|()\[\]]+", "", s.strip())
    s = re.sub(r"\s+", "-", s)
    return s[:40] or "untitled"


def next_version_dir(out_root: Path, brief: dict) -> Path:
    meta = brief["meta"]
    base = out_root / f"{slug(meta['company'])}_{slug(meta['role'])}_{meta['track']}"
    base.mkdir(parents=True, exist_ok=True)
    n = 1
    while True:
        d = base / f"{meta['date']}_v{n}"
        try:
            d.mkdir()  # 이미 있으면 FileExistsError → 다음 버전
            return d
        except FileExistsError:
            n += 1


def build(brief_path: Path, out_root: Path, attach: list[Path]) -> Path:
    brief = load_json(brief_path)
    profile = load_profile()
    rep = validate(brief, profile)
    print(rep.text())
    if not rep.ok:
        raise SystemExit("검사 오류가 있어 파일을 만들지 않았습니다.")
    html_text = render_portfolio(brief, profile)
    d = next_version_dir(out_root, brief)
    (d / "자기소개서.md").write_text(render_letter_md(brief, rep), encoding="utf-8")
    (d / "자기소개서.txt").write_text(render_letter_txt(brief), encoding="utf-8")
    (d / "portfolio.html").write_text(html_text, encoding="utf-8")
    if brief["portfolio"].get("make_site"):  # 2026-12-23 사용자 결정: 기본은 슬라이드만, 요청한 공고만 make_site: true
      import career_site
      (d / "site.html").write_text(career_site.render_site(brief, profile, all_projects(brief, profile)[:6]), encoding="utf-8")  # 웹사이트형(기본 생성)
    (d / "공고분석.md").write_text(render_analysis(brief, profile), encoding="utf-8")
    (d / "근거검토.md").write_text(render_evidence(brief, profile, rep, d), encoding="utf-8")
    inp = d / "입력"
    inp.mkdir()
    shutil.copy2(brief_path, inp / "brief.json")
    shutil.copy2(PROFILE_PATH, inp / "profile_snapshot.json")
    for a in attach:
        shutil.copy2(a, inp / a.name)
    (inp / "README.md").write_text(
        "# 재생성 방법\n\n이 폴더의 brief.json이 이 패킷의 전체 입력입니다. 고친 뒤 아래처럼 다시 만들면 새 버전 폴더가 생깁니다(기존 폴더는 덮어쓰지 않음).\n\n"
        "```bash\npython3 .claude/skills/jiho-career-agent/scripts/career_packet.py build \"<이 폴더>/brief.json\"\n```\n\n"
        "profile_snapshot.json은 작성 당시의 프로필 사본입니다.\n", encoding="utf-8")
    print(f"\n만든 폴더: {d}")
    return d


PAGES_BASE = "https://jihosw.github.io/jiho-agent/apply/"
REPO_TREE = "https://github.com/JIHOSW/jiho-agent/tree/main/ax%20%ED%94%84%EB%A1%9C%EC%A0%9D%ED%8A%B8/apply/"


def publish(packet_dir: Path, slug: str, repo_root: Path) -> Path:
    """검수를 마친 포트폴리오를 GitHub Pages 공개 폴더 ax 프로젝트/apply/<slug>/index.html로 복사한다.
    같은 slug는 최신 버전으로 바뀐다(버전별 원본은 applications/에 남는다). main에 합쳐져야 주소가 열린다."""
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug or ""):
        raise SystemExit("slug는 영문 소문자·숫자·하이픈만 씁니다 (예: stalab-ax-engineer)")
    src = packet_dir / "portfolio.html"
    if not src.exists():
        raise SystemExit(f"포트폴리오가 없습니다: {src}")
    result = packet_dir / "checks" / "검수결과.md"
    if not result.exists():
        raise SystemExit("화면 검수(check_portfolio.mjs)를 먼저 실행하세요")
    if "| 실패 |" in result.read_text(encoding="utf-8"):
        raise SystemExit("화면 검수에 실패 항목이 있어 공개하지 않습니다. 고친 뒤 새 버전으로 다시 검수하세요")
    text = src.read_text(encoding="utf-8")
    for pat, why in PRIVATE:
        if why != "퇴사·공백 설명(공개 화면 금지)" and re.search(pat, re.sub(r"<[^>]+>", " ", text)):
            raise SystemExit(f"공개 전 확인 필요: 포트폴리오에 {why} 형식의 문자열이 있습니다")
    dst = repo_root / "ax 프로젝트" / "apply" / slug / "index.html"
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)
    site = packet_dir / "site.html"
    if site.exists():  # 웹사이트형: apply/<slug>/site/ (슬라이드로 돌아가는 링크는 ../)
        stext = site.read_text(encoding="utf-8")
        for pat, why in PRIVATE:
            if why != "퇴사·공백 설명(공개 화면 금지)" and re.search(pat, re.sub(r"<script[^>]*>.*?</script>|<[^>]+>", " ", stext, flags=re.S)):
                raise SystemExit(f"공개 전 확인 필요: 웹사이트형 포트폴리오에 {why} 형식의 문자열이 있습니다")
        sres = packet_dir / "checks" / "site-검수.txt"
        if not sres.exists():
            raise SystemExit("웹사이트형 화면 검수(check_site.cjs)를 먼저 실행하세요")
        if re.search(r"^FAIL", sres.read_text(encoding="utf-8"), flags=re.M):
            raise SystemExit("웹사이트형 화면 검수에 실패 항목이 있어 공개하지 않습니다")
        sdst = dst.parent / "site" / "index.html"
        sdst.parent.mkdir(parents=True, exist_ok=True)
        sdst.write_text(stext.replace('href="portfolio.html"', 'href="../"'), encoding="utf-8")
        print(f"웹사이트형: {PAGES_BASE}{slug}/site/")
    (packet_dir / "공개주소.txt").write_text(f"{PAGES_BASE}{slug}/\n" + (f"{PAGES_BASE}{slug}/site/\n" if site.exists() else "") + f"{REPO_TREE}{slug}\n", encoding="utf-8")
    print(f"공개 파일: {dst}\n주소(main 병합·배포 후): {PAGES_BASE}{slug}/\nGitHub: {REPO_TREE}{slug}")
    return dst


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("brief", type=Path)
    b = sub.add_parser("build")
    b.add_argument("brief", type=Path)
    b.add_argument("--out", type=Path, default=DEFAULT_OUT)
    b.add_argument("--attach", type=Path, nargs="*", default=[])
    pb = sub.add_parser("publish")
    pb.add_argument("packet", type=Path)
    pb.add_argument("--slug", required=True)
    pb.add_argument("--repo", type=Path, default=Path.cwd())
    fl = sub.add_parser("first-look")
    fl.add_argument("brief", type=Path)
    n = sub.add_parser("count")
    n.add_argument("file", type=Path)
    a = ap.parse_args(argv)
    if a.cmd == "first-look":
        print(first_look(load_json(a.brief)))
        return 0
    if a.cmd == "check":
        rep = validate(load_json(a.brief))
        print(rep.text())
        return 0 if rep.ok else 1
    if a.cmd == "build":
        build(a.brief, a.out, a.attach)
        return 0
    if a.cmd == "publish":
        publish(a.packet, a.slug, a.repo)
        return 0
    if a.cmd == "count":
        w, n_ = char_counts(a.file.read_text(encoding="utf-8"))
        print(f"공백 포함 {w}자 / 공백 제외 {n_}자")
        return 0
    return 2


if __name__ == "__main__":
    sys.exit(main())

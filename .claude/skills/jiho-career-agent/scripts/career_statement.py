#!/usr/bin/env python3
"""김지호 경력기술서를 16:9 HTML 모션 슬라이드로 만든다 (포트폴리오와 같은 틀 assets/portfolio.html 재사용).

  python3 career_statement.py [--out DIR] [--accent #RRGGBB]

내용은 references/profile.json의 확인된 사실과 사용자가 준 이력서 화면(보유 기술·자격증, 2026-11-30)만 쓴다.
전화번호·이메일·생년월일·주소는 넣지 않는다. 공식 PM·PL 같은 확인되지 않은 직함은 쓰지 않는다.
"""
import argparse
import datetime as dt
import re
from pathlib import Path

import career_packet as cp

esc = cp.esc

CSS = """
.cs-tl{grid-template-columns:repeat(4,1fr)!important;gap:22px}
.cs-tl .card{padding:34px 30px}.cs-tl h3{font-size:30px}.cs-tl h4{font-size:19px;margin-bottom:14px}.cs-tl li{font-size:20px;margin-bottom:8px}
.cs-two{display:grid;grid-template-columns:1fr 1fr;gap:28px}
.cs-two .card{padding:40px 44px}
.cs-two .yr{font-size:21px;font-weight:800;color:var(--blue-d)}
.cs-two h3{font-size:34px;font-weight:800;margin:8px 0 4px}
.cs-two h4{font-size:21px;font-weight:600;color:var(--ink3);margin-bottom:18px}
.cs-two li{list-style:none;position:relative;padding-left:22px;font-size:22px;line-height:1.6;color:var(--ink2);margin-bottom:10px}
.cs-two li::before{content:"";position:absolute;left:0;top:15px;width:8px;height:8px;border-radius:50%;background:var(--blue)}
.cs-meta{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:26px}
.cs-meta span{font-size:20px;font-weight:700;color:var(--ink2);padding:10px 18px;border-radius:10px;background:#fff;border:1px solid var(--line)}
.cs-meta span b{color:var(--blue-d);margin-right:8px}
.cs-skill{display:grid;grid-template-columns:230px 1fr;gap:18px 28px;align-items:center;padding:40px 48px}
.cs-skill b{font-size:24px;font-weight:800}
.cs-skill small{display:block;font-size:16px;font-weight:500;color:var(--ink3);margin-top:4px}
.cs-skill .chips{gap:12px}.cs-skill .chip{height:46px;font-size:21px}
.cs-cert{padding:20px 48px}
.cs-cert div{display:grid;grid-template-columns:170px 1fr auto;gap:24px;align-items:center;padding:19px 0;border-bottom:1px solid var(--line)}
.cs-cert div:last-child{border-bottom:0}
.cs-cert time{font-size:21px;font-weight:700;color:var(--blue-d)}
.cs-cert b{font-size:25px;font-weight:800}
.cs-cert span{font-size:20px;color:var(--ink3)}
.cs-foot{margin-top:24px;font-size:19px;color:var(--ink3);line-height:1.6}
@media screen and (max-width:899px), screen and (max-height:480px){
  .cs-two,.cs-skill{display:block}.cs-two .card{padding:20px;margin-top:12px}.cs-two h3{font-size:22px}.cs-two h4{font-size:15px}.cs-two li{font-size:15px}.cs-two .yr{font-size:14px}
  .cs-tl .card{padding:20px}.cs-meta span{font-size:14px;padding:6px 10px}
  .cs-skill{padding:20px}.cs-skill b{display:block;font-size:17px;margin:14px 0 8px}.cs-skill .chip{height:34px;font-size:14px}
  .cs-cert{padding:8px 18px}.cs-cert div{grid-template-columns:1fr;gap:2px;padding:12px 0}.cs-cert time{font-size:13px}.cs-cert b{font-size:17px}.cs-cert span{font-size:13px}
  .cs-foot{font-size:13px}
}
"""


def ul(items):
    return "<ul>" + "".join(f"<li>{esc(x)}</li>" for x in items) + "</ul>"


def fit(cards):
    return '<div class="fit">' + "".join(f'<div class="card" data-a><h4>{esc(h)}</h4><p>{esc(p)}</p></div>' for h, p in cards) + "</div>"


def meta(pairs):
    return '<div class="cs-meta" data-a>' + "".join(f"<span><b>{esc(k)}</b>{esc(v)}</span>" for k, v in pairs) + "</div>"


def build(accent: str, today: str) -> str:
    tpl = cp.TEMPLATE_PATH.read_text(encoding="utf-8")
    ym = today[:7].replace("-", ".")
    S = []

    rows = [("아이리스닷넷 · 7개월", "공공기관 홈페이지 사업의 RFP 분석·제안서, 이용자 약 300명 대면 교육"),
            ("엔엔소프트 · 6개월", "그룹웨어 기술지원, Linux 설치·서버 점검, Oracle DB 운영"),
            ("서비스탑·비메이트 · 18개월", "인바운드 고객 상담과 해지방어, 웨딩·상조 영업")]
    match = "".join(f'<li style="--k:{k}"><span class="d">{esc(d)}</span><span class="ln" aria-hidden="true"></span><span class="m">{esc(m)}</span></li>' for k, (d, m) in enumerate(rows))
    S.append({"title": "표지", "cls": "cover", "html":
              '<div class="grid" aria-hidden="true"></div><div class="glow" aria-hidden="true"></div>'
              '<div class="top" data-a="fade"><span>KIM JIHO · CAREER STATEMENT</span><span class="tag">경력기술서</span></div>'
              '<div class="main"><div class="kicker" data-a>Career Statement · 경력기술서</div>'
              '<h1 data-a style="font-size:92px">운영하고, 설명하고,<br><em>개발자에게 전달해 온</em><br>일을 정리했습니다</h1>'
              '<div class="kw" data-a><span>기술지원</span><span>공공 SI 사업 수행</span><span>사용자 교육</span><span>고객 상담·영업</span></div>'
              '<div class="who" data-a><b>김지호</b><span>총 경력 2년 7개월(네 회사 합계) · SQLD · ADsP · 네트워크관리사 2급</span></div></div>'
              f'<div class="match" data-a="right"><h2><span>회사 · 근무 기간</span><span>맡은 일</span></h2><ol>{match}</ol>'
              '<small>근무 기간은 회사별 재직 개월 수입니다 · 상세는 각 장 참고</small></div>'
              f'<div class="date" data-a="fade"><span>{esc(ym)}</span><span>github.com/JIHOSW/jiho-agent</span></div>'})
    toc_i = len(S)
    S.append(None)
    sec = {}

    def add(key, no, label, title, h, html, note=None):
        sec.setdefault(key, len(S))
        S.append({"title": title, "sec": no, "label": label, "h": h, "html": html, "note": note})

    # 01 경력 요약
    stats = [("2", "년 7개월", "총 경력", "네 회사 재직 기간을 더한 값입니다(2019.01~2026.03 사이)."),
             ("13", "개월", "IT 실무", "엔엔소프트 6개월과 아이리스닷넷 7개월을 더한 기간입니다."),
             ("약 300", "명", "대면 교육 대상", "클라우드 문서 시스템 도입 때 전국 지방연구소에서 교육한 이용자 규모입니다."),
             ("3", "개", "IT 자격", "SQL 개발자, 데이터분석 준전문가, 네트워크관리사 2급입니다.")]
    add("sum", "01", "경력 요약", "경력 요약", "사람을 상대하는 일에서 시작해, IT 현장으로 옮겨 왔습니다",
        '<p class="lead2" data-a>영업과 고객 상담으로 사람을 상대하는 일을 먼저 했고, 개발 과정을 거쳐 그룹웨어 기술지원과 공공기관 정보화 사업에서 고객과 개발자 사이의 일을 맡았습니다.</p>'
        '<div class="stats">' + "".join(f'<div class="card stat" data-a><div class="n">{esc(n)}<u>{esc(u)}</u></div><h3>{esc(h)}</h3><p>{esc(p)}</p></div>' for n, u, h, p in stats) + "</div>")
    tl = [("2019.01 – 2019.11", "비메이트", "마케팅 사원 매니저", ["웨딩·상조 관련 국내영업"], ""),
          ("2019.11 – 2020.05", "서비스탑", "인바운드 고객 CS", ["접수·예약, 전화상담", "해지방어, 고객경험관리"], ""),
          ("2024.05 – 2024.10", "엔엔소프트", "솔루션지원팀 사원", ["HANDY 그룹웨어 기술지원", "Linux 설치·서버 점검, Oracle DB"], ""),
          ("2025.09 – 2026.03", "아이리스닷넷", "프로젝트영업팀 대리 (계약직)", ["공공기관 홈페이지 고도화·유지보수 사업", "RFP·제안서, 이용자 교육"], " now")]
    add("sum", "01", "경력 요약", "경력 한눈에", "네 회사에서 일한 순서",
        '<div class="tl cs-tl">' + "".join(f'<div class="card{cls}" data-a><div class="yr">{esc(y)}</div><h3>{esc(o)}</h3><h4>{esc(t)}</h4>{ul(pts)}</div>' for y, o, t, pts, cls in tl) + "</div>"
        '<div class="card edu" data-a><b>그 사이 교육</b>대덕인재개발원 풀스택 개발자 과정(2023.07 – 2024.02) · 컴퓨터네트워크 전문학사(2026.02 졸업) · CJ올리브네트웍스 L.L.M Academy AX 과정(2026.10 – 2027.01 수료 예정, 수강 중)</div>')

    steps = [{"label": "듣기", "desc": "고객·이용자 요청", "say": "고객과 이용자의 요청을 먼저 듣습니다"},
             {"label": "나누기", "desc": "기능 단위·우선순위", "say": "요청을 기능 단위로 나눠 우선순위를 정합니다"},
             {"label": "문서로", "desc": "회의록·화면설계서", "say": "회의록과 화면설계서로 남깁니다"},
             {"label": "확인", "desc": "테스트 이슈·로그", "say": "테스트 이슈와 로그를 확인합니다"},
             {"label": "전달", "desc": "PM·개발자에게", "say": "확인한 내용을 PM과 개발자에게 전달합니다"},
             {"label": "설명", "desc": "교육·기능 시연", "say": "이용자에게 직접 설명하고 시연합니다"}]
    add("sum", "01", "경력 요약", "일해 온 순서", "두 IT 현장에서 반복한 일의 순서",
        f'<div data-a>{cp.flow_html(steps, "엔엔소프트 기술지원과 아이리스닷넷 공공 사업에서 실제로 맡았던 일을 순서대로 놓았습니다.")}</div>')

    # 02 아이리스닷넷
    add("iris", "02", "경력 상세 · 아이리스닷넷", "아이리스닷넷 · 담당 업무", "공공기관 홈페이지 사업에서 기획 문서와 현장을 맡았습니다",
        meta([("기간", "2025.09 – 2026.03 (7개월)"), ("소속·직위", "프로젝트영업팀 대리"), ("고용 형태", "계약직"), ("퇴사 사유", "계약 종료"), ("사업", "국립문화유산연구원·지식이음 홈페이지 고도화·유지보수")])
        + fit([("요구 분석·제안", "사업의 RFP를 분석하고 제안서 작성에 참여했습니다."),
               ("기능회의·산출물", "기관 담당자와 기능회의를 하고 회의록, 화면설계서, 메뉴구조도를 작성했습니다."),
               ("UI·UX 개선 아이디어", "유사 공공기관의 UI·UX 자료를 비교해 개선 아이디어를 제안했습니다."),
               ("테스트 이슈 관리", "테스트 중 나온 이슈를 Excel과 오류 화면 캡처 PPT로 정리해 PM·개발자와 공유하고 수정 과정에 참여했습니다."),
               ("시스템 이전 점검", "NAS에서 클라우드 문서 시스템으로 옮기는 사업에서 이전 결과를 점검하고 확인할 점을 개발자에게 전달했습니다."),
               ("사용자 교육", "교육자료와 발표 대본을 직접 만들고 전국 지방연구소를 방문해 대면 교육과 기능 시연을 했습니다.")]),
        "주 사용자는 기관 직원과 관련 전공자입니다. 사업 전체를 총괄하거나 서비스를 단독 개발한 것은 아닙니다.")
    add("iris", "02", "경력 상세 · 아이리스닷넷", "아이리스닷넷 · 대표 업무", "새 문서 시스템을 전국 지방연구소에 직접 설명했습니다",
        '<div class="why"><div class="lead" data-a>'
        "<p><b>상황</b> · 기관이 NAS에서 클라우드 문서 시스템으로 옮기면서, 이관과 영구보존처럼 복잡한 업무를 새 시스템에서 처리하기 어려워하는 이용자가 많았습니다.</p>"
        "<p><b>한 일</b> · 교육자료 44장과 발표 대본을 직접 작성하고, 전국 지방연구소를 방문해 드라이브 설치와 폴더 구조, 파일 등록·저장, 문서 이관·영구보존을 시연하며 설명했습니다.</p>"
        "<p><b>이후</b> · 교육에서 쏟아진 질문을 기록해 개발자들과 접근 편의성 개선 회의를 했습니다. 이용자에게서 앞으로 더 편리해지겠다는 의견을 들었습니다.</p></div>"
        '<div class="card co" data-a="right"><h3>숫자의 뜻</h3><ul>'
        "<li><b>약 300명</b> · 대면 교육을 받은 이용자 규모</li><li><b>44장</b> · 직접 만든 교육자료 슬라이드 수</li><li><b>전국 지방연구소</b> · 직접 방문해 교육한 곳</li></ul>"
        "<small>이용자 의견은 현장에서 들은 정성적 의견이며 만족도 조사 수치가 아닙니다.</small></div></div>")

    # 03 엔엔소프트
    add("nn", "03", "경력 상세 · 엔엔소프트", "엔엔소프트 · 담당 업무", "그룹웨어가 멈추지 않게 설치하고, 점검하고, 답했습니다",
        meta([("기간", "2024.05 – 2024.10 (6개월)"), ("소속·직위", "솔루션지원팀 사원"), ("제품", "HANDY 그룹웨어"), ("퇴사 사유", "이직"), ("환경", "Linux · Oracle DB")])
        + fit([("그룹웨어 기술지원", "HANDY 그룹웨어를 쓰는 고객의 문의에 답하고 운영 중 생긴 오류를 수정했습니다."),
               ("설치·서버 점검", "Linux 환경에 그룹웨어를 설치하고 서버를 점검했습니다."),
               ("자원·로그 확인", "저장공간과 자원 사용량, 오류 로그를 확인하고 누적 로그를 정리했습니다."),
               ("Oracle DB", "Oracle DB 설치와 운영 업무를 수행했습니다."),
               ("고객·개발팀 일정 조율", "고객 요청과 개발 일정이 부딪히면 요청을 기능 단위로 나눠 우선순위를 다시 정했습니다."),
               ("조율 결과", "일부는 바로 개선하고 나머지는 정기 업데이트에 반영하는 방식으로 양쪽이 같은 범위를 보게 했습니다.")]))

    # 04 고객 상담·영업
    add("cs", "04", "경력 상세 · 고객 상담·영업", "서비스탑·비메이트", "IT로 오기 전, 고객의 말을 먼저 듣는 일을 했습니다",
        '<div class="cs-two"><div class="card" data-a><div class="yr">2019.11 – 2020.05 · 7개월</div><h3>서비스탑</h3><h4>인바운드 고객 CS</h4>'
        + ul(["걸려 오는 전화로 접수와 예약을 받았습니다.", "전화상담과 고객경험관리를 맡았습니다.", "해지하려는 고객과 통화하며 계속 이용할 방법을 찾는 해지방어를 했습니다."])
        + '</div><div class="card" data-a><div class="yr">2019.01 – 2019.11 · 11개월</div><h3>비메이트</h3><h4>마케팅 사원 매니저</h4>'
        + ul(["웨딩·상조 관련 국내영업을 했습니다."])
        + '</div></div><p class="cs-foot" data-a>두 회사는 IT 직무 경력이 아닙니다. 상담 건수나 영업 실적 같은 수치는 남아 있지 않아 적지 않았습니다. 이 경험은 이후 기술지원의 고객 문의 대응과 이용자 교육에서 이어 썼습니다.</p>')

    # 05 교육·기술·자격
    add("edu", "05", "교육·기술·자격", "교육과 팀 프로젝트", "개발을 배우고, 팀에서 문서와 API를 정리했습니다",
        '<div class="cs-two"><div class="card" data-a><div class="yr">교육</div><h3>학습 이력</h3><h4>최근 순</h4>'
        + ul(["CJ올리브네트웍스 L.L.M Academy AX 과정 · 2026.10 – 2027.01 수료 예정(수강 중)", "컴퓨터네트워크 전문학사 · 2026.02 졸업", "대덕인재개발원 풀스택 개발자 과정 · 2023.07 – 2024.02 (Java, JSP, Spring, Oracle, MySQL, 전자정부 표준 프레임워크)"])
        + '</div><div class="card" data-a><div class="yr">2024 · 교육 과정 팀 프로젝트</div><h3>대학교 학사관리 시스템</h3><h4>Java · Spring · MyBatis · Oracle · JSP</h4>'
        + ul(["엑셀 파일로 계정을 한꺼번에 등록하는 기능", "메일 API와 reCAPTCHA를 쓴 계정 찾기", "익명 게시판 CRUD(페이징·검색·댓글)", "TA로 필요한 API를 정리해 팀에 공유, 회고 주도와 주간보고서 작성"])
        + '</div></div><p class="cs-foot" data-a>팀 프로젝트는 교육 과정에서 만든 것이며 상용 서비스 개발 경력이 아닙니다.</p>')
    groups = [("백엔드", "교육·팀 프로젝트", ["JAVA", "JSP", "Spring", "MyBatis", "iBATIS"]),
              ("프런트엔드", "교육·팀 프로젝트", ["HTML5", "CSS3", "Javascript", "Ajax", "Bootstrap", "XML"]),
              ("데이터베이스", "교육·실무", ["OracleDB", "MySQL", "MariaDB"]),
              ("도구·환경", "교육·실무", ["Eclipse", "SVN", "Redmine", "Linux"]),
              ("AI 도구", "개인·팀 프로젝트", ["Claude Code", "Claude API", "Gemini API"])]
    add("edu", "05", "교육·기술·자격", "보유 기술", "다뤄 본 기술을 쓴 곳과 함께 적었습니다",
        '<div class="card cs-skill" data-a>' + "".join(
            f'<b>{esc(g)}<small>{esc(where)}</small></b><div class="chips">' + "".join(f'<span class="chip">{esc(c)}</span>' for c in chips) + "</div>" for g, where, chips in groups) + "</div>"
        '<p class="cs-foot" data-a>이력서에 등록한 기술과 실무·프로젝트에서 쓴 것을 묶었습니다. AI 도구로 만든 프로젝트의 코드는 AI가 작성했고, 저는 요구와 기준을 정하고 결과를 검수했습니다.</p>')
    certs = [("2025. 05", "네트워크관리사 2급", "한국정보통신자격협회"), ("2025. 03", "데이터분석 준전문가 (ADsP)", "한국데이터산업진흥원"),
             ("2024. 12", "SQL 개발자 (SQLD)", "한국데이터산업진흥원"), ("2019. 05", "한국사능력검정시험 3급", "국사편찬위원회"),
             ("2019. 05", "2종보통운전면허", "경찰청(운전면허시험관리단)"), ("2018. 11", "G-TELP", "TELP 한국위원회"),
             ("2018. 08", "정보기술자격(ITQ) 인터넷 A등급", "한국생산성본부")]
    add("edu", "05", "교육·기술·자격", "자격증", "엔엔소프트를 나온 뒤 IT 자격 세 개를 차례로 땄습니다",
        '<div class="card cs-cert" data-a>' + "".join(f"<div><time>{esc(d)}</time><b>{esc(n)}</b><span>{esc(o)}</span></div>" for d, n, o in certs) + "</div>")

    # 06 최근 작업
    add("now", "06", "최근 작업", "최근 작업", "지금은 AI로 반복 업무를 줄이는 도구를 만들고 있습니다",
        fit([("AI 해커톤 팀장 · 2026.11", "대한상공회의소 CAREER FAIR AI해커톤에서 네 명 팀의 팀장으로 근무 조건 비교 서비스 '한끗'을 출품했습니다. PRD·기능명세서를 마련하고 구조설계와 백엔드 지원을 맡았습니다."),
             ("지원서 자동화 스킬 · 2026.11", "채용공고와 확인된 경력 근거를 대조해 자기소개서와 포트폴리오 초안을 만드는 Claude Code 스킬을 만들어 쓰고 있습니다. 근거 없는 주장은 검사 스크립트가 막습니다."),
             ("고객 온보딩 AI 에이전트", "Gemini API로 모델이 13개 도구 중 필요한 것을 골라 쓰는 에이전트를 만들고, 가상 고객 시나리오 세 개로 돌려 어긋난 결과를 반려 단계로 막았습니다."),
             ("L.L.M Academy AX 과정", "CJ올리브네트웍스 L.L.M Academy에서 AI 에이전트와 업무 자동화를 실습하고 있습니다(2026.10 시작, 2027.01 수료 예정).")]),
        "AI 프로젝트는 개인 학습·실습 작업물이며 등장하는 고객과 데이터는 가상입니다. 해커톤은 팀 프로젝트이고 수상 여부는 적지 않았습니다.")

    S.append({"title": "마무리", "cls": "end", "html":
              cp.wave("M 2000 280 H 1600 C 1450 280 1370 370 1370 500 V 680 C 1370 820 1460 900 1600 900 H 2000", cp.mix(accent, "#ffffff", .15), uid="w-end")
              + '<div class="in"><h2 data-a>감사합니다.</h2><p data-a>읽어 주셔서 감사합니다. 프로젝트의 소스와 시연은 GitHub에서 확인하실 수 있습니다.</p><div class="ct">'
              '<div data-a><small>NAME</small><b>김지호</b></div><div data-a><small>DOCUMENT</small><b>경력기술서</b></div>'
              '<a data-a href="https://github.com/JIHOSW/jiho-agent" target="_blank" rel="noopener"><small>GITHUB</small><b>github.com/JIHOSW/jiho-agent</b></a></div>'
              '<p style="margin:28px 0 0"><a class="home-link" href="#s-1" data-a>처음으로 돌아가기</a></p></div>'
              f'<div class="fine" data-a="fade">경력과 자격은 이력서 기준이며, 남아 있지 않은 실적 수치는 적지 않았습니다. {esc(today)} 작성, 외부 스크립트·추적 코드 없음.</div>'})

    toc_rows = [("sum", "경력 요약", "총 경력과 일한 순서"), ("iris", "아이리스닷넷", "공공 SI 사업 · 7개월"), ("nn", "엔엔소프트", "그룹웨어 기술지원 · 6개월"),
                ("cs", "고객 상담·영업", "서비스탑 · 비메이트"), ("edu", "교육·기술·자격", "팀 프로젝트 포함"), ("now", "최근 작업", "AI 도구 제작")]
    S[toc_i] = {"title": "목차", "cls": "toc", "html":
                '<div class="l">' + cp.wave("M -60 900 H 300 C 420 900 480 840 480 730 C 480 620 560 560 660 560 H 1000", cp.mix(accent, "#000000", .15), 4, 12, uid="w-toc")
                + '<h2 data-a="left">Contents.</h2><p data-a="left">회사마다 맡은 일과 그 범위를 적었습니다. 숫자에는 무엇의 수인지 함께 적었습니다.</p></div>'
                + '<div class="r" style="padding-top:120px"><ol>' + "".join(f'<li data-a><a href="#s-{sec[key] + 1}"><span>{k:02d}</span>{esc(name)}<em>{esc(sub)}</em></a></li>' for k, (key, name, sub) in enumerate(toc_rows, 1)) + "</ol></div>"}

    total = len(S)
    slides = []
    for i, s in enumerate(S):
        if s.get("cls"):
            inner = s["html"]
        else:
            note = f'<div class="note">{esc(s["note"])}</div>' if s.get("note") else ""
            inner = ('<div class="brand">KIM JIHO · 경력기술서</div>'
                     f'<div class="hd" data-a><div class="no">{esc(s["sec"])}</div><div><small>{esc(s["label"])}</small><h2>{esc(s["h"])}</h2></div></div>'
                     f'<div class="body">{s["html"]}</div>{note}<div class="pg">{i + 1:02d} / {total:02d}</div>')
        slides.append(f'<section class="slide {s.get("cls", "")}" id="s-{i + 1}" tabindex="-1" aria-label="{i + 1}. {esc(s["title"])}">{inner}</section>')
    overview = "".join(f'<li><a href="#s-{i + 1}"><i>{i + 1:02d}</i>{esc(s["title"])}</a></li>' for i, s in enumerate(S))
    values = {"PAGE_TITLE": "김지호 · 경력기술서", "C_MAIN": accent, "C_D": cp.mix(accent, "#000000", .2), "C_DD": cp.mix(accent, "#000000", .4),
              "C_L": cp.mix(accent, "#ffffff", .8), "C_LL": cp.mix(accent, "#ffffff", .92)}
    out = tpl
    for k, v in values.items():
        out = out.replace("{{" + k + "}}", esc(v))
    out = out.replace("{{SLIDES}}", "\n".join(slides)).replace("{{OVERVIEW}}", overview).replace("</head>", f"<style>{CSS}</style></head>", 1)
    if re.findall(r"\{\{[A-Z_]+\}\}", out):
        raise ValueError("템플릿 자리 표시자가 남았습니다")
    text = re.sub(r"<[^>]+>", " ", out.split("<body", 1)[1])
    for pat, why in cp.PRIVATE:
        if not why.startswith("퇴사") and re.search(pat, text):
            raise SystemExit(f"개인정보 확인 필요: {why}")
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="applications/경력기술서")
    ap.add_argument("--accent", default="#2457d6")
    a = ap.parse_args()
    today = dt.date.today().isoformat()
    base = Path(a.out)
    n = 1
    while (base / f"{today}_v{n}").exists():
        n += 1
    d = base / f"{today}_v{n}"
    d.mkdir(parents=True)
    (d / "portfolio.html").write_text(build(a.accent, today), encoding="utf-8")  # check_portfolio.mjs가 읽는 이름
    (d / "경력기술서.html").write_text((d / "portfolio.html").read_text(encoding="utf-8"), encoding="utf-8")
    print(f"만든 폴더: {d.resolve()}")


if __name__ == "__main__":
    main()

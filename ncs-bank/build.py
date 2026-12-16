# usage: python3 build.py  → questions.json
# 1) official_raw.json(ncs.go.kr 직업기초능력 가이드북 '학습내용 확인하기' 총괄확인에서 추출) 보정
# 2) 은행권 빈출 유형으로 직접 만든 문항(AI 제작) 추가. 계산형은 정답을 코드로 검증한다.
import itertools, json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
NCS_URL = {'의사소통': 'https://www.ncs.go.kr/th03/TH0302List.do?dirSeq=121',
           '수리': 'https://www.ncs.go.kr/th03/TH0302List.do?dirSeq=122',
           '문제해결': 'https://www.ncs.go.kr/th03/TH0302List.do?dirSeq=123'}
AREA_ID = {'의사소통': 'com', '수리': 'math', '문제해결': 'prob'}
DROP = {('수리', 16): '보기가 이미지(제곱근)라 텍스트로 복원 불가',
        ('문제해결', 6): '①~④가 보기가 아닌 빈칸 서술형',
        ('문제해결', 13): '①~④가 보기가 아닌 빈칸 서술형'}
FIX = {  # pdftotext에서 깨진 분수 보기 복원(원문 PDF 대조)
    ('수리', 2): {'question': '다음 계산의 결과로 바른 것을 고르시오. 0.5 + 1/4 = ( )', 'choices': ['2/4', '3/4', '2/2', '3/2'],
                 'explanation': '0.5 + 1/4 = 2/4 + 1/4 = 3/4'},
    ('수리', 3): {'question': '다음 소수를 분수로 나타낸 것으로 바른 것을 고르시오. 0.04 = ( )', 'choices': ['1/100', '2/100', '3/100', '4/100'],
                 'explanation': '0.01 = 1/100 이므로 0.04 = 4/100'},
}
NOTE = {('수리', 17): '원문 보기 ③·④가 모두 "원그래프"로 중복(정답 ①에는 영향 없음)',
        ('수리', 25): '구버전 엑셀(풀다운 메뉴) 기준 문항'}

def official():
    raw = json.load(open(os.path.join(HERE, 'official_raw.json'), encoding='utf-8'))
    out = []
    for x in raw:
        k = (x['area'], x['no'])
        if k in DROP:
            continue
        x = {**x, **FIX.get(k, {})}
        out.append({
            'id': f"ncs-{AREA_ID[x['area']]}-{x['no']:02d}",
            'area': x['area'], 'level': '기초(개념)',
            'source': {'type': 'official', 'name': f"NCS 직업기초능력 가이드북 – {x['area']}능력 학습내용 확인하기(총괄확인 {x['no']}번)",
                       'url': NCS_URL[x['area']], 'publisher': '한국산업인력공단'},
            'passage': x['passage'], 'table': None, 'question': x['question'], 'choices': x['choices'],
            'answer': x['answer'], 'explanation': x['explanation'] or '(원문 해설 없음)', 'explanation_by': '공식',
            'note': NOTE.get(k, ''),
        })
    return out

KEPCO_URL = ('https://customerfile.incruit.com/newjobpost/2017/04_kepcoenc/'
             '%ED%95%9C%EA%B5%AD%EC%A0%84%EB%A0%A5%EA%B8%B0%EC%88%A0_%EC%98%88%EC%8B%9C%EB%AC%B8%ED%95%AD.pdf')

def public():
    """기관 공개 예시문항(정답 비공개 → AI 풀이). 그림이 필요한 문제해결 1문항은 제외."""
    src = {'type': 'public', 'name': '한국전력기술 2017 NCS 직업기초능력평가 예시문항(인크루트 게시 PDF)', 'url': KEPCO_URL, 'publisher': '한국전력기술'}
    # 수리 검증: A 25개/h×80%=20, B 50개/h×90%=45, 동시 가동 각 20%↑ → 24+54=78
    a, b = 100 / 4 * 0.8, 100 / 2 * 0.9
    both = a * 1.2 + b * 1.2
    hours = (10_000 - a * 32) / both
    assert (a, b, both, hours) == (20, 45, 78, 120)
    return [
        {'id': 'pub-kepco-com-01', 'area': '의사소통', 'level': '은행형', 'source': src, 'table': None,
         'passage': ('[기사] 「우주의 신비, 조류의 변화」 바다의 독특하고도 강력한 흐름인 조류는 과연 어떤 것일까? 달의 모양에 따라 밀물과 썰물현상이 나타나는데 이것을 조석(Tide) 현상이라 부른다. '
                     '조석으로 바닷물이 해안 방향으로 밀려들면 밀물, 바다 방향으로 밀려나 가면 썰물이라고 부른다. 밀물 시기에 바닷물이 가장 높아질 때를 만조(滿潮)라 한다. 가장 낮아졌을 때를 간조(干潮)라 부르며 만조와 간조의 차이를 조차(潮差)라 한다. '
                     '만조와 간조는 달에 의해 가장 크게 변한다. 태양과 지구, 달이 일직선을 이루는 합삭(음력 29일 전후), 만월(음력 15일 전후) 때에 조차가 크게 일어난다. 직각을 이루는 상현, 하현 때에 조차가 작게 일어난다. '
                     '조차가 크게 일어나는 때를 대조(大潮, 사리)라 부르며 작게 일어나는 때를 소조(小潮, 조금)라고 한다. 밀물과 썰물이 바뀌면 바닷물에 흐름이 생기게 되는데, 이것을 조류(潮流)라고 부른다. 조차가 클수록 조류도 강해진다. '
                     '조류는 밀물과 썰물에 의해 생기므로, 밀물이 최고(만조)가 되었을 때, 반대로 썰물(간조)이 최저가 되었을 때는 멈추기 마련이다. 이 시간을 정조시간이라 하며, 밀물과 썰물이 하루에 두 차례 반복되니, 정조시간은 하루에 네 차례 있다.\n'
                     '<동료들간의 대화>\nT씨: 밀물과 썰물의 조차에 의해 바닷물에 흐름이 생기는 현상을 \'조류\'라고 하는 구나.\n'
                     'Y씨: 맞아. 밀물 때를 물이 가득 찬다 해서 만조, 반대로 물이 빠지는 썰물 때를 간조라고 한 대.\nC씨: 아마 월식이나 일식이 일어날 때는 조류가 엄청 강할거야.'),
         'question': '아래는 사원들이 기사를 읽고 나눈 대화이다. 기사로 알 수 있는 정보와 동료들 간의 대화 내용을 이해한 것으로 가장 적절한 것은?',
         'choices': ['조류가 강한 것은 달의 인력이 지구에 미치는 영향력이 커지기 때문이구나',
                     '조류가 강한 것은 밀물과 썰물의 변동이 잦아져서 조차가 커지기 때문이구나',
                     '조류가 강한 것은 태양, 지구, 달이 일직선이 되어 조차가 커지기 때문이구나',
                     '조류가 강한 것은 달과 지구 사이의 거리가 가장 멀어져 조석현상이 심해지기 때문이구나'],
         'answer': 3, 'explanation_by': 'AI', 'note': '원문에 정답·해설 없음(AI 풀이)',
         'explanation': '기사에 "태양과 지구, 달이 일직선을 이루는 합삭·만월 때에 조차가 크게 일어난다", "조차가 클수록 조류도 강해진다"고 했으므로 ③. C씨의 말(월식·일식 때 강함)도 일직선 배열이라는 점에서 이와 통한다. ①·④는 기사에 근거가 없고, ②의 "변동이 잦아짐"도 기사 내용이 아니다.'},
        {'id': 'pub-kepco-math-01', 'area': '수리', 'level': '은행형', 'source': src, 'table': None,
         'passage': ('<생산성 조건>\n- 불량률 체크 전 단계의 시제품 100개를 만드는 데 A생산라인만 이용하면 4시간, B생산라인만 이용하면 2시간이 걸린다.\n'
                     '- 두 라인을 동시에 가동하면 시간당 정상제품 생산량이 각각 20%씩 상승한다.\n'
                     '- 공정: A생산라인 불량률 20%(정상 80%), B생산라인 불량률 10%(정상 90%) → 정상제품만 납품'),
         'question': 'A생산라인을 먼저 32시간 가동한 후, 두 생산라인을 모두 가동하여 최종 10,000개의 정상제품을 납품하였다면 두 생산라인을 모두 가동한 시간은 얼마인가?',
         'choices': ['105시간', '110시간', '115시간', '120시간'], 'answer': 4, 'explanation_by': 'AI', 'note': '원문에 정답·해설 없음(AI 풀이), 원문 공정 도식은 텍스트로 옮김',
         'explanation': f'A: 시간당 시제품 25개 × 정상 80% = {a:.0f}개, B: 50개 × 90% = {b:.0f}개. 동시 가동 시 각각 20% 상승 → {a*1.2:.0f} + {b*1.2:.0f} = {both:.0f}개/시간. '
                        f'A 단독 32시간 = {a*32:.0f}개, 남은 {10_000 - a*32:,.0f}개 ÷ {both:.0f} = {hours:.0f}시간.'},
    ]

def won(n):
    return f'{n:,}원'

def ai():
    Q = []
    def add(id_, area, question, choices, answer, explanation, passage='', table=None, tags=()):
        assert len(choices) == 4 and len(set(choices)) == 4, id_
        Q.append({'id': id_, 'area': area, 'level': '은행형', 'tags': list(tags),
                  'source': {'type': 'ai', 'name': '은행권 NCS 빈출 유형 기반 자체 제작', 'url': '', 'publisher': ''},
                  'passage': passage, 'table': table, 'question': question, 'choices': choices,
                  'answer': answer, 'explanation': explanation, 'explanation_by': 'AI', 'note': ''})

    # 수리 1: 환율(현찰 살 때)
    base, fee, usd = 1350, 0.0175, 500
    buy = base * (1 + fee); krw = math.floor(buy * usd)
    choices = [won(base * usd), won(math.floor(base * (1 - fee) * usd)), won(krw), won(math.floor(base * 1.035 * usd))]
    assert krw == 686812
    add('ai-math-01', '수리', f'오늘 미국 달러화의 매매기준율은 1달러당 {base:,}원이고, 현찰 매매 수수료율은 {fee*100:g}%이다. 고객이 {usd}달러를 현찰로 살 때 필요한 원화 금액은? (원 미만 절사)',
        choices, 3, f'현찰 살 때 환율 = 매매기준율 × (1 + 수수료율) = {base:,} × {1+fee} = {buy:,}원. {usd}달러 × {buy:,} = {buy*usd:,}원 → 원 미만 절사 {won(krw)}.',
        tags=['환율'])

    # 수리 2: 연복리 + 이자소득세
    p, r, n, tax = 10_000_000, 0.04, 2, 0.154
    interest = round(p * ((1 + r) ** n - 1)); after = round(interest * (1 - tax))
    assert (interest, after) == (816000, 690336)
    simple_after = round(p * r * n * (1 - tax))
    add('ai-math-02', '수리', f'원금 {p//10_000:,}만 원을 연 {r*100:.0f}% 연복리 정기예금에 {n}년 동안 예치했다. 이자소득세 {tax*100}%를 떼고 받는 세후 이자는?',
        [won(simple_after), won(after), won(interest), won(round(after * 1.02))], 2,
        f'세전 이자 = {p:,} × (1.04² − 1) = {interest:,}원. 세후 이자 = {interest:,} × (1 − 0.154) = {won(after)}. (①은 단리로 계산한 값, ③은 세전 이자)',
        tags=['복리', '세후이자'])

    # 수리 3: 정기적금 단리 이자
    m, r, months = 500_000, 0.03, 12
    it = round(m * r * sum(range(1, months + 1)) / 12)
    assert it == 97500
    add('ai-math-03', '수리', f'매월 초 {m//10_000}만 원씩 {months}개월 동안 납입하는 연 {r*100:.0f}% 단리 정기적금의 만기 세전 이자는?',
        [won(round(m * months * r)), won(it), won(90_000), won(105_000)], 2,
        f'첫 달 납입금은 12개월, 마지막 달 납입금은 1개월 동안 이자가 붙는다. 이자 = {m:,} × 0.03 × (12+11+…+1)/12 = {m:,} × 0.03 × 78/12 = {won(it)}. (①은 전액을 12개월 예치한 것으로 잘못 계산한 값)',
        tags=['적금'])

    # 수리 4: 표 — 지점별 예금 증가율
    rows = [('A지점', 120, 138), ('B지점', 200, 220), ('C지점', 80, 100), ('D지점', 150, 168)]
    rate = {b: (y2 - y1) / y1 * 100 for b, y1, y2 in rows}
    best = max(rate, key=rate.get)
    assert best == 'C지점' and list(rate.values()).count(rate[best]) == 1
    add('ai-math-04', '수리', '다음은 지점별 예금 잔액이다. 전년 대비 예금 잔액 증가율이 가장 높은 지점은?',
        [b for b, _, _ in rows], [b for b, _, _ in rows].index(best) + 1,
        '증가율 = (2026년 − 2025년) ÷ 2025년 × 100. ' + ', '.join(f'{b} {v:.0f}%' for b, v in rate.items()) + f'. 따라서 {best}.',
        table={'caption': '지점별 예금 잔액 (단위: 억 원)', 'header': ['지점', '2025년', '2026년'], 'rows': [[b, y1, y2] for b, y1, y2 in rows]},
        tags=['자료해석', '증가율'])

    # 의사소통 1: 안내문 일치
    add('ai-com-01', '의사소통', '다음 안내문의 내용과 일치하는 것은?',
        ['같은 사람이 A은행과 B은행에 각각 1억 원을 예금했다면 은행별로 1억 원씩 보호받는다.',
         '예금자보호는 원금에만 적용되고 이자는 보호 대상이 아니다.',
         '펀드도 예금과 마찬가지로 원금 1억 원까지 보호된다.',
         '보호한도 상향은 2025년 1월 1일부터 시행되었다.'], 1,
        '안내문은 보호한도가 "금융회사별로" 원금과 소정의 이자를 합해 1인당 1억 원이라고 했으므로 ①이 일치한다. ② 이자도 포함, ③ 투자상품은 보호 제외, ④ 시행일은 2025년 9월 1일.',
        passage='[예금자보호제도 안내] 2025년 9월 1일부터 예금자보호한도가 1인당 5천만 원에서 1억 원으로 상향되었습니다. '
                '보호한도는 금융회사별로 원금과 소정의 이자를 합하여 1인당 1억 원까지입니다. '
                '예금·적금 등 예금보호대상 상품은 보호되지만, 펀드 등 운용 실적에 따라 수익이 달라지는 투자상품은 보호되지 않습니다.',
        tags=['문서이해', '금융안내문'])

    # 의사소통 2: 어휘(결재/결제)
    add('ai-com-02', '의사소통', '다음 중 밑줄 친 단어([ ] 표시)의 쓰임이 바른 것은?',
        ['카드 대금을 오늘 [결재]했다.', '팀장님께 품의서 [결재]를 올렸다.', '자동이체로 [결재] 금액이 출금되었다.', '해외 [결재] 시 수수료가 부과된다.'], 2,
        '결재(決裁)는 윗사람이 안건을 검토해 승인하는 것, 결제(決濟)는 대금을 주고받아 거래를 끝내는 것이다. 품의서 승인은 "결재", 카드 대금·출금·해외 사용은 "결제"가 맞다.',
        tags=['어휘', '맞춤법'])

    # 문제해결 1: 명제 추론
    add('ai-prob-01', '문제해결', '다음 명제가 모두 참일 때, 반드시 참인 것은?',
        ['김 대리는 펀드 판매 자격이 있다.', '김 대리는 보험 판매 자격이 있다.',
         '보험 판매 자격이 있는 직원은 모두 대출 상담을 한다.', '펀드 판매 자격이 있는 직원은 모두 대출 상담을 한다.'], 2,
        '명제 2의 대우: "대출 상담을 하는 직원은 보험 판매 자격이 있다." 김 대리는 대출 상담을 하므로 보험 판매 자격이 있다(②). ①·③·④는 주어진 명제만으로 알 수 없다.',
        passage='1. 펀드 판매 자격이 있는 직원은 모두 보험 판매 자격이 있다.\n2. 보험 판매 자격이 없는 직원은 대출 상담을 할 수 없다.\n3. 김 대리는 대출 상담을 한다.',
        tags=['명제', '대우'])

    # 문제해결 2: 창구 배치(완전탐색으로 해가 하나인지 검증)
    people = 'ABCD'
    sols = [p for p in itertools.permutations(people)
            if p.index('B') + 1 == p.index('C')          # B는 C의 바로 왼쪽
            and p.index('A') not in (0, 3)               # A는 양 끝이 아님
            and p.index('D') != 2                        # D는 3번 창구가 아님
            and p.index('C') != 3]                       # C는 4번 창구가 아님
    assert len(sols) == 1, sols
    sol = sols[0]
    add('ai-prob-02', '문제해결', '1~4번 창구에 A, B, C, D 네 직원이 한 명씩 앉는다. 다음 조건을 모두 만족할 때 2번 창구에 앉는 직원은?',
        list(people), people.index(sol[1]) + 1,
        f'조건을 만족하는 배치는 1~4번 순서로 {", ".join(sol)} 하나뿐이다. 따라서 2번 창구는 {sol[1]}.',
        passage='- B는 C의 바로 왼쪽 창구(번호가 1 작은 창구)에 앉는다.\n- A는 양 끝 창구(1번, 4번)에 앉지 않는다.\n- D는 3번 창구에 앉지 않는다.\n- C는 4번 창구에 앉지 않는다.',
        tags=['배치', '조건추론'])

    # 문제해결 3: 상품 조건 비교
    cust = {'age': 36, 'salary': True, 'auto': True, 'card': 0}
    prods = [('가', 3.0, lambda c: 0.5 if c['salary'] else 0, '급여이체 시 +0.5%p', None),
             ('나', 3.2, lambda c: 1.0 if c['card'] >= 300_000 else 0, '카드 월 30만 원 이상 사용 시 +1.0%p', None),
             ('다', 2.9, lambda c: (0.4 if c['salary'] else 0) + (0.3 if c['auto'] else 0), '급여이체 +0.4%p, 공과금 자동이체 +0.3%p', None),
             ('라', 4.0, lambda c: 0, '우대금리 없음', 34)]
    rates = {n: round(b + f(cust), 2) if (lim is None or cust['age'] <= lim) else None for n, b, f, _, lim in prods}
    best = max((n for n in rates if rates[n] is not None), key=lambda n: rates[n])
    assert best == '다' and list(rates.values()).count(rates[best]) == 1, rates
    add('ai-prob-03', '문제해결', '다음 적금 상품 중 고객 정보를 고려할 때 적용 금리가 가장 높은 상품은?',
        ['가', '나', '다', '라'], ['가', '나', '다', '라'].index(best) + 1,
        '가 3.0+0.5=3.5%, 나 3.2%(카드 실적 없음), 다 2.9+0.4+0.3=3.6%, 라는 만 34세 이하만 가입 가능해 만 36세 고객은 가입 불가. 따라서 다.',
        passage='[고객 정보] 만 36세, 급여이체 중, 공과금 자동이체 중, 신용카드 사용 실적 없음',
        table={'caption': '적금 상품 비교', 'header': ['상품', '기본금리', '우대조건', '가입대상'],
               'rows': [[n, f'{b}%', d, f'만 {lim}세 이하' if lim else '제한 없음'] for n, b, _, d, lim in prods]},
        tags=['자료해석', '상품비교'])

    # ---- 2차: 은행별 기출 복원 후기(링커리어·잡코리아·해커스 키워드)에 나온 유형 기반 ----
    # 수리 5: 일할 이자 (원금 × 연이율 × 일수/365)
    p, r, d = 50_000_000, 0.0365, 182
    v = math.floor(p * r * d / 365)
    assert v == 910_000
    add('ai-math-05', '수리', f'원금 {p//10_000:,}만 원을 연 {r*100}% 단리로 {d}일간 예치했을 때의 세전 이자는? (1년은 365일, 원 미만 절사)',
        [won(math.floor(p * r * d / 360)), won(v), won(round(p * r / 2)), won(math.floor(p * r))], 2,
        f'일할 이자 = 원금 × 연이율 × 일수/365 = {p:,} × {r} × {d}/365 = {won(v)}. (①은 360일 기준, ③은 6개월=1/2년으로 근사, ④는 1년치 이자)',
        tags=['일할이자', 'KB 2023상 복원'])

    # 수리 6: 우대금리 + 최고 한도
    base, cap, p = 2.0, 2.6, 10_000_000
    bonus = 0.5 + 0.3  # 걷기 목표 달성 + 급여이체 모두 충족
    rate = min(base + bonus, cap)
    it = round(p * rate / 100)
    assert (rate, it) == (2.6, 260_000)
    add('ai-math-06', '수리', '다음 적금 상품에 1,000만 원을 1년간 예치(단리)한 고객이 우대조건을 모두 충족했을 때 받는 세전 이자는?',
        [won(200_000), won(230_000), won(it), won(round(p * (base + bonus) / 100))], 3,
        f'적용 금리 = 기본 {base}% + 우대 0.5%p + 0.3%p = {base+bonus:.1f}%이지만 최고 {cap}% 한도가 있으므로 {rate}%. 이자 = {p:,} × {rate}% = {won(it)}. (④는 한도를 무시한 값)',
        passage=f'- 기본금리: 연 {base}%\n- 우대금리: 월 평균 10만 보 걷기 달성 시 +0.5%p, 급여이체 실적 시 +0.3%p\n- 최고 적용금리: 연 {cap}%',
        tags=['우대금리', '상품설명서', 'KB 2023상 복원'])

    # 수리 7: 연체이자
    loan, add_rate, days, principal = 5.0, 3.0, 30, 12_000_000
    late = math.floor(principal * (loan + add_rate) / 100 * days / 365)
    assert late == 78_904
    add('ai-math-07', '수리', f'대출금리가 연 {loan}%인 대출의 원금 {principal//10_000:,}만 원이 {days}일 연체되었다. 연체이자율이 "대출금리 + 연 {add_rate}%p"일 때, 연체 기간의 이자는? (1년 365일, 원 미만 절사)',
        [won(math.floor(principal * add_rate / 100 * days / 365)), won(math.floor(principal * loan / 100 * days / 365)), won(late), won(principal * 8 // 100 // 12)], 3,
        f'연체이자율 = {loan} + {add_rate} = {loan+add_rate}%. 연체이자 = {principal:,} × {loan+add_rate}% × {days}/365 = {won(late)}. (①은 가산금리만, ②는 약정금리만 적용, ④는 1/12년으로 근사)',
        tags=['연체이자'])

    # 수리 8: 거리·속력·시간
    v1, v2, total = 60, 40, 5
    dist = round(total * v1 * v2 / (v1 + v2))  # 정수 연산(부동소수 오차 회피)
    assert dist == 120
    add('ai-math-08', '수리', f'본점에서 지점까지 갈 때는 시속 {v1}km, 돌아올 때는 시속 {v2}km로 같은 길을 왕복했더니 모두 {total}시간이 걸렸다. 본점에서 지점까지의 거리는?',
        ['100km', '120km', '125km', '150km'], 2,
        f'거리를 x라 하면 x/{v1} + x/{v2} = {total} → 5x/120 = {total} → x = {dist:.0f}km. (③은 평균속력 50km/h로 잘못 계산한 값)',
        tags=['응용수리', '속력'])

    # 수리 9: 일률
    da, db = 10, 15
    together = 1 / (1 / da + 1 / db)
    assert round(together, 9) == 6
    add('ai-math-09', '수리', f'서류 검토 업무를 A사원 혼자 하면 {da}일, B사원 혼자 하면 {db}일이 걸린다. 두 사람이 함께 하면 며칠이 걸리는가?',
        ['5일', '6일', '7일', '12.5일'], 2,
        f'하루 일의 양: A 1/{da}, B 1/{db}. 함께 하면 1/{da} + 1/{db} = 1/6 → 6일. (④는 두 기간의 평균)',
        tags=['응용수리', '일률'])

    # 수리 10: 농도
    c, w, water = 8, 300, 100
    conc = c * w / (w + water)
    assert conc == 6
    add('ai-math-10', '수리', f'농도 {c}%의 소금물 {w}g에 물 {water}g을 더 넣으면 농도는 몇 %가 되는가?',
        ['4%', '5%', '6%', '7%'], 3,
        f'소금 양 = {w} × {c}% = {c*w/100:.0f}g. 전체 {w+water}g이므로 농도 = {c*w/100:.0f}/{w+water} × 100 = {conc:.0f}%.',
        tags=['응용수리', '농도'])

    # 수리 11: 확률
    men, women = 3, 2
    prob = math.comb(men, 2) / math.comb(men + women, 2)
    assert prob == 0.3
    add('ai-math-11', '수리', f'남자 직원 {men}명, 여자 직원 {women}명 중 대표 2명을 무작위로 뽑을 때, 2명 모두 남자일 확률은?',
        ['1/5', '3/10', '2/5', '3/5'], 2,
        f'전체 경우 {men+women}C2 = {math.comb(men+women, 2)}, 둘 다 남자 {men}C2 = {math.comb(men, 2)}. 확률 = {math.comb(men, 2)}/{math.comb(men+women, 2)} = 3/10. (④는 남자 비율 3/5를 그대로 쓴 값)',
        tags=['응용수리', '확률'])

    # 의사소통 3: 접속어
    add('ai-com-03', '의사소통', '다음 글의 빈칸 ㉠, ㉡에 들어갈 말을 순서대로 바르게 짝지은 것은?',
        ['반면 – 따라서', '그리고 – 그러나', '즉 – 그런데', '또한 – 예컨대'], 1,
        '㉠ 앞은 금리 인상의 긍정적 효과(예금 수요 증가), 뒤는 부정적 효과(소비 위축)라 대조의 "반면". ㉡ 뒤는 앞 두 효과를 함께 고려한다는 결론이라 "따라서".',
        passage='기준금리가 오르면 예금 금리도 함께 올라 예금 수요가 늘어난다. ( ㉠ ) 가계와 기업의 대출 이자 부담이 커져 소비와 투자가 위축될 수 있다. '
                '( ㉡ ) 중앙은행은 물가 안정과 경기 상황을 함께 고려하여 기준금리를 결정한다.',
        tags=['접속어', 'KB·신한·지역농협 복원'])

    # 의사소통 4: 문단 배열
    add('ai-com-04', '의사소통', '다음 문장을 논리적 순서에 맞게 배열한 것은?',
        ['(라) – (나) – (다) – (가)', '(나) – (다) – (가) – (라)', '(라) – (다) – (나) – (가)', '(나) – (라) – (다) – (가)'], 1,
        '(라)가 "단리와 복리"라는 화제를 제시하고, (나) 단리 설명 → (다) "반면" 복리 설명 → (가) "이 때문에" 결과 순이다.',
        passage='(가) 이 때문에 같은 금액을 같은 기간 예치하더라도 복리 상품의 이자가 더 많다.\n(나) 단리는 원금에 대해서만 이자를 계산하는 방식이다.\n'
                '(다) 반면 복리는 원금에 이미 발생한 이자까지 더한 금액에 다시 이자를 붙인다.\n(라) 예금 이자를 계산하는 방식은 크게 단리와 복리로 나뉜다.',
        tags=['문단배열'])

    # 문제해결 4: 출근 순서(완전탐색으로 해가 하나인지 검증)
    staff = 'ABCDE'
    order = [p for p in itertools.permutations(staff)
             if p.index('A') < p.index('B')                 # A는 B보다 먼저
             and p.index('C') == 2                          # C는 세 번째
             and p.index('E') - p.index('D') == 1           # D는 E 바로 앞
             and p.index('E') != 4                          # E는 마지막이 아님
             and p.index('B') != 1]                         # B는 두 번째가 아님
    assert len(order) == 1, order
    o = order[0]
    add('ai-prob-04', '문제해결', '어느 지점 직원 A~E 5명이 서로 다른 시각에 출근했다. 다음 조건을 모두 만족할 때 가장 먼저 출근한 직원은?',
        list('ABDE'), list('ABDE').index(o[0]) + 1,
        f'C가 세 번째이므로 D-E 묶음은 1·2번째 또는 4·5번째인데, 4·5번째면 E가 마지막이 되어 불가 → D-E는 1·2번째. 남은 4·5번째는 A가 B보다 먼저이므로 A-B → 가능한 순서는 {"-".join(o)} 하나뿐. 따라서 가장 먼저 출근한 직원은 {o[0]}.',
        passage='- A는 B보다 먼저 출근했다.\n- C는 세 번째로 출근했다.\n- D는 E 바로 앞에 출근했다.\n- E는 마지막으로 출근하지 않았다.\n- B는 두 번째로 출근하지 않았다.',
        tags=['순서추리', 'KB 2023상 복원'])

    # 문제해결 5: 시차
    dep_h, flight, diff = 15, 14, 9   # 서울 15시 출발, 14시간 비행, 런던은 서울보다 9시간 느림
    arr = (dep_h + flight - diff) % 24
    assert arr == 20
    add('ai-prob-05', '문제해결', f'서울에서 오후 3시에 출발한 비행기가 {flight}시간 비행 후 런던에 도착했다. 런던은 서울보다 {diff}시간 느릴 때, 도착 시각은 런던 현지 시각으로 언제인가? (같은 날 기준)',
        ['오전 5시', '오전 11시', '오후 8시', '오후 11시'], 3,
        f'서울 기준 도착 시각 = 15시 + {flight}시간 = 다음 날 05시. 런던은 {diff}시간 느리므로 05 − {diff} = 전날 20시, 즉 출발한 날 오후 8시. (①은 시차를 반영하지 않은 서울 시각)',
        tags=['시차', '지역농협 복원'])

    # 문제해결 6: 전세 vs 월세 연간 비용
    j_dep, j_loan, loan_r, save_r = 200_000_000, 120_000_000, 0.04, 0.03
    m_dep, m_rent = 50_000_000, 800_000
    jeonse = j_loan * loan_r + (j_dep - j_loan) * save_r
    wolse = m_rent * 12 + m_dep * save_r
    assert (jeonse, wolse, wolse - jeonse) == (7_200_000, 11_100_000, 3_900_000)
    add('ai-prob-06', '문제해결', '다음 조건에서 전세와 월세의 연간 주거비용을 비교할 때, 어느 쪽이 연간 얼마나 더 저렴한가? (기회비용 포함)',
        ['전세가 240만 원 저렴', '전세가 390만 원 저렴', '월세가 150만 원 저렴', '전세가 960만 원 저렴'], 2,
        f'전세: 대출 이자 {j_loan:,} × 4% = 480만 원 + 자기자금 {j_dep-j_loan:,} × 3%(예금 기회비용) = 240만 원 → 720만 원. '
        f'월세: 월세 80만 × 12 = 960만 원 + 보증금 {m_dep:,} × 3% = 150만 원 → 1,110만 원. 차이 = 390만 원으로 전세가 저렴.',
        passage='- 전세: 보증금 2억 원(이 중 1억 2천만 원은 연 4% 전세대출, 나머지는 예금에서 인출)\n- 월세: 보증금 5천만 원(예금에서 인출), 월세 80만 원\n- 예금에서 인출한 돈은 연 3% 이자를 포기한 것으로 본다(기회비용).',
        tags=['상품비교', '전세월세', 'KB 2025상 복원'])
    return Q

if __name__ == '__main__':
    qs = official() + public() + ai()
    json.dump({'version': 1, 'updated': '2026-12-16', 'count': len(qs), 'questions': qs},
              open(os.path.join(HERE, 'questions.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(len(qs), {a: sum(1 for q in qs if q['area'] == a) for a in ('의사소통', '수리', '문제해결')},
          {t: sum(1 for q in qs if q['source']['type'] == t) for t in ('official', 'public', 'ai')})

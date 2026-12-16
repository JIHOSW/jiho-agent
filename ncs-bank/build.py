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
    add('ai-math-01', '수리', f'오늘 미국 달러화의 매매기준율은 1달러당 {base:,}원이고, 현찰 매매 수수료율은 {fee*100}%이다. 고객이 {usd}달러를 현찰로 살 때 필요한 원화 금액은? (원 미만 절사)',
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
    return Q

if __name__ == '__main__':
    qs = official() + ai()
    json.dump({'version': 1, 'updated': '2026-12-16', 'count': len(qs), 'questions': qs},
              open(os.path.join(HERE, 'questions.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(len(qs), {a: sum(1 for q in qs if q['area'] == a) for a in ('의사소통', '수리', '문제해결')},
          {t: sum(1 for q in qs if q['source']['type'] == t) for t in ('official', 'ai')})

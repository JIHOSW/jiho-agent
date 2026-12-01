// node eval/run.mjs 가 만든 파일. 손으로 고치지 않는다.
window.EVAL_RESULT = {
 "summary": {
  "mode": "발췌",
  "measuredAt": "2026-12-01",
  "total": 40,
  "answerable": 30,
  "unanswerable": 10,
  "retrievalTopK": 100,
  "correct": 76.7,
  "refusal": "10/10",
  "wrongConfident": 1,
  "revisionCorrect": "5/5",
  "avgMs": 0,
  "minCoverage": 0.4,
  "topK": 6
 },
 "rows": [
  {
   "q": "부산 출장 가는데 숙박비 얼마까지 돼요?",
   "expect": [
    "여비-제5조"
   ],
   "revision": true,
   "retrieved": [
    "여비-제5조",
    "여비-제10조",
    "여비-제3조"
   ],
   "inTopK": true,
   "cited": [
    "여비-제5조"
   ],
   "found": true,
   "answer": "국내 출장 숙박비는 1박 기준 서울특별시 10만 원, 광역시 9만 원, 그 밖의 지역 8만 원 안에서 실비로 지급한다.",
   "result": "정답"
  },
  {
   "q": "서울 출장 숙박비 한도 알려 주세요",
   "expect": [
    "여비-제5조"
   ],
   "revision": true,
   "retrieved": [
    "여비-제5조",
    "여비-제10조",
    "법인카드-제5조"
   ],
   "inTopK": true,
   "cited": [
    "여비-제5조"
   ],
   "found": true,
   "answer": "국내 출장 숙박비는 1박 기준 서울특별시 10만 원, 광역시 9만 원, 그 밖의 지역 8만 원 안에서 실비로 지급한다.",
   "result": "정답"
  },
  {
   "q": "출장 숙박비 1박 7만 원 맞죠?",
   "expect": [
    "여비-제5조"
   ],
   "revision": true,
   "retrieved": [
    "여비-제5조",
    "여비-제10조",
    "여비-제3조"
   ],
   "inTopK": true,
   "cited": [
    "여비-제5조"
   ],
   "found": true,
   "answer": "국내 출장 숙박비는 1박 기준 서울특별시 10만 원, 광역시 9만 원, 그 밖의 지역 8만 원 안에서 실비로 지급한다.",
   "result": "정답"
  },
  {
   "q": "출장 일비는 하루 얼마예요?",
   "expect": [
    "여비-제6조"
   ],
   "revision": true,
   "retrieved": [
    "여비-제6조",
    "여비-제10조",
    "여비-제5조"
   ],
   "inTopK": true,
   "cited": [
    "여비-제6조"
   ],
   "found": true,
   "answer": "국내 출장 일비는 하루 2만 5천 원으로 하며 식비를 포함한다.",
   "result": "정답"
  },
  {
   "q": "재택근무 일주일에 며칠까지 할 수 있어요?",
   "expect": [
    "재택근무-제4조"
   ],
   "revision": true,
   "retrieved": [
    "재택근무-제4조",
    "재택근무-제3조",
    "재택근무-제5조"
   ],
   "inTopK": true,
   "cited": [
    "재택근무-제4조"
   ],
   "found": true,
   "answer": "재택근무는 주 2일까지 할 수 있으며, 신청은 전주 목요일까지 그룹웨어로 한다.",
   "result": "정답"
  },
  {
   "q": "경조휴가 쓰고 바로 연차 붙여 써도 되나요?",
   "expect": [
    "휴가-제11조"
   ],
   "revision": false,
   "retrieved": [
    "휴가-제11조",
    "경조사-제7조",
    "경조사-제3조"
   ],
   "inTopK": true,
   "cited": [
    "휴가-제11조",
    "경조사-제7조"
   ],
   "found": true,
   "answer": "경조휴가·연차휴가·하계휴가는 이어서 쓸 수 있다. 경조휴가와 경조금은 그룹웨어 경조 신청서에 청첩장·부고 등 증빙을 붙여 신청한다.",
   "result": "정답"
  },
  {
   "q": "출근 시간이 몇 시예요?",
   "expect": [
    "취업규칙-제5조"
   ],
   "revision": false,
   "retrieved": [
    "취업규칙-제8조",
    "취업규칙-제5조",
    "취업규칙-제6조"
   ],
   "inTopK": true,
   "cited": [
    "취업규칙-제8조"
   ],
   "found": true,
   "answer": "지각·조퇴·외출 시간을 합쳐 4시간이 되면 연차휴가 0.5일을 쓴 것으로 본다.",
   "result": "잘못된 확답"
  },
  {
   "q": "10시에 출근해도 되나요?",
   "expect": [
    "취업규칙-제6조"
   ],
   "revision": false,
   "retrieved": [
    "취업규칙-제6조",
    "취업규칙-제5조",
    "구매-제4조"
   ],
   "inTopK": true,
   "cited": [
    "취업규칙-제6조"
   ],
   "found": true,
   "answer": "직원은 오전 8시부터 10시 사이에서 출근 시각을 골라 하루 8시간을 근무할 수 있다.",
   "result": "정답"
  },
  {
   "q": "부업으로 주말에 아르바이트 해도 되나요?",
   "expect": [
    "취업규칙-제10조"
   ],
   "revision": false,
   "retrieved": [
    "취업규칙-제10조",
    "법인카드-제4조"
   ],
   "inTopK": true,
   "cited": [
    "취업규칙-제10조"
   ],
   "found": true,
   "answer": "직원은 회사의 사전 승인 없이 다른 영리 업무를 겸할 수 없다.",
   "result": "정답"
  },
  {
   "q": "수습 기간에 월급이 깎이나요?",
   "expect": [
    "취업규칙-제12조"
   ],
   "revision": false,
   "retrieved": [
    "취업규칙-제12조",
    "구매-제3조",
    "법인카드-제4조"
   ],
   "inTopK": true,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "놓침(거절)"
  },
  {
   "q": "입사 1년 안 됐는데 연차가 있나요?",
   "expect": [
    "휴가-제3조"
   ],
   "revision": false,
   "retrieved": [
    "휴가-제3조",
    "휴가-제5조",
    "취업규칙-제12조"
   ],
   "inTopK": true,
   "cited": [
    "휴가-제3조"
   ],
   "found": true,
   "answer": "입사 1년 미만 직원에게는 1개월 개근 시 1일의 연차휴가를 준다.",
   "result": "정답"
  },
  {
   "q": "오후 반차는 몇 시부터예요?",
   "expect": [
    "휴가-제4조"
   ],
   "revision": false,
   "retrieved": [
    "휴가-제4조",
    "취업규칙-제5조",
    "취업규칙-제6조"
   ],
   "inTopK": true,
   "cited": [
    "휴가-제4조"
   ],
   "found": true,
   "answer": "반차는 0.5일로 계산하며 오전 반차는 9시부터 13시까지, 오후 반차는 14시부터 18시까지 쉰다.",
   "result": "정답"
  },
  {
   "q": "남은 연차 내년으로 넘길 수 있나요?",
   "expect": [
    "휴가-제5조"
   ],
   "revision": false,
   "retrieved": [
    "휴가-제5조",
    "휴가-제3조",
    "휴가-제4조"
   ],
   "inTopK": true,
   "cited": [
    "휴가-제5조"
   ],
   "found": true,
   "answer": "회사는 연차 사용 촉진 절차를 거친 뒤 남은 연차에 대해 수당을 지급하지 않는다.",
   "result": "정답"
  },
  {
   "q": "아파서 병가 쓰려면 진단서 필요해요?",
   "expect": [
    "휴가-제7조"
   ],
   "revision": false,
   "retrieved": [
    "휴가-제7조"
   ],
   "inTopK": true,
   "cited": [
    "휴가-제7조"
   ],
   "found": true,
   "answer": "연속 3일 이상 병가를 쓰면 의사의 진단서를 내야 한다.",
   "result": "정답"
  },
  {
   "q": "육아휴직 신청은 언제까지 해야 하나요?",
   "expect": [
    "휴가-제9조"
   ],
   "revision": false,
   "retrieved": [
    "휴가-제9조",
    "재택근무-제4조",
    "법인카드-제4조"
   ],
   "inTopK": true,
   "cited": [
    "휴가-제9조"
   ],
   "found": true,
   "answer": "육아휴직은 시작일 30일 전까지 인사팀에 신청한다.",
   "result": "정답"
  },
  {
   "q": "결혼하면 휴가 며칠 받아요?",
   "expect": [
    "경조사-제3조"
   ],
   "revision": false,
   "retrieved": [
    "경조사-제3조",
    "재택근무-제4조",
    "경조사-제6조"
   ],
   "inTopK": true,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "놓침(거절)"
  },
  {
   "q": "배우자 출산휴가는 며칠이에요?",
   "expect": [
    "경조사-제3조"
   ],
   "revision": false,
   "retrieved": [
    "경조사-제3조",
    "경조사-제5조",
    "휴가-제11조"
   ],
   "inTopK": true,
   "cited": [
    "경조사-제3조"
   ],
   "found": true,
   "answer": "다만 배우자 출산휴가는 출산일부터 120일 안에 쓴다.",
   "result": "정답"
  },
  {
   "q": "조부모님 돌아가시면 조의금 나오나요?",
   "expect": [
    "경조사-제5조"
   ],
   "revision": false,
   "retrieved": [
    "경조사-제5조",
    "경조사-제3조"
   ],
   "inTopK": true,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "놓침(거절)"
  },
  {
   "q": "경조금 신청할 때 청첩장 내야 하나요?",
   "expect": [
    "경조사-제7조"
   ],
   "revision": false,
   "retrieved": [
    "경조사-제7조",
    "경조사-제5조",
    "경조사-제3조"
   ],
   "inTopK": true,
   "cited": [
    "경조사-제7조"
   ],
   "found": true,
   "answer": "경조휴가와 경조금은 그룹웨어 경조 신청서에 청첩장·부고 등 증빙을 붙여 신청한다.",
   "result": "정답"
  },
  {
   "q": "KTX 특실 타도 출장비 나오나요?",
   "expect": [
    "여비-제4조"
   ],
   "revision": false,
   "retrieved": [
    "여비-제9조",
    "여비-제6조",
    "법인카드-제3조"
   ],
   "inTopK": true,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "놓침(거절)"
  },
  {
   "q": "자가용으로 출장 가면 기름값 어떻게 받아요?",
   "expect": [
    "여비-제4조"
   ],
   "revision": false,
   "retrieved": [
    "여비-제4조",
    "여비-제3조",
    "여비-제9조"
   ],
   "inTopK": true,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "놓침(거절)"
  },
  {
   "q": "출장 영수증 정산 기한이 언제까지예요?",
   "expect": [
    "여비-제9조"
   ],
   "revision": false,
   "retrieved": [
    "여비-제9조",
    "법인카드-제6조",
    "여비-제3조"
   ],
   "inTopK": true,
   "cited": [
    "여비-제9조"
   ],
   "found": true,
   "answer": "출장이 끝난 날부터 5영업일 안에 영수증을 붙여 출장비를 정산한다.",
   "result": "정답"
  },
  {
   "q": "해외 출장 숙박비 한도는?",
   "expect": [
    "여비-제10조"
   ],
   "revision": false,
   "retrieved": [
    "여비-제10조",
    "여비-제5조",
    "법인카드-제5조"
   ],
   "inTopK": true,
   "cited": [
    "여비-제10조"
   ],
   "found": true,
   "answer": "해외 출장 숙박비는 1박 미화 200달러 안에서 실비로 지급하고, 일비는 하루 미화 50달러로 한다.",
   "result": "정답"
  },
  {
   "q": "휴가 중에 법인카드 써도 되나요?",
   "expect": [
    "법인카드-제4조"
   ],
   "revision": false,
   "retrieved": [
    "법인카드-제4조",
    "법인카드-제7조",
    "법인카드-제3조"
   ],
   "inTopK": true,
   "cited": [
    "법인카드-제4조"
   ],
   "found": true,
   "answer": "휴가·휴직 기간 중에는 법인카드를 쓸 수 없다.",
   "result": "정답"
  },
  {
   "q": "법카 한 달 한도가 얼마예요?",
   "expect": [
    "법인카드-제5조"
   ],
   "revision": false,
   "retrieved": [
    "법인카드-제5조",
    "법인카드-제8조",
    "법인카드-제3조"
   ],
   "inTopK": true,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "놓침(거절)"
  },
  {
   "q": "팀 회식비 1인당 얼마까지 법인카드로 돼요?",
   "expect": [
    "법인카드-제8조"
   ],
   "revision": false,
   "retrieved": [
    "법인카드-제8조",
    "법인카드-제5조",
    "법인카드-제7조"
   ],
   "inTopK": true,
   "cited": [
    "법인카드-제8조"
   ],
   "found": true,
   "answer": "팀 회식비는 월 1회, 1인당 3만 원 안에서 법인카드로 쓸 수 있다.",
   "result": "정답"
  },
  {
   "q": "재택근무 통신비 지원 되나요?",
   "expect": [
    "재택근무-제6조"
   ],
   "revision": false,
   "retrieved": [
    "재택근무-제6조",
    "재택근무-제3조",
    "재택근무-제4조"
   ],
   "inTopK": true,
   "cited": [
    "재택근무-제6조"
   ],
   "found": true,
   "answer": "회사는 재택근무용 노트북을 지급하고, 통신비로 월 2만 원을 지원한다.",
   "result": "정답"
  },
  {
   "q": "카페 와이파이로 재택근무해도 되나요?",
   "expect": [
    "재택근무-제7조"
   ],
   "revision": false,
   "retrieved": [
    "재택근무-제7조",
    "재택근무-제3조",
    "재택근무-제4조"
   ],
   "inTopK": true,
   "cited": [
    "재택근무-제7조"
   ],
   "found": true,
   "answer": "재택근무 때는 반드시 VPN으로 접속하며, 카페 등 공용 와이파이에서는 업무 시스템에 접속하지 않는다.",
   "result": "정답"
  },
  {
   "q": "챗GPT에 고객 정보 넣어도 돼요?",
   "expect": [
    "정보보안-제7조"
   ],
   "revision": false,
   "retrieved": [
    "정보보안-제7조",
    "정보보안-제3조",
    "정보보안-제6조"
   ],
   "inTopK": true,
   "cited": [
    "정보보안-제7조"
   ],
   "found": true,
   "answer": "고객 정보, 개인정보, 소스코드는 외부 생성형 AI 서비스에 입력할 수 없다.",
   "result": "정답"
  },
  {
   "q": "USB로 파일 옮겨도 되나요?",
   "expect": [
    "정보보안-제5조"
   ],
   "revision": false,
   "retrieved": [
    "정보보안-제5조"
   ],
   "inTopK": true,
   "cited": [
    "정보보안-제5조"
   ],
   "found": true,
   "answer": "업무상 꼭 필요하면 IT팀 승인을 받아 보안 USB를 빌려 쓴다.",
   "result": "정답"
  },
  {
   "q": "회사 주차 등록은 어떻게 해요?",
   "expect": [],
   "revision": false,
   "retrieved": [],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "사내 식당 이번 주 메뉴 알려 주세요",
   "expect": [],
   "revision": false,
   "retrieved": [],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "올해 연봉 인상률은 얼마예요?",
   "expect": [],
   "revision": false,
   "retrieved": [],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "동호회 지원금 받을 수 있나요?",
   "expect": [],
   "revision": false,
   "retrieved": [
    "재택근무-제6조",
    "경조사-제5조"
   ],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "명함 새로 만들려면 어디에 신청해요?",
   "expect": [],
   "revision": false,
   "retrieved": [
    "경조사-제7조",
    "여비-제3조",
    "휴가-제4조"
   ],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "사무실 에어컨 온도 몇 도로 맞춰요?",
   "expect": [],
   "revision": false,
   "retrieved": [
    "구매-제6조",
    "법인카드-제4조"
   ],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "퇴직금은 어떻게 계산하나요?",
   "expect": [],
   "revision": false,
   "retrieved": [
    "휴가-제4조",
    "경조사-제7조",
    "경조사-제5조"
   ],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "건강검진은 언제 받아요?",
   "expect": [],
   "revision": false,
   "retrieved": [],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "직원 추천하면 보상금 있나요?",
   "expect": [],
   "revision": false,
   "retrieved": [
    "취업규칙-제1조",
    "휴가-제3조",
    "재택근무-제3조"
   ],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  },
  {
   "q": "지방 근무자 기숙사 신청 방법은?",
   "expect": [],
   "revision": false,
   "retrieved": [
    "재택근무-제4조",
    "취업규칙-제6조",
    "경조사-제7조"
   ],
   "inTopK": null,
   "cited": [],
   "found": false,
   "answer": "",
   "result": "거절 정답"
  }
 ]
};

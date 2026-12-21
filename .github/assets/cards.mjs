// README 프로젝트 카드 생성기
// 새 프로젝트를 추가할 때: 아래 cards 배열에 한 줄을 추가하고
//   node .github/assets/cards.mjs
// 를 실행하면 .github/assets/<파일명>.svg 가 만들어집니다.
// 항목: [파일명, 번호, 구분, 제목(14자 안팎), [소개 1줄, 소개 2줄](각 18자 안팎), [키워드 최대 3개], 강조색]
// 대표 사진: .github/assets/photos/<파일명에서 card- 를 뺀 이름>.jpg (16:10 화면 캡처 권장, 사진 전체가 잘리지 않고 보임)
// GitHub는 SVG 안에서 다른 파일을 불러오지 못하므로 사진을 SVG 안에 직접 넣습니다.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const out = dirname(fileURLToPath(import.meta.url));
const FONT = `'Pretendard','Noto Sans KR','Apple SD Gothic Neo','Malgun Gothic',sans-serif`;
const w = (s, fs) => [...s].reduce((a, c) => a + (/[ㄱ-힝]/.test(c) ? fs * 0.98 : c === ' ' ? fs * 0.3 : fs * 0.58), 0);
const cards = [
  ['card-saas', '01', '개인 기획·구현', '고객 온보딩 지원 서비스', ['가상의 문서관리 SaaS 고객의', '첫 활용을 돕는 규칙 기반 프로토타입'], ['웹 프로토타입', '업무 시나리오'], '#E1323F'],
  ['card-onboarding', '02', '개인 학습·실습', '고객 온보딩 에이전트', ['LLM이 도구를 골라 진단부터', '교육 계획까지 이어 가는 에이전트'], ['Gemini', '사람 승인', '시연판'], '#F97316'],
  ['card-blog', '03', '개인 학습·실습', 'AI 블로그 자동화 에이전트', ['자료 수집, 출처 확인, 검수를 잇는', 'Claude Code 기반 글쓰기 에이전트'], ['Claude Code', '출처 검증', '글 3편'], '#8B5CF6'],
  ['card-motion', '04', '개인 학습·실습', 'HTML 모션 PPT', ['발표 노트, 화면 전환, 계산 기능을', '담은 10장 HTML 발표자료'], ['HTML', '모션', '오프라인 단일 파일'], '#3B82F6'],
  ['card-career', '05', '개인 기획·구현', 'AI 직군 적성검사', ['상황·관심 영역에 따라 갈래가 나뉘는', '대화형 AI 직군 적성검사 에이전트'], ['규칙 기반', 'AI 직군 42개', '웹 체험'], '#06B6D4'],
  ['card-switchboard', '06', '개인 학습·실습', '에이전트 팀 관제 대시보드', ['블로그 에이전트의 역할과 업무 흐름을', '애니메이션으로 보여 주는 관제 화면'], ['Tailwind', '애니메이션', '시연용 수치 표시'], '#EAB308'],
  ['card-b2b', '07', '개인 학습·실습', 'B2B 영업제안서 모션 PPT', ['고객 미팅 내용을 요구표·목차로 정리해', '만든 10장 모션 HTML 제안서'], ['요구 분석', '모션 HTML', 'PPT 초안'], '#10B981'],
  ['card-support', '08', '개인 기획·구현', '기술지원 티켓 에이전트', ['문의 분류부터 답변 초안, KB 환류까지', '잇는 기술지원 1차 대응 에이전트'], ['SLA 분류', '사람 승인', 'KB 환류'], '#0F766E'],
  ['card-hankkeut', '09', '팀 해커톤 출품', '한끗 청년 AI 에이전트', ['알바 공고를 올리면 보험료와 줄어드는', '지원까지 빼고 남는 돈을 계산'], ['Claude API', '규칙표 계산', '시험 172건'], '#EC4899'],
  ['card-work', '10', '개인 기획·구현', '업무 자동화 에이전트', ['회의록·메일에서 할 일을 뽑아', '주간업무보고까지 잇는 사무 에이전트'], ['회의록', '메일 분류', '주간보고'], '#4F46E5'],
  ['card-nuri', '11', '개인 기획·구현', '업무 자동화 AI 에이전트', ['대화로 일을 맡기면 AI 비서가 메일·', '회의록을 살피고 처리, 발송은 승인 후'], ['Claude 에이전트', '도구 10개', '사람 승인'], '#7C6CFF'],
  ['card-rulebot', '12', '개인 기획·구현', '사내 규정 RAG 에이전트', ['규정을 찾아 읽고 계산·되묻기·부서 문의', '까지 스스로 고르는 RAG 에이전트'], ['도구 6개', '인용 검사', '사람 승인'], '#5B54F0'],
  ['card-ax', '13', '개인 기획·구현', 'AX 도입 에이전트', ['상담 로그 진단부터 지식·화법·테스트·', '성과 리포트까지 AI 상담 도입 6단계'], ['도입 6단계', '근거 검사', '사람 승인'], '#5E56F0'],
  ['card-hr', '14', '개인 기획·구현', 'HR 업무자동화 AI 에이전트', ['채팅으로 연차를 신청·승인하고, 규정은', '조항 출처와 함께 답하는 HR 에이전트'], ['PostgreSQL', '도구 7개', '관리자 승인'], '#3B6CF6'],
  ['card-conflict', '15', '개인 기획·구현', '사내 규정 충돌 점검 도구', ['규정 문서끼리 다른 곳을 원문 인용으로', '찾고, 승인 전후 챗봇 정답 수를 비교'], ['인용 검사', '사람 승인', '정답 10→12/12'], '#0EA5E9'],
  ['card-nopo', '16', '팀 프로젝트 · Tech Lead', '오늘의 노포', ['대전 노포 434곳 중 상황에 맞는 3곳을', 'SQL로 고르고 AI가 이유를 쓰는 챗봇'], ['SQL 기반 RAG', 'Docker·Render', '실제 AI 130회'], '#D9541E'],
];
for (const [file, num, cat, title, lines, tags, ac] of cards) {
  let x = 40;
  const pills = tags.map(t => { const pw = Math.round(w(t, 14) + 28); const s = `<rect x="${x}" y="549" width="${pw}" height="30" rx="15" fill="#FFFFFF" fill-opacity="0.08" stroke="#FFFFFF" stroke-opacity="0.16"/><text x="${x + pw / 2}" y="569" fill="#E5E7EB" text-anchor="middle">${t}</text>`; x += pw + 8; return s; }).join('');
  const photo = readFileSync(`${out}/photos/${file.replace('card-', '')}.jpg`).toString('base64');
  writeFileSync(`${out}/${file}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="605" viewBox="0 0 600 605">
<defs><radialGradient id="g" cx="1" cy="1" r="0.9"><stop offset="0" stop-color="${ac}" stop-opacity="0.45"/><stop offset="1" stop-color="${ac}" stop-opacity="0"/></radialGradient>
<clipPath id="c"><rect width="600" height="605" rx="24"/></clipPath></defs>
<g clip-path="url(#c)" font-family="${FONT}">
<rect width="600" height="605" fill="#0F1422"/><rect y="375" width="600" height="230" fill="url(#g)"/>
<image href="data:image/jpeg;base64,${photo}" width="600" height="375" preserveAspectRatio="xMidYMid meet"/>
<rect y="374" width="600" height="3" fill="${ac}"/>
<text x="566" y="525" fill="#FFFFFF" fill-opacity="0.07" font-size="120" font-weight="800" text-anchor="end">${num}</text>
<circle cx="45" cy="410" r="5" fill="${ac}"/>
<text x="60" y="416" fill="#94A3B8" font-size="15" font-weight="700" letter-spacing="1">${num} · ${cat}</text>
<text x="40" y="461" fill="#FFFFFF" font-size="30" font-weight="800">${title}</text>
<text x="40" y="499" fill="#CBD5E1" font-size="18">${lines[0]}</text>
<text x="40" y="526" fill="#CBD5E1" font-size="18">${lines[1]}</text>
<g font-size="14" font-weight="700">${pills}</g>
</g></svg>`);
}
console.log('cards', cards.length);

// '프로젝트 더 보기' 버튼 이미지: 접힌 표에 들어간 프로젝트가 바뀌면 아래 목록을 고치고 다시 실행
const more = ['규정 RAG', '누리', '업무 자동화', '한끗', '기술지원', 'B2B', '온보딩 서비스', '온보딩 에이전트', '블로그', '모션 PPT', '적성검사', '관제'];
{
  const sub = more.join(' · ');
  writeFileSync(`${out}/more-projects.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="128" viewBox="0 0 1200 128">
<defs><linearGradient id="m" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#E1323F" stop-opacity="0.28"/><stop offset="0.5" stop-color="#8B5CF6" stop-opacity="0.18"/><stop offset="1" stop-color="#06B6D4" stop-opacity="0.28"/></linearGradient>
<clipPath id="c"><rect width="1200" height="128" rx="24"/></clipPath></defs>
<g clip-path="url(#c)" font-family="${FONT}">
<rect width="1200" height="128" fill="#0F1422"/><rect width="1200" height="128" fill="url(#m)"/>
<rect x="1" y="1" width="1198" height="126" rx="23" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="2"/>
<rect x="40" y="34" width="60" height="60" rx="18" fill="#FFFFFF"/>
<text x="70" y="77" fill="#0F1422" font-size="30" font-weight="800" text-anchor="middle">+${more.length}</text>
<text x="124" y="60" fill="#FFFFFF" font-size="32" font-weight="800">프로젝트 더 보기</text>
<text x="124" y="94" fill="#CBD5E1" font-size="15">${sub}</text>
<rect x="1000" y="38" width="160" height="52" rx="26" fill="#FFFFFF"/>
<text x="1062" y="72" fill="#0F1422" font-size="20" font-weight="800" text-anchor="middle">펼치기</text>
<path d="M1112 58 l10 10 l10 -10" fill="none" stroke="#0F1422" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
</g></svg>`);
}

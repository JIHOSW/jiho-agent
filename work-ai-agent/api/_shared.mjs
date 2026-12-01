// 서버 함수 공통: 호출 제한, CORS, Claude 클라이언트, SDK 오류 → 응답. (이름이 _로 시작해 Vercel이 주소로 내보내지 않는다)
import Anthropic from '@anthropic-ai/sdk';

export const MODEL = 'claude-haiku-5-5'; // 비용: 입력 100만 토큰당 0.10달러(Opus 5.5의 약 1/40)

// 같은 곳에서 짧은 시간에 너무 많이 부르면 막는다.
// shortcut: 서버 인스턴스 메모리에 세므로 인스턴스가 여러 개면 합산되지 않음 → 공개 트래픽이 많아지면 KV 저장소로
export function limiter({ perMinute, perHour }) {
  const hits = new Map();
  return (ip, now = Date.now()) => {
    const list = (hits.get(ip) || []).filter(t => now - t < 3_600_000);
    if (list.filter(t => now - t < 60_000).length >= perMinute || list.length >= perHour) { hits.set(ip, list); return true; }
    list.push(now); hits.set(ip, list);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > 3_600_000) hits.delete(k);
    return false;
  };
}

export function makeClient(env) {
  // 붙여 넣을 때 섞인 앞뒤 공백·줄바꿈 때문에 인증이 실패하지 않도록 잘라 낸다
  const workspace = (env.ANTHROPIC_WORKSPACE_ID || '').trim();
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY.trim(), ...(workspace ? { defaultHeaders: { 'anthropic-workspace-id': workspace } } : {}) });
}

export function apiError(error) {
  if (error instanceof Anthropic.RateLimitError) return [429, { error: 'AI 사용 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요.' }];
  if (error instanceof Anthropic.AuthenticationError) return [503, { error: 'AI 서버의 API 키가 올바르지 않습니다.' }];
  if (error instanceof Anthropic.BadRequestError) {
    console.log('bad-request', error.message); // 입력 내용은 남기지 않고 API 오류 문구만 기록
    return [400, { error: 'AI 요청 형식에 문제가 있습니다.' }];
  }
  if (error instanceof Anthropic.APIError) return [502, { error: 'AI 서버가 응답하지 않습니다. 잠시 뒤 다시 시도해 주세요.' }];
  return [500, { error: '알 수 없는 오류가 발생했습니다.' }];
}

function corsHeaders(req, env) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  return origin && allowed.includes(origin)
    ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
    : {};
}

// Vercel 핸들러 껍데기: CORS·메서드·호출 제한을 처리하고 run(body, env)이 돌려준 [상태, 본문]을 보낸다
export function handlerFor(run, tooMany) {
  return async function handler(req, res) {
    const env = process.env, cors = corsHeaders(req, env);
    const send = (status, body) => { for (const [k, v] of Object.entries(cors)) res.setHeader(k, v); res.status(status).json(body); };
    if (req.method === 'OPTIONS') return send(204, {});
    if (req.method !== 'POST') return send(405, { error: 'POST만 받습니다.' });
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    if (tooMany(ip)) return send(429, { error: '요청이 너무 많아요. 1분쯤 뒤에 다시 시도해 주세요.' });
    const [status, body] = await run(req.body, env);
    return send(status, body);
  };
}

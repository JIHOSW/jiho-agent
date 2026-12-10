import { useEffect, useRef, useState } from 'react'

const ROLE = { EMPLOYEE: '직원', MANAGER: '관리자' }
const SUGGESTIONS = {
  EMPLOYEE: ['내 연차 며칠 남았어?', '다음 주 금요일 연차 써줘', '내 신청 내역 보여줘', '경조사 휴가 며칠이야?'],
  MANAGER: ['대기 중인 신청 보여줘', '연차는 언제 차감돼?', '병가는 며칠까지 쓸 수 있어?'],
}
const CARD_TITLE = {
  create_leave_request: '연차 신청서',
  list_my_leave_requests: '내 신청 내역',
  list_pending_requests: '대기 중인 신청',
  approve_leave_request: '승인했어요',
  reject_leave_request: '반려했어요',
}

async function api(path, body) {
  const options =
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  let res
  try {
    res = await fetch('/api' + path, options)
  } catch {
    throw new Error('서버에 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(typeof data.detail === 'string' ? data.detail : '요청을 처리하지 못했어요.')
    error.status = res.status
    throw error
  }
  return data
}

export default function App() {
  const [user, setUser] = useState(undefined) // undefined: 세션 확인 중, null: 로그아웃 상태

  useEffect(() => {
    api('/me').then(setUser, () => setUser(null))
  }, [])

  if (user === undefined) return <p className="loading">불러오고 있어요</p>
  if (!user) return <Login onLogin={setUser} />
  return <Chat user={user} onLogout={() => setUser(null)} />
}

function Login({ onLogin }) {
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [accounts, setAccounts] = useState([])
  const submitButton = useRef(null)

  useEffect(() => {
    api('/demo-accounts').then(setAccounts, () => {})
  }, [])

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onLogin(await api('/login', { login_id: loginId, password }))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <main className="login">
      <div className="login-form">
      <span className="logo" aria-hidden="true">
        HR
      </span>
      <h1>
        HR 에이전트에
        <br />
        로그인해 주세요
      </h1>
      <p className="sub">연차 신청과 승인, 사내 규정 질문을 채팅으로 해요. 모든 데이터는 가상이에요.</p>

      <form onSubmit={submit}>
        <label>
          아이디
          <input value={loginId} onChange={(e) => setLoginId(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          비밀번호
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        <p className="error" role="alert">
          {error}
        </p>
        <button type="submit" className="primary" disabled={busy} ref={submitButton}>
          {busy ? '로그인하고 있어요' : '로그인'}
        </button>
      </form>
      </div>

      {accounts.length > 0 && (
        <section className="demo" aria-labelledby="demo-title">
          <h2 id="demo-title">데모 계정</h2>
          <p className="hint">계정을 누르면 아이디와 비밀번호가 채워져요.</p>
          <ul className="rows">
            {accounts.map((a) => (
              <li key={a.login_id}>
                <button
                  type="button"
                  className="account"
                  aria-label={`${a.name} 계정 입력`}
                  onClick={() => {
                    setLoginId(a.login_id)
                    setPassword(a.password)
                    submitButton.current?.focus()
                  }}
                >
                  <span className={'avatar ' + a.role} aria-hidden="true">
                    {a.name[0]}
                  </span>
                  <span className="grow">
                    <span className="row-title">
                      {a.name} <span className={'badge ' + a.role}>{ROLE[a.role]}</span>
                    </span>
                    <span className="row-sub">
                      {a.department} · {a.login_id} / {a.password}
                      {a.note && ` · ${a.note}`}
                    </span>
                  </span>
                  <span className="chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}

function Chat({ user, onLogout }) {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const bottom = useRef(null)

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, busy])

  async function send(text) {
    text = text.trim()
    if (!text || busy) return
    const next = [...messages, { role: 'user', content: text }]
    setMessages(next)
    setInput('')
    setBusy(true)
    // 서버에는 최근 대화의 글만 보낸다. 오류 말풍선은 빼고, 첫 메시지는 사용자 것이 되게 한다.
    const history = next.filter((m) => !m.error).slice(-20)
    while (history[0].role !== 'user') history.shift()
    try {
      const { reply, cards } = await api('/chat', {
        messages: history.map(({ role, content }) => ({ role, content })),
      })
      setMessages((m) => [...m, { role: 'assistant', content: reply, cards }])
    } catch (err) {
      if (err.status === 401) return onLogout()
      setMessages((m) => [...m, { role: 'assistant', content: err.message, error: true }])
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    await api('/logout', {}).catch(() => {})
    onLogout()
  }

  return (
    <div className="chat">
      <aside className="side">
        <div className="brand">
          <span className="logo" aria-hidden="true">
            HR
          </span>
          <div>
            <strong>HR 에이전트</strong>
            <p className="who">
              {user.name} · {user.department} · {ROLE[user.role]}
            </p>
          </div>
        </div>
        <nav className="suggestions" aria-label="추천 질문">
          <p className="side-label">추천 질문</p>
          {SUGGESTIONS[user.role].map((q) => (
            <button key={q} type="button" className="chip" disabled={busy} onClick={() => send(q)}>
              {q}
            </button>
          ))}
        </nav>
        <button type="button" className="text logout" onClick={logout}>
          로그아웃
        </button>
      </aside>

      <main className="messages" aria-live="polite" data-clarity-mask="true">
        {messages.length === 0 && (
          <div className="empty">
            <h2>
              {user.name}님,
              <br />
              무엇을 도와드릴까요?
            </h2>
            <p>
              {user.role === 'MANAGER'
                ? `${user.department}의 대기 중인 연차 신청을 보고 승인하거나 반려할 수 있어요.`
                : '연차를 신청하거나 남은 연차, 사내 규정을 물어볼 수 있어요.'}
            </p>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}${m.error ? ' error' : ''}`}>
            <div className="bubble">{m.content}</div>
            {m.cards?.map((card, j) => (
              <Card key={j} {...card} />
            ))}
          </div>
        ))}
        {busy && (
          <div className="msg assistant">
            <div className="bubble typing">
              <i />
              <i />
              <i />
              <span className="sr-only">답변을 쓰고 있어요</span>
            </div>
          </div>
        )}
        <div ref={bottom} />
      </main>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
      >
        <input
          aria-label="메시지"
          placeholder="메시지를 입력해 주세요"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={2000}
          disabled={busy}
          autoFocus
        />
        <button type="submit" className="send" aria-label="전송" disabled={busy || !input.trim()}>
          ↑
        </button>
      </form>
    </div>
  )
}

// 성공한 도구 결과를 그대로 보여 준다. 모델의 문장과 별개로 DB에 기록된 값을 확인할 수 있다.
function Card({ tool, data }) {
  if (tool === 'search_policy') {
    if (!data.length) return null
    return (
      <div className="card">
        <h3>근거 조항</h3>
        {data.map((a) => (
          <details key={a.article_no}>
            <summary>
              제{a.article_no}조 ({a.title})
            </summary>
            <p>{a.content}</p>
          </details>
        ))}
      </div>
    )
  }

  if (tool === 'get_my_leave_balance') {
    return (
      <div className="card">
        <h3>{data.year}년 남은 연차</h3>
        <p className="big">{data.remaining_days}일</p>
        <p className="row-sub">
          부여 {data.granted_days}일 · 사용 {data.used_days}일 · 대기 중 {data.pending_days}일
        </p>
      </div>
    )
  }

  const rows = Array.isArray(data) ? data : [data]
  if (!rows.length) return null
  return (
    <div className="card">
      <h3>{CARD_TITLE[tool] ?? '결과'}</h3>
      <ul className="rows">
        {rows.map((r) => (
          <li key={r.id} className="request">
            <span className="grow">
              <span className="row-title">
                {/* 좁은 화면에서 날짜 중간이 아니라 두 날짜 사이에서 줄이 바뀌게 한다 */}
                <span className="nowrap">{r.start_date}</span>
                {r.start_date !== r.end_date && <span className="nowrap"> ~ {r.end_date}</span>}
              </span>
              <span className="row-sub">
                {[
                  `#${r.id}`,
                  r.employee_name,
                  `${r.days}일`,
                  r.remaining_days != null && `잔여 ${r.remaining_days}일`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {r.can_approve === false && <span className="warn"> · 부족</span>}
              </span>
              {r.reject_reason && <span className="row-sub">반려 사유: {r.reject_reason}</span>}
            </span>
            <span className={'badge ' + r.status}>{r.status_ko}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

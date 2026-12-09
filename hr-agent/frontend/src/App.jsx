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
  approve_leave_request: '승인 완료',
  reject_leave_request: '반려 완료',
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
    throw new Error('서버에 연결하지 못했습니다.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(typeof data.detail === 'string' ? data.detail : '요청을 처리하지 못했습니다.')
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

  if (user === undefined) return <p className="loading">불러오는 중…</p>
  if (!user) return <Login onLogin={setUser} />
  return <Chat user={user} onLogout={() => setUser(null)} />
}

function Login({ onLogin }) {
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [accounts, setAccounts] = useState([])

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
      <h1>HR 업무자동화 에이전트</h1>
      <p className="sub">채팅으로 연차를 신청·승인하고 사내 규정을 물어보세요. 모든 데이터는 가상입니다.</p>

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
        <button type="submit" disabled={busy}>
          {busy ? '로그인 중…' : '로그인'}
        </button>
        <p className="error" role="alert">
          {error}
        </p>
      </form>

      {accounts.length > 0 && (
        <section aria-labelledby="demo-title">
          <h2 id="demo-title">데모 계정</h2>
          <p className="hint">행의 "입력"을 누르면 아이디와 비밀번호가 채워집니다.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>역할</th>
                  <th>부서</th>
                  <th>이름</th>
                  <th>아이디</th>
                  <th>비밀번호</th>
                  <th>비고</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.login_id}>
                    <td>
                      <span className={'badge ' + a.role}>{ROLE[a.role]}</span>
                    </td>
                    <td>{a.department}</td>
                    <td>{a.name}</td>
                    <td>
                      <code>{a.login_id}</code>
                    </td>
                    <td>
                      <code>{a.password}</code>
                    </td>
                    <td className="note">{a.note}</td>
                    <td>
                      <button
                        type="button"
                        className="small"
                        aria-label={`${a.name} 계정 입력`}
                        onClick={() => {
                          setLoginId(a.login_id)
                          setPassword(a.password)
                        }}
                      >
                        입력
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
      <header>
        <strong>HR 에이전트</strong>
        <span className="who">
          {user.name} · {user.department} · <span className={'badge ' + user.role}>{ROLE[user.role]}</span>
        </span>
        <button type="button" className="small" onClick={logout}>
          로그아웃
        </button>
      </header>

      <main className="messages" aria-live="polite">
        {messages.length === 0 && (
          <p className="empty">
            {user.role === 'MANAGER'
              ? `${user.department}의 대기 중인 연차 신청을 조회하고 승인·반려할 수 있습니다.`
              : '연차를 신청하거나 잔여 연차, 사내 규정을 물어볼 수 있습니다.'}
            <br />
            아래 예시를 눌러 시작해 보세요.
          </p>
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
            <div className="bubble typing">답변 작성 중…</div>
          </div>
        )}
        <div ref={bottom} />
      </main>

      <footer>
        <div className="suggestions">
          {SUGGESTIONS[user.role].map((s) => (
            <button key={s} type="button" className="chip" disabled={busy} onClick={() => send(s)}>
              {s}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            send(input)
          }}
        >
          <input
            aria-label="메시지"
            placeholder="메시지를 입력하세요"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={2000}
            disabled={busy}
            autoFocus
          />
          <button type="submit" disabled={busy || !input.trim()}>
            전송
          </button>
        </form>
      </footer>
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
        <h3>{data.year}년 연차</h3>
        <dl className="stats">
          <div>
            <dt>부여</dt>
            <dd>{data.granted_days}일</dd>
          </div>
          <div>
            <dt>사용(승인)</dt>
            <dd>{data.used_days}일</dd>
          </div>
          <div>
            <dt>잔여</dt>
            <dd className="strong">{data.remaining_days}일</dd>
          </div>
          <div>
            <dt>대기 중</dt>
            <dd>{data.pending_days}일</dd>
          </div>
        </dl>
      </div>
    )
  }

  const rows = Array.isArray(data) ? data : [data]
  if (!rows.length) return null
  const showName = rows.some((r) => r.employee_name)
  const showRemaining = rows.some((r) => r.remaining_days != null)
  return (
    <div className="card">
      <h3>{CARD_TITLE[tool] ?? '결과'}</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>번호</th>
              {showName && <th>신청자</th>}
              <th>기간</th>
              <th>일수</th>
              <th>상태</th>
              {showRemaining && <th>잔여</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>#{r.id}</td>
                {showName && <td>{r.employee_name}</td>}
                <td>{r.start_date === r.end_date ? r.start_date : `${r.start_date} ~ ${r.end_date}`}</td>
                <td>{r.days}일</td>
                <td>
                  <span className={'badge ' + r.status}>{r.status_ko}</span>
                  {r.reject_reason && <span className="note"> {r.reject_reason}</span>}
                </td>
                {showRemaining && (
                  <td>
                    {r.remaining_days}일{r.can_approve === false && <span className="warn"> · 부족</span>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

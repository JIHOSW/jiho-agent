import { useEffect, useRef, useState } from "react";

async function api(path, method = "GET", body) {
  const res = await fetch("/api" + path, {
    method,
    headers: body && { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = typeof data.detail === "string" ? data.detail : "요청에 실패했습니다.";
    throw Object.assign(new Error(detail), { status: res.status });
  }
  return data;
}

const ROLE = { EMPLOYEE: "직원", MANAGER: "관리자" };

function Login({ onLogin }) {
  const [accounts, setAccounts] = useState([]);
  const [form, setForm] = useState({ login_id: "", password: "" });
  const [error, setError] = useState("");

  useEffect(() => {
    api("/demo-accounts").then(setAccounts).catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError("");
    try {
      await api("/login", "POST", form);
      onLogin();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="login">
      <h1>HR 업무자동화 에이전트</h1>
      <form onSubmit={submit}>
        <label>
          아이디
          <input value={form.login_id} autoComplete="username" required
                 onChange={(e) => setForm({ ...form, login_id: e.target.value })} />
        </label>
        <label>
          비밀번호
          <input type="password" value={form.password} autoComplete="current-password" required
                 onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        <button>로그인</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>

      <h2>데모 계정</h2>
      <p className="hint">모든 데이터는 가상 데이터입니다. 행의 "입력"을 누르면 아이디와 비밀번호가 채워집니다.</p>
      <table>
        <thead>
          <tr><th>부서</th><th>이름</th><th>역할</th><th>아이디</th><th>비밀번호</th><th></th></tr>
        </thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.login_id}>
              <td>{a.department}</td><td>{a.name}</td><td>{ROLE[a.role]}</td>
              <td><code>{a.login_id}</code></td><td><code>{a.password}</code></td>
              <td>
                <button type="button" className="link" aria-label={`${a.name} 계정 입력`}
                        onClick={() => setForm({ login_id: a.login_id, password: a.password })}>
                  입력
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}

function Chat({ user, refreshUser, onLogout }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef(null);

  useEffect(() => {
    api("/chat").then(setMessages).catch(() => {});
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text }]);
    try {
      const { reply } = await api("/chat", "POST", { message: text });
      setMessages((m) => [...m, { role: "assistant", text: reply }]);
      refreshUser(); // 승인으로 잔여 연차가 바뀌었을 수 있다
    } catch (err) {
      if (err.status === 401) return onLogout();
      setMessages((m) => [...m, { role: "error", text: err.message }]);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    await api("/chat", "DELETE");
    setMessages([]);
  }

  const examples = user.role === "MANAGER"
    ? ["대기 중인 신청 보여줘", "경조사 휴가 며칠이야?"]
    : ["다음 주 금요일 연차 써줘", "내 잔여 연차 알려줘", "경조사 휴가 며칠이야?"];

  return (
    <main className="chat">
      <header>
        <div>
          <strong>{user.name}</strong> · {user.department} · {ROLE[user.role]}
          <span className="balance">잔여 연차 {user.balance.remaining}일 / 연간 {user.balance.annual}일</span>
        </div>
        <div>
          <button className="link" onClick={reset} disabled={busy}>새 대화</button>
          <button className="link" onClick={() => api("/logout", "POST").finally(onLogout)}>로그아웃</button>
        </div>
      </header>

      <div className="messages" aria-live="polite">
        {messages.length === 0 && (
          <div className="examples">
            <p>이렇게 물어보세요.</p>
            {examples.map((x) => (
              <button key={x} className="chip" onClick={() => setInput(x)}>{x}</button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <p key={i} className={`msg ${m.role}`}>{m.text}</p>
        ))}
        {busy && <p className="msg assistant pending">처리 중…</p>}
        <div ref={bottom} />
      </div>

      <form onSubmit={send}>
        <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000}
               placeholder="메시지를 입력하세요" aria-label="메시지" autoFocus />
        <button disabled={busy || !input.trim()}>보내기</button>
      </form>
    </main>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined: 확인 중, null: 로그아웃 상태

  const refreshUser = () => api("/me").then(setUser).catch(() => setUser(null));
  useEffect(() => {
    refreshUser();
  }, []);

  if (user === undefined) return null;
  if (!user) return <Login onLogin={refreshUser} />;
  return <Chat key={user.id} user={user} refreshUser={refreshUser} onLogout={() => setUser(null)} />;
}

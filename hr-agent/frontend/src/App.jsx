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
      <h1>HR 업무자동화 에이전트<br />로그인해 주세요</h1>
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
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary">로그인</button>
      </form>

      <h2>데모 계정</h2>
      <p className="hint">모두 가상 데이터예요. 계정을 누르면 아이디와 비밀번호가 채워져요.</p>
      <ul className="accounts">
        {accounts.map((a) => (
          <li key={a.login_id}>
            <button type="button" onClick={() => {
              setForm({ login_id: a.login_id, password: a.password });
              window.scrollTo({ top: 0, behavior: "smooth" }); // 채워진 입력란이 보이도록
            }}>
              <span>
                <strong>{a.name}</strong>
                <small>{a.department} · {ROLE[a.role]}</small>
              </span>
              <code>{a.login_id} / {a.password}</code>
            </button>
          </li>
        ))}
      </ul>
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
          <strong>{user.name}</strong>
          <small>{user.department} · {ROLE[user.role]}</small>
        </div>
        <div>
          <button className="link" onClick={reset} disabled={busy}>새 대화</button>
          <button className="link" onClick={() => api("/logout", "POST").finally(onLogout)}>로그아웃</button>
        </div>
      </header>

      <section className="balance" aria-label="연차 현황">
        <small>남은 연차</small>
        <strong>{user.balance.remaining}일</strong>
        <small>연간 {user.balance.annual}일 중 {user.balance.used}일 사용</small>
      </section>

      <div className="messages" aria-live="polite">
        {messages.length === 0 && (
          <div className="examples">
            <p>이렇게 물어보세요</p>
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
        <button className="primary" disabled={busy || !input.trim()}>보내기</button>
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

"""저장소. 테스트용 MemoryStore와 같은 함수를 가진 PgStore(f 단계)가 있다."""


class MemoryStore:
    def __init__(self):
        self.runs, self._next_conflict = {}, 1

    def create_run(self, source, docs, conflicts, dropped):
        rid = len(self.runs) + 1
        cs = [{"id": self._next_conflict + i, "topic": c.get("topic", ""), "a": c["a"], "b": c["b"], "approved": None}
              for i, c in enumerate(conflicts)]  # 충돌 id는 작업끼리 겹치지 않게(PgStore와 같게)
        self._next_conflict += len(conflicts)
        self.runs[rid] = {"id": rid, "source": source, "docs": dict(docs), "conflicts": cs,
                          "dropped": dropped, "evals": {}}
        return rid

    def get_run(self, rid):
        r = self.runs.get(rid)
        return None if r is None else {**r, "conflicts": [dict(c) for c in r["conflicts"]], "evals": dict(r["evals"])}

    def set_approvals(self, rid, choices):
        for c in self.runs[rid]["conflicts"]:
            c["approved"] = choices.get(c["id"])

    def save_eval(self, rid, phase, result):
        self.runs[rid]["evals"][phase] = result


SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
  id serial PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('sample', 'upload')),
  dropped int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS documents (
  id serial PRIMARY KEY,
  run_id int NOT NULL REFERENCES runs ON DELETE CASCADE,
  name text NOT NULL,
  body text NOT NULL,
  UNIQUE (run_id, name)
);
CREATE TABLE IF NOT EXISTS conflicts (
  id serial PRIMARY KEY,
  run_id int NOT NULL REFERENCES runs ON DELETE CASCADE,
  topic text NOT NULL,
  a_doc text NOT NULL, a_quote text NOT NULL,
  b_doc text NOT NULL, b_quote text NOT NULL,
  approved text CHECK (approved IN ('a', 'b')),
  approved_at timestamptz
);
CREATE TABLE IF NOT EXISTS evals (
  id serial PRIMARY KEY,
  run_id int NOT NULL REFERENCES runs ON DELETE CASCADE,
  phase text NOT NULL CHECK (phase IN ('before', 'after')),
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
"""


class PgStore:
    """같은 함수를 Postgres로. 평가 결과는 회차마다 쌓고, 화면에는 단계별 최신 것을 보인다."""

    def __init__(self, url):
        import psycopg
        from psycopg.types.json import Jsonb

        # 연결이 안 되면 무한정 기다리지 않는다(Neon이 깨어나는 몇 초는 넉넉히 기다림)
        self._connect, self._jsonb = (lambda: psycopg.connect(url, connect_timeout=10)), Jsonb
        with self._connect() as conn:
            conn.execute(SCHEMA)

    def reset(self):
        with self._connect() as conn:
            conn.execute("DROP TABLE IF EXISTS evals, conflicts, documents, runs")
            conn.execute(SCHEMA)

    def create_run(self, source, docs, conflicts, dropped):
        with self._connect() as conn:  # with 블록이 끝나면 커밋, 오류면 전체 롤백
            rid = conn.execute("INSERT INTO runs (source, dropped) VALUES (%s, %s) RETURNING id", (source, dropped)).fetchone()[0]
            with conn.cursor() as cur:
                cur.executemany("INSERT INTO documents (run_id, name, body) VALUES (%s, %s, %s)",
                                [(rid, n, t) for n, t in docs.items()])
                cur.executemany("INSERT INTO conflicts (run_id, topic, a_doc, a_quote, b_doc, b_quote) VALUES (%s, %s, %s, %s, %s, %s)",
                                [(rid, c.get("topic", ""), c["a"]["doc"], c["a"]["quote"], c["b"]["doc"], c["b"]["quote"]) for c in conflicts])
            return rid

    def get_run(self, rid):
        with self._connect() as conn:
            row = conn.execute("SELECT source, dropped FROM runs WHERE id = %s", (rid,)).fetchone()
            if row is None:
                return None
            docs = dict(conn.execute("SELECT name, body FROM documents WHERE run_id = %s ORDER BY id", (rid,)).fetchall())
            cs = [{"id": i, "topic": t, "a": {"doc": ad, "quote": aq}, "b": {"doc": bd, "quote": bq}, "approved": ap}
                  for i, t, ad, aq, bd, bq, ap in conn.execute(
                      "SELECT id, topic, a_doc, a_quote, b_doc, b_quote, approved FROM conflicts WHERE run_id = %s ORDER BY id", (rid,))]
            evals = dict(conn.execute(
                "SELECT DISTINCT ON (phase) phase, result FROM evals WHERE run_id = %s ORDER BY phase, id DESC", (rid,)).fetchall())
        return {"id": rid, "source": row[0], "docs": docs, "conflicts": cs, "dropped": row[1], "evals": evals}

    def set_approvals(self, rid, choices):
        with self._connect() as conn:
            for (cid,) in conn.execute("SELECT id FROM conflicts WHERE run_id = %s", (rid,)).fetchall():
                ap = choices.get(cid)
                conn.execute("UPDATE conflicts SET approved = %s, approved_at = CASE WHEN %s::text IS NULL THEN NULL ELSE now() END WHERE id = %s",
                             (ap, ap, cid))

    def save_eval(self, rid, phase, result):
        with self._connect() as conn:
            conn.execute("INSERT INTO evals (run_id, phase, result) VALUES (%s, %s, %s)", (rid, phase, self._jsonb(result)))

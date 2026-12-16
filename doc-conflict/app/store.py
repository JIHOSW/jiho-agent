"""저장소. 테스트용 MemoryStore와 같은 함수를 가진 PgStore(f 단계)가 있다."""


class MemoryStore:
    def __init__(self):
        self.runs = {}

    def create_run(self, source, docs, conflicts, dropped):
        rid = len(self.runs) + 1
        cs = [{"id": i, "topic": c.get("topic", ""), "a": c["a"], "b": c["b"], "approved": None}
              for i, c in enumerate(conflicts, 1)]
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

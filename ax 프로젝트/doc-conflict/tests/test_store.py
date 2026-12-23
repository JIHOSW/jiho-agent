from tests.test_claude import REAL

C2 = {"topic": "일비", "a": {"doc": "여비규정.md", "quote": "국내 출장 일비는 1일 30,000원으로 한다."},
      "b": {"doc": "신입사원_온보딩_안내.md", "quote": "국내 출장을 가면 일비로 하루 25,000원이 나와요."}}


def test_roundtrip(store):
    rid = store.create_run("sample", {"x.md": "가", "y.md": "나"}, [REAL, C2], 2)
    run = store.get_run(rid)
    assert (run["id"], run["source"], run["dropped"], run["evals"]) == (rid, "sample", 2, {})
    assert run["docs"] == {"x.md": "가", "y.md": "나"}
    assert [(c["topic"], c["a"], c["b"], c["approved"]) for c in run["conflicts"]] == \
           [("숙박비", REAL["a"], REAL["b"], None), ("일비", C2["a"], C2["b"], None)]
    assert store.get_run(rid + 999) is None


def test_approvals_only_touch_own_run(store):
    r1 = store.create_run("sample", {"x.md": "가"}, [REAL, C2], 0)
    r2 = store.create_run("upload", {"x.md": "가"}, [REAL], 0)
    c1, c2 = [c["id"] for c in store.get_run(r1)["conflicts"]]
    other = store.get_run(r2)["conflicts"][0]["id"]
    store.set_approvals(r1, {c1: "b", other: "a"})
    assert [c["approved"] for c in store.get_run(r1)["conflicts"]] == ["b", None]
    assert store.get_run(r2)["conflicts"][0]["approved"] is None
    store.set_approvals(r1, {c2: "a"})                       # 다시 승인하면 덮어씀(보류는 None)
    assert [c["approved"] for c in store.get_run(r1)["conflicts"]] == [None, "a"]


def test_latest_eval_per_phase(store):
    rid = store.create_run("sample", {"x.md": "가"}, [], 0)
    store.save_eval(rid, "before", {"correct": 1})
    store.save_eval(rid, "before", {"correct": 2})
    store.save_eval(rid, "after", {"correct": 12})
    assert store.get_run(rid)["evals"] == {"before": {"correct": 2}, "after": {"correct": 12}}

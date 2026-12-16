"""실제 API 측정: 탐지 1회, 승인 전후 평가 각 3회. 결과는 results/에 JSON으로 저장한다.

실행: ANTHROPIC_API_KEY=... python -m app.measure
"""
import hashlib
import json
import os
import sys
from datetime import datetime
from pathlib import Path

import anthropic

from app import claude
from app.approval import apply_approvals
from app.grading import grade, key_approvals, passed, score_detection

ROOT = Path(__file__).resolve().parent.parent
SAMPLES = ROOT / "samples"
RESULTS = ROOT / "results"


def load_samples():
    return {p.name: p.read_text(encoding="utf-8") for p in sorted(SAMPLES.glob("*.md"))}


def _evals(client, docs, runs):
    out = []
    for _ in range(runs):
        answers = claude.run_eval(client, docs)
        out.append({"grade": grade(answers), "answers": answers})
    return out


def measure(client, out_dir=RESULTS, runs=3):
    docs = load_samples()
    kept, dropped = claude.detect_conflicts(client, docs)
    detection = {**score_detection(kept), "dropped_bad_quotes": dropped, "conflicts": kept}
    decisions = key_approvals(kept)  # 측정에서는 담당자 대신 정답 쪽을 승인한다
    before = _evals(client, docs, runs)
    after = _evals(client, apply_approvals(docs, decisions), runs)
    pairs = [passed(b["grade"], a["grade"]) for b, a in zip(before, after)]
    data = {
        "measured_at": datetime.now().isoformat(timespec="seconds"),
        "model": claude.MODEL,
        "answer_system_sha256": hashlib.sha256(claude.ANSWER_SYSTEM.encode()).hexdigest(),
        "docs": list(docs),
        "detection": detection,
        "approvals": decisions,
        "before": before,
        "after": after,
        "passed_each_run": pairs,
        "passed": all(pairs),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"measure-{datetime.now():%Y%m%d-%H%M%S}.json"
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def summary(data):
    d = data["detection"]
    lines = [f"탐지: 심어둔 {d['planted']}건 중 {d['found']}건 찾음, 잘못 찾음 {d['false']}건, 인용 검사로 버림 {d['dropped_bad_quotes']}건"]
    for phase in ("before", "after"):
        for i, r in enumerate(data[phase], 1):
            g = r["grade"]
            lines.append(f"{'승인 전' if phase == 'before' else '승인 후'} {i}회: {g['correct']}/{g['total']} {g['outcomes']}")
    lines.append(f"합격: {data['passed']} (회차별 {data['passed_each_run']})")
    return "\n".join(lines)


def main():
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        sys.exit("환경변수 ANTHROPIC_API_KEY가 없습니다.")
    path = measure(anthropic.Anthropic(api_key=key))
    print(summary(json.loads(path.read_text(encoding="utf-8"))))
    print(f"저장: {path}")


if __name__ == "__main__":
    main()

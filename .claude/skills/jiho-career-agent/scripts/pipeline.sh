#!/usr/bin/env bash
# 글 쓰는 일 사이의 기계 단계를 한 번에 돌린다(도구 호출 횟수를 줄이려는 것, 2026-12-07). 저장소 루트에서 실행.
#   pipeline.sh prep BRIEF RUN                         검사 → 윤문 입력 (다음: humanize-monolith 에이전트)
#   pipeline.sh post BRIEF RUN                         복원 → 게이트 → BRIEF-h.json → 검사
#   pipeline.sh ship BRIEF_H POSTING SLUG ZIP [STORY]  빌드 → 화면 검수 → 스토리 → 공개 → 개인정보 검사 → zip
# OUT=<폴더>를 주면 applications/ 대신 그곳에 빌드한다(시험용).
set -euo pipefail
S=.claude/skills/jiho-career-agent/scripts; H=.claude/skills/humanize-korean/scripts
cmd=$1; shift
case $cmd in
prep)
  python3 $S/career_packet.py check "$1" | tail -6
  mkdir -p "$2"; python3 $S/humanize_bridge.py export "$1" --run-dir "$2" | tail -1
  python3 $H/prepare_monolith_input.py --run-dir "$2" --genre essay | grep route ;;
post)
  R=$2; python3 $H/restore_modality.py --before $R/01_input.txt --after $R/final.md --out $R/final.md | tail -1
  # 게이트 exit 1은 경고(진행), 2는 윤문본 폐기라 여기서 멈춘다
  python3 $H/verify_gates.py --before $R/01_input.txt --after $R/final.md --genre essay | tail -1 || [ $? -eq 1 ]
  python3 $S/humanize_bridge.py import "$1" --final $R/final.md --out "${1%.json}-h.json" | tail -1
  python3 $S/career_packet.py check "${1%.json}-h.json" | tail -4 ;;
ship)
  B=$1 P=$2 SLUG=$3 ZIP=$4 STORY=${5:-}
  D=$(python3 $S/career_packet.py build "$B" ${OUT:+--out "$OUT"} --attach "$P" | sed -n 's/^만든 폴더: //p'); echo "$D"
  node $S/check_portfolio.mjs "$D" | tail -1; [ ! -f "$D/site.html" ] || node $S/check_site.cjs "$D" | tail -1
  [ -n "$STORY" ] || { echo "스토리 쌍 파일이 없다: 스토리 제출용은 건너뛸 수 없다"; exit 1; }
  python3 $S/story.py "$D" "$STORY"
  python3 $S/career_packet.py publish "$D" --slug "$SLUG" | tail -2
  for f in "ax 프로젝트/apply/$SLUG/index.html" "ax 프로젝트/apply/$SLUG/site/index.html"; do
    [ -f "$f" ] || continue
    n=$(sed -E 's/data:image\/[a-z]+;base64,[A-Za-z0-9+\/=]+//g' "$f" | grep -cE '01[016789][- ]?[0-9]{3,4}[- ]?[0-9]{4}|[A-Za-z0-9._]+@(gmail|naver|daum)' || true)
    [ "$n" = 0 ] || { echo "개인정보 의심 $n건: $f"; exit 1; }
  done
  python3 - "$D" "$ZIP" <<'PY'
import os, sys, zipfile
d, z = sys.argv[1:]
with zipfile.ZipFile(f"{d}/{z}", "w", zipfile.ZIP_DEFLATED) as f:
    for src, dst in [("portfolio.html", "portfolio.html"), ("site.html", "site.html"),
                     ("자기소개서_스토리_제출용.txt", "cover_letter_story_submit.txt"),
                     ("자기소개서_스토리초안.txt", "cover_letter_story_draft_marked.txt"),
                     ("자기소개서.txt", "cover_letter_facts_only.txt")]:
        if os.path.exists(f"{d}/{src}"): f.write(f"{d}/{src}", dst)
print("zip", f"{d}/{z}")
PY
  ;;
*) sed -n 2,6p "$0"; exit 2 ;;
esac

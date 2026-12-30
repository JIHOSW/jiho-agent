"""자기소개서.txt에 (찾을 문장, 바꿀 문장) 쌍을 적용해 스토리 초안과 제출용을 만든다. 쓰임: story.py <패킷 폴더> <쌍 JSON>"""
import json, re, sys
d, spec = sys.argv[1], json.load(open(sys.argv[2], encoding="utf-8"))
s = open(d + "/자기소개서.txt", encoding="utf-8").read()
# 스토리는 문장 끼워 넣기가 아니라 문항을 합격 글 구조로 다시 쓴 것이어야 한다(SKILL.md 6단계, 2026-12-04·12-23 사용자 지적)
bodies = [b.split("\n", 1)[1] for b in s.strip().split("\n\n")[1:]]
assert len(spec) == len(bodies) and all(o in bodies for o, _ in spec), "스토리 쌍은 문항 본문 전체를 문항 수만큼 다시 써야 한다"
for old, new in spec:
    assert s.count(old) == 1, old  # 기준 문장이 없거나 겹치면 멈춘다
    s = s.replace(old, new)
head, rest = s.split("\n\n", 1)  # 첫 블록은 제목과 맨 위 세 줄
s = head + "\n\n※ ⟦ ⟧ 안은 지어낸 장면·대사·동기입니다. 실제와 다르면 고치거나 지우세요. 숫자·회사명·성과는 지어내지 않았습니다.\n\n" + rest
inv = re.findall(r"⟦(.*?)⟧", s, flags=re.S)
assert not any(re.search(r"\d", x) for x in inv), "지어낸 부분에 숫자"
open(d + "/자기소개서_스토리초안.txt", "w", encoding="utf-8").write(s)
out = re.sub(r"\n{3,}", "\n\n", "\n".join(l for l in s.replace("⟦", "").replace("⟧", "").split("\n") if not l.startswith("※")))
open(d + "/자기소개서_스토리_제출용.txt", "w", encoding="utf-8").write(out)
L = [len(b.split("\n", 1)[1]) for b in out.strip().split("\n\n")[1:]]
print("invented", len(inv), "lens", L)
assert all(450 <= x <= 710 for x in L), L

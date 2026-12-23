import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# 샘플·질문·정답은 커밋 c93baa5에서 고정했다. 바꾸면 여기서 실패한다.
FIXED = {
    "samples/신입사원_온보딩_안내.md": "38d8bc2a27c145be7367e5f3e32b07bdfbcfdd38025e28a167b3e76b4f032725",
    "samples/여비규정.md": "600a5bb92758e8bc59b0ffaa984e9822bac951203505607ea6d896ccc85203d8",
    "samples/총무팀_FAQ.md": "5813080080e2a439eeea351fffb36bedb49d78a49be0c3036df82e67548e04b0",
    "samples/휴가규정.md": "8368d63c218ece20b8f5dd0be4e43576809d536a5c07e47000828d494b490119",
    "eval/answers.json": "cc47fb31f03107b37e6624f0da8376b1f304e4a320c90905d429e66ca23f264c",
    "eval/questions.json": "ca4e1b2cad77745e0500194f3b44045d297fce6859fdd9b0ea07fb668596140a",
}


def test_fixed_files_unchanged():
    for path, digest in FIXED.items():
        assert hashlib.sha256((ROOT / path).read_bytes()).hexdigest() == digest, path

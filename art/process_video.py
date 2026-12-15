"""오프닝 영상 다듬기: AI 영상 도구로 만든 클립을 게임에 넣을 크기로 줄인다.

실행:  python3 art/process_video.py <클립 폴더>
  폴더 안의 opening1~4 (확장자 mp4·mov·webm 아무거나)를 찾아
  public/assets/story/opening1~4.mp4 로 만든다. 없는 장면은 건너뛴다(그 장면은 그림 연출로 흐른다).

하는 일:
  - 가로 720px로 줄이고(세로는 비율대로), 소리를 뺀다 (음악은 게임이 직접 연주한다)
  - 장면 길이에 맞게 자른다: 1~3장 13초, 4장 19초 (짧으면 마지막 장면에 머문다)
  - 휴대폰에서 바로 재생되게 H.264, 처음부터 스트리밍 (faststart)
필요한 것: ffmpeg
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'assets' / 'story'
# 장 길이(PAGE_DUR) + 겹침 1.5초 + 여유. 4장은 제목 장면(7초)까지
SECONDS = {1: 13, 2: 13, 3: 13.5, 4: 19}


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    src = Path(sys.argv[1])
    for n, secs in SECONDS.items():
        found = [p for p in src.iterdir() if p.stem.lower() == f'opening{n}' and p.suffix.lower() in ('.mp4', '.mov', '.webm', '.m4v')]
        if not found:
            print(f'opening{n}: 없음 → 그림 연출 그대로')
            continue
        dst = OUT / f'opening{n}.mp4'
        subprocess.run([
            'ffmpeg', '-v', 'error', '-y', '-i', str(found[0]), '-t', str(secs), '-an',
            '-vf', 'scale=720:-2:flags=lanczos,fps=30',
            '-c:v', 'libx264', '-profile:v', 'main', '-crf', '27', '-preset', 'slow', '-pix_fmt', 'yuv420p',
            '-movflags', '+faststart', str(dst),
        ], check=True)
        print(f'opening{n}: {found[0].name} → {dst.relative_to(ROOT)} ({dst.stat().st_size / 1024 / 1024:.1f} MB)')


if __name__ == '__main__':
    main()

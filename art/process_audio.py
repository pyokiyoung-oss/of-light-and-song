"""실제 악기 녹음(VSCO 2 Community Edition, CC0)을 게임용 소리 파일로 다듬는다.

실행:  python3 art/process_audio.py <VSCO-2-CE 폴더>
       (https://github.com/sgossner/VSCO-2-CE 를 받은 폴더. 필요한 폴더만 받아도 된다:
        Strings/Harp, Strings/Cello Section/susvib, Strings/Viola Section/susvib,
        Strings/Violin Section/susVib, Woodwinds/Flute/susvib, Keys/Upright Piano)
결과:  public/assets/audio/<악기>/<MIDI 번호>.mp3  (모노, 32kHz)

하는 일: 앞쪽 무음을 잘라 박자에 바로 울리게 하고, 길이를 줄이고, 끝을 부드럽게 사라지게 하고,
         악기 안에서 음량을 고르게 맞춘다. 필요: ffmpeg, numpy
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'assets' / 'audio'
SR = 32000

# (악기, 원본 상대 경로, 실제 음 MIDI 번호)
# VSCO의 현악·플루트 파일 이름은 한 옥타브 낮게 적혀 있다(C3 = MIDI 60). 하프는 표준 이름. 음 높이는 분석으로 확인했다.
HARP = [('Strings/Harp/KSHarp_%s_mf.wav' % n, m) for n, m in [
    ('E3', 52), ('G3', 55), ('B3', 59), ('D4', 62), ('F4', 65), ('A4', 69), ('C5', 72),
    ('E5', 76), ('G5', 79), ('B5', 83), ('D6', 86), ('F6', 89), ('A6', 93)]]
STRINGS = (
    [('Strings/Cello Section/susvib/susvib_%s_v1_1.wav' % n, m) for n, m in [('C1', 36), ('E1', 40), ('G1', 43), ('B1', 47), ('D2', 50)]]
    + [('Strings/Viola Section/susvib/ViolaEns_susvib_%s_v1_1.wav' % n, m) for n, m in [('E2', 52), ('G2', 55), ('B2', 59), ('D3', 62), ('F3', 65), ('A3', 69)]]
    + [('Strings/Violin Section/susVib/VlnEns_susVib_%s_v1.wav' % n, m) for n, m in [('C4', 72), ('E4', 76), ('G4', 79)]]
)
FLUTE = [('Woodwinds/Flute/susvib/LDFlute_susvib_%s_v1_1.wav' % n, m) for n, m in [
    ('C3', 60), ('E3', 64), ('A3', 69), ('C4', 72), ('E4', 76), ('A4', 81), ('C5', 84), ('E5', 88), ('A5', 93)]]

# 업라이트 피아노 (여린 셈 dyn2). 파일 번호 n → MIDI 21+2n (MappingChart.txt), 4반음 간격으로 녹음되어 있다
PIANO = [('Keys/Upright Piano/Player_dyn2_rr1_%03d.wav' % n, 21 + 2 * n) for n in range(10, 34, 2)]

# 악기별: 최대 길이(초), 끝에서 사라지는 길이(초), 음량 맞춤 방식
SETTINGS = {
    'harp': dict(files=HARP, max_len=4.6, fade=2.2, level=0.55),
    'strings': dict(files=STRINGS, max_len=9.0, fade=0.6, level=0.30),
    'flute': dict(files=FLUTE, max_len=7.0, fade=0.6, level=0.30),
    'piano': dict(files=PIANO, max_len=5.0, fade=2.4, level=0.50),
}


def load(path: Path) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def save(x: np.ndarray, dst: Path):
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-',
                    '-c:a', 'libmp3lame', '-b:a', '64k', str(dst)], input=x.astype(np.float32).tobytes(), check=True)


def process(x: np.ndarray, max_len: float, fade: float, level: float, plucked: bool) -> np.ndarray:
    peak = np.abs(x).max()
    # 앞쪽 무음 자르기: 소리가 시작되기 3ms 전부터
    thr = peak * (0.05 if plucked else 0.02)
    start = max(0, int(np.argmax(np.abs(x) > thr)) - int(0.003 * SR))
    x = x[start:start + int(max_len * SR)]
    # 시작 딸깍임 방지(2ms)와 끝 사라짐
    a = int(0.002 * SR)
    x[:a] *= np.linspace(0, 1, a)
    f = min(len(x) // 2, int(fade * SR))
    x[-f:] *= np.linspace(1, 0, f) ** 2
    # 음량 맞추기: 퉁기는 악기는 첫 0.3초 최고점, 길게 켜는 악기는 가운데 구간의 RMS
    if plucked:
        ref = np.abs(x[:int(0.3 * SR)]).max()
    else:
        mid = x[int(1.0 * SR):int(4.0 * SR)]
        ref = np.sqrt(np.mean(mid ** 2)) * 3.0
    return x * (level / max(ref, 1e-6))


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    src = Path(sys.argv[1])
    total = 0
    for inst, s in SETTINGS.items():
        for rel, midi in s['files']:
            x = process(load(src / rel), s['max_len'], s['fade'], s['level'], plucked=inst in ('harp', 'piano'))
            dst = OUT / inst / f'{midi}.mp3'
            save(x, dst)
            total += dst.stat().st_size
        print(f'{inst}: {len(s["files"])}개')
    print(f'합계 {total / 1024:.0f} KB → {OUT}')


if __name__ == '__main__':
    main()

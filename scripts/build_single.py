"""파일 하나로 실행되는 판을 만든다: dist/ 의 HTML에 코드·그림·글꼴을 모두 담는다.

실행:  npm run build:single   (npm run build 뒤에 이 스크립트를 부른다)
결과:  dist-single/light-forest.html  — 내려받아 브라우저로 열면 바로 실행된다 (인터넷 필요 없음)
"""
import base64
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / 'dist'
PUB = ROOT / 'public' / 'assets'
OUT = ROOT / 'dist-single'
MIME = {'.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4'}


def data_url(path: Path) -> str:
    return f'data:{MIME[path.suffix]};base64,' + base64.b64encode(path.read_bytes()).decode()


def main():
    html = (DIST / 'index.html').read_text(encoding='utf-8')
    names = re.findall(r"'([\w/]+\.(?:png|jpg|mp4))'", (ROOT / 'src/render/assets.ts').read_text(encoding='utf-8'))
    # 악기 녹음 (src/audio/samples.ts)
    names += re.findall(r"'(audio/[\w/]+\.mp3)'", (ROOT / 'src/audio/samples.ts').read_text(encoding='utf-8'))
    assets = {n: data_url(PUB / n) for n in names if (PUB / n).exists()}
    # 글꼴
    html = re.sub(r'url\(["\']?(?:\./)?assets/(fonts/[\w-]+\.woff2)["\']?\)', lambda m: f'url("{data_url(PUB / m[1])}")', html)
    # 코드: <script type="module" src="./assets/index-xxx.js"> → 안에 담기
    m = re.search(r'<script type="module" crossorigin src="[^"]*?(assets/index-[\w-]+\.js)"></script>', html)
    assert m, 'script tag not found'
    js = (DIST / m[1]).read_text(encoding='utf-8').replace('</script', '<\\/script')
    pre = '<script>window.__LF_ASSETS=' + __import__('json').dumps(assets) + ';</script>\n'
    html = html.replace(m[0], '')
    html = html.replace('</body>', pre + '<script type="module">\n' + js + '\n</script>\n</body>')
    OUT.mkdir(exist_ok=True)
    dst = OUT / 'light-forest.html'
    dst.write_text(html, encoding='utf-8')
    print(f'{dst}  {dst.stat().st_size / 1024 / 1024:.1f} MB, 그림·소리 {len(assets)}개')


if __name__ == '__main__':
    main()

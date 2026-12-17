# Of Light and Song · 빛이 흐르는 숲

세로 모바일 화면용 힐링 퍼즐 게임입니다.
이끼 낀 돌판을 **탭해서 돌려** 빛샘에서 꽃봉오리까지 빛길을 잇습니다. 이은 길은 하프 선율이 되고, 푼 퍼즐의 선율이 모여 그 지역의 노래가 됩니다.

- 실패·시간제한·점수·광고·결제 없음
- 조작은 탭만 (드래그·길게 누르기 없음)
- 5개 장, 갈림길 2번, 엔딩 4개

A calm, portrait-mode puzzle game for phones. Tap mossy stone tiles to rotate them and guide the light from its spring to a flower bud. Each path you connect becomes a harp melody, and the melodies you solve grow into each region's song. No failure, timers, scores, ads or payments.

## 바로 하기 (Play)
휴대폰 브라우저에서 열면 바로 할 수 있어요: **https://pyokiyoung-oss.github.io/of-light-and-song/**
(브라우저 메뉴의 "홈 화면에 추가"를 누르면 앱처럼 아이콘으로 열 수 있어요.)

## 실행하기 (Run)
1. Node.js(LTS)를 설치합니다: https://nodejs.org
2. 이 폴더에서 `npm install`
3. `npm run dev` → 나오는 `Network:` 주소를 같은 와이파이의 휴대폰 브라우저에서 엽니다.

## 명령 (Commands)
- `npm test` — 자동 테스트
- `npm run verify` — 퍼즐 검증기 (모든 퍼즐의 풀이 가능 여부와 해답 수)
- `npm run build` — 배포용 빌드 (`dist/`)

## 폴더 (Layout)
- `src/core/` 순수 규칙 로직: 빛 경로, 장치, 완성 판정, 선율 해석, 저장, 갈림길→엔딩
- `src/data/` 퍼즐·장·지역·음악 데이터(JSON)
- `src/audio/` Web Audio 소리 · `src/render/` 그리기 · `src/game/` 화면·입력·진행
- `public/assets/` 그림·글꼴·악기 소리
- `art/` 그림·소리 파일을 게임용으로 다듬는 스크립트
- `tests/` 자동 테스트

## 사용한 자료 (Credits)
- 글꼴: Gowun Batang, Cormorant Garamond — SIL Open Font License 1.1 (`public/assets/fonts/OFL.txt`)
- 악기 소리: VSCO 2 Community Edition (Versilian Studios) — CC0
- 그림: AI 이미지 생성 도구로 만든 뒤 손질

# 0047 글자 크기 설정이 컨트롤·아이콘 크기도 키운다

상태: 채택(잠정)   날짜: 2026-12-17   관련: D28, D11, ADR-0002, ADR-0019, foundations §3.2·§5.1

## 맥락
앱 안 글자 크기 설정(D28, 크게 ×1.3·아주 크게 ×2.0)은 글자·행간 토큰만 바꿨다. 큰 글자에서 컨트롤 높이·아이콘·라디오·스위치·배지가 그대로라 아이콘이 글자보다 작아지고(하네스 `layout/fixed-icon` 255), 작업 행 퍼센트 칸(40px)에서 "100%"가 두 줄로 감겼다(`one-line/wrap .job-pct` 23, DF-X03). 단추·입력칸은 위아래 여백이 리터럴 0이라 글자가 테두리에 붙을 수 있었다(DF-X05). UI 개편 DC-86.
## 결정
- `data-text-scale` 블록이 글꼴 토큰 외에 `--control-h-sm`·`--control-h`·`--icon-sm`·`--icon-md`·`--radio-size`·`--switch-w`·`--switch-h`·`--switch-knob`·`--badge-h`·`--pct-w`를 배율에서 유도한다(px 유지, 기본 × 배율에 가장 가까운 짝수). 원천은 `size.tokens.json`의 확장 키 `textScale: true`이고 생성기가 계산한다.
- 터치(`any-pointer: coarse`)와 겹치면 실제 값 = max(터치 값, 배율 값). 생성기가 coarse 뒤 앱 전용 절 `text-scale-coarse`에 배율 값이 큰 것만 다시 쓴다(터치 + 아주 크게 `--control-h` 56·`--control-h-sm` 48).
- `--toolbar-h`·`--row-h`는 배율을 따르지 않고 `min-height`로만 쓴다(`.skeleton-row`만 `height`). `--control-h-lg`·`--hit-min`도 그대로다.
- 글자를 품은 컨트롤(`.btn`·입력칸·`.select`)의 위아래 여백은 `calc((높이 토큰 - 행간 토큰) / 4)`이다(리터럴 금지, `design-lint` DL15). 새 `padding-block` 토큰은 만들지 않는다.
- 퍼센트 칸은 한 줄(`white-space: nowrap`), 폭은 40 → 52 → 80.
- 본문 13(D11)·기본 컨트롤 28·설정 단계(D28)는 바꾸지 않는다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 글자를 키울 때 컨트롤과 컨테이너도 함께 커지고 다시 흘러야 한다 | E0 | WCAG 2.2 Understanding 1.4.4 (rb-X-01), F80 (rb-X-v01) | 2026-12-17 |
| 200%에서 잘림은 1.4.4 실패 | E0 | WCAG F69 (rb-X-03) | 2026-12-17 |
| Windows OS 텍스트 크기는 WebView2가 이미 컨트롤·아이콘까지 키운다(두 설정 결과를 맞춘다) | E1 | platform.md §11 | 2026-12-17 |
| 큰 글자에서 아이콘·라디오 고정, 퍼센트 두 줄 | E1 | 검증 하네스 2차 실행 `text-large`·`text-xlarge` | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: foundations §3.2·§5.1·§5.2·§13·§12-30, governance DL15, platform.md §11.
- 코드: `design/tokens/size.tokens.json`, `scripts/design/tokens.mjs`(`textScaleValues`·`textScaleCoarseValues`), `check-tokens.mjs` DT11(터치 조합), `lint.mjs` DL15, `design/ui.css`(단추·입력칸·선택 상자 여백), `JobItem.svelte`(퍼센트 한 줄).
### 재검증 조건
- Windows VM에서 OS 텍스트 150%·225%와 앱 아주 크게를 따로 켠 원본 캡처(T86.8)에서 두 결과가 크게 다르면 배율 대상 토큰을 다시 본다.
- 하네스 `text-inset/tight`(잉크-테두리 4px)가 생기고 여백 나누기 4에서 걸리는 장면이 있으면 식을 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 글자만 키우기(현행) | 1.4.4 "controls and containers must also resize" 위반, DF-X03·X05 남음 |
| rem·em·ch 단위 | ADR-0002 px 규칙 |
| 툴바·행 높이도 키우기 | 고정 줄 예산 악화 |
| `padding-block` 토큰 추가 | 토큰만 늘어난다 |
| 여백 `(높이 - 행간) / 2 - 1px` | DL11(`calc(… - 1px)` 금지) |
| 여백 `(높이 - 행간) / 2` | 테두리 2px만큼 기본 단추가 30px가 된다(기본 28 유지 위반) |

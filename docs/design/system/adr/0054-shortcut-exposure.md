# 0054 단축키 알림: 단추 밖 힌트·툴팁·aria-keyshortcuts·도움말 한 절, Mod+Z는 보이는 되돌리기

상태: 채택(잠정)   날짜: 2026-12-18   관련: D20, D21, platform.md §6, components.md §2.1·§2.23, patterns.md §8

## 맥락
전역 단축키는 화면 어디에도 알려지지 않았고(DF-86), [받기]·[구간 적용하기] 안의 단축키 칩은 고대비에서 흰 사각형으로 그려졌으며(DF-01 칩 부분), 꺼진 [받기] 안 macOS ⌘↩의 ↩가 컬러 글리프로 파랗게 남았다(DF-13). Windows 판에서는 Ctrl+Enter 칩이 라벨보다 넓어 단추가 커졌다(W3). Mod+Z는 대기열에 숨은 토스트까지 되돌릴 수 있었다. UI 개편 DC-08(AD-29).
## 결정
- **8-1** 단축키는 세 곳에서 알린다: 단추 툴팁 `{label}({key})`(`shortcut.hint.label`), `aria-keyshortcuts`(`Control+Enter`/`Meta+Enter` 꼴), 웹 도움말 `/help#shortcuts` 한 절. 대상은 [받기]·[구간 적용하기]·⚙ 설정·[되돌리기], 주소 칸은 `aria-keyshortcuts`만(툴팁 없음).
- **8-2** 도움말 절의 행은 `patterns.md` §8 표에서 `/help` 행 표지가 붙은 행이 원천이고, `worker-gen.mjs --check help`가 행 수·순서·키를 맞춘다(두 OS 표기).
- **8-3** 단추 안 칩을 없애고 단추 **밖** 바로 뒤 형제 `.kbd-hint`(`aria-hidden`)에 둔다. 단추가 `disabled`·`aria-disabled`·`loading`이면 보이지 않되 자리는 남기고(`visibility: hidden`, 이웃 단추가 가로로 뛰지 않게, app.md 구현 중 변경 153), 같은 줄에 온전히 들어가지 않으면(줄바꿈·부모 넘침·단추 크기 변화) `hidden`(자리째 뺌)이다. macOS 기호 뒤에는 U+FE0E를 붙인다.
- **8-4** Mod+Z는 지금 보이는 되돌리기 토스트 하나만 되돌린다. 대기열·닫힌 토스트는 되돌리지 않는다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 단축키는 툴팁·메뉴·도움말에서 발견된다 | E0 | rb-A-48·rb-A-v04·rb-A-51·rb-A-55(1a) | 2026-12-17 |
| 결함: 칩 받침·컬러 글리프 | E1 | 하네스 `forced-text/backplate`·`state/color-glyph` | 2026-12-17 |
| 결함: 실물에서 단축키 발견 0/6 | E1 | 실물 리뷰 M2 | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: platform.md §6 "위치" 행, components.md §2.1 Button·§2.23 Kbd, patterns.md §8 표(Mod+Z 행, `/help` 행 표지)·규칙 1·카드 바닥 행, app.md 구현 중 변경 152.
- 코드: `ui/Button.svelte`(단추 밖 힌트·같은 줄 판정), `platform.ts`(`ariaShortcut`·`shortcutTitle`·`textGlyphs`), `AppHeader`·`UrlBar`·`ResolveCard`·`RangeEditor`·`Toast`(툴팁·`aria-keyshortcuts`), `stores/toast.svelte.ts`(`undoLatest` = 보이는 것), `help/shortcuts.md`·`help/ids.json`·`HelpId::Shortcuts`, `worker-gen.mjs`(§8 표 대조), `markdown.mjs`(kbd 쉼표).
- 검사: `frontend`(골든 3 OS, 힌트 위치·숨김·접근 이름, 토스트 Z 키 요소 ≤ 1), `design-icons`(Worker 생성 모듈 `--check`), 검증 하네스 `one-line/*`(대상 `.kbd-hint`)·`forced-text/backplate`·`state/color-glyph`.
### 재검증 조건
- Windows VM 툴팁 표기·NVDA `aria-keyshortcuts` 낭독(T08.12)에서 낭독이 겹치거나 빠지면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 칩을 단추 안에 두고 forced만 고침 | Windows 칩 폭·컬러 글리프·받침이 남는다 |
| 힌트를 단추 앞에 | [닫기]와 거리가 같아 어느 단추의 힌트인지 갈린다 |
| 좁은 폭에서 아래 줄로 | 다른 단추 밑에 놓여 가까운 단추가 바뀐다 |
| Mod+Z가 가장 최근 되돌리기(대기열 포함) | 보이지 않는 동작을 되돌린다 |

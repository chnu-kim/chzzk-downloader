# 0061 끌어 놓기 덮개: 창 전체 반투명 막, 안쪽 점선, 불투명도 전환

상태: 채택(잠정)   날짜: 2026-12-18   관련: D2, components.md §2.27, patterns.md §7, foundations.md §7.1

## 맥락
덮개 점선(창 가장자리 20px 안쪽)이 툴바의 앱 이름·⚙를 가로지르고, 720에서 알약이 빈 상태 문구를 덮어 글자 조각이 보였다(DF-06). 면이 투명이라 덮인 글자가 그대로 읽혔다. `A-FEAT-S4`가 반투명 덮개를 막고 있었다. UI 개편 DC-32(AD-33).
## 결정
- 32-1 덮개는 창 전체(툴바 포함), 놓는 처리 불변. 점선 2px은 창 가장자리 안쪽 `--space-6`, 반지름 `--radius-group`. `pointer-events: none`.
- 32-2 막: 단색 + 알파 `color-mix(in srgb, var(--bg) 80%, transparent)`(그림자·흐림 없음). 막 아래 본문 글자 ≤ 2:1(라이트·다크). 알약은 불투명 `--raised` + 1px `--border-strong` 경계(≥ 3:1), 글자 ≥ 4.5:1. forced의 막은 현행(결정 없음).
- 32-3 알약은 창 가운데, 네 변 ≥ 8px(덮개 안쪽 여백 `--space-8`), 글은 감김.
- 32-4 덮개는 불투명도만 0→1 `--motion-fast`(줄이기 설정에서도 같다), 창을 벗어나면 같은 100ms로 사라지고 놓으면 바로 없다. scale·translate 없음. 자식을 넘나들 때 깜빡임 0(깊이 계수).
- `design-lint` DX13은 막(`.drop-overlay`의 `background`) 하나만 `color-mix(… transparent)`를 허용하고, 흐림은 DL8이 계속 막는다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 점선이 앱 이름·⚙를 가로지름, 알약이 글자를 덮음 | E1 | DF-06, 하네스 `overlap/*` | 2026-12-17 |
| 덮인 내용이 읽히지 않게 막을 둠(Finder·Edge 드롭 영역) | E2 | 2부 §16 자료 | 2026-12-17 |
| 짧은 불투명도 전환은 방향 단서 없이 상태만 알린다 | E1 | foundations §7.1 | 2026-12-17 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: components.md §2.27, patterns.md §7, foundations.md §7.1, governance DX13 행, app.md 구현 중 변경 156.
- 코드: `design/ui.css` `.drop-overlay`·`.drop-label`, `ui/DropOverlay.svelte`(마운트·`data-shown`), `receive/DropOverlay.svelte`, `scripts/design/lint.mjs` DX13.
- 검사: `appframe.test.ts`, `e2e/appframe.spec.ts`(T32.8~T32.10), 하네스 허용 ⑨·`overlay/underlay-contrast`·`overlay/dash-inset`·`overlay/pill-edge`·`nontext/pill-edge`(selftest 쌍둥이), `lint.test.mjs`(T32.7).
### 재검증 조건
- Windows 11·macOS 둥근 창 모서리에서 점선이 잘리거나(T32.12) 실제 끌기에서 60fps를 못 내면 반지름·전환을 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 투명 면 유지 | 덮인 글자 조각이 읽힌다(DF-06) |
| 흐림(`backdrop-filter`) | 비용과 웹뷰 하한, 흐림 금지 유지 |
| scale 등장 | 위치가 움직여 놓을 자리가 흔들린다 |

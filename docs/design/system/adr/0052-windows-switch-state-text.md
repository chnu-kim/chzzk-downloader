# 0052 Windows 스위치 상태 글자

상태: 채택(잠정)   날짜: 2026-12-17   관련: D2, components.md §2.6, platform.md §20

## 맥락
스위치는 켬/끔 글자 없이 트랙 색과 손잡이 위치만으로 상태를 보였다(HIG 스위치, `A-PRIM-X13` P2 보류). Windows 설정 앱의 토글은 스위치 왼쪽에 상태 글자를 두고, Windows 사용자는 그 모양을 토글로 읽는다. UI 개편 DC-21 21-5.
## 결정
- 플랫폼이 Windows로 알려졌을 때만 스위치 왼쪽에 `켬`/`끔`(copy deck `switch.state.on`·`switch.state.off`)을 둔다. macOS·Linux와 플랫폼을 아직 모를 때는 없다.
- 글자는 `aria-hidden`이다(상태는 `aria-checked`가 읽는다, 접근 이름 불변).
- 글자 칸 폭은 두 낱말 중 넓은 쪽이라 켬↔끔에도 스위치 x가 그대로다(두 낱말을 한 격자 칸에 겹치고 지금 상태가 아닌 쪽은 `visibility: hidden`).
- 색 `--fg`, 꺼진 스위치 옆이면 `--fg-disabled`. 고대비에서는 `CanvasText`이고 비활성일 때만 `GrayText`.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| Windows 토글 스위치는 On/Off 상태 글자를 둔다 | E0 | muse-audit-b-41·42, std-a11y-45(1a) | 2026-12-17 |
| 실물: 설정 카드 스위치 왼쪽 상태 글자 | E1 | 실물 M4 직접 | 2026-12-17 |
| macOS 스위치에는 상태 글자가 없다 | E0 | HIG 스위치, `A-PRIM-X13` | 2026-12-17 |

최고 등급: E0 / 결정 영향: 작음 / 판정: 채택(잠정). Linux(GNOME) 스위치 글자는 1a로 조사하지 않았다(한계).
## 결과
- 문서: components.md §2.6·§3 forced 표, platform.md §20 OS별 분기 표.
- 코드: `ui/Switch.svelte`(`platform.known === 'windows'`일 때 `.switch-field`), `design/ui.css` `.switch-field`·`.switch-state`, copy deck `switch.state.on`·`switch.state.off`.
- 검사: `frontend`(`inputs.test.ts` 세 OS·모름 상태 글자 유무·`aria-hidden`·접근 이름 불변), `e2e-web`(`forms.spec.ts` T21.6 켬↔끔 스위치 x ±1px, macOS 글자 0).
### 재검증 조건
- Linux(GNOME) 스위치 상태 글자 1a 조사가 있으면 Linux 열을 다시 본다.
- Windows VM 실기(고대비 검정·흰 테마)에서 글자 색이 다르게 보이면 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 모든 OS에 상태 글자 없음 | Windows 1a와 어긋남 |
| 모든 OS에 상태 글자 | HIG와 어긋남 |
| 상태 글자를 접근 이름에 넣기 | APG 스위치는 이름과 상태를 나눈다, 상태를 두 번 읽는다 |

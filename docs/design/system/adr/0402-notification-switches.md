# 0402 알림 종류별 두 스위치(완료·문제)와 설정 › 알림 절, Linux 완료 알림 지우기

상태: 채택(잠정)   날짜: 2026-12-19   관련: platform.md §9.1·§9.2, patterns.md §14.4, content.md §14·§15.1, app.md 구현 중 변경 402, UI 개편 DC-F4.1~F4.10·DC-63 ⑤(개정 16)·AF-10·AF-11

## 맥락
platform.md §9.2는 "알림 끄기 설정은 v1에 없다"였다. 기능 사양 f4(사용자 선택 2026-12-16)가 알림을 종류별로 켜고 끄게 했고, F4-M1이 코어 키 둘(`notifyCompleted`·`notifyProblems`)과 셸 판정(`sink.rs` `plan`·`dispatch`)을 넣었다. 설정 화면의 자리(patterns.md §14.4)와 스위치 ↔ 도움말 연결 규칙이 정해지지 않았다(AF-10·AF-11). 같은 시기 DC-63 ⑤(창이 포커스를 얻으면 보낸 완료 알림을 지운다)는 플러그인 한계로 M14가 하지 않았고, 개정 16이 Linux 몫을 이 마일스톤에 맡겼다.
## 결정
- AF-10 platform.md §9.2의 "알림 끄기 설정은 v1에 없다"를 **종류별 두 스위치**로 바꾼다: 완료, 문제(실패 + 받기 멈춤). 기본 켬. 주의 요청(작업 표시줄 깜빡임·Dock 튐)은 나가는 알림이 있는 묶음에서만 한다(따로 스위치 없음). 앱 안 완료 토스트·행 상태는 설정 밖이다. "알림에 영상 제목 표시" 토글은 넣지 않는다(후속 검토로 남김). f6 끄기 경고는 스위치 밖(README D38, ADR-0089).
- AF-11 설정 절 "알림"(`settings.notifications`)은 받기 다음·보기 앞이다(ADR-0091 74-2). 행은 스위치 둘(`settings.notifyCompleted`·`settings.notifyProblems`)뿐이고, 도움말은 두 행이 함께 쓰는 한 줄(`settings.notifications.help`)을 그룹 끝 caption 행으로 둔다. 두 스위치 모두 그 줄 하나를 `aria-describedby`로 갖는다. 즉시 저장, 새 command 없음, Tab 순서 완료 → 문제.
- DC-63 ⑤(개정 16) Linux·BSD: 앱 시작 때 알림 동작 리스너 하나를 두어 띄운 알림이 추적되게 하고, 완료 알림에만 고정 식별자를 붙여 main 창이 포커스를 얻으면 그 알림만 닫는다. 리스너가 있으면 플러그인이 알림에 `default` 동작을 붙여 누름이 앱으로 오므로 그때 main 창을 앞으로 가져온다(§9.2 "클릭하면 앱 창이 앞으로 온다" 유지). macOS·Windows는 플러그인이 지우기를 하지 않아(빈 함수) 리스너를 두지 않는다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 알림은 종류별로 끌 수 있어야 하고, 끄는 대상을 설명한다 | E0 | rc-f4-v1·v2(외부 지침 1a) | 2026-12 조사 |
| 주의 요청은 알림과 같은 설정을 따른다 | E0 | rc-f4-05·02(외부 지침 1a) | 2026-12 조사 |
| 종류는 둘(완료·문제), 전체 끄기 없음, 제목 토글 없음 | E0 | 사용자 선택 f4, decisions.md DC-F4.1·F4.4·F4.5 | 2026-12-16 |
| 절 순서(받기 다음·보기 앞)·도움말 describedby | E0 | decisions.md DC-F4.6·F4.10 | 2026-12-16 |
| `remove_active`는 Linux·BSD에서 추적한 알림만 닫고 macOS·Windows는 빈 함수 | E1 | `tauri-plugin-notification` 2.8.1 desktop.rs `show`·`track`·`close` | 2026-12-19 직접 읽음 |

최고 등급: E1 / 결정 영향: 작음 / 판정: 채택(잠정). 실기(AC-F4-12, T63.9)와 첫 사용자 시험 전이다.
## 결과
- 문서: platform.md §9.1(지우기 OS별)·§9.2(알림 끄기 행 대체), patterns.md §14.4(그림·알림 행), content.md §15.1(f4 F4-M2 행), app.md 구현 중 변경 402.
- 코드: `app/src/lib/views/SettingsView.svelte`(알림 절), `app/src/lib/copy/ko.ts`(키 넷), `app/src-tauri/src/sink.rs`(`COMPLETED_NOTIFICATION_ID`·`notification_id`·`track_shown_notifications`·`on_notification_action`·`clear_completed_notifications`), `app/src-tauri/src/lib.rs`(setup·`on_window_focus`).
- 검사: `settings.test.ts` "설정 › 알림(f4)"(AC-F4-05·06), `a11y.test.ts`(AC-F4-06), 웹 E2E `notify-settings.spec.ts`(AC-F4-04·07), `sink.rs` `only_completed_toasts_carry_the_clearable_id`, `tests/ipc.rs` `focus_clears_completed_notifications_and_a_click_brings_the_window_forward`, 하네스 설정 모양 표(`verify.spec.ts` `SETTINGS_SHAPE`).
### 재검증 조건
- 실기 AC-F4-12(`[VM-6]`·`[R-8]`)에서 완료 끔 + 실패 1건 → OS 알림 1·깜빡임 1, 둘 끔 → 0·0이 아니면 다시 본다.
- Linux 실기(T63.9)에서 포커스를 얻은 뒤 완료 알림이 알림 센터에 남거나, 알림을 눌러도 창이 앞으로 오지 않으면 다시 본다.
- 플러그인을 올려 macOS·Windows `close()`가 실제로 지우게 되면 리스너를 세 OS 모두에 둔다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 종류 셋(완료·실패·멈춤) | 원인별 분리 선례가 없고 얻고 잃는 것 설명이 어렵다(DC-F4.1) |
| 전체 끄기 스위치 + 종류별 | 근거 하나뿐(rc-f4-11, 3등급), DC-F4.4 |
| 알림 행을 받기·보기 절 안에 | DC-F4.6 버린 대안 |
| 행마다 도움말 | 문구표가 공통 한 줄로 정했다(C-f4-5) |
| 세 OS 모두 리스너 | macOS·Windows는 지우기가 빈 함수라 얻는 것 없이 알림마다 기다리는 스레드만 는다 |
| 다른 플러그인·WinRT 직접 호출로 Windows도 지우기 | 새 의존성, 개정 14가 범위 밖으로 둠 |

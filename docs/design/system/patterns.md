# 화면 패턴 (patterns.md)

디자인 시스템 「무색」의 화면 패턴을 정한다. `README.md`의 결정 표(D36~D41, D56, D57)가 "무엇을" 정했고, `foundations.md`가 토큰을 정했다. 이 문서는 그 둘을 화면 위에 어떻게 놓는지를 정한다. 수치와 토큰 이름은 **`foundations.md`에 있는 것만** 쓴다(초안이 요청한 `--label-w`·`--pct-w`·토스트 퇴장·시간 상수는 모두 foundations §5.2·§7.1·§14에 들어갔다, §17).

읽는 법:
- 모든 규칙에 (a) 근거와 (b) 강제 수단을 붙였다. 강제 수단은 `README.md` §4의 gate 이름(`design-gallery`·`frontend`·`design-copy`·`design-lint`·`design-tokens`·`tauri`·`worker`·`rust`)과 리뷰 체크리스트 번호(`R1`~`R10`)다. 강제할 수 없는 규칙은 적지 않았다.
- 근거는 `docs/research/design-system.md`의 ID로 인용한다(README 머리). refuted 값은 쓰지 않았다.
- **[잠정]**은 확인되지 않은 값이고 확인 방법을 같은 줄에 적었다. **[취향]**은 출처 없는 선택이다. 뒤집어도 체계가 깨지지 않는다.
- 와이어프레임의 치수는 토큰 값이다. 예시 값(제목·크기·날짜·채널 이름)은 전부 가짜다.
- 문구의 원천은 `content.md` §15와 copy deck(`app/src/lib/copy/ko.ts`, `worker/src/http/copy.ts`)이다. 이 문서는 문구를 **키 이름**(`job.status.paused` 등)으로 가리키고, 와이어프레임 안의 글자는 그 키의 값을 옮겨 적은 것이다(값이 바뀌면 `design-copy` DC10 문서 패리티가 이 문서의 어긋남을 잡는다).
- 컴포넌트의 내부 치수(패딩·상태 색·forced-colors 매핑)는 `components.md`가 소유한다. 이 문서는 컴포넌트를 "어디에, 언제, 몇 개" 놓는지만 정한다.

---

## 0. 뼈대가 되는 다섯 문장

1. **알림은 사건이 일어난 자리에서 가장 가까운 수단 하나로 알린다.** 행 상태 > 인라인 > 토스트 > 배너(하나) > 대화상자. 같은 사건을 두 수단으로 되풀이하지 않는다(README P5, D37; inter §4.2·`G-INTER-NT1`·`G-INTER-NT2`).
2. **한 화면에 확정 지점은 하나다.** 채워진 버튼은 창에 하나([받기]). 대화상자는 오른쪽 끝 = 안전 = 채움 = Enter, 파괴 동작은 왼쪽 빨간 글자(README P3, D36).
3. **진행은 늘 숫자로 보인다.** 퍼센트는 상시, 막대는 뒤로 가지 않고, 모르면 "계산 중"이라 쓴다(README D23, D50; C5; `G-INTER-DL1`~`G-INTER-DL5`).
4. **정렬선은 하나다.** 툴바 안쪽·배너·입력줄·카드·행·토스트·대화상자가 모두 가운데 열 `--content-max` 800 안에 있고, 열 끝에 오는 유령·아이콘 버튼은 끝자리 보정으로 글자·아이콘 가장자리를 그 선에 맞춘다(README D24; `components.md` §2.1·§2.2; `A-VIS-02`~`A-VIS-04`).
5. **첫 화면에서 정직하게 말한다.** 비공식 도구라는 것, 본인 채널 영상만 받는다는 것, 로그인이 무엇을 받고 무엇을 받지 않는지를 로그인 전에 보인다(C2·C7·C8; g-privacy §3.3).

---

## 1. 알림 위계

### 1.1 다섯 단과 한 사건 한 수단

범위가 좁고 덜 방해하는 것부터 고른다. 위 단으로 충분하면 아래 단으로 내려가지 않는다.

| 단 | 수단 | 컴포넌트(D35) | 언제 | 지속 | 포커스 | ARIA |
|---|---|---|---|---|---|---|
| 1 | 행 상태 | `Notice variant=row`(작업 행의 상태 줄) | 사용자가 시작한 작업의 진행·완료·실패·대기 | 상태가 바뀔 때까지 | 옮기지 않음 | role 없음. 상태 전이는 `aria-live="polite"` 루트 하나가 한 줄로 알린다 |
| 2 | 인라인 | `Notice variant=inline` | 특정 입력칸·카드의 오류·경고·안내. 오류를 일으킨 컨트롤 **바로 아래** | 해결될 때까지 | 옮기지 않음(제출 직후 첫 오류로만) | 오류 `role="alert"`, 그 외 `role="status"` |
| 3 | 토스트 | `Notice variant=toast` | 화면 밖에서 일어난 완료, 복사·되돌리기처럼 한 번 알리고 끝나는 것 | §1.3 | 가져가지 않음 | 오류 `alert`, 그 외 `status` |
| 4 | 배너 | `Notice variant=banner` | 앱 전체 상태: 중단된 다운로드, 설정 저장 실패, 새 버전, 서비스 공지. 한 번에 **하나** | 해결 또는 닫을 때까지 | 가져가지 않음 | `<section aria-labelledby>` 안의 글자 요소에 오류만 `alert`, 그 외 `status`(`components.md` §2.12) |
| 5 | 대화상자 | `Dialog` | 되돌릴 수 없는 결정, 지금 답해야 하는 질문 | 응답할 때까지 | 오른쪽 버튼으로 옮기고 가둠, 닫으면 복귀 | `role="dialog"` + `aria-modal`(`alertdialog`는 쓰지 않는다) |

근거: inter §4.1(GOV.UK 배너 하나·h1 앞·검증 오류 금지, Carbon 인라인·토스트·액션형 구분, WCAG 4.1.3 role 구분), a-feat §2(알림 9갈래 N1~N9 → 하나로), `E-KO-B3`·`E-KO-B4`. 강제: `frontend`(Notice 하나에 `tone × variant`만 존재, 다른 알림 컴포넌트 import 금지), `R7`(새 알림이 어느 단인지와 한 사건 한 수단인지 적는다).

규칙:
1. **같은 사건은 한 수단으로만** 알린다. 행 상태가 바뀌었으면 토스트로 되풀이하지 않는다. 완료의 1차 표시는 행 상태이고, OS 알림은 창이 비활성일 때만, 토스트는 사용자가 홈이 아닌 화면에 있을 때만이다(`G-INTER-DL9`; `G-SHELL-NS20`). 강제: `frontend`(완료 이벤트 처리 테스트: 홈 + 창 활성 → 행 상태만, 설정 화면 → 토스트, 창 비활성 → OS 알림 하나), `tauri`(`should_notify`).
2. **입력 오류는 배너·토스트로 알리지 않는다.** 필드 바로 아래 인라인이다(GOV.UK 오류 요약 규칙, `G-INTER-NT4`). Worker의 무스크립트 폼은 `<main>` 첫 요소에 오류 요약 하나를 더한다(`web.md`). 강제: `frontend`(URL 오류가 `Banner`·`Toast`에 가지 않음), `worker`(폼 테스트).
3. **색은 의미의 유일한 수단이 아니다.** 모든 Notice는 톤 아이콘(오류 `circle-x`, 경고 `triangle-alert`, 정보 `info`, 완료 `circle-check`)과 글자를 함께 가진다(README P2, D32 은유 표; `G-INTER-NT9`). 강제: `design-icons`(톤별 아이콘 고정), `frontend`(Notice 렌더에 아이콘 필수).
4. **알림 안의 동작은 같은 일을 다른 곳에서도 할 수 있다**(Scott O'Hara, `G-INTER-NT7`). 토스트의 [되돌리기]는 목록의 지우기와 짝이고, 배너의 [모두 이어받기]는 행의 [이어받기]와 짝이다. 강제: `R7`.

### 1.2 사건 → 수단 결정표

새 알림을 만들 때 이 표에 행을 더한다. 표에 없는 사건은 `R7`에서 단을 정한다.

| 사건 | 수단 | 톤 | 비고 |
|---|---|---|---|
| 받기 시작·진행·일시정지·이어받기 | 행 상태(글자, Notice 아님) | — | 새 항목은 목록 맨 위에 넣고 `HIGHLIGHT_MS`(1초, foundations §14) 강조(`app.md` §8.10). 강조는 `--accent-soft` 면 → `--motion-base`로 사라짐, reduce면 즉시 |
| 완료 | 행 상태(1차, row Notice `success`) + 홈 밖이면 토스트 + 창 비활성이면 OS 알림 | success | 성공색 없음(README D10). ✓ `--fg-muted` + "완료" + 완료 그룹 위치 |
| 실패(이어받기 가능·불가) | 행 상태 + 행 아래 본문 한 줄 | danger | §10.3 |
| 연결 대기·링크 갱신 | 행 상태(글자) | — | 오류가 아니다(README D40). 빨강·실패 문구 금지 |
| 불러오기 실패(URL·API·치지직) | 인라인(입력줄 아래) | danger | 입력은 지우지 않는다(C6) |
| 영상 카드 안 경고(같은 이름 파일, 받다 만 파일, 본인 영상 아님, 종류 차단) | 인라인(카드 안, 해당 행 아래) | warning(막힘·지우는 조건) / danger(이미 일어난 오류) / info(잃는 것 없음) | `check_output` 결과(§6.5) |
| 설정 저장 실패 | 배너 B2 | danger | 다른 곳에서 대체 표시 불가 |
| 재시작 뒤 중단된 다운로드 N개 | 배너 B1 | info | [모두 이어받기] [×] |
| 직전 실행이 비정상으로 끝남(f1 크래시 기록, 확인 전) | 배너 B6 + 설정 › 정보 흔적 한 줄(`crash.trace`, 기록이 있는 7일 동안 확인과 무관) | info | [문제 보고용 정보 복사] + (f2 조건일 때만) [관리자에게 보내기…] + [×]. 복사·D10 선택은 확인이 아니고 [×]만 확인이다(기록에 써서 재시작해도 다시 안 보임, AF-04). 이어받기 단추 없음(B1이 맡는다, DC-F1.9). 로그인 화면 동안 없음. AF-03·AF-04를 ADR 대신 `app.md` 구현 중 변경 170에 |
| 새 버전 | 배너 B4 | info | §12 |
| 서비스 공지 | 배너 B5 + 실패 지점 인라인 | info / warning(warn·block) | README D41; g-outage §8 |
| 로그인 만료·끊김·허가 취소 | 로그인 화면 자체(§13) | — | 배너로 알리지 않는다(`worker.md` 구현 중 변경 62 (사) "B3 없음") |
| 복사 완료 | 버튼 라벨 전환 `action.copied` `COPIED_LABEL_MS`(2초) + 낭독 한 번, 토스트 없음(토스트 kind `copied`는 없다, ADR-0056) | — | README D37 "가장 가까운 수단". 라벨이 바뀌어도 버튼 폭은 유지(두 라벨을 한 칸에 겹쳐 긴 쪽 폭, `.label-swap`). 라벨을 바꿀 단추가 없는 작업 행 메뉴 [주소 복사]·[문제 보고용 정보 복사]는 낭독만 한다. 보고 미리 보기 대화상자는 없다(바로 복사). 복사될 글을 보이려면 `Disclosure inline` 펼침 미리 보기만 허용한다(설정 › 정보 [복사할 내용], AF-06, app.md 구현 중 변경 168) |
| 오류·경고 알림의 해결 수단 | Notice 안 단추(actions − close) 또는 L2 링크 ≥ 1 | warning / danger | DC-35 35-R1, ADR-0057. 예외 셋은 `NO_ACTION_EXCEPTIONS`. 불러오기 오류 닫기는 ✕ 하나(Esc와 같음), 카드 안 Notice는 닫기 없음 |
| 동작 결과(재확인 실패, 업데이트 확인 결과) | 누른 단추 곁의 결과 자리(처음부터 있는 빈 `role=status`) + 톤 아이콘 | warning / danger / (최신) muted ✓ | DC-35. 결과 글자는 `--fg`, 상태 줄이라 마침표 없음(C-35-3) |
| 편집자 목록 불러오기 실패 | 목록 자리 inline Notice + [다시 시도] | danger | DC-35(DF-43). 머리 행 도움말에는 실패 문장을 두지 않는다 |
| 목록에서 지우기(완료 항목) | 즉시 실행 + 토스트 `toast.removed` [되돌리기] | success | §4 |
| 파일 없음([열기] 실패) | 토스트 | danger | 닫을 때까지 |
| 편집자 빼기 | 즉시 숨김 + 토스트 `toast.editorRemoved` [되돌리기], 보이는 동안 또 빼면 한 장으로 합쳐 `toast.editorRemovedMany` | success | 지연 회수(§4), 빼기마다 6초 |
| 편집자 그만두기 | 토스트 `toast.delegationLeft` | success | 되돌리기 없음(새 초대로) |
| 초대 주소 만들기 | 인라인(같은 행이 펼쳐짐) + 낭독 `editors.invite.made` | — | 주소는 저장하지 않는다 |
| 편집자 만들기·빼기·그만두기 실패 | 인라인(그 행 안) | danger | `editors.invite.failed`·`editors.remove.failed`·`delegated.leave.failed`·`editors.notReady` |
| 쿠키 저장·지움 | 인라인 상태 글("저장됨"·"저장된 값 없음") + 저장 직후 토스트 한 번 | info | g-privacy §1.4 |
| `RECOVERY_SILENT_MS`(1분) 넘긴 단절에서 회복 | 행 상태 보조 줄 `job.recovered.body` `RECOVERY_NOTICE_MS`(10초) | — (글자) | `G-POWER-R11` |
| 받기 취소(`.part` 있음), 덮어쓰기, 창 닫기, 업데이트 재시작, 로그아웃, 이전 설정 가져오기 | 대화상자 | §5 | |

### 1.3 토스트

| 항목 | 값 | 근거 |
|---|---|---|
| 위치 | 본문 열 기준 **하단**, 열 안쪽 폭 전체(Toaster 안의 `.col`, `components.md` §2.13. 960 창에서 760, 720 창에서 680). 바닥에서 `--edge` 위 | README D37(창 기준 토스트가 목록을 가리던 `A-VIS-32` 해소). 열 기준이라 좌우 정렬선이 행과 같다 |
| 모양 | `components.md` §2.12 `toast` 행(면·그림자·반경·패딩·아이콘)이 원천 | foundations §6.4 그림자 3단, §6.1 오버레이 반경 |
| 개수 | **최대 3장이 쌓여 보인다(새 것 아래, 장 사이 16px), 정보 톤은 1장.** 정보 토스트는 새 정보 토스트에만 바뀐다. 보이는 장 수는 높이 예산으로 정하고(기본 레이아웃 동작·danger 둘까지, 좁은 레이아웃 하나), 넘치면 FIFO 대기·밀려난 장은 보류(ADR-0075, app.md 구현 중 변경 172) | README D37, DC-60. `G-INTER-NT8`(3개 이하)과 같아졌다 |
| 지속 | 정보·완료 `TOAST_MS`(6초 [취향], foundations §14, ADR-0009), hover와 키보드 포커스 동안 멈추고 떠나면 처음부터 다시 센다. 오류·동작(되돌리기 포함) 토스트는 입력 방식과 상관없이 닫을 때까지(ADR-0076). 편집자 빼기만 6초(빼기마다: 합친 장에서도 빼기마다 제 6초에 확정하고 글은 남은 수로 줄며, 장은 마지막 빼기가 확정될 때 닫힌다, app.md 구현 중 변경 401 ⑥). 올려 두기·포커스 정지는 묶음 단위. 닫힐 때 지연 삭제가 확정된다(§4) | README D37; Carbon "위급 메시지에 시간 제한 금지"; WCAG 2.2.2 |
| 닫기 | 모든 토스트에 [×](`IconButton`) | `G-INTER-NT5` |
| 길이 | 제목 한 문장, 동작 하나, 동작 라벨 2단어 이하. 외부 문자열은 `clipGraphemes` | Carbon(`E-KO-31`), `content.md` §3.2·§13 |
| 모션 | 등장 `--motion-base` `--ease-out`(opacity + 아래에서 `--space-8` 이동), 퇴장 `--motion-base` `--ease-in`(opacity만). reduce: 이동 없이 opacity만 | foundations §7.1 |
| 층 | `--z-toast` 40. 모달이 열리면 scrim 뒤에 남고 오류 토스트는 닫을 때까지 남는다. 열린 메뉴(`--z-menu` 45)는 토스트 위다(UI 개편 개정 13 ①) | foundations §7.2 |
| 포커스 | 가져가지 않는다. 되돌리기는 Mod+Z로도 닿는다(D70) | `G-INTER-FC3` |
| 낭독 | 보이게 될 때 한 번 상주 LiveAnnouncer(오류는 assertive). 토스트 요소에는 role이 없다 | MDN live regions, WCAG 4.1.3, ADR-0033 |
| 목록 가림 | 토스트가 떠 있는 동안 `.main` 바닥에 `calc(var(--row-h) + 2 * var(--edge))` 여백(시각·포커스 모두) | `A-VIS-32`, WCAG 2.4.11 |

강제: `frontend`(Toaster 단위 테스트: 하나만 보임, 대기열 순서, 타이머 정지·재시작, 오류 토스트 비대체, [×] 존재, 지연 삭제가 닫힘 시점에 확정), `design-gallery`(720·960에서 토스트 좌우가 행 가장자리와 같은 x, 토스트 중 마지막 행 버튼이 가려지지 않음), `design-lint`(ms 리터럴 금지).

```
960 창, 토스트가 뜬 홈(열 800 = 안쪽 760, 좌우 바깥 80)
┌──────────────────────────────────────────────────────────────────────────┐
│ ▣ VOD 클립 다운로더                                       [채널이름] [⚙]  │ 44
│──────────────────────────────────────────────────────────────────────────│
│        ┌────────────────────────────────────────────────────────┐        │
│   80   │ 열 안쪽 760                                            │   80   │
│        │ …                                                      │        │
│        │ ┌────────────────────────────────────────────────────┐ │        │
│        │ │ ⓘ 목록에서 지웠어요                    [되돌리기] [×]│ │ 36↑    │  toast.removed
│        │ └────────────────────────────────────────────────────┘ │        │
│        └─────────────────────────────── 20 ─────────────────────┘        │
└──────────────────────────────────────────────────────────────────────────┘
```
### 1.4 배너

| 항목 | 값 | 근거 |
|---|---|---|
| 자리 | 흐름 안, 본문 열의 **첫 요소**(입력줄 위). 층 없음 | GOV.UK "h1 바로 앞"(inter §4.1), foundations §7.2(배너는 층이 없다) |
| 모양 | `Notice variant=banner`: 열 안쪽 폭 전체, 패딩·반경·아이콘은 `components.md` §2.12 표, 글자 body 13, 동작은 오른쪽 끝(`secondary sm`), 그 오른쪽 [×] | `A-FEAT-C6`(동작 위치 4종 → 하나) |
| 면 | 정보 `--surface-2` + `info` `--fg-muted`, 경고·공지 block `--warning-soft` + `--warning-ink`, 오류 `--danger-soft` + `--danger-ink` | README D10(정보 = 중립, `A-VIS-41` 해소), D37, D41(block은 danger가 아니다) |
| 개수 | **한 번에 하나.** 오류 먼저(README D37): ① B2 설정 저장 실패(danger) ② B4 업데이트 실패(warning: "지금 버전은 계속 쓸 수 있어요") ③ B4 진행(받는 중·설치 중, 닫기 없음) ④ 엔진 경고(`engine.old.*`, warning, 이번 실행만 닫음, 단계 (f)) ⑤ B5 `block`·`warn` ⑥ B1 받다 만 영상 ⑦ B6 비정상 종료 안내(info, f1) ⑧ B4 새 버전 ⑨ B5 `info`. B6는 B1 바로 다음이라 B1을 닫거나 대상이 없어지면 보인다(DC-F1.9). B4와 B5의 `fixedIn`이 같은 버전이면 한 장으로 합친다 | `G-OUTAGE-B1`·`G-OUTAGE-B5`(info 면은 D10이 뒤집음), README D37·D41, `app.md` 구현 중 변경 62·73 |
| 닫기 | B1·B4·B5 `info`·`warn`은 [×]로 이번 실행 동안 숨김(B5는 같은 `id`). B2는 해결될 때까지. B4 진행은 닫기 없음. B6의 [×]는 확인이다: 크래시 기록에 확인 표시를 써 재시작해도 다시 보이지 않는다(쓰기에 실패하면 이번 실행만 숨김, AF-04) | 같은 문서 §4.4-7 |
| 낭독 | 배너가 나타나거나 바뀔 때 한 번, 업데이트 진행은 25% 단위 문구가 바뀔 때 상주 영역으로. B1 개수가 줄어드는 것은 다시 읽지 않는다. 동작이 하나면 그 이름을 함께 | ADR-0033 |
| 로그인 화면 | 로그인 화면이 열린 동안 배너는 꺼진다. 대신 로그인 패널 안에 B5 한 줄을 둔다(§13) | `worker.md` 구현 중 변경 62 (가), g-outage §8.2 |

강제: `frontend`(`AppBanners` 표 테스트: 활성 상태 조합 전부 → 보이는 배너 하나, 순서), `design-gallery`(배너 좌우 x = 입력줄 x), `R7`.

### 1.5 role 매핑

| 내용 | role | 금지 |
|---|---|---|
| 작업 결과, 대기, 복사됨, 설정 저장됨 | `status` | 앱의 토스트·배너는 role 없이 상주 영역이 읽는다(D70) |
| 오류(입력·카드·설정 저장 실패·오류 토스트) | `alert` | 경고·정보에 `alert` 금지(`A-FEAT-C2` ConflictNotice 위반 해소). 작업 행의 실패 줄(`variant=row`)은 role 없음 — 새 실패는 라이브 루트가 알린다 |
| 순차 진행 기록 | `log` | 진행 틱을 읽히지 않는다 |
| 진행 막대 | `progressbar` + `aria-valuenow`(정수 %) + `aria-valuetext`(완결 문장 `a11y.progress`, `content.md` §10) | 총량 모르면 `aria-valuenow` 생략 |
| 상태 전이·25% 단위만 라이브 영역에 | `aria-live="polite"` 루트 하나 + 오류 토스트·배너용 `aria-live="assertive"` 하나(둘 다 상주) | 틱마다 읽기 금지 |

근거: WCAG 4.1.3(`E-KO-B3`), `G-INTER-DL11`, brief §6.9-4. 강제: `frontend`(Notice `tone=warning`·`info`·`success`에 `role="alert"`가 없음을 단언, Notice는 inline만 role이고 toast·banner에는 없음, ProgressBar `aria-valuetext` 골든), `design-gallery`(axe).

---

## 2. 상태 6종과 시간 임계값

### 2.1 여섯 상태

모든 화면(또는 영역)은 아래 여섯 중 자기가 가질 수 있는 상태를 §2.3 표에 선언한다. 표에 없는 상태를 코드가 가지면 설계 결함이다(inter §2.2).

| 상태 | 정의 | 표시 | 알림 |
|---|---|---|---|
| empty | 데이터가 없음이 **확정** | 한 줄 상태 + 학습 단서 + 다음 행동(NN/g 빈 상태 3원칙) | 없음 |
| loading | 응답 대기 | §2.2의 임계값대로. 목록은 행 모양 스켈레톤, 단일 컨트롤은 스피너 | `aria-busy="true"` |
| partial | 일부 성공·일부 실패, 이어받기 가능, 파일 없음 | 성공분은 그대로, 실패분에 인라인 + 다음 행동 | 요약 1회 |
| error | 요청 실패 | 원인 가까이 인라인 + 다음 행동. 입력 보존 | `role="alert"` |
| success | 사용자가 시작한 작업 완료 | 항목 상태 변경이 기본. 토스트는 화면 밖일 때만 | `role="status"` |
| stale | 이전 값을 보이는 중(오프라인, 마지막 확인이 오래됨) | 이전 값 유지 + "마지막 확인 {time}" 또는 "오프라인" 배지 | 없음 |

근거: inter §2.1(NN/g 응답 시간·스켈레톤·빈 상태·오류 지침, 모두 confirmed), brief §6.9-5. 강제: `frontend`(화면별 상태 표 §2.3을 테스트 표로 옮겨 각 상태의 렌더를 단언), `design-gallery`(`/__gallery`가 상태 6종을 모두 그린다).

### 2.2 시간 임계값

| 경과 | 보이는 것 | 근거 |
|---|---|---|
| 0~100ms | 눌림 상태만(`:active`). 다른 표시 없음 | NN/g 0.1초(`E-KO-B1`), RAIL 100ms(g-launch §2.3) |
| ~300ms | **아무것도 보이지 않는다.** 로딩 표시를 띄우지 않는다 | 디자인 시스템 수렴값 200~300ms(g-launch §2.2, 관행이지 표준이 아님) [잠정] |
| 300ms 넘음 | 로딩 표시 시작. 한 번 뜨면 **400ms 이상** 유지(깜박임 방지). 예외: 홈 상태 칸의 불러오는 중 글과 [불러오기] → [취소]는 끝나면 곧바로 거둔다(아무 일도 하지 않는 [취소]가 남지 않게, ADR-0058) | 같은 문서 R4 [잠정] |
| 1초 넘음 | 무엇을 하는지 반드시 보인다("영상 정보를 불러오는 중이에요…") | NN/g 1초 |
| 10초 넘을 것으로 예상 | 퍼센트·남은 시간·[취소] | NN/g 10초, C5 |
| 1초 미만에 끝남 | 로딩 표시를 한 번도 보이지 않은 것이 정상 | NN/g 스켈레톤 표 "1초 미만은 표시 없음" |

구현 규칙: 지연·최소 유지는 **공용 훅 하나**(`useDelayedLoading` 류)만 쓴다. 값은 CSS 토큰이 아니라 foundations §14의 상수(`LOADER_DELAY_MS` 300·`LOADER_MIN_MS` 400, `app/src/lib/timing.ts`)이고 가짜 타이머로 검사한다. 단일 컨트롤의 스피너도 같은 훅을 거친다(`components.md` §2.21). 강제: `frontend`(가짜 타이머: 299ms에 끝나면 렌더 0회, 301ms에 뜨면 700ms까지 유지), `design-lint` DX(컴포넌트 안 `setTimeout(…, 숫자)` 금지, 상수 import만).

### 2.3 화면별 상태 선언

| 화면·영역 | empty | loading | partial | error | success | stale |
|---|---|---|---|---|---|---|
| 홈 · 다운로드 목록 | 빈 상태 그룹(§14.1) | 첫 그림은 `jobs.json`을 읽어 **즉시** 그린다. `LOADER_DELAY_MS` 넘게 비어 있으면 행 모양 스켈레톤 3개(제목 줄 + 상태 줄, `--surface-2` 막대) | 완료인데 파일 없음(`missing`): ✓ 대신 `triangle-alert` `--warning-ink` + `job.completedMissing`("완료 · 파일 없음") + 본문 `job.completedMissing.body` + [폴더에서 보기] [처음부터 다시 받기] | 행 실패(§10.3) | 행 상태 `job.status.completed` | 앱 시작·창 포커스 때 `missing`을 다시 확인한다(`G-REPEAT-R5`) |
| 홈 · 최근 영상 | 힌트 한 줄만(목록 없음) | 없음(로컬 값). 영상을 불러오는 동안 같은 자리·같은 높이, [다시 열기] `aria-disabled`(ADR-0059) | — | — | — | — |
| 홈 · 영상 정보(불러오기) | 카드 없음 | 입력 잠금. `LOADER_DELAY_MS` 뒤 [불러오기] 단추 자리가 같은 폭의 [취소](secondary, 빨강 금지)로 바뀌고 상태 칸(주소 칸 바로 아래 한 자리)에 `resolve.loading`("영상 정보를 불러오는 중", `role=status`) 글. 스피너 없음. 상태 칸 높이는 힌트와 같은 자리라 아래가 밀리지 않는다(§14.2, ADR-0058). **스켈레톤 카드는 쓰지 않는다**(§17-2) | 카드 안 경고(같은 이름·받다 만 파일·본인 영상 아님) | 상태 칸에서 힌트를 대신하는 인라인(§10.2) | 카드 열림(상태 칸은 빠진다), 포커스는 카드 제목 | — |
| 설정 | — | 값 자리 스켈레톤(`--surface-2` 막대, 컨트롤 폭) + 컨트롤 비활성. **가짜 기본값을 보이지 않는다** | 쿠키 "저장된 값 없음"은 partial이 아니라 정상 값 | 저장 실패 → B2 배너(저장이 즉시 저장이라 행 아래 둘 수 없다). 쿠키 저장 실패 → [저장] 아래 인라인 | 쿠키 "저장됨" + 토스트 한 번 | 정보 "마지막 확인 {time}" |
| 로그인(§13) | idle | `checking`(최대 `AUTH_CHECK_TIMEOUT_MS`, foundations §14) → 스피너 + `auth.checking`("로그인 상태 확인 중") | — | denied·expired·revoked·network·server | 홈으로 전환 + `toast.signedIn`("‘{channelName}’ 채널로 로그인했어요") 한 번 | 유예 중 `account.offline`("오프라인 · {until}까지 사용 가능") 배지(계정 슬롯) |
| 업데이트(§12) | 배너 없음 | 배너 B4 진행 `update.downloading`("업데이트 받는 중 · 42%") | — | 배너 warning `update.failed` + `common.keepUsing` | 재시작 | 설정 › 정보 "마지막 확인 {time}" |
| Worker 관리·내 기기 | `allowEmpty`("허가한 채널이 없어요.") + 폼 | 없음(서버 렌더) | — | 오류 요약 + 필드 옆(`web.md`) | flash 한 줄(h1 앞) | — |

근거: a-feat §5(F1 로딩 5종, F2 가짜 기본값, F3 빈 상태 3종, F4 명세 차이), `G-LAUNCH-R3`(첫 화면은 저장된 상태로 즉시), g-repeat §5.1. 강제: `frontend`(표의 각 칸을 테스트 케이스로), `design-gallery`.

### 2.4 빈 상태

빈 상태는 "시스템 상태 · 학습 단서 · 직접 경로" 세 가지를 준다(NN/g, `E-KO-B1`). 아이콘을 두지 않는다(README D32: 32px 없음, HIG writing "빈 화면엔 다음 행동"). 로딩 중에 "없음"을 먼저 보이지 않는다. "처음"과 "목록을 비움"은 다른 상태다(비운 뒤에 첫 실행 안내를 되풀이하면 거짓이 된다).

| 자리 | 머리 | 본문 | 직접 경로 |
|---|---|---|---|
| 홈 목록(첫 실행, 완료 기록 없음) | `list.empty.title`(display 17/22 600) | `list.empty.scope`(body, `--fg-muted`) + 3단계 `<ol>` `list.empty.step1`~`step3`(요청형, `components.md` §2.15 번호 배지) | 입력줄이 바로 위에 있어 버튼을 더하지 않는다 |
| 홈 목록(비운 뒤) | `list.cleared`(body 13 `--fg-muted` 한 줄, 제목·단계 없음) | — | 입력줄 |
| 최근 영상 없음 | 힌트 한 줄 `url.pasteHint`(caption, `--fg-muted`, `{paste}`는 `platform.md` §6 표기) | — | 입력줄 |
| Worker 허가 목록 비어 있음 | `allowEmpty` | 부트스트랩 안내 | 폼 |

빈 상태 상자는 그룹 상자(`--surface`, `--radius-group`) 안에 상하 `--space-32`, 좌우 `--edge` 패딩, 가운데 정렬이다. 남는 높이를 채우지 않는다(옛 ui-visual의 "남는 높이를 다 쓰되 최소 160"을 폐기, §17-4). 근거: judgment §2.3-3(C의 3단계·C8 문구), C8, `A-FEAT-D2`·`F3`·`F4`, `G-REPEAT-R1`(비운 뒤 상태). 강제: `design-copy` DC7(3단계는 `ol`, 문자열에 번호 금지), `design-gallery`(720×520 빈 상태 스냅 두 종류), `frontend`(완료 기록 유무에 따라 다른 키).

---
## 3. 진행 표시

### 3.1 규칙

| # | 규칙 | 근거 | 강제 |
|---|---|---|---|
| P-1 | 총 크기를 알면 퍼센트(정수, 내림), 모르면 받은 양과 조각 수 같은 절대값, 둘 다 없을 때만 불확정 막대. 가짜 퍼센트를 만들지 않는다 | `G-INTER-DL1`, HIG(`E-APPLE-24`) | `frontend`(ProgressBar: `value` 없으면 퍼센트 글자 숨김) |
| P-2 | **퍼센트는 늘 보인다.** 받는 중·일시정지·중단·실패·연결 대기·링크 갱신 모두 막대 오른쪽 고정 폭 칸에 퍼센트가 있다. 완료·대기·건너뜀만 막대가 없다 | C5, judgment §2.5("퍼센트는 늘 보인다"), C 후보 결함(퍼센트 없음) | `frontend`(상태 × 퍼센트 표시 표 테스트), `design-gallery` |
| P-3 | 막대는 `transform: scaleX` `--progress-tween`(250ms linear)으로 움직이고, 값이 줄면 전환 없이 즉시다. 이어받기에서 처음부터 다시 그리지 않는다 | README D23, `G-INTER-DL5`·`G-INTER-DL6`, `G-LAUNCH-R8` | `frontend`(scaleX·즉시 감소), `design-lint`(width 전환 금지) |
| P-4 | 한 작업 안에서 퍼센트는 뒤로 가지 않는다. 코어 값이 줄어도(재조회·총량 재추정) 표시는 마지막 값을 유지하고 다음 큰 값에서 따라간다 | `G-INTER-DL5`, HIG "고르게" | `frontend`(단조성 테스트) |
| P-5 | 속도는 EMA로 평활한다(코어 `Meter` 5초 창). 표시 갱신은 **1초에 1회**[취향]. 남은 시간은 `content.md` D50 형식("약 14분 남음"), 코어가 `etaSecs`를 주지 않으면 "남은 시간 계산 중" | `E-KO-B5`(EMA만 confirmed, 10~15초 창·1초 갱신은 출처 없음), brief §4.2 | `frontend`(갱신 스로틀 테스트), `rust`(format 골든) |
| P-6 | 완료 전에 100%를 보이지 않는다. 마무리 단계(`finalizing`)는 마지막 퍼센트를 유지하고 상태 줄이 "마무리 중"으로 바뀐다. 100%는 완료 행에서만(막대는 숨김) | brief §6.9-6, `G-INTER-DL5` | `frontend` |
| P-7 | 진행 중 항목에는 [일시정지]와 [취소]를 함께 둔다(생방송은 예외: 일시정지가 없고 [녹화 마치기]와 [취소]를 둔다. [녹화 마치기]는 받은 것이 있으면 D8을 연다, ADR-0031). 일시정지는 즉시 반영(낙관적), 취소는 `.part`가 있으면 크기와 무관하게 확인(§5). 두 버튼 사이는 `--gap-sibling` 8(오누름 방지) | HIG "부분 손실이 있으면 일시정지도"(`E-APPLE-24`), `G-INTER-DL7`, WCAG 2.5.8 | `frontend`(버튼 구성 표, `.part` > 0이면 취소가 Dialog를 연다) |
| P-8 | 스피너와 막대를 서로 바꾸지 않는다. 한 자리에는 한 종류 | HIG(확정 24) | `frontend` |
| P-9 | 진행 틱은 라이브 영역에 읽히지 않는다. 상태 전이와 25% 단위만 | `G-INTER-DL11`, brief §6.9-4 | `frontend`(`stores/jobs.test.ts` 25% 틱, 행 이름과 같은 단위) |
| P-10 | 코어 이벤트 250ms 간격, 화면 갱신은 프레임당 최대 1회 | `G-LAUNCH-R7` | `rust`(`Meter`), `frontend`(폭주 테스트) |
| P-11 | Dock·작업 표시줄 진행은 배치 합계로 초당 1회 이하. 규칙은 `platform.md`(README D29) | g-shell §5.2 | `tauri` |

### 3.2 작업 행의 진행 영역

```
행 안쪽(열 안쪽 760에서 행 좌우 패딩 16을 뺀 728)
┌─ 1줄 ─────────────────────────────────────────────────────────────────┐ 16~32
│ 금요 저녁 방송 - 신작 게임 첫 플레이 (2부) [일반 VOD]              1080p │   제목 body 13(2줄까지, 끝 말줄임) · 배지 18은 제목 뒤 · 화질 muted tabular
├─ 2줄 ───────────────────────────────────────────── 12 ──┬────────────┤  6(막대) / 16(행간)
│ ████████████████████████████░░░░░░░░░░░░░░░░░░░░░░░░░░  │        58% │   막대 `--progress-h` 6 · 퍼센트 칸 `--pct-w` 40, 오른쪽 정렬
├─ 3줄 ─────────────────────────────────────────────────────────────────┤ 16
│ 받는 중 · 2.3GB / 4.0GB · 12.4MB/s · 약 2분 남음                        │   상태 줄(명사형 조각) muted tabular 말줄임
├─ 4줄(있을 때만) ───────────────────────────────────────────────────────┤ 20
│ 같은 이름의 파일이 이미 있어요.                                           │   본문 줄(해요체 한 문장) `--leading-read
├─ 5줄 ─────────────────────────────────────────────────────────────────┤ 24
│                                            [일시정지]  8  [취소]  8  [⋯]│   동작 24 버튼, 사이 `--gap-sibling` 8, 끝자리 보정
└───────────────────────────────────────────────────────────────────────┘
행 세로(1줄 제목·막대·상태·동작): 패딩 12 + 16 + 4 + 16(막대 줄 = 퍼센트 행간) + 4 + 16 + 4 + 24 + 패딩 12 = 108. 제목 2줄 +16, 본문 줄 +20. 막대 없는 완료 행 88
```

줄 순서는 제목 줄 → 메타 줄 → 막대 줄(막대 + 퍼센트 칸) → 상태 줄 → 본문 줄 → 동작 줄로 고정이고 없는 줄은 건너뛸 뿐이다. 작업마다 막대는 하나, 퍼센트는 막대 오른쪽 고정 폭 칸(`--pct-w`)에만 있고(값 = `aria-valuenow` 정수 + "%", 총량을 모르면 빈 칸·폭 유지) 상태 줄에 되풀이하지 않는다(UI 개편 DC-51, 구현 중 변경 35). 상태 줄은 **명사형 조각**만, 사건 설명은 **본문 줄**(해요체 한 문장)이다(`content.md` §3.1-2). 동작 줄은 상태 줄 아래 자기 줄이라 폭이 좁아도 접히지 않고, 제목은 2줄까지(`-webkit-line-clamp: 2`) 보여 끝에서 갈리는 "1부/2부"를 구별한다(`G-INPUT-IN2`). 문구는 키로 가리키고 값은 `content.md` §15.1이다. 구간 작업은 1줄 화질 칸이 `1080p · 0:10:00~0:20:00`(끝을 모르면 `1080p · 0:10:00~`)이고 deck 함수 `qualityText`가 잇는다.

| 상태 | 막대(`state`) | 퍼센트 | 상태 줄 키 | 본문 줄 키 | 동작(왼쪽부터) |
|---|---|---|---|---|---|
| 받는 중(일반 VOD·클립) | `active` | 있음 | `job.running`(받는 중 · {received} / {total} · {speed} · {remaining}) | — | [일시정지] [취소] [⋯] |
| 받는 중(빠른 다시보기) | `active` | 있음 | `job.runningSegmented`(… · 조각 {done}/{total} · …) | — | 같음 |
| 준비 중(`resolving`) | `value: null` | 숨김 | `job.status.resolving`(준비 중) | — | [취소] [⋯] |
| 주소 재취득(`reresolving`) | `waiting` | 유지 | `job.phase.reresolving`(주소를 새로 받는 중 · {received} / {total}) | — | [일시정지] [취소] [⋯] |
| 연결 대기(`waitingNetwork`) | `waiting` | 유지 | `job.status.waitingNetwork`(연결 대기 중 · {elapsed} · {received} 받음, `{elapsed}`는 `formatElapsed`가 `2분째`처럼 `째`까지 만든다) | `job.waitingNetwork.body` | [일시정지] [취소] [⋯] |
| 이어받은 직후 `RECOVERY_NOTICE_MS` | `active` | 있음 | 끝에 `job.resumedFrom`(· {size}부터 이어받음) | — | 같음 |
| 회복 직후(1분 넘긴 단절) | `active` | 있음 | 그대로 | `job.recovered.body` | 같음 |
| 마무리 중(`finalizing`) | 마지막 값 유지 | 마지막 값 | `job.status.finalizing`(마무리 중) | — | [⋯] |
| 대기 | 없음 | 없음 | `job.queued`(대기 중 · 앞에 {n}개) / `job.queuedNext`(대기 중 · 곧 시작) | — | [취소] [⋯] |
| 일시정지하는 중 | 마지막 값 | 유지 | `job.pausing`(일시정지하는 중) | — | [⋯] |
| 일시정지(사용자·앱 종료 모두) | `paused` | 유지 | `job.paused`(일시정지됨 · {received} 받음) | — | [이어받기] [취소] [⋯] |
| 실패(이어받기 가능) | `failed` | 유지 | 오류 제목(§10.3) | 오류 본문 | [이어받기] [폴더에서 보기] [⋯] |
| 실패(처음부터) | `failed`(막대 있으면) | 유지 | 오류 제목 | 오류 본문 | [처음부터 다시 받기] [⋯] |
| 완료 | 없음 | 없음 | ✓ + `job.completed`(완료 · {size} · {time}) | — | [열기] [Finder에서 보기 / 폴더에서 보기] [⋯] |
| 완료 · 생방송 | 없음 | 없음 | ✓ + `job.completed`(놓친 조각이 있으면 끝에 ` · ` + `job.live.gaps`) | 끝난 이유 하나: `job.live.end.ended.body` / `job.live.end.stopped.body` / `job.live.end.restarted.body` / `job.live.end.other.body`(옛 기록은 —) | [열기] [Finder에서 보기 / 폴더에서 보기] (재시작이면 + `action.recordAgain`) [⋯] |
| 완료 · 파일 없음 | 없음 | 없음 | ⚠ + `job.completedMissing`(완료 · 파일 없음) | `job.completedMissing.body` | [폴더에서 보기] [처음부터 다시 받기] [⋯] |
| 건너뜀 | 없음 | 없음 | `job.status.skipped`(받지 않음) | `job.skipped.body` | [열기] [덮어쓰고 받기…] [⋯] |
| 멈춘 지 `STALE_DAYS` 넘음 | 그대로 | 유지 | 그대로 | `job.stale.body`({days}일 전에 멈췄어요. 디스크에 {size} 남아 있어요.) | 그대로 |

- 막대의 색·줄무늬·forced-colors 매핑은 `components.md` §2.20이 원천이다(연결 대기·주소 재취득은 `--accent` 줄무늬 정지, 일시정지 `--border-strong`, 실패 `--danger`).
- 색 세 겹: 막대 색 + 상태 아이콘 + 글자. 상태 레일은 없다(ADR-0003, judgment §2.2 "레일 폐기", `A-VIS-20`).
- 작업 항목의 [취소]는 라벨이 늘 `common.cancel`이다. `.part`가 있어 확인 창(D2)을 열면 `tone=danger`, 없어 즉시 실행이면 `neutral`로만 갈린다(말줄임은 붙이지 않는다, `content.md` §5.2).
- `[⋯]` 메뉴: 제목 전체 보기(인라인 펼침, 제목이 잘렸을 때) · 주소 복사(항상) · 처음부터 다시 받기(`.part` 있을 때) · 자세히(실패) · 문제 보고용 정보 복사(실패) · 목록에서 지우기(종료 상태). 아이콘 은유는 foundations §9.1.
- 완료 동작 순서는 README D39([열기] 다음 [폴더에서 보기]). `G-HANDOFF-H1`의 반대 순서는 README가 대체했다(§17-7).

근거: `app.md` §8.5·§8.11(상태 어휘의 원형), judgment §2.2-4(B의 상태 어휘: 건너뜀·원본 바뀜 — 해요체 조각은 `content.md` §3.1-2가 두 층으로 나눴다), README D40(연결 대기), `G-POWER-R11`, `G-REPEAT-R3`·`G-REPEAT-R5`(파일 없음·30일), `A-FEAT-G4`(선두 아이콘 일부만 → 완료·실패·경고에만 아이콘, 나머지는 글자만으로 충분: 색을 쓰지 않기 때문). 강제: `frontend`(`jobs.ts` 상태 → 조각·버튼 표 테스트, 상태마다 한 행), `design-copy`(상태 조각은 명사형, 숫자+단위는 format 함수), `design-gallery`(상태 전부를 `/__gallery`에 그린다. 고정 데이터에 앞 40자가 같고 끝만 다른 제목 둘), `R1`.

---
## 4. 확인과 되돌리기

되돌릴 수 있으면 확인하지 않고 즉시 실행한 뒤 되돌리기를 준다. 되돌릴 수 없는 것만 확인한다(NN/g 확인 대화상자, `G-INTER-CF1`, `E-KO-B1`; brief §6.9-8).

| 동작 | 가역성 | 수단 | 비고 |
|---|---|---|---|
| 완료·건너뜀 항목 목록에서 지우기(파일은 그대로) | 가역 | 즉시 + 토스트 `toast.removed`(‘{제목}’ 항목을 목록에서 지웠어요) [되돌리기], 이어 지우면 한 장으로 합쳐 `toast.removedMany` | 지연 삭제: 토스트가 보이는 동안은 숨기기만 하고 **토스트가 닫힐 때**([×]·Esc·비움) 합친 항목마다 `remove_job`을 부른다(`G-INTER-CF6`, ADR-0076). `G-REPEAT-R1`·`G-REPEAT-D8` |
| 완료 항목 일괄 지우기 | 가역 | 같음(`toast.removedMany`, 개수 포함) | 확인 창 없음. 도움말 `list.clearFinished.help` |
| 편집자 빼기(설정 › 계정) | 가역 | 즉시 숨김 + 토스트 [되돌리기], 보이는 동안 또 빼면 한 장으로 합쳐 `toast.editorRemovedMany` | 지연 회수: 빼기마다 제 6초가 다 되면(또는 [×]·비움으로 장이 닫히면) `editors_remove`. 합친 장의 [되돌리기]는 아직 확정되지 않은 빼기를 모두 되돌린다. 시작한 계정에 묶인다(계정이 바뀌면 보내지 않는다) |
| 대기 항목 취소 | 가역(다시 넣을 수 있음) | 즉시, 토스트 없음, 라벨 [취소](`neutral`) | `.part`가 없다 |
| 받는 중·일시정지 항목 취소(`.part` 있음) | **비가역**(`.part` 폐기) | 대화상자 D2(§5.2), 라벨 [취소] | 크기와 무관하다(편집 전 512 MiB 미만 즉시 실행은 폐기 — 오누름이 손실로 직결된다, `app.md` 구현 중 변경 67 (나)) |
| 같은 이름 파일 덮어쓰기(건너뜀 행 [덮어쓰고 받기…], 카드 라디오 "덮어쓰기" 뒤 [받기]) | **비가역**(기존 파일 삭제) | 대화상자 D7 | 앱은 사용자의 영상을 지우지 않는다는 원칙의 유일한 예외라 확인한다 |
| 설정 변경 | 가역 | 즉시 저장, 확인 없음 | 쿠키와 파일 이름 규칙만 [저장] 버튼(`A-DRIFT-K14`). 파일 이름 규칙은 [저장]을 누를 때 검증하고, [기본값으로]는 확인 없이 즉시 저장한다(가역) |
| 쿠키 지우기 | 재입력으로 복구 | 즉시 + 인라인 "저장된 값 없음" | 확인 없음 |
| 로그아웃 | 재로그인으로 복구 | 대화상자 D4(받는 중인 다운로드의 운명을 말해야 해서) | README D36 "로그아웃도 같은 규칙" |
| 녹화 마치기(생방송, 받은 것 있음) | **비가역**(이어 붙일 수 없다)이지만 **저장**(지우는 것 없음) | 대화상자 D8(§5.2), 라벨 [녹화 마치기] | 실행 쪽은 `neutral`: `danger`는 지우는 D2·D7에만 둔다(ADR-0031). 받은 것이 0이면 확인 없이 바로 마친다 |
| 앱 닫기(받는 중) | 일시정지로 보존(생방송은 받은 만큼 저장하고 마침) | 대화상자 D1 | — |
| 업데이트 설치(받는 중) | 일시정지로 보존(생방송은 받은 만큼 저장하고 마침) | 대화상자 D5 | §12 |
| 차단(Worker, 예전의 허가 빼기) | 비가역(세션 끊김) | 확인 **페이지** | README D54 2단, `web.md` §7.3 |
| 완성 파일 삭제 | — | **앱에 두지 않는다** | 앱은 사용자의 영상을 지우지 않는다(`G-REPEAT-R7`) |

규칙:
- "다시 묻지 않기"는 두지 않는다. 확인이 남은 것은 모두 비가역이라 허용 대상이 아니다(`G-INTER-CF5`). 단어 입력 확인도 쓰지 않는다(`G-INTER-CF7`).
- 되돌리기 토스트의 [되돌리기]는 같은 동작을 다른 곳에서도 할 수 있어야 한다. 지운 항목이 돌아올 곳은 목록이고 다른 경로는 창 단축키 Mod+Z(가장 최근에 올린 되돌리기 토스트, D70)뿐이므로, 되돌리기 토스트는 입력 방식과 상관없이 닫을 때까지 남고(편집자 빼기는 6초, ADR-0076) 토스트가 사는 동안은 지연 삭제로 **구조적으로** 복구를 보장한다(`G-INTER-NT7`·`G-INTER-CF6`). 되돌리기 토스트는 대기열에서 교체되지 않는다(`components.md` §2.13).

강제: `frontend`(지연 삭제 테스트: 토스트가 살아 있는 동안 [되돌리기] → 항목 복귀, 닫히면 `remove_job` 호출, 둘째 지우기 토스트가 와도 첫 삭제가 먼저 확정되지 않음, 키보드로 지운 작업 목록 토스트는 `TOAST_MS`가 지나도 확정되지 않고 Mod+Z가 가장 최근 것부터 되돌림, 키보드로 뺀 편집자는 `TOAST_MS` 뒤 확정, D1 [닫기]는 지연 삭제 요청이 끝나기 전(상한 `QUIT_FLUSH_MS`) `quit`하지 않음; `.part` > 0이면 취소가 Dialog를 연다), `rust`(`clear_finished` 전후 파일 존재), `R6`(확인 흐름을 바꾸면 이 표와 대조).

---
## 5. 대화상자

### 5.1 버튼 규칙(D36)

| 규칙 | 값 | 근거 |
|---|---|---|
| 자리 | 버튼 줄은 오른쪽 정렬. **오른쪽 끝 = 안전한 쪽 = 채움(`primary`) = Enter = 기본 포커스**. 그 왼쪽에 실행 쪽 하나 | README D36(사용자 결정 3), HIG 기본 trailing(`E-APPLE-22`), NN/g "위험한 쪽을 기본으로 두지 않는다" |
| 안전한 쪽의 정의 | **대화상자를 연 뒤 아무것도 하지 않은 것과 같은 결과**(현 상태 유지). 보조 규칙 없음 — D3 가져오기도 [나중에]가 오른쪽이다 | README D36. 편집 전 "둘 다 안전하면 연 목적" 보조 규칙은 D3·D5에서 문서마다 다른 답을 냈다(§17-8) |
| 실행 쪽 | 왼쪽. 되돌릴 수 없고 무언가를 지우면 `secondary tone=danger`(빨간 글자 테두리, 버튼 줄 **왼쪽 끝**으로 띄움), 그 밖(되돌릴 수 있거나, 되돌릴 수 없어도 지우지 않으면, ADR-0031)은 `secondary neutral`(채움 옆, gap 8) | HIG 파괴적 동작에 Primary 금지(`E-APPLE-21`), README P2, 오누름 거리 |
| 개수 | 2개 | 8종 모두 2개. 3개는 새 패턴(ADR) |
| 라벨 | 결과를 말하는 동사. "예/아니오/확인" 금지. 안전 쪽은 상태를 이어 가는 말(계속 받기·그대로 두기·나중에·로그인 유지), 다른 창을 여는 버튼은 말줄임(…) | `content.md` §5.3(라벨 표의 원천), README D45 |
| Esc | **닫기**(`onclose`). 어떤 버튼도 실행하지 않는다 = 안전한 쪽과 같은 결과 | HIG(취소 대체 수단 Esc, `E-APPLE-22`), `A-DRIFT-K15` |
| 채움 개수 | 포커스할 수 있는 층마다 하나. 대화상자가 열리면 뒤(`inert`)의 [받기]는 셈에서 빠진다 | README P3 |
| OS 분기 | 없다. Windows 관례 [미확인] | README D2·D36 |

강제: `frontend`(Dialog 테스트, `components.md` §2.10: 채움 1개·DOM 마지막·열리면 포커스가 오른쪽·Enter → 오른쪽·Esc → `onclose`만·`tone=danger`면 왼쪽 끝·8종 표의 오른쪽 키 = 호출부 `primary`), `design-gallery`(대화상자 8종 스냅, v1.1인 D6은 뺀다), `R6`, D62 확인 과업 V2·V3.

### 5.2 대화상자 8종

제목·본문·라벨의 **값**은 `content.md` §5.3 표가 소유한다. 이 표는 어느 상황에 어느 대화상자가 뜨고 왼쪽 버튼이 어떤 종류인지만 정한다.

| ID | 언제 | 왼쪽(실행) | 오른쪽(안전·채움·Enter) | 키(`content.md` §15.1) |
|---|---|---|---|---|
| D1 창 닫기 | 받는 중인 영상이 있을 때 창 닫기·⌘Q | `neutral`(일시정지로 보존) | 계속 받기 | `dialog.close.*` |
| D2 받기 취소 | `.part`가 있는 항목의 [취소] | **`danger`**(받다 만 파일 삭제) | 계속 받기(받는 중) / 그대로 두기(일시정지 중) | `dialog.cancel.*` |
| D3 이전 설정 | 로그인 뒤 홈 첫 진입에 예전 설정을 찾았을 때 | `neutral`(가져오기) | 나중에 | `dialog.legacy.*` |
| D4 로그아웃 | [로그아웃…] | `neutral`(재로그인으로 복구) | 로그인 유지 | `dialog.logout.*` |
| D5 업데이트 재시작 | [지금 업데이트] 뒤 받는 작업이 있을 때 | `neutral`(일시정지로 보존) | 나중에 | `dialog.update.*` |
| D6 데이터 요금 연결(v1.1) | `METERED_CONFIRM_BYTES` 넘는 작업 추가 | `neutral`(그래도 받기) | 받지 않기 | `dialog.metered.*` |
| D7 덮어쓰기 | 건너뜀 행 [덮어쓰고 받기…], 카드 "덮어쓰기" 선택 뒤 [받기] | **`danger`**(기존 파일 삭제) | 그대로 두기 | `dialog.overwrite.*` |
| D8 녹화 마치기 | 받은 것이 있는 생방송 행의 [녹화 마치기] | `neutral`(비가역이지만 받은 만큼 저장, 지우는 것 없음) | 계속 받기 | `dialog.stopLive.*` |

- D5에서 [나중에]가 채움인 것은 `A-FEAT` P0(4)의 "업데이트의 나중에가 primary"를 결함으로 본 시각과 다르다. 그 감사는 **기준 없음**을 지적한 것이고, D36은 기준을 "아무것도 하지 않은 것과 같은 결과"로 정했다(§17-8). 비기술 사용자가 Enter를 눌러도 받던 영상이 멈추지 않는다.
- 편집 전 초안의 "보고 미리보기" 대화상자는 없앴다. [문제 보고용 정보 복사]는 바로 복사하고 라벨이 "복사했어요"로 바뀐다(README D37). 복사되는 내용에 비밀이 없다는 문장은 랜딩 "막히면" 절과 도움말에 있다(`content.md` §11).
- 로그인 화면이 열린 동안 D3·D5는 뜨지 않는다(`worker.md` 구현 중 변경 62 (가)). D3는 로그인 뒤 홈 첫 진입에 뜬다[잠정: 순서는 적용 PR에서 확인].
- 모달은 한 번에 하나(HIG modality, `E-APPLE-23`). 열린 상태에서 다른 모달 요청은 대기열에 넣는다.

### 5.3 모양과 동작

```
scrim(`--scrim`, `--z-dialog` 50) 위, 창 가운데
┌──────────────────────────── 440 (`--dialog-w) ────────────────────────────┐
│ 20                                                                       20 │
│   ‘금요 저녁 방송 - 신작 게임 첫 플레이 (2부)’ 받기를 취소할까요?             │  title 15/20 600, 두 줄까지(외부 문자열은 clipGraphemes)
│   12                                                                        │
│   2.3GB까지 받았어요. 취소하면 받다 만 파일이 지워지고 되돌릴 수 없어요.        │  body 13, `--leading-read 20
│   20                                                                        │
│   [취소하고 지우기]                                     [   계속 받기   ]   │  28 버튼. danger는 왼쪽 끝(margin-inline-end: auto), 채움은 오른쪽 끝
│ 20                                                                          │
└─────────────────────────────────────────────────────────────────────────────┘
```

| 항목 | 값 | 근거 |
|---|---|---|
| 폭·높이 | `--dialog-w` 440, `max-width`·`max-height` = `calc(100% - 2 * var(--edge))`, 넘치면 본문만 스크롤 | foundations §5.2 [취향], `components.md` §2.10 |
| 면 | `--raised` + `--shadow-dialog`, `--radius-overlay` 12, 패딩 `--space-20`. 다크는 그림자 토큰 안의 안쪽 1px 선 | foundations §6.3·§6.4 |
| 글자 | 제목 title 15/20 600(2줄 이하, `E-APPLE-22`), 본문 body 13 `--leading-read` 20, 제목↔본문 `--space-12`, 본문↔버튼 `--space-20`, 버튼 사이 `--gap-sibling` 8 | foundations §3.2·§4 |
| 요소 | `div role="dialog"` + 뒤의 `main` `inert`(네이티브 `<dialog>`는 [잠정] 보류, `components.md` §2.10) | brief §6.1-9, `E-KO-B3` |
| 열기 모션 | scrim opacity + 상자 `scale(.98→1)` `--motion-slow` 300 `--ease-out`. 닫기 `--motion-base` 200 `--ease-in`. reduce: 1ms(opacity만) | foundations §7.1 |
| 포커스 | 열릴 때 **늘** 오른쪽 채움 버튼에 프로그램 포커스. 링은 `:focus-visible` 휴리스틱(포인터로 열면 안 보이고 키보드로 열면 보인다). Enter는 포커스된 버튼을 누른다(Tab으로 왼쪽에 옮기면 왼쪽). 닫으면 열었던 요소로 복귀. 안에 가둔다 | `A-VIS-26`(마우스로 연 대화상자에 autofocus 링), brief §6.7-1·2, `G-INTER-FC2` |
| scrim 클릭 | 닫지 않는다 | `A-DRIFT-K15` |
| 대상 이름 | 제목에 ‘’(U+2018/2019)로 감싸 넣고, 변수 뒤에 조사가 오지 않게 쓴다 | README D46 |

강제: `frontend`(Dialog 테스트), `design-lint`(`translate(-50%` 금지), `design-gallery`(forced-colors에서 `2px solid CanvasText` 테두리, 320×231에서 버튼 줄 보임).

---
## 6. 폼과 검증

### 6.1 검증 시점

| 규칙 | 값 | 근거 | 강제 |
|---|---|---|---|
| 언제 | 제출(Enter·[불러오기])·붙여넣기·드롭 때 **한 번만**. 타이핑 중·blur에는 하지 않는다 | NN/g forms(g-ime §6.4), brief §6.7-5 | `frontend`(타이핑 중 오류 없음) |
| 어디 | 오류를 일으킨 컨트롤 **바로 아래** 인라인(`Notice form=inline tone=danger`, `role="alert"`), 컨트롤에 `aria-invalid="true"` + `aria-describedby` | NN/g(원인 가까이), `A-FEAT-F5`(오류 위치 6종 → 하나) | `frontend`, `design-gallery`(axe) |
| 입력 보존 | 오류 뒤 입력을 지우지 않는다. 다시 붙여넣기 쉽게 전체 선택(`select()`)하되 IME 조합이 끝난 뒤에만 | C6, `G-IME-R3` | `frontend`(조합 중 `select()` 미호출) |
| 오류 테두리 | `aria-invalid`면 `--danger-ink` 1px. hover가 덮지 않는다. **forced에서는 굵기로 가른다**: 오류 2px CanvasText(테두리 2px + 안쪽 여백 −1px 보정, 안쪽 글자 자리 ±0.5px) · 보통 1px CanvasText · 꺼짐 1px GrayText. 그림자는 forced에서 none이라 쓰지 않고, outline으로 그리지 않는다(포커스 링과 겹친다 — 포커스된 오류 칸은 2px 테두리와 2px offset 링이 둘 다 보인다). 오류 글은 칸 아랫변에서 `--space-8` 안에서 시작한다(DC-18 ①, UI 개편 M4b) | `A-PRIM-T1`(hover가 invalid를 덮던 특이도 버그), README D21, DC-18(rb-A-64 forced 그림자 none) | `frontend`(hover + invalid → danger 테두리 유지), `design-gallery`, e2e-web `field-errors.spec.ts`(T18.5), 하네스 `state/same` |
| 필수 표시 | 없다: 선택 칸이 섞인 양식이 없다. 꼭 채워야 하는 쿠키 두 칸은 `aria-required="true"`만(네이티브 `required`·라벨 `*` 없음). 선택 칸이 섞이는 양식이 생기면 라벨 `*`(DC-18 ②) | DC-18 | `frontend`(`required.test.ts` 정적 검사, T18.3) |
| 입력칸 속성 | `type="text" autocomplete="off" spellcheck="false" autocorrect="off" autocapitalize="off"`. `type="url"` 금지 | `G-IME-R10` | `frontend`(TextField 속성 단언) |
| Enter | 텍스트 입력의 Enter는 `<form>` 제출에 맡긴다. 입력칸에 직접 Enter keydown을 달지 않는다 | 같은 문서 R3·R5(IME 옛 순서) | `design-lint`(입력칸 `onkeydown`에서 `Enter` 분기 금지 grep) |
| 설정 저장 | 즉시 저장. 쿠키와 파일 이름 규칙만 [저장](파일 이름 규칙은 입력 중 오류가 없고 [저장] 때 inline 오류) | K14, `app.md` §8.7·구현 중 변경 95 | `frontend` |

### 6.2 폼 행(FieldRow)

영상 카드와 설정 화면의 "라벨 · 값 · 동작" 행은 한 패턴이다. 색 역할이 화면마다 반대였던 결함(`A-FEAT-E2`)을 하나로 고정한다.

| 요소 | 값 | 근거 |
|---|---|---|
| 라벨 | body 13 400 `--fg`. 카드 폼은 모든 폭에서 라벨이 컨트롤 위, 라벨 아래 `--space-8`(`components.md` §2.26 FieldRow, ADR-0051. 예전 왼쪽 라벨 열 `--label-w`는 폐지), 설정 행은 행의 주 텍스트이고 컨트롤은 오른쪽 끝(SettingsRow) | macOS 시스템 설정·`NSGridView` 폼: 라벨은 label color, 값은 secondary(`E-APPLE-11` 구조). README P1 |
| 값(현재 설정값·경로) | body 13 `--fg-muted`, 경로는 `.selectable` + 가운데 말줄임(`platform.md`) | 같음. `A-FEAT-E2` 해소(§17-5) |
| 편집 중인 값 | 입력칸 안 `--fg`(컨트롤이 소유) | — |
| 도움말 | caption 12/16 `--fg-muted`, 라벨 아래 `--space-4`. 12px 단독으로 의미를 전하지 않는다(라벨이 뜻을 가진다) | foundations §3.2 |
| 라벨↔컨트롤 | 카드 폼 라벨 아래 `--space-8`(DC-21 21-1), 설정 행 `--gap-sibling` | rb-A-105(Fluent·웹 폼 위 라벨), ADR-0051 |
| 행 높이 | 최소 `--row-h` 36, 상하 패딩 `--space-6`, 좌우 `--space-12`(글자 쪽)·`--space-8`(아이콘 버튼 쪽) | foundations §4·§5.1 |
| 폼 행 사이 | `--space-12` | foundations §4 |
| 동작 | 오른쪽 끝, `--control-h-sm` 24 또는 `--control-h` 28, 형제 사이 `--gap-sibling` 8 | foundations §5.1 |
| 접힘(좁은 레이아웃) | 라벨 열이 컨트롤 위로 올라간다(1열). 동작은 다음 줄 오른쪽. 라디오 행·입력칸의 면은 값 열 x에서 시작한다(라벨 거터 침범 없음) | foundations §8 분기 600 + `x-large` 두 블록 [잠정] |

강제: `frontend`(FieldRow 하나만 사용, 라벨·값 색 클래스 단언), `design-gallery`(x-large·320 폭에서 1열 리플로우), `R1`.

### 6.3 선택 컨트롤

| 컨트롤 | 언제 | 근거 |
|---|---|---|
| 라디오 행(`RadioGroup`, 네이티브 `<input type=radio class=sr-only>` + 그린 점) | 2~5개 중 하나(화질, Linux 모양 3개, 글자 크기 3개). 선택 행은 `--accent-soft` 면, 점 `--accent-ink` + 안쪽 고리 `--surface`. 가장 높은 화질 행에 꼬리표 `quality.best` | HIG 라디오 2~5(`E-APPLE-25`), judgment §2.3-4(C의 꼬리표), `components.md` §2.7 |
| 팝업(`Select`) | 숫자 선택(동시 수·조각 수). 5개 넘으면 팝업 | HIG(`E-APPLE-25`) |
| 스위치(`Switch`) | 켬·끔 하나(자동 이어받기, 잠자기 방지, 쿠키 사용) | AppKit 스위치 54×24(`E-APPLE-19`) |
| 세그먼트 | **쓰지 않는다.** Linux 모양·글자 크기는 RadioGroup(2~5개 규칙 안) | 새 컴포넌트를 만들지 않는다(governance §5) |
| `accent-color` | 쓰지 않는다(하한 밖). 점은 직접 그린다 | foundations §11, `A-FEAT-D6` |

강제: `design-lint` DL10(`accent-color` 금지), `frontend`.
### 6.4 비활성 컨트롤

비활성 버튼은 사유가 있으면 보인다(`aria-disabled` + `aria-describedby`로 이유 문장 연결, 포커스는 간다). 사유 없는 비활성은 두지 않고 숨긴다([완료 항목 지우기]는 완료가 0개면 **숨김**, `A-VIS-29`). 비활성 색은 `--fg-disabled` 전용(opacity 금지). 막힘(`aria-disabled`)과 꺼짐(`disabled`)은 같은 모양이고, 고대비에서는 글자뿐 아니라 경계(테두리·윤곽, 꺼진 묶음의 선택 라디오 포함)도 `GrayText`다. 이유 문장은 조작 가까이(세로 `--space-8` 이하 또는 같은 줄) 본문 크기 `--fg`로 두고, 묶음 전체의 이유는 묶음 바로 다음 형제로 두어 읽기 순서가 조작 → 이유가 되게 한다(구간 편집 대체 경로: `rangeEditor.uncoupled.body`가 조작 줄 다음 형제, 안내 줄에서는 뺀다). 근거: brief §6.9-9, README D21, `A-VIS-08`·`A-VIS-29`, DC-13. 강제: `frontend`(비활성 버튼에 `aria-describedby` 또는 미렌더, `disabledReason.test.ts`), `design-lint`(opacity 비활성 금지), 검증 하네스 `state/disabled-pair`·`state/disabled-boundary`.

### 6.5 영상 카드의 폼

| 행 | 내용 | 규칙 |
|---|---|---|
| 화질 | 라디오 행 3~5개: `1080p` `60fps` … `약 7.8GB`. 꼬리표는 늘 가장 높은 화질 행. 기본 선택 = 마지막에 고른 화질이 이 영상에 있으면 그 행, 없으면 가장 높은 화질(기억된 낮은 화질이 조용히 기본이 되지만 꼬리표가 더 좋은 행을 가리킨다 [잠정] — D62 UT4에서 "가장 높은 화질"을 찾는지 본다). **오디오만 행**(`quality.audioOnly`)은 일반 VOD에 서버 오디오 트랙이 있을 때만 맨 끝에 오는 행 하나다: 크기(`약 57.6MB`)만 있고 fps·꼬리표 `quality.best`는 없으며(꼬리표 후보와 행 수 세기에서 빠진다), 기본 선택이 되지 않고 "마지막 화질"로 기억하지 않는다(한 번 골랐다고 모든 영상이 오디오로 시작하면 안 된다). 고르면 파일 이름 행의 확장자 라벨이 `.m4a`가 된다. 클립·빠른 다시보기·생방송 카드에는 그리지 않는다 | `G-REPEAT-R6`, `components.md` §2.7, `docs/design/features/audio-only.md` §6 |
| 구간(빠른 다시보기만) | **구간 줄 하나**(`RangeSummary`, 메타 줄과 화질 사이, D67): FieldRow `range.label` "구간" + 값 글자(확정값이 없으면 "전체", 있으면 "0:10:00~0:40:00 · 길이 0:30:00", 끝을 모르면 "0:10:00~") + [구간 편집…](secondary sm, 다른 화면을 여는 단추라 말줄임) + 구간이 있을 때만 [구간 지우기](secondary sm). 구간은 창 전체 **구간 편집 화면**(`RangeEditor`, components §2.31)에서 고른다. 칸은 카드마다 "전체"로 시작하고(확정값 `applied` = null), 검사 열쇠·요청·화질 크기·저장될 이름은 확정값 하나만 읽는다. [구간 지우기]는 확정값을 곧바로 지우고 포커스를 [구간 편집…]으로 옮긴다. 받기 요청 중에는 두 단추를 막는다. 일반 VOD·클립에는 지금처럼 "미리보기" 섹션(WatchPanel)이 있다. 생방송, 소유 판정이 `notOwn`·`unknown`인 카드에는 구간 줄이 없다 | `docs/design/features/range-editor.md` RE5, `range.md` §5, decisions R3, `preview-ux2.md` PS15 |
| 저장 폴더 | 값(경로, muted, selectable) + [변경…] | 바꾸면 설정의 기본 폴더도 바뀐다(`app.md` §8.3) |
| 파일 이름 | 입력칸(`--fg`) + ".mp4" 라벨(오디오만 행을 고르면 ".m4a") + [원래 이름으로](ghost sm, `filename.reset` — "되돌리기"는 목록 지우기 토스트의 말이라 쓰지 않는다, W1). 150ms 디바운스로 `check_output`. 최종 이름이 입력과 다를 때(잘림·정리·구간 접미사) 아래 `filename.willSaveAs`(caption muted). 이름이 비면(공백만 포함) 같은 자리에 `filename.empty.help`(caption muted)이고 [받기] 비활성 + 사유(§6.4, 오류 표시 없음 §6.1) | `app.md` §8.3. 한글을 치는 칸이라 Enter에 동작을 달지 않고 Mod+Enter도 IME 가드(§8) |
| 카드 안 경고 | 해당 행 **아래** `Notice variant=inline`: 같은 이름 파일(warning + 라디오 `conflict.number`/`conflict.overwrite`, 덮어쓰기를 고르면 [받기]가 D7을 연다), 받다 만 파일(neutral `conflict.partial.*` + [처음부터 다시 받기]), 조건(화질·구간)이 다른 `.part`(warning `conflict.partialOther` + 라디오 `conflict.number`(기본, 원 `.part`를 두고 `freeFileName`으로 받는다)/`action.restartFresh`(고르면 보충 문장 `dialog.overwrite.body`, 그 이름 그대로 `restart = false`라 코어가 지우고 새로 받는다). 같은 이름 파일이 함께 있으면 라디오 없이 안내만이고 이름은 그쪽 선택이 정한다. 번호 이름이 없으면 번호 쪽은 막힘 `conflict.noFreeName.body`. UI 개편 DC-17, app.md 구현 중 변경 158), 받다 만 녹화(neutral `conflict.partialRecording.*`, 버튼 없음. 늘 번호 이름 `freeFileName`으로 받고 `restart = false`, `onExisting = skip`이며 그때는 같은 이름 파일 안내·라디오를 띄우지 않고 "처음부터"·"이어받기"도 없다. 빈 번호 이름이 없으면 [받기] 비활성 + 사유 `conflict.noFreeName.body`(녹화 안내 본문 자리, 같은 이름 파일 + 번호 붙이기면 라디오 아래). 근거 `core.md` 61·`app.md` 78), 이미 목록에 있음(neutral `conflict.inQueue` + [목록에서 보기], [받기] 비활성 + 사유), 본인 영상 아님(danger `notOwnContent`, [받기] 비활성 + 사유), 종류 차단 B5(warning "지금 받을 수 없는 종류예요: {kind}", [받기] 비활성). 본인 영상 아님(danger)은 둘째 문장(편집자 안내)·두 채널 행·caption `account.lastSeen`·Notice 안 [다시 불러오기] 하나(바닥 [닫기]와 겹치는 [닫기]는 없다). 맡은 채널 영상은 경고 없이 메타 조각 `delegated.title`만 | `app.md` §6.4, README D41, `G-OUTAGE-R12` |
| 바닥 | [닫기](secondary) [받기](primary, 층의 유일한 채움) + 단추 밖 바로 뒤 보조 힌트 ⌘↩(같은 줄에 들어갈 때만, DC-08 ③). `position: sticky; bottom: 0`(카드가 길어도 보인다, foundations §8) | README D42(불러오기는 테두리), `A-FEAT-D11` |

---

**카드 UI 개편 M7(app.md 구현 중 변경 157)**: 충돌은 카드 안 라디오(기본은 아무것도 지우지 않는 쪽, 주 단추는 늘 [받기], ADR-0061). 바닥 줄은 [취소] 다음 [받기]이고 머리 ✕와 함께 어떤 막힘에서도 켜진다(ADR-0062). [받기]가 막히면 바닥 줄 시작 쪽에 이유 한 줄(ADR-0060). 소유권으로 막힌 카드는 소유권 알림을 메타 줄 바로 아래에 두고 받기 입력을 숨기지 않고 `disabled`로 둔다(게이트 거부도 같다, ADR-0063). 파일 이름 행은 저장될 이름(확장자까지) 줄과 이름이 바뀐 이유 줄(정리·절단마다)을 도움말로 보이고 [원래 이름으로] 자리를 늘 잡는다(components.md §2.26).

## 7. 붙여넣기 · 드롭 · 클립보드 제안

| 경로 | 동작 | 근거 |
|---|---|---|
| 직접 입력 | Enter 또는 [불러오기](secondary) | `app.md` §8.10 |
| 입력줄에 붙여넣기 | 입력칸이 비었거나 전체 선택이면 **곧바로 불러온다** | 같음 |
| 입력줄 밖 Mod+V | 입력줄에 넣고 곧바로 불러온다. 힌트 `url.pasteHint`("{paste}로 붙여넣으면 바로 불러와요", `{paste}`는 `platform.md` §6) | judgment §2.2-2(B의 힌트) |
| 드롭 | 창 어디든(툴바 포함). 드래그 중에는 종류(`text/uri-list`·`text/plain`, `Files` 없음)만 보고 `DropOverlay`(`components.md` §2.27, 반투명 막 + 안쪽 점선, ADR-0068)를 띄우고 `drop`에서 추출 | `G-IME-R8`, `app.md` 구현 중 변경 42 |
| 클립보드 제안 | 창이 **블러 뒤 첫 포커스**를 받을 때 Rust가 클립보드를 읽어 치지직 주소면 입력줄 아래 `Notice variant=inline tone=neutral icon=clipboard-paste`(`url.clipboard.title` + 주소 + [불러오기] secondary sm + [×]). macOS는 `accessBehavior == alwaysAllow`일 때만, 아니면 끔. 같은 값은 한 번만 | README D56, `G-IME-R6` |
| 최근 영상 [다시 열기] | 곧바로 불러온다 | `app.md` §8.10 |

클립보드 제안 띠는 창 포커스가 포인터 누름 동안 생기면 그 누름의 `pointerup`·`click` 처리가 끝난 뒤에 들어간다(누름과 뗌 사이에 끼어 뗀 자리가 바뀌지 않게). 키보드·Alt+Tab 포커스는 곧바로. 자리는 상태 칸 아래·최근 목록 위다(ADR-0023 보충, DC-31).

규칙:
1. **다섯 경로는 한 추출기를 거친다.** 앞뒤 글·줄바꿈·괄호·따옴표·끝 구두점·붙은 조사를 견디고, 판정은 코어 `parse_content_url`이 한다. 추출에 성공하면 입력칸을 정리된 주소로 바꾼다. 실패하면 "글에서 치지직 주소를 찾지 못했어요"(인라인, 입력 보존)(`G-IME-R1`·`G-IME-R2`). 강제: `rust`·`frontend`(같은 골든 JSON `testdata/synthetic/url-extract.json`).
2. **드롭은 가속기이고 유일한 경로가 아니다.** 안내 문구는 "끌어다 놓기"만 말하지 않는다(`G-INPUT-IN9`). 강제: `e2e-web`(드롭 없이 붙여넣기만으로 받기 완료).
3. 클립보드 읽기는 Rust command 안에서만 하고 웹뷰에 클립보드 글을 보내지 않는다. JS에 클립보드 플러그인 권한을 주지 않는다(같은 문서 R6·R7). 강제: `frontend`(capabilities 검사 "플러그인 권한 0개").

```
클립보드 제안(입력줄 아래, `Notice variant=inline tone=neutral`, 높이 `--row-h` 36)
┌────────────────────────────────────────────────────────────────────────┐
│ 📋 복사한 주소가 있어요 · https://chzzk.naver.com/video/1234567…  [불러오기] [×] │
└────────────────────────────────────────────────────────────────────────┘
  아이콘 `clipboard-paste` 20 muted · 주소 `.selectable` 말줄임 · [불러오기] secondary 24 · [×] 24 (`url.clipboard.title`)

드롭 오버레이: `components.md` §2.27(라벨 `url.dropHere` "여기에 놓으면 불러와요")
```

- 오버레이는 반투명 면으로 본문을 덮지 않는다(`A-FEAT-S4`: 명세 "바깥 내용은 그대로"와 88% 덮개의 차이 해소). 강제: `design-lint`·`design-gallery`(`components.md` §2.27).

---

## 8. 키보드와 단축키

비고 칸에 `/help` 행 표시가 있는 행이 Worker `/help`의 "키보드 단축키" 절(`help/shortcuts.md`)이다. 행 수·순서·키 표기가 이 표와 같은지 `worker-gen.mjs --check help`가 본다(DC-08 ②, T08.10).

| 키(macOS / 그 외) | 동작 | 비고 |
|---|---|---|
| ⌘L / Ctrl+L | 입력줄로 포커스 | 주소 칸 `aria-keyshortcuts`(툴팁 없음, DC-08 ①). `/help` 행 |
| ⌘V / Ctrl+V(입력칸 밖) | 입력줄에 붙여넣고 불러오기 | §7. 힌트 표기는 `{paste}`. `/help` 행 |
| Enter(입력줄) | 불러오기 | `<form>` 제출 |
| ⌘↩ / Ctrl+Enter(카드) | 받기 | IME 가드 뒤에만. 단추 밖 보조 힌트 + 툴팁·`aria-keyshortcuts`(DC-08 ③, ADR-0054). `/help` 행 |
| Esc | 가장 안쪽부터: 불러오기 취소 → 카드 닫기 → 대화상자(안전한 쪽) → 설정에서 뒤로 | 구간 편집 화면이 열려 있으면 그 안(끌기 취소 → 전체 화면 → 화면 닫기)이 사다리 맨 안쪽이다. 메뉴·토스트는 Esc로 닫힌다(토스트는 포커스가 안에 있을 때만). `/help` 행 |
| ⌘, / Ctrl+, | 설정 | macOS는 메뉴 가속키가 먼저 받는다(`platform.md`). 톱니 툴팁 "설정(⌘,)"·`aria-keyshortcuts`(DC-08 ①). `/help` 행 |
| ⌘Z / Ctrl+Z | 보이는 되돌리기 토스트의 [되돌리기] | 대기열 안 토스트·닫혀 확정된 것은 되돌리지 않는다. 글 칸·대화상자·구간 편집 화면에서는 가로채지 않는다. [되돌리기] 툴팁·`aria-keyshortcuts`(DC-08 ①·④, ADR-0054). `/help` 행 |
| 목록: ↑↓ | 항목 이동(roving tabindex). 행 안 단추·[⋯]에 포커스가 있어도 인접 행으로(펼친 메뉴 안·글 칸·IME 조합 중 제외), Home·End는 처음·끝 행. ←·→는 무동작 | K16, ADR-0071. `/help` 행 |
| 목록: Space | 일시정지 ↔ 이어받기(행 자체에 포커스일 때만, Enter·Delete도 같다) | `/help` 행 |
| 목록: Enter | 완료 항목은 [열기], 그 밖은 첫 동작 버튼 | `/help` 행 |
| 목록: Delete | 종료 항목은 목록에서 지우기(되돌리기 토스트), 진행 항목은 취소(D2) | `/help` 행 |
| 구간 편집 화면: I / O | 영상 보기 위치를 시작·끝으로 찍기 | 칸 밖 어디서나(영상·손잡이·뿌리·조작 줄과 머리의 모든 단추·반복 토글·범위 막대, 영상과 결합한 뒤). 수식 키가 있거나 입력칸 위(글자 입력)면 처리하지 않는다. 키를 누르고 있을 때(반복)는 거른다. `e.code`로 판정해 한글 자판에서도 동작한다 |
| 구간 편집 화면: Space | 영상 보기 ↔ 일시정지 | 손잡이·시간 영역·범위 막대·뿌리에서(영상 위는 영상 컨트롤 몫, 단추·반복 토글은 자기를 누른다) |
| 구간 편집 화면: ←/→ | 손잡이 위: 손잡이 이동(Shift ×10, ↑↓·PageUp/Down·Home/End 포함). 범위 막대 위: 보이는 범위 이동. 칸 위: 캐럿. 그 밖(단추·반복 토글·시간 영역·뿌리): 영상 보기 위치 ∓5초 | 영상 위는 네이티브. Alt·Ctrl·Meta 조합은 처리하지 않는다(창·OS 몫) |
| 구간 편집 화면: Esc | 편집 화면을 닫는다(초안을 버린다, 확인 없음). 카드는 닫지 않는다 | 순서(첫 줄 `isImeKey`): 길게 누른 Esc는 거르기만 → 영상이 전체 화면이면 웹뷰 몫(전파만 막는다) → 화면 닫기. 포커스가 `body`에 떨어져도 Esc 사다리 맨 안쪽 처리기가 같은 규칙으로 받는다 |
| 구간 편집 화면: ⌘↩ / Ctrl+Enter | [구간 적용하기] | 성공·실패와 관계없이 `preventDefault` + `stopPropagation`(카드의 [받기]가 같은 키로 받지 않게). 열려 있는 동안 ⌘L·⌘,·붙여넣기·드롭·macOS 메뉴 "설정…"은 무시한다. `/help` 행 |
| 구간 편집 화면의 시각 칸: ↑ / ↓ | 그 칸 시각을 1초 미루기 / 당기기. 미리보기가 붙어 있으면 영상도 그 시각으로(길게 누르면 뗄 때 한 번) | 수식 키·IME 조합 중에는 처리하지 않는다. 칸을 못 읽으면 값만 그대로(캐럿은 튀지 않는다). 칸 값 편집의 가속기라 규칙 1(모든 동작에 버튼)을 깨지 않는다(preview-ux2 PS4) |
| Tab / Shift+Tab | 시각 순서대로. 양수 `tabindex` 금지 | `G-INTER-FC1` |
| ⌘W·⌘M·⌘Q / Alt+F4 | OS 창 동작. ⌘Q는 `request_quit` 가드 | `platform.md` NS-14 |

규칙:
1. **모든 동작에 버튼이 있다.** 단축키는 보조 힌트다(brief §6.7-7). 단축키는 세 곳에서 알린다: 툴팁 `{label}({key})`(`shortcut.hint.label`)·`aria-keyshortcuts`·도움말(DC-08 ①, ADR-0054). [받기]·[구간 적용하기]는 단추 **밖** 바로 뒤에 보조 힌트 `Kbd`(caption 12, `--radius-badge`, `--surface-2`, `aria-hidden`)를 두고, 단추가 꺼지거나 막히거나 바쁘면, 또는 같은 줄에 온전히 들어가지 않으면 숨긴다(단추 안에는 칩을 두지 않는다). OS별 표기(`⌘`·`⇧`·`↩` / `Ctrl`·`Shift`·`Enter`)는 `platform.md` §6 표에서만 온다(이 문서의 `⌘V`·`⌘↩`는 macOS 예시다). 강제: `design-copy` DC9(단축키 기호가 copy deck 문자열에 직접 박히지 않음), `frontend`.
2. **창·문서 수준 keydown은 첫 줄에서 `isImeKey(e)`(`isComposing || keyCode === 229`)를 거른다**(`G-IME-R4`). 강제: `design-lint` DX(keydown 핸들러 파일이 `isImeKey`를 import하는지 grep), `frontend`(옛 순서 합성 테스트).
3. 브라우저 키(F5·Ctrl+R·Ctrl+F·Ctrl+P·F12·Alt+←→, macOS ⌘R·⌘P·⌘F·⌘[ ])는 막는다. 편집 키는 절대 막지 않는다. 목록은 `platform.md`(NS-2). 강제: `e2e-web`.
4. 메뉴(`Menu`)는 ↑↓·Home·End·Enter·Space·Esc, 글자 타이핑 점프 없음. 비활성 항목은 `aria-disabled`로 닿을 수 있다(`A-PRIM-X4` 해소). 강제: `frontend`.
5. 구간 편집 화면의 키(I/O·Space·←/→)는 그 화면 안에서만 받고(창 전체 한 글자 단축키는 만들지 않는다. 화면이 창 전체이므로 영역은 화면 전체다), 도움말 문서는 두지 않는다(후속). 조작 줄 단추의 `aria-keyshortcuts`는 `I`·`O`·`Space`·`ArrowLeft`·`ArrowRight`(툴팁은 `{이름}({키})`). 강제: `frontend`(`RangeEditor.test.ts`·`shortcuts.test.ts`), `e2e-web`(`range-editor.spec.ts`). 근거 `range-editor.md` §9.1, `preview-ux.md` §5.4·PVU12·PVU13.
6. **길게 누른 Esc(`e.repeat`)는 한 층만 닫는다**: 편집 화면 뿌리·Esc 사다리 처리기·대화상자(Dialog)·창 처리기(GlobalShortcuts) 모두 반복 keydown으로는 아무것도 닫지 않는다. Mod+Enter도 같다: 편집 화면 뿌리는 반복 Mod+Enter를 막기만 하고 적용하지 않으며, 카드의 창 Mod+Enter는 반복이면 [받기]로 받지 않는다. 앞 Esc가 층 하나를 닫은 뒤 포커스가 돌아간 아래 층(편집 화면·카드)을 반복 keydown이 이어서 닫아 초안을 잃는 일을 막는다. 강제: `frontend`(`feedback.test.ts`·`shortcuts.test.ts`·`RangeEditor.test.ts`).

---

## 9. 포커스 관리

| # | 규칙 | 근거 | 강제 |
|---|---|---|---|
| F-1 | 포커스 순서 = 시각·읽는 순서 | `G-INTER-FC1` | `design-gallery`(axe tabindex) |
| F-2 | 대화상자: §5.3(늘 오른쪽 버튼). 메뉴: 열면 첫 항목(키보드) 또는 메뉴 컨테이너(포인터), 닫으면 트리거로 복귀 | `G-INTER-FC2` | `frontend` |
| F-3 | 토스트·배너는 포커스를 가져가지 않는다. 제출 직후 사용자가 반드시 읽어야 하는 오류(입력줄 오류)만 **첫 오류 Notice**로 옮긴다 | `G-INTER-FC3`, GOV.UK | `frontend` |
| F-4 | 항목이 사라지면 다음 항목 → 없으면 이전 → 목록이 비면 입력줄. `body`로 떨어지지 않는다 | `G-INTER-FC4` | `frontend`(지우기·취소·그룹 이동·누른 버튼 소멸·D8 자동 닫힘 뒤 `document.activeElement`), `e2e-web`(키보드 일시정지·이어받기) |
| F-5 | 화면 전환 뒤 포커스(UI 개편 DC-07, ADR-0067): 홈 진입 = 주소 칸(이미 다른 곳에 포커스가 있으면 그대로, 홈 스크롤 복원), 설정 진입 = 목표 절이 없으면 설정 첫 조작 요소(꺼져 있으면 툴바 h1, 뒤에 켜져도 옮기지 않음), 목표 절(정보·쿠키·계정)이면 그 절, 설정은 늘 맨 위에서 열고 설정의 ⚙는 무동작, 로그인 첫 화면 = 주 단추(그 밖 로그인 화면은 제목). 배너 안 포커스는 배너가 사라지면 배너 자리 다음 첫 조작 요소로(F-4). history 항목을 늘리지 않는다 | `G-INTER-FC5`, WCAG 2.4.3 | `frontend`, `e2e-web`(`appframe.spec.ts`), 하네스 `flow/*`·`focus/lost` |
| F-6 | 불러오기가 끝나면 카드 제목(`tabindex=-1`)으로, [받기] 뒤에는 입력줄로 | `app.md` §8.10 | `frontend` |
| F-7 | sticky 입력줄(`--control-h` + `--space-8`)이 포커스를 가리지 않게 스크롤 영역 `.main`에 `scroll-padding-top: calc(var(--control-h) + var(--space-8))`을 둔다. 툴바는 스크롤 영역 밖이라 계산에 없다(`platform.md` §5) | WCAG 2.4.11(`E-KO-B3`), `G-INTER-FC6` | `design-gallery`(마지막 보이는 행에서 ↑로 올라갈 때 가려짐 없음) |
| F-8 | 링은 `:focus-visible`(버튼류), 입력칸은 브라우저 휴리스틱. 링 숨김 예외는 **프로그램이 포커스를 옮기는 비대화형 컨테이너뿐**이고 모두 `data-focus-container`(화면 제목·카드 제목·대화상자 컨테이너·목록 제목·포커스 받는 설정 절 제목)다. `tabindex=-1` 비대화형 요소 ↔ `data-focus-container`는 짝이다. 예외는 포인터 누름이 body로 새지 않게 하는 흡수 뿌리 둘(구간 편집 Sheet 뿌리·타임라인 영역, 프로그램이 포커스를 옮기지 않는다)뿐이고 이유와 함께 검사 표에 있다. 포인터로 누른 컨트롤에 링을 그리지 않는다. 대화상자 첫 포커스는 F-11 | README D20, `G-SHELL-NS11`, `components.md` §0.3, DC-09 09.3 | `design-lint` DL8(`outline: none` 금지), `frontend` 정적 검사(`ui/focus-container.test.ts`), `design-gallery`(forced) |
| F-11 | 자르는 조상(`overflow` ≠ visible) 안에 포커스 대상을 두지 않는다: 링(바깥 2px)이 잘리지 않게 대상을 감싼 상자는 자르지 않고 모서리는 대상이 반경을 물려받아 둥글게 한다(구간 편집 영상 `<video>`(`.player`)·영상 자리 `.stage`). 안쪽 음수 offset·두 겹 링은 쓰지 않는다. 대화상자 첫 포커스 링: 키보드로 열면 보임, 포인터로 열면 안 보임, 앱이 스스로 연 것은 표식 `data-focus-ring`으로 늘 보임(`components.md` §2.10) | DC-09 09.2·09.4, WCAG 2.4.7·2.4.13 | 하네스 `focus-visible/ring-clipped`, `frontend`(Dialog 표식 테스트) |
| F-9 | 포커스가 있는 창(`data-window-active`)만 선택 면이 파랗다. 비활성 창은 회색 | foundations §10 | `frontend` |
| F-10 | 창 전체 레이어(구간 편집 화면): 열면 포커스는 제목(h1, `tabindex=-1`·`data-focus-container`라 링이 없다), 닫으면 연 단추([구간 편집…]). 연 단추가 사라졌으면 입력줄. 결합이 풀려 조작 줄이 `disabled`가 되면 포커스를 제목으로 옮긴다 | range-editor.md §10 | `frontend`, `e2e-web` |

---

## 10. 오류 회복

### 10.1 네 층

| 층 | 무엇 | 어디 | 언제 |
|---|---|---|---|
| L0 | 제목 + 본문 한 줄 + 동작 버튼(1~3개). 이것만으로 다음 행동이 나온다 | Notice(인라인·행) | 모든 오류 |
| L1 | "자세히": 오류 코드(`http-404` 꼴), 경로·원문 메시지(`.selectable`, 본문 글꼴 `--font-sans` + `tabular-nums`, ADR-0057) | 인라인 Notice는 `Disclosure variant=inline`(들여쓰기 0)으로 본문 아래, 행은 [⋯] 메뉴 항목 → 행 아래 펼침 | 모든 오류 |
| L2 | "도움말 보기: {주제 이름}" 텍스트 링크 하나 | 동작 버튼 줄과 **분리**된 줄 | `helpId`가 있는 오류 |
| L3 | 도움말 시트 안 "웹에서 보기" | 앱 안 도움말 | 온라인일 때 |

규칙: **오류 코드·HTTP 번호는 제목·본문에 쓰지 않는다**(L1에만). **L0의 해결 수단(단추 또는 L2 링크)은 하나 이상**이다(DC-35 35-R1, ADR-0057): `errorCopy().actions`에서 `close`만 빼고 모두 그린다. 예외 셋(`copy/errors.ts` `NO_ACTION_EXCEPTIONS`): ① 입력칸 검증 오류(`invalidUrl`·`invalidInput`, 칸이 동작) ② 앱 안에서 풀 길이가 없는 막힘(`delegatedLive`·`encrypted`, rb-C-44 이탈: 도움말 주제가 생기면 링크로 없앤다) ③ 바로 옆 같은 단추. 불러오기 오류의 닫기는 ✕ 하나(Esc와 같은 결과, 글자 [닫기] 없음)이고 카드 안 Notice에는 닫기가 없다. diskFull의 폴더 바꾸기 라벨은 "저장 폴더 변경…"(`action.changeFolder`)이다. 동작 버튼은 3개 이하이고 도움말은 버튼이 아니라 링크다. 본문이 말하는 버튼([문제 보고용 정보 복사])은 L0에 있다. "다시 시도해 주세요"를 단독으로 쓰지 않는다. 근거: README D51, `G-HELP-E1`~`G-HELP-E6`(Apple·Microsoft·GOV.UK·NN/g 네 출처 일치), C6. 강제: `design-copy` DC8(제목·본문에 `코드`·`HTTP \d`·`E\d{3,}` 패턴 금지), `frontend`(`errorCopy` 코드별 `actions`가 `content.md` §15.2 버튼 열과 1:1, `actions.length ≤ 3`, `helpId` 매핑 전수).

### 10.2 위치

오류는 **그 오류를 일으킨 컨트롤 바로 아래**에 둔다. 설정 저장 실패만 어느 행의 실패인지 알 수 없으므로 배너 B2다.

| 오류 | 자리 |
|---|---|
| 주소 잘못됨·불러오기 실패(API·치지직·네트워크) | 입력줄 아래 인라인(상태 칸, §14.2). 주소 칸을 지목하는(`aria-invalid`·오류 테두리·포커스·전체 선택) 것은 주소 형식 오류(`invalidUrl`)뿐이고 다른 불러오기 오류는 값·포커스를 그대로 둔다. 주소 칸의 `aria-describedby`는 오류가 있든 없든 상태 칸 전체(`url-status-slot`)다(DC-18 ③, `app.md` 구현 중 변경 159) |
| 받기 등록 실패(`enqueue`·`check_output`) | 카드 바닥 버튼 줄 **위** 인라인 |
| 작업 실패 | 행 안(§10.3) |
| 쿠키 저장 실패 | [저장] 버튼 아래 |
| 이전 설정 가져오기 실패 | 그 섹션 아래 |
| 설정 저장 실패 | 배너 B2 |
| 로그인 실패·거부·끊김 | 로그인 패널 안(§13) |
| 업데이트 실패 | 배너 B4 자리 |
| 재확인 실패(본인 영상 다시 확인) | [다시 불러오기] 단추의 다음 형제 결과 자리(`role=status`, 처음부터 빈 채 있음). 연결 못 함 warning, 그 밖 danger |
| 편집자 목록 불러오기 실패 | 설정 › 계정 편집자 목록 자리 danger Notice + [다시 시도] |

근거: `A-FEAT-F5`. 강제: `frontend`(오류 코드 × 자리 표 테스트), `e2e-web`(`errors.spec.ts`가 모든 코드를 그린다).

### 10.3 작업 행의 실패

```
┌───────────────────────────────────────────────────────────────────────┐
│ [빠른 다시보기]  주말 합방 1부                                   1080p │
│ ██████████████████████████████████████░░░░░░░░░░░░░░░░░░   │     67% │  채움 `--danger`
│ ⊗ 저장 공간이 부족해요                        [이어받기][폴더에서 보기][⋯]│  `circle-x` `--danger-ink` 16 · 제목 body 13 `--fg`
│   공간을 비운 뒤 이어받으면 받던 곳부터 이어가요. 받은 부분은 그대로 있어요. │  본문 body 13 `--fg-muted, `--leading-read 20, 아이콘 폭만큼 들여쓰기
└───────────────────────────────────────────────────────────────────────┘
```

- 세 겹: 막대 `--danger` + ⊗ 아이콘 + 글자. 행 테두리를 빨갛게 하지 않고 레일도 없다(`A-VIS-20` 5겹 해소, README ADR-0003).
- 상태 줄 = 오류 **제목**(L0), 그 아래 **본문 한 줄**(C 후보 문구, judgment §2.3-1: 현우의 "처음부터 받게 될까" 불안에 답한다). 본문이 없는 오류는 한 줄로 끝난다.
- 자동 재시도 중이면 본문 대신 "{n}초 뒤 다시 시도해요"(`G-INTER-DL8`). 연결 대기는 실패가 아니다(§3.2).
- 동작: 이어받기 가능 [이어받기] [폴더에서 보기] / 불가 [처음부터 다시 받기] / 영상이 치지직에서 사라짐 [받다 만 파일 지우기](`G-REPEAT-R8`). 본문이 "문제 보고용 정보를 복사해"를 말하는 코드는 [문제 보고용 정보 복사]가 동작 줄에 있다. L1은 [⋯].
- 행에서 고르는 오류 동작(place `job`)은 모두 행에 보이는 단추로 잇는다: 로그인이 필요하면 [로그인](`auth.login`), 설정 파일 문제면 [설정 폴더 열기]. 둘 다 그 뒤에 그 작업의 [다시 시도](받은 부분이 있으면 [이어받기])를 함께 둬서 해결한 뒤 같은 행에서 다시 받는다(구현 중 변경 163). 저장 위치 바꾸기·목록에서 보기는 그 작업의 다음 시도를 바꾸지 않아(다시 시도는 처음 정한 출력 경로를 쓴다) place `job`에서 뺀다. 받다 만 부분을 남긴 생방송 녹화 실패는 [처음부터 다시 받기]를 내지 않는다(UI 개편 DC-55, 구현 중 변경 35).
- `.part`가 있으면 실패 행도 받은 만큼 막대·퍼센트를 남긴다. 앱을 다시 연 뒤처럼 진행률이 없는 일시정지·중단·실패 행은 셸이 `.part`·sidecar로 아는 받은 양·총량(`partialBytes`·`partialTotalBytes`)으로 같은 막대를 그리고, 총량을 모르면 막대가 없다(app.md 구현 중 변경 166). 원문 L1은 [⋯] › [자세히]로 펼치고, 오류 본문 바로 아래·동작 줄 위에 본문과 같은 들여쓰기로 이름표 `job.error.rawLabel` + 고정폭 원문을 둔다.
- 완료 작업의 [열기]·[폴더에서 보기]가 파일을 못 찾으면 그 행이 곧바로 "완료 · 파일 없음"이 되고(셸 `missing = true` + 작업 이벤트 1회, 저장하지 않으며 재시작 뒤에는 `reconcile`이 다시 계산), 파일을 찾으면 되돌아간다. 파일 없음 행(생방송 제외)의 [⋯]에는 [처음부터 다시 받기]가 있다.
- 진단 3분류(`local`/`service`/`unknown`)에 따라 제목·본문이 갈린다. 사용자의 인터넷을 먼저 탓하지 않는다(README D41, g-outage §5.5). 문구는 `content.md`.

강제: `frontend`(실패 행 렌더: 아이콘·제목·본문·버튼 ≤ 3), `design-copy`, `design-gallery`(라이트·다크·forced에서 실패 행).

### 10.4 서비스 변경 의심(서킷 열림)

같은 종류에서 서로 다른 영상 `CIRCUIT_FAILURES`(3, foundations §14 [잠정])건이 연속으로 읽기 오류면 자동 재시도·자동 이어받기를 멈추고, 해당 종류 카드에 인라인 문구(키는 (f)에서 정한다, "치지직이 바뀐 것 같아요 · 영상 {n}개를 연달아 읽지 못했어요")을 둔다. 공지(B5)가 있으면 공지 문구가 우선한다. 근거: `G-OUTAGE-R11`(임계값은 그 문서의 판단, 측정 근거 없음 → ADR-0009). 강제: `rust`(서킷 상태 머신), `frontend`(카드 인라인).

---

## 11. 첫 실행

| 순서 | 보이는 것 | 규칙 | 근거 |
|---|---|---|---|
| 0 | 흰 창 없음 | 창은 `visible:false`로 만들고 첫 그림 뒤 `show`. 안전장치 `SHOW_DEADLINE_MS`(1.5초, foundations §14). 창·웹뷰 배경은 테마별 `--bg` | README D30, `G-LAUNCH-R1`·`G-LAUNCH-R2`(`platform.md`) |
| 1 | 로그인 첫 화면(§13) | 비공식 고지·받는 것·받지 않는 것·처리방침 링크가 스크롤 없이 보인다 | C2·C7·C8 |
| 2 | 홈 빈 상태(§14.1) | 3단계 안내. 입력줄에 포커스 | NN/g 빈 상태 |
| 3 | D3 이전 설정 대화상자(있을 때만) | 로그인 뒤 홈 첫 진입에 한 번 | §5.2 [잠정] |
| 4 | 업데이트 확인 | 첫 성공 갱신 직후 한 번, 배너로만. 첫 실행에서 창을 띄우지 않는다 | README D57, `G-INSTALL-R9` |

하지 않는 것: 온보딩 캐러셀, 가입 유도, 권한 요청 선행 화면, 알림 권한 요청(권한 창이 생기는 방식으로 바뀌면 첫 [받기] 때)(users §1.1 함의, `G-SHELL-NS25`). 강제: `tauri`(`visible:false`·`backgroundColor`), `e2e-web`(첫 실행 흐름 spec), `design-gallery`(로그인 첫 화면 720×520에서 고지가 뷰포트 안).

---

## 12. 업데이트

| 순간 | 수단 | 모양 | 근거 |
|---|---|---|---|
| 새 버전 발견 | 배너 B4(neutral) | ⓘ `update.banner`("새 버전이 있어요: {version}") [지금 업데이트](secondary sm) [×](이번 실행 동안 숨김. [나중에]는 [×]와 같은 일이라 두지 않는다). notes가 있으면 동작 줄 아래 `Disclosure inline` `update.notes.title`("이번 버전에서 바뀐 점", 기본 접힘, 일반 텍스트 목록, notes가 없으면 접는 줄 자체가 없다, 받는 중·설치 중·실패 배너에는 없다, D69) | README D46(조사 재구성), D57, D69 |
| 받는 중 | 같은 배너, 닫기 없음 | `update.downloading`("업데이트 받는 중 · {percent}", 막대 없음) | `worker.md` 구현 중 변경 77 |
| 설치 직전, 받는 작업 있음 | 대화상자 D5 | §5.2 | README D36 |
| 설치 | 배너 `update.installing`("설치하고 다시 시작하는 중") | Windows는 앱이 종료된다(`passive`) | Tauri updater 문서(`G-INSTALL-R10`) |
| 실패 | 같은 배너 자리, **warning**(지금 버전은 계속 쓸 수 있어 막힌 것이 아니다) | `update.failed` + `common.keepUsing` [다시 시도] [×] | README D57, `G-INSTALL-R11`, `components.md` §2.12 tone 기준 |
| 서명 확인 실패 | 같은 자리, danger | `update.untrusted` [×] | `worker.md` §11.6 |
| 수동 확인 | 설정 › 정보 행 [업데이트 확인] + 결과 인라인 status 한 줄(`settings.about.upToDate` / `checkFailed` + `common.keepUsing`) | 늘 보이되 상태를 문구로 | README D57 |
| 버전 표기 | 설정 › 정보 행 | "0.1.2"(v 없음). 코어 버전은 [정보 복사]에만 | README D57 |

규칙: 업데이트는 사용자가 일하는 중에 창을 띄우거나 포커스를 가져가지 않는다(Sparkle 관례). "자동으로 업데이트돼요"를 약속하지 않는다. 강제: `frontend`(`update.test.ts` 상태 표), `design-copy`(`v\d` 금지, "자동으로 업데이트" 금지), `e2e-web`.

---

## 13. 로그인 첫 화면(C2·C7)

세 후보 모두 목업하지 않았고 README §6-12가 이 문서의 몫으로 넘긴 화면이다(참조 목업 app-11). 루프백 리디렉션(RFC 8252 §7.3, 폴링·확인 코드 제거)을 반영한다. 루프백은 v0.3.0에 들어갔고 이 절은 그 구현(`app.md` 구현 중 변경 65·66, `worker.md` 구현 중 변경 88·92·93, `app/src/lib/auth.ts` `loginScreen`·`LoginView.svelte`)을 기준으로 적었다(`G-PRIVACY-R9`·`G-PRIVACY-R17`). `app.md` §8.9의 확인 코드 화면은 쓰지 않는다(§17-6).

```
idle (720 창. 열 안쪽 680, 패널 440 가운데, 위 여백 `--space-40`)
┌────────────────────────────────────────────────────────────────────────┐
│ VOD 클립 다운로더                                                        │ 44 툴바(계정·설정 없음)
│────────────────────────────────────────────────────────────────────────│
│                                                                        │ 40
│              ┌──────────────── 440 ────────────────┐                   │
│              │ 20                                   │                   │
│              │  로그인이 필요해요                     │ auth.signedOut.title display 17/22 600 │
│              │  12                                   │                   │
│              │  치지직 계정으로 로그인하면 쓸 수 있어요. │ auth.intro body 13 `--fg`, read 20 │
│              │  받을 수 있는 영상은 내 채널과 맡은 채널의 │                   │
│              │  영상이에요.                           │                   │
│              │  12                                   │                   │
│              │  ┌ ⓘ ─────────────────────────────┐  │ Notice inline neutral │
│              │  │ 비공식 도구예요 · 네이버·치지직과   │  │ NOTICE_SHORT      │
│              │  │ 제휴하거나 보증받지 않았어요        │  │                   │
│              │  └──────────────────────────────────┘  │                   │
│              │  12                                   │                   │
│              │  로그인하면 채널 이름과 채널 ID만 알게   │ auth.consent body 13 `--fg`(muted 아님: 신뢰 판단 글자), read 20 │
│              │  되고, 네이버 비밀번호는 받지 않아요.    │                   │
│              │  언제든 설정 › 계정에서 로그아웃할 수    │                   │
│              │  있어요.                               │                   │
│              │  20                                   │                   │
│              │  [        치지직으로 로그인        ]    │ primary 28, 전폭  │
│              │  12                                   │                   │
│              │  개인정보 처리방침                      │ ghost sm 링크형, .edge-start │
│              │ 20                                   │                   │
│              └──────────────────────────────────────┘                   │
│                                                                        │
│  (B5 공지가 있으면 패널 아래 한 줄)  (받는 중인 작업이 있으면 runningNote)  │
└────────────────────────────────────────────────────────────────────────┘
```

| 상태 | 패널 내용 | 동작 |
|---|---|---|
| `checking` | 스피너 20 + `auth.checking`("로그인 상태 확인 중") + `auth.checking.body`(최대 {secs}초, `AUTH_CHECK_TIMEOUT_MS`). 회전은 300ms 지연 뒤 보이고 `SPINNER_STOP_MS` 뒤 멈춰 호만 남는다(UI 개편 DC-84 ⑩) | [다시 로그인](secondary) 하나. 기다리지 않고 처음부터 보인다(`AUTH_CHECK_TIMEOUT_MS`는 본문의 {secs}만 정하고 버튼을 늦추지 않는다). [다시 연결]은 붙지 않는다(메시지 화면이 아니다) |
| `idle` | 위 그림. 브라우저 쪽 취소(`cancelled`)도 이 첫 화면이다(DC-84 ⑨: 셸이 `cancel_login`과 같은 끝 상태로 보낸다. '로그인을 취소했어요' 화면은 없다, ADR-0074) | [치지직으로 로그인] |
| `pending` | 제목 `auth.pending.title` 바로 옆(`.head` 안) 불확정 회전 표시 하나(읽히는 글자 없음, 지연 없음, 대기 진입·새 대기 뒤 `SPINNER_STOP_MS` 안에 멈추고 3/4 호는 남는다, UI 개편 DC-83 83-1·ADR-0073) + `auth.pending.body`(브라우저에서 마치면 자동으로 넘어간다) → [브라우저 다시 열기](primary) [취소] → (결과 줄) → (stuck 안내) → `auth.browserHelp`(명사구 라벨 "브라우저가 열리지 않을 때", 한 줄) 아래 줄에 [로그인 주소 복사](secondary sm, 대기 내내 보임) → `auth.pending.sameDevice`(이 컴퓨터의 브라우저에서 열기, 다른 기기 불가). 남은 시간 줄과 다른 계정 안내는 두지 않는다(83-2·83-4). 대기 패널에 Esc를 묶지 않는다(83-6) | [브라우저 다시 열기] [취소] [로그인 주소 복사]. [브라우저 다시 열기]가 열지 못하면(아직 같은 대기일 때) 단추 묶음 바로 다음 **결과 줄**(인라인 `Notice tone=danger`, `role=alert`, `toast.browserOpenFailed`)이 알린다. 토스트가 아니다. 저절로 사라지지 않고 대기가 바뀌거나 다시 열기가 성공하면 걷힌다. 포커스가 그 버튼에 있었으면 결과 줄이 DOM에 있을 때 **알림이 낭독된 뒤**(약 1.5초 지연)에 [로그인 주소 복사]로 옮긴다(DC-84 ⑦, ADR-0074) |
| `pending` · stuck | 기다린 지 90초가 지나면(남은 시간 ≤ `PENDING_STUCK_REMAINING_SECS`, 10분 기한 기준, foundations §14) `auth.pending.stuck`이 인라인 `Notice tone=warning`(`role=status`)의 본문이 되고 [다시 로그인]은 그 Notice의 secondary 동작이다. 자리는 주 단추 줄 바로 다음(결과 줄이 있으면 그 다음)이라 단추 자리가 바뀌지 않는다(DC-83 83-5·DC-84 ⑦). [다시 로그인]은 지금 로그인을 취소하고 새로 시작한다(`auth.restartLogin()`, `worker.md` 92 (사)·94 (가): 취소가 실패하거나 여전히 pending이면 새 로그인을 부르지 않는다) | 채움은 [브라우저 다시 열기] 하나 + Notice의 [다시 로그인] |
| `denied` | ⊗(`circle-x` `--danger-ink`, 막힘 = danger) `auth.denied.title` / `auth.denied.body` + 행 `auth.channelLabel`: ‘{channelName}’ + 힌트 → 단추 묶음 → 다른 계정 줄(`auth.otherAccount.help` 완결 문장 + [다른 계정으로 로그인] secondary sm) | [다시 시도](primary) |
| `removed`·`dailyLimit` | `auth.removed.*`·`auth.dailyLimit.*` + 같은 채널 행 + 다른 계정 줄(`denied`와 같음, `worker.md` 87) | [다시 시도](primary) |
| `blocked` | ⊗ `auth.blocked.*` + 채널 행 → 조건 문장 `auth.otherAccount.help`(단추 묶음 바로 앞) → 단추 묶음. 아래 다른 계정 줄은 없다. 차단은 다시 해도 같은 결과라 [다시 시도]가 없다(UI 개편 DC-84 ①, ADR-0074) | [다른 계정으로 로그인](primary, `aria-describedby` = 조건 문장) |
| `expired`(`revoked`·`reuse`) · `lost`·`receiver`·`unknown` | 제목·본문은 `content.md`. 누가 끊었는지 말하지 않는다 | [다시 로그인](primary) |
| `expired`(`loginTimeout`·사유 없음·`sessionExpired`) | 문제가 아니다(⊗·alert 없음, DC-82, ADR-0072). 60일 만료(`sessionExpired`·사유 없음)는 본문 없이 제목 + 단추다(DC-84 ⑤) | [다시 로그인](primary) |
| `network`·`server`(error) | 탓하지 않는 문구. 본문이 '다시 시도'를 말하므로 단추도 [다시 시도]다(DC-84 ④) | [다시 시도](primary) |
| `graceExpired`(expired) | `auth.graceExpired.*`. 세션 유예가 끝났다. 문제가 아니다(DC-82) | [다시 연결](primary) [다시 로그인](secondary). 저장 세션 유무와 무관하게 둘 다 늘 붙는다 |

규칙:
1. 패널 폭은 `--dialog-w` 440(foundations §5.2 "대화상자와 로그인 패널"), 그룹 상자(`--surface`, `--radius-group`), 패딩 `--space-20`. 가운데 정렬은 로그인 패널·빈 상태·대화상자에만 허용한다. 근거: `A-FEAT` §10-6(가운데 정렬 범위 모순 해소). 측정 요구(UI 개편 DC-81): 패널 최대 폭 440·열 안 가운데(좌우 여백 차 ≤ 1px), 글자 크게·아주 크게·320 reflow에서 가로 넘침 0. 툴바는 패널에 맞추지 않는다.
2. 비공식 고지(`NOTICE_SHORT`)·받는 것·받지 않는 것·끊는 길(로그아웃 경로)·처리방침 링크는 **스크롤 없이 720×520 안에** 있다(C2·C7). 강제: `frontend`(로그인 뷰가 네 키 `auth.intro`·`notice.short`·`auth.consent`·`auth.privacy`를 렌더, 필수), `design-gallery`(720×520 기본 글자·마우스 조합에서 요소가 뷰포트 안, 관찰), `design-copy` DC6(두 deck의 고지 문자열 동일).
3. 로그인 화면이 열린 동안 배너·[설정]·D3·단축키는 꺼진다(`worker.md` 구현 중 변경 62 (가)). 받는 중인 작업이 있으면 패널 아래 `runningNote` 한 줄.
4. 모든 상태는 (1) 탓하지 않고 (2) 다음 행동 하나를 주고 (3) 다운로드가 계속된다는 것을 말한다(`G-PRIVACY-R11`). 강제: `frontend`(모든 `AuthReason`에 버튼 하나와 계속 문구 존재).
5. 주 버튼은 이 화면에서 [치지직으로 로그인](`signedOut`)·[브라우저 다시 열기](pending)·[다시 시도](`denied`·`removed`·`dailyLimit`·`network`·`server`)·[다른 계정으로 로그인](`blocked`)·[다시 로그인](그 밖의 `expired`·`error`)·[다시 연결](`graceExpired`만) 중 하나만 채움이다(창에 하나, 맨 앞). pending의 stuck [다시 로그인]은 Notice의 secondary 동작이다. `checking`의 [다시 로그인]은 secondary라 채움이 없다. **단추 이름 규칙(DC-84 ④)**: 같은 `authLogin` 단추의 이름은 그 화면 본문이 부르는 이름과 같고, 본문이 부르지 않으면 [다시 로그인]이다. **본문 규칙(⑤)**: 본문은 단추를 조건 없이 되풀이하지 않는다. 단추 라벨을 담은 문장은 조건절(…뒤·…면·잠시 뒤)이나 이유절(…위해)이 있어야 한다(`auth.receiver.body`는 확정 문구표 C-84-3의 고정 문장, 구현 중 변경 164). 강제: `frontend`(`auth.test.ts` 상태 × 사유 × `canReconnect` 순회).
6. **[다시 연결]은 저장 세션이 남아 있을 때(`canReconnect`) 메시지 화면에 secondary로 붙는다.** 위 표의 모든 메시지 화면(`signedOut`·`denied`·`removed`·`expired`·`error`)에 해당하고, 로그인이 취소 아닌 종결로 끝나도 저장 세션이 있으면 로그인 없이 복구되기 때문이다(`worker.md` 구현 중 변경 66 (바)·70). 이미 [다시 연결]이 있는 `graceExpired`는 더하지 않는다. `checking`·`pending` 화면에는 붙지 않는다. 맨 뒤(오른쪽)에 놓이고 채움은 아니다(규칙 5). [다시 로그인] 계열과 [다시 연결]이 함께 보이면 단추 묶음 뒤 첫 비-Notice 형제로 `auth.reconnect.help`([다시 연결]의 결과) 한 줄을 둔다(DC-84 ⑥). 표의 버튼 칸은 `loginScreen`(`app/src/lib/auth.ts`)이 만드는 값과 같다.
7. 로그인 직후 홈에 토스트 `toast.signedIn`("‘{channelName}’ 채널로 로그인했어요", `TOAST_MS`). 계정 불일치를 바로 알게 한다(`G-PRIVACY-R11`).
8. **문제 분류(UI 개편 DC-82, ADR-0072).** '문제'(빨간 ⊗ + 본문 `role=alert`)는 사용자가 하지 않은 일로 이미 생긴 실패·거부에만 쓴다: `denied`·`removedFromAllowlist`·`dailyLimit`·`blocked`·`revoked`·`reuseDetected`·`error`(`network`·`server`·`receiver`·`loginLost`·사유 없음)·기한 없는 `pending`. 60일 만료·10분 기한 끝(`loginTimeout`)·오프라인 유예 끝(`graceExpired`)은 시각으로 정해진 종결이라 문제가 아니다: ⊗·alert 없이 제목으로 옮겨지는 포커스가 읽게 한다. 문제 화면의 알림은 포커스를 옮기지 않고 저절로 사라지지 않는다.
9. **실패 결과 줄(DC-84 ⑦⑧, ADR-0074).** 로그인 화면의 두 동작 실패는 토스트가 아니라 패널 안, 그 동작을 일으킨 단추 묶음 바로 다음 인라인 Notice다: 브라우저 열기 실패 = danger(`role=alert`, `toast.browserOpenFailed` 문자열 그대로), [다시 연결] 실패 = warning(`role=status`, `auth.reconnectFailed` — 시도 시각 `{time}`). 폭은 패널 내용 상자 이하. 저절로 사라지지 않고 상태가 바뀌거나 같은 동작이 성공하면 걷힌다. [다시 연결] 실패가 되풀이되면 결과 줄을 비운 뒤 다음 프레임 뒤 다시 채워 같은 글도 다시 읽힌다. 90초 안내와 함께면 결과 줄 → stuck 안내 순서다. 고대비에서 결과 줄 아이콘은 문제 화면 제목 ⊗와 같은 시스템 색이다. 토스트 자리 규칙(DC-61) 자체는 바뀌지 않고 이 두 실패만 토스트 대상에서 빠진다.
10. **거부 네 화면 순서(DC-84 ③).** 제목 → 본문 → 로그인한 채널 행(네 화면 모두) → 힌트 → L2 도움말 링크(자리, UI 개편 DC-27이 넣는다) → [차단만: 조건 문장] → 단추 묶음 → [나머지 셋: 다른 계정 줄].
11. **문서 흐름 안 단추 묶음(패널·Notice)은 시작 쪽 정렬·채움 맨 앞이다.** README D36(안전한 쪽 오른쪽 끝)은 층(대화상자) 규칙이다(ADR-0074 한 줄, 사용자 결정 변경 아님).

Worker 쪽 확인 페이지(`loginWarning` + [계속], 확인 코드 없음)와 웹 흐름·grant 없는 실패의 결과 페이지(`/auth/done`)는 `web.md` §6이 소유한다. 앱 흐름의 브라우저 결과 페이지(로그인했어요 · 허가 없음 · 취소 · 실패)는 Worker가 아니라 **앱 수신기**가 `127.0.0.1`에서 그린다(`app.md` 66 (라), 문구는 `content.md` §15.4 `ReceiverPage`, 모양은 `web.md` §6.5).

---

## 14. 화면 구성

### 14.1 공통 뼈대

**툴바 열 = 본문 열**(UI 개편 DC-02·DC-06, ADR-0001 보강): 홈·설정·로그인 모두 툴바 `.col`의 시작선·끝선이 본문 열(`--content-max` 800, 가장자리 20)과 같다(하네스 `layout/column-align` ±1px). 로그인 패널(440)에 툴바를 맞추지 않는다. 툴바 오른쪽은 [계정 단추]·[⚙](ADR-0066), 설정에서 ⚙는 무동작이고 홈 스크롤은 왕복에서 복원된다(§9 F-5). **기록값**(바뀌면 ADR-0001 보강을 다시 연다): 1366에서 [←] 299 · 마크 303 · 앱 이름 331(하네스 실측), 1920에서 [←] 576 · 마크 580 · 앱 이름 608(열 식으로 계산, 실측 아님).

```
창(960×700 기본, 720×520 최소). 네이티브 타이틀바는 그림 밖.
┌──────────────────────────────────────────────────────────────────────────┐
│ ←20→ ▣ VOD 클립 다운로더                               [채널이름] [⚙] ←20→│ 툴바 44, `--bg`, 밑선 `--separator`
│──────────────────────────────────────────────────────────────────────────│
│        ┌─────────────── 열 `--content-max` 800 ───────────────┐          │
│        │←20→                                             ←20→│          │ 열 안쪽 760
│        │ (배너 B*, 있을 때만, 열 첫 요소)                        │          │ 위 여백 `--space-16`
│        │ [ 주소 입력칸                            ] [불러오기]  │          │ 입력줄 28, sticky(top 0, .main 안)
│        │ {paste}로 붙여넣으면 바로 불러와요                      │          │ url.pasteHint caption, 위 6
│        │                                                       │          │ 24
│        │ 최근 영상                                             │          │ recent.title 섹션 제목 body 13 600
│        │ ┌───────────────────────────────────────────────────┐ │          │ 그룹 상자
│        │ │ 금요 저녁 방송 - 신작 게임 첫 플레이 (2부)  [다시 열기]│ │          │ 행 36, 둘째 줄 caption "빠른 다시보기 · 10월 3일"
│        │ └───────────────────────────────────────────────────┘ │          │
│        │                                                       │          │ 24
│        │ 다운로드                            [완료 항목 지우기]  │          │ 섹션 제목 + 보조 동작 ghost 24
│        │ 받는 중 2                                              │          │ 그룹 머리 list.group.* caption 12 600 muted
│        │ ┌───────────────────────────────────────────────────┐ │          │
│        │ │ (작업 행, §3.2)                                     │ │          │
│        │ └───────────────────────────────────────────────────┘ │          │
│        │                                                       │          │ 아래 여백 `--space-32`
│        └───────────────────────────────────────────────────────┘          │
└──────────────────────────────────────────────────────────────────────────┘
```

| 요소 | 값 | 근거 |
|---|---|---|
| 툴바 | `components.md` §2.28 Toolbar: 높이 `--toolbar-h` 44, 안쪽은 `.col`, 왼쪽 "VOD 클립 다운로더"(body 13 600; 마크가 나오면 `--icon-md` 20 + 이름), 오른쪽 계정 Menu(`trigger="text"`, ‘{channelName}’ ▾, 글자 `--fg`) · [⚙](IconButton 28, `.edge-end`). 설정 화면에서는 왼쪽 [←](IconButton 28, `.edge-start`) + "설정"(display 17 600, [←]와 `--gap-sibling`), 오른쪽은 **같은 자리**에 계정 Menu + [⚙](`aria-current="page"`, 눌림 모양, 누르면 아무 일도 없음). "설정" 글자 x는 홈의 앱 이름 x와 다르다(28 + 8 들어감; 맞출 근거가 없고 [←] 아이콘 가장자리가 정렬선을 지킨다) | README D26(사용자 결정 2), `A-FEAT-A3`·`A6`(헤더 좌우 비대칭·구성 변동) |
| 툴바 안쪽 정렬 | 툴바의 왼쪽 글자 x와 오른쪽 아이콘 상자 x(끝자리 보정 뒤)는 열의 안쪽 x와 같다. 960 창에서 열이 가운데(좌우 80)면 툴바 내용도 그 열 안에 든다 | README D24 "툴바 안쪽·배너·토스트·대화상자 같은 열 기준"(`A-VIS-02`~`A-VIS-04`) |
| 열 | `--content-max` 800(가장자리 20 포함, 안쪽 760), 가운데. 위 `--space-16`, 아래 `--space-32` | README D24(사용자 결정 5), ADR-0001 |
| 입력줄 | `TextField` 28 + [불러오기](secondary 28, `loading` 가능), 사이 `--gap-sibling` 8. 스크롤 영역 `.main` 안 열 위에서 `position: sticky; top: 0`, 배경 `--bg`, 아래 `--space-8` 패딩, `--z-sticky` | foundations §7.2(sticky 주소 입력줄), `A-FEAT-R2`(520 높이에서 입력줄이 밀려 나감) |
| 상태 칸(힌트) | 입력줄 바로 아래 한 자리(ADR-0058). idle은 `url.pasteHint` caption 12 `--fg-muted`, 불러오는 중은 `resolve.loading`(같은 모양, `role=status` 안), 오류는 힌트를 대신하는 인라인 알림. 높이는 두 글 가운데 긴 쪽(겹쳐 둔 안 보이는 글). placeholder는 `url.placeholder`("치지직 영상 주소")라 힌트와 같은 말을 되풀이하지 않는다. 카드가 열리면 칸째 빠진다 | §2.4, §15(520 예산), DC-29 |
| 섹션 | 섹션 제목 body 13 600 `--fg`(h2), 오른쪽 보조 동작 ghost 24(`.edge-end`). 섹션 사이 `--space-24`, 제목↔그룹 `--gap-label` 6 | foundations §3.2(섹션 13·600 < 카드 15 < 화면 17), `A-FEAT-E3`(최근 영상 13/500 muted → 섹션 제목과 같은 급) |
| 그룹 머리(`list.group.running`·`queued`·`stopped`·`completed`: 받는 중 {n} · 대기 중 {n} · 받다 만 {n} · 완료 {n}) | caption 12 600 `--fg-muted`(h3), 숫자 tabular. 위 `--space-16` 아래 `--gap-label` 6. 첫 그룹은 위 0 | foundations §3.2(그룹 머리 600, 개수는 12px 보조색 허용 목록) |
| 그룹 상자 | `--surface`, `1px solid --separator`, `--radius-group` 10. 안의 행 사이 `1px solid --separator` | foundations §6.3 |
| 최근 영상 | 행 `--row-h` 36, 제목 body 13 기본 배율 두 줄 + 끝 말줄임(잘렸을 때만 포인터 툴팁, 큰 글자는 줄 제한 없음·툴팁 없음, ADR-0059) + 둘째 줄 caption `--fg-muted` "{kind} · {date}"(같은 이름의 회차 구별) + [다시 열기](ghost 24, `.edge-end`). 최대 `RECENT_MAX` 5개. hover `--surface-2`, 눌림 `--surface-pressed` | judgment §2.2-1(B의 T7), README D21, `G-REPEAT-R9` |
| 완료 그룹 접힘 | 완료 11개부터 기본 접힘(`Disclosure`, 삼각형 왼쪽), 머리에 "완료 23" + 최근 5개 미리보기 | README D39 |
| 가로 스크롤 | 어디에도 없다 | `design-gallery` |

강제: `design-gallery`(720×520·960×700 네 화면 스냅, 가로 스크롤 0, 정렬선 x 동일, 툴바 첫·끝 요소 상자 x), `design-lint` DL13(열 폭 미디어 쿼리는 허용 파일만), `frontend`(헤더 구성 표: 홈·설정·로그인), `R1`.

**고정 줄 예산(UI 개편 DC-34, ADR-0060)**: 툴바 + 주소 줄 + 카드 바닥 줄 합이 창 높이 × 0.50을 넘으면 주소 줄·바닥 줄 고정을 둘 다 풀고(`data-sticky="off"`), × 0.45 이하로 돌아와야 다시 고정한다. 주소 줄 아래 경계선은 내용이 그 밑으로 들어갔을 때만. 카드를 열면 고정 상태에서는 카드 위변을 주소 줄 밑에 맞추고 풀린 상태는 스크롤 0.

### 14.2 홈의 세 모습

```
(a) 빈 상태(첫 실행) — 열 안쪽 760
┌─ 치지직 영상 주소 ───────────────────────────────────── [불러오기] ┐ 28  url.placeholder
  {paste}로 붙여넣으면 바로 불러와요                                       caption url.pasteHint
  24
  다운로드                                                              13/600 list.title
  ┌──────────────────────────────────────────────────────────────────┐
  │ 32                                                               │
  │                   아직 받은 영상이 없어요                          │ list.empty.title display 17/22 600
  │                   8                                              │
  │             내 채널의 영상과 클립을 받을 수 있어요                   │ list.empty.scope body 13 muted
  │                   16                                             │
  │  ① 치지직에서 영상 주소를 복사해 주세요  ② 위 칸에 붙여넣어 주세요  ③ 화질을 고르고 받아 주세요 │ ol step1~3, 번호 배지, 가로 나열(좁은 레이아웃 세로)
  │ 32                                                               │
  └──────────────────────────────────────────────────────────────────┘
  목록을 비운 뒤에는 한 줄만: "다운로드 목록이 비어 있어요"(list.cleared)

(b) 불러오는 중 — 입력 잠금, [불러오기] 자리가 [취소], 상태 칸에 한 줄(ADR-0058)
┌─ https://chzzk.naver.com/video/1234567 ──────────────── [ 취소 ] ┐ 28   같은 단추, 같은 폭, secondary(빨강 금지), LOADER_DELAY_MS 뒤
  영상 정보를 불러오는 중                                                   상태 칸 role=status, resolve.loading caption muted(스피너 없음)
  (최근 영상은 같은 자리·같은 높이, [다시 열기] aria-disabled)

(c) 영상 카드 — 그룹 상자, 열 안쪽 760
┌──────────────────────────────────────────────────────────────────────┐
│ 불러온 영상                                                      [×] │ 머리 40(패딩 8 + IconButton sm 24 + 8, 좌 16), body 13 600, 밑선 separator
│──────────────────────────────────────────────────────────────────────│
│ 16                                                                   │
│ [빠른 다시보기] [19]                                                  │ 배지 18, 사이 4
│ 8                                                                    │
│ 금요 저녁 방송 - 신작 게임 첫 플레이 (2부)                              │ title 15/20 600, 2줄 말줄임
│ 4                                                                    │
│ 채널이름 · 10월 3일 오후 9:00 방송 · 3:12:45                           │ body 13 muted tabular(올해는 연도 생략, D49), 720에서 두 줄
│ 12                                                                   │
│ 구간      전체                              [구간 편집…]         │ 빠른 다시보기만: **구간 줄 하나**(`RangeSummary`, D67). 확정값이 있으면 `0:10:00~0:40:00 · 길이 0:30:00 [구간 편집…] [구간 지우기]`. 미리보기 섹션은 없다(구간은 창 전체 구간 편집 화면에서 고른다, range-editor.md). 일반 VOD·클립은 이 자리에 Disclosure inline 24 "미리보기"(**기본 펼침**, 열림은 앱 메모리에 기억, 표지 자리 16:9 `--surface-2` 최대 `--watch-max-h`, 가운데 [영상 보기]: 누르기 전에는 요청이 없고 누르면 `<video controls>`가 같은 자리에 선다)가 있다. 생방송·`notOwn`·`unknown`은 둘 다 없음(D66·D67)
│ 16                                                                   │
│ 화질      (●) 1080p  60fps  가장 좋은 화질               약 10.8GB     │ 라디오 행 28, 선택 `--accent-soft`(면은 값 열 x부터), 꼬리표 quality.best
│           ( ) 720p   60fps                               약 5.4GB     │
│           ( ) 480p   30fps                               약 2.1GB     │
│ 12                                                                   │
│ 저장 폴더  ~/Movies/치지직                                   [변경…]   │ FieldRow: 라벨 fg(카드 폼은 라벨 위, ADR-0051) · 값 muted selectable
│ 12                                                                   │
│ 파일 이름  [ [251003] 채널이름 - 금요 저녁 방송 - 신작 게… ] .mp4 [원래 이름으로] │ 입력칸 28 + 라벨 + ghost 24 .edge-end
│           저장될 이름: [251003] 채널이름 - 금요 저녁 방송 - 신작 게임 첫 플레이 (2부).mp4 │ filename.willSaveAs caption muted(최종 이름이 입력과 다를 때만)
│ 12                                                                   │
│ (카드 안 경고 Notice, 있을 때만)                                        │
│ 16                                                                   │
│──────────────────────────────────────────────────────────────────────│
│ 12                                         [닫기]  8  [받기] 8 ⌘↩     │ 바닥 52(패딩 12), secondary · primary, sticky bottom 0
└──────────────────────────────────────────────────────────────────────┘
  (카드가 열려 있으면 힌트·최근 영상은 숨기고, 다운로드 섹션은 카드 아래 24에서 이어진다)
```

- 종류 배지·"19"는 중립 면 + 12px 600 `--fg` 글자(README D10). 카드 상단 "불러온 영상"은 섹션 제목 급(13/600)이고 `h2`, 영상 제목은 `h3`(`A-FEAT-E5`·`E6`).
- 날짜·길이·크기 형식은 `content.md` §7(README D47~D50).
- (b)의 스켈레톤 카드 폐기 이유: NN/g "단일 모듈은 스피너", `A-VIS-19`(125px → 380px 점프). §17-2. 불러오는 중 표시는 상태 칸 글 하나뿐이다(한 사건 한 수단, 단추 안 스피너 없음, ADR-0058). 불러오는 동안 [취소] 누름 = 취소(입력 보존), 주소 칸 Enter = 아무 일 없음.

---
### 14.3 작업 목록

§3.2의 행과 그룹 머리로 구성된다. 정렬: 받는 중 → 대기 중 → 받다 만(일시정지·실패) → 완료(완료·건너뜀), 같은 그룹 안에서는 최신이 위(`app.md` §8.5). 그룹 이름은 `list.group.*`("받는 중 · 대기 중 · 받다 만 · 완료", README D43. "받다 만"은 [잠정], `content.md` §16-1).

| 항목 | 값 | 근거 |
|---|---|---|
| 행 | `article` `tabindex=0`(roving), `aria-label` = `a11y.jobStatus`(‘{제목}’: {상태}), 숫자·퍼센트 없음(진행은 행 안 `progressbar`의 `aria-valuenow` = 화면 `.job-pct`, ADR-0069). 탭 정지는 현재 행과 그 행 안 단추뿐이고 다른 행의 단추·[⋯]는 `tabindex=-1`(ADR-0071). 상태는 상태 줄 전체가 아니라 바뀌지 않는 낱말(실패는 오류 제목)이다. roving이지만 포커스 모드 role이 없는 예외(`platform.md` §12.2, M26). 패딩 `--space-12` 상하 · `--space-16` 좌우. 행 사이 separator | `A-DRIFT-K16`, foundations §4 |
| 제목 | body 13 `--fg`, **2줄까지**(`-webkit-line-clamp: 2`) + 끝 말줄임. 전체 제목에 닿는 경로는 [⋯] › "제목 전체 보기"(행 아래 인라인 펼침, 키보드·터치로 닿는다)와 행 포커스 시 `aria-label`. `title=`은 보조. 종류 배지는 제목 **뒤** | foundations §3.5, `G-INPUT-IN2`, `G-UGT-R*` |
| 동작 버튼 | 글자 버튼(ghost 24, 글자 `--fg`) + 아이콘(16, 은유 표). 사이 `--gap-sibling` 8. 취소는 글자 필수. [⋯]는 IconButton 24(`.edge-end`). 자기 줄(상태 줄 아래)이라 폭이 좁아도 접히지 않는다 | README D32, `G-INPUT-IN1`(항상 보이기, hover 노출 없음), WCAG 2.5.8 |
| hover | 작업 행에는 없다. 최근 영상 행·메뉴 항목·유령 버튼만 | README D21 |
| 터치 | `any-pointer: coarse`에서 버튼 40, 행 44. 동작 줄이 넘치면 `flex-wrap`으로 다음 줄 | foundations §5.1 coarse 블록, `G-INPUT-IN4` |
| 100행 넘음 | 완료 접힘(`COMPLETED_FOLD_AT` 11)으로 DOM을 제한한다. 가상화는 실측 뒤 | `G-LAUNCH-R9`, `G-REPEAT-R9` |

### 14.4 설정

```
┌ [←] 설정                                         [채널이름] [⚙]         ┐ 툴바 44 ([⚙]는 aria-current=page로 자리 유지)
│  열 안쪽 760, 위 16                                                        │
│  저장 위치                                                                 │ settings.storage 13/600
│  ┌────────────────────────────────────────────────────────────────────┐    │
│  │ 기본 저장 폴더        ~/Movies/치지직          [변경…] [Finder에서 보기] │ 36 │ 라벨 fg · 값 muted · secondary sm 둘(ADR-0049), 경로는 잘렸을 때만 툴팁
│  └────────────────────────────────────────────────────────────────────┘    │
│  24                                                                        │
│  받기                                                                      │ settings.download
│  ┌────────────────────────────────────────────────────────────────────┐    │
│  │ 동시에 받는 영상 수                                       [ 2 ▾ ]   │ 36 │ Select 28
│  │ 둘 이상이면 빨라질 수 있지만 인터넷을 더 많이 써요.                    │    │ settings.parallel.help caption muted
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 한 번에 받는 조각 수                                     [ 4 ▾ ]   │    │ settings.segments
│  │ 빠른 다시보기는 영상을 작은 조각으로 나눠 받아요. …                    │    │ settings.segments.help
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 모든 영상을 합한 최대 속도                        [ 제한 없음 ▾ ]   │    │ settings.totalRate Select 28(제한 없음 + 1·2·5·10·20·50·100 × OS 진법 MB, formatSpeed 라벨)
│  │ 여러 영상을 함께 받을 때 합쳐서 이 속도를 넘지 않아요. …              │    │ settings.totalRate.help(생방송 녹화는 제한하지 않는다고 적는다)
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 영상 하나의 최대 속도                              [ 제한 없음 ▾ ]   │    │ settings.jobRate (프리셋에 없는 저장값은 크기 순 자리에 한 칸 더해 보인다)
│  │ 영상마다 이 속도를 넘지 않아요. 받는 중인 영상에도 바로 적용돼요.       │    │ settings.jobRate.help
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 앱을 열면 받다 만 영상을 자동으로 이어받기                   (  ○)   │    │ settings.autoResume Switch 54×24
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 받는 동안 컴퓨터가 잠들지 않게 하기                         (●  )   │    │ settings.keepAwake
│  │ 끄면 한동안 자리를 비울 때 받기가 멈출 수 있어요. 화면은 꺼져도 돼요.    │    │ settings.keepAwake.help
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 받은 영상에 제목과 표지 넣기                                (●  )   │    │ settings.embedMetadata Switch
│  │ 파일 목록과 영상 보는 앱에서 제목·채널·날짜·표지가 보여요. …  │    │ settings.embedMetadata.help
│  └────────────────────────────────────────────────────────────────────┘    │
│  보기                                                                      │
│  ┌────────────────────────────────────────────────────────────────────┐    │
│  │ 글자 크기             (●) 기본   ( ) 크게   ( ) 아주 크게            │    │ RadioGroup 3개
│  │ (Linux만) 모양        (●) 시스템 ( ) 밝게   ( ) 어둡게               │    │ RadioGroup 3개(세그먼트 없음)
│  └────────────────────────────────────────────────────────────────────┘    │
│  계정                                                                      │
│  ┌────────────────────────────────────────────────────────────────────┐    │
│  │ 채널이름                                  ([다시 연결]) [로그아웃…] │    │ 라벨 fg(채널 이름). [다시 연결]은 오프라인일 때만
│  │ 허가받은 채널이에요 · 마지막 확인 오후 8:12                            │    │ account.scope·account.lastSeen caption muted
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 편집자                                          [초대 주소 만들기] │    │ editors.title · 상태 하나(editors.empty 등) · secondary sm
│  │ 영상 받기를 맡긴 사람이 없어요.                                       │    │ editors.empty caption muted
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 편집자이름1                                          [편집자 빼기] │    │ 편집자마다 한 행, secondary sm(editors.remove)
│  │ 10월 3일부터                                                          │    │ editors.since caption muted
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 맡은 채널                                                           │    │ 맡은 채널이 있을 때만(delegated.title)
│  │ 맡은 채널의 영상과 클립도 받을 수 있어요.                              │    │ delegated.help
│  │ 채널이름1                                       [편집자 그만두기] │    │ 채널마다 한 행, secondary sm(delegated.leave)
│  └────────────────────────────────────────────────────────────────────┘    │
│  ▸ 고급                                                                    │ settings.advanced Disclosure 36, 삼각형 왼쪽, 제목은 h2
│  이전 버전                                                                 │
│  ┌ … [폴더 고르기…]  마지막 가져오기: D:\…\chzzk ───────────────────────┐    │
│  정보                                                                      │
│  ┌────────────────────────────────────────────────────────────────────┐    │
│  │ VOD 클립 다운로더 · 버전 0.1.2                  [업데이트 확인] [정보 복사] │    │ 7요소
│  │ 최신 버전이에요 · 마지막 확인 오후 8:12                                 │    │ status 한 줄
│  │ ▸ 복사할 내용                                                        │    │ Disclosure inline, 기본 접힘(펼치면 caption → ReportBlock)
│  │────────────────────────────────────────────────────────────────────│    │
│  │ 개인정보 처리방침↗  오픈소스 라이선스↗  설정 폴더 열기  로그 폴더 열기 │    │ Link 줄(웹 둘 + 폴더 둘, 사이 16, ADR-0050)
│  │────────────────────────────────────────────────────────────────────│    │
│  │ (NOTICE_UNOFFICIAL 긴 판)                                            │    │ body 13 muted read 20
│  │ © 2026 {owner}. 모든 권리 보유.                                       │    │ copyright 상수
│  └────────────────────────────────────────────────────────────────────┘    │
│  32                                                                        │
└────────────────────────────────────────────────────────────────────────────┘
```

| 규칙 | 값 | 근거 |
|---|---|---|
| 섹션 순서 | 저장 위치 · 받기 · 보기 · 계정 · 고급(접힘) · 이전 버전 · 정보(키 `settings.*`) | 자주 쓰는 것 → 드문 것. 고급은 접힘(UT6, NN/g 점진적 노출 2단) |
| 행 | §6.2 FieldRow. 최소 36. 라벨 fg, 도움말 caption muted, 컨트롤 오른쪽 | foundations §5.1 `--row-h` |
| 즉시 저장 | 바꾸는 순간 저장. 저장 실패는 B2. 예외는 쿠키와 파일 이름 규칙 입력(입력칸 + [저장], 검증 오류는 칸 아래 inline) | K14 |
| 고급 섹션 | `Disclosure` 제목 `settings.advanced`("고급")이 `h2`를 가진다. 펼치면 그룹 상자 안에 `settings.cookie.*`의 다섯 가지(이유 · 저장 위치 · 값의 힘 · 사칭 경고 · 끝내는 길) + `SecretField` 둘 + [저장](secondary) [값 지우기](secondary danger: 확인 없이 곧바로 지운다, ADR-0049) + 상태 글 + "도움말 보기: 값을 찾는 방법" 링크. 개발자 도구 단축키는 `{devtools}`(`platform.md` §20). 쿠키 입력은 사용자가 펼쳤을 때만 DOM에 있다. 오류의 [네이버 로그인 정보 넣기…]·[다시 넣기…]는 설정을 열고 이 절을 펼친 뒤 첫 SecretField에, [네이버 로그인 정보 켜기…](저장됨·꺼짐)는 사용 스위치에 포커스한다(스위치가 비활성이면 첫 SecretField). 사용 스위치는 저장 상태 글을 `aria-describedby`로 갖는다. 저장된 값이 없던 상태에서 처음 [저장]하면 사용 스위치도 켜진다(`app.md` 구현 중 변경 130) | `G-PRIVACY-R1`·`G-PRIVACY-R4`, `A-FEAT-D5`, `app.md` 구현 중 변경 130 |
| 계정 행 | 채널 이름(fg) / `account.scope`("허가받은 채널이에요") · `account.lastSeen`(caption muted) / [로그아웃…]. 오프라인이면 `account.offline`이고 [로그아웃…] 앞에 [다시 연결](secondary sm, 앱에서 다시 연결하는 유일한 자리. 툴바 계정 메뉴는 UI 개편 DC-03 ③④로 없앴다) | judgment §2.2-7(B의 C8 행), `worker.md` 11.7 |
| 편집자·맡은 채널 행 | 편집자 머리 행(상태 하나 + [초대 주소 만들기] secondary sm) · 편집자마다 행([편집자 빼기] secondary sm) · 맡은 채널이 있을 때만 머리 행 + 채널마다 행([편집자 그만두기] secondary sm, ADR-0049). 실패는 그 행 안 inline danger | delegation.md §4·§5.6, app.md 구현 중 변경 81 |
| 파일 이름 규칙 행 | 받기 그룹의 마지막 행. `SettingsRow`(라벨 `settings.fileNameTemplate` + 도움말 `settings.fileNameTemplate.help`) + 입력칸 + [저장](secondary sm, 저장된 값과 다를 때만 그린다) + [기본값으로](secondary sm, 입력이 기본 템플릿이 아닐 때만, ADR-0049). 칸 아래 caption muted `settings.fileNameTemplate.preview`(영상 예시 한 줄, 150ms 디바운스, 읽을 수 없으면 비운다. 타이핑 중 오류 없음). [저장] 때 새로 검증해 `Notice inline danger`(`role="alert"`) + `aria-invalid` + 포커스. Enter에 동작을 달지 않는다 | `filename-template.md` §5.1, `app.md` 구현 중 변경 95 |
| 보기 | 글자 크기(RadioGroup 기본/크게/아주 크게, `data-text-scale`), Linux만 모양 RadioGroup. macOS·Windows에는 모양 행이 없다 | README D7·D28, §6.3 |
| 정보 7요소 | 앱 이름 · 버전 · [정보 복사] · 비공식 고지(`NOTICE_UNOFFICIAL`) · 처리방침 · 오픈소스 라이선스(행 값은 사용하는 고지마다 `이름 버전 (라이선스)`를 ` · `로 잇는다: Lucide, PV-6L부터 hls.js) · 저작권 줄(`copyright`). [업데이트 확인]·[문제 보고용 정보 복사] secondary sm + 상태 줄. 링크 줄(ADR-0050): `features.auth` 속성이 참일 때 [개인정보 처리방침]·[오픈소스 라이선스](웹 링크, Worker `/privacy`·`/licenses`) + 늘 [설정 폴더 열기]·[로그 폴더 열기](폴더 링크). `/licenses`는 라이선스 행의 항목 전부를 전문과 함께 싣는다(worker 시험 `licenses-parity`, DC-80). 머리 행 바로 아래·링크 줄 앞에 [복사할 내용] `Disclosure inline`(`about.preview.title`, 기본 접힘, 열림 상태 저장 없음): 펼치면 caption(`about.preview.caption`) → `ReportBlock`(components §2.35, 글 = [문제 보고용 정보 복사]가 복사할 빌더 출력, 펼침에 command 0). Tab 순서 [복사] → 펼침 요약 → 링크 줄, 블록은 Tab을 받지 않는다(AF-07) | brief §6.14-4, README D34·D57, ADR-0050, app.md 구현 중 변경 168 |
| 경로 | 가운데 말줄임, `.selectable`, 복사는 원문. 로그·설정 폴더는 폴더 링크로만 연다(경로 안내 문구 없음, ADR-0050) | `platform.md`, `G-PRIVACY-R14` |

강제: `frontend`(플랫폼별 행 노출: Linux 모양 행·macOS "Finder에서 보기"), `design-copy`(고지 문자열 동일, 금지어), `design-gallery`.

### 14.5 Worker 페이지에 적용되는 패턴

Worker는 JS가 없다(README D52). 이 문서의 패턴은 다음으로 대응된다. 골격·랜딩 구조·OG·휴대폰 진입은 `web.md`가 소유한다.

| 앱 패턴 | Worker 대응 |
|---|---|
| 토스트·배너(§1) | 일회 알림 flash 하나, h1 앞 고정 위치, 자동으로 사라지지 않음(60초 쿠키). 오류 페이지의 헤더 nav에는 [로그인]이 없다(앱 로그인 실패 계열에서 엉뚱한 길을 열지 않게, `web.md` §6.2) |
| 인라인 오류(§6) | 같은 페이지 400 재렌더 + 입력 보존 + 필드 옆 오류 + `<main>` 첫 요소 오류 요약("확인해 주세요") + `<title>` "오류: " 접두 |
| 대화상자(§5) | 확인 **페이지**(차단만). 왼쪽 빨간 글자 폼 버튼 [차단], 오른쪽은 링크 "허가한 채널 목록으로"(웹에는 Enter 기본 버튼이 없어 채움이 없다, `web.md` §7.3) |
| 비활성·사유(§6.4) | 비활성 대신 설명 문장 + 링크 하나 |
| 상태 stale(§2) | 내 기기 목록의 "마지막 확인 {time}" |
| 로그인 첫 화면(§13) | 랜딩 [치지직으로 로그인] 위 고지(받는 것·쓰는 곳·받지 않는 것·끊는 길) + 처리방침 링크(`G-PRIVACY-R17`), 확인 페이지, 거부 페이지(이름·ID·관리자 안내·"허가를 받은 뒤 앱에서 [다시 시도]") |
| 열 800(§14.1) | UI 페이지(로그인·관리)는 `--content-max` 800, 읽기 페이지는 `--reading-max` 680 + `data-scale="reading"` |

근거: brief §6.13-3, README D53·D54, `G-WEB-R17`~`G-WEB-R25`. 강제: `worker`(PRG·flash·오류 요약·멱등 테스트, 골격 meta), `R8`.

---

## 15. 720과 960의 반응

분기는 폭 600 하나(foundations §8 [잠정]). 720~960 사이에는 미디어 쿼리가 없고 열 폭 하나로 흡수한다. 좁은 레이아웃은 `layout.css`의 두 블록(`@media (max-width: 599px)`과 `:root[data-text-scale="x-large"]`)이 같은 선언으로 켠다 — `x-large`는 뷰포트를 바꾸지 않아 미디어 쿼리만으로는 켜지지 않는다.

| 조건 | 바뀌는 것 | 근거 |
|---|---|---|
| 960×700(기본) | 열 800이 가운데, 좌우 80. 툴바 내용도 열 안쪽 x에 정렬 | README D24 |
| 720×520(최소) | 열이 창을 채운다(안쪽 680). 작업 행은 제목·막대·상태·동작이 각자 줄이라 접힐 것이 없고, 상태 줄 조각이 길면 말줄임. 카드 메타 줄은 두 줄로 접힘(`flex-wrap`) | `app.md` §8.3·§8.11, `A-FEAT-R8`(숨김과 줄바꿈 모델 둘 → 줄바꿈 하나. "조각 …" 숨김 규칙은 폐기: 폭을 알 길이 컨테이너 쿼리뿐이고 그것은 DL13이 막는다) |
| 높이 520 | 세로 예산(카드 열림, 힌트·최근 숨김): 툴바 44 + 위 16 + 입력줄 28 + 8 + 섹션 간격 24 + 카드[머리 40 + 16 + 배지 18 + 8 + 제목 20 + 4 + 메타 32(두 줄) + 16 + 화질 3×28 + 12 + 폴더 28 + 12 + 파일 이름 28 + 16 + 바닥 52] = **506**이다. 이 조합은 미리보기 섹션이 없는 카드(라이브·HLS 클립·`notOwn`·`unknown`)에만 해당한다. 섹션이 있는 카드는 **기본 펼침이라 재생 전에도 표지 자리(16:9, 최대 `--watch-max-h` 360)가 더해진다**(preview-ux2 §9.1, D66) [잠정: 계산값, 갤러리 측정으로 조인다]: 일반 VOD·클립(통짜 mp4)은 표지 자리 360 + 패널 간격 8이 506에 더해져 약 **910**이고, 빠른 다시보기는 섹션이 없어지고 구간 줄 하나(28 + 위 12 = +40)가 506에 더해져 약 **546**이다(D67: 구간은 창 전체 편집 화면에서 고르며, 그 화면의 높이 예산은 range-editor.md §6.2 표를 따른다. 타임라인을 확대하면 범위 막대 24(`--hit-min`)가 패널에 더해져 영상이 그만큼 줄고 [전체 보기]가 패널 머리에 나온다, RE-4). 이전의 약 1000에서 크게 줄어 720×520 첫 화면에 [받기]까지 거의 든다. 일반 VOD·클립은 720×520 첫 화면에는 표지 자리의 일부만 든다(960×700에서는 카드 위쪽이 약 290이라 표지 자리와 막대 윗부분까지 든다). 빠른 다시보기 카드는 표지 자리·막대·칸 줄이 없고 구간 줄 단추만 든다. 화질·폴더·이름은 스크롤해야 보이고, [받기]는 sticky 바닥 줄이라 늘 보인다. 카드가 열려 있는 동안 `.main`의 `scroll-padding-bottom`이 sticky 바닥 줄을 비켜 가므로 구간 줄 단추나 표지 자리의 [영상 보기]로 Tab해도 바닥 줄에 가리지 않는다. 토큰 그대로 [받기]가 첫 화면 안에 드는 조합은 506인 것(제목 1줄·화질 3·경고 없음·배너 없음·섹션 없음)뿐이고, 제목 2줄(+20)·화질 5(+56)·경고 1(+48)·배너 B1(+48) 중 하나만 있어도 넘친다. 그래서 카드 바닥 줄을 `position: sticky; bottom: 0`으로 두어 **어떤 조합에서도 [받기]가 보인다**(foundations §8) | `A-FEAT-R2`. 확인: `design-gallery` 720×520 카드 스냅의 고정 데이터는 **최악 조합**(배너 B1 + 두 줄 제목 + 화질 5 + 경고 1)이고 [받기]가 뷰포트 안 |
| 1440 이상 | 열은 800에서 멈춘다. 행이 과하게 길어지지 않는다 | B 약점 4(judgment §1.4) |
| 좁은 레이아웃(600 미만 또는 `x-large`, Windows 텍스트 225% ≈ 320×231, Worker 휴대폰) | FieldRow 라벨이 컨트롤 위로(1열), 동작 칸도 줄을 바꾼다. 빈 상태 3단계 세로. 대화상자·토스트는 `calc(100% - 2 * var(--edge))`(대화상자 층의 칸이 창 크기에 묶인다), 대화상자 본문 스크롤. 버튼 줄은 `flex-wrap`(라벨 안 줄바꿈 없음). **주소 입력줄·카드 바닥 줄은 고정을 풀고 내용과 함께 흐른다**([받기]는 카드 끝에서 스크롤로 닿는다), 구간 편집 화면은 머리째 레이어가, 대화상자는 상자 전체가 스크롤된다(제목·단추 줄이 상자 높이를 넘어도 상자 밖으로 나가지 않는다, 열릴 때 주 단추로 스크롤). 버튼 줄(대화상자·편집 화면 머리·알림)의 단추는 라벨이 줄 폭보다 길 때만 라벨 안에서 줄을 바꾼다(가로 스크롤 0 우선). **툴바는 고정 한 줄로 남는다**: 자리가 모자라면 앱 이름 → 계정 메뉴 채널 이름 순으로 말줄임, [←]·제목·[⚙]는 줄지 않는다(모든 레이아웃 공통 규칙). 토스트가 떠 있으면 스크롤 영역 끝을 실제 토스트 높이만큼 비운다. 가로 스크롤 0 | WCAG 1.4.10(320px 리플로우, "strongly suggested … static positioning"), foundations §8, UI 개편 Y4 |
| `any-pointer: coarse` | 컨트롤·행 높이는 토큰 블록이 올린다(§14.3). 레이아웃 분기는 없다 | foundations §5.1 |

강제: `design-gallery`(720×520·960×700·320×231·`x-large`·coarse 흉내에서 axe + 가로 스크롤 0 + 지정 요소 뷰포트 안(기본 글자·마우스 조합) + 나머지 조합은 "스크롤로 닿음 + 가로 스크롤 0"), `design-lint` DL13(폭 미디어 쿼리는 허용 파일만, 두 블록 동일), `R1`(네 장).

```
720 창                                      960 창
┌────────────────────────────────┐          ┌──────────────────────────────────────────┐
│20│ 열 안쪽 680                │20│          │  80  │  열 800(안쪽 760)        │  80  │
│  │ [입력칸         ][불러오기]│  │          │      │ [입력칸              ][불러오기] │      │
│  │ 행: 제목… [배지]     1080p │  │          │      │ 행: 제목… [배지]            1080p │      │
│  │ ████████░░░░░░        58% │  │          │      │ ███████████░░░░░░░░         58%  │      │
│  │ 받는 중 · 2.3GB / 4.0GB ·… │  │          │      │ 받는 중 · 2.3GB / 4.0GB · 12.4MB/s · 약 2분 남음 │      │
│  │          [일시정지][취소][⋯]│  │          │      │                  [일시정지][취소][⋯] │      │
└────────────────────────────────┘          └──────────────────────────────────────────┘
(두 폭에서 줄 구성이 같다. 720에서는 상태 줄이 말줄임된다)
```

---
## 16. 강제 수단 요약

| 수단 | 이 문서에서 거는 것 |
|---|---|
| `frontend` | Notice 하나(`tone × variant`), role 매핑, Toaster(하나·대기열·타이머·비대체), AppBanners 우선순위 표, 상태 6종 × 화면 표, 로딩 훅 가짜 타이머(`LOADER_*`), ProgressBar(퍼센트 상시·scaleX·단조·100% 금지·`aria-valuetext`), `jobs.ts` 상태 → 조각·버튼 표, 지연 삭제 되돌리기(닫힘 시점), Dialog(채움 1·순서·Enter·Esc·포커스·8종 표 대조), FieldRow 색 클래스, 검증 시점, 비활성 사유, URL 추출 골든, IME 옛 순서, 포커스 이동(F-4·F-5·F-6), `errorCopy`(버튼 열 1:1·helpId 전수), AuthReason 전수(버튼 하나·계속 문구), 로그인 뷰 네 키, 플랫폼별 설정 행, 헤더 구성 표(⚙ 자리 유지), 업데이트 상태 표, 취소 라벨·확인 조건 |
| `design-gallery` | 네 화면 + 로그인 × 720×520·960×700·320×231 × 라이트·다크·forced·reduce·contrast·coarse·x-large × 플랫폼 고정 데이터(macOS·Windows), axe, 가로 스크롤 0, 정렬선 x(툴바 첫·끝 요소 포함), 고지 요소·[받기] 뷰포트 안(기본 조합), 토스트·배너 x = 열 x, 토스트 중 마지막 행 가림 없음, 상태 6종·행 상태 전부·대화상자 8종(D6 제외)·빈 상태 2종 |
| `design-copy` | 상태 조각 명사형, 숫자+단위 format만, 코드·HTTP 금지, `ol` 번호, 고지 동일, 단축키 기호 직접 금지, `v\d`·"자동으로 업데이트" 금지, 이 문서의 키 인용 ↔ deck 패리티(DC10) |
| `design-lint` | ms·px 리터럴, `setTimeout(…, 숫자)`, 입력칸 Enter keydown, `isImeKey` import, `accent-color`, `translate(-50%`, `outline: none`, hover 노출(`G-INPUT-IN1`), `title=` 허용 목록(`G-INPUT-IN2`), 오버레이 `backdrop-filter`, 폭 쿼리 파일·두 블록 동일 |
| `design-icons` | 톤 아이콘 고정, 은유 유일성 |
| `rust` / `tauri` | `Meter` 250ms, `clear_finished` 파일 보존, URL 추출 골든, `should_notify`, Dock 집계, `visible:false` |
| `worker` | PRG·flash·오류 요약·멱등, 확인 페이지(폼 버튼 왼쪽·링크 오른쪽), 고지 위치, 오류 페이지 nav |
| `e2e-web` | 첫 실행 흐름, 드롭 없이 붙여넣기만으로 완주, 브라우저 키 차단, `errors.spec.ts` 전수 |
| 리뷰 | `R1` 네 장 스크린샷, `R6` 대화상자 대조표, `R7` 알림 단·한 사건 한 수단, `R8` Worker 키보드 완주, `R10` D62 과업 추가 |

---

## 17. 구현 중 변경(이 문서가 app.md·옛 ui-visual.md·보고서와 다르게 정한 것)

1. **토스트는 최대 3장 쌓여 보이고 넘치면 대기열**이다(ADR-0075, 이전 "한 번에 하나"를 바꿈). 정보 토스트만 새 정보 토스트에 바뀐다.
2. **불러오기 중 스켈레톤 카드를 쓰지 않는다**(`app.md` §8.2). [불러오기] `loading` + 입력줄 아래 한 줄 + [취소]로 바꾼다. 근거: NN/g "단일 모듈은 스피너"(`E-KO-B1`), `A-VIS-19`(125px → 380px 점프). `app.md` 구현 중 변경 67 (가).
3. **시간 임계값은 토큰이 아니라 상수**(foundations §14, `app/src/lib/timing.ts`)다. CSS가 아니라 JS 타이머가 쓰는 값이고 `design-tokens`의 ms 토큰 집합을 흐리지 않기 위해서다. 가짜 타이머 테스트가 지킨다.
4. **빈 상태는 남는 높이를 채우지 않는다**(옛 ui-visual §8 "최소 160" 폐기). 고정 패딩 `--space-32`. 160은 토큰에 없고 채우기 규칙은 `A-FEAT-F4`처럼 지켜지지 않았다. "처음"과 "비운 뒤"를 나눈다.
5. **FieldRow 색 역할을 라벨 `--fg` · 값 `--fg-muted`로 고정**했다(`A-FEAT-E2`). A 후보의 카드(라벨 muted)는 뒤집었다. 근거는 macOS 시스템 설정·폼의 label/secondary 구조(`E-APPLE-11`). `components.md` §2.26이 같은 값이다.
6. **로그인 화면의 확인 코드·폴링 표현을 없앴다**(`app.md` §8.9, `worker.md` 11.7의 옛 `auth.pending.code`). 루프백(RFC 8252 §7.3, v0.3.0에 구현, `app.md` 구현 중 변경 65·66)을 따른다. `pending`의 남은 시간은 유지하고, 90초 뒤 stuck 안내·[다시 로그인]과 수신기 실패(`receiver`) 화면은 구현을 그대로 받았다. 상태별 버튼(§13 표·규칙 5·6)도 `loginScreen`이 하는 그대로 적었고 명세와 코드의 차이는 남기지 않는다(2026-10-10 사용자 결정).
7. **완료 행 버튼은 [열기] 다음 [폴더에서 보기]**다(README D39). `G-HANDOFF-H1`의 반대 순서는 쓰지 않는다. "파일 열기" 라벨은 "열기"로 줄인다.
8. **대화상자의 안전한 쪽 = 아무것도 하지 않은 것과 같은 결과**로 하나다. 초안의 보조 규칙("둘 다 안전하면 연 목적")과 `components.md` 초안의 "목적이 파괴적이 아니면 그것이 채움"은 D3·D5에서 반대 답을 내서 지웠다. D5 [나중에]·D3 [나중에]가 채움이다. `A-FEAT` P0(4)가 지적한 것은 기준 부재이고 기준은 D36이 정했다.
9. **대화상자 포커스는 늘 오른쪽 버튼**이고 링은 `:focus-visible` 휴리스틱이다. 초안의 "포인터로 열면 컨테이너에 포커스 + `<form method=dialog>`"는 Enter가 어느 버튼을 누르는지 DOM 순서에 끌려가 지웠다(`A-VIS-26`은 휴리스틱으로 해소). Esc는 `onclose`만 부른다.
10. **카드가 열려 있으면 힌트·최근 영상을 숨긴다.** 520 높이 예산(§15) 때문이다. 최근 영상 숨김은 `app.md` §8.1과 같고 힌트 숨김은 이 문서가 더했다.
11. **카드 머리는 40**(패딩 8·닫기 24)이고 바닥 버튼 줄은 sticky다. 초안의 "머리 36 예외"와 "토큰 그대로 2px 넘침" 계산은 합이 틀렸고(검토 U-03) sticky로 모든 조합을 덮는다.
12. **빈 상태에 아이콘이 없다**(B·C 후보의 `download` 32). README D32(32 없음)와 "다운로드 화살표는 앱 마크가 독점"(foundations §9.1)을 따른다.
13. **입력줄은 sticky**다(`app.md`는 미정, `A-FEAT-R2` 제안). 스크롤 영역 `.main` 안 `top: 0`에 붙고 `--z-sticky`를 쓴다. 긴 목록을 내려도 붙여넣을 자리가 보인다(UT1·UT7).
14. **`.part`가 있는 취소는 크기와 무관하게 확인한다.** `app.md` §8 D2 조건(512 MiB 미만 즉시)은 폐기했다(검토 U-10: 오누름이 손실로 직결, [일시정지] 옆 버튼). 대기 취소만 즉시·`neutral`. `app.md` 구현 중 변경 67 (나).
15. **덮어쓰기는 확인 대화상자 D7**을 거친다(검토 P2-20: 기존 파일 삭제는 비가역). 초안의 "보고 미리보기" 대화상자는 없앴다(복사는 즉시 + 라벨 전환).
16. **작업 행은 제목 2줄·배지 뒤·동작 자기 줄**이다(검토 U-14·U-25·U-10). 행 높이 산식은 §3.2.
17. **설정 화면에서 [⚙]를 숨기지 않고 `aria-current="page"`로 둔다**(검토 U-15, `A-FEAT-A3`·`A6` 재발 방지).
18. **업데이트 배너의 [나중에]를 뺐다**([×]와 같은 일, 검토 U-21). 업데이트 실패 배너는 danger가 아니라 warning(계속 쓸 수 있다).
19. **Linux 모양·글자 크기 선택은 RadioGroup**이다(세그먼트 컴포넌트를 만들지 않는다, 검토 P1-17·adv P2-9).
20. **파일 이름 되돌리기 버튼은 [원래 이름으로]**(검토 U-35: "되돌리기"는 목록 지우기 토스트의 말).
21. **거부 화면 아이콘은 앱·웹 모두 `circle-x`(danger)**다(막힌 것 = danger, `components.md` §2.12. 검토 P2-12·U-12).
22. **(c) 열은 App이 소유한다**(J7). `<main class="main"><PageContainer>{배너}{화면}</PageContainer></main>`이고 뷰(홈·설정·로그인)는 자기 열·좌우 패딩·폭 미디어 쿼리를 두지 않는다. 배너는 열의 첫 요소다. 입력줄 sticky(`top: 0`, `--z-sticky`)가 목록 스크롤 내내 붙으려면 `InputPanel`(래퍼 없는 fragment)과 다운로드 목록이 같은 열 부모 안에 직접 있어야 하고, 카드와 `.main` 사이 조상에 `overflow`를 두지 않는다. `.main`은 `scroll-padding-top`을 입력줄 높이만큼 두고, 토스트가 보이는 동안 `padding-bottom`을 늘려 마지막 행 버튼이 가리지 않게 한다.
23. **(c) 지연 삭제(J11).** 완료·건너뜀(`.part` 없음)의 [목록에서 지우기]·Delete는 `jobs` store의 숨김 집합에 즉시 넣고 토스트 `toast.removed` [되돌리기]를 낸다. 토스트가 목록에서 빠질 때(`onclose(reason)`) `reason !== 'action'`이면 `removeJob(id)`를 부른다. 동작 있는 토스트는 대체되지 않고 줄을 선다. [완료 항목 지우기]는 그때의 완료·건너뜀 id 전부를 숨기고 `toast.removedMany {n}`을 낸다. 닫힐 때 **숨긴 id마다** `removeJob`을 부른다(그 사이 끝난 작업을 지우지 않게 `clear_finished`를 부르지 않는다). 실패 항목과 받는 동안 생겨 건너뛴 항목은 `.part`가 있으면 D2, 없으면 지연 삭제다. 취소 D2의 조건은 크기와 무관하게 `.part`(받은 바이트 > 0)가 있느냐다(§17-14), 크기 임계 상수(512 MiB)는 지웠다.
24. **(c) 완료 토스트는 홈이 아니고 창이 활성일 때만 낸다**(J12). `ui.view !== 'home' && ui.windowFocused`. 홈에서는 행 상태만 바뀌고, 창이 비활성이면 OS 알림(Rust `should_notify`)이 대신한다.
25. **(c) 빈 상태 두 종류(J13).** 작업이 0개이고 설정에 기록이 없으면(`recentVods.length === 0 && lastUrl == null`) 첫 실행(`list.empty.title`·`list.empty.scope`·`ol` step1~3), 있으면 비운 뒤(`list.cleared` 한 줄)다. 아이콘은 없다(§17-12). 설정 dto가 아직 없으면 어느 쪽도 그리지 않는다("로딩 중에 없음을 먼저 보이지 않는다").
26. **(c) 입력줄 아래 `{paste}` 힌트는 늘 한 줄이다**(J15). `url.pasteHint`의 `{paste}`는 `shortcutText(platform.os, 'paste')`이고 카드가 열렸거나 불러오는 중이면 숨긴다. 최근 영상이 없을 때 따로 줄을 더하지 않는다. 최근 영상의 둘째 줄은 `recent.meta {kind} · {date}`(date는 `formatKstDate`)이고 date가 없으면 종류 글자만, kind도 없으면(옛 항목) 둘째 줄이 없다. `kind`·`date`는 `settings.json`에 영속한다(ADR-0017).
27. **(c) D7 덮어쓰기(J17).** 카드의 같은 이름 안내(warning Notice) 안 RadioGroup(`conflict.number`/`conflict.overwrite`)에서 "덮어쓰기"를 고르면 [받기]가 `OverwriteDialog`(이름 = 저장될 파일 이름 + `.mp4`)를 열고 확인 뒤 enqueue한다. 건너뜀 행의 [덮어쓰고 받기…]도 같은 대화상자를 거쳐 `jobs.act(id, 'overwrite')`를 부른다. 대화상자는 카드와 행이 각자 하나씩 둔다.
28. **(c) 불러오기 로딩은 [불러오기] `loading` + 입력 잠금 + 입력줄 아래 한 줄 Notice(`resolve.loading`) + [취소]다**(J16, §17-2의 구현). 스피너와 한 줄은 `useDelayedLoading`으로 300ms 뒤에 뜨고 뜨면 400ms는 유지한다. 입력줄 form이 `aria-busy`가 되고 스피너는 버튼 안 하나뿐이다. 카드의 [닫기]는 머리 [×]와 바닥 두 곳이다.
29. **(c) D6 데이터 요금(J19)은 v1.1이라 키·화면·갤러리가 없다.** 서비스 공지 B5·종류 차단·서킷(J21)은 앱에 공지 데이터가 없어((e) Worker `/notice` 뒤) 배너 우선순위 표(§1.4)에 자리만 있고 그리지 않는다. 연결 대기·회복·멈춘 지 30일 행(J2)은 (f)로 넘겼다(governance §12 (c) 2).
30. **(c) 완료 · 파일 없음 행의 [처음부터 다시 받기]는 아직 없다.** §3.2 표에는 있지만 매니저 `resume`이 `completed`에 `invalidInput`을 돌려줘 버튼을 달 수 없다. 달려면 Rust 변경이 필요해 이월한다(§3.2의 나머지 구성은 구현됐다).
31. **(c) 파일 이름 행의 [원래 이름으로]는 이름이 원래와 다를 때만 그린다**(ghost sm `.edge-end`, `filename.reset`). §6.4가 사유 없는 비활성을 숨기라고 하므로 원래 이름이면 버튼이 없고, §6.5 목업은 이름을 바꾼 뒤의 모양이다. 누르면 입력이 제안 이름으로 돌아가고 버튼은 사라진다(`receive.test.ts`가 고정한다). 완료 그룹 머리는 components §7-36 (가)의 `Disclosure variant="group"`이다(§14.3).
32. **(d) 표 안 키 이름을 deck 기준으로 바로잡았다.** 대기 항목 [취소]는 `common.cancel`(옛 action.cancelQueued), 클립보드 제안은 `url.clipboard.title`, 드롭 오버레이는 `url.dropHere`다. 종류 차단·서킷 문구는 기능이 (f) 이후라 키 없이 문장으로 둔다(`content.md` §19-15). 다른 표와 와이어프레임의 동작은 바뀌지 않았다.

33. **(f) 연결 대기·회복·멈춘 지 30일 행이 생겼다**(§3.2 표의 세 행). 연결 대기는 `phase = waitingNetwork`(`running` 안, 상태가 아니다)이고 퍼센트는 P-4 바닥을 따라 처음 보인 값을 유지한다. 진입은 polite 알림 한 번(스냅샷으로 이미 대기 중인 작업은 알리지 않는다). 회복 줄은 `waiting → running`으로 벗어나고 머문 시간이 `RECOVERY_SILENT_MS` 이상일 때만 `RECOVERY_NOTICE_MS` 동안 뜬다(일시정지·실패·삭제로 벗어나면 회복이 아니라서 줄이 없다). 멈춘 지 30일 줄은 paused·interrupted·failed + `stoppedAt` + `partialBytes > 0` + 지난 일수 ≥ `STALE_DAYS`일 때이고, 실패 작업에서는 오류 본문 아래에 따로 한 줄을 더하며 일시정지·중단에서는 본문이 된다. 같은 단계에서 §1.4 배너 순위에 엔진 경고(④)가 들어왔고(B4 진행 뒤, B5 앞), 설정 › 받기에 `settings.keepAwake` 토글, 받는 중 그룹 머리 옆 `power.keepingAwake` 한 줄이 생겼다. 근거 platform.md §15·§22 26~45, ADR-0024.
34. **(UI 개편 M1, DC-09) 포커스 링 예외와 잘림.** §9 F-8에 `tabindex=-1` ↔ `data-focus-container` 짝 규칙(정적 검사 `ui/focus-container.test.ts`, 흡수 뿌리 두 예외)을, F-11에 자르지 않는 상자·대화상자 첫 포커스 링 규칙을 더했다. 사양 09.2의 "겉 상자가 링을 그린다"는 구간 편집 영상 자리 `.videobox`의 `overflow: hidden`을 떼고 안의 영상·자리가 반경을 물려받게 해서 이뤘다: 겉 상자가 `:has()`로 링을 따로 그리면 안의 대상이 자기 링(잘린 채)을 여전히 가져 `outline: none`을 컨테이너 밖에 써야 하고(DL8) 하네스도 대상 자신의 링을 먼저 잰다. 링 위치는 같다(대상 = 상자 크기).

35. **(UI 개편 M8, DC-51·DC-55·DC-57·DC-58·DC-59) 작업 목록.** §3.2에 줄 순서·퍼센트 칸 규칙(DC-51, 현행을 사양으로 고정), §10.3에 행 오류 동작·원문 펼침·파일 없음(DC-55), §14.3 행 이름에서 퍼센트를 뺐고(ADR-0069) 탭 정지·↑↓ 규칙(ADR-0071), §8 목록 키 행을 고쳤다. 잠자기 방지 줄은 ADR-0070. 근거 app.md 구현 중 변경 162.

초안 §18(충돌)·§19(foundations 요청)은 편집에서 모두 닫혔다: foundations §5.2(`--label-w`·`--pct-w`)·§7.1(토스트 퇴장·`--motion-spin`)·§14(상수)·§4(줄무늬 간격 쓰는 곳)·§5.2(`--dialog-w` 로그인 패널), `content.md` §5.3(라벨 표)·§15(문구 키), `web.md` §6·§7.3, `platform.md` §6·§20, `components.md` §2.10·§2.20·§2.26.

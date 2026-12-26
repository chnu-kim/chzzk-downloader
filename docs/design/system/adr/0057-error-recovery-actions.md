# 0057 오류·경고 알림의 해결 수단: actions − close를 모두 그리고, 예외는 셋

상태: 채택(잠정)   날짜: 2026-12-18   관련: D37, D51, components.md §2.12, patterns.md §1·§10

## 맥락
불러오기 오류마다 닫기 수단이 달랐고(encrypted [닫기], fileMissing 단추 없음, DF-18), 소유권 확인 못 함 알림은 "다시 불러와 주세요"라면서 단추가 없었다(DF-09). 편집자 목록 실패는 회색 도움말 한 줄뿐이었고(DF-43), 재확인 실패 줄은 오류 알림 여섯째 줄에 같은 모양으로 묻혔다(DF-15). '자세히'는 고정폭 글꼴이라 한글이 벌어졌고(DF-14), diskFull [변경…]은 무엇을 바꾸는지 말하지 않았다(DF-17). 업데이트 확인 결과 넷은 같은 회색이었다(DF-44·DF-46). UI 개편 DC-35(AD-13).
## 결정
- **35-R1** 오류(danger)·경고(warning) inline Notice에는 그 자리에서 문제를 푸는 수단(단추 또는 L2 도움말 링크)이 하나 이상 있다. `errorCopy().actions`에서 `close`만 빼고 모두 그린다. 같은 카드 안에서 그 Notice를 `aria-describedby`로 가진 선택 컨트롤(충돌 라디오, 카드 [받기])은 수단으로 센다.
- **예외 셋**(`NO_ACTION_EXCEPTIONS`): ① 입력칸에 묶인 검증 오류(칸이 동작이고 칸의 `aria-describedby`가 알림을 가리킨다: `invalidUrl`·`invalidInput`) ② 앱 안에서 풀 길이가 없는 막힘: 맡은 채널의 생방송(`delegatedLive`)과 암호화 VOD(`encrypted`)(2026-12-26 #344로 해제, 지금 해당 코드 없음) ③ 바로 옆에 같은 일을 하는 단추가 있는 경우.
- **예외 ②는 rb-C-44 "must"(오류·경고 막대에는 단추·링크)에서 벗어났다(아래 해제로 지금은 벗어나는 코드가 없다).** 다룰 도움말 주제가 생기면 L2 링크를 붙이고 그 코드를 예외 표에서 지운다(해제 조건). 막힘 이유 Notice(DC-34)도 `helpId`가 있으면 링크, 없으면 같은 처리다.
- **예외 ② 해제(2026-12-26, #344)**: 도움말 주제 `encrypted`(보호된 영상을 받을 수 없을 때)·`delegated-live`(맡은 채널의 생방송을 받고 싶을 때)가 생겨 두 코드에 L2 링크를 달고 `NO_ACTION_EXCEPTIONS`에서 지웠다. 막힘 이유 Notice(DC-34, `OwnershipNotice`)도 같은 `helpId`로 링크를 그린다. 예외 ②에 남은 코드는 없다.
- **35-R2** 불러오기 오류는 ✕ 하나로 닫고(Esc와 같은 결과: 알림을 닫고 주소 칸에 포커스) 글자 [닫기]는 없다. 카드 안 Notice에는 닫기 수단이 없다(카드 ✕가 닫는다).
- **'자세히'** 원문은 본문 글꼴 `--font-sans` + `tabular-nums`다.
- **diskFull** 동작 라벨은 `action.changeFolder` "저장 폴더 변경…"이다(오류 알림 안에는 앞 문맥이 없다, C-35-1).
- **소유권 확인 못 함**은 본문("다시 불러와 주세요")과 같은 [다시 불러오기](`reresolve`) 하나이고 같은 주소로 resolve를 한 번 부른다(M3 리뷰 D4로 사양 T35.4 라벨에 맞춤). 미리보기 게이트 거부 알림의 [다시 불러오기](`recheck`)는 판정이 같으면 미리보기를 다시 연다.
- **해결 동작은 눌러서 일한다**: 카드 오류 알림의 [저장 폴더 변경…]은 카드의 폴더 고르기 창을 열고, [문제 보고용 정보 복사]는 그 단추의 라벨 전환으로 성공을 알린다(작업 행 주 단추도 같다).
- **재확인 실패 글**은 [다시 불러오기] 단추의 다음 형제인 결과 자리(처음부터 있는 빈 `role=status`)에 쓴다. 연결 못 함은 warning, 그 밖은 danger + 오류 제목이고 톤 아이콘을 앞에 둔다.
- **편집자 목록 실패**는 목록 자리에 danger Notice + [다시 시도](다시 부르는 동안 loading)이고, 머리 행 도움말에서는 실패 갈래를 뺀다.
- **업데이트 확인 결과 넷**은 같은 결과 자리에 톤 아이콘(최신 = circle-check muted, 실패·확인 불가 = circle-x danger, 오프라인 = triangle-alert warning)과 `--fg` 글자로 나온다. 넷 다 마침표가 없다(C-35-3).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 오류·경고 막대에는 해결 단추나 링크가 있어야 한다 | E0 | rb-C-44(1a) | 2026-12-17 |
| 결함: 닫기 수단 불일치·해결 수단 없음·묻힌 결과 줄·회색 결과 넷 | E1 | 1단계 실물 DF-09·DF-14·DF-15·DF-17·DF-18·DF-43·DF-44·DF-46 | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정, 예외 ②의 이탈은 2026-12-26 #344로 해제).
## 결과
- 문서: components.md §2.12, patterns.md §1·§10, content.md(C-35-1·C-35-2·C-35-3), app.md 구현 중 변경 154.
- 코드: `copy/errors.ts`(`NO_ACTION_EXCEPTIONS`·`recheckStatus`·`ACTION_LABEL.changeFolder`), `ui/Notice.svelte`(동작 결과 자리), `receive/ResolveError.svelte`·`ResolveCard.svelte`·`OwnershipNotice.svelte`·`gateActions.ts`·`WatchPanel.svelte`·`RangeEditor.svelte`, `stores/resolve.svelte.ts`(`reload`), `settings/AccountSection.svelte`·`AboutSection.svelte`, `app/ErrorDetails.svelte`.
- 검사: vitest(`errors.test.ts` 35-R1 표), `design-copy` DC5(C-35-1·C-35-3 음성 시험), e2e `notice-actions.spec.ts`(T35.1~T35.6), 검증 하네스 장면 `x-card-own-unknown`·`x-settings-editors-loadfail`.
### 재검증 조건
- ~~도움말에 생방송 위임·암호화 VOD 주제가 생기면 예외 ②의 해당 코드를 지우고 L2 링크를 단다.~~ 충족(2026-12-26, #344). 앱 안에서 풀 길이가 없는 막힘이 새로 생기면 도움말 주제를 먼저 만들고 L2 링크를 단다.
- DC-17 충돌 라디오(M7)가 들어오면 X3(가)의 수단 계산을 라디오 그룹 `aria-describedby`로 옮긴다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 오류마다 글자 [닫기] | ✕와 겹쳐 같은 일을 하는 단추가 둘이 되고 해결 동작이 묻힌다(DF-18) |
| 재확인 실패를 알림 본문 줄로 | 같은 모양이라 묻힌다(DF-15). 누른 단추 곁이 결과 자리다 |
| 예외 ②에 [닫기]를 해결 수단으로 | 닫기는 문제를 풀지 않는다(rb-C-44 취지) |

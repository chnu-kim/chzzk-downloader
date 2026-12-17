# 0056 Notice 톤 넷: info·success·warning·danger, 톤마다 아이콘 하나, 복사 성공은 토스트 없음

상태: 채택(잠정)   날짜: 2026-12-18   관련: D10, D37, components.md §2.12·§2.13, patterns.md §1

## 맥락
Notice 톤이 `neutral`·`info`·`warning`·`danger`였고 아이콘은 `icon` prop으로 골랐다. 그래서 받기를 막는 같은 이름 충돌은 회색·아이콘 없음, 막지 않는 같은 문장 경고는 노란 경고로 톤이 섞였고(DF-12), 성공 토스트 아이콘도 체크와 정보가 섞였다(DF-X17). 복사 성공은 전용 토스트 kind `copied`였다. UI 개편 DC-16(AD-05).
## 결정
- **R16-1** Notice 톤은 Windows InfoBar 심각도 넷 `info`·`success`·`warning`·`danger`다. 톤마다 아이콘이 하나로 정해져 있고(info=`info`, success=`circle-check`, warning=`triangle-alert`, danger=`circle-x`) 모든 Notice에 아이콘을 그린다. `neutral` 톤과 `icon` prop은 없앤다. 예외는 클립보드 제안 하나(info 톤 + `clipboard-paste`, `glyph` prop은 info에만 받는다).
- **R16-2** 색은 D10을 지킨다(성공색 없음): success는 info와 같은 면·아이콘 색이고 모양(체크)만 다르다.
- **R16-3** 키 하나에 톤 하나. 이미 일어난 오류 = danger, 막힘·지우는 조건 = warning, 잃는 것도 막히는 것도 없음 = info, 사용자가 시킨 일의 완료 = success. 같은 제목을 카드 충돌 안내와 함께 쓰는 불러오기 오류 `duplicateOutput`은 warning이다. 소유권 막힘(`notOwnContent`·`ownershipUnknown`)은 막힌 카드 알림·미리보기 게이트 거부·카드 오류 어디서든 warning이고(작업 행의 받기 실패는 이미 일어난 오류라 danger), 받다 만 녹화 안내는 번호 이름이 있어도 warning이다(M3 리뷰 D6·D7).
- **R16-4** 토스트 kind는 `danger`·`info`·`success` 셋이다. `copied`를 없앤다: 복사 성공은 누른 단추의 라벨 전환(2초, `action.copied`) + 낭독 한 번이고 토스트는 0이다. 라벨을 바꿀 단추가 없는 자리(작업 행 메뉴 항목)는 낭독만 한다. 복사 실패 토스트(danger)는 그대로다. 목록 지우기·편집자 빼기·편집자 그만두기 완료 토스트는 success다.
- **R16-5** 작업 행의 보통 상태 줄은 Notice가 아니라 글자다(행 안 Notice는 완료 success·오류 danger만).
- **R16-6** Notice 아이콘이 놓이는 [색, 면] 쌍은 두 테마 모두 3:1 이상으로 대비 판정 목록에 있어야 한다(`NOTICE_ICON_PAIRS`).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| InfoBar 심각도는 넷이고 심각도마다 아이콘이 정해져 있다 | E0 | rb-A-83·rb-C-70·rb-C-71(1a) | 2026-12-17 |
| 아이콘·색만으로 뜻을 전하지 않는다 | E0 | rb-A-84·rb-A-85·rb-A-86 | 2026-12-17 |
| 결함: 같은 문장 톤 섞임, 성공 아이콘 섞임 | E1 | 1단계 실물 DF-12·DF-X17 | 2026-12-17 |

최고 등급: E0 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 문서: components.md §2.12·§2.13, patterns.md §1, foundations.md §2.4(아이콘 쌍), app.md 구현 중 변경 154.
- 코드: `app/src/lib/components/ui/vocab.ts`(`TONE`), `ui/Notice.svelte`(`TONE_ICON`·`glyph`·동작 단추 라벨 전환·결과 자리), `ui/Toast.svelte`, `stores/toast.svelte.ts`(`ToastKind`), `lib/copyFeedback.svelte.ts`·`app/CopyLabel.svelte`(라벨 전환), `report.ts`·`stores/auth.svelte.ts`·`stores/jobs.svelte.ts`(복사 성공 토스트 제거), `copy/errors.ts`(`errorTone`), `scripts/design/tokens.mjs`(`NOTICE_ICON_PAIRS`), `design/tokens/contrast.tokens.json`(교차 톤 아이콘 쌍 둘).
- 검사: `design-lint` DP1(`tone="neutral"` 음성 시험), `design-tokens`(아이콘 쌍 빠짐·미달 음성 시험), vitest(`noticeTone.test.ts` 톤 표·`copyFeedback.test.ts`·`feedback.test.ts`), 검증 하네스 `notice/icon-missing`(selftest 쌍둥이).
### 재검증 조건
- 성공색(초록)을 들이는 결정(D10 개정)이 나면 R16-2와 아이콘 쌍 목록을 다시 본다.
- 작업 행 메뉴 복사에 라벨을 바꿀 자리가 생기면 낭독만 하는 예외를 없앤다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| `neutral` 톤 유지(아이콘 없음) | 막힘·안내가 색 하나로만 갈려 DF-12가 남는다 |
| 복사 성공 토스트 유지 | 누른 자리와 떨어진 곳에 뜨고 다른 토스트를 밀어낸다. 단추 라벨이 결과를 그 자리에서 말한다 |
| success에 초록 | D10(성공색 없음)과 어긋난다. 모양(체크)으로 충분하다 |

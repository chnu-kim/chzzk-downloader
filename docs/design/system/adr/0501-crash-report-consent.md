# 0501 동의한 크래시 보고: O6 예외, D10 크래시 보고 동의 대화상자, 확인란

상태: 채택(잠정)   날짜: 2026-12-19   관련: governance.md O6, patterns.md §5.2, content.md §5.3, components.md §2.36, app.md 구현 중 변경 501, UI 개편 DC-F2.1·F2.4·F2.5·F2.9·DC-67 67.4·AF-01·AF-05

## 맥락
f2(사용자 결정 Q-4)는 앱이 갑자기 꺼졌을 때 남는 기록을 사용자가 고르면 관리자에게 보내게 했다. governance O6은 "텔레메트리를 만들지 않는다"라 어떤 보냄도 허용하지 않았고(AF-01), 대화상자 표(patterns §5.2·content §5.3)에는 이 선택을 묻는 대화상자가 없었다(AF-05). 셸(F2-M3)은 `resolve_crash_report`(이번 건 보내기·자동 켜기·끄기)를 이미 갖췄고 앱 화면이 남았다. "앞으로 자동으로 보내기"는 켜고 끄는 값이지만 대화상자 안의 한 번 고르는 표시라 설정 `Switch`(즉시 저장)와 뜻이 다르고, 디자인 시스템에는 확인란 컴포넌트가 없었다.
## 결정
- AF-01 O6을 좁힌다: 예외는 사용자가 동의한 크래시 보고 하나다(버전·운영체제·CPU 종류·꺼진 종류·코드 위치). 사용 계측은 여전히 없다. 둘째 문장 증거원 목록에 "동의한 크래시 보고(버전·종류·위치 집계)"를 더한다. DA9 금지어 검사는 그대로다.
- AF-05 대화상자 표에 D10 크래시 보고 동의를 더한다. 여는 곳은 둘: B6 [관리자에게 보내기…](Worker 있는 빌드 ∧ 자동 꺼짐 ∧ 이번 기록 미정)와 설정 › 정보 자동 보내기 스위치 켜기. 배치는 D36 그대로: 안전 쪽 [보내지 않기]가 채움·오른쪽·첫 포커스·Enter이고 [보내기]는 neutral 왼쪽, Esc·[×]도 보내지 않기다. role은 alertdialog, 설명(`aria-describedby`)은 본문 첫 문단(목적 한 문장) 하나다(DC-67 67.4 Z2).
- 본문은 목적·보내는 항목·보관 기간·선택 사항·철회 방법 다섯 문단 + 처리방침 링크다. B6에서 연 판에만 확인란 "앞으로 자동으로 보내기"(기본 해제)를 둔다. 스위치에서 연 판은 스위치를 켠 행동이 곧 자동이라 확인란이 없다.
- 확인란은 새 `ui/Checkbox.svelte`(네이티브 `input type=checkbox`를 라벨이 감싼다, 줄 높이 ≥ 컨트롤 높이, 네모는 라디오와 같은 크기·테두리를 CSS로 그리고 켜짐 = 강조 면 + 체크 표시)로 둔다. 쓰는 곳은 대화상자 안 "이번에 고르면 함께 정해지는" 표시뿐이다. 설정에서 즉시 저장되는 켜고 끄기는 지금처럼 `Switch`다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| 크래시 보고는 사용 계측과 따로 켜고 끈다 | E0 | rc-f2-15(VS Code `telemetryLevel`의 `crash` 단계, 2등급) | 2026-12 조사 |
| 보내기 전에 목적·항목·보관 기간·선택 사항·철회를 알린다 | E0 | rc-f2-06(개인정보 보호법 1차 법령) | 2026-12 조사 |
| 동의 대화상자는 안전 쪽이 기본(D36) | E0 | README D36, decisions.md DC-F2.4·F2.5 | 2026-12-17 |
| 설명 연결은 첫 문단 하나 | E0 | decisions.md DC-67 67.4(개정 10 Z2) | 2026-12-18 |
| 확인란은 네이티브 요소가 이름·Space·상태 낭독을 갖춘다 | E1 | 웹 E2E `crash-banner.spec.ts` axe 0, vitest `crashConsent.test.ts` 이름·Tab 순서 | 2026-12-19 직접 실행 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정)(E3 미만, governance §5). 외부 근거는 조사 2등급·1차 법령이고 첫 사용자 시험 전이다.
## 결과
- 문서: governance.md O6, patterns.md §5.2(D10 행), content.md §5.3(D10 행·10종), components.md §2.36(Checkbox), app.md 구현 중 변경 501.
- 코드: `app/src/lib/components/app/CrashConsentDialog.svelte`, `app/src/lib/components/ui/Checkbox.svelte`, `app/src/lib/stores/crash.svelte.ts`(`canReview`·`openConsent`·`decide`·`turnOff`), `AppBanners.svelte`(B6 둘째 동작), `settings/AboutSection.svelte`(스위치), `design/ui.css`(`.checkbox`·B6 본문 하한).
- 검사: `adr.test.mjs`(O6 예외 문장 존재, DA9 그대로), vitest `crashConsent.test.ts`(조건 표·D10 role·설명·Tab·Enter·Esc·확인란·스위치·Worker 없는 빌드), 웹 E2E `crash-banner.spec.ts`(AC-F2-16·17·18), 화면 갤러리 `dialog-d10`, 하네스 `x-dialog-d10-auto`·`x-settings-crash-auto-on`.
### 재검증 조건
- 처리방침·보내는 항목이 바뀌면(셸 `crash_send.rs` 본문) D10 항목 문장·O6 괄호를 함께 고친다.
- 사용자 시험에서 확인란을 스위치로 잘못 읽어 즉시 켜졌다고 여기면 다시 본다.
- 사용 계측을 더하자는 요청은 이 ADR의 예외가 아니다(O6 본문 그대로).
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| O6을 그대로 두고 보냄 없음 | 사용자 결정 Q-4(f2) |
| 첫 실행·로그인 때 미리 묻기 | 기록이 없을 때 묻는 것은 근거 없는 동의다(DC-F2.4) |
| D10 확인란 대신 `Switch` | 스위치는 즉시 저장 컨트롤이라 [보내지 않기]를 골라도 켜진 것으로 읽힌다 |
| 보내는 항목을 목록(`ul`)으로 | describedby 대상이 첫 문단 하나여야 하고(Z2) 항목은 한 문장으로 충분하다 |
| [보내기]를 채움 단추로 | 보냄은 되돌릴 수 없는 쪽이라 D36 안전 쪽 기본을 따른다 |

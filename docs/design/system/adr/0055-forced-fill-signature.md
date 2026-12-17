# 0055 고대비 채움 단추·토글: Highlight 면 유지, 라벨 상자만 강제 끔, 막힌 주 단추 Canvas·GrayText

상태: 채택(잠정)   날짜: 2026-12-18   관련: D2, D20, D21, components.md §3, foundations.md §2.7

## 맥락
Chromium은 forced-colors에서 `forced-color-adjust: auto`인 글자 밑에 Canvas 받침을 그린다. 그래서 Highlight 면 위 HighlightText 라벨이 흰 사각형이 되어 주 단추 글자가 사라지고(DF-01), 켜진 [구간 반복하기]가 빈 상자로 보였다(DF-02). 막힌 주 단추는 켜진 것과 같은 Highlight 면이었고, 꺼진 칸·라디오는 경계가 켜진 것과 같았다(DF-29·DF-82). 포커스 링은 작성자 색 `--focus`에 기댔다. UI 개편 DC-11·DC-13(AD-30).
## 결정
- **11-1** 주 단추·켜진 토글은 forced에서도 `Highlight` 면 + `HighlightText` 글자다(hover·active·불러오는 중 포함). 받침을 없애려고 라벨 상자 `.btn-label`에만 `forced-color-adjust: none`을 주고, 그 안 색은 상태별 시스템 색(`ButtonText`·`GrayText`·`HighlightText`)을 직접 적는다(단추의 계산 색은 상태 규칙 특이도에 따라 작성자 var가 남을 수 있어 `inherit`로 물려받지 않는다). 실기에서 받침이 남으면 단추 전체로 넓힌다.
- **11-2** forced 블록 안 색 값은 시스템 색 키워드만 쓴다(`design-lint` DL16). 포커스 링은 `outline-color: Highlight`(2px, offset 2px).
- **11-3** 막힌 주 단추(불러오는 중 아님)는 forced에서 면 `Canvas`, 테두리·글자 `GrayText`다. 불러오는 중은 `Highlight` 면을 지킨다.
- **13-4** 꺼진 칸·Select·꺼진 묶음의 라디오(선택 윤곽·점 포함)는 forced에서 경계도 `GrayText`다.
- **11-4** 토글(`aria-pressed`)은 켜짐·꺼짐에서 글자·아이콘 색 말고 두 가지 이상이 달라야 한다(면 + 테두리). 토글 아이콘 단추도 보통 모드에서 눌림 면 + 1px 테두리, forced에서 면·테두리 `Highlight`다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| forced에서 시스템 색만 쓴 `none` 요소는 테마를 따른다 | E0 | rb-A-63·rb-A-64·rb-A-65(1a) | 2026-12-17 |
| 결함: 받침 흰 사각형 | E1 | 하네스 `forced-text/backplate` 206, 실물 M4·E2 | 2026-12-17 |
| 고대비 `GrayText`는 비활성 UI의 색이다 | E0 | rb-A-119(1a), rb-D-17 | 2026-12-17 |

최고 등급: E0 / 결정 영향: 큼 / 판정: 채택(잠정).
## 결과
- 문서: components.md §0.3·§3 forced 표(주 단추·토글·막힌 칸·포커스 링 행), foundations.md §2.7, patterns.md §6.4, app.md 구현 중 변경 152.
- 코드: `design/ui.css` forced 블록(`.btn-label`·주 단추 상태 선택자·막힌 주 단추·칸·라디오 GrayText·`.field-wrap` 링), `app/src/app.css`(forced 링), `scripts/design/lint.mjs`(DL8 예외 `.btn-label` 하나, DL16).
- 검사: `design-lint` DL8·DL16(+시험), 검증 하네스 `forced-text/backplate`·`forced-text/system-only`·`forced-text/primary-signature`·`focus-visible/forced-ring`·`state/pressed-weak`·`state/disabled-pair`·`state/disabled-boundary`·`nontext/indicator`(켜진 토글, selftest 쌍둥이).
### 재검증 조건
- Win11 대비 테마 4종·Win10 고대비 검정 실기(T11.10)에서 받침이 남거나 글자가 보이지 않으면 11-1을 단추 전체로 넓히고 DL8 예외를 다시 본다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 주 단추를 forced에서 테두리 단추로 | 층의 유일한 채움(ADR-0049)이라는 단서를 잃는다 |
| 단추 전체 `forced-color-adjust: none` | 상태마다 색을 다 적어야 하고 실기 전에는 필요 없다 |
| 막힌 주 단추도 Highlight 면 | 누를 수 있는 것으로 읽힌다(DF-77·DF-29) |
| UA 포커스 링에 맡김 | 작성자 var 색이 강제돼 테마마다 다르게 나온다 |

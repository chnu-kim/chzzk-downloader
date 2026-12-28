# 0080 구간 편집 화면 영상: hls.js 경로는 네이티브 컨트롤 없이 앱 조작 줄 하나, 소리 끄기 토글, 영상은 Tab 정지점이 아니다

상태: 폐기(→ 0807)   날짜: 2026-12-18   관련: D65, D67, components.md §2.31, ADR-0030

## 맥락
구간 편집 화면은 hls.js로 붙인 `<video>`에 네이티브 `controls`를 켠 채 아래에 앱 조작 줄과 타임라인을 두었다. 재생·탐색 막대와 지금 시각이 두 벌 보였고, 네이티브 탐색 막대와 타임라인 손잡이가 같은 일을 다르게 했다. 영상 자체가 Tab 정지점이라 Space·화살표가 브라우저 기본 동작(재생·5초 이동)으로 새었다. UI 개편 DC-44(AD-34).
## 결정
- hls.js 경로(`session.usingHls`)에서는 `controls`를 끄고 `tabindex=-1`. 재생·탐색·시각은 앱 조작 줄과 타임라인 하나만 보인다. 네이티브 재생(`usingHls` 아님)은 `controls` 그대로다(ADR-0030의 원래 경로).
- 조작 줄 오른쪽 끝에 **소리 끄기** 토글: `IconButton`, 아이콘 `volume-2` ↔ `volume-x`, 이름은 고정 「소리 끄기」, 상태는 `aria-pressed`(= `muted`). 결합 전 비활성. 아이콘 두 개를 허용 목록에 더하고 쓰지 않게 된 깃발 아이콘 둘을 뺐다(19개 그대로).
- 영상 위의 Space·화살표는 앱 처리기가 받는다(영상 제외 분기를 지움).
- **지금 위치 slider(DC-44 ②)**: 결합된 동안 타임라인 위치선 머리 자리에 `role=slider` 하나(`--hit-min` 정사각, 이름 「지금 위치」 = 문구표 부록 E-3, valuetext C-44-2 `{current} / {total}`). Tab 정지점, ←/→ ∓5초, Home/End. 네이티브 탐색 막대를 뺀 자리의 키보드·화면 낭독기 대체물이다(APG Media Seek Slider). 처음 커밋(65ca5fa3)은 이름 문구가 없다고 이것을 빼 두었고, 리뷰(M15 D1)에서 부록 E-3로 이름이 이미 정해진 것을 확인해 넣었다.
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| hls.js 결합 뒤 controls 없음·tabindex -1·보이는 시각 글자 하나·막대 0 | E1 | e2e `range-editor-frame.spec.ts` T44.8 | 2026-12-18 |
| 소리 끄기 aria-pressed·고정 이름·결합 전 비활성, 영상 위 Space·화살표, 켜짐·꺼짐 아이콘 모양이 다름 | E1 | vitest `RangeEditor.test.ts` T44.1·T44.2·T44.3·T44.7(모양만) | 2026-12-18 |
| 소리 끄기 켜짐·꺼짐 아이콘·눌림 테두리가 이웃 면과 ≥ 3:1(라이트·다크·forced) | E1 | e2e `range-editor-frame.spec.ts` T44.7 | 2026-12-18 |
| 지금 위치 slider 하나·값·이름·←/→·Home/End·≥ 24×24·Tab 순서, 범위 밖에서도 남음 | E1 | e2e 같은 파일 T44.4, vitest `EditorTimeline.test.ts`·`RangeEditor.test.ts` | 2026-12-18 |

최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정).
## 결과
- 코드: `receive/RangeEditor.svelte`(`controls`·`tabindex`·`toggleMute`), `receive/EditorTimeline.svelte`(`.pos-knob`), `ui/icons.ts`·`ui/vocab.ts`(아이콘), copy `rangeEditor.mute.label`·`rangeEditor.position.label`·`rangeEditor.position.value`.
- 검사: 위 시험. 사람 실기(화면 낭독기·3 OS 웹뷰 소리 키)는 M-RE 실측과 함께.
### 재검증 조건
위치선 머리 자리가 바뀌면(DC-46 ③, M16) slider 손잡이 자리도 함께 옮긴다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| 네이티브 controls 유지 | 막대·시각이 두 벌, 키가 브라우저로 샌다 |
| 소리 키 대신 음량 슬라이더 | 문구표에 이름이 없고 조작 줄 폭 예산(controlsMinW)을 넘는다 |

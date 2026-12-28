# 0082 구간 편집 타임라인: forced에서 구간 안쪽을 칠하고, 화면 밖 칩은 가로로 나란히, 위치선 머리는 눈금 글자 아래, 구간 이름 끝은 길이로 내린다

상태: 채택(잠정)   날짜: 2026-12-18   관련: D65, D67, components.md §2.30·§2.32, foundations.md §2.4·§2.7, ADR-0030, ADR-0081

## 맥락
고대비(forced-colors)에서 흐림(`--range-dim`)이 그려지지 않아 고른 구간 안과 밖이 같은 Canvas 면이었다(하네스 `state/region-same`, forced 두 조건 × 편집 장면 넷). 같은 쪽 밖 손잡이 둘을 위아래 반씩(32×32) 쌓아 칩이 작고 순서가 세로였다. 지금 위치선 머리가 눈금 줄 위끝에 있어 머리·선이 눈금 글자를 덮었다(하네스 `overlap/text-covered` 편집 장면 셋 39건). 카드 구간 줄의 끝은 길이로 내렸는데 저장될 이름·파일 이름·MP4 제목 태그의 끝은 올림 끝이라 1초 달랐다. UI 개편 DC-46·DC-42(I-64·I-65·I-66·I-74).
## 결정
- **forced 칠(DC-46 ①)**: 고른 구간 안쪽 트랙 면(영상·소리, 눈금 줄 제외) `Highlight`, 바깥 `Canvas`, 위아래 띠 선 `CanvasText`. 칠 옆 요소는 시스템 색 짝: 손잡이(한쪽만 밖인 칩 포함, 같은 쪽 밖 둘은 칠이 없어 현행 `Highlight` 몸통 + `CanvasText` 테두리 + `HighlightText` chevron) `ButtonFace` 몸통 + `ButtonText` 2px 테두리·그립·chevron, 지금 위치선 `CanvasText` 심 + `Canvas` 1px 윤곽, 범위 막대 엄지 `CanvasText` 테두리 + `Canvas` 1px 윤곽. 손잡이는 구간 바깥쪽(현행). 보통·다크는 흐림 + `--accent-ink` 띠 그대로이고 띠 선 ↔ 안쪽 면·흐린 면 3:1을 요구로 고정한다.
- **같은 쪽 밖 둘(DC-46 ②)**: RE12의 위아래 쌓기를 버리고 시간 순서대로 가로로 나란히 각 32×64. 앞쪽이면 시작 칩이 가장자리·끝 칩이 그 오른쪽, 뒤쪽이면 끝 칩이 오른쪽 가장자리·시작 칩이 그 왼쪽. 탭 순서 시작 → 끝.
- **위치선 머리(DC-46 ③)**(다운로드 창에서 폐기, ADR-0807: 눈금 줄이 없다): 눈금 줄 높이 = max(`--hit-min`, 눈금 글자 줄 + `--space-8`) = 24·28·38(coarse 40). 머리 12×8은 눈금 줄 아랫변(글자 칸 아래)에 붙고 선은 머리 윗변에서 시작한다.
- **구간 이름 끝(DC-42)**: 끝 = `min(끝, 내림 길이)`의 초 내림, 그 값이 시작 이하이면 끝 그대로, 길이가 없으면 끝 그대로. 원천은 Rust `naming::range_suffix(r, duration_secs)` 하나이고 카드 줄·이름 검사(`check_output`)·CLI·MP4 `©nam`이 같은 값을 쓴다. 실제 요청 범위는 올림 끝 그대로(range-editor.md A21).
## 근거
| 주장 | 등급 | 출처 | 표본·날짜 |
|---|---|---|---|
| forced 칠·짝 대비 ≥ 3:1, 손잡이 몸통과 칠 가로 겹침 0, 같은 쪽 칩 가로 배치, 머리·선 ↔ 눈금 글자 겹침 0 | E1 | 하네스 `timeline/*`·`nontext/timeline-*`(selftest 쌍둥이), `state/region-same` forced 3:1 | 2026-12-18 |
| 칩 배치 진리표·눈금 줄 높이 식 | E1 | vitest `EditorTimeline.test.ts`(T46.7·T46.8·T46.10) | 2026-12-18 |
| 이름 끝 규칙 = 카드 줄 | E1 | 공유 벡터 `crates/core/testdata/range-name-end-vectors.json`(core `naming`·`mp4meta`, shell `output`, vitest `receive.test.ts`), 하네스 `range/end-mismatch` | 2026-12-18 |
| [전체 보기] 나타남·사라짐에 [구간 반복하기] x 불변 | E1 | e2e `range-editor-frame.spec.ts` T46.12 | 2026-12-18 |

흰 고대비에서 `Highlight`(#1AEBFF 계열)와 `CanvasText`·`Highlight` 몸통의 대비는 약 1.4:1이라 칠 위 손잡이 몸통 후보에서 뺐다(DC-46 반박 rb-D-25). 최고 등급: E1 / 결정 영향: 중간 / 판정: 채택(잠정). Windows 실제 고대비 테마 4종 육안 확인(T46.14)은 VM 실기로 남는다.
## 결과
- 코드: `receive/EditorTimeline.svelte`(`.fill`·`data-pair`·눈금 줄 높이·forced 블록), `rangeView.ts`(`offscreenPair`·`rulerHeight`), `crates/core/src/naming.rs`(`range_suffix`·`range_stem` 인자 `duration_secs`), `crates/shell/src/output.rs`(`OutputQuery.duration_secs`, `free_name` 접미사 인자), command `check_output` 인자 `durationSecs`.
- 같은 구간이라도 길이를 넘는 끝을 고른 파일은 이름 끝이 1초 짧아진다(사용자에게 보이는 파일 이름 변화).
### 재검증 조건
forced 시스템 색 짝이 Windows 테마 실기에서 구별되지 않거나, 눈금 글자 척도가 바뀌면 다시 잰다.
## 대안과 버린 이유
| 대안 | 버린 이유 |
|---|---|
| forced에서 손잡이 몸통을 `Highlight`·`CanvasText`로 둔다 | 흰 고대비에서 칠과 약 1.4:1(rb-D-25) |
| 위치선의 칠 안 부분만 `HighlightText` | 선을 두 조각으로 나눠야 하고 윤곽 1px로 같은 대비를 얻는다 |
| 같은 쪽 칩을 위아래 반씩 쌓기(RE12) | 칩이 32×32로 작고 보이는 순서가 시간 축과 다르다 |
| 카드만 내림 표시, 이름은 올림 끝 | 카드와 파일 이름이 1초 달라 같은 구간으로 읽히지 않는다(DC-42) |

<script lang="ts">
  // 고정폭 보고 블록(F3 DC-F3.3·DC-F3.11): 복사될 글을 그대로 보이는 읽기 전용 블록. 문자열 하나만 받는다 —
  // 무엇을 넣을지(빌더 출력)와 설명 caption은 호출부가 정한다(f2 D10이 같은 부품에 자기 caption을 붙여 재사용).
  // 시각은 오류 "자세히" 원문 상자와 같다(고정폭·caption 크기·흐린 글자, AF-09). 포커스를 받지 않고(Tab 정지 없음),
  // 선택은 포인터·OS 선택 키로 한다. 긴 줄은 블록 안에서 감아 문서·절이 가로로 넘치지 않는다(app.md 구현 중 변경 401).
  let { text }: { text: string } = $props();
</script>

<pre class="report-block selectable">{text}</pre>

<style>
  .report-block {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-caption);
    line-height: var(--leading-caption);
    color: var(--fg-muted);
    /* 들여쓴 설정 줄의 앞 공백을 지키면서 감는다(pre-line은 앞 공백을 접는다) */
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>

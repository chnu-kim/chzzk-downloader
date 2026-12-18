<script lang="ts">
  // 앱 마크(components.md §2.25, DC-01): 앱 아이콘 원천 `icon-source.svg` 한 장을 그대로 그린다(판 D5 파랑, 글자 없음).
  // 장식이다: 옆에 앱 이름이 있거나(툴바) 절 제목이 있다(정보 절). 자리는 툴바 앱 이름 앞(D26)과 설정 › 정보 절 머리 둘뿐이다.
  import src from '../../../../src-tauri/icons/icon-source.svg';

  interface Props {
    /** 'toolbar' = 툴바 앱 이름 앞(--icon-md, 기본 20), 'about' = 정보 절 머리(64) */
    place?: 'toolbar' | 'about';
  }

  let { place = 'toolbar' }: Props = $props();
</script>

<img class={['mark', place === 'about' && 'mark-about']} {src} alt="" aria-hidden="true" draggable="false" data-app-mark={place} />

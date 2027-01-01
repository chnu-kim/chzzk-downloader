<script lang="ts">
  // D7 덮어쓰기 확인(system/patterns.md §5.2, content.md §5.3): 같은 이름의 완성 파일을 지우고 새로 받는다.
  // 앱이 사용자의 영상을 되찾을 수 없게 지우는 유일한 경우라 늘 묻는다(휴지통으로 보내는 것은 files/TrashDialog). 오른쪽 끝 = 안전([그대로 두기], 채움·Enter·첫 포커스),
  // 왼쪽 끝 = 빨간 글자 [덮어쓰고 받기]. 카드("덮어쓰기"를 고른 뒤 [받기])와 건너뜀 행([덮어쓰고 받기…])이 함께 쓴다.
  // 파일 이름은 길이 상한이 없어 제목이 아니라 본문 첫 블록(자르지 않고 감김), 제목은 이름 없는 짧은 질문(UI 개편 DC-70 70.2).
  // 설명(aria-describedby)은 이름 블록과 비가역 문장 두 블록(DC-67 67.4). 기존 파일의 위치·크기·날짜는 넣지 않는다(70.1)
  import { t } from '../../copy/ko';
  import Dialog from '../ui/Dialog.svelte';

  interface Props {
    open: boolean;
    /** 덮어쓸 파일 이름(확장자 포함, 화면에 보이는 그대로) */
    name: string;
    /** 실행 중(받기 등록 등)이면 실행 버튼을 loading으로 둔다 */
    busy?: boolean;
    onconfirm: () => void;
    onclose: () => void;
    /** 층이 다 내려가고 포커스가 돌아간 뒤(Dialog `onclosed`) */
    onclosed?: () => void;
  }

  let { open, name, busy = false, onconfirm, onclose, onclosed }: Props = $props();
</script>

<Dialog
  {open}
  title={t('dialog.overwrite.title')}
  describe={2}
  {onclose}
  {onclosed}
  primary={{ id: 'keep', label: t('dialog.cancel.keepPaused'), onclick: onclose }}
  secondary={{ id: 'overwrite', label: t('dialog.overwrite.confirm'), tone: 'danger', loading: busy, onclick: onconfirm }}
>
  <p class="name">{name}</p>
  <p class="lead">{t('dialog.overwrite.body')}</p>
</Dialog>

<style>
  .name {
    overflow-wrap: anywhere;
  }
  .lead {
    margin-top: var(--space-8);
  }
</style>

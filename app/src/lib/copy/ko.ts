// copy deck(docs/design/system/content.md §2·§15.1). 화면 문구는 여기와 조각 파일(`download`·`files`·`home`·`live`·`guide`)에만 둔다.
// 웹뷰 밖(Rust)·E2E가 글자로 읽는 키(`notify.*`·`cli.*`·`card.download`·`auth.login`·`auth.pending.body`)는 이 파일에 둔다.
// 해요체. `{name}` 자리는 `t(key, { name })`가 채운다. 값은 content.md §15.1의 굵은 글자 그대로다(design-copy DC10이 비교한다).
// 같은 문구는 키 하나다(`common.*`). 숫자·날짜·크기는 `lib/format/`이 만들고 문구에는 변수만 둔다.
// 웹뷰 밖 문구(OS 알림 `crates/shell/src/notify.rs`, 시작 실패 창 `app/src-tauri/src/lib.rs`)는 Rust 상수이고, `tauri` gate가 이 값과 비교한다.

import { downloadCopy } from './download';
import { filesCopy } from './files';
import { guideCopy } from './guide';
import { homeCopy } from './home';
import { liveCopy } from './live';

const base = {
  'app.title': 'VOD 클립 다운로더',
  'header.settings': '설정',
  'header.back': '뒤로',

  // 같은 문구 하나(content.md §2 키 이름)
  'common.close': '닫기',
  'common.cancel': '취소',
  'common.save': '저장',
  'common.later': '나중에',
  'common.load': '불러오기',
  'common.showInList': '목록에서 보기',
  'common.openConfigFolder': '설정 폴더 열기',
  'common.keepUsing': '지금 버전은 계속 쓸 수 있어요.',
  'common.details': '자세히',

  // Windows 스위치 상태 글자(DC-21 21-5, content.md §3.1 상태 조각). 스위치 왼쪽에 aria-hidden으로만 쓴다(macOS·Linux 없음)
  'switch.state.on': '켬',
  'switch.state.off': '끔',

  // OS 분기(platform.md §20, design-copy DC9: OS별 글자는 이 `platform.*` 키에만). `lib/platform.ts`가 고른다
  'platform.mac.paste': '⌘V',
  'platform.other.paste': 'Ctrl+V',
  'platform.mac.submit': '⌘↩',
  'platform.other.submit': 'Ctrl+Enter',
  'platform.mac.zoomMod': '⌘',
  'platform.other.zoomMod': 'Ctrl',
  'platform.mac.reveal': 'Finder에서 보기',
  'platform.other.reveal': '폴더에서 보기',
  'platform.mac.devtools': '⌥⌘I',
  'platform.other.devtools': 'F12',
  'platform.mac.undo': '⌘Z',
  'platform.other.undo': 'Ctrl+Z',
  'platform.mac.settings': '⌘,',
  'platform.other.settings': 'Ctrl+,',
  // 웹 구성요소(엔진)가 오래됐을 때 고치는 법(platform.md §5): OS마다 방법이 달라 이 문구만 세 갈래다(`lib/platform.ts` `engineFixText`)
  'platform.mac.engineFix': 'macOS를 최신 버전으로 업데이트해 주세요.',
  'platform.windows.engineFix': '앱을 다시 시작하고, 그래도 같으면 Microsoft Edge WebView2를 업데이트해 주세요.',
  'platform.linux.engineFix': '업데이트하는 방법은 도움말에 있어요.',
  // 모두 마친 뒤 동작에서 고를 수 없는 항목이 있을 때 컨트롤 아래 이유 한 줄(f6 DC-F6.1, 문구표 C-f6-6). 고르는 곳은 `lib/platform.ts` `afterDoneReasonText`
  'platform.mac.afterDoneReason': 'macOS에서는 아직 잠재우기와 끄기를 고를 수 없어요.',
  'platform.linux.afterDoneReason': '이 컴퓨터에서 앱이 쓸 수 없는 항목은 꺼 두었어요.',

  // 비공식 고지(content.md §11, design-copy DC6: Worker copy.ts와 바이트까지 같다)
  'notice.short': '비공식 도구예요 · 네이버·치지직과 제휴하거나 보증받지 않았어요',
  'notice.unofficial':
    'VOD 클립 다운로더는 네이버나 치지직과 관련 없는 비공식 도구예요. 치지직과 NAVER는 NAVER Corp.의 상표일 수 있어요. 이 앱은 로그인한 채널과 맡은 채널의 영상과 클립만 다운로드해요.',

  // 칸 위 보이는 라벨이자 자리 글(placeholder)이다: 같은 글이라 키 하나(decisions 개정 21, DC11)
  'url.label': '치지직 영상 주소',
  'url.dropHere': '여기에 놓으면 불러와요',
  'url.pasteHint': '{paste}로 붙여넣으면 바로 불러와요',
  // 빈 주소 칸의 막힌 [불러오기] 이유(DC-13, 문구 C-13-1, #340)
  'url.loadBlocked': '주소를 넣으면 불러올 수 있어요.',
  'url.clipboard.title': '복사한 주소가 있어요',

  'recent.title': '최근 영상',
  'recent.reopen': '다시 열기',

  'resolve.loading': '영상 정보를 불러오는 중',

  'card.title': '불러온 영상',
  'card.download': '다운로드',
  // 검사가 돌아오기 전·큐에 넣는 중 잠깐 막힌 [다운로드]의 이유(DC-13, 문구 C-13-1, #340)
  'card.download.checking': '저장 위치를 확인하는 중이에요.',
  // 생방송 카드 주 단추(UI 개편 DC-26 ②, 문구표 C-26-5): 생방송은 처음부터 끝까지 '녹화'
  'card.live.start': '녹화하기',
  'card.added': '다운로드 목록에 넣었어요',
  'card.askFolder.once': '이번 다운로드만 이 폴더에 저장해요.',
  'card.live.body': '지금 방송 중이에요. 녹화하기를 누르면 방송이 끝나거나 녹화 마치기를 누를 때까지 녹화해요.',
  // 카드 인라인 예약(f7 DC-F7.11, 문구표 C-f7-5·6·2·7·15). 펼침을 여는 단추라 `…` 없음
  'card.schedule': '다운로드 예약',
  'schedule.group': '다운로드 시작 시각',
  // 시각 칸의 시·분 라벨(문구표 C-f7-2, 설정 시간대 칸과 같은 키)
  'schedule.hour': '시',
  'schedule.minute': '분',
  'schedule.confirm': '예약',
  'schedule.collapse': '접기',
  // 고른 시각이 다음 날이면 실제 시작 예정(C-f7-15, {when} = formatWhen)
  'schedule.startsAt': '시작 예정: {when}',

  'kind.liveRewind': '빠른 다시보기',
  'kind.vod': '일반 VOD',
  'kind.clip': '클립',
  'kind.live': '생방송',
  'badge.adult': '19',
  'badge.adult.label': '연령 제한',

  'meta.liveDate': '{date} 방송',
  'meta.publishDate': '{date} 업로드',

  'quality.title': '화질',
  'quality.best': '가장 좋은 화질',
  'quality.audioOnly': '오디오만',
  'quality.sizeUnknown': '크기 모름',

  'range.label': '구간',
  'range.start': '시작 시각',
  'range.end': '끝 시각',
  'range.fromBegin': '처음부터',
  'range.toEnd': '끝까지',
  'range.help': '앞뒤로 {margin}쯤 더 다운로드될 수 있어요.',
  'range.help.unknown': '앞뒤로 몇 초 더 다운로드될 수 있어요.',
  'range.chip': '{start}~{end}',
  'range.chipToEnd': '{start}~',
  'range.length.label': '구간 길이: {length}',
  'range.lengthSize.label': '구간 길이: {length} · {size}',
  'range.wholeLength.label': '전체 길이: {length}',
  'range.wholeLengthSize.label': '전체 길이: {length} · {size}',
  'range.whole.label': '전체 구간',
  'range.error.format': '시각은 {example}처럼 적어 주세요.',
  'range.error.order': '끝 시각이 시작 시각보다 뒤여야 해요.',
  'range.error.beyond': '시작 시각이 영상 길이보다 뒤예요.',
  'range.edit.label': '구간 편집…',
  'range.clear.label': '구간 지우기',
  'range.summary.label': '{range} · 길이 {length}',
  'range.applied.body': '다운로드할 구간을 정했어요.',
  'range.appliedWhole.body': '영상 전체를 다운로드해요.',
  'range.cleared.body': '구간을 지웠어요. 영상 전체를 다운로드해요.',

  'rangeEditor.title': '구간 편집',
  'rangeEditor.context.label': '{kind} · {title}',
  'rangeEditor.apply.label': '구간 적용하기',
  // 초안이 바뀐 채 [닫기]·Esc(UI 개편 DC-48 ①②, 문구표 C-48-1~4)
  'rangeEditor.discard.title': '구간을 적용하지 않고 닫을까요?',
  'rangeEditor.discard.body': '바꾼 구간은 적용되지 않고 사라져요.',
  'rangeEditor.discard.confirm': '적용하지 않고 닫기',
  'rangeEditor.discard.keep': '계속 편집',
  'rangeEditor.timeline.title': '타임라인',
  'rangeEditor.timeline.help': '휠로 앞뒤로 움직이고 {mod}+휠로 확대해요.',
  'rangeEditor.timeline.keys': '{zoomIn} 키나 눈금 두 번 누르기로 확대하고, {zoomOut} 키로 축소하고, {fit} 키로 전체를 봐요.',
  'rangeEditor.track.audio.label': '소리',
  'rangeEditor.fit.label': '전체 보기',
  'rangeEditor.viewport.label': '보이는 범위',
  'rangeEditor.viewport.value.label': '{from}부터 {to}까지',
  'rangeEditor.offscreen.label': '{time} · 보이는 범위 밖',
  'rangeEditor.controls.label': '영상 조작',
  'rangeEditor.toStart.label': '구간 처음으로 가기',
  'rangeEditor.toEnd.label': '구간 끝으로 가기',
  'rangeEditor.back.label': '{n}초 뒤로 가기',
  'rangeEditor.forward.label': '{n}초 앞으로 가기',
  'rangeEditor.now.label': '지금 위치: {time}',
  'rangeEditor.mute.label': '소리 끄기',
  'rangeEditor.position.label': '지금 위치',
  'rangeEditor.position.value': '{current} / {total}',
  'shortcut.hint.label': '{label}({key})',
  'rangeEditor.uncoupled.body': '이 영상은 타임라인과 칸으로만 구간을 고를 수 있어요.',
  'rangeEditor.noLength.body': '영상 길이를 몰라 타임라인을 그릴 수 없어요. 영상을 보면 타임라인이 나와요.',

  'watch.toggle': '미리 보기',
  'watch.start.label': '영상 보기',
  'watch.start.a11y': '‘{title}’ 영상 보기',
  'watch.error.body': '미리 보기를 열 수 없어요.',
  'watch.openInChzzk.label': '치지직에서 보기',
  'watch.mark.start': '시작 찍기',
  'watch.mark.end': '끝 찍기',
  'watch.player.a11y': '‘{title}’ 미리 보기',
  'watch.range.loop.label': '구간 반복하기',

  'folder.change': '변경…',
  'pickFolder.askTitle': '저장 폴더 고르기',

  'filename.label': '파일 이름',
  'filename.reset': '원래 이름으로',
  'filename.willSaveAs': '저장될 이름: {name}',
  'filename.empty.help': '파일 이름을 넣으면 다운로드할 수 있어요.',
  'filename.reason.cleaned': '쓸 수 없는 글자를 바꿨어요.',
  'filename.reason.truncated': '이름이 길어 뒷부분을 잘랐어요.',

  'conflict.exists': '같은 이름의 파일이 이미 있어요',
  'conflict.number': '번호 붙이기',
  'conflict.overwrite': '덮어쓰기',
  'conflict.partial.title': '완료되지 않은 파일이 있어요',
  'conflict.partial.body': '{size}까지 다운로드했어요. 이어서 다운로드하면 멈춘 곳부터 이어가요.',
  'conflict.partial.freshChosen': '완료되지 않은 파일을 지우고 처음부터 다운로드해요.',
  'conflict.partialOther': '조건이 다른 완료되지 않은 파일이 있어요',
  'conflict.partialRecording.title': '같은 이름으로 마치지 않은 녹화가 있어요',
  'conflict.partialRecording.body': '녹화는 다시 할 수 없어 그 파일은 그대로 두고, 이번에는 ‘{name}’ 이름으로 녹화해요.',
  'conflict.noFreeName.body': '번호를 붙일 수 있는 이름이 남아 있지 않아요. 파일 이름을 바꿔 주세요.',
  'conflict.inQueue': '이미 다운로드 목록에 있는 영상이에요',

  'list.title': '다운로드',
  'list.clearFinished': '완료 항목 지우기',
  'list.clearFinished.help': '목록에서만 지워요. 파일은 그대로 있어요.',
  'list.empty.title': '아직 다운로드한 영상이 없어요',
  'list.empty.scope': '내 채널의 영상과 클립을 다운로드할 수 있어요',
  'list.empty.scopeDelegated': '내 채널과 맡은 채널의 영상과 클립을 다운로드할 수 있어요',
  'list.empty.step1': '치지직에서 영상 주소를 복사해 주세요',
  'list.empty.step2': '위 칸에 붙여넣어 주세요',
  'list.empty.step3': '화질을 고르고 다운로드해 주세요',
  'list.cleared': '다운로드 목록이 비어 있어요',
  'list.group.running': '다운로드 중 {n}',
  'list.group.queued': '대기 중 {n}',
  'list.group.stopped': '완료되지 않음 {n}',
  'list.group.finished': '완료 {n}',
  // 접힌 완료 그룹 펼침 단추의 숨은 개수(접힌 동안만, UI 개편 DC-53 R53-3 C-53-1)
  'list.group.hiddenCount': '{n}개 더 보기',
  // 주어 낱말은 `settings.keepAwake`와 같은 '컴퓨터'(UI 개편 DC-58, design-copy가 확인한다)
  'power.keepingAwake': '다운로드하는 동안 컴퓨터가 잠들지 않아요',
  // 시간대별 속도 제한이 지금 합계 상한일 때 받는 중 그룹 머리 옆 한 줄과 설정 행(f7 DC-F7.3, 문구표 C-f7-10)
  'job.group.rateWindowActive': '시간대 속도 제한 적용 중',
  // 모두 마친 뒤 동작(f6 DC-F6.1·F6.4, 문구표 C-f6-1~4·13·14): 목록 제목 줄 끝 Select·켜진 동안 상태 줄·실행 실패 안내
  'afterDone.label': '다운로드를 모두 마치면',
  'afterDone.none': '아무것도 안 하기',
  'afterDone.sleep': '컴퓨터 잠재우기',
  'afterDone.shutdown': '컴퓨터 끄기',
  'afterDone.status.sleep': '모두 마치면 컴퓨터를 잠재움',
  'afterDone.status.shutdown': '모두 마치면 컴퓨터를 끔',
  'afterDone.failed.sleep': '컴퓨터를 잠재우지 못했어요',
  'afterDone.failed.shutdown': '컴퓨터를 끄지 못했어요',
  'afterDone.failed.body': '앱은 켜진 채로 있어요.',

  // 상태 어휘 두 층(content.md §3.1-2): 상태 줄은 명사형 조각(job.status.*), 사건 설명은 본문 줄(*.body)
  'job.queued': '대기 중 · 앞에 {n}개',
  'job.queuedNext': '대기 중 · 곧 시작',
  'job.status.queued': '대기 중',
  // 예약 대기 행 상태 조각(f7 DC-F7.1, 문구표 C-f7-8, {time} = D49)
  'job.scheduled': '예약됨 · {time}',
  'job.status.resolving': '준비 중',
  'job.status.finalizing': '마무리 중',
  'job.status.paused': '일시정지됨',
  'job.status.completed': '완료',
  'job.status.skipped': '다운로드하지 않음',
  // 받는 중 상태 줄. 조각 결합도 deck이 한다(content.md §6.5). 총량을 모르면 NoTotal, 빠른 다시보기는 Segmented
  'job.running': '다운로드 중 · {received} / {total} · {speed} · {remaining}',
  'job.runningNoTotal': '다운로드 중 · {received} · {speed} · {remaining}',
  'job.runningSegmented': '다운로드 중 · {received} / {total} · 조각 {segDone}/{segTotal} · {speed} · {remaining}',
  'job.runningSegmentedNoTotal': '다운로드 중 · {received} · 조각 {segDone}/{segTotal} · {speed} · {remaining}',
  'job.completed': '완료 · {size} · {time}',
  'job.completedNoTime': '완료 · {size}',
  'job.completedMissing': '완료 · 파일 없음',
  'job.completedMissing.body': '파일을 옮기거나 지웠을 수 있어요.',
  // 놓친 예약(paused + 예약 시각 유지, f7 DC-F7.7, 문구표 C-f7-11)
  'job.scheduleMissed.body': '예약한 시각을 놓쳐 시작하지 못했어요.',
  // 실패 행 [⋯] › 자세히로 펼친 원문 앞 이름표(C-55-3)
  'job.error.rawLabel': '오류 원문',
  'job.skipped.body': '같은 이름의 파일이 이미 있어요.',
  'job.skippedMeanwhile.body': '다운로드하는 동안 같은 이름의 파일이 생겼어요.',
  'job.phase.downloading': '다운로드 중',
  'job.phase.reresolving': '주소를 새로 받는 중',
  // 연결 대기(D40): 상태 머신이 아니라 running의 phase다. 오류가 아니므로 빨강·실패 문구가 없다. `{elapsed}`는 `formatElapsed`(`2분째`)
  'job.phase.waitingNetwork': '연결 대기 중',
  'job.status.waitingNetwork': '연결 대기 중 · {elapsed} · {received} 다운로드됨',
  'job.waitingNetwork.body': '인터넷이 돌아오면 이어서 다운로드해요.',
  'job.recovered.body': '연결이 돌아와서 이어서 다운로드하고 있어요.',
  // 같은 세 줄의 녹화 갈래(생방송도 연결 대기에 든다, core download/live.rs). 문구표 §0 '{bytes} 받음 → 녹화 행은 녹화됨'·DC-26 ②
  'job.live.status.waitingNetwork': '연결 대기 중 · {elapsed} · {received} 녹화됨',
  'job.live.waitingNetwork.body': '인터넷이 돌아오면 이어서 녹화해요.',
  'job.live.recovered.body': '연결이 돌아와서 이어서 녹화하고 있어요.',
  'job.stale.body': '{days}일 전에 멈췄어요. 디스크에 {size} 남아 있어요.',
  'job.pausing': '일시정지하는 중',
  'job.phase.recording': '녹화 중',
  'job.live.running': '녹화 중 · {span} · {received}',
  'job.live.gaps': '놓친 조각 {n}',
  // 놓친 조각 풀이(녹화 행 본문 줄, 놓친 조각 ≥ 1일 때만, UI 개편 DC-19 ⑦ C-19-1)
  'job.live.gaps.help': '연결이 끊긴 동안의 방송 일부가 녹화에서 빠졌어요.',
  'job.live.stopping': '녹화를 마치는 중',
  'job.live.partial.body': '방송이 끊겨 이어 붙일 수 없어요. 녹화 마치기를 누르면 녹화한 부분까지 저장해요.',
  'job.live.end.ended.body': '방송이 끝나 녹화를 마쳤어요.',
  'job.live.end.stopped.body': '직접 녹화를 마쳤어요.',
  'job.live.end.restarted.body': '방송이 다시 시작돼 녹화를 마쳤어요.',
  'job.live.end.other.body': '녹화가 끊겨 녹화한 부분까지 저장했어요.',
  'job.paused': '일시정지됨 · {bytes} 다운로드됨',
  'job.live.interrupted': '녹화 끊김',
  // 녹화한 부분이 없는 끊긴 녹화의 본문 줄(DC-26 ⑤, 문구표 C-26-9)
  'job.live.interrupted.body': '녹화한 부분이 없어요. 다시 녹화를 누르면 새로 녹화를 시작해요.',
  'job.live.interruptedBytes': '녹화 끊김 · {bytes} 녹화됨',
  'receive.admin.otherChannel.title': '다른 채널의 영상이에요',
  'receive.admin.otherChannel.body': '관리자라서 다운로드할 수 있어요.',
  'receive.admin.unknown.title': '영상의 채널을 확인하지 못했어요',
  'receive.admin.unknown.body': '관리자라서 그대로 다운로드할 수 있어요.',
  'receive.recheck.offline': '로그인 서버에 연결하지 못했어요. 연결되면 다시 불러와 주세요.',
  'job.otherChannel.body': '지금 로그인한 채널로는 이어서 다운로드할 수 없는 영상이에요. 이 영상의 채널로 로그인하거나 그 채널의 편집자여야 해요.',
  'job.resumedFrom': '{size}부터 이어서 다운로드함',

  // 접근성 라벨 합성(content.md §10): 대상 먼저, 동작 뒤. 템플릿 안 합성 금지
  'a11y.more': '‘{title}’ 더 보기',
  'a11y.jobStatus': '‘{title}’: {status}',
  'a11y.jobProgress': '‘{title}’: {status}, {percent}퍼센트',
  // 적용 제한이 바뀐 낭독(f7 DC-F7.3, 문구표 C-f7-14)
  'a11y.rateWindow.on': '시간대 속도 제한을 적용했어요',
  'a11y.rateWindow.off': '시간대 속도 제한이 끝났어요',
  'a11y.cancelJob': '‘{title}’ 다운로드 취소',
  // 생방송 행의 [취소] 접근 이름(DC-26 ②, 문구표 부록 A-2)
  'a11y.cancelLive': '‘{title}’ 녹화 취소',
  'a11y.reopen': '‘{title}’ 다시 열기',
  'a11y.removeRecent': '‘{title}’ 최근 영상에서 지우기',
  'a11y.resolved': '‘{title}’ 영상 정보를 불러왔어요',
  'a11y.removeEditor': '‘{name}’ 편집자 빼기',
  'a11y.leaveDelegation': '‘{name}’ 채널의 편집자 그만두기',
  // 알림(토스트·배너) 낭독(content.md §10, ADR-0033): 알림 글 끝 마침표는 떼고 `. `로 잇는다
  'a11y.noticeAction': '{message}. ‘{action}’ 버튼이 있어요',
  'a11y.noticeUndo': '{message}. {shortcut} 키로 되돌릴 수 있어요',
  'a11y.undone': '되돌렸어요',
  // 예약이 풀려 시작함(f7 DC-F7.12, 문구표 C-f7-14). 같은 틱 여러 개는 한 번
  'a11y.schedule.started': '예약한 다운로드를 시작했어요',
  // D9 카운트다운 낭독(f6 DC-F6.13, 문구표 C-f6-15): 시작·남은 10초·켜 두기·더 기다리기·자동 중지 때만. {time} = formatSpan
  'a11y.afterDone.start.sleep': '{time} 뒤 컴퓨터를 잠재워요',
  'a11y.afterDone.start.shutdown': '{time} 뒤 컴퓨터를 꺼요',
  'a11y.afterDone.remaining': '{time} 남았어요',
  'a11y.afterDone.cancelled': '컴퓨터를 켜 두었어요',
  'a11y.afterDone.extended': '{time} 더 기다려요',
  'a11y.afterDone.autoStopped': '새 다운로드가 시작돼 기다리기를 멈췄어요',

  'action.pause': '일시정지',
  // 예약 행 [지금 다운로드](f7 DC-F7.4, 문구표 C-f7-9)
  'action.startNow': '지금 다운로드',
  'action.stopRecording': '녹화 마치기',
  'action.recordAgain': '다시 녹화',
  'action.resume': '이어서 다운로드',
  'action.retry': '다시 시도',
  'action.restartFresh': '처음부터 다시 다운로드',
  'action.undo': '되돌리기',
  'action.showTitle': '제목 전체 보기',
  'action.openFile': '열기',
  'action.remove': '목록에서 지우기',
  'action.copyUrl': '주소 복사',
  'action.copyReport': '문제 보고용 정보 복사',
  'action.reresolve': '다시 불러오기',
  'action.overwriteAndDownload': '덮어쓰고 다운로드…',
  'action.openCookieSettings': '네이버 로그인 정보 넣기…',
  'action.reenterCookies': '네이버 로그인 정보 다시 넣기…',
  'action.enableCookies': '네이버 로그인 정보 켜기…',
  'action.copied': '복사했어요',
  'action.changeFolder': '저장 폴더 변경…',

  'toast.completed': '‘{title}’ 다운로드를 마쳤어요',
  // 앱 안 완료 묶음 토스트(UI 개편 DC-63 ④, 문구표 C-63-1): 한 묶음 창(NOTIFY_BATCH_MS)에 둘 이상 끝났을 때 하나
  'toast.completedMany': '다운로드 {n}개를 마쳤어요',
  'toast.removed': '‘{title}’ 항목을 목록에서 지웠어요',
  'toast.removedMany': '파일은 그대로 두고 항목 {n}개를 목록에서 지웠어요',
  'toast.signedIn': '‘{channelName}’ 채널로 로그인했어요',
  'toast.copyFailed.report': '문제 보고용 정보를 복사하지 못했어요',
  'toast.copyFailed.about': '앱 정보를 복사하지 못했어요',
  'toast.copyFailed.url': '영상 주소를 복사하지 못했어요',
  'toast.copyFailed.loginUrl': '로그인 주소를 복사하지 못했어요',
  'toast.copyFailed.invite': '초대 주소를 복사하지 못했어요',
  'toast.browserOpenFailed': '브라우저를 열지 못했어요',
  'toast.reportHasPath': '복사한 정보에 파일 경로가 들어 있어요',
  'toast.editorRemoved': '‘{name}’ 편집자를 뺐어요',
  'toast.editorRemovedMany': '편집자 {n}명을 뺐어요',
  'toast.delegationLeft': '‘{name}’ 채널의 편집자를 그만뒀어요',

  // B1 본문(UI 개편 DC-33 ④, 문구표 C-33-1): 셈 대상은 단추가 실제로 이어받을 작업뿐이라 '받다 만'(그룹 라벨의 집합)을 쓰지 않는다
  'banner.resumable': '이어서 다운로드할 수 있는 영상이 {n}개 있어요.',
  'banner.resumeAll': '모두 이어서 다운로드',
  'banner.settingsError': '설정을 저장하지 못했어요. 디스크 공간과 권한을 확인해 주세요.',
  'engine.old.title': '이 컴퓨터의 웹 구성요소가 오래됐어요',
  'engine.old.body': '{fix} 앱은 그대로 쓸 수 있지만 화면 일부가 다르게 보일 수 있어요.',
  // 비정상 종료 안내 B6(f1, 문구표 C-f1-1·C-f1-2·C-f1-7)
  'crash.banner.title': '지난번에 앱이 갑자기 꺼졌어요',
  'crash.banner.body.local': '기록은 이 컴퓨터에만 있고 보내지 않았어요. 문제 보고용 정보를 복사해 관리자에게 보내 주세요.',
  'crash.banner.body.auto': '자동 보내기가 켜져 있어 이 기록을 관리자에게 보내요.',
  'crash.banner.body.sent': '이 기록을 관리자에게 보냈어요.',
  'crash.trace': '앱이 갑자기 꺼진 시각: {time}',
  // 크래시 보고 보내기(f2, 문구표 C-f1-10·C-f2-1~12·C-f2-19). C-f2-3·C-f2-11은 실제로 보내는 CPU 종류(arch)를 넣었다(carryover, 처리방침 #crash와 같은 항목)
  'crash.review': '관리자에게 보내기…',
  'crash.consent.title': '이 기록을 관리자에게 보낼까요?',
  'crash.consent.titleAuto': '앞으로 기록을 자동으로 보낼까요?',
  'crash.consent.purpose': '앱이 갑자기 꺼진 원인을 찾는 데만 써요.',
  'crash.consent.items': '앱 버전, 운영체제 종류와 버전, CPU 종류, 꺼진 종류, 오류가 난 코드 위치만 보내요.',
  'crash.consent.retention': '보낸 기록은 {days}일 뒤 지워져요.',
  'crash.consent.optional': '보내지 않아도 앱을 쓰는 데 달라지는 것은 없어요.',
  'crash.consent.withdraw': '설정 › 정보에서 언제든 자동 보내기를 끌 수 있어요.',
  'crash.consent.send': '보내기',
  'crash.consent.dontSend': '보내지 않기',
  'crash.consent.auto': '앞으로 자동으로 보내기',
  'crash.preview.title': '보낼 내용',
  'crash.preview.autoTitle': '보내는 내용',
  'crash.preview.caption': '보내는 내용에는 채널 이름이나 네이버 로그인 정보가 들어가지 않아요.',
  'settings.crashReportAuto': '앱이 갑자기 꺼지면 기록을 관리자에게 자동으로 보내기',
  'settings.crashReportAuto.help': '앱 버전, 운영체제, CPU 종류, 꺼진 종류, 오류가 난 코드 위치만 보내요.',
  'toast.crashReportOff': '자동 보내기를 껐어요',
  'banner.resumeNeedsLogin': '로그인하면 이어서 다운로드할 수 있는 영상이 {n}개 있어요.',

  // 대화상자 7종(content.md §5.3 표가 유일한 원천). 안전 쪽 라벨은 현재 상태를 이어 가는 말이다
  'dialog.close.title': '다운로드 중인 영상을 일시정지하고 닫을까요?',
  'dialog.close.body': '다운로드 중인 영상이 {n}개 있어요. 닫으면 일시정지되고, 다음에 앱을 열면 이어서 다운로드할 수 있어요.',
  'dialog.close.confirm': '일시정지하고 닫기',
  'dialog.closeLive.title': '녹화를 마치고 닫을까요?',
  'dialog.closeLive.body': '다운로드 중이거나 녹화 중인 영상이 {n}개 있어요. 닫으면 녹화 중인 방송은 지금까지 녹화한 만큼 저장하고, 나머지는 일시정지돼요.',
  'dialog.closeLive.allBody': '녹화 중인 방송이 {n}개 있어요. 닫으면 지금까지 녹화한 만큼 저장하고 녹화를 마쳐요.',
  'dialog.closeLive.confirm': '녹화를 마치고 닫기',
  // 예약만 남은 채 닫기(f7 DC-F7.8, 문구표 C-f7-12). 실행 쪽 [닫기]는 common.close를 쓴다
  'dialog.closeScheduled.title': '예약한 다운로드를 두고 닫을까요?',
  'dialog.closeScheduled.body': '예약한 다운로드 {n}개는 앱이 켜져 있을 때만 시작해요.',
  'dialog.closeScheduled.keep': '창 열어 두기',
  'dialog.cancel.title': '다운로드를 취소할까요?',
  'dialog.cancel.body': '{size}까지 다운로드했어요. 취소하면 완료되지 않은 파일이 지워지고 되돌릴 수 없어요.',
  'dialog.cancel.confirm': '취소하고 지우기',
  'dialog.cancel.live.body': '{size}까지 녹화했어요. 취소하면 녹화한 부분이 지워지고 되돌릴 수 없어요.',
  // D2 생방송 분기 제목(C-26-6: 이름 없는 판, dialog.cancel.title과 같은 판)과 유지 단추(C-26-4, D8 안전 쪽도 이 키)
  'dialog.cancel.live.title': '녹화를 취소할까요?',
  'dialog.cancel.live.keepRunning': '녹화 계속',
  'dialog.cancel.keepRunning': '다운로드 계속',
  'dialog.stopLive.title': '녹화를 마칠까요?',
  'dialog.stopLive.body': '{size}까지 녹화했어요. 녹화한 만큼 저장하고 녹화를 끝내요. 되돌릴 수 없어요.',
  // D9 카운트다운(f6 DC-F6.13·DC-67 67.1, 문구표 C-f6-7·8·9·11): 오른쪽 채움 = 켜 두기(실행을 막는 쪽), 왼쪽 neutral = 더 기다리기
  'dialog.afterDoneSleep.title': '컴퓨터를 잠재울까요?',
  'dialog.afterDoneShutdown.title': '컴퓨터를 끌까요?',
  'dialog.afterDoneSleep.body': '다운로드를 모두 마쳤어요. {time} 뒤 컴퓨터를 잠재워요.',
  'dialog.afterDoneShutdown.body': '다운로드를 모두 마쳤어요. {time} 뒤 컴퓨터를 꺼요.',
  'dialog.afterDone.keep': '켜 두기',
  'dialog.afterDone.extend': '더 기다리기',
  'dialog.cancel.keepPaused': '그대로 두기',
  'dialog.legacy.title': '예전 설정을 가져올까요?',
  'dialog.legacy.body': '예전 명령줄 버전에서 찾은 것이에요.',
  // 가져올 것의 항목이자 같은 글자를 쓰는 화면의 라벨(저장 폴더 필드, 쿠키 섹션 머리)이다: 같은 문구는 키 하나(content.md §2)
  'dialog.legacy.item.folder': '저장 폴더',
  'dialog.legacy.item.recent': '최근 영상 {n}개',
  'dialog.legacy.item.cookies': '네이버 로그인 정보',
  'dialog.legacy.cookiesOff.help': '네이버 로그인 정보는 꺼진 채로 가져와요. 설정 › 계정의 네이버 로그인 정보에서 켤 수 있어요.',
  'dialog.legacy.import': '가져오기',
  'dialog.overwrite.title': '같은 이름의 파일을 덮어쓸까요?',
  'dialog.overwrite.body': '지금 있는 파일을 지우고 새로 다운로드해요. 되돌릴 수 없어요.',
  'dialog.overwrite.confirm': '덮어쓰고 다운로드',
  'dialog.logout.title': '로그아웃할까요?',
  'dialog.logout.body.jobs': '다운로드 중인 영상은 계속 다운로드해요.',
  'dialog.logout.body.relogin': '다시 쓰려면 치지직으로 다시 로그인해야 해요.',
  'dialog.logout.confirm': '로그아웃',
  'dialog.logout.keep': '로그인 유지',
  'dialog.leave.title': '이 채널의 편집자를 그만둘까요?',
  'dialog.leave.body': '그만두면 이 채널의 영상을 다운로드할 수 없어요. 다시 편집자가 되려면 채널 주인에게 새 초대 주소를 받아야 해요.',
  'dialog.leave.keep': '편집자 유지',
  'dialog.update.title': '업데이트하고 다시 시작할까요?',
  'dialog.update.body': '다운로드 중인 영상 {n}개는 일시정지돼요. 다시 시작한 뒤 [이어서 다운로드]로 이어갈 수 있어요.',
  'dialog.updateLive.body': '다운로드 중이거나 녹화 중인 영상이 {n}개 있어요. 녹화 중인 방송은 지금까지 녹화한 만큼 저장하고, 나머지는 일시정지돼요. 다시 시작한 뒤 [이어서 다운로드]로 이어갈 수 있어요.',
  'dialog.updateLive.allBody': '녹화 중인 방송이 {n}개 있어요. 업데이트하면 지금까지 녹화한 만큼 저장하고 녹화를 마쳐요.',
  'dialog.update.confirm': '업데이트하고 다시 시작',

  'legacy.done': '설정을 가져왔어요',
  'legacy.notFound': '이 폴더에서 예전 설정을 찾지 못했어요',

  'settings.storage': '저장 위치',
  'settings.defaultFolder': '기본 저장 폴더',
  'settings.askFolder': '다운로드할 때마다 저장 폴더 묻기',
  'settings.askFolder.help': '카드에서 다운로드를 누를 때만 물어요. 고른 폴더는 그 다운로드에만 쓰고 기본 저장 폴더는 바뀌지 않아요.',
  'settings.parallel': '동시에 다운로드하는 영상 수',
  'settings.parallel.help': '둘 이상이면 빨라질 수 있지만 인터넷을 더 많이 써요.',
  'settings.segments': '한 번에 다운로드하는 조각 수',
  'settings.segments.help':
    '빠른 다시보기는 영상을 작은 조각으로 나눠 다운로드해요. 숫자가 클수록 빠르지만 인터넷을 더 많이 써요.',
  'settings.totalRate': '모든 영상을 합한 최대 속도',
  'settings.totalRate.help': '여러 영상을 함께 다운로드할 때 합쳐서 이 속도를 넘지 않아요. 생방송 녹화는 제한하지 않아요.',
  'settings.jobRate': '영상 하나의 최대 속도',
  'settings.jobRate.help': '영상마다 이 속도를 넘지 않아요. 다운로드 중인 영상에도 바로 적용돼요.',
  'settings.rateLimit.off': '제한 없음',
  // 시간대별 속도 제한(f7 DC-F7.2, 문구표 C-f7-1~4). 전체 속도 행 바로 아래(사양 S-10). 시작·끝 라벨(C-f7-2)은 값이 같은
  // 구간 편집의 range.start·range.end를 쓴다(DC11 같은 값 한 키)
  'settings.rateWindow': '시간대별 속도 제한',
  'settings.rateWindow.help': '앱이 켜져 있을 때만 적용돼요. 컴퓨터가 잠들어 있으면 예약한 다운로드도 시작하지 못할 수 있어요.',
  'settings.rateWindow.limit': '이 시간대의 최대 속도',
  'settings.autoResume': '앱을 열면 끊긴 영상을 자동으로 이어서 다운로드하기',
  'settings.autoResume.help': '끊긴 녹화는 녹화한 부분까지 저장해요. 꺼져 있으면 위쪽 안내 줄에서 직접 이어서 다운로드해요.',
  'settings.keepAwake': '다운로드하는 동안 컴퓨터가 잠들지 않게 하기',
  'settings.keepAwake.help': '끄면 한동안 자리를 비울 때 다운로드가 멈출 수 있어요. 화면은 꺼져도 돼요.',
  'settings.embedMetadata': '다운로드한 영상에 제목과 표지 넣기',
  'settings.embedMetadata.help': '파일 목록과 영상 보는 앱에서 제목·채널·날짜·표지가 보여요. 원본 주소도 함께 들어가요.',
  'settings.fileNameTemplate': '파일 이름 규칙',
  'settings.fileNameTemplate.help':
    '쓸 수 있는 말: {title} 제목 · {channel} 채널 · {date} 날짜 · {no} 영상 번호 · {prefix} 날짜나 종류 머리.',
  'settings.fileNameTemplate.preview': '예: {name}',
  'settings.fileNameTemplate.reset': '기본값으로',
  // 초안 ≠ 저장값인 칸의 상태 조각(DC-48 ⑧, 문구표 C-48-5). 파일 이름 규칙·쿠키 두 칸이 함께 쓴다
  'settings.unsaved': '저장 안 됨',
  'settings.fileNameTemplate.error.brace': '중괄호 { } 짝이 맞지 않아요.',
  'settings.fileNameTemplate.error.unknown': '쓸 수 없는 말이 들어 있어요: {token}',
  'settings.fileNameTemplate.error.duplicate': '한 번만 쓸 수 있는 말이 두 번 들어 있어요: {token}',
  'settings.fileNameTemplate.error.separator': '슬래시와 역슬래시는 쓸 수 없어요. 폴더는 만들지 않아요.',
  'settings.fileNameTemplate.error.noTitle': '제목 자리({title})가 있어야 해요.',
  'settings.fileNameTemplate.error.tooLong': '규칙이 너무 길어요. 줄여 주세요.',
  // 알림 절(f4 C-f4-1·2·3·5). 도움말은 두 스위치가 함께 쓰는 한 줄이다(둘 다 같은 aria-describedby)
  'settings.notifications': '알림',
  'settings.notifyCompleted': '다운로드를 마치면 알리기',
  'settings.notifyProblems': '다운로드를 마치지 못하거나 멈추면 알리기',
  'settings.notifications.help': '앱 창이 앞에 없을 때의 알림과 아이콘 깜빡임만 꺼져요. 목록의 상태와 앱 안 알림은 그대로예요.',
  'settings.view': '보기',
  'settings.textScale': '글자 크기',
  'settings.textScale.default': '기본',
  'settings.textScale.large': '크게',
  'settings.textScale.xLarge': '아주 크게',
  'settings.theme': '모양',
  'settings.theme.system': '시스템',
  'settings.theme.light': '밝게',
  'settings.theme.dark': '어둡게',
  'settings.account': '계정',

  'settings.cookie.body':
    '연령 제한이나 구독자 전용 영상은 네이버에 로그인한 상태여야 다운로드할 수 있어요. 브라우저에서 복사한 네이버 로그인 쿠키 두 개를 넣으면 이 컴퓨터의 설정 폴더에만 저장하고, 치지직 영상 정보를 불러올 때만 써요.',
  'settings.cookie.help':
    '이 값은 비밀번호 없이 로그인된 상태 그 자체예요. 개발자나 관리자는 이 값을 묻지 않아요. 보내 달라는 메시지를 받으면 사기예요. 네이버에서 로그아웃하면 값이 만료돼 다시 넣어야 해요.',
  'settings.cookie.use': '네이버 로그인 정보 사용',
  'settings.cookie.saved': '저장됨',
  'settings.cookie.notSaved': '저장된 값 없음',
  'settings.cookie.clear': '값 지우기',
  'settings.cookie.howto': '값을 찾는 방법',
  'settings.cookie.bothRequired': '두 값을 모두 넣어 주세요',
  'settings.cookie.show': '값 보기',
  'settings.cookie.howto.step1': '브라우저에서 chzzk.naver.com에 로그인해 주세요',
  'settings.cookie.howto.step2': '개발자 도구를 열어 주세요: {devtools}',
  'settings.cookie.howto.step3': '‘애플리케이션(Application)’ › ‘쿠키’에서 https://chzzk.naver.com 항목을 열어 주세요',
  'settings.cookie.howto.step4': '{cookieA}와 {cookieB}의 값을 각각 복사해 붙여넣어 주세요',

  'settings.legacy.title': '예전 설정',
  'settings.legacy.label': '예전 명령줄 버전의 설정',
  'settings.legacy.body': '예전 명령줄 버전의 설정과 최근 영상을 가져와요.',
  'settings.legacy.pick': '폴더 고르기…',
  'settings.legacy.last': '마지막 가져오기: {path}',

  'settings.about.title': '정보',
  'settings.about.version': '버전 {app}',
  'settings.about.licenses': '오픈소스 라이선스',
  'settings.about.openLogs': '로그 폴더 열기',
  'settings.about.checkUpdate': '업데이트 확인',
  'settings.about.checking': '업데이트 확인 중',
  'settings.about.upToDate': '최신 버전이에요',
  'settings.about.checkFailed': '업데이트를 확인하지 못했어요',
  // 확인 결과 출처 불일치(UI 개편 DC-65 R65-4, 문구표 C-65-1): 배너 제목 update.untrusted를 빌리지 않는다
  'settings.about.checkUntrusted': '새 버전 정보를 확인할 수 없어요',
  // 정보 절 [문제 보고용 정보 복사] 아래 펼침(F3 C-f3-2·C-f3-3, DC-F3.3)
  'about.preview.title': '복사할 내용',
  'about.preview.caption': '저장 폴더 경로, 영상 주소, 최근 영상 목록, 네이버 로그인 정보는 넣지 않아요.',

  'auth.signedOut.title': '로그인이 필요해요',
  'auth.consent':
    '로그인하면 채널 이름과 채널 ID만 알게 되고, 네이버 비밀번호는 받지 않아요. 언제든 설정 › 계정에서 로그아웃할 수 있어요.',
  'auth.privacy': '개인정보 처리방침',
  'auth.intro': '치지직 계정으로 로그인하면 쓸 수 있어요. 다운로드할 수 있는 영상은 내 채널과 맡은 채널의 영상이에요.',
  'auth.login': '치지직으로 로그인',
  'auth.relogin': '다시 로그인',
  'auth.reconnect': '다시 연결',
  'auth.reconnectFailed': '{time}에 다시 연결했지만 아직 연결되지 않았어요. 잠시 뒤 다시 연결해 주세요.',
  'auth.reconnect.help': '[다시 연결]은 지금 로그인을 그대로 두고 로그인 서버에 다시 연결해요.',
  'auth.checking': '로그인 상태 확인 중',
  'auth.checking.body': '최대 {secs}초쯤 걸려요.',
  'auth.pending.title': '브라우저에서 로그인해 주세요',
  'auth.pending.body': '브라우저에서 치지직 로그인을 마치면 자동으로 넘어가요.',
  'auth.pending.sameDevice': '로그인 주소는 이 컴퓨터의 브라우저에서 열어 주세요.',
  'auth.pending.stuck': '브라우저에 연결할 수 없다는 오류가 보이면 다시 로그인해 주세요.',
  'auth.reopen': '브라우저 다시 열기',
  'auth.copyLoginUrl': '로그인 주소 복사',
  'auth.browserHelp': '브라우저가 열리지 않을 때',
  'auth.otherAccount': '다른 계정으로 로그인',
  'auth.otherAccount.help': '다른 계정으로 로그인하려면 브라우저에서 네이버 로그아웃을 먼저 해 주세요.',
  'auth.channelLabel': '로그인한 채널',
  'auth.denied.title': '사용 허가가 없는 채널이에요',
  'auth.denied.body': '허가를 받으려면 관리자에게 채널 이름을 알려 주세요. 허가를 받은 뒤 [다시 시도]를 눌러 주세요.',
  'auth.denied.editorHint': '초대 주소를 열었다면 관리자가 허가할 때 편집자가 돼요.',
  'auth.dailyLimit.title': '오늘은 이 채널로 시작할 수 없어요',
  'auth.dailyLimit.body': '오늘의 하루 자동 허가 수가 다 찼어요. 한국 시간 자정이 지난 뒤 [다시 시도]를 눌러 주세요.',
  'auth.dailyLimit.editorHint': '초대 주소를 열었다면 다음에 로그인할 때 편집자가 돼요.',
  'auth.blocked.title': '사용이 막힌 채널이에요',
  'auth.blocked.body': '관리자가 이 채널의 사용을 막았어요. 관리자에게 채널 이름을 알려 주세요.',
  'auth.removed.title': '사용 허가가 더 이상 없어요',
  'auth.removed.body': '계속 쓰려면 관리자에게 문의해 주세요.',
  'auth.loginTimeout.title': '로그인 시간이 지났어요',
  'auth.loginTimeout.body': '로그인은 {mins}분 안에 마쳐야 해요.',
  'auth.sessionExpired.title': '로그인이 만료됐어요',
  'auth.revoked.title': '다시 로그인이 필요해요',
  'auth.revoked.body': '이 기기의 로그인이 더 이상 유효하지 않아요.',
  'auth.reuse.body': '보안을 위해 다시 로그인해 주세요.',
  'auth.graceExpired.title': '로그인 서버에 한동안 연결하지 못했어요',
  'auth.graceExpired.body': '인터넷 연결을 확인한 뒤 다시 연결해 주세요. 다운로드 중인 영상은 계속 다운로드해요.',
  'auth.network.title': '로그인 서버에 연결하지 못했어요',
  'auth.network.body': '인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
  'auth.server.title': '로그인 요청을 처리하지 못했어요',
  'auth.server.body': '잠시 뒤 다시 시도해 주세요.',
  'auth.unknown.title': '로그인 상태를 확인하지 못했어요',
  'auth.unknown.body': '잠시 뒤 다시 로그인해 주세요.',
  'auth.lost.title': '로그인을 마무리하지 못했어요',
  'auth.lost.body': '[다시 로그인]을 누르면 처음부터 다시 로그인할 수 있어요.',
  'auth.receiver.title': '로그인을 준비하지 못했어요',
  'auth.receiver.body': '[다시 로그인]을 눌러 주세요. 계속되면 앱을 다시 시작해 주세요.',
  'auth.runningNote':
    '다운로드 중이거나 대기 중인 영상 {n}개는 계속 다운로드해요. 일시정지하려면 앱을 닫아 주세요. 다음에 로그인하면 이어서 다운로드할 수 있어요.',

  'account.lastSeen': '마지막 확인 {time}',
  'account.menu': '계정 메뉴',
  'account.offline': '오프라인 · {until}까지 사용 가능',
  'account.offline.help': '로그인 서버에 연결하지 못했어요. 다시 연결되면 자동으로 확인해요.',
  'account.logout': '로그아웃…',
  'editors.title': '편집자',
  'editors.empty': '영상 다운로드를 맡긴 사람이 없어요.',
  'editors.help': '맡긴 사람은 내 채널의 영상과 클립을 다운로드할 수 있어요.',
  'editors.pending': '보낸 초대 주소 있음 · {date}까지',
  'editors.pending.replaceNote': '새로 만들면 앞서 보낸 초대 주소는 쓸 수 없게 돼요.',
  'editors.limit': '편집자는 {n}명까지 맡길 수 있어요.',
  'editors.offline': '로그인 서버에 연결되면 초대 주소를 만들 수 있어요.',
  'editors.loadFailed': '편집자 목록을 불러오지 못했어요.',
  'editors.notReady': '로그인 서버가 아직 이 기능을 준비하지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  'editors.since': '{date}부터',
  'editors.waiting': '관리자 허가 기다리는 중 · 초대 연 날 {date}',
  'editors.invite.make': '초대 주소 만들기',
  'editors.invite.label': '초대 주소',
  'editors.invite.help': '편집자에게 보내 주세요. 주소를 연 사람이 편집자가 되니 다른 사람에게는 보내지 마세요. 한 번만 쓸 수 있고 {days}일 뒤 사라져요.',
  'editors.invite.once': '이 화면을 닫으면 주소를 다시 볼 수 없어요.',
  'editors.invite.made': '초대 주소를 만들었어요',
  'editors.invite.failed': '초대 주소를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  'editors.remove': '편집자 빼기',
  'editors.remove.failed': '편집자를 빼지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  'delegated.title': '맡은 채널',
  'delegated.help': '맡은 채널의 영상과 클립도 다운로드할 수 있어요.',
  'delegated.leave': '편집자 그만두기',
  'delegated.leave.failed': '편집자를 그만두지 못했어요. 잠시 뒤 다시 시도해 주세요.',

  // 오류 L2 도움말 링크(patterns.md §10.1, content.md §9.1): 주제 이름은 `help/<id>.md`의 제목 그대로다
  'help.link.label': '도움말 보기: {topic}',
  'help.editors.title': '다른 채널의 영상 다운로드',
  // 엔진 오래됨 배너의 도움말 주제(UI 개편 DC-66 ①, 문구표 C-66-3)
  'help.engine.title': '화면 일부가 다르게 보일 때',
  'help.report.title': '문제를 보고할 때',
  'help.loginDenied.title': '로그인이 거부될 때',
  'help.encrypted.title': '보호된 영상을 받을 수 없을 때',
  'help.delegatedLive.title': '맡은 채널의 생방송을 받고 싶을 때',

  'update.banner': '새 버전이 있어요: {version}',
  'update.install': '지금 업데이트',
  'update.downloading': '업데이트 다운로드 중 · {percent}',
  'update.installing': '설치하고 다시 시작하는 중',
  'update.failed': '업데이트하지 못했어요',
  'update.untrusted': '업데이트 파일을 확인할 수 없어 다운로드하지 않았어요',
  'update.notes.title': '이번 버전에서 바뀐 점',

  // OS 알림·전원 사유(content.md §14). Rust 상수(`crates/shell/src/notify.rs`)와 같은 글자다. 제목에 앱 이름을 넣지 않는다.
  // `notify.many`는 완료·실패 묶음 알림 둘의 본문 `many_body`다(제목은 `completed`·`failed`가 다르다)
  'notify.completed': '다운로드를 마쳤어요',
  'notify.failed': '다운로드를 마치지 못했어요',
  'notify.stalled': '다운로드가 멈췄어요',
  // 생방송 녹화 갈래(#342, DC-26 ②). 묶음이 모두 녹화일 때만 쓰고, 녹화와 VOD가 섞이면 위 다운로드 제목이다
  'notify.live.completed': '녹화를 마쳤어요',
  'notify.live.failed': '녹화를 마치지 못했어요',
  'notify.live.stalled': '녹화가 멈췄어요',
  'notify.many': '{title} 외 {n}개',
  'power.reason': '치지직 영상 {n}개 다운로드 중',

  // 명령줄(cli-mode.md §11). Rust 상수(`crates/shell/src/cli/copy.rs`)와 같은 글자다. 대조는 `app/src-tauri/src/cli_copy.rs`.
  // 로그인 거부·오류의 첫 줄은 기존 `auth.*.title`을, 진행 단계는 `job.*`를 Rust 상수가 그대로 쓴다(같은 테스트가 본다)
  'cli.loginNeeded.body': '로그인이 필요해요. `login`으로 로그인한 뒤 다시 실행해 주세요.',
  'cli.login.waiting': '브라우저에서 로그인해 주세요. 끝나면 여기로 돌아와요. 그만두려면 이 키를 눌러 주세요: {interrupt}',
  'cli.login.done': '로그인했어요: {name}',
  'cli.login.already': '이미 로그인되어 있어요: {name}',
  'cli.login.cancelled': '로그인을 그만뒀어요.',
  'cli.login.timeout': '로그인 시간이 지났어요. 다시 실행해 주세요.',
  'cli.login.openFailed': '브라우저를 열지 못했어요. 기본 브라우저를 확인한 뒤 다시 실행해 주세요.',
  'cli.login.deniedNext': '허가를 받은 뒤 다시 `login`을 실행해 주세요.',
  'cli.login.dailyLimitNext': '다음 날 다시 `login`을 실행해 주세요.',
  'cli.login.disabled': '이 빌드는 로그인을 쓰지 않아요.',
  'cli.appOpen.body': '앱이 열려 있어요. 앱을 닫은 뒤 다시 실행해 주세요.',
  'cli.useConsoleExe': '명령줄에서는 같은 폴더의 chzzk-cli.exe를 써 주세요.',
  'cli.busy.body': '명령줄에서 다운로드 중이에요. 끝난 뒤 다시 열어 주세요.',
  'cli.paused.body': '멈췄어요. 같은 명령을 다시 실행하면 이어서 다운로드해요.',
  'cli.exists.label': '이미 있어요: {path}',
  'cli.liveUnsupported.body': '생방송은 앱에서 녹화해 주세요.',

  // 채널 홈·내 파일·다운로드 창이 함께 쓰는 말
  'kind.replay': '지난 방송',
  'kind.upload': '업로드한 영상',
  'common.kind': '종류',
  'common.sort': '정렬',
  'sort.published': '업로드한 날 순',
  'sort.finished': '다운로드한 날 순',
  'library.scan': '폴더에서 찾기…',
  'file.drive': '{drive} 드라이브가 연결되지 않았어요',
  'file.notFound': '파일을 찾을 수 없어요',
} as const;

export const ko = { ...base, ...downloadCopy, ...filesCopy, ...homeCopy, ...liveCopy, ...guideCopy } as const;

export type CopyKey = keyof typeof ko;
export type CopyVars = Record<string, string | number>;

/** 문구를 자리표시 경계에서 나눈 조각. `slot`이 있으면 그 자리의 값이다(호출부가 kbd 칩 같은 요소로 그린다) */
export interface CopyPart {
  text: string;
  slot?: string;
}

/**
 * `t`와 같은 치환을 하되 결과를 조각으로 돌려준다(UI 개편 M15 DC-47 ④: 키 이름마다 kbd 칩 하나).
 * 조각의 글자를 이으면 `t(key, vars)`와 같다. 값이 없는 자리표시는 글자 그대로 남는다
 */
export function tParts(key: CopyKey, vars: CopyVars): CopyPart[] {
  const s: string = ko[key];
  const out: CopyPart[] = [];
  let last = 0;
  for (const m of s.matchAll(/\{(\w+)\}/g)) {
    const name = m[1];
    if (!(name in vars)) continue;
    const at = m.index ?? 0;
    if (at > last) out.push({ text: s.slice(last, at) });
    out.push({ text: String(vars[name]), slot: name });
    last = at + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

/** 문구를 꺼내 `{name}` 자리를 채운다. 값이 없는 자리는 그대로 둔다(빠진 값이 눈에 띄게). */
export function t(key: CopyKey, vars?: CopyVars): string {
  const s: string = ko[key];
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

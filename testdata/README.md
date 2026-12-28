# testdata — 합성 fixture

여기 파일은 모두 **합성**이다. 실제 방송·채널·영상의 응답이나 미디어가 아니며, 실제 서명 토큰도 없다.
`scripts/fixtures/gen-fixtures.mjs`가 결정적으로 만든다(`--check`로 저장소 파일과 같은지 확인).

- 채널 ID는 0으로 채운 32자리 hex(`000…a1` 등), 채널 이름·제목은 `테스트채널` 같은 가짜 값이다.
- 미디어 호스트는 `*.example.invalid`다(코어는 미디어 호스트를 검사하지 않는다). API 경로 모양만 실제와 같다.
- 서명 자리는 `hdnts=st=0~exp=0~…~hmac=0000`, `hdntl=exp=0~…~hmac=fakepath`, `_lsu_sa_=0000` 같은 자리표시자다. master 쿼리와 variant 경로 토큰의 hmac 자리는 일부러 다르다.
- 날짜·시각·길이·비트레이트도 둥근 가짜 값이다(`2026-01-02 12:00:00`, 740초, `PT1H0M0.000S` 등).
- 클립의 `makerChannel`(`…d4`, `제작자채널`)은 `ownerChannel`(`…c3`, `클립채널`)과 다르다. 소유 판정은 owner를 따라야 한다.
- fMP4(`hls/init.mp4`, `seg0.m4v`, `seg1.m4v`)는 상자 구조(`ftyp`·`moov` / `styp`·(`moof`·`mdat`·`emsg`)×2)만 맞춘 가짜 바이트다. 디코드되지 않는다. `seg0`·`seg1`은 모든 샘플이 `trex` 기본값(동기)이고, `seg_nonsync.m4v`는 비디오 `trun`의 `first_sample_flags`에 non-sync(P 프레임)를 실은 음성 조각이다(키프레임 판정 `download::defrag::keyframe`, core.md 구현 중 변경 70).
- **예외: `hls/full2_flat.mp4`와 `hls/full2_tagged_{own,delegated}.mp4`도 생성기가 만들지 않는 정적 바이너리다.** `init.mp4`‖`seg0.m4v`‖`seg1.m4v`를 받은 결과를 마무리가 일반 mp4로 바꾼 것(`download::defrag`, core.md 구현 중 변경 71)이고, 코어 `tests/segmented.rs` `fixture_concat_box_order`가 이 파일과 바이트로 비교한다(네이티브 E2E는 태그를 넣은 `full2_tagged_*.mp4`로 판정한다, 아래 `hls/` 행). defrag나 그 셋을 바꾸면 `UPDATE_FLAT_GOLDEN=1 cargo test -p chzzk-core --test segmented fixture_concat_box_order`로 다시 만든다(`full2_tagged_*`는 `... fixture_tagged_goldens`).
- **예외: `vod/audio_cmaf_flat.m4a`도 생성기가 만들지 않는 정적 바이너리다.** `vod/audio_cmaf.m4a`(생성기가 만드는 합성 CMAF 오디오: `ftyp`(dash·cmfc) → `moov`(soun 1) → `sidx` → (`moof`·`mdat`) × 3, 샘플 12개)를 받은 결과를 마무리가 일반 m4a로 바꾼 것(오디오만 받기, core.md 구현 중 변경 84)이고, 코어 `tests/audio.rs`가 바이트로 비교한다. defrag나 원본을 바꾸면 `UPDATE_AUDIO_GOLDEN=1 cargo test -p chzzk-core --test audio full_download_is_flat_m4a`로 다시 만든다.
- **예외: `live/synthetic_frag.mp4`는 생성기가 만들지 않는 정적 바이너리다**(`gen-fixtures.mjs`의 출력 목록에 없어 `--check`와 겹치지 않는다). ffmpeg lavfi 합성 신호(`testsrc` 64×64 30fps → libx264 High, B 프레임 2, GOP 30 / `sine` 440Hz 48kHz 모노 → AAC-LC, 3초)를 `-movflags frag_keyframe+empty_moov+default_base_moof`로 조각낸 디코드 가능한 fMP4다(`ftyp`·`moov`(mvex) / (`moof`·`mdat`)×7 / `mfra`, 약 21 KB). 모양은 예: `ffmpeg -f lavfi -i testsrc=duration=3:size=64x64:rate=30 -f lavfi -i sine=frequency=440:duration=3:sample_rate=48000 -c:v libx264 -g 30 -bf 2 -c:a aac -ac 1 -movflags frag_keyframe+empty_moov+default_base_moof synthetic_frag.mp4`(인코더 버전·프리셋에 따라 바이트는 달라진다. 테스트는 바이트가 아니라 구조와 원본 대비 등가성만 본다). 생방송 결과의 일반 mp4 변환(`download::defrag`)과 `tests/recording.rs`의 실제 조각 녹화가 쓴다.

| 폴더 | 내용 | 테스트가 기대는 구조 |
|---|---|---|
| `hls/` | 빠른 다시보기(`inKey: null`) info, master(variant 5개), media(세그먼트 30개 × 2초), fMP4, 그리고 정적 golden `full2_tagged_own.mp4`·`full2_tagged_delegated.mp4`(앱 기본 설정으로 받은 결과: 일반 mp4 변환 + 제목·채널·날짜·원본 주소·표지. 코어 `fixture_tagged_goldens`가 `UPDATE_FLAT_GOLDEN=1`로 만들고 네이티브 E2E가 판정한다) | `liveRewindPlaybackJson`이 JSON이 든 **문자열**, variant URI 경로의 `hdntl=` 토큰, MAP URI 쿼리 보존 |
| `live/` | 생방송 `live-detail` 응답 넷: 진행 중(HLS·LLHLS 순서 둘), 종료(`CLOSE`, 재생 정보 없음), 성인 차단(재생 정보 없음). 그리고 정적 합성 fMP4 `synthetic_frag.mp4`(위 예외) | `livePlaybackJson`이 JSON이 든 **문자열**, 같은 `protocol: "HLS"`인 media 둘을 `mediaId`로 구분, `audioOnly` 트랙 |
| `vod/` | 일반 VOD(`inKey` 있음) info와 MPD 셋(`playback.mpd`, 오디오 set이 없는 `playback_noaudio.mpd`, 오디오 rep이 둘인 `playback_audio2.mpd`), 합성 CMAF 오디오 `audio_cmaf.m4a`와 평탄화 golden `audio_cmaf_flat.m4a`, 그리고 PD mp4 모양 셋(`pd_faststart.mp4` `[ftyp, moov, free, mdat]`, `pd_udta.mp4` 옛 `udta` 있음, `pd_co64.mp4` `stco` 대신 `co64`. 구조만 합성한 것이라 재생은 안 된다), 구간 받기 원본 둘(`pd_range.mp4` `stco`·`ctts` v0·편집 목록, `pd_range_v1.mp4` `co64`·`ctts` v1·`stz2`·소리가 늦게 시작하는 빈 편집. 샘플마다 바이트가 달라 자른 결과를 대조한다. 역시 재생은 안 된다) | `video/mp4` PD 2개 + `video/mp2t` UUID 2개(mimeType 상속, PD와 같은 라벨·서명 BaseURL·SegmentTemplate을 가진 미끼) + `audio/mp4` 1개(`codecs`·`audioSamplingRate`·라벨·SegmentList), `ContentProtection` 없음. `playback_audio2.mpd`는 96kbps가 앞·128kbps가 뒤다 |
| `clip/` | 클립 play-info 2개와 MPD(세로 영상, PD 2개) | `%xx` 인코딩 서명 쿼리 보존, resolution 라벨 기준 선택 |
| `synthetic/` | `vod_info_aes.json`(`encryptionType: "AES"`), `media_*.m3u8`(태그 하나씩 넣거나 뺀 변형), 표지 판정용 이미지 셋(`thumb.jpg` 1x1 JPEG, `thumb.png` 1x1 PNG, `thumb.webp` 거부 확인용 가짜 머리) | 미지원 태그·암호화 거부와 허용 규칙 |
| `channel/` | 채널 목록 응답: 영상 두 쪽(`videos_page0`·`videos_page1`, 다른 채널의 항목 하나·쪽 사이에 되풀이되는 항목·뒤섞인 게시일·썸네일 없음·서명 자리표시 `trailerUrl`)과 빈 목록, 클립 두 쪽(커서)과 빈 목록(`page: null`) | 다른 채널의 항목은 버린다. 썸네일 주소의 경로는 가짜이고 호스트만 허용 목록 확인용으로 실제와 같다 |
| `chat/` | 다시보기 채팅 페이지 응답 아홉(첫 페이지·경계 되풀이·경계 쌍둥이·끝 셋·종류·이스케이프·형식 오류)과 자막 골든 `expected/` | 앞쪽 묶음은 버리고 뒤쪽 묶음만 쓴다, profile·extras는 JSON이 든 **문자열**, 닉네임·본문·작성자 해시는 가짜(가상시청자N, user-hash-NN) |

fixture를 바꾸면 생성기를 고치고 다시 만든다. 새 값도 가짜여야 하며 `node scripts/ci/public-scan.mjs`를 통과해야 한다.

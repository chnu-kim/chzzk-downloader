; Windows 설치·제거 화면 v2(설계: docs/design/app.md 구현 중 변경 참고).
;
; installer.nsi(tauri-cli 2.12.4 기본 템플릿 사본)가 맨 위에서 이 파일을 !include 하고(installerHooks 자리),
; 모든 변수·언어가 선언된 뒤에 !insertmacro CUI_DEFINE 으로 함수·문구를 넣는다.
;
; 나눈 일
; - 이 파일: 흐름(모드 판정·첫 화면 값·섹션의 단계와 실패 코드·결과 선택), 문구(LangString), 플러그인 호출.
; - 플러그인 cui.dll(nsis-cui/, Rust): 그리기·배치·DPI·테마·움직임·진행·받기·서명 확인·앱 닫기·되돌리기·
;   클립보드·접근성. 화면은 주 창을 덮는 면 창 하나가 그리고, NSIS 페이지는 흐름(leave 함수)만 맡는다.
; - 섹션은 Abort하지 않는다. 실패하면 $CUI_Err(오류 코드)·$CUI_Stage를 정하고 남은 단계를 건너뛴다.
;   instfiles가 정상으로 끝나야 다음 결과 페이지가 실패를 그릴 수 있다.
;
; 지키는 계약: /S·/P /UPDATE /R /ARGS·/NS·/D=, HKCU Uninstall 키 값, 바로 가기 AUMID, CI smokeNsis.
; 종료 코드: 0 성공 · 1602 취소·거절·닫음 · 112 공간 · 5 권한 · 32 파일 잠김 · 1618 다른 설치 · 1603 그 밖.

!include nsDialogs.nsh
!include LogicLib.nsh
!include WinMessages.nsh

; 플러그인은 빌드 산출물이다(커밋하지 않음). node scripts/ci/nsis-plugin.mjs 가 이 자리에 둔다
!define CUI_PLUGDIR "${__FILEDIR__}\plugins\x86-unicode"
!if /FileExists "${CUI_PLUGDIR}\cui.dll"
!else
  !error "cui.dll missing: run node scripts/ci/nsis-plugin.mjs"
!endif
!addplugindir /x86-unicode "${CUI_PLUGDIR}"

; 템플릿 판 확인(installer.nsi CUI_TEMPLATE_REV 설명). 예전 생성물 installer.nsi로 컴파일하면 여기서 멈춘다
!ifndef CUI_TEMPLATE_REV
  !error "installer.nsi 템플릿 판이 없다: 예전 생성물이다. tauri build로 installer.nsi를 다시 만든다"
!endif
!if "${CUI_TEMPLATE_REV}" != "5"
  !error "installer.nsi 템플릿 판(${CUI_TEMPLATE_REV})이 installer-ui.nsh(5)와 다르다: tauri build로 다시 만든다"
!endif

; 동시 실행 막기(#309). 설치기·제거기는 옛 파일을 고정 이름(.cui-old)으로 비켜 두므로 둘이 겹치면 서로의 백업을
; 덮거나 지워 되돌리기가 깨진다. 설치기와 제거기가 같은 이름의 뮤텍스를 나눠 쓰고, 이미 있으면 1618(다른 설치 진행 중)로
; 끝낸다. 화면 실행만 안내 창을 띄우고 /S·/P(업데이트 포함)는 종료 코드로만 알린다(passive MessageBox를 없앤 규칙과 같다).
; - 설치기가 옛 제거기를 부를 때(ExecWait)는 /CUICHILD를 붙인다. 부모가 뮤텍스를 쥐고 끝나기를 기다리므로 제거기는 확인을
;   건너뛴다. 이 표시를 모르는 옛 제거기는 확인 자체가 없어 그대로 돈다.
; - 이름은 identifier를 쓴다: 다른 identifier의 시험 빌드는 실제 설치기와 막지 않는다. Local\은 로그온 세션 안에서만 같다.
; - 손잡이는 닫지 않는다. 프로세스가 끝나면 OS가 푼다. 상속하지 않으므로 설치 끝에 여는 앱은 쥐지 않는다.
; - 183(ERROR_ALREADY_EXISTS)과 함께, 관리자 권한 설치기가 만든 것을 열지 못하는 5(ERROR_ACCESS_DENIED)도 실행 중으로 본다.
; $PassiveMode를 정한 뒤에 넣는다. $0·$1을 쓴다.
!macro CUI_SINGLE_INSTANCE
  ${GetOptions} $CMDLINE "/CUICHILD" $0
  ${If} ${Errors}
    System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\${BUNDLEID}.setup") p .r0 ?e'
    Pop $1
    ${If} $1 = 183
    ${OrIf} $1 = 5
      ${IfNot} ${Silent}
      ${AndIf} $PassiveMode <> 1
        MessageBox MB_OK|MB_ICONINFORMATION "$(cuiAlreadyRunning)" /SD IDOK
      ${EndIf}
      SetErrorLevel 1618
      Quit
    ${EndIf}
  ${EndIf}
!macroend

; 대체 경로 MUI 머리글 띠: 고대비에서도 시스템 색을 따른다(COLOR_WINDOW 5 · COLOR_WINDOWTEXT 8). 라이트·다크에서는 두 값이
; 지금과 같은 흰 바탕·검은 글자다(Win32 시스템 색은 다크 모드를 따르지 않는다). v15 리뷰 plain/hc/header-band-system-color
!define MUI_BGCOLOR "SYSCLR:5"
!define MUI_TEXTCOLOR "SYSCLR:8"

; 시험 훅(/CUISIM=…)은 CUI_TEST=1 환경으로 빌드할 때만 들어간다. 릴리스 설치 파일에는 없다
!if "$%CUI_TEST%" == "1"
  !define CUI_TEST
!endif

; MUI가 .onGUIInit·un.onGUIInit 안에서 부른다
!define MUI_CUSTOMFUNCTION_GUIINIT CUI.GUIInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.CUI.GUIInit

Var CUI_Plain     ; 1이면 플러그인 없이 표준 그리기 대체 경로
Var CUI_Err       ; 오류 코드(빈 값 = 성공, cancel = 사용자가 받기를 취소)
Var CUI_Stage     ; 지금(또는 실패한) 단계 id
Var CUI_Raw       ; 보고 글 "세부"(영어 원문)
Var CUI_Rb        ; 되돌리기 결과 none | ok | partial
Var CUI_Mode      ; first | reinstall | update | downgrade
Var CUI_Old       ; 설치된 버전
Var CUI_Sim       ; 시험 훅 목록
Var CUI_Retry     ; 1이면 [다시 시도]로 다시 띄운 실행(첫 화면 건너뜀)
Var CUI_Shortcut  ; 바탕 화면 바로 가기 확인란
Var CUI_ScInit    ; 첫 화면에 보인 확인란의 처음 값(1인데 사용자가 끄면 있던 바로 가기를 지운다)
Var CUI_Launch    ; 설치가 끝나면 앱 열기 확인란
Var CUI_NeedWv2   ; WebView2를 받아야 하는지
Var CUI_Wv2Done   ; 1이면 이번 실행에서 WebView2를 설치했다(실패 화면 '지금 상태'를 참으로)
Var CUI_WixKey    ; 옛 MSI 설치본의 Uninstall 키
Var CUI_Removed   ; 제거에서 이미 지운 파일이 있는지
Var CUI_Exit      ; 종료 코드
; 대체 경로(플러그인 없음) 실패 화면과 되돌리기. 원인·할 일·지금 상태·단추는 플러그인의 실패 표(nsis-cui ui.rs
; failure_for)를 그대로 옮긴 CUI.PlainFailure·un.CUI.PlainFailure가 정한다(spec §15.7 '흐름·문구·실패 처리·되돌리기는 같다')
Var CUI_PCause    ; 원인 줄
Var CUI_PTodo     ; 할 일 줄
Var CUI_PStateT   ; 지금 상태 줄(참일 때만, 빈 값이면 줄 없음)
Var CUI_PBtn      ; retry | close | open | declined(다시 시도 + 닫기, 보고 복사 없음)
Var CUI_PReopen   ; 1이면 창을 닫을 때 지금 버전을 다시 연다(passive /R, 플러그인 Failure.reopen과 같은 규칙)
Var CUI_PAct      ; 결과 페이지에서 누른 실행 단추(retry | open | 빈 값 = 닫기)
Var CUI_PState    ; 지금 상태 줄 창(앱 열기 실패를 그 자리에 쓴다)
Var CUI_PCopy     ; [문제 보고용 정보 복사] 창
Var CUI_PJnl      ; 파일 교체 기록: 빈 값 = 아직 아무것도 쓰지 않음 · 1 = 기록 중 · bad = 기록을 쓰지 못함
Var CUI_PFont     ; 대체 경로 본문 글꼴(Segoe UI 9pt, CUI.PlainFont)
Var CUI_PFontB    ; 대체 경로 머리글 제목 글꼴(굵게)
Var CUI_AppClosed ; 1이면 이번 실행의 앱 닫기 단계가 실행 중이던 앱을 닫았다(설치 창 [취소] 뒤 다시 연다)
Var CUI_PRemV     ; 대체 경로 제거 확인: '지우는 것' 값 창
Var CUI_PKeepV    ; 대체 경로 제거 확인: '남는 것' 값 창
Var CUI_PHelp     ; 대체 경로 제거 확인: 데이터 지우기 도움말 창
Var CUI_POkX      ; 대체 경로 제거 확인: 넓히기 전 IDOK 자리(바깥 창 클라이언트 좌표, ConfirmLeave가 되돌린다)
Var CUI_POkY
Var CUI_POkW      ; 빈 값이면 넓히지 않았다
Var CUI_POkH

; 대화상자 기본 단추 지정(WM_USER + 1, winuser.h). NSIS WinMessages.nsh에 없다
!ifndef DM_SETDEFID
  !define DM_SETDEFID 0x0401
!endif

; 플러그인 호출이 실제로 됐는지(백신이 %TEMP% DLL을 막는 경우 등) 확인하며 부른다.
; NSIS는 인자를 Push한 뒤 DLL을 부르므로 불러오기에 실패하면 인자 "1048576"이 스택에 그대로 남고 오류 플래그가 선다.
; 성공하면 플러그인이 인자를 꺼내고 "1.00MB"를 넣는다. 어느 쪽이든 스택에는 두 값이 있어 둘 다 꺼낸다
!macro CUI_PROBE
  ClearErrors
  Push "cui:none"
  cui::Size 1048576
  Pop $0
  Pop $1
  ${If} ${Errors}
  ${OrIf} $0 == "1048576"
  ${OrIf} $1 != "cui:none"
    StrCpy $CUI_Plain 1
  ${Else}
    StrCpy $CUI_Plain 0
  ${EndIf}
!macroend

; 시험: 플러그인이 없는 대체 경로를 흉내 낸다(/CUISIM=plain, 탐지 뒤에 덮는다)
!macro CUI_SIM_PLAIN
  !ifdef CUI_TEST
    cui::Opt "$CUI_Sim" "plain"
    Pop $0
    ${If} $0 != ""
      StrCpy $CUI_Plain 1
    ${EndIf}
  !endif
!macroend

!macro CUI_FAIL code raw
  ${If} $CUI_Err == ""
    StrCpy $CUI_Err "${code}"
    StrCpy $CUI_Raw "${raw}"
  ${EndIf}
!macroend

!macro CUI_STAGE id
  StrCpy $CUI_Stage "${id}"
  ${If} $CUI_Plain <> 1
    cui::Stage "${id}"
  ${EndIf}
  !ifdef CUI_TEST
    ; 시험: 단계마다 멈춰 진행 화면을 찍을 수 있게(/CUISIM=slow:<ms>)
    cui::Opt "$CUI_Sim" "slow"
    Pop $R8
    ${If} $R8 != ""
      Sleep $R8
    ${EndIf}
    ; 시험: NSIS가 단계 중에 표준 [< 뒤로](3)를 다시 보이는 것을 흉내 낸다(/CUISIM=showback:1).
    ; Win10 실기 '마무리하는 중'에서 드러났다. 면 창이 숨긴 채로 붙잡는지 본다
    cui::Opt "$CUI_Sim" "showback"
    Pop $R8
    ${If} $R8 != ""
      GetDlgItem $R8 $HWNDPARENT 3
      ShowWindow $R8 5
      EnableWindow $R8 0
    ${EndIf}
  !endif
!macroend

; 파일 하나를 쓰기 전: 옛 파일을 .cui-old로 비켜 둔다(실패하면 file-locked, 아직 바뀐 것 없음)
; 대체 경로(플러그인 없음)도 같은 규칙을 스크립트로 한다(CUI.PlainReplace: Rename으로 비켜 두고 기록 파일에 적는다).
; 실패하면 CUI.PlainRestore가 같은 기록으로 되돌린다(spec §15.7 '되돌리기는 같다', v14 리뷰 plain/failed/cause-state-actions)
!macro CUI_REPLACE target
  ${If} $CUI_Err == ""
  ${AndIf} $CUI_Plain <> 1
    cui::Replace "${target}"
    Pop $R9
    ${If} $R9 != "ok"
      !insertmacro CUI_FAIL "file-locked" "$R9"
    ${EndIf}
  ${ElseIf} $CUI_Err == ""
    Push "${target}"
    Call CUI.PlainReplace
  ${EndIf}
  ClearErrors
!macroend

; 시험 빌드만: 대체 경로의 흐름 기록(플러그인 기록과 같은 CUI_LOG 파일, 하네스가 'act ' 줄을 읽는다).
; 대체 경로는 플러그인이 기록을 남기지 않아 창이 사라질 때 어디까지 왔는지 알 수 없었다(v14 30-plain-failed 미도달)
!macro CUI_PLOG text
  !ifdef CUI_TEST
    Push $R9
    Push $R8
    ReadEnvStr $R9 CUI_LOG
    ${If} $R9 != ""
      ClearErrors
      FileOpen $R8 "$R9" a
      ${IfNot} ${Errors}
        FileSeek $R8 0 END
        FileWrite $R8 "nsis act ${text}$\r$\n"
        FileClose $R8
      ${EndIf}
    ${EndIf}
    Pop $R8
    Pop $R9
  !endif
!macroend

; 파일 하나를 쓴 뒤: 오류면 원인을 가른다(공간 → 권한 → 잠김)
!macro CUI_FILE_CHECK
  ${If} ${Errors}
    Call CUI.FileError
  ${EndIf}
!macroend

; 제거기에서 파일 하나 지우기. 지운 뒤에도 남아 있으면 잠김
; 방금 쓴 실행 파일을 백신 검사·셸 아이콘 읽기가 잠깐 잡거나(공유 위반), 공유 삭제로 연 핸들 때문에 '삭제 대기'로
; 잠시 남을 수 있다. 그래서 200ms 간격으로 최대 25번(약 5초) 다시 지워 보고, 그래도 남을 때만 file-locked로 멈춘다
; (v1-52438309 리뷰: /S 설치 직후 /S 제거가 간헐로 32. 결정 21 smokeNsis 계약)
!macro CUI_UNDEL target
  ${If} $CUI_Err == ""
    ${If} ${FileExists} "${target}"
      Delete "${target}"
      StrCpy $R9 0
      ${DoWhile} ${FileExists} "${target}"
        ${If} $R9 >= 25
          ${ExitDo}
        ${EndIf}
        Sleep 200
        Delete "${target}"
        IntOp $R9 $R9 + 1
      ${Loop}
      ${If} ${FileExists} "${target}"
        !insertmacro CUI_FAIL "file-locked" "delete ${target}"
      ${Else}
        StrCpy $CUI_Removed 1
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro CUI_STR key lang
  cui::Str "${key}" "$(${lang})"
!macroend

; ------------------------------------------------------------------ 문구(copy.md 그대로)
!macro CUI_LANG
  LangString cuiCaptionInstall ${LANG_KOREAN} "{product} 설치"
  LangString cuiCaptionUpdate ${LANG_KOREAN} "{product} 업데이트"
  LangString cuiCaptionUninstall ${LANG_KOREAN} "{product} 제거"
  LangString cuiVersion ${LANG_KOREAN} "버전 {version}"
  LangString cuiFolderLabel ${LANG_KOREAN} "설치 폴더"
  LangString cuiSpaceLine ${LANG_KOREAN} "필요한 공간 {need} · 남은 공간 {free}"
  LangString cuiInstalledHere ${LANG_KOREAN} "설치된 위치"
  LangString cuiFolderChange ${LANG_KOREAN} "변경…"
  LangString cuiChangeName ${LANG_KOREAN} "설치 폴더 변경…"
  LangString cuiDefaultFolder ${LANG_KOREAN} "기본 위치로"
  LangString cuiPickFolder ${LANG_KOREAN} "설치할 폴더 고르기"
  LangString cuiShortcutSwitch ${LANG_KOREAN} "바탕 화면에 바로 가기 만들기"
  LangString cuiLaunchSwitch ${LANG_KOREAN} "설치가 끝나면 앱 열기"
  LangString cuiInstall ${LANG_KOREAN} "설치"
  LangString cuiReinstall ${LANG_KOREAN} "다시 설치"
  LangString cuiUpdate ${LANG_KOREAN} "업데이트"
  LangString cuiDowngrade ${LANG_KOREAN} "낮은 버전으로 설치"
  LangString cuiKeep ${LANG_KOREAN} "그대로 두기"
  LangString cuiCloseInstall ${LANG_KOREAN} "앱을 닫고 설치"
  LangString cuiCloseReinstall ${LANG_KOREAN} "앱을 닫고 다시 설치"
  LangString cuiCloseUpdate ${LANG_KOREAN} "앱을 닫고 업데이트"
  LangString cuiCloseDowngrade ${LANG_KOREAN} "앱을 닫고 낮은 버전으로 설치"
  LangString cuiCloseUnRemove ${LANG_KOREAN} "앱을 닫고 제거"
  LangString cuiCloseUnRemoveData ${LANG_KOREAN} "앱을 닫고 데이터까지 제거"
  LangString cuiInstalledVersion ${LANG_KOREAN} "설치된 버전 {old}"
  LangString cuiUpdateVersions ${LANG_KOREAN} "설치된 버전 {old} · 새 버전 {version}"
  ; 낮은 버전 화면: 이 설치 파일이 더 낮으므로 '새 버전'이라 부르지 않는다. '설치 파일'은 cuiDetailBuild·cuiReportFile과 같은 말
  LangString cuiDowngradeVersions ${LANG_KOREAN} "설치된 버전 {old} · 설치 파일 {version}"
  LangString cuiNoticeNoSpace ${LANG_KOREAN} "저장 공간이 부족해요. 공간을 비우거나 다른 폴더를 골라 주세요."
  LangString cuiNoticeNoSpaceFixed ${LANG_KOREAN} "저장 공간이 부족해요. 공간을 비운 뒤 다시 설치해 주세요."
  LangString cuiNoticeNoSpaceUpdate ${LANG_KOREAN} "저장 공간이 부족해요. 공간을 비운 뒤 업데이트해 주세요."
  LangString cuiNoticeNoWrite ${LANG_KOREAN} "이 폴더에는 설치할 수 없어요. 다른 폴더를 골라 주세요."
  ; 다시 설치·업데이트(폴더 고정): 이 화면에서 폴더를 바꿀 수 없다
  LangString cuiNoticeNoWriteFixed ${LANG_KOREAN} "이 폴더에는 설치할 수 없어요. 폴더 권한을 확인해 주세요."
  ; 앱 실행 중 알림(결정 12). 설치기가 앱을 닫으면(Restart Manager → tao WM_ENDSESSION 종료) 받던 작업은 다음 시작 때
  ; interrupted로 돌아오고 앱은 "일시정지됨"으로 보인다(app/src/lib/jobs.ts, 용어집 '앱이 꺼져서 멈춘 상태'). 생방송은 "녹화 끊김"
  LangString cuiNoticeRunning ${LANG_KOREAN} "앱이 열려 있어요."
  LangString cuiNoticeDowngrade ${LANG_KOREAN} "설치된 버전보다 낮은 버전이에요."
  LangString cuiNoticePauseLine ${LANG_KOREAN} "앱을 닫으면 받는 중인 영상은 일시정지되고 녹화는 끊겨요."
  ; 제거 확인 + 앱 실행 중은 설치 쪽과 같은 두 줄 구조: cuiNoticeRunning + 둘째 줄(데이터 지우기 끔이면 cuiNoticePauseLine).
  ; 데이터 지우기 켬: 다운로드 목록(jobs.json, APPDATA 아래 앱 데이터 폴더)까지 지워 일시정지로 남는 작업이 없다. 받다 만 파일은 다운로드 폴더에 남는다
  LangString cuiUnPauseLineData ${LANG_KOREAN} "앱을 닫으면 받는 중인 영상과 녹화는 끊겨요."
  LangString cuiNoticeMsi ${LANG_KOREAN} "예전 방식으로 설치된 앱을 먼저 지워요."
  LangString cuiStepCloseApp ${LANG_KOREAN} "앱 닫는 중"
  LangString cuiStepRemoveOld ${LANG_KOREAN} "예전 앱 지우는 중"
  ; 옛 MSI 지우기(msiexec)도 끝을 모르는 단계라 WebView2 설치와 같은 경과 줄을 쓴다(결정 29)
  LangString cuiStepRemoveOldElapsed ${LANG_KOREAN} "예전 앱 지우는 중 · {min}분째"
  LangString cuiStepRemoveOldElapsedSec ${LANG_KOREAN} "예전 앱 지우는 중 · {elapsed}째"
  LangString cuiStepWv2GetSize ${LANG_KOREAN} "WebView2 받는 중 · {done} / {total}"
  LangString cuiStepWv2Install ${LANG_KOREAN} "WebView2 설치 중"
  LangString cuiStepWv2InstallElapsed ${LANG_KOREAN} "WebView2 설치 중 · {min}분째"
  ; 움직임 줄이기 켬(막대가 멈춤): 10초마다 바뀌는 경과 줄(결정 29). {elapsed} = "40초"·"1분 10초"
  LangString cuiStepWv2InstallElapsedSec ${LANG_KOREAN} "WebView2 설치 중 · {elapsed}째"
  LangString cuiStepCopy ${LANG_KOREAN} "파일 복사 중"
  ; 복사 단계에서 [취소]를 누른 뒤 쓰던 파일이 끝나 되돌리기까지의 상태 줄(결정 35)
  LangString cuiStepCancelling ${LANG_KOREAN} "취소하는 중"
  LangString cuiStepShortcut ${LANG_KOREAN} "바로 가기 만드는 중"
  LangString cuiStepFinish ${LANG_KOREAN} "마무리하는 중"
  LangString cuiUnStepFiles ${LANG_KOREAN} "앱 파일 지우는 중"
  LangString cuiUnStepShortcut ${LANG_KOREAN} "바로 가기 지우는 중"
  LangString cuiUnStepData ${LANG_KOREAN} "앱 데이터 지우는 중"
  LangString cuiProgressFolder ${LANG_KOREAN} "설치 폴더: {path}"
  LangString cuiUpdateInstalling ${LANG_KOREAN} "설치하고 다시 시작하는 중"
  LangString cuiCancel ${LANG_KOREAN} "취소"
  ; WebView2 설치 단계의 단추(결정 35: 되돌릴 수 없으면 Stop). 누르면 부트스트래퍼를 끝내고 실패 화면으로 간다
  LangString cuiStop ${LANG_KOREAN} "중지"
  LangString cuiProgressNameInstall ${LANG_KOREAN} "설치 진행률"
  LangString cuiProgressNameUninstall ${LANG_KOREAN} "제거 진행률"
  ; 진행 낭독(퍼센트 칸 이름, 25·50·75% 알림): 앱 a11y.progress "{percent}퍼센트 받았어요."와 같은 꼴로 하는 일을 동사로
  LangString cuiA11yProgress ${LANG_KOREAN} "{percent}퍼센트 설치했어요."
  LangString cuiA11yProgressUpdate ${LANG_KOREAN} "{percent}퍼센트 업데이트했어요."
  LangString cuiA11yProgressUninstall ${LANG_KOREAN} "{percent}퍼센트 제거했어요."
  LangString cuiStageNameCloseApp ${LANG_KOREAN} "앱 닫기"
  LangString cuiStageNameMsi ${LANG_KOREAN} "예전 앱 지우기"
  LangString cuiStageNameWv2Get ${LANG_KOREAN} "WebView2 받기"
  LangString cuiStageNameWv2Install ${LANG_KOREAN} "WebView2 설치"
  LangString cuiStageNameCopy ${LANG_KOREAN} "파일 복사"
  LangString cuiStageNameShortcut ${LANG_KOREAN} "바로 가기 만들기"
  LangString cuiStageNameFinish ${LANG_KOREAN} "마무리"
  LangString cuiStageNameUnFiles ${LANG_KOREAN} "앱 파일 지우기"
  LangString cuiStageNameUnData ${LANG_KOREAN} "앱 데이터 지우기"
  LangString cuiDoneInstall ${LANG_KOREAN} "설치를 마쳤어요"
  LangString cuiDoneUpdate ${LANG_KOREAN} "업데이트를 마쳤어요"
  LangString cuiDoneWhereBoth ${LANG_KOREAN} "시작 메뉴와 바탕 화면에서 열 수 있어요."
  LangString cuiDoneWhereStart ${LANG_KOREAN} "시작 메뉴에서 열 수 있어요."
  LangString cuiLaunchFailed ${LANG_KOREAN} "앱을 열지 못했어요. 시작 메뉴에서 열어 주세요."
  LangString cuiOpenApp ${LANG_KOREAN} "앱 열기"
  LangString cuiClose ${LANG_KOREAN} "닫기"
  LangString cuiUnQuestion ${LANG_KOREAN} "이 앱을 제거할까요?"
  LangString cuiUnRemoves ${LANG_KOREAN} "지우는 것"
  LangString cuiUnKeeps ${LANG_KOREAN} "남는 것"
  LangString cuiUnRemovesValue ${LANG_KOREAN} "앱 · 바로 가기"
  LangString cuiUnRemovesValueData ${LANG_KOREAN} "앱 · 바로 가기 · 앱 데이터"
  LangString cuiUnKeepsValue ${LANG_KOREAN} "받은 영상 · 앱 데이터"
  LangString cuiUnKeepsValueData ${LANG_KOREAN} "받은 영상"
  LangString cuiUnDataSwitch ${LANG_KOREAN} "앱 데이터도 지우기"
  LangString cuiUnDataHelp ${LANG_KOREAN} "설정·다운로드 목록·로그·로그인 상태·네이버 로그인 정보를 지워요."
  LangString cuiUnDataHelpOn ${LANG_KOREAN} " 되돌릴 수 없어요."
  LangString cuiUnRemove ${LANG_KOREAN} "제거"
  LangString cuiUnRemoveData ${LANG_KOREAN} "제거하고 데이터 지우기"
  LangString cuiUnDone ${LANG_KOREAN} "제거를 마쳤어요"
  LangString cuiUnDoneKept ${LANG_KOREAN} "받은 영상과 앱 데이터는 그대로 있어요."
  LangString cuiUnDoneData ${LANG_KOREAN} "받은 영상은 그대로 있어요."
  LangString cuiUnFailed ${LANG_KOREAN} "제거하지 못했어요"
  LangString cuiFailInstall ${LANG_KOREAN} "설치하지 못했어요"
  LangString cuiFailUpdate ${LANG_KOREAN} "업데이트하지 못했어요"
  LangString cuiNotInstalled ${LANG_KOREAN} "설치하지 않았어요"
  LangString cuiMsiDeclinedBody ${LANG_KOREAN} "예전 방식으로 설치된 앱을 지워야 설치할 수 있어요."
  LangString cuiNotUpdated ${LANG_KOREAN} "업데이트하지 않았어요"
  LangString cuiWv2StoppedBody ${LANG_KOREAN} "WebView2를 설치해야 앱을 설치할 수 있어요."
  LangString cuiWv2StoppedBodyUpdate ${LANG_KOREAN} "WebView2를 설치해야 업데이트할 수 있어요."
  LangString cuiCauseDiskFull ${LANG_KOREAN} "이 드라이브의 저장 공간이 부족해요."
  LangString cuiCauseNoWrite ${LANG_KOREAN} "이 폴더에는 설치할 수 없어요."
  LangString cuiCauseLocked ${LANG_KOREAN} "다른 프로그램이 앱 파일을 쓰고 있어요."
  LangString cuiCauseAppClose ${LANG_KOREAN} "앱을 닫지 못했어요."
  LangString cuiCauseAppElevated ${LANG_KOREAN} "관리자 권한으로 열린 앱을 닫지 못했어요."
  LangString cuiCauseWv2Get ${LANG_KOREAN} "앱에 필요한 WebView2를 받지 못했어요."
  LangString cuiCauseWv2Untrusted ${LANG_KOREAN} "받은 WebView2 설치 파일을 확인하지 못했어요."
  LangString cuiCauseWv2Install ${LANG_KOREAN} "앱에 필요한 WebView2를 설치하지 못했어요."
  LangString cuiCauseWv2Stopped ${LANG_KOREAN} "WebView2 설치를 중지했어요."
  ; 상한은 installer.nsi의 cui::RunWait 1800000ms와 같다
  LangString cuiCauseWv2Timeout ${LANG_KOREAN} "WebView2 설치가 30분 넘게 끝나지 않아 중지했어요."
  LangString cuiCauseMsi ${LANG_KOREAN} "예전 방식으로 설치된 앱을 지우지 못했어요."
  LangString cuiCauseMsiBusy ${LANG_KOREAN} "다른 프로그램을 설치하고 있어요."
  LangString cuiCauseUnknown ${LANG_KOREAN} "원인을 알 수 없어요."
  LangString cuiDoDiskFullFixed ${LANG_KOREAN} "공간을 비운 뒤 다시 설치해 주세요."
  LangString cuiDoDiskFullUpdate ${LANG_KOREAN} "공간을 비운 뒤 다시 업데이트해 주세요."
  LangString cuiDoDiskFullPassive ${LANG_KOREAN} "공간을 비운 뒤 앱에서 다시 업데이트해 주세요."
  LangString cuiDoNoWriteReinstall ${LANG_KOREAN} "다른 폴더를 골라 다시 설치해 주세요."
  ; 폴더 고정(다시 설치·업데이트): 첫 화면 알림 cuiNoticeNoWriteFixed와 같은 할 일(폴더 권한 확인) + 고친 뒤 할 일
  LangString cuiDoNoWriteFixed ${LANG_KOREAN} "폴더 권한을 확인한 뒤 다시 설치해 주세요."
  LangString cuiDoNoWriteUpdate ${LANG_KOREAN} "폴더 권한을 확인한 뒤 다시 업데이트해 주세요."
  LangString cuiDoNoWritePassive ${LANG_KOREAN} "폴더 권한을 확인한 뒤 앱에서 다시 업데이트해 주세요."
  LangString cuiDoCloseApp ${LANG_KOREAN} "앱을 직접 닫은 뒤 다시 시도해 주세요."
  LangString cuiDoCloseOther ${LANG_KOREAN} "앱 파일을 쓰는 프로그램을 닫은 뒤 다시 시도해 주세요."
  LangString cuiDoCheckInternet ${LANG_KOREAN} "인터넷 연결을 확인한 뒤 다시 시도해 주세요."
  LangString cuiDoMsiWin11 ${LANG_KOREAN} "‘설정’의 ‘설치된 앱’에서 지운 뒤 다시 설치해 주세요."
  LangString cuiDoMsiWin10 ${LANG_KOREAN} "‘설정’의 ‘앱 및 기능’에서 지운 뒤 다시 설치해 주세요."
  LangString cuiDoMsiBusy ${LANG_KOREAN} "다른 설치가 끝난 뒤 다시 시도해 주세요."
  ; 두 문장은 줄을 나눠 보인다(428 폭, copy.md §6)
  LangString cuiDoReport ${LANG_KOREAN} "잠시 뒤 다시 시도해 주세요.$\n계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요."
  LangString cuiStateRolledBack ${LANG_KOREAN} "설치하던 파일은 지웠어요."
  LangString cuiStateNothing ${LANG_KOREAN} "아직 아무것도 설치하지 않았어요."
  LangString cuiStateAppNothing ${LANG_KOREAN} "앱은 아직 설치하지 않았어요."
  LangString cuiStateWv2Only ${LANG_KOREAN} "WebView2만 설치했고 앱은 아직 설치하지 않았어요."
  LangString cuiKeepUsing ${LANG_KOREAN} "지금 버전은 계속 쓸 수 있어요."
  LangString cuiStateReopen ${LANG_KOREAN} "창을 닫으면 지금 버전이 다시 열려요."
  LangString cuiStateAppKept ${LANG_KOREAN} "앱은 그대로 있어요."
  LangString cuiStatePartial ${LANG_KOREAN} "앱 파일 일부만 지웠어요."
  ; 설치·업데이트 실패 뒤 되돌리기가 다 되지 않았을 때(nsis-cui sys::restore "partial")
  LangString cuiStatePartialFixed ${LANG_KOREAN} "앱 파일 일부를 되돌리지 못해 지금 버전이 열리지 않을 수 있어요."
  LangString cuiStatePartialFirst ${LANG_KOREAN} "설치하던 파일 일부를 지우지 못했어요."
  LangString cuiDetails ${LANG_KOREAN} "자세히"
  LangString cuiDetailCode ${LANG_KOREAN} "오류 코드: {code} · 단계: {stage}"
  LangString cuiDetailBuild ${LANG_KOREAN} "설치 파일: {version} · Windows 빌드: {build}"
  LangString cuiCopyReport ${LANG_KOREAN} "문제 보고용 정보 복사"
  LangString cuiCopied ${LANG_KOREAN} "복사했어요"
  LangString cuiRetry ${LANG_KOREAN} "다시 시도"
  LangString cuiConsoleFailed ${LANG_KOREAN} "설치하지 못했어요. 오류 코드: {code}"
  ; 제거기 콘솔 한 줄: cuiUnFailed + cuiConsoleFailed의 형식(copy.md 확정, 2026-12-16 위임)
  LangString cuiConsoleUnFailed ${LANG_KOREAN} "제거하지 못했어요. 오류 코드: {code}"
  ; 설치·업데이트·제거 어느 실패에서 복사해도 맞게 종류와 무관한 제목(종류는 다음 줄)
  LangString cuiReportTitle ${LANG_KOREAN} "{product} 문제 보고"
  LangString cuiReportTask ${LANG_KOREAN} "종류: {task}"
  LangString cuiReportTaskInstall ${LANG_KOREAN} "설치"
  LangString cuiReportTaskUpdate ${LANG_KOREAN} "업데이트"
  ; passive 업데이트 창(앱의 [업데이트]가 띄움)
  LangString cuiReportTaskPassive ${LANG_KOREAN} "앱에서 업데이트"
  LangString cuiReportTaskUninstall ${LANG_KOREAN} "제거"
  LangString cuiReportFile ${LANG_KOREAN} "설치 파일: {version}"
  ; {major} = 10·11, {build} = 빌드.UBR, {arch} = Windows 자체 아키텍처(x64·arm64·x86)
  LangString cuiReportWindows ${LANG_KOREAN} "Windows: {major} {build} {arch}"
  LangString cuiReportNone ${LANG_KOREAN} "없음"
  LangString cuiReportLight ${LANG_KOREAN} "라이트"
  LangString cuiReportDark ${LANG_KOREAN} "다크"
  LangString cuiReportOn ${LANG_KOREAN} "켬"
  LangString cuiReportOff ${LANG_KOREAN} "끔"
  LangString cuiReportInstalled ${LANG_KOREAN} "설치된 버전: {old}"
  LangString cuiReportEnv ${LANG_KOREAN} "배율: {scale}% · 테마: {theme} · 고대비: {hc} · 텍스트 크기: {text}%"
  LangString cuiReportDetail ${LANG_KOREAN} "세부: {raw}"

  ; tauri Korean.nsh 원문(합쇼체·'이(가)'·'!')이 대체 경로·콘솔에 나오지 않게 다시 선언한다(copy.md §11)
  !pragma warning push
  !pragma warning disable 6030
  LangString addOrReinstall ${LANG_KOREAN} "다시 설치"
  LangString alreadyInstalled ${LANG_KOREAN} "이미 설치돼 있어요"
  LangString alreadyInstalledLong ${LANG_KOREAN} "이미 설치된 버전: ${VERSION}"
  LangString appRunning ${LANG_KOREAN} "앱이 열려 있어요. 앱을 닫으면 받는 중인 영상은 일시정지되고 녹화는 끊겨요."
  LangString appRunningOkKill ${LANG_KOREAN} "앱이 열려 있어요. 앱을 닫으면 받는 중인 영상은 일시정지되고 녹화는 끊겨요."
  LangString chooseMaintenanceOption ${LANG_KOREAN} "다시 설치"
  LangString chooseHowToInstall ${LANG_KOREAN} "설치 폴더"
  ; 템플릿 PageReinstall이 chooseHowToInstall이 비면 읽는 옛 철자 대체 경로. 템플릿은 빈 값("")으로 두는데
  ; makensis는 빈 LangString을 '설정 안 됨'으로 보고 warning 6040을 낸다(한국어 1042에 "" 처리 뒤에도 경고).
  ; 같은 값으로 채워 경고를 없앤다. 화면에는 나오지 않는다(chooseHowToInstall이 비어 있지 않아 대체 경로가 돌지 않음).
  LangString choowHowToInstall ${LANG_KOREAN} "설치 폴더"
  LangString createDesktop ${LANG_KOREAN} "바탕 화면에 바로 가기 만들기"
  LangString dontUninstall ${LANG_KOREAN} "그대로 두기"
  LangString dontUninstallDowngrade ${LANG_KOREAN} "그대로 두기"
  LangString failedToKillApp ${LANG_KOREAN} "앱을 닫지 못했어요. 앱을 직접 닫은 뒤 다시 시도해 주세요."
  LangString installingWebview2 ${LANG_KOREAN} "WebView2 설치 중"
  LangString newerVersionInstalled ${LANG_KOREAN} "설치된 버전보다 낮은 버전이에요."
  LangString noPermissionToCloseApp ${LANG_KOREAN} "관리자 권한으로 열린 앱을 닫지 못했어요."
  LangString older ${LANG_KOREAN} "낮은 버전"
  LangString olderOrUnknownVersionInstalled ${LANG_KOREAN} "설치된 버전: $R4"
  LangString silentDowngrades ${LANG_KOREAN} "설치하지 못했어요. 오류 코드: downgrade-silent"
  LangString unableToUninstall ${LANG_KOREAN} "제거하지 못했어요"
  LangString uninstallApp ${LANG_KOREAN} "${PRODUCTNAME} 제거"
  LangString uninstallBeforeInstalling ${LANG_KOREAN} "예전 방식으로 설치된 앱을 먼저 지워요."
  LangString unknown ${LANG_KOREAN} "없음"
  LangString webview2AbortError ${LANG_KOREAN} "앱에 필요한 WebView2를 설치하지 못했어요."
  LangString webview2DownloadError ${LANG_KOREAN} "앱에 필요한 WebView2를 받지 못했어요."
  LangString webview2DownloadSuccess ${LANG_KOREAN} "WebView2를 받았어요"
  LangString webview2Downloading ${LANG_KOREAN} "WebView2 받는 중"
  LangString webview2InstallError ${LANG_KOREAN} "앱에 필요한 WebView2를 설치하지 못했어요."
  LangString webview2InstallSuccess ${LANG_KOREAN} "WebView2를 설치했어요"
  LangString deleteAppData ${LANG_KOREAN} "앱 데이터도 지우기"
  ; MUI 표준 진행 페이지 머리글(Korean.nsh 원문 "설치중"·"$(^NameDA)(을)를 …"·"설치 완료"·"설치가 성공적으로 완료되었습니다.").
  ; 화면 설치는 cui가 덮어 보이지 않고, 플러그인을 못 쓰는 대체 경로(CUI_Plain)와 사용자가 직접 부른 제거기 /P에서만 보인다.
  ; 진행 중 머리글만 조각으로 두고, 부제·끝·취소 머리글은 공백 한 칸으로 비운다(빈 ""은 makensis가 '설정 안 됨'으로 본다).
  ; 섹션은 실패해도 Abort하지 않아 끝 머리글이 실패 때도 잠깐 보이므로 '완료'라고 쓰지 않는다. 실패는 결과 페이지가 머리글을 다시 쓴다
  LangString MUI_TEXT_INSTALLING_TITLE ${LANG_KOREAN} "설치 중"
  LangString MUI_TEXT_INSTALLING_SUBTITLE ${LANG_KOREAN} " "
  LangString MUI_TEXT_FINISH_TITLE ${LANG_KOREAN} " "
  LangString MUI_TEXT_FINISH_SUBTITLE ${LANG_KOREAN} " "
  LangString MUI_TEXT_ABORT_TITLE ${LANG_KOREAN} " "
  LangString MUI_TEXT_ABORT_SUBTITLE ${LANG_KOREAN} " "
  LangString MUI_UNTEXT_UNINSTALLING_TITLE ${LANG_KOREAN} "제거 중"
  LangString MUI_UNTEXT_UNINSTALLING_SUBTITLE ${LANG_KOREAN} " "
  LangString MUI_UNTEXT_FINISH_TITLE ${LANG_KOREAN} " "
  LangString MUI_UNTEXT_FINISH_SUBTITLE ${LANG_KOREAN} " "
  LangString MUI_UNTEXT_ABORT_TITLE ${LANG_KOREAN} " "
  LangString MUI_UNTEXT_ABORT_SUBTITLE ${LANG_KOREAN} " "
  ; NSIS Korean.nlf 표준 단추 원문(^BackBtn "< 뒤로"·^NextBtn "다음 >"·^CloseBtn "닫음"). 대체 경로·제거기 /P의 MUI 표준 창에서
  ; 보인다. 화살표 표기를 빼고(결정 19) 닫는 단추는 앱·설치기와 같은 말 '닫기'(copy deck common.close, cuiClose)로 덮는다
  LangString ^BackBtn ${LANG_KOREAN} "뒤로"
  LangString ^NextBtn ${LANG_KOREAN} "다음"
  LangString ^CloseBtn ${LANG_KOREAN} "닫기"
  ; 설치기·제거기를 겹쳐 실행했을 때(CUI_SINGLE_INSTANCE, #309, 사용자 승인 문구 2026-12-27)
  LangString cuiAlreadyRunning ${LANG_KOREAN} "설치 프로그램이 이미 실행 중입니다. 열린 창을 마친 뒤 다시 실행하세요."
  !pragma warning pop
!macroend

; 대체 경로 파일 교체 기록 한 줄(CUI.PlainReplace·CUI.PlainPrepareDir, 설명은 그 함수 위)
!macro CUI_PJNL kind path
  InitPluginsDir
  ClearErrors
  FileOpen $R7 "$PLUGINSDIR\cui-plain.jnl" a
  ${If} ${Errors}
    StrCpy $CUI_PJnl "bad"
  ${Else}
    FileSeek $R7 0 END
    ; 쓰기 실패(디스크 가득 등)도 기록을 믿을 수 없다는 표시로 남긴다
    ClearErrors
    FileWriteUTF16LE $R7 "${kind}|${path}$\r$\n"
    ${If} ${Errors}
      StrCpy $CUI_PJnl "bad"
    ${EndIf}
    FileClose $R7
    ${If} $CUI_PJnl == ""
      StrCpy $CUI_PJnl 1
    ${EndIf}
  ${EndIf}
!macroend

; 대체 경로 실패 표의 kept(): 되돌림 결과에 따른 지금 상태(CUI.PlainFailure, $1 = 되돌리지 못함, $3 = 쓰기 전 문장)
!macro CUI_PKEPT nf
  ${If} $1 = 1
    StrCpy $CUI_PStateT ""
  ${ElseIf} $CUI_Mode == "first"
    ${If} ${nf} = 1
    ${OrIf} $CUI_Rb == "none"
      StrCpy $CUI_PStateT $3
    ${Else}
      StrCpy $CUI_PStateT "$(cuiStateRolledBack)"
    ${EndIf}
  ${Else}
    StrCpy $CUI_PStateT "$(cuiKeepUsing)"
  ${EndIf}
!macroend

; ------------------------------------------------------------------ 설치기·제거기 공통 함수
!macro CUI_DEFINE_FOR un
  ; 문구를 플러그인에 넘긴다(키는 앱 copy deck·copy.md 이름)
  Function ${un}CUI.Strings
    !insertmacro CUI_STR cuiCaptionInstall cuiCaptionInstall
    !insertmacro CUI_STR cuiCaptionUpdate cuiCaptionUpdate
    !insertmacro CUI_STR cuiCaptionUninstall cuiCaptionUninstall
    !insertmacro CUI_STR cuiVersion cuiVersion
    !insertmacro CUI_STR cuiFolderLabel cuiFolderLabel
    !insertmacro CUI_STR cuiSpaceLine cuiSpaceLine
    !insertmacro CUI_STR cuiInstalledHere cuiInstalledHere
    !insertmacro CUI_STR folder.change cuiFolderChange
    !insertmacro CUI_STR cuiChangeName cuiChangeName
    !insertmacro CUI_STR cuiDefaultFolder cuiDefaultFolder
    !insertmacro CUI_STR cuiPickFolder cuiPickFolder
    !insertmacro CUI_STR cuiShortcutSwitch cuiShortcutSwitch
    !insertmacro CUI_STR cuiLaunchSwitch cuiLaunchSwitch
    !insertmacro CUI_STR cuiInstall cuiInstall
    !insertmacro CUI_STR cuiReinstall cuiReinstall
    !insertmacro CUI_STR cuiUpdate cuiUpdate
    !insertmacro CUI_STR cuiDowngrade cuiDowngrade
    !insertmacro CUI_STR cuiKeep cuiKeep
    !insertmacro CUI_STR cuiCloseInstall cuiCloseInstall
    !insertmacro CUI_STR cuiCloseReinstall cuiCloseReinstall
    !insertmacro CUI_STR cuiCloseUpdate cuiCloseUpdate
    !insertmacro CUI_STR cuiCloseDowngrade cuiCloseDowngrade
    !insertmacro CUI_STR cuiInstalledVersion cuiInstalledVersion
    !insertmacro CUI_STR cuiUpdateVersions cuiUpdateVersions
    !insertmacro CUI_STR cuiDowngradeVersions cuiDowngradeVersions
    !insertmacro CUI_STR cuiNoticeNoSpace cuiNoticeNoSpace
    !insertmacro CUI_STR cuiNoticeNoSpaceFixed cuiNoticeNoSpaceFixed
    !insertmacro CUI_STR cuiNoticeNoSpaceUpdate cuiNoticeNoSpaceUpdate
    !insertmacro CUI_STR cuiNoticeNoWrite cuiNoticeNoWrite
    !insertmacro CUI_STR cuiNoticeNoWriteFixed cuiNoticeNoWriteFixed
    !insertmacro CUI_STR cuiNoticeRunning cuiNoticeRunning
    !insertmacro CUI_STR cuiUnPauseLineData cuiUnPauseLineData
    !insertmacro CUI_STR cuiCloseUnRemove cuiCloseUnRemove
    !insertmacro CUI_STR cuiCloseUnRemoveData cuiCloseUnRemoveData
    !insertmacro CUI_STR cuiNoticeDowngrade cuiNoticeDowngrade
    !insertmacro CUI_STR cuiNoticePauseLine cuiNoticePauseLine
    !insertmacro CUI_STR cuiNoticeMsi cuiNoticeMsi
    !insertmacro CUI_STR cuiStepCloseApp cuiStepCloseApp
    !insertmacro CUI_STR cuiStepRemoveOld cuiStepRemoveOld
    !insertmacro CUI_STR cuiStepRemoveOldElapsed cuiStepRemoveOldElapsed
    !insertmacro CUI_STR cuiStepRemoveOldElapsedSec cuiStepRemoveOldElapsedSec
    !insertmacro CUI_STR cuiStepWv2GetSize cuiStepWv2GetSize
    !insertmacro CUI_STR cuiStepWv2Install cuiStepWv2Install
    !insertmacro CUI_STR cuiStepWv2InstallElapsed cuiStepWv2InstallElapsed
    !insertmacro CUI_STR cuiStepWv2InstallElapsedSec cuiStepWv2InstallElapsedSec
    !insertmacro CUI_STR cuiStepCopy cuiStepCopy
    !insertmacro CUI_STR cuiStepCancelling cuiStepCancelling
    !insertmacro CUI_STR cuiStepShortcut cuiStepShortcut
    !insertmacro CUI_STR cuiStepFinish cuiStepFinish
    !insertmacro CUI_STR cuiUnStepFiles cuiUnStepFiles
    !insertmacro CUI_STR cuiUnStepShortcut cuiUnStepShortcut
    !insertmacro CUI_STR cuiUnStepData cuiUnStepData
    !insertmacro CUI_STR cuiProgressFolder cuiProgressFolder
    !insertmacro CUI_STR update.installing cuiUpdateInstalling
    !insertmacro CUI_STR cuiCancel cuiCancel
    !insertmacro CUI_STR cuiStop cuiStop
    !insertmacro CUI_STR cuiProgressNameInstall cuiProgressNameInstall
    !insertmacro CUI_STR cuiProgressNameUninstall cuiProgressNameUninstall
    !insertmacro CUI_STR cuiA11yProgress cuiA11yProgress
    !insertmacro CUI_STR cuiA11yProgressUpdate cuiA11yProgressUpdate
    !insertmacro CUI_STR cuiA11yProgressUninstall cuiA11yProgressUninstall
    !insertmacro CUI_STR cuiStageNameCloseApp cuiStageNameCloseApp
    !insertmacro CUI_STR cuiStageNameMsi cuiStageNameMsi
    !insertmacro CUI_STR cuiStageNameWv2Get cuiStageNameWv2Get
    !insertmacro CUI_STR cuiStageNameWv2Install cuiStageNameWv2Install
    !insertmacro CUI_STR cuiStageNameCopy cuiStageNameCopy
    !insertmacro CUI_STR cuiStageNameShortcut cuiStageNameShortcut
    !insertmacro CUI_STR cuiStageNameFinish cuiStageNameFinish
    !insertmacro CUI_STR cuiStageNameUnFiles cuiStageNameUnFiles
    !insertmacro CUI_STR cuiStageNameUnData cuiStageNameUnData
    !insertmacro CUI_STR cuiDoneInstall cuiDoneInstall
    !insertmacro CUI_STR cuiDoneUpdate cuiDoneUpdate
    !insertmacro CUI_STR cuiDoneWhereBoth cuiDoneWhereBoth
    !insertmacro CUI_STR cuiDoneWhereStart cuiDoneWhereStart
    !insertmacro CUI_STR cuiLaunchFailed cuiLaunchFailed
    !insertmacro CUI_STR cuiOpenApp cuiOpenApp
    !insertmacro CUI_STR common.close cuiClose
    !insertmacro CUI_STR cuiUnQuestion cuiUnQuestion
    !insertmacro CUI_STR cuiUnRemoves cuiUnRemoves
    !insertmacro CUI_STR cuiUnKeeps cuiUnKeeps
    !insertmacro CUI_STR cuiUnRemovesValue cuiUnRemovesValue
    !insertmacro CUI_STR cuiUnRemovesValueData cuiUnRemovesValueData
    !insertmacro CUI_STR cuiUnKeepsValue cuiUnKeepsValue
    !insertmacro CUI_STR cuiUnKeepsValueData cuiUnKeepsValueData
    !insertmacro CUI_STR cuiUnDataSwitch cuiUnDataSwitch
    !insertmacro CUI_STR cuiUnDataHelp cuiUnDataHelp
    !insertmacro CUI_STR cuiUnDataHelpOn cuiUnDataHelpOn
    !insertmacro CUI_STR cuiUnRemove cuiUnRemove
    !insertmacro CUI_STR cuiUnRemoveData cuiUnRemoveData
    !insertmacro CUI_STR cuiUnDone cuiUnDone
    !insertmacro CUI_STR cuiUnDoneKept cuiUnDoneKept
    !insertmacro CUI_STR cuiUnDoneData cuiUnDoneData
    !insertmacro CUI_STR cuiUnFailed cuiUnFailed
    !insertmacro CUI_STR cuiFailInstall cuiFailInstall
    !insertmacro CUI_STR cuiFailUpdate cuiFailUpdate
    !insertmacro CUI_STR cuiNotInstalled cuiNotInstalled
    !insertmacro CUI_STR cuiMsiDeclinedBody cuiMsiDeclinedBody
    !insertmacro CUI_STR cuiNotUpdated cuiNotUpdated
    !insertmacro CUI_STR cuiWv2StoppedBody cuiWv2StoppedBody
    !insertmacro CUI_STR cuiWv2StoppedBodyUpdate cuiWv2StoppedBodyUpdate
    !insertmacro CUI_STR cuiCauseDiskFull cuiCauseDiskFull
    !insertmacro CUI_STR cuiCauseNoWrite cuiCauseNoWrite
    !insertmacro CUI_STR cuiCauseLocked cuiCauseLocked
    !insertmacro CUI_STR cuiCauseAppClose cuiCauseAppClose
    !insertmacro CUI_STR cuiCauseAppElevated cuiCauseAppElevated
    !insertmacro CUI_STR cuiCauseWv2Get cuiCauseWv2Get
    !insertmacro CUI_STR cuiCauseWv2Untrusted cuiCauseWv2Untrusted
    !insertmacro CUI_STR cuiCauseWv2Install cuiCauseWv2Install
    !insertmacro CUI_STR cuiCauseWv2Stopped cuiCauseWv2Stopped
    !insertmacro CUI_STR cuiCauseWv2Timeout cuiCauseWv2Timeout
    !insertmacro CUI_STR cuiCauseMsi cuiCauseMsi
    !insertmacro CUI_STR cuiCauseMsiBusy cuiCauseMsiBusy
    !insertmacro CUI_STR cuiCauseUnknown cuiCauseUnknown
    !insertmacro CUI_STR cuiDoDiskFullFixed cuiDoDiskFullFixed
    !insertmacro CUI_STR cuiDoDiskFullUpdate cuiDoDiskFullUpdate
    !insertmacro CUI_STR cuiDoDiskFullPassive cuiDoDiskFullPassive
    !insertmacro CUI_STR cuiDoNoWriteReinstall cuiDoNoWriteReinstall
    !insertmacro CUI_STR cuiDoNoWriteFixed cuiDoNoWriteFixed
    !insertmacro CUI_STR cuiDoNoWriteUpdate cuiDoNoWriteUpdate
    !insertmacro CUI_STR cuiDoNoWritePassive cuiDoNoWritePassive
    !insertmacro CUI_STR cuiDoCloseApp cuiDoCloseApp
    !insertmacro CUI_STR cuiDoCloseOther cuiDoCloseOther
    !insertmacro CUI_STR cuiDoCheckInternet cuiDoCheckInternet
    !insertmacro CUI_STR cuiDoMsiWin11 cuiDoMsiWin11
    !insertmacro CUI_STR cuiDoMsiWin10 cuiDoMsiWin10
    !insertmacro CUI_STR cuiDoMsiBusy cuiDoMsiBusy
    !insertmacro CUI_STR cuiDoReport cuiDoReport
    !insertmacro CUI_STR cuiStateRolledBack cuiStateRolledBack
    !insertmacro CUI_STR cuiStateNothing cuiStateNothing
    !insertmacro CUI_STR cuiStateAppNothing cuiStateAppNothing
    !insertmacro CUI_STR cuiStateWv2Only cuiStateWv2Only
    !insertmacro CUI_STR common.keepUsing cuiKeepUsing
    !insertmacro CUI_STR cuiStateReopen cuiStateReopen
    !insertmacro CUI_STR cuiStateAppKept cuiStateAppKept
    !insertmacro CUI_STR cuiStatePartial cuiStatePartial
    !insertmacro CUI_STR cuiStatePartialFixed cuiStatePartialFixed
    !insertmacro CUI_STR cuiStatePartialFirst cuiStatePartialFirst
    !insertmacro CUI_STR common.details cuiDetails
    !insertmacro CUI_STR cuiDetailCode cuiDetailCode
    !insertmacro CUI_STR cuiDetailBuild cuiDetailBuild
    !insertmacro CUI_STR action.copyReport cuiCopyReport
    !insertmacro CUI_STR action.copied cuiCopied
    !insertmacro CUI_STR action.retry cuiRetry
    !insertmacro CUI_STR cuiReportTitle cuiReportTitle
    !insertmacro CUI_STR cuiReportTaskInstall cuiReportTaskInstall
    !insertmacro CUI_STR cuiReportTaskUpdate cuiReportTaskUpdate
    !insertmacro CUI_STR cuiReportTaskPassive cuiReportTaskPassive
    !insertmacro CUI_STR cuiReportTaskUninstall cuiReportTaskUninstall
    !insertmacro CUI_STR cuiReportFile cuiReportFile
    !insertmacro CUI_STR cuiReportWindows cuiReportWindows
    !insertmacro CUI_STR cuiReportNone cuiReportNone
    !insertmacro CUI_STR cuiReportLight cuiReportLight
    !insertmacro CUI_STR cuiReportDark cuiReportDark
    !insertmacro CUI_STR cuiReportOn cuiReportOn
    !insertmacro CUI_STR cuiReportOff cuiReportOff
    !insertmacro CUI_STR cuiReportTask cuiReportTask
    !insertmacro CUI_STR cuiReportInstalled cuiReportInstalled
    !insertmacro CUI_STR cuiReportEnv cuiReportEnv
    !insertmacro CUI_STR cuiReportDetail cuiReportDetail
  FunctionEnd

  ; 파일 쓰기 실패의 원인 가르기(설치기만 쓴다: 제거기 이름으로 만들면 makensis 경고 6010)
  !if "${un}" == ""
  Function CUI.FileError
    ${If} $CUI_Plain = 1
      ; 대체 경로: 플러그인 없이 같은 순서(공간 16MB → 쓰기 권한 → 잠김)로 가른다. 잴 수 없으면(공간 값 없음) 그 칸은 건너뛴다
      Push $R9
      Push $R8
      ClearErrors
      ${GetRoot} "$INSTDIR" $R9
      ${DriveSpace} "$R9\" "/D=F /S=M" $R8
      ${If} ${Errors}
        StrCpy $R8 ""
      ${EndIf}
      ${If} $R8 != ""
      ${AndIf} $R8 < 16
        !insertmacro CUI_FAIL "disk-full" "write failed, free < 16MB"
      ${Else}
        ; 쓰기 시험은 GetTempFileName: 겹치지 않는 새 이름으로 빈 파일을 만들고 이미 있는 파일은 덮지 않는다
        ; (고정 이름 FileOpen w는 같은 이름의 사용자 파일을 비우고 지웠다)
        ClearErrors
        GetTempFileName $R9 "$INSTDIR"
        ${If} ${Errors}
        ${OrIf} $R9 == ""
          !insertmacro CUI_FAIL "no-write-permission" "write failed, folder not writable"
        ${Else}
          Delete $R9
          !insertmacro CUI_FAIL "file-locked" "write failed"
        ${EndIf}
      ${EndIf}
      Pop $R8
      Pop $R9
      Return
    ${EndIf}
    cui::SpaceOk "$INSTDIR" 16777216
    Pop $0
    cui::CanWrite "$INSTDIR"
    Pop $1
    ${If} $0 == "0"
      !insertmacro CUI_FAIL "disk-full" "write failed, free < 16MB"
    ${ElseIf} $1 == "0"
      !insertmacro CUI_FAIL "no-write-permission" "write failed, folder not writable"
    ${Else}
      !insertmacro CUI_FAIL "file-locked" "write failed"
    ${EndIf}
  FunctionEnd
  !endif

  ; 앱 닫기 단계(실행 중일 때만). passive는 앱이 스스로 끝나기를 10초 기다린 뒤 닫는다
  Function ${un}CUI.CloseApp
    ${If} $CUI_Err != ""
      Return
    ${EndIf}
    ${If} $CUI_Plain = 1
      !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
      Return
    ${EndIf}
    cui::AppState "$INSTDIR" "${CUI_EXES}"
    Pop $0
    ${If} $0 == "none"
      Return
    ${EndIf}
    !insertmacro CUI_STAGE close-app
    ${If} $PassiveMode = 1
      StrCpy $1 0
      ${Do}
        Sleep 500
        IntOp $1 $1 + 1
        cui::AppState "$INSTDIR" "${CUI_EXES}"
        Pop $0
        ${If} $0 == "none"
          Return
        ${EndIf}
      ${LoopUntil} $1 >= 20
    ${EndIf}
    cui::CloseApp "$INSTDIR" "${CUI_EXES}" 10000
    Pop $0
    ${If} $0 == "elevated"
      !insertmacro CUI_FAIL "app-elevated" "RmShutdown: elevated process"
    ${ElseIf} $0 != "ok"
      !insertmacro CUI_FAIL "app-close-failed" "RmShutdown: $0"
    ${Else}
      StrCpy $CUI_AppClosed 1
    ${EndIf}
  FunctionEnd

  ; 결과 페이지에 넘길 사실 값
  Function ${un}CUI.SetResult
    cui::Set err "$CUI_Err"
    cui::Set stage "$CUI_Stage"
    cui::Set raw "$CUI_Raw"
    cui::Set rb "$CUI_Rb"
    cui::Set wv2 "$CUI_Wv2Done"
  FunctionEnd

  ; 닫기: 검은 프레임 없이 투명하게 한 뒤 끝낸다
  Function ${un}CUI.Quit
    ${If} $CUI_Plain <> 1
    ${AndIfNot} ${Silent}
      cui::Close
    ${EndIf}
    SetErrorLevel $CUI_Exit
    Quit
  FunctionEnd

  ; 조용한 설치·제거 실패: 콘솔 한 줄 + 종료 코드
  Function ${un}CUI.SilentFail
    StrCpy $1 "1603"
    StrCpy $2 "$CUI_Err"
    ${If} $CUI_Plain <> 1
      ; 플러그인 kind: install | uninstall(제거 실패를 설치 실패로 보고하지 않게)
      !if "${un}" == ""
        cui::FailExit "$CUI_Err" "install" "1" "$CUI_Rb"
      !else
        cui::FailExit "$CUI_Err" "uninstall" "1" "$CUI_Rb"
      !endif
      Pop $2
      Pop $1
    ${Else}
      ; 대체 경로: 플러그인 FailExit와 같은 종료 코드·보고 코드(되돌리지 못하면 -partial)
      Call ${un}CUI.PlainExit
      StrCpy $1 $CUI_Exit
      !if "${un}" == ""
        ${If} $CUI_Rb == "partial"
          StrCpy $3 $2 "" -8
          ${If} $3 != "-partial"
            StrCpy $2 "$2-partial"
          ${EndIf}
        ${EndIf}
      !endif
    ${EndIf}
    ${If} $CUI_Err == "cancel"
      StrCpy $1 "1602"
    ${EndIf}
    ${If} $CUI_Plain <> 1
      !if "${un}" == ""
        cui::ConsoleFail "$(cuiConsoleFailed)" "$2"
      !else
        cui::ConsoleFail "$(cuiConsoleUnFailed)" "$2"
      !endif
    ${Else}
      ; 대체 경로: 같은 콘솔 한 줄을 System으로 쓴다(부른 콘솔이 없으면 쓰지 않는다)
      !if "${un}" == ""
        ${WordReplace} "$(cuiConsoleFailed)" "{code}" "$2" "+" $3
      !else
        ${WordReplace} "$(cuiConsoleUnFailed)" "{code}" "$2" "+" $3
      !endif
      StrCpy $3 "$3$\r$\n"
      System::Call 'kernel32::AttachConsole(i -1) i .r4'
      ${If} $4 <> 0
        System::Call 'kernel32::GetStdHandle(i -11) p .r4'
        StrLen $5 $3
        System::Call 'kernel32::WriteConsoleW(p r4, w r3, i r5, *i .r6, p 0)'
      ${EndIf}
    ${EndIf}
    SetErrorLevel $1
  FunctionEnd

  ; 대체 경로의 종료 코드(플러그인 실패 표 failure_for의 exit와 같다). $CUI_Exit에 넣는다
  Function ${un}CUI.PlainExit
    Push $0
    StrCpy $0 $CUI_Err
    StrCpy $CUI_Exit $0 "" -8
    ${If} $CUI_Exit == "-partial"
      StrCpy $0 $0 -8
    ${EndIf}
    StrCpy $CUI_Exit 1603
    ${If} $0 == "file-locked"
      StrCpy $CUI_Exit 32
    ${ElseIf} $0 == "app-elevated"
      StrCpy $CUI_Exit 5
    ${EndIf}
    !if "${un}" == ""
      ${If} $0 == "disk-full"
        StrCpy $CUI_Exit 112
      ${ElseIf} $0 == "no-write-permission"
        StrCpy $CUI_Exit 5
      ${ElseIf} $0 == "msi-busy"
        StrCpy $CUI_Exit 1618
      ${ElseIf} $0 == "msi-declined"
      ${OrIf} $0 == "webview2-install-stopped"
      ${OrIf} $0 == "cancel"
        StrCpy $CUI_Exit 1602
      ${EndIf}
    !endif
    ${If} $0 == ""
      StrCpy $CUI_Exit 0
    ${EndIf}
    Pop $0
  FunctionEnd

  ; ---------------------------------------------------------------- 대체 경로 실패 화면(플러그인 없음)
  ; 플러그인 화면과 같은 문구·같은 원인별 단추 표를 표준 컨트롤(STATIC·BUTTON)로 그린다(spec §15.7, 결정 3·4,
  ; v14 리뷰 plain/failed/cause-state-actions). 원인·할 일·지금 상태는 CUI.PlainFailure·un.CUI.PlainFailure가 정한다.

  ; 보고 코드(플러그인 Failure.code와 같다: 설치·업데이트를 되돌리지 못하면 끝에 -partial) → $R4
  Function ${un}CUI.PlainCode
    StrCpy $R4 $CUI_Err
    !if "${un}" == ""
      ${If} $CUI_Rb == "partial"
        StrCpy $R5 $R4 "" -8
        ${If} $R5 != "-partial"
          StrCpy $R4 "$R4-partial"
        ${EndIf}
      ${EndIf}
    !endif
  FunctionEnd

  ; 단계 이름(플러그인 stage_name과 같은 표) → $R0
  Function ${un}CUI.PlainStageName
    StrCpy $R0 "$(cuiStageNameFinish)"
    ${If} $CUI_Stage == "close-app"
      StrCpy $R0 "$(cuiStageNameCloseApp)"
    ${ElseIf} $CUI_Stage == "msi"
      StrCpy $R0 "$(cuiStageNameMsi)"
    ${ElseIf} $CUI_Stage == "wv2-get"
      StrCpy $R0 "$(cuiStageNameWv2Get)"
    ${ElseIf} $CUI_Stage == "wv2-install"
      StrCpy $R0 "$(cuiStageNameWv2Install)"
    ${ElseIf} $CUI_Stage == "copy"
      StrCpy $R0 "$(cuiStageNameCopy)"
    ${ElseIf} $CUI_Stage == "shortcut"
      StrCpy $R0 "$(cuiStageNameShortcut)"
    ${ElseIf} $CUI_Stage == "un-files"
    ${OrIf} $CUI_Stage == "un-shortcut"
      StrCpy $R0 "$(cuiStageNameUnFiles)"
    ${ElseIf} $CUI_Stage == "un-data"
      StrCpy $R0 "$(cuiStageNameUnData)"
    ${EndIf}
  FunctionEnd

  ; 문제 보고 글 → $R1. 플러그인 report와 같은 줄과 순서다. 다만 '배율·테마·고대비·텍스트 크기' 줄(cuiReportEnv)은
  ; 플러그인 없이 재지 않아 넣지 않는다(재지 않은 값을 적지 않는다)
  Function ${un}CUI.PlainReport
    !if "${un}" == ""
      StrCpy $R2 "$(cuiReportTaskInstall)"
      ${If} $CUI_Mode == "update"
        ${If} $PassiveMode = 1
          StrCpy $R2 "$(cuiReportTaskPassive)"
        ${Else}
          StrCpy $R2 "$(cuiReportTaskUpdate)"
        ${EndIf}
      ${EndIf}
    !else
      StrCpy $R2 "$(cuiReportTaskUninstall)"
    !endif
    ${WordReplace} "$(cuiReportTitle)" "{product}" "${PRODUCTNAME}" "+" $R1
    ${WordReplace} "$(cuiReportTask)" "{task}" "$R2" "+" $R3
    StrCpy $R1 "$R1$\r$\n$R3"
    Call ${un}CUI.PlainCode
    Call ${un}CUI.PlainStageName
    ${WordReplace} "$(cuiDetailCode)" "{code}" "$R4" "+" $R3
    ${WordReplace} "$R3" "{stage}" "$R0" "+" $R3
    StrCpy $R1 "$R1$\r$\n$R3"
    ${WordReplace} "$(cuiReportFile)" "{version}" "${VERSION}" "+" $R3
    StrCpy $R1 "$R1$\r$\n$R3"
    StrCpy $R2 $CUI_Old
    ${If} $R2 == ""
      StrCpy $R2 "$(cuiReportNone)"
    ${EndIf}
    ${WordReplace} "$(cuiReportInstalled)" "{old}" "$R2" "+" $R3
    StrCpy $R1 "$R1$\r$\n$R3"
    ; Windows: {major} = 10·11(빌드 22000부터 11), {build} = 빌드.UBR, {arch} = Windows 자체 아키텍처
    ReadRegStr $R2 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentBuildNumber"
    ReadRegDWORD $R5 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "UBR"
    StrCpy $R6 "10"
    ${If} $R2 >= 22000
      StrCpy $R6 "11"
    ${EndIf}
    ${If} $R5 != ""
      StrCpy $R2 "$R2.$R5"
    ${EndIf}
    ReadEnvStr $R5 PROCESSOR_ARCHITEW6432
    ${If} $R5 == ""
      ReadEnvStr $R5 PROCESSOR_ARCHITECTURE
    ${EndIf}
    ${If} $R5 == "AMD64"
      StrCpy $R5 "x64"
    ${ElseIf} $R5 == "ARM64"
      StrCpy $R5 "arm64"
    ${ElseIf} $R5 == "x86"
      StrCpy $R5 "x86"
    ${EndIf}
    ${WordReplace} "$(cuiReportWindows)" "{major}" "$R6" "+" $R3
    ${WordReplace} "$R3" "{build}" "$R2" "+" $R3
    ${WordReplace} "$R3" "{arch}" "$R5" "+" $R3
    StrCpy $R1 "$R1$\r$\n$R3"
    ${WordReplace} "$(cuiReportDetail)" "{raw}" "$CUI_Raw" "+" $R3
    StrCpy $R1 "$R1$\r$\n$R3"
  FunctionEnd

  ; [문제 보고용 정보 복사]: 클립보드(CF_UNICODETEXT)에 넣고 단추 글을 '복사했어요'로 바꾼다(플러그인과 같은 피드백)
  Function ${un}CUI.PlainOnCopy
    Pop $0
    Call ${un}CUI.PlainReport
    StrCpy $6 $R1
    StrLen $1 $6
    IntOp $1 $1 + 1
    IntOp $1 $1 * 2
    System::Call 'user32::OpenClipboard(p $HWNDPARENT) i .r2'
    ${If} $2 <> 0
      System::Call 'user32::EmptyClipboard()'
      System::Call 'kernel32::GlobalAlloc(i 0x0002, i r1) p .r3'
      StrCpy $5 0
      ${If} $3 <> 0
        System::Call 'kernel32::GlobalLock(p r3) p .r4'
        System::Call 'kernel32::lstrcpyW(p r4, w r6)'
        System::Call 'kernel32::GlobalUnlock(p r3)'
        System::Call 'user32::SetClipboardData(i 13, p r3) p .r5'
        ${If} $5 = 0
          System::Call 'kernel32::GlobalFree(p r3)'
        ${EndIf}
      ${EndIf}
      System::Call 'user32::CloseClipboard()'
      ${If} $5 <> 0
        SendMessage $CUI_PCopy ${WM_SETTEXT} 0 "STR:$(cuiCopied)"
      ${EndIf}
    ${EndIf}
  FunctionEnd

  ; 실행 단추는 결과 페이지의 leave(CUI.ResultLeave)로 넘긴다: 누른 단추를 적고 표준 [닫기](IDOK)를 누른 것처럼 보낸다
  Function ${un}CUI.PlainOnRetry
    Pop $0
    StrCpy $CUI_PAct "retry"
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $HWNDPARENT ${WM_COMMAND} 1 $0
  FunctionEnd

  Function ${un}CUI.PlainOnOpen
    Pop $0
    StrCpy $CUI_PAct "open"
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $HWNDPARENT ${WM_COMMAND} 1 $0
  FunctionEnd

  ; 대체 경로 창 제목: 플러그인 화면과 같은 캡션(spec §15.7 '문구는 같다': 설치 · 업데이트 · 제거). MUI 페이지(진행)는
  ; 제목 끝에 Caption " "을 붙이고 우리 사용자 페이지는 붙이지 않아, 페이지마다 제목이 "… 설치"와 "… 설치 "로 오갔다
  ; (MUI2 Pages/InstallFiles.nsh Caption " "). 플러그인은 WM_SETTEXT를 가로채 늘 같은 제목을 쓰지만 대체 경로에는 그 장치가
  ; 없다. 그래서 대체 경로의 모든 페이지가 보일 때 같은 제목을 다시 쓴다(v15 리뷰 plain/30-plain-failed/unreached:
  ; 하네스가 진행 중 제목으로 결과 창을 찾다 놓쳤다)
  Function ${un}CUI.PlainTitle
    Push $0
    !if "${un}" == ""
      ${If} $CUI_Mode == "update"
        StrCpy $0 "$(cuiCaptionUpdate)"
      ${Else}
        StrCpy $0 "$(cuiCaptionInstall)"
      ${EndIf}
    !else
      StrCpy $0 "$(cuiCaptionUninstall)"
    !endif
    ${WordReplace} "$0" "{product}" "${PRODUCTNAME}" "+" $0
    SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:$0"
    Pop $0
  FunctionEnd

  ; 대체 경로 창 글꼴: 템플릿 대화상자 글꼴(MS Shell Dlg)은 한국어 Windows에서 굴림으로 대체돼, 플러그인 화면(Segoe UI +
  ; 한글은 글꼴 연결로 맑은 고딕)과 글자 모양이 다르고 경로의 역슬래시가 '₩'로 보였다(C:₩Users…, 경로 오독). 템플릿
  ; SetFont는 플러그인 경로의 대화상자 단위까지 바꾸므로 쓰지 않고, 이 페이지가 보이기 직전에 바깥 창 자식(머리글·
  ; 표준 단추)과 안쪽 페이지 자식에만 WM_SETFONT로 같은 크기(9pt)의 Segoe UI를 준다. 머리글 제목(1037)만 굵게.
  ; 칸 크기는 대화상자 단위 그대로라 줄 높이가 맞는지는 VM 캡처로 본다(v19 리뷰 plain/all/font-gulim-won-path)
  Function ${un}CUI.PlainFont
    Push $0
    Push $1
    ${If} $CUI_PFont == ""
      CreateFont $CUI_PFont "Segoe UI" 9
      CreateFont $CUI_PFontB "Segoe UI" 9 700
    ${EndIf}
    StrCpy $0 0
    ${Do}
      FindWindow $0 "" "" $HWNDPARENT $0
      ${If} $0 = 0
        ${ExitDo}
      ${EndIf}
      SendMessage $0 ${WM_SETFONT} $CUI_PFont 1
    ${Loop}
    FindWindow $1 "#32770" "" $HWNDPARENT
    ${If} $1 <> 0
      StrCpy $0 0
      ${Do}
        FindWindow $0 "" "" $1 $0
        ${If} $0 = 0
          ${ExitDo}
        ${EndIf}
        SendMessage $0 ${WM_SETFONT} $CUI_PFont 1
      ${Loop}
    ${EndIf}
    GetDlgItem $0 $HWNDPARENT 1037
    SendMessage $0 ${WM_SETFONT} $CUI_PFontB 1
    Pop $1
    Pop $0
  FunctionEnd

  ; 실패 화면 본문. 위에서부터 원인 · 할 일 · 지금 상태(참일 때만) · 단추 줄([문제 보고용 정보 복사] [다시 시도]|[앱 열기]) ·
  ; 오류 코드 줄(보조, 맨 아래), 아래 표준 단추는 [닫기]만. 단추 순서는 실행 단추 왼쪽·안전한 [닫기] 맨 오른쪽(결정 39),
  ; 첫 포커스·Enter는 원인별 단추 표의 기본 단추(결정 3: [다시 시도]·[앱 열기], 없으면 [닫기])
  Function ${un}CUI.PlainPage
    Call ${un}CUI.PlainTitle
    StrCpy $CUI_PAct ""
    StrCpy $CUI_PState 0
    StrCpy $CUI_PCopy 0
    nsDialogs::Create 1018
    Pop $0
    StrCpy $1 0
    StrCpy $5 0
    ${If} $CUI_PCause != ""
      ${NSD_CreateLabel} 0 "$1u" 100% 20u "$CUI_PCause"
      Pop $0
      IntOp $1 $1 + 22
    ${EndIf}
    ${If} $CUI_PTodo == "$(cuiDoReport)"
      ; cuiDoReport는 두 문장을 줄을 나눠 보인다(세 줄까지)
      ${NSD_CreateLabel} 0 "$1u" 100% 30u "$CUI_PTodo"
      Pop $0
      IntOp $1 $1 + 32
    ${ElseIf} $CUI_PTodo != ""
      ; 그 밖의 할 일은 원인 줄과 같은 칸·간격이다(30u로 잡으면 한 줄 아래에 빈 줄이 생겨 지금 상태가 떨어져 보였다,
      ; v15 리뷰 plain/un-failed/body-spacing)
      ${NSD_CreateLabel} 0 "$1u" 100% 20u "$CUI_PTodo"
      Pop $0
      IntOp $1 $1 + 22
    ${EndIf}
    ${If} $CUI_PStateT != ""
    ${OrIf} $CUI_PBtn == "open"
      ${NSD_CreateLabel} 0 "$1u" 100% 20u "$CUI_PStateT"
      Pop $CUI_PState
      IntOp $1 $1 + 22
    ${EndIf}
    IntOp $1 $1 + 2
    StrCpy $2 0
    ${If} $CUI_PBtn != "declined"
      ${NSD_CreateButton} 0 "$1u" 110u 15u "$(cuiCopyReport)"
      Pop $CUI_PCopy
      ${NSD_OnClick} $CUI_PCopy ${un}CUI.PlainOnCopy
      StrCpy $2 116
    ${EndIf}
    ${If} $CUI_PBtn == "retry"
    ${OrIf} $CUI_PBtn == "declined"
      ${NSD_CreateButton} "$2u" "$1u" 70u 15u "$(cuiRetry)"
      Pop $3
      ${NSD_OnClick} $3 ${un}CUI.PlainOnRetry
      ${If} $CUI_PBtn == "retry"
        StrCpy $5 $3
      ${EndIf}
    ${ElseIf} $CUI_PBtn == "open"
      ${NSD_CreateButton} "$2u" "$1u" 70u 15u "$(cuiOpenApp)"
      Pop $3
      ${NSD_OnClick} $3 ${un}CUI.PlainOnOpen
      StrCpy $5 $3
    ${EndIf}
    IntOp $1 $1 + 22
    ; 오류 코드는 보조 줄로 맨 아래(Win32 오류 메시지 지침: 코드에만 기대지 않는다). 사용자가 멈춘 결과에는 두지 않는다
    ${If} $CUI_PBtn != "declined"
      Call ${un}CUI.PlainCode
      Call ${un}CUI.PlainStageName
      ${WordReplace} "$(cuiDetailCode)" "{code}" "$R4" "+" $4
      ${WordReplace} "$4" "{stage}" "$R0" "+" $4
      ${NSD_CreateLabel} 0 "$1u" 100% 12u "$4"
      Pop $0
    ${EndIf}
    ; 아래 표준 단추는 [닫기](IDOK)만. 이 화면에서 쓸 수 없는 [뒤로]·[취소]는 숨긴다
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(cuiClose)"
    EnableWindow $0 1
    ShowWindow $0 ${SW_SHOW}
    ${If} $5 = 0
      StrCpy $5 $0
    ${EndIf}
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $HWNDPARENT 2
    ShowWindow $0 ${SW_HIDE}
    ; 하나 남은 [닫기](IDOK)를 숨긴 [취소] 자리, 곧 오른쪽 끝으로 옮긴다. 표준 자리 그대로면 오른쪽에 단추 하나 폭의 구멍이
    ; 남았다(v21 리뷰 plain/30-plain-failed/close-not-right-aligned, 커밋 단추는 오른쪽 끝). 결과 페이지는 마지막 페이지라
    ; 되돌리지 않는다. 자리만 바꾸고 Tab 순서·이름·포커스는 그대로다
    System::Call '*(i 0, i 0, i 0, i 0) p .r3'
    System::Call 'user32::GetWindowRect(p r0, p r3)'
    System::Call 'user32::MapWindowPoints(p 0, p $HWNDPARENT, p r3, i 2)'
    System::Call '*$3(i .r1, i .r2, i .r4, i .r6)'
    System::Free $3
    IntOp $4 $4 - $1
    IntOp $6 $6 - $2
    GetDlgItem $0 $HWNDPARENT 1
    ; SWP_NOZORDER | SWP_NOACTIVATE
    System::Call 'user32::SetWindowPos(p r0, p 0, i r1, i r2, i r4, i r6, i 0x14)'
    ; 대화상자 관리자로 포커스를 옮긴다(누름 단추면 기본 단추 테두리도 따라간다)
    SendMessage $HWNDPARENT ${WM_NEXTDLGCTL} $5 1
    !insertmacro CUI_PLOG "plain-page btn=$CUI_PBtn"
    Call ${un}CUI.PlainFont
    nsDialogs::Show
  FunctionEnd
!macroend

!macro CUI_DEFINE
  !insertmacro CUI_LANG
  !insertmacro CUI_DEFINE_FOR ""
  !insertmacro CUI_DEFINE_FOR "un."

  ; .onInit 끝에서: 모드 판정과 첫 화면 기본값(spec §5.1·§14)
  Function CUI.OnInit
    !insertmacro CUI_PROBE
    StrCpy $CUI_Err ""
    StrCpy $CUI_Rb "none"
    StrCpy $CUI_Exit 0
    StrCpy $CUI_Sim ""
    !ifdef CUI_TEST
      ${GetOptions} $CMDLINE "/CUISIM=" $CUI_Sim
      ${If} ${Errors}
        StrCpy $CUI_Sim ""
      ${EndIf}
    !endif
    !insertmacro CUI_SIM_PLAIN
    StrCpy $CUI_Retry 0
    ${GetOptions} $CMDLINE "/CUIRETRY" $0
    ${IfNot} ${Errors}
      StrCpy $CUI_Retry 1
    ${EndIf}

    Call FindWixInstall
    StrCpy $CUI_WixKey $R6
    ; 옛 MSI 이전(WixMode)은 화면 설치에서만 한다. silent는 템플릿처럼 WixMode를 세우지 않아 /NS·/UPDATE를
    ; 지키고 MSI를 건드리지 않는다(passive는 PageReinstall이 따로 세운다)
    ${If} $R6 != ""
    ${AndIfNot} ${Silent}
      StrCpy $WixMode 1
      ReadRegStr $CUI_Old HKLM "$R6" "DisplayVersion"
      StrCpy $CUI_Mode "first"
    ${Else}
      ReadRegStr $CUI_Old SHCTX "${UNINSTKEY}" "DisplayVersion"
      ${If} $CUI_Old == ""
        StrCpy $CUI_Mode "first"
      ${Else}
        nsis_tauri_utils::SemverCompare "${VERSION}" $CUI_Old
        Pop $0
        ${If} $0 = 0
          StrCpy $CUI_Mode "reinstall"
        ${ElseIf} $0 = 1
          StrCpy $CUI_Mode "update"
        ${Else}
          StrCpy $CUI_Mode "downgrade"
        ${EndIf}
      ${EndIf}
    ${EndIf}
    !ifdef CUI_TEST
      ; 시험: 설치된 버전을 흉내 낸다(/CUISIM=old:<버전>, 화면만. 낮은 버전 화면을 찍을 때)
      cui::Opt "$CUI_Sim" "old"
      Pop $0
      ${If} $0 != ""
        StrCpy $CUI_Old $0
        nsis_tauri_utils::SemverCompare "${VERSION}" $CUI_Old
        Pop $0
        ${If} $0 = 0
          StrCpy $CUI_Mode "reinstall"
        ${ElseIf} $0 = 1
          StrCpy $CUI_Mode "update"
        ${Else}
          StrCpy $CUI_Mode "downgrade"
        ${EndIf}
      ${EndIf}
      cui::Opt "$CUI_Sim" "msi"
      Pop $0
      ${If} $0 != ""
        StrCpy $WixMode 1
        StrCpy $CUI_Mode "first"
      ${EndIf}
    !endif

    ; 바탕 화면 바로 가기(결정 25): 처음 설치는 끔(옵트인, Win32 First Experience).
    ; 다시 설치·업데이트·옛 MSI 이전은 지금 바로 가기가 있는지를 따른다(지운 바로 가기를 되살리지 않음)
    ${If} $CUI_Mode == "first"
    ${AndIf} $WixMode <> 1
      StrCpy $CUI_Shortcut 0
    ${ElseIf} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
      StrCpy $CUI_Shortcut 1
    ${Else}
      StrCpy $CUI_Shortcut 0
      ; 옛 MSI(perMachine)는 바로 가기를 공용 바탕 화면에 만든다. 이전이면 그것도 '지금 바로 가기'로 본다
      ; (실물 MSI 이전 검증 MSI-1, app.md 구현 중 변경 140 (마): 사용자 바탕 화면만 보아 이전 뒤 바로 가기가 사라졌다)
      ${If} $WixMode = 1
        SetShellVarContext all
        ${If} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
          StrCpy $CUI_Shortcut 1
        ${EndIf}
        SetShellVarContext current
      ${EndIf}
    ${EndIf}
    ${If} $NoShortcutMode = 1
      StrCpy $CUI_Shortcut 0
    ${EndIf}
    ; 처음 값을 기억한다(/CUISC로 다시 띄운 실행도 바로 가기 유무로 다시 잰 값)
    StrCpy $CUI_ScInit $CUI_Shortcut
    ; 설치가 끝나면 앱 열기(결정 10·26): 기본 켬
    StrCpy $CUI_Launch 1
    ${GetOptions} $CMDLINE "/CUISC=" $0
    ${IfNot} ${Errors}
      StrCpy $CUI_Shortcut $0
    ${EndIf}
    ${GetOptions} $CMDLINE "/CUILA=" $0
    ${IfNot} ${Errors}
      StrCpy $CUI_Launch $0
    ${EndIf}

    ; WebView2가 없으면 받는다(업데이트는 건너뜀, 템플릿과 같은 판정)
    StrCpy $CUI_NeedWv2 0
    ${If} ${RunningX64}
      ReadRegStr $4 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
    ${Else}
      ReadRegStr $4 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
    ${EndIf}
    ${If} $4 == ""
      ReadRegStr $4 HKCU "SOFTWARE\Microsoft\EdgeUpdate\Clients\${WEBVIEW2APPGUID}" "pv"
    ${EndIf}
    ${If} $4 == ""
    ${AndIf} $UpdateMode <> 1
      StrCpy $CUI_NeedWv2 1
    ${EndIf}
    !ifdef CUI_TEST
      cui::Opt "$CUI_Sim" "wv2"
      Pop $0
      ${If} $0 != ""
        StrCpy $CUI_NeedWv2 1
      ${EndIf}
    !endif
  FunctionEnd

  Function CUI.Facts
    cui::Set product "${PRODUCTNAME}"
    cui::Set version "${VERSION}"
    cui::Set old "$CUI_Old"
    cui::Set mode "$CUI_Mode"
    cui::Set msi "$WixMode"
    cui::Set instdir "$INSTDIR"
    cui::Set defdir "$LOCALAPPDATA\${INSTALLDIRNAME}"
    cui::Set dirname "${INSTALLDIRNAME}"
    IntOp $0 ${ESTIMATEDSIZE} * 1024
    cui::Set need "$0"
    cui::Set exes "${CUI_EXES}"
    cui::Set noshortcut "$NoShortcutMode"
    cui::Set shortcut "$CUI_Shortcut"
    cui::Set launch "$CUI_Launch"
    ; /R(끝나면 앱을 다시 연다, .onInstSuccess): passive 상태 줄 '설치하고 다시 시작하는 중'은 업데이트 + /R일 때만 참이다
    ${GetOptions} $CMDLINE "/R" $0
    ${IfNot} ${Errors}
      cui::Set restart 1
    ${EndIf}
    !ifdef CUI_TEST
      cui::Opt "$CUI_Sim" "space"
      Pop $0
      cui::Set sim.free "$0"
      cui::Opt "$CUI_Sim" "nowrite"
      Pop $0
      cui::Set sim.nowrite "$0"
      ; 시험: 앱 실행 재검사 주기를 늘린다(/CUISIM=recheck:<ms>, 2초보다 길게만). 결정 31의 누르는 순간 재기를
      ; 2초 타이머와 경합 없이 밟게 한다(v12 리뷰). 릴리스 설치 파일은 이 값을 Set하지 않아 늘 2초
      cui::Opt "$CUI_Sim" "recheck"
      Pop $0
      cui::Set sim.recheck "$0"
    !endif
  FunctionEnd

  Function CUI.GUIInit
    ${If} ${Silent}
    ${OrIf} $CUI_Plain = 1
      Return
    ${EndIf}
    Call CUI.Strings
    Call CUI.Facts
    ${If} $PassiveMode = 1
      cui::Init passive
    ${Else}
      cui::Init install
    ${EndIf}
    Pop $0
    ${If} $0 != "ok"
      StrCpy $CUI_Plain 1
    ${EndIf}
  FunctionEnd

  Function .onGUIEnd
    ${If} $CUI_Plain <> 1
      cui::Close
    ${EndIf}
  FunctionEnd

  ; 첫 화면(01~10)
  Function CUI.Start
    ${If} $PassiveMode = 1
    ${OrIf} $CUI_Retry = 1
      Abort
    ${EndIf}
    nsDialogs::Create 1018
    Pop $0
    ${If} $CUI_Plain = 1
      ; 대체 경로: 표준 컨트롤로 폴더와 [설치]만. 머리글은 플러그인 첫 화면 머리와 같은 앱 이름 · 버전 줄(결정 1,
      ; v15 리뷰 plain/30-plain-first/header-empty: 진행·실패 화면에만 머리글이 있었다)
      Call CUI.PlainTitle
      ${WordReplace} "$(cuiVersion)" "{version}" "${VERSION}" "+" $1
      !insertmacro MUI_HEADER_TEXT "${PRODUCTNAME}" "$1"
      ${NSD_CreateLabel} 0 0 100% 12u "$(cuiFolderLabel)"
      Pop $1
      ${NSD_CreateLabel} 0 14u 100% 12u "$INSTDIR"
      Pop $1
      GetDlgItem $1 $HWNDPARENT 1
      SendMessage $1 ${WM_SETTEXT} 0 "STR:$(cuiInstall)"
      Call CUI.PlainFont
    ${Else}
      cui::Show first
      Pop $1
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function CUI.StartLeave
    ${If} $CUI_Plain = 1
      Return
    ${EndIf}
    cui::Get action
    Pop $0
    ${If} $0 == "cancel"
      StrCpy $CUI_Exit 1602
      Call CUI.Quit
    ${ElseIf} $0 == "install"
      cui::Get instdir
      Pop $INSTDIR
      cui::Get shortcut
      Pop $CUI_Shortcut
      cui::Get launch
      Pop $CUI_Launch
    ${Else}
      Abort
    ${EndIf}
  FunctionEnd

  ; 진행 화면(11~13·27): 실제로 거칠 단계만 비중에 넣는다
  Function CUI.InstShow
    SetDetailsPrint none
    ${If} ${Silent}
      Return
    ${EndIf}
    ${If} $CUI_Plain = 1
      ; MUI 표준 진행 페이지: 이 단계에서 쓸 수 없는 [뒤로]·[다음]을 숨긴다([취소]는 NSIS가 막아 둔 채 남긴다).
      ; 다음 결과 페이지(CUI.PlainPage)가 [닫기]를 다시 보인다(v14 리뷰 plain/progress+failed/standard-button-text)
      Call CUI.PlainTitle
      GetDlgItem $0 $HWNDPARENT 3
      ShowWindow $0 ${SW_HIDE}
      GetDlgItem $0 $HWNDPARENT 1
      ShowWindow $0 ${SW_HIDE}
      Call CUI.PlainFont
      Return
    ${EndIf}
    StrCpy $1 ""
    ${If} $CUI_NeedWv2 = 1
      StrCpy $1 "wv2-get:10|wv2-install:30|"
    ${EndIf}
    cui::AppState "$INSTDIR" "${CUI_EXES}"
    Pop $0
    ${If} $0 != "none"
      StrCpy $1 "$1close-app:2|"
    ${EndIf}
    ${If} $WixMode = 1
      StrCpy $1 "$1msi:10|"
    ${EndIf}
    StrCpy $1 "$1copy:40|shortcut:3|finish:5"
    cui::Plan "$1"
    cui::Show progress
    Pop $0
  FunctionEnd

  ; 결과(14·15·16~21·28). 성공 + 앱 열기 켬이면 화면 없이 앱을 열고 닫는다
  Function CUI.Result
    ${If} ${Silent}
      Abort
    ${EndIf}
    ${If} $CUI_Err == "cancel"
      StrCpy $CUI_Exit 1602
      ; [취소]는 이전 상태로 돌아가는 일이다(Win32 Progress Bars). 복사 단계 취소는 파일을 모두 되돌린 뒤에만 여기 온다
      ; (일부만 되돌렸으면 Section이 unknown 실패로 바꾼다). [앱을 닫고 …]로 이번 실행이 닫은 앱이면 되돌린 지금 버전을
      ; 다시 연다(업데이트 창 /R의 CUI.Reopen과 같은 함수, v18 리뷰 progress/copy/cancel-after-close-app)
      ${If} $CUI_AppClosed = 1
      ${AndIf} $CUI_Rb != "partial"
        Call CUI.Reopen
      ${EndIf}
      Call CUI.Quit
    ${EndIf}
    ${If} $CUI_Plain = 1
      !insertmacro CUI_PLOG "plain-result err=$CUI_Err"
      ${If} $CUI_Err == ""
        ${If} $PassiveMode <> 1
        ${AndIf} $CUI_Launch = 1
          Call RunMainBinary
        ${EndIf}
        Abort
      ${EndIf}
      ; 머리글이 끝 머리글(빈칸)로 남지 않게 결과 제목을 머리글에 쓴다(플러그인 failure_for의 title과 같은 표)
      Call CUI.PlainFailure
      !insertmacro CUI_PLOG "plain-failure btn=$CUI_PBtn rb=$CUI_Rb"
      ${If} $CUI_Err == "msi-declined"
        !insertmacro MUI_HEADER_TEXT "$(cuiNotInstalled)" " "
      ${ElseIf} $CUI_Err == "webview2-install-stopped"
        ${If} $CUI_Mode == "update"
          !insertmacro MUI_HEADER_TEXT "$(cuiNotUpdated)" " "
        ${Else}
          !insertmacro MUI_HEADER_TEXT "$(cuiNotInstalled)" " "
        ${EndIf}
      ${ElseIf} $CUI_Mode == "update"
        !insertmacro MUI_HEADER_TEXT "$(cuiFailUpdate)" " "
      ${Else}
        !insertmacro MUI_HEADER_TEXT "$(cuiFailInstall)" " "
      ${EndIf}
      Call CUI.PlainPage
      Return
    ${EndIf}
    ${If} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
      cui::Set desktop 1
    ${Else}
      cui::Set desktop 0
    ${EndIf}
    Call CUI.SetResult
    StrCpy $2 ""
    ${If} $CUI_Err == ""
      ${If} $PassiveMode = 1
        Abort
      ${EndIf}
      ${If} $CUI_Launch = 1
        Call CUI.Launch
        ${If} $0 == "ok"
          Abort
        ${EndIf}
        StrCpy $2 "launchfail"
      ${Else}
        StrCpy $2 "done"
      ${EndIf}
    ; 옛 MSI 제거 거절: 설치 창은 거절 화면(build_declined). 업데이트 창(/P)은 실패 창 틀(passive_fail: 활성화·크기·
    ; 첫 포커스 단추 설명)이 Failed 화면에만 있어 같은 글을 failure_for msi-declined(stopped, 1602)로 그린다
    ${ElseIf} $CUI_Err == "msi-declined"
    ${AndIf} $PassiveMode <> 1
      StrCpy $2 "declined"
    ${Else}
      StrCpy $2 "failed"
    ${EndIf}
    nsDialogs::Create 1018
    Pop $0
    cui::Show $2
    Pop $0
    nsDialogs::Show
  FunctionEnd

  ; 앱 열기. $0 = ok | fail
  Function CUI.Launch
    StrCpy $0 "ok"
    !ifdef CUI_TEST
      cui::Opt "$CUI_Sim" "launchfail"
      Pop $1
      ${If} $1 != ""
        StrCpy $0 "fail"
        Return
      ${EndIf}
    !endif
    ${IfNot} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
      StrCpy $0 "fail"
      Return
    ${EndIf}
    ; 업데이트 창(passive)이면 /ARGS(결정 21 계약, 앱을 다시 열 때의 인자)를 [앱 열기]에도 똑같이 넘긴다
    StrCpy $2 ""
    ${If} $PassiveMode = 1
      ${GetOptions} $CMDLINE "/ARGS" $2
      ${If} ${Errors}
        StrCpy $2 ""
      ${EndIf}
    ${EndIf}
    Push "cui:none"
    nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "$2"
    Pop $1
    ${If} $1 != "cui:none"
      Pop $2
      ${If} $1 != "0"
        StrCpy $0 "fail"
      ${EndIf}
    ${EndIf}
  FunctionEnd

  ; ---------------------------------------------------------------- 대체 경로 파일 교체·되돌리기
  ; 플러그인 sys::replace·restore·commit·prepare_dir과 같은 규칙을 스크립트로 한다. 기록은 $PLUGINSDIR\cui-plain.jnl에
  ; 한 줄씩 "<종류>|<경로>"(UTF-16LE): 1 = 옛 파일을 <경로>.cui-old로 비켜 둠, 0 = 새로 쓴 파일, d = 이번에 만든 폴더(깊은 쪽부터).
  ; 되돌리기는 이번에 쓴 파일만 지우고 옛 파일을 제자리로 돌리며, 만든 폴더는 비었을 때만 지운다(결정 17)

  ; 설치 폴더를 만들기 전: 없는 폴더를 깊은 쪽부터 적는다(SetOutPath가 만든다)
  Function CUI.PlainPrepareDir
    Push $R9
    Push $R7
    StrCpy $R9 "$INSTDIR"
    ${DoUntil} $R9 == ""
      ${If} ${FileExists} "$R9\*.*"
        ${ExitDo}
      ${EndIf}
      !insertmacro CUI_PJNL "d" "$R9"
      ${GetParent} "$R9" $R9
    ${Loop}
    Pop $R7
    Pop $R9
  FunctionEnd

  ; 파일 하나를 쓰기 전(인자: 경로). 옛 파일을 .cui-old로 비켜 둔다. 비키지 못하면 file-locked(아직 이 파일은 그대로)
  Function CUI.PlainReplace
    Exch $R9
    Push $R7
    ${If} ${FileExists} "$R9"
      ; 남아 있던 옛 사본(지난 설치의 잔여)을 먼저 치운다
      Delete "$R9.cui-old"
      ClearErrors
      Rename "$R9" "$R9.cui-old"
      ${If} ${Errors}
        !insertmacro CUI_FAIL "file-locked" "rename $R9"
      ${Else}
        !insertmacro CUI_PJNL "1" "$R9"
        ; 기록을 남기지 못했으면 되돌리기가 이 파일을 모른다: 방금 비켜 둔 옛 파일을 바로 제자리로 돌리고 실패로 보낸다.
        ; 기록이 bad라 CUI.PlainRestore는 $CUI_Rb = partial로 두어 실패 화면이 '되돌렸다'고 말하지 않는다
        ${If} $CUI_PJnl == "bad"
          ; 원인은 이 파일이 아니라 $PLUGINSDIR(%TEMP%) 쓰기다(#318). 문구가 '이 드라이브'라 설치 폴더와 같은 드라이브일 때만
          ; disk-full로 말하고, 그 밖은 unknown이다. 제자리로 돌리지 못했으면 남은 사본의 이름을 상세에 적는다
          ClearErrors
          Rename "$R9.cui-old" "$R9"
          ${If} ${Errors}
            StrCpy $R9 "$R9.cui-old"
          ${EndIf}
          Push $R8
          ClearErrors
          ${GetRoot} "$PLUGINSDIR" $R7
          ${GetRoot} "$INSTDIR" $R8
          ${If} $R7 == $R8
            ${DriveSpace} "$R7\" "/D=F /S=M" $R8
            ${If} ${Errors}
              StrCpy $R8 ""
            ${EndIf}
          ${Else}
            StrCpy $R8 ""
          ${EndIf}
          ${If} $R8 != ""
          ${AndIf} $R8 < 16
            !insertmacro CUI_FAIL "disk-full" "journal $R9, free < 16MB"
          ${Else}
            !insertmacro CUI_FAIL "unknown" "journal $R9"
          ${EndIf}
          Pop $R8
        ${EndIf}
      ${EndIf}
    ${Else}
      !insertmacro CUI_PJNL "0" "$R9"
    ${EndIf}
    Pop $R7
    Pop $R9
  FunctionEnd

  ; 기록을 한 번 훑는다. $R6 = f(파일을 되돌림) | c(옛 사본을 지움, 성공) | d(만든 폴더를 지움)
  ; f는 플러그인 sys::restore와 같은 결과를 낸다: 새로 쓴 파일을 지우고(종류 0·1), 비켜 둔 옛 파일을 제자리로(종류 1).
  ; 방금 쓴 실행 파일을 백신 검사·셸 아이콘 읽기가 잠깐 잡을 수 있어 지우기·되돌리기는 200ms 간격으로 최대 25번(약 5초)
  ; 다시 해 본다(제거기 CUI_UNDEL과 같은 규칙, v15 리뷰 plain/silent-failed/rollback). 그래도 남으면 $CUI_Rb = partial
  ; (지금 상태 줄이 '되돌렸다'고 말하지 않는다). 기록 파일이 있는데 한 줄도 읽지 못해도 partial이다
  Function CUI.PlainWalk
    Push $R5
    Push $R4
    StrCpy $R4 0
    ClearErrors
    FileOpen $R9 "$PLUGINSDIR\cui-plain.jnl" r
    ${If} ${Errors}
      ${If} $R6 == "f"
        StrCpy $CUI_Rb "partial"
      ${EndIf}
      Goto plainwalk_done
    ${EndIf}
    ${Do}
      ClearErrors
      FileReadUTF16LE $R9 $R8
      ${If} ${Errors}
        ${ExitDo}
      ${EndIf}
      StrCpy $R7 $R8 1 -1
      ${If} $R7 == "$\n"
        StrCpy $R8 $R8 -1
      ${EndIf}
      StrCpy $R7 $R8 1 -1
      ${If} $R7 == "$\r"
        StrCpy $R8 $R8 -1
      ${EndIf}
      StrCpy $R7 $R8 1
      StrCpy $R8 $R8 "" 2
      ${If} $R8 == ""
        ${Continue}
      ${EndIf}
      IntOp $R4 $R4 + 1
      ${If} $R6 == "f"
        ${If} $R7 == "1"
        ${OrIf} $R7 == "0"
          ; 이번에 쓴 새 파일을 지운다
          Delete "$R8"
          StrCpy $R5 0
          ${DoWhile} ${FileExists} "$R8"
            ${If} $R5 >= 25
              ${ExitDo}
            ${EndIf}
            Sleep 200
            Delete "$R8"
            IntOp $R5 $R5 + 1
          ${Loop}
          ${If} ${FileExists} "$R8"
            StrCpy $CUI_Rb "partial"
          ${ElseIf} $R7 == "1"
            ; 비켜 둔 옛 파일을 제자리로
            StrCpy $R5 0
            ${Do}
              ClearErrors
              Rename "$R8.cui-old" "$R8"
              ${IfNot} ${Errors}
                ${ExitDo}
              ${EndIf}
              ${If} $R5 >= 25
                ${ExitDo}
              ${EndIf}
              Sleep 200
              IntOp $R5 $R5 + 1
            ${Loop}
            ${IfNot} ${FileExists} "$R8"
              StrCpy $CUI_Rb "partial"
            ${EndIf}
          ${EndIf}
        ${EndIf}
      ${ElseIf} $R6 == "c"
        ${If} $R7 == "1"
          ; 못 지우면 남겨 두고 다음 설치가 지운다(플러그인 commit과 같다)
          Delete "$R8.cui-old"
        ${EndIf}
      ${ElseIf} $R7 == "d"
        RMDir "$R8"
      ${EndIf}
    ${Loop}
    FileClose $R9
    ${If} $R6 == "f"
    ${AndIf} $R4 = 0
      StrCpy $CUI_Rb "partial"
    ${EndIf}
    plainwalk_done:
    !insertmacro CUI_PLOG "plain-walk mode=$R6 n=$R4 rb=$CUI_Rb"
    Pop $R4
    Pop $R5
  FunctionEnd

  ; 실패: 되돌린다. $CUI_Rb = none(아무것도 쓰기 전) | ok | partial(기록을 쓰지 못한 경우 포함)
  Function CUI.PlainRestore
    ${If} $CUI_PJnl == ""
      Return
    ${EndIf}
    Push $R9
    Push $R8
    Push $R7
    Push $R6
    StrCpy $CUI_Rb "ok"
    ${If} $CUI_PJnl == "bad"
      StrCpy $CUI_Rb "partial"
    ${EndIf}
    StrCpy $R6 "f"
    Call CUI.PlainWalk
    StrCpy $R6 "d"
    Call CUI.PlainWalk
    Delete "$PLUGINSDIR\cui-plain.jnl"
    StrCpy $CUI_PJnl ""
    Pop $R6
    Pop $R7
    Pop $R8
    Pop $R9
  FunctionEnd

  ; 성공: 옛 사본을 지운다
  Function CUI.PlainCommit
    ${If} $CUI_PJnl == ""
      Return
    ${EndIf}
    Push $R9
    Push $R8
    Push $R7
    Push $R6
    StrCpy $R6 "c"
    Call CUI.PlainWalk
    Delete "$PLUGINSDIR\cui-plain.jnl"
    StrCpy $CUI_PJnl ""
    Pop $R6
    Pop $R7
    Pop $R8
    Pop $R9
  FunctionEnd

  ; ---------------------------------------------------------------- 대체 경로 실패 표(설치·업데이트)
  ; 플러그인 nsis-cui ui.rs failure_for(설치·passive 갈래)를 그대로 옮겼다. 한쪽만 고치지 않는다.
  ; 입력: $CUI_Err·$CUI_Mode(first면 처음 설치)·$CUI_Rb·$CUI_Wv2Done·$PassiveMode·/R. 출력: CUI_PCause·PTodo·PStateT·PBtn·PReopen

  Function CUI.PlainFailure
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
    ; $0 = 원인 코드(끝의 -partial을 뗀 것), $1 = 되돌리지 못함
    StrCpy $0 $CUI_Err
    StrCpy $1 0
    StrCpy $2 $0 "" -8
    ${If} $2 == "-partial"
      StrCpy $0 $0 -8
      StrCpy $1 1
    ${EndIf}
    ${If} $CUI_Rb == "partial"
      StrCpy $1 1
    ${EndIf}
    ; $2 = 업데이트 창이고 설치된 앱이 있음(passive_app), $4 = 업데이트 창 + 업데이트(passive_update)
    StrCpy $2 0
    StrCpy $4 0
    ${If} $PassiveMode = 1
    ${AndIf} $CUI_Mode != "first"
      StrCpy $2 1
    ${EndIf}
    ${If} $PassiveMode = 1
    ${AndIf} $CUI_Mode == "update"
      StrCpy $4 1
    ${EndIf}
    ; $3 = 앱 파일을 쓰기 전 상태 문장
    ${If} $CUI_Wv2Done = 1
      StrCpy $3 "$(cuiStateWv2Only)"
    ${Else}
      StrCpy $3 "$(cuiStateNothing)"
    ${EndIf}
    ; $5 = WebView2 단계에서 멈춤의 지금 상태
    ${If} $CUI_Mode == "first"
      StrCpy $5 "$(cuiStateAppNothing)"
    ${Else}
      StrCpy $5 "$(cuiKeepUsing)"
    ${EndIf}

    StrCpy $CUI_PBtn "retry"
    ${If} $0 == "disk-full"
      StrCpy $CUI_PCause "$(cuiCauseDiskFull)"
      ${If} $4 = 1
        StrCpy $CUI_PTodo "$(cuiDoDiskFullPassive)"
      ${ElseIf} $CUI_Mode == "update"
        StrCpy $CUI_PTodo "$(cuiDoDiskFullUpdate)"
      ${Else}
        StrCpy $CUI_PTodo "$(cuiDoDiskFullFixed)"
      ${EndIf}
      !insertmacro CUI_PKEPT 0
      StrCpy $CUI_PBtn "close"
      ${If} $2 = 1
        StrCpy $CUI_PBtn "open"
      ${EndIf}
    ${ElseIf} $0 == "no-write-permission"
      StrCpy $CUI_PCause "$(cuiCauseNoWrite)"
      ${If} $CUI_Mode == "first"
        StrCpy $CUI_PTodo "$(cuiDoNoWriteReinstall)"
      ${ElseIf} $4 = 1
        StrCpy $CUI_PTodo "$(cuiDoNoWritePassive)"
      ${ElseIf} $CUI_Mode == "update"
        StrCpy $CUI_PTodo "$(cuiDoNoWriteUpdate)"
      ${Else}
        StrCpy $CUI_PTodo "$(cuiDoNoWriteFixed)"
      ${EndIf}
      !insertmacro CUI_PKEPT 0
      StrCpy $CUI_PBtn "close"
      ${If} $2 = 1
        StrCpy $CUI_PBtn "open"
      ${EndIf}
    ${ElseIf} $0 == "file-locked"
      StrCpy $CUI_PCause "$(cuiCauseLocked)"
      StrCpy $CUI_PTodo "$(cuiDoCloseOther)"
      !insertmacro CUI_PKEPT 0
    ${ElseIf} $0 == "app-close-failed"
      StrCpy $CUI_PCause "$(cuiCauseAppClose)"
      StrCpy $CUI_PTodo "$(cuiDoCloseApp)"
      !insertmacro CUI_PKEPT 1
    ${ElseIf} $0 == "app-elevated"
      StrCpy $CUI_PCause "$(cuiCauseAppElevated)"
      StrCpy $CUI_PTodo "$(cuiDoCloseApp)"
      !insertmacro CUI_PKEPT 1
    ${ElseIf} $0 == "webview2-download-failed"
      StrCpy $CUI_PCause "$(cuiCauseWv2Get)"
      StrCpy $CUI_PTodo "$(cuiDoCheckInternet)"
      !insertmacro CUI_PKEPT 1
    ${ElseIf} $0 == "webview2-untrusted"
      StrCpy $CUI_PCause "$(cuiCauseWv2Untrusted)"
      StrCpy $CUI_PTodo "$(cuiDoCheckInternet)"
      !insertmacro CUI_PKEPT 1
    ${ElseIf} $0 == "webview2-install-failed"
      StrCpy $CUI_PCause "$(cuiCauseWv2Install)"
      StrCpy $CUI_PTodo "$(cuiDoReport)"
      StrCpy $CUI_PStateT $5
    ${ElseIf} $0 == "webview2-install-stopped"
      ; 사용자가 멈춘 결과: 옛 MSI 제거 거절과 같은 중립 화면([다시 시도] + [닫기], 보고 복사 없음)
      StrCpy $CUI_PCause "$(cuiCauseWv2Stopped)"
      ${If} $CUI_Mode == "update"
      ${OrIf} $PassiveMode = 1
        StrCpy $CUI_PTodo "$(cuiWv2StoppedBodyUpdate)"
      ${Else}
        StrCpy $CUI_PTodo "$(cuiWv2StoppedBody)"
      ${EndIf}
      StrCpy $CUI_PStateT $5
      StrCpy $CUI_PBtn "declined"
    ${ElseIf} $0 == "webview2-install-timeout"
      StrCpy $CUI_PCause "$(cuiCauseWv2Timeout)"
      StrCpy $CUI_PTodo "$(cuiDoCheckInternet)"
      StrCpy $CUI_PStateT $5
    ${ElseIf} $0 == "msi-uninstall-failed"
      StrCpy $CUI_PCause "$(cuiCauseMsi)"
      ReadRegStr $CUI_PTodo HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentBuildNumber"
      ${If} $CUI_PTodo >= 22000
        StrCpy $CUI_PTodo "$(cuiDoMsiWin11)"
      ${Else}
        StrCpy $CUI_PTodo "$(cuiDoMsiWin10)"
      ${EndIf}
      StrCpy $CUI_PStateT $3
      StrCpy $CUI_PBtn "close"
    ${ElseIf} $0 == "msi-busy"
      StrCpy $CUI_PCause "$(cuiCauseMsiBusy)"
      StrCpy $CUI_PTodo "$(cuiDoMsiBusy)"
      StrCpy $CUI_PStateT $3
    ${ElseIf} $0 == "msi-declined"
      ; 옛 MSI 제거 거절(플러그인 build_declined): 제목은 머리글, 본문 한 줄, [다시 시도] + [닫기]
      StrCpy $CUI_PCause "$(cuiMsiDeclinedBody)"
      StrCpy $CUI_PTodo ""
      StrCpy $CUI_PStateT ""
      StrCpy $CUI_PBtn "declined"
    ${Else}
      StrCpy $CUI_PCause "$(cuiCauseUnknown)"
      StrCpy $CUI_PTodo "$(cuiDoReport)"
      StrCpy $CUI_PStateT ""
      ${If} $CUI_Rb == "ok"
        !insertmacro CUI_PKEPT 0
      ${EndIf}
    ${EndIf}

    ${If} $2 = 1
    ${AndIf} $0 == "app-close-failed"
      StrCpy $CUI_PStateT "$(cuiKeepUsing)"
    ${ElseIf} $2 = 1
    ${AndIf} $0 == "app-elevated"
      StrCpy $CUI_PStateT "$(cuiKeepUsing)"
    ${EndIf}
    ${If} $1 = 1
      ; 되돌리기가 다 되지 않았다: 그 사실이 참인 지금 상태다
      ${If} $CUI_Mode == "first"
        StrCpy $CUI_PStateT "$(cuiStatePartialFirst)"
      ${Else}
        StrCpy $CUI_PStateT "$(cuiStatePartialFixed)"
      ${EndIf}
      ${If} $PassiveMode = 1
        ; 업데이트 창이 일부만 바꾼 채 멈추면 [앱 열기] 대신 [다시 시도], 할 일도 다시 시도와 맞는 문장
        StrCpy $CUI_PBtn "retry"
        ${If} $CUI_PTodo != "$(cuiDoCloseApp)"
        ${AndIf} $CUI_PTodo != "$(cuiDoCloseOther)"
        ${AndIf} $CUI_PTodo != "$(cuiDoCheckInternet)"
        ${AndIf} $CUI_PTodo != "$(cuiDoMsiBusy)"
          StrCpy $CUI_PTodo "$(cuiDoReport)"
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ; 업데이트 창(/R)은 닫을 때 지금 버전을 다시 연다(일부만 바뀜·사용자가 멈춤·앱을 닫지 못함은 제외)
    StrCpy $CUI_PReopen 0
    ${GetOptions} $CMDLINE "/R" $4
    ${IfNot} ${Errors}
    ${AndIf} $2 = 1
    ${AndIf} $1 <> 1
    ${AndIf} $0 != "webview2-install-stopped"
    ${AndIf} $0 != "app-close-failed"
    ${AndIf} $0 != "app-elevated"
      StrCpy $CUI_PReopen 1
      StrCpy $CUI_PStateT "$(cuiStateReopen)"
      ${If} $CUI_PBtn == "open"
        StrCpy $CUI_PBtn "close"
      ${EndIf}
    ${EndIf}
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  ; [다시 시도]: 같은 명령줄로 다시 실행한다(/D=는 맨 끝이어야 한다). 플러그인 화면·대체 경로가 함께 쓴다
  Function CUI.RetryExec
    StrCpy $1 ""
    ${If} $PassiveMode = 1
      StrCpy $1 " /P"
      ${If} $UpdateMode = 1
        StrCpy $1 "$1 /UPDATE"
      ${EndIf}
      ${GetOptions} $CMDLINE "/R" $2
      ${IfNot} ${Errors}
        StrCpy $1 "$1 /R"
      ${EndIf}
      ; 앱을 다시 열 때의 인자(결정 21 계약 /ARGS). 값은 따옴표로 감싸 넘긴다
      ${GetOptions} $CMDLINE "/ARGS" $2
      ${IfNot} ${Errors}
        StrCpy $1 '$1 /ARGS "$2"'
      ${EndIf}
    ${EndIf}
    ${If} $NoShortcutMode = 1
      StrCpy $1 "$1 /NS"
    ${EndIf}
    !ifdef CUI_TEST
      ; 시험: 흉내(/CUISIM)를 다시 띄운 프로세스에도 넘긴다(/CUISIM=…,retrykeep:1일 때만). 옛 MSI가 실제로 남아 있는
      ; 상황(msi:1602 흉내)을 [다시 시도] 뒤에도 이어 가야 'msi 단계를 다시 부른다'를 하네스가 볼 수 있다
      ; (app.md 구현 중 변경 140 (타)③). 실행 중에 덧붙인 값이 아니라 명령줄 원문을 넘긴다.
      ; 대체 경로는 플러그인을 못 불렀을 수 있어(cui::Opt) 넘기지 않는다
      ${GetOptions} $CMDLINE "/CUISIM=" $2
      ${IfNot} ${Errors}
      ${AndIf} $CUI_Plain <> 1
        cui::Opt "$2" "retrykeep"
        Pop $3
        ${If} $3 != ""
          StrCpy $1 "$1 /CUISIM=$2"
        ${EndIf}
      ${EndIf}
    !endif
    Exec '"$EXEPATH"$1 /CUIRETRY /CUISC=$CUI_Shortcut /CUILA=$CUI_Launch /D=$INSTDIR'
  FunctionEnd

  ; 업데이트 창(passive /R) 실패 뒤 닫을 때 지금 버전을 다시 연다(/R·/ARGS 계약). 열지는 실패 표가 정한다(Failure.reopen)
  Function CUI.Reopen
    ${IfNot} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
      Return
    ${EndIf}
    ${GetOptions} $CMDLINE "/ARGS" $2
    ${If} ${Errors}
      StrCpy $2 ""
    ${EndIf}
    Push "cui:none"
    nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "$2"
    Pop $1
    ${If} $1 != "cui:none"
      Pop $1
    ${EndIf}
  FunctionEnd

  Function CUI.ResultLeave
    ${If} $CUI_Plain = 1
      !insertmacro CUI_PLOG "plain-leave act=$CUI_PAct err=$CUI_Err"
      Call CUI.PlainExit
      ${If} $CUI_PAct == "retry"
        Call CUI.RetryExec
      ${ElseIf} $CUI_PAct == "open"
        Call CUI.Launch
        ${If} $0 != "ok"
          ; 조용히 닫지 않고 지금 상태 줄 자리에 사실과 할 일을 쓴다(플러그인 실패 화면 launchfail과 같은 문장)
          SendMessage $CUI_PState ${WM_SETTEXT} 0 "STR:$(cuiLaunchFailed)"
          StrCpy $CUI_PAct ""
          Abort
        ${EndIf}
      ${ElseIf} $CUI_PReopen = 1
        Call CUI.Reopen
      ${EndIf}
      Call CUI.Quit
    ${EndIf}
    cui::Get action
    Pop $0
    ; 이 화면의 종료 코드
    ${If} $CUI_Err == ""
      StrCpy $CUI_Exit 0
    ${ElseIf} $CUI_Err == "msi-declined"
      StrCpy $CUI_Exit 1602
    ${Else}
      cui::Get exit
      Pop $CUI_Exit
    ${EndIf}
    ${If} $0 == "launch"
      Call CUI.Launch
      ${If} $0 != "ok"
        ${If} $CUI_Err == ""
          cui::Show launchfail
        ${Else}
          ; 실패 화면의 [앱 열기]가 실패하면 조용히 닫지 않고 같은 실패 화면의 지금 상태 줄로 알린다
          cui::Set launchfail 1
          cui::Show failed
        ${EndIf}
        Pop $0
        Abort
      ${EndIf}
      Call CUI.Quit
    ${ElseIf} $0 == "retry"
      Call CUI.RetryExec
      Call CUI.Quit
    ${ElseIf} $0 == "close"
      ; 업데이트 창(passive /R)이 실패한 뒤 닫으면, 업데이트 때문에 닫았던 지금 버전을 다시 연다(/R·/ARGS 계약).
      ; 다시 열지는 플러그인 실패 표 한 곳이 정한다(Failure.reopen: passive·폴더 고정·/R. 일부만 바뀜·앱을 닫지 못함은 제외).
      ; 원인마다 다르게 하지 않고, 화면의 지금 상태 줄 '창을 닫으면 지금 버전이 다시 열려요.'가 미리 알린다
      ${If} $PassiveMode = 1
      ${AndIf} $CUI_Err != ""
        cui::Get reopen
        Pop $1
        ${If} $1 == "1"
          Call CUI.Reopen
        ${EndIf}
      ${EndIf}
      Call CUI.Quit
    ${Else}
      Abort
    ${EndIf}
  FunctionEnd

  ; ---------------------------------------------------------------- 제거기
  Function un.CUI.OnInit
    !insertmacro CUI_PROBE
    StrCpy $CUI_Err ""
    StrCpy $CUI_Rb "none"
    StrCpy $CUI_Exit 0
    StrCpy $CUI_Removed 0
    StrCpy $CUI_Retry 0
    StrCpy $CUI_Sim ""
    !ifdef CUI_TEST
      ${GetOptions} $CMDLINE "/CUISIM=" $CUI_Sim
      ${If} ${Errors}
        StrCpy $CUI_Sim ""
      ${EndIf}
    !endif
    !insertmacro CUI_SIM_PLAIN
    ${GetOptions} $CMDLINE "/CUIRETRY" $0
    ${IfNot} ${Errors}
      StrCpy $CUI_Retry 1
    ${EndIf}
    StrCpy $DeleteAppDataCheckboxState 0
    ${GetOptions} $CMDLINE "/CUIDATA=" $0
    ${IfNot} ${Errors}
      StrCpy $DeleteAppDataCheckboxState $0
    ${EndIf}
    ReadRegStr $CUI_Old SHCTX "${UNINSTKEY}" "DisplayVersion"
  FunctionEnd

  Function un.CUI.GUIInit
    ${If} ${Silent}
    ${OrIf} $PassiveMode = 1
    ${OrIf} $CUI_Plain = 1
      Return
    ${EndIf}
    Call un.CUI.Strings
    cui::Set product "${PRODUCTNAME}"
    cui::Set version "${VERSION}"
    cui::Set old "$CUI_Old"
    cui::Set mode "uninstall"
    cui::Set instdir "$INSTDIR"
    cui::Set data "$DeleteAppDataCheckboxState"
    cui::Set exes "${CUI_EXES}"
    !ifdef CUI_TEST
      ; 시험: 제거 확인의 앱 실행 재검사 주기(/CUISIM=recheck:<ms>, 설치 쪽과 같다)
      cui::Opt "$CUI_Sim" "recheck"
      Pop $0
      cui::Set sim.recheck "$0"
    !endif
    cui::Init uninstall
    Pop $0
    ${If} $0 != "ok"
      StrCpy $CUI_Plain 1
    ${EndIf}
  FunctionEnd

  Function un.onUninstSuccess
    ; 조용한 제거(/S)와 passive(/P) 모두 실패를 종료 코드로 알린다(passive만 0으로 끝나던 회귀)
    ${If} $CUI_Err != ""
      ${If} ${Silent}
      ${OrIf} $PassiveMode = 1
        Call un.CUI.SilentFail
      ${EndIf}
    ${EndIf}
  FunctionEnd

  Function un.onGUIEnd
    ${If} $CUI_Plain <> 1
    ${AndIf} $PassiveMode <> 1
      cui::Close
    ${EndIf}
  FunctionEnd

  ; 제거 확인(22·23)
  Function un.CUI.Confirm
    ${If} $PassiveMode = 1
    ${OrIf} $CUI_Retry = 1
      Abort
    ${EndIf}
    nsDialogs::Create 1018
    Pop $0
    ${If} $CUI_Plain = 1
      ; 대체 경로: 묻는 말은 대화상자 제목 자리(머리글)에 둔다('?'는 대화상자 제목에만, content.md. 본문 첫 줄에 있어
      ; 머리글이 비어 보였다, v15 리뷰 plain/first+un-confirm/header-empty)
      Call un.CUI.PlainTitle
      !insertmacro MUI_HEADER_TEXT "$(cuiUnQuestion)" " "
      ; 플러그인 제거 확인(ui.rs build_unconfirm)과 같은 내용(결정 5, spec §15.7 '흐름·문구 같다'): 지우는 것·남는 것 두 행,
      ; '앱 데이터도 지우기' 확인란(기본 끔)과 도움말. 켜면 두 행 값·도움말 끝·위험 단추 이름이 함께 바뀐다(un.CUI.PlainOnData).
      ; 예전 대체 경로는 확인란 하나뿐이고 [제거]가 기본 단추라 Enter 한 번이면 제거가 시작됐다(v20 리뷰
      ; plain/30-un-plain-confirm/default-destructive)
      ${NSD_CreateLabel} 0 0 70u 12u "$(cuiUnRemoves)"
      Pop $0
      ${NSD_CreateLabel} 72u 0 -72u 12u "$(cuiUnRemovesValue)"
      Pop $CUI_PRemV
      ${NSD_CreateLabel} 0 16u 70u 12u "$(cuiUnKeeps)"
      Pop $0
      ${NSD_CreateLabel} 72u 16u -72u 12u "$(cuiUnKeepsValue)"
      Pop $CUI_PKeepV
      ${NSD_CreateCheckbox} 0 36u 100% 12u "$(cuiUnDataSwitch)"
      Pop $CUI_Removed
      ${NSD_CreateLabel} 12u 50u -12u 24u "$(cuiUnDataHelp)"
      Pop $CUI_PHelp
      ${NSD_OnClick} $CUI_Removed un.CUI.PlainOnData
      ; 단추: 왼쪽 [제거](IDOK, 실행) · 오른쪽 [그대로 두기](IDCANCEL, 안전, 결정 39). 기본 단추·첫 포커스·Enter는 안전한
      ; [그대로 두기](결정 5: ContentDialog DefaultButton처럼 자리와 분리). DM_SETDEFID로 확인란에 포커스가 있을 때의 Enter도
      ; [그대로 두기]로 가고, WM_NEXTDLGCTL로 첫 포커스를 옮긴다(CUI.PlainPage와 같은 방법)
      GetDlgItem $1 $HWNDPARENT 1
      SendMessage $1 ${WM_SETTEXT} 0 "STR:$(cuiUnRemove)"
      GetDlgItem $2 $HWNDPARENT 2
      SendMessage $2 ${WM_SETTEXT} 0 "STR:$(cuiKeep)"
      SendMessage $HWNDPARENT ${DM_SETDEFID} 2 0
      SendMessage $HWNDPARENT ${WM_NEXTDLGCTL} $2 1
      ; /CUIDATA=1로 다시 띄운 확인(플러그인 `data`와 같은 시작 값)이면 켠 상태의 글로 시작한다
      ${If} $DeleteAppDataCheckboxState = 1
        ${NSD_Check} $CUI_Removed
        Push $CUI_Removed
        Call un.CUI.PlainOnData
      ${EndIf}
      Call un.CUI.PlainFont
      ; 글꼴을 바꾼 뒤에 재야 실제로 그릴 글 폭이다
      Call un.CUI.PlainFitOk
    ${Else}
      cui::Show unconfirm
      Pop $1
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  ; 대체 경로 제거 확인의 확인란: 플러그인(ui.rs build_unconfirm·data_help)과 같은 표로 두 행 값·도움말·위험 단추 이름을 바꾼다
  Function un.CUI.PlainOnData
    Pop $0
    ${NSD_GetState} $0 $0
    GetDlgItem $1 $HWNDPARENT 1
    ${If} $0 = ${BST_CHECKED}
      ${NSD_SetText} $CUI_PRemV "$(cuiUnRemovesValueData)"
      ${NSD_SetText} $CUI_PKeepV "$(cuiUnKeepsValueData)"
      ${NSD_SetText} $CUI_PHelp "$(cuiUnDataHelp)$(cuiUnDataHelpOn)"
      SendMessage $1 ${WM_SETTEXT} 0 "STR:$(cuiUnRemoveData)"
    ${Else}
      ${NSD_SetText} $CUI_PRemV "$(cuiUnRemovesValue)"
      ${NSD_SetText} $CUI_PKeepV "$(cuiUnKeepsValue)"
      ${NSD_SetText} $CUI_PHelp "$(cuiUnDataHelp)"
      SendMessage $1 ${WM_SETTEXT} 0 "STR:$(cuiUnRemove)"
    ${EndIf}
  FunctionEnd

  ; 대체 경로 제거 확인의 위험 단추(IDOK) 폭. 확인란을 켜면 이름이 [제거하고 데이터 지우기]로 길어지는데 표준 단추 폭
  ; (100%에서 약 85px)에는 양 끝이 잘렸다(v21 리뷰 plain/30-un-plain-confirm/*-label-clipped, 결정 5: 바뀐 이름이 읽혀야 한다).
  ; 두 이름 중 긴 쪽을 단추 자신의 글꼴로 재어(DrawText DT_CALCRECT|DT_SINGLELINE, 단추가 그릴 때와 같은 글꼴 연결) 표준 폭보다
  ; 크면 오른쪽 끝을 둔 채 왼쪽으로 넓힌다([그대로 두기]와의 간격 유지, 왼쪽은 첫 페이지라 [뒤로]가 없는 빈자리). 켜고 끌 때
  ; 단추가 움직이지 않게 처음 한 번만 정한다(Windows 앱 지침 Buttons: 글이 바뀌는 단추는 크기를 미리 생각한다).
  ; 안쪽 여백은 단추 높이만큼(양쪽 반씩): 표준 폭의 [그대로 두기]가 그 정도다. 원래 자리는 ConfirmLeave가 되돌린다
  Function un.CUI.PlainFitOk
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    Push $5
    Push $6
    Push $7
    Push $8
    Push $9
    GetDlgItem $0 $HWNDPARENT 1
    System::Call '*(i 0, i 0, i 0, i 0) p .r1'
    System::Call 'user32::GetWindowRect(p r0, p r1)'
    System::Call 'user32::MapWindowPoints(p 0, p $HWNDPARENT, p r1, i 2)'
    System::Call '*$1(i .r2, i .r3, i .r4, i .r5)'
    IntOp $4 $4 - $2
    IntOp $5 $5 - $3
    SendMessage $0 ${WM_GETFONT} 0 0 $6
    System::Call 'user32::GetDC(p r0) p .r7'
    System::Call 'gdi32::SelectObject(p r7, p r6) p .r6'
    StrCpy $8 "$(cuiUnRemoveData)"
    System::Call '*$1(i 0, i 0, i 0, i 0)'
    System::Call 'user32::DrawTextW(p r7, w r8, i -1, p r1, i 0x420)'
    System::Call '*$1(i .r8, i .r8, i .r9, i .r8)'
    System::Call 'gdi32::SelectObject(p r7, p r6)'
    System::Call 'user32::ReleaseDC(p r0, p r7)'
    System::Free $1
    IntOp $9 $9 + $5
    ${If} $9 > $4
      StrCpy $CUI_POkX $2
      StrCpy $CUI_POkY $3
      StrCpy $CUI_POkW $4
      StrCpy $CUI_POkH $5
      IntOp $8 $2 + $4
      IntOp $8 $8 - $9
      ; SWP_NOZORDER | SWP_NOACTIVATE
      System::Call 'user32::SetWindowPos(p r0, p 0, i r8, i r3, i r9, i r5, i 0x14)'
    ${EndIf}
    Pop $9
    Pop $8
    Pop $7
    Pop $6
    Pop $5
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  Function un.CUI.ConfirmLeave
    ${If} $CUI_Plain = 1
      ${NSD_GetState} $CUI_Removed $DeleteAppDataCheckboxState
      StrCpy $CUI_Removed 0
      ; 넓힌 IDOK를 표준 자리로 되돌린다(다음 결과 페이지의 [닫기]가 같은 단추다)
      ${If} $CUI_POkW != ""
        GetDlgItem $0 $HWNDPARENT 1
        System::Call 'user32::SetWindowPos(p r0, p 0, i $CUI_POkX, i $CUI_POkY, i $CUI_POkW, i $CUI_POkH, i 0x14)'
        StrCpy $CUI_POkW ""
      ${EndIf}
      ; 다음 페이지(MUI 진행·결과)의 기본 단추를 NSIS 기본(IDOK)으로 되돌린다
      SendMessage $HWNDPARENT ${DM_SETDEFID} 1 0
      Return
    ${EndIf}
    cui::Get action
    Pop $0
    ${If} $0 == "cancel"
      StrCpy $CUI_Exit 1602
      Call un.CUI.Quit
    ${ElseIf} $0 == "uninstall"
      cui::Get data
      Pop $DeleteAppDataCheckboxState
    ${Else}
      Abort
    ${EndIf}
  FunctionEnd

  Function un.CUI.InstShow
    SetDetailsPrint none
    ${If} ${Silent}
      Return
    ${EndIf}
    ${If} $PassiveMode = 1
    ${OrIf} $CUI_Plain = 1
      ; MUI 표준 진행 페이지: 이 단계에서 쓸 수 없는 [뒤로]·[다음]을 숨긴다([취소]는 NSIS가 막아 둔 채 남긴다).
      ; 다음 결과 페이지(CUI.PlainPage)가 [닫기]를 다시 보인다(v14 리뷰 plain/progress+failed/standard-button-text)
      Call un.CUI.PlainTitle
      GetDlgItem $0 $HWNDPARENT 3
      ShowWindow $0 ${SW_HIDE}
      GetDlgItem $0 $HWNDPARENT 1
      ShowWindow $0 ${SW_HIDE}
      Call un.CUI.PlainFont
      Return
    ${EndIf}
    StrCpy $1 ""
    cui::AppState "$INSTDIR" "${CUI_EXES}"
    Pop $0
    ${If} $0 != "none"
      StrCpy $1 "close-app:2|"
    ${EndIf}
    StrCpy $1 "$1un-files:70|un-shortcut:5|"
    ${If} $DeleteAppDataCheckboxState = 1
      StrCpy $1 "$1un-data:18|"
    ${EndIf}
    StrCpy $1 "$1finish:5"
    cui::Plan "$1"
    cui::Show progress
    Pop $0
  FunctionEnd

  ; 제거 결과(25·26)
  Function un.CUI.Result
    ${If} ${Silent}
    ${OrIf} $PassiveMode = 1
      Abort
    ${EndIf}
    ${If} $CUI_Plain = 1
      !insertmacro CUI_PLOG "un-plain-result err=$CUI_Err"
      ${If} $CUI_Err == ""
        Abort
      ${EndIf}
      ; 플러그인 화면과 같은 제목·원인·할 일·지금 상태·단추(un.CUI.PlainFailure)
      Call un.CUI.PlainFailure
      !insertmacro MUI_HEADER_TEXT "$(cuiUnFailed)" " "
      Call un.CUI.PlainPage
      Return
    ${EndIf}
    ${If} $CUI_Removed = 1
      StrCpy $CUI_Rb "partial"
    ${EndIf}
    Call un.CUI.SetResult
    nsDialogs::Create 1018
    Pop $0
    ${If} $CUI_Err == ""
      cui::Show undone
    ${Else}
      cui::Show failed
    ${EndIf}
    Pop $0
    nsDialogs::Show
  FunctionEnd

  ; 제거 단계만 다시: 확인 화면을 건너뛰고 같은 선택으로 다시 실행한다(플러그인 화면·대체 경로가 함께 쓴다)
  Function un.CUI.RetryExec
    Exec '"$EXEPATH" /CUIRETRY /CUIDATA=$DeleteAppDataCheckboxState _?=$INSTDIR'
  FunctionEnd

  ; 대체 경로 제거 실패 표(플러그인 failure_for의 제거 갈래를 그대로 옮겼다. 한쪽만 고치지 않는다)
  Function un.CUI.PlainFailure
    Push $0
    StrCpy $CUI_PBtn "retry"
    StrCpy $CUI_PReopen 0
    StrCpy $0 $CUI_Err
    ${If} $0 == "app-close-failed"
      StrCpy $CUI_PCause "$(cuiCauseAppClose)"
      StrCpy $CUI_PTodo "$(cuiDoCloseApp)"
      StrCpy $CUI_PStateT "$(cuiStateAppKept)"
    ${ElseIf} $0 == "app-elevated"
      StrCpy $CUI_PCause "$(cuiCauseAppElevated)"
      StrCpy $CUI_PTodo "$(cuiDoCloseApp)"
      StrCpy $CUI_PStateT "$(cuiStateAppKept)"
    ${ElseIf} $0 == "file-locked"
      StrCpy $CUI_PCause "$(cuiCauseLocked)"
      StrCpy $CUI_PTodo "$(cuiDoCloseOther)"
      ${If} $CUI_Removed = 1
        StrCpy $CUI_PStateT "$(cuiStatePartial)"
      ${Else}
        StrCpy $CUI_PStateT "$(cuiStateAppKept)"
      ${EndIf}
    ${Else}
      StrCpy $CUI_PCause "$(cuiCauseUnknown)"
      StrCpy $CUI_PTodo "$(cuiDoReport)"
      StrCpy $CUI_PStateT ""
      ${If} $CUI_Removed = 1
        StrCpy $CUI_PStateT "$(cuiStatePartial)"
      ${EndIf}
    ${EndIf}
    Pop $0
  FunctionEnd

  Function un.CUI.ResultLeave
    ${If} $CUI_Err == ""
      StrCpy $CUI_Exit 0
    ${ElseIf} $CUI_Plain = 1
      Call un.CUI.PlainExit
    ${Else}
      cui::Get exit
      Pop $CUI_Exit
    ${EndIf}
    ${If} $CUI_Plain = 1
      !insertmacro CUI_PLOG "un-plain-leave act=$CUI_PAct err=$CUI_Err"
      ${If} $CUI_PAct == "retry"
        Call un.CUI.RetryExec
      ${EndIf}
      Call un.CUI.Quit
    ${EndIf}
    cui::Get action
    Pop $0
    ${If} $0 == "retry"
      Call un.CUI.RetryExec
      Call un.CUI.Quit
    ${ElseIf} $0 == "close"
      Call un.CUI.Quit
    ${Else}
      Abort
    ${EndIf}
  FunctionEnd
!macroend

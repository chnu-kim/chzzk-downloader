; Windows 설치·제거 화면(시안 C: 위 어두운 면 + 앱 아이콘, 아래 큰 [설치] 하나).
;
; installer.nsi(tauri-cli 2.12.4 기본 템플릿 사본)가 맨 위에서 이 파일을 !include 하고(installerHooks 자리),
; 모든 변수·언어가 선언된 뒤에 !insertmacro CUI_DEFINE 으로 함수·문구를 넣는다.
;
; 지키는 것
; - 업데이트(/P passive)·조용한 설치(/S)에서는 아무것도 바꾸지 않는다: 앱 안 업데이트 창은 예전 그대로다.
; - NSIS 3 기본 플러그인(System·nsDialogs)만 쓴다. 겹치는 형제 컨트롤은 그리는 순서가 일정하지 않아
;   색 면을 겹치지 않는 조각으로 채운다.
; - Windows 10·11 둘 다: 제목 표시줄은 다크 모드 속성(10 20H1+·11 = 20, 10 1809~1909 = 19)으로 어둡게,
;   Windows 11은 캡션 색(35)으로 면과 같은 색까지 맞춘다. 실패해도 밝은 제목 표시줄로 동작은 같다.
; - 좌표는 96dpi 기준 픽셀이고 창 DPI로 늘린다(템플릿이 PerMonitorV2).

!include nsDialogs.nsh
!include LogicLib.nsh
!include WinMessages.nsh
!define /ifndef DM_SETDEFID 0x401

; 96dpi 기준 창 안쪽 크기와 위 면 배치
!define CUI_W 500
!define CUI_H 348
!define CUI_BAND_H 196
!define CUI_ICON 72
!define CUI_ICON_X 214 ; (500 - 72) / 2
!define CUI_ICON_Y 32
!define CUI_DARK 1F1F1F
!define CUI_DARK_COLORREF 0x001F1F1F
!define CUI_INK 1B1B1B
!define CUI_MUTED_ON_DARK B8B8B8
!define CUI_ACCENT 0067DF
!define CUI_ACCENT_INK 085DC7
!define CUI_DANGER_INK BE2323
!define CUI_QUIET F0F0F0

; MUI가 .onGUIInit·un.onGUIInit 안에서 부른다
!define MUI_CUSTOMFUNCTION_GUIINIT CUI.GUIInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.CUI.GUIInit

!macro CUI_PX out v
  IntOp ${out} ${v} * $CUI_Scale
  IntOp ${out} ${out} / 100
!macroend

; 글꼴 하나를 만들어 스택에 남긴다(높이는 96dpi 기준 px)
!macro CUI_FONT size weight
  Push $9
  IntOp $9 ${size} * $CUI_Scale
  IntOp $9 $9 / 100
  IntOp $9 0 - $9
  System::Call 'gdi32::CreateFont(i r9, i 0, i 0, i 0, i ${weight}, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, t "Segoe UI")p.r9'
  Exch $9
!macroend

!macro CUI_SETFONT hwnd size weight
  !insertmacro CUI_FONT ${size} ${weight}
  Exch $9
  SendMessage ${hwnd} ${WM_SETFONT} $9 1
  Pop $9
!macroend

; 정적 컨트롤 하나(부모 아무나). 결과 HWND는 $R5. 글자색·바탕색 둘 다 준다
; 크기는 끝 모서리를 따로 반올림해 뺀다(125% 등에서 위치·크기를 따로 내림하면 이웃 색 조각 사이에 1px 틈이 생긴다)
!macro CUI_STATIC parent x y w h style fg bg text
  !insertmacro CUI_PX $R1 ${x}
  !insertmacro CUI_PX $R2 ${y}
  IntOp $R3 ${x} + ${w}
  !insertmacro CUI_PX $R3 $R3
  IntOp $R3 $R3 - $R1
  IntOp $R4 ${y} + ${h}
  !insertmacro CUI_PX $R4 $R4
  IntOp $R4 $R4 - $R2
  System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "${text}", i ${style}, i R1, i R2, i R3, i R4, p ${parent}, p 0, p 0, p 0)p.R5'
  SetCtlColors $R5 ${fg} ${bg}
!macroend

!define CUI_SS_CHILD 0x50000000      ; WS_CHILD|WS_VISIBLE, SS_LEFT
!define CUI_SS_CENTER 0x50000001
!define CUI_SS_ICON 0x50000003
!define CUI_SS_BUTTON 0x50000301     ; SS_CENTER|SS_NOTIFY(0x100)|SS_CENTERIMAGE(0x200)

; 둥근 모서리 region(정적 컨트롤 버튼)
!macro CUI_ROUND hwnd w h r
  !insertmacro CUI_PX $R3 ${w}
  !insertmacro CUI_PX $R4 ${h}
  !insertmacro CUI_PX $R6 ${r}
  IntOp $R3 $R3 + 1
  IntOp $R4 $R4 + 1
  System::Call 'gdi32::CreateRoundRectRgn(i 0, i 0, i R3, i R4, i R6, i R6)p.R7'
  System::Call 'user32::SetWindowRgn(p ${hwnd}, p R7, i 1)'
!macroend

!macro CUI_HIDE_ITEM parent id
  GetDlgItem $2 ${parent} ${id}
  ShowWindow $2 ${SW_HIDE}
!macroend

!macro CUI_DEFINE_FOR un
  ; 창 틀: 제목 표시줄 색, 크기, 표준 버튼·머리 숨기기
  Function ${un}CUI.GUIInit
    ${If} $PassiveMode = 1
    ${OrIf} ${Silent}
      Return
    ${EndIf}
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)i.r0'
    ${If} $0 <> 0
      System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 19, *i 1, i 4)'
    ${EndIf}
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i ${CUI_DARK_COLORREF}, i 4)'

    Call ${un}CUI.UpdateScale
    System::Call 'user32::GetDpiForWindow(p $HWNDPARENT)i.r0'
    ${If} $0 < 96
      StrCpy $0 96
    ${EndIf}

    ; 최대화 단추 없애기
    System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -16)i.r1'
    IntOp $1 $1 & 0xFFFEFFFF
    System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i r1)'
    System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -20)i.r2'

    ; 안쪽 크기 → 창 크기
    !insertmacro CUI_PX $3 ${CUI_W}
    !insertmacro CUI_PX $4 ${CUI_H}
    System::Call '*(i 0, i 0, i r3, i r4)p.r5'
    System::Call 'user32::AdjustWindowRectExForDpi(p r5, i r1, i 0, i r2, i r0)'
    System::Call '*$5(i.r6, i.r7, i.r8, i.r9)'
    System::Free $5
    IntOp $8 $8 - $6
    IntOp $9 $9 - $7
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i 0, i 0, i r8, i r9, i 0x36)'
    GetDlgItem $0 $HWNDPARENT 1018
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r3, i r4, i 0x14)'
    Call ${un}CUI.HideFrame
    SetCtlColors $HWNDPARENT "" FFFFFF
    ; 배치는 화면을 만들 때의 배율로 한 번 계산한다. 배율이 다른 모니터로 옮기거나 배율이 바뀌어도 Windows가
    ; 창·컨트롤 일부만 다시 키우지 않게 자동 조정을 끈다(Windows 10 1803+, 없으면 호출만 실패한다)
    System::Call 'user32::SetDialogDpiChangeBehavior(p $HWNDPARENT, i 1, i 1)'
  FunctionEnd

  ; 창 DPI로 배율(%)을 구한다. 화면을 만들 때마다 부른다(다른 배율 모니터로 옮겼을 수 있다)
  Function ${un}CUI.UpdateScale
    Push $0
    System::Call 'user32::GetDpiForWindow(p $HWNDPARENT)i.r0'
    ${If} $0 < 96
      StrCpy $0 96
    ${EndIf}
    IntOp $CUI_Scale $0 * 100
    IntOp $CUI_Scale $CUI_Scale / 96
    Pop $0
  FunctionEnd

  ; MUI 머리·구분선·브랜딩·표준 단추를 숨긴다(페이지가 바뀔 때 MUI가 다시 보이게 하므로 페이지마다 부른다).
  ; 숨긴 [다음](1)은 기본 단추로 남아 Enter가 그대로 동작한다
  Function ${un}CUI.HideFrame
    Push $1
    ; 안쪽 대화상자(페이지마다 새로 생긴다)도 DPI 자동 조정을 끈다(GUIInit 주석)
    FindWindow $1 "#32770" "" $HWNDPARENT
    ${If} $1 <> 0
      System::Call 'user32::SetDialogDpiChangeBehavior(p r1, i 1, i 1)'
    ${EndIf}
    StrCpy $1 0
    ${Do}
      System::Call 'user32::FindWindowEx(p $HWNDPARENT, p r1, w "Static", p 0)p.r1'
      ${If} $1 = 0
        ${Break}
      ${EndIf}
      ShowWindow $1 ${SW_HIDE}
    ${Loop}
    ${Do}
      System::Call 'user32::FindWindowEx(p $HWNDPARENT, p r1, w "Button", p 0)p.r1'
      ${If} $1 = 0
        ${Break}
      ${EndIf}
      ShowWindow $1 ${SW_HIDE}
    ${Loop}
    Pop $1
  FunctionEnd

  ; 위 어두운 면(아이콘·이름·버전). parent 아래에 겹치지 않는 조각으로 채운다
  Function ${un}CUI.Band
    Exch $0 ; parent
    Push $R1
    Push $R2
    Push $R3
    Push $R4
    Push $R5
    !insertmacro CUI_STATIC $0 0 0 ${CUI_W} ${CUI_ICON_Y} ${CUI_SS_CHILD} ${CUI_DARK} ${CUI_DARK} ""
    !insertmacro CUI_STATIC $0 0 ${CUI_ICON_Y} ${CUI_ICON_X} ${CUI_ICON} ${CUI_SS_CHILD} ${CUI_DARK} ${CUI_DARK} ""
    !insertmacro CUI_STATIC $0 286 ${CUI_ICON_Y} 214 ${CUI_ICON} ${CUI_SS_CHILD} ${CUI_DARK} ${CUI_DARK} ""
    !insertmacro CUI_STATIC $0 0 104 ${CUI_W} 12 ${CUI_SS_CHILD} ${CUI_DARK} ${CUI_DARK} ""
    !insertmacro CUI_STATIC $0 0 146 ${CUI_W} 2 ${CUI_SS_CHILD} ${CUI_DARK} ${CUI_DARK} ""
    !insertmacro CUI_STATIC $0 0 170 ${CUI_W} 26 ${CUI_SS_CHILD} ${CUI_DARK} ${CUI_DARK} ""

    !insertmacro CUI_STATIC $0 ${CUI_ICON_X} ${CUI_ICON_Y} ${CUI_ICON} ${CUI_ICON} ${CUI_SS_ICON} ${CUI_DARK} ${CUI_DARK} ""
    !insertmacro CUI_PX $R3 ${CUI_ICON}
    File /oname=$PLUGINSDIR\cui-app.ico "${INSTALLERICON}"
    System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\cui-app.ico", i 1, i R3, i R3, i 0x10)p.R1'
    SendMessage $R5 ${STM_SETICON} $R1 0

    !insertmacro CUI_STATIC $0 0 116 ${CUI_W} 30 ${CUI_SS_CENTER} FFFFFF ${CUI_DARK} "${PRODUCTNAME}"
    !insertmacro CUI_SETFONT $R5 20 600
    !insertmacro CUI_STATIC $0 0 148 ${CUI_W} 22 ${CUI_SS_CENTER} ${CUI_MUTED_ON_DARK} ${CUI_DARK} "$(cuiVersionLine)"
    !insertmacro CUI_SETFONT $R5 13 400
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Pop $0
  FunctionEnd

  ; 진행 화면(instfiles): 표준 컨트롤을 숨기고 같은 면 + 상태 글자 + 납작한 막대
  Function ${un}CUI.InstShow
    ${If} $PassiveMode = 1
    ${OrIf} ${Silent}
      Return
    ${EndIf}
    Call ${un}CUI.UpdateScale
    Call ${un}CUI.HideFrame
    FindWindow $0 "#32770" "" $HWNDPARENT
    !insertmacro CUI_PX $1 ${CUI_W}
    !insertmacro CUI_PX $2 ${CUI_H}
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r1, i r2, i 0x14)'
    SetCtlColors $0 "" FFFFFF
    ; 1006 상태 글자, 1031 아이콘, 1016 자세히 목록, 1027 [자세히 보기]
    !insertmacro CUI_HIDE_ITEM $0 1006
    !insertmacro CUI_HIDE_ITEM $0 1031
    !insertmacro CUI_HIDE_ITEM $0 1016
    !insertmacro CUI_HIDE_ITEM $0 1027

    Push $0
    Call ${un}CUI.Band

    !if "${un}" == "un."
      !insertmacro CUI_STATIC $0 40 236 420 22 ${CUI_SS_CHILD} ${CUI_INK} FFFFFF "$(cuiUnWorking)"
    !else
      !insertmacro CUI_STATIC $0 40 236 420 22 ${CUI_SS_CHILD} ${CUI_INK} FFFFFF "$(cuiWorking)"
    !endif
    StrCpy $CUI_Status $R5
    !insertmacro CUI_SETFONT $R5 14 400

    GetDlgItem $1 $0 1004
    !insertmacro CUI_PX $2 40
    !insertmacro CUI_PX $3 266
    !insertmacro CUI_PX $4 420
    !insertmacro CUI_PX $5 6
    System::Call 'user32::SetWindowPos(p r1, p 0, i r2, i r3, i r4, i r5, i 0x14)'
    ; 테마를 끄면 PBM_SETBARCOLOR·PBM_SETBKCOLOR가 먹는다. 테두리(WS_BORDER·WS_EX_STATICEDGE·WS_EX_CLIENTEDGE)도 뗀다
    System::Call 'uxtheme::SetWindowTheme(p r1, w "", w "")'
    System::Call 'user32::GetWindowLong(p r1, i -20)i.r2'
    IntOp $2 $2 & 0xFFFDFDFF
    System::Call 'user32::SetWindowLong(p r1, i -20, i r2)'
    System::Call 'user32::GetWindowLong(p r1, i -16)i.r2'
    IntOp $2 $2 & 0xFF7FFFFF
    System::Call 'user32::SetWindowLong(p r1, i -16, i r2)'
    System::Call 'user32::SetWindowPos(p r1, p 0, i 0, i 0, i 0, i 0, i 0x37)'
    SendMessage $1 0x409 0 0x00DF6700  ; PBM_SETBARCOLOR (0x00BBGGRR) = CUI_ACCENT
    SendMessage $1 0x2001 0 0x00E8E8E8 ; PBM_SETBKCOLOR
  FunctionEnd

  ; 진행 화면 leave: 설치가 끝나면(성공·중단 모두) NSIS가 바로 부른다. IfAbort는 여기서만 쓸 수 있다.
  ; 중단이면 상태를 실패로 바꾸고, NSIS가 남긴 이유(1006)를 아래에 보이고, [닫기]를 둔다
  Function ${un}CUI.InstLeave
    ${If} $PassiveMode = 1
    ${OrIf} ${Silent}
    ${OrIf} $CUI_Status == ""
      Return
    ${EndIf}
    IfAbort 0 cui_done
    !if "${un}" == "un."
      SendMessage $CUI_Status ${WM_SETTEXT} 0 "STR:$(cuiUnFailed)"
    !else
      SendMessage $CUI_Status ${WM_SETTEXT} 0 "STR:$(cuiFailed)"
    !endif
    !insertmacro CUI_SETFONT $CUI_Status 14 600
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $1 $0 1004
    ShowWindow $1 ${SW_HIDE}
    ; 이유 한 줄(기본 템플릿·NSIS 문구). 길면 줄바꿈된다
    GetDlgItem $1 $0 1006
    !insertmacro CUI_PX $2 40
    !insertmacro CUI_PX $3 258
    !insertmacro CUI_PX $4 420
    !insertmacro CUI_PX $5 34
    System::Call 'user32::SetWindowPos(p r1, p 0, i r2, i r3, i r4, i r5, i 0x54)'
    SetCtlColors $1 5D5D5D FFFFFF
    !insertmacro CUI_SETFONT $1 12 400
    ; [닫기]: 주 창에 ID 2(IDCANCEL)인 납작한 단추를 둔다. 클릭(STN_CLICKED = 0)이 BN_CLICKED와 같은
    ; WM_COMMAND로 NSIS 주 창에 가서 중단 뒤 [취소]처럼 창을 닫는다.
    ; - 안쪽 대화상자가 창 전체를 덮고 위에 그리므로 아래 띠만큼 줄인다
    ; - z 순서 맨 아래에 두어 NSIS의 GetDlgItem(2)가 진짜 [취소]를 먼저 찾게 한다(아니면 글자를 "취소"로 덮는다)
    !insertmacro CUI_PX $2 ${CUI_W}
    !insertmacro CUI_PX $3 294
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i r2, i r3, i 0x16)'
    !insertmacro CUI_PX $R1 356
    !insertmacro CUI_PX $R2 300
    !insertmacro CUI_PX $R3 104
    !insertmacro CUI_PX $R4 36
    System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "$(cuiClose)", i ${CUI_SS_BUTTON}, i R1, i R2, i R3, i R4, p $HWNDPARENT, p 2, p 0, p 0)p.R5'
    SetCtlColors $R5 FFFFFF ${CUI_ACCENT}
    !insertmacro CUI_SETFONT $R5 14 400
    !insertmacro CUI_ROUND $R5 104 36 8
    System::Call 'user32::SetWindowPos(p R5, p 1, i 0, i 0, i 0, i 0, i 0x53)'
    ; 중단 뒤 NSIS가 leave 다음에 [< 뒤로](3)를 다시 보이게 해서 숨겨도 줄인 띠에 드러난다. 창 밖으로 옮긴다
    GetDlgItem $1 $HWNDPARENT 3
    System::Call 'user32::SetWindowPos(p r1, p 0, i -10000, i -10000, i 0, i 0, i 0x15)'
    SendMessage $HWNDPARENT ${DM_SETDEFID} 2 0
    cui_done:
  FunctionEnd
!macroend

; 함수·변수·문구. installer.nsi가 언어 파일을 넣은 뒤 부른다(Var·LANG_KOREAN이 그 뒤에야 있다)
!macro CUI_DEFINE
  Var CUI_Scale
  Var CUI_Status
  Var CUI_LocLabel
  Var CUI_DeleteData
  Var CUI_CancelBtn

  !insertmacro CUI_DEFINE_FOR ""
  !insertmacro CUI_DEFINE_FOR "un."

  ; ---- 설치 첫 화면 ----
  Function CUI.Welcome
    ${If} $PassiveMode = 1
    ${OrIf} ${Silent}
      Abort
    ${EndIf}
    Call CUI.UpdateScale
    nsDialogs::Create 1018
    Pop $0
    SetCtlColors $0 "" FFFFFF
    Call CUI.HideFrame
    Push $0
    Call CUI.Band

    ; 이미 깔려 있으면 단추 글자로 알린다(같은 버전 = 다시 설치, 더 낮은 버전 = 업데이트, 더 높은 버전 = 그대로 설치)
    StrCpy $1 "$(cuiInstall)"
    ReadRegStr $2 SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${If} $2 != ""
      nsis_tauri_utils::SemverCompare "${VERSION}" $2
      Pop $3
      ${If} $3 = 0
        StrCpy $1 "$(cuiReinstall)"
      ${ElseIf} $3 = 1
        StrCpy $1 "$(cuiUpdate)"
      ${EndIf}
    ${EndIf}

    !insertmacro CUI_PX $R1 130
    !insertmacro CUI_PX $R2 232
    !insertmacro CUI_PX $R3 240
    !insertmacro CUI_PX $R4 44
    ${NSD_CreateLabel} $R1 $R2 $R3 $R4 "$1"
    Pop $R5
    ${NSD_AddStyle} $R5 ${SS_CENTER}|${SS_NOTIFY}|0x200
    SetCtlColors $R5 FFFFFF ${CUI_ACCENT}
    !insertmacro CUI_SETFONT $R5 16 600
    ${NSD_OnClick} $R5 CUI.Next
    ; 큰 단추는 정적 컨트롤이라 포커스를 받지 못한다. 처음 포커스와 Enter는 숨긴 [다음](1)이 받으므로
    ; 화면 읽기 프로그램이 읽는 그 단추 이름을 큰 단추 글자와 맞춘다
    GetDlgItem $R6 $HWNDPARENT 1
    SendMessage $R6 ${WM_SETTEXT} 0 "STR:$1"
    !insertmacro CUI_ROUND $R5 240 44 12

    ; 위치 바꾸기는 처음 설치에만 둔다. 이미 깔린 뒤 다른 곳에 깔면 옛 사본이 남는다
    ; (기본 템플릿의 "먼저 제거" 선택 페이지를 건너뛰므로, 업데이터처럼 그 자리에 덮어 설치한다)
    ${If} $2 != ""
      Goto cui_welcome_show
    ${EndIf}
    !insertmacro CUI_PX $R1 190
    !insertmacro CUI_PX $R2 288
    !insertmacro CUI_PX $R3 120
    !insertmacro CUI_PX $R4 22
    ${NSD_CreateLink} $R1 $R2 $R3 $R4 "$(cuiChangeLocation)"
    Pop $R5
    SetCtlColors $R5 ${CUI_ACCENT_INK} FFFFFF
    !insertmacro CUI_SETFONT $R5 13 400
    ${NSD_OnClick} $R5 CUI.PickLocation
    StrCpy $CUI_LocLabel $R5

    ; 바꾼 위치는 링크 아래에 보인다
    !insertmacro CUI_PX $R1 40
    !insertmacro CUI_PX $R2 312
    !insertmacro CUI_PX $R3 420
    !insertmacro CUI_PX $R4 20
    ${NSD_CreateLabel} $R1 $R2 $R3 $R4 ""
    Pop $R5
    ${NSD_AddStyle} $R5 ${SS_CENTER}|0x4000 ; SS_PATHELLIPSIS
    SetCtlColors $R5 5D5D5D FFFFFF
    !insertmacro CUI_SETFONT $R5 12 400
    nsDialogs::SetUserData $CUI_LocLabel $R5
    cui_welcome_show:

    nsDialogs::Show
  FunctionEnd

  Function CUI.Next
    Pop $0
    SendMessage $HWNDPARENT ${WM_COMMAND} 1 0
  FunctionEnd

  Function CUI.PickLocation
    Pop $0
    Call CUI.FolderDialog
    Pop $1
    ${If} $1 == "error"
    ${OrIf} $1 == ""
      Return
    ${EndIf}
    ; 기본 템플릿의 폴더 페이지처럼 제품 이름 폴더를 붙인다(이미 그 이름이면 그대로)
    ${GetFileName} "$1" $2
    ${If} $2 == "${PRODUCTNAME}"
      StrCpy $INSTDIR "$1"
    ${Else}
      StrCpy $INSTDIR "$1\${PRODUCTNAME}"
    ${EndIf}
    Call CUI.ShowLocation
  FunctionEnd

  ; 링크 아래 줄: 고른 위치, 공간이 모자라면 그 안내(빨간 글자). 공간이 있으면 1, 모자라면 0을 $0에 남긴다
  Function CUI.ShowLocation
    nsDialogs::GetUserData $CUI_LocLabel
    Pop $1
    Call CUI.HasSpace
    Pop $0
    ${If} $0 = 1
      SetCtlColors $1 5D5D5D FFFFFF
      SendMessage $1 ${WM_SETTEXT} 0 "STR:$INSTDIR"
    ${Else}
      SetCtlColors $1 ${CUI_DANGER_INK} FFFFFF
      SendMessage $1 ${WM_SETTEXT} 0 "STR:$(cuiNoSpace)"
    ${EndIf}
    ; 색을 바꾼 뒤 다시 그린다
    ShowWindow $1 ${SW_HIDE}
    ShowWindow $1 ${SW_SHOW}
  FunctionEnd

  ; $INSTDIR 볼륨에 고른 섹션 크기만큼 남았는지. 남았거나 알 수 없으면(네트워크 경로 등) 1, 모자라면 0.
  ; 기본 템플릿의 폴더 페이지가 하던 검사를 대신한다(그 페이지는 건너뛴다, 이슈 #279)
  Function CUI.HasSpace
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    StrCpy $0 0
    StrCpy $1 0
    ${Do}
      ClearErrors
      SectionGetFlags $0 $2
      ${If} ${Errors}
        ${Break}
      ${EndIf}
      IntOp $2 $2 & 1 ; SF_SELECTED
      ${If} $2 <> 0
        SectionGetSize $0 $3
        IntOp $1 $1 + $3
      ${EndIf}
      IntOp $0 $0 + 1
    ${Loop}
    StrCpy $4 1
    ; 드라이브 루트가 아니라 $INSTDIR에서 가장 가까운 이미 있는 폴더를 본다(폴더에 마운트한 볼륨, 기본 폴더 페이지와 같다)
    StrCpy $3 "$INSTDIR"
    ${Do}
      ${If} ${FileExists} "$3\*.*"
        ${Break}
      ${EndIf}
      ${GetParent} "$3" $2
      ${If} $2 == ""
      ${OrIf} $2 == $3
        StrCpy $3 ""
        ${Break}
      ${EndIf}
      StrCpy $3 $2
    ${Loop}
    ; 바이트 단위 64비트로 비교한다(MB 반올림·32비트 넘침 없음). 끝의 \는 UNC 경로에 필요하다.
    ; 조회에 실패하면(값을 모름) 막지 않는다
    ${If} $3 != ""
      System::Call 'kernel32::GetDiskFreeSpaceExW(w "$3\", *l .r2, p 0, p 0)i.r0'
      ${If} $0 <> 0
        System::Int64Op $1 * 1024
        Pop $1
        System::Int64Op $2 < $1
        Pop $0
        ${If} $0 = 1
          StrCpy $4 0
        ${EndIf}
      ${EndIf}
    ${EndIf}
    StrCpy $0 $4
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Exch $0
  FunctionEnd

  ; [설치](또는 Enter) 뒤: 위치를 고를 수 있는 처음 설치에서 공간이 모자라면 남는다
  Function CUI.WelcomeLeave
    ${If} $CUI_LocLabel == ""
      Return
    ${EndIf}
    Call CUI.ShowLocation
    ${If} $0 = 0
      Abort
    ${EndIf}
  FunctionEnd

  ; 폴더 고르기: Windows 10·11 탐색기와 같은 IFileOpenDialog(FOS_PICKFOLDERS). 만들지 못하면 옛 트리 창
  ; (nsDialogs::SelectFolderDialog = SHBrowseForFolder)으로 간다. 결과는 스택에 경로, 취소면 "error"
  Function CUI.FolderDialog
    Push $0
    Push $1
    Push $2
    Push $3
    StrCpy $3 "error"
    System::Call 'ole32::CoCreateInstance(g "{DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7}", p 0, i 1, g "{D57C7288-D4AD-4768-BE02-9D969532D960}", *p .r0)i.r1'
    ${If} $1 <> 0
    ${OrIf} $0 = 0
      nsDialogs::SelectFolderDialog "$(cuiPickFolder)" "$INSTDIR"
      Pop $3
      Goto cui_fd_end
    ${EndIf}
    ; SetOptions(GetOptions | FOS_PICKFOLDERS 0x20 | FOS_FORCEFILESYSTEM 0x40)
    System::Call "$0->10(*i .r1)"
    IntOp $1 $1 | 0x60
    System::Call "$0->9(i r1)"
    System::Call "$0->17(w '$(cuiPickFolder)')"
    ; 지금 설치 위치의 부모 폴더에서 연다(없으면 Windows가 정한 곳)
    ${GetParent} "$INSTDIR" $2
    System::Call 'shell32::SHCreateItemFromParsingName(w r2, p 0, g "{43826D1E-E718-42EE-BC55-A1E261C37BFE}", *p .r1)i.r2'
    ${If} $2 = 0
    ${AndIf} $1 <> 0
      System::Call "$0->12(p r1)"
      System::Call "$1->2()"
    ${EndIf}
    ; Show(owner) → GetResult → IShellItem::GetDisplayName(SIGDN_FILESYSPATH)
    System::Call "$0->3(p $HWNDPARENT)i.r1"
    ${If} $1 = 0
      System::Call "$0->20(*p .r1)i.r2"
      ${If} $2 = 0
        System::Call "$1->5(i 0x80058000, *p .r2)i.r3"
        ${If} $3 = 0
          ; &wN은 NUL에서 멈추지 않고 N글자를 읽어 할당 너머에 닿을 수 있다. lstrcpynW는 NUL에서 멈춘다
          System::Call "kernel32::lstrcpynW(w .r3, p r2, i ${NSIS_MAX_STRLEN})"
          System::Call "ole32::CoTaskMemFree(p r2)"
        ${Else}
          StrCpy $3 "error"
        ${EndIf}
        System::Call "$1->2()"
      ${EndIf}
    ${EndIf}
    System::Call "$0->2()"
    cui_fd_end:
    StrCpy $0 $3
    Pop $3
    Pop $2
    Pop $1
    Exch $0
  FunctionEnd

  ; 완료 페이지는 없다. 예전 완료 화면의 기본값(앱 열기·바탕 화면 바로 가기 켜짐)을 그대로 적용한다
  Function CUI.SkipFinish
    Abort
  FunctionEnd

  ; ---- 제거 확인 ----
  Function un.CUI.Confirm
    ${If} $PassiveMode = 1
    ${OrIf} ${Silent}
      Abort
    ${EndIf}
    Call un.CUI.UpdateScale
    nsDialogs::Create 1018
    Pop $0
    SetCtlColors $0 "" FFFFFF
    Call un.CUI.HideFrame
    Push $0
    Call un.CUI.Band

    !insertmacro CUI_PX $R1 40
    !insertmacro CUI_PX $R2 214
    !insertmacro CUI_PX $R3 420
    !insertmacro CUI_PX $R4 26
    ${NSD_CreateLabel} $R1 $R2 $R3 $R4 "$(cuiUninstallQuestion)"
    Pop $R5
    SetCtlColors $R5 ${CUI_INK} FFFFFF
    !insertmacro CUI_SETFONT $R5 16 600

    !insertmacro CUI_PX $R2 248
    !insertmacro CUI_PX $R4 24
    ${NSD_CreateCheckbox} $R1 $R2 $R3 $R4 "$(cuiDeleteData)"
    Pop $CUI_DeleteData
    ; 주지 않으면 체크박스 바탕이 회색(WM_CTLCOLORBTN 기본)으로 칠해진다
    SetCtlColors $CUI_DeleteData ${CUI_INK} FFFFFF
    !insertmacro CUI_SETFONT $CUI_DeleteData 14 400

    ; [제거]·[취소]는 Windows 기본 단추다(키보드로 닿고 화면 읽기 프로그램이 단추로 읽는다, 이슈 #279).
    ; 파괴 동작은 왼쪽, 안전한 [취소]는 오른쪽 기본 단추(Enter)다(디자인 시스템 P3). 기본 단추는 글자색을 바꿀 수 없어
    ; [제거]의 빨간 글자는 쓰지 않는다
    !insertmacro CUI_PX $R1 40
    !insertmacro CUI_PX $R2 292
    !insertmacro CUI_PX $R3 104
    !insertmacro CUI_PX $R4 32
    ${NSD_CreateButton} $R1 $R2 $R3 $R4 "$(cuiRemove)"
    Pop $R5
    !insertmacro CUI_SETFONT $R5 14 400
    ${NSD_OnClick} $R5 un.CUI.Next

    !insertmacro CUI_PX $R1 356
    ${NSD_CreateButton} $R1 $R2 $R3 $R4 "$(cuiCancel)"
    Pop $R5
    ${NSD_AddStyle} $R5 ${BS_DEFPUSHBUTTON}
    !insertmacro CUI_SETFONT $R5 14 400
    ${NSD_OnClick} $R5 un.CUI.Cancel
    StrCpy $CUI_CancelBtn $R5

    ; Enter가 제거로 가지 않게 기본 단추를 [취소](2)로 두고, 처음 포커스도 [취소]에 둔다.
    ; NSIS가 페이지를 보인 뒤 포커스를 다시 옮기므로 보인 다음(타이머)에 준다
    SendMessage $HWNDPARENT ${DM_SETDEFID} 2 0
    ${NSD_CreateTimer} un.CUI.FocusCancel 1
    nsDialogs::Show
  FunctionEnd

  Function un.CUI.FocusCancel
    ${NSD_KillTimer} un.CUI.FocusCancel
    ; 타이머보다 먼저 키를 눌러 페이지 안 컨트롤로 옮겼으면 그 포커스를 빼앗지 않는다
    Push $0
    Push $1
    System::Call 'user32::GetFocus()p.r0'
    FindWindow $1 "#32770" "" $HWNDPARENT
    System::Call 'user32::IsChild(p r1, p r0)i.r0'
    ${If} $0 = 0
      ${NSD_SetFocus} $CUI_CancelBtn
    ${EndIf}
    Pop $1
    Pop $0
  FunctionEnd

  Function un.CUI.ConfirmLeave
    ${NSD_GetState} $CUI_DeleteData $DeleteAppDataCheckboxState
  FunctionEnd

  Function un.CUI.Next
    Pop $0
    SendMessage $HWNDPARENT ${DM_SETDEFID} 1 0
    SendMessage $HWNDPARENT ${WM_COMMAND} 1 0
  FunctionEnd

  Function un.CUI.Cancel
    Pop $0
    SendMessage $HWNDPARENT ${WM_COMMAND} 2 0
  FunctionEnd

  ; ---- 문구(content.md 규칙: 해요체) ----
  LangString cuiVersionLine ${LANG_KOREAN} "버전 ${VERSION} · 비공식 도구"
  LangString cuiInstall ${LANG_KOREAN} "설치"
  LangString cuiReinstall ${LANG_KOREAN} "다시 설치"
  LangString cuiUpdate ${LANG_KOREAN} "업데이트"
  LangString cuiChangeLocation ${LANG_KOREAN} "설치 위치 바꾸기"
  LangString cuiNoSpace ${LANG_KOREAN} "이 드라이브에 공간이 모자라요. 다른 위치를 고르세요"
  LangString cuiPickFolder ${LANG_KOREAN} "설치할 폴더를 고르세요"
  LangString cuiWorking ${LANG_KOREAN} "설치하는 중…"
  LangString cuiFailed ${LANG_KOREAN} "설치하지 못했어요"
  LangString cuiUnWorking ${LANG_KOREAN} "제거하는 중…"
  LangString cuiUnFailed ${LANG_KOREAN} "제거하지 못했어요"
  LangString cuiClose ${LANG_KOREAN} "닫기"
  LangString cuiUninstallQuestion ${LANG_KOREAN} "정말 제거할까요?"
  LangString cuiDeleteData ${LANG_KOREAN} "설정과 로그인 정보도 지우기"
  LangString cuiRemove ${LANG_KOREAN} "제거"
  LangString cuiCancel ${LANG_KOREAN} "취소"
!macroend

; tauri-cli 2.12.4 기본 NSIS 템플릿(crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi)의 사본이다.
; 바꾼 곳은 "(installer-ui.nsh)" 주석이 붙은 줄뿐이고 화면 코드는 installer-ui.nsh에 있다.
; tauri-cli를 올리면 새 기본 템플릿과 비교해 이 줄들을 다시 옮긴다.
Unicode true
ManifestDPIAware true
; Add in `dpiAwareness` `PerMonitorV2` to manifest for Windows 10 1607+ (note this should not affect lower versions since they should be able to ignore this and pick up `dpiAware` `true` set by `ManifestDPIAware true`)
; Currently undocumented on NSIS's website but is in the Docs folder of source tree, see
; https://github.com/kichik/nsis/blob/5fc0b87b819a9eec006df4967d08e522ddd651c9/Docs/src/attributes.but#L286-L300
; https://github.com/tauri-apps/tauri/pull/10106
ManifestDPIAwareness PerMonitorV2

!if "{{compression}}" == "none"
  SetCompress off
!else
  ; Set the compression algorithm. We default to LZMA.
  SetCompressor /SOLID "{{compression}}"
!endif

; Keep above !include to stay ahead of any plugin command
; see https://github.com/tauri-apps/tauri/pull/15422#discussion_r3289239624
{{#if signed_plugins_path}}
!addplugindir "{{signed_plugins_path}}"
{{/if}}

!include MUI2.nsh
!include FileFunc.nsh
!include x64.nsh
!include WordFunc.nsh
!include "utils.nsh"
!include "FileAssociation.nsh"
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
!include "Win\RestartManager.nsh"
!include "StrFunc.nsh"
${StrCase}
${StrLoc}

; (installer-ui.nsh) 이 템플릿의 판. installer-ui.nsh가 같은 값을 요구한다. tauri가 예전에 만든 installer.nsi(target/…/nsis)를
; 새 installer-ui.nsh와 함께 다시 컴파일하면 Section이 새 함수(대체 경로 되돌리기 등)를 부르지 않는 설치 파일이 나온다
; (v15 하네스: 03:03 생성물 + 05:42 nsh로 만든 시험 설치 파일이 대체 경로에서 되돌리지 않았다). 그 조합을 컴파일 오류로 막는다.
; Section·Function이 installer-ui.nsh와 주고받는 계약을 바꾸면 두 파일의 값을 함께 올린다
!define CUI_TEMPLATE_REV 5
{{#if installer_hooks}}
; (installer-ui.nsh) 한국어가 든 UTF-8 파일이라 문자 집합을 준다
!include /CHARSET=UTF8 "{{installer_hooks}}"
{{/if}}

!define WEBVIEW2APPGUID "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

!define MANUFACTURER "{{manufacturer}}"
!define PRODUCTNAME "{{product_name}}"
!define VERSION "{{version}}"
!define VERSIONWITHBUILD "{{version_with_build}}"
!define HOMEPAGE "{{homepage}}"
!define INSTALLMODE "{{install_mode}}"
!define LICENSE "{{license}}"
!define INSTALLERICON "{{installer_icon}}"
!define SIDEBARIMAGE "{{sidebar_image}}"
!define HEADERIMAGE "{{header_image}}"
!define UNINSTALLERICON "{{uninstaller_icon}}"
!define UNINSTALLERHEADERIMAGE "{{uninstaller_header_image}}"
!define MAINBINARYNAME "{{main_binary_name}}"
!define MAINBINARYSRCPATH "{{main_binary_path}}"
!define BUNDLEID "{{bundle_id}}"
!define COPYRIGHT "{{copyright}}"
!define OUTFILE "{{out_file}}"
!define ARCH "{{arch}}"
!define ADDITIONALPLUGINSPATH "{{additional_plugins_path}}"
!define ALLOWDOWNGRADES "{{allow_downgrades}}"
!define DISPLAYLANGUAGESELECTOR "{{display_language_selector}}"
!define INSTALLWEBVIEW2MODE "{{install_webview2_mode}}"
!define WEBVIEW2INSTALLERARGS "{{webview2_installer_args}}"
!define WEBVIEW2BOOTSTRAPPERPATH "{{webview2_bootstrapper_path}}"
!define WEBVIEW2INSTALLERPATH "{{webview2_installer_path}}"
!define MINIMUMWEBVIEW2VERSION "{{minimum_webview2_version}}"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCTNAME}"
!define MANUKEY "Software\${MANUFACTURER}"
!define MANUPRODUCTKEY "${MANUKEY}\${PRODUCTNAME}"
; (installer-ui.nsh) 게시자를 바꾸기 전(bundle.publisher 없음 → identifier 둘째 마디 "github")의 설치 위치 키. 0.16 이하 설치본을 찾는 데만 쓴다
!define LEGACY_MANUFACTURER "github"
!define LEGACY_MANUPRODUCTKEY "Software\${LEGACY_MANUFACTURER}\${PRODUCTNAME}"
!define UNINSTALLERSIGNCOMMAND "{{uninstaller_sign_cmd}}"
!define ESTIMATEDSIZE "{{estimated_size}}"
!define STARTMENUFOLDER "{{start_menu_folder}}"
; (installer-ui.nsh) 실행 여부를 보고 닫을 exe 이름(주 바이너리 + 외부 바이너리, 감사 S9)
!define CUI_EXES "${MAINBINARYNAME}.exe{{#each binaries}}|{{this}}{{/each}}"

Var PassiveMode
Var UpdateMode
Var NoShortcutMode
Var WixMode
Var OldMainBinaryName

Name "${PRODUCTNAME}"
; (installer-ui.nsh) 표준 창 아래 상표 글자를 비운다. COPYRIGHT가 비면 NSIS는 "Nullsoft Install System"을 쓰므로 공백 한 칸.
; 표준 창은 플러그인을 못 쓰는 대체 경로에서만 보인다(결정 19)
BrandingText " "
; (installer-ui.nsh) 표준 진행 페이지의 [자세히 보기]·세부 목록을 두지 않는다(섹션이 SetDetailsPrint none이라 늘 빈 목록이다)
ShowInstDetails nevershow
ShowUninstDetails nevershow
OutFile "${OUTFILE}"

; We don't actually use this value as default install path,
; it's just for nsis to append the product name folder in the directory selector
; https://nsis.sourceforge.io/Reference/InstallDir
!define PLACEHOLDER_INSTALL_DIR "placeholder\${PRODUCTNAME}"
InstallDir "${PLACEHOLDER_INSTALL_DIR}"

; (installer-ui.nsh) 새 설치의 기본 설치 폴더 이름. 제품명(PRODUCTNAME)은 한글이라 경로에 쓰지 않고 영문으로 둔다
; (기본 저장 폴더 DEFAULT_FOLDER_NAME과 같은 이름). 이미 설치한 곳은 RestorePreviousInstallLocation이 레지스트리에서 되살린다
!define INSTALLDIRNAME "VOD Clip Downloader"

; (installer-ui.nsh) 앱 데이터 폴더 이름(crates/shell/src/data_dir.rs의 새 배치와 같다). 진짜 identifier로 만든 앱만 이 폴더를
; 쓴다. identifier가 다른 시험용 빌드는 Tauri 기본 경로(${BUNDLEID})만 쓰므로 그 제거기가 실제 사용자의 폴더를 지우지 않게
; 컴파일 때 가른다(app/src-tauri/src/cli.rs IDENTIFIER와 같은 값, 대소문자까지)
!define DATADIRNAME "VOD Clip Downloader"
!if "${BUNDLEID}" S== "io.github.chnu-kim.chzzk-downloader"
  !define CUI_OWN_DATADIR
!endif

; (installer-ui.nsh) 앱이 쓰는 파일 하나와 앱이 그 옆에 만드는 파일(.bad-<시각>, .XXXXXX.tmp)만 지운다. 사용자가 비슷한 이름으로
; 둔 백업은 남긴다. 남으면 $R8 = 1
!macro CUI_DEL_DATA dir name
  ClearErrors
  Delete "${dir}\${name}"
  Delete "${dir}\${name}.bad-*"
  Delete "${dir}\${name}.??????.tmp"
  ${If} ${Errors}
    StrCpy $R8 1
  ${EndIf}
!macroend
; (installer-ui.nsh) Roaming 데이터 폴더 하나에서 앱이 쓰는 이름만 지운다. 사용자가 둔 파일, 저장 폴더를 못 찾았을 때 받은
; 영상(downloads), 이 폴더에 깐 설치본이 함께 있을 수 있어 폴더째 지우지 않는다. 이전 표식(data-dir.json)은 여기서 지우지 않는다
!macro CUI_DEL_ROAMING dir
  !insertmacro CUI_DEL_DATA "${dir}" "session.json"
  !insertmacro CUI_DEL_DATA "${dir}" "credentials.json"
  !insertmacro CUI_DEL_DATA "${dir}" "settings.json"
  !insertmacro CUI_DEL_DATA "${dir}" "settings.json.v1"
  !insertmacro CUI_DEL_DATA "${dir}" "jobs.json"
  !insertmacro CUI_DEL_DATA "${dir}" "library.json"
  !insertmacro CUI_DEL_DATA "${dir}" "exit_marker.json"
  !insertmacro CUI_DEL_DATA "${dir}" "panic_note.json"
  !insertmacro CUI_DEL_DATA "${dir}" "crash_record.json"
  !insertmacro CUI_DEL_DATA "${dir}" ".window-state.json"
  !insertmacro CUI_DEL_DATA "${dir}" "legacy-pending"
  !insertmacro CUI_DEL_DATA "${dir}" "app.lock"
  !insertmacro CUI_DEL_DATA "${dir}" "cli.lock"
  !insertmacro CUI_DEL_DATA "${dir}" "migrate.lock"
  ; 받은 기록·녹화의 썸네일(crates/shell/src/thumbs.rs KEPT_DIR). 앱이 만든 그림만 지우고, 다른 파일이 없을 때만 폴더를 지운다
  !insertmacro CUI_DEL_DATA "${dir}\thumbs" "*.img"
  RMDir "${dir}\thumbs"
!macroend
; (installer-ui.nsh) 앱만 쓰는 폴더를 통째로 지운다. 남으면 $R8 = 1
!macro CUI_DEL_TREE dir
  RMDir /r "${dir}"
  ${If} ${FileExists} "${dir}\*.*"
    StrCpy $R8 1
  ${EndIf}
!macroend

VIProductVersion "${VERSIONWITHBUILD}"
VIAddVersionKey "ProductName" "${PRODUCTNAME}"
VIAddVersionKey "FileDescription" "${PRODUCTNAME}"
VIAddVersionKey "LegalCopyright" "${COPYRIGHT}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

# additional plugins
!addplugindir "${ADDITIONALPLUGINSPATH}"

; Uninstaller signing command
!if "${UNINSTALLERSIGNCOMMAND}" != ""
  !uninstfinalize '${UNINSTALLERSIGNCOMMAND}'
!endif

; Handle install mode, `perUser`, `perMachine` or `both`
!if "${INSTALLMODE}" == "perMachine"
  RequestExecutionLevel admin
!endif

!if "${INSTALLMODE}" == "currentUser"
  RequestExecutionLevel user
!endif

!if "${INSTALLMODE}" == "both"
  !define MULTIUSER_MUI
  !define MULTIUSER_INSTALLMODE_INSTDIR "${INSTALLDIRNAME}"
  !define MULTIUSER_INSTALLMODE_COMMANDLINE
  !if "${ARCH}" == "x64"
    !define MULTIUSER_USE_PROGRAMFILES64
  !else if "${ARCH}" == "arm64"
    !define MULTIUSER_USE_PROGRAMFILES64
  !endif
  !define MULTIUSER_INSTALLMODE_DEFAULT_REGISTRY_KEY "${UNINSTKEY}"
  !define MULTIUSER_INSTALLMODE_DEFAULT_REGISTRY_VALUENAME "CurrentUser"
  !define MULTIUSER_INSTALLMODEPAGE_SHOWUSERNAME
  !define MULTIUSER_INSTALLMODE_FUNCTION RestorePreviousInstallLocation
  !define MULTIUSER_EXECUTIONLEVEL Highest
  !include MultiUser.nsh
!endif

; Installer icon
!if "${INSTALLERICON}" != ""
  !define MUI_ICON "${INSTALLERICON}"
!endif

; Installer sidebar image
!if "${SIDEBARIMAGE}" != ""
  !define MUI_WELCOMEFINISHPAGE_BITMAP "${SIDEBARIMAGE}"
!endif

; Enable header images for installer and uninstaller pages when either image is configured.
!if "${HEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE
!else if "${UNINSTALLERHEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE
!endif

; Installer header image
!if "${HEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE_BITMAP "${HEADERIMAGE}"
!endif

; Uninstaller header image
!if "${UNINSTALLERHEADERIMAGE}" != ""
  !define MUI_HEADERIMAGE_UNBITMAP "${UNINSTALLERHEADERIMAGE}"
!endif

; Uninstaller icon
!if "${UNINSTALLERICON}" != ""
  !define MUI_UNICON "${UNINSTALLERICON}"
!endif

; Define registry key to store installer language
!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"
!define MUI_LANGDLL_REGISTRY_KEY "${MANUPRODUCTKEY}"
!define MUI_LANGDLL_REGISTRY_VALUENAME "Installer Language"

; Installer pages, must be ordered as they appear
; 1. Welcome Page
; (installer-ui.nsh) 첫 화면(설치 폴더·바로 가기·앱 열기). passive·silent·[다시 시도]에서는 건너뛴다
Page custom CUI.Start CUI.StartLeave

; 2. License Page (if defined)
!if "${LICENSE}" != ""
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !insertmacro MUI_PAGE_LICENSE "${LICENSE}"
!endif

; 3. Install mode (if it is set to `both`)
!if "${INSTALLMODE}" == "both"
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !insertmacro MULTIUSER_PAGE_INSTALLMODE
!endif

; 4. Custom page to ask user if he wants to reinstall/uninstall
;    only if a previous installation was detected
Var ReinstallPageCheck
Page custom PageReinstall PageLeaveReinstall

; Find a previous WiX installation and set $R6 to its uninstall registry key, or to "" if none.
;
; A WiX installer stores the installation info in registry
; using a UUID and so we have to loop through all keys under
; `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall`
; and check if `DisplayName` and `Publisher` keys match ${PRODUCTNAME} and ${MANUFACTURER}
;
; This has a potential issue that there maybe another installation that matches
; our ${PRODUCTNAME} and ${MANUFACTURER} but wasn't installed by our WiX installer,
; however, this should be fine since the user will have to confirm the uninstallation
; and they can chose to abort it if doesn't make sense.
Function FindWixInstall
  StrCpy $R6 ""
  StrCpy $0 0
  wix_loop:
    EnumRegKey $1 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall" $0
    StrCmp $1 "" wix_loop_done ; Exit loop if there is no more keys to loop on
    IntOp $0 $0 + 1
    ReadRegStr $R0 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "DisplayName"
    ReadRegStr $R1 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "Publisher"
    StrCmp "$R0$R1" "${PRODUCTNAME}${MANUFACTURER}" wix_match 0
    ; (installer-ui.nsh) 0.16 이하 MSI는 게시자가 옛 값이다
    StrCmp "$R0$R1" "${PRODUCTNAME}${LEGACY_MANUFACTURER}" 0 wix_loop
  wix_match:
    ReadRegStr $R0 HKLM "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1" "UninstallString"
    ${StrCase} $R1 $R0 "L"
    ${StrLoc} $R0 $R1 "msiexec" ">"
    StrCmp $R0 0 0 wix_loop_done
    StrCpy $R6 "SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\$1"
  wix_loop_done:
FunctionEnd

Function PageReinstall
  ; (installer-ui.nsh) 화면 설치는 이 페이지를 쓰지 않는다: 덮어 설치는 첫 화면 단추(다시 설치·업데이트·
  ; 낮은 버전으로 설치)가, 옛 MSI 제거는 Section Install의 msi 단계가 맡는다(우리 화면에서 동의를 받음)
  ${If} $PassiveMode <> 1
    Abort
  ${EndIf}

  ; Uninstall previous WiX installation if exists.
  Call FindWixInstall
  ${If} $R6 != ""
    StrCpy $WixMode 1
    Goto compare_version
  ${EndIf}

  ; Check if there is an existing installation, if not, abort the reinstall page
  ReadRegStr $R0 SHCTX "${UNINSTKEY}" ""
  ReadRegStr $R1 SHCTX "${UNINSTKEY}" "UninstallString"
  ${IfThen} "$R0$R1" == "" ${|} Abort ${|}

  ; Compare this installar version with the existing installation
  ; and modify the messages presented to the user accordingly
  compare_version:
  StrCpy $R4 "$(older)"
  ${If} $WixMode = 1
    ReadRegStr $R0 HKLM "$R6" "DisplayVersion"
  ${Else}
    ReadRegStr $R0 SHCTX "${UNINSTKEY}" "DisplayVersion"
  ${EndIf}
  ${IfThen} $R0 == "" ${|} StrCpy $R4 "$(unknown)" ${|}

  nsis_tauri_utils::SemverCompare "${VERSION}" $R0
  Pop $R0

  ; Read the install choice header through $R5 so a custom language file that only
  ; defines the misspelled `choowHowToInstall` still shows its own text
  ; TODO: remove the `choowHowToInstall` fallback in a future major version
  StrCpy $R5 "$(chooseHowToInstall)"
  ${IfThen} $R5 == "" ${|} StrCpy $R5 "$(choowHowToInstall)" ${|}

  ; Reinstalling the same version
  ${If} $R0 = 0
    StrCpy $R1 "$(alreadyInstalledLong)"
    StrCpy $R2 "$(addOrReinstall)"
    StrCpy $R3 "$(uninstallApp)"
    !insertmacro MUI_HEADER_TEXT "$(alreadyInstalled)" "$(chooseMaintenanceOption)"
  ; Upgrading
  ${ElseIf} $R0 = 1
    StrCpy $R1 "$(olderOrUnknownVersionInstalled)"
    StrCpy $R2 "$(uninstallBeforeInstalling)"
    StrCpy $R3 "$(dontUninstall)"
    !insertmacro MUI_HEADER_TEXT "$(alreadyInstalled)" "$R5"
  ; Downgrading
  ${ElseIf} $R0 = -1
    StrCpy $R1 "$(newerVersionInstalled)"
    StrCpy $R2 "$(uninstallBeforeInstalling)"
    !if "${ALLOWDOWNGRADES}" == "true"
      StrCpy $R3 "$(dontUninstall)"
    !else
      StrCpy $R3 "$(dontUninstallDowngrade)"
    !endif
    !insertmacro MUI_HEADER_TEXT "$(alreadyInstalled)" "$R5"
  ${Else}
    Abort
  ${EndIf}

  ; Skip showing the page if passive
  ;
  ; Note that we don't call this earlier at the beginning
  ; of this function because we need to populate some variables
  ; related to current installed version if detected and whether
  ; we are downgrading or not.
  ; (installer-ui.nsh) 옛 MSI 설치본이 있으면(WixMode) 화면 설치도 묻지 않고 PageLeaveReinstall로 간다.
  ; 그 경로는 고른 값과 상관없이 MSI를 먼저 제거하고, 이 라디오 화면은 표준 단추를 숨긴 새 화면에서 넘길 수 없다
  ${If} $PassiveMode = 1
  ${OrIf} $WixMode = 1
    Call PageLeaveReinstall
  ${Else}
    nsDialogs::Create 1018
    Pop $R4
    ${IfThen} $(^RTL) = 1 ${|} nsDialogs::SetRTL $(^RTL) ${|}

    ${NSD_CreateLabel} 0 0 100% 24u $R1
    Pop $R1

    ${NSD_CreateRadioButton} 30u 50u -30u 8u $R2
    Pop $R2
    ${NSD_OnClick} $R2 PageReinstallUpdateSelection

    ${NSD_CreateRadioButton} 30u 70u -30u 8u $R3
    Pop $R3
    ; Disable this radio button if downgrading and downgrades are disabled
    !if "${ALLOWDOWNGRADES}" == "false"
      ${IfThen} $R0 = -1 ${|} EnableWindow $R3 0 ${|}
    !endif
    ${NSD_OnClick} $R3 PageReinstallUpdateSelection

    ; Check the first radio button if this the first time
    ; we enter this page or if the second button wasn't
    ; selected the last time we were on this page
    ${If} $ReinstallPageCheck <> 2
      SendMessage $R2 ${BM_SETCHECK} ${BST_CHECKED} 0
    ${Else}
      SendMessage $R3 ${BM_SETCHECK} ${BST_CHECKED} 0
    ${EndIf}

    ${NSD_SetFocus} $R2
    nsDialogs::Show
  ${EndIf}
FunctionEnd
Function PageReinstallUpdateSelection
  ${NSD_GetState} $R2 $R1
  ${If} $R1 == ${BST_CHECKED}
    StrCpy $ReinstallPageCheck 1
  ${Else}
    StrCpy $ReinstallPageCheck 2
  ${EndIf}
FunctionEnd
Function PageLeaveReinstall
  ${NSD_GetState} $R2 $R1

  ; If migrating from Wix, always uninstall
  ; (installer-ui.nsh) 옛 MSI 제거는 화면 설치와 같은 Section Install의 msi 단계가 맡는다(/P 자체가 동의).
  ; 예전에는 여기서 템플릿대로 창을 숨기고 UninstallString을 인자 없이 실행해 Windows Installer의 예/아니요 창이 떴고
  ; (app.md 구현 중 변경 140 (바)), [아니요](1602)가 msi-uninstall-failed·1603으로 끝났으며, 숨겼던 창이 앞으로 오지
  ; 않았다(MSI-4). msi 단계는 '/passive /norestart'로 묻지 않고, 1602 = msi-declined(1602)·1618 = msi-busy·
  ; 3010 = 성공으로 화면 경로와 같게 가른다
  ${If} $WixMode = 1
    Goto reinst_done
  ${EndIf}

  ; In update mode, always proceeds without uninstalling
  ${If} $UpdateMode = 1
    Goto reinst_done
  ${EndIf}

  ; (installer-ui.nsh) passive에는 라디오 단추가 없다($R2는 창이 아니라 글이라 NSD_GetState가 0). 템플릿은 그래서
  ; 같은 버전 /P를 '제거 후 설치'로 보내 제거기 /P의 MUI 표준 창이 설치 창 대신 떴다. 화면 설치의 [다시 설치]처럼
  ; 지우지 않고 덮어 설치한다(더 높거나 낮은 버전 /P는 템플릿도 그대로 덮어 설치한다). 옛 MSI 이전은 위에서 따로 간다
  ${If} $PassiveMode = 1
    Goto reinst_done
  ${EndIf}

  ; $R0 holds whether same(0)/upgrading(1)/downgrading(-1) version
  ; $R1 holds the radio buttons state:
  ;   1 => first choice was selected
  ;   0 => second choice was selected
  ${If} $R0 = 0 ; Same version, proceed
    ${If} $R1 = 1              ; User chose to add/reinstall
      Goto reinst_done
    ${Else}                    ; User chose to uninstall
      Goto reinst_uninstall
    ${EndIf}
  ${ElseIf} $R0 = 1 ; Upgrading
    ${If} $R1 = 1              ; User chose to uninstall
      Goto reinst_uninstall
    ${Else}
      Goto reinst_done         ; User chose NOT to uninstall
    ${EndIf}
  ${ElseIf} $R0 = -1 ; Downgrading
    ${If} $R1 = 1              ; User chose to uninstall
      Goto reinst_uninstall
    ${Else}
      Goto reinst_done         ; User chose NOT to uninstall
    ${EndIf}
  ${EndIf}

  reinst_uninstall:
    HideWindow
    ClearErrors

    ${If} $WixMode = 1
      ReadRegStr $R1 HKLM "$R6" "UninstallString"
      ExecWait '$R1' $0
    ${Else}
      Call ReadPreviousInstallLocation
      ReadRegStr $R1 SHCTX "${UNINSTKEY}" "UninstallString"
      ${IfThen} $UpdateMode = 1 ${|} StrCpy $R1 "$R1 /UPDATE" ${|} ; append /UPDATE
      ${IfThen} $PassiveMode = 1 ${|} StrCpy $R1 "$R1 /P" ${|} ; append /P
      StrCpy $R1 "$R1 /CUICHILD" ; (installer-ui.nsh) 이 설치기가 뮤텍스를 쥐고 기다린다(#309)
      StrCpy $R1 "$R1 _?=$4" ; append uninstall directory
      ExecWait '$R1' $0
    ${EndIf}

    BringToFront

    ${IfThen} ${Errors} ${|} StrCpy $0 2 ${|} ; ExecWait failed, set fake exit code

    ${If} $0 <> 0
    ${OrIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
      ; (installer-ui.nsh) 옛 MSI(WixMode)는 위에서 reinst_done으로 가므로 템플릿의 'wix 제거 취소' 갈래는 없앴다.
      ; 이 함수는 passive에서만 온다(되돌아갈 선택 화면이 없다): 실패를 남기고 Abort해 섹션이 아무것도 쓰지 않게 한다

      ; User cancelled NSIS uninstaller? return to select un/reinstall page
      ${If} $0 = 1
        !insertmacro CUI_FAIL "unknown" "uninstall exit 1"
        Abort
      ${EndIf}

      ; Other errors? show generic error message and return to select un/reinstall page
      ; (installer-ui.nsh) passive에서만 오는 길이라 MessageBox 대신 실패 결과 화면으로 보낸다
      !insertmacro CUI_FAIL "unknown" "uninstall exit $0"
      Abort
    ${EndIf}

    ; The NSIS uninstaller was run in place (`_?=`), so it cannot delete itself
    ; and the install directory, clean them up here once the uninstall succeeded
    ; https://nsis.sourceforge.io/Docs/Chapter3.html#:~:text=path%20contains%20spaces.-,3.2.3%20Examples,-installer.exe%20/NCRC
    ${If} $WixMode = 0
    ${AndIf} $4 != ""
      Delete "$4\uninstall.exe"
      RMDir "$4"
    ${EndIf}
  reinst_done:
FunctionEnd

; 5. Choose install directory page
; (installer-ui.nsh) 위치는 첫 화면의 [변경…]으로 고른다
!define MUI_PAGE_CUSTOMFUNCTION_PRE Skip
!insertmacro MUI_PAGE_DIRECTORY

; 6. Start menu shortcut page
Var AppStartMenuFolder
!if "${STARTMENUFOLDER}" != ""
  !define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
  !define MUI_STARTMENUPAGE_DEFAULTFOLDER "${STARTMENUFOLDER}"
!else
  !define MUI_PAGE_CUSTOMFUNCTION_PRE Skip
!endif
!insertmacro MUI_PAGE_STARTMENU Application $AppStartMenuFolder

; 7. Installation page
; (installer-ui.nsh) 진행 화면(passive는 작은 업데이트 창). 단계·막대는 플러그인이 그린다
!define MUI_PAGE_CUSTOMFUNCTION_SHOW CUI.InstShow
!insertmacro MUI_PAGE_INSTFILES

; 8. Finish page
; (installer-ui.nsh) MUI 완료 페이지 대신 결과 페이지: 성공 + 앱 열기 켬이면 화면 없이 앱을 열고 닫고,
; 아니면 완료·실패·MSI 거절 화면. 바탕 화면 바로 가기는 첫 화면 스위치로 Section Install에서 만든다
Page custom CUI.Result CUI.ResultLeave

Function RunMainBinary
  nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
FunctionEnd

; Uninstaller Pages
; 1. Confirm uninstall page
; (installer-ui.nsh) 제거 확인(지우는 것·남는 것·앱 데이터 스위치). 스위치 값은 같은 변수로 Section Uninstall에 간다
Var DeleteAppDataCheckboxState
UninstPage custom un.CUI.Confirm un.CUI.ConfirmLeave

; 2. Uninstalling Page
; (installer-ui.nsh) 제거 진행 화면
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.CUI.InstShow
!insertmacro MUI_UNPAGE_INSTFILES

; 3. (installer-ui.nsh) 제거 결과(완료·실패)
UninstPage custom un.CUI.Result un.CUI.ResultLeave

;Languages
; PageReinstall reads the misspelled `choowHowToInstall` as a fallback, and makensis warns
; about a language string that is read but never set, so default it to an empty string for
; every language. This runs before the language files are included, so a custom language
; file that only defines the old spelling overrides the default and the fallback shows its
; text. `0` as the language id means the language inserted right above.
; TODO: remove the `choowHowToInstall` fallback in a future major version
{{#each languages}}
!insertmacro MUI_LANGUAGE "{{this}}"
LangString choowHowToInstall 0 ""
{{/each}}
!insertmacro MUI_RESERVEFILE_LANGDLL
{{#each language_files}}
  !include "{{this}}"
{{/each}}

; (installer-ui.nsh) 함수·변수·문구. 변수와 LANG_KOREAN이 모두 선언된 뒤라야 한다
!insertmacro CUI_DEFINE

Function .onInit
  ${GetOptions} $CMDLINE "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/NS" $NoShortcutMode
  ${IfNot} ${Errors}
    StrCpy $NoShortcutMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}

  ; (installer-ui.nsh) 설치기·제거기 동시 실행 막기(#309)
  !insertmacro CUI_SINGLE_INSTANCE

  !if "${DISPLAYLANGUAGESELECTOR}" == "true"
    !insertmacro MUI_LANGDLL_DISPLAY
  !endif

  !insertmacro SetContext

  ${If} $INSTDIR == "${PLACEHOLDER_INSTALL_DIR}"
    ; Set default install location
    !if "${INSTALLMODE}" == "perMachine"
      ${If} ${RunningX64}
        !if "${ARCH}" == "x64"
          StrCpy $INSTDIR "$PROGRAMFILES64\${INSTALLDIRNAME}"
        !else if "${ARCH}" == "arm64"
          StrCpy $INSTDIR "$PROGRAMFILES64\${INSTALLDIRNAME}"
        !else
          StrCpy $INSTDIR "$PROGRAMFILES\${INSTALLDIRNAME}"
        !endif
      ${Else}
        StrCpy $INSTDIR "$PROGRAMFILES\${INSTALLDIRNAME}"
      ${EndIf}
    !else if "${INSTALLMODE}" == "currentUser"
      StrCpy $INSTDIR "$LOCALAPPDATA\${INSTALLDIRNAME}"
    !endif

    Call RestorePreviousInstallLocation
  ${EndIf}


  !if "${INSTALLMODE}" == "both"
    !insertmacro MULTIUSER_INIT
  !endif

  ; Abort downgrades if they are disabled, in the modes that skip the reinstall page choice:
  ; silent, passive and update
  !if "${ALLOWDOWNGRADES}" == "false"
  ${If} ${Silent}
  ${OrIf} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    ; Compare with the same installation the reinstall page would: a WiX one first
    Call FindWixInstall
    ${If} $R6 != ""
      ReadRegStr $R0 HKLM "$R6" "DisplayVersion"
    ${Else}
      ReadRegStr $R0 SHCTX "${UNINSTKEY}" "DisplayVersion"
    ${EndIf}
    nsis_tauri_utils::SemverCompare "${VERSION}" $R0
    Pop $R0
    ; If downgrading
    ${If} $R0 = -1
      ${If} ${Silent}
        System::Call 'kernel32::AttachConsole(i -1)i.r0'
        ${If} $0 <> 0
          System::Call 'kernel32::GetStdHandle(i -11)i.r0'
          System::call 'kernel32::SetConsoleTextAttribute(i r0, i 0x0004)' ; set red color
          FileWrite $0 "$(silentDowngrades)"
        ${EndIf}
      ${EndIf}
      ; (installer-ui.nsh) passive MessageBox를 없앴다: 종료 코드로만 알린다
      SetErrorLevel 1603
      Abort
    ${EndIf}
  ${EndIf}
  !endif

  ; (installer-ui.nsh) 모드 판정·첫 화면 기본값
  Call CUI.OnInit
FunctionEnd

; (installer-ui.nsh) 섹션은 Abort하지 않는다: 실패는 $CUI_Err에 남기고 결과 페이지가 그린다.
; 받기는 NSISdl 대신 cui::Download(WinHTTP, 시스템 프록시, 30초 무응답이면 끊음, [취소]) + 서명 확인
Section WebView2
  SetDetailsPrint none
  ${If} $CUI_Err != ""
  ${OrIf} $CUI_NeedWv2 <> 1
    Goto webview2_done
  ${EndIf}

  !if "${INSTALLWEBVIEW2MODE}" == "downloadBootstrapper"
    ; 받은 부트스트래퍼는 이 설치기만 쓰는 임시 폴더에 둔다(공용 $TEMP는 다른 프로세스가 같은 이름을 바꿔 둘 수 있다)
    InitPluginsDir
    StrCpy $6 "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
    Delete "$6"
    !insertmacro CUI_STAGE wv2-get
    StrCpy $7 "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
    !ifdef CUI_TEST
      cui::Opt "$CUI_Sim" "wv2url"
      Pop $0
      ${If} $0 != ""
        StrCpy $7 "$0"
      ${EndIf}
    !endif
    ${If} $CUI_Plain = 1
      NSISdl::download "$7" "$6"
      Pop $0
      ${If} $0 == "cancel"
        StrCpy $CUI_Err "cancel"
      ${ElseIf} $0 != "success"
        !insertmacro CUI_FAIL "webview2-download-failed" "$0"
      ${EndIf}
    ${Else}
      cui::Download "$7" "$6"
      Pop $0
      ${If} $0 == "cancel"
        StrCpy $CUI_Err "cancel"
      ${ElseIf} $0 != "ok"
        !insertmacro CUI_FAIL "webview2-download-failed" "$0"
      ${Else}
        cui::VerifyMs "$6"
        Pop $0
        !ifdef CUI_TEST
          ; 시험: 가짜 부트스트래퍼의 서명 확인을 건너뛴다(/CUISIM=wv2trust)
          cui::Opt "$CUI_Sim" "wv2trust"
          Pop $R8
          ${If} $R8 != ""
            StrCpy $0 "ok"
          ${EndIf}
        !endif
        ${If} $0 != "ok"
          !insertmacro CUI_FAIL "webview2-untrusted" "$0"
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ${If} $CUI_Err != ""
      Delete "$6"
      Goto webview2_done
    ${EndIf}
  !endif

  !if "${INSTALLWEBVIEW2MODE}" == "embedBootstrapper"
    InitPluginsDir
    StrCpy $6 "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
    Delete "$6"
    File "/oname=$6" "${WEBVIEW2BOOTSTRAPPERPATH}"
  !endif

  !if "${INSTALLWEBVIEW2MODE}" == "offlineInstaller"
    StrCpy $6 "$TEMP\MicrosoftEdgeWebView2RuntimeInstaller.exe"
    Delete "$6"
    File "/oname=$6" "${WEBVIEW2INSTALLERPATH}"
  !endif

  !if "${INSTALLWEBVIEW2MODE}" == "downloadBootstrapper"
    !define CUI_WV2_RUN
  !else if "${INSTALLWEBVIEW2MODE}" == "embedBootstrapper"
    !define CUI_WV2_RUN
  !else if "${INSTALLWEBVIEW2MODE}" == "offlineInstaller"
    !define CUI_WV2_RUN
  !endif
  !ifdef CUI_WV2_RUN
    ; $6 holds the path to the webview2 installer. 끝을 모르는 단계라 움직이는 불확정 막대와 경과 시간을 보인다(결정 29).
    ; 끝나지 않을 수 있는 단계라 [중지]와 시간 상한 30분을 둔다(결정 35, Win32 Progress Bars Cancel/Stop).
    ; 중지·상한이면 cui::RunWait가 부트스트래퍼와 그 자식 프로세스를 끝낸다
    !insertmacro CUI_STAGE wv2-install
    StrCpy $1 0
    !ifdef CUI_TEST
      cui::Opt "$CUI_Sim" "wv2url"
      Pop $0
      ${If} $0 != ""
        ; 시험: 부트스트래퍼 대신 시간만 쓰는 콘솔 프로그램(ping)을 같은 경로로 기다린다.
        ; wv2wait = 걸리는 ms(기본 3000), wv2limit = 시간 상한 ms(기본 30분)
        cui::Opt "$CUI_Sim" "wv2wait"
        Pop $0
        ${If} $0 == ""
          StrCpy $0 3000
        ${EndIf}
        ${If} $CUI_Plain = 1
          Sleep $0
          Goto webview2_ran
        ${EndIf}
        IntOp $0 $0 / 1000
        IntOp $0 $0 + 1
        cui::Opt "$CUI_Sim" "wv2limit"
        Pop $R7
        ${If} $R7 == ""
          StrCpy $R7 1800000
        ${EndIf}
        cui::RunWait '"$SYSDIR\PING.EXE" -n $0 127.0.0.1' $R7
        Pop $1
        Goto webview2_ran
      ${EndIf}
    !endif
    ${If} $CUI_Plain = 1
      ClearErrors
      ExecWait '"$6" ${WEBVIEW2INSTALLERARGS} /install' $1
      ${If} ${Errors}
        StrCpy $1 -1
      ${EndIf}
    ${Else}
      cui::RunWait '"$6" ${WEBVIEW2INSTALLERARGS} /install' 1800000
      Pop $1
    ${EndIf}
    webview2_ran:
    StrCpy $0 $1 6
    ${If} $1 == "stop"
      !insertmacro CUI_FAIL "webview2-install-stopped" "bootstrapper stopped by user"
    ${ElseIf} $1 == "timeout"
      !insertmacro CUI_FAIL "webview2-install-timeout" "bootstrapper still running after 30 min"
    ${ElseIf} $0 == "error:"
      !insertmacro CUI_FAIL "webview2-install-failed" "bootstrapper $1"
    ${ElseIf} $1 <> 0
      !insertmacro CUI_FAIL "webview2-install-failed" "bootstrapper exit $1"
    ${Else}
      StrCpy $CUI_Wv2Done 1
    ${EndIf}
  !endif

  webview2_done:
  ; (installer-ui.nsh) 최소 버전 갱신 경로는 MINIMUMWEBVIEW2VERSION이 빈 값이라 쓰지 않는다.
  ; 템플릿의 MB_ABORTRETRYIGNORE 상자는 지웠다(spec §5.8-6). 값을 쓰게 되면 $CUI_Err로 옮긴다
  !if "${MINIMUMWEBVIEW2VERSION}" != ""
    !error "MINIMUMWEBVIEW2VERSION: installer-ui.nsh 경로가 아직 없다"
  !endif
SectionEnd


Section Install
  SetDetailsPrint none
  ; (installer-ui.nsh) 앞 단계가 실패·취소면 아무것도 바꾸지 않는다
  ${If} $CUI_Err != ""
    Goto install_end
  ${EndIf}

  ; (installer-ui.nsh) 이번에 폴더를 새로 만드는지 기록(되돌릴 때 비어 있으면 지운다)
  ${If} $CUI_Plain <> 1
    cui::PrepareDir "$INSTDIR"
    Pop $0
  ${Else}
    Call CUI.PlainPrepareDir
  ${EndIf}
  SetOutPath $INSTDIR

  !ifmacrodef NSIS_HOOK_PREINSTALL
    !insertmacro NSIS_HOOK_PREINSTALL
  !endif

  ; (installer-ui.nsh) CheckIfAppIsRunning(MessageBox) 대신 앱 닫기 단계(Restart Manager, 비강제 → 강제)
  Call CUI.CloseApp

  ; (installer-ui.nsh) 옛 MSI 설치본 제거: 화면 설치에서는 첫 화면 알림이 동의를 받았으므로 /passive.
  ; 업데이트 창(/P)도 여기서 같은 인자·같은 결과 표로 지운다(/P 자체가 동의, 결정 8: 사람 입력 없음. 예전 템플릿 경로는
  ; 예/아니요 창을 띄웠다, app.md 구현 중 변경 140 (바)). 창을 숨기지 않으므로 끝난 뒤 앞으로 가져올 일도 없다
  ${If} $CUI_Err == ""
  ${AndIf} $WixMode = 1
  ${AndIfNot} ${Silent}
    !insertmacro CUI_STAGE msi
    StrCpy $0 ""
    !ifdef CUI_TEST
      cui::Opt "$CUI_Sim" "msi"
      Pop $0
      ${If} $0 == "1"
        StrCpy $0 0
      ${EndIf}
    !endif
    ${If} $0 == ""
      ReadRegStr $R1 HKLM "$CUI_WixKey" "UninstallString"
      ClearErrors
      ExecWait '$R1 /passive /norestart' $0
      ${If} ${Errors}
        StrCpy $0 -1
      ${EndIf}
    ${EndIf}
    ${If} $0 = 1602
      StrCpy $CUI_Err "msi-declined"
    ${ElseIf} $0 = 1618
      !insertmacro CUI_FAIL "msi-busy" "msiexec exit 1618"
    ${ElseIf} $0 <> 0
    ${AndIf} $0 <> 3010
      !insertmacro CUI_FAIL "msi-uninstall-failed" "msiexec exit $0"
    ${EndIf}
  ${EndIf}

  ; (installer-ui.nsh) 진행 시작 때 공간·쓰기 권한을 다시 잰다(아무것도 바꾸기 전, R4 여유 16MB)
  ${If} $CUI_Err == ""
  ${AndIf} $CUI_Plain <> 1
    IntOp $0 ${ESTIMATEDSIZE} + 16384
    IntOp $0 $0 * 1024
    cui::SpaceOk "$INSTDIR" "$0"
    Pop $0
    ${If} $0 == "0"
      !insertmacro CUI_FAIL "disk-full" "free space below need"
    ${EndIf}
    cui::CanWrite "$INSTDIR"
    Pop $0
    ${If} $0 == "0"
      !insertmacro CUI_FAIL "no-write-permission" "folder not writable"
    ${EndIf}
  ${EndIf}
  !ifdef CUI_TEST
    cui::Opt "$CUI_Sim" "fail"
    Pop $0
    ${If} $0 != ""
    ${AndIf} $CUI_Err == ""
      ; 시험: 파일을 하나 쓴 뒤 실패한 것처럼(되돌리기까지 실제로 돈다)
      StrCpy $CUI_Sim "$CUI_Sim,failafter:$0"
    ${EndIf}
  !endif

  ; (installer-ui.nsh) 파일 교체: 옛 파일을 비켜 두고(.cui-old) 새 파일을 쓴다. 실패하면 우리가 쓴 것만 되돌린다
  ${If} $CUI_Err == ""
    !insertmacro CUI_STAGE copy
    ${If} $CUI_Plain <> 1
      IntOp $0 ${ESTIMATEDSIZE} * 1024
      StrCpy $1 ""
      cui::Watch "$INSTDIR\${MAINBINARYNAME}.exe{{#each binaries}}|$INSTDIR\\{{this}}{{/each}}" "$0"
    ${EndIf}
  ${EndIf}
  SetOverwrite try

  ; Copy main executable
  !insertmacro CUI_REPLACE "$INSTDIR\${MAINBINARYNAME}.exe"
  ${If} $CUI_Err == ""
    File "${MAINBINARYSRCPATH}"
    !insertmacro CUI_FILE_CHECK
  ${EndIf}
  !ifdef CUI_TEST
    ; 시험: 파일 복사 도중에 멈춘다(/CUISIM=holdcopy:<ms>)
    cui::Opt "$CUI_Sim" "holdcopy"
    Pop $0
    ${If} $0 != ""
      Sleep $0
    ${EndIf}
    cui::Opt "$CUI_Sim" "failafter"
    Pop $0
    ${If} $0 != ""
      !insertmacro CUI_FAIL "$0" "simulated"
    ${EndIf}
  !endif

  ; Copy resources
  {{#each resources_dirs}}
    CreateDirectory "$INSTDIR\\{{this}}"
  {{/each}}
  {{#each resources}}
    !insertmacro CUI_REPLACE "$INSTDIR\\{{this.[1]}}"
    ${If} $CUI_Err == ""
      File /a "/oname={{this.[1]}}" "{{no-escape @key}}"
      !insertmacro CUI_FILE_CHECK
    ${EndIf}
  {{/each}}

  ; Copy external binaries
  {{#each binaries}}
    !insertmacro CUI_REPLACE "$INSTDIR\\{{this}}"
    ${If} $CUI_Err == ""
      File /a "/oname={{this}}" "{{no-escape @key}}"
      !insertmacro CUI_FILE_CHECK
    ${EndIf}
  {{/each}}

  ; Create uninstaller
  ; (installer-ui.nsh) 제거기도 같은 교체 규칙. 아래 레지스트리·바로 가기는 파일이 모두 성공한 뒤에만 쓴다
  !insertmacro CUI_REPLACE "$INSTDIR\uninstall.exe"
  ${If} $CUI_Err == ""
    WriteUninstaller "$INSTDIR\uninstall.exe"
    !insertmacro CUI_FILE_CHECK
  ${EndIf}
  SetOverwrite on
  ${If} $CUI_Plain <> 1
    cui::Watch "" 0
  ${EndIf}

  ; (installer-ui.nsh) 복사 단계의 [취소](결정 35, Win10 VM 실측 p90 약 5초). 여기가 되돌림 끝 지점이다:
  ; 그 전에 눌렀으면 아래에서 쓴 파일을 모두 되돌리고(옛 파일은 .cui-old에서 제자리로) 1602로 닫는다.
  ; 지나면 플러그인이 [취소]를 닫는다(같은 잠금 안에서 판정, ui.rs cancel_point·request_cancel).
  ; 옛 MSI 이전(WixMode)은 msi 단계가 옛 앱을 이미 지워 되돌릴 수 없으므로 복사 단계에 [취소]가 없다(ui.rs
  ; cancel_allowed의 msi_done). 여기서도 받지 않는다(v18 리뷰 progress/copy-cancel/wix-not-reversible)
  ${If} $CUI_Err == ""
  ${AndIf} $CUI_Plain <> 1
  ${AndIf} $PassiveMode <> 1
  ${AndIf} $WixMode <> 1
    cui::CancelPoint
    Pop $0
    ${If} $0 == "cancel"
      StrCpy $CUI_Err "cancel"
      StrCpy $CUI_Raw "cancelled during copy"
    ${EndIf}
  ${EndIf}
  !ifdef CUI_TEST
    ; 시험: 되돌림 끝 지점을 지난 뒤 멈춘다(/CUISIM=holdpost:<ms>). 이때 [취소]가 사라지고 포커스가 진행 막대로 가며,
    ; 늦게 누른 Esc를 받지 않고 설치가 끝나는지 본다(하네스 흐름 cancel)
    cui::Opt "$CUI_Sim" "holdpost"
    Pop $0
    ${If} $0 != ""
    ${AndIf} $CUI_Err == ""
      Sleep $0
    ${EndIf}
  !endif

  ${If} $CUI_Err != ""
    ${If} $CUI_Plain <> 1
      cui::Restore
      Pop $CUI_Rb
    ${Else}
      ; (installer-ui.nsh) 대체 경로도 같은 되돌리기(스크립트판, 우리가 쓴 파일만)
      Call CUI.PlainRestore
    ${EndIf}
    !ifdef CUI_TEST
      ; 시험: 되돌리기가 다 되지 않은 경우(/CUISIM=rbpartial:1, 실패 화면의 지금 상태 줄 cuiStatePartial*)
      cui::Opt "$CUI_Sim" "rbpartial"
      Pop $0
      ${If} $0 != ""
        StrCpy $CUI_Rb "partial"
      ${EndIf}
    !endif
    ; 취소했는데 되돌리기가 다 되지 않았으면 조용히 닫지 않는다: 원인을 모르는 실패로 알리고 지금 상태 줄
    ; (cuiStatePartialFirst·cuiStatePartialFixed)이 일부만 되돌렸다는 사실을 말한다
    ${If} $CUI_Err == "cancel"
    ${AndIf} $CUI_Rb == "partial"
      StrCpy $CUI_Err "unknown"
      StrCpy $CUI_Raw "cancelled during copy, rollback partial"
    ${EndIf}
    Goto install_end
  ${EndIf}
  ${If} $CUI_Plain <> 1
    cui::Commit
  ${Else}
    Call CUI.PlainCommit
  ${EndIf}

  ; Create file associations
  {{#each file_associations as |association| ~}}
    {{#each association.ext as |ext| ~}}
       !insertmacro APP_ASSOCIATE "{{ext}}" "{{or association.name ext}}" "{{association-description association.description ext}}" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0" "Open with ${PRODUCTNAME}" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    {{/each}}
  {{/each}}

  ; Register deep links
  {{#each deep_link_protocols as |protocol| ~}}
    WriteRegStr SHCTX "Software\Classes\\{{protocol}}" "URL Protocol" ""
    WriteRegStr SHCTX "Software\Classes\\{{protocol}}" "" "URL:${BUNDLEID} protocol"
    WriteRegStr SHCTX "Software\Classes\\{{protocol}}\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
    WriteRegStr SHCTX "Software\Classes\\{{protocol}}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  {{/each}}

  ; Save $INSTDIR in registry for future installations
  WriteRegStr SHCTX "${MANUPRODUCTKEY}" "" $INSTDIR
  ; (installer-ui.nsh) 게시자를 바꾸기 전 키는 새 키로 옮겼으니 지운다(옛 게시자 키는 비었을 때만)
  DeleteRegKey SHCTX "${LEGACY_MANUPRODUCTKEY}"
  DeleteRegKey /ifempty SHCTX "Software\${LEGACY_MANUFACTURER}"

  !if "${INSTALLMODE}" == "both"
    ; Save install mode to be selected by default for the next installation such as updating
    ; or when uninstalling
    WriteRegStr SHCTX "${UNINSTKEY}" $MultiUser.InstallMode 1
  !endif

  ; Remove old main binary if it doesn't match new main binary name
  ReadRegStr $OldMainBinaryName SHCTX "${UNINSTKEY}" "MainBinaryName"
  ${If} $OldMainBinaryName != ""
  ${AndIf} $OldMainBinaryName != "${MAINBINARYNAME}.exe"
    Delete "$INSTDIR\$OldMainBinaryName"
  ${EndIf}

  ; Save current MAINBINARYNAME for future updates
  WriteRegStr SHCTX "${UNINSTKEY}" "MainBinaryName" "${MAINBINARYNAME}.exe"

  ; Registry information for add/remove programs
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayIcon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr SHCTX "${UNINSTKEY}" "Publisher" "${MANUFACTURER}"
  WriteRegStr SHCTX "${UNINSTKEY}" "InstallLocation" "$\"$INSTDIR$\""
  WriteRegStr SHCTX "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\uninstall.exe$\""
  WriteRegDWORD SHCTX "${UNINSTKEY}" "NoModify" "1"
  WriteRegDWORD SHCTX "${UNINSTKEY}" "NoRepair" "1"

  ${GetSize} "$INSTDIR" "/M=uninstall.exe /S=0K /G=0" $0 $1 $2
  IntOp $0 $0 + ${ESTIMATEDSIZE}
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD SHCTX "${UNINSTKEY}" "EstimatedSize" "$0"

  !if "${HOMEPAGE}" != ""
    WriteRegStr SHCTX "${UNINSTKEY}" "URLInfoAbout" "${HOMEPAGE}"
    WriteRegStr SHCTX "${UNINSTKEY}" "URLUpdateInfo" "${HOMEPAGE}"
    WriteRegStr SHCTX "${UNINSTKEY}" "HelpLink" "${HOMEPAGE}"
  !endif

  ; Create start menu shortcut
  ; (installer-ui.nsh) 바로 가기를 새로 만들지 않는 경우(/UPDATE·/NS, 옛 MSI 이전이 아님: 아래 두 Function이 옛 대상만
  ; 고치고 돌아간다)에는 "바로 가기 만드는 중"이 사실이 아니므로 마무리 단계 글을 쓴다(결정 19, v8 리뷰
  ; progress/update-mode/shortcut-stage-label)
  StrCpy $R9 "shortcut"
  ${If} $WixMode = 0
    ${If} $UpdateMode = 1
    ${OrIf} $NoShortcutMode = 1
      StrCpy $R9 "finish"
    ${EndIf}
  ${EndIf}
  ${If} $R9 == "finish"
    !insertmacro CUI_STAGE finish
  ${Else}
    !insertmacro CUI_STAGE shortcut
  ${EndIf}
  !insertmacro MUI_STARTMENU_WRITE_BEGIN Application
    Call CreateOrUpdateStartMenuShortcut
  !insertmacro MUI_STARTMENU_WRITE_END

  ; (installer-ui.nsh) 바탕 화면 바로 가기: 화면 설치는 첫 화면 확인란이 켜져 있을 때만 만든다.
  ; 있던 바로 가기 때문에 켜져 보이던 확인란(다시 설치·업데이트, 결정 11·25)을 사용자가 끄면 이 설치본을 가리키는
  ; 바로 가기를 지운다(화면이 보인 상태와 결과를 맞춘다. /NS는 처음 값이 0이라 지우지 않는다).
  ; passive(/P)는 확인란을 볼 기회가 없으므로 화면 설치의 기본값($CUI_Shortcut: 처음 설치 끔, 그 밖은 지금 바로 가기
  ; 유무, CUI.OnInit)을 그대로 따른다(결정 25 옵트인, 지운 바로 가기를 되살리지 않음). 있으면 대상만 고친다.
  ; silent(/S)는 배포 계약으로 예전과 같다(결정 38: /NS로 끈다. /UPDATE·/NS면 CreateOrUpdateDesktopShortcut이 스스로 건너뛴다)
  ${If} $CUI_Shortcut = 1
  ${OrIf} ${Silent}
    Call CreateOrUpdateDesktopShortcut
  ${ElseIf} $CUI_ScInit = 1
    !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
      Delete "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}

  !insertmacro CUI_STAGE finish
  !ifmacrodef NSIS_HOOK_POSTINSTALL
    !insertmacro NSIS_HOOK_POSTINSTALL
  !endif
  ${If} $CUI_Plain <> 1
    cui::Complete
  ${EndIf}
  !ifdef CUI_TEST
    cui::Opt "$CUI_Sim" "slow"
    Pop $0
    ${If} $0 != ""
      Sleep 1500
    ${EndIf}
  !endif

  install_end:
  !insertmacro CUI_PLOG "section-end plain=$CUI_Plain err=$CUI_Err rb=$CUI_Rb"
  ; (installer-ui.nsh) 진행이 끝나면 결과 페이지로 바로 넘어간다
  SetAutoClose true
SectionEnd

Function .onInstSuccess
  ; (installer-ui.nsh) 섹션은 Abort하지 않으므로 실패도 여기로 온다. silent는 콘솔·종료 코드만 남긴다
  ${If} $CUI_Err != ""
    ${If} ${Silent}
      Call CUI.SilentFail
    ${EndIf}
    Return
  ${EndIf}
  ; Check for `/R` flag only in silent and passive installers because
  ; GUI installer has a toggle for the user to (re)start the app
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    ${GetOptions} $CMDLINE "/R" $R0
    ${IfNot} ${Errors}
      ${GetOptions} $CMDLINE "/ARGS" $R0
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "$R0"
    ${EndIf}
  ${EndIf}
  ; (installer-ui.nsh) 화면 설치의 앱 열기는 결과 페이지가 맡는다(첫 화면 스위치)
FunctionEnd

Function un.onInit
  !insertmacro SetContext

  !if "${INSTALLMODE}" == "both"
    !insertmacro MULTIUSER_UNINIT
  !endif

  !insertmacro MUI_UNGETLANGUAGE

  ${GetOptions} $CMDLINE "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}

  ; (installer-ui.nsh) 설치기·제거기 동시 실행 막기(#309)
  !insertmacro CUI_SINGLE_INSTANCE

  ; (installer-ui.nsh)
  Call un.CUI.OnInit
FunctionEnd

Section Uninstall
  SetDetailsPrint none

  !ifmacrodef NSIS_HOOK_PREUNINSTALL
    !insertmacro NSIS_HOOK_PREUNINSTALL
  !endif

  ; (installer-ui.nsh) CheckIfAppIsRunning(MessageBox) 대신 앱 닫기 단계
  Call un.CUI.CloseApp
  ${If} $CUI_Err != ""
    Goto uninstall_end
  ${EndIf}

  ; Delete the app directory and its content from disk
  ; (installer-ui.nsh) 지운 뒤에도 남으면(다른 프로그램이 잡고 있음) file-locked로 멈추고 레지스트리는 그대로 둔다
  !insertmacro CUI_STAGE un-files
  !insertmacro CUI_UNDEL "$INSTDIR\${MAINBINARYNAME}.exe"

  ; Delete resources
  {{#each resources}}
    !insertmacro CUI_UNDEL "$INSTDIR\\{{this.[1]}}"
  {{/each}}

  ; Delete external binaries
  {{#each binaries}}
    !insertmacro CUI_UNDEL "$INSTDIR\\{{this}}"
  {{/each}}
  !ifdef CUI_TEST
    cui::Opt "$CUI_Sim" "fail"
    Pop $0
    ${If} $0 != ""
      !insertmacro CUI_FAIL "$0" "simulated"
    ${EndIf}
  !endif
  ${If} $CUI_Err != ""
    Goto uninstall_end
  ${EndIf}

  ; Delete app associations
  {{#each file_associations as |association| ~}}
    {{#each association.ext as |ext| ~}}
      !insertmacro APP_UNASSOCIATE "{{ext}}" "{{or association.name ext}}"
    {{/each}}
  {{/each}}

  ; Delete deep links
  {{#each deep_link_protocols as |protocol| ~}}
    ReadRegStr $R7 SHCTX "Software\Classes\\{{protocol}}\shell\open\command" ""
    ${If} $R7 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
      DeleteRegKey SHCTX "Software\Classes\\{{protocol}}"
    ${EndIf}
  {{/each}}


  ; Delete uninstaller
  Delete "$INSTDIR\uninstall.exe"
  ; (installer-ui.nsh) 지난 설치가 지우지 못하고 남긴 교체 사본. 설치 Section이 CUI_REPLACE로 비켜 두는 파일만
  ; 이름 그대로 지운다(와일드카드는 사용자가 둔 같은 꼴의 파일까지 지운다)
  Delete "$INSTDIR\${MAINBINARYNAME}.exe.cui-old"
  {{#each resources}}
  Delete "$INSTDIR\\{{this.[1]}}.cui-old"
  {{/each}}
  {{#each binaries}}
  Delete "$INSTDIR\\{{this}}.cui-old"
  {{/each}}
  Delete "$INSTDIR\uninstall.exe.cui-old"

  {{#each resources_ancestors}}
  RMDir /REBOOTOK "$INSTDIR\\{{this}}"
  {{/each}}
  RMDir "$INSTDIR"

  ; Remove shortcuts if not updating
  !insertmacro CUI_STAGE un-shortcut
  ${If} $UpdateMode <> 1
    !insertmacro DeleteAppUserModelId

    ; Remove start menu shortcut
    !insertmacro MUI_STARTMENU_GETFOLDER Application $AppStartMenuFolder
    !insertmacro IsShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
      Delete "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
      RMDir "$SMPROGRAMS\$AppStartMenuFolder"
    ${EndIf}
    !insertmacro IsShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    ${EndIf}

    ; Remove desktop shortcuts
    !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
      Delete "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}

  ; Remove registry information for add/remove programs
  !if "${INSTALLMODE}" == "both"
    DeleteRegKey SHCTX "${UNINSTKEY}"
  !else if "${INSTALLMODE}" == "perMachine"
    DeleteRegKey HKLM "${UNINSTKEY}"
  !else
    DeleteRegKey HKCU "${UNINSTKEY}"
  !endif

  ; Removes the Autostart entry for ${PRODUCTNAME} from the HKCU Run key if it exists.
  ; This ensures the program does not launch automatically after uninstallation if it exists.
  ; If it doesn't exist, it does nothing.
  ; We do this when not updating (to preserve the registry value on updates)
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
  ${EndIf}

  ; Delete app data if the checkbox is selected
  ; and if not updating
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    ; Clear the install location $INSTDIR from registry
    DeleteRegKey SHCTX "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty SHCTX "${MANUKEY}"

    ; Clear the install language from registry
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" "Installer Language"
    DeleteRegKey /ifempty HKCU "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${MANUKEY}"

    SetShellVarContext current
    !insertmacro CUI_STAGE un-data
    ; (installer-ui.nsh) 새 폴더와 옛 폴더(${BUNDLEID})를 모두 지운다. 앱을 닫은 직후 WebView2 프로세스·백신이 파일을 잠깐
    ; 잡을 수 있어 남은 것이 있으면 200ms 간격으로 최대 25번(약 5초) 다시 해 본다(CUI_UNDEL과 같은 규칙).
    ; 그래도 남으면 예전처럼 성공으로 끝난다: 앱은 이미 지워졌고, 실패 화면의 원인·지금 상태 글은 앱 파일 얘기라 맞지 않는다
    StrCpy $R9 0
    ${Do}
      StrCpy $R8 0
      !ifdef CUI_OWN_DATADIR
        !insertmacro CUI_DEL_ROAMING "$APPDATA\${DATADIRNAME}"
        ; Local: 기본 설치 폴더이기도 하다. 앱 데이터인 세 폴더만 통째로 지운다
        !insertmacro CUI_DEL_TREE "$LOCALAPPDATA\${DATADIRNAME}\User Data"
        !insertmacro CUI_DEL_TREE "$LOCALAPPDATA\${DATADIRNAME}\logs"
        !insertmacro CUI_DEL_TREE "$LOCALAPPDATA\${DATADIRNAME}\cache"
      !endif
      ; 옛 폴더(시험용 빌드에는 지금 폴더): 이전이 받은 영상과 모르는 파일을 일부러 남겨 두므로 같은 규칙으로 지운다
      !insertmacro CUI_DEL_ROAMING "$APPDATA\${BUNDLEID}"
      !insertmacro CUI_DEL_TREE "$LOCALAPPDATA\${BUNDLEID}\EBWebView"
      !insertmacro CUI_DEL_TREE "$LOCALAPPDATA\${BUNDLEID}\logs"
      !insertmacro CUI_DEL_TREE "$LOCALAPPDATA\${BUNDLEID}\channels"
      ${If} $R8 = 0
      ${OrIf} $R9 >= 25
        ${ExitDo}
      ${EndIf}
      Sleep 200
      IntOp $R9 $R9 + 1
    ${Loop}
    RMDir "$APPDATA\${BUNDLEID}"
    RMDir "$LOCALAPPDATA\${BUNDLEID}"
    !ifdef CUI_OWN_DATADIR
      ; 이전 표식은 나머지를 다 지웠을 때만 마지막에 지운다: 옛 폴더에 파일이 남았는데 표식이 없으면 다시 설치한 앱이
      ; 지우기로 한 옛 데이터를 새 폴더로 옮겨 되살린다(crates/shell/src/data_dir.rs MARKER_FILE)
      ${If} $R8 = 0
        !insertmacro CUI_DEL_DATA "$APPDATA\${DATADIRNAME}" "data-dir.json"
      ${EndIf}
      RMDir "$APPDATA\${DATADIRNAME}"
      RMDir "$LOCALAPPDATA\${DATADIRNAME}"
    !endif
    ; 위의 설치 폴더 지우기는 앱 데이터가 안에 있어 실패했을 수 있다. 비었을 때만 다시 지운다
    RMDir "$INSTDIR"
    ClearErrors
    !insertmacro CUI_PLOG "un-data left=$R8 tries=$R9"
  ${EndIf}

  !insertmacro CUI_STAGE finish
  !ifmacrodef NSIS_HOOK_POSTUNINSTALL
    !insertmacro NSIS_HOOK_POSTUNINSTALL
  !endif
  ${If} $CUI_Plain <> 1
    cui::Complete
  ${EndIf}

  uninstall_end:
  !insertmacro CUI_PLOG "un-section-end plain=$CUI_Plain err=$CUI_Err"
  ; (installer-ui.nsh) 진행이 끝나면 결과 페이지로 바로 넘어간다
  SetAutoClose true
SectionEnd

; (installer-ui.nsh) 이전 설치 위치를 $4로. 지금 설치본의 제거 항목(Uninstall 키 InstallLocation, 따옴표로 감쌈)을
; 먼저 따른다: 위치 기억 키(Software\<게시자>\<제품>)는 데이터를 남기는 제거 뒤에도 남아, 그 뒤 다른 폴더에 깐
; 설치본보다 앞서면 업데이트가 엉뚱한 폴더로 가고 실행 중인 앱을 놓쳤다(v3-6a393bb0 07·08). 제거 항목이 없을 때만
; 새 키, 그다음 게시자를 바꾸기 전 키(github)를 읽는다. 설치가 끝나면 새 키는 실제 위치로 다시 쓴다(MANUPRODUCTKEY)
Function ReadPreviousInstallLocation
  Push $5
  ReadRegStr $4 SHCTX "${UNINSTKEY}" "InstallLocation"
  StrCpy $5 $4 1
  StrCmp $5 '"' 0 +3
    StrCpy $4 $4 "" 1
    StrCpy $4 $4 -1
  StrCmp $4 "" 0 +4
    ReadRegStr $4 SHCTX "${MANUPRODUCTKEY}" ""
    StrCmp $4 "" 0 +2
      ReadRegStr $4 SHCTX "${LEGACY_MANUPRODUCTKEY}" ""
  Pop $5
FunctionEnd

Function RestorePreviousInstallLocation
  Call ReadPreviousInstallLocation
  StrCmp $4 "" +2 0
    StrCpy $INSTDIR $4
FunctionEnd

Function Skip
  Abort
FunctionEnd

; (installer-ui.nsh) SkipIfPassive·un.SkipIfPassive는 쓰는 페이지가 없어져 지웠다(makensis 6010 경고). 각 화면 함수가 passive를 스스로 건너뛴다

Function CreateOrUpdateStartMenuShortcut
  ; We used to use product name as MAINBINARYNAME
  ; migrate old shortcuts to target the new MAINBINARYNAME
  StrCpy $R0 0

  !insertmacro IsShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
  Pop $0
  ${If} $0 = 1
    !insertmacro SetShortcutTarget "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $R0 1
  ${EndIf}

  !insertmacro IsShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
  Pop $0
  ${If} $0 = 1
    !insertmacro SetShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    StrCpy $R0 1
  ${EndIf}

  ${If} $R0 = 1
    Return
  ${EndIf}

  ; Skip creating shortcut if in update mode or no shortcut mode
  ; but always create if migrating from wix
  ${If} $WixMode = 0
    ${If} $UpdateMode = 1
    ${OrIf} $NoShortcutMode = 1
      Return
    ${EndIf}
  ${EndIf}

  !if "${STARTMENUFOLDER}" != ""
    CreateDirectory "$SMPROGRAMS\$AppStartMenuFolder"
    CreateShortcut "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\$AppStartMenuFolder\${PRODUCTNAME}.lnk"
  !else
    CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  !endif
FunctionEnd

Function CreateOrUpdateDesktopShortcut
  ; We used to use product name as MAINBINARYNAME
  ; migrate old shortcuts to target the new MAINBINARYNAME
  !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\$OldMainBinaryName"
  Pop $0
  ${If} $0 = 1
    !insertmacro SetShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Return
  ${EndIf}

  ; Skip creating shortcut if in update mode or no shortcut mode
  ; but always create if migrating from wix
  ${If} $WixMode = 0
    ${If} $UpdateMode = 1
    ${OrIf} $NoShortcutMode = 1
      Return
    ${EndIf}
  ${EndIf}

  CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
FunctionEnd

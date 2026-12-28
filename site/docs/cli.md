# 명령줄로 다운로드
요지: 터미널이나 스크립트에서 영상을 받습니다.
수정: 2026-12-28
관련: download, range

앱과 같은 로그인과 설정을 씁니다. 앱을 닫은 뒤 쓰세요. 생방송은 앱에서 녹화하세요.

```
chzzk-app info https://chzzk.naver.com/video/1234567
chzzk-app download https://chzzk.naver.com/video/1234567 --quality 720p
```

## 실행 파일 {#setup}

: 운영체제별 실행 파일
| 운영체제 | 실행 파일 |
|---|---|
| Windows | 설치 폴더의 `chzzk-cli.exe`. 보통 `%LOCALAPPDATA%\VOD Clip Downloader`(0.20.0 이하에서 처음 설치했다면 `VOD 클립 다운로더`), MSI는 `C:\Program Files\VOD 클립 다운로더`에 있습니다. |
| macOS | `/Applications/VOD 클립 다운로더.app/Contents/MacOS/chzzk-app` |
| Linux | 설치한 `chzzk-app` 또는 AppImage 파일 |

이 문서의 예시는 `chzzk-app`입니다. Windows에서는 `chzzk-cli.exe`로 바꿔 쓰세요.

## 명령 {#commands}

: 명령 목록
| 명령 | 하는 일 |
|---|---|
| `download 주소` | 영상을 받습니다. 주소를 여럿 주면 차례로 받습니다. |
| `info 주소` | 제목과 화질 목록을 보여 줍니다. |
| `status` | 로그인 상태와 앱 버전을 보여 줍니다. |
| `login` | 이 컴퓨터의 브라우저를 열어 로그인합니다. |
| `help` | 사용법을 보여 줍니다. |

## 옵션 {#options}

: download 옵션
| 옵션 | 하는 일 |
|---|---|
| `--quality 라벨` | 화질을 고릅니다(예: 1080p). |
| `--out 폴더` | 저장 폴더를 정합니다. |
| `--range 시작-끝` | 빠른 다시보기와 일반 VOD의 구간만 받습니다(예: 1:00-2:30). |
| `--rate 속도` | 영상 하나의 최대 속도를 정합니다(예: 5m, 800k). |
| `--overwrite` | 같은 이름의 파일을 덮어씁니다. 없으면 건너뜁니다. |
| `--audio` | 일반 VOD의 오디오만 받습니다. --quality와 함께 쓸 수 없습니다. |

## 일시정지와 종료 코드 {#exit-codes}

[[Ctrl+C]]를 한 번 누르면 받던 파일을 남기고 멈춥니다. 같은 명령을 다시 실행하면 이어받습니다.

: 종료 코드
| 코드 | 뜻 |
|---|---|
| 0 | 성공 |
| 1 | 실패 |
| 2 | 사용법 오류 |
| 3 | 로그인 필요 |
| 4 | 받을 수 없는 영상 |
| 5 | 앱이 열려 있음 |
| 130 | [[Ctrl+C]]로 일시정지 |

## PowerShell에서 한글이 깨질 때 {#powershell}

아래 명령을 먼저 실행하세요.

```
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
```

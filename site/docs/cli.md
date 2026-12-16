# 명령줄로 받기
요지: 창을 열지 않고 터미널에서 영상을 받습니다. 앱과 같은 로그인과 설정을 씁니다.
수정: 2026-12-16
관련: download, range, install

## 준비 {#setup}

명령줄 기능은 앱 안에 들어 있습니다. 따로 설치할 것은 없습니다. 앱과 같은 로그인과 같은 설정을 쓰고, 내 채널과 맡은 채널의 영상만 받을 수 있습니다.

> [!주의]
> 앱이 열려 있으면 명령줄 기능이 실행되지 않습니다. 앱을 닫은 뒤 쓰세요.

: 운영체제별 실행 파일
| 운영체제 | 실행 파일 |
|---|---|
| Windows | 설치 폴더의 `chzzk-cli.exe`. 설치 프로그램(.exe)으로 설치했으면 보통 `%LOCALAPPDATA%\VOD 클립 다운로더`, MSI로 설치했으면 보통 `C:\Program Files\VOD 클립 다운로더`에 있습니다. |
| macOS | `/Applications/VOD 클립 다운로더.app/Contents/MacOS/chzzk-app` |
| Linux | 설치한 `chzzk-app` 또는 AppImage 파일 |

- Windows에서는 `chzzk-app.exe`가 아니라 `chzzk-cli.exe`를 쓰세요.
- macOS에서는 앱을 한 번 연 뒤에 쓰세요. 처음 열기 전이면 [macOS에 설치하기](/docs/install#macos)를 먼저 마치세요.
- 이 문서의 예시는 `chzzk-app`으로 적었습니다. Windows에서는 `chzzk-cli.exe`로 바꿔 읽으세요.

설치할 때 명령 경로에는 등록하지 않습니다. macOS에서 자주 쓴다면 터미널 설정 파일에 아래처럼 한 줄을 더하세요.

```
alias chzzk="/Applications/VOD 클립 다운로더.app/Contents/MacOS/chzzk-app"
```

Windows PowerShell 5에서 출력을 다른 명령으로 넘길 때 한글이 깨지면 아래 명령을 먼저 실행하세요.

```
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
```

## 로그인 {#login}

앱에서 이미 로그인했다면 그대로 씁니다. 앱 없이 로그인하려면 `login`을 실행하세요. 이 컴퓨터의 브라우저가 열리고, 로그인을 마치면 명령줄로 돌아옵니다.

```
chzzk-app login
```

- 브라우저가 이 컴퓨터에 있어야 합니다. 화면이 없는 기기에서는 로그인할 수 없습니다.
- 로그인을 기다리는 동안 [[Ctrl+C]]를 누르면 그만둡니다.

## 명령 {#commands}

: 명령 목록
| 명령 | 하는 일 |
|---|---|
| `download 주소` | 영상을 받습니다. 주소를 여럿 주면 차례로 받습니다. |
| `info 주소` | 제목·채널·종류·화질 목록과 받을 수 있는지를 보여 줍니다. 받지는 않습니다. |
| `status` | 로그인 상태와 앱 버전을 보여 줍니다. |
| `login` | 브라우저를 열어 로그인합니다. |
| `help` | 사용법을 보여 줍니다. `help download`처럼 명령 하나만 볼 수도 있습니다. |

```
chzzk-app info https://chzzk.naver.com/video/1234567
chzzk-app download https://chzzk.naver.com/video/1234567 --quality 720p
chzzk-app status
```

- `download`는 받은 파일의 경로를 한 줄씩 출력하고, 진행은 따로 보여 줍니다.
- 받다 만 파일이 있으면 이어받습니다.
- 받은 기록은 앱의 다운로드 목록에도 남고, 마지막으로 고른 화질과 최근 영상도 앱과 같이 바뀝니다.
- 생방송은 명령줄에서 녹화할 수 없습니다. 앱에서 녹화하세요.

## 옵션 {#options}

`download`에 붙이는 옵션입니다.

: download 옵션
| 옵션 | 하는 일 |
|---|---|
| `--quality 라벨` | 화질을 고릅니다(예: 1080p). 없으면 앱과 같은 기본 화질입니다. |
| `--out 폴더` | 저장 폴더를 정합니다. 없으면 앱 설정의 저장 폴더입니다. |
| `--range 시작-끝` | 빠른 다시보기의 구간만 받습니다(예: 1:00-2:30). 끝을 비우면 끝까지입니다. |
| `--rate 속도` | 이번 실행에서 영상 하나의 속도 상한을 정합니다(예: 5m, 800k). 설정은 바뀌지 않습니다. |
| `--overwrite` | 같은 이름의 파일이 있으면 덮어씁니다. 이 옵션이 없으면 그 영상은 받지 않고 건너뜁니다. |
| `--audio` | 영상 없이 오디오만 .m4a로 받습니다. 일반 VOD만 되고 --quality와 함께 쓸 수 없습니다. |

```
chzzk-app download https://chzzk.naver.com/video/1234567 --audio --out 다른폴더
```

구간을 고르는 자세한 규칙은 [구간만 받기와 미리보기](/docs/range#range)를 보세요.

## 종료 코드 {#exit-codes}

스크립트에서 결과를 가를 때 씁니다.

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

## Ctrl+C로 일시정지 {#stop}

받는 중에 [[Ctrl+C]]를 한 번 누르면 받던 파일을 남기고 멈춥니다. 같은 명령을 다시 실행하면 이어받습니다. 두 번 누르면 바로 끝냅니다.

명령줄에서 받는 중에는 앱을 열 수 없습니다. 받기가 끝난 뒤 여세요.

문제가 생기면 앱을 열어 설정 › 정보의 [문제 보고용 정보 복사]를 누른 뒤 [문의 메일](mailto:chanuuuu@naver.com)로 보내세요.

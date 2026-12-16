# 명령줄에서 막혔을 때

명령을 실행해도 영상을 받지 못하거나 종료 코드가 0이 아닙니다.

명령줄은 앱과 같은 로그인과 같은 설정을 쓰고, 내 채널과 맡은 채널의 영상만 받습니다. 앱이 열려 있으면 실행되지 않으니 앱을 닫은 뒤 쓰세요. 앱에서 이미 로그인했다면 다시 로그인하지 않아도 됩니다.

- Windows: 설치 폴더의 `chzzk-cli.exe`를 쓰세요. `chzzk-app.exe`가 아닙니다. 설치 프로그램(.exe)으로 설치했으면 보통 `%LOCALAPPDATA%\VOD 클립 다운로더`, MSI로 설치했으면 보통 `C:\Program Files\VOD 클립 다운로더` 폴더에 있습니다.
- macOS: 앱을 한 번 연 뒤 `/Applications/VOD 클립 다운로더.app/Contents/MacOS/chzzk-app`을 쓰세요.
- Linux: 설치한 `chzzk-app`이나 AppImage 파일을 그대로 쓰세요.

아래는 macOS와 Linux의 예입니다. Windows에서는 `chzzk-app` 대신 `chzzk-cli.exe`를 쓰세요.

```
chzzk-app login
chzzk-app download https://chzzk.naver.com/video/1234567
```

받는 중에 [[Ctrl+C]]를 한 번 누르면 받던 파일을 남기고 일시정지합니다. 같은 명령을 다시 실행하면 이어받습니다.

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

명령과 옵션 전체, 명령 경로 등록, PowerShell에서 한글이 깨질 때의 설정은 [명령줄로 받기](/docs/cli) 문서에 있습니다.

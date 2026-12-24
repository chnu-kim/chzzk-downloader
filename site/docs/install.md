# 설치와 업데이트
요지: 내 컴퓨터에 앱을 설치합니다.
수정: 2026-12-25
관련: start

macOS 13.3 이상(Apple Silicon), Windows 10 이상, Ubuntu 22.04 이상에서 씁니다. 휴대폰에는 설치할 수 없습니다.

## Windows에 설치하기 {#windows}

1. [설치 파일](/download)에서 EXE를 받아 여세요.
2. ‘PC 보호’ 창에서 ‘추가 정보’를 누르세요.
3. 창 아래에 나타난 ‘실행’을 누르세요.
4. 설치 프로그램의 안내에 따라 설치를 마치세요.

아직 널리 알려지지 않은 프로그램이라 Windows가 한 번 더 묻습니다.

> [!주의]
> 스마트 앱 컨트롤이 켜져 있으면 설치할 수 없습니다. Windows 버전에 따라 한 번 끄면 Windows를 새로 설치해야 다시 켤 수 있으니, 끄기 전에 이 점을 확인하세요.

## macOS에 설치하기 {#macos}

1. [설치 파일](/download)에서 DMG를 받아 여세요.
2. 앱을 ‘응용 프로그램’ 폴더로 옮기세요.
3. 터미널을 열고 아래 명령을 붙여넣어 실행하세요.
   ```
   xattr -dr com.apple.quarantine "/Applications/VOD 클립 다운로더.app"
   ```
4. ‘응용 프로그램’ 폴더에서 앱을 여세요.

Apple 공증을 받지 않은 앱이라 3단계를 하지 않으면 손상되었다는 경고가 나옵니다. 명령은 ‘인터넷에서 받은 파일’ 표시만 지웁니다.

## Linux에 설치하기 {#linux}

[설치 파일](/download)에서 AppImage나 deb를 받으세요. `버전` 자리에는 받은 파일의 버전을 넣습니다.

### AppImage {#appimage}

Ubuntu 24.04에서는 libfuse2 대신 libfuse2t64를 설치하세요.

```
sudo apt install libfuse2
chmod +x chzzk-downloader_버전_linux-x86_64.AppImage
./chzzk-downloader_버전_linux-x86_64.AppImage
```

### deb {#deb}

```
sudo apt install ./chzzk-downloader_버전_linux-x86_64.deb
```

## 업데이트 {#update}

새 버전이 나오면 창 위쪽에 안내가 보입니다. [지금 업데이트]를 누르면 설치하고 다시 시작합니다. 받던 영상은 다시 시작한 뒤 이어받을 수 있고, 녹화 중인 방송은 그때까지 저장하고 마칩니다.

안내가 없거나 앱에 로그인할 수 없으면 [설치 파일](/download)에서 새 버전을 받아 설치하세요.

## 설치 파일 확인 {#verify}

꼭 하지 않아도 됩니다. 아래 명령으로 나온 값이 [설치 파일](/download)의 ‘설치 파일 확인’에 있는 값과 같으면 올바른 파일입니다. 다르면 열지 말고 다시 받으세요.

: 운영체제별 SHA-256 계산 명령
| 운영체제 | 명령 |
|---|---|
| macOS | `shasum -a 256 파일_이름` |
| Windows | `Get-FileHash 파일_이름 -Algorithm SHA256`(PowerShell) |
| Linux | `sha256sum 파일_이름` |

## 지우기 {#uninstall}

Windows는 Windows 설정 › 앱 › 설치된 앱에서 지우고, macOS는 앱을 휴지통으로 옮깁니다. Linux는 AppImage 파일을 지우거나 설치할 때 쓴 패키지 관리자로 지웁니다. 받은 영상은 그대로 남습니다.

설정과 로그인 상태까지 지우려면 앱을 지우기 전에 [로그아웃…]을 누르고, 설정 › 정보의 [설정 폴더 열기]로 연 폴더를 앱을 지운 뒤 함께 지우세요.

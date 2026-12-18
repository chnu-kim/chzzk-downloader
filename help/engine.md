# 화면 일부가 다르게 보일 때

앱 화면은 운영체제에 들어 있는 웹 구성요소로 그립니다. 이 구성요소가 오래되면 앱 위쪽에 안내가 나오고 화면 일부가 다르게 보일 수 있습니다.

## Windows {#engine-windows}

1. 앱을 닫았다가 다시 여세요.
2. 안내가 그대로 보이면 [Microsoft Edge WebView2 페이지](https://developer.microsoft.com/microsoft-edge/webview2/)에서 WebView2 런타임을 설치하세요.

## macOS {#engine-macos}

앱 화면은 Safari와 같은 웹 구성요소로 그립니다. 시스템 설정 › 일반 › 소프트웨어 업데이트에서 macOS를 최신으로 업데이트하세요.

## Linux {#engine-linux}

deb 패키지로 설치했다면 배포판에 맞는 명령을 터미널에 붙여넣으세요.

Debian·Ubuntu

```
sudo apt upgrade
```

Fedora

```
sudo dnf upgrade
```

Arch

```
sudo pacman -Syu
```

AppImage 파일로 실행했다면 위 명령으로는 바뀌지 않습니다. AppImage에는 웹 구성요소가 함께 들어 있으므로 설정 › 정보에서 [업데이트 확인]을 눌러 앱을 최신 버전으로 업데이트하세요.

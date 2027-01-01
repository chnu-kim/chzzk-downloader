// 웹 화면에서 데스크톱 앱을 여는 주소(ADR-1001). 앱은 창을 띄우고 그 채널이 맡은 채널이면 그 채널로 바꾸기만 한다.
// 스킴 이름은 app/src-tauri/tauri.conf.json `plugins.deep-link`와 app/src-tauri/src/deep_link.rs에도 있다(그쪽 시험이 이 파일과 대조한다).
import type { EntryContext } from "./entry";

export const APP_SCHEME = "vod-clip-downloader";

/** 그 채널을 여는 주소. id는 저장소가 준 채널 ID(소문자 hex 32자)다 */
export const appChannelLink = (channelId: string): string => `${APP_SCHEME}://channel/${channelId}`;

/** 이 기기에 앱을 설치할 수 있다(Windows·macOS·Linux). 앱 안 브라우저는 다른 앱을 여는 주소를 막는 일이 많아 뺀다 */
export const canOpenApp = (e: EntryContext): boolean => e.kind === "desktop" && e.os !== null && e.os !== "other" && e.inApp === null;

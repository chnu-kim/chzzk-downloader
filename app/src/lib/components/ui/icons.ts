// 아이콘 원천(docs/design/system/foundations.md §9). Lucide(ISC, 일부 Feather MIT) lucide-static의 SVG를 그대로 벤더링했다.
// 고지는 licenses/lucide.txt와 설정 › 정보. 모든 도형(circle·rect·line)은 path d로 바꿨다: 굵기는 CSS
// `.icon path { stroke-width: var(--icon-stroke) }`가, 화면 px 고정은 Icon.svelte의 path마다 붙은 vector-effect가 맡는다(DI3).
// 항목마다 { set, name, version } 메타가 있고 버전은 하나다(design-icons DI1). 새 아이콘은 foundations §9.1 은유 표에 먼저 넣는다.
// 다시 만들기: lucide-static@<version>의 icons/<name>.svg에서 요소를 path d로 옮긴다(좌표·순서 그대로).

export interface IconDef {
  set: 'lucide';
  name: string;
  version: string;
  /** stroke로 그리는 path d. fill·stroke·stroke-width 속성은 두지 않는다 */
  paths: readonly string[];
}

export const ICON_SET_VERSION = '1.48.0';

export const ICONS = {
  x: { set: 'lucide', name: 'x', version: '1.48.0', paths: [
    'M18 6 6 18',
    'm6 6 12 12',
  ] },
  ellipsis: { set: 'lucide', name: 'ellipsis', version: '1.48.0', paths: [
    'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z',
    'M18 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z',
    'M4 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z',
  ] },
  'chevron-down': { set: 'lucide', name: 'chevron-down', version: '1.48.0', paths: [
    'm6 9 6 6 6-6',
  ] },
  'chevron-up': { set: 'lucide', name: 'chevron-up', version: '1.48.0', paths: [
    'm18 15-6-6-6 6',
  ] },
  'chevron-left': { set: 'lucide', name: 'chevron-left', version: '1.48.0', paths: [
    'm15 18-6-6 6-6',
  ] },
  'chevron-right': { set: 'lucide', name: 'chevron-right', version: '1.48.0', paths: [
    'm9 18 6-6-6-6',
  ] },
  eye: { set: 'lucide', name: 'eye', version: '1.48.0', paths: [
    'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0',
    'M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z',
  ] },
  'eye-off': { set: 'lucide', name: 'eye-off', version: '1.48.0', paths: [
    'M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49',
    'M14.084 14.158a3 3 0 0 1-4.242-4.242',
    'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143',
    'm2 2 20 20',
  ] },
  'arrow-left': { set: 'lucide', name: 'arrow-left', version: '1.48.0', paths: [
    'm12 19-7-7 7-7',
    'M19 12H5',
  ] },
  settings: { set: 'lucide', name: 'settings', version: '1.48.0', paths: [
    'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915',
    'M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z',
  ] },
  download: { set: 'lucide', name: 'download', version: '1.48.0', paths: [
    'M12 15V3',
    'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
    'm7 10 5 5 5-5',
  ] },
  pause: { set: 'lucide', name: 'pause', version: '1.48.0', paths: [
    'M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1z',
    'M6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1z',
  ] },
  play: { set: 'lucide', name: 'play', version: '1.48.0', paths: [
    'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z',
  ] },
  'rotate-cw': { set: 'lucide', name: 'rotate-cw', version: '1.48.0', paths: [
    'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8',
    'M21 3v5h-5',
  ] },
  'circle-x': { set: 'lucide', name: 'circle-x', version: '1.48.0', paths: [
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0z',
    'm15 9-6 6',
    'm9 9 6 6',
  ] },
  'trash-2': { set: 'lucide', name: 'trash-2', version: '1.48.0', paths: [
    'M10 11v6',
    'M14 11v6',
    'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
    'M3 6h18',
    'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  ] },
  'file-video': { set: 'lucide', name: 'file-video', version: '1.48.0', paths: [
    'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z',
    'M14 2v5a1 1 0 0 0 1 1h5',
    'M15.033 13.44a.647.647 0 0 1 0 1.12l-4.065 2.352a.645.645 0 0 1-.968-.56v-4.704a.645.645 0 0 1 .967-.56z',
  ] },
  folder: { set: 'lucide', name: 'folder', version: '1.48.0', paths: [
    'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z',
  ] },
  'clipboard-paste': { set: 'lucide', name: 'clipboard-paste', version: '1.48.0', paths: [
    'M11 14h10',
    'M16 4h2a2 2 0 0 1 2 2v1.344',
    'm17 18 4-4-4-4',
    'M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 1.793-1.113',
    'M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1z',
  ] },
  copy: { set: 'lucide', name: 'copy', version: '1.48.0', paths: [
    'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2z',
    'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
  ] },
  'triangle-alert': { set: 'lucide', name: 'triangle-alert', version: '1.48.0', paths: [
    'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
    'M12 9v4',
    'M12 17h.01',
  ] },
  info: { set: 'lucide', name: 'info', version: '1.48.0', paths: [
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0z',
    'M12 16v-4',
    'M12 8h.01',
  ] },
  check: { set: 'lucide', name: 'check', version: '1.48.0', paths: [
    'M20 6 9 17l-5-5',
  ] },
  'circle-check': { set: 'lucide', name: 'circle-check', version: '1.48.0', paths: [
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0z',
    'm16 9-5.5 5.5L8 12',
  ] },
  clock: { set: 'lucide', name: 'clock', version: '1.48.0', paths: [
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0z',
    'M12 6v6l4 2',
  ] },
  'log-in': { set: 'lucide', name: 'log-in', version: '1.48.0', paths: [
    'm10 17 5-5-5-5',
    'M15 12H3',
    'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4',
  ] },
  monitor: { set: 'lucide', name: 'monitor', version: '1.48.0', paths: [
    'M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2z',
    'M8 21L16 21',
    'M12 17L12 21',
  ] },
  'external-link': { set: 'lucide', name: 'external-link', version: '1.48.0', paths: [
    'M15 3h6v6',
    'M10 14 21 3',
    'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  ] },
  scan: { set: 'lucide', name: 'scan', version: '1.48.0', paths: [
    'M3 7V5a2 2 0 0 1 2-2h2',
    'M17 3h2a2 2 0 0 1 2 2v2',
    'M21 17v2a2 2 0 0 1-2 2h-2',
    'M7 21H5a2 2 0 0 1-2-2v-2',
  ] },
  'skip-back': { set: 'lucide', name: 'skip-back', version: '1.48.0', paths: [
    'M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-3.029 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z',
    'M3 20V4',
  ] },
  'skip-forward': { set: 'lucide', name: 'skip-forward', version: '1.48.0', paths: [
    'M21 4v16',
    'M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z',
  ] },
  rewind: { set: 'lucide', name: 'rewind', version: '1.48.0', paths: [
    'M12 6a2 2 0 0 0-3.414-1.414l-6 6a2 2 0 0 0 0 2.828l6 6A2 2 0 0 0 12 18z',
    'M22 6a2 2 0 0 0-3.414-1.414l-6 6a2 2 0 0 0 0 2.828l6 6A2 2 0 0 0 22 18z',
  ] },
  'fast-forward': { set: 'lucide', name: 'fast-forward', version: '1.48.0', paths: [
    'M12 6a2 2 0 0 1 3.414-1.414l6 6a2 2 0 0 1 0 2.828l-6 6A2 2 0 0 1 12 18z',
    'M2 6a2 2 0 0 1 3.414-1.414l6 6a2 2 0 0 1 0 2.828l-6 6A2 2 0 0 1 2 18z',
  ] },
  'flag-triangle-left': { set: 'lucide', name: 'flag-triangle-left', version: '1.48.0', paths: [
    'M18 22V2.8a.8.8 0 0 0-1.17-.71L5.45 7.78a.8.8 0 0 0 0 1.44L18 15.5',
  ] },
  'flag-triangle-right': { set: 'lucide', name: 'flag-triangle-right', version: '1.48.0', paths: [
    'M6 22V2.8a.8.8 0 0 1 1.17-.71l11.38 5.69a.8.8 0 0 1 0 1.44L6 15.5',
  ] },
  repeat: { set: 'lucide', name: 'repeat', version: '1.48.0', paths: [
    'm17 2 4 4-4 4',
    'M3 11v-1a4 4 0 0 1 4-4h14',
    'm7 22-4-4 4-4',
    'M21 13v1a4 4 0 0 1-4 4H3',
  ] },
  'volume-2': { set: 'lucide', name: 'volume-2', version: '1.48.0', paths: [
    'M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z',
    'M16 9a5 5 0 0 1 0 6',
    'M19.364 18.364a9 9 0 0 0 0-12.728',
  ] },
  'volume-x': { set: 'lucide', name: 'volume-x', version: '1.48.0', paths: [
    'M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z',
    'm16.5 14.5 5-5',
    'm16.5 9.5 5 5',
  ] },
  link: { set: 'lucide', name: 'link', version: '1.48.0', paths: [
    'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71',
    'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  ] },
  search: { set: 'lucide', name: 'search', version: '1.48.0', paths: [
    'm21 21-4.34-4.34',
    'M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0',
  ] },
  'zoom-in': { set: 'lucide', name: 'zoom-in', version: '1.48.0', paths: [
    'M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0',
    'M21 21L16.65 16.65',
    'M11 8L11 14',
    'M8 11L14 11',
  ] },
  'zoom-out': { set: 'lucide', name: 'zoom-out', version: '1.48.0', paths: [
    'M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0',
    'M21 21L16.65 16.65',
    'M8 11L14 11',
  ] },
  scissors: { set: 'lucide', name: 'scissors', version: '1.48.0', paths: [
    'M3 6a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
    'M8.12 8.12 12 12',
    'M20 4 8.12 15.88',
    'M3 18a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
    'M14.8 14.8 20 20',
  ] },
  image: { set: 'lucide', name: 'image', version: '1.48.0', paths: [
    'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    'M7 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
    'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21',
  ] },
  pencil: { set: 'lucide', name: 'pencil', version: '1.48.0', paths: [
    'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
    'm15 5 4 4',
  ] },
  video: { set: 'lucide', name: 'video', version: '1.48.0', paths: [
    'm16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5',
    'M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2z',
  ] },
} as const satisfies Record<string, IconDef>;

export type IconName = keyof typeof ICONS;

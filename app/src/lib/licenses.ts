// 정보 화면에 이름을 보이는 오픈소스 고지(Lucide는 ui/icons.ts의 ICON_SET_VERSION).
// hls.js 버전은 licenses/hlsjs.txt 첫 줄과 같아야 한다(licenses.test.ts). 의존성 버전(package.json)과 함께 올린다.
export const HLSJS_VERSION = '1.7.3';

/**
 * 정보 절 라이선스 행의 항목(이름·라이선스). 행 글자는 이 순서로 "이름 버전 (라이선스)"를 ` · `로 잇는다(AboutSection).
 * Worker `/licenses`가 이 항목 전부를 전문과 함께 싣는지 worker vitest(test/unit/licenses-parity.test.ts)가 본다(DC-80 T80.2).
 * 바깥 의존이 없는 순수 상수라 Worker 시험이 그대로 import한다
 */
export const ABOUT_LICENSE_ITEMS = [
  { name: 'Lucide', license: 'ISC' },
  { name: 'hls.js', license: 'Apache-2.0' },
] as const;

export type AboutLicenseName = (typeof ABOUT_LICENSE_ITEMS)[number]['name'];

/** 라이선스 행 글자: "이름 버전 (라이선스)"를 ABOUT_LICENSE_ITEMS 순서로 ` · `로 잇는다(버전은 호출부가 넘긴다) */
export function aboutLicenseRow(versions: Record<AboutLicenseName, string>): string {
  return ABOUT_LICENSE_ITEMS.map((x) => `${x.name} ${versions[x.name]} (${x.license})`).join(' · ');
}

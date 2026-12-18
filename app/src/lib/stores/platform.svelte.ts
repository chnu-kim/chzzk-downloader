// 앱이 도는 OS. `app_info`(로그인 전에도 부를 수 있다)가 오면 `settings.loadInfo()`가 채운다.
// 처음 값은 "모름"(`known` = null, DC-24 24-3·DC-77): OS 전용 행(모양 설정·Windows 스위치 상태 글자)은 `known`이 정해질 때만 그린다.
// `os`는 OS 진법·단축키 표기처럼 모르는 동안에도 값이 하나 있어야 하는 곳의 갈래라 모르면 linux(그 밖 갈래)로 읽는다.
// 갤러리·테스트는 `set`으로 고정한다.
import type { Os } from '../bindings';

export class PlatformStore {
  /** 셸이 알려 준 OS. 오기 전에는 null(모름) */
  known: Os | null = $state(null);

  /** 표기 갈래용 OS: 모르면 linux(그 밖 갈래) */
  get os(): Os {
    return this.known ?? 'linux';
  }

  get isMac(): boolean {
    return this.known === 'macos';
  }

  set(os: Os | null) {
    this.known = os;
  }
}

export const platform = new PlatformStore();

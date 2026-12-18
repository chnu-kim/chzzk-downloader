// 화면에 떠 있는 상대·날짜 표기의 '지금'(DC-05, content.md D49 "떠 있는 표기 다시 계산").
// 분이 바뀌는 순간마다(60초 이하 간격) `now`를 다시 쓴다. 지역 자정도 분 경계라(오프셋이 분 단위) 자정 뒤 60초 안에 바뀐다.
// 같은 `now`를 읽으므로 같은 시각은 화면 어디서나 같은 문자열이다. 글자만 바뀌고 요소는 그대로라 포커스와 접근 이름 쪽 노드는 남는다.

/** 분 경계 뒤 이만큼 늦게 깬다(타이머가 경계보다 조금 일찍 불려 같은 분을 다시 읽지 않게) */
const AFTER_BOUNDARY_MS = 50;
/** 1분(밀리초). 표기의 가장 작은 단위('N분 전')가 바뀌는 간격 */
const MINUTE_MS = 60_000;

export class ClockStore {
  #now = $state(0);
  #running = $state(false);
  #timer: ReturnType<typeof setTimeout> | null = null;

  /** 지금(ms). 돌고 있지 않으면(단위 시험·갤러리) 읽는 순간의 Date.now() — 다시 계산은 없다 */
  get now(): number {
    return this.#running ? this.#now : Date.now();
  }

  /** 다음 분 경계에 깨어나 `now`를 고치고 다시 건다. 돌려준 함수가 멈춘다(App 수명 하나) */
  start(): () => void {
    this.stop();
    const arm = () => {
      const t = Date.now();
      this.#now = t;
      this.#timer = setTimeout(arm, MINUTE_MS - (t % MINUTE_MS) + AFTER_BOUNDARY_MS);
    };
    arm();
    this.#running = true;
    return () => this.stop();
  }

  stop() {
    if (this.#timer != null) clearTimeout(this.#timer);
    this.#timer = null;
    this.#running = false;
  }
}

export const clock = new ClockStore();

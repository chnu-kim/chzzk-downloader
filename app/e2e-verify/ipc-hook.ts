// 검증 하네스용 IPC 가로채기. 1단계 e2e-capture/hook.ts와 같은 방식(그 도구는 커밋하지 않으므로 여기에 따로 둔다).
// window.__TAURI_INTERNALS__.invoke를 한 겹 감싼다. 감싸는 때: 가짜 백엔드가 install() 끝에서 window.__e2e를 넣는 순간(앱 모듈보다 먼저).
//   hold: 그 command는 답하지 않는다(window.__cap.release(cmd)로 원래 처리기에 넘긴다) — "누르는 중·불러오는 중"을 붙잡는다
//   fail: 그 command를 이 AppError로 거부한다(times 없으면 매번)
//   override: 그 command는 이 값을 돌려준다(원래 처리기를 부르지 않는다)
import type { Page } from '@playwright/test';
import type { AppError } from '../src/lib/bindings';

export interface Hook {
  hold?: string[];
  fail?: Record<string, AppError & { times?: number }>;
  override?: Record<string, unknown>;
}

export async function installHook(page: Page, hook: Hook): Promise<void> {
  await page.addInitScript((h: Hook) => {
    type Pending = { cmd: string; go: () => void };
    const st = {
      hold: new Set<string>(h.hold ?? []),
      fail: { ...(h.fail ?? {}) } as Record<string, AppError & { times?: number }>,
      override: { ...(h.override ?? {}) } as Record<string, unknown>,
      pending: [] as Pending[],
      seen: [] as string[],
      release(cmd: string) {
        st.hold.delete(cmd);
        const rest: Pending[] = [];
        for (const p of st.pending) (p.cmd === cmd ? p.go() : rest.push(p));
        st.pending = rest;
      },
    };
    (window as unknown as { __cap: typeof st }).__cap = st;
    let wrapped = false;
    const wrap = () => {
      const I = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (c: string, a?: unknown, o?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      if (!I || wrapped) return;
      wrapped = true;
      const orig = I.invoke.bind(I);
      I.invoke = (cmd, args, opts) => {
        st.seen.push(cmd);
        if (st.hold.has(cmd)) {
          return new Promise((res, rej) => st.pending.push({ cmd, go: () => orig(cmd, args, opts).then(res, rej) }));
        }
        const f = st.fail[cmd];
        if (f) {
          if (f.times !== undefined && --f.times <= 0) delete st.fail[cmd];
          const { times: _t, ...e } = f;
          return Promise.reject(e);
        }
        if (cmd in st.override) return Promise.resolve(structuredClone(st.override[cmd]));
        return orig(cmd, args, opts);
      };
    };
    let v: unknown;
    Object.defineProperty(window, '__e2e', {
      configurable: true,
      get: () => v,
      set: (x) => {
        v = x;
        wrap();
      },
    });
  }, hook);
}

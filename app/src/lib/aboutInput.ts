// 진단 본문(`kind: about`, report.ts)이 읽는 값을 스토어에서 모은다. 이미 가진 값만 읽고
// 네트워크·command를 부르지 않는다(DC-F3.3 R13). report.ts가 스토어를 직접 읽지 않게 따로 둔다
// (jobs 스토어가 report.ts를 import해서 반대 방향이면 순환이 된다).
import type { AboutReportInput } from './report';
import { crash } from './stores/crash.svelte';
import { engine } from './stores/engine.svelte';
import { jobs } from './stores/jobs.svelte';
import { power } from './stores/power.svelte';
import { settings } from './stores/settings.svelte';
import { update } from './stores/update.svelte';

export function aboutReportInput(): AboutReportInput {
  return {
    info: settings.info,
    settings: settings.dto,
    update: { check: update.check, available: update.available },
    engineMissing: engine.missing,
    keepAwakeHeld: power.keepingAwake,
    jobs: jobs.ready ? [...jobs.state.jobs.values()] : null,
    // 남아 있는 크래시 기록(`AppInfo.crashNotice`, 사양 보충 S-1). 확인([×])과 무관하게 7일 동안 실린다(DC-F3.4)
    crash: crash.notice?.crash ?? null,
  };
}

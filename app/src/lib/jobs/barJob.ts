// 아래 막대에 보일 작업 고르기(계약 00 §1.3). 순수 함수.
import type { JobDto, JobId } from '../bindings';

const doneAt = (j: JobDto) => j.finishedAt ?? 0;
const oldest = (a: JobDto, b: JobDto) => a.createdAt - b.createdAt || a.id - b.id;

/** 급한 차례. 앞 묶음에 하나라도 있으면 그중 첫째다 */
const TIERS: { of: JobDto['status'][]; by: (a: JobDto, b: JobDto) => number }[] = [
  { of: ['running', 'pausing'], by: oldest },
  { of: ['failed', 'paused', 'interrupted'], by: (a, b) => (b.stoppedAt ?? 0) - (a.stoppedAt ?? 0) || oldest(b, a) },
  { of: ['queued'], by: oldest },
  { of: ['completed'], by: (a, b) => doneAt(b) - doneAt(a) },
  { of: ['skipped'], by: (a, b) => doneAt(b) - doneAt(a) },
];

/**
 * 한 번 고른 작업은 끝나거나 목록에서 빠질 때까지 바꾸지 않는다: 누르려던 단추가 다른 작업의 것이 되지 않게.
 * `held`(포인터나 초점이 막대 안)이면 그 뒤에도 나갈 때까지 그대로 둔다. 그때 돌려준 번호가 `jobs`에 없을 수 있다
 */
export function pickBarJob(jobs: readonly JobDto[], currentId: JobId | null, held: boolean): JobId | null {
  if (jobs.length === 0) return null;
  if (currentId !== null) {
    if (held) return currentId;
    const cur = jobs.find((j) => j.id === currentId);
    if (cur && cur.status !== 'completed' && cur.status !== 'skipped') return currentId;
  }
  for (const { of, by } of TIERS) {
    const [first] = jobs.filter((j) => of.includes(j.status)).sort(by);
    if (first) return first.id;
  }
  return null;
}

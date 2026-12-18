// 카드 구간 줄(RangeSummary, UI 개편 DC-42 T42.1·T42.2·T42.3). 값은 모두 가짜다.
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { TimeRangeDto } from '../../bindings';
import { t } from '../../copy/ko';
import RangeSummary from './RangeSummary.svelte';

// applied 넷: 없음(전체)·닫힌 구간·끝 모름·올림 끝(길이 5400.4)
const CASES: [string, TimeRangeDto | null, number | null][] = [
  ['전체', null, 5400],
  ['닫힌 구간', { startMs: 600_000, endMs: 2_400_000 }, 5400],
  ['끝 모름', { startMs: 600_000, endMs: null }, null],
  ['올림 끝', { startMs: 600_000, endMs: 5_401_000 }, 5400.4],
];
// H:MM:SS(시 자리 0 채움 없음)
const CLOCK = '[1-9]?\\d:[0-5]\\d:[0-5]\\d';
const CLOSED = new RegExp(`^(?!0\\d)${CLOCK}~(?!0\\d)${CLOCK} · 길이 (?!0\\d)${CLOCK}$`);
const OPEN = new RegExp(`^(?!0\\d)${CLOCK}~$`);

function mount(applied: TimeRangeDto | null, durationSecs: number | null, busy = false) {
  const onedit = vi.fn();
  const onclear = vi.fn();
  const utils = render(RangeSummary, { props: { applied, durationSecs, busy, onedit, onclear } });
  return { ...utils, onedit, onclear };
}
const clearBtn = () => screen.queryAllByRole('button', { name: t('range.clear.label') });
const editBtn = () => screen.getByRole('button', { name: t('range.edit.label') });

describe('RangeSummary', () => {
  for (const [label, applied, d] of CASES)
    for (const busy of [false, true])
      it(`T42.1·T42.2 ${label} × busy ${busy}: 값 형식·[구간 지우기] 수·변형`, () => {
        const { container } = mount(applied, d, busy);
        const value = container.querySelector('.value')!.textContent!.trim();
        if (applied == null) expect(value).toBe(t('range.summaryWhole.label'));
        else if (applied.endMs == null) expect(value).toMatch(OPEN);
        else expect(value).toMatch(CLOSED);
        // 카드 [구간 지우기]는 확정 구간이 있을 때만 하나(RE5)
        const clears = clearBtn();
        expect(clears).toHaveLength(applied ? 1 : 0);
        for (const b of clears) {
          // secondary sm(기본 변형, primary·ghost·danger 아님), 높이는 --control-h-sm(24 이상, 토큰)
          expect(b).toHaveClass('btn', 'btn-sm');
          expect(b).not.toHaveClass('btn-primary');
          expect(b).not.toHaveClass('btn-ghost');
          expect(b).not.toHaveClass('tone-danger');
          expect((b as HTMLButtonElement).disabled).toBe(busy);
        }
        expect(container.querySelectorAll('.btn-primary, .tone-danger')).toHaveLength(0);
      });

  it('올림 끝은 내림 길이로 보인다(이름 끝과 같은 숫자, T42.4 벡터 행)', () => {
    const { container } = mount({ startMs: 600_000, endMs: 5_401_000 }, 5400.4);
    expect(container.querySelector('.value')).toHaveTextContent('0:10:00~1:30:00 · 길이 1:20:00');
  });

  it('T42.3 누르면 확정값을 지우게 알리고 포커스는 [구간 편집…]으로 간다(대화상자 0)', async () => {
    const user = userEvent.setup();
    const { onclear, container } = mount({ startMs: 600_000, endMs: 2_400_000 }, 5400);
    await user.click(clearBtn()[0]);
    expect(onclear).toHaveBeenCalledOnce();
    expect(editBtn()).toHaveFocus();
    expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).toHaveLength(0);
    void container;
  });
});

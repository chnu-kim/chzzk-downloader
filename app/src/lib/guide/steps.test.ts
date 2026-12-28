// 둘러보기의 단계 넘어가기 표(계약 50 §2.3).
import { describe, expect, it } from 'vitest';
import { nextStep, type GuideInput, type GuideStep } from './steps';

const FOUR: GuideStep[] = ['video', 'range', 'handle', 'account'];
const THREE: GuideStep[] = ['video', 'range', 'handle'];

const at = (step: GuideStep, over: Partial<GuideInput> = {}): GuideInput => ({
  step,
  steps: FOUR,
  windowOpen: false,
  lastClose: null,
  enqueuedCount: 0,
  mode: 'whole',
  selection: null,
  menuOpen: false,
  stuck: false,
  ...over,
});
const open = (over: Partial<GuideInput> = {}) => ({ windowOpen: true, ...over });
const shown = (step: GuideStep) => ({ step, hidden: false });

describe('영상 단계', () => {
  it('다운로드 창이 열리면 구간, 이미 구간이면 손잡이로', () => {
    expect(nextStep(at('video', open()))).toEqual(shown('range'));
    expect(nextStep(at('video', open({ mode: 'range' })))).toEqual(shown('handle'));
  });

  it('다운로드 창이 아니면 그대로다', () => {
    expect(nextStep(at('video'))).toEqual(shown('video'));
    expect(nextStep(at('video', { lastClose: 'cancel' }))).toEqual(shown('video'));
  });

  it('닉네임을 앞질러 눌러도 그대로다', () => {
    expect(nextStep(at('video', { menuOpen: true }))).toEqual(shown('video'));
  });
});

describe('구간 단계', () => {
  it('[구간]을 고르면 손잡이, 창을 닫으면 영상', () => {
    expect(nextStep(at('range', open()))).toEqual(shown('range'));
    expect(nextStep(at('range', open({ mode: 'range' })))).toEqual(shown('handle'));
    expect(nextStep(at('range', { lastClose: 'cancel' }))).toEqual(shown('video'));
  });

  it('다운로드로 닫히면 닉네임, 채널이 하나면 마침', () => {
    expect(nextStep(at('range', { lastClose: 'enqueue' }))).toEqual(shown('account'));
    expect(nextStep(at('range', { lastClose: 'enqueue', steps: THREE }))).toEqual(shown('done'));
  });

  it('구간을 쓸 수 없던 창을 닫으면 되풀이하지 않고 넘어간다', () => {
    expect(nextStep(at('range', { lastClose: 'cancel', stuck: true }))).toEqual(shown('account'));
    expect(nextStep(at('range', { lastClose: 'cancel', stuck: true, steps: THREE }))).toEqual(shown('done'));
  });
});

describe('손잡이 단계', () => {
  it('값이 바뀌거나 되돌려도 그대로다', () => {
    expect(nextStep(at('handle', open({ mode: 'range', selection: { start: 5, end: 60 } })))).toEqual(shown('handle'));
    expect(nextStep(at('handle', open({ mode: 'range' })))).toEqual(shown('handle'));
  });

  it("'영상 전체'로 되돌리면 구간", () => {
    expect(nextStep(at('handle', open()))).toEqual(shown('range'));
  });

  it('창이 닫히면 까닭과 상관없이 닉네임, 채널이 하나면 마침', () => {
    for (const lastClose of ['cancel', 'enqueue'] as const) {
      expect(nextStep(at('handle', { lastClose }))).toEqual(shown('account'));
      expect(nextStep(at('handle', { lastClose, steps: THREE }))).toEqual(shown('done'));
    }
  });

  it('구간을 넣고 창이 남으면 숨긴 채 기다렸다가, 창이 닫히면 넘어간다', () => {
    expect(nextStep(at('handle', open({ mode: 'range', enqueuedCount: 1 })))).toEqual({ step: 'handle', hidden: true });
    expect(nextStep(at('handle', open({ mode: 'whole', enqueuedCount: 1 })))).toEqual({ step: 'handle', hidden: true });
    expect(nextStep(at('handle', { lastClose: 'cancel', enqueuedCount: 1 }))).toEqual(shown('account'));
  });
});

describe('닉네임 단계와 마침', () => {
  it('메뉴를 열면 마침', () => {
    expect(nextStep(at('account'))).toEqual(shown('account'));
    expect(nextStep(at('account', { menuOpen: true }))).toEqual(shown('done'));
  });

  it('다운로드 창이 다시 열리면 그 창의 단계로', () => {
    expect(nextStep(at('account', open()))).toEqual(shown('range'));
    expect(nextStep(at('account', open({ mode: 'range' })))).toEqual(shown('handle'));
  });

  it('도중에 채널이 하나로 줄면 마침', () => {
    expect(nextStep(at('account', { steps: THREE }))).toEqual(shown('done'));
  });

  it('마침에서는 움직이지 않는다', () => {
    expect(nextStep(at('done', { menuOpen: true }))).toEqual(shown('done'));
    expect(nextStep(at('done', open()))).toEqual(shown('done'));
  });
});

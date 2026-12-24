// 크기·속도 표기(content.md §7 D47·D48, platform.md §20). 정수(BigInt) 산술만 쓰고 `Intl`·`toFixed`는 쓰지 않는다.
// Rust `chzzk_shell::format`과 같은 골든(design/format/*.json)을 읽는다.

import type { Os } from '../bindings';

/**
 * 화질별 예상 크기(바이트). `bandwidth`(bps) × 재생 시간 / 8. 둘 중 하나라도 없으면 `null`(§8.3).
 */
export function estimateSize(bandwidth: number | null, durationSecs: number | null): number | null {
  if (bandwidth == null || durationSecs == null || bandwidth <= 0 || durationSecs <= 0) return null;
  return Math.round((bandwidth * durationSecs) / 8);
}

// ---------------------------------------------------------------------------

/** 숫자와 단위 사이 띄움(D48). 뒤집으려면 이 상수 하나를 바꾼다. */
export const UNIT_GAP = '';

export type SizeBase = 1000 | 1024;
export type FormatOs = Os;

/**
 * Windows(1024 진법) 표기 방식(UI 개편 DC-68 (3), ADR-0006 개정 2026-12-19). 이름은 두되 뜻은 **탐색기식 두 단계 자르기**다:
 * 한 단위 아래로 먼저 정수 자르기 → 그 몫을 base로 나눠 표시 자리에서 내림, `floor(floor(v / base^(k−1)) × 10^d / base)`(k ≥ 1).
 * 사양 R68-5′(E3)의 두 값(2,652,142,305·2,652,143,616바이트)을 둘 다 2.46GB로 맞히는 가장 작은 규칙이다. 1000 진법(macOS·Linux)은 반올림.
 * Rust `chzzk_shell::format::WINDOWS_ROUNDING`과 같다
 */
export const WINDOWS_ROUNDING: 'round' | 'twoStepFloor' = 'twoStepFloor';

/** OS 진법: Windows 1024, 그 밖 1000. */
export function sizeBaseOf(os: FormatOs): SizeBase {
  return os === 'windows' ? 1024 : 1000;
}

const LABELS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;
const SPOKEN = ['바이트', '킬로바이트', '메가바이트', '기가바이트', '테라바이트'] as const;
const MAX_UNIT = LABELS.length - 1;
/** 정수부 상한(DC-68 (2)): 표시 값이 이것 이상이면 다음 단위로 올린다(마지막 단위 TB는 그대로) */
const INT_LIMIT = 1000n;

function wholeBytes(n: number): bigint {
  return Number.isFinite(n) && n > 0 ? BigInt(Math.floor(n)) : 0n;
}

function modeOf(base: SizeBase): 'round' | 'twoStepFloor' {
  return base === 1024 ? WINDOWS_ROUNDING : 'round';
}

/** 단위 k의 몫(base^k). */
function powOf(base: SizeBase, k: number): bigint {
  return BigInt(base) ** BigInt(k);
}

/** 크기가 속한 단위 번호(0=B). 마지막 단위 TB 위는 TB로 둔다. */
function unitOf(v: bigint, base: SizeBase): number {
  let k = 0;
  while (k < MAX_UNIT && v >= powOf(base, k + 1)) k += 1;
  return k;
}

/** 단위 k(≥ 1)에서 소수 d자리까지 정수로 든 표시 값(`12.34` → 1234) */
function scaled(v: bigint, k: number, d: number, base: SizeBase): bigint {
  const ten = 10n ** BigInt(d);
  if (modeOf(base) === 'round') {
    const den = powOf(base, k);
    return (2n * v * ten + den) / (2n * den);
  }
  return ((v / powOf(base, k - 1)) * ten) / BigInt(base);
}

/** 단위 k에서 표시 값의 정수부(소수 1자리로 잰다). k = 0은 바이트 그대로 */
function intPart(v: bigint, k: number, base: SizeBase): bigint {
  return k === 0 ? v : scaled(v, k, 1, base) / 10n;
}

/** 정수 r을 소수 d자리로 찍는다: (1234, 2) → "12.34" */
function withDecimals(r: bigint, d: number): string {
  if (d === 0) return r.toString();
  const unit = 10n ** BigInt(d);
  return `${r / unit}.${(r % unit).toString().padStart(d, '0')}`;
}

/**
 * 완료된 크기: 유효숫자 3자리(7.82GB, 22.9KB, 123KB, 999B). 표시 정수부가 1000 이상이면 다음 단위로 올린다
 * (999.5KB → 1.00MB, 1024 진법 1000~1023 → `0.xx`, DC-68 (2)).
 */
export function formatFileSize(bytes: number, base: SizeBase): string {
  const v = wholeBytes(bytes);
  let k = unitOf(v, base);
  for (;;) {
    if (k === 0) {
      if (v < INT_LIMIT) return `${v}${UNIT_GAP}B`;
      k = 1;
      continue;
    }
    // 소수 2자리(10 미만) → 1자리(100 미만) → 0자리 순으로 3자리에 맞는 첫 표기를 고른다
    let text: string | null = null;
    for (const d of [2, 1, 0]) {
      const r = scaled(v, k, d, base);
      if (r < 1000n || (d === 0 && k === MAX_UNIT)) {
        text = withDecimals(r, d);
        break;
      }
    }
    if (text != null) return `${text}${UNIT_GAP}${LABELS[k]}`;
    k += 1;
  }
}

/** 소수 1자리 고정 표기를 위한 단위 번호: 표시 정수부가 1000 이상이면 올린다. */
function fixedUnit(v: bigint, base: SizeBase): number {
  let k = unitOf(v, base);
  while (k < MAX_UNIT && intPart(v, k, base) >= INT_LIMIT) k += 1;
  return k;
}

/** 소수 자릿수: 단위를 정한 값의 정수부가 0이면 2자리(1024 진법에서 올라간 `0.xx`), 아니면 1자리(DC-68 (2)) */
function fixedDecimals(basis: bigint, k: number, base: SizeBase): number {
  return k > 0 && intPart(basis, k, base) === 0n ? 2 : 1;
}

/** 단위 k·소수 d자리 표기. `gap`은 숫자와 단위 사이(화면 `UNIT_GAP`, 낭독은 붙여 쓴다) */
function fixedText(v: bigint, k: number, d: number, base: SizeBase, labels: readonly string[], gap: string): string {
  if (k === 0) return `${v}${gap}${labels[0]}`;
  return `${withDecimals(scaled(v, k, d, base), d)}${gap}${labels[k]}`;
}

function fixed1(v: bigint, base: SizeBase): string {
  const k = fixedUnit(v, base);
  return fixedText(v, k, fixedDecimals(v, k, base), base, LABELS, UNIT_GAP);
}

/**
 * 진행 "받은 양 / 전체": 두 값을 같은 단위로 소수 1자리(2.3GB / 4.0GB). 전체를 모르면 받은 양의 단위.
 * 단위를 정한 값의 정수부가 0이면 두 값 모두 소수 2자리(1024 진법 0.48GB / 0.97GB). 바이트(B) 단위는 정수다.
 */
export function formatProgressSize(
  received: number,
  total: number | null,
  base: SizeBase,
): { received: string; total: string | null } {
  const r = wholeBytes(received);
  const t = total == null ? null : wholeBytes(total);
  const basis = t != null && t > r ? t : r;
  const k = fixedUnit(basis, base);
  const d = fixedDecimals(basis, k, base);
  return { received: fixedText(r, k, d, base, LABELS, UNIT_GAP), total: t == null ? null : fixedText(t, k, d, base, LABELS, UNIT_GAP) };
}

/** 예상 크기: `약 7.8GB` */
export function formatEstimate(bytes: number, base: SizeBase): string {
  return `약 ${fixed1(wholeBytes(bytes), base)}`;
}

/** 속도: `12.4MB/s`(바이트만, Mbps 금지) */
export function formatSpeed(bytesPerSec: number, base: SizeBase): string {
  return `${fixed1(wholeBytes(bytesPerSec), base)}/s`;
}

/** 퍼센트: 정수 내림, 완료 전에는 0~99. `complete`가 참일 때만 100%. */
export function formatPercent(received: number, total: number, complete = false): string {
  if (complete) return '100%';
  const r = wholeBytes(received);
  const t = wholeBytes(total);
  if (t === 0n) return '0%';
  const p = (r * 100n) / t;
  return `${p > 99n ? 99n : p}%`;
}

/** 낭독용 크기: `7.8기가바이트` */
export function formatSpokenSize(bytes: number, base: SizeBase): string {
  const v = wholeBytes(bytes);
  const k = fixedUnit(v, base);
  return fixedText(v, k, fixedDecimals(v, k, base), base, SPOKEN, '');
}

/** 낭독용 속도: `초당 12.4메가바이트` */
export function formatSpokenSpeed(bps: number, base: SizeBase): string {
  return `초당 ${formatSpokenSize(bps, base)}`;
}

/** 낭독용 퍼센트: `58퍼센트`(내림, 0~100) */
export function formatSpokenPercent(p: number): string {
  const v = Number.isFinite(p) && p > 0 ? Math.floor(p) : 0;
  return `${v > 100 ? 100 : v}퍼센트`;
}

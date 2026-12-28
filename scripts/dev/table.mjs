#!/usr/bin/env node
// 조사 표와 완료 표에 빈칸이나 근거 없는 줄이 있으면 실패시킨다.
//   node scripts/dev/table.mjs research|done <파일.md>   통과 0, 모자람 1
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LINK = /https?:\/\/\S+|`[^`]+`/;
export const KINDS = {
  research: {
    columns: ['정할 것', '본 사례', '그렇게 한 이유', '이유의 종류', '출처', '우리에게 맞는가', '반대 근거'],
    check(row) {
      const out = [];
      const kind = row['이유의 종류'];
      if (!['만든 팀', '연구', '공식 지침', '내 추론', '못 찾음'].includes(kind)) out.push(`'이유의 종류'는 만든 팀·연구·공식 지침·내 추론·못 찾음 가운데 하나다: ${kind}`);
      if (['만든 팀', '연구', '공식 지침'].includes(kind) && !LINK.test(row['출처'])) out.push('출처에 링크나 `파일` 자리가 없다');
      return out;
    },
    // 추론만으로 정한 것이 절반을 넘으면 조사가 아니다
    whole: (rows) => (rows.filter((r) => ['내 추론', '못 찾음'].includes(r['이유의 종류'])).length * 2 > rows.length ? ['근거를 찾은 줄이 절반이 안 된다: 더 찾거나 사용자에게 먼저 알린다'] : []),
  },
  done: {
    columns: ['사용자가 할 수 있는 일', '상태', '확인 방법', '증거'],
    check(row) {
      const state = row['상태'];
      if (!['직접 확인', '짐작', '확인 못 함', '안 됨'].includes(state)) return [`'상태'는 직접 확인·짐작·확인 못 함·안 됨 가운데 하나다: ${state}`];
      return state === '직접 확인' && !LINK.test(row['증거']) ? ['직접 확인했다면 증거에 링크나 `파일` 자리를 적는다'] : [];
    },
    whole: () => [],
  },
};

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());

/** 그 종류의 표를 모두 찾아 모자란 점을 돌려준다 */
export function checkTable(kind, text) {
  const { columns, check, whole } = KINDS[kind];
  const lines = text.split(/\r?\n/);
  const bad = [];
  const rows = [];
  lines.forEach((line, i) => {
    if (!line.trim().startsWith('|')) return;
    const head = cells(line);
    if (!columns.every((c) => head.includes(c))) return;
    for (let n = i + 2; n < lines.length && lines[n].trim().startsWith('|'); n += 1) {
      const row = Object.fromEntries(cells(lines[n]).map((c, k) => [head[k], c]));
      rows.push(row);
      const empty = columns.filter((c) => !row[c] || /^(-|–|—|\?|TODO|미정)$/i.test(row[c]));
      for (const c of empty) bad.push(`${n + 1}행: '${c}'가 비었다(없으면 "없음"과 찾아본 곳을 적는다)`);
      if (!empty.length) for (const m of check(row)) bad.push(`${n + 1}행: ${m}`);
    }
  });
  if (!rows.length) return [`표가 없다. 칸: ${columns.join(' | ')}`];
  return [...bad, ...whole(rows)];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [kind, file] = process.argv.slice(2);
  if (!Object.hasOwn(KINDS, kind ?? '') || !file) {
    console.error('쓰기: node scripts/dev/table.mjs research|done <파일.md>');
    process.exit(2);
  }
  const bad = checkTable(kind, readFileSync(file, 'utf8'));
  for (const line of bad) console.error(line);
  if (!bad.length) console.log('빈칸 없음');
  process.exitCode = bad.length ? 1 : 0;
}

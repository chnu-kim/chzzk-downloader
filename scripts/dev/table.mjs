#!/usr/bin/env node
// 조사 표와 완료 표에 빈칸이나 근거 없는 줄이 있으면 실패시킨다.
// 조사 문서에는 '측면 표'도 있어야 한다: 적은 줄만 검사하면 통째로 빠진 것(설정 묶음의 종류와 순서, 2026-12-29)을 잡지 못한다.
//   node scripts/dev/table.mjs research|done <파일.md>   통과 0, 모자람 1
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LINK = /https?:\/\/\S+|`[^`]+`/;
/** 화면을 만들면 반드시 정하게 되는 것. 물려받아 그대로 둔 것도 정한 것이다 */
export const ASPECTS = ['종류', '순서', '이름', '배치와 맞춤', '모양과 상태', '처음과 다시 열 때', '좁은 창', '키보드와 초점', '오류와 빈 경우'];
const ASPECT_COLUMNS = ['측면', '이 화면에서 정하는 것', '조사한 줄'];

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

/** 머리글에 columns가 모두 있는 표의 줄들 */
function rowsOf(columns, text) {
  const lines = text.split(/\r?\n/);
  const rows = [];
  lines.forEach((line, i) => {
    if (!line.trim().startsWith('|')) return;
    const head = cells(line);
    if (!columns.every((c) => head.includes(c))) return;
    for (let n = i + 2; n < lines.length && lines[n].trim().startsWith('|'); n += 1) {
      rows.push({ line: n + 1, row: Object.fromEntries(cells(lines[n]).map((c, k) => [head[k], c])) });
    }
  });
  return rows;
}

/** 측면 표: 아홉 측면이 모두 있고, 저마다 조사 표의 '정할 것'을 가리키거나 '조사 안 함: 이유'·'해당 없음: 이유'다. told = 사용자에게 밝힐 것 */
export function checkAspects(text) {
  const rows = rowsOf(ASPECT_COLUMNS, text);
  if (!rows.length) return { bad: [`측면 표가 없다. 칸: ${ASPECT_COLUMNS.join(' | ')}, 측면: ${ASPECTS.join('·')}`], told: [] };
  const known = new Set(rowsOf(KINDS.research.columns, text).map(({ row }) => row['정할 것']));
  const bad = ASPECTS.filter((a) => !rows.some(({ row }) => row['측면'] === a)).map((a) => `측면 '${a}'이(가) 빠졌다`);
  const told = [];
  for (const { line, row } of rows) {
    const where = row['조사한 줄'] ?? '';
    if (!ASPECTS.includes(row['측면'])) bad.push(`${line}행: 모르는 측면: ${row['측면']}`);
    if (!row['이 화면에서 정하는 것']) bad.push(`${line}행: '이 화면에서 정하는 것'이 비었다`);
    if (/^해당 없음: \S/.test(where)) continue;
    if (/^조사 안 함: \S/.test(where)) told.push(`${row['측면']}: ${row['이 화면에서 정하는 것']} (${where})`);
    else for (const name of where.split(';').map((s) => s.trim())) if (!known.has(name)) bad.push(`${line}행: 조사 표에 '${name}' 줄이 없다(조사하지 않았으면 '조사 안 함: 이유')`);
  }
  return { bad, told };
}

/** 그 종류의 표를 모두 찾아 모자란 점을 돌려준다 */
export function checkTable(kind, text) {
  const { columns, check, whole } = KINDS[kind];
  const bad = [];
  const rows = [];
  for (const { line, row } of rowsOf(columns, text)) {
    rows.push(row);
    const empty = columns.filter((c) => !row[c] || /^(-|–|—|\?|TODO|미정)$/i.test(row[c]));
    for (const c of empty) bad.push(`${line}행: '${c}'가 비었다(없으면 "없음"과 찾아본 곳을 적는다)`);
    if (!empty.length) for (const m of check(row)) bad.push(`${line}행: ${m}`);
  }
  if (!rows.length) return [`표가 없다. 칸: ${columns.join(' | ')}`];
  return [...bad, ...whole(rows)];
}

/** 장면 파일이 화면을 덧그리면(시안) 조사 문서부터 본다. research는 그 문서의 글(없으면 null) */
export function draftProblems(scene, research) {
  if (!/createElement\(|addStyleTag|cssText|innerHTML|\.style\./.test(scene)) return { bad: [], told: [] };
  if (research === null) return { bad: ["장면 파일에 export const research = '조사 문서 경로'가 없거나 그 파일이 없다"], told: [] };
  const aspects = checkAspects(research);
  return { bad: [...checkTable('research', research), ...aspects.bad], told: aspects.told };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [kind, file] = process.argv.slice(2);
  if (!Object.hasOwn(KINDS, kind ?? '') || !file) {
    console.error('쓰기: node scripts/dev/table.mjs research|done <파일.md>');
    process.exit(2);
  }
  const text = readFileSync(file, 'utf8');
  const aspects = kind === 'research' ? checkAspects(text) : { bad: [], told: [] };
  const bad = [...checkTable(kind, text), ...aspects.bad];
  if (aspects.told.length) console.log(`조사하지 않고 정한 것 ${aspects.told.length}개. 시안과 보고에 그대로 밝힌다:\n${aspects.told.map((x) => `- ${x}`).join('\n')}`);
  for (const line of bad) console.error(line);
  if (!bad.length) console.log('빈칸 없음');
  process.exitCode = bad.length ? 1 : 0;
}

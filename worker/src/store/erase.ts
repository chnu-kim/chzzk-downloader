// 삭제 요청 확인 값의 키(core/erase-code.ts, 사이트 개편 3회차). meta 표의 한 행이고 처음 쓸 때 한 번 만든다(스키마 변경 없음).
// 새 키는 부르는 쪽(AuthStore)이 난수로 만들어 넘긴다: 이 파일은 동기 SQL만 쓴다(store 순수성, worker.md 구현 중 변경 21).
import type { Db } from "./db";

const KEY = "erase_key";
const KEY_HEX = /^[0-9a-f]{64}$/;

/** 저장된 키. 없거나 형식이 틀리면 fresh로 바꿔 쓰고 그 값을 돌려준다(형식이 틀린 키로는 대조가 늘 실패하므로 고쳐 쓴다) */
export function eraseKey(db: Db, fresh: string): string {
  const v = db.first<{ v: string }>("SELECT v FROM meta WHERE k = ?", KEY)?.v ?? null;
  if (v !== null && KEY_HEX.test(v)) return v;
  db.run("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", KEY, fresh);
  return fresh;
}

/** 읽기만(차단 처리의 대조): 키가 없으면 null(아직 아무 화면도 값을 보이지 않았다 = 맞는 값이 있을 수 없다) */
export function eraseKeyIfAny(db: Db): string | null {
  const v = db.first<{ v: string }>("SELECT v FROM meta WHERE k = ?", KEY)?.v ?? null;
  return v !== null && KEY_HEX.test(v) ? v : null;
}

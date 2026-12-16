// 배포 창의 옛 DO 판별(worker.md 구현 중 변경 106 (차) ⑤·⑦). 새 Worker가 아직 그 RPC 메서드가 없는 옛 DO를 부르면 workerd가 던진다:
// TypeError이고 메시지가 RPC와 따옴표 친 메서드 이름을 품는다. 그 모양만 안내·대체 경로로 바꾸고 다른 DO 예외는 그대로 던진다.
export const missingRpc = (e: unknown, method: string): boolean => e instanceof TypeError && e.message.includes("RPC") && e.message.includes(`"${method}"`);

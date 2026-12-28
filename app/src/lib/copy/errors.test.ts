import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AppError, ErrorCode, ErrorPayload, Stage } from '../bindings';
import {
  ERROR_CODES,
  LINKED_HELP_IDS,
  NO_ACTION_EXCEPTIONS,
  actionLabel,
  recheckStatus,
  errorCopy,
  helpLinkLabel,
  helpTopic,
  isAppError,
  toAppError,
  type ActionId,
  type ErrorContext,
  type ErrorDiagnosis,
  type ErrorPlace,
  type LinkedHelpId,
} from './errors';
import { t } from './ko';

// 이 파일은 content.md §15.2 표의 골든이다. 값은 표의 굵은 글자 그대로 옮긴다.

const RAW = 'RAW-MESSAGE-온리-L1';
const API_MSG = 'API-MESSAGE-온리-L1';

function err(code: ErrorCode, payload: ErrorPayload | null = null, stage: Stage | null = null): AppError {
  return { code, message: RAW, stage, resumable: false, payload };
}

const http = (status: number): AppError => err('http', { type: 'http', status, requestKind: 'api' });
const pathPayload = (path: string): ErrorPayload => ({ type: 'path', path });

const R: ErrorContext = { place: 'resolve' };
const D: ErrorContext = { place: 'job' };
const DP: ErrorContext = { place: 'job', partialBytes: 1024 };
const T: ErrorContext = { place: 'other' };

const PLACES: ErrorPlace[] = ['resolve', 'job', 'cookie', 'other'];
const DIAGNOSES: ErrorDiagnosis[] = ['local', 'service', 'unknown'];

/** 모든 코드를 payload까지 갖춰 만든다(전수 검사용) */
function sample(code: ErrorCode, stage: Stage | null = null): AppError {
  switch (code) {
    case 'api':
      return err(code, { type: 'api', code: 9, apiMessage: API_MSG }, stage);
    case 'http':
      return err(code, { type: 'http', status: 503, requestKind: 'api' }, stage);
    case 'authRequired':
      return err(code, { type: 'authRequired', status: 401 }, stage);
    case 'noPlayback':
      return err(code, { type: 'noPlayback', adult: true }, stage);
    case 'qualityNotFound':
      return err(code, { type: 'qualityNotFound', requested: '1080p', available: ['720p'] }, stage);
    case 'diskFull':
    case 'fileTooLarge':
    case 'fileLocked':
    case 'partialRecording':
    case 'io':
    case 'settings':
    case 'fileMissing':
      return err(code, pathPayload('D:\\영상'), stage);
    case 'duplicateOutput':
      return err(code, { type: 'duplicateOutput', jobId: 7 }, stage);
    default:
      return err(code, null, stage);
  }
}

describe('errorCopy 전체 표', () => {
  it('오류 코드는 34개(코어 25 + 셸 9)', () => {
    expect(ERROR_CODES).toHaveLength(34);
  });

  // 모든 code × 위치 × .part 유무 × 쿠키 사용 × 진단에서 3요소가 갖춰지고 DC8·C6 규칙을 지킨다.
  for (const code of ERROR_CODES) {
    for (const place of PLACES) {
      it(`${code} @ ${place}`, () => {
        for (const partialBytes of [null, 1024]) {
          for (const cookiesEnabled of [false, true]) {
           for (const naverCookiesSaved of [false, true]) {
            for (const diagnosis of DIAGNOSES) {
              const ctx: ErrorContext = { place, partialBytes, cookiesEnabled, naverCookiesSaved, diagnosis, channelName: '가짜 채널', myChannel: '내 가짜 채널' };
              for (const stage of [null, 'resolve', 'download'] as (Stage | null)[]) {
                const c = errorCopy(sample(code, stage), ctx);
                const label = `${code} ${place} part=${partialBytes} cookies=${cookiesEnabled} saved=${naverCookiesSaved} ${diagnosis} ${stage}`;
                // 제목: 사건 한 문장, 마침표 없음, 비어 있지 않다
                expect(c.title.length, label).toBeGreaterThan(0);
                expect(c.title, label).not.toMatch(/[.?!]$/);
                expect(c.title, label).not.toMatch(/\. /);
                // 본문: 문장마다 마침표(쿠키 입력의 invalidInput만 제목이 전부다)
                if (c.body) {
                  expect(c.body, label).toMatch(/\.$/);
                  expect(c.body, label).not.toBe('다시 시도해 주세요.');
                }
                // 빈 자리·변수 잔재 없음
                expect(`${c.title}${c.body}${c.rows.join('')}`, label).not.toMatch(/\{\w+\}|undefined|null|NaN/);
                // DC8: 제목·본문·행에 코드·HTTP 번호·코어 원문·치지직 응답 원문이 없다
                const l0 = `${c.title}\n${c.body}\n${c.rows.join('\n')}`;
                expect(l0, label).not.toMatch(/코드|HTTP|\(코드|0x|E\d{3,}/);
                expect(l0, label).not.toContain(RAW);
                expect(l0, label).not.toContain(API_MSG);
                // 버튼은 세 개까지, 중복 없음, 글자가 있다
                expect(c.actions.length, label).toBeLessThanOrEqual(3);
                expect(new Set(c.actions).size, label).toBe(c.actions.length);
                for (const a of c.actions) expect(actionLabel(a).length, `${label} ${a}`).toBeGreaterThan(0);
                // C6: 본문이 시키는 버튼은 L0에 있다
                if (c.body.includes('문제 보고용 정보를 복사해')) expect(c.actions, label).toContain('copyReport');
                // D에서 "다시 시도"와 "이어서 다운로드"는 .part 유무로만 갈린다(§6.3)
                if (place === 'job' && partialBytes == null) expect(c.actions, label).not.toContain('resume');
                if (place === 'job' && partialBytes != null) expect(c.actions, label).not.toContain('retry');
                // R에는 목록 동작이 없다.
                if (place === 'resolve') {
                  // reresolve는 R에서 소유권 확인 못 함 하나만 쓴다(본문이 다시 불러오라 한다: 열린 카드의 같은 주소를 다시 부른다, 리뷰 M3 D4)
                  const jobOnly: ActionId[] = ['resume', 'restartFresh', 'remove', ...(code === 'ownershipUnknown' ? [] : (['reresolve'] as const)), 'openFolder'];
                  for (const a of jobOnly) expect(c.actions, label).not.toContain(a);
                }
              }
            }
           }
          }
        }
      });
    }
  }
});

interface Row {
  name: string;
  error: AppError;
  ctx: ErrorContext;
  title: string;
  body: string;
  actions: ActionId[];
  detail: string | null;
  rows?: string[];
  helpId?: LinkedHelpId;
}

const PART_KEPT = '다운로드한 부분은 그대로 있어요.';
const SEND = '문제 보고용 정보를 복사해 관리자에게 보내 주세요.';
const IF_PERSISTS = `계속되면 ${SEND}`;
const API_ERR = err('api', { type: 'api', code: 9, apiMessage: ` ${API_MSG} ` });
const QUALITY = err('qualityNotFound', { type: 'qualityNotFound', requested: '1080p', available: ['720p'] });
const AUTH = (stage: Stage | null) => err('authRequired', { type: 'authRequired', status: 401 }, stage);
const ADULT = err('noPlayback', { type: 'noPlayback', adult: true });
const PLAIN = err('noPlayback', { type: 'noPlayback', adult: false });
const DISK = err('diskFull', pathPayload('D:\\영상'));
const PATHED = (code: ErrorCode) => err(code, pathPayload('D:\\영상'));

// content.md §15.2: 코드 34개 × 자리별 L0(제목·본문·버튼)와 L1
const GOLDEN: Row[] = [
  {
    name: 'invalidUrl: 버튼 없음(입력칸이 행동)',
    error: err('invalidUrl'),
    ctx: R,
    title: '치지직 영상 주소가 아니에요',
    body: '영상 주소는 chzzk.naver.com/video/…, …/clips/…, …/live/… 모양이에요.',
    actions: [],
    detail: null,
  },
  {
    name: 'api R: apiMessage는 L1',
    error: API_ERR,
    ctx: R,
    title: '치지직이 요청을 거절했어요',
    body: `잠시 뒤 다시 시도해 주세요. ${IF_PERSISTS}`,
    actions: ['retry', 'copyReport'],
    detail: `치지직 응답: ${API_MSG}\n치지직 응답 코드: 9`,
    helpId: 'report',
  },
  {
    name: 'api D .part: 받은 부분 문장이 본문 끝에',
    error: err('api', { type: 'api', code: 9, apiMessage: null }),
    ctx: DP,
    title: '치지직이 요청을 거절했어요',
    body: `잠시 뒤 다시 시도해 주세요. ${IF_PERSISTS} ${PART_KEPT}`,
    actions: ['resume', 'copyReport'],
    detail: '치지직 응답 코드: 9',
    helpId: 'report',
  },
  {
    name: 'http 404',
    error: http(404),
    ctx: R,
    title: '영상을 찾을 수 없어요',
    body: '삭제됐거나 비공개로 바뀌었을 수 있어요.',
    actions: ['close'],
    detail: '오류 코드: http-404',
  },
  {
    name: 'http 410 D',
    error: http(410),
    ctx: D,
    title: '영상을 찾을 수 없어요',
    body: '삭제됐거나 비공개로 바뀌었을 수 있어요.',
    actions: ['remove'],
    detail: '오류 코드: http-410',
  },
  {
    name: 'http 429: {mins}분 변수',
    error: http(429),
    ctx: R,
    title: '요청이 너무 많아요',
    body: '1분쯤 뒤 다시 시도해 주세요.',
    actions: ['retry'],
    detail: '오류 코드: http-429',
  },
  {
    name: 'http 429 D .part',
    error: http(429),
    ctx: DP,
    title: '요청이 너무 많아요',
    body: `1분쯤 뒤 다시 시도해 주세요. ${PART_KEPT}`,
    actions: ['resume'],
    detail: '오류 코드: http-429',
  },
  {
    name: 'http 그 밖, 진단 service',
    error: http(503),
    ctx: { ...R, diagnosis: 'service' },
    title: '치지직이 응답하지 않아요',
    body: '인터넷은 연결된 것 같아요. 치지직 쪽 문제일 수 있어 잠시 뒤 다시 시도해 주세요.',
    actions: ['retry'],
    detail: '오류 코드: http-503',
  },
  {
    name: 'http 그 밖, 진단 unknown(기본)',
    error: http(503),
    ctx: R,
    title: '치지직 응답을 받지 못했어요',
    body: `잠시 뒤 다시 시도해 주세요. ${IF_PERSISTS}`,
    actions: ['retry', 'copyReport'],
    detail: '오류 코드: http-503',
    helpId: 'report',
  },
  {
    name: 'http 403은 같은 요청이 끝내 실패한다: 받은 부분 문장이 없다',
    error: http(403),
    ctx: DP,
    title: '치지직 응답을 받지 못했어요',
    body: `잠시 뒤 다시 시도해 주세요. ${IF_PERSISTS}`,
    actions: ['resume', 'copyReport'],
    detail: '오류 코드: http-403',
    helpId: 'report',
  },
  {
    name: 'authRequired download',
    error: AUTH('download'),
    ctx: D,
    title: '영상 서버가 접근을 막았어요',
    body: '주소를 새로 받아도 계속 거절돼요. 완료되지 않은 파일은 지웠어요.',
    actions: ['restartFresh'],
    detail: null,
  },
  {
    name: 'authRequired download .part: 생방송 녹화는 남는다',
    error: AUTH('download'),
    ctx: DP,
    title: '영상 서버가 접근을 막았어요',
    body: `주소를 새로 받아도 계속 거절돼요. ${PART_KEPT}`,
    actions: ['resume'],
    detail: null,
  },
  {
    name: 'authRequired 쿠키 켜짐',
    error: AUTH('resolve'),
    ctx: { ...R, cookiesEnabled: true },
    title: '네이버 로그인 정보가 만료됐어요',
    body: '브라우저에서 네이버에 다시 로그인한 뒤 새 값을 넣어 주세요.',
    actions: ['reenterCookies'],
    detail: null,
  },
  {
    name: 'authRequired 쿠키 꺼짐',
    error: AUTH(null),
    ctx: { ...R, cookiesEnabled: false },
    title: '네이버 로그인 정보가 필요한 영상이에요',
    body: '연령 제한이나 구독자 전용 영상이에요. 설정에서 네이버 로그인 정보를 넣으면 다운로드할 수 있어요.',
    actions: ['openCookieSettings'],
    detail: null,
  },
  {
    name: 'authRequired 저장됨·꺼짐',
    error: AUTH(null),
    ctx: { ...R, cookiesEnabled: false, naverCookiesSaved: true },
    title: '네이버 로그인 정보가 필요한 영상이에요',
    body: '연령 제한이나 구독자 전용 영상이에요. 저장한 네이버 로그인 정보를 켜면 다운로드할 수 있어요.',
    actions: ['enableCookies'],
    detail: null,
  },
  {
    name: 'authRequired 저장됨·꺼짐 D',
    error: AUTH('resolve'),
    ctx: { ...D, naverCookiesSaved: true },
    title: '네이버 로그인 정보가 필요한 영상이에요',
    body: '연령 제한이나 구독자 전용 영상이에요. 저장한 네이버 로그인 정보를 켜면 다운로드할 수 있어요.',
    actions: ['enableCookies'],
    detail: null,
  },
  {
    name: 'authRequired 켜짐이 저장됨보다 먼저',
    error: AUTH(null),
    ctx: { ...R, cookiesEnabled: true, naverCookiesSaved: true },
    title: '네이버 로그인 정보가 만료됐어요',
    body: '브라우저에서 네이버에 다시 로그인한 뒤 새 값을 넣어 주세요.',
    actions: ['reenterCookies'],
    detail: null,
  },
  {
    name: 'authRequired 꺼진 채 실패한 뒤 켬 R',
    error: AUTH(null),
    ctx: { ...R, cookiesEnabled: true, naverCookiesSaved: true, cookiesAtFailure: false },
    title: '네이버 로그인 정보를 켰어요',
    body: '켠 네이버 로그인 정보로 다시 불러와 주세요.',
    actions: ['reresolve'],
    detail: null,
  },
  {
    name: 'authRequired 꺼진 채 실패한 뒤 켬 D',
    error: AUTH('resolve'),
    ctx: { ...D, cookiesEnabled: true, naverCookiesSaved: true, cookiesAtFailure: false },
    title: '네이버 로그인 정보를 켰어요',
    body: '켠 네이버 로그인 정보로 다시 불러와 주세요.',
    actions: ['reresolve'],
    detail: null,
  },
  {
    name: 'authRequired 보낸 채 실패하면 지금 꺼져도 만료',
    error: AUTH(null),
    ctx: { ...R, cookiesEnabled: false, naverCookiesSaved: true, cookiesAtFailure: true },
    title: '네이버 로그인 정보가 만료됐어요',
    body: '브라우저에서 네이버에 다시 로그인한 뒤 새 값을 넣어 주세요.',
    actions: ['reenterCookies'],
    detail: null,
  },
  {
    name: 'noPlayback adult 꺼진 채 실패한 뒤 켬',
    error: ADULT,
    ctx: { ...R, cookiesEnabled: true, naverCookiesSaved: true, cookiesAtFailure: false },
    title: '네이버 로그인 정보를 켰어요',
    body: '켠 네이버 로그인 정보로 다시 불러와 주세요.',
    actions: ['reresolve'],
    detail: null,
  },
  {
    name: 'noPlayback adult 저장됨·꺼짐',
    error: ADULT,
    ctx: { ...R, cookiesEnabled: false, naverCookiesSaved: true },
    title: '성인 인증한 네이버 로그인 정보가 필요한 영상이에요',
    body: '저장한 네이버 로그인 정보를 켜면 다운로드할 수 있어요.',
    actions: ['enableCookies'],
    detail: null,
  },
  {
    name: 'noPlayback adult 켜짐이 저장됨보다 먼저',
    error: ADULT,
    ctx: { ...R, cookiesEnabled: true, naverCookiesSaved: true },
    title: '성인 인증이 필요한 영상이에요',
    body: '성인 인증한 계정의 네이버 로그인 정보인지 확인해 주세요.',
    actions: ['reenterCookies'],
    detail: null,
  },
  {
    name: 'noPlayback adult 쿠키 켜짐',
    error: ADULT,
    ctx: { ...R, cookiesEnabled: true },
    title: '성인 인증이 필요한 영상이에요',
    body: '성인 인증한 계정의 네이버 로그인 정보인지 확인해 주세요.',
    actions: ['reenterCookies'],
    detail: null,
  },
  {
    name: 'noPlayback adult 쿠키 꺼짐',
    error: ADULT,
    ctx: { ...R, cookiesEnabled: false },
    title: '성인 인증한 네이버 로그인 정보가 필요한 영상이에요',
    body: '네이버 로그인 정보가 있어야 다운로드할 수 있어요.',
    actions: ['openCookieSettings'],
    detail: null,
  },
  {
    name: 'noPlayback 일반 R',
    error: PLAIN,
    ctx: R,
    title: '아직 다운로드할 수 없는 영상이에요',
    body: '방송 직후라 처리 중이거나 다시보기가 꺼져 있을 수 있어요.',
    actions: ['retry'],
    detail: null,
  },
  {
    name: 'noPlayback 일반 D: 다시 불러오기',
    error: PLAIN,
    ctx: DP,
    title: '아직 다운로드할 수 없는 영상이에요',
    body: '방송 직후라 처리 중이거나 다시보기가 꺼져 있을 수 있어요.',
    actions: ['reresolve'],
    detail: null,
  },
  {
    name: 'notLive R: 방송이 시작된 뒤 다시',
    error: err('notLive'),
    ctx: R,
    title: '지금 방송 중이 아니에요',
    body: '방송이 시작된 뒤 다시 시도해 주세요.',
    actions: ['retry'],
    detail: null,
  },
  {
    name: 'notLive D: job 자리는 다른 방송을 옛 파일로 받지 않도록 [다시 녹화]',
    error: err('notLive'),
    ctx: D,
    title: '지금 방송 중이 아니에요',
    body: '방송이 다시 시작되면 [다시 녹화]로 새로 녹화할 수 있어요.',
    actions: ['recordAgain'],
    detail: null,
  },
  {
    name: 'notLive D: 받다 만 파일이 있어도 오류 표는 [다시 녹화]다([이어서 다운로드]는 jobs.ts가 앞에 붙인다)',
    error: err('notLive'),
    ctx: DP,
    title: '지금 방송 중이 아니에요',
    body: '방송이 다시 시작되면 [다시 녹화]로 새로 녹화할 수 있어요.',
    actions: ['recordAgain'],
    detail: null,
  },
  {
    name: 'nothingRecorded D: 파일이 남지 않았다',
    error: err('nothingRecorded'),
    ctx: D,
    title: '녹화된 내용이 없어요',
    body: '방송 영상이 오기 전에 마쳤어요. 방송 중일 때 다시 시도해 주세요.',
    actions: ['retry'],
    detail: null,
  },
  {
    name: 'encrypted R: 우회 안내 없음',
    error: err('encrypted'),
    ctx: R,
    title: '보호된 영상이라 다운로드할 수 없어요',
    body: '중계권 등의 이유로 암호화된 영상은 지원하지 않아요.',
    actions: ['close'],
    detail: null,
    helpId: 'encrypted',
  },
  {
    name: 'encrypted D',
    error: err('encrypted'),
    ctx: D,
    title: '보호된 영상이라 다운로드할 수 없어요',
    body: '중계권 등의 이유로 암호화된 영상은 지원하지 않아요.',
    actions: ['remove'],
    detail: null,
    helpId: 'encrypted',
  },
  {
    name: 'noQualities R',
    error: err('noQualities'),
    ctx: R,
    title: '다운로드할 수 있는 화질이 없어요',
    body: '영상 처리가 끝나지 않았을 수 있어요. 잠시 뒤 다시 시도해 주세요.',
    actions: ['retry'],
    detail: null,
  },
  {
    name: 'noQualities D .part',
    error: err('noQualities'),
    ctx: DP,
    title: '다운로드할 수 있는 화질이 없어요',
    body: `영상 처리가 끝나지 않았을 수 있어요. 잠시 뒤 다시 시도해 주세요. ${PART_KEPT}`,
    actions: ['reresolve'],
    detail: null,
  },
  {
    name: 'qualityNotFound: 화질은 L1',
    error: QUALITY,
    ctx: D,
    title: '고른 화질이 더 이상 없어요',
    body: '다시 불러와서 다른 화질을 골라 주세요. 완료되지 않은 파일은 지우고 새로 다운로드해요.',
    actions: ['reresolve'],
    detail: '고른 화질: 1080p',
  },
  {
    name: 'playbackChanged',
    error: err('playbackChanged'),
    ctx: D,
    title: '영상 형식이 바뀌었어요',
    body: '치지직이 영상을 다시 처리했어요. 다시 불러와서 화질을 골라 처음부터 다운로드해야 해요.',
    actions: ['reresolve'],
    detail: null,
  },
  {
    name: 'rangeOutOfBounds',
    error: err('rangeOutOfBounds'),
    ctx: D,
    title: '고른 구간을 이 영상에서 찾지 못했어요',
    body: '영상 길이가 바뀌었을 수 있어요. 구간을 다시 골라 주세요.',
    actions: ['reresolve'],
    detail: null,
  },
  {
    name: 'rangeUnsupported: 전체는 받을 수 있다',
    error: err('rangeUnsupported'),
    ctx: D,
    title: '이 영상은 구간만 다운로드할 수 없어요',
    body: '구간을 지우고 전체를 다운로드해 주세요.',
    actions: ['reresolve'],
    detail: null,
  },
  {
    name: 'sourceChanged D',
    error: err('sourceChanged'),
    ctx: D,
    title: '원본 영상이 바뀌어 이어서 다운로드할 수 없어요',
    body: '완료되지 않은 파일은 지웠어요. 처음부터 다시 다운로드해 주세요.',
    actions: ['restartFresh'],
    detail: null,
  },
  {
    name: 'refreshExhausted D .part',
    error: err('refreshExhausted'),
    ctx: DP,
    title: '영상 주소가 계속 만료돼요',
    body: `주소를 여러 번 새로 받았지만 이어서 다운로드하지 못했어요. ${PART_KEPT}`,
    actions: ['resume', 'copyReport'],
    detail: null,
  },
  {
    name: 'refreshExhausted R: 받은 부분이 없다',
    error: err('refreshExhausted'),
    ctx: R,
    title: '영상 주소가 계속 만료돼요',
    body: '주소를 여러 번 새로 받았지만 이어서 다운로드하지 못했어요.',
    actions: ['retry', 'copyReport'],
    detail: null,
  },
  {
    name: 'unsupported: 원문은 L1',
    error: err('unsupported'),
    ctx: R,
    title: '아직 지원하지 않는 영상 형식이에요',
    body: SEND,
    actions: ['copyReport'],
    detail: RAW,
    helpId: 'report',
  },
  {
    name: 'parse',
    error: err('parse'),
    ctx: R,
    title: '치지직 응답을 읽지 못했어요',
    body: '치지직이 바뀌었을 수 있어요. 잠시 뒤 다시 시도하고, 계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요.',
    actions: ['retry', 'copyReport'],
    detail: RAW,
    helpId: 'report',
  },
  {
    name: 'lengthMismatch D',
    error: err('lengthMismatch'),
    ctx: D,
    title: '다운로드한 파일이 손상됐어요',
    body: '다운로드한 크기가 예상과 달라 완료되지 않은 파일을 지웠어요. 처음부터 다시 다운로드해 주세요.',
    actions: ['restartFresh'],
    detail: null,
  },
  {
    name: 'network local R',
    error: err('network'),
    ctx: { ...R, diagnosis: 'local' },
    title: '인터넷에 연결되지 않은 것 같아요',
    body: '연결을 확인한 뒤 다시 시도해 주세요.',
    actions: ['retry'],
    detail: null,
  },
  {
    name: 'network local D .part',
    error: err('network'),
    ctx: { ...DP, diagnosis: 'local' },
    title: '인터넷에 연결되지 않은 것 같아요',
    body: `연결을 확인한 뒤 다시 시도해 주세요. ${PART_KEPT}`,
    actions: ['resume'],
    detail: null,
  },
  {
    name: 'network service',
    error: err('network'),
    ctx: { ...R, diagnosis: 'service' },
    title: '치지직이 응답하지 않아요',
    body: '인터넷은 연결된 것 같아요. 치지직 쪽 문제일 수 있어 잠시 뒤 다시 시도해 주세요.',
    actions: ['retry'],
    detail: null,
  },
  {
    name: 'network unknown D (.part 없음)',
    error: err('network'),
    ctx: { ...D, diagnosis: 'unknown' },
    title: '연결이 끊겼어요',
    body: '잠시 뒤 다시 시도해 주세요.',
    actions: ['retry'],
    detail: null,
  },
  {
    name: 'network unknown D .part',
    error: err('network'),
    ctx: DP,
    title: '연결이 끊겼어요',
    body: `잠시 뒤 다시 시도해 주세요. ${PART_KEPT}`,
    actions: ['resume'],
    detail: null,
  },
  {
    name: 'diskFull 행(.part 있음)',
    error: DISK,
    ctx: DP,
    title: '저장 공간이 부족해요',
    body: `공간을 비운 뒤 이어서 다운로드하면 멈춘 곳부터 이어가요. ${PART_KEPT}`,
    actions: ['resume', 'openFolder'],
    detail: '저장 폴더: D:\\영상',
  },
  {
    name: 'diskFull 카드',
    error: DISK,
    ctx: R,
    title: '저장 공간이 부족해요',
    body: '공간을 비운 뒤 다시 시도해 주세요.',
    actions: ['retry', 'changeFolder'],
    detail: '저장 폴더: D:\\영상',
  },
  {
    name: 'fileTooLarge D .part: 받은 부분은 남는다',
    error: PATHED('fileTooLarge'),
    ctx: DP,
    title: '파일이 저장 장치의 크기 한도를 넘었어요',
    body: `FAT32처럼 파일 하나의 크기를 제한하는 저장 장치예요. 다른 저장 장치의 폴더로 바꿔 주세요. ${PART_KEPT}`,
    actions: ['resume', 'openFolder'],
    detail: '경로: D:\\영상',
  },
  {
    name: 'fileTooLarge R: 폴더를 바꾼다',
    error: PATHED('fileTooLarge'),
    ctx: R,
    title: '파일이 저장 장치의 크기 한도를 넘었어요',
    body: 'FAT32처럼 파일 하나의 크기를 제한하는 저장 장치예요. 다른 저장 장치의 폴더로 바꿔 주세요.',
    actions: ['changeFolder'],
    detail: '경로: D:\\영상',
  },
  {
    name: 'fileLocked D',
    error: PATHED('fileLocked'),
    ctx: D,
    title: '다른 프로그램이 파일을 쓰고 있어요',
    body: '이 파일을 연 플레이어나 백신 검사가 끝난 뒤 다시 시도해 주세요.',
    actions: ['retry', 'openFolder'],
    detail: '경로: D:\\영상',
  },
  {
    name: 'partialRecording D: 지우지 않았다고 알리고 다른 이름을 권한다',
    error: PATHED('partialRecording'),
    ctx: D,
    title: '같은 이름으로 마치지 않은 녹화가 있어요',
    body: '녹화는 다시 할 수 없어 그 파일을 지우지 않았어요. 다시 불러와 다른 이름으로 녹화해 주세요.',
    actions: ['reresolve'],
    detail: '경로: D:\\영상',
  },
  {
    name: 'io D: 경로와 원문은 L1',
    error: PATHED('io'),
    ctx: DP,
    title: '파일을 저장하지 못했어요',
    body: `폴더에 쓸 권한이 있는지 확인해 주세요. ${PART_KEPT}`,
    actions: ['resume', 'openFolder'],
    detail: `경로: D:\\영상\n${RAW}`,
  },
  {
    name: 'settings',
    error: PATHED('settings'),
    ctx: T,
    title: '설정을 저장하지 못했어요',
    body: '설정 폴더에 쓸 수 없어요. 디스크 공간과 권한을 확인해 주세요.',
    actions: ['openConfigFolder'],
    detail: '경로: D:\\영상',
  },
  {
    // 행(D): 폴더를 고친 뒤 그 작업을 다시 받는 길(M8 리뷰 D1)
    name: 'settings D: [설정 폴더 열기][다시 시도]',
    error: PATHED('settings'),
    ctx: D,
    title: '설정을 저장하지 못했어요',
    body: '설정 폴더에 쓸 수 없어요. 디스크 공간과 권한을 확인해 주세요.',
    actions: ['openConfigFolder', 'retry'],
    detail: '경로: D:\\영상',
  },
  {
    // [이어서 다운로드]를 주는 행은 다운로드한 부분이 남는다고도 말한다(§9.2-5, 검증 v3 copy-3)
    name: 'settings D(.part): [설정 폴더 열기][이어서 다운로드]',
    error: PATHED('settings'),
    ctx: DP,
    title: '설정을 저장하지 못했어요',
    body: `설정 폴더에 쓸 수 없어요. 디스크 공간과 권한을 확인해 주세요. ${PART_KEPT}`,
    actions: ['openConfigFolder', 'resume'],
    detail: '경로: D:\\영상',
  },
  {
    // 쿠키 사용 스위치를 켤 때의 io는 자격 증명 파일 읽기 실패다(#341): 쓰기 권한 본문은 맞지 않아 본문 없음
    name: 'io 쿠키 사용 스위치: 읽기 실패 제목',
    error: PATHED('io'),
    ctx: { place: 'other', cookieSwitch: true },
    title: '네이버 로그인 정보를 읽지 못했어요',
    body: '',
    actions: ['retry'],
    detail: `경로: D:\\영상\n${RAW}`,
  },
  {
    // 예전 설정 가져오기의 경로 없는 settings = 옛 settings.json 형식 오류(#341): 행동 없음, 원문은 L1
    name: 'settings 예전 설정 가져오기 형식 오류',
    error: err('settings'),
    ctx: { place: 'other', legacyImport: true },
    title: '예전 설정 파일을 읽지 못했어요',
    body: '',
    actions: [],
    detail: RAW,
  },
  {
    // 예전 설정 가져오기라도 설정 파일 쓰기 실패(경로 있음)는 그대로 '설정을 저장하지 못했어요'
    name: 'settings 예전 설정 가져오기 쓰기 실패',
    error: PATHED('settings'),
    ctx: { place: 'other', legacyImport: true },
    title: '설정을 저장하지 못했어요',
    body: '설정 폴더에 쓸 수 없어요. 디스크 공간과 권한을 확인해 주세요.',
    actions: ['openConfigFolder'],
    detail: '경로: D:\\영상',
  },
  {
    name: 'duplicateOutput',
    error: err('duplicateOutput', { type: 'duplicateOutput', jobId: 7 }),
    ctx: R,
    title: t('conflict.inQueue'),
    body: '같은 파일 이름으로 다운로드 중이거나 대기 중이에요.',
    actions: ['showInList'],
    detail: null,
  },
  {
    name: 'fileMissing D',
    error: PATHED('fileMissing'),
    ctx: D,
    title: '파일을 찾을 수 없어요',
    body: '옮기거나 지웠을 수 있어요.',
    actions: ['openFolder', 'restartFresh'],
    detail: '경로: D:\\영상',
  },
  {
    name: 'fileMissing 토스트: 제목만 혼자 읽힌다',
    error: PATHED('fileMissing'),
    ctx: T,
    title: '파일을 찾을 수 없어요',
    body: '옮기거나 지웠을 수 있어요.',
    actions: ['openFolder'],
    detail: '경로: D:\\영상',
  },
  {
    name: 'invalidInput 쿠키',
    error: err('invalidInput'),
    ctx: { place: 'cookie' },
    title: t('settings.cookie.bothRequired'),
    body: '',
    actions: [],
    detail: null,
  },
  {
    name: 'invalidInput 그 밖: 원문은 L1',
    error: err('invalidInput'),
    ctx: T,
    title: '입력한 값을 쓸 수 없어요',
    body: '다른 값을 넣어 주세요.',
    actions: [],
    detail: RAW,
  },
  {
    name: 'notLoggedIn',
    error: err('notLoggedIn'),
    ctx: R,
    title: '로그인이 필요해요',
    body: '치지직 계정으로 로그인한 뒤 다시 시도해 주세요.',
    actions: ['login'],
    detail: null,
  },
  {
    // 행(D)은 로그인한 동안에만 보인다: [로그인]은 할 일이 없어 빼고 원인과 다시 받는 길만(검증 v3 ux-1, 개정 30 ①). 받은 부분이 있으면 이어서 다운로드다
    name: 'notLoggedIn D: [다시 시도]',
    error: err('notLoggedIn'),
    ctx: D,
    title: '로그인이 필요해요',
    body: '로그인하지 않은 동안 예약한 시각이 와서 시작하지 못했어요.',
    actions: ['retry'],
    detail: null,
  },
  {
    name: 'notLoggedIn D(.part): [이어서 다운로드]',
    error: err('notLoggedIn'),
    ctx: DP,
    title: '로그인이 필요해요',
    body: `로그인하지 않은 동안 예약한 시각이 와서 시작하지 못했어요. ${PART_KEPT}`,
    actions: ['resume'],
    detail: null,
  },
  {
    name: 'notOwnContent: 채널 행',
    error: err('notOwnContent'),
    ctx: { ...R, channelName: '남의 채널', myChannel: '내 채널' },
    title: '내 채널의 영상만 다운로드할 수 있어요',
    body: '이 영상은 다른 채널의 영상이에요. 이 채널의 편집자라면 채널 주인에게 초대 주소를 받아 열어 주세요.',
    actions: ['recheck', 'close'],
    detail: null,
    rows: ['영상의 채널: ‘남의 채널’', '로그인한 채널: ‘내 채널’'],
    helpId: 'editors',
  },
  {
    name: 'notOwnContent R: 맡은 채널이 있으면 제목이 넓어진다',
    error: err('notOwnContent'),
    ctx: { ...R, channelName: '남의 채널', myChannel: '내 채널', delegatedCount: 1 },
    title: '내 채널이나 맡은 채널의 영상만 다운로드할 수 있어요',
    body: '이 영상은 다른 채널의 영상이에요. 이 채널의 편집자라면 채널 주인에게 초대 주소를 받아 열어 주세요.',
    actions: ['recheck', 'close'],
    detail: null,
    rows: ['영상의 채널: ‘남의 채널’', '로그인한 채널: ‘내 채널’'],
    helpId: 'editors',
  },
  {
    name: 'notOwnContent R: 맡은 채널의 생방송(L-D1)',
    error: err('notOwnContent'),
    ctx: { ...R, channelName: '남의 채널', myChannel: '내 채널', delegatedCount: 1, delegatedLive: true },
    title: '맡은 채널의 생방송은 녹화할 수 없어요',
    body: '방송이 끝나고 영상이 올라오면 다운로드할 수 있어요.',
    actions: ['close'],
    detail: null,
    rows: ['영상의 채널: ‘남의 채널’'],
    helpId: 'delegated-live',
  },
  {
    name: 'notOwnContent D: 맡은 채널의 생방송은 [목록에서 지우기]만',
    error: err('notOwnContent'),
    ctx: { ...D, channelName: '남의 채널', delegatedLive: true },
    title: '맡은 채널의 생방송은 녹화할 수 없어요',
    body: '방송이 끝나고 영상이 올라오면 다운로드할 수 있어요.',
    actions: ['remove'],
    detail: null,
    rows: ['영상의 채널: ‘남의 채널’'],
    helpId: 'delegated-live',
  },
  {
    name: 'notOwnContent D: 이름을 모르면 행이 없다',
    error: err('notOwnContent'),
    ctx: D,
    title: '내 채널의 영상만 다운로드할 수 있어요',
    body: '이 영상은 다른 채널의 영상이에요.',
    actions: ['remove'],
    detail: null,
    rows: [],
  },
  {
    name: 'ownershipUnknown R',
    error: err('ownershipUnknown'),
    ctx: R,
    title: '영상의 채널을 확인하지 못했어요',
    body: '내 채널의 영상인지 확인해야 다운로드할 수 있어요. 다시 불러와 주세요.',
    actions: ['reresolve'],
    detail: RAW,
  },
  {
    name: 'internal',
    error: err('internal'),
    ctx: T,
    title: '문제가 생겼어요',
    body: '앱을 다시 시작해 주세요. 계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요.',
    actions: ['copyReport'],
    detail: RAW,
    helpId: 'report',
  },
  {
    name: 'jobNotFound는 internal과 같다',
    error: err('jobNotFound'),
    ctx: T,
    title: '문제가 생겼어요',
    body: '앱을 다시 시작해 주세요. 계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요.',
    actions: ['copyReport'],
    detail: RAW,
    helpId: 'report',
  },
  {
    name: 'cancelled는 프런트에 오면 internal이다',
    error: err('cancelled'),
    ctx: T,
    title: '문제가 생겼어요',
    body: '앱을 다시 시작해 주세요. 계속되면 문제 보고용 정보를 복사해 관리자에게 보내 주세요.',
    actions: ['copyReport'],
    detail: RAW,
    helpId: 'report',
  },
];

describe('errorCopy 골든(§15.2 코드별 L0·L1)', () => {
  for (const g of GOLDEN) {
    it(g.name, () => {
      expect(errorCopy(g.error, g.ctx)).toEqual({
        title: g.title,
        body: g.body,
        rows: g.rows ?? [],
        detail: g.detail,
        actions: g.actions,
        helpId: g.helpId ?? null,
      });
    });
  }

  it('골든이 34개 코드를 모두 덮는다', () => {
    const covered = new Set(GOLDEN.map((g) => (g.error.code === 'cancelled' ? 'cancelled' : g.error.code)));
    for (const code of ERROR_CODES) expect(covered.has(code), code).toBe(true);
  });
});

describe('errorCopy 규칙', () => {
  it('제목·본문에는 e.message와 apiMessage가 들어가지 않고 L1(detail)에만 간다', () => {
    for (const code of ERROR_CODES) {
      for (const place of PLACES) {
        const c = errorCopy(sample(code), { place, partialBytes: 1, channelName: '가', myChannel: '나' });
        expect(`${c.title}${c.body}${c.rows.join('')}`, `${code} ${place}`).not.toContain(RAW);
        expect(`${c.title}${c.body}${c.rows.join('')}`, `${code} ${place}`).not.toContain(API_MSG);
      }
    }
    expect(errorCopy(sample('api'), R).detail).toContain(API_MSG);
    expect(errorCopy(sample('internal'), R).detail).toBe(RAW);
  });

  it('copyReport 문장 ↔ 버튼: 본문이 복사를 시키면 L0에 [문제 보고용 정보 복사]가 있다', () => {
    const asking: AppError[] = [API_ERR, http(503), err('unsupported'), err('parse'), err('internal'), err('jobNotFound'), err('refreshExhausted')];
    for (const e of asking) {
      for (const ctx of [R, D, DP, T]) {
        const c = errorCopy(e, ctx);
        if (c.body.includes('문제 보고용 정보를 복사해')) expect(c.actions, `${e.code} ${ctx.place}`).toContain('copyReport');
      }
    }
    // 이 문장은 "관리자"에게 보낸다(개발자 아님)
    expect(errorCopy(err('internal'), T).body).toContain('관리자에게 보내 주세요');
    expect(errorCopy(err('internal'), T).body).not.toContain('개발자');
  });

  it('network는 진단 세 분기(local/service/unknown)마다 제목이 다르고, 기본은 unknown이다', () => {
    const titles = DIAGNOSES.map((diagnosis) => errorCopy(err('network'), { ...R, diagnosis }).title);
    expect(new Set(titles).size).toBe(3);
    expect(titles).toEqual(['인터넷에 연결되지 않은 것 같아요', '치지직이 응답하지 않아요', '연결이 끊겼어요']);
    expect(errorCopy(err('network'), R).title).toBe('연결이 끊겼어요');
    // 사용자의 인터넷부터 의심하지 않는다(G-OUTAGE-R9)
    expect(JSON.stringify(titles)).not.toContain('불안정');
  });

  it('resumable 코드: .part가 있으면 body가 "다운로드한 부분은 그대로 있어요." 또는 "완료되지 않은 파일" 문장 중 하나를 말한다', () => {
    // 코어 `is_resumable`이 true인 코드(.part를 남긴다)
    const keep: AppError[] = [API_ERR, http(503), http(429), err('noQualities'), err('parse'), err('network'), DISK, PATHED('fileTooLarge'), PATHED('fileLocked'), PATHED('io'), err('refreshExhausted')];
    for (const e of keep) {
      expect(errorCopy(e, DP).body, `${e.code}`).toContain(PART_KEPT);
      // 받을 것이 없는 R에서는 말하지 않는다
      expect(errorCopy(e, R).body, `${e.code} R`).not.toContain(PART_KEPT);
    }
    // 코어가 .part를 지우는 코드는 지웠다고 말한다
    const deleted: AppError[] = [QUALITY, err('sourceChanged'), err('lengthMismatch')];
    for (const e of deleted) expect(errorCopy(e, DP).body, `${e.code}`).toContain('완료되지 않은 파일');
    // 4xx(408·429 제외)는 같은 요청이 끝내 실패해 .part를 지운다: 남아 있다고 말하지 않는다
    expect(errorCopy(http(403), DP).body).not.toContain(PART_KEPT);
  });

  it('"다시 시도해 주세요."만 있는 본문은 없다(이유가 앞)', () => {
    for (const code of ERROR_CODES) {
      for (const place of PLACES) {
        const b = errorCopy(sample(code), { place, partialBytes: 1 }).body;
        expect(b, `${code} ${place}`).not.toBe('다시 시도해 주세요.');
        if (b.includes('다시 시도해 주세요.')) expect(b.indexOf('다시 시도해 주세요.'), `${code} ${place}`).toBeGreaterThan(0);
      }
    }
  });

  it('encrypted는 우회·쿠키·도구 안내 없이 닫기/지우기만', () => {
    const r = errorCopy(err('encrypted'), { ...R, cookiesEnabled: false });
    expect(`${r.title}${r.body}`).not.toMatch(/쿠키|로그인|도구|방법/);
    expect(r.actions).toEqual(['close']);
  });

  it('encrypted와 authRequired download는 저장됨이어도 쿠키 갈래로 새지 않는다', () => {
    const ctx = { ...D, cookiesEnabled: false, naverCookiesSaved: true };
    expect(errorCopy(err('encrypted'), { ...R, naverCookiesSaved: true }).actions).toEqual(['close']);
    expect(errorCopy(err('encrypted'), ctx).actions).toEqual(['remove']);
    expect(errorCopy(AUTH('download'), ctx).actions).toEqual(['restartFresh']);
    expect(errorCopy(AUTH('download'), { ...ctx, partialBytes: 1024 }).actions).toEqual(['resume']);
  });

  it('http 429의 분은 변수 하나에서 온다(문구에 숫자+단위를 박지 않는다)', () => {
    expect(errorCopy(http(429), R).body).toMatch(/^\d+분쯤 뒤 다시 시도해 주세요\.$/);
  });

  it('D에서 "다시 시도"와 "이어서 다운로드"는 .part 유무로만 갈린다', () => {
    expect(errorCopy(err('network'), D).actions).toEqual(['retry']);
    expect(errorCopy(err('network'), DP).actions).toEqual(['resume']);
    // 행에는 [저장 폴더 변경…]이 없다: 다시 시도가 새 폴더를 쓰지 않는다(셸 retry_keeps_output_after_folder_change, DC-55 (1))
    expect(errorCopy(DISK, D).actions).toEqual(['retry']);
    expect(errorCopy(DISK, R).actions).toEqual(['retry', 'changeFolder']);
    expect(errorCopy(DISK, DP).actions).toEqual(['resume', 'openFolder']);
  });
});

describe('actionLabel(용어집 라벨, 창을 여는 버튼은 …)', () => {
  const LABELS: [ActionId, string][] = [
    ['retry', '다시 시도'],
    ['resume', '이어서 다운로드'],
    ['restartFresh', '처음부터 다시 다운로드'],
    ['close', '닫기'],
    ['remove', '목록에서 지우기'],
    ['openCookieSettings', '네이버 로그인 정보 넣기…'],
    ['reenterCookies', '네이버 로그인 정보 다시 넣기…'],
    ['enableCookies', '네이버 로그인 정보 켜기…'],
    ['reresolve', '다시 불러오기'],
    ['recordAgain', '다시 녹화'],
    ['copyReport', '문제 보고용 정보 복사'],
    ['openConfigFolder', '설정 폴더 열기'],
    ['showInList', '목록에서 보기'],
    // C-35-1: 오류 Notice 안에서는 바꿀 대상(저장 폴더)을 라벨에 담는다(DF-17)
    ['changeFolder', '저장 폴더 변경…'],
    ['login', '치지직으로 로그인'],
  ];
  for (const [id, label] of LABELS) {
    it(`${id} → ${label}`, () => {
      expect(actionLabel(id)).toBe(label);
    });
  }

  it('폴더 보기만 OS마다 다르다(D39)', () => {
    expect(actionLabel('openFolder', 'macos')).toBe('Finder에서 보기');
    expect(actionLabel('openFolder', 'windows')).toBe('폴더에서 보기');
    expect(actionLabel('openFolder')).toBe('폴더에서 보기');
  });

  it('창을 여는 버튼 라벨만 …로 끝난다', () => {
    const opens: ActionId[] = ['openCookieSettings', 'reenterCookies', 'enableCookies', 'changeFolder'];
    for (const [id, label] of LABELS) expect(label.endsWith('…'), id).toBe(opens.includes(id));
  });
});

describe('AppError 좁히기', () => {
  it('isAppError', () => {
    expect(isAppError(err('io'))).toBe(true);
    expect(isAppError({ code: 'nope', message: '' })).toBe(false);
    expect(isAppError('Command x not allowed')).toBe(false);
    expect(isAppError(null)).toBe(false);
  });

  it('toAppError: 문자열·Error는 internal, cancelled도 internal', () => {
    expect(toAppError('not allowed')).toMatchObject({ code: 'internal', message: 'not allowed' });
    expect(toAppError(new Error('boom'))).toMatchObject({ code: 'internal', message: 'boom' });
    expect(toAppError(err('cancelled')).code).toBe('internal');
    const io = err('io');
    expect(toAppError(io)).toBe(io);
  });
});

describe('recheck 동작 글자', () => {
  it('[다시 불러오기]는 reresolve와 같은 글자다', () => {
    expect(actionLabel('recheck')).toBe(t('action.reresolve'));
  });
});

// L2 도움말 링크(patterns.md §10.1, app.md 구현 중 변경 84)
describe('도움말 L2 링크', () => {
  const repo = (rel: string) => fileURLToPath(new globalThis.URL(`../../../../${rel}`, import.meta.url).href);
  const ids = (JSON.parse(readFileSync(repo('help/ids.json'), 'utf8')) as { ids: string[] }).ids;

  it('링크하는 주제는 help/ids.json에 있고 이름은 help/<id>.md의 제목 그대로다(content.md §9.1)', () => {
    expect(LINKED_HELP_IDS.length).toBeGreaterThan(0);
    for (const id of LINKED_HELP_IDS) {
      expect(ids, id).toContain(id);
      const h1 = readFileSync(repo(`help/${id}.md`), 'utf8').split('\n')[0];
      expect(h1, id).toBe(`# ${helpTopic(id)}`);
    }
  });

  // T66.4(UI 개편 DC-66): OS 절 셋, Windows = 다시 시작 → 내려받기 링크 하나 순서, macOS = 문구표 E-4,
  // Linux = 배포판 명령 코드 블록 + AppImage 갈래(T66.8: AppImage는 웹 구성요소를 품어 시스템 갱신으로 바뀌지 않는다). M14 리뷰 D3·D4
  it('help/engine.md: OS 절 셋과 절마다 고치는 길(T66.4·T66.8)', () => {
    const md = readFileSync(repo('help/engine.md'), 'utf8').replace(/\r\n/g, '\n');
    const sections = md.split(/^## /m).slice(1);
    const heads = sections.map((x) => x.split('\n')[0]);
    expect(heads).toEqual(['Windows {#engine-windows}', 'macOS {#engine-macos}', 'Linux {#engine-linux}']);
    const [win, mac, linux] = sections;
    const links = [...win.matchAll(/\]\((https:[^)]+)\)/g)];
    expect(links).toHaveLength(1);
    expect(win).toMatch(/^1\. 앱을 닫았다가 다시 여세요\.$/m);
    expect(win.indexOf('1. ')).toBeLessThan(win.indexOf(links[0][0]));
    expect(win.indexOf('2. ')).toBeLessThan(win.indexOf(links[0][0]));
    expect(mac).toContain('앱 화면은 Safari와 같은 웹 구성요소로 그립니다. 시스템 설정 › 일반 › 소프트웨어 업데이트에서 macOS를 최신으로 업데이트하세요.');
    const blocks = [...linux.matchAll(/```\n([^`]+)```/g)].map((m) => m[1].trim());
    expect(blocks).toEqual(['sudo apt upgrade', 'sudo dnf upgrade', 'sudo pacman -Syu']);
    expect(linux).toMatch(/^deb 패키지로 설치했다면 /m);
    const appimage = linux.split('\n').find((l) => l.startsWith('AppImage'));
    expect(appimage).toBeDefined();
    expect(appimage).toContain(`[${t('settings.about.checkUpdate')}]`);
  });

  it('링크 글자는 "도움말 보기: {주제}"다', () => {
    expect(helpLinkLabel('editors')).toBe(t('help.link.label', { topic: t('help.editors.title') }));
    expect(helpLinkLabel('editors')).toBe('도움말 보기: 다른 채널의 영상 다운로드');
  });

  it('helpId: editors는 편집자 안내가 있는 카드(R)의 notOwnContent에만, delegated-live는 맡은 채널의 생방송에만, encrypted는 encrypted에만, report는 관리자에게 보내라는 갈래에만 붙는다', () => {
    const places: ErrorPlace[] = ['resolve', 'job', 'cookie', 'other'];
    for (const code of ERROR_CODES) {
      for (const place of places) {
        for (const delegatedLive of [false, true]) {
          const c = errorCopy(sample(code), { place, delegatedLive });
          const want =
            code === 'encrypted'
              ? 'encrypted'
              : code === 'notOwnContent' && delegatedLive
                ? 'delegated-live'
                : code === 'notOwnContent' && place === 'resolve'
                  ? 'editors'
                  : c.body.includes('관리자에게')
                    ? 'report'
                    : null;
          expect(c.helpId, `${code} ${place} live=${delegatedLive}`).toBe(want);
        }
      }
    }
  });

  it('새 주제 둘의 링크 글자(DC-27): 문제 보고·로그인 거부', () => {
    expect(helpLinkLabel('report')).toBe('도움말 보기: 문제를 보고할 때');
    expect(helpLinkLabel('login-denied')).toBe('도움말 보기: 로그인이 거부될 때');
  });
});

// T27.1(DC-27): 사용자를 관리자에게 보내는 모든 갈래에 같은 화면 안 다음 행동이 있다 — L0 [문제 보고용 정보 복사] + L2 report 링크.
// 코드 34개 × 자리 넷 × 진단 셋 × 받은 부분 유무 × 쿠키 갈래 넷 × stage 전부를 돈다
describe('T27.1 관리자 연락 경로', () => {
  const STAGES: (Stage | null)[] = [null, 'resolve', 'download'];
  const COOKIES: Partial<ErrorContext>[] = [
    { cookiesEnabled: false },
    { cookiesEnabled: false, naverCookiesSaved: true },
    { cookiesEnabled: true, naverCookiesSaved: true, cookiesAtFailure: false },
    { cookiesEnabled: true },
  ];
  it('본문에 "관리자에게"가 들면 helpId === report이고 동작에 copyReport가 있다. 그 역도 성립한다', () => {
    let admin = 0;
    for (const code of ERROR_CODES)
      for (const stage of STAGES)
        for (const place of PLACES)
          for (const diagnosis of DIAGNOSES)
            for (const partialBytes of [0, 1024])
              for (const ck of COOKIES) {
                const c = errorCopy(sample(code, stage), { place, diagnosis, partialBytes, ...ck });
                const at = `${code} ${stage} ${place} ${diagnosis} part=${partialBytes} ${JSON.stringify(ck)}`;
                if (c.body.includes('관리자에게')) {
                  admin++;
                  expect(c.helpId, at).toBe('report');
                  expect(c.actions, at).toContain('copyReport');
                } else {
                  expect(c.helpId, at).not.toBe('report');
                }
              }
    // 빈 채로 통과하지 않는다: api·http·unsupported·parse·internal 갈래가 실제로 돌았다
    expect(admin).toBeGreaterThan(100);
  });
});

// T28.2(DC-28): 쿠키가 필요한 오류 갈래의 제목은 같은 알림 단추와 같은 대상 이름('네이버 로그인 정보')을 쓰고,
// 막 켠 갈래(justEnabled)의 제목은 켜기 전 갈래(none·savedOff)의 제목과 다른 문자열이다
describe('T28.2 쿠키 오류 갈래 제목', () => {
  const NONE: ErrorContext = { place: 'resolve', cookiesEnabled: false };
  const SAVED_OFF: ErrorContext = { place: 'resolve', cookiesEnabled: false, naverCookiesSaved: true };
  const JUST: ErrorContext = { place: 'resolve', cookiesEnabled: true, naverCookiesSaved: true, cookiesAtFailure: false };
  const branches = [
    { name: 'authRequired none', e: AUTH(null), ctx: NONE, action: 'openCookieSettings' },
    { name: 'authRequired savedOff', e: AUTH(null), ctx: SAVED_OFF, action: 'enableCookies' },
    { name: 'authRequired justEnabled', e: AUTH(null), ctx: JUST, action: 'reresolve' },
    { name: 'noPlayback adult none', e: ADULT, ctx: NONE, action: 'openCookieSettings' },
    { name: 'noPlayback adult savedOff', e: ADULT, ctx: SAVED_OFF, action: 'enableCookies' },
    { name: 'noPlayback adult justEnabled', e: ADULT, ctx: JUST, action: 'reresolve' },
  ] as const;

  it('갈래 여섯을 열거한다(갈래가 늘거나 줄면 이 표를 고친다)', () => {
    expect(branches.map((b) => [b.name, errorCopy(b.e, b.ctx).actions])).toEqual(branches.map((b) => [b.name, [b.action]]));
  });

  it('제목은 단추의 대상 이름 "네이버 로그인 정보"를 담고, 쿠키 단추의 라벨도 같은 이름을 담는다', () => {
    for (const b of branches) {
      const c = errorCopy(b.e, b.ctx);
      expect(c.title, b.name).toContain('네이버 로그인 정보');
      for (const a of c.actions) if (a !== 'reresolve') expect(actionLabel(a), b.name).toContain('네이버 로그인 정보');
    }
  });

  // M12 리뷰 D3: 본문이 '다시 불러와 주세요'면 단추도 R·D 어느 자리에서나 [다시 불러오기]다(본문 동사 = 단추 이름)
  it.each(['resolve', 'job'] as const)('justEnabled 단추는 본문 동사와 같은 [다시 불러오기](%s 자리)', (place) => {
    for (const e of [AUTH(place === 'job' ? 'resolve' : null), ADULT]) {
      const c = errorCopy(e, { ...JUST, place });
      expect(c.body).toContain('다시 불러와');
      expect(c.actions.map((a) => actionLabel(a))).toEqual([t('action.reresolve')]);
      expect(t('action.reresolve')).toBe('다시 불러오기');
    }
  });

  it('justEnabled 제목 ≠ none·savedOff 제목(인증 필요·성인 인증 모두)', () => {
    const title = (e: AppError, ctx: ErrorContext) => errorCopy(e, ctx).title;
    for (const e of [AUTH(null), ADULT]) {
      expect(title(e, JUST)).not.toBe(title(e, NONE));
      expect(title(e, JUST)).not.toBe(title(e, SAVED_OFF));
    }
  });
});

// T35.7(DC-35 35-R1): 불러오기 자리 오류의 해결 수단 = 그리는 단추(actions − close) + L2 링크. 0이면 예외 표에 이름이 있어야 한다
describe('35-R1 해결 수단 표(R 자리)', () => {
  const err = (code: ErrorCode): AppError => ({ code, message: '합성', stage: null, resumable: false, payload: null });
  const means = (c: ReturnType<typeof errorCopy>) => c.actions.filter((a) => a !== 'close').length + (c.helpId ? 1 : 0);

  it.each(ERROR_CODES.flatMap((code) => [false, true].map((on) => [code, on] as const)))('%s(쿠키 %s)', (code, on) => {
    const c = errorCopy(err(code), { place: 'resolve', cookiesEnabled: on, naverCookiesSaved: on });
    if (code in NO_ACTION_EXCEPTIONS) expect(means(c)).toBe(0);
    else expect(means(c)).toBeGreaterThanOrEqual(1);
  });

  it('맡은 채널의 생방송(delegatedLive)은 도움말 링크 하나이고, 그 밖의 notOwnContent는 [다시 불러오기] + 도움말 링크다(#344: 예외 ② 해제)', () => {
    const live = errorCopy(err('notOwnContent'), { place: 'resolve', delegatedLive: true });
    expect(live.actions.filter((a) => a !== 'close')).toEqual([]);
    expect(live.helpId).toBe('delegated-live');
    expect('delegatedLive' in NO_ACTION_EXCEPTIONS).toBe(false);
    const enc = errorCopy(err('encrypted'), { place: 'resolve' });
    expect(enc.actions.filter((a) => a !== 'close')).toEqual([]);
    expect(enc.helpId).toBe('encrypted');
    expect('encrypted' in NO_ACTION_EXCEPTIONS).toBe(false);
    const other = errorCopy(err('notOwnContent'), { place: 'resolve' });
    expect(other.actions.filter((a) => a !== 'close')).toEqual(['recheck']);
    expect(other.helpId).toBe('editors');
  });

  it('소유권 확인 못 함은 [다시 불러오기] 하나다: 본문 "다시 불러와 주세요"와 같은 라벨(DF-09, T35.4, 리뷰 M3 D4)', () => {
    const c = errorCopy(err('ownershipUnknown'), { place: 'resolve' });
    expect(c.actions).toEqual(['reresolve']);
    expect(actionLabel(c.actions[0])).toBe(t('action.reresolve'));
  });

  it('diskFull의 동작 라벨은 저장 폴더를 담는다(C-35-1, DF-17)', () => {
    const c = errorCopy(err('diskFull'), { place: 'resolve' });
    expect(c.actions).toContain('changeFolder');
    expect(actionLabel('changeFolder')).toBe(t('action.changeFolder'));
    expect(actionLabel('changeFolder')).toContain('저장 폴더');
  });

  it('재확인 실패 결과 글: 연결 못 함 = warning, 그 밖 = danger + 오류 제목, 실패 없음 = null', () => {
    expect(recheckStatus(null)).toBeNull();
    expect(recheckStatus(err('network'))).toEqual({ tone: 'warning', text: t('receive.recheck.offline') });
    expect(recheckStatus(err('internal'))).toEqual({ tone: 'danger', text: errorCopy(err('internal'), { place: 'other' }).title });
  });
});

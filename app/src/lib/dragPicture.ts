// 줄을 끄는 동안 커서를 따라다닐 그림(app.md 구현 중 변경 1010): 장면 그림과 제목. 색과 글꼴은 그 줄의 것을 읽는다.
// 셸이 Windows 끌기에 붙이므로 화면 요소가 아니라 픽셀로 넘긴다. 커서는 그림의 왼쪽 위에 놓인다.
import type { DragPicture } from './api';
import { formatCount } from './format/duration';

/** 장면을 이만큼만 기다린다. 늦으면 자리만 그린다: 그림 때문에 끌기가 늦어지지 않는다 */
const IMAGE_WAIT_MS = 120;
/** 커서에 가리지 않게 비우는 자리 */
const GAP = { x: 12, y: 14 };
const PAD = 8;
const MAX_TEXT = 180;
/** 그림자가 번질 자리 */
const SHADOW = 16;
/** 개수를 적는 동그라미의 높이 */
const BADGE = 20;

/** 그림에 옮길 수 있게(CORS) 다시 읽는다. 방금 화면에 그린 주소라 앱의 저장소에서 온다 */
async function load(src: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  const late = new Promise<null>((done) => setTimeout(done, IMAGE_WAIT_MS, null));
  return Promise.race([img.decode().then(() => img, () => null), late]);
}

/** 카드의 오른쪽 위 모서리에 걸친 개수. 글자색과 바탕색을 뒤집어 둔다 */
function badge(c: CanvasRenderingContext2D, x: number, count: number, bg: string, fg: string, font: string) {
  c.font = font;
  const text = formatCount(count);
  const w = Math.max(BADGE, Math.ceil(c.measureText(text).width) + PAD * 1.5);
  c.beginPath();
  c.roundRect(x - w + BADGE / 2, -BADGE / 2, w, BADGE, BADGE / 2);
  c.fillStyle = bg;
  c.fill();
  c.fillStyle = fg;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, x - w / 2 + BADGE / 2, 0.5);
}

/** 폭에 맞게 뒤를 줄인다 */
function fit(c: CanvasRenderingContext2D, text: string): string {
  if (c.measureText(text).width <= MAX_TEXT) return text;
  const chars = [...text];
  while (chars.length > 0 && c.measureText(`${chars.join('')}…`).width > MAX_TEXT) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

function base64(bytes: Uint8ClampedArray): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return btoa(parts.join(''));
}

/** 그리지 못하면 null이다. 그때는 Windows가 기본 그림을 보인다 */
export async function dragPicture(row: HTMLElement, title: string, count = 1): Promise<DragPicture | null> {
  try {
    const thumb = row.querySelector<HTMLElement>('[data-thumb]');
    const name = row.querySelector<HTMLElement>('.title, .job-title');
    const card = row.closest<HTMLElement>('.surface') ?? document.body;
    if (!thumb || !name) return null;
    const src = thumb.querySelector('img')?.src;
    const img = src ? await load(src) : null;
    const canvas = document.createElement('canvas');
    const c = canvas.getContext('2d');
    if (!c) return null;

    const [text, box, holder] = [getComputedStyle(name), getComputedStyle(card), getComputedStyle(thumb)];
    const font = `${text.fontWeight} ${text.fontSize} ${text.fontFamily}`;
    c.font = font;
    const label = fit(c, title);
    const [tw, th] = [thumb.clientWidth, thumb.clientHeight];
    const w = PAD + tw + PAD + Math.ceil(c.measureText(label).width) + PAD * 2;
    const h = PAD + th + PAD;

    const scale = window.devicePixelRatio;
    canvas.width = Math.ceil((GAP.x + w + SHADOW) * scale);
    canvas.height = Math.ceil((GAP.y + h + SHADOW) * scale);
    c.scale(scale, scale);
    c.translate(GAP.x, GAP.y);

    c.beginPath();
    c.roundRect(0, 0, w, h, PAD);
    c.save();
    c.fillStyle = box.backgroundColor;
    c.shadowColor = 'black';
    c.shadowBlur = PAD * scale;
    c.globalAlpha = 0.3;
    c.fill();
    c.restore();
    // 그림자는 바깥에만 남긴다: 비치는 카드 밑에 깔리면 탁해진다
    c.save();
    c.globalCompositeOperation = 'destination-out';
    c.fill();
    c.restore();
    c.save();
    c.globalAlpha = 0.92;
    c.fillStyle = box.backgroundColor;
    c.fill();
    c.restore();
    c.strokeStyle = holder.backgroundColor;
    c.stroke();

    c.save();
    c.beginPath();
    c.roundRect(PAD, PAD, tw, th, parseFloat(holder.borderRadius) || 0);
    c.clip();
    c.fillStyle = holder.backgroundColor;
    c.fillRect(PAD, PAD, tw, th);
    if (img) {
      const k = Math.max(tw / img.naturalWidth, th / img.naturalHeight);
      const [iw, ih] = [img.naturalWidth * k, img.naturalHeight * k];
      c.drawImage(img, PAD + (tw - iw) / 2, PAD + (th - ih) / 2, iw, ih);
    } else {
      const icon = thumb.querySelector('svg');
      if (icon) {
        const k = icon.clientWidth / 24;
        c.translate(PAD + (tw - icon.clientWidth) / 2, PAD + (th - icon.clientHeight) / 2);
        c.scale(k, k);
        c.strokeStyle = getComputedStyle(icon).color;
        c.lineWidth = 1.5 / k;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        for (const p of icon.querySelectorAll('path')) c.stroke(new Path2D(p.getAttribute('d') ?? ''));
      }
    }
    c.restore();

    c.font = font;
    c.fillStyle = text.color;
    c.textBaseline = 'middle';
    c.fillText(label, PAD + tw + PAD, h / 2);
    if (count > 1) badge(c, w, count, text.color, box.backgroundColor, `${text.fontWeight} ${getComputedStyle(row).fontSize} ${text.fontFamily}`);

    const { data, width, height } = c.getImageData(0, 0, canvas.width, canvas.height);
    return { width, height, rgba: base64(data) };
  } catch {
    return null;
  }
}

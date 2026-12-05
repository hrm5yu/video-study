// アプリのアイコン（動画画面に再生ボタンと進行バー）の元になるピクセル絵。
// BrandIcon.tsx と scripts/icons.ts がここを読む。K = 輪郭と再生ボタン、W = 画面、B = 進行バー。
// 右下に空色の影を1マスずらして重ねる。
export const pixelBody = [
  '.KKKKKKKKKKKKK.',
  'KWWWWWWWWWWWWWK',
  'KWWWWWKWWWWWWWK',
  'KWWWWWKKWWWWWWK',
  'KWWWWWKKKWWWWWK',
  'KWWWWWKKKKWWWWK',
  'KWWWWWKKKWWWWWK',
  'KWWWWWKKWWWWWWK',
  'KWWWWWKWWWWWWWK',
  'KWWWWWWWWWWWWWK',
  'KWBBBBBBBKWWWWK',
  'KWWWWWWWWWWWWWK',
  '.KKKKKKKKKKKKK.',
];
export const pixelColors = {K: '#282828', W: '#fbfbf9', B: '#8fb0d4'} as const;
export const pixelShadow = '#8fb0d4';
export const pixelBackground = '#ecebe6';
export const pixelWidth = pixelBody[0].length + 1;
export const pixelHeight = pixelBody.length + 1;

export type Pixel = {x: number; y: number; color: string};
const filled = pixelBody.flatMap((row, y) => [...row].flatMap((ch, x) => ch === '.' ? [] : [{x, y, ch}]));
export const shadowPixels: Pixel[] = filled.map(({x, y}) => ({x: x + 1, y: y + 1, color: pixelShadow}));
export const bodyPixels: Pixel[] = filled.map(({x, y, ch}) => ({x, y, color: pixelColors[ch as keyof typeof pixelColors]}));
/** 影を先に、本体を後に並べた、塗るマスの一覧。 */
export const pixels: Pixel[] = [...shadowPixels, ...bodyPixels];

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

/**
 * CRC32 計算用テーブル（PNG チャンク署名用）
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * バイト列の CRC32 を算出する
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * PNG チャンクを構築する
 */
function createChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * RGBA バッファを PNG バイナリへエンコードする
 */
function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    createChunk('IHDR', ihdr),
    createChunk('IDAT', compressed),
    createChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * 値の範囲制限
 */
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * 線形補間
 */
function mix(a, b, t) {
  return a + (b - a) * t;
}

/**
 * 滑らかなステップ関数
 */
function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * 5芒星（中心エンブレム）の符号付き距離関数
 */
function sdStar5(px, py, r, rf) {
  const k1x = 0.809016994375;
  const k1y = -0.587785252292;
  const k2x = -k1x;
  const k2y = k1y;

  let x = Math.abs(px);
  let y = py;

  const dot1 = Math.max(0, x * k1x + y * k1y);
  x -= 2 * dot1 * k1x;
  y -= 2 * dot1 * k1y;

  const dot2 = Math.max(0, x * k2x + y * k2y);
  x -= 2 * dot2 * k2x;
  y -= 2 * dot2 * k2y;

  x = Math.abs(x);
  y -= r;

  const bax = rf * -k1y - 0;
  const bay = rf * k1x - 1;
  const h = clamp01((x * bax + y * bay) / (bax * bax + bay * bay));

  const dx = x - bax * h;
  const dy = y - bay * h;
  const sign = Math.sign(y * bax - x * bay);
  return Math.hypot(dx, dy) * sign;
}

/**
 * 正規化座標 (nx, ny in [-1, 1]) でネオン＆ゴールド調のメダルアイコン色をサンプリングする
 */
function sampleIconPixel(nx, ny) {
  const r = Math.hypot(nx, ny);
  const angle = Math.atan2(ny, nx);

  // 1. ベース背景（ディープアーケードブルーの放射グラデーション + 外周角丸暗部）
  const bgT = clamp01(r / 1.25);
  let red = mix(24, 9, bgT);
  let green = mix(38, 13, bgT);
  let blue = mix(76, 26, bgT);

  // 微細な放射光線
  const ray = 0.5 + 0.5 * Math.cos(angle * 8);
  const rayGlow = Math.exp(-Math.pow((r - 0.55) / 0.38, 2)) * ray * 0.25;
  red += 14 * rayGlow;
  green += 85 * rayGlow;
  blue += 140 * rayGlow;

  // 2. 外周ネオンリング（上側シアン・下側マゼンタのアーケード発光）
  const neonDist = Math.abs(r - 0.78);
  const neonCore = Math.exp(-Math.pow(neonDist / 0.022, 2));
  const neonHalo = Math.exp(-Math.pow(neonDist / 0.085, 2));
  const neonBlend = clamp01(0.5 - 0.5 * Math.sin(angle)); // 上=1(シアン), 下=0(マゼンタ)

  const neonR = mix(255, 0, neonBlend);
  const neonG = mix(42, 229, neonBlend);
  const neonB = mix(133, 255, neonBlend);

  red += neonR * (neonHalo * 0.38 + neonCore * 0.85);
  green += neonG * (neonHalo * 0.38 + neonCore * 0.85);
  blue += neonB * (neonHalo * 0.38 + neonCore * 0.85);

  // 3. 中央の立体ゴールドメダル（半径 0.58）
  const coinRadius = 0.58;
  const coinMask = 1 - smoothstep(coinRadius - 0.015, coinRadius + 0.012, r);
  if (coinMask > 0.001) {
    // 縁のギザギザと段差シェーディング
    const lightDir = clamp01(0.55 - 0.45 * nx - 0.55 * ny);
    const rimRipple = 0.05 * Math.cos(angle * 24) * smoothstep(0.47, 0.57, r);

    let cR = mix(196, 255, lightDir) + rimRipple * 18;
    let cG = mix(128, 220, lightDir) + rimRipple * 14;
    let cB = mix(18, 92, lightDir);

    // 内側凹みリング（0.45 〜 0.49）
    const innerGroove = Math.exp(-Math.pow((r - 0.46) / 0.018, 2));
    cR = mix(cR, 148, innerGroove * 0.65);
    cG = mix(cG, 92, innerGroove * 0.65);
    cB = mix(cB, 14, innerGroove * 0.65);

    // 内盤面のメタリックグラデーション
    if (r < 0.455) {
      const innerLight = clamp01(0.62 - 0.38 * nx - 0.48 * ny);
      cR = mix(218, 255, innerLight);
      cG = mix(154, 232, innerLight);
      cB = mix(28, 118, innerLight);

      // 中央5芒星エンブレム（上向きのため -ny）
      const starD = sdStar5(nx, -ny, 0.27, 0.44);
      const starFill = 1 - smoothstep(-0.012, 0.01, starD);
      const starBevel = Math.exp(-Math.pow(starD / 0.016, 2));

      if (starFill > 0.001) {
        const sLight = clamp01(0.75 - 0.4 * nx - 0.5 * ny);
        cR = mix(cR, mix(245, 255, sLight), starFill * 0.9);
        cG = mix(cG, mix(195, 250, sLight), starFill * 0.9);
        cB = mix(cB, mix(65, 195, sLight), starFill * 0.9);
      }
      cR = mix(cR, 165, starBevel * 0.45);
      cG = mix(cG, 102, starBevel * 0.45);
      cB = mix(cB, 16, starBevel * 0.45);
    }

    // 斜めスペキュラハイライト帯
    const shine = Math.exp(-Math.pow((nx + ny + 0.25) / 0.16, 2)) * 0.32;
    cR += 255 * shine;
    cG += 250 * shine;
    cB += 210 * shine;

    // 外周ドロップシャドウとの馴染ませ
    red = mix(red, cR, coinMask);
    green = mix(green, cG, coinMask);
    blue = mix(blue, cB, coinMask);
  }

  // 右上キラキラ星アクセント
  const spX = nx - 0.46;
  const spY = ny + 0.46;
  const spDist = Math.hypot(spX, spY);
  const sparkle =
    Math.exp(-Math.pow(spX / 0.018, 2) - Math.pow(spY / 0.11, 2)) +
    Math.exp(-Math.pow(spY / 0.018, 2) - Math.pow(spX / 0.11, 2)) +
    Math.exp(-Math.pow(spDist / 0.045, 2));
  const spBoost = clamp01(sparkle) * 0.9;
  red = mix(red, 255, spBoost);
  green = mix(green, 255, spBoost);
  blue = mix(blue, 240, spBoost);

  return [
    Math.max(0, Math.min(255, Math.round(red))),
    Math.max(0, Math.min(255, Math.round(green))),
    Math.max(0, Math.min(255, Math.round(blue))),
    255,
  ];
}

/**
 * 2x2 スーパーサンプリング付きで指定サイズのアイコン PNG を生成する
 */
function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const offsets = [0.25, 0.75];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;

      for (const oy of offsets) {
        for (const ox of offsets) {
          const nx = ((x + ox) / size) * 2 - 1;
          const ny = ((y + oy) / size) * 2 - 1;
          const [r, g, b, a] = sampleIconPixel(nx, ny);
          rSum += r;
          gSum += g;
          bSum += b;
          aSum += a;
        }
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(rSum / 4);
      rgba[idx + 1] = Math.round(gSum / 4);
      rgba[idx + 2] = Math.round(bSum / 4);
      rgba[idx + 3] = Math.round(aSum / 4);
    }
  }

  return encodePng(size, size, rgba);
}

/**
 * SVG ファビコンを生成する
 */
function createFaviconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="45%" r="65%">
      <stop offset="0%" stop-color="#18264c"/>
      <stop offset="100%" stop-color="#090d1a"/>
    </radialGradient>
    <linearGradient id="neon" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#00e5ff"/>
      <stop offset="100%" stop-color="#ff2a85"/>
    </linearGradient>
    <linearGradient id="gold" x1="20%" y1="15%" x2="80%" y2="85%">
      <stop offset="0%" stop-color="#fff099"/>
      <stop offset="45%" stop-color="#fbbf24"/>
      <stop offset="100%" stop-color="#b45309"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <circle cx="256" cy="256" r="200" fill="none" stroke="url(#neon)" stroke-width="14" opacity="0.9"/>
  <circle cx="256" cy="256" r="148" fill="url(#gold)" stroke="#fef08a" stroke-width="6"/>
  <circle cx="256" cy="256" r="118" fill="none" stroke="#92400e" stroke-width="8" opacity="0.6"/>
  <polygon points="256,174 278,225 334,230 291,267 304,322 256,292 208,322 221,267 178,230 234,225" fill="#fffbeb" stroke="#b45309" stroke-width="5"/>
</svg>
`;
}

const outDir = resolve(process.cwd(), 'public', 'icons');
mkdirSync(dirname(resolve(outDir, 'icon-512.png')), { recursive: true });

const targets = [
  { name: 'icon-192.png', size: 192 },
  { name: 'icon-512.png', size: 512 },
  { name: 'apple-touch-icon.png', size: 180 },
];

for (const t of targets) {
  const buf = renderIconPng(t.size);
  writeFileSync(resolve(outDir, t.name), buf);
  console.log(`Generated ${t.name} (${buf.length} bytes)`);
}

writeFileSync(resolve(outDir, 'favicon.svg'), createFaviconSvg(), 'utf-8');
console.log('Generated favicon.svg');

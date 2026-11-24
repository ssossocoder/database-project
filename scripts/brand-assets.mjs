// Codex(image generation)로 만든 원본 PNG → 웹 에셋(파비콘·앱 아이콘·WebP 일러스트)
//   node scripts/brand-assets.mjs <원본 폴더>
import sharp from 'sharp';
import { mkdir, copyFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const src = process.argv[2];
if (!src) throw new Error('원본 폴더를 지정하세요');
const app = new URL('../database-project/app/', import.meta.url).pathname;
const pub = join(app, 'public/brand');
const appDir = join(app, 'src/app');
const raw = join(app, 'brand-src');
await mkdir(pub, { recursive: true });
await mkdir(raw, { recursive: true });
for (const f of ['logo-mark.png', 'app-icon.png', 'hero.png', 'empty.png']) await copyFile(join(src, f), join(raw, f));

const icon = sharp(join(raw, 'app-icon.png'));
const meta = await icon.metadata();
// 생성 이미지가 정사각형이 아닐 수 있으므로 중앙 정사각형으로 자른다.
const side = Math.min(meta.width, meta.height);
const square = () => sharp(join(raw, 'app-icon.png')).extract({ left: Math.floor((meta.width - side) / 2), top: Math.floor((meta.height - side) / 2), width: side, height: side });

// 둥근 모서리 마스크(앱 아이콘·헤더 로고용)
const rounded = (size, radius) => Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}"/></svg>`);
async function roundIcon(size, out) {
  await square().resize(size, size).composite([{ input: rounded(size, Math.round(size * 0.22)), blend: 'dest-in' }]).png().toFile(out);
}

await roundIcon(64, join(pub, 'logo-64.png'));
await roundIcon(128, join(pub, 'logo-128.png'));
await roundIcon(512, join(appDir, 'icon.png'));                    // Next.js App Router 파비콘 규칙
await square().resize(180, 180).png().toFile(join(appDir, 'apple-icon.png'));   // iOS는 자체적으로 모서리를 둥글게 처리
await square().resize(192, 192).png().toFile(join(pub, 'icon-192.png'));
await square().resize(512, 512).png().toFile(join(pub, 'icon-512.png'));
await square().resize(512, 512).png().toFile(join(pub, 'icon-maskable-512.png'));
// favicon.ico(32px): macOS sips로 변환
await roundIcon(32, join(raw, 'favicon-32.png'));
execFileSync('sips', ['-s', 'format', 'ico', join(raw, 'favicon-32.png'), '--out', join(appDir, 'favicon.ico')], { stdio: 'ignore' });

// 원본 왼쪽 절반은 제목용 여백이므로 화면 안 일러스트는 그림 영역만 잘라 쓴다(OG 이미지는 원본 사용).
const heroCrop = { left: 700, top: 150, width: 836, height: 798 };
await sharp(join(raw, 'hero.png')).extract(heroCrop).webp({ quality: 82 }).toFile(join(pub, 'hero.webp'));
await sharp(join(raw, 'hero.png')).extract(heroCrop).resize({ width: 480 }).webp({ quality: 80 }).toFile(join(pub, 'hero-480.webp'));
await sharp(join(raw, 'hero.png')).webp({ quality: 82 }).toFile(join(pub, 'hero-wide.webp'));
await sharp(join(raw, 'empty.png')).resize(280, 280, { fit: 'contain', background: '#ffffff' }).webp({ quality: 82 }).toFile(join(pub, 'empty.webp'));
await sharp(join(raw, 'logo-mark.png')).resize(512, 512, { fit: 'contain', background: '#ffffff' }).png().toFile(join(pub, 'logo-mark-512.png'));
console.log('완료:', pub);

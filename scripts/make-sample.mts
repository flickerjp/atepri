// サンプルCSVから宛名PDFを1枚生成し、ページサイズが 100×148mm であることを検証する。
// 実行: npm run sample
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { recipientsFromCsv } from '../src/csv';
import { generateAddressPdf } from '../src/pdf';
import { defaultSettings } from '../src/types';

const FONT_CANDIDATES = [
  process.env.FONT_PATH ?? '',
  '/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/tmp/ShipporiMincho-Regular.ttf',
].filter(Boolean);

function downloadFallbackFont(): string {
  const dest = '/tmp/ShipporiMincho-Regular.ttf';
  if (!existsSync(dest)) {
    execFileSync('curl', ['-fsSL', '-o', dest,
      'https://github.com/google/fonts/raw/main/ofl/shipporimincho/ShipporiMincho-Regular.ttf']);
  }
  return dest;
}

async function main() {
  const csv = readFileSync(new URL('../samples/sample.csv', import.meta.url), 'utf-8');
  const recipients = recipientsFromCsv(csv);
  const send = recipients.filter((r) => r.sendFlag === 'send');
  const skip = recipients.filter((r) => r.sendFlag === 'skip');
  const mourning = recipients.filter((r) => r.sendFlag === 'mourning');
  console.log(`CSV: 全${recipients.length}件 / 送付対象${send.length}件 / 送らない${skip.length}件 / 喪中${mourning.length}件`);

  const settings = structuredClone(defaultSettings);
  settings.sender = {
    name: '刀根 央', address: '東京都練馬区000-0', postalCode: '1760001',
    showName: true, showAddress: true, showPostal: true,
  };

  let bytes: Uint8Array | undefined;
  let usedFont = '';
  const errors: string[] = [];
  for (const path of [...FONT_CANDIDATES]) {
    if (!existsSync(path)) continue;
    try {
      // 送付対象全件を生成し、連名・漢数字変換まで含めて回帰確認できるようにする
      bytes = await generateAddressPdf(send, settings, readFileSync(path));
      usedFont = path;
      break;
    } catch (e) { errors.push(`${path}: ${String(e)}`); }
  }
  if (!bytes) {
    const path = downloadFallbackFont();
    bytes = await generateAddressPdf(send, settings, readFileSync(path));
    usedFont = path;
  }
  if (errors.length) console.log('フォント候補の失敗:', errors.join(' | '));
  console.log('使用フォント:', usedFont);

  const out = new URL('../samples/sample-output.pdf', import.meta.url);
  writeFileSync(out, bytes);

  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(0);
  const { width, height } = page.getSize();
  const expectedW = 283.46, expectedH = 419.53;
  const ok = Math.abs(width - expectedW) < 0.1 && Math.abs(height - expectedH) < 0.1;
  console.log(`ページ数: ${doc.getPageCount()}`);
  console.log(`ページサイズ: ${width.toFixed(2)} × ${height.toFixed(2)} pt (期待: ${expectedW} × ${expectedH} pt = 100×148mm)`);
  console.log(ok ? 'OK: ページサイズ一致' : 'NG: ページサイズ不一致');
  if (!ok) process.exit(1);
}

await main();

// 敬称サイズ設定 (AppSettings.honorificScale, v0.4.9) の検証:
// 比率を変えると生成PDFの敬称グリフの大きさが変わることを pdftotext -bbox で測る。
// フォントTTFと pdftotext が用意できない環境ではスキップする。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { generateAddressPdf } from '../src/pdf';
import { normalizeHonorificScale, defaultSettings } from '../src/types';
import type { Recipient } from '../src/types';

const MMPT = 72 / 25.4;

function prepareFont(): string | undefined {
  const cand = process.env.FONT_PATH ?? '/tmp/ShipporiMincho-Regular.ttf';
  if (existsSync(cand)) return cand;
  try {
    execFileSync('curl', ['-fsSL', '-o', cand,
      'https://github.com/google/fonts/raw/main/ofl/shipporimincho/ShipporiMincho-Regular.ttf']);
    return cand;
  } catch {
    return undefined;
  }
}

function hasPdftotext(): boolean {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

const fontPath = prepareFont();
const ready = fontPath !== undefined && hasPdftotext();
const skipReason = !ready && 'フォントTTFまたは pdftotext が用意できないためスキップ';

function honorificHeightMm(pdfPath: string): number {
  const out = execFileSync('pdftotext', ['-bbox', pdfPath, '-'], { encoding: 'utf-8' });
  const m = out.match(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">様<\/word>/);
  assert.ok(m, '敬称「様」のグリフが見つからない');
  return (Number(m[4]) - Number(m[2])) / MMPT;
}

describe('normalizeHonorificScale', () => {
  it('選択肢の値はそのまま、既定は 0.58', () => {
    assert.equal(normalizeHonorificScale(0.5), 0.5);
    assert.equal(normalizeHonorificScale(0.58), 0.58);
    assert.equal(normalizeHonorificScale(0.75), 0.75);
    assert.equal(normalizeHonorificScale(1.0), 1.0);
    assert.equal(normalizeHonorificScale(0.7), 0.58);
    assert.equal(normalizeHonorificScale(undefined), 0.58);
    assert.equal(defaultSettings.honorificScale, 0.58);
  });
});

describe('敬称サイズ設定の描画反映', () => {
  it('比率を変えると敬称グリフのサイズが変わる', { skip: skipReason }, async () => {
    const recipient: Recipient = {
      id: 'h', postalCode: '1000001', address: '東京都千代田区千代田1-1',
      surname: '試験', name: '太郎', honorific: '様', jointNames: [], sendFlag: 'send',
    };
    const font = readFileSync(fontPath!);
    const heights = new Map<number, number>();
    for (const scale of [0.5, 0.58, 1.0]) {
      const settings = structuredClone(defaultSettings);
      settings.honorificScale = scale;
      const bytes = await generateAddressPdf([recipient], settings, font);
      const path = `/tmp/honorific-${scale}.pdf`;
      writeFileSync(path, bytes);
      heights.set(scale, honorificHeightMm(path));
    }
    const h05 = heights.get(0.5)!;
    const h058 = heights.get(0.58)!;
    const h10 = heights.get(1.0)!;
    // 同じグリフ・同じフォントなので高さは倍率に比例するはず
    assert.ok(Math.abs(h10 / h05 - 2.0) < 0.3, `1.0倍/0.5倍 = ${(h10 / h05).toFixed(2)} (期待 ≈2.0)`);
    assert.ok(Math.abs(h058 / h05 - 0.58 / 0.5) < 0.2, `0.58倍/0.5倍 = ${(h058 / h05).toFixed(2)} (期待 ≈1.16)`);
    assert.ok(h05 < h058 && h058 < h10, '小さい順に 0.5 < 0.58 < 1.0');
  });
});

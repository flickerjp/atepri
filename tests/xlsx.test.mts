// Excel (.xlsx) 直接読み込みの回帰テスト
// 実行: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import * as XLSX from 'xlsx';
import { recipientsFromXlsx } from '../src/xlsx';

const sampleBytes = readFileSync(new URL('../samples/sample.xlsx', import.meta.url));

describe('recipientsFromXlsx: サンプルExcel (samples/sample.xlsx)', () => {
  const result = recipientsFromXlsx(sampleBytes);
  const rs = result.recipients;

  it('住所録マスタシートが使われる', () => {
    assert.equal(result.masterSheetName, '住所録マスタ');
  });
  it('10件 / 送付8 / 送らない1 / 喪中1 (CSV版と同じ)', () => {
    assert.equal(rs.length, 10);
    assert.equal(rs.filter((r) => r.sendFlag === 'send').length, 8);
    assert.equal(rs.filter((r) => r.sendFlag === 'skip').length, 1);
    assert.equal(rs.filter((r) => r.sendFlag === 'mourning').length, 1);
  });
  it('郵便番号の先頭ゼロが落ちない (0600002)', () => {
    const r = rs.find((x) => x.sheetId === '3');
    assert.equal(r?.postalCode, '0600002');
  });
  it('連名・住所2 がCSV版と同じに取り込まれる', () => {
    const r = rs.find((x) => x.sheetId === '2');
    assert.equal(r?.jointNames.length, 3); // 美咲・蓮・葵
    assert.equal(r?.address2, 'サンプルマンション101号室');
  });
  it('2027年賀タブが読まれる (サンプルは印刷済TRUE無し→0件)', () => {
    assert.equal(result.yearTabLoaded, true);
    assert.equal(result.printedCount, 0);
  });
});

describe('recipientsFromXlsx: 年度タブの印刷済オーバーレイ', () => {
  it('印刷済=TRUE のIDだけ printed になる', () => {
    const wb = XLSX.utils.book_new();
    const master = XLSX.utils.aoa_to_sheet([
      ['ID', '郵便番号', '住所1', '姓', '名1', '敬称1', '送付フラグ'],
      [1, '1000001', '東京都千代田区千代田1-1', '青山', '春樹', '様', true],
      [2, '0600002', '北海道札幌市中央区北2条東3-4', '雪野', '大輔', '先生', '喪'],
    ]);
    // 郵便番号はテキスト書式で保持される想定
    master['B3'] = { t: 's', v: '0600002' };
    XLSX.utils.book_append_sheet(wb, master, '住所録マスタ');
    const year = XLSX.utils.aoa_to_sheet([
      ['ID', '氏名', '送付', '印刷済'],
      [1, '青山春樹', true, true],
      [2, '雪野大輔', '喪', false],
    ]);
    XLSX.utils.book_append_sheet(wb, year, '2027年賀');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const result = recipientsFromXlsx(bytes);
    assert.equal(result.yearTabLoaded, true);
    assert.equal(result.printedCount, 1);
    assert.equal(result.recipients[0].printed, true);
    assert.equal(result.recipients[1].printed, undefined);
    assert.equal(result.recipients[1].postalCode, '0600002');
    assert.equal(result.recipients[1].sendFlag, 'mourning');
  });

  it('住所録マスタが無ければ先頭シートを使う', () => {
    const wb = XLSX.utils.book_new();
    const only = XLSX.utils.aoa_to_sheet([
      ['ID', '郵便番号', '住所1', '姓', '名1', '敬称1', '送付フラグ'],
      [1, '1000001', '東京都千代田区千代田1-1', '青山', '春樹', '様', true],
    ]);
    XLSX.utils.book_append_sheet(wb, only, 'シート1');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const result = recipientsFromXlsx(bytes);
    assert.equal(result.masterSheetName, 'シート1');
    assert.equal(result.recipients.length, 1);
    assert.equal(result.yearTabLoaded, false);
  });
});

// CSV取り込み (m4max形式・旧形式・フラグ) の単体テスト
// 実行: npm test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeRecipient, parseSendFlag, parseShowFlag, parseTruthy, recipientsFromCsv } from '../src/csv';
import { splitAddress } from '../src/pdf';

const M4MAX_HEADERS = ['ID', '郵便番号', '住所1', '住所2', '姓', '名1', '敬称1', '名2', '敬称2', '名3', '敬称3', '名4', '敬称4', '連名2表示', '連名3表示', '連名4表示', '1行強制', '非表示', '宛名上書き', '差出人区分', '送付フラグ', '印刷済'];
function m4row(values: Record<string, string>): string {
  return M4MAX_HEADERS.map((h) => values[h] ?? '').join(',');
}
const M4MAX_CSV = [
  M4MAX_HEADERS.join(','),
  m4row({ ID: '1', 郵便番号: '1000001', 住所1: '東京都千代田区千代田1-1', 姓: '青山', 名1: '春樹', 敬称1: '様', 名2: '夏子', 敬称2: '様', 送付フラグ: 'TRUE' }),
  m4row({ ID: '2', 郵便番号: '8100002', 住所1: '福岡県福岡市中央区薬院3-8-9', 姓: '博多野', 名1: '花', 敬称1: '様', 名2: '海翔', 敬称2: '様', 名3: '海斗', 敬称3: '様', 連名3表示: 'FALSE', 送付フラグ: 'TRUE' }),
  m4row({ ID: '3', 郵便番号: '0600002', 住所1: '北海道札幌市中央区北2条東3-4', 姓: '雪野', 名1: '大輔', 敬称1: '先生', 送付フラグ: '喪' }),
  m4row({ ID: '4', 郵便番号: '1500002', 住所1: '東京都渋谷区恵比寿南1-2-3', 住所2: 'サンプルマンション101号室', 姓: '白鳥', 名1: '健一', 敬称1: '様', 名2: '美咲', 敬称2: '様', 名3: '蓮', 敬称3: '様', 名4: '葵', 敬称4: '様', 送付フラグ: 'TRUE', 印刷済: 'TRUE' }),
].join('\n');

describe('recipientsFromCsv: m4max形式', () => {
  const rs = recipientsFromCsv(M4MAX_CSV);
  it('姓/名1/敬称1 が分かれる', () => {
    assert.equal(rs[0].surname, '青山');
    assert.equal(rs[0].name, '春樹');
    assert.equal(rs[0].honorific, '様');
  });
  it('連名は 名n/敬称n のペアで取り込まれる', () => {
    assert.deepEqual(rs[0].jointNames, [{ name: '夏子', honorific: '様', show: true }]);
    assert.equal(rs[3].jointNames.length, 3); // 美咲・蓮・葵
  });
  it('連名n表示=FALSE の連名は show=false で残る (描画時のみ除外)', () => {
    const j = rs[1].jointNames;
    assert.equal(j.length, 2);
    assert.equal(j[0].show, true);
    assert.equal(j[1].name, '海斗');
    assert.equal(j[1].show, false);
  });
  it('住所2・印刷済フラグが取り込まれる', () => {
    assert.equal(rs[3].address2, 'サンプルマンション101号室');
    assert.equal(rs[3].printed, true);
  });
  it('送付フラグ: 喪 は mourning', () => {
    assert.equal(rs[2].sendFlag, 'mourning');
    assert.equal(rs[2].honorific, '先生');
  });
});

describe('recipientsFromCsv: 旧形式 (氏名フルネーム+連名n列) の互換', () => {
  const legacy = [
    '郵便番号,住所,氏名,敬称,連名1,連名2,連名3,送付フラグ',
    '1000001,東京都千代田区千代田1-1,青山春樹,様,青山夏子,,,TRUE',
    '2600001,千葉県千葉市中央区新町16-17,房総野翼,様,,,,喪',
  ].join('\n');
  const rs = recipientsFromCsv(legacy);
  it('氏名が name に、連名列が jointNames になる', () => {
    assert.equal(rs[0].name, '青山春樹');
    assert.equal(rs[0].surname, '');
    assert.deepEqual(rs[0].jointNames, [{ name: '青山夏子', honorific: '様', show: true }]);
    assert.equal(rs[1].sendFlag, 'mourning');
  });
});

describe('normalizeRecipient: v0.3.x 保存データの移行', () => {
  it('string[] の連名を JointName[] に変換する', () => {
    const r = normalizeRecipient({
      id: 'csv-0', postalCode: '1000001', address: '東京都', name: '青山春樹',
      honorific: '様', jointNames: ['青山夏子'], sendFlag: 'send',
    } as never);
    assert.deepEqual(r.jointNames, [{ name: '青山夏子', honorific: '様', show: true }]);
    assert.equal(r.surname, '');
  });
});

describe('フラグのパース', () => {
  it('parseSendFlag', () => {
    assert.equal(parseSendFlag('TRUE'), 'send');
    assert.equal(parseSendFlag('する'), 'send');
    assert.equal(parseSendFlag('FALSE'), 'skip');
    assert.equal(parseSendFlag('喪'), 'mourning');
    assert.equal(parseSendFlag(''), 'send'); // 空欄は送る (m4max CSV取込の既定)
  });
  it('parseTruthy は m4max版 truthy() と同じ集合', () => {
    for (const v of ['true', 'TRUE', '1', '○', '◯', 'yes', 'y', 'する', '送る', 'on', 'checked']) {
      assert.equal(parseTruthy(v), true, v);
    }
    for (const v of ['false', '0', '', 'no', '済']) assert.equal(parseTruthy(v), false, v);
  });
  it('parseShowFlag は FALSE/0 のときだけ false', () => {
    assert.equal(parseShowFlag('FALSE'), false);
    assert.equal(parseShowFlag('0'), false);
    assert.equal(parseShowFlag(''), true);
    assert.equal(parseShowFlag('TRUE'), true);
  });
});

describe('splitAddress: 自動改行廃止後の列分割 (v0.4.9)', () => {
  it('住所2があれば住所1/住所2の2列', () => {
    const s = splitAddress('東京都渋谷区恵比寿南1-2-3', { address2: 'サンプルマンション101号室' });
    assert.deepEqual(s, { lines: ['東京都渋谷区恵比寿南1-2-3', 'サンプルマンション101号室'] });
  });
  it('町名が長くても番地で自動分割しない (旧ルール: 町名11文字以上で分割)', () => {
    const s = splitAddress('宮城県仙台市青葉区中央2-10-20');
    assert.deepEqual(s, { lines: ['宮城県仙台市青葉区中央2-10-20'] });
  });
  it('全体が長くても自動分割しない (旧ルール: 全体18文字以上で分割)', () => {
    // 変換後ユニット数では旧基準の18以上になる住所でも1列のまま
    const s = splitAddress('東京都豊島区南池袋23-45-67');
    assert.deepEqual(s, { lines: ['東京都豊島区南池袋23-45-67'] });
  });
  it('短い住所は1列', () => {
    const s = splitAddress('東京都千代田区千代田1-1');
    assert.deepEqual(s, { lines: ['東京都千代田区千代田1-1'] });
  });
  it('住所欄の明示的な改行はそのまま列に分ける', () => {
    const s = splitAddress('東京都渋谷区恵比寿南1-2-3\nサンプルマンション101号室');
    assert.deepEqual(s, { lines: ['東京都渋谷区恵比寿南1-2-3', 'サンプルマンション101号室'] });
  });
  it('明示改行と住所2が両方あれば改行列＋住所2列', () => {
    const s = splitAddress('東京都渋谷区恵比寿南1-2-3\n別棟', { address2: 'サンプルマンション101号室' });
    assert.deepEqual(s, {
      lines: ['東京都渋谷区恵比寿南1-2-3', '別棟', 'サンプルマンション101号室'],
    });
  });
});

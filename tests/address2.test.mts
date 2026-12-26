// 住所の列分割の境界ケース (v0.4.9: 自動改行廃止後の仕様)。
// 描画位置レベルの検証は scripts/verify-address.mts (生成PDF + pdftotext) で行う。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { splitAddress } from '../src/pdf';

describe('splitAddress: 自動改行廃止後の境界ケース', () => {
  it('住所2が空文字の場合は住所1のみの1列 (自動分割しない)', () => {
    const s = splitAddress('宮城県仙台市青葉区中央2-10-20', { address2: '' });
    assert.deepEqual(s, { lines: ['宮城県仙台市青葉区中央2-10-20'] });
  });

  it('住所1が空で住所2のみの場合は1列', () => {
    const s = splitAddress('', { address2: 'サンプルマンション101号室' });
    assert.deepEqual(s, { lines: ['サンプルマンション101号室'] });
  });

  it('差出人: 住所2 (建物名) があれば住所1/住所2の2列', () => {
    const s = splitAddress('東京都新宿区西新宿2-8-1', {
      address2: 'サンプルビル3階',
    });
    assert.deepEqual(s, {
      lines: ['東京都新宿区西新宿2-8-1', 'サンプルビル3階'],
    });
  });

  it('全体18文字以上でも町名が短ければ自動分割しない (旧ルールの廃止確認)', () => {
    const s = splitAddress('沖縄県那覇市泉崎1-13-14-15');
    assert.deepEqual(s, { lines: ['沖縄県那覇市泉崎1-13-14-15'] });
  });

  it('空の住所は0列', () => {
    assert.deepEqual(splitAddress(''), { lines: [] });
    assert.deepEqual(splitAddress('', { address2: '' }), { lines: [] });
  });

  it('前後の空白・空行は取り除く', () => {
    const s = splitAddress(' 東京都渋谷区恵比寿南1-2-3 \n\n サンプルマンション101号室 ');
    assert.deepEqual(s, { lines: ['東京都渋谷区恵比寿南1-2-3', 'サンプルマンション101号室'] });
  });
});

// 漢数字変換・縦書きユニット化の単体テスト (m4max版 main.swift の仕様が正)
// 実行: npm test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isTateChuYoko, kanjiNumber, verticalUnits } from '../src/kanji';

describe('kanjiNumber (Swift kanjiNumber の移植)', () => {
  it('1桁はそのまま漢数字', () => {
    assert.equal(kanjiNumber('0'), '〇');
    assert.equal(kanjiNumber('1'), '一');
    assert.equal(kanjiNumber('5'), '五');
    assert.equal(kanjiNumber('9'), '九');
  });
  it('2桁は位取り変換 (十の位が1なら省略)', () => {
    assert.equal(kanjiNumber('10'), '十');
    assert.equal(kanjiNumber('11'), '十一');
    assert.equal(kanjiNumber('20'), '二十');
    assert.equal(kanjiNumber('23'), '二十三');
    assert.equal(kanjiNumber('99'), '九十九');
  });
  it('3桁以上は1桁ずつ変換 (位取りしない)', () => {
    assert.equal(kanjiNumber('101'), '一〇一');
    assert.equal(kanjiNumber('615'), '六一五');
    assert.equal(kanjiNumber('2027'), '二〇二七');
  });
});

describe('verticalUnits (Swift verticalUnits の移植)', () => {
  it('漢数字変換ON: 番地の数字列が変換される', () => {
    assert.deepEqual(verticalUnits('千代田1-1', true), ['千', '代', '田', '一', '丨', '一']);
    assert.deepEqual(verticalUnits('中央2-10-20', true), ['中', '央', '二', '丨', '十', '丨', '二', '十']);
    assert.deepEqual(verticalUnits('北2条東3-4', true), ['北', '二', '条', '東', '三', '丨', '四']);
  });
  it('漢数字変換OFF: 2桁は縦中横1ユニット、それ以外は1桁ずつ', () => {
    assert.deepEqual(verticalUnits('中央2-10-20', false), ['中', '央', '2', '丨', '10', '丨', '20']);
    assert.deepEqual(verticalUnits('千代田123', false), ['千', '代', '田', '1', '2', '3']);
    assert.deepEqual(verticalUnits('5階', false), ['5', '階']);
  });
  it('ダッシュ類と長音は縦棒「丨」、スペースは除去', () => {
    assert.deepEqual(verticalUnits('1ー2', true), ['一', '丨', '二']);
    assert.deepEqual(verticalUnits('1−2', true), ['一', '丨', '二']); // U+2212
    assert.deepEqual(verticalUnits('1―2', true), ['一', '丨', '二']); // U+2015
    assert.deepEqual(verticalUnits('東 京 1', true), ['東', '京', '一']);
  });
  it('全角数字は変換対象外でそのまま1文字ずつ', () => {
    assert.deepEqual(verticalUnits('３階', true), ['３', '階']);
    assert.deepEqual(verticalUnits('２３', true), ['２', '３']);
  });
  it('isTateChuYoko は半角数字2桁のみ true', () => {
    assert.equal(isTateChuYoko('12'), true);
    assert.equal(isTateChuYoko('1'), false);
    assert.equal(isTateChuYoko('123'), false);
    assert.equal(isTateChuYoko('あい'), false);
  });
});

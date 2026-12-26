// 連名の「名」フィールドにスペース入りの氏名が入っているかの判定 (v0.4.9)。
// 描画位置 (上揃え) の検証は scripts/verify-address.mts のケースDで行う。
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hasEmbeddedSurname } from '../src/pdf';

describe('hasEmbeddedSurname: スペース入り氏名の判定', () => {
  it('全角スペース区切りの氏名は true', () => {
    assert.equal(hasEmbeddedSurname('青山　夏子'), true);
  });
  it('半角スペース区切りの氏名は true', () => {
    assert.equal(hasEmbeddedSurname('青山 夏子'), true);
  });
  it('名前だけなら false', () => {
    assert.equal(hasEmbeddedSurname('夏子'), false);
    assert.equal(hasEmbeddedSurname('青山'), false);
  });
  it('前後のスペースは無視する', () => {
    assert.equal(hasEmbeddedSurname(' 青山　夏子 '), true);
    assert.equal(hasEmbeddedSurname('青山　'), false);
    assert.equal(hasEmbeddedSurname('　夏子'), false);
  });
  it('空文字・スペースのみは false', () => {
    assert.equal(hasEmbeddedSurname(''), false);
    assert.equal(hasEmbeddedSurname('　'), false);
  });
  it('連続スペースでも true', () => {
    assert.equal(hasEmbeddedSurname('青山　　夏子'), true);
  });
});

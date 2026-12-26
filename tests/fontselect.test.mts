// フォント選択UI (v0.4.11) の純粋ロジック検証:
// - UAからのOS推定
// - Windows標準の日本語フォント候補の突き合わせ (実在するものだけ・候補順・重複なし)
// - Mac候補 = 日本語フォント判定フィルタ
// - 設定値の正規化 (fontOs / フォント未選択値)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detectOsFromUserAgent,
  localFontCandidatesForOs,
  matchWindowsJapaneseFonts,
  normalizeFontNameForMatch,
} from '../src/fontselect';
import type { LocalFontInfo } from '../src/localfont';
import { FONT_NOT_SELECTED, defaultSettings, normalizeFontOs } from '../src/types';

function info(family: string, postscriptName: string, fullName = family, style = 'Regular'): LocalFontInfo {
  return { family, fullName, postscriptName, style, label: `${fullName} (${postscriptName})` };
}

describe('detectOsFromUserAgent', () => {
  it('Windows UA は windows', () => {
    assert.equal(
      detectOsFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'),
      'windows',
    );
  });
  it('Mac UA は mac', () => {
    assert.equal(
      detectOsFromUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'),
      'mac',
    );
  });
  it('platform の Win32 でも windows と判定する', () => {
    assert.equal(detectOsFromUserAgent('', 'Win32'), 'windows');
  });
  it('判定不能な UA は mac に倒す', () => {
    assert.equal(detectOsFromUserAgent('Mozilla/5.0 (X11; Linux x86_64)'), 'mac');
    assert.equal(detectOsFromUserAgent(''), 'mac');
  });
});

describe('normalizeFontNameForMatch', () => {
  it('空白・ハイフン・アンダースコアと大小を吸収する', () => {
    assert.equal(normalizeFontNameForMatch('MS-Gothic'), 'msgothic');
    assert.equal(normalizeFontNameForMatch('MS Gothic'), 'msgothic');
    assert.equal(normalizeFontNameForMatch('Yu_Mincho'), 'yumincho');
  });
});

describe('matchWindowsJapaneseFonts', () => {
  const fonts: LocalFontInfo[] = [
    info('Arial', 'ArialMT'),
    info('MS Gothic', 'MS-Gothic', 'MS ゴシック'),
    info('Yu Mincho', 'YuMincho-Regular', '游明朝 Regular'),
    info('Yu Mincho', 'YuMincho-Demibold', '游明朝 Demibold'),
    info('Meiryo', 'Meiryo', 'メイリオ'),
    info('Klee', 'Klee-Regular', 'クレー Regular'), // Mac用フォントは候補外
    info('BIZ UDPGothic', 'BIZUDPGothic-Regular', 'BIZ UDPゴシック'),
  ];
  it('候補に実在するものだけを候補順で返す (游ゴシック・MS明朝・BIZ UDP明朝は不在なので出ない)', () => {
    const matched = matchWindowsJapaneseFonts(fonts);
    assert.deepEqual(
      matched.map((f) => f.postscriptName),
      ['YuMincho-Regular', 'YuMincho-Demibold', 'MS-Gothic', 'Meiryo', 'BIZUDPGothic-Regular'],
    );
  });
  it('空一覧なら空を返す', () => {
    assert.deepEqual(matchWindowsJapaneseFonts([]), []);
  });
});

describe('localFontCandidatesForOs', () => {
  const fonts: LocalFontInfo[] = [
    info('Hiragino Sans', 'HiraginoSans-W3', 'ヒラギノ角ゴシック W3'),
    info('Klee', 'Klee-Regular', 'クレー Regular'),
    info('Arial', 'ArialMT'),
    info('MS Gothic', 'MS-Gothic', 'MS ゴシック'),
  ];
  it('mac: 日本語フォント判定に通るものを返す', () => {
    const names = localFontCandidatesForOs('mac', fonts).map((f) => f.postscriptName);
    assert.deepEqual(names, ['HiraginoSans-W3', 'Klee-Regular', 'MS-Gothic']);
  });
  it('windows: Windows標準候補に実在するものだけを返す', () => {
    const names = localFontCandidatesForOs('windows', fonts).map((f) => f.postscriptName);
    assert.deepEqual(names, ['MS-Gothic']);
  });
});

describe('フォント設定の正規化', () => {
  it("normalizeFontOs は 'windows' 以外を 'mac' に倒す", () => {
    assert.equal(normalizeFontOs('windows'), 'windows');
    assert.equal(normalizeFontOs('mac'), 'mac');
    assert.equal(normalizeFontOs(undefined), 'mac');
    assert.equal(normalizeFontOs('linux'), 'mac');
  });
  it('フォント未選択の選択値は空文字列で、既定設定も未選択 (v0.5.0: 同梱フォント廃止)', () => {
    assert.equal(FONT_NOT_SELECTED, '');
    assert.equal(defaultSettings.fontSelection, FONT_NOT_SELECTED);
  });
});

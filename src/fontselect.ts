import { isJapaneseFont, type LocalFontInfo } from './localfont';
import type { FontOs } from './types';

/**
 * フォント選択UI (v0.4.11) の純粋ロジックを集約するモジュール。
 * OS判定と、OS別のローカルフォント候補の絞り込みだけを担い、DOMには触らない
 * （単体テスト対象）。実際のUI配線は main.ts。
 * v0.5.0 で同梱フォントは廃止し、フォントはPCにインストールされたものから選ぶ。
 */

/**
 * ユーザーエージェント / platform から OS を推定する。
 * Windows なら 'windows'、それ以外 (Mac・その他・判定不能) は 'mac' に倒す
 * （従来のUIが Mac 前提だったため。ラジオでいつでも切り替えられる）。
 */
export function detectOsFromUserAgent(userAgent: string, platform = ''): FontOs {
  const s = `${userAgent} ${platform}`;
  if (/windows|win32|win64|wow64/i.test(s)) return 'windows';
  return 'mac';
}

// ---------- Windows 標準の日本語フォント候補 ----------

export interface WindowsFontCandidate {
  /** 表示名 (候補グループの名前) */
  label: string;
  /**
   * 照合パターン。正規化済み文字列 (小文字化し、空白・ハイフン・アンダースコア除去)
   * 同士の部分一致で判定する。日本語名はそのまま (正規化で空白等が消えるだけ)。
   */
  patterns: readonly string[];
}

/** 照合用に名前を正規化する (MS-Gothic / MS Gothic / MSGothic を同一視する) */
export function normalizeFontNameForMatch(name: string): string {
  return name.toLowerCase().replace(/[\s\-_]+/g, '');
}

/**
 * Windows に標準で入っている主な日本語フォント。
 * queryLocalFonts の結果に実在するものだけを候補として出す (matchWindowsJapaneseFonts)。
 * 並び順がそのままプルダウンの表示順になる。
 */
export const WINDOWS_JAPANESE_FONT_CANDIDATES: readonly WindowsFontCandidate[] = [
  { label: '游明朝', patterns: ['yumincho', 'yumin', '游明朝'] },
  { label: '游ゴシック', patterns: ['yugothic', '游ゴシック'] },
  { label: 'MS 明朝', patterns: ['msmincho', 'ms明朝', 'ｍｓ明朝'] },
  { label: 'MS ゴシック', patterns: ['msgothic', 'msゴシック', 'ｍｓゴシック'] },
  { label: 'メイリオ', patterns: ['meiryo', 'メイリオ'] },
  { label: 'BIZ UDP明朝', patterns: ['bizudpmincho', 'bizudp明朝'] },
  { label: 'BIZ UDPゴシック', patterns: ['bizudpgothic', 'bizudpゴシック'] },
];

function fontMatchesPatterns(font: LocalFontInfo, patterns: readonly string[]): boolean {
  const names = [font.family, font.fullName, font.postscriptName].map(normalizeFontNameForMatch);
  return patterns.some((p) => {
    const np = normalizeFontNameForMatch(p);
    return names.some((n) => n.includes(np));
  });
}

/**
 * Windows候補に実在するフォントだけを、候補の並び順で返す。
 * 同じフォントが複数候補に一致した場合は先勝ちで重複させない。
 */
export function matchWindowsJapaneseFonts(fonts: readonly LocalFontInfo[]): LocalFontInfo[] {
  const used = new Set<string>();
  const out: LocalFontInfo[] = [];
  for (const candidate of WINDOWS_JAPANESE_FONT_CANDIDATES) {
    for (const f of fonts) {
      if (used.has(f.postscriptName)) continue;
      if (fontMatchesPatterns(f, candidate.patterns)) {
        used.add(f.postscriptName);
        out.push(f);
      }
    }
  }
  return out;
}

/**
 * OS区分に応じたローカルフォント候補を返す。
 * - mac: 日本語フォント判定 (isJapaneseFont) に通るものすべて
 * - windows: Windows標準の日本語フォント候補に実在するものだけ
 */
export function localFontCandidatesForOs(os: FontOs, fonts: readonly LocalFontInfo[]): LocalFontInfo[] {
  return os === 'windows' ? matchWindowsJapaneseFonts(fonts) : fonts.filter(isJapaneseFont);
}

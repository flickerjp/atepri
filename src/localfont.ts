import { PDFDocument, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

/**
 * ローカルフォント（Mac/PCにインストール済みフォント）まわりの処理を集約するモジュール。
 * - Local Font Access API (`window.queryLocalFonts()`) でフォント一覧を取得する
 * - 取得したフォントやファイルのバイト列が pdf-lib/fontkit で埋め込み可能かを事前検証する
 * main.ts / pdf.ts からはこのモジュールの公開関数だけを使う。
 */

/** 埋め込み失敗時にUIへ出す案内文（TTC等で埋め込めないケース） */
export const FONT_EMBED_FAIL_MESSAGE =
  'このフォントは埋め込めませんでした。TTF/OTFファイルで読み込むか、TTCから切り出したファイルを使ってください（手順: docs/FONTS.md）。';

/** フォントが pdf-lib/fontkit で埋め込めなかったときのエラー */
export class FontEmbedError extends Error {
  constructor(detail?: string) {
    super(detail ? `${FONT_EMBED_FAIL_MESSAGE}（詳細: ${detail}）` : FONT_EMBED_FAIL_MESSAGE);
    this.name = 'FontEmbedError';
  }
}

// ---------- Local Font Access API の型（TS標準libに無いため最小限を宣言） ----------
export interface LocalFontData {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
  blob(): Promise<Blob>;
}

declare global {
  interface Window {
    queryLocalFonts?: () => Promise<LocalFontData[]>;
  }
}

/** Local Font Access API が使える環境かどうか */
export function isLocalFontAccessSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function';
}

/** 一覧表示用のフォント情報 */
export interface LocalFontInfo {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
  /** 表示ラベル（例: "クレー Demibold (Klee-Demibold)"） */
  label: string;
}

// 取得済み FontData を保持し、postscriptName で引けるようにする
let fontDataCache = new Map<string, LocalFontData>();

/**
 * インストール済みフォントの一覧を取得する。
 * 初回呼び出しでブラウザの権限リクエスト（ユーザージェスチャ必須）が出る。
 */
export async function listLocalFonts(): Promise<LocalFontInfo[]> {
  if (!isLocalFontAccessSupported() || !window.queryLocalFonts) {
    throw new Error('このブラウザでは Local Font Access API が使えません（Chrome 103以降が必要です）。');
  }
  const fonts = await window.queryLocalFonts();
  fontDataCache = new Map(fonts.map((f) => [f.postscriptName, f]));
  return fonts
    .map((f) => ({
      family: f.family,
      fullName: f.fullName,
      postscriptName: f.postscriptName,
      style: f.style,
      label: `${f.fullName} (${f.postscriptName})`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ja'));
}

/** 一覧で選択したフォントのバイト列を blob() から取得する */
export async function getLocalFontBytes(postscriptName: string): Promise<ArrayBuffer> {
  const data = fontDataCache.get(postscriptName);
  if (!data) throw new Error('フォント一覧を先に取得してください。');
  return (await data.blob()).arrayBuffer();
}

// ---------- 埋め込み可否の検証 ----------

/** バイト列の先頭が TTC コレクション ('ttcf') かどうか */
export function isTtcBytes(bytes: ArrayBuffer | Uint8Array): boolean {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return b.length >= 4 && b[0] === 0x74 && b[1] === 0x74 && b[2] === 0x63 && b[3] === 0x66;
}

/** ファイル名が .ttc かどうか（ファイル選択側の事前チェック用） */
export function isTtcFileName(name: string): boolean {
  return /\.ttc$/i.test(name);
}

const toU8 = (bytes: ArrayBuffer | Uint8Array): Uint8Array =>
  bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

/**
 * フォントが CFF ベースの OpenType かどうか。
 * 先頭シグネチャ 'OTTO'、または fontkit で parse して CFF テーブルを持つ場合に true。
 * 游明朝など CFF 系は fontkit のサブセット化で日本語グリフが欠落する
 * （サブセット自体は「成功」してしまう）ため、埋め込み経路の判定に使う。
 */
export function isCffBasedFont(bytes: ArrayBuffer | Uint8Array): boolean {
  const b = toU8(bytes);
  // 'OTTO' = 0x4F 0x54 0x54 0x4F
  if (b.length >= 4 && b[0] === 0x4f && b[1] === 0x54 && b[2] === 0x54 && b[3] === 0x4f) return true;
  try {
    const font = fontkit.create(b) as unknown as {
      directory?: { tables?: Record<string, unknown> };
    };
    return Boolean(font?.directory?.tables?.['CFF ']);
  } catch {
    return false;
  }
}

/**
 * フォント埋め込みの唯一の経路（pdf.ts の本番生成と、下の事前検証で共用する）。
 * - CFF ベース: サブセット化せず丸ごと埋め込む（サブセットで漢字が落ちるため）
 * - glyf 系: サブセットを試し、失敗したら丸ごと埋め込みにフォールバック
 * 失敗時は FontEmbedError を投げる。
 */
export async function embedFontChecked(
  doc: PDFDocument,
  bytes: ArrayBuffer | Uint8Array,
): Promise<PDFFont> {
  if (isTtcBytes(bytes)) throw new FontEmbedError('TTCコレクション形式です');
  doc.registerFontkit(fontkit);
  if (isCffBasedFont(bytes)) {
    try {
      return await doc.embedFont(bytes, { subset: false });
    } catch (e) {
      throw new FontEmbedError(e instanceof Error ? e.message : String(e));
    }
  }
  try {
    return await doc.embedFont(bytes, { subset: true });
  } catch {
    // サブセット化できないフォントは丸ごと埋め込みにフォールバック
    try {
      return await doc.embedFont(bytes, { subset: false });
    } catch (e) {
      throw new FontEmbedError(e instanceof Error ? e.message : String(e));
    }
  }
}

/** 事前検証で実際に描画する日本語サンプル */
export const FONT_VALIDATION_SAMPLE = '東京都千代田区 宛名 太郎 様 あいうえお 1234567';
/** グリフ有無をチェックする代表文字 */
const GLYPH_CHECK_CHARS = ['東', '京', '宛', '様', 'あ'];

/**
 * バイト列が pdf-lib/fontkit で埋め込み可能かを検証する。
 * 本番（pdf.ts）と同じ埋め込み経路で日本語サンプルを描画した1ページPDFを
 * 実際に作り、代表文字のグリフ有無もチェックする。
 * TTC・グリフ欠落・埋め込み失敗の場合は FontEmbedError を投げる
 * （黙って壊れたPDFを作らないための事前検証）。
 */
export async function assertEmbeddableFont(bytes: ArrayBuffer | Uint8Array): Promise<void> {
  if (isTtcBytes(bytes)) throw new FontEmbedError('TTCコレクション形式です');

  // 代表文字のグリフ有無（日本語フォントでないフォントを早期に弾く）
  try {
    const font = fontkit.create(toU8(bytes));
    const missing = GLYPH_CHECK_CHARS.filter(
      (ch) => !font.hasGlyphForCodePoint(ch.codePointAt(0) as number),
    );
    if (missing.length > 0) {
      throw new FontEmbedError(
        `代表文字（${missing.join('・')}）のグリフがこのフォントにありません。日本語フォントを選んでください`,
      );
    }
  } catch (e) {
    if (e instanceof FontEmbedError) throw e;
    throw new FontEmbedError(
      `フォントを解析できませんでした: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  // 本番と同じ経路でサンプル文字列を描画し、PDFとして保存できることまで確認する
  const doc = await PDFDocument.create();
  const font = await embedFontChecked(doc, bytes);
  const page = doc.addPage([283.46, 419.53]); // 100×148mm
  page.drawText(FONT_VALIDATION_SAMPLE, { x: 24, y: 380, size: 13, font });
  await doc.save();
}

// ---------- 日本語フォント判定（ローカルフォント一覧の絞り込み用） ----------

/** 名前に日本語文字（ひらがな・カタカナ・漢字）を含むか */
const JAPANESE_SCRIPT_RE = /[぀-ヿ一-鿿]/;

/**
 * 既知の日本語フォント名パターン（family / fullName / postscriptName への部分一致、大文字小文字不問）。
 * 名前ベースのヒューリスティクスなので、漏れるフォントがあり得る
 * （その場合は UI の「日本語フォントのみ」を外して全件表示する）。
 */
const JAPANESE_FONT_PATTERNS: readonly string[] = [
  // macOS 標準・主要ベンダー
  'hiragino', 'ヒラギノ',
  'yumin', 'yu mincho', '游明朝',
  'yugothic', 'yu gothic', 'yu kasho', '游ゴシック', '游書体',
  'klee', 'クレー',
  'tsukushi', '筑紫', 'tsuku',
  'toppan', '凸版',
  'biz ',
  'morisawa', 'モリサワ',
  'kozuka', '小塚', 'kozmin', 'kozgo',
  'ryumin', 'りゅうみん',
  'shin go', '新ゴ', 'shin-maru', '新丸',
  'dfp', 'dfg', 'df ', 'dfhei', 'dfkai', 'dynafont', 'ダイナフォント',
  'hg丸', 'hg明朝', 'hg創英', 'hg行書', 'hgp', 'hgs',
  // Noto / Source Han 系
  'noto sans cjk', 'noto serif cjk', 'noto sans jp', 'noto serif jp',
  'source han', '源ノ',
  // IPA・オープンソース日本語フォント
  'ipaex', 'ipafont', 'ipa明朝', 'ipaゴシック',
  'shippori', 'しっぽり',
  'zen old', 'zen kaku', 'zen maru',
  'kaisei', 'yuji', 'hina mincho', 'kiwi maru',
  'sawarabi', 'さわらび',
  'm plus', 'mplus',
  'saitama', 'ume ', 'mikachan', 'みかちゃん',
  // 日本語名併記でよく現れる語（'gothic' 単体は Century Gothic 等の欧文フォントにも
  // 現れるため入れない。欧文名のみの日本語フォントは yu gothic / hiragino 等で拾う）
  '明朝', 'ゴシック', 'mincho',
];

/** フォント情報（family / fullName / postscriptName のいずれか）から日本語フォントらしいかを判定する */
export function isJapaneseFont(font: {
  family: string;
  fullName: string;
  postscriptName: string;
}): boolean {
  const names = [font.family, font.fullName, font.postscriptName];
  if (names.some((n) => JAPANESE_SCRIPT_RE.test(n))) return true;
  const lower = names.join(' ').toLowerCase();
  return JAPANESE_FONT_PATTERNS.some((p) => lower.includes(p.toLowerCase()));
}

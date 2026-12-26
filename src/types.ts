// 送付フラグ: 住所録マスタ最新年度列の3値 (TRUE=send / FALSE=skip / 喪=mourning)
export type SendFlag = 'send' | 'skip' | 'mourning';

/** 連名1名分 (m4max版の 名n/敬称n/連名n表示 に対応) */
export interface JointName {
  name: string;
  /** 個別の敬称。空なら描画時に「様」 */
  honorific: string;
  /** 連名n表示フラグ。未指定 (undefined) は表示する扱い (m4max版と同じ) */
  show?: boolean;
}

export interface Recipient {
  id: string;
  /** 元シート/CSVの ID 列の値（任意）。年度タブの印刷済フラグとの突き合わせに使う */
  sheetId?: string;
  postalCode: string; // ハイフンなし7桁想定（表示時に整形しない）
  address: string;
  /** 住所2 (建物名など)。ある場合は住所と別列で描く (m4max版の住所1/住所2) */
  address2?: string;
  /** 姓 (m4max版の「姓」)。連名時は先頭列にのみ描く。会社名のみ等の場合は空 */
  surname: string;
  /** 名1 (主たる宛先の名) */
  name: string;
  /** 敬称1: 様 / 先生 / 御中 など。空なら「様」 */
  honorific: string;
  /** 連名 (名2〜名4)。主宛名と合わせて最大4名 */
  jointNames: JointName[];
  sendFlag: SendFlag;
  printed?: boolean;
  /** 宛名上書き (改行区切りで列指定)。あれば姓/名/連名より優先 (m4max版) */
  overrideName?: string;
  /** 1行強制 (m4max版の「1行強制」)。v0.4.9 で住所の自動改行自体を廃止したため
   * 描画には影響しない。取り込み・一覧バッジは互換のため維持 */
  oneLine?: boolean;
  /** 非表示: 一覧・印刷対象から除外 (m4max版の「非表示」) */
  hidden?: boolean;
  /** 差出人区分 (m4max版)。拡張は差出人が単一設定のため表示のみ保持 */
  senderPattern?: string;
}

export interface SenderSettings {
  name: string;
  address: string;
  /** 住所2 (建物名など)。ある場合は住所と別列で描く (m4max版 Sender の address1/address2) */
  address2?: string;
  postalCode: string;
  showName: boolean;
  showAddress: boolean;
  showPostal: boolean;
}

/** アライメント補正値。全て mm、0.1mm 単位。 */
export interface Alignment {
  globalX: number;
  globalY: number;
  /** 宛先郵便番号: 右端オフセット（右からmm）。左端44.0mm固定のまま桁ピッチが変わる */
  recipientPostalRightOffset: number;
  /** 宛先郵便番号: Y（上端）補正 */
  recipientPostalY: number;
  /** 差出人郵便番号（〒表記）の X/Y 補正 */
  senderPostalX: number;
  senderPostalY: number;
  recipientBlockX: number;
  recipientBlockY: number;
  senderBlockX: number;
  senderBlockY: number;
}

/**
 * 差出人郵便番号の表記は v0.4.12 で選択自体を廃止し、〒123-4567 表記に
 * 固定した (Tone決定 2026-12-26)。出さない場合は差出人の表示選択
 * (SenderSettings.showPostal) で切り替える。旧設定の senderPostalMode は
 * 読み込み時に破棄される (main.ts の移行処理)。
 */

/** 敬称サイズの選択肢 (名前のフォントサイズに対する倍率)。標準 0.58 が m4max版と同じ */
export const HONORIFIC_SCALE_OPTIONS = [
  { value: 0.5, label: '小さめ（0.5倍）' },
  { value: 0.58, label: '標準（0.58倍）' },
  { value: 0.75, label: '大きめ（0.75倍）' },
  { value: 1.0, label: '名前と同じ（1.0倍）' },
] as const;

/** 保存値が選択肢に無い場合は標準 (0.58) に倒す */
export function normalizeHonorificScale(v: unknown): number {
  return HONORIFIC_SCALE_OPTIONS.some((o) => o.value === v) ? (v as number) : 0.58;
}

/** フォント選択のOS区分 (v0.4.11)。ローカルフォント候補の出し分けに使う */
export type FontOs = 'mac' | 'windows';

/** 保存値が 'windows' 以外なら 'mac' に倒す */
export function normalizeFontOs(v: unknown): FontOs {
  return v === 'windows' ? 'windows' : 'mac';
}

/**
 * フォント未選択を表す選択値 (v0.5.0)。
 * それ以外の値は Local Font Access の postscriptName。
 * v0.4.x の同梱フォント選択値 'bundled' は廃止し、未選択に倒す。
 */
export const FONT_NOT_SELECTED = '';

export interface AppSettings {
  /** フォント選択のOS区分 (Mac / Windows のラジオボタン、v0.4.11) */
  fontOs: FontOs;
  /** 選択中フォント: FONT_NOT_SELECTED ('') = 未選択、または postscriptName (v0.4.11、v0.5.0で同梱廃止) */
  fontSelection: string;
  /** 住所の数字を漢数字に変換して縦書きする (m4max版 kanjiDigits、既定ON) */
  kanjiDigits: boolean;
  /** 敬称 (様・先生・御中など) のサイズ倍率。選択肢は HONORIFIC_SCALE_OPTIONS、既定 0.58 (v0.4.9) */
  honorificScale: number;
  sender: SenderSettings;
  alignment: Alignment;
}

export const defaultSettings: AppSettings = {
  fontOs: 'mac',
  fontSelection: FONT_NOT_SELECTED,
  kanjiDigits: true,
  honorificScale: 0.58,
  sender: {
    name: '',
    address: '',
    postalCode: '',
    showName: true,
    showAddress: true,
    showPostal: true,
  },
  alignment: {
    globalX: 0,
    globalY: 0,
    recipientPostalRightOffset: 8.0,
    recipientPostalY: 0,
    senderPostalX: 0,
    senderPostalY: 0,
    recipientBlockX: 0,
    recipientBlockY: 0,
    senderBlockX: 0,
    senderBlockY: 0,
  },
};

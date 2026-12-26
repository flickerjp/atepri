import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  MM,
  PAGE,
  RECIPIENT_BLOCK,
  RECIPIENT_POSTAL,
  SENDER_BLOCK,
  TEST_PRINT,
  namePitchRatioFor,
  recipientPostalBoxLefts,
} from './layout';
import { isTateChuYoko, verticalUnits } from './kanji';
import { embedFontChecked } from './localfont';
import { normalizeHonorificScale, type AppSettings, type Recipient } from './types';

// 座標変換: 内部は mm / 左上原点 / Y下向き。pdf-lib は pt / 左下原点。
const xPt = (mm: number) => mm * MM;
const yPt = (topMm: number) => PAGE.heightMm * MM - topMm * MM;

/** フォント未読込で宛名PDFを作ろうとしたときのエラー */
export class FontRequiredError extends Error {
  constructor() {
    super('フォントが読み込まれていません。設定の「フォント」でフォントを選んでください。');
    this.name = 'FontRequiredError';
  }
}

async function embedFont(doc: PDFDocument, fontBytes?: ArrayBuffer | Uint8Array): Promise<PDFFont> {
  if (!fontBytes) throw new FontRequiredError();
  // 埋め込み方式の判定（CFFは丸ごと / glyfはサブセット優先）は localfont.ts の
  // embedFontChecked に集約。事前検証 (assertEmbeddableFont) と同じ経路を使う
  return embedFontChecked(doc, fontBytes);
}

function textWidthMm(font: PDFFont, text: string, fontSizeMm: number): number {
  try {
    return font.widthOfTextAtSize(text, fontSizeMm * MM) / MM;
  } catch {
    return text.length * fontSizeMm * 0.55;
  }
}

/** 横書きテキストを中心X・基準top（文字列上端）で描く */
function drawCentered(
  page: PDFPage, font: PDFFont, text: string,
  centerXMm: number, topMm: number, fontSizeMm: number,
) {
  const w = textWidthMm(font, text, fontSizeMm);
  page.drawText(text, {
    x: xPt(centerXMm - w / 2),
    y: yPt(topMm + fontSizeMm * 0.86),
    size: fontSizeMm * MM,
    font,
  });
}

/**
 * 縦書きユニット列を描く。1ユニット = 1セル、送り = sizeMm × pitchRatio。
 * 縦中横ユニット (半角数字2桁) は 0.62 倍サイズで1セルに描く (Swift準拠)。
 * 戻り値は最後のセルの直後の Y (mm)。
 */
function drawUnits(
  page: PDFPage, font: PDFFont, units: string[],
  centerXMm: number, topMm: number, sizeMm: number, pitchRatio: number,
): number {
  const pitchMm = sizeMm * pitchRatio;
  let cursor = topMm;
  for (const unit of units) {
    const size = isTateChuYoko(unit) ? sizeMm * 0.62 : sizeMm;
    const w = textWidthMm(font, unit, size);
    page.drawText(unit, {
      x: xPt(centerXMm - w / 2),
      y: yPt(cursor + pitchMm * 0.86),
      size: size * MM,
      font,
    });
    cursor += pitchMm;
  }
  return cursor;
}

/** 横書きテキストを左端X・基準top（文字列上端）で描く */
function drawLeft(
  page: PDFPage, font: PDFFont, text: string,
  xMm: number, topMm: number, fontSizeMm: number,
) {
  page.drawText(text, {
    x: xPt(xMm),
    y: yPt(topMm + fontSizeMm * 0.86),
    size: fontSizeMm * MM,
    font,
  });
}

export interface AddressSplit {
  lines: string[];
}

/**
 * 住所の列分割 (v0.4.9〜、Tone決定で自動改行を廃止):
 * - 住所は原則1列。番地での自動分割はしない (旧仕様: 町名11文字以上 または
 *   全体18文字以上で番地開始位置で分割、は廃止)
 * - 2列になるのは (a) 住所2フィールドがある場合 (住所1列＋住所2列)、
 *   (b) 住所欄に明示的な改行が含まれる場合 (改行位置でそのまま列に分ける) のみ
 * - 1列に収まらない長さは drawRecipientAddress 側のフィット計算 (サイズ縮小) で対応
 */
export function splitAddress(
  address: string,
  opts: { address2?: string } = {},
): AddressSplit {
  const lines = (address ?? '')
    .split(/[\r\n]+/)
    .map((s) => s.trim())
    .filter((v) => v !== '');
  const a2 = (opts.address2 ?? '').trim();
  if (a2) lines.push(a2);
  return { lines };
}

/**
 * 名フィールドにスペース区切りの氏名 (姓＋名) が入っているか。
 * 全角・半角スペースとも対象。描画時は m4max版 verticalUnits と同じく
 * スペースを除去して詰めて描く (v0.4.9、Tone追加仕様)。
 */
export function hasEmbeddedSurname(name: string): boolean {
  const tokens = (name ?? '').trim().split(/[ 　]+/).filter(Boolean);
  return tokens.length >= 2;
}

function digits7(postal: string): string[] {
  const d = (postal ?? '').replace(/[^0-9]/g, '').padStart(7, ' ').slice(-7);
  return [...d];
}

/** 宛先郵便番号: 左端固定＋右端オフセット＋等間隔 */
function drawRecipientPostal(
  page: PDFPage, font: PDFFont, postal: string, settings: AppSettings,
) {
  const a = settings.alignment;
  const lefts = recipientPostalBoxLefts(a.recipientPostalRightOffset);
  const top = RECIPIENT_POSTAL.topMm + a.recipientPostalY + a.globalY;
  digits7(postal).forEach((d, i) => {
    if (d === ' ') return;
    const centerX = lefts[i] + RECIPIENT_POSTAL.boxWidthMm / 2 + a.globalX;
    drawCentered(page, font, d, centerX, top + 0.9, RECIPIENT_POSTAL.fontSizeMm);
  });
}

/** 〒表記の文字列 (7桁そろわない場合は null) */
function senderPostalText(postal: string): string | null {
  const digits = (postal ?? '').replace(/[^0-9]/g, '');
  if (digits.length !== 7) return null;
  return `〒${digits.slice(0, 3)}-${digits.slice(3)}`;
}

/**
 * 〒表記の左端X (mm、用紙絶対座標。補正 senderPostalX / globalX 込み)。
 * 差出人氏名の左端揃えの基準にも使うため、描画とは切り離して算出する。
 * 左端は用紙左端から 12.0mm に固定 (次版、Tone決定。docs/LAYOUT.md §6)。
 * 旧仕様の「右端 = 住所列の右端 (addressRightMm) − 実描画幅」は廃止したため、
 * 郵便番号の内容 (7桁そろうか否か) には依存しない。
 */
function senderPostalLeftMm(settings: AppSettings): number {
  const a = settings.alignment;
  return SENDER_BLOCK.postalTextLeftMm + a.senderPostalX + a.globalX;
}

/**
 * 差出人郵便番号: 〒テキスト表記に固定 (v0.4.10 で枠方式を廃止、v0.4.12 で
 * 表記の選択自体を廃止し固定化、Tone決定)。〒表記は差出人ブロックの上部に
 * 横書きし、左端を用紙左端から 12.0mm に固定する (次版、Tone決定)。
 * 出さない場合は差出人の表示選択 (showPostal) で切り替える (呼び出し側で判定済み)。
 */
function drawSenderPostal(
  page: PDFPage, font: PDFFont, postal: string, settings: AppSettings,
) {
  const a = settings.alignment;
  const text = senderPostalText(postal);
  if (!text) return;
  drawLeft(
    page, font, text,
    senderPostalLeftMm(settings),
    SENDER_BLOCK.postalTextTopMm + a.senderPostalY + a.globalY,
    SENDER_BLOCK.postalTextSizeMm,
  );
}

/**
 * 列の配置 top を決める (v0.4.13): 原則は上端 (topMm) 基準で置き、
 * 下端 (top + ユニット数 × pitch) が下限キャップ (capMm) を超える場合に
 * だけ、top を上へずらして下端がキャップに一致するようにする。
 * 座標はすべて宛先ブロックのローカル系。
 */
function columnTopWithCap(topMm: number, units: number, pitchMm: number, capMm: number): number {
  const bottom = topMm + units * pitchMm;
  return bottom > capMm ? capMm - units * pitchMm : topMm;
}

/** 宛先住所 (住所1は上端基準＋下限キャップ、住所2は下位置揃え) */
function drawRecipientAddress(
  page: PDFPage, font: PDFFont, r: Recipient, settings: AppSettings, ox: number, oy: number,
) {
  const B = RECIPIENT_BLOCK;
  const { lines } = splitAddress(r.address, { address2: r.address2 });
  if (lines.length === 0) return;
  const unitLines = lines.map((l) => verticalUnits(l, settings.kanjiDigits));
  const maxLen = Math.max(...unitLines.map((u) => u.length), 1);
  // 連名 (表示する連名が1件以上) がある宛先では住所を少し小さくする
  // (v0.4.12、Tone指示)。氏名側のサイズ確保と合わせてバランスを取る
  const hasJoint = r.jointNames.some((j) => j.show !== false && j.name.trim() !== '');
  const jointScale = hasJoint ? B.addressJointScale : 1;

  if (lines.length === 1) {
    // 1列: top=28 固定、収容範囲 (28..116mm) へフィット (従来どおり)。
    // 下限キャップは収容範囲の下端 (116mm) が兼ねる
    const availMm = B.addressBottomMm - B.addressTopMm; // 88mm
    const fitMm = availMm / (maxLen * B.addressPitchRatio);
    const sizeMm = Math.max(Math.min(B.addressSizeOneMm * jointScale, fitMm), B.addressMinSizeMm);
    const top = columnTopWithCap(B.addressTopMm, unitLines[0].length, sizeMm * B.addressPitchRatio, B.addressBottomMm);
    drawUnits(page, font, unitLines[0], B.addressXOneMm + ox, top + oy, sizeMm, B.addressPitchRatio);
    return;
  }

  // 2列時: 住所1の列 (1列目) は上端基準、住所2の列 (2列目以降) は
  // 下位置揃え (次版、Tone決定。docs/LAYOUT.md §4)。
  // 経緯: v0.4.9〜v0.4.12 は両列の下端揃えだったが、フォント縮小時に
  // 住所1の上端まで下がって見えたため v0.4.13 で両列とも上端基準に戻した。
  // 次版では住所2だけ下端を下限キャップに揃える (住所1は上端基準のまま)。
  // キャップ値は v0.4.14 で 124.1mm → 114.1mm に修正した (Tone指摘:
  // 正しくは「差出人郵便番号の基準位置 119.1mm の 5mm 上」= 119.1 - 5)。
  // サイズはフィット (収容範囲 top 〜 キャップ = 86.1mm) で先に決まるため、
  // 下位置揃えでも通常は住所2の上端が 28mm を上回ることはない。最小サイズ
  // でも収まらない場合は下端をキャップに合わせ、上端が 28mm を越える
  // (住所1の列のキャップずらしと同じ挙動)。
  // ここでの座標は宛先ブロックのローカル系 (描画時に oy が加わる)。
  // キャップのローカル値は従来の下端基準と同じ変換 (用紙絶対では
  // baseline + globalY になる) を使う。
  const a = settings.alignment;
  const capMm = B.addressBottomBaselineMm + a.globalY - oy;
  const availMm = capMm - B.addressTopMm;
  const fitMm = availMm / (maxLen * B.addressPitchRatio);
  const sizeMm = Math.max(Math.min(B.addressSizeTwoMm * jointScale, fitMm), B.addressMinSizeMm);
  const pitchMm = sizeMm * B.addressPitchRatio;
  const colPitchMm = B.addressXTwoMm[0] - B.addressXTwoMm[1]; // 8.5mm
  unitLines.forEach((units, idx) => {
    const x = idx === 0 ? B.addressXTwoMm[0] : B.addressXTwoMm[0] - colPitchMm * idx;
    const top = idx === 0
      ? columnTopWithCap(B.addressTopMm, units.length, pitchMm, capMm)
      : capMm - units.length * pitchMm; // 住所2: セル下端をキャップに一致させる
    drawUnits(page, font, units, x + ox, top + oy, sizeMm, B.addressPitchRatio);
  });
}

/**
 * 氏名ブロックの中心Xを決める (v0.4.13): 既定は nameCenterMm (58.5mm)。
 * 住所が2列のときは、住所の左端列 (中心X 80.5mm) の左端と氏名ブロック
 * 右端の間隔が nameAddressMinGapMm (6mm) 以上になるよう、必要な場合
 * のみブロック全体を左へ寄せる。住所側の左端は、フィットで縮小する
 * 前の公称サイズ (最も広いケース) で見積もる (保守側)。
 */
function resolveNameCenterMm(r: Recipient, count: number, spacingMm: number, sizeMm: number): number {
  const B = RECIPIENT_BLOCK;
  const { lines } = splitAddress(r.address, { address2: r.address2 });
  if (lines.length < 2 || count <= 0) return B.nameCenterMm;
  const hasJoint = r.jointNames.some((j) => j.show !== false && j.name.trim() !== '');
  const addrSizeMm = B.addressSizeTwoMm * (hasJoint ? B.addressJointScale : 1);
  const addrLeftEdgeMm = B.addressXTwoMm[1] - addrSizeMm / 2;
  const nameHalfWidthMm = ((count - 1) / 2) * spacingMm + sizeMm / 2;
  return Math.min(B.nameCenterMm, addrLeftEdgeMm - B.nameAddressMinGapMm - nameHalfWidthMm);
}

interface PersonName { name: string; honorific: string }

/** 宛名＋連名 (m4max版 drawRecipientName の配置ルール) */
function drawRecipientName(
  page: PDFPage, font: PDFFont, r: Recipient, settings: AppSettings, ox: number, oy: number,
) {
  const B = RECIPIENT_BLOCK;
  const kanji = settings.kanjiDigits;
  const honorScale = normalizeHonorificScale(settings.honorificScale);

  // 宛名上書き: 改行ごとに1列、敬称は敬称1を末尾列の下に付ける (Swift準拠)
  const override = (r.overrideName ?? '').trim();
  if (override) {
    const columns = override.split('\n').map((c) => c.trim()).filter(Boolean);
    const honorific = r.honorific ?? '';
    const unitCols = columns.map((c) => verticalUnits(c, kanji));
    const maxLen = Math.max(...unitCols.map((u) => u.length), 1);
    const pitchRatio = namePitchRatioFor(columns.length);
    // Swift: 1列 27pt / 複数列 22pt、フィット計算では敬称ぶんに 9mm を見込む
    let sizeMm: number = B.nameFontSizeMm * (columns.length === 1 ? 27 / 31 : 22 / 31);
    const honorReserveMm = honorific ? 9 : 0;
    const fitMm = (B.nameAvailMm - honorReserveMm) / (maxLen * pitchRatio);
    sizeMm = Math.max(Math.min(sizeMm, fitMm), B.nameMinSizeMm);
    const pitchMm = sizeMm * pitchRatio;
    const totalMm = maxLen * pitchMm + honorReserveMm;
    const topY = Math.max(B.nameTopMinMm, Math.min(B.nameTopMaxMm, (PAGE.heightMm - totalMm) / 2 - 4));
    // 列間隔は通常経路と同じ人数別テーブルを使う (v0.4.13)。
    // 中心Xは住所2列との間隔確保のため左へ寄る場合がある
    const spacing = B.nameSpacingMm[Math.min(unitCols.length, 4) - 1];
    const centerMm = resolveNameCenterMm(r, unitCols.length, spacing, sizeMm);
    unitCols.forEach((units, idx) => {
      const x = centerMm + ((unitCols.length - 1) / 2 - idx) * spacing;
      const endY = drawUnits(page, font, units, x + ox, topY + oy, sizeMm, pitchRatio);
      if (idx === unitCols.length - 1 && honorific) {
        drawUnits(page, font, verticalUnits(honorific, false), x + ox, endY + B.honorificGapMm, sizeMm * honorScale, pitchRatio);
      }
    });
    return;
  }

  // 通常: 姓 (先頭列のみ) + 名1..名4 (連名表示OFFは除外)。敬称は名ごとに個別
  const people: PersonName[] = [
    { name: r.name, honorific: r.honorific },
    ...r.jointNames
      .filter((j) => j.show !== false)
      .map((j) => ({ name: j.name, honorific: j.honorific })),
  ]
    .filter((p) => p.name.trim() !== '')
    .slice(0, 4);
  if (people.length === 0) return;

  const surnameUnits = verticalUnits(r.surname ?? '', false);
  const givenUnits = people.map((p) => verticalUnits(p.name, false));
  const honorUnits = people.map((p) => verticalUnits(p.honorific || '様', false));
  const maxHonor = Math.max(...honorUnits.map((u) => u.length), 0);

  // 連名の名にスペース入りの氏名 (姓＋名) が入っている列は、その列だけ
  // 先頭列の姓と同じ開始位置 (topY) から描く (v0.4.9、Tone追加仕様)。
  // それ以外の列は従来どおり名の開始位置 (givenTopY) に揃える。
  const fullNameFlags = people.map((p) => hasEmbeddedSurname(p.name));
  const normalMax = Math.max(
    0,
    ...givenUnits.filter((_, i) => !fullNameFlags[i]).map((u) => u.length),
  );
  const fullMax = Math.max(
    0,
    ...givenUnits.filter((_, i) => fullNameFlags[i]).map((u) => u.length),
  );
  // 列の占有高さ (ユニット数換算): 通常列は 姓+gap+名、氏名入り列は列そのまま
  const baseUnits = Math.max(surnameUnits.length + B.surnameGapUnits + normalMax, fullMax);
  // 先頭列が氏名入りの場合は姓を二重に描かない (氏名側に姓が含まれている)
  const drawSurname = surnameUnits.length > 0 && !fullNameFlags[0];

  // 人数別サイズ + 収容範囲へのフィット (Swift: [31,26,22,19]pt、avail 92mm、最小12pt)
  // ピッチは人数別 (v0.4.12: 多いほど詰める)。下限は連名 (2名以上) で
  // 14pt 相当に引き上げて氏名の大きさを確保する (v0.4.12、Tone指示)
  const pitchRatio = namePitchRatioFor(people.length);
  const minSizeMm = people.length >= 2 ? B.nameMinSizeJointMm : B.nameMinSizeMm;
  let sizeMm: number = B.nameFontSizeMm * B.nameCountScale[Math.min(people.length, 4) - 1];
  const unitHeight =
    baseUnits +
    (maxHonor > 0 ? 0.25 + maxHonor * honorScale : 0);
  const fitMm = B.nameAvailMm / (unitHeight * pitchRatio);
  sizeMm = Math.max(Math.min(sizeMm, fitMm), minSizeMm);

  const pitchMm = sizeMm * pitchRatio;
  const honorSize = sizeMm * honorScale;
  const honorPitch = honorSize * pitchRatio;
  const totalMm =
    baseUnits * pitchMm +
    (maxHonor > 0 ? B.honorificGapMm + maxHonor * honorPitch : 0);
  const topY = Math.max(B.nameTopMinMm, Math.min(B.nameTopMaxMm, (PAGE.heightMm - totalMm) / 2 - 4));
  const givenTopY = topY + (surnameUnits.length + B.surnameGapUnits) * pitchMm;
  // 敬称は全列で同じ開始位置に揃える (従来どおり)
  const honorTopY = topY + baseUnits * pitchMm + B.honorificGapMm;
  const spacing = B.nameSpacingMm[Math.min(people.length, 4) - 1];
  // 住所が2列で氏名ブロックが広い場合、住所との間隔 (6mm) を確保する
  // ためブロック全体を左へ寄せる (v0.4.13、Tone指摘)
  const centerMm = resolveNameCenterMm(r, people.length, spacing, sizeMm);

  people.forEach((_, idx) => {
    const x = centerMm + ((people.length - 1) / 2 - idx) * spacing;
    if (idx === 0 && drawSurname) {
      drawUnits(page, font, surnameUnits, x + ox, topY + oy, sizeMm, pitchRatio);
    }
    const colTopY = fullNameFlags[idx] ? topY : givenTopY;
    drawUnits(page, font, givenUnits[idx], x + ox, colTopY + oy, sizeMm, pitchRatio);
    if (honorUnits[idx].length) {
      drawUnits(page, font, honorUnits[idx], x + ox, honorTopY + oy, honorSize, pitchRatio);
    }
  });
}

function drawRecipientBlock(page: PDFPage, font: PDFFont, r: Recipient, settings: AppSettings) {
  const a = settings.alignment;
  const ox = a.globalX + a.recipientBlockX;
  const oy = a.globalY + a.recipientBlockY;
  drawRecipientAddress(page, font, r, settings, ox, oy);
  drawRecipientName(page, font, r, settings, ox, oy);
}

function drawSenderBlock(page: PDFPage, font: PDFFont, settings: AppSettings) {
  const s = settings.sender;
  const a = settings.alignment;
  const ox = a.globalX + a.senderBlockX;
  const oy = a.globalY + a.senderBlockY;
  const B = SENDER_BLOCK;

  if (s.showPostal && s.postalCode) drawSenderPostal(page, font, s.postalCode, settings);

  // 住所2の列の左端 (セル左端、用紙絶対座標 = ox 込み)。氏名側の
  // 「住所2との字面間隔 4.0mm」ルール (次版、Tone決定) で使うため、
  // 住所2の列が描かれた場合だけ値を入れる
  let addr2LeftEdgeMm: number | null = null;
  let hasRenderedAddress = false;
  if (s.showAddress && s.address) {
    // 差出人住所も漢数字変換の対象 (Swift drawSender と同じく住所1/住所2の2列まで)。
    // 住所1の列は上端基準 (top = addressTopMm)、住所2の列は下位置揃え:
    // セル下端を住所1の列のセル下端に一致させる (次版、Tone決定。
    // docs/LAYOUT.md §6)。宛先住所2の下限キャップ揃えと同種の
    // 「2列目は下揃え」だが、差出人にはキャップがないため基準は住所1の下端
    const { lines } = splitAddress(s.address, { address2: s.address2 });
    const unitLines = lines.slice(0, 2).map((line) => verticalUnits(line, settings.kanjiDigits));
    hasRenderedAddress = unitLines.length > 0;
    const pitchMm = B.addressFontSizeMm * RECIPIENT_BLOCK.charAdvanceRatio;
    const firstBottomMm = B.addressTopMm + (unitLines[0]?.length ?? 0) * pitchMm;
    unitLines.forEach((units, i) => {
      const top = i === 0 ? B.addressTopMm : firstBottomMm - units.length * pitchMm;
      drawUnits(
        page, font, units,
        B.addressRightMm - i * B.addressColumnPitchMm + ox,
        top + oy,
        B.addressFontSizeMm,
        RECIPIENT_BLOCK.charAdvanceRatio,
      );
    });
    // 住所2の列の特定: 住所フィールドのみの列数の次の列が住所2の列。
    // 住所の明示改行で列が埋まり住所2が描画対象 (先頭2列) から外れた
    // 場合は対象外 (-1) とする
    const addrFieldCount = splitAddress(s.address).lines.length;
    const hasAddr2 = (s.address2 ?? '').trim() !== '';
    const addr2Index = hasAddr2 && unitLines.length > addrFieldCount ? addrFieldCount : -1;
    if (addr2Index >= 0) {
      addr2LeftEdgeMm =
        B.addressRightMm - addr2Index * B.addressColumnPitchMm + ox - B.addressFontSizeMm / 2;
    }
  }
  if (s.showName && s.name) {
    // 氏名はスペース区切りで [姓, 名1, 名2, ...] とみなす。
    // 姓は先頭列のみ、名は姓の下端+0.5単位から揃える (Swift drawSender の氏名配置)
    const tokens = s.name.split(/[ 　]+/).filter(Boolean);
    const surname = tokens.length >= 2 ? tokens[0] : '';
    const givenNames = tokens.length >= 2 ? tokens.slice(1) : tokens;
    const surnameUnits = verticalUnits(surname, false);
    const givenUnitsList = givenNames.map((n) => verticalUnits(n, false));
    const count = Math.max(givenNames.length, 1);
    const sizeMm = B.nameFontSizeMm * B.nameCountScale[Math.min(count, 4) - 1];
    const pitchMm = sizeMm * B.namePitchRatio;
    // 氏名は縦センタリング (次版、Tone決定。docs/LAYOUT.md §1・§6):
    // 主列 (姓＋名1) のセル全体を「〒表記のセル下端 (59.35mm、
    // senderPostalY 補正込み) 〜 印刷下端 114.1mm (宛先住所の下限
    // キャップと同じ値)」の区間の中央に置く。区間は差出人ブロックの
    // ローカル座標で定義し、描画時に従来どおり oy が加わる。
    // 連名 (名2以降) の列は主列との相対配置 (名の開始位置) を維持し、
    // センタリングの計算には含めない。主列が区間に収まらない長さの
    // 場合は縮小せず、上端を区間上端に合わせて下にはみ出す。
    // 旧仕様の上端 66.0mm 固定 (nameTopMm) は廃止
    const zoneTopMm = B.postalTextTopMm + B.postalTextSizeMm + a.senderPostalY;
    const zoneBottomMm = RECIPIENT_BLOCK.addressBottomBaselineMm;
    const surnameBlockUnits = surnameUnits.length + (surname ? B.nameSurnameGapUnits : 0);
    const mainHeightMm = (surnameBlockUnits + (givenUnitsList[0]?.length ?? 0)) * pitchMm;
    const centeredTopMm = mainHeightMm >= zoneBottomMm - zoneTopMm
      ? zoneTopMm
      : zoneTopMm + (zoneBottomMm - zoneTopMm - mainHeightMm) / 2;
    const givenTop = centeredTopMm + surnameBlockUnits * pitchMm;
    // 列間隔 (行間) は字面間隔で表す (次版、Tone決定。docs/LAYOUT.md
    // §1「字面間隔」・§6): 複数人のとき列同士の字面間隔 =
    // nameColumnGapMm (4.0mm) とし、中心ピッチは「サイズ + 字面間隔」
    // で決める。旧仕様の中心ピッチ 8.0mm 固定は廃止
    const colPitchMm = sizeMm + B.nameColumnGapMm;
    // 主列 (先頭列) の横位置: 原則は左端を〒表記の左端に揃える (次版、
    // Tone決定。docs/LAYOUT.md §6)。〒左端は「表示した場合の左端」で、
    // showPostal の有無では変わらない。
    // ただし複数人 (2名以上) で住所2の列が描かれる場合は、住所2との
    // 字面間隔 (nameAddressGapMm = 4.0mm) を優先し (〒左端揃えは
    // 適用しない)、主列の右端が「住所2列の左端 − 4.0mm」に来るよう
    // ブロック全体を右へ寄せる。〒表記自体は左端 12.0mm のまま動かさない。
    // senderPostalLeftMm / addr2LeftEdgeMm はどちらも用紙絶対座標
    // なので、主列の中心Xも絶対座標で組み立てる (この forEach では
    // ox を加えない)
    let firstCenterMm: number;
    if (!hasRenderedAddress) {
      // 住所なし時は住所列の領域を氏名に開放する (次版、Tone決定。
      // docs/LAYOUT.md §6)。仮想の住所1列右端 (中心30.0mm + サイズ/2) に
      // 氏名主列の右端を揃える。住所側の基準なので globalX + senderBlockX
      // (ox) に従い、senderPostalX には従わない。
      const virtualAddressRightEdgeMm =
        B.addressRightMm + ox + B.addressFontSizeMm / 2;
      firstCenterMm = virtualAddressRightEdgeMm - sizeMm / 2;
    } else if (count >= 2 && addr2LeftEdgeMm !== null) {
      firstCenterMm = addr2LeftEdgeMm - B.nameAddressGapMm - sizeMm / 2;
    } else {
      firstCenterMm = senderPostalLeftMm(settings) + sizeMm / 2;
    }
    givenUnitsList.forEach((units, i) => {
      const x = firstCenterMm - i * colPitchMm;
      if (i === 0 && surnameUnits.length) {
        drawUnits(page, font, surnameUnits, x, centeredTopMm + oy, sizeMm, B.namePitchRatio);
      }
      drawUnits(page, font, units, x, givenTop + oy, sizeMm, B.namePitchRatio);
    });
  }
}

/** 宛名PDF生成（1宛先=1ページ、100×148mm） */
export async function generateAddressPdf(
  recipients: Recipient[],
  settings: AppSettings,
  fontBytes?: ArrayBuffer | Uint8Array,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await embedFont(doc, fontBytes);
  const targets = recipients.filter((r) => r.sendFlag === 'send' && !r.hidden);
  for (const r of targets) {
    const page = doc.addPage([PAGE.widthMm * MM, PAGE.heightMm * MM]);
    drawRecipientPostal(page, font, r.postalCode, settings);
    drawRecipientBlock(page, font, r, settings);
    drawSenderBlock(page, font, settings);
  }
  if (targets.length === 0) throw new Error('送付対象（喪中・送らないを除く）が選択されていません。');
  return doc.save();
}

/** 試し刷りPDF（フォント不要。ガイドのみでも生成できる） */
export async function generateTestPdf(
  settings: AppSettings,
  fontBytes?: ArrayBuffer | Uint8Array,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  let font: PDFFont | undefined;
  if (fontBytes) {
    try { font = await embedFont(doc, fontBytes); } catch { font = undefined; }
  }
  const page = doc.addPage([PAGE.widthMm * MM, PAGE.heightMm * MM]);
  const a = settings.alignment;
  const gray = rgb(0.82, 0.82, 0.82);
  const red = rgb(1, 0.15, 0.15);
  const black = rgb(0, 0, 0);

  // 5mmグリッド
  for (let x = TEST_PRINT.gridMm; x < PAGE.widthMm; x += TEST_PRINT.gridMm) {
    page.drawLine({ start: { x: xPt(x), y: 0 }, end: { x: xPt(x), y: yPt(0) }, thickness: 0.25, color: gray });
  }
  for (let y = TEST_PRINT.gridMm; y < PAGE.heightMm; y += TEST_PRINT.gridMm) {
    page.drawLine({ start: { x: 0, y: yPt(y) }, end: { x: xPt(PAGE.widthMm), y: yPt(y) }, thickness: 0.25, color: gray });
  }

  // 5cm太線スケール（縦・横）
  const t = TEST_PRINT.scaleBarThicknessMm;
  page.drawRectangle({ x: xPt(10), y: yPt(4 + t), width: xPt(TEST_PRINT.scaleBarMm), height: t * MM, color: black });
  page.drawRectangle({ x: xPt(4), y: yPt(10 + TEST_PRINT.scaleBarMm), width: t * MM, height: xPt(TEST_PRINT.scaleBarMm), color: black });

  // 中央十字
  const cx = PAGE.widthMm / 2, cy = PAGE.heightMm / 2;
  page.drawLine({ start: { x: xPt(cx - 6), y: yPt(cy) }, end: { x: xPt(cx + 6), y: yPt(cy) }, thickness: 0.6, color: red });
  page.drawLine({ start: { x: xPt(cx), y: yPt(cy - 6) }, end: { x: xPt(cx), y: yPt(cy + 6) }, thickness: 0.6, color: red });

  // 宛先郵便番号 赤枠（右端オフセット反映）＋右端基準線
  const top = RECIPIENT_POSTAL.topMm + a.recipientPostalY + a.globalY;
  const lefts = recipientPostalBoxLefts(a.recipientPostalRightOffset);
  for (const left of lefts) {
    page.drawRectangle({
      x: xPt(left + a.globalX), y: yPt(top + RECIPIENT_POSTAL.boxHeightMm),
      width: RECIPIENT_POSTAL.boxWidthMm * MM, height: RECIPIENT_POSTAL.boxHeightMm * MM,
      borderColor: red, borderWidth: 0.7,
    });
  }
  const rightEdgeX = PAGE.widthMm - a.recipientPostalRightOffset + a.globalX;
  page.drawLine({
    start: { x: xPt(rightEdgeX), y: yPt(top - 4) }, end: { x: xPt(rightEdgeX), y: yPt(top + RECIPIENT_POSTAL.boxHeightMm + 4) },
    thickness: 0.8, color: red,
  });

  // 差出人郵便番号は〒表記のみになったため、試し刷りの赤枠ガイドは出さない (v0.4.10)

  // 四隅の基準マーク
  const corner = (x: number, y: number, dx: number, dy: number) => {
    page.drawLine({ start: { x: xPt(x), y: yPt(y) }, end: { x: xPt(x + dx), y: yPt(y) }, thickness: 0.6, color: black });
    page.drawLine({ start: { x: xPt(x), y: yPt(y) }, end: { x: xPt(x), y: yPt(y + dy) }, thickness: 0.6, color: black });
  };
  corner(3, 3, 6, 6); corner(PAGE.widthMm - 3, 3, -6, 6);
  corner(3, PAGE.heightMm - 3, 6, -6); corner(PAGE.widthMm - 3, PAGE.heightMm - 3, -6, -6);

  if (font) {
    drawCentered(page, font, '50mm', 10 + TEST_PRINT.scaleBarMm / 2, 8, 3);
    drawCentered(page, font, '試し刷り', cx, cy + 9, 4);
  }
  return doc.save();
}

// 漢数字変換・縦書きユニット化 — m4max版 (flickerjp/nengajo-atena,
// Sources/main.swift L78-137 の kanjiDigit / kanjiNumber / verticalUnits) の移植。
//
// ルール (Swift版と同一):
// - ダッシュ類 (半角- と各種ハイフン/マイナス) と長音「ー」は縦棒「丨」に置換
// - 半角/全角スペースは除去
// - 半角数字の連続を1つの数として扱う:
//   - 漢数字変換 ON: 2桁は位取り変換 (23→二十三, 10→十, 20→二十)、
//     それ以外の桁数は1桁ずつ漢数字 (101→一〇一, 5→五)
//   - 漢数字変換 OFF: 2桁ちょうどは縦中横として1ユニット、それ以外は1桁ずつ
// - 全角数字は変換対象外 (Swift の isASCII 判定と同じ)。1文字ずつそのまま並ぶ
// - 郵便番号はこの変換を通さない (呼び出し側で横書き描画する)

const KANJI_DIGIT: Record<string, string> = {
  '0': '〇', '1': '一', '2': '二', '3': '三', '4': '四',
  '5': '五', '6': '六', '7': '七', '8': '八', '9': '九',
};

const DASH_CHARS = ['-', '‐', '‑', '‒', '–', '—', '−', '―'];

/** 数字列を漢数字文字列へ変換する (Swift kanjiNumber の移植) */
export function kanjiNumber(digits: string): string {
  const chars = [...digits];
  if (chars.length === 2) {
    const tens = Number(chars[0]);
    const ones = Number(chars[1]);
    let s = '';
    if (tens > 1) s += KANJI_DIGIT[chars[0]] ?? '';
    s += '十';
    if (ones > 0) s += KANJI_DIGIT[chars[1]] ?? '';
    return s;
  }
  return chars.map((c) => KANJI_DIGIT[c] ?? c).join('');
}

const isAsciiDigit = (ch: string) => ch >= '0' && ch <= '9';

/**
 * 文字列を縦書き1セル分のユニット列に変換する (Swift verticalUnits の移植)。
 * 2桁数字の縦中横は、変換OFF時に "12" のような2文字ユニットとして返る。
 */
export function verticalUnits(text: string, kanjiDigits: boolean): string[] {
  let s = text;
  for (const dash of DASH_CHARS) s = s.split(dash).join('丨');
  s = s.replace(/ー/g, '丨');
  s = s.replace(/[ 　]/g, '');

  const units: string[] = [];
  const chars = [...s];
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (isAsciiDigit(ch)) {
      let digits = '';
      while (i < chars.length && isAsciiDigit(chars[i])) {
        digits += chars[i];
        i++;
      }
      if (kanjiDigits) {
        for (const k of kanjiNumber(digits)) units.push(k);
      } else if (digits.length === 2) {
        units.push(digits); // 縦中横
      } else {
        for (const d of digits) units.push(d);
      }
    } else {
      units.push(ch);
      i++;
    }
  }
  return units;
}

/** ユニットが縦中横 (半角数字2桁) かどうか */
export function isTateChuYoko(unit: string): boolean {
  return unit.length === 2 && isAsciiDigit(unit[0]) && isAsciiDigit(unit[1]);
}

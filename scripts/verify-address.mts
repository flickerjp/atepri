// 住所・宛名の描画位置検証 (v0.4.13〜、次版で住所2の下位置揃え等を追加):
// テスト用宛先4件＋差出人住所2入りの設定でPDFを生成し、pdftotext -bbox で
// 各グリフの中心X・開始Y・下端Y (mm) を取り、下記の配置を確認する。
// - 住所は原則1列 (自動改行廃止)。住所2がある場合のみ2列
// - 住所1の列は上端 (top=28mm) 基準で配置する (v0.4.13 で下端揃えから変更)。
//   114.1mm は住所1にとって「下限キャップ」としてのみ機能し、下端は
//   これを超えない (差出人郵便番号の基準位置 119.1mm の 5mm 上。
//   v0.4.14 で符号修正)
// - 住所2の列は下位置揃え: セル下端を下限キャップ 114.1mm に一致させる
//   (次版、Tone決定。docs/LAYOUT.md §4)
// - 差出人氏名の主列の左端は〒表記の左端に揃える (次版、Tone決定。
//   docs/LAYOUT.md §6)
// - 差出人氏名は縦センタリング: 主列のセル全体を「〒表記のセル下端
//   59.35mm 〜 印刷下端 114.1mm」の区間の中央 (86.7mm) に置く (次版、
//   Tone決定。docs/LAYOUT.md §1・§6)。旧仕様の上端 66.0mm 固定は廃止
// - 差出人住所2の列は下位置揃え: セル下端を住所1の列のセル下端に一致
//   させる (次版、Tone決定。docs/LAYOUT.md §6)
// - 差出人氏名の間隔は字面間隔で表す (次版、Tone決定。docs/LAYOUT.md
//   §1「字面間隔」・§6): 複数人では列同士の字面間隔 = 4.0mm。複数人＋
//   住所2ありでは住所2列と氏名主列の字面間隔も 4.0mm になり、〒左端
//   揃えより優先する (末尾の差出人2名ケースで検証)
// - 住所なし時は仮想の住所1列右端 31.65mm まで氏名領域を広げ、3名・4名で
//   列同士の字面間隔4.0mmと用紙左端内への収容を保つ
// - 差出人郵便番号は〒表記のみで、差出人ブロックの上部 (住所 top 62mm より上)
//   に横書きされ、左端が用紙左端から 12.0mm に固定される (次版、Tone決定。
//   旧仕様の右端 = 住所列の右端 30mm 揃えは廃止)。旧枠位置に数字は出ない
// - 連名にスペース入り氏名がある列は先頭列の姓と同じ開始Y (上揃え)
// 実行: npm run verify-address (要 pdftotext / フォントTTF。無ければ /tmp に取得)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { generateAddressPdf } from '../src/pdf';
import { defaultSettings } from '../src/types';
import type { Recipient } from '../src/types';

const MMPT = 72 / 25.4;
interface Word { text: string; cxMm: number; leftMm: number; rightMm: number; topMm: number; bottomMm: number }

function fontPath(): string {
  const cand = process.env.FONT_PATH ?? '/tmp/ShipporiMincho-Regular.ttf';
  if (!existsSync(cand)) {
    execFileSync('curl', ['-fsSL', '-o', cand,
      'https://github.com/google/fonts/raw/main/ofl/shipporimincho/ShipporiMincho-Regular.ttf']);
  }
  return cand;
}

function words(pdfPath: string): Word[][] {
  const out = execFileSync('pdftotext', ['-bbox', pdfPath, '-'], { encoding: 'utf-8' });
  const pages: Word[][] = [];
  for (const page of out.split('<page').slice(1)) {
    const words: Word[] = [];
    const re = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]+)<\/word>/g;
    for (const m of page.matchAll(re)) {
      words.push({
        text: m[5],
        cxMm: ((Number(m[1]) + Number(m[3])) / 2) / MMPT,
        leftMm: Number(m[1]) / MMPT,
        rightMm: Number(m[3]) / MMPT,
        topMm: Number(m[2]) / MMPT,
        bottomMm: Number(m[4]) / MMPT,
      });
    }
    pages.push(words);
  }
  return pages;
}

const base: Recipient = {
  id: 't', postalCode: '1000001', address: '', surname: '試験', name: '太郎',
  honorific: '様', jointNames: [], sendFlag: 'send',
};
const cases: Recipient[] = [
  { ...base, id: 'a', address: '宮城県仙台市青葉区中央2-10-20' },
  { ...base, id: 'b', address: '東京都渋谷区恵比寿南1-2-3', address2: 'サンプルマンション101号室' },
  { ...base, id: 'c', address: '東京都千代田区千代田1-1' },
  {
    ...base, id: 'd', address: '東京都千代田区千代田1-1',
    surname: '青山', name: '春樹', honorific: '様',
    jointNames: [
      { name: '青山　夏子', honorific: '様' }, // スペース入り氏名 → 上揃えになる列
      { name: '次郎', honorific: '様' }, // 通常の連名 → 名の位置に揃う列
    ],
  },
]; /** 2列時の下限キャップ: 固定値 114.1mm (layout.ts addressBottomBaselineMm)。
 * 差出人郵便番号の基準位置 (旧枠 top 119.1mm) の 5mm 上 = 119.1 - 5。
 * 住所1の列では「これより下に出ない上限」、住所2の列では次版から
 * 下位置揃えの目標値として使う */
const ADDRESS_BOTTOM_CAP_MM = 114.1;

const settings = structuredClone(defaultSettings);
settings.sender = {
  name: '差出 太郎', address: '東京都新宿区西新宿2-8-1', address2: '差出ビル3階',
  postalCode: '1600023', showName: true, showAddress: true, showPostal: true,
};

let failures = 0;
function check(label: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK' : 'NG'}: ${label} (${detail})`);
  if (!ok) failures++;
}
const near = (v: number, target: number, tol: number) => Math.abs(v - target) <= tol;

async function main() {
  const bytes = await generateAddressPdf(cases, settings, readFileSync(fontPath()));
  writeFileSync('/tmp/verify-address.pdf', bytes);
  const pages = words('/tmp/verify-address.pdf');
  check('ページ数', pages.length === 4, `${pages.length}ページ`);

  // --- ケースA: 長い住所 → 自動改行廃止により1列 (x=88, top 28)
  // 宛先住所は x>70mm の領域にあるので、差出人側の同字グリフと混ざらないよう絞る
  const addrA = pages[0].filter((w) => w.cxMm > 85 && w.topMm > 25);
  const addrA2nd = pages[0].filter((w) => w.cxMm > 70 && w.cxMm < 85 && w.topMm > 25 && w.cxMm < 84);
  check('A 住所は1列 (中心X≈88mm)', addrA.length === 17 && addrA.every((w) => near(w.cxMm, 88, 1.5)),
    `${addrA.length}字, X=${addrA[0]?.cxMm.toFixed(1)}`);
  check('A 2列目は存在しない', addrA2nd.length === 0, `2列目グリフ ${addrA2nd.length}字`);
  check('A 住所の開始Y≈28mm', addrA.length > 0 && near(Math.min(...addrA.map((w) => w.topMm)), 28, 2.5),
    `Y=${addrA.length ? Math.min(...addrA.map((w) => w.topMm)).toFixed(1) : '-'}`);

  // --- ケースB: 住所2あり → 2列 (x=89 / x=80.5)。住所1の列は上端基準
  // (top≈28mm)、住所2の列は下位置揃えでセル下端が下限キャップ 114.1mm に
  // 一致する (次版)。最長列 (住所1, 15字) はフィット範囲 (28〜114.1mm) に
  // 合わせてサイズが縮み、セル下端がちょうどキャップに一致するため、
  // 両列のインク下端はほぼ同じ位置になる
  const line1 = pages[1].filter((w) => w.cxMm > 85 && w.topMm > 25);
  const line2 = pages[1].filter((w) => w.cxMm > 70 && w.cxMm < 85 && w.topMm > 25);
  check('B 住所1列の中心X≈89mm', line1.length === 15 && line1.every((w) => near(w.cxMm, 89, 1.5)),
    `住所1 ${line1.length}字, X=${line1[0]?.cxMm.toFixed(1)}`);
  check('B 住所2列の中心X≈80.5mm', line2.length === 14 && line2.every((w) => near(w.cxMm, 80.5, 1.5)),
    `住所2 ${line2.length}字, X=${line2[0]?.cxMm.toFixed(1)}`);
  const line1Top = line1.length ? Math.min(...line1.map((w) => w.topMm)) : NaN;
  const line2Top = line2.length ? Math.min(...line2.map((w) => w.topMm)) : NaN;
  check('B 住所1列の上端≈28mm (上端基準の標準位置)',
    near(line1Top, 28, 2.5),
    `上端=${Number.isNaN(line1Top) ? '-' : line1Top.toFixed(1)}mm`);
  check('B 住所2列の上端は住所1列より下 (下位置揃えのため上揃えではない)',
    line2Top - line1Top >= 3.0 && line2Top - line1Top <= 8.0,
    `上端=${Number.isNaN(line2Top) ? '-' : line2Top.toFixed(1)}mm, 住所1列との差=${(line2Top - line1Top).toFixed(2)}mm (14字 vs 15字 × ピッチ約5.74mm)`);
  const line1Bottom = line1.length ? Math.max(...line1.map((w) => w.bottomMm)) : NaN;
  const line2Bottom = line2.length ? Math.max(...line2.map((w) => w.bottomMm)) : NaN;
  // セル下端のキャップ 114.1mm + インク分 (実測 +0.72mm) までを許容する
  check(`B 住所1列の下端が下限キャップ ${ADDRESS_BOTTOM_CAP_MM}mm を超えない`,
    line1Bottom <= ADDRESS_BOTTOM_CAP_MM + 1.6,
    `下端=${Number.isNaN(line1Bottom) ? '-' : line1Bottom.toFixed(2)}mm`);
  check(`B 住所2列の下端が下限キャップ ${ADDRESS_BOTTOM_CAP_MM}mm に一致する (下位置揃え)`,
    line2Bottom >= ADDRESS_BOTTOM_CAP_MM - 0.3 && line2Bottom <= ADDRESS_BOTTOM_CAP_MM + 1.6,
    `下端=${Number.isNaN(line2Bottom) ? '-' : line2Bottom.toFixed(2)}mm (セル下端 114.1mm + インク分)`);
  check('B 住所2列の下端が住所1列とほぼ同じ位置 (両列ともキャップ到達)',
    Math.abs(line1Bottom - line2Bottom) <= 1.2,
    `差=${Math.abs(line1Bottom - line2Bottom).toFixed(2)}mm`);

  // --- ケースC: 短い住所 → 1列 (x=88)
  const single = pages[2].filter((w) => '東京都千代田区千代田一丨'.includes(w.text) && w.cxMm > 70);
  check('C 1列の中心X≈88mm', single.length === 13 && single.every((w) => near(w.cxMm, 88, 1.5)),
    `${single.length}字, X=${single[0]?.cxMm.toFixed(1)}`);

  // --- ケースD: 連名のスペース入り氏名は上揃え、通常の連名は名の位置
  // 列X: 先頭列 (青山＋春樹) ≈69 / 氏名入り連名 (青山夏子) ≈58.5 / 通常連名 (次郎) ≈48
  const dPage = pages[3];
  const surnameTop = dPage.find((w) => w.text === '青' && near(w.cxMm, 69, 2))?.topMm;
  const fullTop = dPage.find((w) => w.text === '青' && near(w.cxMm, 58.5, 2))?.topMm;
  const normalTop = dPage.find((w) => w.text === '次' && near(w.cxMm, 48, 2))?.topMm;
  check('D 氏名入り連名の開始Yが先頭列の姓と一致 (上揃え)',
    surnameTop !== undefined && fullTop !== undefined && near(fullTop, surnameTop, 1.2),
    `姓Y=${surnameTop?.toFixed(1)} / 氏名入り連名Y=${fullTop?.toFixed(1)}`);
  check('D 通常連名の開始Yは名の位置 (姓より下)',
    surnameTop !== undefined && normalTop !== undefined && normalTop >= surnameTop + 8,
    `姓Y=${surnameTop?.toFixed(1)} / 通常連名Y=${normalTop?.toFixed(1)}`);
  const honors = dPage.filter((w) => w.text === '様');
  check('D 敬称は全列で同じ開始Yに揃う',
    honors.length === 3 && Math.max(...honors.map((w) => w.topMm)) - Math.min(...honors.map((w) => w.topMm)) <= 0.8,
    `敬称${honors.length}件, Y=${honors.map((w) => w.topMm.toFixed(1)).join('/')}`);

  // --- 差出人郵便番号: 〒表記が差出人ブロックの上部に出て、旧枠位置には何も出ない
  // pdftotext は「〒160-0023」を1語または複数語に分割しうるため、〒を含む語を探す
  const markWords = pages[0].filter((w) => w.text.includes('〒'));
  const markTop = markWords.length ? Math.min(...markWords.map((w) => w.topMm)) : NaN;
  const markLeftEdge = markWords.length ? Math.min(...markWords.map((w) => w.leftMm)) : NaN;
  check('差出人 〒表記が差出人ブロックの上部 (住所top 62mm より上) にある',
    markWords.length > 0 && markTop < 62 && markTop > 40,
    `〒含む語=${markWords.length}件, top=${Number.isNaN(markTop) ? '-' : markTop.toFixed(1)}mm`);
  check('差出人 〒表記の左端が用紙左端から 12.0mm に固定される (次版、右端揃えは廃止)',
    markWords.length > 0 && near(markLeftEdge, 12.0, 1.0),
    `左端=${Number.isNaN(markLeftEdge) ? '-' : markLeftEdge.toFixed(2)}mm (インク左端、ベアリング差を許容)`);
  // --- 差出人氏名: 主列 (姓「差出」の列) の左端が〒表記の左端に揃う (次版)
  // 住所2列にも「差」があるため、主列の列範囲 (中心X ≈ 14.3mm) で絞る
  const markLeft = markWords.length ? Math.min(...markWords.map((w) => w.leftMm)) : NaN;
  const senderSurname = pages[0].find((w) => w.text === '差' && w.topMm > 60 && w.cxMm < 18);
  check('差出人 氏名主列の左端が〒表記の左端に揃う',
    senderSurname !== undefined && !Number.isNaN(markLeft) && Math.abs(senderSurname.leftMm - markLeft) <= 1.0,
    `氏名左端=${senderSurname?.leftMm.toFixed(2)}mm / 〒左端=${Number.isNaN(markLeft) ? '-' : markLeft.toFixed(2)}mm (インク左端同士、ベアリング差を許容)`);
  // --- 差出人氏名の縦センタリング (次版): 差出 太郎の主列 (中心X ≈
  // 12.0 + 4.6/2 = 14.3mm) は、セル上端 74.8mm 〜 セル下端 98.6mm で
  // 区間 (59.35〜114.1mm) の中央 86.7mm に一致する。旧仕様では
  // 上端 66.0mm 固定だった
  const sNameCol = pages[0].filter((w) => '差出太郎'.includes(w.text) && near(w.cxMm, 14.3, 1.5) && w.topMm > 55);
  const sNameTop = sNameCol.length ? Math.min(...sNameCol.map((w) => w.topMm)) : NaN;
  const sNameBottom = sNameCol.length ? Math.max(...sNameCol.map((w) => w.bottomMm)) : NaN;
  const sNameCenter = (sNameTop + sNameBottom) / 2;
  check('差出人 氏名主列の中心がセンタリング区間の中央 (86.7mm) に一致',
    sNameCol.length === 4 && near(sNameCenter, 86.7, 2.0),
    `氏名 ${sNameCol.length}字 上端=${Number.isNaN(sNameTop) ? '-' : sNameTop.toFixed(2)}mm / 下端=${Number.isNaN(sNameBottom) ? '-' : sNameBottom.toFixed(2)}mm / 中心=${Number.isNaN(sNameCenter) ? '-' : sNameCenter.toFixed(2)}mm (区間 59.35〜114.1mm、インクの中心で比較)`);
  check('差出人 氏名主列の上端は旧固定位置 (66mm) ではなくセンタリング後の位置 (≈74.8mm)',
    near(sNameTop, 74.8, 2.5),
    `上端=${Number.isNaN(sNameTop) ? '-' : sNameTop.toFixed(2)}mm (セル上端 74.8mm + インク分)`);
  const frameDigits = pages[0].filter((w) => /^[0-9]$/.test(w.text) && w.topMm > 110 && w.cxMm < 55);
  check('差出人 旧枠位置 (y>110mm) に郵便番号の数字が出ていない',
    frameDigits.length === 0, `数字=${frameDigits.length}件`);

  // --- 差出人: 住所1/住所2 の2列 (中心X ≈ 30mm / 24.4mm、v0.4.13で左寄せ)
  // 住所1列は「西新宿」のグリフ、住所2列は「ビル階」のグリフで代表させる
  const sLine1 = pages[0].filter((w) => '西新宿'.includes(w.text) && w.topMm > 55 && w.cxMm > 26);
  const sLine2 = pages[0].filter((w) => 'ビル階'.includes(w.text) && w.topMm > 55);
  check('差出人 住所1列の中心X≈30mm', sLine1.length > 0 && sLine1.every((w) => near(w.cxMm, 30, 1.5)),
    `住所1 ${sLine1.length}字, X=${sLine1[0]?.cxMm.toFixed(1)}`);
  check('差出人 住所2列の中心X≈24.4mm', sLine2.length === 3 && sLine2.every((w) => near(w.cxMm, 24.4, 1.5)),
    `住所2 ${sLine2.length}字, X=${sLine2[0]?.cxMm.toFixed(1)}`);
  // --- 差出人住所2の下位置揃え: 列全体 (〒表記の断片を除く) で下端を比べる。
  // 住所1 = 東京都新宿区西新宿2-8-1 (14ユニット)、住所2 = 差出ビル3階
  // (6ユニット) なので、上端は (14-6) × ピッチ 3.564mm ≈ 28.5mm 下がり、
  // セル下端 (≒インク下端) は一致する
  const sAddr1 = pages[0].filter((w) => !/[0-9〒-]/.test(w.text) && near(w.cxMm, 30, 1.5) && w.topMm > 55);
  const sAddr2 = pages[0].filter((w) => !/[0-9〒-]/.test(w.text) && near(w.cxMm, 24.4, 1.5) && w.topMm > 55);
  const sAddr1Bottom = sAddr1.length ? Math.max(...sAddr1.map((w) => w.bottomMm)) : NaN;
  const sAddr2Bottom = sAddr2.length ? Math.max(...sAddr2.map((w) => w.bottomMm)) : NaN;
  check('差出人 住所2列の下端が住所1列の下端に一致 (下位置揃え)',
    sAddr1.length >= 12 && sAddr2.length === 6 && Math.abs(sAddr1Bottom - sAddr2Bottom) <= 1.2,
    `住所1 ${sAddr1.length}字 下端=${Number.isNaN(sAddr1Bottom) ? '-' : sAddr1Bottom.toFixed(2)}mm / 住所2 ${sAddr2.length}字 下端=${Number.isNaN(sAddr2Bottom) ? '-' : sAddr2Bottom.toFixed(2)}mm`);
  const sAddr1Top = sAddr1.length ? Math.min(...sAddr1.map((w) => w.topMm)) : NaN;
  const sAddr2Top = sAddr2.length ? Math.min(...sAddr2.map((w) => w.topMm)) : NaN;
  check('差出人 住所2列の上端は住所1列より下 (下揃えの結果、上揃えではない)',
    !Number.isNaN(sAddr1Top) && !Number.isNaN(sAddr2Top) && sAddr2Top - sAddr1Top >= 20,
    `住所1 上端=${Number.isNaN(sAddr1Top) ? '-' : sAddr1Top.toFixed(1)}mm / 住所2 上端=${Number.isNaN(sAddr2Top) ? '-' : sAddr2Top.toFixed(1)}mm (差 ≈28.5mm)`);

  // --- 差出人2名＋住所2あり: 字面間隔 4.0mm ルール (次版)。
  // 2名のサイズ = 4.6 × 16/18 = 4.09mm、中心ピッチ = 4.09 + 4.0 = 8.09mm。
  // 住所2列 (中心 24.4mm) の左端 22.75mm から 4.0mm 空けて主列の右端が
  // 18.75mm (主列中心 16.71mm)、名2列の中心は 8.62mm になる
  const settings2 = structuredClone(defaultSettings);
  settings2.sender = {
    name: '丸々 太郎 花子', address: '東京都練馬区小竹向原1-2-3', address2: 'XXマンション101',
    postalCode: '1760003', showName: true, showAddress: true, showPostal: true,
  };
  const bytes2 = await generateAddressPdf([cases[0]], settings2, readFileSync(fontPath()));
  writeFileSync('/tmp/verify-address-sender2.pdf', bytes2);
  const p2 = words('/tmp/verify-address-sender2.pdf')[0];
  const s2Addr2 = p2.filter((w) => !/[0-9〒-]/.test(w.text) && near(w.cxMm, 24.4, 1.5) && w.topMm > 55);
  const s2Addr2Left = s2Addr2.length ? Math.min(...s2Addr2.map((w) => w.leftMm)) : NaN;
  const s2Main = p2.filter((w) => '太郎'.includes(w.text) && near(w.cxMm, 16.71, 1.5));
  const s2MainRight = s2Main.length ? Math.max(...s2Main.map((w) => w.rightMm)) : NaN;
  const s2MainLeft = s2Main.length ? Math.min(...s2Main.map((w) => w.leftMm)) : NaN;
  check('差出人2名 住所2列の左端≈22.75mm (中心 24.4mm − 3.3/2)',
    s2Addr2.length >= 8 && near(s2Addr2Left, 22.75, 1.0),
    `住所2 ${s2Addr2.length}字 左端=${Number.isNaN(s2Addr2Left) ? '-' : s2Addr2Left.toFixed(2)}mm (インク左端)`);
  check('差出人2名 住所2と氏名主列の字面間隔≈4.0mm (〒左端揃えより優先)',
    !Number.isNaN(s2Addr2Left) && !Number.isNaN(s2MainRight) && near(s2Addr2Left - s2MainRight, 4.0, 1.0),
    `間隔=${Number.isNaN(s2Addr2Left - s2MainRight) ? '-' : (s2Addr2Left - s2MainRight).toFixed(2)}mm`);
  check('差出人2名 氏名主列の左端は 12.0mm ではない (右寄せされている)',
    !Number.isNaN(s2MainLeft) && s2MainLeft > 13.5,
    `主列左端=${Number.isNaN(s2MainLeft) ? '-' : s2MainLeft.toFixed(2)}mm (セル計算 ≈14.66mm)`);
  const s2Sub = p2.filter((w) => '花子'.includes(w.text) && near(w.cxMm, 8.62, 1.5));
  const s2SubRight = s2Sub.length ? Math.max(...s2Sub.map((w) => w.rightMm)) : NaN;
  check('差出人2名 氏名の列同士の字面間隔≈4.0mm',
    s2Sub.length === 2 && !Number.isNaN(s2MainLeft) && near(s2MainLeft - s2SubRight, 4.0, 1.0),
    `間隔=${Number.isNaN(s2MainLeft - s2SubRight) ? '-' : (s2MainLeft - s2SubRight).toFixed(2)}mm`);
  const s2Mark = p2.filter((w) => w.text.includes('〒'));
  const s2MarkLeft = s2Mark.length ? Math.min(...s2Mark.map((w) => w.leftMm)) : NaN;
  check('差出人2名 〒表記は左端 12.0mm のまま動かない',
    s2Mark.length > 0 && near(s2MarkLeft, 12.0, 1.0),
    `〒左端=${Number.isNaN(s2MarkLeft) ? '-' : s2MarkLeft.toFixed(2)}mm`);

  // --- 差出人3名・4名＋住所なし: 仮想の住所1列右端 31.65mm に主列右端を
  // 揃え、左へ「サイズ + 4.0mm」ずつ展開する。4名倍率 13.5/18 は暫定値。
  const noAddrCases = [
    {
      count: 3, name: '丸々 太郎 花子 次郎',
      centers: [29.80, 22.09, 14.39], chars: ['太', '花', '次'],
      expectedLefts: [27.94, 20.24, 12.53],
    },
    {
      count: 4, name: '丸々 太郎 花子 次郎 三郎',
      centers: [29.93, 22.48, 15.03, 7.58], chars: ['太', '花', '次', '三'],
      expectedLefts: [28.20, 20.75, 13.30, 5.85],
    },
  ];
  for (const c of noAddrCases) {
    const noAddrSettings = structuredClone(defaultSettings);
    noAddrSettings.sender = {
      name: c.name, address: '', postalCode: '1760003',
      showName: true, showAddress: true, showPostal: true,
    };
    const noAddrPath = `/tmp/verify-address-sender${c.count}-noaddr.pdf`;
    const noAddrBytes = await generateAddressPdf([cases[0]], noAddrSettings, readFileSync(fontPath()));
    writeFileSync(noAddrPath, noAddrBytes);
    const noAddrPage = words(noAddrPath)[0];
    const cols = c.chars.map((char, i) => noAddrPage.find(
      (w) => w.text === char && near(w.cxMm, c.centers[i], 1.0),
    ));
    check(`差出人${c.count}名 住所なし時の各列左端が設計値に一致`,
      cols.every((w, i) => w !== undefined && near(w.leftMm, c.expectedLefts[i], 0.8)),
      cols.map((w) => w?.leftMm.toFixed(2) ?? '-').join(' / ') + 'mm');
    const gaps = cols.slice(0, -1).map((w, i) =>
      w && cols[i + 1] ? w.leftMm - cols[i + 1]!.rightMm : NaN);
    check(`差出人${c.count}名 住所なし時の列間字面間隔≈4.0mm`,
      gaps.every((gap) => near(gap, 4.0, 0.8)),
      gaps.map((gap) => Number.isNaN(gap) ? '-' : gap.toFixed(2)).join(' / ') + 'mm');
    const leftmost = cols.at(-1)?.leftMm ?? NaN;
    check(`差出人${c.count}名 住所なし時の最左列が用紙左端を割り込まない`,
      !Number.isNaN(leftmost) && leftmost >= 0,
      `最左列左端=${Number.isNaN(leftmost) ? '-' : leftmost.toFixed(2)}mm`);
  }

  console.log(failures === 0 ? 'OK: 住所・宛名の描画位置検証に成功' : `NG: ${failures}件の不一致`);
  if (failures) process.exit(1);
}

await main();

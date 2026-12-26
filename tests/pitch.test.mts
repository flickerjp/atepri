// v0.4.10 / v0.4.12 の検証:
// - 宛名ピッチを 1.15 → 1.05 に詰めたこと (v0.4.10)
// - v0.4.12: ピッチを人数別にし (4名はベタ組み 1.0)、連名時の氏名サイズ
//   下限を 14pt 相当に引き上げ、連名時は住所を 0.92 倍に縮小すること
// - 次版: 連名時の住所縮小率を 0.92 → 0.85 → 0.7 倍に変更 (Tone決定)
// - フィット計算がピッチと連動し、フィットが効くケースではサイズが大きくなること
// - 差出人郵便番号が〒表記に固定され、差出人ブロックの上部に出ること
// 描画系は pdftotext -bbox のグリフ位置で測る。フォントTTFと pdftotext が
// 用意できない環境ではスキップする (tests/honorific.test.mts と同じ方式)。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { generateAddressPdf } from '../src/pdf';
import { RECIPIENT_BLOCK, SENDER_BLOCK, namePitchRatioFor } from '../src/layout';
import { defaultSettings } from '../src/types';
import type { AppSettings, Recipient } from '../src/types';

const MMPT = 72 / 25.4;

function prepareFont(): string | undefined {
  const cand = process.env.FONT_PATH ?? '/tmp/ShipporiMincho-Regular.ttf';
  if (existsSync(cand)) return cand;
  try {
    execFileSync('curl', ['-fsSL', '-o', cand,
      'https://github.com/google/fonts/raw/main/ofl/shipporimincho/ShipporiMincho-Regular.ttf']);
    return cand;
  } catch {
    return undefined;
  }
}

function hasPdftotext(): boolean {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

const fontPath = prepareFont();
const ready = fontPath !== undefined && hasPdftotext();
const skipReason = !ready && 'フォントTTFまたは pdftotext が用意できないためスキップ';

interface Word { text: string; cx: number; left: number; right: number; top: number; bottom: number }
function pageWords(pdfPath: string, pageIdx: number): Word[] {
  const out = execFileSync('pdftotext', ['-bbox', pdfPath, '-'], { encoding: 'utf-8' });
  const page = out.split('<page').slice(1)[pageIdx] ?? '';
  const ws: Word[] = [];
  const re = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]+)<\/word>/g;
  for (const m of page.matchAll(re)) {
    ws.push({
      text: m[5],
      cx: ((Number(m[1]) + Number(m[3])) / 2) / MMPT,
      left: Number(m[1]) / MMPT,
      right: Number(m[3]) / MMPT,
      top: Number(m[2]) / MMPT,
      bottom: Number(m[4]) / MMPT,
    });
  }
  return ws;
}

const senderSettings = (): AppSettings => {
  const s = structuredClone(defaultSettings);
  s.sender = {
    name: '差出 太郎', address: '東京都新宿区西新宿2-8-1',
    postalCode: '1600023', showName: true, showAddress: true, showPostal: true,
  };
  return s;
};

const id2: Recipient = {
  id: '2', postalCode: '1500002',
  address: '東京都渋谷区恵比寿南1-2-3', address2: 'サンプルマンション101号室',
  surname: '白鳥', name: '健一', honorific: '様',
  jointNames: [
    { name: '美咲', honorific: '様' },
    { name: '蓮', honorific: '様' },
    { name: '葵', honorific: '様' },
  ],
  sendFlag: 'send',
};

describe('宛名ピッチ・連名バランス (v0.4.10 / v0.4.12)', () => {
  it('ピッチ係数は人数別 (1名 1.05 → 4名 1.0)', () => {
    assert.equal(RECIPIENT_BLOCK.namePitchRatio, 1.05);
    assert.deepEqual(
      [1, 2, 3, 4].map((n) => namePitchRatioFor(n)),
      [1.05, 1.05, 1.02, 1.0],
    );
    assert.equal(namePitchRatioFor(5), 1.0); // 4名超は4名扱い
  });

  it('連名時の下限・住所縮小率の定数', () => {
    assert.equal(RECIPIENT_BLOCK.nameMinSizeJointMm, 4.94); // 14pt 相当
    assert.ok(RECIPIENT_BLOCK.nameMinSizeJointMm > RECIPIENT_BLOCK.nameMinSizeMm);
    assert.equal(RECIPIENT_BLOCK.addressJointScale, 0.7); // 次版で 0.92 → 0.85 → 0.7
  });

  it('列間隔は2名から段階的に詰める (4名 = 7.0mm、次版)', () => {
    // 2名 11.5 → 3名 9.25 → 4名 7.0 と -2.25mm ずつ等間隔 (Tone決定。
    // 4名 6.0 / 3名 8.75 は確認用モック段階の値で、版数化前に再変更した)
    assert.deepEqual([...RECIPIENT_BLOCK.nameSpacingMm], [11.5, 11.5, 9.25, 7.0]);
    assert.equal(RECIPIENT_BLOCK.nameAddressMinGapMm, 6.0);
  });

  it('4人連名 (ID2相当) で氏名サイズが確保され、ピッチ比率は 1.0', { skip: skipReason }, async () => {
    const bytes = await generateAddressPdf([id2], senderSettings(), readFileSync(fontPath!));
    writeFileSync('/tmp/pitch-id2.pdf', bytes);
    const words = pageWords('/tmp/pitch-id2.pdf', 0);
    // 次版: 列間隔 7.0mm でもブロックは細く、住所との間隔確保の左寄せが
    // 不要なため中心は 58.5mm のまま。先頭列の中心Xは
    // 58.5 + 1.5 × 7.0 = 69.0mm (v0.4.13 の 8.5mm 時代は約69.5mm)
    const col = words.filter((w) => Math.abs(w.cx - 69.0) < 2 && w.top > 25)
      .sort((a, b) => a.top - b.top);
    const shiro = col.find((w) => w.text === '白');
    const tori = col.find((w) => w.text === '鳥');
    assert.ok(shiro && tori, '姓グリフが見つからない');
    const pitch = tori.top - shiro.top;
    // v0.4.12: サイズは連名下限 4.94mm (14pt)、ピッチ比率は4名で 1.0。
    // ピッチ = 4.94 × 1.0 = 4.94mm (v0.4.10 では サイズ 4.23mm・ピッチ 4.44mm)
    assert.ok(Math.abs(pitch - 4.94) < 0.2, `ピッチ=${pitch.toFixed(2)}mm (期待 ≈4.94)`);
    const impliedSize = pitch / namePitchRatioFor(4);
    assert.ok(impliedSize >= RECIPIENT_BLOCK.nameMinSizeJointMm - 0.1,
      `割戻しサイズ=${impliedSize.toFixed(2)}mm (連名下限 ${RECIPIENT_BLOCK.nameMinSizeJointMm}mm 以上)`);
    assert.ok(impliedSize > 4.6, `割戻しサイズ=${impliedSize.toFixed(2)}mm (v0.4.10 の 4.23mm より大きい)`);
  });

  it('4人連名+2列住所で氏名ブロックが詰まり、住所との間隔が確保される (次版: 列間隔7.0mm)', { skip: skipReason }, async () => {
    const bytes = await generateAddressPdf([id2], senderSettings(), readFileSync(fontPath!));
    writeFileSync('/tmp/pitch-id2-gap.pdf', bytes);
    const words = pageWords('/tmp/pitch-id2-gap.pdf', 0);
    // 氏名ブロック: 宛名領域 (x 40〜76mm) のグリフ群。住所2列目は x≈80.5mm
    const nameWords = words.filter((w) => w.top > 25 && w.cx > 40 && w.cx < 76);
    const addr2 = words.filter((w) => Math.abs(w.cx - 80.5) < 2 && w.top > 25);
    assert.ok(nameWords.length >= 10 && addr2.length >= 5, 'グリフが不足');
    const nameLeft = Math.min(...nameWords.map((w) => w.left));
    const nameRight = Math.max(...nameWords.map((w) => w.right));
    const addrLeft = Math.min(...addr2.map((w) => w.left));
    const blockWidth = nameRight - nameLeft;
    // 列間隔 7.0mm でブロック幅は 3 × 7.0 + 4.94 (セル計算) = 25.9mm に
    // 詰まる (v0.4.13 の 8.5mm 時代は 30.4mm)。中心は 58.5mm のまま
    assert.ok(blockWidth < 28 && blockWidth > 22,
      `氏名ブロック幅=${blockWidth.toFixed(2)}mm (期待 ≈25.9、旧 ≈30.4)`);
    // 住所左端との間隔: セル計算では 78.59 - (58.5 + 10.5 + 2.47) ≈ 7.1mm で、
    // 最小間隔 6.0mm を左寄せなしで確保できる (インク実測では前後する)
    const gap = addrLeft - nameRight;
    assert.ok(gap >= 6.0 && gap <= 11,
      `住所との間隔=${gap.toFixed(2)}mm (設計 6.0mm 以上、セル計算 ≈7.1)`);
  });

  it('連名がある宛先では住所が 0.7 倍に縮小される', { skip: skipReason }, async () => {
    // v0.4.14: 下限キャップが 114.1mm になり、ID2 の住所 (最長15字) では
    // フィット (86.1mm 範囲) が公称サイズより先に効いてしまう。そのため
    // ここではフィットが効かない長さの2列住所で公称サイズ同士の比を見る
    const base: Recipient = {
      ...id2, id: '2j',
      address: '東京都渋谷区恵比寿南1-2', address2: 'サンプルマンション101',
    };
    const solo: Recipient = { ...base, id: '2s', jointNames: [] };
    const pitchOf = async (r: Recipient, path: string) => {
      const bytes = await generateAddressPdf([r], senderSettings(), readFileSync(fontPath!));
      writeFileSync(path, bytes);
      const words = pageWords(path, 0);
      const addr = words.filter((w) => Math.abs(w.cx - 89) < 2 && w.top > 25)
        .sort((a, b) => a.top - b.top);
      assert.ok(addr.length >= 2, '住所グリフが不足');
      return addr[1].top - addr[0].top;
    };
    const withJoint = await pitchOf(base, '/tmp/pitch-addr-joint.pdf');
    const withoutJoint = await pitchOf(solo, '/tmp/pitch-addr-solo.pdf');
    // 住所ピッチ = サイズ × 1.12。連名あり 3.83×1.12 ≈ 4.29mm / なし 5.47×1.12 ≈ 6.13mm
    assert.ok(Math.abs(withJoint - 4.29) < 0.2, `連名あり住所ピッチ=${withJoint.toFixed(2)}mm (期待 ≈4.29)`);
    assert.ok(Math.abs(withoutJoint - 6.13) < 0.2, `連名なし住所ピッチ=${withoutJoint.toFixed(2)}mm (期待 ≈6.13)`);
    assert.ok(Math.abs(withJoint / withoutJoint - 0.7) < 0.03,
      `住所サイズ比=${(withJoint / withoutJoint).toFixed(3)} (期待 ≈0.7)`);
  });

  it('住所2の列は下位置揃え (下端 = 下限キャップ 114.1mm)、住所1は上端基準 (次版)', { skip: skipReason }, async () => {
    const bytes = await generateAddressPdf([id2], senderSettings(), readFileSync(fontPath!));
    writeFileSync('/tmp/pitch-addr2-bottom.pdf', bytes);
    const words = pageWords('/tmp/pitch-addr2-bottom.pdf', 0);
    const col1 = words.filter((w) => Math.abs(w.cx - 89) < 2 && w.top > 25).sort((a, b) => a.top - b.top);
    const col2 = words.filter((w) => Math.abs(w.cx - 80.5) < 2 && w.top > 25).sort((a, b) => a.top - b.top);
    assert.ok(col1.length === 15 && col2.length === 14, `住所グリフ数 1列=${col1.length} / 2列=${col2.length}`);
    // 住所1: 上端基準 (先頭グリフ上端 ≈ 28mm、インク分で少し上に出る)
    assert.ok(Math.abs(col1[0].top - 28) < 2.5, `住所1 上端=${col1[0].top.toFixed(1)}mm (期待 ≈28)`);
    // 住所2: セル下端 = 114.1mm に揃う (インク下端はセル下端 + 約0.7mm)
    const col2Bottom = Math.max(...col2.map((w) => w.bottom));
    assert.ok(col2Bottom > 114.1 && col2Bottom < 116.0,
      `住所2 インク下端=${col2Bottom.toFixed(2)}mm (セル下端 114.1mm + インク分)`);
    // 住所1の下端はキャップより上 (セル下端 ≈106.1mm) で、住所2より短い
    const col1Bottom = Math.max(...col1.map((w) => w.bottom));
    assert.ok(col1Bottom < col2Bottom - 5,
      `住所1 インク下端=${col1Bottom.toFixed(2)}mm < 住所2 ${col2Bottom.toFixed(2)}mm`);
    // 住所2の上端は下位置揃えの結果として 28mm より下がる (セル上端 ≈41.2mm)
    assert.ok(col2[0].top > 35, `住所2 上端=${col2[0].top.toFixed(1)}mm (下位置揃えで 28mm より下)`);
  });

  it('フィットが効くケースではピッチを詰めた分だけサイズが大きくなる', { skip: skipReason }, async () => {
    const overrideCase: Recipient = {
      id: 'ov', postalCode: '1000001', address: '東京都千代田区千代田1-1',
      surname: '', name: '', honorific: '様', jointNames: [], sendFlag: 'send',
      overrideName: 'あいうえおかきくけこさしすせそたと\nたちつてとなにぬねのはひふへほまみ',
    };
    const bytes = await generateAddressPdf([overrideCase], senderSettings(), readFileSync(fontPath!));
    writeFileSync('/tmp/pitch-override.pdf', bytes);
    const words = pageWords('/tmp/pitch-override.pdf', 0);
    const col = words.filter((w) => w.top > 25 && w.cx > 60 && w.cx < 68)
      .sort((a, b) => a.top - b.top);
    assert.ok(col.length >= 10, `上書き列のグリフが不足 (${col.length}件)`);
    const pitch = (col[col.length - 1].top - col[0].top) / (col.length - 1);
    const impliedSize = pitch / namePitchRatioFor(2); // 上書き2列 → 2名相当のピッチ
    // 変更前: フィットで 4.24mm まで縮小 (ピッチ 4.88mm)。
    // 変更後: フィット上限が上がり、人数別サイズ 4.54mm まで大きくなる (ピッチ ≈4.77mm)
    assert.ok(impliedSize > 4.5, `割戻しサイズ=${impliedSize.toFixed(2)}mm (期待 >4.5、変更前は≈4.24)`);
    assert.ok(Math.abs(pitch - 4.77) < 0.2, `ピッチ=${pitch.toFixed(2)}mm (期待 ≈4.77)`);
  });
});

describe('差出人郵便番号 (v0.4.10: 〒表記のみ / v0.4.12: 表記固定)', () => {
  it('〒表記が差出人ブロックの上部に出て、旧枠位置に数字が出ない', { skip: skipReason }, async () => {
    const bytes = await generateAddressPdf([id2], senderSettings(), readFileSync(fontPath!));
    writeFileSync('/tmp/sender-postal-text.pdf', bytes);
    const words = pageWords('/tmp/sender-postal-text.pdf', 0);
    const mark = words.filter((w) => w.text.includes('〒'));
    assert.ok(mark.length > 0, '〒を含むグリフが見つからない');
    assert.ok(Math.min(...mark.map((w) => w.top)) < 62, '〒表記が差出人住所 (top 62mm) より上にあること');
    const frameDigits = words.filter((w) => /^[0-9]$/.test(w.text) && w.top > 110 && w.cx < 55);
    assert.equal(frameDigits.length, 0, '旧枠位置に数字が出ていないこと');
  });

  it('表示選択で郵便番号を出さない (showPostal=false) と〒表記も出ない', { skip: skipReason }, async () => {
    const settings = senderSettings();
    settings.sender.showPostal = false;
    const bytes = await generateAddressPdf([id2], settings, readFileSync(fontPath!));
    writeFileSync('/tmp/sender-postal-hidden.pdf', bytes);
    const words = pageWords('/tmp/sender-postal-hidden.pdf', 0);
    assert.equal(words.filter((w) => w.text.includes('〒')).length, 0);
  });

  it('差出人氏名の左端が〒表記の左端に揃う (次版)。〒非表示でも位置は変わらない', { skip: skipReason }, async () => {
    const bytes = await generateAddressPdf([id2], senderSettings(), readFileSync(fontPath!));
    writeFileSync('/tmp/sender-name-align.pdf', bytes);
    const words = pageWords('/tmp/sender-name-align.pdf', 0);
    const mark = words.filter((w) => w.text.includes('〒'));
    assert.ok(mark.length > 0, '〒を含むグリフが見つからない');
    const postalLeft = Math.min(...mark.map((w) => w.left));
    // 次版: 〒左端は用紙左端から 12.0mm に固定 (右端 30mm 揃えは廃止)。
    // インク左端はベアリング分だけ内側に出るため 1.0mm の許容を見る
    assert.ok(Math.abs(postalLeft - 12.0) < 1.0,
      `〒左端=${postalLeft.toFixed(2)}mm (期待 ≈12.0)`);
    // 差出人氏名の主列 (姓「差出」の先頭グリフ)。宛先側に「差」は出ない
    const sa = words.find((w) => w.text === '差' && w.top > 60);
    assert.ok(sa, '差出人氏名のグリフが見つからない');
    // レイアウト上の左端は一致する設計。インク左端同士の差 (ベアリング差) を許容する
    assert.ok(Math.abs(sa.left - postalLeft) < 1.0,
      `氏名左端=${sa.left.toFixed(2)}mm / 〒左端=${postalLeft.toFixed(2)}mm`);

    const hidden = senderSettings();
    hidden.sender.showPostal = false;
    const bytes2 = await generateAddressPdf([id2], hidden, readFileSync(fontPath!));
    writeFileSync('/tmp/sender-name-align-hidden.pdf', bytes2);
    const words2 = pageWords('/tmp/sender-name-align-hidden.pdf', 0);
    const sa2 = words2.find((w) => w.text === '差' && w.top > 60);
    assert.ok(sa2, '〒非表示時の差出人氏名グリフが見つからない');
    assert.ok(Math.abs(sa2.left - sa.left) < 0.3,
      `〒非表示時の氏名左端=${sa2.left.toFixed(2)}mm (表示時 ${sa.left.toFixed(2)}mm と一致)`);
  });

  it('差出人氏名は〒下端〜印刷下端の区間の中央にセンタリングされる (次版)', { skip: skipReason }, async () => {
    const bytes = await generateAddressPdf([id2], senderSettings(), readFileSync(fontPath!));
    writeFileSync('/tmp/sender-name-center.pdf', bytes);
    const words = pageWords('/tmp/sender-name-center.pdf', 0);
    // 差出 太郎: 主列 (差出＋太郎) の中心X ≈ 〒左端 12.0 + サイズ 4.6/2 = 14.3mm
    const col = words.filter((w) => '差出太郎'.includes(w.text) && Math.abs(w.cx - 14.3) < 1.5);
    assert.equal(col.length, 4, `主列のグリフは4字 (実測 ${col.length}件)`);
    const inkTop = Math.min(...col.map((w) => w.top));
    const inkBottom = Math.max(...col.map((w) => w.bottom));
    const inkCenter = (inkTop + inkBottom) / 2;
    // セル計算: 主列の高さ = (姓2 + 0.5 + 名2) × ピッチ 5.29 = 23.8mm。
    // 区間 59.35〜114.1mm (中央 86.7mm) の中央に置くためセル上端は
    // 74.8mm (旧仕様の上端固定 66.0mm から下がる)。インクの中心も
    // 区間中央とほぼ一致する (インクのはみ出し分の差を許容)
    assert.ok(Math.abs(inkCenter - 86.7) < 1.5,
      `氏名列の中心=${inkCenter.toFixed(2)}mm (期待 ≈86.7mm = 区間中央)`);
    assert.ok(Math.abs(inkTop - 74.8) < 2.0,
      `氏名列の上端=${inkTop.toFixed(2)}mm (期待 ≈74.8mm、旧固定 66.0mm ではない)`);
    assert.ok(inkBottom < 114.1, `氏名列の下端=${inkBottom.toFixed(2)}mm は印刷下端以内`);
  });

  it('差出人氏名が連名でも主列の高さでセンタリングし、名2の列は相対配置を維持する (次版)', { skip: skipReason }, async () => {
    const settings = senderSettings();
    settings.sender.name = '差出 太郎 次郎'; // 名2あり: 人数別倍率 16/18 が掛かる
    const bytes = await generateAddressPdf([id2], settings, readFileSync(fontPath!));
    writeFileSync('/tmp/sender-name-center-joint.pdf', bytes);
    const words = pageWords('/tmp/sender-name-center-joint.pdf', 0);
    // サイズ = 4.6 × 16/18 = 4.09mm。主列の中心X ≈ 12.0 + 4.09/2 = 14.0mm、
    // 名2の列は主列から 8.0mm 左 (中心X ≈ 6.0mm)
    const main = words.filter((w) => '差出太郎'.includes(w.text) && Math.abs(w.cx - 14.0) < 1.5);
    assert.equal(main.length, 4, `主列のグリフは4字 (実測 ${main.length}件)`);
    const inkCenter = (Math.min(...main.map((w) => w.top)) + Math.max(...main.map((w) => w.bottom))) / 2;
    // 主列の高さ = 4.5ユニット × ピッチ 4.70 = 21.2mm でセンタリング
    // (セル上端 76.1mm)。中心は人数が変わっても区間中央 86.7mm
    assert.ok(Math.abs(inkCenter - 86.7) < 1.5,
      `主列の中心=${inkCenter.toFixed(2)}mm (期待 ≈86.7mm = 区間中央)`);
    // 名2の列 (次郎) の開始位置は主列の名 (太郎) と同じ (相対配置の維持)
    const mainGivenTop = Math.min(...main.filter((w) => '太郎'.includes(w.text)).map((w) => w.top));
    const ji = words.find((w) => w.text === '次' && Math.abs(w.cx - 6.0) < 1.5);
    assert.ok(ji, '名2の列のグリフが見つからない');
    assert.ok(Math.abs(ji.top - mainGivenTop) < 0.8,
      `名2の開始Y=${ji.top.toFixed(2)}mm / 主列の名の開始Y=${mainGivenTop.toFixed(2)}mm (一致)`);
  });

  it('差出人氏名が長く区間に収まらない場合は上端を区間上端に合わせる (次版)', { skip: skipReason }, async () => {
    const settings = senderSettings();
    settings.sender.name = '差出人氏名 太郎花子次郎'; // 主列 11.5ユニット × 5.29 = 60.8mm > 区間 54.75mm
    const bytes = await generateAddressPdf([id2], settings, readFileSync(fontPath!));
    writeFileSync('/tmp/sender-name-center-overflow.pdf', bytes);
    const words = pageWords('/tmp/sender-name-center-overflow.pdf', 0);
    const col = words.filter((w) => '差出人氏名太'.includes(w.text) && Math.abs(w.cx - 14.3) < 1.5 && w.top > 55);
    const inkTop = Math.min(...col.map((w) => w.top));
    // 縮小はせず上端 = 区間上端 59.35mm (インク上端はベアリング分だけ下)
    assert.ok(inkTop > 58 && inkTop < 62,
      `氏名列の上端=${inkTop.toFixed(2)}mm (期待 ≈59.9mm = 区間上端 59.35mm + インク分)`);
  });

  it('差出人氏名の間隔は字面間隔 4.0mm の定数 (次版)', () => {
    assert.equal(SENDER_BLOCK.nameColumnGapMm, 4.0); // 列同士の字面間隔
    assert.equal(SENDER_BLOCK.nameAddressGapMm, 4.0); // 住所2と主列の字面間隔
    assert.deepEqual([...SENDER_BLOCK.nameCountScale], [1, 16 / 18, 14.5 / 18, 13.5 / 18]);
  });

  it('住所なし時は住所領域まで使い、3名・4名でも列間4.0mmと用紙左端内を保つ (次版)', { skip: skipReason }, async () => {
    const recipient = { ...id2, jointNames: [] };
    const scenarios = [
      {
        count: 3,
        name: '丸々 太郎 花子 次郎',
        address: '表示しない住所', showAddress: false,
        centers: [29.80, 22.09, 14.39],
        chars: ['太', '花', '次'],
        expectedLefts: [27.94, 20.24, 12.53],
      },
      {
        count: 4,
        name: '丸々 太郎 花子 次郎 三郎',
        address: '', showAddress: true,
        centers: [29.93, 22.48, 15.03, 7.58],
        chars: ['太', '花', '次', '三'],
        expectedLefts: [28.20, 20.75, 13.30, 5.85],
      },
    ];

    for (const scenario of scenarios) {
      const settings = senderSettings();
      settings.sender = {
        name: scenario.name,
        address: scenario.address,
        postalCode: '1760003',
        showName: true,
        showAddress: scenario.showAddress,
        showPostal: true,
      };
      const path = `/tmp/sender-name-noaddr-${scenario.count}.pdf`;
      const bytes = await generateAddressPdf([recipient], settings, readFileSync(fontPath!));
      writeFileSync(path, bytes);
      const words = pageWords(path, 0);
      const columns = scenario.chars.map((char, i) => {
        const glyph = words.find((w) => w.text === char && Math.abs(w.cx - scenario.centers[i]) < 1.0);
        assert.ok(glyph, `${scenario.count}名: ${char}列のグリフが見つからない`);
        assert.ok(Math.abs(glyph.left - scenario.expectedLefts[i]) < 0.8,
          `${scenario.count}名 ${char}列の左端=${glyph.left.toFixed(2)}mm (期待 ≈${scenario.expectedLefts[i].toFixed(2)})`);
        return glyph;
      });
      for (let i = 0; i < columns.length - 1; i++) {
        const gap = columns[i].left - columns[i + 1].right;
        assert.ok(Math.abs(gap - SENDER_BLOCK.nameColumnGapMm) < 0.8,
          `${scenario.count}名 列${i + 1}-${i + 2}の字面間隔=${gap.toFixed(2)}mm (期待 ≈4.0)`);
      }
      const leftmost = columns.at(-1)!;
      assert.ok(leftmost.left >= 0,
        `${scenario.count}名 最左列の左端=${leftmost.left.toFixed(2)}mm (用紙左端0mm以上)`);
    }
  });

  it('差出人が2名で住所2があると、住所2との字面間隔 4.0mm が〒左端揃えに優先する (次版)', { skip: skipReason }, async () => {
    const settings = senderSettings();
    settings.sender = {
      name: '丸々 太郎 花子', address: '東京都練馬区小竹向原1-2-3', address2: 'XXマンション101',
      postalCode: '1760003', showName: true, showAddress: true, showPostal: true,
    };
    const bytes = await generateAddressPdf([id2], settings, readFileSync(fontPath!));
    writeFileSync('/tmp/sender-name-gap-addr2.pdf', bytes);
    const words = pageWords('/tmp/sender-name-gap-addr2.pdf', 0);
    // 2名のサイズ = 4.6 × 16/18 = 4.09mm、中心ピッチ = 4.09 + 4.0 = 8.09mm。
    // 住所2列 (中心 24.4mm) の左端 22.75mm から 4.0mm 空けて主列の右端が
    // 18.75mm、主列中心は 16.71mm、花子の列中心は 8.62mm になる
    const addr2 = words.filter((w) => !/[0-9〒-]/.test(w.text) && Math.abs(w.cx - 24.4) < 1.5 && w.top > 55);
    assert.ok(addr2.length >= 8, `住所2列のグリフが不足 (${addr2.length}件)`);
    const addr2Left = Math.min(...addr2.map((w) => w.left));
    const main = words.filter((w) => '太郎'.includes(w.text) && Math.abs(w.cx - 16.71) < 1.5);
    assert.equal(main.length, 2, `主列の名グリフは2字 (実測 ${main.length}件)`);
    const mainRight = Math.max(...main.map((w) => w.right));
    const mainLeft = Math.min(...main.map((w) => w.left));
    const gapAddr = addr2Left - mainRight;
    assert.ok(Math.abs(gapAddr - SENDER_BLOCK.nameAddressGapMm) < 1.0,
      `住所2との字面間隔=${gapAddr.toFixed(2)}mm (期待 ≈4.0)`);
    // 〒左端揃えは適用されない: 主列の左端は 12.0mm ではなく約 14.66mm
    assert.ok(mainLeft > 13.5,
      `主列の左端=${mainLeft.toFixed(2)}mm (〒左端揃え 12.0mm ではない)`);
    // 〒表記自体は左端 12.0mm のまま動かない
    const mark = words.filter((w) => w.text.includes('〒'));
    assert.ok(mark.length > 0 && Math.abs(Math.min(...mark.map((w) => w.left)) - 12.0) < 1.0,
      '〒左端は 12.0mm のまま');
    // 氏名の列同士の字面間隔も 4.0mm
    const sub = words.filter((w) => '花子'.includes(w.text) && Math.abs(w.cx - 8.62) < 1.5);
    assert.equal(sub.length, 2, `名2列のグリフは2字 (実測 ${sub.length}件)`);
    const gapCols = mainLeft - Math.max(...sub.map((w) => w.right));
    assert.ok(Math.abs(gapCols - SENDER_BLOCK.nameColumnGapMm) < 1.0,
      `氏名列同士の字面間隔=${gapCols.toFixed(2)}mm (期待 ≈4.0)`);
  });

  it('差出人が2名でも住所2がなければ〒左端揃えのままで、列同士の字面間隔は 4.0mm (次版)', { skip: skipReason }, async () => {
    const settings = senderSettings(); // 住所2なし
    settings.sender.name = '差出 太郎 次郎';
    const bytes = await generateAddressPdf([id2], settings, readFileSync(fontPath!));
    writeFileSync('/tmp/sender-name-gap-noaddr2.pdf', bytes);
    const words = pageWords('/tmp/sender-name-gap-noaddr2.pdf', 0);
    // 主列中心 ≈ 12.0 + 4.09/2 = 14.04mm、名2列中心 ≈ 14.04 - 8.09 = 5.96mm
    const main = words.filter((w) => '差出太郎'.includes(w.text) && Math.abs(w.cx - 14.04) < 1.5);
    assert.equal(main.length, 4, `主列のグリフは4字 (実測 ${main.length}件)`);
    const mainLeft = Math.min(...main.map((w) => w.left));
    assert.ok(Math.abs(mainLeft - 12.0) < 1.0,
      `主列の左端=${mainLeft.toFixed(2)}mm (〒左端揃え ≈12.0)`);
    const sub = words.filter((w) => '次郎'.includes(w.text) && Math.abs(w.cx - 5.96) < 1.5);
    assert.equal(sub.length, 2, `名2列のグリフは2字 (実測 ${sub.length}件)`);
    const gapCols = mainLeft - Math.max(...sub.map((w) => w.right));
    assert.ok(Math.abs(gapCols - SENDER_BLOCK.nameColumnGapMm) < 1.0,
      `氏名列同士の字面間隔=${gapCols.toFixed(2)}mm (期待 ≈4.0)`);
  });

  it('差出人が1名では住所2があっても従来どおり〒左端揃え (間隔ルールは複数人のみ) (次版)', { skip: skipReason }, async () => {
    const settings = senderSettings();
    settings.sender = {
      name: '丸々 太郎', address: '東京都練馬区小竹向原1-2-3', address2: 'XXマンション101',
      postalCode: '1760003', showName: true, showAddress: true, showPostal: true,
    };
    const bytes = await generateAddressPdf([id2], settings, readFileSync(fontPath!));
    writeFileSync('/tmp/sender-name-gap-solo.pdf', bytes);
    const words = pageWords('/tmp/sender-name-gap-solo.pdf', 0);
    const main = words.filter((w) => '丸々太郎'.includes(w.text) && Math.abs(w.cx - 14.3) < 1.5);
    assert.equal(main.length, 4, `主列のグリフは4字 (実測 ${main.length}件)`);
    const mainLeft = Math.min(...main.map((w) => w.left));
    assert.ok(Math.abs(mainLeft - 12.0) < 1.0,
      `主列の左端=${mainLeft.toFixed(2)}mm (1名は〒左端揃え ≈12.0 のまま)`);
  });

  it('差出人住所2の列は下位置揃え (下端が住所1の列と一致) (次版)', { skip: skipReason }, async () => {
    const settings = senderSettings();
    settings.sender.address2 = '差出ビル3階'; // 住所1 (14ユニット) より短い6ユニット
    const bytes = await generateAddressPdf([id2], settings, readFileSync(fontPath!));
    writeFileSync('/tmp/sender-addr2-bottom.pdf', bytes);
    const words = pageWords('/tmp/sender-addr2-bottom.pdf', 0);
    // 〒表記が分割されて混ざらないよう、数字・〒を含む語は除外する
    const isAddrGlyph = (w: Word) => !/[0-9〒-]/.test(w.text) && w.top > 55;
    const col1 = words.filter((w) => isAddrGlyph(w) && Math.abs(w.cx - 30) < 1.5);
    const col2 = words.filter((w) => isAddrGlyph(w) && Math.abs(w.cx - 24.4) < 1.5);
    assert.ok(col1.length >= 12, `住所1列のグリフが不足 (${col1.length}件)`);
    assert.equal(col2.length, 6, `住所2列は6字 (実測 ${col2.length}件)`);
    const bottom1 = Math.max(...col1.map((w) => w.bottom));
    const bottom2 = Math.max(...col2.map((w) => w.bottom));
    // セル下端は一致する設計。インク下端同士の差 (末尾グリフの形状差) を許容
    assert.ok(Math.abs(bottom1 - bottom2) <= 1.2,
      `住所1 下端=${bottom1.toFixed(2)}mm / 住所2 下端=${bottom2.toFixed(2)}mm (下位置揃え)`);
    // 住所2の上端は (14 - 6) ユニット × ピッチ 3.564mm ≈ 28.5mm 下がる
    const top1 = Math.min(...col1.map((w) => w.top));
    const top2 = Math.min(...col2.map((w) => w.top));
    assert.ok(top2 - top1 >= 20,
      `住所2 上端=${top2.toFixed(1)}mm は住所1 上端=${top1.toFixed(1)}mm より大きく下がる`);
  });
});

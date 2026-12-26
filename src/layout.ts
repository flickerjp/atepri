// レイアウト定数 — ここに集約する。既存 Swift 版 (flickerjp/nengajo-atena,
// Sources/main.swift) からの移植表は docs/PORTING.md を参照。
// 内部座標系: mm、原点は用紙左上、Yは下向き。pdf-lib への変換は pdf.ts の mmPt / yPt で行う。

export const MM = 72 / 25.4; // 1mm = 2.8346... pt

export const PAGE = {
  widthMm: 100,
  heightMm: 148,
} as const;

/** 宛先郵便番号（日本郵便規格＋右端オフセット等間隔方式） */
export const RECIPIENT_POSTAL = {
  boxWidthMm: 5.7, // 枠内寸 幅
  boxHeightMm: 8.0, // 枠内寸 高さ
  topMm: 12.0, // 上端（用紙上端から）
  leftMm: 44.0, // 左端固定
  rightOffsetMm: 8.0, // 右端オフセット初期値（右からmm）。設定で 0.1mm 単位で変更
  digits: 7,
  fontSizeMm: 5.6, // 数字のフォントサイズ（枠高 8.0mm に収まる大きさ）
} as const;

/**
 * 宛先郵便番号の各桁枠の左端X(mm)を返す。
 * 左端 44.0mm 固定、最終桁の右端 = 用紙幅 - rightOffsetMm となるよう等間隔に割り付ける。
 */
export function recipientPostalBoxLefts(rightOffsetMm: number): number[] {
  const rightEdge = PAGE.widthMm - rightOffsetMm;
  const firstLeft = RECIPIENT_POSTAL.leftMm;
  const lastLeft = rightEdge - RECIPIENT_POSTAL.boxWidthMm;
  const pitch = (lastLeft - firstLeft) / (RECIPIENT_POSTAL.digits - 1);
  return Array.from({ length: RECIPIENT_POSTAL.digits }, (_, i) => firstLeft + pitch * i);
}

/** 宛先ブロック（住所・宛名）。配置ルールは m4max版 main.swift の drawAddress / drawRecipientName に合わせた */
export const RECIPIENT_BLOCK = {
  // 住所: 原則1列 (top=28)。列は上端 (top) 基準で配置する (v0.4.13 で
  // 下端揃えから変更、Tone指摘: フォント縮小時に上端が下がって見えるため)。
  // 下記 addressBottomBaselineMm は「下限キャップ」としてのみ機能する
  addressTopMm: 28.0,
  addressBottomMm: 116.0, // 1列時の縦方向の収容範囲 (28..116 = 88mm、Swift availMm)。v0.4.13 以降は1列時の下限キャップも兼ねる
  // 2列時の下限キャップ (固定値)。v0.4.9〜v0.4.12 は「両列の下端をこの位置に
  // 揃える」下端基準だったが、v0.4.13 で上端基準に戻したことに伴い、この値は
  // 住所1の列では「これより下に出ない上限」としてのみ使う (上端基準で置いて
  // 超える場合だけ上へずらして収める)。次版からは住所2の列 (2列目以降) の
  // 下位置揃えの目標値としても使う (Tone決定、docs/LAYOUT.md §4)。
  // 意味は「差出人郵便番号の基準位置の 5mm 上」:
  // 基準位置 = 旧・差出人郵便番号枠の top 119.1mm なので、下限は
  // 119.1 - 5 = 114.1mm (Tone決定 2026-12-26)。v0.4.9〜v0.4.13 は符号を
  // 取り違えて 119.1 + 5 = 124.1mm になっていた (Tone指摘で v0.4.14 修正)。
  // 差出人郵便番号の表示有無・表記には依存しない。
  addressBottomBaselineMm: 114.1,
  addressXOneMm: 88.0, // 1列のときの中心X
  addressXTwoMm: [89.0, 80.5], // 2列のときの中心X (右列, 左列)。3列目以降はこの間隔で左へ
  addressSizeOneMm: 5.82, // 1列時 16.5pt 相当
  addressSizeTwoMm: 5.47, // 2列時 15.5pt 相当
  // 連名 (表示する連名が1件以上) がある宛先では住所を少し小さくして
  // 氏名側のサイズ確保とバランスを取る (v0.4.12、Tone指示)。倍率はサイズ上限に掛ける。
  // 次版で 0.92 → 0.85 を経て 0.7 に変更 (Tone決定 2026-12-26、docs/LAYOUT.md §4)
  addressJointScale: 0.7,
  addressMinSizeMm: 3.53, // 最小 10pt 相当
  addressPitchRatio: 1.12, // 縦書き送り = サイズ × この値 (Swift pitchFactor)
  // 宛名: 中心X 58.5mm に対称配置 (Swift centerX)
  nameCenterMm: 58.5,
  nameTopMinMm: 32.0, // 配置topの範囲 (Swift: 32..48 にクランプし中央寄せ)
  nameTopMaxMm: 48.0,
  nameAvailMm: 92.0, // 宛名の縦方向の収容範囲 (Swift availMm)
  nameFontSizeMm: 6.4, // 1名時の基準サイズ (拡張側の暫定値。人数別の倍率は下記)
  // 人数別サイズ倍率: Swift の [31, 26, 22, 19]pt を 31pt 基準の比率にしたもの
  nameCountScale: [1, 26 / 31, 22 / 31, 19 / 31],
  // 人数別の列間隔 (Swift spacing: 1〜2名 11.5 / 3名 10.5 / 4名 9.5)。
  // v0.4.13 で人数が多いほど詰める方向に見直し (Tone指摘: 4人連名で氏名
  // ブロックが横に広がり住所との間隔が狭い)。次版で 4名 = 7.0mm とし、
  // 2名の 11.5mm から -2.25mm ずつ等間隔に短くする (Tone決定 2026-12-26、
  // docs/LAYOUT.md §5): [11.5, 11.5, 9.25, 7.0]。
  // 4名 = 6.0mm / 3名 = 8.75mm は確認用モック段階の値で、版数化前に再変更した
  nameSpacingMm: [11.5, 11.5, 9.25, 7.0],
  // 住所が2列のとき、住所の左端列と氏名ブロック右端の間に確保する最小間隔。
  // 足りない場合は氏名ブロック全体を左へ寄せて確保する (v0.4.13、Tone指摘)
  nameAddressMinGapMm: 6.0,
  namePitchRatio: 1.05, // 宛名の縦書き送り倍率 (1名時)。v0.4.10 で 1.15 → 1.05 に詰めた
  // (Tone指摘: 4人連名で名前が小さく字間が広く見える)。フィット計算はこの係数を
  // 分母に使うため、ピッチを詰めた分だけフィット上限のサイズが大きくなる (連動済み)
  // 人数別ピッチ (v0.4.12、Tone指示: 4人連名の行間をさらに狭める)。
  // 人数が多いほど詰め、4名はベタ組み相当の 1.0。添字は [1名, 2名, 3名, 4名]
  namePitchRatioByCount: [1.05, 1.05, 1.02, 1.0],
  surnameGapUnits: 0.35, // 姓と名の間の空き (フォントサイズ単位、Swift準拠)
  honorificScale: 0.58, // 敬称のサイズ倍率の既定値 (Swift honorSize = size × 0.58)。設定 AppSettings.honorificScale で変更可 (v0.4.9)
  honorificGapMm: 2.5, // 名と敬称の間の空き (Swift: 2.5mm)
  nameMinSizeMm: 4.23, // 最小 12pt 相当
  // 連名 (2名以上) のときの氏名サイズの下限 (v0.4.12、Tone指示: 連名でも
  // 氏名の大きさを確保する)。人数別倍率 [31,26,22,19]pt を拡張の基準値
  // 6.4mm (≒18pt) に掛けると 4名で 3.92mm (≒11pt) まで落ち、従来は最小
  // 12pt に張り付いて小さく見えた。連名時は下限を 14pt 相当まで引き上げる。
  // 1名時 (6.4mm)・2名時 (5.37mm) のサイズ感は変えず、3・4名だけ底上げする
  nameMinSizeJointMm: 4.94, // 最小 14pt 相当 (連名時のみ)
  charAdvanceRatio: 1.08, // 差出人など汎用の縦書き送り = フォントサイズ × この値
} as const;

/** 宛名の人数 (1〜4) に応じた縦書きピッチ倍率を返す (v0.4.12) */
export function namePitchRatioFor(count: number): number {
  const ratios = RECIPIENT_BLOCK.namePitchRatioByCount;
  return ratios[Math.min(Math.max(count, 1), 4) - 1];
}

/**
 * 住所の改行（2列化）ルールは v0.4.9 で変更 (Tone決定 2026-12-26):
 * 番地での自動改行（旧 ADDRESS_SPLIT: 町名11文字以上 または 全体18文字以上で
 * 番地開始位置で分割）は廃止。住所は原則1列で、2列になるのは
 * 住所2フィールドがある場合と、住所欄の明示的な改行のみ。
 * 列分割は src/pdf.ts の splitAddress を参照。
 */

/**
 * 差出人郵便番号は v0.4.10 で枠方式 (旧 SENDER_POSTAL) を廃止し、
 * 「〒123-4567」表記のみにした (Tone決定 2026-12-26)。配置は SENDER_BLOCK の
 * postalText* を参照。宛先郵便番号は従来どおり枠合わせ (RECIPIENT_POSTAL)。
 */

/** 差出人ブロック（住所・氏名は縦書き） */
export const SENDER_BLOCK = {
  addressTopMm: 62.0,
  // 差出人住所の1列目の中心X (v0.4.13 で 34.0 → 30.0 に左寄せ、Tone指摘)。
  // 当初目安の 28mm では住所2列目 (中心 22.4mm、左端 約20.8mm) が氏名列
  // (中心 20mm、右端 約22.3mm) と重なるため、重ならない範囲で最も左の
  // 30.0mm にした (住所2列目の左端 約22.8mm、氏名列の右端との間隔 約0.5mm)。
  // 〒表記は次版で左端 12.0mm 固定 (postalTextLeftMm) になり、この値には
  // 従わない (docs/LAYOUT.md §6・§8 A)
  addressRightMm: 30.0,
  addressFontSizeMm: 3.3,
  addressColumnPitchMm: 5.6,
  // 氏名の縦位置は固定値を持たない (次版、Tone決定): 主列 (姓＋名1) の
  // セル全体を「〒表記のセル下端 (postalTextTopMm + postalTextSizeMm =
  // 59.35mm、senderPostalY 補正込み) 〜 印刷下端 114.1mm
  // (RECIPIENT_BLOCK.addressBottomBaselineMm と同じ値)」の区間の中央に
  // 置く (縦センタリング)。top の算出は pdf.ts の drawSenderBlock で行う。
  // 旧 nameTopMm = 66.0 (上端固定) は廃止 (docs/LAYOUT.md §1・§6)
  // 差出人氏名の横位置は固定値を持たない (次版、Tone決定): 主列 (先頭列) の
  // 左端を〒表記の左端に揃えるため、中心X は pdf.ts の drawSenderBlock で
  // 〒文字列の実描画幅から算出する。旧 nameRightMm = 20.0 (中心X固定) は廃止
  nameFontSizeMm: 4.6,
  // 氏名の列間隔 (行間) は字面間隔で表す (次版、Tone決定。docs/LAYOUT.md
  // §1「字面間隔」・§6): 複数人のとき列同士の字面間隔 = 4.0mm とし、
  // 中心ピッチは「その人数でのサイズ + この値」で計算する (pdf.ts)。
  // 旧 nameColumnPitchMm = 8.0 (中心ピッチ固定) は廃止
  nameColumnGapMm: 4.0,
  // 複数人＋住所2ありの場合に、住所2の列と氏名主列の間に確保する
  // 字面間隔 (次版、Tone決定。docs/LAYOUT.md §6)。この場合は
  // 〒左端揃えより間隔ルールが優先し、ブロック全体を右へ寄せる
  nameAddressGapMm: 4.0,
  // 差出人氏名: 姓→名の縦位置合わせ (Swift drawSender: 姓と名の間に 0.5 単位の空き)
  nameSurnameGapUnits: 0.5,
  namePitchRatio: 1.15,
  // 人数別サイズ倍率: 1〜3名は Swift の [18, 16, 14.5]pt を 18pt 基準の
  // 比率にしたもの。4名の 13.5/18 は既存の低下幅 (-2pt, -1.5pt) から
  // 次を -1pt とした暫定値 (次版、Tone決定。docs/LAYOUT.md §6)
  nameCountScale: [1, 16 / 18, 14.5 / 18, 13.5 / 18],
  // 郵便番号の〒表記 (v0.4.12 で表記固定) の配置:
  // 差出人ブロックの上部に横書きで置く。上端は住所 top (62mm) の約2.6mm 上。
  // 横位置は次版で左端固定に変更 (Tone決定 2026-12-26、docs/LAYOUT.md §6):
  // 左端 = 用紙左端から 12.0mm。旧仕様の「右端を住所列の右端 (addressRightMm)
  // に揃える」は廃止し、右端は文字列の実描画幅で決まる。
  // 旧配置 (x=7mm, y=139mm) も廃止
  postalTextLeftMm: 12.0,
  postalTextTopMm: 56.0,
  postalTextSizeMm: 3.35, // 9.5pt 相当
} as const;

/** 試し刷り */
export const TEST_PRINT = {
  gridMm: 5,
  scaleBarMm: 50, // 5cm太線スケール
  scaleBarThicknessMm: 2.0,
} as const;

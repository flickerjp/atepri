import type { JointName, Recipient, SendFlag } from './types';

/** 送付フラグ列のパース: TRUE=send / FALSE=skip / 喪=mourning */
export function parseSendFlag(raw: string | undefined): SendFlag {
  const v = (raw ?? '').trim();
  if (v === '喪' || v.toLowerCase() === 'mourning') return 'mourning';
  if (v === '' ) return 'send';
  if (/^(true|1|yes|y|on|checked|する|送る|送付|○|◯|☑)$/i.test(v)) return 'send';
  if (/^(false|0|no|送らない|×|✕)$/i.test(v)) return 'skip';
  return 'skip';
}

/**
 * m4max版 server.py の truthy() と同じ真値判定
 * (true/1/○/◯/yes/y/する/送る/on/checked、大文字小文字不問)。
 * 印刷済・1行強制・非表示などのフラグ列に使う。
 */
export function parseTruthy(raw: string | undefined): boolean {
  const v = (raw ?? '').trim().toLowerCase();
  return ['true', '1', '○', '◯', 'yes', 'y', 'する', '送る', 'on', 'checked'].includes(v);
}

/**
 * 連名n表示フラグのパース (m4max版 index.html と同じ):
 * FALSE/0 のときだけ非表示、それ以外 (空欄含む) は表示。
 */
export function parseShowFlag(raw: string | undefined): boolean {
  return !/^(false|0)$/i.test((raw ?? '').trim());
}

/** 最小限のCSVパーサ（クォート・カンマ・改行・BOM対応） */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(cell); cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== '')) rows.push(row);
  return rows;
}

const HEADER_ALIASES: Record<string, string[]> = {
  id: ['id', '番号', 'no', 'no.'],
  postalCode: ['郵便番号', '郵便', 'zip', 'postal'],
  address: ['住所', '住所1', 'address'],
  address2: ['住所2'],
  surname: ['姓', '苗字', 'surname'],
  name: ['宛名', '氏名', '名前', 'name', '名1', '名'],
  honorific: ['敬称', '敬称1', 'honorific'],
  // シート側マスタの列名ゆれに対応（例: サンプルシートの「2027送付」）
  sendFlag: ['送付フラグ', '送付', '最新年度', '年度フラグ', 'flag'],
  printed: ['印刷済', '印刷済み', '印刷済フラグ', 'printed'],
  overrideName: ['宛名上書き'],
  oneLine: ['1行強制', '住所1行'],
  hidden: ['非表示'],
  senderPattern: ['差出人区分'],
};

/** 別名リストに加えてパターンでも拾う列（「2027送付」「2028送付」のような年度付き列名） */
const HEADER_PATTERNS: Record<string, RegExp> = {
  sendFlag: /^\d{4}送付$/,
};

function findCol(headers: string[], key: string): number {
  const aliases = HEADER_ALIASES[key].map((a) => a.toLowerCase());
  const exact = headers.findIndex((h) => aliases.includes(h.trim().toLowerCase()));
  if (exact >= 0) return exact;
  const pattern = HEADER_PATTERNS[key];
  if (pattern) return headers.findIndex((h) => pattern.test(h.trim()));
  return -1;
}

/** ヘッダ名を直接指定して列を探す (名2/敬称2/連名2表示 など番号付き列用) */
function findColExact(headers: string[], name: string): number {
  const target = name.trim().toLowerCase();
  return headers.findIndex((h) => h.trim().toLowerCase() === target);
}

export function recipientsFromCsv(text: string): Recipient[] {
  return recipientsFromRows(parseCsv(text));
}

/** 行配列（1行目=ヘッダ）から宛先を取り込む。CSV / Excel で共通のパイプライン */
export function recipientsFromRows(allRows: string[][]): Recipient[] {
  // 末尾の空行（Excelの余分な行など）は落とす
  const rows = allRows.filter((r) => r.some((v) => String(v ?? '').trim() !== ''));
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => String(h ?? ''));
  const col = {
    id: findCol(headers, 'id'),
    postalCode: findCol(headers, 'postalCode'),
    address: findCol(headers, 'address'),
    address2: findCol(headers, 'address2'),
    surname: findCol(headers, 'surname'),
    name: findCol(headers, 'name'),
    honorific: findCol(headers, 'honorific'),
    sendFlag: findCol(headers, 'sendFlag'),
    printed: findCol(headers, 'printed'),
    overrideName: findCol(headers, 'overrideName'),
    oneLine: findCol(headers, 'oneLine'),
    hidden: findCol(headers, 'hidden'),
    senderPattern: findCol(headers, 'senderPattern'),
  };
  // m4max形式の連名列: 名n/敬称n/連名n表示 (n=2..4)
  const jointColsM4 = [2, 3, 4].map((n) => ({
    name: findColExact(headers, `名${n}`),
    honorific: findColExact(headers, `敬称${n}`),
    show: findColExact(headers, `連名${n}表示`),
  }));
  const hasM4Joints = jointColsM4.some((c) => c.name >= 0);
  // 旧形式の連名列（「連名」「連名1」〜「連名3」等、氏名フルネームを入れる列）。
  // 「連名n表示」は表示フラグ列なので除外する
  const legacyJointCols = headers
    .map((h, i) => (/連名/.test(h) && !/表示/.test(h) ? i : -1))
    .filter((i) => i >= 0);

  const get = (r: string[], idx: number) => (idx >= 0 ? String(r[idx] ?? '').trim() : '');
  return rows.slice(1).map((r, i) => {
    const sheetId = get(r, col.id) || undefined;
    const honorific = get(r, col.honorific);
    let jointNames: JointName[] = [];
    if (hasM4Joints) {
      // m4max版 server.py build_job と同じ: 名が空の連名は落とし、
      // 連名n表示が FALSE/0 の連名は描画対象から外す (データには残す)
      jointNames = jointColsM4
        .map((c) => ({
          name: get(r, c.name),
          honorific: get(r, c.honorific),
          show: c.show >= 0 ? parseShowFlag(get(r, c.show)) : true,
        }))
        .filter((j) => j.name !== '');
    } else if (legacyJointCols.length) {
      // 旧形式: 連名はフルネーム文字列。敬称は主宛名のものを引き継ぐ
      jointNames = legacyJointCols
        .map((c) => ({ name: get(r, c), honorific, show: true }))
        .filter((j) => j.name !== '')
        .slice(0, 3);
    }
    return {
      // ID列があればそれを内部IDにも使う（年度タブとの突き合わせキー）
      id: sheetId ? `sheet-${sheetId}` : `csv-${i}`,
      sheetId,
      postalCode: get(r, col.postalCode).replace(/[^0-9]/g, ''),
      address: get(r, col.address),
      address2: get(r, col.address2) || undefined,
      surname: get(r, col.surname),
      name: get(r, col.name),
      honorific,
      jointNames,
      sendFlag: parseSendFlag(get(r, col.sendFlag)),
      printed: col.printed >= 0 ? parseTruthy(get(r, col.printed)) : undefined,
      overrideName: get(r, col.overrideName) || undefined,
      oneLine: col.oneLine >= 0 ? parseTruthy(get(r, col.oneLine)) : undefined,
      hidden: col.hidden >= 0 ? parseTruthy(get(r, col.hidden)) : undefined,
      senderPattern: get(r, col.senderPattern) || undefined,
    };
  });
}

/**
 * 保存済みの旧形式データ (v0.3.x: jointNames が string[]、surname 無し) を
 * 現行の Recipient 形式に寄せる。新形式のデータはそのまま返す。
 */
export function normalizeRecipient(raw: Partial<Recipient> & { jointNames?: unknown }): Recipient {
  const joints = Array.isArray(raw.jointNames) ? raw.jointNames : [];
  return {
    id: raw.id ?? '',
    sheetId: raw.sheetId,
    postalCode: raw.postalCode ?? '',
    address: raw.address ?? '',
    address2: raw.address2,
    surname: raw.surname ?? '',
    name: raw.name ?? '',
    honorific: raw.honorific ?? '',
    jointNames: joints.map((j) =>
      typeof j === 'string'
        ? { name: j, honorific: raw.honorific ?? '', show: true }
        : (j as JointName),
    ),
    sendFlag: raw.sendFlag ?? 'send',
    printed: raw.printed,
    overrideName: raw.overrideName,
    oneLine: raw.oneLine,
    hidden: raw.hidden,
    senderPattern: raw.senderPattern,
  };
}

/** rows をCSV文字列に戻す（カンマ・引用符・改行を含むセルはクォートする） */
export function serializeCsv(rows: string[][]): string {
  return rows
    .map((r) =>
      r
        .map((c) => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
        .join(','),
    )
    .join('\n');
}

/**
 * 送付フラグ列の値だけを override 側CSVの値で差し替える。
 * 用途: gviz は TRUE/FALSE が大半の列を boolean 型に寄せ、「喪」のような
 * 文字列値を落としてしまう。export 形式のCSVは生値を返すので、そちらで補正する。
 * 行数・ヘッダが一致しない場合は base をそのまま返す（安全側）。
 */
export function overrideSendFlagValues(baseText: string, overrideText: string): string {
  const base = parseCsv(baseText);
  const over = parseCsv(overrideText);
  if (base.length < 2 || over.length !== base.length) return baseText;
  const baseCol = findCol(base[0], 'sendFlag');
  const overCol = findCol(over[0], 'sendFlag');
  if (baseCol < 0 || overCol < 0) return baseText;
  // 別タブのデータを混ぜないよう、ヘッダ行が一致する場合のみ差し替える
  if (base[0].join('\u0001') !== over[0].join('\u0001')) return baseText;
  for (let i = 1; i < base.length; i++) {
    base[i][baseCol] = over[i][overCol] ?? '';
  }
  return serializeCsv(base);
}

/**
 * 年度タブ（例「2027年賀」）のCSVから、印刷済=TRUE の ID 集合を取り出す。
 * ヘッダは ID列 + 「印刷済」列を想定。ID列が無い／印刷済列が無い場合は空集合。
 */
export function printedIdsFromCsv(text: string): Set<string> {
  return printedIdsFromRows(parseCsv(text));
}

/** 行配列（1行目=ヘッダ）から印刷済=TRUE の ID 集合を取り出す */
export function printedIdsFromRows(allRows: string[][]): Set<string> {
  const ids = new Set<string>();
  const rows = allRows.filter((r) => r.some((v) => String(v ?? '').trim() !== ''));
  if (rows.length < 2) return ids;
  const headers = rows[0];
  const idCol = findCol(headers, 'id');
  const printedCol = findCol(headers, 'printed');
  if (idCol < 0 || printedCol < 0) return ids;
  for (const r of rows.slice(1)) {
    const id = (r[idCol] ?? '').trim();
    const v = (r[printedCol] ?? '').trim();
    if (id && /^(true|1|yes|y|on|checked|済|印刷済|する|送る|○|◯|☑)$/i.test(v)) ids.add(id);
  }
  return ids;
}

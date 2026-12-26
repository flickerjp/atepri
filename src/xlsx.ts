import * as XLSX from 'xlsx';
import { printedIdsFromRows, recipientsFromRows } from './csv';
import type { Recipient } from './types';

// Excel (.xlsx) 直接読み込み。
// ワークブックの「住所録マスタ」シート（無ければ先頭シート）を、CSV取り込みと
// 同じ行配列→レコード変換パイプライン (recipientsFromRows) に流す。
// 「YYYY年賀」シートがあれば、シートURL取り込みと同様に印刷済フラグを
// ID で突き合わせてオーバーレイする（書き戻しはしない）。

export const MASTER_SHEET_NAME = '住所録マスタ';
const YEAR_SHEET_PATTERN = /^\d{4}年賀$/;

export interface XlsxImportResult {
  recipients: Recipient[];
  /** 取り込みに使ったマスタシート名 */
  masterSheetName: string;
  /** 年度タブ（YYYY年賀）が見つかり、突き合わせまで行えたか */
  yearTabLoaded: boolean;
  /** 年度タブで印刷済=TRUE だった件数（反映できた件数） */
  printedCount: number;
}

/**
 * ワークシートを行配列に変換する。
 * セルは raw:false（表示文字列）で読む: 郵便番号のテキスト書式「0600002」の
 * 先頭ゼロを保持し、真偽値セルは "TRUE"/"FALSE" の文字列として得るため。
 */
export function sheetToRows(sheet: XLSX.WorkSheet): string[][] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
  });
  return rows.map((r) => r.map((c) => String(c ?? '')));
}

/** xlsx のバイト列を取り込む。マスタが読めない（0件）場合は例外にする */
export function recipientsFromXlsx(data: ArrayBuffer | Uint8Array): XlsxImportResult {
  const wb = XLSX.read(data, { type: 'array' });
  const masterSheetName = wb.SheetNames.includes(MASTER_SHEET_NAME)
    ? MASTER_SHEET_NAME
    : wb.SheetNames[0];
  if (!masterSheetName) throw new Error('Excelファイルにシートがありません。');
  const recipients = recipientsFromRows(sheetToRows(wb.Sheets[masterSheetName]));
  if (recipients.length === 0) {
    throw new Error(
      `シート「${masterSheetName}」から宛先を取り込めませんでした。列構成がサンプルExcelと同じか確認してください。`,
    );
  }

  // 年度タブ（例: 2027年賀）があれば印刷済フラグを ID で突き合わせる
  let yearTabLoaded = false;
  let printedCount = 0;
  const yearSheetName = wb.SheetNames.find((n) => YEAR_SHEET_PATTERN.test(n));
  if (yearSheetName) {
    const printedIds = printedIdsFromRows(sheetToRows(wb.Sheets[yearSheetName]));
    yearTabLoaded = true;
    for (const r of recipients) {
      if (r.sheetId && printedIds.has(r.sheetId)) {
        r.printed = true;
        printedCount++;
      }
    }
  }
  return { recipients, masterSheetName, yearTabLoaded, printedCount };
}

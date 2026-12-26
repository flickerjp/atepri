import { overrideSendFlagValues, printedIdsFromCsv, recipientsFromCsv } from './csv';
import type { Recipient } from './types';

// Phase 2a: リンク共有された Google スプレッドシートを、認証なしの
// gviz CSV エンドポイント経由で読み取る。非公開シートには対応しない
// （本格連携 = Sheets API OAuth / Apps Script は後フェーズ）。

export const SAMPLE_SHEET_ID = '1O4o_4-_VTxmL_AOAXj_ONdYy_7NCwU1GM6X39cYalY4';
export const SAMPLE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${SAMPLE_SHEET_ID}/edit`;
export const DEFAULT_MASTER_TAB = '住所録マスタ';
export const DEFAULT_YEAR_TAB = '2027年賀';

export const SHEET_PRIVATE_ERROR =
  'シートを取得できませんでした。リンク共有（リンクを知っている全員が閲覧可）されたシートのみ対応しています。非公開シートはCSV書き出しで取り込んでください。';

/** スプレッドシートのURL、またはIDそのものから ID を抜き出す。抜き出せなければ null */
export function extractSpreadsheetId(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  const m = v.match(/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(v)) return v;
  return null;
}

export function gvizCsvUrl(spreadsheetId: string, sheetName: string): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
}

/** export形式のCSV URL。gvizと違い型推論をしないため「喪」等の生値が返る */
export function exportCsvUrl(spreadsheetId: string, sheetName: string): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&sheet=${encodeURIComponent(sheetName)}`;
}

type FetchFn = typeof fetch;

async function fetchCsvText(url: string, fetchFn: FetchFn): Promise<string> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(SHEET_PRIVATE_ERROR);
  const text = await res.text();
  // 非公開シートや存在しないタブでは、CSVではなくHTML（ログイン画面等）が返ることがある
  const head = text.replace(/^\uFEFF/, '').trimStart();
  if (!head || head.startsWith('<') || head.includes('<!DOCTYPE')) {
    throw new Error(SHEET_PRIVATE_ERROR);
  }
  return text;
}

/**
 * 1タブ分のCSVを取得する。基本は gviz CSV エンドポイント。
 * ただし gviz は TRUE/FALSE が大半の列を boolean 型に寄せ、「喪」のような
 * 文字列値を落としてしまう（実サンプルシートで確認済み）ため、取得できれば
 * export形式CSVの生値で送付フラグ列だけを補正する。export が使えない場合は
 * gviz の結果だけで取り込む。失敗・非公開・タブ無しは例外にする。
 */
export async function fetchSheetCsv(
  spreadsheetId: string,
  sheetName: string,
  fetchFn: FetchFn = fetch,
): Promise<string> {
  let text: string;
  try {
    text = await fetchCsvText(gvizCsvUrl(spreadsheetId, sheetName), fetchFn);
  } catch {
    throw new Error(SHEET_PRIVATE_ERROR);
  }
  try {
    const raw = await fetchCsvText(exportCsvUrl(spreadsheetId, sheetName), fetchFn);
    text = overrideSendFlagValues(text, raw);
  } catch {
    // exportが使えない環境では gviz の結果のみで取り込む
  }
  return text;
}

export interface SheetImportResult {
  recipients: Recipient[];
  /** 年度タブが取得でき、ID突き合わせまで行えたか */
  yearTabLoaded: boolean;
  /** 年度タブで印刷済=TRUE だった件数（反映できた件数） */
  printedCount: number;
}

/**
 * マスタタブを取り込み、任意で年度タブの印刷済フラグを ID で突き合わせて反映する。
 * 年度タブが取得できない場合はエラーにせず、マスタだけで取り込みを完了する。
 */
export async function importFromSheet(
  urlOrId: string,
  masterTab: string = DEFAULT_MASTER_TAB,
  yearTab: string = DEFAULT_YEAR_TAB,
  fetchFn: FetchFn = fetch,
): Promise<SheetImportResult> {
  const id = extractSpreadsheetId(urlOrId);
  if (!id) throw new Error('スプレッドシートのURLまたはIDを入力してください。');
  const masterCsv = await fetchSheetCsv(id, masterTab || DEFAULT_MASTER_TAB, fetchFn);
  const recipients = recipientsFromCsv(masterCsv);
  if (recipients.length === 0) throw new Error(SHEET_PRIVATE_ERROR);

  let yearTabLoaded = false;
  let printedCount = 0;
  try {
    const yearCsv = await fetchSheetCsv(id, yearTab || DEFAULT_YEAR_TAB, fetchFn);
    const printedIds = printedIdsFromCsv(yearCsv);
    yearTabLoaded = true;
    for (const r of recipients) {
      if (r.sheetId && printedIds.has(r.sheetId)) {
        r.printed = true;
        printedCount++;
      }
    }
  } catch {
    // 年度タブは任意。取得できなくてもマスタの取り込みは成功扱いにする
  }
  return { recipients, yearTabLoaded, printedCount };
}

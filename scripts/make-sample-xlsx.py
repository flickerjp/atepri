#!/usr/bin/env python3
"""サンプル Excel (samples/sample.xlsx と public/sample.xlsx) を生成する。

生成元は samples/sample.csv (BOM付き UTF-8)。シート構成:
  - 住所録マスタ: CSV の内容そのまま (郵便番号列はテキスト書式で先頭ゼロ保持)
  - 2027年賀:     ID / 氏名 / 送付 / 印刷済(FALSE) / 備考 を CSV から導出
  - 使い方:       固定の説明文

xlsx はバイナリのためリポジトリには含めない (.gitignore)。
配布物が必要なときはこのスクリプトで再生成する。
使い方: python3 scripts/make-sample-xlsx.py   (要 openpyxl)
"""
import csv
import io
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parent.parent

MASTER_WIDTHS = [6, 10, 34, 20, 10, 14, 8, 10, 8, 10, 8, 10, 8, 10, 10, 10, 9, 9, 16, 10, 10, 8]

NOTES = [
    "あてプリ サンプル住所録（架空データ）",
    "このファイルの氏名・住所はすべて架空のサンプルです。",
    "住所録マスタ: 拡張のCSV取り込みと同じ列構成（m4max版と同じ 姓／名1〜名4／敬称1〜敬称4／連名2〜4表示）です。Excelで編集して「CSV UTF-8」で保存すれば、そのまま取り込めます。",
    "送付フラグ: TRUE=送る / FALSE=送らない / 喪=今年喪中で出さない",
    "連名n表示: FALSEにすると、その連名だけ印刷から外れます。敬称は名ごとに指定できます。",
    "郵便番号は先頭のゼロが落ちないようテキスト書式にしています。",
    "印刷に使うフォントは拡張に同梱されていません。拡張の設定で、PCにインストールされたフォントから選んでください。",
]


def build() -> Workbook:
    raw = (ROOT / "samples" / "sample.csv").read_bytes().decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(raw)))
    header, data = rows[0], rows[1:]
    idx = {name: i for i, name in enumerate(header)}

    wb = Workbook()

    ws = wb.active
    ws.title = "住所録マスタ"
    for r in rows:
        ws.append([v if v != "" else None for v in r])
    for c in ws[1]:
        c.font = Font(bold=True)
    ws.freeze_panes = "A2"
    postal_col = idx["郵便番号"] + 1
    for row in ws.iter_rows(min_row=2, min_col=postal_col, max_col=postal_col):
        for cell in row:
            cell.number_format = "@"
    for i, w in enumerate(MASTER_WIDTHS, 1):
        ws.column_dimensions[get_column_letter(i)].width = w

    ws2 = wb.create_sheet("2027年賀")
    ws2.append(["ID", "氏名", "送付", "印刷済", "備考"])
    for r in data:
        flag = r[idx["送付フラグ"]]
        name = (r[idx["姓"]] or "") + (r[idx["名1"]] or "")
        note = "今年は送らない" if flag == "FALSE" else ("今年喪中" if flag == "喪" else None)
        ws2.append([r[idx["ID"]], name, flag, "FALSE", note])
    for c in ws2[1]:
        c.font = Font(bold=True)
    ws2.freeze_panes = "A2"

    ws3 = wb.create_sheet("使い方")
    for line in NOTES:
        ws3.append([line])
    ws3.column_dimensions["A"].width = 110

    return wb


def main() -> None:
    wb = build()
    for dest in (ROOT / "samples" / "sample.xlsx", ROOT / "public" / "sample.xlsx"):
        wb.save(dest)
        print(f"wrote {dest}")


if __name__ == "__main__":
    main()

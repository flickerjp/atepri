// Phase 2a 検証: 公開サンプルシートを gviz CSV 経由で実際に取得し、
// マスタ10件 / 送付対象8件 / 喪中1件 に分類できることを確認する。
// 実行: npm run verify-sheet
import { SAMPLE_SHEET_URL, importFromSheet } from '../src/sheets';

async function main() {
  console.log(`取得先: ${SAMPLE_SHEET_URL}`);
  const { recipients, yearTabLoaded, printedCount } = await importFromSheet(SAMPLE_SHEET_URL);
  const send = recipients.filter((r) => r.sendFlag === 'send');
  const skip = recipients.filter((r) => r.sendFlag === 'skip');
  const mourning = recipients.filter((r) => r.sendFlag === 'mourning');
  console.log(`マスタ: 全${recipients.length}件 / 送付対象${send.length}件 / 送らない${skip.length}件 / 喪中${mourning.length}件`);
  console.log(`年度タブ(2027年賀): ${yearTabLoaded ? '取得OK' : '取得できず（マスタのみ）'} / 印刷済反映 ${printedCount}件`);
  const first = recipients[0];
  console.log(`先頭: ID=${first?.sheetId} 〒${first?.postalCode} ${first?.name}（${first?.honorific}）`);
  const hokkaido = recipients.find((r) => r.address.startsWith('北海道'));
  console.log(`先頭ゼロ保持チェック: 北海道の郵便番号 = ${hokkaido?.postalCode} (期待: 0600002)`);

  const ok =
    recipients.length === 10 && send.length === 8 && mourning.length === 1 &&
    recipients.every((r) => r.sheetId) && hokkaido?.postalCode === '0600002';
  console.log(ok ? 'OK: サンプルシート取り込み検証に成功' : 'NG: 件数または内容が期待と異なる');
  if (!ok) process.exit(1);
}

await main();

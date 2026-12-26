import { normalizeRecipient, recipientsFromCsv } from './csv';
import {
  FontEmbedError,
  assertEmbeddableFont,
  getLocalFontBytes,
  isLocalFontAccessSupported,
  listLocalFonts,
  type LocalFontInfo,
} from './localfont';
import {
  detectOsFromUserAgent,
  localFontCandidatesForOs,
} from './fontselect';
import { FontRequiredError, generateAddressPdf, generateTestPdf } from './pdf';
import { DEFAULT_MASTER_TAB, SAMPLE_SHEET_URL, importFromSheet } from './sheets';
import { recipientsFromXlsx } from './xlsx';
import { storage } from './storage';
import { FONT_NOT_SELECTED, defaultSettings, normalizeFontOs, normalizeHonorificScale, type Alignment, type AppSettings, type Recipient } from './types';

const SETTINGS_KEY = 'settings-v1';
const RECIPIENTS_KEY = 'recipients-v1';
const SHEET_KEY = 'sheet-source-v1';

interface SheetSource { url: string; tab: string }
let sheetSource: SheetSource = { url: '', tab: DEFAULT_MASTER_TAB };

let settings: AppSettings = structuredClone(defaultSettings);
let recipients: Recipient[] = [];
let selected = new Set<string>();
let fontBytes: ArrayBuffer | undefined;
let lastPdfUrl: string | undefined;
let lastPdfBytes: Uint8Array | undefined;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// バージョン表示: 正は manifest の version。取得できない環境向けのフォールバック定数
// （package.json / manifest.json の version と一致させること）
const FALLBACK_VERSION = '0.5.0';

function showVersion() {
  let version = FALLBACK_VERSION;
  try {
    const v = typeof chrome !== 'undefined' ? chrome.runtime?.getManifest()?.version : undefined;
    if (v) version = v;
  } catch {
    // 通常ページとして開いた場合などはフォールバックを使う
  }
  $('app-version').textContent = `v${version}`;
}

function debounce(fn: () => void, ms: number) {
  let t: number | undefined;
  return () => { window.clearTimeout(t); t = window.setTimeout(fn, ms); };
}

// ---------- 設定の即時保存 + プレビュー再生成 ----------
const saveAndRefresh = debounce(async () => {
  await storage.set(SETTINGS_KEY, settings);
  await refreshPreview();
}, 350);

async function refreshPreview() {
  const targets = recipients.filter((r) => selected.has(r.id) && r.sendFlag === 'send');
  const msg = $('preview-msg');
  if (targets.length === 0) { msg.textContent = '送付対象を選択してください。'; return; }
  try {
    const bytes = await generateAddressPdf(targets, settings, fontBytes);
    setPreview(bytes);
    msg.textContent = `${targets.length}件のPDFを生成しました。`;
  } catch (e) {
    msg.textContent = e instanceof FontRequiredError || e instanceof FontEmbedError ? e.message : `生成エラー: ${String(e)}`;
  }
}

function setPreview(bytes: Uint8Array) {
  lastPdfBytes = bytes;
  if (lastPdfUrl) URL.revokeObjectURL(lastPdfUrl);
  lastPdfUrl = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  $<HTMLIFrameElement>('preview-frame').src = lastPdfUrl;
  $<HTMLButtonElement>('btn-download').disabled = false;
  $<HTMLButtonElement>('btn-print').disabled = false;
}

// ---------- 一覧 ----------
/** 一覧表示用の宛名ラベル (m4max版 recipientLabel に相当) */
function recipientLabel(r: Recipient): string {
  if (r.overrideName) return `${r.overrideName.replace(/\n/g, '／')} ${r.honorific || '様'}`;
  const names = [
    { name: r.name, honorific: r.honorific, show: true },
    ...r.jointNames,
  ].filter((p) => p.name);
  const body = names
    .map((p) => `${p.show === false ? '×' : ''}${p.name}${p.honorific || '様'}`)
    .join('・');
  return r.surname ? `${r.surname} ${body}` : body;
}

function renderList() {
  const q = $<HTMLInputElement>('search').value.trim();
  const ul = $('recipient-list');
  ul.innerHTML = '';
  for (const r of recipients) {
    if (r.hidden) continue; // 非表示フラグは一覧に出さない (m4max版 visibleRows と同じ)
    if (q && !`${r.surname}${r.name} ${r.address} ${r.postalCode}`.includes(q)) continue;
    const li = document.createElement('li');
    const selectable = r.sendFlag === 'send';
    if (!selectable) li.classList.add('disabled');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = selected.has(r.id);
    cb.disabled = !selectable; // 喪中・送らない は選択不可
    cb.addEventListener('change', () => {
      if (cb.checked) selected.add(r.id); else selected.delete(r.id);
      void refreshPreview();
    });
    li.append(cb, document.createTextNode(` ${recipientLabel(r)}`));
    if (r.sendFlag === 'mourning') li.insertAdjacentHTML('beforeend', '<span class="badge badge-mourning">喪中</span>');
    if (r.sendFlag === 'skip') li.insertAdjacentHTML('beforeend', '<span class="badge badge-skip">送らない</span>');
    if (r.printed) li.insertAdjacentHTML('beforeend', '<span class="badge badge-printed">印刷済</span>');
    if (r.oneLine) li.insertAdjacentHTML('beforeend', '<span class="badge">1行</span>');
    const addr2 = r.address2 ? ` ${r.address2}` : '';
    const pattern = r.senderPattern ? ` ／ 差出人: ${r.senderPattern}` : '';
    li.insertAdjacentHTML('beforeend', `<div class="addr">〒${r.postalCode} ${r.address}${addr2}${pattern}</div>`);
    ul.append(li);
  }
}

// ---------- アライメント入力 ----------
const ALIGN_FIELDS: { key: keyof Alignment; label: string; min?: number; max?: number; title?: string }[] = [
  { key: 'globalX', label: '全体 X' },
  { key: 'globalY', label: '全体 Y' },
  // ラベルは1行に収めるため短縮し、補足は title に持たせる (v0.4.13)
  { key: 'recipientPostalRightOffset', label: '宛先郵便番号 右端オフセット', title: '右端からの距離（mm）', min: 0, max: 30 },
  { key: 'recipientPostalY', label: '宛先郵便番号 Y' },
  { key: 'senderPostalX', label: '差出人郵便番号 X' },
  { key: 'senderPostalY', label: '差出人郵便番号 Y' },
  { key: 'recipientBlockX', label: '宛先ブロック X' },
  { key: 'recipientBlockY', label: '宛先ブロック Y' },
  { key: 'senderBlockX', label: '差出人ブロック X' },
  { key: 'senderBlockY', label: '差出人ブロック Y' },
];

function buildAlignmentInputs() {
  const fs = $('alignment');
  for (const f of ALIGN_FIELDS) {
    const row = document.createElement('label');
    row.className = 'align-row';
    const span = document.createElement('span');
    span.textContent = f.label;
    if (f.title) span.title = f.title;
    const input = document.createElement('input');
    input.type = 'number';
    input.step = '0.1';
    if (f.min !== undefined) input.min = String(f.min);
    if (f.max !== undefined) input.max = String(f.max);
    input.value = String(settings.alignment[f.key]);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      if (Number.isFinite(v)) {
        settings.alignment[f.key] = Math.round(v * 10) / 10;
        saveAndRefresh();
      }
    });
    row.append(span, input);
    fs.append(row);
  }
}

// ---------- 設定フォームの結線 ----------
function bindSettings() {
  const bindText = (id: string, apply: (v: string) => void, initial: string) => {
    const el = $<HTMLInputElement>(id);
    el.value = initial;
    el.addEventListener('input', () => { apply(el.value); saveAndRefresh(); });
  };
  bindText('sender-name', (v) => (settings.sender.name = v), settings.sender.name);
  bindText('sender-address', (v) => (settings.sender.address = v), settings.sender.address);
  bindText('sender-address2', (v) => (settings.sender.address2 = v), settings.sender.address2 ?? '');
  bindText('sender-postal', (v) => (settings.sender.postalCode = v.replace(/[^0-9]/g, '')), settings.sender.postalCode);
  const bindCheck = (id: string, apply: (v: boolean) => void, initial: boolean) => {
    const el = $<HTMLInputElement>(id);
    el.checked = initial;
    el.addEventListener('change', () => { apply(el.checked); saveAndRefresh(); });
  };
  bindCheck('sender-show-name', (v) => (settings.sender.showName = v), settings.sender.showName);
  bindCheck('sender-show-address', (v) => (settings.sender.showAddress = v), settings.sender.showAddress);
  bindCheck('sender-show-postal', (v) => (settings.sender.showPostal = v), settings.sender.showPostal);
  bindCheck('kanji-digits', (v) => (settings.kanjiDigits = v), settings.kanjiDigits);
  const honorEl = $<HTMLSelectElement>('honorific-scale');
  honorEl.value = String(normalizeHonorificScale(settings.honorificScale));
  honorEl.addEventListener('change', () => {
    settings.honorificScale = normalizeHonorificScale(Number(honorEl.value));
    saveAndRefresh();
  });
}

// ---------- シートURL取り込み（Phase 2a） ----------
function setSheetMsg(text: string, kind: '' | 'ok' | 'error' = '') {
  const el = $('sheet-msg');
  el.textContent = text;
  el.className = kind ? `note ${kind}` : 'note';
}

async function runSheetImport() {
  const btn = $<HTMLButtonElement>('btn-sheet-import');
  btn.disabled = true;
  setSheetMsg('シートを取り込み中…');
  try {
    const result = await importFromSheet(sheetSource.url, sheetSource.tab);
    recipients = result.recipients;
    selected = new Set(recipients.filter((r) => r.sendFlag === 'send' && !r.hidden).map((r) => r.id));
    await storage.set(RECIPIENTS_KEY, recipients);
    renderList();
    void refreshPreview();
    const send = recipients.filter((r) => r.sendFlag === 'send').length;
    const mourning = recipients.filter((r) => r.sendFlag === 'mourning').length;
    const yearNote = result.yearTabLoaded
      ? `年度タブの印刷済も反映しました（${result.printedCount}件）。`
      : '年度タブは取得できなかったため、マスタのみで取り込みました。';
    setSheetMsg(`取り込み完了: 全${recipients.length}件 / 送付対象${send}件 / 喪中${mourning}件。${yearNote}`, 'ok');
    $('sheet-status').textContent = 'シートから取り込み済み';
  } catch (e) {
    setSheetMsg(e instanceof Error ? e.message : String(e), 'error');
  } finally {
    btn.disabled = false;
  }
}

function bindSheetImport() {
  const urlEl = $<HTMLInputElement>('sheet-url');
  const tabEl = $<HTMLInputElement>('sheet-tab');
  urlEl.value = sheetSource.url;
  tabEl.value = sheetSource.tab;
  // URL・タブ名は変更した瞬間に保存する（取り込みボタンとは独立）
  const saveSource = () => {
    sheetSource = { url: urlEl.value, tab: tabEl.value || DEFAULT_MASTER_TAB };
    void storage.set(SHEET_KEY, sheetSource);
  };
  urlEl.addEventListener('input', saveSource);
  tabEl.addEventListener('input', saveSource);
  $('btn-sheet-import').addEventListener('click', () => void runSheetImport());
  $('btn-sheet-sample').addEventListener('click', () => {
    urlEl.value = SAMPLE_SHEET_URL;
    tabEl.value = DEFAULT_MASTER_TAB;
    saveSource();
    void runSheetImport();
  });
}

// ---------- フォント選択 (OSラジオ + 単一プルダウン, v0.4.11) ----------
function setFontStatus(text: string, ok: boolean) {
  const st = $('font-status');
  st.textContent = text;
  st.className = ok ? 'ok' : 'warn';
}

function setFontNote(text: string, isError = false) {
  const el = $('font-note');
  el.textContent = text;
  el.className = isError ? 'note error' : 'note';
}

/** バイト列を検証してから採用する。埋め込めないフォントは採用せず案内を出す */
async function adoptFont(bytes: ArrayBuffer, displayName: string): Promise<boolean> {
  try {
    await assertEmbeddableFont(bytes);
  } catch (e) {
    fontBytes = undefined;
    setFontStatus(e instanceof Error ? e.message : String(e), false);
    return false;
  }
  fontBytes = bytes;
  setFontStatus(`フォント読み込み済み: ${displayName}`, true);
  void refreshPreview();
  return true;
}

/** フォント未選択状態にする (v0.5.0: 同梱フォント廃止に伴い、案内を出して選択を促す) */
function promptFontSelection(note?: string) {
  fontBytes = undefined;
  setFontStatus('フォントが選択されていません。プルダウンからフォントを選んでください。', false);
  if (note) setFontNote(note);
}

// ローカルフォント一覧の取得状態 (null = 未取得)
let localFonts: LocalFontInfo[] | null = null;
let localFontsLoading: Promise<boolean> | null = null;

/**
 * Local Font Access で一覧取得を試みる。成功したら true。
 * 権限リクエストはユーザージェスチャが要る場合があるため、起動時に失敗しても
 * 致命扱いにせず、プルダウン操作 (focus / pointerdown) のたびに再試行する。
 */
function ensureLocalFonts(): Promise<boolean> {
  if (localFonts) return Promise.resolve(true);
  if (!isLocalFontAccessSupported()) return Promise.resolve(false);
  if (!localFontsLoading) {
    localFontsLoading = (async () => {
      try {
        localFonts = await listLocalFonts();
        return true;
      } catch {
        return false;
      } finally {
        localFontsLoading = null;
      }
    })();
  }
  return localFontsLoading;
}

function updateFontNote() {
  if (!isLocalFontAccessSupported()) {
    setFontNote('このブラウザではローカルフォントを取得できません（Chrome 103以降が必要です）。');
    return;
  }
  if (localFonts) {
    const n = localFontCandidatesForOs(settings.fontOs, localFonts).length;
    setFontNote(n === 0
      ? 'インストール済みの日本語フォントが見つかりませんでした。日本語フォントをPCにインストールしてから選んでください。'
      : 'フォントはPCにインストールされたフォントから選びます。');
    return;
  }
  setFontNote('フォントはPCにインストールされたフォントから選びます。一覧はプルダウンを開いたときに取得します。');
}

/** プルダウンの中身を、現在の OS 区分と取得済み一覧から作り直す (先頭は未選択プレースホルダ) */
function rebuildFontOptions() {
  const sel = $<HTMLSelectElement>('font-select');
  sel.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = FONT_NOT_SELECTED;
  placeholder.textContent = 'フォントを選択してください';
  sel.append(placeholder);
  if (localFonts) {
    for (const f of localFontCandidatesForOs(settings.fontOs, localFonts)) {
      const opt = document.createElement('option');
      opt.value = f.postscriptName;
      opt.textContent = f.label;
      sel.append(opt);
    }
  }
  sel.value = [...sel.options].some((o) => o.value === settings.fontSelection)
    ? settings.fontSelection
    : FONT_NOT_SELECTED;
  updateFontNote();
}

/** 選択値 (postscriptName) のローカルフォントを読み込んで採用する */
async function applyLocalFont(postscriptName: string): Promise<boolean> {
  const info = localFonts?.find((f) => f.postscriptName === postscriptName);
  try {
    const bytes = await getLocalFontBytes(postscriptName);
    return await adoptFont(bytes, info?.label ?? postscriptName);
  } catch (e) {
    fontBytes = undefined;
    setFontStatus(e instanceof Error ? e.message : String(e), false);
    return false;
  }
}

/**
 * 保存済みのフォント選択を起動時に復元する。
 * ローカルフォントを復元できない (一覧が取れない・フォントが無い・埋め込めない)
 * 場合は未選択に戻し、案内を出して選択を促す (v0.5.0: 同梱フォント廃止)。
 */
async function restoreFontSelection() {
  rebuildFontOptions();
  if (settings.fontSelection === FONT_NOT_SELECTED) {
    promptFontSelection();
    // 一覧が取れたら選択肢を増やす (選択はユーザーが行う)
    void ensureLocalFonts().then(() => {
      rebuildFontOptions();
      promptFontSelection();
    });
    return;
  }
  const wanted = settings.fontSelection;
  const loaded = await ensureLocalFonts();
  const exists = loaded && (localFonts?.some((f) => f.postscriptName === wanted) ?? false);
  if (exists && (await applyLocalFont(wanted))) {
    rebuildFontOptions();
    return;
  }
  settings.fontSelection = FONT_NOT_SELECTED;
  await storage.set(SETTINGS_KEY, settings);
  rebuildFontOptions();
  promptFontSelection('前回選択したフォントを取得できなかったため、未選択に戻しました。プルダウンからフォントを選んでください。');
}

function bindFontUi() {
  document.querySelectorAll<HTMLInputElement>('input[name="font-os"]').forEach((el) => {
    el.checked = el.value === settings.fontOs;
    el.addEventListener('change', async () => {
      settings.fontOs = normalizeFontOs(el.value);
      // OSを切り替えたら、現在の選択が新しい候補に無ければ未選択に戻して選択を促す
      if (localFonts && settings.fontSelection !== FONT_NOT_SELECTED) {
        const candidates = localFontCandidatesForOs(settings.fontOs, localFonts);
        if (!candidates.some((f) => f.postscriptName === settings.fontSelection)) {
          settings.fontSelection = FONT_NOT_SELECTED;
          promptFontSelection();
        }
      }
      rebuildFontOptions();
      await storage.set(SETTINGS_KEY, settings);
    });
  });
  const sel = $<HTMLSelectElement>('font-select');
  // 一覧未取得のままプルダウンを開いた操作をきっかけに一覧を取得する
  const kickLoad = () => { void ensureLocalFonts().then(() => rebuildFontOptions()); };
  sel.addEventListener('pointerdown', kickLoad);
  sel.addEventListener('focus', kickLoad);
  sel.addEventListener('change', async () => {
    settings.fontSelection = sel.value || FONT_NOT_SELECTED;
    await storage.set(SETTINGS_KEY, settings);
    if (settings.fontSelection === FONT_NOT_SELECTED) {
      promptFontSelection();
    } else {
      await applyLocalFont(settings.fontSelection);
    }
  });
}

// ---------- 初期化 ----------
async function init() {
  showVersion();
  const savedSheet = await storage.get<SheetSource>(SHEET_KEY);
  if (savedSheet) sheetSource = { url: savedSheet.url ?? '', tab: savedSheet.tab || DEFAULT_MASTER_TAB };
  const saved = await storage.get<AppSettings>(SETTINGS_KEY);
  if (saved) settings = { ...structuredClone(defaultSettings), ...saved, sender: { ...defaultSettings.sender, ...saved.sender }, alignment: { ...defaultSettings.alignment, ...saved.alignment } };
  settings.honorificScale = normalizeHonorificScale(settings.honorificScale);
  // v0.4.12 の移行: はがき種別 (cardType) は年賀状固定にして設定自体を廃止し、
  // 差出人郵便番号の表記選択 (senderPostalMode) も〒表記固定にして廃止した。
  // 旧保存値が残っていても無視し、次回保存時に落ちるようキー自体を除去する
  delete (settings as unknown as Record<string, unknown>).cardType;
  delete (settings as unknown as Record<string, unknown>).senderPostalMode;
  // v0.4.11: フォント設定 (fontOs / fontSelection) の移行。
  // v0.4.10 以前はフォント選択自体を保存していなかった (セッション限りの読み込み)
  // ため、移行対象の保存値は無い。無い場合は UA から OS を推定する。
  // v0.5.0: 同梱フォント廃止に伴い、旧選択値 'bundled' は未選択 ('') に倒す
  if (saved != null && ('fontOs' in saved || 'fontSelection' in saved)) {
    settings.fontOs = normalizeFontOs(settings.fontOs);
    if (typeof settings.fontSelection !== 'string' || settings.fontSelection === 'bundled') {
      settings.fontSelection = FONT_NOT_SELECTED;
    }
  } else {
    settings.fontOs = detectOsFromUserAgent(navigator.userAgent ?? '', navigator.platform ?? '');
    settings.fontSelection = FONT_NOT_SELECTED;
  }
  const savedRecipients = await storage.get<Recipient[]>(RECIPIENTS_KEY);
  if (savedRecipients) {
    // v0.3.x の旧形式 (連名が string[] 等) を現行形式に寄せてから使う
    recipients = savedRecipients.map((r) => normalizeRecipient(r));
    selected = new Set(recipients.filter((r) => r.sendFlag === 'send' && !r.hidden).map((r) => r.id));
  }

  buildAlignmentInputs();
  bindSettings();
  bindSheetImport();
  renderList();

  $<HTMLInputElement>('search').addEventListener('input', renderList);
  $('select-all').addEventListener('click', () => {
    selected = new Set(recipients.filter((r) => r.sendFlag === 'send' && !r.hidden).map((r) => r.id));
    renderList(); void refreshPreview();
  });
  $('select-none').addEventListener('click', () => { selected.clear(); renderList(); });

  $<HTMLInputElement>('csv-file').addEventListener('change', async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const result = recipientsFromXlsx(await file.arrayBuffer());
        recipients = result.recipients;
        const send = recipients.filter((r) => r.sendFlag === 'send').length;
        const mourning = recipients.filter((r) => r.sendFlag === 'mourning').length;
        const yearNote = result.yearTabLoaded
          ? `年度タブの印刷済も反映しました（${result.printedCount}件）。`
          : '年度タブ（YYYY年賀）は無いため、マスタのみで取り込みました。';
        setSheetMsg(
          `Excel取り込み完了: シート「${result.masterSheetName}」全${recipients.length}件 / 送付対象${send}件 / 喪中${mourning}件。${yearNote}`,
          'ok',
        );
      } else {
        recipients = recipientsFromCsv(await file.text());
      }
    } catch (e) {
      setSheetMsg(e instanceof Error ? e.message : String(e), 'error');
      return;
    }
    selected = new Set(recipients.filter((r) => r.sendFlag === 'send' && !r.hidden).map((r) => r.id));
    await storage.set(RECIPIENTS_KEY, recipients);
    renderList();
    void refreshPreview();
  });

  bindFontUi();
  void restoreFontSelection();

  $('btn-generate').addEventListener('click', () => void refreshPreview());
  $('btn-download').addEventListener('click', () => {
    if (!lastPdfBytes) return;
    const url = URL.createObjectURL(new Blob([lastPdfBytes as BlobPart], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'atena.pdf'; a.click();
    URL.revokeObjectURL(url);
  });
  $('btn-print').addEventListener('click', () => {
    if (lastPdfUrl) window.open(lastPdfUrl, '_blank');
  });
  $('btn-test').addEventListener('click', async () => {
    const bytes = await generateTestPdf(settings, fontBytes);
    setPreview(bytes);
    $('preview-msg').textContent = '試し刷りPDFを表示しています（赤枠・5mmグリッド・5cmスケール）。';
  });
}

void init();

# フォントの使い方

フォントは設定ペインの「フォント」欄で選びます（v0.4.11〜）。OS（Mac / Windows）をラジオボタンで選び、フォントのプルダウン（1つだけ）から選択します。

**フォントは拡張に同梱されていません**（v0.5.0〜）。PCにインストールされたフォントから選びます。初期状態は未選択で、フォントを選ぶまで宛名PDFは生成できません（試し刷りPDFはフォントなしでも生成できます）。

- **ローカルフォント**（Local Font Access API、Chrome 103以降）: プルダウンに、OSに応じた候補が並びます
   - Mac: インストール済みフォントのうち日本語フォントのみ
   - Windows: Windows標準の日本語フォント候補（游明朝・游ゴシック・MS明朝・MSゴシック・メイリオ・BIZ UDP明朝/ゴシック）のうち、実際にインストールされているものだけ

選択は保存され、次回起動時に復元されます。復元できない場合は未選択に戻り、選択を促す案内が出ます。
使いたいフォントがプルダウンに出ない場合は、下記 (a) の単体TTFをOSにインストールするか、(b) の手順でTTCから切り出してインストールすると、ローカルフォントとして選べるようになります。

> ℹ️ **CFFベースのフォント（游明朝など）は丸ごと埋め込みになります。**
> CFF系フォントはサブセット化すると日本語グリフが欠落する不具合があるため、拡張側で自動的にフォント全体を埋め込みます。その分PDFファイルが大きくなります（フォントによっては1件あたり数MB〜数十MB）。生成に少し時間がかかるのはこのためです。TTF(glyf)系フォント（しっぽり明朝など）は従来どおりサブセット化され、PDFは小さくなります。

> ⚠️ **TTCコレクション形式（拡張子 `.ttc`）は埋め込めません。**
> pdf-lib / fontkit の制約で、複数書体をまとめたTTCファイルはそのままでは使えません。選んだフォントがTTC由来の場合はエラー表示が出ます。その場合は下記 (a) の単体TTFをインストールするか、(b) の手順でTTCから1書体をTTFに切り出してください。

## (a) Google Fonts 等の単体TTFを使う

1. [Google Fonts](https://fonts.google.com/) で使いたいフォント（例: しっぽり明朝 / Shippori Mincho、Zen Old Mincho など）を開く
2. 「Download family」等でダウンロードし、zipを展開する
3. 中の `.ttf` ファイル（可変フォント版ではなく、できれば静的フォント版）をOSにインストールする（macOS: Font Book でインストール / Windows: 右クリック→インストール）
4. 拡張を再読み込みし、設定の「フォント」プルダウンから選ぶ

GitHub の google/fonts リポジトリから個別の `.ttf` を直接取得しても構いません。

## (b) macOSのTTCから1書体をTTFに切り出す

macOS標準の「クレー」などはTTC形式で入っています（例: `/System/Library/Fonts/Supplemental/Klee.ttc`、ヒラギノ系は `/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc` など）。
[fontTools](https://fonttools.readthedocs.io/)（Python）で1書体だけを取り出せます。

### 手順

```sh
pip install fonttools
```

TTCに含まれる書体の一覧を確認します:

```python
from fontTools.ttLib import TTCollection

ttc = TTCollection("/System/Library/Fonts/Supplemental/Klee.ttc")
for i, font in enumerate(ttc.fonts):
    # nameID 6 = PostScript名, 4 = フルネーム, 1 = ファミリー名
    print(i, font["name"].getDebugName(6), "/", font["name"].getDebugName(4))
```

使いたい書体のインデックス（例では先頭の `0`）をTTFとして保存します:

```python
from fontTools.ttLib import TTCollection

ttc = TTCollection("/System/Library/Fonts/Supplemental/Klee.ttc")
ttc.fonts[0].save("Klee-Regular.ttf")
print("saved: Klee-Regular.ttf")
```

保存した `Klee-Regular.ttf` をOSにインストール（macOS: Font Book でインストール）してから、拡張の設定「フォント」プルダウンで選んでください。

### 注意

- 切り出したフォントファイルは**個人利用の範囲**で使ってください。フォントのライセンス上、切り出したファイルを再配布（他の人への譲渡・公開）してはいけません
- プルダウンで選んだローカルフォントがTTC由来の場合も、内部のバイト列はTTCのため埋め込めません。その場合はこの切り出し手順で作ったTTFファイルをインストールして使ってください

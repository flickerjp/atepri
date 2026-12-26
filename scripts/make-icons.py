#!/usr/bin/env python3
"""あてプリのアイコン (public/icons/icon-{16,32,48,128}.png) を生成する。

意匠 (2026-12-26 Tone確定):
  朱赤 (214,48,38) の地に、白抜きの「あ」一文字 (明朝太字)。
  文字のインク実寸 (バウンディングボックス) の中心をキャンバス中心に一致させ、
  インクの高さはキャンバスの 58% とする。位置オフセットは付けない
  (ツールバー表示で下げすぎに見えたため、確定版はオフセットなし)。

フォントは Noto Serif CJK Bold を想定 (無ければ fc-list の明朝系にフォールバック)。
使い方: python3 scripts/make-icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "icons"
CANVAS = 1024
VERMILLION = (214, 48, 38)
GLYPH = "あ"
INK_HEIGHT_RATIO = 0.58
SIZES = (16, 32, 48, 128)

FONT_CANDIDATES = [
    "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSerifCJK-Bold.ttc",
]


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            # Noto CJK TTC の index 0 は JP フェイス
            return ImageFont.truetype(path, size, index=0)
    raise SystemExit(f"明朝フォントが見つかりません: {FONT_CANDIDATES}")


def main() -> None:
    # 大きめに描いてインクの実寸を測る
    tmp = Image.new("RGBA", (1400, 1400), (0, 0, 0, 0))
    td = ImageDraw.Draw(tmp)
    td.text((700, 700), GLYPH, font=load_font(760), fill=(255, 255, 255, 255), anchor="mm")
    glyph = tmp.crop(tmp.getbbox())

    target_h = int(CANVAS * INK_HEIGHT_RATIO)
    scale = target_h / glyph.height
    glyph = glyph.resize((round(glyph.width * scale), target_h), Image.LANCZOS)

    img = Image.new("RGB", (CANVAS, CANVAS), VERMILLION)
    img.paste(glyph, ((CANVAS - glyph.width) // 2, (CANVAS - glyph.height) // 2), glyph)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for sz in SIZES:
        img.resize((sz, sz), Image.LANCZOS).save(OUT_DIR / f"icon-{sz}.png")
        print(f"wrote {OUT_DIR / f'icon-{sz}.png'}")


if __name__ == "__main__":
    main()

import json
import os
import sys
from pathlib import Path

os.environ["FONTCONFIG_FILE"] = str(Path(__file__).with_name("fonts.conf"))

import cairo
import gi

gi.require_version("Pango", "1.0")
gi.require_version("PangoCairo", "1.0")
from gi.repository import Pango, PangoCairo

WIDTH, HEIGHT, MARGIN = 595, 842, 48


def render(data):
    surface = cairo.PDFSurface(sys.stdout.buffer, WIDTH, HEIGHT)
    context = cairo.Context(surface)
    y = MARGIN

    def reserve(height):
        nonlocal y
        if height > HEIGHT - 2 * MARGIN:
            raise ValueError("Ticket field exceeds the page height")
        if y + height > HEIGHT - MARGIN:
            context.show_page()
            y = MARGIN

    def make_layout(value, size):
        if "\0" in value:
            raise ValueError("NUL in ticket text")
        layout = PangoCairo.create_layout(context)
        layout.set_width((WIDTH - 2 * MARGIN) * Pango.SCALE)
        layout.set_wrap(Pango.WrapMode.WORD_CHAR)
        layout.set_font_description(
            Pango.FontDescription.from_string(f"Noto Sans,Noto Sans Arabic {size}")
        )
        layout.set_text(value, -1)
        if layout.get_unknown_glyphs_count():
            raise ValueError("Unsupported glyph in ticket")
        _, logical = layout.get_pixel_extents()
        return layout, logical.height

    def block(lines, gap):
        nonlocal y
        layouts = [make_layout(value, size) for value, size in lines]
        reserve(sum(height for _, height in layouts))
        for layout, height in layouts:
            context.move_to(MARGIN, y)
            PangoCairo.show_layout(context, layout)
            y += height
        y += gap

    block([("Younity ticket", 16)], 12)
    block([(data["title"], 24)], 16)
    for label, value in data["fields"]:
        block([(label, 10), (value, 12)], 8)

    qr = data.get("qr")
    if qr:
        reserve(250)
        block([("Present this QR code at check-in.", 12)], 8)
        module = 216 / (len(qr) + 8)
        for row, cells in enumerate(qr):
            for col, dark in enumerate(cells):
                if dark:
                    context.rectangle(
                        MARGIN + (col + 4) * module,
                        y + (row + 4) * module,
                        module,
                        module,
                    )
        context.set_antialias(cairo.ANTIALIAS_NONE)
        context.fill()
    surface.finish()


if __name__ == "__main__":
    payload = sys.stdin.buffer.read(32769)
    if len(payload) > 32768:
        raise ValueError("Ticket input exceeds the byte limit")
    render(json.loads(payload))

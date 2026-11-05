"""Generates icons/*.png with only the standard library: a die on a purple rounded square."""
import pathlib
import struct
import zlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "icons"
SAMPLES = 4  # supersampling per axis, for smooth edges
PIPS = [(-0.3, -0.3), (0.3, -0.3), (0, 0), (-0.3, 0.3), (0.3, 0.3)]


def rounded(x, y, half, radius):
    dx, dy = max(abs(x) - half + radius, 0), max(abs(y) - half + radius, 0)
    return dx * dx + dy * dy <= radius * radius


def shade(x, y):
    """x and y run from -1 to 1. Returns RGBA for that point."""
    if any((x - px) ** 2 + (y - py) ** 2 < 0.018 for px, py in PIPS):
        return (91, 75, 255, 255)
    if rounded(x, y, 0.62, 0.16):
        return (245, 245, 255, 255)
    if rounded(x, y, 0.98, 0.28):
        t = (y + 1) / 2
        return (int(140 - 50 * t), int(120 - 45 * t), 255, 255)
    return (0, 0, 0, 0)


def pixel(px, py, size):
    total = [0, 0, 0, 0]
    for sy in range(SAMPLES):
        for sx in range(SAMPLES):
            x = (px + (sx + 0.5) / SAMPLES) / size * 2 - 1
            y = (py + (sy + 0.5) / SAMPLES) / size * 2 - 1
            for i, value in enumerate(shade(x, y)):
                total[i] += value
    return bytes(v // SAMPLES ** 2 for v in total)


def png(size):
    raw = b"".join(
        b"\0" + b"".join(pixel(x, y, size) for x in range(size)) for y in range(size)
    )

    def chunk(tag, data):
        body = struct.pack(">I", len(data)) + tag + data
        return body + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    )


for s in (16, 48, 128):
    (OUT / f"{s}.png").write_bytes(png(s))

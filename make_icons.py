"""Generates the extension icons with only the standard library: python3 make_icons.py"""
import struct
import zlib


def png(size):
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            cx = abs(x - size / 2) / (size / 2)
            cy = abs(y - size / 2) / (size / 2)
            inside = max(cx, cy) < 0.92 and (cx ** 4 + cy ** 4) < 0.85  # rounded square
            pad = cx < 0.28 and cy < 0.28  # lighter center square
            if not inside:
                row += bytes([0, 0, 0, 0])
            elif pad:
                row += bytes([240, 240, 255, 255])
            else:
                row += bytes([124, 108, 255, 255])
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


for s in (16, 48, 128):
    with open(f"icons/{s}.png", "wb") as f:
        f.write(png(s))

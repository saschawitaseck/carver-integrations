#!/usr/bin/env python3
"""Write simple PNG icons for the marketplace packages."""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, width: int, height: int, pixels: list[tuple[int, int, int, int]]) -> None:
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            raw.extend(pixels[y * width + x])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def color_icon(size: int) -> list[tuple[int, int, int, int]]:
    pixels: list[tuple[int, int, int, int]] = []
    cx = cy = size / 2
    radius = size * 0.42
    for y in range(size):
        for x in range(size):
            dx = x + 0.5 - cx
            dy = y + 0.5 - cy
            dist = (dx * dx + dy * dy) ** 0.5
            if dist <= radius:
                pixels.append((31, 77, 58, 255))
            else:
                pixels.append((246, 241, 232, 255))
            # Draw a simple C mark
            if radius * 0.35 <= dist <= radius * 0.72 and not (dx > 0 and abs(dy) < radius * 0.28):
                pixels[-1] = (246, 241, 232, 255)
    return pixels


def outline_icon(size: int) -> list[tuple[int, int, int, int]]:
    pixels: list[tuple[int, int, int, int]] = []
    cx = cy = size / 2
    radius = size * 0.42
    for y in range(size):
        for x in range(size):
            dx = x + 0.5 - cx
            dy = y + 0.5 - cy
            dist = (dx * dx + dy * dy) ** 0.5
            on_ring = radius * 0.72 <= dist <= radius * 0.92
            on_c = radius * 0.38 <= dist <= radius * 0.62 and not (dx > 0 and abs(dy) < radius * 0.28)
            if on_ring or on_c:
                pixels.append((255, 255, 255, 255))
            else:
                pixels.append((0, 0, 0, 0))
    return pixels


def main() -> None:
    m365 = ROOT / "packages" / "microsoft365" / "appPackage"
    write_png(m365 / "color.png", 192, 192, color_icon(192))
    write_png(m365 / "outline.png", 32, 32, outline_icon(32))
    for package in ("quickbooks", "square", "highlevel"):
        write_png(ROOT / "packages" / package / "logo.png", 192, 192, color_icon(192))


if __name__ == "__main__":
    main()

"""PDF text layer to hOCR with placeholder markers.

Pure functions only: input is the list of words pdfplumber returns for
one page, output is the hOCR document for that page.
"""

import re
from html import escape
from operator import itemgetter
from typing import Any

from pdfplumber.utils import cluster_objects

PDF_HTML_TAG = "pdf-html"

# "#name": the "#" must not follow a word character or another "#", and
# the name must not run into other letters ("#naïve" is not "#na").
PLACEHOLDER_RE = re.compile(r"(?<![\w#])#([A-Za-z_][A-Za-z0-9_]*)(?!\w)")

# Words whose bottoms are this close (PDF points) are on one line.
LINE_TOLERANCE = 3

# A line that starts lower than this share of the previous line height
# below the previous line starts a new block.
BLOCK_GAP_RATIO = 0.7

Word = dict[str, Any]
Box = tuple[float, float, float, float]


def _box(item: Word) -> Box:
    return (item["x0"], item["top"], item["x1"], item["bottom"])


def _union(boxes: list[Box]) -> Box:
    return (
        min(box[0] for box in boxes),
        min(box[1] for box in boxes),
        max(box[2] for box in boxes),
        max(box[3] for box in boxes),
    )


def _slice_box(word: Word, start: int, end: int) -> Box:
    """Box of word["text"][start:end], exact when chars are known."""
    text = word["text"]
    owners = [char for char in word.get("chars") or [] for _ in char["text"]]
    if len(owners) == len(text):
        return _union([_box(char) for char in owners[start:end]])
    # No per-character boxes: split the word box by character count.
    x0, top, x1, bottom = _box(word)
    step = (x1 - x0) / max(len(text), 1)
    return (x0 + step * start, top, x0 + step * end, bottom)


def split_placeholders(word: Word) -> list[Word]:
    """Split a word into text and placeholder parts.

    Each part has "text", the box keys and "placeholder" (key or None).
    """
    text = word["text"]
    spans: list[tuple[int, int, str | None]] = []
    position = 0
    for match in PLACEHOLDER_RE.finditer(text):
        if match.start() > position:
            spans.append((position, match.start(), None))
        spans.append((match.start(), match.end(), match.group(1)))
        position = match.end()
    if position < len(text):
        spans.append((position, len(text), None))

    parts = []
    for start, end, key in spans:
        x0, top, x1, bottom = _slice_box(word, start, end)
        parts.append(
            {
                "text": text[start:end],
                "x0": x0,
                "top": top,
                "x1": x1,
                "bottom": bottom,
                "placeholder": key,
            }
        )
    return parts


def group_lines(words: list[Word]) -> list[list[Word]]:
    """Group words into lines by baseline, top to bottom, left to right."""
    lines = cluster_objects(words, itemgetter("bottom"), LINE_TOLERANCE)
    lines.sort(key=lambda line: min(word["top"] for word in line))
    return [sorted(line, key=itemgetter("x0")) for line in lines]


def group_blocks(lines: list[list[Word]]) -> list[list[list[Word]]]:
    """Group lines into blocks; a large vertical gap starts a block."""
    blocks: list[list[list[Word]]] = []
    bottom = height = 0.0
    for line in lines:
        box = _union([_box(word) for word in line])
        if not blocks or box[1] - bottom > BLOCK_GAP_RATIO * height:
            blocks.append([])
        blocks[-1].append(line)
        bottom, height = box[3], box[3] - box[1]
    return blocks


def page_to_hocr(words: list[Word], page_box: Box, page_num: int) -> str:
    """Build the hOCR document of one page.

    Bboxes are in [0, 1000], relative to page_box: the part of the page
    that is rendered as its image.
    """
    left, upper = page_box[0], page_box[1]
    width, height = page_box[2] - left, page_box[3] - upper

    def title(box: Box) -> str:
        scaled = (
            (box[0] - left) / width,
            (box[1] - upper) / height,
            (box[2] - left) / width,
            (box[3] - upper) / height,
        )
        values = [max(0, min(1000, round(value * 1000))) for value in scaled]
        return "bbox " + " ".join(str(value) for value in values)

    out = [
        "<!DOCTYPE html>",
        "<html>",
        "<head>",
        "<title></title>",
        '<meta http-equiv="Content-Type" content="text/html;charset=utf-8">',
        f"<meta name='ocr-system' content='{PDF_HTML_TAG}'>",
        "<meta name='ocr-capabilities' content='ocr_photo ocr_page "
        "ocr_carea ocr_par ocr_line ocrx_word'>",
        "</head>",
        "<body>",
        f"<div class='ocr_page' id='page_{page_num}' "
        f"title='bbox 0 0 1000 1000; ppageno {page_num - 1}'>",
    ]
    line_id = word_id = 0
    blocks = group_blocks(group_lines(words))
    for block_id, block in enumerate(blocks, start=1):
        block_title = title(
            _union([_box(word) for line in block for word in line])
        )
        out.append(
            f"<div class='ocr_carea' id='block_{page_num}_{block_id}' "
            f"title='{block_title}'>"
        )
        out.append(
            f"<p class='ocr_par' id='par_{page_num}_{block_id}' "
            f"title='{block_title}'>"
        )
        for line in block:
            line_id += 1
            line_title = title(_union([_box(word) for word in line]))
            rendered = []
            for word in line:
                pieces = []
                for part in split_placeholders(word):
                    word_id += 1
                    key = part["placeholder"]
                    marker = f" data-placeholder='{key}'" if key else ""
                    # The API rejects NUL, which broken fonts can produce.
                    text = escape(part["text"].replace("\x00", ""))
                    pieces.append(
                        f"<span class='ocrx_word' "
                        f"id='word_{page_num}_{word_id}' "
                        f"title='{title(_box(part))}'{marker}>"
                        f"{text}</span>"
                    )
                rendered.append("".join(pieces))
            out.append(
                f"<span class='ocr_line' id='line_{page_num}_{line_id}' "
                f"title='{line_title}'>{' '.join(rendered)}</span>"
            )
        out.append("</p>")
        out.append("</div>")
    out += ["</div>", "</body>", "</html>"]
    return "\n".join(out)

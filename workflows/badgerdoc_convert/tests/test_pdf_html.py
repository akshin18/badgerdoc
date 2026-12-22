import re
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from tests.pdf_factory import make_pdf

from badgerdoc_convert.activities import pdf_html as activity_module
from badgerdoc_convert.activities.pdf_html import (
    convert_pdf_to_hocr,
    pdf_to_hocr_pages,
)
from badgerdoc_convert.pdf_html import page_to_hocr, split_placeholders

SAMPLE = [
    [
        (72, 720, 18, "Service agreement"),
        (72, 680, 12, "Dear #client_name, this agreement starts on"),
        (72, 664, 12, "#start_date and is signed by #client_name."),
        (72, 600, 12, "Written in C# with a#b and #123 and ##x."),
    ],
    [(72, 720, 12, "Total due: #amount")],
]


def _word(text: str) -> dict:
    return {
        "text": text,
        "x0": 0.0,
        "x1": 10.0 * len(text),
        "top": 0.0,
        "bottom": 10.0,
    }


def _keys(text: str) -> list[str | None]:
    return [part["placeholder"] for part in split_placeholders(_word(text))]


@pytest.mark.parametrize(
    "text, expected",
    [
        ("#client_name", ["client_name"]),
        ("#name,", ["name", None]),
        ("(#a/#b)", [None, "a", None, "b", None]),
        ("C#", [None]),
        ("a#b", [None]),
        ("##x", [None]),
        ("#123", [None]),
        ("#naïve", [None]),
        ("plain", [None]),
    ],
)
def test_placeholder_grammar(text, expected):
    assert _keys(text) == expected


def test_split_keeps_text_and_excludes_punctuation_from_box():
    word = _word("#name,")
    word["chars"] = [
        {
            "text": char,
            "x0": 10.0 * i,
            "x1": 10.0 * (i + 1),
            "top": 0.0,
            "bottom": 10.0,
        }
        for i, char in enumerate(word["text"])
    ]
    placeholder, comma = split_placeholders(word)
    assert (placeholder["text"], comma["text"]) == ("#name", ",")
    assert (placeholder["x0"], placeholder["x1"]) == (0.0, 50.0)
    assert (comma["x0"], comma["x1"]) == (50.0, 60.0)


def test_pdf_to_hocr_pages_marks_placeholders_with_boxes():
    pages = pdf_to_hocr_pages(BytesIO(make_pdf(SAMPLE)))

    assert len(pages) == 2
    first = pages[0]
    assert re.findall(r"data-placeholder='(\w+)'", first) == [
        "client_name",
        "start_date",
        "client_name",
    ]
    assert "data-placeholder='amount'>#amount</span>" in pages[1]
    # heading, paragraph (two lines) and the last line are three blocks
    assert first.count("class='ocr_carea'") == 3
    assert first.count("class='ocr_line'") == 4
    assert "id='page_1' title='bbox 0 0 1000 1000; ppageno 0'" in first
    # the comma after the placeholder is a separate, adjacent word
    assert re.search(r">#client_name</span><span[^>]*>,</span>", first)

    boxes = [
        tuple(map(int, match))
        for match in re.findall(r"bbox (\d+) (\d+) (\d+) (\d+)", first)
    ]
    assert all(
        0 <= x0 <= x1 <= 1000 and 0 <= y0 <= y1 <= 1000
        for x0, y0, x1, y1 in boxes
    )
    # "Dear " precedes the placeholder: it starts right of the margin
    name_box = re.search(
        r"title='bbox (\d+) \d+ \d+ \d+' data-placeholder='client_name'",
        first,
    )
    assert name_box and int(name_box.group(1)) > round(72 / 612 * 1000)


def test_page_to_hocr_escapes_text():
    word = _word("<b>&")
    assert "&lt;b&gt;&amp;" in page_to_hocr([word], (0, 0, 100, 100), 1)


def _lines(content: str) -> list[str]:
    return [
        re.sub(r"<[^>]+>", "", line).strip()
        for line in re.findall(r"<span class='ocr_line'.*</span>", content)
    ]


def test_boxes_are_relative_to_the_crop_box():
    # The page image is rendered from the CropBox, not the MediaBox.
    pdf = make_pdf([[(72, 720, 12, "#name")]], "/CropBox [50 300 562 792] ")
    (content,) = pdf_to_hocr_pages(BytesIO(pdf))
    x0, y0, _, y1 = map(
        int, re.search(r"bbox (\d+) (\d+) (\d+) (\d+)' data", content).groups()
    )
    assert x0 == round((72 - 50) / 512 * 1000)
    assert 115 < y0 < y1 < 160


def test_small_lines_next_to_a_tall_word_stay_separate():
    pdf = make_pdf(
        [
            [
                (72, 700, 40, "TITLE"),
                (300, 722, 10, "first line #a"),
                (300, 704, 10, "second line #b"),
            ]
        ]
    )
    (content,) = pdf_to_hocr_pages(BytesIO(pdf))
    assert _lines(content) == ["TITLE", "first line #a", "second line #b"]


def test_placeholder_found_when_small_text_has_no_space_glyphs():
    # 2.78pt is the width of a Helvetica space at 10pt.
    pdf = make_pdf([[(72, 720, 10, "Dear"), (96.45, 720, 10, "#client_name")]])
    (content,) = pdf_to_hocr_pages(BytesIO(pdf))
    assert "data-placeholder='client_name'" in content


def test_page_to_hocr_drops_null_characters():
    # The API rejects content with NUL (broken ToUnicode maps produce it).
    assert "\x00" not in page_to_hocr([_word("a\x00b")], (0, 0, 100, 100), 1)


def test_pdf_without_text_layer_gives_no_pages():
    assert pdf_to_hocr_pages(BytesIO(make_pdf([[]]))) == []


@pytest.fixture(name="api")
def fixture_api(monkeypatch):
    """Mocks of the Badgerdoc API calls; call it with the PDF to serve."""
    api = SimpleNamespace(
        create=AsyncMock(return_value=MagicMock(id=7)),
        page=AsyncMock(),
        finish=AsyncMock(),
    )
    for name, mock in (
        ("badgerdoc_get_document", AsyncMock()),
        ("badgerdoc_create_extraction", api.create),
        ("badgerdoc_create_extraction_page", api.page),
        ("badgerdoc_finish_extraction", api.finish),
    ):
        monkeypatch.setattr(activity_module, name, mock)
    monkeypatch.setattr(
        activity_module.activity,
        "info",
        lambda: MagicMock(workflow_id="wf-1"),
    )

    def serve(pdf_bytes: bytes):
        async def download(buffer, _document):
            buffer.write(pdf_bytes)

        monkeypatch.setattr(
            activity_module.badgerdoc_http, "badgerdoc_download", download
        )
        return api

    return serve


@pytest.mark.asyncio
async def test_convert_pdf_to_hocr_creates_completed_extraction(api):
    mocks = api(make_pdf(SAMPLE))

    result = await convert_pdf_to_hocr(123)

    request = mocks.create.await_args.args[0]
    assert (request.document_id, request.tags) == (123, ["pdf-html"])
    assert request.temporal_job_id == "wf-1"
    pages = [call.args[0].page_number for call in mocks.page.await_args_list]
    assert pages == [1, 2]
    assert mocks.finish.await_args.args[0].extraction_id == 7
    assert (result.extraction_id, result.pages_converted) == (7, 2)


@pytest.mark.asyncio
async def test_convert_pdf_to_hocr_skips_pdf_without_text(api):
    mocks = api(make_pdf([[]]))

    result = await convert_pdf_to_hocr(123)

    mocks.create.assert_not_awaited()
    assert result.extraction_id is None

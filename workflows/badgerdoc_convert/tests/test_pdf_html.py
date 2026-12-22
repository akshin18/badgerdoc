import re
from io import BytesIO
from unittest.mock import AsyncMock, MagicMock, patch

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
    assert "&lt;b&gt;&amp;" in page_to_hocr([word], 100, 100, 1)


def test_pdf_without_text_layer_gives_no_pages():
    assert pdf_to_hocr_pages(BytesIO(make_pdf([[]]))) == []


def _patched_api(pdf_bytes: bytes):
    async def download(buffer, _document):
        buffer.write(pdf_bytes)

    return (
        patch.object(
            activity_module,
            "badgerdoc_get_document",
            new=AsyncMock(return_value=MagicMock()),
        ),
        patch.object(
            activity_module.badgerdoc_http,
            "badgerdoc_download",
            new=AsyncMock(side_effect=download),
        ),
        patch.object(
            activity_module,
            "badgerdoc_create_extraction",
            new=AsyncMock(return_value=MagicMock(id=7)),
        ),
        patch.object(
            activity_module,
            "badgerdoc_create_extraction_page",
            new=AsyncMock(),
        ),
        patch.object(
            activity_module, "badgerdoc_finish_extraction", new=AsyncMock()
        ),
        patch.object(
            activity_module.activity,
            "info",
            return_value=MagicMock(workflow_id="wf-1"),
        ),
    )


@pytest.mark.asyncio
async def test_convert_pdf_to_hocr_creates_completed_extraction():
    patches = _patched_api(make_pdf(SAMPLE))
    with (
        patches[0],
        patches[1],
        patches[2] as create,
        patches[3] as page,
        patches[4] as finish,
        patches[5],
    ):
        result = await convert_pdf_to_hocr(123)

    request = create.await_args.args[0]
    assert (request.document_id, request.tags) == (123, ["pdf-html"])
    assert request.temporal_job_id == "wf-1"
    assert [call.args[0].page_number for call in page.await_args_list] == [
        1,
        2,
    ]
    assert finish.await_args.args[0].extraction_id == 7
    assert (result.extraction_id, result.pages_converted) == (7, 2)
    assert result.placeholders_found == 4


@pytest.mark.asyncio
async def test_convert_pdf_to_hocr_skips_pdf_without_text():
    patches = _patched_api(make_pdf([[]]))
    with (
        patches[0],
        patches[1],
        patches[2] as create,
        patches[3],
        patches[4],
        patches[5],
    ):
        result = await convert_pdf_to_hocr(123)

    create.assert_not_awaited()
    assert result.extraction_id is None

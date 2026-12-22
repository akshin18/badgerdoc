import asyncio
import logging
from dataclasses import dataclass
from io import BytesIO
from typing import BinaryIO

import pdfplumber
from temporalio import activity

from badgerdoc_common import badgerdoc_http
from badgerdoc_common.activities.document import badgerdoc_get_document
from badgerdoc_common.activities.extraction import (
    CreateExtractionPageRequest,
    CreateExtractionRequest,
    FinishExtractionRequest,
    badgerdoc_create_extraction,
    badgerdoc_create_extraction_page,
    badgerdoc_finish_extraction,
)
from badgerdoc_convert.pdf_html import PDF_HTML_TAG, page_to_hocr

logger = logging.getLogger(__name__)


@dataclass
class PDFHTMLConvertResult:
    extraction_id: int | None
    pages_converted: int
    placeholders_found: int


def pdf_to_hocr_pages(buffer: BinaryIO) -> list[str]:
    """hOCR per page; empty list when the PDF has no text layer."""
    pages = []
    has_text = False
    with pdfplumber.open(buffer) as pdf:
        for page_num, page in enumerate(pdf.pages, start=1):
            words = page.extract_words(return_chars=True)
            has_text = has_text or bool(words)
            pages.append(
                page_to_hocr(
                    words,
                    float(page.width),
                    float(page.height),
                    page_num,
                    origin=(float(page.bbox[0]), float(page.bbox[1])),
                )
            )
    return pages if has_text else []


@activity.defn
async def convert_pdf_to_hocr(document_id: int) -> PDFHTMLConvertResult:
    document = await badgerdoc_get_document(document_id)
    buffer = BytesIO()
    await badgerdoc_http.badgerdoc_download(buffer, document)
    buffer.seek(0)

    pages = await asyncio.to_thread(pdf_to_hocr_pages, buffer)
    if not pages:
        logger.info("Document %s has no text layer, skipping", document_id)
        return PDFHTMLConvertResult(None, 0, 0)

    extraction = await badgerdoc_create_extraction(
        CreateExtractionRequest(
            document_id=document_id,
            temporal_job_id=activity.info().workflow_id,
            tags=[PDF_HTML_TAG],
        )
    )
    for page_num, content in enumerate(pages, start=1):
        await badgerdoc_create_extraction_page(
            CreateExtractionPageRequest(
                extraction_id=extraction.id,
                page_number=page_num,
                content=content,  # type: ignore[arg-type]
            )
        )
    await badgerdoc_finish_extraction(FinishExtractionRequest(extraction.id))

    placeholders_found = sum(
        content.count("data-placeholder=") for content in pages
    )
    logger.info(
        "Document %s converted to hOCR: %d pages, %d placeholders",
        document_id,
        len(pages),
        placeholders_found,
    )
    return PDFHTMLConvertResult(extraction.id, len(pages), placeholders_found)

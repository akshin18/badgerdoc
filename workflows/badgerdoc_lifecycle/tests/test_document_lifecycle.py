from unittest.mock import MagicMock

from badgerdoc_common.badgerdoc_event import BadgerdocEvent
from badgerdoc_lifecycle.document_lifecycle import BadgerdocLifecycleWorkflow


def test_child_workflow_ids_differ_per_registry_entry():
    """Two workflows matching one event must not share a child ID."""
    event = BadgerdocEvent(
        event_entity="document",
        event_type="on_create",
        document_type="pdf",
        document_id=86,
        supported_workflows=[],
    )
    lifecycle = BadgerdocLifecycleWorkflow()

    png_id = lifecycle.generate_workflow_id(event, MagicMock(id=10))
    html_id = lifecycle.generate_workflow_id(event, MagicMock(id=17))

    assert png_id != html_id
    assert png_id == (
        "badgerdoc-lifecycle-document-86-document-on_create-triggered-86-10"
    )

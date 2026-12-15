from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from PIL import Image

from app.services.gemini_api import generate_gemini_content, prepare_image_for_gemini


def settings():
    return SimpleNamespace(
        GEMINI_API_KEY="test-key",
        VASTU_VISION_MODEL="gemini-test",
        VASTU_VISION_TIMEOUT_SECONDS=30,
    )


def test_prepare_image_for_gemini_resizes_and_compresses_to_jpeg():
    source = BytesIO()
    Image.new("RGB", (2400, 1200), color="#C6A75E").save(source, format="PNG")

    image_bytes, content_type = prepare_image_for_gemini(source.getvalue())

    with Image.open(BytesIO(image_bytes)) as prepared:
        assert prepared.format == "JPEG"
        assert prepared.size == (1536, 768)
    assert content_type == "image/jpeg"
    assert len(image_bytes) < len(source.getvalue())


@pytest.mark.asyncio
async def test_generate_gemini_content_retries_http_503_once():
    responses = [503, 200]
    requests = []

    class MockResponse:
        def __init__(self, status_code):
            self.status_code = status_code

    class MockAsyncClient:
        def __init__(self, timeout):
            assert timeout == 30

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def post(self, url, headers, json):
            requests.append((url, headers, json))
            return MockResponse(responses.pop(0))

    with (
        patch("app.services.gemini_api.httpx.AsyncClient", MockAsyncClient),
        patch("app.services.gemini_api.asyncio.sleep", new_callable=AsyncMock) as sleep,
    ):
        response = await generate_gemini_content(settings(), {"contents": []})

    assert response.status_code == 200
    assert len(requests) == 2
    assert requests[0][0].endswith("/gemini-test:generateContent")
    assert requests[0][1]["x-goog-api-key"] == "test-key"
    sleep.assert_awaited_once()

import asyncio
import json
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import pytest
from PIL import Image
from pydantic import ValidationError

from app.schemas.room_scene import RoomSceneDescription
from app.schemas.room_scene import SceneAnalysisRequest
from app.routes.design import analyze_design_image_scene
from app.services.room_scene_analyzer import (
    RoomImageInput,
    RoomSceneAnalysisError,
    RoomSceneAnalyzer,
)


def settings(api_key="test-key"):
    return SimpleNamespace(
        GEMINI_API_KEY=api_key,
        VASTU_VISION_MODEL="gemini-test",
        VASTU_VISION_TIMEOUT_SECONDS=30,
    )


def jpeg_image():
    buffer = BytesIO()
    Image.new("RGB", (4, 3), color="#C6A75E").save(buffer, format="JPEG")
    return buffer.getvalue()


def valid_scene():
    return {
        "roomType": "bedroom",
        "style": "warm contemporary",
        "dimensions": {"width": 4.2, "length": 4.8, "height": 2.8},
        "walls": {"color": "#EEE8DF", "material": "paint"},
        "floor": {"color": "#A77B50", "material": "wood"},
        "furniture": [
            {
                "id": "bed-1",
                "type": "bed",
                "position": [0, 0, -0.3],
                "size": [1.8, 0.75, 2.1],
                "rotation": 0,
                "color": "#D8C6A8",
                "accentColor": "#F1EBDD",
                "material": "fabric",
            }
        ],
        "openings": {"windows": [], "doors": []},
        "palette": ["#EEE8DF", "#A77B50"],
        "limitations": ["Unseen areas are estimated."],
    }


def test_room_scene_schema_rejects_furniture_outside_room():
    payload = valid_scene()
    payload["furniture"][0]["position"] = [5, 0, 0]

    with pytest.raises(ValidationError, match="outside the room bounds"):
        RoomSceneDescription.model_validate(payload)


def test_room_scene_schema_validates_four_wall_openings_and_architectural_features():
    payload = valid_scene()
    payload["openings"] = {
        "windows": [{
            "wall": "front",
            "featureType": "window",
            "offset": 0.25,
            "width": 1.2,
            "height": 1.1,
            "sillHeight": 0.8,
            "color": "#80694A",
            "associatedPhotoIds": ["photo-front"],
            "confidence": 0.9,
            "visibility": "directly_visible",
        }],
        "doors": [{
            "wall": "right",
            "featureType": "open_passageway",
            "offset": -0.3,
            "width": 0.9,
            "height": 2.1,
            "sillHeight": 0,
            "color": "#80694A",
            "associatedPhotoIds": ["photo-side"],
            "confidence": 0.7,
            "visibility": "estimated",
        }],
    }
    payload["architecturalDetails"] = [{
        "featureType": "curtain",
        "associatedPhotoIds": ["photo-front"],
        "wall": "front",
        "offset": 0.25,
        "width": 1.5,
        "height": 1.7,
        "heightAboveFloor": 0.8,
        "confidence": 0.8,
        "visibility": "directly_visible",
        "description": "Linen curtain around the front window",
    }]

    scene = RoomSceneDescription.model_validate(payload)

    assert scene.openings.windows[0].wall == "front"
    assert scene.openings.doors[0].feature_type == "open_passageway"
    assert scene.architectural_details[0].associated_photo_ids == ["photo-front"]


def test_room_scene_resolves_major_furniture_overlap():
    payload = valid_scene()
    payload["furniture"].append({
        "id": "wardrobe-1",
        "type": "wardrobe",
        "position": [0, 0, -0.3],
        "size": [1.2, 2.1, 0.6],
        "rotation": 0,
        "color": "#A68B6A",
        "material": "wood",
    })
    scene = RoomSceneDescription.model_validate(payload)

    resolved = RoomSceneAnalyzer._resolve_major_furniture_overlaps(scene)

    bed, wardrobe = resolved.furniture
    assert wardrobe.position != (0, 0, -0.3)
    assert "Furniture positions were adjusted to fit the room and reduce overlap." in resolved.limitations
    assert (
        abs(bed.position[0] - wardrobe.position[0]) >= (bed.size[0] + wardrobe.size[0]) / 2
        or abs(bed.position[2] - wardrobe.position[2]) >= (bed.size[2] + wardrobe.size[2]) / 2
    )


@pytest.mark.asyncio
async def test_room_scene_analyzer_returns_validated_cached_gemini_scene():
    requests = []
    scene_json = json.dumps(valid_scene())

    class MockResponse:
        status_code = 200

        def json(self):
            return {
                "candidates": [{
                    "content": {
                        "parts": [{"text": scene_json}],
                    }
                }]
            }

    class MockAsyncClient:
        def __init__(self, timeout):
            assert timeout == 30

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def post(self, url, headers, json):
            requests.append((url, headers, json))
            await asyncio.sleep(0.01)
            return MockResponse()

    analyzer = RoomSceneAnalyzer(settings())
    image = jpeg_image()
    with patch("httpx.AsyncClient", MockAsyncClient):
        first, concurrent = await asyncio.gather(
            analyzer.analyze_image(image, "image/jpeg", "image-1"),
            analyzer.analyze_image(image, "image/jpeg", "image-1"),
        )
        second = await analyzer.analyze_image(b"ignored cached bytes", "image/jpeg", "image-1")

    assert first.source == "gemini"
    assert first.room_type == "bedroom"
    assert first.furniture[0].type == "bed"
    assert concurrent == first
    assert second == first
    assert len(requests) == 1
    assert requests[0][1]["x-goog-api-key"] == "test-key"
    request_parts = requests[0][2]["contents"][0]["parts"]
    assert "visible furniture" in request_parts[0]["text"]
    assert request_parts[2]["inline_data"]["mime_type"] == "image/jpeg"


@pytest.mark.asyncio
async def test_room_scene_analyzer_sends_all_room_views_in_one_request_and_uses_measurements():
    requests = []

    class MockResponse:
        status_code = 200

        def json(self):
            return {
                "candidates": [{
                    "content": {
                        "parts": [{"text": json.dumps(valid_scene())}],
                    }
                }]
            }

    class MockAsyncClient:
        def __init__(self, timeout):
            assert timeout == 30

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def post(self, url, headers, json):
            requests.append(json)
            return MockResponse()

    analyzer = RoomSceneAnalyzer(settings())
    with patch("httpx.AsyncClient", MockAsyncClient):
        scene = await analyzer.analyze_image(
            jpeg_image(),
            "image/jpeg",
            "bedroom-design-with-two-views",
            room_images=[
                RoomImageInput(
                    jpeg_image(),
                    "image/jpeg",
                    "front_view",
                    image_id="photo-front",
                    heading_degrees=271.5,
                    direction="west",
                    direction_source="automatic_compass",
                    heading_reference="magnetic_north",
                    is_reliable=True,
                ),
                RoomImageInput(jpeg_image(), "image/jpeg", "side_view"),
            ],
            measurements={"width": 3.6, "length": 4.1, "height": 2.7},
        )

    parts = requests[0]["contents"][0]["parts"]
    assert len(requests) == 1
    assert sum("inline_data" in part for part in parts) == 3
    assert any("front_view" in part.get("text", "") for part in parts)
    assert any("side_view" in part.get("text", "") for part in parts)
    assert any("photo-front" in part.get("text", "") for part in parts)
    assert any("271.5 degrees" in part.get("text", "") for part in parts)
    assert any("direction is unavailable or uncertain" in part.get("text", "") for part in parts)
    assert '"width": 3.6' in parts[0]["text"]
    assert scene.dimensions.model_dump() == {"width": 3.6, "length": 4.1, "height": 2.7}
    assert "User-supplied room measurements override AI-estimated dimensions." in scene.limitations


@pytest.mark.asyncio
async def test_room_scene_analyzer_requires_backend_gemini_key():
    analyzer = RoomSceneAnalyzer(settings(api_key=""))

    with pytest.raises(RoomSceneAnalysisError, match="GEMINI_API_KEY"):
        await analyzer.analyze_image(b"image", "image/jpeg", "image-1")


@pytest.mark.asyncio
async def test_scene_endpoint_uses_the_selected_saved_alternative():
    selected_url = "https://generated.example/alternative-2.png"
    design = SimpleNamespace(
        room_id="room-123",
        image_1_url="https://generated.example/primary.png",
        image_2_url=selected_url,
        image_3_url="https://generated.example/alternative-3.png",
    )
    design_query = Mock()
    design_query.filter.return_value.first.return_value = design
    photo_query = Mock()
    photo_query.filter.return_value.order_by.return_value.all.return_value = []
    room_query = Mock()
    room_query.filter.return_value.all.return_value = [
        SimpleNamespace(
            id="room-123",
            image_url="https://room.example/original.png",
            direction="front_view",
        )
    ]
    db = Mock()
    db.query.side_effect = [design_query, photo_query, room_query]
    scene = RoomSceneDescription.model_validate(valid_scene())
    analyzer = Mock(
        is_configured=True,
        get_cached_scene=Mock(return_value=None),
        analyze_image=AsyncMock(return_value=scene),
    )
    downloaded_urls = []

    class MockResponse:
        status_code = 200
        content = b"alternative two bytes"
        headers = {"content-type": "image/png"}

    class MockAsyncClient:
        def __init__(self, timeout, follow_redirects):
            assert timeout == 30
            assert follow_redirects is True

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def get(self, url):
            downloaded_urls.append(url)
            return MockResponse()

    with (
        patch("app.routes.design.get_room_scene_analyzer", return_value=analyzer),
        patch("httpx.AsyncClient", MockAsyncClient),
    ):
        result = await analyze_design_image_scene(
            "design-123",
            SceneAnalysisRequest(image_index=2),
            SimpleNamespace(base_url="http://localhost:8000"),
            {"uid": "user-123"},
            db,
        )

    assert downloaded_urls == [selected_url, "https://room.example/original.png"]
    analyzer.analyze_image.assert_awaited_once()
    call = analyzer.analyze_image.await_args
    assert call.args[:2] == (b"alternative two bytes", "image/png")
    assert call.kwargs["room_images"] == [
        RoomImageInput(
            b"alternative two bytes",
            "image/png",
            "front_view",
            image_id="room-123",
            direction="front_view",
            direction_source="manual",
            is_reliable=True,
        )
    ]
    assert call.kwargs["measurements"] == {"width": None, "length": None, "height": None}
    assert result.room_type == "bedroom"


@pytest.mark.asyncio
async def test_scene_endpoint_passes_each_photo_heading_and_stable_id_to_gemini():
    design = SimpleNamespace(
        room_id="room-456",
        image_1_url="https://generated.example/primary.png",
        image_2_url="https://generated.example/alternative.png",
        image_3_url=None,
    )
    design_query = Mock()
    design_query.filter.return_value.first.return_value = design
    photo_records = [
        SimpleNamespace(
            id="photo-primary",
            is_primary=True,
            sort_order=0,
            room_width=3.8,
            room_length=4.4,
            room_height=2.7,
            view_label=None,
            image_url="https://room.example/front.jpg",
        ),
        SimpleNamespace(
            id="photo-side",
            is_primary=False,
            sort_order=1,
            room_width=3.8,
            room_length=4.4,
            room_height=2.7,
            view_label="side_view",
            image_url="https://room.example/side.jpg",
        ),
    ]
    photo_query = Mock()
    photo_query.filter.return_value.order_by.return_value.all.return_value = photo_records
    direction_query = Mock()
    direction_query.filter.return_value.all.return_value = [
        SimpleNamespace(
            image_id="photo-primary",
            direction="northwest",
            heading_degrees=315.4,
            direction_source="automatic_compass",
            heading_reference="unknown",
            is_reliable=True,
        ),
        SimpleNamespace(
            image_id="photo-side",
            direction="east",
            heading_degrees=None,
            direction_source="manual",
            heading_reference="unknown",
            is_reliable=True,
        ),
    ]
    db = Mock()
    db.query.side_effect = [design_query, photo_query, direction_query]
    scene = RoomSceneDescription.model_validate(valid_scene())
    analyzer = Mock(
        is_configured=True,
        get_cached_scene=Mock(return_value=None),
        analyze_image=AsyncMock(return_value=scene),
    )
    downloaded_urls = []

    class MockResponse:
        status_code = 200
        headers = {"content-type": "image/jpeg"}

        def __init__(self, content):
            self.content = content

    class MockAsyncClient:
        def __init__(self, timeout, follow_redirects):
            assert timeout == 30
            assert follow_redirects is True

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def get(self, url):
            downloaded_urls.append(url)
            return MockResponse(url.encode())

    with (
        patch("app.routes.design.get_room_scene_analyzer", return_value=analyzer),
        patch("httpx.AsyncClient", MockAsyncClient),
    ):
        await analyze_design_image_scene(
            "design-456",
            SceneAnalysisRequest(image_index=2),
            SimpleNamespace(base_url="http://localhost:8000"),
            {"uid": "user-456"},
            db,
        )

    assert downloaded_urls == [
        "https://generated.example/alternative.png",
        "https://room.example/front.jpg",
        "https://room.example/side.jpg",
    ]
    call = analyzer.analyze_image.await_args
    assert call.kwargs["room_images"] == [
        RoomImageInput(
            b"https://room.example/front.jpg",
            "image/jpeg",
            "primary view",
            image_id="photo-primary",
            heading_degrees=315.4,
            direction="northwest",
            direction_source="automatic_compass",
            heading_reference="unknown",
            is_reliable=True,
        ),
        RoomImageInput(
            b"https://room.example/side.jpg",
            "image/jpeg",
            "side_view",
            image_id="photo-side",
            direction="east",
            direction_source="manual",
            is_reliable=True,
        ),
    ]
    assert call.kwargs["measurements"] == {"width": 3.8, "length": 4.4, "height": 2.7}

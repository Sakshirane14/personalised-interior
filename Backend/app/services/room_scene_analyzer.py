"""Gemini-backed visual scene extraction for the interactive room planner."""

import asyncio
import base64
import json
import logging
import math
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

import httpx

from app.config import Settings, get_settings
from app.schemas.room_scene import RoomSceneDescription, SceneDimensions
from app.services.gemini_api import (
    GeminiImagePreparationError,
    generate_gemini_content,
    prepare_image_for_gemini,
)

logger = logging.getLogger(__name__)

MAX_CACHED_SCENES = 64
MAX_REFERENCE_IMAGES = 4


@dataclass(frozen=True)
class RoomImageInput:
    image_bytes: bytes
    content_type: str
    label: str | None = None
    image_id: str | None = None
    heading_degrees: float | None = None
    direction: str | None = None
    direction_source: str = "unavailable"
    heading_reference: str = "unknown"
    is_reliable: bool = False


class RoomSceneAnalysisError(Exception):
    """Raised when an image cannot be converted into a validated room scene."""


class RoomSceneAnalyzer:
    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self._scene_cache: OrderedDict[str, RoomSceneDescription] = OrderedDict()
        self._inflight_tasks: dict[str, asyncio.Task[RoomSceneDescription]] = {}
        self._inflight_guard = asyncio.Lock()

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.GEMINI_API_KEY.strip())

    def get_cached_scene(self, image_key: str) -> RoomSceneDescription | None:
        scene = self._scene_cache.get(image_key)
        if scene is not None:
            self._scene_cache.move_to_end(image_key)
            return scene.model_copy(deep=True)
        return None

    def _cache_scene(self, image_key: str, scene: RoomSceneDescription) -> None:
        self._scene_cache[image_key] = scene.model_copy(deep=True)
        self._scene_cache.move_to_end(image_key)
        while len(self._scene_cache) > MAX_CACHED_SCENES:
            self._scene_cache.popitem(last=False)

    async def analyze_image(
        self,
        image_bytes: bytes,
        content_type: str,
        image_key: str,
        room_images: list[RoomImageInput] | None = None,
        measurements: dict[str, float | None] | None = None,
    ) -> RoomSceneDescription:
        cached_scene = self.get_cached_scene(image_key)
        if cached_scene is not None:
            return cached_scene

        async with self._inflight_guard:
            task = self._inflight_tasks.get(image_key)
            if task is None:
                task = asyncio.create_task(
                    self._analyze_and_clear_inflight(
                        image_bytes,
                        content_type,
                        image_key,
                        room_images or [],
                        measurements or {},
                    )
                )
                self._inflight_tasks[image_key] = task

        scene = await asyncio.shield(task)
        return scene.model_copy(deep=True)

    async def _analyze_and_clear_inflight(
        self,
        image_bytes: bytes,
        content_type: str,
        image_key: str,
        room_images: list[RoomImageInput],
        measurements: dict[str, float | None],
    ) -> RoomSceneDescription:
        current_task = asyncio.current_task()
        try:
            return await self._analyze_image_uncached(
                image_bytes,
                content_type,
                image_key,
                room_images,
                measurements,
            )
        finally:
            async with self._inflight_guard:
                if self._inflight_tasks.get(image_key) is current_task:
                    self._inflight_tasks.pop(image_key, None)

    async def _analyze_image_uncached(
        self,
        image_bytes: bytes,
        content_type: str,
        image_key: str,
        room_images: list[RoomImageInput],
        measurements: dict[str, float | None],
    ) -> RoomSceneDescription:
        cached_scene = self.get_cached_scene(image_key)
        if cached_scene is not None:
            return cached_scene
        if not self.is_configured:
            raise RoomSceneAnalysisError("Set GEMINI_API_KEY in the backend environment to analyze this image.")
        if content_type not in {"image/jpeg", "image/png", "image/webp"}:
            raise RoomSceneAnalysisError("The selected design image must be JPEG, PNG, or WebP.")
        if not image_bytes:
            raise RoomSceneAnalysisError("The selected design image is empty.")
        if len(room_images) > MAX_REFERENCE_IMAGES:
            raise RoomSceneAnalysisError("A maximum of four original room photos can be analyzed.")

        try:
            prepared_images = await asyncio.gather(
                asyncio.to_thread(prepare_image_for_gemini, image_bytes),
                *(
                    asyncio.to_thread(prepare_image_for_gemini, room_image.image_bytes)
                    for room_image in room_images
                ),
            )
        except GeminiImagePreparationError as error:
            raise RoomSceneAnalysisError(str(error)) from error

        parts: list[dict[str, Any]] = [
            {"text": self._build_prompt(measurements)},
            {"text": "Selected AI-generated redesign image: use this image for the proposed furniture appearance, colours, materials, and styling."},
            {
                "inline_data": {
                    "mime_type": prepared_images[0][1],
                    "data": base64.b64encode(prepared_images[0][0]).decode("ascii"),
                }
            },
        ]
        for index, (room_image, (prepared_image, prepared_content_type)) in enumerate(
            zip(room_images, prepared_images[1:]),
            start=1,
        ):
            label = room_image.label or f"view {index}"
            image_id = room_image.image_id or f"view-{index}"
            camera_context = (
                f"Reliable camera-facing heading: {room_image.direction} "
                f"({room_image.heading_degrees:.1f} degrees, "
                f"{room_image.heading_reference}, source {room_image.direction_source})."
                if room_image.is_reliable
                and room_image.direction
                and room_image.heading_degrees is not None
                else "Camera-facing direction is unavailable or uncertain for this photo."
            )
            parts.extend([
                {
                    "text": (
                        f"Original room photograph ID {image_id} ({label}): this is another view "
                        "of the same physical room. Use original photos for geometry, "
                        "openings, and spatial constraints; match recurring furniture across "
                        f"views without duplicating it. {camera_context} Use compass data "
                        "as a weak orientation cue only; the heading points into the room, "
                        "not directly at the wall visible in the image."
                    )
                },
                {
                    "inline_data": {
                        "mime_type": prepared_content_type,
                        "data": base64.b64encode(prepared_image).decode("ascii"),
                    }
                },
            ])

        payload = {
            "contents": [{
                "parts": parts
            }],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.1,
            },
        }
        try:
            response = await generate_gemini_content(self.settings, payload)
        except httpx.HTTPError as error:
            raise RoomSceneAnalysisError("Could not reach the configured Gemini scene-analysis service.") from error

        if response.status_code != 200:
            logger.warning("Gemini room-scene analysis returned HTTP %s", response.status_code)
            raise RoomSceneAnalysisError(
                f"Gemini scene analysis returned HTTP {response.status_code}."
            )

        try:
            response_body: dict[str, Any] = response.json()
            parts = response_body["candidates"][0]["content"]["parts"]
            response_text = "".join(
                part["text"]
                for part in parts
                if isinstance(part, dict)
                and isinstance(part.get("text"), str)
                and not part.get("thought", False)
            )
            scene = RoomSceneDescription.model_validate_json(response_text)
            if any(value is not None for value in measurements.values()):
                scene = self._apply_measurements(scene, measurements)
            scene = self._resolve_major_furniture_overlaps(scene)
        except (KeyError, IndexError, TypeError, ValueError) as error:
            raise RoomSceneAnalysisError(
                "Gemini returned a scene description that did not match the required schema."
            ) from error

        scene.source = "gemini"
        self._cache_scene(image_key, scene)
        return scene

    @staticmethod
    def _apply_measurements(
        scene: RoomSceneDescription,
        measurements: dict[str, float | None],
    ) -> RoomSceneDescription:
        provided_dimensions = {
            key: value
            for key, value in measurements.items()
            if key in {"width", "length", "height"} and value is not None
        }
        dimensions = SceneDimensions.model_validate({
            **scene.dimensions.model_dump(),
            **provided_dimensions,
        })
        scene_payload = scene.model_dump(by_alias=True)
        scene_payload["dimensions"] = dimensions.model_dump()
        scene_payload["dimensionSource"] = "user_measured"
        half_width = dimensions.width / 2
        half_length = dimensions.length / 2
        for item in scene_payload["furniture"]:
            x, y, z = item["position"]
            item_width, _, item_depth = item["size"]
            limit_x = max(0, half_width - item_width / 2)
            limit_z = max(0, half_length - item_depth / 2)
            item["position"] = [
                max(-limit_x, min(limit_x, x)),
                y,
                max(-limit_z, min(limit_z, z)),
            ]
        measurement_note = "User-supplied room measurements override AI-estimated dimensions."
        scene_payload["limitations"] = [
            *scene_payload["limitations"][:7],
            measurement_note,
        ]
        return RoomSceneDescription.model_validate(scene_payload)

    @staticmethod
    def _resolve_major_furniture_overlaps(
        scene: RoomSceneDescription,
    ) -> RoomSceneDescription:
        major_types = {
            "bed",
            "sofa",
            "chair",
            "coffee-table",
            "dining-table",
            "wardrobe",
            "desk",
            "side-table",
            "cabinet",
        }
        half_width = scene.dimensions.width / 2
        half_length = scene.dimensions.length / 2
        placed: list[tuple[float, float, float, float]] = []
        furniture_payload = []
        adjusted = False
        unresolved = False

        for item in scene.furniture:
            x, y, z = item.position
            angle = math.radians(item.rotation)
            footprint_x = abs(math.cos(angle)) * item.size[0] + abs(math.sin(angle)) * item.size[2]
            footprint_z = abs(math.sin(angle)) * item.size[0] + abs(math.cos(angle)) * item.size[2]
            limit_x = max(0, half_width - footprint_x / 2)
            limit_z = max(0, half_length - footprint_z / 2)
            original = (x, z)
            x = max(-limit_x, min(limit_x, x))
            z = max(-limit_z, min(limit_z, z))
            is_major = item.type in major_types

            def collides(candidate_x: float, candidate_z: float) -> bool:
                return any(
                    abs(candidate_x - other_x) < (footprint_x + other_width) / 2 + 0.08
                    and abs(candidate_z - other_z) < (footprint_z + other_depth) / 2 + 0.08
                    for other_x, other_z, other_width, other_depth in placed
                )

            if is_major and collides(x, z):
                found_position = False
                for step in range(1, 41):
                    radius = step * 0.15
                    for delta_x, delta_z in (
                        (radius, 0), (-radius, 0), (0, radius), (0, -radius),
                        (radius, radius), (radius, -radius),
                        (-radius, radius), (-radius, -radius),
                    ):
                        candidate_x = max(-limit_x, min(limit_x, x + delta_x))
                        candidate_z = max(-limit_z, min(limit_z, z + delta_z))
                        if not collides(candidate_x, candidate_z):
                            x, z = candidate_x, candidate_z
                            found_position = True
                            break
                    if found_position:
                        break
                if not found_position:
                    unresolved = True

            if (x, z) != original:
                adjusted = True
            if is_major:
                placed.append((x, z, footprint_x, footprint_z))
            item_payload = item.model_dump(by_alias=True)
            item_payload["position"] = [x, y, z]
            furniture_payload.append(item_payload)

        if not adjusted and not unresolved:
            return scene

        scene_payload = scene.model_dump(by_alias=True)
        scene_payload["furniture"] = furniture_payload
        notes = []
        if adjusted:
            notes.append("Furniture positions were adjusted to fit the room and reduce overlap.")
        if unresolved:
            notes.append("Some major furniture footprints may still overlap due to limited room space.")
        scene_payload["limitations"] = [
            *scene_payload["limitations"][: max(0, 8 - len(notes))],
            *notes,
        ]
        return RoomSceneDescription.model_validate(scene_payload)

    @staticmethod
    def _build_prompt(measurements: dict[str, float | None] | None = None) -> str:
        supplied = {
            key: value
            for key, value in (measurements or {}).items()
            if key in {"width", "length", "height"} and value is not None
        }
        measured_dimensions = (
            "User-measured room dimensions (these values are authoritative and must be "
            f"used exactly): {json.dumps(supplied, sort_keys=True)} metres. "
            if supplied
            else "No actual room dimensions were supplied; estimate them and identify them as uncertain. "
        )
        return (
            "Create one editable, approximate Three.js scene description from all attached "
            "images. The first image is one selected AI-generated redesign. Every later image "
            "is an original photograph of a different perspective of the same physical room. "
            "This is not an exact architectural reconstruction. "
            "Observe only visible details; estimate plausible room dimensions and clearly "
            "list uncertainty or hidden areas in limitations. Identify room type, visual "
            "interior style, visible furniture and quantities, approximate positions and "
            "orientations, relative sizes, wall and floor colours/materials, and a dominant "
            "colour palette. Distinguish entry doors, interior doors, sliding doors, glass "
            "doors, windows, large glazed openings, open passageways, wardrobe doors, "
            "mirrors, and curtains. Use original room photographs to infer room geometry, "
            "openings, and spatial constraints; use only the selected redesign to determine "
            "new furniture appearance, colours, materials, and styling. Treat every original "
            "photo as the same room: identify matching furniture between views and include "
            "each physical object only once. Cross-check architectural features across "
            "views and never duplicate the same door or window. For each true room opening, "
            "return its type, wall, relative offset, dimensions, floor height, confidence "
            "(0-1), directly-visible/estimated status, and IDs of photos that show it. Put "
            "wardrobe doors, mirrors, and curtains in architecturalDetails, not in the wall "
            "opening arrays. Camera-facing bearings may assist wall identification only "
            "when the viewpoint and room geometry support it; do not assume the camera "
            "heading directly equals a wall's orientation. Mark ambiguous features as "
            "estimated or uncertain. Avoid overlapping major furniture footprints. "
            f"{measured_dimensions}"
            "Emit one furniture entry per physical object so quantities are explicit. Coordinate convention: "
            "room origin is its floor center; x spans width, z spans length, y is floor "
            "height; the back wall is negative z and the left wall is negative x. Furniture "
            "positions are [x, 0, z] in metres, sizes are [width, height, depth] in metres, "
            "and rotation is yaw in degrees. Use a room width/length from 2.4 to 10m and "
            "height from 2.2 to 4.5m; size furniture relative to the room. Keep every "
            "furniture position within the room bounds. Use only these furniture types: "
            "bed, sofa, chair, coffee-table, dining-table, wardrobe, desk, side-table, "
            "cabinet, plant, lamp, rug, pendant-light, ceiling-fan, table-lamp, art, "
            "mirror, vase. "
            "Use materials wood, fabric, leather, metal, glass, ceramic, plant, linen, or "
            "wool. Include a ceiling-fan item when a ceiling fan is visible; do not replace "
            "a detected fan with a pendant light. Openings can be on back, left, front, or "
            "right walls; offset is normalized from -1 to 1 along that wall. Return JSON "
            "only with this shape: "
            '{"roomType":"bedroom","style":"warm contemporary",'
            '"dimensions":{"width":4.2,"length":4.8,"height":2.8},'
            '"dimensionSource":"ai_estimated",'
            '"walls":{"color":"#EEE8DF","material":"paint"},'
            '"floor":{"color":"#A77A4D","material":"wood"},'
            '"furniture":[{"id":"bed-1","type":"bed","position":[0,0,-0.4],'
            '"size":[1.8,0.75,2.1],"rotation":0,"color":"#D8C6A8",'
            '"accentColor":"#F1EBDD","material":"fabric"}],'
            '"openings":{"windows":[{"wall":"back","featureType":"window",'
            '"offset":0.2,"width":1.4,"height":1.1,"sillHeight":0.9,'
            '"color":"#80694A","associatedPhotoIds":["view-1"],"confidence":0.8,'
            '"visibility":"directly_visible"}],"doors":[{"wall":"left",'
            '"featureType":"entry_door","offset":-0.4,"width":0.9,"height":2.1,'
            '"sillHeight":0,"color":"#80694A","associatedPhotoIds":["view-2"],'
            '"confidence":0.7,"visibility":"estimated"}]},'
            '"palette":["#EEE8DF","#A77A4D","#D8C6A8"],'
            '"limitations":["Unseen areas are estimated."],'
            '"architecturalFeatures":["recessed ceiling"],'
            '"architecturalDetails":[{"featureType":"curtain",'
            '"associatedPhotoIds":["view-1"],"wall":"back","offset":0.2,'
            '"width":1.8,"height":1.6,"heightAboveFloor":0.9,"confidence":0.8,'
            '"visibility":"directly_visible","description":"Linen window curtains"}],'
            '"uncertainties":["Exact room depth"]}. '
            "Use valid six-digit hex colours. Scene furniture arrays may include up to 40 "
            "objects; openings may include up to 8 windows and 4 doors. Do not output "
            "markdown, analysis, or fields not shown in the example."
        )


_analyzer: RoomSceneAnalyzer | None = None


def get_room_scene_analyzer() -> RoomSceneAnalyzer:
    global _analyzer
    if _analyzer is None:
        _analyzer = RoomSceneAnalyzer()
    return _analyzer

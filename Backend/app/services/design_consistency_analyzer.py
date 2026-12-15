"""Extract a reusable style brief from the primary AI-generated redesign."""

import asyncio
import base64
import hashlib
import json
import logging
from collections import OrderedDict
from typing import Any

import httpx
from pydantic import BaseModel, ConfigDict, Field

from app.config import Settings, get_settings
from app.services.gemini_api import (
    GeminiImagePreparationError,
    generate_gemini_content,
    prepare_image_for_gemini,
)

logger = logging.getLogger(__name__)
MAX_CACHED_SPECS = 32


class DesignStyleSpecification(BaseModel):
    model_config = ConfigDict(extra="forbid")

    interior_style: str = Field(min_length=1, max_length=120)
    color_palette: list[str] = Field(min_length=2, max_length=8)
    furniture_design_materials: list[str] = Field(min_length=1, max_length=20)
    wall_finishes: str = Field(min_length=1, max_length=120)
    floor_finishes: str = Field(min_length=1, max_length=120)
    lighting_fixtures: list[str] = Field(min_length=1, max_length=12)
    decorative_elements: list[str] = Field(min_length=1, max_length=20)
    architectural_features: list[str] = Field(default_factory=list, max_length=20)


class DesignConsistencyAnalysisError(Exception):
    """Raised when Gemini cannot return a validated shared design specification."""


class DesignConsistencyAnalyzer:
    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self._cache: OrderedDict[str, DesignStyleSpecification] = OrderedDict()

    async def analyze_primary_design(
        self,
        image_bytes: bytes,
        content_type: str,
        requested_style: str,
    ) -> DesignStyleSpecification:
        if not self.settings.GEMINI_API_KEY.strip():
            raise DesignConsistencyAnalysisError(
                "Gemini design-consistency analysis is not configured."
            )
        if not image_bytes or content_type not in {"image/jpeg", "image/png", "image/webp"}:
            raise DesignConsistencyAnalysisError(
                "The primary generated design image is not a supported image."
            )

        cache_key = hashlib.sha256(
            self.settings.VASTU_VISION_MODEL.encode()
            + requested_style.encode()
            + image_bytes
        ).hexdigest()
        cached = self._cache.get(cache_key)
        if cached is not None:
            self._cache.move_to_end(cache_key)
            return cached.model_copy(deep=True)

        try:
            prepared_image, prepared_content_type = await asyncio.to_thread(
                prepare_image_for_gemini,
                image_bytes,
            )
        except GeminiImagePreparationError as error:
            raise DesignConsistencyAnalysisError(str(error)) from error

        prompt = (
            "Describe the shared interior design specification visible in this primary "
            "AI-generated room redesign. The requested style is "
            f"{requested_style!r}; use the image as the source of truth for the generated "
            "look. Return JSON only with these fields: interior_style (string), "
            "color_palette (2-8 concise color descriptions), "
            "furniture_design_materials (1-20 furniture, material, and finish details), "
            "wall_finishes (string), floor_finishes (string), lighting_fixtures "
            "(1-12 items), decorative_elements (1-20 items), and "
            "architectural_features (0-20 visible fixed features). Keep details "
            "specific enough to reproduce the same design in another photograph of "
            "this room. Do not invent hidden architecture or change the requested "
            "interior style."
        )
        payload = {
            "contents": [{
                "parts": [
                    {"text": prompt},
                    {
                        "inline_data": {
                            "mime_type": prepared_content_type,
                            "data": base64.b64encode(prepared_image).decode("ascii"),
                        }
                    },
                ]
            }],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.1,
            },
        }
        try:
            response = await generate_gemini_content(self.settings, payload)
        except httpx.HTTPError as error:
            raise DesignConsistencyAnalysisError(
                "Could not reach Gemini to analyze the primary design."
            ) from error

        if response.status_code != 200:
            logger.warning(
                "Gemini design-consistency analysis returned HTTP %s",
                response.status_code,
            )
            raise DesignConsistencyAnalysisError(
                f"Gemini design-consistency analysis returned HTTP {response.status_code}."
            )

        try:
            response_body: dict[str, Any] = response.json()
            response_parts = response_body["candidates"][0]["content"]["parts"]
            response_text = "".join(
                part["text"]
                for part in response_parts
                if isinstance(part, dict)
                and isinstance(part.get("text"), str)
                and not part.get("thought", False)
            )
            specification = DesignStyleSpecification.model_validate_json(response_text)
        except (KeyError, IndexError, TypeError, ValueError) as error:
            raise DesignConsistencyAnalysisError(
                "Gemini returned an invalid shared design specification."
            ) from error

        self._cache[cache_key] = specification.model_copy(deep=True)
        self._cache.move_to_end(cache_key)
        while len(self._cache) > MAX_CACHED_SPECS:
            self._cache.popitem(last=False)
        return specification


_analyzer: DesignConsistencyAnalyzer | None = None


def get_design_consistency_analyzer() -> DesignConsistencyAnalyzer:
    global _analyzer
    if _analyzer is None:
        _analyzer = DesignConsistencyAnalyzer()
    return _analyzer

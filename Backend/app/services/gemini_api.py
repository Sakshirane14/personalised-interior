"""Shared request and image preparation helpers for Gemini vision calls."""

import asyncio
from io import BytesIO
from typing import Any

import httpx
from PIL import Image, ImageOps

from app.config import Settings

GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
GEMINI_IMAGE_MAX_DIMENSION = 1536
GEMINI_IMAGE_QUALITY = 88
GEMINI_503_RETRY_DELAY_SECONDS = 0.5


class GeminiImagePreparationError(ValueError):
    """Raised when an image cannot be prepared for Gemini vision analysis."""


def prepare_image_for_gemini(image_bytes: bytes) -> tuple[bytes, str]:
    try:
        with Image.open(BytesIO(image_bytes)) as source:
            oriented = ImageOps.exif_transpose(source)
            rgba = oriented.convert("RGBA")
            image = Image.new("RGB", rgba.size, (255, 255, 255))
            image.paste(rgba, mask=rgba.getchannel("A"))
            image.thumbnail(
                (GEMINI_IMAGE_MAX_DIMENSION, GEMINI_IMAGE_MAX_DIMENSION),
                Image.Resampling.LANCZOS,
            )
            output = BytesIO()
            image.save(output, format="JPEG", quality=GEMINI_IMAGE_QUALITY, optimize=True)
    except (OSError, ValueError) as error:
        raise GeminiImagePreparationError("The selected image could not be prepared for Gemini.") from error

    return output.getvalue(), "image/jpeg"


async def generate_gemini_content(
    settings: Settings,
    payload: dict[str, Any],
) -> httpx.Response:
    endpoint = (
        f"{GEMINI_API_BASE_URL}/"
        f"{settings.VASTU_VISION_MODEL}:generateContent"
    )
    headers = {"x-goog-api-key": settings.GEMINI_API_KEY}

    async with httpx.AsyncClient(
        timeout=settings.VASTU_VISION_TIMEOUT_SECONDS
    ) as client:
        response = await client.post(endpoint, headers=headers, json=payload)
        if response.status_code == 503:
            await asyncio.sleep(GEMINI_503_RETRY_DELAY_SECONDS)
            response = await client.post(endpoint, headers=headers, json=payload)
        return response

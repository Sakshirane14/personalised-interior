"""Generation of visual 3D concepts from uploaded floor-plan images."""

from __future__ import annotations

import asyncio
import logging
from io import BytesIO

import httpx
from PIL import Image, ImageDraw, ImageFilter

from app.config import get_settings
logger = logging.getLogger(__name__)


class FloorPlan3DConceptError(RuntimeError):
    """Raised when a visual 3D floor-plan concept cannot be generated."""


def _source_image_metadata(content_type: str | None) -> tuple[str, str]:
    if content_type == "image/jpeg":
        return "floor-plan.jpg", "image/jpeg"
    if content_type == "image/webp":
        return "floor-plan.webp", "image/webp"
    return "floor-plan.png", "image/png"


def remove_floor_plan_text(image_bytes: bytes, text_boxes: list[dict[str, int]]) -> bytes:
    """Create a text-free control image while retaining the plan's walls and room geometry."""
    if not text_boxes:
        return image_bytes
    try:
        image = Image.open(BytesIO(image_bytes)).convert("RGB")
    except Exception:
        return image_bytes
    draw = ImageDraw.Draw(image)
    width, height = image.size
    # A warm neutral fill is deliberately low-contrast so it does not turn into a
    # visual room feature. The original walls remain outside each text-only box.
    fill = (242, 237, 226)
    for box in text_boxes:
        left = max(0, round(width * box["x"] / 1000) - 3)
        top = max(0, round(height * box["y"] / 1000) - 3)
        right = min(width, round(width * (box["x"] + box["width"]) / 1000) + 3)
        bottom = min(height, round(height * (box["y"] + box["height"]) / 1000) + 3)
        draw.rectangle((left, top, right, bottom), fill=fill)
    output = BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def blur_generated_text(image_bytes: bytes, text_boxes: list[dict[str, int]]) -> bytes:
    """Remove unreadable AI typography from a generated architectural visualization."""
    if not text_boxes:
        return image_bytes
    try:
        image = Image.open(BytesIO(image_bytes)).convert("RGB")
    except Exception:
        return image_bytes
    width, height = image.size
    for box in text_boxes:
        left = max(0, round(width * box["x"] / 1000) - 2)
        top = max(0, round(height * box["y"] / 1000) - 2)
        right = min(width, round(width * (box["x"] + box["width"]) / 1000) + 2)
        bottom = min(height, round(height * (box["y"] + box["height"]) / 1000) + 2)
        if right <= left or bottom <= top:
            continue
        crop = image.crop((left, top, right, bottom))
        image.paste(crop.filter(ImageFilter.GaussianBlur(radius=max(5, min(right - left, bottom - top) // 3))), (left, top))
    output = BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def remove_generated_edge_artifacts(image_bytes: bytes) -> bytes:
    """Crop and restore a thin outer margin where image models commonly invent captions."""
    try:
        image = Image.open(BytesIO(image_bytes)).convert("RGB")
    except Exception:
        return image_bytes
    width, height = image.size
    # Generated captions are usually placed outside the home along one image edge.
    # Keep the architectural content while removing only this narrow outer margin.
    margin = min(30, max(12, round(min(width, height) * 0.07)))
    if width <= margin * 2 or height <= margin * 2:
        return image_bytes
    cropped = image.crop((margin, margin, width - margin, height - margin))
    resampling = getattr(Image, "Resampling", Image).LANCZOS
    restored = cropped.resize((width, height), resample=resampling)
    output = BytesIO()
    restored.save(output, format="PNG")
    return output.getvalue()


def crop_floor_plan_room(image_bytes: bytes, room: dict[str, int]) -> bytes:
    """Crop one detected room with a small context margin from the plan."""
    image = Image.open(BytesIO(image_bytes)).convert("RGB")
    width, height = image.size
    margin = 25
    left = max(0, round(width * room["x"] / 1000) - margin)
    top = max(0, round(height * room["y"] / 1000) - margin)
    right = min(width, round(width * (room["x"] + room["width"]) / 1000) + margin)
    bottom = min(height, round(height * (room["y"] + room["height"]) / 1000) + margin)
    output = BytesIO()
    image.crop((left, top, right, bottom)).save(output, format="PNG")
    return output.getvalue()


def compose_layout_locked_floor_plan(
    base_plan_bytes: bytes,
    rendered_rooms: list[tuple[dict[str, int | str], bytes]],
) -> bytes:
    """Place furnished room renders back into their detected source-plan interiors."""
    try:
        plan = Image.open(BytesIO(base_plan_bytes)).convert("RGB")
    except Exception as error:
        raise FloorPlan3DConceptError("Could not prepare the floor plan for layout-locked rendering.") from error

    plan_width, plan_height = plan.size
    resampling = getattr(Image, "Resampling", Image).LANCZOS
    for room, room_image_bytes in rendered_rooms:
        try:
            room_image = Image.open(BytesIO(room_image_bytes)).convert("RGB")
        except Exception:
            continue
        left = round(plan_width * int(room["x"]) / 1000)
        top = round(plan_height * int(room["y"]) / 1000)
        right = round(plan_width * (int(room["x"]) + int(room["width"])) / 1000)
        bottom = round(plan_height * (int(room["y"]) + int(room["height"])) / 1000)
        # Keep the detected plan walls, doors, and windows visible around the
        # generated room interior. The room crop contains some wall context,
        # which is removed before it is fitted into the source interior.
        inset = max(3, round(min(right - left, bottom - top) * 0.045))
        target_left, target_top = left + inset, top + inset
        target_right, target_bottom = right - inset, bottom - inset
        if target_right <= target_left or target_bottom <= target_top:
            continue
        source_inset = max(2, round(min(room_image.size) * 0.075))
        if room_image.width > source_inset * 2 and room_image.height > source_inset * 2:
            room_image = room_image.crop((
                source_inset,
                source_inset,
                room_image.width - source_inset,
                room_image.height - source_inset,
            ))
        fitted = room_image.resize((target_right - target_left, target_bottom - target_top), resample=resampling)
        plan.paste(fitted, (target_left, target_top))

    output = BytesIO()
    plan.save(output, format="PNG")
    return output.getvalue()


async def generate_room_3d_concept(image_bytes: bytes, room_name: str, furnishing: str, style: str, color_palette: str) -> tuple[bytes, str]:
    """Generate a focused furnished interior from a detected plan-room crop."""
    settings = get_settings()
    if not settings.STABLE_DIFFUSION_API_KEY.strip():
        raise FloorPlan3DConceptError("Room concept generation is not configured. Set the image-generation API key in the backend environment.")
    prompt = (
        f"Create one furnished, roofless, top-down 3D dollhouse interior for this {room_name} only. "
        "The source is the exact interior footprint from a technical floor-plan crop. Keep its footprint, aspect ratio, "
        "door openings, and window locations. Use a straight-down or gentle top-oblique camera so furniture is clearly "
        "visible from above. Furnish it fully with these mandatory items: "
        f"{furnishing}. Style: {style}. Color palette: {color_palette}. Do not leave any mandatory item out, and do not "
        "add another room or corridor. No labels, captions, measurements, letters, numbers, people, or watermark."
    )
    data = {"prompt": prompt, "negative_prompt": "floor plan, blueprint, labels, letters, text, empty room, people, watermark, gibberish", "output_format": "png", "control_strength": "0.55"}
    response = None
    last_error = "Room concept generation failed."
    retries = min(1, max(0, int(settings.STABLE_DIFFUSION_MAX_RETRIES)))
    async with httpx.AsyncClient(timeout=settings.STABLE_DIFFUSION_TIMEOUT) as client:
        for attempt in range(retries + 1):
            try:
                response = await client.post(settings.STABLE_DIFFUSION_FLOOR_PLAN_API_URL, headers={"Authorization": f"Bearer {settings.STABLE_DIFFUSION_API_KEY}", "Accept": "image/*"}, data=data, files={"image": ("room.png", image_bytes, "image/png")})
            except httpx.HTTPError as error:
                last_error = "Room concept request could not reach the image-generation service."
            else:
                if response.status_code == 200 and response.headers.get("content-type", "").startswith("image/"):
                    break
                if response.status_code == 401:
                    last_error = "The image-generation API key was rejected. Check the backend configuration."
                elif response.status_code == 402:
                    last_error = "The image-generation account has no available credit for this request."
                elif response.status_code == 429:
                    last_error = "The image-generation service is rate-limiting requests. Please wait a minute and try again."
                else:
                    last_error = f"The image-generation service returned HTTP {response.status_code}."
                if response.status_code not in {429, 500, 502, 503, 504}:
                    break
            if attempt < retries:
                await asyncio.sleep(min(2 ** attempt, 4))
    if response is None or response.status_code != 200 or not response.headers.get("content-type", "").startswith("image/"):
        raise FloorPlan3DConceptError(last_error)
    return response.content, response.headers["content-type"].split(";", 1)[0]


async def generate_layout_locked_floor_plan_3d_concept(
    base_plan_bytes: bytes,
    rooms: list[dict[str, int | str]],
    style: str,
    color_palette: str,
) -> tuple[bytes, str]:
    """Generate room interiors independently, then compose them at fixed plan coordinates."""
    valid_rooms = [
        room for room in rooms[:8]
        if isinstance(room.get("name"), str)
        and isinstance(room.get("furnishing"), str)
        and all(isinstance(room.get(field), int) for field in ("x", "y", "width", "height"))
        and int(room["width"]) > 30
        and int(room["height"]) > 30
    ]
    if not valid_rooms:
        raise FloorPlan3DConceptError("No labelled room regions could be detected for layout-locked 3D generation.")

    rendered_rooms: list[tuple[dict[str, int | str], bytes]] = []
    for room in valid_rooms:
        room_crop = crop_floor_plan_room(base_plan_bytes, room)  # type: ignore[arg-type]
        rendered, _ = await generate_room_3d_concept(
            room_crop,
            str(room["name"]),
            str(room["furnishing"]),
            style,
            color_palette,
        )
        rendered_rooms.append((room, rendered))
    return compose_layout_locked_floor_plan(base_plan_bytes, rendered_rooms), "image/png"


async def generate_floor_plan_3d_concept(
    image_bytes: bytes,
    content_type: str | None,
    style: str,
    color_palette: str,
    layout_brief: str,
) -> tuple[bytes, str]:
    """Turn a labelled plan into one isometric, non-construction 3D visual concept."""
    settings = get_settings()
    api_key = settings.STABLE_DIFFUSION_API_KEY.strip()
    if not api_key:
        raise FloorPlan3DConceptError("3D concept generation is not configured. Set the image-generation API key in the backend environment.")

    prompt = (
        "Create exactly one furnished 3D floor-plan image from the attached dimensioned 2D home plan: a roofless, "
        "top-down 45-degree architectural dollhouse cutaway, viewed from directly above at a gentle angle. It must "
        "show the complete single home as one coherent layout with interior walls, floors, doors, and windows visible. "
        "Keep the same outer boundary, orientation, relative room positions, room sizes, adjacencies, doors, and "
        "circulation as the source plan. Do not crop away rooms, rotate the home, split it into panels, or invent rooms, "
        "floors, balconies, pools, roads, or external structures. Treat every visible room name and dimension as a hard "
        "semantic anchor for that exact room; never render dimension lines, measurements, labels, compass marks, or any plan text. Keep the "
        "area outside the outer walls plain and empty: no writing, symbols, signs, numbers, captions, or decorative border. Furnish "
        "every listed room fully and visibly according to its furnishing requirement in the layout brief: bedrooms need "
        "beds and wardrobes, living rooms need sofas and plants, kitchens need cabinets and appliances, dining spaces need "
        "a table and chairs, and bathrooms need their fixtures. Never remove, merge, move, or turn a visible kitchen "
        "or bathroom into another room; retain every visible kitchen and bathroom in its original position. Furnish in a "
        f"{style} interior style with a {color_palette} color palette. High-quality architectural visualization, "
        "clean materials, realistic lighting, consistent scale, top-oblique isometric camera. "
        "The following extracted layout brief is a hard constraint. Include every listed room only once in its "
        "listed relative position and keep the listed adjacencies. Use a room name only to select its furnishings; "
        "never display that name or any letters, signs, labels, measurements, or typography in the image. Do not "
        "replace a room function with a bedroom or any other room: "
        f"{layout_brief}"
    )
    negative_prompt = (
        "flat 2D blueprint, floor-plan labels, text, dimension lines, compass arrows, watermark, duplicate rooms, "
        "extra storeys, missing rooms, changed room functions, distorted walls, impossible doors, warped furniture, "
        "people, construction drawing, room labels, letters, words, typography, gibberish text, numbers, captions, "
        "symbols, writing at image edges, decorative border"
    )
    filename, mime_type = _source_image_metadata(content_type)
    data = {
        "prompt": prompt,
        "negative_prompt": negative_prompt,
        "output_format": "png",
        # The structure-control endpoint retains the layout while allowing the plan
        # to become a visual cutaway rather than a redrawn technical plan.
        "control_strength": "0.78",
    }
    headers = {"Authorization": f"Bearer {api_key}", "Accept": "image/*"}

    response = None
    last_error = "3D concept generation failed."
    retries = min(1, max(0, int(settings.STABLE_DIFFUSION_MAX_RETRIES)))
    async with httpx.AsyncClient(timeout=settings.STABLE_DIFFUSION_TIMEOUT) as client:
        for attempt in range(retries + 1):
            try:
                response = await client.post(
                    settings.STABLE_DIFFUSION_FLOOR_PLAN_API_URL,
                    headers=headers,
                    data=data,
                    files={"image": (filename, image_bytes, mime_type)},
                )
            except httpx.HTTPError as error:
                logger.warning("3D floor-plan concept request failed: %s", error)
                last_error = "3D concept request could not reach the image-generation service."
            else:
                if response.status_code == 200 and response.headers.get("content-type", "").startswith("image/"):
                    break
                logger.warning("3D floor-plan concept provider returned %s: %s", response.status_code, response.text[:300])
                if response.status_code == 401:
                    last_error = "The image-generation API key was rejected. Check the backend configuration."
                elif response.status_code == 402:
                    last_error = "The image-generation account has no available credit for this request."
                elif response.status_code == 429:
                    last_error = "The image-generation service is rate-limiting requests. Please wait a minute and try again."
                else:
                    last_error = f"The image-generation service returned HTTP {response.status_code}."
                if response.status_code not in {429, 500, 502, 503, 504}:
                    break
            if attempt < retries:
                await asyncio.sleep(min(2 ** attempt, 4))

    if response is None or response.status_code != 200:
        raise FloorPlan3DConceptError(last_error)
    response_type = response.headers.get("content-type", "").split(";", 1)[0]
    if not response_type.startswith("image/"):
        raise FloorPlan3DConceptError("The image-generation service returned an invalid 3D concept response.")

    return response.content, response_type

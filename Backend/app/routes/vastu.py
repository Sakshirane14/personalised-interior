import asyncio
import json
import logging
from io import BytesIO

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from PIL import Image, ImageDraw, ImageFont
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.dependencies import get_current_user, get_current_user_optional
from app.schemas.floor_plan import (
    FloorPlan3DConceptResponse,
    FloorPlanAnalyzeResponse,
    FloorPlanChatResponse,
    FloorPlanCompareResponse,
    FloorPlanRedesignResponse,
    FloorPlanRoomConceptResponse,
    FloorPlanRoomsResponse,
)
from app.schemas.vastu import VastuAnalyzeRequest, VastuAnalyzeResponse, VastuDirectionInfo
from app.services.floor_plan_3d import (
    FloorPlan3DConceptError,
    crop_floor_plan_room,
    generate_floor_plan_3d_concept,
    generate_room_3d_concept,
    remove_generated_edge_artifacts,
)
from app.services.floor_plan_analyzer import (
    FloorPlanAnalysisError,
    get_floor_plan_analyzer,
)
from app.services.storage import get_storage_service, resolve_local_upload_url
from app.services.vastu_engine import get_vastu_engine

router = APIRouter(prefix="/vastu", tags=["vastu"])
logger = logging.getLogger(__name__)


async def _read_plan_upload(image: UploadFile) -> bytes:
    settings = get_settings()
    if image.content_type not in settings.allowed_image_types_list:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Plan must be a JPEG, PNG, or WebP image.",
        )
    image_bytes = await image.read()
    if not image_bytes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Plan image is empty.",
        )
    if len(image_bytes) > settings.MAX_UPLOAD_SIZE:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Plan must be 10MB or smaller.",
        )
    return image_bytes


def _render_plan_adjustments(image_bytes: bytes, edits: list[dict]) -> bytes:
    """Overlay conceptual changes without redrawing the source plan."""
    try:
        image = Image.open(BytesIO(image_bytes)).convert("RGBA")
    except Exception as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Could not read the plan image.",
        ) from error
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default()
    width, height = image.size

    def draw_label(center_x: int, center_y: int, text: str, fill: str, outline: str) -> None:
        lines = text.replace(" / ", "\n/").replace(" ", "\n", 1)
        bounds = draw.multiline_textbbox((0, 0), lines, font=font, spacing=2, align="center")
        text_width = bounds[2] - bounds[0]
        text_height = bounds[3] - bounds[1]
        padding = max(5, min(width, height) // 80)
        left = max(1, min(width - text_width - 2 * padding - 1, center_x - text_width // 2 - padding))
        top = max(1, min(height - text_height - 2 * padding - 1, center_y - text_height // 2 - padding))
        draw.rounded_rectangle(
            (left, top, left + text_width + 2 * padding, top + text_height + 2 * padding),
            radius=padding,
            fill=fill,
            outline=outline,
            width=max(1, padding // 3),
        )
        draw.multiline_text(
            (left + padding, top + padding),
            lines,
            fill="#1F1F1F",
            font=font,
            spacing=2,
            align="center",
        )

    for index, edit in enumerate(edits, start=1):
        x = round(width * edit["x"] / 1000)
        y = round(height * edit["y"] / 1000)
        source_x, source_y = edit.get("source_x"), edit.get("source_y")
        replacement = edit.get("source_replacement", "")
        if source_x is not None and source_y is not None and replacement:
            draw_label(
                round(width * source_x / 1000),
                round(height * source_y / 1000),
                replacement,
                "#E7F1E8",
                "#4D7C59",
            )
        draw_label(x, y, edit["label"] or f"Proposed {index}", "#FFF0B8", "#9A761B")

    output = BytesIO()
    image.convert("RGB").save(output, format="PNG")
    return output.getvalue()


@router.post("/floor-plan/analyze", response_model=FloorPlanAnalyzeResponse)
async def analyze_floor_plan(
    image: UploadFile = File(...),
    north_at: str | None = Form(None),
    plan_type: str = Form("floor_plan"),
    current_user: dict = Depends(get_current_user_optional),
):
    image_bytes = await _read_plan_upload(image)
    try:
        return await get_floor_plan_analyzer().analyze_floor_plan(
            image_bytes,
            image.content_type or "",
            north_at,
            plan_type,
        )
    except FloorPlanAnalysisError as error:
        logger.warning("Floor-plan assessment failed: %s", error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI floor-plan assessment is temporarily unavailable.",
        ) from error


@router.post("/floor-plan/compare", response_model=FloorPlanCompareResponse)
async def compare_floor_plans(
    plan_a: UploadFile = File(...),
    plan_b: UploadFile = File(...),
    north_at: str | None = Form(None),
    plan_type: str = Form("floor_plan"),
    current_user: dict = Depends(get_current_user_optional),
):
    plan_a_bytes, plan_b_bytes = await asyncio.gather(
        _read_plan_upload(plan_a),
        _read_plan_upload(plan_b),
    )
    analyzer = get_floor_plan_analyzer()
    try:
        result_a, result_b = await asyncio.gather(
            analyzer.analyze_floor_plan(plan_a_bytes, plan_a.content_type or "", north_at, plan_type),
            analyzer.analyze_floor_plan(plan_b_bytes, plan_b.content_type or "", north_at, plan_type),
        )
    except FloorPlanAnalysisError as error:
        logger.warning("Floor-plan comparison failed: %s", error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI floor-plan comparison is temporarily unavailable.",
        ) from error

    findings_a = {
        finding["area"].strip().casefold(): finding
        for finding in result_a["findings"]
        if finding.get("area")
    }
    findings_b = {
        finding["area"].strip().casefold(): finding
        for finding in result_b["findings"]
        if finding.get("area")
    }
    differences = [
        (
            f"{findings_a[area]['area']}: Plan A is {findings_a[area]['assessment']} "
            f"({findings_a[area]['reason']}); Plan B is {findings_b[area]['assessment']} "
            f"({findings_b[area]['reason']})."
        )
        for area in findings_a.keys() & findings_b.keys()
        if findings_a[area]["assessment"] != findings_b[area]["assessment"]
    ][:8]
    score_a, score_b = result_a["score"], result_b["score"]
    if score_a is None or score_b is None:
        preferred_plan = None
        comparison_summary = (
            "There is not enough visible directional evidence to fairly prefer one plan."
        )
        decision_reason = "Confirm North and provide clear room labels before comparing directional placement."
        response_status = "insufficient_evidence"
    elif abs(score_a - score_b) <= 2:
        preferred_plan = "tie"
        comparison_summary = f"Both plans are close: Plan A scores {round(score_a)} and Plan B scores {round(score_b)}."
        decision_reason = "Review practical constraints and the individual findings before choosing."
        response_status = "analyzed"
    elif score_a > score_b:
        preferred_plan = "plan_a"
        comparison_summary = f"Plan A scores {round(score_a)}, ahead of Plan B at {round(score_b)} based on visible plan placement."
        decision_reason = "Plan A has stronger visible traditional Vastu alignment; confirm feasibility with a qualified professional."
        response_status = "analyzed"
    else:
        preferred_plan = "plan_b"
        comparison_summary = f"Plan B scores {round(score_b)}, ahead of Plan A at {round(score_a)} based on visible plan placement."
        decision_reason = "Plan B has stronger visible traditional Vastu alignment; confirm feasibility with a qualified professional."
        response_status = "analyzed"
    if not differences:
        differences = ["No directly comparable room findings were confidently identified in both plans."]
    return {
        "status": response_status,
        "plan_a": result_a,
        "plan_b": result_b,
        "preferred_plan": preferred_plan,
        "comparison_summary": comparison_summary,
        "decision_reason": decision_reason,
        "differences": differences,
    }


@router.post("/floor-plan/chat", response_model=FloorPlanChatResponse)
async def chat_with_floor_plan(
    image: UploadFile = File(...),
    question: str = Form(..., min_length=1, max_length=500),
    north_at: str | None = Form(None),
    plan_type: str = Form("floor_plan"),
    history: str = Form("[]"),
    current_user: dict = Depends(get_current_user_optional),
):
    image_bytes = await _read_plan_upload(image)
    try:
        parsed_history = json.loads(history)
    except json.JSONDecodeError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Chat history must be valid JSON.",
        ) from error
    if not isinstance(parsed_history, list):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Chat history must be a list.",
        )
    try:
        return await get_floor_plan_analyzer().answer_floor_plan_question(
            image_bytes,
            image.content_type or "",
            question,
            north_at,
            plan_type,
            parsed_history,
        )
    except FloorPlanAnalysisError as error:
        logger.warning("Floor-plan question failed: %s", error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The Floor Plan Assistant is temporarily unavailable.",
        ) from error


@router.post("/floor-plan/redesign", response_model=FloorPlanRedesignResponse)
async def generate_floor_plan_redesign(
    request: Request,
    image: UploadFile = File(...),
    recommendations: str = Form("[]"),
    current_user: dict = Depends(get_current_user_optional),
):
    image_bytes = await _read_plan_upload(image)
    try:
        parsed_recommendations = json.loads(recommendations)
    except json.JSONDecodeError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Recommendations must be valid JSON.",
        ) from error
    if not isinstance(parsed_recommendations, list):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Recommendations must be a list.",
        )
    applied = [
        item.strip()[:300]
        for item in parsed_recommendations
        if isinstance(item, str) and item.strip()
    ][:5]
    if not applied:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Analyze the plan first to select a recommendation.",
        )

    try:
        edits = await get_floor_plan_analyzer().locate_floor_plan_edits(
            image_bytes,
            image.content_type or "",
            applied,
        )
        if not edits:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="No proposed changes could be placed confidently on this plan.",
            )
        rendered_image = _render_plan_adjustments(image_bytes, edits)
        image_url = get_storage_service().upload_image(
            rendered_image,
            "image/png",
            folder="floor-plan-concepts",
        )
    except FloorPlanAnalysisError as error:
        logger.warning("Could not place floor-plan recommendations: %s", error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The proposed layout could not be prepared. Please try again.",
        ) from error
    except HTTPException:
        raise
    except Exception as error:
        logger.exception("Could not save the floor-plan concept")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save the proposed plan concept.",
        ) from error
    return {
        "image_url": resolve_local_upload_url(image_url, str(request.base_url)),
        "applied_recommendations": applied,
        "edits": [{"label": edit["label"], "change": edit["change"]} for edit in edits],
        "disclaimer": (
            "Highlighted labels are conceptual proposals over the original plan; "
            "unmarked walls and openings remain unchanged. Review with a qualified "
            "architect before construction."
        ),
    }


@router.post("/floor-plan/3d-concept", response_model=FloorPlan3DConceptResponse)
async def generate_floor_plan_3d(
    request: Request,
    image: UploadFile = File(...),
    style: str = Form("modern"),
    color_palette: str = Form("warm neutral"),
    plan_type: str = Form("floor_plan"),
    current_user: dict = Depends(get_current_user_optional),
):
    if plan_type != "floor_plan":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A home floor plan is required for a furnished home concept.",
        )
    if len(style.strip()) > 60 or len(color_palette.strip()) > 60:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Style and color palette must be 60 characters or fewer.",
        )
    image_bytes = await _read_plan_upload(image)
    try:
        analyzer = get_floor_plan_analyzer()
        layout_brief = await analyzer.extract_floor_plan_3d_brief(
            image_bytes,
            image.content_type or "",
        )
        generated_image, _ = await generate_floor_plan_3d_concept(
            image_bytes=image_bytes,
            content_type=image.content_type,
            style=style.strip() or "modern",
            color_palette=color_palette.strip() or "warm neutral",
            layout_brief=layout_brief,
        )
        cleaned_image = remove_generated_edge_artifacts(generated_image)
        image_url = get_storage_service().upload_image(
            cleaned_image,
            "image/png",
            folder="floor-plan-3d-concepts",
        )
    except (FloorPlan3DConceptError, FloorPlanAnalysisError) as error:
        logger.warning("Furnished 3D floor-plan concept failed: %s", error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The furnished floor-plan concept is temporarily unavailable.",
        ) from error
    except Exception as error:
        logger.exception("Could not save the furnished floor-plan concept")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not save the furnished floor-plan concept.",
        ) from error
    return {
        "image_url": resolve_local_upload_url(image_url, str(request.base_url)),
        "style": style.strip() or "modern",
        "color_palette": color_palette.strip() or "warm neutral",
        "disclaimer": (
            "This is an AI-generated visual concept, not an interactive 3D model "
            "or a precise architectural reconstruction. Verify room boundaries, "
            "dimensions, openings, and construction details with a qualified architect."
        ),
    }


@router.post("/floor-plan/rooms", response_model=FloorPlanRoomsResponse)
async def detect_floor_plan_rooms(
    image: UploadFile = File(...),
    current_user: dict = Depends(get_current_user_optional),
):
    image_bytes = await _read_plan_upload(image)
    try:
        rooms = await get_floor_plan_analyzer().locate_floor_plan_rooms(
            image_bytes,
            image.content_type or "",
        )
    except FloorPlanAnalysisError as error:
        logger.warning("Floor-plan room detection failed: %s", error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Room detection is temporarily unavailable.",
        ) from error
    return {
        "rooms": rooms,
        "disclaimer": "Detected room boundaries are a starting point. Review each room name and boundary before generating a concept.",
    }


@router.post("/floor-plan/room-concept", response_model=FloorPlanRoomConceptResponse)
async def generate_room_concept(
    request: Request,
    image: UploadFile = File(...),
    room: str = Form(...),
    style: str = Form("modern"),
    color_palette: str = Form("warm neutral"),
    current_user: dict = Depends(get_current_user_optional),
):
    image_bytes = await _read_plan_upload(image)
    try:
        room_data = json.loads(room)
        if not isinstance(room_data, dict) or not isinstance(room_data.get("name"), str):
            raise ValueError
        values = [room_data.get(field) for field in ("x", "y", "width", "height")]
        if any(isinstance(value, bool) or not isinstance(value, int) for value in values):
            raise ValueError
        x, y, width, height = values
        if not (
            0 <= x <= 1000 and 0 <= y <= 1000
            and 40 <= width <= 1000 and 40 <= height <= 1000
            and x + width <= 1000 and y + height <= 1000
        ):
            raise ValueError
    except (ValueError, TypeError, json.JSONDecodeError) as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The selected room region is invalid.",
        ) from error
    if len(style.strip()) > 60 or len(color_palette.strip()) > 60:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Style and color palette must be 60 characters or fewer.",
        )
    furnishing = room_data.get("furnishing")
    if not isinstance(furnishing, str):
        furnishing = "functional furniture appropriate to the room"
    try:
        room_crop = crop_floor_plan_room(
            image_bytes,
            {"x": x, "y": y, "width": width, "height": height},
        )
        generated_image, generated_type = await generate_room_3d_concept(
            room_crop,
            room_data["name"][:80],
            furnishing[:300],
            style.strip() or "modern",
            color_palette.strip() or "warm neutral",
        )
        image_url = get_storage_service().upload_image(
            generated_image,
            generated_type,
            folder="floor-plan-room-concepts",
        )
    except FloorPlan3DConceptError as error:
        logger.warning("Room concept generation failed: %s", error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The room concept is temporarily unavailable.",
        ) from error
    except Exception as error:
        logger.exception("Could not prepare the room concept")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not prepare the room concept.",
        ) from error
    return {
        "image_url": resolve_local_upload_url(image_url, str(request.base_url)),
        "room_name": room_data["name"][:80],
        "furnishing": furnishing[:300],
        "disclaimer": "This is an approximate room-level visual concept. Confirm dimensions and openings with a qualified professional.",
    }


@router.post("/analyze", response_model=VastuAnalyzeResponse)
async def analyze_vastu(
    request: VastuAnalyzeRequest,
    current_user: dict = Depends(get_current_user_optional)
):
    """
    Analyze Vastu compliance for a direction and room type combination
    """
    try:
        vastu_result = get_vastu_engine().analyze(request.direction, request.room_type)
        return VastuAnalyzeResponse(**vastu_result)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Vastu analysis failed: {str(e)}"
        )


@router.get("/direction/{direction}", response_model=VastuDirectionInfo)
async def get_direction_info(
    direction: str,
    current_user: dict = Depends(get_current_user_optional)
):
    """
    Get Vastu information for a specific direction
    """
    direction = direction.lower()
    rules = get_vastu_engine().rules.get(direction)
    if not rules:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid direction. Valid directions: {', '.join(get_vastu_engine().rules.keys())}"
        )
    
    return VastuDirectionInfo(
        direction=direction,
        ruling_element=rules["element"],
        suitable_rooms=rules["suitable_rooms"],
        colors=rules["colors"],
        tips=rules["dos"]
    )


@router.get("/score/{direction}/{room_type}")
async def get_vastu_score(
    direction: str,
    room_type: str,
    current_user: dict = Depends(get_current_user_optional)
):
    """
    Get Vastu score for a specific direction and room type
    """
    try:
        result = get_vastu_engine().analyze(direction, room_type)
        return {
            "direction": direction,
            "room_type": room_type,
            "vastu_score": result["vastu_score"],
            "rating": result["direction_rating"],
            "element": result["element_balance"]["dominant_element"]
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to get Vastu score: {str(e)}"
        )


@router.get("/remedies/{direction}/{room_type}")
async def get_vastu_remedies(
    direction: str,
    room_type: str,
    current_user: dict = Depends(get_current_user_optional)
):
    """
    Get Vastu remedies for a non-compliant placement
    """
    try:
        remedies = get_vastu_engine().get_remedies(direction, room_type)
        analysis = get_vastu_engine().analyze(direction, room_type)
        
        return {
            "direction": direction,
            "room_type": room_type,
            "current_score": analysis["vastu_score"],
            "remedies": remedies,
            "improvement_potential": min(100, analysis["vastu_score"] + 20)
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to get remedies: {str(e)}"
        )


@router.get("/directions")
async def get_all_directions(
    current_user: dict = Depends(get_current_user_optional)
):
    """
    Get all Vastu directions and their basic info
    """
    directions = []
    for direction, rules in get_vastu_engine().rules.items():
        directions.append({
            "direction": direction,
            "element": rules["element"],
            "ruling_planet": rules["ruling_planet"],
            "suitable_rooms": rules["suitable_rooms"][:3],  # Top 3
            "colors": rules["colors"][:3]  # Top 3
        })
    
    return {"directions": directions}

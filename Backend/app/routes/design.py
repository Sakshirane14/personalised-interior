"""
Design API Routes for AntarAalay.ai

Endpoints for:
- Generating AI designs with Stability AI
- Regenerating with customizations
- Fetching design history
"""
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from typing import List, Optional
from datetime import datetime, timedelta
import uuid
import asyncio
import json
import os
import hashlib
from sqlalchemy.orm import Session
import httpx

from app.dependencies import get_current_user, get_db
from app.models import (
    Design,
    DesignImageVastuAnalysis,
    DesignPerspectiveImage,
    Room,
    RoomOrientation,
    RoomPhoto,
    RoomPhotoDirection,
)
from app.config import get_settings
from app.schemas.design import (
    DesignGenerateRequest,
    DesignGenerateResponse,
    DesignResponse,
    DesignListResponse,
    DesignCustomizationRequest,
)
from app.schemas.room_scene import (
    RoomSceneDescription,
    SceneAnalysisRequest,
)
from app.services.ai_engine import EngineFactory, EngineType, GenerationRequest, GenerationResult
from app.database import get_db_manager
from app.services.firebase_client import get_firestore, get_firebase_storage
from app.services.room_service import room_upload_service
from app.services.room_scene_analyzer import (
    RoomSceneAnalysisError,
    RoomImageInput,
    get_room_scene_analyzer,
)
from app.services.design_consistency_analyzer import (
    DesignConsistencyAnalysisError,
    get_design_consistency_analyzer,
)
from app.services.vastu_image_analyzer import (
    VastuImageAnalysisError,
    get_vastu_image_analyzer,
)
from app.services.storage import resolve_local_upload_url
import logging

logger = logging.getLogger(__name__)

# Simple in-memory rate limiting
user_requests = {}
VALID_CAMERA_DIRECTIONS = {
    "north",
    "northeast",
    "east",
    "southeast",
    "south",
    "southwest",
    "west",
    "northwest",
}


def _resolve_room_image_url(image_url: str, backend_base_url: str) -> str:
    """Point locally stored upload URLs at the backend handling this request."""
    return resolve_local_upload_url(image_url, backend_base_url)


def _decode_json_field(value):
    if not isinstance(value, str):
        return value
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return value


def _decode_string_list(value) -> List[str]:
    decoded = _decode_json_field(value)
    if isinstance(decoded, list):
        return [item for item in decoded if isinstance(item, str)]
    if isinstance(decoded, str) and decoded and decoded != "None":
        return [decoded]
    return []


def _average_image_vastu_score(analyses: List[dict]) -> Optional[float]:
    scores = [
        analysis["score"]
        for analysis in analyses
        if isinstance(analysis, dict)
        and analysis.get("status") == "analyzed"
        and isinstance(analysis.get("score"), (int, float))
        and not isinstance(analysis.get("score"), bool)
    ]
    return sum(scores) / len(scores) if scores else None


def _perspective_image_payload(
    perspective: DesignPerspectiveImage,
    backend_base_url: str,
) -> dict:
    return {
        "id": perspective.id,
        "room_photo_id": perspective.room_photo_id,
        "source_image_url": _resolve_room_image_url(
            perspective.source_image_url,
            backend_base_url,
        ),
        "image_url": (
            _resolve_room_image_url(perspective.image_url, backend_base_url)
            if perspective.image_url
            else None
        ),
        "view_label": perspective.view_label,
        "sort_order": perspective.sort_order,
        "status": perspective.status,
        "error_message": perspective.error_message,
    }


def _update_perspective_status(
    design_id: str,
    room_photo_id: str,
    status_value: str,
    image_url: str | None = None,
    error_message: str | None = None,
) -> None:
    with get_db_manager().session_scope() as session:
        perspective = session.query(DesignPerspectiveImage).filter_by(
            design_id=design_id,
            room_photo_id=room_photo_id,
        ).first()
        if perspective is None:
            return
        perspective.status = status_value
        perspective.image_url = image_url
        perspective.error_message = error_message[:500] if error_message else None
        perspective.updated_at = datetime.utcnow()


async def _generate_additional_perspectives(
    design_id: str,
    user_id: str,
    backend_base_url: str,
    room_photo_id: str | None = None,
) -> None:
    with get_db_manager().session_scope() as session:
        design = session.query(Design).filter_by(
            id=design_id,
            user_id=user_id,
        ).first()
        if design is None:
            logger.warning("Additional angle task could not find design %s", design_id)
            return
        rows = session.query(DesignPerspectiveImage).filter_by(
            design_id=design_id,
        ).order_by(DesignPerspectiveImage.sort_order).all()
        if room_photo_id:
            rows = [row for row in rows if row.room_photo_id == room_photo_id]
        selected_rows = [
            {
                "room_photo_id": row.room_photo_id,
                "source_image_url": row.source_image_url,
                "view_label": row.view_label,
                "generation_context": dict(row.generation_context or {}),
            }
            for row in rows
            if row.status in {"queued", "failed"}
        ]
        design_data = {
            "image_url": design.image_1_url,
            "style": design.style,
            "wall_color": design.wall_color,
            "flooring_material": design.flooring_material,
        }

    if not selected_rows:
        return

    settings = get_settings()
    if not settings.STABLE_DIFFUSION_API_KEY.strip():
        message = "Image-to-image generation is not configured. Set STABLE_DIFFUSION_API_KEY in the local backend environment."
        for row in selected_rows:
            _update_perspective_status(
                design_id, row["room_photo_id"], "failed", error_message=message
            )
        return

    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
        try:
            primary_design_url = _resolve_room_image_url(
                design_data["image_url"] or "",
                backend_base_url,
            )
            primary_design_response = await client.get(primary_design_url)
            if primary_design_response.status_code != 200:
                raise DesignConsistencyAnalysisError(
                    "Could not load the primary generated design for style matching."
                )
            if len(primary_design_response.content) > settings.MAX_UPLOAD_SIZE:
                raise DesignConsistencyAnalysisError(
                    "The primary generated design is too large to analyze."
                )
            content_type = primary_design_response.headers.get(
                "content-type", ""
            ).split(";")[0].strip()
            specification = await get_design_consistency_analyzer().analyze_primary_design(
                primary_design_response.content,
                content_type,
                design_data["style"],
            )
        except (httpx.HTTPError, DesignConsistencyAnalysisError) as error:
            logger.warning(
                "Could not create a shared style specification for design %s: %s",
                design_id,
                error,
            )
            for row in selected_rows:
                _update_perspective_status(
                    design_id,
                    row["room_photo_id"],
                    "failed",
                    error_message=str(error),
                )
            return

        engine = EngineFactory.create_engine(
            EngineType.STABILITY,
            {
                "stability_api_key": settings.STABLE_DIFFUSION_API_KEY,
                "stability_api_url": settings.STABLE_DIFFUSION_API_URL,
                "stability_timeout_seconds": settings.STABLE_DIFFUSION_TIMEOUT,
            },
        )
        shared_specification = {
            "style": specification.interior_style,
            "palette": specification.color_palette[:5],
            "furniture_and_materials": specification.furniture_design_materials[:7],
            "walls": specification.wall_finishes,
            "floor": specification.floor_finishes,
            "lighting": specification.lighting_fixtures[:4],
            "decor": specification.decorative_elements[:6],
            "fixed_features": specification.architectural_features[:5],
        }
        spec_prompt = (
            "Match the same design as the primary output. Shared design specification: "
            + json.dumps(shared_specification, separators=(",", ":"))
            + ". Preserve this source photograph's own camera viewpoint, architecture, "
            "doors, windows, and room geometry."
        )

        for row in selected_rows:
            photo_id = row["room_photo_id"]
            _update_perspective_status(design_id, photo_id, "running")
            try:
                source_url = _resolve_room_image_url(
                    row["source_image_url"],
                    backend_base_url,
                )
                source_response = await client.get(source_url)
                if source_response.status_code != 200:
                    raise RuntimeError(
                        f"Could not load the original room view (HTTP {source_response.status_code})."
                    )
                if len(source_response.content) > settings.MAX_UPLOAD_SIZE:
                    raise RuntimeError("The original room view is too large to generate.")

                with get_db_manager().session_scope() as session:
                    direction_metadata = session.query(RoomPhotoDirection).filter_by(
                        image_id=photo_id
                    ).first()
                    camera_direction = (
                        direction_metadata.direction
                        if direction_metadata
                        and direction_metadata.is_reliable
                        and direction_metadata.direction
                        else None
                    )

                context = row["generation_context"]
                generation_request = GenerationRequest(
                    primary_image=source_response.content,
                    room_images={"additional_view": source_response.content},
                    room_type=context.get("room_type") or "living",
                    furniture_style=design_data["style"].lower(),
                    wall_color=design_data["wall_color"] or "white",
                    flooring_material=design_data["flooring_material"] or "hardwood",
                    color_scheme=context.get("color_scheme"),
                    room_direction=camera_direction,
                    room_location=context.get("room_location"),
                    custom_prompt=(
                        f"{context.get('custom_prompt') or ''} {spec_prompt}".strip()
                    ),
                    image_strength=0.75,
                    num_outputs=1,
                )
                result = await engine.generate_img2img(generation_request)
                if not result.success or not result.generated_images:
                    raise RuntimeError(
                        result.error_message or "The image provider returned no redesigned image."
                    )
                _update_perspective_status(
                    design_id,
                    photo_id,
                    "completed",
                    image_url=result.generated_images[0],
                )
            except Exception as error:
                logger.exception(
                    "Additional angle generation failed for design %s photo %s",
                    design_id,
                    photo_id,
                )
                _update_perspective_status(
                    design_id,
                    photo_id,
                    "failed",
                    error_message=f"Additional angle generation failed: {error}",
                )


def check_rate_limit(user_id: str, limit: int = 5, window_minutes: int = 1) -> bool:
    """Simple rate limiting check."""
    now = datetime.utcnow()
    window_start = now - timedelta(minutes=window_minutes)
    
    # Clean old requests
    if user_id in user_requests:
        user_requests[user_id] = [req_time for req_time in user_requests[user_id] if req_time > window_start]
    else:
        user_requests[user_id] = []
    
    # Check if under limit
    if len(user_requests[user_id]) >= limit:
        return False
    
    # Add current request
    user_requests[user_id].append(now)
    return True


async def _analyze_generated_images(
    image_urls: List[str],
    room_type: str,
    camera_direction: str,
    backend_base_url: str,
    room_location: Optional[str] = None,
) -> List[dict]:
    analyzer = get_vastu_image_analyzer()
    if not analyzer.is_configured:
        return [
            {
                **analyzer.unavailable_result(room_type, camera_direction),
                "image_index": index,
                "room_location": room_location,
            }
            for index, _ in enumerate(image_urls, start=1)
        ]

    async def analyze_one(index: int, image_url: str) -> dict:
        resolved_url = _resolve_room_image_url(image_url, backend_base_url)
        try:
            async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
                response = await client.get(resolved_url)
            if response.status_code != 200:
                raise VastuImageAnalysisError(
                    f"Could not load generated image {index} for Vastu analysis "
                    f"(HTTP {response.status_code})."
                )
            if len(response.content) > get_settings().MAX_UPLOAD_SIZE:
                raise VastuImageAnalysisError(
                    f"Generated image {index} is too large to analyze."
                )
            content_type = response.headers.get("content-type", "").split(";")[0].strip()
            assessment = await analyzer.analyze_image(
                response.content,
                content_type,
                room_type,
                camera_direction,
                room_location,
            )
        except httpx.HTTPError as error:
            logger.warning("Could not load generated image %s for Vastu analysis: %s", index, error)
            assessment = analyzer.failed_result(
                room_type,
                camera_direction,
                f"Could not load generated image {index} for Vastu analysis.",
                room_location,
            )
        except VastuImageAnalysisError as error:
            logger.warning("Vastu analysis failed for generated image %s: %s", index, error)
            assessment = analyzer.failed_result(
                room_type,
                camera_direction,
                str(error),
                room_location,
            )
        return {**assessment, "image_index": index}

    return await asyncio.gather(
        *(analyze_one(index, image_url) for index, image_url in enumerate(image_urls, start=1))
    )


async def _save_generated_design(
    db: Session,
    user_id: str,
    request: DesignGenerateRequest,
    result: GenerationResult,
    backend_base_url: str,
    camera_direction: str,
) -> str:
    image_urls = result.generated_images[:3]
    assessments = await _analyze_generated_images(
        image_urls,
        request.room_type or "living",
        camera_direction,
        backend_base_url,
        request.room_location,
    )
    design_id = str(uuid.uuid4())
    design = Design(
        id=design_id,
        user_id=user_id,
        room_id=request.room_id,
        style=request.style,
        wall_color=request.wall_color,
        flooring_material=request.flooring_material,
        image_1_url=image_urls[0] if len(image_urls) > 0 else None,
        image_2_url=image_urls[1] if len(image_urls) > 1 else None,
        image_3_url=image_urls[2] if len(image_urls) > 2 else None,
        estimated_cost=50000,
        budget_match_percentage=85.0,
        furniture_breakdown=json.dumps({
            "sofa": {"adjusted_price": 15000, "base_price": 12000, "quantity": 1},
            "table": {"adjusted_price": 8000, "base_price": 6000, "quantity": 1},
            "chairs": {"adjusted_price": 5000, "base_price": 4000, "quantity": 2}
        }),
        vastu_score=_average_image_vastu_score(assessments),
        vastu_suggestions=None,
        vastu_warnings=None,
        status="completed",
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow(),
    )
    db.add(design)
    for analysis in assessments:
        db.add(
            DesignImageVastuAnalysis(
                id=str(uuid.uuid4()),
                design_id=design_id,
                image_index=analysis["image_index"],
                assessment=analysis,
            )
        )
    db.commit()
    return design_id


router = APIRouter(prefix="/design", tags=["design"])


@router.post("/generate", response_model=DesignGenerateResponse)
async def generate_design(
    request: DesignGenerateRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Generate AI interior designs using Models Lab API.
    
    - Uses professional Models Lab AI for high-quality interior design
    - Generates 3 professional interior variations
    - Applies rate limiting (5 per minute per user)
    - Saves designs to local database
    - Returns professional AI-generated images
    """
    try:
        user_id = current_user.get('uid') or current_user.get('localId') or current_user.get('user_id')
        
        print(f"=== DESIGN GENERATION STARTED ===")
        print(f"User ID: {user_id}")
        print(f"Request: room_id={request.room_id}, style={request.style}")
        
        # Check rate limiting
        if not check_rate_limit(user_id, limit=5, window_minutes=1):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded: Maximum 5 design generations per minute"
            )
        
        logger.info(f"Starting professional design generation for user {user_id}")
        logger.info(f"Room ID: {request.room_id}, Style: {request.style}, Wall: {request.wall_color}, Flooring: {request.flooring_material}")
        
        from app.services.ai_engine import EngineFactory, EngineType
        from app.services.ai_engine.base_engine import GenerationRequest
        from app.config import get_settings
        
        settings = get_settings()
        if not settings.STABLE_DIFFUSION_API_KEY.strip():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Image-to-image generation is not configured. Set "
                    "STABLE_DIFFUSION_API_KEY in the local backend environment."
                ),
            )

        engine_config = {
            'stability_api_key': settings.STABLE_DIFFUSION_API_KEY,
            'stability_api_url': settings.STABLE_DIFFUSION_API_URL,
            'stability_timeout_seconds': settings.STABLE_DIFFUSION_TIMEOUT,
        }
        engine_type = EngineType.STABILITY
        print(f"Creating {engine_type.value} engine")
        engine = EngineFactory.create_engine(engine_type, engine_config)
        print(f"{engine_type.value} engine created successfully")
        
        room_base_id = request.room_id.split('_')[0]
        single_room = db.query(Room).filter_by(id=request.room_id, user_id=user_id).first()
        rooms = [single_room] if single_room else []
        if not rooms:
            for direction in ['north', 'south', 'east', 'west']:
                room_id = f"{room_base_id}_{direction}"
                room = db.query(Room).filter_by(id=room_id, user_id=user_id).first()
                if room:
                    rooms.append(room)
        
        print(f"Found {len(rooms)} room images")
        
        if not rooms:
            print(f"ERROR: No rooms found for {room_base_id}")
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Room images not found"
            )

        orientation = db.query(RoomOrientation).filter_by(
            room_id=room_base_id,
            user_id=user_id
        ).first()
        photo_records = (
            db.query(RoomPhoto)
            .filter(RoomPhoto.room_id == room_base_id)
            .order_by(RoomPhoto.sort_order)
            .all()
        )
        primary_photo_record = next(
            (photo for photo in photo_records if photo.is_primary),
            photo_records[0] if photo_records else None,
        )
        primary_photo_direction = (
            db.query(RoomPhotoDirection).filter_by(
                image_id=primary_photo_record.id
            ).first()
            if primary_photo_record
            else None
        )
        room_direction = (
            orientation.direction
            if orientation
            else primary_photo_direction.direction
            if primary_photo_direction and primary_photo_direction.is_reliable
            else rooms[0].direction
        )
        if room_direction not in VALID_CAMERA_DIRECTIONS:
            room_direction = None
        
        print(f"Getting the uploaded room photo...")
        # Prefer the photo tagged with the saved camera direction; otherwise use
        # the first available view for older multi-photo room records.
        primary_room = next(
            (room for room in rooms if room.direction == room_direction),
            rooms[0],
        )
        primary_image_url = _resolve_room_image_url(
            primary_room.image_url,
            str(http_request.base_url),
        )
        print(f"Primary room image URL: {primary_image_url}")
        
        print(f"Downloading room images...")
        async with httpx.AsyncClient() as client:
            response = await client.get(primary_image_url)
            print(f"Download response status: {response.status_code}")
            if response.status_code != 200:
                print(f"ERROR: Failed to download image: {response.status_code}")
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Failed to download room image"
                )
            primary_image = response.content
            print(f"Downloaded {len(primary_image)} bytes")

            room_image_urls = {
                room.direction: _resolve_room_image_url(
                    room.image_url,
                    str(http_request.base_url),
                )
                for room in rooms
            }
            additional_urls = list(
                dict.fromkeys(
                    image_url
                    for image_url in room_image_urls.values()
                    if image_url != primary_image_url
                )
            )
            additional_responses = await asyncio.gather(
                *(client.get(image_url) for image_url in additional_urls)
            )
            downloaded_images = {primary_image_url: primary_image}
            downloaded_images.update(
                {
                    image_url: response.content
                    for image_url, response in zip(additional_urls, additional_responses)
                    if response.status_code == 200
                }
            )
            room_images = {
                direction: downloaded_images[image_url]
                for direction, image_url in room_image_urls.items()
                if image_url in downloaded_images
            }
        
        print(f"Downloaded {len(room_images)} room images")
        print(f"Creating GenerationRequest...")
        # Create generation request for Models Lab
        gen_request = GenerationRequest(
            primary_image=primary_image,
            room_images=room_images,
            room_type=request.room_type or "living",
            furniture_style=request.style.lower(),
            wall_color=request.wall_color.lower(),
            flooring_material=request.flooring_material.lower(),
            color_scheme=request.color_scheme,
            room_direction=room_direction,
            room_location=request.room_location,
            custom_prompt=request.custom_prompt,
            vastu_score=None,
            vastu_suggestions=None,
            vastu_warnings=None,
            image_strength=0.75,
        )
        print(f"GenerationRequest created successfully")
        
        # Use image-to-image generation so the uploaded room remains the reference.
        print(f"Using {engine_type.value} engine for generation...")
        
        try:
            result = await engine.generate_img2img(gen_request)
        except Exception as error:
            logger.exception("Stability AI image-to-image generation failed")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=(
                    "AI image generation failed. No sample or placeholder image "
                    f"was returned. Provider error: {error}"
                ),
            ) from error

        print(f"AI generation result: success={result.success}, images={len(result.generated_images)}")
        if not result.success or not result.generated_images:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=(
                    "AI image generation failed. No sample or placeholder image "
                    f"was returned. Provider error: {result.error_message or 'no image was returned'}"
                ),
            )
        
        print(f"Saving designs to database...")
        design_id = await _save_generated_design(
            db,
            user_id,
            request,
            result,
            str(http_request.base_url),
            room_direction or "unknown",
        )

        queued_perspectives = []
        if request.generate_additional_angles and primary_photo_record:
            for photo in photo_records:
                if photo.is_primary:
                    continue
                queued_perspectives.append(
                    DesignPerspectiveImage(
                        id=str(uuid.uuid4()),
                        design_id=design_id,
                        room_photo_id=photo.id,
                        source_image_url=photo.image_url,
                        view_label=photo.view_label,
                        sort_order=photo.sort_order,
                        generation_context={
                            "room_type": request.room_type,
                            "room_location": request.room_location,
                            "color_scheme": request.color_scheme,
                            "custom_prompt": request.custom_prompt,
                        },
                        status="queued",
                    )
                )
            if queued_perspectives:
                db.add_all(queued_perspectives)
                db.commit()
                background_tasks.add_task(
                    _generate_additional_perspectives,
                    design_id,
                    user_id,
                    str(http_request.base_url),
                )
        
        logger.info(f"Generated {len(result.generated_images)} designs with Stability AI in {result.inference_time_seconds:.2f}s")
        logger.info(f"Designs saved to database: {design_id}")
        
        return DesignGenerateResponse(
            design_id=design_id,
            status='success',
            message=(
                f'Generated {len(result.generated_images)} designs using Stability AI image-to-image'
                + (
                    '. Additional perspectives are generating in the background.'
                    if queued_perspectives
                    else ''
                )
            )
        )
        
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        logger.error(f"Design generation failed: {e}")
        logger.error(f"Traceback: {traceback.format_exc()}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Generation failed: {str(e)}"
        )


@router.get("/{design_id}/additional-perspectives")
async def get_additional_perspectives(
    design_id: str,
    http_request: Request,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user.get("uid") or current_user.get("localId") or current_user.get("user_id")
    design = db.query(Design).filter_by(id=design_id, user_id=user_id).first()
    if not design:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Design not found.",
        )
    rows = db.query(DesignPerspectiveImage).filter_by(
        design_id=design_id,
    ).order_by(DesignPerspectiveImage.sort_order).all()
    return {
        "perspectives": [
            _perspective_image_payload(row, str(http_request.base_url))
            for row in rows
        ]
    }


@router.post("/{design_id}/additional-perspectives/{room_photo_id}/retry")
async def retry_additional_perspective(
    design_id: str,
    room_photo_id: str,
    http_request: Request,
    background_tasks: BackgroundTasks,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user.get("uid") or current_user.get("localId") or current_user.get("user_id")
    design = db.query(Design).filter_by(id=design_id, user_id=user_id).first()
    if not design:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Design not found.",
        )
    perspective = db.query(DesignPerspectiveImage).filter_by(
        design_id=design_id,
        room_photo_id=room_photo_id,
    ).first()
    if not perspective:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Additional room view was not found.",
        )
    if perspective.status != "failed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only a failed additional view can be retried.",
        )
    perspective.status = "queued"
    perspective.error_message = None
    db.commit()
    background_tasks.add_task(
        _generate_additional_perspectives,
        design_id,
        user_id,
        str(http_request.base_url),
        room_photo_id,
    )
    return _perspective_image_payload(perspective, str(http_request.base_url))


@router.post("/{design_id}/regenerate", response_model=DesignResponse)
async def regenerate_design(
    design_id: str,
    request: DesignCustomizationRequest,
    current_user: dict = Depends(get_current_user)
):
    """
    Regenerate design with new customization options.
    
    - Uses layout-preserving image-to-image transformation
    - Applies new styling parameters
    - Creates new design version
    - Maintains original room geometry
    """
    try:
        user_id = current_user.get('uid') or current_user.get('localId')
        
        # Get AI design service
        from app.services.ai_design_service import get_ai_design_service
        ai_service = await get_ai_design_service()
        
        # Prepare updates
        updates = {}
        if request.style:
            updates['furniture_style'] = request.style
        if request.wall_color:
            updates['wall_color'] = request.wall_color
        if request.flooring_material:
            updates['flooring_material'] = request.flooring_material
        
        # Regenerate design
        result = await ai_service.regenerate_design(
            user_id=user_id,
            user_data=current_user,
            design_id=design_id,
            updates=updates
        )
        
        if result['status'] == 'rate_limited':
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "error_code": result['error_code'],
                    "message": result['message']
                }
            )
        
        if result['status'] == 'failed':
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=result['message']
            )
        
        logger.info(f"Design regenerated: {result['design_id']} from original {design_id}")
        
        # Return the new design
        return DesignResponse(
            design_id=result['design_id'],
            room_id=result.get('room_id', ''),
            user_id=user_id,
            style=request.style,
            customization=updates,
            generated_images=result.get('generated_images', []),
            created_at=datetime.now().isoformat(),
            updated_at=datetime.now().isoformat()
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Design regeneration failed: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Regeneration failed: {str(e)}"
        )


@router.get("/room/{room_id}", response_model=DesignListResponse)
async def get_room_designs(
    room_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Get all designs for a room.
    """
    try:
        user_id = current_user.get('uid') or current_user.get('localId')
        
        # Verify room ownership
        room = await room_upload_service.get_room(room_id, user_id)
        if not room:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Room not found"
            )
        
        # Get designs
        firestore = get_firestore()
        designs = await firestore.get_room_designs(room_id, user_id)
        
        return DesignListResponse(
            designs=[DesignResponse(**d) for d in designs],
            total=len(designs)
        )

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Failed to fetch designs: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch designs: {str(e)}"
        )


@router.get("/room/{room_id}/with-details")
async def get_room_designs_with_details(
    room_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Get room designs along with room preview and budget summary.

    This endpoint is consumed by the frontend Designs page.
    """
    try:
        user_id = current_user.get('uid') or current_user.get('localId')

        room = await room_upload_service.get_room(room_id, user_id)
        if not room:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Room not found"
            )

        # Get designs from local database instead of Firestore
        from app.database import get_db_manager
        from app.models.design import Design
        
        db_manager = get_db_manager()
        with db_manager.session_scope() as session:
            designs = session.query(Design).filter(
                Design.room_id == room_id,
                Design.user_id == user_id
            ).order_by(Design.created_at.desc()).all()
            
            # Convert to list of dicts - match DesignResponse schema
            designs_list = []
            for design in designs:
                image_analyses = [
                    _decode_json_field(analysis.assessment)
                    for analysis in session.query(DesignImageVastuAnalysis)
                    .filter_by(design_id=design.id)
                    .order_by(DesignImageVastuAnalysis.image_index)
                    .all()
                ]
                # Parse furniture_breakdown from JSON string if needed
                furniture_data = design.furniture_breakdown
                if isinstance(furniture_data, str):
                    try:
                        furniture_data = json.loads(furniture_data)
                    except:
                        furniture_data = {}
                
                # Ensure furniture_data has the correct structure with adjusted_price
                if furniture_data and isinstance(furniture_data, dict):
                    formatted_furniture = {}
                    for item, details in furniture_data.items():
                        if isinstance(details, dict) and 'adjusted_price' in details:
                            formatted_furniture[item] = details
                        else:
                            # Convert simple number to proper structure
                            formatted_furniture[item] = {
                                'adjusted_price': details if isinstance(details, (int, float)) else 0,
                                'base_price': details if isinstance(details, (int, float)) else 0,
                                'quantity': 1
                            }
                    furniture_data = formatted_furniture
                
                designs_list.append({
                    'id': design.id,
                    'room_id': design.room_id,
                    'user_id': design.user_id,
                    'style': design.style,
                    'budget': design.budget or 0,
                    'image_1_url': design.image_1_url,
                    'image_2_url': design.image_2_url,
                    'image_3_url': design.image_3_url,
                    'estimated_cost': design.estimated_cost or 50000,
                    'budget_match_percentage': design.budget_match_percentage or 85,
                    'furniture_breakdown': furniture_data or {},
                    'vastu_score': _average_image_vastu_score(image_analyses),
                    'vastu_suggestions': [],
                    'vastu_warnings': [],
                    'image_vastu_analyses': image_analyses,
                    'status': design.status,
                    'created_at': design.created_at if design.created_at else datetime.utcnow()
                })

        room_image_url = (room.get("images") or {}).get("north")
        room_payload = {
            "id": room.get("room_id") or room_id,
            "image_url": room_image_url,
            "room_type": room.get("room_type"),
            "direction": room.get("direction"),
        }

        designs_payload = []
        for d in designs_list:
            design_obj = DesignResponse(**d)
            design_dump = design_obj.model_dump()
            logger.info(f"DesignResponse dump: {design_dump}")
            designs_payload.append(
                {
                    "design": design_dump,
                    "room_image_url": room_image_url,
                    "budget_summary": None,
                }
            )

        response_data = {
            "designs": designs_payload,
            "total": len(designs_payload),
            "room": room_payload,
        }
        logger.info(f"Full API response: {response_data}")
        return response_data
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Failed to fetch designs with details: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch designs with details: {str(e)}"
        )


@router.post(
    "/{design_id}/scene-analysis",
    response_model=RoomSceneDescription,
)
async def analyze_design_image_scene(
    design_id: str,
    request: SceneAnalysisRequest,
    http_request: Request,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Analyze a selected redesign together with original room views for an editable 3D scene."""
    user_id = current_user.get("uid") or current_user.get("localId") or current_user.get("user_id")
    design = db.query(Design).filter(
        Design.id == design_id,
        Design.user_id == user_id,
    ).first()
    if not design:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Design not found",
        )

    image_url = getattr(design, f"image_{request.image_index}_url")
    if not image_url:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The selected design image was not found.",
        )

    analyzer = get_room_scene_analyzer()
    resolved_url = _resolve_room_image_url(image_url, str(http_request.base_url))
    photo_records = (
        db.query(RoomPhoto)
        .filter(RoomPhoto.room_id == design.room_id)
        .order_by(RoomPhoto.sort_order)
        .all()
    )
    measurements = {"width": None, "length": None, "height": None}
    room_references: list[dict] = []
    if photo_records:
        primary_photo = next((photo for photo in photo_records if photo.is_primary), photo_records[0])
        direction_records = (
            db.query(RoomPhotoDirection)
            .filter(RoomPhotoDirection.image_id.in_([photo.id for photo in photo_records]))
            .all()
        )
        directions_by_image_id = {
            record.image_id: record for record in direction_records
        }
        measurements = {
            "width": primary_photo.room_width,
            "length": primary_photo.room_length,
            "height": primary_photo.room_height,
        }
        room_references = [
            {
                "url": _resolve_room_image_url(photo.image_url, str(http_request.base_url)),
                "label": photo.view_label or ("primary view" if photo.is_primary else None),
                "image_id": photo.id,
                "direction": directions_by_image_id[photo.id].direction
                if photo.id in directions_by_image_id
                else None,
                "heading_degrees": directions_by_image_id[photo.id].heading_degrees
                if photo.id in directions_by_image_id
                else None,
                "direction_source": directions_by_image_id[photo.id].direction_source
                if photo.id in directions_by_image_id
                else "unavailable",
                "heading_reference": directions_by_image_id[photo.id].heading_reference
                if photo.id in directions_by_image_id
                else "unknown",
                "is_reliable": directions_by_image_id[photo.id].is_reliable
                if photo.id in directions_by_image_id
                else False,
            }
            for photo in photo_records[:4]
        ]
    else:
        legacy_photos = (
            db.query(Room)
            .filter(
                Room.user_id == user_id,
                Room.id.like(f"{design.room_id}%"),
            )
            .all()
        )
        room_references = [
            {
                "url": _resolve_room_image_url(photo.image_url, str(http_request.base_url)),
                "label": photo.direction,
                "image_id": photo.id,
                "direction": photo.direction,
                "heading_degrees": None,
                "direction_source": "manual" if photo.direction else "unavailable",
                "heading_reference": "unknown",
                "is_reliable": bool(photo.direction),
            }
            for photo in legacy_photos[:4]
        ]

    cache_material = json.dumps(
        {
            "design": resolved_url,
            "room_photos": room_references,
            "measurements": measurements,
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    cache_key = hashlib.sha256(cache_material).hexdigest()
    cached_scene = analyzer.get_cached_scene(cache_key)
    if cached_scene is not None:
        return cached_scene
    if not analyzer.is_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="3D scene analysis is unavailable. Configure GEMINI_API_KEY on the backend.",
        )

    download_urls = [resolved_url, *(photo["url"] for photo in room_references)]
    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
            responses = await asyncio.gather(
                *(client.get(url) for url in download_urls),
                return_exceptions=True,
            )
    except httpx.HTTPError as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not load the selected design and original room photos for scene analysis.",
        ) from error

    if any(isinstance(response, BaseException) for response in responses):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not load all selected design and original room photos for scene analysis.",
        )
    image_responses = [
        response for response in responses
        if not isinstance(response, BaseException)
    ]
    for response in image_responses:
        if response.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Could not load all selected design and original room photos for scene analysis.",
            )
        if len(response.content) > get_settings().MAX_UPLOAD_SIZE:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="A selected design or original room photo is too large to analyze.",
            )

    content_types = [
        response.headers.get("content-type", "").split(";")[0].strip()
        for response in image_responses
    ]
    original_images = [
        RoomImageInput(
            image_bytes=response.content,
            content_type=content_type,
            label=photo["label"],
            image_id=photo["image_id"],
            heading_degrees=photo["heading_degrees"],
            direction=photo["direction"],
            direction_source=photo["direction_source"],
            heading_reference=photo["heading_reference"],
            is_reliable=photo["is_reliable"],
        )
        for response, content_type, photo in zip(
            image_responses[1:],
            content_types[1:],
            room_references,
        )
    ]
    try:
        return await analyzer.analyze_image(
            image_responses[0].content,
            content_types[0],
            cache_key,
            room_images=original_images,
            measurements=measurements,
        )
    except RoomSceneAnalysisError as error:
        logger.warning("3D scene analysis failed for design %s image %s: %s", design_id, request.image_index, error)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(error),
        ) from error


@router.get("/{design_id}", response_model=DesignResponse)
async def get_design(
    design_id: str,
    http_request: Request,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Get a specific design by ID.
    """
    try:
        user_id = current_user.get('uid') or current_user.get('localId')
        
        # Query PostgreSQL instead of Firestore
        design = db.query(Design).filter(
            Design.id == design_id,
            Design.user_id == user_id
        ).first()
        
        if not design:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Design not found"
            )

        image_analyses = (
            db.query(DesignImageVastuAnalysis)
            .filter_by(design_id=design.id)
            .order_by(DesignImageVastuAnalysis.image_index)
            .all()
        )
        image_analysis_payloads = [
            _decode_json_field(analysis.assessment)
            for analysis in image_analyses
        ]
        
        # Convert to response format
        design_dict = {
            "id": design.id,
            "room_id": design.room_id,
            "user_id": design.user_id,
            "style": design.style,
            "budget": design.budget,
            "wall_color": design.wall_color,
            "flooring_material": design.flooring_material,
            "image_1_url": _resolve_room_image_url(
                design.image_1_url, str(http_request.base_url)
            ) if design.image_1_url else None,
            "image_2_url": _resolve_room_image_url(
                design.image_2_url, str(http_request.base_url)
            ) if design.image_2_url else None,
            "image_3_url": _resolve_room_image_url(
                design.image_3_url, str(http_request.base_url)
            ) if design.image_3_url else None,
            "estimated_cost": design.estimated_cost,
            "budget_match_percentage": design.budget_match_percentage,
            "furniture_breakdown": _decode_json_field(design.furniture_breakdown),
            "vastu_score": _average_image_vastu_score(image_analysis_payloads),
            "vastu_suggestions": _decode_string_list(design.vastu_suggestions),
            "vastu_warnings": _decode_string_list(design.vastu_warnings),
            "image_vastu_analyses": image_analysis_payloads,
            "status": design.status,
            "created_at": design.created_at.isoformat() if design.created_at else None,
            "updated_at": design.updated_at.isoformat() if design.updated_at else None,
        }
        
        return DesignResponse(**design_dict)
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Failed to fetch design: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch design: {str(e)}"
        )

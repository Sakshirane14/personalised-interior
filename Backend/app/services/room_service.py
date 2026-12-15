"""
Room Service for AntarAalay.ai

Handles 4-directional image uploads to local storage
and room metadata storage in database.
"""
import uuid
import math
from datetime import datetime
from io import BytesIO
from typing import Dict, Optional, List
from fastapi import UploadFile, HTTPException, status
from PIL import Image

from app.config import get_settings
from app.models import Room, RoomOrientation, RoomPhoto, RoomPhotoDirection
from app.services.storage import get_storage_service
from app.services.vastu_directions import VASTU_DIRECTIONS, direction_from_heading
import logging

logger = logging.getLogger(__name__)


def _read_exif_direction(image_bytes: bytes) -> Optional[Dict]:
    try:
        with Image.open(BytesIO(image_bytes)) as image:
            exif = image.getexif()
            gps = exif.get_ifd(0x8825)
            reference = gps.get(0x0010)
            raw_heading = gps.get(0x0011)
            heading = float(raw_heading) if raw_heading is not None else math.nan
            if isinstance(reference, bytes):
                reference = reference.decode("ascii", errors="ignore")
            reference = str(reference or "").strip().upper()
            if (
                not math.isfinite(heading)
                or not 0 <= heading <= 360
                or reference not in {"T", "M"}
            ):
                return None

            capture_timestamp = None
            exif_ifd = exif.get_ifd(0x8769)
            raw_date = exif_ifd.get(0x9003)
            if raw_date:
                try:
                    capture_timestamp = datetime.strptime(
                        str(raw_date), "%Y:%m:%d %H:%M:%S"
                    )
                except ValueError:
                    capture_timestamp = None
            normalized_heading = heading % 360
            return {
                "capture_timestamp": capture_timestamp,
                "heading_degrees": normalized_heading,
                "direction": direction_from_heading(normalized_heading),
                "direction_source": "image_metadata",
                "heading_reference": "true_north" if reference == "T" else "magnetic_north",
                "accuracy_degrees": None,
                "is_reliable": True,
            }
    except (OSError, ValueError, TypeError, KeyError, ZeroDivisionError):
        return None


def _photo_direction_metadata(
    raw: Optional[Dict],
    image_bytes: bytes,
    is_primary: bool,
    legacy_direction: Optional[str],
    legacy_heading: Optional[float],
) -> Dict:
    if raw is None:
        raw = {}
        if is_primary and legacy_direction:
            raw = {
                "direction": legacy_direction,
                "heading_degrees": legacy_heading,
                "direction_source": "automatic_compass" if legacy_heading is not None else "manual",
                "heading_reference": "magnetic_north" if legacy_heading is not None else "unknown",
                "is_reliable": True,
            }

    source = raw.get("direction_source", "unavailable")
    if source not in {"automatic_compass", "image_metadata", "manual", "unavailable"}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Photo direction source is invalid.",
        )
    if source == "unavailable":
        exif_metadata = _read_exif_direction(image_bytes)
        if exif_metadata:
            return exif_metadata

    heading = raw.get("heading_degrees")
    if heading is not None:
        if isinstance(heading, bool) or not isinstance(heading, (int, float)):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Photo heading must be numeric.",
            )
        heading = float(heading)
        if not math.isfinite(heading) or not 0 <= heading < 360:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Photo heading must be between 0 and 360 degrees.",
            )

    direction = raw.get("direction")
    direction = direction.strip().lower() if isinstance(direction, str) else None
    if direction and direction not in VASTU_DIRECTIONS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Photo direction must be a cardinal or intercardinal direction.",
        )
    if source in {"automatic_compass", "image_metadata"} and heading is not None:
        expected_direction = direction_from_heading(heading)
        if direction and direction != expected_direction:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Photo direction does not match its saved heading.",
            )
        direction = expected_direction
    if source == "manual" and not direction:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A manually assigned photo direction is required.",
        )

    reference = raw.get("heading_reference", "unknown")
    if reference not in {"magnetic_north", "true_north", "unknown"}:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Photo heading reference is invalid.",
        )
    accuracy = raw.get("accuracy_degrees")
    if accuracy is not None:
        if (
            isinstance(accuracy, bool)
            or not isinstance(accuracy, (int, float))
            or not math.isfinite(float(accuracy))
            or not 0 <= float(accuracy) <= 180
        ):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Photo compass accuracy must be between 0 and 180 degrees.",
            )
        accuracy = float(accuracy)

    capture_timestamp = raw.get("capture_timestamp")
    if isinstance(capture_timestamp, str):
        try:
            capture_timestamp = datetime.fromisoformat(
                capture_timestamp.replace("Z", "+00:00")
            )
        except ValueError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Photo capture timestamp must be ISO 8601.",
            ) from error
    elif capture_timestamp is not None and not isinstance(capture_timestamp, datetime):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Photo capture timestamp must be ISO 8601.",
        )

    reliable = raw.get("is_reliable", source == "manual" and bool(direction))
    if not isinstance(reliable, bool):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Photo direction reliability must be a boolean.",
        )
    if source == "unavailable":
        direction = None
        heading = None
        reliable = False

    return {
        "capture_timestamp": capture_timestamp,
        "heading_degrees": heading,
        "direction": direction,
        "direction_source": source,
        "heading_reference": reference,
        "accuracy_degrees": accuracy,
        "is_reliable": reliable,
    }


class RoomUploadService:
    """Service for handling room image uploads with local storage."""
    
    def __init__(self):
        self.settings = get_settings()
        self.storage_service = get_storage_service()
    
    async def _validate_and_read(self, file: UploadFile, direction: str) -> bytes:
        """Validate and read image file."""
        allowed_types = self.settings.allowed_image_types_list
        if file.content_type not in allowed_types:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{direction}: Invalid file type '{file.content_type}'. Allowed: {', '.join(allowed_types)}"
            )
        
        content = await file.read()
        
        if len(content) > self.settings.MAX_UPLOAD_SIZE:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"{direction}: File too large. Max: {self.settings.MAX_UPLOAD_SIZE // (1024*1024)}MB"
            )
        
        await file.seek(0)
        return content
    
    async def upload_room_images(
        self,
        user_id: str,
        north: UploadFile,
        south: UploadFile,
        east: UploadFile,
        west: UploadFile,
        heading_degrees: Optional[float] = None
    ) -> Dict:
        """Upload 4 directional room images."""
        try:
            room_id = str(uuid.uuid4())
            folder = f"users/{user_id}/rooms/{room_id}"
            
            logger.info(f"Starting room upload for user {user_id}, room {room_id}")
            
            images = {}
            directions = {"north": north, "south": south, "east": east, "west": west}
            
            for direction, file in directions.items():
                content = await self._validate_and_read(file, direction)
                
                # Upload to local storage
                folder = f"users/{user_id}/rooms/{room_id}"
                image_url = self.storage_service.upload_image(
                    content,
                    file.content_type or "image/jpeg",
                    folder
                )
                
                images[direction] = image_url
                logger.info(f"Uploaded {direction} image: {image_url}")
            
            # Save to database (using SQLite for now instead of Firestore)
            from app.database import get_db_manager
            
            db_manager = get_db_manager()
            with db_manager.session_scope() as session:
                # Create 4 separate room records, one for each direction
                for direction, image_url in images.items():
                    room = Room(
                        id=f"{room_id}_{direction}",  # Use 'id' field for primary key
                        user_id=user_id,
                        image_url=image_url,
                        room_type="living",  # Default room type
                        direction=direction,  # Store the direction
                        created_at=datetime.utcnow(),
                        updated_at=datetime.utcnow()
                    )
                    session.add(room)
                if heading_degrees is not None:
                    session.add(
                        RoomOrientation(
                            room_id=room_id,
                            user_id=user_id,
                            heading_degrees=heading_degrees,
                            direction=direction_from_heading(heading_degrees),
                        )
                    )
                session.commit()
            
            logger.info(f"Room {room_id} with 4 directions saved to database")
            
            return {
                "room_id": room_id,
                "images": images,
                "direction": direction_from_heading(heading_degrees) if heading_degrees is not None else None,
                "heading_degrees": heading_degrees,
                "status": "success"
            }
            
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Room upload failed: {e}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Upload failed: {str(e)}"
            )
    
    async def upload_single_room_photo(
        self,
        user_id: str,
        image: UploadFile,
        direction: str,
        heading_degrees: Optional[float] = None,
    ) -> Dict:
        """Store one room photo and its selected orientation."""
        if direction not in VASTU_DIRECTIONS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Direction must be one of the eight Vastu directions.",
            )

        try:
            content = await self._validate_and_read(image, "room")
            room_id = str(uuid.uuid4())
            image_url = self.storage_service.upload_image(
                content,
                image.content_type or "image/jpeg",
                f"users/{user_id}/rooms/{room_id}",
            )

            from app.database import get_db_manager

            db_manager = get_db_manager()
            with db_manager.session_scope() as session:
                session.add(
                    Room(
                        id=room_id,
                        user_id=user_id,
                        image_url=image_url,
                        room_type="living",
                        direction=direction,
                        created_at=datetime.utcnow(),
                        updated_at=datetime.utcnow(),
                    )
                )
                if heading_degrees is not None:
                    session.add(
                        RoomOrientation(
                            room_id=room_id,
                            user_id=user_id,
                            heading_degrees=heading_degrees,
                            direction=direction,
                        )
                    )
                session.commit()

            return {
                "room_id": room_id,
                "image_url": image_url,
                "images": {direction: image_url},
                "direction": direction,
                "heading_degrees": heading_degrees,
                "status": "success",
            }
        except HTTPException:
            raise
        except Exception as error:
            logger.exception("Single room photo upload failed")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Upload failed: {error}",
            ) from error

    async def upload_multi_angle_room_photos(
        self,
        user_id: str,
        images: List[UploadFile],
        labels: List[Optional[str]],
        primary_index: int,
        direction: Optional[str],
        heading_degrees: Optional[float] = None,
        dimensions: Optional[Dict[str, Optional[float]]] = None,
        photo_metadata: Optional[List[Dict]] = None,
    ) -> Dict:
        if not 1 <= len(images) <= 4:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Upload between one and four photos of the same room.",
            )
        if not 0 <= primary_index < len(images):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Select one of the uploaded photos as the primary image.",
            )
        if len(labels) != len(images):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Provide one optional view label for each photo.",
            )
        if photo_metadata is not None and len(photo_metadata) != len(images):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Provide independent direction metadata for each photo.",
            )
        allowed_labels = {"front_view", "side_view", "opposite_view", "additional_view"}
        if any(label is not None and label not in allowed_labels for label in labels):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Photo labels must be front_view, side_view, opposite_view, or additional_view.",
            )
        dimensions = dimensions or {"width": None, "length": None, "height": None}
        dimension_values = [dimensions.get(key) for key in ("width", "length", "height")]
        if any(value is not None for value in dimension_values):
            if any(value is None for value in dimension_values):
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Provide width, length, and height together, or leave all three blank.",
                )
            width, length, height = (float(value) for value in dimension_values)
            if (
                any(not math.isfinite(value) for value in (width, length, height))
                or not 2.4 <= width <= 10
                or not 2.4 <= length <= 10
                or not 2.2 <= height <= 4.5
            ):
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Room dimensions must be width/length 2.4–10m and height 2.2–4.5m.",
                )

        direction = direction.strip().lower() if direction else None
        if direction and direction not in VASTU_DIRECTIONS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Direction must be one of the eight Vastu directions.",
            )

        try:
            room_id = str(uuid.uuid4())
            folder = f"users/{user_id}/rooms/{room_id}"
            uploaded_photos = []
            for index, image in enumerate(images):
                content = await self._validate_and_read(image, f"Photo {index + 1}")
                image_url = self.storage_service.upload_image(
                    content,
                    image.content_type or "image/jpeg",
                    folder,
                )
                raw_metadata = photo_metadata[index] if photo_metadata is not None else None
                metadata = _photo_direction_metadata(
                    raw_metadata,
                    content,
                    index == primary_index,
                    direction,
                    heading_degrees if index == primary_index else None,
                )
                raw_image_id = raw_metadata.get("image_id") if isinstance(raw_metadata, dict) else None
                if raw_image_id:
                    try:
                        image_id = str(uuid.UUID(str(raw_image_id)))
                    except (ValueError, TypeError, AttributeError) as error:
                        raise HTTPException(
                            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="Photo IDs must be valid UUIDs.",
                        ) from error
                else:
                    image_id = str(uuid.uuid4())
                uploaded_photos.append((image_id, image_url, labels[index], metadata))

            primary_url = uploaded_photos[primary_index][1]
            primary_metadata = uploaded_photos[primary_index][3]
            now = datetime.utcnow()
            from app.database import get_db_manager

            db_manager = get_db_manager()
            with db_manager.session_scope() as session:
                session.add(
                    Room(
                        id=room_id,
                        user_id=user_id,
                        image_url=primary_url,
                        room_type="living",
                        direction=primary_metadata["direction"],
                        created_at=now,
                        updated_at=now,
                    )
                )
                for index, (image_id, image_url, label, metadata) in enumerate(uploaded_photos):
                    session.add(
                        RoomPhoto(
                            id=image_id,
                            room_id=room_id,
                            image_url=image_url,
                            view_label=label,
                            sort_order=index,
                            is_primary=index == primary_index,
                            room_width=dimensions.get("width"),
                            room_length=dimensions.get("length"),
                            room_height=dimensions.get("height"),
                            created_at=now,
                        )
                    )
                    session.add(
                        RoomPhotoDirection(
                            image_id=image_id,
                            **metadata,
                        )
                    )
                if heading_degrees is not None:
                    if not direction:
                        direction = primary_metadata["direction"]
                    if not direction:
                        raise HTTPException(
                            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="A direction is required when sending a legacy compass heading.",
                        )
                    session.add(
                        RoomOrientation(
                            room_id=room_id,
                            user_id=user_id,
                            heading_degrees=heading_degrees,
                            direction=direction,
                        )
                    )

            return {
                "room_id": room_id,
                "image_url": primary_url,
                "images": {primary_metadata["direction"]: primary_url} if primary_metadata["direction"] else {},
                "photos": [
                    {
                        "id": image_id,
                        "image_url": image_url,
                        "view_label": label,
                        "is_primary": index == primary_index,
                        "sort_order": index,
                        **{
                            key: value.isoformat() if isinstance(value, datetime) else value
                            for key, value in metadata.items()
                        },
                    }
                    for index, (image_id, image_url, label, metadata) in enumerate(uploaded_photos)
                ],
                "direction": primary_metadata["direction"],
                "heading_degrees": heading_degrees,
                "dimensions": {
                    "width": dimensions.get("width"),
                    "length": dimensions.get("length"),
                    "height": dimensions.get("height"),
                },
                "status": "success",
            }
        except HTTPException:
            raise
        except Exception as error:
            logger.exception("Multi-angle room photo upload failed")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Upload failed: {error}",
            ) from error

    async def get_room(self, room_id: str, user_id: str) -> Optional[Dict]:
        """Get room by ID with user verification."""
        try:
            # Get from SQLite database instead of Firestore
            from app.database import get_db_manager
            
            db_manager = get_db_manager()
            with db_manager.session_scope() as session:
                # Find all room records with this room_id base (could have multiple directions)
                rooms = session.query(Room).filter(
                    Room.user_id == user_id,
                    Room.id.like(f"{room_id}%"),
                ).all()
                
                if not rooms:
                    return None
                
                # Group by direction
                images = {}
                for room in rooms:
                    if room.direction:
                        images[room.direction] = room.image_url
                primary_room = next((room for room in rooms if room.id == room_id), None)
                image_url = (
                    primary_room.image_url
                    if primary_room
                    else images.get("north", rooms[0].image_url)
                )

                orientation = session.query(RoomOrientation).filter(
                    RoomOrientation.room_id == room_id,
                    RoomOrientation.user_id == user_id
                ).first()
                photo_records = (
                    session.query(RoomPhoto)
                    .filter(RoomPhoto.room_id == room_id)
                    .order_by(RoomPhoto.sort_order)
                    .all()
                )
                if photo_records:
                    direction_records = (
                        session.query(RoomPhotoDirection)
                        .filter(RoomPhotoDirection.image_id.in_([photo.id for photo in photo_records]))
                        .all()
                    )
                    directions_by_image_id = {
                        record.image_id: record for record in direction_records
                    }
                    photos = [
                        {
                            "id": photo.id,
                            "image_url": photo.image_url,
                            "view_label": photo.view_label,
                            "is_primary": photo.is_primary,
                            "sort_order": photo.sort_order,
                            "capture_timestamp": (
                                directions_by_image_id[photo.id].capture_timestamp.isoformat()
                                if directions_by_image_id.get(photo.id)
                                and directions_by_image_id[photo.id].capture_timestamp
                                else None
                            ),
                            "heading_degrees": (
                                directions_by_image_id[photo.id].heading_degrees
                                if directions_by_image_id.get(photo.id)
                                else orientation.heading_degrees
                                if photo.is_primary and orientation
                                else None
                            ),
                            "direction": (
                                directions_by_image_id[photo.id].direction
                                if directions_by_image_id.get(photo.id)
                                else orientation.direction
                                if photo.is_primary and orientation
                                else primary_room.direction
                                if photo.is_primary and primary_room
                                else None
                            ),
                            "direction_source": (
                                directions_by_image_id[photo.id].direction_source
                                if directions_by_image_id.get(photo.id)
                                else "automatic_compass"
                                if photo.is_primary and orientation
                                else "manual"
                                if photo.is_primary and primary_room and primary_room.direction
                                else "unavailable"
                            ),
                            "heading_reference": (
                                directions_by_image_id[photo.id].heading_reference
                                if directions_by_image_id.get(photo.id)
                                else "unknown"
                            ),
                            "accuracy_degrees": (
                                directions_by_image_id[photo.id].accuracy_degrees
                                if directions_by_image_id.get(photo.id)
                                else None
                            ),
                            "is_reliable": (
                                directions_by_image_id[photo.id].is_reliable
                                if directions_by_image_id.get(photo.id)
                                else bool(photo.is_primary and (orientation or (primary_room and primary_room.direction)))
                            ),
                        }
                        for photo in photo_records
                    ]
                    measurements = {
                        "width": next((photo.room_width for photo in photo_records if photo.room_width is not None), None),
                        "length": next((photo.room_length for photo in photo_records if photo.room_length is not None), None),
                        "height": next((photo.room_height for photo in photo_records if photo.room_height is not None), None),
                    }
                else:
                    photos = [
                        {
                            "id": room.id,
                            "image_url": room.image_url,
                            "view_label": room.direction,
                            "is_primary": room.id == room_id or (
                                orientation is not None and room.direction == orientation.direction
                            ) or (orientation is None and room.image_url == image_url),
                            "sort_order": index,
                            "capture_timestamp": None,
                            "heading_degrees": (
                                orientation.heading_degrees
                                if orientation and room.image_url == image_url
                                else None
                            ),
                            "direction": (
                                orientation.direction
                                if orientation and room.image_url == image_url
                                else room.direction
                            ),
                            "direction_source": (
                                "automatic_compass"
                                if orientation and room.image_url == image_url
                                else "manual"
                            ),
                            "heading_reference": "unknown",
                            "accuracy_degrees": None,
                            "is_reliable": True,
                        }
                        for index, room in enumerate(rooms)
                    ]
                    measurements = {"width": None, "length": None, "height": None}

                return {
                    'room_id': room_id,
                    'user_id': user_id,
                    'images': images,
                    'image_url': image_url,
                    'direction': orientation.direction if orientation else rooms[0].direction,
                    'heading_degrees': orientation.heading_degrees if orientation else None,
                    'photos': photos,
                    'dimensions': measurements,
                    'created_at': rooms[0].created_at.isoformat() if rooms[0].created_at else None,
                    'updated_at': rooms[0].updated_at.isoformat() if rooms[0].updated_at else None
                }
            
        except Exception as e:
            logger.error(f"Error fetching room {room_id}: {e}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to fetch room: {str(e)}"
            )
    
    async def get_user_rooms(self, user_id: str) -> List[Dict]:
        """Get all rooms for a user."""
        try:
            # Get from SQLite database instead of Firestore
            from app.database import get_db_manager
            
            db_manager = get_db_manager()
            with db_manager.session_scope() as session:
                from sqlalchemy import func
                
                # Group rooms by base room_id (without direction suffix)
                rooms = session.query(
                    func.substr(Room.id, 1, 36).label('base_room_id'),
                    Room.user_id,
                    Room.created_at,
                    Room.updated_at
                ).filter(Room.user_id == user_id).group_by('base_room_id').all()
                
                result = []
                for room in rooms:
                    # Get all directions for this room
                    direction_rooms = session.query(Room).filter(
                        Room.user_id == user_id,
                        Room.id.like(f"{room.base_room_id}%")
                    ).all()
                    
                    images = {}
                    for dr in direction_rooms:
                        if dr.direction:
                            images[dr.direction] = dr.image_url

                    orientation = session.query(RoomOrientation).filter(
                        RoomOrientation.room_id == room.base_room_id,
                        RoomOrientation.user_id == user_id
                    ).first()

                    result.append({
                        'room_id': room.base_room_id,
                        'user_id': room.user_id,
                        'images': images,
                        'image_url': direction_rooms[0].image_url if direction_rooms else None,
                        'direction': orientation.direction if orientation else (
                            direction_rooms[0].direction if direction_rooms else None
                        ),
                        'heading_degrees': orientation.heading_degrees if orientation else None,
                        'created_at': room.created_at.isoformat() if room.created_at else None,
                        'updated_at': room.updated_at.isoformat() if room.updated_at else None
                    })
                
                return result
                
        except Exception as e:
            logger.error(f"Error fetching rooms for user {user_id}: {e}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to fetch user rooms: {str(e)}"
            )


room_upload_service = RoomUploadService()

from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, String

from app.database import Base


class RoomPhotoDirection(Base):
    __tablename__ = "room_photo_directions"

    image_id = Column(
        String(36),
        ForeignKey("room_photos.id", ondelete="CASCADE"),
        primary_key=True,
    )
    capture_timestamp = Column(DateTime(timezone=True), nullable=True)
    heading_degrees = Column(Float, nullable=True)
    direction = Column(String(20), nullable=True)
    direction_source = Column(String(24), nullable=False, default="unavailable")
    heading_reference = Column(String(20), nullable=False, default="unknown")
    accuracy_degrees = Column(Float, nullable=True)
    is_reliable = Column(Boolean, nullable=False, default=False)

from sqlalchemy import Column, DateTime, ForeignKey, Integer, JSON, String, UniqueConstraint
from sqlalchemy.sql import func

from app.database import Base


class DesignPerspectiveImage(Base):
    __tablename__ = "design_perspective_images"
    __table_args__ = (UniqueConstraint("design_id", "room_photo_id"),)

    id = Column(String(36), primary_key=True, index=True)
    design_id = Column(
        String(36),
        ForeignKey("designs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    room_photo_id = Column(
        String(36),
        ForeignKey("room_photos.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_image_url = Column(String(512), nullable=False)
    image_url = Column(String(512), nullable=True)
    view_label = Column(String(32), nullable=True)
    sort_order = Column(Integer, nullable=False)
    generation_context = Column(JSON, nullable=False, default=dict)
    status = Column(String(20), nullable=False, default="queued")
    error_message = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), onupdate=func.now(), nullable=True)

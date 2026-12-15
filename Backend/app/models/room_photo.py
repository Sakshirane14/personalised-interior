from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.sql import func

from app.database import Base


class RoomPhoto(Base):
    __tablename__ = "room_photos"
    __table_args__ = (UniqueConstraint("room_id", "sort_order"),)

    id = Column(String(36), primary_key=True, index=True)
    room_id = Column(
        String(36),
        ForeignKey("rooms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    image_url = Column(String(512), nullable=False)
    view_label = Column(String(32), nullable=True)
    sort_order = Column(Integer, nullable=False)
    is_primary = Column(Boolean, nullable=False, default=False)
    room_width = Column(Float, nullable=True)
    room_length = Column(Float, nullable=True)
    room_height = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

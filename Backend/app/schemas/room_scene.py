from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


RoomType = Literal["living", "bedroom", "kitchen", "office", "dining", "study", "bathroom"]
FurnitureType = Literal[
    "bed",
    "sofa",
    "chair",
    "coffee-table",
    "dining-table",
    "wardrobe",
    "desk",
    "side-table",
    "cabinet",
    "plant",
    "lamp",
    "rug",
    "pendant-light",
    "ceiling-fan",
    "table-lamp",
    "art",
    "mirror",
    "vase",
]
WallMaterial = Literal["paint", "plaster", "wood", "wallpaper", "stone"]
FloorMaterial = Literal["wood", "tile", "carpet", "concrete", "stone"]
FurnitureMaterial = Literal[
    "wood", "fabric", "leather", "metal", "glass", "ceramic", "plant", "linen", "wool"
]
WallName = Literal["back", "left", "front", "right"]
OpeningType = Literal[
    "entry_door",
    "interior_door",
    "sliding_door",
    "glass_door",
    "window",
    "large_glazed_opening",
    "open_passageway",
]
FeatureVisibility = Literal["directly_visible", "estimated"]


class SceneDimensions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    width: float = Field(ge=2.4, le=10)
    length: float = Field(ge=2.4, le=10)
    height: float = Field(ge=2.2, le=4.5)


class SceneSurface(BaseModel):
    model_config = ConfigDict(extra="forbid")

    color: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")


class SceneWall(SceneSurface):
    material: WallMaterial


class SceneFloor(SceneSurface):
    material: FloorMaterial


class SceneFurniture(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    type: FurnitureType
    position: tuple[float, float, float]
    size: tuple[float, float, float]
    rotation: float = Field(ge=-360, le=360)
    color: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    accent_color: str | None = Field(
        default=None,
        alias="accentColor",
        pattern=r"^#[0-9A-Fa-f]{6}$",
    )
    material: FurnitureMaterial

    @model_validator(mode="after")
    def validate_size(self):
        if any(value < 0.05 or value > 5.5 for value in self.size):
            raise ValueError("Furniture dimensions must be between 0.05m and 5.5m.")
        return self


class SceneOpening(BaseModel):
    model_config = ConfigDict(extra="forbid")

    wall: WallName
    feature_type: OpeningType | None = Field(default=None, alias="featureType")
    offset: float = Field(ge=-1, le=1)
    width: float = Field(ge=0.2, le=4)
    height: float = Field(ge=0.3, le=3.5)
    sill_height: float = Field(default=0, alias="sillHeight", ge=0, le=2.5)
    color: str = Field(default="#80694A", pattern=r"^#[0-9A-Fa-f]{6}$")
    associated_photo_ids: list[str] = Field(default_factory=list, alias="associatedPhotoIds", max_length=4)
    confidence: float = Field(default=0.5, ge=0, le=1)
    visibility: FeatureVisibility = "estimated"


class SceneArchitecturalFeature(BaseModel):
    model_config = ConfigDict(extra="forbid")

    feature_type: Literal[
        "wardrobe_door",
        "mirror",
        "curtain",
        "architectural_opening",
        "other",
    ] = Field(alias="featureType")
    associated_photo_ids: list[str] = Field(default_factory=list, alias="associatedPhotoIds", max_length=4)
    wall: WallName | None = None
    offset: float | None = Field(default=None, ge=-1, le=1)
    width: float | None = Field(default=None, ge=0.05, le=10)
    height: float | None = Field(default=None, ge=0.05, le=4.5)
    height_above_floor: float | None = Field(default=None, alias="heightAboveFloor", ge=0, le=4.5)
    confidence: float = Field(default=0.5, ge=0, le=1)
    visibility: FeatureVisibility = "estimated"
    description: str = Field(min_length=1, max_length=160)

    @model_validator(mode="after")
    def validate_renderable_placement(self):
        if self.feature_type in {"mirror", "curtain"} and any(
            value is None
            for value in (self.wall, self.offset, self.width, self.height)
        ):
            raise ValueError("Mirrors and curtains require a wall, position, width, and height.")
        return self


class SceneOpenings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    windows: list[SceneOpening] = Field(default_factory=list, max_length=8)
    doors: list[SceneOpening] = Field(default_factory=list, max_length=4)

    @model_validator(mode="after")
    def validate_opening_types(self):
        if any(
            opening.feature_type not in {None, "window", "large_glazed_opening"}
            for opening in self.windows
        ):
            raise ValueError("Window openings must describe a window or glazed opening.")
        if any(opening.feature_type == "window" for opening in self.doors):
            raise ValueError("Door openings cannot be typed as windows.")
        return self


class RoomSceneDescription(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    source: Literal["gemini", "sample"] = "gemini"
    room_type: RoomType = Field(alias="roomType")
    style: str = Field(min_length=1, max_length=80)
    dimensions: SceneDimensions
    dimension_source: Literal["user_measured", "ai_estimated"] = Field(
        default="ai_estimated",
        alias="dimensionSource",
    )
    walls: SceneWall
    floor: SceneFloor
    furniture: list[SceneFurniture] = Field(min_length=1, max_length=40)
    openings: SceneOpenings = Field(default_factory=SceneOpenings)
    palette: list[str] = Field(min_length=1, max_length=8)
    limitations: list[str] = Field(min_length=1, max_length=8)
    architectural_features: list[str] = Field(
        default_factory=list,
        alias="architecturalFeatures",
        max_length=20,
    )
    architectural_details: list[SceneArchitecturalFeature] = Field(
        default_factory=list,
        alias="architecturalDetails",
        max_length=20,
    )
    uncertainties: list[str] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def validate_scene_positions(self):
        half_width = self.dimensions.width / 2
        half_length = self.dimensions.length / 2
        for item in self.furniture:
            x, _, z = item.position
            if not (-half_width <= x <= half_width and -half_length <= z <= half_length):
                raise ValueError(f"Furniture item {item.id} is outside the room bounds.")
            if item.size[1] > self.dimensions.height:
                raise ValueError(f"Furniture item {item.id} exceeds the room height.")
        for opening in [*self.openings.windows, *self.openings.doors]:
            wall_span = self.dimensions.width if opening.wall in {"back", "front"} else self.dimensions.length
            center = opening.offset * wall_span / 2
            if abs(center) + opening.width / 2 > wall_span / 2:
                raise ValueError("An opening extends beyond its wall.")
            if opening.sill_height + opening.height > self.dimensions.height:
                raise ValueError("An opening extends beyond the room height.")
        for feature in self.architectural_details:
            if (
                feature.wall is not None
                and feature.offset is not None
                and feature.width is not None
            ):
                wall_span = (
                    self.dimensions.width
                    if feature.wall in {"back", "front"}
                    else self.dimensions.length
                )
                center = feature.offset * wall_span / 2
                if abs(center) + feature.width / 2 > wall_span / 2:
                    raise ValueError("An architectural feature extends beyond its wall.")
            if (
                feature.height_above_floor is not None
                and feature.height is not None
                and feature.height_above_floor + feature.height > self.dimensions.height
            ):
                raise ValueError("An architectural feature exceeds the room height.")
        return self


class SceneAnalysisRequest(BaseModel):
    image_index: int = Field(ge=1, le=3)

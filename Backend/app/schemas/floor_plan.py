from typing import Literal

from pydantic import BaseModel, Field


Orientation = Literal["top", "right", "bottom", "left"]
AssessmentStatus = Literal["analyzed", "insufficient_evidence", "not_configured", "failed"]


class FloorPlanFinding(BaseModel):
    area: str
    assessment: Literal["aligned", "concern", "unknown"]
    reason: str
    confidence: float = Field(ge=0, le=1)


class FloorPlanRecommendation(BaseModel):
    title: str
    current_layout: str
    recommended_layout: str
    priority: Literal["high", "medium", "low"]
    expected_score_improvement: int | None = Field(default=None, ge=0, le=30)


class FloorPlanAnalyzeResponse(BaseModel):
    status: AssessmentStatus
    score: float | None = Field(default=None, ge=0, le=100)
    confidence: float | None = Field(default=None, ge=0, le=1)
    summary: str
    findings: list[FloorPlanFinding]
    suggestions: list[str]
    recommendations: list[FloorPlanRecommendation]
    limitations: list[str]
    orientation: Orientation | None = None
    model: str
    error_message: str | None = None


class FloorPlanCompareResponse(BaseModel):
    status: Literal["analyzed", "insufficient_evidence"]
    plan_a: FloorPlanAnalyzeResponse
    plan_b: FloorPlanAnalyzeResponse
    preferred_plan: Literal["plan_a", "plan_b", "tie"] | None = None
    comparison_summary: str
    decision_reason: str
    differences: list[str] = Field(default_factory=list)


class FloorPlanChatResponse(BaseModel):
    answer: str
    cited_areas: list[str]
    limitations: list[str]
    model: str


class FloorPlanVisualEdit(BaseModel):
    label: str
    change: str


class FloorPlanRedesignResponse(BaseModel):
    image_url: str
    applied_recommendations: list[str]
    edits: list[FloorPlanVisualEdit]
    disclaimer: str


class FloorPlan3DConceptResponse(BaseModel):
    image_url: str
    style: str
    color_palette: str
    disclaimer: str


class FloorPlanRoom(BaseModel):
    name: str
    furnishing: str
    x: int = Field(ge=0, le=1000)
    y: int = Field(ge=0, le=1000)
    width: int = Field(ge=40, le=1000)
    height: int = Field(ge=40, le=1000)


class FloorPlanRoomsResponse(BaseModel):
    rooms: list[FloorPlanRoom]
    disclaimer: str


class FloorPlanRoomConceptResponse(BaseModel):
    image_url: str
    room_name: str
    furnishing: str
    disclaimer: str

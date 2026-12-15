"""Image analysis for floor-plan assessment and layout concepts."""

from __future__ import annotations

import asyncio
import base64
import copy
import hashlib
import json
import logging
import re
from collections import OrderedDict
from typing import Any

import httpx

from app.config import Settings, get_settings
from app.services.gemini_api import (
    GeminiImagePreparationError,
    generate_gemini_content,
    prepare_image_for_gemini,
)

logger = logging.getLogger(__name__)
MAX_CACHED_FLOOR_PLAN_ANALYSES = 64
VALID_ORIENTATIONS = {"top", "right", "bottom", "left"}


class FloorPlanAnalysisError(Exception):
    """Raised when a floor-plan analysis cannot be completed."""


class FloorPlanAnalyzer:
    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()
        self._analysis_cache: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._inflight_tasks: dict[str, asyncio.Task[dict[str, Any]]] = {}
        self._inflight_guard = asyncio.Lock()

    @property
    def is_configured(self) -> bool:
        return bool(self.settings.GEMINI_API_KEY.strip())

    async def analyze_floor_plan(
        self,
        image_bytes: bytes,
        content_type: str,
        orientation: str | None = None,
        plan_type: str = "floor_plan",
    ) -> dict[str, Any]:
        normalized_orientation = orientation.lower().strip() if orientation else None
        if normalized_orientation not in {None, *VALID_ORIENTATIONS}:
            raise FloorPlanAnalysisError("Plan orientation must be top, right, bottom, or left.")
        if plan_type not in {"floor_plan", "site_plan"}:
            raise FloorPlanAnalysisError("Plan type must be floor_plan or site_plan.")
        if not self.is_configured:
            return self._unavailable_result(normalized_orientation)
        if content_type not in {"image/jpeg", "image/png", "image/webp"} or not image_bytes:
            raise FloorPlanAnalysisError("Provide a non-empty JPEG, PNG, or WebP plan image.")

        context = json.dumps(
            [self.settings.VASTU_VISION_MODEL, normalized_orientation, plan_type],
            separators=(",", ":"),
        ).encode("utf-8")
        cache_key = hashlib.sha256(context + image_bytes).hexdigest()
        cached = self._analysis_cache.get(cache_key)
        if cached is not None:
            self._analysis_cache.move_to_end(cache_key)
            return copy.deepcopy(cached)

        async with self._inflight_guard:
            task = self._inflight_tasks.get(cache_key)
            if task is None:
                task = asyncio.create_task(
                    self._analyze_and_cache(
                        image_bytes,
                        content_type,
                        normalized_orientation,
                        plan_type,
                        cache_key,
                    )
                )
                self._inflight_tasks[cache_key] = task
        return copy.deepcopy(await asyncio.shield(task))

    async def _analyze_and_cache(
        self,
        image_bytes: bytes,
        content_type: str,
        orientation: str | None,
        plan_type: str,
        cache_key: str,
    ) -> dict[str, Any]:
        current_task = asyncio.current_task()
        try:
            assessment = await self._request_json(
                image_bytes,
                content_type,
                self._build_floor_plan_prompt(orientation, plan_type),
                "floor-plan assessment",
            )
            result = self._validate_assessment(
                assessment,
                orientation,
                self.settings.VASTU_VISION_MODEL,
            )
            self._analysis_cache[cache_key] = copy.deepcopy(result)
            self._analysis_cache.move_to_end(cache_key)
            while len(self._analysis_cache) > MAX_CACHED_FLOOR_PLAN_ANALYSES:
                self._analysis_cache.popitem(last=False)
            return result
        finally:
            async with self._inflight_guard:
                if self._inflight_tasks.get(cache_key) is current_task:
                    self._inflight_tasks.pop(cache_key, None)

    async def _request_json(
        self,
        image_bytes: bytes,
        content_type: str,
        prompt: str,
        purpose: str,
    ) -> Any:
        if not self.is_configured:
            raise FloorPlanAnalysisError("Floor-plan analysis is not configured.")
        try:
            prepared_image, prepared_content_type = prepare_image_for_gemini(image_bytes)
        except GeminiImagePreparationError as error:
            raise FloorPlanAnalysisError("The plan image could not be prepared for analysis.") from error

        payload = {
            "contents": [{
                "parts": [
                    {"text": prompt},
                    {
                        "inline_data": {
                            "mime_type": prepared_content_type or content_type,
                            "data": base64.b64encode(prepared_image).decode("ascii"),
                        }
                    },
                ]
            }],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0,
            },
        }
        try:
            response = await generate_gemini_content(self.settings, payload)
        except httpx.HTTPError as error:
            logger.warning("Floor-plan %s request failed: %s", purpose, error)
            raise FloorPlanAnalysisError("Floor-plan analysis is temporarily unavailable.") from error

        if response.status_code != 200:
            logger.warning(
                "Floor-plan %s returned HTTP %s",
                purpose,
                response.status_code,
            )
            raise FloorPlanAnalysisError("Floor-plan analysis is temporarily unavailable.")
        try:
            parts = response.json()["candidates"][0]["content"]["parts"]
            response_text = "".join(
                part["text"]
                for part in parts
                if isinstance(part, dict)
                and isinstance(part.get("text"), str)
                and not part.get("thought", False)
            )
            return json.loads(response_text)
        except (KeyError, IndexError, TypeError, ValueError) as error:
            raise FloorPlanAnalysisError(
                "The floor-plan analysis returned an unreadable response."
            ) from error

    def _unavailable_result(self, orientation: str | None) -> dict[str, Any]:
        return {
            "status": "not_configured",
            "score": None,
            "confidence": None,
            "summary": "AI floor-plan analysis is temporarily unavailable.",
            "findings": [],
            "suggestions": [],
            "recommendations": [],
            "limitations": ["Analysis could not be completed with the current configuration."],
            "orientation": orientation,
            "model": self.settings.VASTU_VISION_MODEL,
            "error_message": "AI floor-plan analysis is not configured.",
        }

    async def extract_floor_plan_3d_brief(
        self,
        image_bytes: bytes,
        content_type: str,
    ) -> str:
        brief = await self._request_json(
            image_bytes,
            content_type,
            (
                "Read this home floor plan and create a strict layout brief for a furnished visual concept. "
                "Read only visible labels, walls, doors, windows, room boundaries and dimensions. Preserve "
                "the drawing orientation and every room's relative position, size, adjacency and function. "
                "Do not invent rooms, dimensions, floors or features. Return JSON exactly with rooms "
                "[{name, position, dimensions, adjacent_to}] and layout_constraints [string]."
            ),
            "layout extraction",
        )
        if not isinstance(brief, dict) or not isinstance(brief.get("rooms"), list):
            raise FloorPlanAnalysisError("The plan does not contain a readable room layout.")

        rooms = []
        for room in brief["rooms"][:16]:
            if not isinstance(room, dict):
                continue
            name = room.get("name", room.get("label", ""))
            position = room.get("position", room.get("location", "as shown in the source plan"))
            dimensions = room.get("dimensions", room.get("size", ""))
            adjacent_to = room.get("adjacent_to", room.get("adjacent", ""))
            if isinstance(name, str) and name.strip():
                rooms.append({
                    "name": name.strip()[:120],
                    "position": position.strip()[:120] if isinstance(position, str) and position.strip() else "as shown in the source plan",
                    "dimensions": dimensions.strip()[:120] if isinstance(dimensions, str) else "",
                    "adjacent_to": adjacent_to.strip()[:120] if isinstance(adjacent_to, str) else "",
                    "furnishing": self._room_furnishing(name),
                })
        constraints = brief.get("layout_constraints", [])
        if not isinstance(constraints, list):
            constraints = []
        layout_constraints = [
            item.strip()[:220] for item in constraints
            if isinstance(item, str) and item.strip()
        ][:12]
        if not rooms:
            raise FloorPlanAnalysisError("No clearly labelled rooms could be read from this plan.")
        return json.dumps(
            {"rooms": rooms, "layout_constraints": layout_constraints},
            separators=(",", ":"),
        )

    @staticmethod
    def _room_furnishing(name: str) -> str:
        room = name.lower()
        if any(term in room for term in ("bed", "master", "guest")):
            return "a bed, two bedside tables, a wardrobe or cupboard, and a rug"
        if any(term in room for term in ("living", "drawing", "hall", "lounge")):
            return "a sofa set, coffee table, side table, indoor plants, rug, and TV or console wall"
        if "kitchen" in room:
            return "kitchen cabinets, countertop, sink, cooktop, refrigerator, and task lighting"
        if any(term in room for term in ("dining", "eat")):
            return "a dining table, matching chairs, a pendant light, and a sideboard"
        if any(term in room for term in ("toilet", "bath", "wash")):
            return "a toilet, vanity basin, shower area, mirror, and bathroom storage"
        if any(term in room for term in ("pooja", "puja", "prayer")):
            return "a compact prayer altar, diya niche, floor cushions, and calm lighting"
        if any(term in room for term in ("entrance", "foyer", "lobby")):
            return "an entry console, shoe storage, mirror, and a small plant"
        if any(term in room for term in ("store", "utility", "storage")):
            return "organised shelving, closed storage cabinets, and utility storage"
        return "functional furniture appropriate to the visible room function"

    async def locate_floor_plan_rooms(
        self,
        image_bytes: bytes,
        content_type: str,
    ) -> list[dict[str, Any]]:
        result = await self._request_json(
            image_bytes,
            content_type,
            (
                "Identify each clearly labelled room in this home floor plan. Return JSON exactly as "
                "{rooms:[{name,x,y,width,height}]}. Coordinates are whole numbers on a 0-1000 grid. "
                "Each box covers the interior floor area of one room, excluding walls and labels where "
                "possible. Do not invent rooms or include corridors unless labelled."
            ),
            "room detection",
        )
        rooms = []
        for room in result.get("rooms", [])[:12] if isinstance(result, dict) else []:
            if not isinstance(room, dict) or not isinstance(room.get("name"), str):
                continue
            values = [room.get(key) for key in ("x", "y", "width", "height")]
            if any(isinstance(value, bool) or not isinstance(value, int) for value in values):
                continue
            x, y, width, height = values
            if (
                room["name"].strip()
                and 0 <= x <= 1000
                and 0 <= y <= 1000
                and 40 <= width <= 1000
                and 40 <= height <= 1000
                and x + width <= 1000
                and y + height <= 1000
            ):
                rooms.append({
                    "name": room["name"].strip()[:80],
                    "furnishing": self._room_furnishing(room["name"]),
                    "x": x,
                    "y": y,
                    "width": width,
                    "height": height,
                })
        return rooms

    async def locate_floor_plan_text(
        self,
        image_bytes: bytes,
        content_type: str,
    ) -> list[dict[str, int]]:
        if not self.is_configured:
            return []
        try:
            result = await self._request_json(
                image_bytes,
                content_type,
                (
                    "Locate printed text in this floor plan: room names, dimensions, compass labels and "
                    "other words or numbers. Do not include walls, doors, furniture or blank areas. "
                    "Return JSON exactly as {boxes:[{x,y,width,height}]}, using integer coordinates on "
                    "a 0-1000 normalized image grid."
                ),
                "text-location",
            )
        except FloorPlanAnalysisError:
            logger.info("Skipping optional generated-image text cleanup after analysis failure.")
            return []
        boxes = []
        for box in result.get("boxes", [])[:40] if isinstance(result, dict) else []:
            if not isinstance(box, dict):
                continue
            values = [box.get(field) for field in ("x", "y", "width", "height")]
            if any(isinstance(value, bool) or not isinstance(value, int) for value in values):
                continue
            x, y, width, height = values
            if 0 <= x <= 1000 and 0 <= y <= 1000 and 1 <= width <= 600 and 1 <= height <= 250:
                boxes.append({"x": x, "y": y, "width": width, "height": height})
        return boxes

    async def locate_floor_plan_edits(
        self,
        image_bytes: bytes,
        content_type: str,
        recommendations: list[str],
    ) -> list[dict[str, Any]]:
        if not recommendations:
            return []
        result = await self._request_json(
            image_bytes,
            content_type,
            (
                "Prepare a conceptual annotation layer for this floor plan. Keep all existing walls, "
                "rooms, labels and aligned features untouched. Locate only physical/function changes "
                "requested below; ignore advice to maintain, enhance, optimize, keep or orient features. "
                "Never assume the top edge is north. Do not propose changes to structural walls, doors "
                "or windows. Return JSON exactly as {edits:[{label,change,x,y,source_x,source_y,"
                "source_replacement}]}; coordinates are whole numbers from 0 to 1000. Use source_x/"
                "source_y only for a clearly visible current feature being replaced. "
                f"Requested recommendations: {json.dumps(recommendations[:5])}"
            ),
            "proposed-change placement",
        )
        edits = []
        raw_edits = result.get("edits", []) if isinstance(result, dict) else []
        if not isinstance(raw_edits, list):
            return edits
        for edit in raw_edits[:5]:
            if (
                not isinstance(edit, dict)
                or not isinstance(edit.get("label"), str)
                or not isinstance(edit.get("change"), str)
                or isinstance(edit.get("x"), bool)
                or isinstance(edit.get("y"), bool)
                or not isinstance(edit.get("x"), int)
                or not isinstance(edit.get("y"), int)
                or not 0 <= edit["x"] <= 1000
                or not 0 <= edit["y"] <= 1000
            ):
                continue
            source_x, source_y = edit.get("source_x"), edit.get("source_y")
            if (
                isinstance(source_x, bool)
                or isinstance(source_y, bool)
                or not isinstance(source_x, int)
                or not isinstance(source_y, int)
                or not 0 <= source_x <= 1000
                or not 0 <= source_y <= 1000
            ):
                source_x = source_y = None
            source_replacement = edit.get("source_replacement", "")
            edits.append({
                "label": edit["label"].strip()[:80],
                "change": edit["change"].strip()[:300],
                "x": edit["x"],
                "y": edit["y"],
                "source_x": source_x,
                "source_y": source_y,
                "source_replacement": source_replacement.strip()[:80] if isinstance(source_replacement, str) else "",
            })
        return edits

    @staticmethod
    def _build_floor_plan_prompt(orientation: str | None, plan_type: str) -> str:
        orientation_context = (
            f"The user confirms that North is at the {orientation} edge of the image. "
            "Use this orientation, but report any clear conflict with printed plan labels. "
            if orientation
            else "Detect North only from a clearly visible north arrow, compass rose, or direction labels. "
            "If none is clear, return detected_orientation as unknown and do not assign a directional score. "
        )
        subject = "home site plan" if plan_type == "site_plan" else "home floor plan"
        visible_features = (
            "plot shape, road, slope markings, open space, water/septic tanks, parking, and gate"
            if plan_type == "site_plan"
            else "main entrance, living room, kitchen, bedrooms, bathrooms/toilets, puja room, staircase, "
            "central space, doors, windows, and visible structural features"
        )
        return (
            f"Analyze the attached {subject} for traditional Vastu guidance. This is not scientific "
            "evidence or architectural certification. Identify only visible, labelled, or unambiguous "
            f"features among: {visible_features}. Do not invent rooms, labels, dimensions, doors, windows, "
            "or walls. "
            f"{orientation_context}"
            "Never infer North from image position alone. Use the printed compass map exactly; when labels "
            "conflict or cannot be reconciled, mark affected directional findings unknown and explain why. "
            "If North is unavailable, do not guess directions or provide a score; request user confirmation. "
            "Give practical suggestions grounded in visible evidence, and separate unknown information from "
            "concerns. Do not predict health, wealth, or prosperity outcomes. Return JSON with exactly these "
            "fields: detected_orientation (top, right, bottom, left, or unknown), score (number 0-100 or "
            "null), confidence (number 0-1), summary (string), findings (array of objects with area, "
            "assessment [aligned, concern, unknown], reason, confidence), suggestions (array of strings), "
            "recommendations (array of objects with title, current_layout, recommended_layout, priority "
            "[high, medium, low], expected_score_improvement as integer 0-30 or null), and limitations "
            "(array of strings). A numeric score requires a reliable North reference and at least one clear "
            "directional finding with confidence 0.35 or higher. Recommendations must describe a specific "
            "visible physical/function move; put maintenance advice in suggestions."
        )

    @staticmethod
    def _validate_assessment(
        assessment: Any,
        orientation: str | None,
        model: str,
    ) -> dict[str, Any]:
        if not isinstance(assessment, dict):
            raise FloorPlanAnalysisError("The floor-plan analysis returned an invalid response.")
        score = assessment.get("score")
        confidence = assessment.get("confidence")
        summary = assessment.get("summary")
        findings = assessment.get("findings")
        suggestions = assessment.get("suggestions", [])
        recommendations = assessment.get("recommendations", [])
        limitations = assessment.get("limitations", [])
        if (
            (score is not None and (
                isinstance(score, bool)
                or not isinstance(score, (int, float))
                or not 0 <= score <= 100
            ))
            or isinstance(confidence, bool)
            or not isinstance(confidence, (int, float))
            or not 0 <= confidence <= 1
            or not isinstance(summary, str)
            or not summary.strip()
            or not isinstance(findings, list)
            or not isinstance(suggestions, list)
            or not isinstance(recommendations, list)
            or not isinstance(limitations, list)
        ):
            raise FloorPlanAnalysisError("The floor-plan analysis returned incomplete details.")

        detected_orientation = assessment.get("detected_orientation")
        resolved_orientation = orientation
        if resolved_orientation is None and detected_orientation in VALID_ORIENTATIONS:
            resolved_orientation = detected_orientation

        validated_findings = []
        for finding in findings[:12]:
            if not isinstance(finding, dict):
                continue
            finding_confidence = finding.get("confidence")
            if (
                finding.get("assessment") not in {"aligned", "concern", "unknown"}
                or isinstance(finding_confidence, bool)
                or not isinstance(finding_confidence, (int, float))
                or not 0 <= finding_confidence <= 1
                or not isinstance(finding.get("area"), str)
                or not isinstance(finding.get("reason"), str)
            ):
                continue
            validated_findings.append({
                "area": finding["area"].strip()[:120],
                "assessment": finding["assessment"],
                "reason": finding["reason"].strip()[:500],
                "confidence": float(finding_confidence),
            })

        scorable_evidence = any(
            finding["assessment"] != "unknown"
            and bool(finding["reason"])
            and finding["confidence"] >= 0.35
            for finding in validated_findings
        )
        if not resolved_orientation or not scorable_evidence:
            score = None

        validated_recommendations = []
        for recommendation in recommendations[:8]:
            if not isinstance(recommendation, dict):
                continue
            improvement = recommendation.get("expected_score_improvement")
            required_fields = ("title", "current_layout", "recommended_layout")
            if (
                not all(
                    isinstance(recommendation.get(field), str)
                    and recommendation[field].strip()
                    for field in required_fields
                )
                or recommendation.get("priority") not in {"high", "medium", "low"}
                or (
                    improvement is not None
                    and (
                        isinstance(improvement, bool)
                        or not isinstance(improvement, int)
                        or not 0 <= improvement <= 30
                    )
                )
            ):
                continue
            action_text = f"{recommendation['title']} {recommendation['recommended_layout']}"
            has_action = bool(re.search(
                r"\b(relocat(?:e|ing)|mov(?:e|ing)|convert(?:ing)?|shift(?:ing)?|replace(?:ing)?|add(?:ing)?|remov(?:e|ing)|plac(?:e|ing))\b",
                action_text,
                re.IGNORECASE,
            ))
            is_general_advice = bool(re.search(
                r"\b(maintain|enhance|optimi[sz]e|keep|orient|ensure)\b",
                recommendation["recommended_layout"],
                re.IGNORECASE,
            ))
            if not has_action or is_general_advice:
                continue
            validated_recommendations.append({
                "title": recommendation["title"].strip()[:160],
                "current_layout": recommendation["current_layout"].strip()[:400],
                "recommended_layout": recommendation["recommended_layout"].strip()[:400],
                "priority": recommendation["priority"],
                "expected_score_improvement": improvement,
            })

        validated_limitations = [
            item.strip()[:300]
            for item in limitations
            if isinstance(item, str) and item.strip()
        ][:10]
        if not resolved_orientation:
            validated_limitations.append(
                "A reliable North reference was not identified. Confirm the plan orientation before using directional scores."
            )
        if orientation and detected_orientation in VALID_ORIENTATIONS and detected_orientation != orientation:
            validated_limitations.append(
                "The visible direction labels may conflict with the selected orientation. Please confirm North."
            )

        return {
            "status": "analyzed" if score is not None else "insufficient_evidence",
            "score": float(score) if score is not None else None,
            "confidence": float(confidence),
            "summary": summary.strip()[:1000],
            "findings": validated_findings,
            "suggestions": [
                item.strip()[:400]
                for item in suggestions
                if isinstance(item, str) and item.strip()
            ][:10],
            "recommendations": validated_recommendations,
            "limitations": validated_limitations[:12],
            "orientation": resolved_orientation,
            "model": model,
            "error_message": None,
        }

    async def answer_floor_plan_question(
        self,
        image_bytes: bytes,
        content_type: str,
        question: str,
        orientation: str | None = None,
        plan_type: str = "floor_plan",
        history: list[dict[str, str]] | None = None,
    ) -> dict[str, Any]:
        normalized_orientation = orientation.lower().strip() if orientation else None
        if normalized_orientation not in {None, *VALID_ORIENTATIONS}:
            raise FloorPlanAnalysisError("Plan orientation must be top, right, bottom, or left.")
        if plan_type not in {"floor_plan", "site_plan"}:
            raise FloorPlanAnalysisError("Plan type must be floor_plan or site_plan.")
        if not question.strip() or len(question.strip()) > 500:
            raise FloorPlanAnalysisError("Question must be between 1 and 500 characters.")
        if not self.is_configured:
            raise FloorPlanAnalysisError("Plan assistance is temporarily unavailable.")

        orientation_context = (
            f"North is confirmed at the {normalized_orientation} edge of the image. "
            if normalized_orientation
            else "Use only a clearly visible North arrow or direction label; if absent, do not guess. "
        )
        turns = []
        for item in (history or [])[-8:]:
            role = item.get("role") if isinstance(item, dict) else None
            content = item.get("content") if isinstance(item, dict) else None
            if role in {"user", "assistant"} and isinstance(content, str) and content.strip():
                turns.append(f"{role.title()}: {content.strip()[:800]}")
        conversation = (
            "Conversation context (only for follow-up intent; the plan remains the factual source):\n"
            + "\n".join(turns)
            + "\n"
            if turns
            else ""
        )
        answer = await self._request_json(
            image_bytes,
            content_type,
            (
                f"Answer the user's question about the attached {plan_type.replace('_', ' ')} using only "
                "visible, labelled, or unambiguous features. Give traditional Vastu planning guidance, "
                "not scientific predictions or architectural approval. Do not invent rooms or openings. "
                f"{orientation_context}{conversation}User question: {question.strip()}\n"
                "Return JSON exactly with answer (string), cited_areas (array of visible plan areas), "
                "and limitations (array of strings). If an area or direction is not visible, say so plainly."
            ),
            "plan-assistant",
        )
        if (
            not isinstance(answer, dict)
            or not isinstance(answer.get("answer"), str)
            or not answer["answer"].strip()
            or not isinstance(answer.get("cited_areas", []), list)
            or not isinstance(answer.get("limitations", []), list)
        ):
            raise FloorPlanAnalysisError("The plan assistant returned incomplete details.")
        return {
            "answer": answer["answer"].strip()[:2000],
            "cited_areas": [
                item.strip()[:120]
                for item in answer.get("cited_areas", [])
                if isinstance(item, str) and item.strip()
            ][:10],
            "limitations": [
                item.strip()[:300]
                for item in answer.get("limitations", [])
                if isinstance(item, str) and item.strip()
            ][:10],
            "model": self.settings.VASTU_VISION_MODEL,
        }


_floor_plan_analyzer: FloorPlanAnalyzer | None = None


def get_floor_plan_analyzer() -> FloorPlanAnalyzer:
    global _floor_plan_analyzer
    if _floor_plan_analyzer is None:
        _floor_plan_analyzer = FloorPlanAnalyzer()
    return _floor_plan_analyzer

import asyncio
from types import SimpleNamespace

import pytest

from app.services.floor_plan_analyzer import FloorPlanAnalyzer


def assessment(detected_orientation="top"):
    return {
        "detected_orientation": detected_orientation,
        "score": 82,
        "confidence": 0.9,
        "summary": "Visible room placement was assessed.",
        "findings": [{
            "area": "Kitchen",
            "assessment": "aligned",
            "reason": "The labelled kitchen is visible.",
            "confidence": 0.8,
        }],
        "suggestions": [],
        "recommendations": [],
        "limitations": [],
    }


def test_floor_plan_score_requires_orientation_and_confident_evidence():
    without_orientation = FloorPlanAnalyzer._validate_assessment(
        assessment("unknown"),
        None,
        "test-model",
    )
    with_orientation = FloorPlanAnalyzer._validate_assessment(
        assessment("top"),
        None,
        "test-model",
    )

    assert without_orientation["score"] is None
    assert without_orientation["status"] == "insufficient_evidence"
    assert with_orientation["score"] == 82
    assert with_orientation["status"] == "analyzed"


@pytest.mark.asyncio
async def test_floor_plan_analysis_coalesces_requests_and_returns_isolated_cached_results(monkeypatch):
    analyzer = FloorPlanAnalyzer(SimpleNamespace(
        GEMINI_API_KEY="test-key",
        VASTU_VISION_MODEL="test-model",
    ))
    request_count = 0

    async def mock_request(*_args, **_kwargs):
        nonlocal request_count
        request_count += 1
        await asyncio.sleep(0.01)
        return assessment()

    monkeypatch.setattr(analyzer, "_request_json", mock_request)

    first, concurrent = await asyncio.gather(
        analyzer.analyze_floor_plan(b"plan", "image/png", "top"),
        analyzer.analyze_floor_plan(b"plan", "image/png", "top"),
    )
    first["findings"].clear()
    cached = await analyzer.analyze_floor_plan(b"plan", "image/png", "top")

    assert request_count == 1
    assert concurrent["findings"]
    assert cached["findings"]

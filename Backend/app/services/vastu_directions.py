"""Shared compass-direction helpers for Vastu guidance."""

VASTU_DIRECTIONS = (
    "north",
    "northeast",
    "east",
    "southeast",
    "south",
    "southwest",
    "west",
    "northwest",
)


def direction_from_heading(heading_degrees: float) -> str:
    normalized_heading = heading_degrees % 360
    direction_index = int((normalized_heading + 22.5) // 45) % len(VASTU_DIRECTIONS)
    return VASTU_DIRECTIONS[direction_index]


def camera_view_directions(camera_direction: str) -> dict[str, str]:
    """Map a camera heading to approximate directions in the image."""
    direction = camera_direction.strip().lower()
    try:
        index = VASTU_DIRECTIONS.index(direction)
    except ValueError as error:
        raise ValueError(f"Invalid camera direction: {camera_direction}") from error

    return {
        "forward": VASTU_DIRECTIONS[index],
        "right": VASTU_DIRECTIONS[(index + 2) % len(VASTU_DIRECTIONS)],
        "behind": VASTU_DIRECTIONS[(index + 4) % len(VASTU_DIRECTIONS)],
        "left": VASTU_DIRECTIONS[(index - 2) % len(VASTU_DIRECTIONS)],
    }


def camera_direction_context(camera_direction: str) -> str:
    """Describe the approximate cardinal orientation of a room photo."""
    if not isinstance(camera_direction, str) or camera_direction.strip().lower() not in VASTU_DIRECTIONS:
        return (
            "The camera-facing direction is unavailable. Do not infer compass "
            "orientation or treat room location as camera direction."
        )
    directions = camera_view_directions(camera_direction)
    return (
        f"The camera is facing {directions['forward']}; this is viewing direction, "
        "not the room's location within a floor plan. Assuming the heading is "
        f"accurate and the camera is level, the image's right side faces "
        f"{directions['right']}, its left side faces {directions['left']}, "
        f"and behind camera is {directions['behind']}. Approximate cues only; "
        "do not infer unseen features."
    )

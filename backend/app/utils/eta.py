"""Live ETA from the partner's last fix to the pickup (ADR-060).

Straight-line distance times a road factor, at an average city speed. No
routing service is called (ADR-031 keeps routing optional), so this is an
estimate and is labelled as one in the apps.
"""
import math
from datetime import datetime, timedelta
from typing import Optional

ROAD_FACTOR = 1.35          # Bengaluru roads vs crow-flies, a common planning figure
CITY_SPEED_KMPH = 22.0      # average urban two- and four-wheeler speed
FRESH_FOR = timedelta(minutes=3)
ARRIVED_WITHIN_M = 150


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def live_eta(partner: tuple[float, float], pickup: tuple[float, float], fix_at: Optional[datetime],
             now: datetime) -> tuple[Optional[float], Optional[int]]:
    """(road_km, minutes). (None, None) when the fix is missing or stale."""
    if fix_at is None or now - fix_at > FRESH_FOR:
        return None, None
    road_km = haversine_km(partner[0], partner[1], pickup[0], pickup[1]) * ROAD_FACTOR
    if road_km * 1000 <= ARRIVED_WITHIN_M * ROAD_FACTOR:
        return round(road_km, 2), 0
    return round(road_km, 2), max(1, math.ceil(road_km / CITY_SPEED_KMPH * 60))

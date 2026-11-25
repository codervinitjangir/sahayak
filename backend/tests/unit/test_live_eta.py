"""ADR-060: live ETA from the partner's last fix."""
from datetime import datetime, timedelta, timezone

from app.utils.eta import haversine_km, live_eta

NOW = datetime(2026, 11, 25, 10, tzinfo=timezone.utc)
PICKUP = (12.9716, 77.5946)


def test_distance_is_right_to_a_few_percent():
    # One degree along the equator is 111.19 km; one degree of latitude anywhere is the same.
    assert abs(haversine_km(0, 0, 0, 1) - 111.19) < 0.05
    assert abs(haversine_km(12.0, 77.6, 13.0, 77.6) - 111.19) < 0.05


def test_eta_uses_road_factor_and_city_speed():
    km, mins = live_eta((12.9716 + 0.045, 77.5946), PICKUP, NOW - timedelta(seconds=20), NOW)  # ~5 km north
    assert 6.6 < km < 6.9 and mins == 19


def test_a_stale_or_missing_fix_gives_no_estimate():
    assert live_eta((13.0, 77.6), PICKUP, NOW - timedelta(minutes=4), NOW) == (None, None)
    assert live_eta((13.0, 77.6), PICKUP, None, NOW) == (None, None)


def test_at_the_pickup_it_says_zero_minutes():
    assert live_eta((12.9717, 77.5947), PICKUP, NOW, NOW)[1] == 0
    assert live_eta((12.9716 + 0.003, 77.5946), PICKUP, NOW, NOW)[1] == 2  # ~330 m

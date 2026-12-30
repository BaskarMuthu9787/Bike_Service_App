from unittest.mock import patch

from django.test import TestCase

from apps.bookings.logistics import fee_from_km, road_distance_km
from apps.core.routing import RoutingServiceError


class LogisticsRoadDistanceTests(TestCase):
    @patch("apps.bookings.logistics.driving_route")
    def test_uses_osrm_road_km_for_fees(self, mock_route):
        mock_route.return_value = {
            "found": True,
            "distance_km": 9.35,
            "duration_min": 18,
            "positions": [[12.97, 80.21], [13.04, 80.23]],
        }
        km, source = road_distance_km(12.977, 80.217, 13.04, 80.233, context="test")
        self.assertEqual(source, "road")
        self.assertEqual(km, 9.35)
        self.assertEqual(fee_from_km(km), fee_from_km(9.35))

    @patch("apps.bookings.logistics.driving_route")
    def test_falls_back_to_straight_line_when_no_route(self, mock_route):
        mock_route.return_value = {"found": False, "distance_km": None, "positions": []}
        km, source = road_distance_km(12.977, 80.217, 13.04, 80.233, context="test")
        self.assertEqual(source, "straight")
        self.assertGreater(km, 0)

    @patch("apps.bookings.logistics.driving_route")
    def test_falls_back_when_osrm_unreachable(self, mock_route):
        mock_route.side_effect = RoutingServiceError("timeout")
        km, source = road_distance_km(12.977, 80.217, 13.04, 80.233, context="test")
        self.assertEqual(source, "straight")
        self.assertGreater(km, 0)
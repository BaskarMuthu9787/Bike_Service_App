from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APITestCase

from apps.core.geocoding import parse_nominatim_address, reverse_geocode

User = get_user_model()


class ParseNominatimAddressTests(TestCase):
    def test_builds_address_city_pincode_landmark(self):
        addr = {
            "house_number": "12",
            "road": "Velachery Main Road",
            "suburb": "Velachery",
            "postcode": "600042",
            "city": "Chennai",
            "amenity": "Bus Station",
        }
        out = parse_nominatim_address(addr)
        self.assertEqual(out["address_line"], "12, Velachery Main Road")
        self.assertEqual(out["city"], "Chennai")
        self.assertEqual(out["pincode"], "600042")
        self.assertEqual(out["landmark"], "Bus Station")


class ReverseGeocodeViewTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="geo@test.com",
            password="pass",
            role=User.Role.CUSTOMER,
        )

    def test_requires_auth(self):
        res = self.client.get("/api/v1/geo/reverse/?lat=13.08&lng=80.27")
        self.assertEqual(res.status_code, 401)

    @patch("apps.core.views.reverse_geocode")
    def test_returns_parsed_fields(self, mock_reverse):
        mock_reverse.return_value = {
            "address_line": "Test Road",
            "city": "Chennai",
            "pincode": "600001",
            "landmark": "Near T Nagar",
            "display_name": "Test Road, Chennai",
        }
        self.client.force_authenticate(self.user)
        res = self.client.get("/api/v1/geo/reverse/?lat=13.0827&lng=80.2707")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["city"], "Chennai")
        mock_reverse.assert_called_once()


class RouteViewTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="route@test.com",
            password="pass",
            role=User.Role.CUSTOMER,
        )

    def test_requires_auth(self):
        res = self.client.get(
            "/api/v1/geo/route/?from_lat=12.97&from_lng=80.21&to_lat=13.04&to_lng=80.23"
        )
        self.assertEqual(res.status_code, 401)

    @patch("apps.core.views.driving_route")
    def test_returns_route_payload(self, mock_route):
        mock_route.return_value = {
            "found": True,
            "distance_km": 9.92,
            "duration_min": 14,
            "positions": [[12.97, 80.21], [13.04, 80.23]],
        }
        self.client.force_authenticate(self.user)
        res = self.client.get(
            "/api/v1/geo/route/?from_lat=12.977027&from_lng=80.21783&to_lat=13.04&to_lng=80.233"
        )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["found"])
        self.assertEqual(res.data["distance_km"], 9.92)
        mock_route.assert_called_once()

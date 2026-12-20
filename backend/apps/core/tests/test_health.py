from unittest import mock

from rest_framework.test import APITestCase


class HealthTests(APITestCase):
    def test_ok_when_database_answers(self):
        res = self.client.get("/api/health/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["status"], "ok")

    def test_503_when_database_is_unreachable(self):
        with mock.patch("apps.core.views.connection.cursor", side_effect=Exception("down")):
            res = self.client.get("/api/health/")
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.data["status"], "degraded")

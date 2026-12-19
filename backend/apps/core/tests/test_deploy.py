import shutil
import tempfile
from pathlib import Path

from django.test import TestCase, override_settings


class PublicMediaTests(TestCase):
    """Covers and avatars must load when DEBUG is off; receipts are never public."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        for folder in ("covers", "avatars", "receipts"):
            (self.root / folder).mkdir()
            (self.root / folder / "x.txt").write_text(folder)

    def test_public_folders_are_served_without_debug(self):
        def status(url):
            res = self.client.get(url)
            res.close()  # release the file (Windows keeps it locked otherwise)
            return res.status_code

        with override_settings(MEDIA_ROOT=self.root, DEBUG=False):
            self.assertEqual(status("/media/covers/x.txt"), 200)
            self.assertEqual(status("/media/avatars/x.txt"), 200)
            for private in ("/media/receipts/x.txt", "/media/covers/../receipts/x.txt", "/media/covers/%2e%2e/receipts/x.txt", "/media/avatars/..%5Creceipts%5Cx.txt"):
                self.assertEqual(status(private), 404, private)

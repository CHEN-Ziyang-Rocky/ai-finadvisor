"""Check the registration image with synthetic content, without generating any credentials."""
import base64
import unittest
from unittest.mock import patch

import png
import qrcode

from blueprints.signup import generate_qr_code


class SignupQrTests(unittest.TestCase):
    def test_registration_still_returns_the_same_png_modules(self):
        text = "https://example.org/demo?message=QR%20compatibility"
        with patch("blueprints.signup.pyotp.totp.TOTP") as fake:
            fake.return_value.provisioning_uri.return_value = text
            payload = generate_qr_code("unused", "demo@example.org")
            fake.return_value.provisioning_uri.assert_called_once_with(
                "demo@example.org", issuer_name="Intelligent Financial Advisor"
            )
        decoded = base64.b64decode(payload, validate=True)
        self.assertTrue(decoded.startswith(b"\x89PNG\r\n\x1a\n"))
        width, height, pixels, info = png.Reader(bytes=decoded).read()
        code = qrcode.QRCode()
        code.add_data(text)
        code.make(fit=True)
        grid = code.get_matrix()
        self.assertTrue(info["greyscale"])
        self.assertEqual((width, height), (len(grid) * code.box_size,) * 2)
        lines = 0
        for y, row in enumerate(pixels):
            expected = grid[y // code.box_size]
            self.assertEqual(
                list(row), [int(not bit) for bit in expected for _ in range(code.box_size)]
            )
            lines += 1
        self.assertEqual(lines, height)

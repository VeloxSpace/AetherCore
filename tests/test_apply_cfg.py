import base64
import json
import os
import tempfile
import unittest
from pathlib import Path

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import apply_cfg


class ConfigValidationTests(unittest.TestCase):
    def valid_config(self):
        return {
            "ip": "203.0.113.10", "dom": "node.example.com", "cdn": "",
            "pfx": "Aether", "xv": "latest", "sv": "latest", "im": "auto",
            "bbr": 1, "fw": 1, "sw": 1, "pq": 0,
            "ps": ["xr-vless-reality"], "pc": {"xr-vless-reality": {"port": 443, "uuid": "123e4567-e89b-12d3-a456-426614174000"}},
            "f": {
                "warp": {"enabled": False, "mode": "selective", "apps": ["openai"], "customDomains": ""},
                "argo": {"enabled": False, "type": "temp", "protocol": "http2", "domain": "", "token": ""},
                "portHop": {"enabled": False, "range": "20000-50000"},
                "cert": {"type": "selfsign", "provider": "http", "cfToken": "", "aliKey": "", "aliSecret": "", "certPath": "", "keyPath": ""},
                "sub": {"enabled": True, "port": 25500, "token": ""},
            },
        }

    def test_valid_compact_payload(self):
        data = self.valid_config()
        encoded = base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")
        self.assertEqual(apply_cfg.decode_cfg(encoded), data)

    def test_unknown_protocol_rejected(self):
        data = self.valid_config()
        data["ps"] = ["xr-invented-protocol"]
        with self.assertRaises(SystemExit):
            apply_cfg.validate_compact_cfg(data)

    def test_invalid_warp_mode_rejected(self):
        data = self.valid_config()
        data["f"]["warp"]["mode"] = "ai_stream"
        with self.assertRaises(SystemExit):
            apply_cfg.validate_compact_cfg(data)

    def test_control_characters_rejected(self):
        data = self.valid_config()
        data["dom"] = "good.example.com\n;touch /tmp/pwned"
        with self.assertRaises(SystemExit):
            apply_cfg.validate_compact_cfg(data)

    def test_invalid_runtime_warp_mode_rejected_before_io(self):
        with self.assertRaises(SystemExit):
            apply_cfg.switch_warp_mode("ai_stream")

    def test_atomic_json_is_private(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = os.path.join(tmp, "state.json")
            apply_cfg.atomic_write_json(target, {"secret": "test"})
            self.assertEqual(os.stat(target).st_mode & 0o777, 0o600)

    def test_acme_requires_domain(self):
        data = self.valid_config()
        data["dom"] = ""
        data["f"]["cert"]["type"] = "acme"
        with self.assertRaises(SystemExit):
            apply_cfg.validate_compact_cfg(data)

    def test_manual_certificate_requires_both_paths(self):
        data = self.valid_config()
        data["f"]["cert"]["type"] = "manual"
        data["f"]["cert"]["certPath"] = "/etc/ssl/cert.pem"
        with self.assertRaises(SystemExit):
            apply_cfg.validate_compact_cfg(data)

    def test_sslip_rejects_ipv6(self):
        data = self.valid_config()
        data["ip"] = "2001:db8::10"
        data["f"]["cert"]["type"] = "sslip"
        with self.assertRaises(SystemExit):
            apply_cfg.validate_compact_cfg(data)


if __name__ == "__main__":
    unittest.main()

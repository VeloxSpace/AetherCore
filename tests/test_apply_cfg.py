import base64
import inspect
import json
import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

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

    def test_warp_check_temp_has_json_suffix(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = os.path.join(tmp, "xray.json")
            temp = apply_cfg._atomic_json_temp(target, {"log": {"loglevel": "warning"}})
            try:
                self.assertTrue(temp.endswith(".json"), "the WARP validation temp file must end in .json so xray run -test can determine its format")
                with open(temp, encoding="utf-8") as stream:
                    self.assertEqual(json.load(stream), {"log": {"loglevel": "warning"}})
            finally:
                os.remove(temp)

    def test_probe_warp_ready_success(self):
        with mock.patch("apply_cfg.subprocess.run") as run, mock.patch("apply_cfg.time.sleep"):
            run.return_value = mock.Mock(stdout=b"fl=1\nwarp=on\nip=1.2.3.4\n")
            self.assertTrue(apply_cfg._probe_warp_ready(40000))
            run.assert_called_once()

    def test_probe_warp_ready_timeout_returns_false(self):
        with mock.patch("apply_cfg.subprocess.run") as run, mock.patch("apply_cfg.time.sleep"), \
                mock.patch("apply_cfg.time.time", side_effect=[0, 0, 61]):
            run.return_value = mock.Mock(stdout=b"warp=off\n")
            self.assertFalse(apply_cfg._probe_warp_ready(40000, timeout=60))

    def test_switch_warp_mode_probes_readiness(self):
        src = inspect.getsource(apply_cfg.switch_warp_mode)
        self.assertIn("_probe_warp_ready", src)
        self.assertIn("40000", src)
        self.assertIn("40001", src)
        self.assertIn("[WARN] WARP 探针", src)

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


class RefreshArgoSubTests(unittest.TestCase):
    XR_PRIV = "a" * 43
    XR_PUB = "b" * 43
    SB_PRIV = "c" * 43
    SB_PUB = "d" * 43
    STALE_XR_PUB = "s" * 43
    STALE_SB_PUB = "t" * 43

    def _fake_base(self, tmp):
        base = os.path.join(tmp, "aethercore")
        os.makedirs(os.path.join(base, "sub"))
        repl = {
            "__ARGO_DOMAIN__": "old.trycloudflare.com",
            "__XR_REALITY_PUB__": self.STALE_XR_PUB,
            "__SB_REALITY_PUB__": self.STALE_SB_PUB,
        }
        with open(os.path.join(base, "sub", "vars.json"), "w") as f:
            json.dump(repl, f)
        nodes_tpl = (
            "vless://11111111-1111-1111-1111-111111111111@203.0.113.10:443"
            "?encryption=none&security=reality&sni=www.apple.com&fp=chrome"
            "&pbk=__XR_REALITY_PUB__&sid=abcd1234&type=tcp#XR-Reality\n"
            "vless://22222222-2222-2222-2222-222222222222@203.0.113.10:1443"
            "?encryption=none&security=reality&sni=www.apple.com&fp=chrome"
            "&pbk=__SB_REALITY_PUB__&sid=abcd1234&type=tcp#SB-Reality\n"
        )
        with open(os.path.join(base, "sub", "nodes.tpl"), "w") as f:
            f.write(nodes_tpl)
        with open(os.path.join(base, "sub", "clash.tpl"), "w") as f:
            f.write("argo: __ARGO_DOMAIN__\nxr: __XR_REALITY_PUB__\nsb: __SB_REALITY_PUB__\n")
        with open(os.path.join(base, "sub", "singbox.tpl"), "w") as f:
            f.write('{"argo": "__ARGO_DOMAIN__", "xr": "__XR_REALITY_PUB__", "sb": "__SB_REALITY_PUB__"}\n')
        with open(os.path.join(base, "xray.json"), "w") as f:
            json.dump({"inbounds": [{"streamSettings": {"realitySettings": {"privateKey": self.XR_PRIV}}}]}, f)
        with open(os.path.join(base, "sing-box.json"), "w") as f:
            json.dump({"inbounds": [{"tls": {"reality": {"private_key": self.SB_PRIV}}}]}, f)
        return base

    def _fake_bin(self, tmp):
        bindir = os.path.join(tmp, "bin")
        os.makedirs(bindir)
        # The fake xray answers `x25519 -i` for either core's private key:
        # sing-box documents no --private-key flag on `generate
        # reality-keypair`, so both cores derive through xray now.
        with open(os.path.join(bindir, "xray"), "w") as f:
            f.write('#!/bin/sh\nif [ "$1" = "x25519" ] && [ "$2" = "-i" ]; then\n'
                    f'  if [ "$3" = "{self.SB_PRIV}" ]; then pub="{self.SB_PUB}"; else pub="{self.XR_PUB}"; fi\n'
                    '  printf \'PrivateKey: %s\\nPassword (PublicKey): %s\\n\' "$3" "$pub"\nfi\n')
        os.chmod(os.path.join(bindir, "xray"), 0o755)
        return bindir

    def test_refresh_rederives_pubs_from_live_configs(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = self._fake_base(tmp)
            bindir = self._fake_bin(tmp)
            env = dict(os.environ, PATH=bindir + os.pathsep + os.environ.get("PATH", ""))
            with mock.patch.dict(os.environ, {"PATH": env["PATH"]}):
                apply_cfg.refresh_argo_sub("new.trycloudflare.com", base=base)
            with open(os.path.join(base, "sub", "vars.json")) as f:
                repl = json.load(f)
            self.assertEqual(repl["__ARGO_DOMAIN__"], "new.trycloudflare.com")
            self.assertEqual(repl["__XR_REALITY_PUB__"], self.XR_PUB)
            self.assertEqual(repl["__SB_REALITY_PUB__"], self.SB_PUB)
            nodes = Path(os.path.join(base, "nodes.txt")).read_text()
            self.assertIn(f"pbk={self.XR_PUB}", nodes)
            self.assertIn(f"pbk={self.SB_PUB}", nodes)
            self.assertNotIn(self.STALE_XR_PUB, nodes)
            self.assertNotIn(self.STALE_SB_PUB, nodes)
            self.assertNotIn("__XR_REALITY_PUB__", nodes)
            clash = Path(os.path.join(base, "sub", "clash.yaml")).read_text()
            self.assertIn("new.trycloudflare.com", clash)
            self.assertIn(self.XR_PUB, clash)
            for name, priv, pub in (("xr_reality.key", self.XR_PRIV, self.XR_PUB),
                                    ("sb_reality.key", self.SB_PRIV, self.SB_PUB)):
                key_path = os.path.join(base, name)
                self.assertTrue(os.path.isfile(key_path), f"{name} must be backfilled from the live config")
                self.assertEqual(stat.S_IMODE(os.stat(key_path).st_mode), 0o600)
                self.assertEqual(Path(key_path).read_text(), f"{priv}\n{pub}\n")

    def test_refresh_keeps_stale_pubs_when_derive_unavailable(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = self._fake_base(tmp)
            with mock.patch("shutil.which", return_value=None):
                apply_cfg.refresh_argo_sub("new.trycloudflare.com", base=base)
            with open(os.path.join(base, "sub", "vars.json")) as f:
                repl = json.load(f)
            self.assertEqual(repl["__XR_REALITY_PUB__"], self.STALE_XR_PUB)
            self.assertEqual(repl["__SB_REALITY_PUB__"], self.STALE_SB_PUB)
            self.assertEqual(repl["__ARGO_DOMAIN__"], "new.trycloudflare.com")
            nodes = Path(os.path.join(base, "nodes.txt")).read_text()
            self.assertIn(f"pbk={self.STALE_XR_PUB}", nodes)
            self.assertFalse(os.path.exists(os.path.join(base, "xr_reality.key")))
            self.assertFalse(os.path.exists(os.path.join(base, "sb_reality.key")))

    def test_x25519_output_parsing_both_label_styles(self):
        class FakeProc:
            def __init__(self, stdout, returncode=0):
                self.stdout = stdout
                self.returncode = returncode

        new_style = FakeProc(f"PrivateKey: {'a' * 43}\nPassword (PublicKey): {self.XR_PUB}\nHash32: {'e' * 43}\n")
        with mock.patch.object(apply_cfg.subprocess, "run", return_value=new_style):
            self.assertEqual(apply_cfg._x25519_pubkey("a" * 43, "xray", ["x25519", "-i", "a" * 43]), self.XR_PUB)
        old_style = FakeProc(f"Private key: {'a' * 43}\nPublic key: {self.XR_PUB}\n")
        with mock.patch.object(apply_cfg.subprocess, "run", return_value=old_style):
            self.assertEqual(apply_cfg._x25519_pubkey("a" * 43, "xray", ["x25519", "-i", "a" * 43]), self.XR_PUB)
        failed = FakeProc("", returncode=1)
        with mock.patch.object(apply_cfg.subprocess, "run", return_value=failed):
            self.assertEqual(apply_cfg._x25519_pubkey("a" * 43, "xray", ["x25519", "-i", "a" * 43]), "")

    def test_derive_rejects_malformed_priv_without_calling_binary(self):
        with mock.patch.object(apply_cfg.subprocess, "run", side_effect=AssertionError("binary must not be called")):
            self.assertEqual(apply_cfg._derive_reality_pub("short", "xray"), "")
            self.assertEqual(apply_cfg._derive_reality_pub("", "singbox"), "")

    def test_live_privs_reads_both_cores(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = self._fake_base(tmp)
            self.assertEqual(apply_cfg._live_reality_privs(base), {"xray": self.XR_PRIV, "singbox": self.SB_PRIV})
            self.assertEqual(apply_cfg._live_reality_privs(os.path.join(tmp, "missing")), {})


class KeepLiveSubTokenTests(unittest.TestCase):
    LIVE = "a" * 48
    STALE = "b" * 48

    def _data(self, token):
        return {
            "ip": "203.0.113.10", "dom": "node.example.com", "cdn": "",
            "pfx": "Aether", "xv": "latest", "sv": "latest", "im": "auto",
            "bbr": 1, "fw": 1, "sw": 1, "pq": 0,
            "ps": ["xr-vless-reality"], "pc": {},
            "f": {
                "warp": {"enabled": False, "mode": "selective", "apps": ["openai"], "customDomains": ""},
                "argo": {"enabled": False, "type": "temp", "protocol": "http2", "domain": "", "token": ""},
                "portHop": {"enabled": False, "range": "20000-50000"},
                "cert": {"type": "selfsign", "provider": "http", "cfToken": "", "aliKey": "", "aliSecret": "", "certPath": "", "keyPath": ""},
                "sub": {"enabled": True, "port": 25500, "token": token},
            },
        }

    def _encode(self, data):
        return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")

    def _decode(self, b64url):
        pad = "=" * ((4 - len(b64url) % 4) % 4)
        return json.loads(base64.urlsafe_b64decode(b64url + pad).decode())

    def _write_state(self, tmp, token):
        path = os.path.join(tmp, "state.json")
        with open(path, "w") as f:
            json.dump({"sub": {"enabled": True, "port": 25500, "token": token}}, f)
        return path

    def test_keeps_live_token_over_stale_command_token(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = self._write_state(tmp, self.LIVE)
            data = self._data(self.STALE)
            out = apply_cfg._keep_live_sub_token(data, self._encode(data), state_path)
            self.assertEqual(self._decode(out)["f"]["sub"]["token"], self.LIVE)
            self.assertEqual(data["f"]["sub"]["token"], self.LIVE)

    def test_keeps_live_token_over_empty_command_token(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = self._write_state(tmp, self.LIVE)
            data = self._data("")
            out = apply_cfg._keep_live_sub_token(data, self._encode(data), state_path)
            self.assertEqual(self._decode(out)["f"]["sub"]["token"], self.LIVE)

    def test_uses_command_token_on_fresh_install(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = self._data(self.STALE)
            encoded = self._encode(data)
            out = apply_cfg._keep_live_sub_token(data, encoded, os.path.join(tmp, "missing.json"))
            self.assertEqual(out, encoded)
            self.assertEqual(data["f"]["sub"]["token"], self.STALE)

    def test_ignores_malformed_live_token(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = self._write_state(tmp, "too-short")
            data = self._data(self.STALE)
            encoded = self._encode(data)
            out = apply_cfg._keep_live_sub_token(data, encoded, state_path)
            self.assertEqual(out, encoded)
            self.assertEqual(data["f"]["sub"]["token"], self.STALE)

    def test_ignores_corrupt_state_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "state.json")
            with open(path, "w") as f:
                f.write("{not json")
            data = self._data(self.STALE)
            encoded = self._encode(data)
            out = apply_cfg._keep_live_sub_token(data, encoded, path)
            self.assertEqual(out, encoded)


class WarpAppRulesSyncTests(unittest.TestCase):
    """Server APP_RULES must match the frontend WARP tables (v20.7).

    v20.3 filled the frontend warp.js tables from vx (gemini 20 domains,
    google 30 domains + 6 keywords) but the server-side APP_RULES stayed
    on the old lists (gemini 9, google 11 + 4 keywords), so a warp
    hot-switch rewrote sing-box.json / xray.json with the stale rules.
    """

    EXPECTED_GEMINI = {
        "gemini.google.com", "gemini.google", "gemini.gstatic.com",
        "bard.google.com", "deepmind.com", "deepmind.google",
        "generativeai.google", "generativelanguage.googleapis.com",
        "aistudio.google.com",
        "alkalimakersuite-pa.clients6.google.com",
        "geller-pa.googleapis.com", "proactivebackend-pa.googleapis.com",
        "robinfrontend-pa.googleapis.com",
        "webchannel-robinfrontend-pa.googleapis.com",
        "alkalicore-pa.clients6.google.com",
        "firebaseinstallations.googleapis.com", "accounts.google.com",
        "oauth2.googleapis.com", "googleusercontent.com", "gstatic.com",
    }
    EXPECTED_GOOGLE = {
        "google.com", "googleapis.com", "gstatic.com",
        "googleusercontent.com", "android.com", "goog", "g.co", "goo.gl",
        "ggpht.com", "xn--ngstr-lra8j.com", "recaptcha.net", "ggpht.cn",
        "gvt0.com", "gvt1.com", "gvt2.com", "gvt3.com", "gvt4.com",
        "gvt5.com", "gvt6.com", "gvt7.com", "gvt8.com", "gvt9.com",
        "appspot.com", "firebaseio.com", "firebaseapp.com", "web.app",
        "app-measurement.com", "crashlytics.com", "widevine.com",
        "1e100.net",
    }
    EXPECTED_GOOGLE_KW = {"google", "gmail", "gstatic", "googleapis", "gvt", "1e100"}

    def test_gemini_matches_frontend(self):
        domains, kw = apply_cfg.APP_RULES["gemini"]
        self.assertEqual(set(domains), self.EXPECTED_GEMINI)
        self.assertEqual(kw, [])

    def test_google_matches_frontend(self):
        domains, kw = apply_cfg.APP_RULES["google"]
        self.assertEqual(set(domains), self.EXPECTED_GOOGLE)
        self.assertEqual(set(kw), self.EXPECTED_GOOGLE_KW)

    def test_other_apps_unchanged(self):
        self.assertEqual(len(apply_cfg.APP_RULES["openai"][0]), 6)
        self.assertEqual(len(apply_cfg.APP_RULES["netflix"][0]), 6)
        self.assertEqual(len(apply_cfg.APP_RULES["tiktok"][0]), 5)


if __name__ == "__main__":
    unittest.main()

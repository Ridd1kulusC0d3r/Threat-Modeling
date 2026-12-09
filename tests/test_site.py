import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
sys.path.insert(0, str(ROOT / "scripts"))

import build_site  # noqa: E402
import common  # noqa: E402


def load_payload() -> dict:
    text = (SITE / "data.js").read_text(encoding="utf-8")
    body = text.split("window.TM_DATA = ", 1)[1].rstrip().rstrip(";")
    return json.loads(body)


class ExplorerFiles(unittest.TestCase):
    def test_data_js_is_current(self):
        self.assertEqual((SITE / "data.js").read_text(encoding="utf-8"), build_site.render(),
                         "site/data.js desatualizado: rode `make site`")

    def test_data_js_carries_every_record(self):
        payload = load_payload()
        self.assertEqual(len(payload["resources"]), len(common.resources()))
        self.assertEqual(len(payload["methods"]), len(common.methods()))
        self.assertEqual(set(payload["labels"]["topics"]), set(common.TOPICS))
        self.assertEqual(set(payload["labels"]["grades"]), set(common.GRADES))

    def test_every_filter_value_has_a_label(self):
        payload = load_payload()
        labels = payload["labels"]
        for r in payload["resources"]:
            self.assertIn(r["type"], labels["types"], r["id"])
            self.assertIn(r["access"], labels["access"], r["id"])
            self.assertIn(r["level"], labels["levels"], r["id"])
            self.assertIn(r["lang"], labels["langs"], r["id"])
            for t in r["topics"]:
                self.assertIn(t, labels["topics"], r["id"])
        for m in payload["methods"]:
            self.assertIn(m["status"], labels["methodStatus"], m["id"])

    def test_html_references_files_that_exist(self):
        html = (SITE / "index.html").read_text(encoding="utf-8")
        for ref in re.findall(r'(?:src|href)="([^"#]+)"', html):
            if ref.startswith(("http://", "https://")):
                continue
            self.assertTrue((SITE / ref).exists(), f"index.html aponta para {ref}, que não existe")

    def test_site_loads_nothing_from_other_hosts(self):
        for name in ("index.html", "style.css", "app.js"):
            text = (SITE / name).read_text(encoding="utf-8")
            for tag in re.findall(r"<(?:script|link|img|iframe)[^>]+(?:src|href)=\"(https?://[^\"]+)\"", text):
                self.fail(f"{name} carrega recurso externo: {tag}")
            self.assertNotIn("@import", text, name)
            self.assertNotIn("fetch(", text, f"{name}: o explorador não deve buscar dados em outro lugar")

    def test_every_element_id_used_by_app_js_exists(self):
        html = (SITE / "index.html").read_text(encoding="utf-8")
        js = (SITE / "app.js").read_text(encoding="utf-8")
        ids = set(re.findall(r'id="([^"]+)"', html))
        used = set(re.findall(r"\$\('#([a-z][a-z0-9-]*)'\)", js))
        # elements built at run time (cards, methods) use prefixes and are not looked up by $('#id')
        self.assertFalse(used - ids, f"app.js busca ids que o HTML não tem: {sorted(used - ids)}")
        self.assertTrue(len(used) > 15)

    def test_app_never_assigns_html(self):
        js = (SITE / "app.js").read_text(encoding="utf-8")
        for needle in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval("):
            self.assertNotIn(needle, js, f"app.js usa {needle}: use textContent/DOM")


if __name__ == "__main__":
    unittest.main()

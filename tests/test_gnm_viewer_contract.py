from __future__ import annotations

import hashlib
import importlib.util
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MODULE = ROOT / "viewers" / "gnm-head"
PUBLIC = MODULE / "public"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_exporter():
    path = MODULE / "export_gnm_web.py"
    spec = importlib.util.spec_from_file_location("gnm_export_contract", path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class GNMViewerContractTests(unittest.TestCase):
    def test_tracked_assets_match_pinned_contracts(self):
        exporter = load_exporter()
        head = PUBLIC / "assets" / "gnm_head_web.bin"
        sampler = PUBLIC / "assets" / "gnm_samplers_web.bin"
        self.assertEqual(head.stat().st_size, 34_938_752)
        self.assertEqual(
            sha256(head), "653c8490a8e89141323a3044d8d8353b9510dd72008c5d9eeadf8cd595d044f0"
        )
        self.assertEqual(sampler.stat().st_size, 2_731_824)
        self.assertEqual(
            sha256(sampler), "827fc7850022cbc62d4401c6f6782b876c4dfa48f2a6f446d9644b0ba2b8122b"
        )
        header = exporter.read_container_header(head)
        meta = header["meta"]
        self.assertEqual(meta["sourceCommit"], exporter.OFFICIAL_SOURCE_COMMIT)
        self.assertEqual(meta["numVertices"], 17_821)
        self.assertEqual(meta["numTriangles"], 35_324)
        self.assertEqual(meta["numQuads"], 17_662)
        self.assertEqual(meta["identityDim"], 253)
        self.assertEqual(meta["expressionDim"], 383)
        self.assertEqual(meta["numJoints"], 4)
        self.assertEqual(meta["quantization"]["method"], "symmetric-int8-per-component")
        self.assertLessEqual(meta["quantization"]["maxErrorMm"], 0.30)
        self.assertLessEqual(meta["quantization"]["meanErrorMm"], 0.05)

    def test_page_exposes_all_study_modes_and_semantic_controls(self):
        html = (PUBLIC / "index.html").read_text(encoding="utf-8")
        for mode in ("solid", "wire", "anatomy", "regions", "skeleton", "landmarks"):
            self.assertIn(f'data-mode="{mode}"', html)
        for panel in ("samplePanel", "identityPanel", "expressionPanel", "posePanel", "inspectPanel"):
            self.assertIn(f'id="{panel}"', html)
        for component in (
            "skin",
            "left_eye",
            "right_eye",
            "upper_teeth_and_gums",
            "lower_teeth_and_gums",
            "tongue",
        ):
            self.assertIn(f'data-component="{component}"', html)
        self.assertIn("representation limits", html.lower())

    def test_runtime_exposes_debug_contract_and_true_quad_wireframe(self):
        main = (PUBLIC / "main.js").read_text(encoding="utf-8")
        timeline = (PUBLIC / "demo-timeline.js").read_text(encoding="utf-8")
        html = (PUBLIC / "index.html").read_text(encoding="utf-8")
        self.assertIn("__gnmViewerDebug", main)
        self.assertIn("model.quads", main)
        self.assertIn("buildQuadEdges", main)
        self.assertIn("model.computeLandmarks", main)
        self.assertIn("samplers.sampleIdentity", main)
        self.assertIn("samplers.sampleExpression", main)
        self.assertIn("sampleGNMDemo", main)
        self.assertIn("demoPhase", main)
        self.assertIn("demoProgress", main)
        for phase in ("eyes", "lower-face", "teeth", "tongue"):
            self.assertIn(f"id: '{phase}'", timeline)
        self.assertIn('main.js?v=gnm-atlas-2', html)
        self.assertIn("demo=1", (MODULE / "README.md").read_text(encoding="utf-8"))

    def test_documentation_previews_and_attribution_are_present(self):
        english_root = (ROOT / "README.md").read_text(encoding="utf-8")
        chinese_root = (ROOT / "README.zh-CN.md").read_text(encoding="utf-8")
        details = (ROOT / "docs" / "gnm-head-browser.md").read_text(encoding="utf-8")
        chinese_details = (ROOT / "docs" / "gnm-head-browser.zh-CN.md").read_text(
            encoding="utf-8"
        )
        notices = (MODULE / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
        for document in (english_root, chinese_root, details, chinese_details):
            self.assertIn("GNM Head", document)
        self.assertIn("assets/animations/gnm-browser-demo.gif", english_root)
        self.assertIn("assets/animations/gnm-browser-demo.gif", chinese_root)
        self.assertIn("Apache License 2.0", notices)
        self.assertIn("050df97c77e6d8d7e9a9bd65ebfc34aec22382ab", notices)
        self.assertIn("8480138a42ae746a2f7c9808a51ef23af7648653", notices)
        self.assertGreater((ROOT / "assets" / "screenshots" / "gnm-browser.png").stat().st_size, 50_000)
        self.assertGreater(
            (ROOT / "assets" / "animations" / "gnm-browser-demo.gif").stat().st_size,
            100_000,
        )


if __name__ == "__main__":
    unittest.main()

from __future__ import annotations

import importlib.util
import json
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
EXPORTER_PATH = ROOT / "viewers" / "gnm-head" / "export_gnm_web.py"


def load_exporter():
    spec = importlib.util.spec_from_file_location("gnm_web_export", EXPORTER_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load exporter from {EXPORTER_PATH}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def write_fixture_model(path: Path) -> None:
    vertices = 6
    joints = 2
    identity_dim = 3
    expression_dim = 5
    template = np.array(
        [
            [-1.0, 0.0, 0.0],
            [1.0, 0.0, 0.0],
            [-1.0, 1.0, 0.0],
            [1.0, 1.0, 0.0],
            [-0.2, 0.4, 0.2],
            [0.2, 0.4, 0.2],
        ],
        dtype=np.float32,
    )
    identity_basis = np.zeros((identity_dim, vertices, 3), dtype=np.float32)
    identity_basis[0, :, 0] = np.linspace(-0.02, 0.02, vertices)
    identity_basis[1, :, 1] = 0.01
    identity_basis[2, 4:, 2] = 0.03
    expression_basis = np.zeros((expression_dim, vertices, 3), dtype=np.float32)
    expression_basis[0, 0:2, 1] = 0.02
    expression_basis[1, 2:4, 1] = -0.02
    expression_basis[2, :, 2] = 0.01
    expression_basis[3, 4:, 1] = 0.04
    expression_basis[4, 4:, 0] = [-0.01, 0.01]

    vertex_group_names = np.array(
        [
            "skin",
            "left_eye",
            "right_eye",
            "upper_teeth_and_gums",
            "lower_teeth_and_gums",
            "tongue",
            "scleras",
            "irises",
            "pupils",
            "forehead_region",
        ]
    )
    vertex_groups = np.zeros((len(vertex_group_names), vertices), dtype=np.float32)
    vertex_groups[0, :4] = 1
    vertex_groups[1, 4] = 1
    vertex_groups[2, 5] = 1
    vertex_groups[6, 4:] = 1
    vertex_groups[9, :4] = 1

    np.savez_compressed(
        path,
        version=np.array("3.0"),
        variant=np.array("head"),
        template_vertex_positions=template,
        triangles=np.array([[0, 1, 2], [1, 3, 2], [0, 4, 2], [1, 3, 5]], dtype=np.int32),
        quads=np.array([[0, 1, 3, 2]], dtype=np.int32),
        template_joint_positions=np.array([[0, 0, 0], [0, 0.5, 0]], dtype=np.float32),
        joint_parent_indices=np.array([-1, 0], dtype=np.int32),
        skinning_weights=np.array(
            [[1, 1, 0.5, 0.5, 0, 0], [0, 0, 0.5, 0.5, 1, 1]], dtype=np.float32
        ),
        joint_identity_basis=np.zeros((identity_dim, joints, 3), dtype=np.float32),
        vertex_identity_basis=identity_basis,
        expression_basis=expression_basis,
        identity_names=np.array(["head_000", "eyes_000", "teeth_000"]),
        expression_names=np.array(
            [
                "left_eye_region_000",
                "right_eye_region_000",
                "lower_face_region_000",
                "tongue_000",
                "pupils_000",
            ]
        ),
        joint_names=np.array(["neck", "head"]),
        mesh_component_names=np.array(
            ["skin", "left_eye", "right_eye", "upper_teeth_and_gums", "lower_teeth_and_gums", "tongue"]
        ),
        vertex_group_names=vertex_group_names,
        vertex_groups=vertex_groups,
        pose_correctives_regressor=np.zeros((joints * 9, vertices * 3), dtype=np.float32),
    )


def write_landmarks(path: Path) -> None:
    path.write_text("0 1.0 1 0.0 2 0.0\n1 0.25 2 0.25 3 0.5\n", encoding="utf-8")


class GNMWebExporterTests(unittest.TestCase):
    def test_quantization_is_deterministic_and_bounded(self):
        exporter = load_exporter()
        matrix = np.array([[0.0, -1.0, 0.5], [0.0, 0.0, 0.0]], dtype=np.float32)

        first_q, first_scale = exporter.quantize_int8(matrix)
        second_q, second_scale = exporter.quantize_int8(matrix.copy())

        np.testing.assert_array_equal(first_q, second_q)
        np.testing.assert_array_equal(first_scale, second_scale)
        self.assertEqual(first_q.dtype, np.int8)
        self.assertLessEqual(float(np.abs(matrix - first_q * first_scale[:, None]).max()), 1 / 127)
        self.assertGreater(float(first_scale[1]), 0.0)

    def test_export_writes_deterministic_provenance_and_sections(self):
        exporter = load_exporter()
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            model = root / "gnm_head.npz"
            landmarks = root / "head_sparse_68.txt"
            first = root / "first.bin"
            second = root / "second.bin"
            write_fixture_model(model)
            write_landmarks(landmarks)
            digest = exporter.sha256_file(model)

            first_report = exporter.export_model(
                model_path=model,
                landmarks_path=landmarks,
                out_path=first,
                source_commit="fixture-commit",
                expected_sha256=digest,
                expected_size=model.stat().st_size,
                strict_official_schema=False,
            )
            second_report = exporter.export_model(
                model_path=model,
                landmarks_path=landmarks,
                out_path=second,
                source_commit="fixture-commit",
                expected_sha256=digest,
                expected_size=model.stat().st_size,
                strict_official_schema=False,
            )

            self.assertEqual(first.read_bytes(), second.read_bytes())
            header = exporter.read_container_header(first)
            self.assertEqual(header["meta"]["sourceCommit"], "fixture-commit")
            self.assertEqual(header["meta"]["sourceModelSha256"], digest)
            self.assertEqual(header["meta"]["identityDim"], 3)
            self.assertEqual(header["meta"]["expressionDim"], 5)
            self.assertEqual(header["meta"]["identityGroups"][0]["name"], "head")
            self.assertEqual(header["meta"]["expressionGroups"][-1]["name"], "pupils")
            section_names = {section["name"] for section in header["sections"]}
            self.assertTrue(
                {
                    "template",
                    "triangles",
                    "quads",
                    "identity_basis",
                    "identity_scales",
                    "expression_basis",
                    "expression_scales",
                    "component_id",
                    "material_id",
                    "region_id",
                    "landmark_indices",
                    "landmark_weights",
                }.issubset(section_names)
            )
            self.assertLessEqual(first_report["quantization"]["maxErrorMm"], 0.30)
            self.assertEqual(first_report, second_report)

    def test_export_rejects_wrong_source_hash(self):
        exporter = load_exporter()
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            model = root / "gnm_head.npz"
            landmarks = root / "head_sparse_68.txt"
            write_fixture_model(model)
            write_landmarks(landmarks)

            with self.assertRaisesRegex(ValueError, "SHA256"):
                exporter.export_model(
                    model_path=model,
                    landmarks_path=landmarks,
                    out_path=root / "model.bin",
                    source_commit="fixture-commit",
                    expected_sha256="0" * 64,
                    expected_size=model.stat().st_size,
                    strict_official_schema=False,
                )

    def test_strict_export_rejects_unpinned_source_commit(self):
        exporter = load_exporter()
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            model = root / "gnm_head.npz"
            landmarks = root / "head_sparse_68.txt"
            write_fixture_model(model)
            write_landmarks(landmarks)

            with self.assertRaisesRegex(ValueError, "source commit"):
                exporter.export_model(
                    model_path=model,
                    landmarks_path=landmarks,
                    out_path=root / "model.bin",
                    source_commit="not-the-pinned-release",
                    expected_sha256=exporter.sha256_file(model),
                    expected_size=model.stat().st_size,
                    strict_official_schema=True,
                )

    def test_official_landmark_contract_requires_68_finite_barycentric_rows(self):
        exporter = load_exporter()
        indices = np.zeros((2, 3), dtype=np.uint16)
        weights = np.array([[1.0, 0.0, 0.0], [0.3, 0.3, np.nan]], dtype=np.float32)
        with self.assertRaisesRegex(ValueError, "68 landmarks"):
            exporter.validate_landmark_contract(indices, weights, expected_count=68)

    def test_header_is_four_byte_aligned(self):
        exporter = load_exporter()
        writer = exporter.ContainerWriter()
        writer.add("values", np.array([1, 2, 3], dtype=np.int32))
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "container.bin"
            writer.write(path, {"model": "fixture"})
            raw = path.read_bytes()
            self.assertEqual(raw[:4], b"GNMW")
            version, header_length = struct.unpack("<II", raw[4:12])
            self.assertEqual(version, 1)
            self.assertEqual(header_length % 4, 0)
            parsed = json.loads(raw[12 : 12 + header_length])
            self.assertEqual(parsed["sections"][0]["byteLength"], 12)


if __name__ == "__main__":
    unittest.main()

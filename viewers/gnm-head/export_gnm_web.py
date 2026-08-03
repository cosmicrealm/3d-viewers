#!/usr/bin/env python3
"""Export GNM Head v3.0 into a compact deterministic browser container.

The GNMW container design and int8-per-component quantization are adapted from
the Apache-2.0 XR Blocks GNM exporter:
https://github.com/xrblocks/assets-gnm/blob/main/tools/export_gnm_web.py

This version is intentionally head-model-only. It records source provenance,
validates the pinned open GNM v3.0 schema, and leaves semantic sampler weights
in their separately published GNMW container.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import struct
from pathlib import Path
from typing import Any

import numpy as np


OFFICIAL_SOURCE_REPOSITORY = "https://github.com/google/GNM"
OFFICIAL_SOURCE_COMMIT = "050df97c77e6d8d7e9a9bd65ebfc34aec22382ab"
OFFICIAL_MODEL_SIZE = 53_305_389
OFFICIAL_MODEL_SHA256 = "37fd7fc3e61cf4d50d513dd13cb963898c604065b6055a1adc0b354fd71030df"

IDENTITY_GROUP_COUNTS = {"head": 170, "eyes": 3, "teeth": 80}
EXPRESSION_GROUP_COUNTS = {
    "left_eye_region": 100,
    "right_eye_region": 100,
    "lower_face_region": 150,
    "tongue": 32,
    "pupils": 1,
}
JOINT_NAMES = ["neck", "head", "left_eye", "right_eye"]
COMPONENT_NAMES = [
    "skin",
    "left_eye",
    "right_eye",
    "upper_teeth_and_gums",
    "lower_teeth_and_gums",
    "tongue",
]
MATERIAL_NAMES = ["skin", "teeth", "gums", "tongue", "scleras", "irises", "pupils"]

DTYPE_NAMES = {
    np.dtype(np.float32): "float32",
    np.dtype(np.int8): "int8",
    np.dtype(np.uint8): "uint8",
    np.dtype(np.uint16): "uint16",
    np.dtype(np.int32): "int32",
}


class ContainerWriter:
    """Build a version-1 GNMW container with four-byte-aligned sections."""

    def __init__(self) -> None:
        self.sections: list[dict[str, Any]] = []
        self.blobs: list[bytes] = []
        self.offset = 0

    def add(self, name: str, array: np.ndarray) -> None:
        data_array = np.ascontiguousarray(array)
        dtype = DTYPE_NAMES.get(data_array.dtype)
        if dtype is None:
            raise TypeError(f"unsupported GNMW dtype for {name}: {data_array.dtype}")
        data = data_array.tobytes(order="C")
        self.sections.append(
            {
                "name": name,
                "dtype": dtype,
                "shape": list(data_array.shape),
                "offset": self.offset,
                "byteLength": len(data),
            }
        )
        padding = (-len(data)) % 4
        self.blobs.append(data + b"\0" * padding)
        self.offset += len(data) + padding

    def write(self, path: Path, meta: dict[str, Any]) -> None:
        header = {"meta": meta, "sections": self.sections}
        header_bytes = json.dumps(
            header,
            ensure_ascii=True,
            separators=(",", ":"),
            sort_keys=True,
        ).encode("utf-8")
        header_bytes += b" " * ((-len(header_bytes)) % 4)
        preamble = b"GNMW" + struct.pack("<II", 1, len(header_bytes))

        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = path.with_name(f".{path.name}.{os.getpid()}.tmp")
        try:
            with temp_path.open("wb") as handle:
                handle.write(preamble)
                handle.write(header_bytes)
                for blob in self.blobs:
                    handle.write(blob)
            temp_path.replace(path)
        finally:
            if temp_path.exists():
                temp_path.unlink()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_container_header(path: Path) -> dict[str, Any]:
    with Path(path).open("rb") as handle:
        preamble = handle.read(12)
        if len(preamble) != 12 or preamble[:4] != b"GNMW":
            raise ValueError("not a GNMW container")
        version, header_length = struct.unpack("<II", preamble[4:])
        if version != 1 or header_length <= 0 or header_length % 4:
            raise ValueError("unsupported or misaligned GNMW header")
        return json.loads(handle.read(header_length))


def quantize_int8(matrix: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    matrix = np.asarray(matrix, dtype=np.float32)
    if matrix.ndim != 2:
        raise ValueError(f"quantized matrix must be 2D, got {matrix.shape}")
    scales = np.abs(matrix).max(axis=1) / np.float32(127.0)
    scales = np.maximum(scales, np.float32(1e-12)).astype(np.float32)
    quantized = np.clip(np.rint(matrix / scales[:, None]), -127, 127).astype(np.int8)
    return quantized, scales


def parameter_groups(names: list[str]) -> list[dict[str, Any]]:
    groups: list[dict[str, Any]] = []
    for index, name in enumerate(names):
        prefix = re.sub(r"_(?:\d+|mean)$", "", name)
        if not groups or groups[-1]["name"] != prefix:
            groups.append({"name": prefix, "start": index, "count": 1})
        else:
            groups[-1]["count"] += 1
    return groups


def group_weight_matrix(
    groups: np.ndarray,
    names: list[str],
    requested: list[str],
    *,
    require_all: bool = False,
) -> np.ndarray:
    lookup = {name: index for index, name in enumerate(names)}
    rows = []
    for name in requested:
        if name in lookup:
            rows.append(groups[lookup[name]])
        elif require_all:
            raise ValueError(f"missing required vertex group: {name}")
        else:
            rows.append(np.zeros(groups.shape[1], dtype=np.float32))
    return np.stack(rows, axis=0)


def read_landmarks(path: Path) -> tuple[np.ndarray, np.ndarray]:
    rows: list[list[float]] = []
    for line_number, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        parts = stripped.split()
        if len(parts) < 6:
            raise ValueError(f"invalid landmark row {line_number}: expected six values")
        rows.append([float(value) for value in parts[:6]])
    if not rows:
        raise ValueError("landmark file is empty")
    values = np.asarray(rows, dtype=np.float64)
    return values[:, 0::2].astype(np.uint16), values[:, 1::2].astype(np.float32)


def validate_landmark_contract(
    indices: np.ndarray,
    weights: np.ndarray,
    *,
    expected_count: int | None = None,
) -> None:
    if indices.ndim != 2 or indices.shape[1] != 3 or weights.shape != indices.shape:
        raise ValueError(
            f"landmarks must use matching [N, 3] indices and weights: "
            f"indices={indices.shape} weights={weights.shape}"
        )
    if expected_count is not None and indices.shape[0] != expected_count:
        raise ValueError(
            f"expected {expected_count} landmarks, found {indices.shape[0]}"
        )
    if not np.isfinite(weights).all() or (weights < 0).any():
        raise ValueError("landmark weights must be finite and non-negative")
    if not np.allclose(weights.sum(axis=1), 1.0, rtol=0.0, atol=1.1e-3):
        raise ValueError("landmark barycentric weights must sum to one")


def _validate_source(path: Path, expected_size: int, expected_sha256: str) -> str:
    actual_size = path.stat().st_size
    if actual_size != expected_size:
        raise ValueError(f"model size mismatch: expected={expected_size} actual={actual_size}")
    actual_sha256 = sha256_file(path)
    if actual_sha256 != expected_sha256:
        raise ValueError(
            f"model SHA256 mismatch: expected={expected_sha256} actual={actual_sha256}"
        )
    return actual_sha256


def _validate_official_schema(data: Any) -> None:
    if str(data.get("version", "")) != "3.0" or str(data.get("variant", "")) != "head":
        raise ValueError(
            f"GNM release mismatch: version={data.get('version')} variant={data.get('variant')}"
        )
    expected_shapes = {
        "template_vertex_positions": (17_821, 3),
        "triangles": (35_324, 3),
        "quads": (17_662, 4),
        "template_joint_positions": (4, 3),
        "joint_parent_indices": (4,),
        "skinning_weights": (4, 17_821),
        "joint_identity_basis": (253, 4, 3),
        "vertex_identity_basis": (253, 17_821, 3),
        "expression_basis": (383, 17_821, 3),
        "pose_correctives_regressor": (36, 53_463),
    }
    for key, expected in expected_shapes.items():
        if key not in data or tuple(data[key].shape) != expected:
            found = tuple(data[key].shape) if key in data else None
            raise ValueError(f"GNM schema mismatch for {key}: expected={expected} actual={found}")

    identity_names = [str(name) for name in data["identity_names"]]
    expression_names = [str(name) for name in data["expression_names"]]
    identity_groups = {group["name"]: group["count"] for group in parameter_groups(identity_names)}
    expression_groups = {group["name"]: group["count"] for group in parameter_groups(expression_names)}
    if identity_groups != IDENTITY_GROUP_COUNTS:
        raise ValueError(f"identity group contract drifted: {identity_groups}")
    if expression_groups != EXPRESSION_GROUP_COUNTS:
        raise ValueError(f"expression group contract drifted: {expression_groups}")
    if [str(name) for name in data["joint_names"]] != JOINT_NAMES:
        raise ValueError("joint name contract drifted")
    if [str(name) for name in data["mesh_component_names"]] != COMPONENT_NAMES:
        raise ValueError("mesh component contract drifted")
    if float(np.abs(data["pose_correctives_regressor"]).max()) != 0.0:
        raise ValueError("GNM v3.0 pose-correctives regressor is no longer all-zero")


def _quantization_report(
    identity_basis: np.ndarray,
    expression_basis: np.ndarray,
    identity_q: np.ndarray,
    identity_scales: np.ndarray,
    expression_q: np.ndarray,
    expression_scales: np.ndarray,
) -> dict[str, float | int]:
    rng = np.random.default_rng(0)
    identity = rng.normal(size=(16, identity_basis.shape[0])).astype(np.float32)
    expression = rng.normal(size=(16, expression_basis.shape[0])).astype(np.float32)
    exact = identity @ identity_basis + expression @ expression_basis
    approximate = (
        (identity * identity_scales) @ identity_q.astype(np.float32)
        + (expression * expression_scales) @ expression_q.astype(np.float32)
    )
    error_mm = np.abs(exact - approximate) * 1000.0
    return {
        "samples": 16,
        "seed": 0,
        "maxErrorMm": float(error_mm.max()),
        "meanErrorMm": float(error_mm.mean()),
    }


def export_model(
    *,
    model_path: Path,
    landmarks_path: Path,
    out_path: Path,
    source_commit: str,
    expected_sha256: str,
    expected_size: int,
    strict_official_schema: bool = True,
) -> dict[str, Any]:
    model_path = Path(model_path)
    landmarks_path = Path(landmarks_path)
    out_path = Path(out_path)
    if strict_official_schema and source_commit != OFFICIAL_SOURCE_COMMIT:
        raise ValueError(
            f"source commit mismatch: expected={OFFICIAL_SOURCE_COMMIT} actual={source_commit}"
        )
    source_sha256 = _validate_source(model_path, expected_size, expected_sha256)

    with np.load(model_path, allow_pickle=False) as data:
        if strict_official_schema:
            _validate_official_schema(data)

        template = np.asarray(data["template_vertex_positions"], dtype=np.float32)
        triangles_i32 = np.asarray(data["triangles"], dtype=np.int32)
        quads_i32 = np.asarray(data["quads"], dtype=np.int32)
        if triangles_i32.min() < 0 or quads_i32.min() < 0:
            raise ValueError("negative topology index")
        if max(int(triangles_i32.max()), int(quads_i32.max())) >= 65_536:
            raise ValueError("GNMW v1 topology exceeds uint16")

        identity_basis = np.asarray(data["vertex_identity_basis"], dtype=np.float32).reshape(
            data["vertex_identity_basis"].shape[0], -1
        )
        expression_basis = np.asarray(data["expression_basis"], dtype=np.float32).reshape(
            data["expression_basis"].shape[0], -1
        )
        identity_q, identity_scales = quantize_int8(identity_basis)
        expression_q, expression_scales = quantize_int8(expression_basis)
        quantization = _quantization_report(
            identity_basis,
            expression_basis,
            identity_q,
            identity_scales,
            expression_q,
            expression_scales,
        )
        if strict_official_schema and (
            quantization["maxErrorMm"] > 0.30 or quantization["meanErrorMm"] > 0.05
        ):
            raise ValueError(f"quantization error exceeds contract: {quantization}")

        group_names = [str(name) for name in data["vertex_group_names"]]
        group_weights = np.asarray(data["vertex_groups"], dtype=np.float32)
        component_names = [str(name) for name in data["mesh_component_names"]]
        component_id = group_weight_matrix(
            group_weights,
            group_names,
            component_names,
            require_all=strict_official_schema,
        ).argmax(axis=0).astype(np.uint8)

        material_id = np.zeros(template.shape[0], dtype=np.uint8)
        for material_index, material_name in enumerate(MATERIAL_NAMES):
            if material_name == "skin":
                continue
            weights = group_weight_matrix(group_weights, group_names, [material_name])[0]
            material_id[weights > 1e-4] = material_index

        region_vertex_group_names = [name for name in group_names if name.endswith("_region")]
        if region_vertex_group_names:
            region_weights = group_weight_matrix(
                group_weights, group_names, region_vertex_group_names
            )
            region_max = region_weights.max(axis=0)
            region_id = region_weights.argmax(axis=0).astype(np.uint8)
            region_id[region_max <= 1e-4] = 255
        else:
            region_id = np.full(template.shape[0], 255, dtype=np.uint8)

        landmark_indices, landmark_weights = read_landmarks(landmarks_path)
        validate_landmark_contract(
            landmark_indices,
            landmark_weights,
            expected_count=68 if strict_official_schema else None,
        )
        if int(landmark_indices.max()) >= template.shape[0]:
            raise ValueError("landmark vertex index exceeds topology")

        identity_names = [str(name) for name in data["identity_names"]]
        expression_names = [str(name) for name in data["expression_names"]]
        joint_names = [str(name) for name in data["joint_names"]]
        meta = {
            "model": "GNM Head",
            "gnmVersion": str(data["version"]),
            "variant": str(data["variant"]),
            "sourceRepository": OFFICIAL_SOURCE_REPOSITORY,
            "sourceCommit": source_commit,
            "sourceModelSha256": source_sha256,
            "sourceModelSizeBytes": expected_size,
            "numVertices": int(template.shape[0]),
            "numTriangles": int(triangles_i32.shape[0]),
            "numQuads": int(quads_i32.shape[0]),
            "numJoints": int(data["template_joint_positions"].shape[0]),
            "identityDim": int(identity_basis.shape[0]),
            "expressionDim": int(expression_basis.shape[0]),
            "identityNames": identity_names,
            "expressionNames": expression_names,
            "jointNames": joint_names,
            "componentNames": component_names,
            "materialNames": MATERIAL_NAMES,
            "regionNames": [re.sub(r"_region$", "", name) for name in region_vertex_group_names],
            "identityGroups": parameter_groups(identity_names),
            "expressionGroups": parameter_groups(expression_names),
            "bboxMin": [float(value) for value in template.min(axis=0)],
            "bboxMax": [float(value) for value in template.max(axis=0)],
            "quantization": {"method": "symmetric-int8-per-component", **quantization},
            "hasPoseCorrectives": False,
        }

        writer = ContainerWriter()
        writer.add("template", template)
        writer.add("triangles", triangles_i32.astype(np.uint16))
        writer.add("quads", quads_i32.astype(np.uint16))
        writer.add("template_joints", np.asarray(data["template_joint_positions"], dtype=np.float32))
        writer.add("joint_parents", np.asarray(data["joint_parent_indices"], dtype=np.int32))
        writer.add("skinning_weights", np.asarray(data["skinning_weights"], dtype=np.float32))
        writer.add("joint_identity_basis", np.asarray(data["joint_identity_basis"], dtype=np.float32))
        writer.add("identity_basis", identity_q)
        writer.add("identity_scales", identity_scales)
        writer.add("expression_basis", expression_q)
        writer.add("expression_scales", expression_scales)
        writer.add("component_id", component_id)
        writer.add("material_id", material_id)
        writer.add("region_id", region_id)
        writer.add("landmark_indices", landmark_indices)
        writer.add("landmark_weights", landmark_weights)
        writer.write(out_path, meta)

    return {
        "outputSizeBytes": out_path.stat().st_size,
        "outputSha256": sha256_file(out_path),
        "sourceCommit": source_commit,
        "sourceModelSha256": source_sha256,
        "quantization": quantization,
    }


def parse_args() -> argparse.Namespace:
    root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=root / "models" / "GNM" / "gnm_head.npz")
    parser.add_argument(
        "--landmarks",
        type=Path,
        default=Path(__file__).resolve().parent / "data" / "head_sparse_68.txt",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parent / "public" / "assets" / "gnm_head_web.bin",
    )
    parser.add_argument("--source-commit", default=OFFICIAL_SOURCE_COMMIT)
    parser.add_argument("--expected-sha256", default=OFFICIAL_MODEL_SHA256)
    parser.add_argument("--expected-size", type=int, default=OFFICIAL_MODEL_SIZE)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    report = export_model(
        model_path=args.model,
        landmarks_path=args.landmarks,
        out_path=args.out,
        source_commit=args.source_commit,
        expected_sha256=args.expected_sha256,
        expected_size=args.expected_size,
        strict_official_schema=True,
    )
    print(json.dumps(report, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()

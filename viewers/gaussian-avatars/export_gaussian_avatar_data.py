#!/usr/bin/env python3
"""Export GaussianAvatars assets into a browser-friendly JSON payload."""

from __future__ import annotations

import argparse
import json
import math
import pickle
import sys
import types
from pathlib import Path
from typing import Any

import numpy as np


PLY_TYPES = {
    "char": "i1",
    "uchar": "u1",
    "short": "<i2",
    "ushort": "<u2",
    "int": "<i4",
    "uint": "<u4",
    "float": "<f4",
    "double": "<f8",
}

SH_C0 = 0.28209479177387814
LIP_OUTSIDE_RING_UPPER = np.asarray(
    [1713, 1715, 1716, 1735, 1696, 1694, 1657, 3543, 2774, 2811, 2813, 2850, 2833, 2832, 2830],
    dtype=np.int32,
)
LIP_OUTSIDE_RING_LOWER = np.asarray(
    [1576, 1577, 1773, 1774, 1795, 1802, 1865, 3503, 2948, 2905, 2898, 2881, 2880, 2713, 2712],
    dtype=np.int32,
)


def sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-x))


def rounded(values: np.ndarray, decimals: int = 6) -> list[float]:
    return np.round(values.astype(np.float32), decimals).reshape(-1).tolist()


def safe_source_path(path: Path | None) -> str | None:
    if path is None:
        return None
    if not path.is_absolute():
        return path.as_posix()
    try:
        return path.resolve().relative_to(Path.cwd().resolve()).as_posix()
    except ValueError:
        return path.name


def parse_ply_vertices(path: Path) -> tuple[np.ndarray, list[tuple[str, str]]]:
    """Read a binary little-endian PLY vertex table into a structured array."""

    with path.open("rb") as f:
        header_lines: list[str] = []
        while True:
            line = f.readline()
            if not line:
                raise ValueError(f"Invalid PLY header in {path}")
            text = line.decode("ascii").strip()
            header_lines.append(text)
            if text == "end_header":
                break
        data_offset = f.tell()

    if "format binary_little_endian 1.0" not in header_lines:
        raise ValueError("Only binary_little_endian PLY files are supported.")

    vertex_count = None
    properties: list[tuple[str, str]] = []
    in_vertex = False
    for line in header_lines:
        parts = line.split()
        if len(parts) >= 3 and parts[0] == "element":
            in_vertex = parts[1] == "vertex"
            if in_vertex:
                vertex_count = int(parts[2])
        elif in_vertex and len(parts) == 3 and parts[0] == "property":
            prop_type, prop_name = parts[1], parts[2]
            if prop_type not in PLY_TYPES:
                raise ValueError(f"Unsupported PLY property type: {prop_type}")
            properties.append((prop_name, PLY_TYPES[prop_type]))

    if vertex_count is None:
        raise ValueError("PLY file does not define a vertex element.")

    dtype = np.dtype(properties)
    with path.open("rb") as f:
        f.seek(data_offset)
        vertices = np.fromfile(f, dtype=dtype, count=vertex_count)

    if len(vertices) != vertex_count:
        raise ValueError(f"Expected {vertex_count} vertices, got {len(vertices)}")
    return vertices, properties


def install_chumpy_stub() -> None:
    """Allow loading legacy FLAME pickles without installing chumpy."""

    if "chumpy.ch" in sys.modules:
        return

    class Ch:
        def __setstate__(self, state):
            self.__dict__.update(state)

        @property
        def r(self):
            return self.__dict__.get("x")

    chumpy = types.ModuleType("chumpy")
    ch = types.ModuleType("chumpy.ch")
    ch.Ch = Ch
    chumpy.ch = ch
    sys.modules["chumpy"] = chumpy
    sys.modules["chumpy.ch"] = ch


def dense_array(value: Any, dtype: np.dtype | type | None = np.float32) -> np.ndarray:
    value = getattr(value, "r", value)
    if hasattr(value, "todense"):
        value = value.todense()
    array = np.asarray(value)
    return array.astype(dtype) if dtype is not None else array


def strip_faces(row_a: np.ndarray, row_b: np.ndarray, pattern: str) -> np.ndarray:
    faces: list[list[int]] = []
    for idx in range(row_a.shape[0] - 1):
        a0, a1 = int(row_a[idx]), int(row_a[idx + 1])
        b0, b1 = int(row_b[idx]), int(row_b[idx + 1])
        if pattern == "upper_front":
            faces.extend([[a0, b1, b0], [a0, a1, b1]])
        elif pattern == "upper_back":
            faces.extend([[a0, b0, b1], [a0, b1, a1]])
        elif pattern == "lower_front":
            faces.extend([[a0, a1, b0], [a1, b1, b0]])
        else:
            raise ValueError(f"Unknown teeth face pattern: {pattern}")
    return np.asarray(faces, dtype=np.int32)


def add_teeth_to_flame(flame: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    """Mirror GaussianAvatars' FlameHead.add_teeth geometry in numpy."""

    v_template = flame["v_template"]
    shapedirs = flame["shapedirs"]
    num_verts_orig = v_template.shape[0]
    v_lip_upper = v_template[LIP_OUTSIDE_RING_UPPER]
    v_lip_lower = v_template[LIP_OUTSIDE_RING_LOWER]

    mean_dist = float(np.linalg.norm(v_lip_upper - v_lip_lower, axis=1, keepdims=True).mean())
    v_teeth_middle = (v_lip_upper + v_lip_lower) * 0.5
    v_teeth_middle[:, 1] = v_teeth_middle[:, 1].mean()
    v_teeth_middle[:, 2] -= mean_dist * 1.5

    y_step = np.asarray([[0.0, mean_dist, 0.0]], dtype=np.float32)
    z_step = np.asarray([[0.0, 0.0, mean_dist]], dtype=np.float32)
    v_teeth_upper_edge = v_teeth_middle + y_step * 0.1
    v_teeth_upper_root = v_teeth_upper_edge + y_step * 2.0
    v_teeth_lower_edge = v_teeth_middle - y_step * 0.1 - z_step * 0.4
    v_teeth_lower_root = v_teeth_lower_edge - y_step * 2.0

    thickness = mean_dist
    v_teeth_upper_root_back = v_teeth_upper_root.copy()
    v_teeth_upper_edge_back = v_teeth_upper_edge.copy()
    v_teeth_lower_root_back = v_teeth_lower_root.copy()
    v_teeth_lower_edge_back = v_teeth_lower_edge.copy()
    for teeth in [
        v_teeth_upper_root_back,
        v_teeth_upper_edge_back,
        v_teeth_lower_root_back,
        v_teeth_lower_edge_back,
    ]:
        teeth[:, 2] -= thickness

    v_teeth = np.concatenate(
        [
            v_teeth_upper_root,
            v_teeth_lower_root,
            v_teeth_upper_edge,
            v_teeth_lower_edge,
            v_teeth_upper_root_back,
            v_teeth_upper_edge_back,
            v_teeth_lower_root_back,
            v_teeth_lower_edge_back,
        ],
        axis=0,
    ).astype(np.float32)
    num_verts_teeth = v_teeth.shape[0]

    rows = [np.arange(offset, offset + 15, dtype=np.int32) for offset in range(0, 120, 15)]
    upper_local = np.concatenate(
        [
            strip_faces(rows[0], rows[2], "upper_front"),
            strip_faces(rows[4], rows[5], "upper_back"),
            strip_faces(rows[5], rows[2], "upper_back"),
        ],
        axis=0,
    )
    lower_local = np.concatenate(
        [
            strip_faces(rows[3], rows[1], "lower_front"),
            strip_faces(rows[6], rows[7], "upper_front"),
            strip_faces(rows[7], rows[3], "lower_front"),
        ],
        axis=0,
    )
    faces = np.concatenate([flame["faces"], upper_local + num_verts_orig, lower_local + num_verts_orig], axis=0)

    teeth_shapedirs = np.zeros((num_verts_teeth, shapedirs.shape[1], shapedirs.shape[2]), dtype=np.float32)
    shape_dims = min(300, shapedirs.shape[2])
    shape_dirs_mean = (shapedirs[LIP_OUTSIDE_RING_UPPER, :, :shape_dims] + shapedirs[LIP_OUTSIDE_RING_LOWER, :, :shape_dims]) * 0.5
    teeth_shapedirs[:, :, :shape_dims] = np.tile(shape_dirs_mean, (8, 1, 1))

    posedirs = flame["posedirs"].reshape(flame["posedirs"].shape[0], num_verts_orig, 3)
    posedirs = np.concatenate(
        [posedirs, np.zeros((posedirs.shape[0], num_verts_teeth, 3), dtype=np.float32)],
        axis=1,
    ).reshape(flame["posedirs"].shape[0], (num_verts_orig + num_verts_teeth) * 3)

    j_regressor = np.concatenate(
        [flame["j_regressor"], np.zeros((flame["j_regressor"].shape[0], num_verts_teeth), dtype=np.float32)],
        axis=1,
    )
    weights = np.concatenate(
        [flame["lbs_weights"], np.zeros((num_verts_teeth, flame["lbs_weights"].shape[1]), dtype=np.float32)],
        axis=0,
    )
    upper_ids = np.concatenate([rows[0], rows[2], rows[4], rows[5]]) + num_verts_orig
    lower_ids = np.concatenate([rows[1], rows[3], rows[6], rows[7]]) + num_verts_orig
    weights[upper_ids, 1] = 1.0
    weights[lower_ids, 2] = 1.0

    return {
        **flame,
        "v_template": np.concatenate([v_template, v_teeth], axis=0),
        "shapedirs": np.concatenate([shapedirs, teeth_shapedirs], axis=0),
        "posedirs": posedirs.astype(np.float32),
        "j_regressor": j_regressor.astype(np.float32),
        "lbs_weights": weights.astype(np.float32),
        "faces": faces.astype(np.int32),
    }


def load_flame_model(path: Path) -> dict[str, np.ndarray]:
    install_chumpy_stub()
    with path.open("rb") as f:
        model = pickle.load(f, encoding="latin1")

    posedirs = np.reshape(model["posedirs"], [-1, model["posedirs"].shape[-1]]).T
    parents = dense_array(model["kintree_table"], np.int32)[0]
    parents[0] = -1

    flame = {
        "v_template": dense_array(model["v_template"], np.float32),
        "shapedirs": dense_array(model["shapedirs"], np.float32),
        "posedirs": dense_array(posedirs, np.float32),
        "j_regressor": dense_array(model["J_regressor"], np.float32),
        "parents": parents.astype(np.int32),
        "lbs_weights": dense_array(model["weights"], np.float32),
        "faces": dense_array(model["f"], np.int32),
    }
    return add_teeth_to_flame(flame)


def require_fields(vertices: np.ndarray, names: list[str]) -> None:
    available = set(vertices.dtype.names or [])
    missing = [name for name in names if name not in available]
    if missing:
        raise ValueError(f"PLY file is missing required fields: {', '.join(missing)}")


def make_colors(vertices: np.ndarray) -> np.ndarray:
    # 3DGS stores RGB DC terms as SH coefficients. The usual preview color is
    # SH2RGB(dc) = dc * C0 + 0.5, clamped into display range.
    rgb = np.stack(
        [vertices["f_dc_0"], vertices["f_dc_1"], vertices["f_dc_2"]],
        axis=1,
    ).astype(np.float32)
    return np.clip(rgb * SH_C0 + 0.5, 0.0, 1.0)


def normalize(values: np.ndarray) -> np.ndarray:
    values = values.astype(np.float32)
    lo = float(np.min(values))
    hi = float(np.max(values))
    if math.isclose(lo, hi):
        return np.zeros_like(values, dtype=np.float32)
    return (values - lo) / (hi - lo)


def normalize_rows(values: np.ndarray, eps: float = 1e-8) -> np.ndarray:
    norms = np.linalg.norm(values, axis=-1, keepdims=True)
    return values / np.maximum(norms, eps)


def axis_angle_to_matrix(axis_angle: np.ndarray) -> np.ndarray:
    axis_angle = axis_angle.astype(np.float32).reshape(-1, 3)
    rotations = np.repeat(np.eye(3, dtype=np.float32)[None, :, :], axis_angle.shape[0], axis=0)
    theta = np.linalg.norm(axis_angle, axis=1)
    valid = theta > 1e-8
    if not np.any(valid):
        return rotations

    axis = axis_angle[valid] / theta[valid, None]
    x, y, z = axis[:, 0], axis[:, 1], axis[:, 2]
    zeros = np.zeros_like(x)
    k = np.stack(
        [
            zeros,
            -z,
            y,
            z,
            zeros,
            -x,
            -y,
            x,
            zeros,
        ],
        axis=1,
    ).reshape(-1, 3, 3)
    sin = np.sin(theta[valid])[:, None, None]
    cos = np.cos(theta[valid])[:, None, None]
    eye = np.eye(3, dtype=np.float32)[None, :, :]
    rotations[valid] = eye + sin * k + (1.0 - cos) * np.matmul(k, k)
    return rotations


def transform_mat(rotation: np.ndarray, translation: np.ndarray) -> np.ndarray:
    transforms = np.zeros((rotation.shape[0], 4, 4), dtype=np.float32)
    transforms[:, :3, :3] = rotation
    transforms[:, :3, 3] = translation
    transforms[:, 3, 3] = 1.0
    return transforms


def batch_rigid_transform(rot_mats: np.ndarray, joints: np.ndarray, parents: np.ndarray) -> np.ndarray:
    rel_joints = joints.copy()
    rel_joints[1:] -= joints[parents[1:]]

    transforms_mat = transform_mat(rot_mats, rel_joints)
    transform_chain = [transforms_mat[0]]
    for joint_idx in range(1, parents.shape[0]):
        transform_chain.append(transform_chain[int(parents[joint_idx])] @ transforms_mat[joint_idx])
    transforms = np.stack(transform_chain, axis=0)

    rotated_rest_joints = np.einsum("jmn,jn->jm", transforms[:, :3, :3], joints)
    rel_transforms = transforms.copy()
    rel_transforms[:, :3, 3] -= rotated_rest_joints
    return rel_transforms


def lbs_vertices(
    flame: dict[str, np.ndarray],
    flame_param: np.lib.npyio.NpzFile,
    timestep: int,
) -> np.ndarray:
    v_template = flame["v_template"]
    shapedirs = flame["shapedirs"]
    shape = flame_param["shape"].astype(np.float32).reshape(-1)
    expr = flame_param["expr"][timestep].astype(np.float32).reshape(-1)

    shape_dims = min(300, shape.shape[0], shapedirs.shape[-1])
    expr_start = 300
    expr_dims = min(expr.shape[0], max(0, shapedirs.shape[-1] - expr_start))
    betas = np.concatenate([shape[:shape_dims], expr[:expr_dims]], axis=0)
    shape_dirs = np.concatenate(
        [
            shapedirs[:, :, :shape_dims],
            shapedirs[:, :, expr_start : expr_start + expr_dims],
        ],
        axis=2,
    )
    v_shaped = v_template + np.einsum("l,mkl->mk", betas, shape_dirs)

    if "static_offset" in flame_param:
        static_offset = flame_param["static_offset"].astype(np.float32)
        v_shaped = v_shaped + static_offset[0, : v_shaped.shape[0]]

    full_pose = np.concatenate(
        [
            flame_param["rotation"][timestep],
            flame_param["neck_pose"][timestep],
            flame_param["jaw_pose"][timestep],
            flame_param["eyes_pose"][timestep],
        ],
        axis=0,
    ).astype(np.float32)

    rot_mats = axis_angle_to_matrix(full_pose.reshape(-1, 3))
    joints = flame["j_regressor"] @ v_shaped
    pose_feature = (rot_mats[1:] - np.eye(3, dtype=np.float32)).reshape(1, -1)
    pose_offsets = (pose_feature @ flame["posedirs"]).reshape(v_shaped.shape[0], 3)
    v_posed = v_shaped + pose_offsets

    transforms = batch_rigid_transform(rot_mats, joints, flame["parents"])
    weights = flame["lbs_weights"]
    blended = (weights @ transforms.reshape(transforms.shape[0], 16)).reshape(v_posed.shape[0], 4, 4)
    v_homo = np.concatenate([v_posed, np.ones((v_posed.shape[0], 1), dtype=np.float32)], axis=1)
    vertices = np.einsum("vij,vj->vi", blended, v_homo)[:, :3]

    if "translation" in flame_param:
        vertices = vertices + flame_param["translation"][timestep].astype(np.float32)[None, :]
    return vertices.astype(np.float32)


def compute_face_orientation(vertices: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    triangles = vertices[faces]
    centers = triangles.mean(axis=1).astype(np.float32)
    edge0 = triangles[:, 1] - triangles[:, 0]
    edge1 = triangles[:, 2] - triangles[:, 0]
    axis0 = normalize_rows(edge0)
    axis1 = normalize_rows(np.cross(axis0, edge1))
    axis2 = -normalize_rows(np.cross(axis1, axis0))
    orientation = np.stack([axis0, axis1, axis2], axis=-1).astype(np.float32)
    height = np.abs(np.sum(axis2 * edge1, axis=1))
    scale = ((np.linalg.norm(edge0, axis=1) + height) * 0.5).astype(np.float32)
    return centers, orientation, scale[:, None]


def flame_binding_transform(
    xyz_local: np.ndarray,
    binding: np.ndarray,
    flame_model_path: Path | None,
    flame_param_path: Path | None,
    timestep: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray | None, dict[str, Any], dict[str, Any] | None]:
    if flame_model_path is None or flame_param_path is None:
        identity = np.repeat(np.eye(3, dtype=np.float32)[None, :, :], xyz_local.shape[0], axis=0)
        return xyz_local, np.ones((xyz_local.shape[0], 1), dtype=np.float32), identity, None, {
            "mode": "raw_ply_local_coordinates",
            "warning": "No FLAME model/parameter pair was supplied, so positions are raw local Gaussian coordinates.",
        }, None
    if binding.size == 0:
        identity = np.repeat(np.eye(3, dtype=np.float32)[None, :, :], xyz_local.shape[0], axis=0)
        return xyz_local, np.ones((xyz_local.shape[0], 1), dtype=np.float32), identity, None, {
            "mode": "raw_unbound_coordinates",
            "warning": "PLY file has no binding_0 field.",
        }, None

    flame = load_flame_model(flame_model_path)
    flame_param = np.load(flame_param_path, allow_pickle=False)
    max_timestep = int(flame_param["expr"].shape[0] - 1)
    timestep = int(np.clip(timestep, 0, max_timestep))

    vertices = lbs_vertices(flame, flame_param, timestep)
    faces = flame["faces"]
    face_center, face_orien_mat, face_scaling = compute_face_orientation(vertices, faces)
    valid = (binding >= 0) & (binding < faces.shape[0])
    if not np.any(valid):
        raise ValueError("No Gaussian binding ids map to the loaded FLAME mesh faces.")

    mapped = np.einsum("nij,nj->ni", face_orien_mat[binding[valid]], xyz_local[valid])
    mapped = mapped * face_scaling[binding[valid]] + face_center[binding[valid]]
    meta = {
        "mode": "flame_face_binding_lbs",
        "timestep": timestep,
        "flame_vertices": int(vertices.shape[0]),
        "flame_faces": int(faces.shape[0]),
        "input_bound_faces": int(binding.max()) + 1,
        "mapped_points": int(np.count_nonzero(valid)),
        "dropped_unmapped_points": int(np.count_nonzero(~valid)),
        "note": "GaussianAvatars stores xyz and rotation in local FLAME-face coordinates; this export applies face orientation, scale, and center.",
    }
    surface_mesh = {
        "vertices": rounded(vertices),
        "faces": faces.reshape(-1).astype(int).tolist(),
    }
    return mapped.astype(np.float32), face_scaling[binding[valid]], face_orien_mat[binding[valid]], valid, meta, surface_mesh


def export_surface_motion(
    flame_model_path: Path | None,
    flame_param_path: Path | None,
    step: int,
) -> dict[str, Any] | None:
    if flame_model_path is None or flame_param_path is None or step <= 0:
        return None

    flame = load_flame_model(flame_model_path)
    flame_param = np.load(flame_param_path, allow_pickle=False)
    num_timesteps = int(flame_param["expr"].shape[0])
    timesteps = list(range(0, num_timesteps, step))
    if timesteps[-1] != num_timesteps - 1:
        timesteps.append(num_timesteps - 1)

    frames: list[float] = []
    vertex_count = 0
    for timestep in timesteps:
        vertices = lbs_vertices(flame, flame_param, timestep)
        vertex_count = int(vertices.shape[0])
        frames.extend(rounded(vertices, decimals=4))

    return {
        "mode": "official_flame_param_sequence",
        "note": "Precomputed FLAME mesh vertices from the same timestep sequence used by GaussianAvatars' select_mesh_by_timestep().",
        "step": int(step),
        "timesteps": [int(t) for t in timesteps],
        "vertex_count": vertex_count,
        "vertices": frames,
    }


def export_points(
    vertices: np.ndarray,
    max_points: int | None,
    flame_model_path: Path | None,
    flame_param_path: Path | None,
    timestep: int,
) -> dict[str, Any]:
    require_fields(
        vertices,
        [
            "x",
            "y",
            "z",
            "f_dc_0",
            "f_dc_1",
            "f_dc_2",
            "opacity",
            "scale_0",
            "scale_1",
            "scale_2",
            "rot_0",
            "rot_1",
            "rot_2",
            "rot_3",
        ],
    )

    total_points = len(vertices)
    if max_points is not None and total_points > max_points:
        opacity_rank = np.argsort(np.asarray(vertices["opacity"]))[::-1]
        keep = np.sort(opacity_rank[:max_points])
        vertices = vertices[keep]

    xyz_local = np.stack([vertices["x"], vertices["y"], vertices["z"]], axis=1).astype(np.float32)
    rgb = make_colors(vertices)
    opacity = sigmoid(np.asarray(vertices["opacity"], dtype=np.float32))
    scale = np.exp(
        np.stack([vertices["scale_0"], vertices["scale_1"], vertices["scale_2"]], axis=1).astype(np.float32)
    )
    scale_mean = scale.mean(axis=1)
    binding = None
    if "binding_0" in (vertices.dtype.names or []):
        binding = np.asarray(vertices["binding_0"], dtype=np.int32)
    else:
        binding = np.zeros(0, dtype=np.int32)

    xyz, face_scale, _face_orientation, valid, transform_meta, surface_mesh = flame_binding_transform(
        xyz_local,
        binding,
        flame_model_path,
        flame_param_path,
        timestep,
    )
    if valid is not None:
        xyz_local = xyz_local[valid]
        rgb = rgb[valid]
        opacity = opacity[valid]
        scale = scale[valid] * face_scale
        scale_mean = scale.mean(axis=1)
        binding = binding[valid]

    if binding.size:
        binding_count = (
            int(transform_meta["flame_faces"])
            if transform_meta.get("mode") == "flame_face_binding_lbs"
            else int(binding.max()) + 1
        )
        face_counts = np.bincount(binding, minlength=binding_count).astype(np.int32)
    else:
        binding_count = 0
        face_counts = np.zeros(0, dtype=np.int32)

    return {
        "total_points": int(total_points),
        "exported_points": int(xyz.shape[0]),
        "positions": rounded(xyz),
        "local_positions": rounded(xyz_local),
        "colors": rounded(rgb),
        "opacity_norm": rounded(normalize(opacity)),
        "scale_norm": rounded(normalize(scale_mean)),
        "binding": binding.reshape(-1).astype(int).tolist() if binding is not None else [],
        "binding_count": binding_count,
        "face_counts": face_counts.reshape(-1).astype(int).tolist(),
        "transform": transform_meta,
        "surface_mesh": surface_mesh,
        "bounds": {
            "min": rounded(xyz.min(axis=0)),
            "max": rounded(xyz.max(axis=0)),
        },
        "stats": {
            "opacity": {
                "min": float(np.min(opacity)),
                "mean": float(np.mean(opacity)),
                "max": float(np.max(opacity)),
            },
            "scale_mean": {
                "min": float(np.min(scale_mean)),
                "mean": float(np.mean(scale_mean)),
                "max": float(np.max(scale_mean)),
            },
        },
    }


def vector_norm_series(values: np.ndarray) -> list[float]:
    if values.ndim == 1:
        values = values[:, None]
    return rounded(np.linalg.norm(values.astype(np.float32), axis=1))


def export_motion(path: Path | None) -> dict[str, Any] | None:
    if path is None:
        return None
    data = np.load(path, allow_pickle=False)
    fields = {
        key: {
            "shape": list(data[key].shape),
            "dtype": str(data[key].dtype),
        }
        for key in data.files
    }

    out: dict[str, Any] = {"fields": fields}
    if "expr" in data:
        expr = data["expr"].astype(np.float32)
        out["timesteps"] = int(expr.shape[0])
        out["expr_norm"] = vector_norm_series(expr)
    if "rotation" in data:
        out["head_rotation_norm"] = vector_norm_series(data["rotation"])
        out["head_rotation"] = rounded(data["rotation"].astype(np.float32))
    if "neck_pose" in data:
        out["neck_norm"] = vector_norm_series(data["neck_pose"])
    if "jaw_pose" in data:
        out["jaw_norm"] = vector_norm_series(data["jaw_pose"])
        out["jaw_pose"] = rounded(data["jaw_pose"].astype(np.float32))
    if "eyes_pose" in data:
        out["eyes_norm"] = vector_norm_series(data["eyes_pose"])
    if "translation" in data:
        out["translation_norm"] = vector_norm_series(data["translation"])
        out["translation"] = rounded(data["translation"].astype(np.float32))
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--point-path",
        default="third_party/GaussianAvatars/media/306/point_cloud.ply",
        help="Path to a GaussianAvatars point_cloud.ply file.",
    )
    parser.add_argument(
        "--flame-param",
        default="third_party/GaussianAvatars/media/306/flame_param.npz",
        help="Path to a GaussianAvatars flame_param.npz file.",
    )
    parser.add_argument(
        "--flame-model",
        default="models/FLAME2023/flame2023.pkl",
        help="Path to the licensed FLAME2023 .pkl model used for face-binding transforms.",
    )
    parser.add_argument(
        "--timestep",
        type=int,
        default=0,
        help="Motion timestep used to place bound Gaussians into avatar space.",
    )
    parser.add_argument(
        "--raw-local",
        action="store_true",
        help="Export raw local PLY xyz coordinates without FLAME face-binding transforms.",
    )
    parser.add_argument(
        "--out",
        default="viewers/gaussian-avatars/public/gaussian_avatar_data.json",
        help="Output JSON path.",
    )
    parser.add_argument(
        "--max-points",
        type=int,
        default=None,
        help="Optionally keep only the highest-opacity N Gaussians.",
    )
    parser.add_argument(
        "--surface-motion-step",
        type=int,
        default=12,
        help="Export every Nth official FLAME mesh timestep for browser motion preview. Use 0 to disable.",
    )
    args = parser.parse_args()

    point_path = Path(args.point_path)
    flame_param_path = Path(args.flame_param) if args.flame_param else None
    flame_model_path = None if args.raw_local else Path(args.flame_model)
    if not point_path.exists():
        raise SystemExit(f"Point cloud not found: {point_path}")
    if flame_param_path is not None and not flame_param_path.exists():
        raise SystemExit(f"FLAME parameter file not found: {flame_param_path}")
    if flame_model_path is not None and not flame_model_path.exists():
        raise SystemExit(f"FLAME model not found: {flame_model_path}")

    vertices, properties = parse_ply_vertices(point_path)
    points = export_points(vertices, args.max_points, flame_model_path, flame_param_path, args.timestep)
    surface_mesh = points.pop("surface_mesh", None)
    motion = export_motion(flame_param_path)
    surface_motion = export_surface_motion(flame_model_path, flame_param_path, args.surface_motion_step)

    payload = {
        "source": {
            "point_path": safe_source_path(point_path),
            "flame_param": safe_source_path(flame_param_path),
            "flame_model": safe_source_path(flame_model_path),
            "note": "Browser payload for visual inspection of GaussianAvatars assets.",
        },
        "ply": {
            "properties": [name for name, _ in properties],
        },
        "points": points,
        "surface_mesh": surface_mesh,
        "surface_motion": surface_motion,
        "motion": motion,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    size_mb = out_path.stat().st_size / 1024 / 1024
    print(
        f"wrote {out_path} ({size_mb:.2f} MB, "
        f"{points['exported_points']}/{points['total_points']} points)"
    )


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Export SMPL-X/SUPR/MANO-style payloads for the browser viewer.

The browser viewer reads plain JSON. This script can either convert a locally
downloaded official model file, or generate a small synthetic study payload so
the UI can be explored before the licensed model files are available.
"""

from __future__ import annotations

import argparse
import json
import math
import pickle
import sys
import types
from pathlib import Path
from typing import Any


def install_chumpy_stub() -> None:
    class Ch:
        def __setstate__(self, state):
            self.__dict__.update(state)

        @property
        def r(self):
            return self.__dict__.get("x")

    class Select(Ch):
        @property
        def r(self):
            import numpy as np

            source = getattr(self.__dict__.get("a"), "r", self.__dict__.get("a"))
            idxs = np.asarray(self.__dict__.get("idxs"), dtype=np.int64)
            preferred_shape = self.__dict__.get("preferred_shape")
            selected = np.asarray(source).reshape(-1)[idxs]
            return selected.reshape(preferred_shape) if preferred_shape else selected

    chumpy = types.ModuleType("chumpy")
    ch = types.ModuleType("chumpy.ch")
    reordering = types.ModuleType("chumpy.reordering")
    ch.Ch = Ch
    reordering.Select = Select
    chumpy.ch = ch
    chumpy.reordering = reordering
    sys.modules["chumpy"] = chumpy
    sys.modules["chumpy.ch"] = ch
    sys.modules["chumpy.reordering"] = reordering


def to_array(value):
    import numpy as np

    raw = getattr(value, "r", None)
    if raw is None:
        raw = getattr(value, "x", value)
    if hasattr(raw, "todense"):
        raw = raw.todense()
    return np.asarray(raw)


def to_list(array, decimals: int | None = 6):
    import numpy as np

    arr = np.asarray(array)
    if decimals is not None and arr.dtype.kind == "f":
        arr = np.round(arr.astype(np.float32), decimals)
    return arr.reshape(-1).tolist()


def safe_source_path(path: Path | None) -> str | None:
    if path is None:
        return None
    if not path.is_absolute():
        return path.as_posix()
    try:
        return path.resolve().relative_to(Path.cwd().resolve()).as_posix()
    except ValueError:
        return path.name


SMPL_NAMES = [
    "pelvis",
    "left_hip",
    "right_hip",
    "spine1",
    "left_knee",
    "right_knee",
    "spine2",
    "left_ankle",
    "right_ankle",
    "spine3",
    "left_foot",
    "right_foot",
    "neck",
    "left_collar",
    "right_collar",
    "head",
    "left_shoulder",
    "right_shoulder",
    "left_elbow",
    "right_elbow",
    "left_wrist",
    "right_wrist",
    "left_hand",
    "right_hand",
]

MANO_NAMES = [
    "wrist",
    "index1",
    "index2",
    "index3",
    "middle1",
    "middle2",
    "middle3",
    "pinky1",
    "pinky2",
    "pinky3",
    "ring1",
    "ring2",
    "ring3",
    "thumb1",
    "thumb2",
    "thumb3",
]

SMPLX_EXTRA_NAMES = [
    "jaw",
    "left_eye",
    "right_eye",
    "left_index1",
    "left_index2",
    "left_index3",
    "left_middle1",
    "left_middle2",
    "left_middle3",
    "left_pinky1",
    "left_pinky2",
    "left_pinky3",
    "left_ring1",
    "left_ring2",
    "left_ring3",
    "left_thumb1",
    "left_thumb2",
    "left_thumb3",
    "right_index1",
    "right_index2",
    "right_index3",
    "right_middle1",
    "right_middle2",
    "right_middle3",
    "right_pinky1",
    "right_pinky2",
    "right_pinky3",
    "right_ring1",
    "right_ring2",
    "right_ring3",
    "right_thumb1",
    "right_thumb2",
    "right_thumb3",
]

SUPR_EXTRA_NAMES = [
    "left_toe1_base",
    "left_toe1_tip",
    "left_toe2_base",
    "left_toe2_tip",
    "left_toe3_base",
    "left_toe3_tip",
    "left_toe4_base",
    "left_toe4_tip",
    "left_toe5_base",
    "left_toe5_tip",
    "right_toe1_base",
    "right_toe1_tip",
    "right_toe2_base",
    "right_toe2_tip",
    "right_toe3_base",
    "right_toe3_tip",
    "right_toe4_base",
    "right_toe4_tip",
    "right_toe5_base",
    "right_toe5_tip",
]

SMPLX_MODEL_NAMES = SMPL_NAMES[:22] + SMPLX_EXTRA_NAMES


def axis_controls(joint_names: list[str], name: str, label: str, limit: float = 0.9) -> list[dict[str, Any]]:
    if name not in joint_names:
        return []
    j = joint_names.index(name)
    return [
        {"id": f"{name}_x", "label": f"{label} x", "joint": j, "axis": "x", "min": -limit, "max": limit, "step": 0.01},
        {"id": f"{name}_y", "label": f"{label} y", "joint": j, "axis": "y", "min": -limit, "max": limit, "step": 0.01},
        {"id": f"{name}_z", "label": f"{label} z", "joint": j, "axis": "z", "min": -limit, "max": limit, "step": 0.01},
    ]


def translation_controls() -> list[dict[str, Any]]:
    return [
        {"id": "trans_x", "label": "trans x", "type": "translation", "axis": "x", "min": -0.5, "max": 0.5, "step": 0.005},
        {"id": "trans_y", "label": "trans y", "type": "translation", "axis": "y", "min": -0.5, "max": 0.5, "step": 0.005},
        {"id": "trans_z", "label": "trans z", "type": "translation", "axis": "z", "min": -0.5, "max": 0.5, "step": 0.005},
    ]


def build_body_controls(joint_names: list[str], include_face: bool, include_hands: bool, include_feet: bool = False) -> list[dict[str, Any]]:
    root = axis_controls(joint_names, "pelvis", "root", 0.8) + translation_controls()
    torso = []
    for name, label in [("spine1", "spine 1"), ("spine2", "spine 2"), ("spine3", "spine 3"), ("neck", "neck"), ("head", "head")]:
        torso += axis_controls(joint_names, name, label, 0.8)
    limbs = []
    for name, label in [
        ("left_shoulder", "L shoulder"),
        ("left_elbow", "L elbow"),
        ("left_wrist", "L wrist"),
        ("right_shoulder", "R shoulder"),
        ("right_elbow", "R elbow"),
        ("right_wrist", "R wrist"),
        ("left_hip", "L hip"),
        ("left_knee", "L knee"),
        ("left_ankle", "L ankle"),
        ("right_hip", "R hip"),
        ("right_knee", "R knee"),
        ("right_ankle", "R ankle"),
    ]:
        limbs += axis_controls(joint_names, name, label, 1.1)
    groups = [
        {"name": "Root", "open": True, "controls": root},
        {"name": "Torso And Head", "open": True, "controls": torso},
        {"name": "Arms And Legs", "open": False, "controls": limbs},
    ]
    if include_face:
        face = []
        for name, label in [("jaw", "jaw"), ("left_eye", "eye L"), ("right_eye", "eye R")]:
            face += axis_controls(joint_names, name, label, 0.7)
        if face:
            groups.append({"name": "Face Extras", "open": False, "controls": face})
    if include_hands:
        left = []
        right = []
        for suffix in ["thumb1", "thumb2", "index1", "index2", "middle1", "middle2", "ring1", "ring2", "pinky1", "pinky2"]:
            left += axis_controls(joint_names, f"left_{suffix}", f"L {suffix}", 1.1)
            right += axis_controls(joint_names, f"right_{suffix}", f"R {suffix}", 1.1)
        if left:
            groups.append({"name": "Left Hand", "open": False, "controls": left})
        if right:
            groups.append({"name": "Right Hand", "open": False, "controls": right})
    if include_feet:
        left = []
        right = []
        for toe in range(1, 6):
            left += axis_controls(joint_names, f"left_toe{toe}_base", f"L toe {toe} base", 0.8)
            left += axis_controls(joint_names, f"left_toe{toe}_tip", f"L toe {toe} tip", 0.8)
            right += axis_controls(joint_names, f"right_toe{toe}_base", f"R toe {toe} base", 0.8)
            right += axis_controls(joint_names, f"right_toe{toe}_tip", f"R toe {toe} tip", 0.8)
        if left:
            groups.append({"name": "Left Foot Toes", "open": False, "controls": left})
        if right:
            groups.append({"name": "Right Foot Toes", "open": False, "controls": right})
    return groups


def build_hand_controls(joint_names: list[str]) -> list[dict[str, Any]]:
    groups = [{"name": "Wrist", "open": True, "controls": axis_controls(joint_names, "wrist", "wrist", 0.9) + translation_controls()}]
    for finger in ["thumb", "index", "middle", "ring", "pinky"]:
        controls = []
        for joint in ["1", "2", "3"]:
            controls += axis_controls(joint_names, f"{finger}{joint}", f"{finger} {joint}", 1.2)
        groups.append({"name": finger.capitalize(), "open": finger in {"thumb", "index"}, "controls": controls})
    return groups


class DemoMeshBuilder:
    def __init__(self, joint_count: int):
        self.vertices: list[list[float]] = []
        self.faces: list[list[int]] = []
        self.regions: dict[str, list[int]] = {}
        self.lbs: list[dict[int, float]] = []
        self.pose: list[dict[int, float]] = []
        self.joint_count = joint_count

    def add_vertex(self, xyz, region: str, lbs: dict[int, float], pose: dict[int, float]) -> int:
        idx = len(self.vertices)
        self.vertices.append([float(xyz[0]), float(xyz[1]), float(xyz[2])])
        self.regions.setdefault(region, []).append(idx)
        self.lbs.append(lbs)
        self.pose.append(pose)
        return idx

    def add_ellipsoid(self, center, radii, region: str, joint: int, pose_joints: list[int], lat=8, lon=14) -> None:
        start = len(self.vertices)
        for i in range(lat + 1):
            theta = math.pi * i / lat
            y = math.cos(theta)
            ring = math.sin(theta)
            for j in range(lon):
                phi = 2 * math.pi * j / lon
                x = math.cos(phi) * ring
                z = math.sin(phi) * ring
                self.add_vertex(
                    [center[0] + radii[0] * x, center[1] + radii[1] * y, center[2] + radii[2] * z],
                    region,
                    {joint: 1.0},
                    {p: 1.0 for p in pose_joints},
                )
        for i in range(lat):
            for j in range(lon):
                a = start + i * lon + j
                b = start + i * lon + (j + 1) % lon
                c = start + (i + 1) * lon + j
                d = start + (i + 1) * lon + (j + 1) % lon
                self.faces.append([a, c, b])
                self.faces.append([b, c, d])

    def add_tube(self, a, b, radius_a: float, radius_b: float, region: str, joint: int, pose_joints: list[int], rings=6, seg=12) -> None:
        import numpy as np

        a_np = np.asarray(a, dtype=np.float32)
        b_np = np.asarray(b, dtype=np.float32)
        axis = b_np - a_np
        axis = axis / max(float(np.linalg.norm(axis)), 1e-6)
        ref = np.array([0, 0, 1], dtype=np.float32)
        if abs(float(np.dot(axis, ref))) > 0.92:
            ref = np.array([1, 0, 0], dtype=np.float32)
        u = np.cross(axis, ref)
        u = u / max(float(np.linalg.norm(u)), 1e-6)
        v = np.cross(axis, u)
        start = len(self.vertices)
        for i in range(rings + 1):
            t = i / rings
            center = a_np * (1 - t) + b_np * t
            radius = radius_a * (1 - t) + radius_b * t
            for j in range(seg):
                phi = 2 * math.pi * j / seg
                p = center + radius * (math.cos(phi) * u + math.sin(phi) * v)
                self.add_vertex(p, region, {joint: 1.0}, {pidx: 1.0 for pidx in pose_joints})
        for i in range(rings):
            for j in range(seg):
                a0 = start + i * seg + j
                b0 = start + i * seg + (j + 1) % seg
                c0 = start + (i + 1) * seg + j
                d0 = start + (i + 1) * seg + (j + 1) % seg
                self.faces.append([a0, c0, b0])
                self.faces.append([b0, c0, d0])

    def dense_weights(self, source: list[dict[int, float]]):
        import numpy as np

        out = np.zeros((len(self.vertices), self.joint_count), dtype=np.float32)
        for i, weights in enumerate(source):
            for joint, value in weights.items():
                if 0 <= joint < self.joint_count:
                    out[i, joint] = value
        return out


def make_body_demo(kind: str, shape_dims: int, expr_dims: int) -> dict[str, Any]:
    import numpy as np

    joint_names = SMPL_NAMES.copy()
    parents = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 12, 12, 13, 14, 16, 17, 18, 19, 20, 21]
    if kind == "smplx":
        joint_names += SMPLX_EXTRA_NAMES
        parents += [15, 15, 15]
        for wrist in [20, 21]:
            for _finger in range(5):
                first = len(parents)
                parents += [wrist, first, first + 1]
    j = {name: i for i, name in enumerate(joint_names)}
    joint_overrides: dict[str, list[float]] = {}
    builder = DemoMeshBuilder(len(joint_names))
    builder.add_ellipsoid([0, 0.43, 0], [0.25, 0.48, 0.13], "torso", j["spine2"], [j["pelvis"], j["spine1"], j["spine2"], j["spine3"]])
    builder.add_ellipsoid([0, -0.05, 0], [0.27, 0.15, 0.14], "pelvis", j["pelvis"], [j["pelvis"]])
    builder.add_tube([0, 0.9, 0], [0, 1.06, 0], 0.06, 0.055, "neck", j["neck"], [j["neck"]])
    builder.add_ellipsoid([0, 1.25, 0], [0.135, 0.18, 0.12], "head", j["head"], [j["neck"], j["head"]])
    if kind == "smplx":
        joint_overrides.update(
            {
                "jaw": [0.0, 1.16, 0.095],
                "left_eye": [0.045, 1.29, 0.105],
                "right_eye": [-0.045, 1.29, 0.105],
            }
        )
        builder.add_ellipsoid([0.0, 1.14, 0.105], [0.06, 0.035, 0.018], "head", j["jaw"], [j["jaw"]], lat=5, lon=10)
    for side, sx in [("left", 1), ("right", -1)]:
        shoulder = [0.28 * sx, 0.86, 0]
        elbow = [0.55 * sx, 0.48, 0.02]
        wrist = [0.66 * sx, 0.12, 0.01]
        hand = [0.69 * sx, -0.02, 0.02]
        builder.add_tube(shoulder, elbow, 0.05, 0.043, f"{side}_upper_arm", j[f"{side}_shoulder"], [j[f"{side}_shoulder"]])
        builder.add_tube(elbow, wrist, 0.043, 0.032, f"{side}_forearm", j[f"{side}_elbow"], [j[f"{side}_shoulder"], j[f"{side}_elbow"]])
        builder.add_ellipsoid(hand, [0.048, 0.08, 0.035], f"{side}_hand", j[f"{side}_wrist"], [j[f"{side}_shoulder"], j[f"{side}_elbow"], j[f"{side}_wrist"]])
        if kind == "smplx":
            finger_specs = {
                "index": ([hand[0] + 0.018 * sx, hand[1] - 0.055, hand[2] + 0.018], [hand[0] + 0.024 * sx, hand[1] - 0.13, hand[2] + 0.02], [hand[0] + 0.028 * sx, hand[1] - 0.195, hand[2] + 0.018], [hand[0] + 0.030 * sx, hand[1] - 0.245, hand[2] + 0.014]),
                "middle": ([hand[0], hand[1] - 0.06, hand[2] + 0.02], [hand[0], hand[1] - 0.145, hand[2] + 0.02], [hand[0], hand[1] - 0.22, hand[2] + 0.018], [hand[0], hand[1] - 0.275, hand[2] + 0.014]),
                "pinky": ([hand[0] - 0.026 * sx, hand[1] - 0.045, hand[2] + 0.014], [hand[0] - 0.032 * sx, hand[1] - 0.105, hand[2] + 0.015], [hand[0] - 0.036 * sx, hand[1] - 0.155, hand[2] + 0.012], [hand[0] - 0.038 * sx, hand[1] - 0.195, hand[2] + 0.008]),
                "ring": ([hand[0] - 0.010 * sx, hand[1] - 0.055, hand[2] + 0.018], [hand[0] - 0.012 * sx, hand[1] - 0.128, hand[2] + 0.018], [hand[0] - 0.014 * sx, hand[1] - 0.19, hand[2] + 0.014], [hand[0] - 0.016 * sx, hand[1] - 0.238, hand[2] + 0.010]),
                "thumb": ([hand[0] + 0.044 * sx, hand[1] - 0.01, hand[2] + 0.018], [hand[0] + 0.095 * sx, hand[1] - 0.038, hand[2] + 0.030], [hand[0] + 0.138 * sx, hand[1] - 0.070, hand[2] + 0.032], [hand[0] + 0.172 * sx, hand[1] - 0.100, hand[2] + 0.028]),
            }
            for finger, pts in finger_specs.items():
                chain = [j[f"{side}_{finger}1"], j[f"{side}_{finger}2"], j[f"{side}_{finger}3"]]
                for seg_idx in range(3):
                    start = pts[seg_idx]
                    end = pts[seg_idx + 1]
                    joint_overrides[f"{side}_{finger}{seg_idx + 1}"] = list(start)
                    builder.add_tube(
                        start,
                        end,
                        0.018 - seg_idx * 0.002,
                        0.015 - seg_idx * 0.002,
                        finger,
                        chain[seg_idx],
                        [j[f"{side}_wrist"]] + chain[: seg_idx + 1],
                        rings=4,
                        seg=10,
                    )
                builder.add_ellipsoid(pts[-1], [0.012, 0.014, 0.010], finger, chain[-1], [j[f"{side}_wrist"]] + chain)
        hip = [0.13 * sx, -0.12, 0]
        knee = [0.16 * sx, -0.65, 0.03]
        ankle = [0.16 * sx, -1.13, 0.02]
        foot = [0.16 * sx, -1.25, 0.12]
        builder.add_tube(hip, knee, 0.075, 0.055, f"{side}_thigh", j[f"{side}_hip"], [j[f"{side}_hip"]])
        builder.add_tube(knee, ankle, 0.052, 0.036, f"{side}_shin", j[f"{side}_knee"], [j[f"{side}_hip"], j[f"{side}_knee"]])
        builder.add_ellipsoid(foot, [0.06, 0.035, 0.13], f"{side}_foot", j[f"{side}_ankle"], [j[f"{side}_hip"], j[f"{side}_knee"], j[f"{side}_ankle"]])
    vertices = np.asarray(builder.vertices, dtype=np.float32)
    faces = np.asarray(builder.faces, dtype=np.int32)
    basis = np.zeros((vertices.shape[0], 3, shape_dims), dtype=np.float32)
    for i, (x, y, z) in enumerate(vertices):
        vals = [
            [0, 0.10 * y, 0],
            [0.10 * x, 0, 0],
            [0, 0, 0.12 * z],
            [0.08 * x * (y > 0.65), 0, 0],
            [0, -0.10 * abs(y) * (y < -0.1), 0],
            [0.05 * x * (abs(x) > 0.35), 0, 0],
            [0, 0.08 * (y > 1.05), 0],
            [0.08 * x * (-0.15 < y < 0.35), 0, 0],
            [0, 0, 0.06 * (abs(x) > 0.55)],
            [0, 0.06 * math.sin(6 * x), 0],
        ]
        for b, vec in enumerate(vals[:shape_dims]):
            basis[i, :, b] = vec
    expr = np.zeros((vertices.shape[0], 3, expr_dims), dtype=np.float32)
    if expr_dims:
        for i, (x, y, z) in enumerate(vertices):
            head = y > 1.08
            vals = [
                [0.025 * math.copysign(1, x) * head, 0, 0],
                [0, -0.025 * head, 0.01 * head],
                [0, 0.018 * head, 0],
                [0, 0, 0.02 * head],
                [0.015 * math.sin(12 * x) * head, 0, 0],
            ]
            for b, vec in enumerate(vals[:expr_dims]):
                expr[i, :, b] = vec
    joints = np.array(
        [
            [0, -0.05, 0],
            [0.13, -0.12, 0],
            [-0.13, -0.12, 0],
            [0, 0.20, 0],
            [0.16, -0.65, 0.03],
            [-0.16, -0.65, 0.03],
            [0, 0.50, 0],
            [0.16, -1.13, 0.02],
            [-0.16, -1.13, 0.02],
            [0, 0.78, 0],
            [0.16, -1.25, 0.12],
            [-0.16, -1.25, 0.12],
            [0, 0.98, 0],
            [0.18, 0.9, 0],
            [-0.18, 0.9, 0],
            [0, 1.16, 0],
            [0.28, 0.86, 0],
            [-0.28, 0.86, 0],
            [0.55, 0.48, 0.02],
            [-0.55, 0.48, 0.02],
            [0.66, 0.12, 0.01],
            [-0.66, 0.12, 0.01],
            [0.69, -0.02, 0.02],
            [-0.69, -0.02, 0.02],
        ],
        dtype=np.float32,
    )
    if len(joint_names) > len(joints):
        extra = np.asarray([joint_overrides.get(name, [0.0, 0.0, 0.0]) for name in joint_names[len(joints) :]], dtype=np.float32)
        joints = np.vstack([joints, extra])
    return {
        "source": {"kind": f"{kind}-demo", "note": "Synthetic study mesh; replace with an official licensed model export for real geometry."},
        "dims": {"vertices": int(vertices.shape[0]), "faces": int(faces.shape[0]), "joints": len(joint_names), "shape": shape_dims, "expression": expr_dims},
        "joint_names": joint_names,
        "parents": parents,
        "v_template": to_list(vertices),
        "faces": to_list(faces, decimals=None),
        "shape_basis": to_list(basis),
        "expr_basis": to_list(expr),
        "joints_template": to_list(joints),
        "lbs_weights": to_list(builder.dense_weights(builder.lbs)),
        "pose_weights": to_list(builder.dense_weights(builder.pose)),
        "regions": builder.regions,
        "control_groups": build_body_controls(joint_names, include_face=kind == "smplx", include_hands=kind == "smplx"),
    }


def make_hand_demo(shape_dims: int) -> dict[str, Any]:
    import numpy as np

    joint_names = MANO_NAMES
    parents = [-1, 0, 1, 2, 0, 4, 5, 0, 7, 8, 0, 10, 11, 0, 13, 14]
    j = {name: i for i, name in enumerate(joint_names)}
    builder = DemoMeshBuilder(len(joint_names))
    builder.add_ellipsoid([0, 0, 0], [0.18, 0.22, 0.055], "palm", j["wrist"], [j["wrist"]])
    builder.add_tube([0, -0.28, 0], [0, -0.12, 0], 0.075, 0.095, "wrist", j["wrist"], [j["wrist"]])
    bases = {
        "thumb": ([-0.17, -0.03, 0], [-0.30, 0.09, 0.02], [-0.38, 0.22, 0.02], [-0.43, 0.33, 0.02]),
        "index": ([-0.11, 0.18, 0], [-0.12, 0.36, 0], [-0.12, 0.51, 0], [-0.12, 0.63, 0]),
        "middle": ([0.00, 0.20, 0], [0.00, 0.42, 0], [0.00, 0.60, 0], [0.00, 0.74, 0]),
        "ring": ([0.10, 0.18, 0], [0.11, 0.37, 0], [0.11, 0.53, 0], [0.11, 0.65, 0]),
        "pinky": ([0.18, 0.14, 0], [0.21, 0.30, 0], [0.22, 0.43, 0], [0.22, 0.53, 0]),
    }
    for finger, pts in bases.items():
        chain = [j[f"{finger}1"], j[f"{finger}2"], j[f"{finger}3"]]
        for seg_idx in range(3):
            builder.add_tube(
                pts[seg_idx],
                pts[seg_idx + 1],
                0.035 - seg_idx * 0.005,
                0.030 - seg_idx * 0.004,
                finger,
                chain[seg_idx],
                chain[: seg_idx + 1],
                rings=5,
                seg=12,
            )
        builder.add_ellipsoid(pts[-1], [0.024, 0.03, 0.022], finger, chain[-1], chain)
    vertices = np.asarray(builder.vertices, dtype=np.float32)
    faces = np.asarray(builder.faces, dtype=np.int32)
    basis = np.zeros((vertices.shape[0], 3, shape_dims), dtype=np.float32)
    for i, (x, y, z) in enumerate(vertices):
        vals = [
            [0.12 * x, 0, 0],
            [0, 0.10 * y, 0],
            [0, 0, 0.16 * z],
            [0.08 * x * (y > 0.2), 0.12 * y * (y > 0.2), 0],
            [-0.06 * (x < -0.15), 0.04 * (x < -0.15), 0],
            [0.04 * math.sin(10 * y), 0, 0],
            [0, 0.04 * (abs(x) > 0.12), 0],
            [0, 0, 0.04 * (y > 0.2)],
            [0.04 * x * (y < 0.15), 0, 0],
            [0, 0.02 * math.sin(20 * x), 0],
        ]
        for b, vec in enumerate(vals[:shape_dims]):
            basis[i, :, b] = vec
    joint_positions = [[0, -0.12, 0]]
    for name in joint_names[1:]:
        finger = "".join(ch for ch in name if not ch.isdigit())
        segment = int("".join(ch for ch in name if ch.isdigit()))
        joint_positions.append(bases[finger][segment])
    joints = np.asarray(joint_positions, dtype=np.float32)
    return {
        "source": {"kind": "mano-demo", "note": "Synthetic MANO-style study mesh; replace with an official licensed MANO export for real geometry."},
        "dims": {"vertices": int(vertices.shape[0]), "faces": int(faces.shape[0]), "joints": len(joint_names), "shape": shape_dims, "expression": 0},
        "joint_names": joint_names,
        "parents": parents,
        "v_template": to_list(vertices),
        "faces": to_list(faces, decimals=None),
        "shape_basis": to_list(basis),
        "expr_basis": [],
        "joints_template": to_list(joints),
        "lbs_weights": to_list(builder.dense_weights(builder.lbs)),
        "pose_weights": to_list(builder.dense_weights(builder.pose)),
        "regions": builder.regions,
        "control_groups": build_hand_controls(joint_names),
    }


def load_model(path: Path) -> dict[str, Any]:
    install_chumpy_stub()
    if path.suffix.lower() == ".npz":
        import numpy as np

        data = np.load(path, allow_pickle=True)
        return {key: data[key] for key in data.files}
    if path.suffix.lower() == ".npy":
        import numpy as np

        data = np.load(path, allow_pickle=True, encoding="latin1")
        if data.shape == () and data.dtype == object:
            item = data.item()
            if isinstance(item, dict):
                return item
        raise ValueError(f"Expected a dict-like object array in {path}")
    with open(path, "rb") as f:
        return pickle.load(f, encoding="latin1")


def joint_names_for(kind: str, joint_count: int) -> list[str]:
    if kind == "mano":
        names = MANO_NAMES
    elif kind == "supr":
        names = SMPLX_MODEL_NAMES + SUPR_EXTRA_NAMES
    else:
        names = SMPLX_MODEL_NAMES
    if len(names) < joint_count:
        names = names + [f"joint_{i}" for i in range(len(names), joint_count)]
    return names[:joint_count]


def region_name(joint_name: str) -> str:
    if "thumb" in joint_name:
        return "thumb"
    if "toe" in joint_name:
        return "left_toes" if "left" in joint_name else "right_toes"
    if "index" in joint_name:
        return "index"
    if "middle" in joint_name:
        return "middle"
    if "ring" in joint_name:
        return "ring"
    if "pinky" in joint_name:
        return "pinky"
    if joint_name in {"head", "neck", "jaw", "left_eye", "right_eye"}:
        return "head"
    if "arm" in joint_name or "elbow" in joint_name or "wrist" in joint_name or "hand" in joint_name or "shoulder" in joint_name:
        return "left_arm" if "left" in joint_name else "right_arm"
    if "hip" in joint_name or "knee" in joint_name or "ankle" in joint_name or "foot" in joint_name:
        return "left_leg" if "left" in joint_name else "right_leg"
    if "spine" in joint_name or "pelvis" in joint_name or "collar" in joint_name:
        return "torso"
    return "other"


def parents_from_kintree(kintree_table) -> list[int]:
    import numpy as np

    table = np.asarray(kintree_table)
    child_to_col = {int(table[1, i]): i for i in range(table.shape[1])}
    parents = [-1]
    for i in range(1, table.shape[1]):
        parent_id = int(table[0, i])
        parents.append(int(child_to_col.get(parent_id, -1)))
    return parents


def augment_pose_weights(weights, parents):
    import numpy as np

    weights = np.asarray(weights, dtype=np.float32)
    out = np.zeros_like(weights)
    for v in range(weights.shape[0]):
        active = np.nonzero(weights[v] > 1e-4)[0]
        for joint in active:
            value = float(weights[v, joint])
            k = int(joint)
            while k >= 0 and k < len(parents):
                out[v, k] = max(out[v, k], value)
                k = int(parents[k])
    return np.clip(out * 2.0, 0, 1)


def export_official_model(kind: str, model_path: Path, shape_dims: int, expr_dims: int) -> dict[str, Any]:
    import numpy as np

    model = load_model(model_path)
    v_template = to_array(model["v_template"]).astype(np.float32)
    faces = to_array(model.get("f", model.get("faces"))).astype(np.int32)
    shapedirs = to_array(model["shapedirs"]).astype(np.float32)
    shape_basis = shapedirs[:, :, : min(shape_dims, shapedirs.shape[-1])]
    expr_basis = np.zeros((v_template.shape[0], 3, 0), dtype=np.float32)
    if expr_dims:
        if "expr_dirs" in model:
            expr_basis = to_array(model["expr_dirs"]).astype(np.float32)[:, :, :expr_dims]
        elif shapedirs.shape[-1] > 300:
            expr_basis = shapedirs[:, :, 300 : 300 + expr_dims]
    weights = to_array(model["weights"]).astype(np.float32)
    joint_count = weights.shape[1]
    joints_template = np.zeros((joint_count, 3), dtype=np.float32)
    if "J" in model:
        joints_template = to_array(model["J"]).astype(np.float32).reshape(-1, 3)[:joint_count]
    j_regressor = np.zeros((0, 0), dtype=np.float32)
    if "J_regressor" in model:
        candidate = to_array(model["J_regressor"]).astype(np.float32)
        if candidate.shape == (joint_count, v_template.shape[0]):
            j_regressor = candidate
            joints_template = j_regressor @ v_template
        elif candidate.shape == (joint_count * 3, v_template.shape[0] * 3 + 1):
            padded = np.concatenate([v_template.reshape(-1), np.ones(1, dtype=np.float32)])
            joints_template = (candidate @ padded).reshape(joint_count, 3)
    if "kintree_table" in model:
        parents = parents_from_kintree(to_array(model["kintree_table"]))
    else:
        parents = [-1] + [0] * (joint_count - 1)
    joint_names = joint_names_for(kind, joint_count)
    regions: dict[str, list[int]] = {}
    primary = np.argmax(weights, axis=1)
    for vertex, joint in enumerate(primary):
        regions.setdefault(region_name(joint_names[int(joint)]), []).append(int(vertex))
    controls = (
        build_hand_controls(joint_names)
        if kind == "mano"
        else build_body_controls(joint_names, kind in {"smplx", "supr"}, kind in {"smplx", "supr"}, kind == "supr")
    )
    return {
        "source": {"kind": kind, "model": safe_source_path(model_path), "note": "Browser payload for local exploration only."},
        "dims": {
            "vertices": int(v_template.shape[0]),
            "faces": int(faces.shape[0]),
            "joints": int(joint_count),
            "shape": int(shape_basis.shape[-1]),
            "expression": int(expr_basis.shape[-1]),
        },
        "joint_names": joint_names,
        "parents": parents,
        "v_template": to_list(v_template),
        "faces": to_list(faces, decimals=None),
        "shape_basis": to_list(shape_basis),
        "expr_basis": to_list(expr_basis),
        "j_regressor": to_list(j_regressor) if j_regressor.size else [],
        "joints_template": to_list(joints_template),
        "lbs_weights": to_list(weights),
        "pose_weights": to_list(augment_pose_weights(weights, parents)),
        "regions": regions,
        "control_groups": controls,
    }


def default_out(kind: str) -> str:
    return f"viewers/parametric-models/public/{kind}_data.json"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kind", choices=["smplx", "mano", "supr"], default="smplx")
    parser.add_argument("--model", default=None, help="Optional official model .pkl/.npz path.")
    parser.add_argument("--out", default=None, help="Output JSON path.")
    parser.add_argument("--demo", action="store_true", help="Force synthetic demo payload generation.")
    parser.add_argument("--shape-dims", type=int, default=10)
    parser.add_argument("--expr-dims", type=int, default=10)
    args = parser.parse_args()

    out_path = Path(args.out or default_out(args.kind))
    model_path = Path(args.model) if args.model else None
    if args.demo or model_path is None:
        if args.kind == "mano":
            payload = make_hand_demo(args.shape_dims)
        else:
            payload = make_body_demo(args.kind, args.shape_dims, args.expr_dims)
    else:
        if not model_path.exists():
            raise SystemExit(f"Model file not found: {model_path}")
        payload = export_official_model(args.kind, model_path, args.shape_dims, args.expr_dims if args.kind in {"smplx", "supr"} else 0)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    size_mb = out_path.stat().st_size / 1024 / 1024
    print(f"wrote {out_path} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()

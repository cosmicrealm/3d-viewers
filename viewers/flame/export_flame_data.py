#!/usr/bin/env python3
"""Export a FLAME model payload for the browser viewer.

The browser viewer reads plain JSON, while official FLAME releases are Python
pickles with sparse matrices. This script converts a locally downloaded,
licensed FLAME model into the JSON payload used by the static viewer.
"""

from __future__ import annotations

import argparse
import json
import pickle
import sys
import types
from pathlib import Path


def install_chumpy_stub() -> None:
    """Allow loading legacy FLAME pickles without installing chumpy."""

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


def to_list(array, decimals: int | None = 6):
    import numpy as np

    arr = np.asarray(array)
    if decimals is not None and arr.dtype.kind == "f":
        arr = np.round(arr.astype(np.float32), decimals)
    return arr.reshape(-1).tolist()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--model",
        default="models/FLAME2023/flame2023.pkl",
        help="Path to FLAME .pkl model.",
    )
    parser.add_argument(
        "--masks",
        default="models/FLAME2023/FLAME_masks.pkl",
        help="Path to FLAME_masks.pkl.",
    )
    parser.add_argument(
        "--out",
        default="viewers/flame/public/flame_data.json",
        help="Output JSON path.",
    )
    parser.add_argument("--shape-dims", type=int, default=300)
    parser.add_argument("--expr-dims", type=int, default=100)
    parser.add_argument(
        "--pydeps",
        default=None,
        help="Optional Python dependency directory to prepend to sys.path.",
    )
    args = parser.parse_args()

    pydeps = Path(args.pydeps) if args.pydeps else None
    if pydeps and pydeps.exists():
        sys.path.insert(0, str(pydeps.resolve()))

    install_chumpy_stub()

    import numpy as np

    try:
        import scipy.sparse  # noqa: F401
    except Exception as exc:
        raise SystemExit(
            "scipy is required to read FLAME sparse matrices. "
            "Run: python -m pip install -r requirements.txt"
        ) from exc

    model_path = Path(args.model)
    masks_path = Path(args.masks)
    if not model_path.exists():
        raise SystemExit(f"FLAME model not found: {model_path}")
    if not masks_path.exists():
        raise SystemExit(f"FLAME masks not found: {masks_path}")

    with open(model_path, "rb") as f:
        model = pickle.load(f, encoding="latin1")

    shapedirs_obj = model["shapedirs"]
    shapedirs_raw = getattr(shapedirs_obj, "r", None)
    if shapedirs_raw is None:
        shapedirs_raw = shapedirs_obj.x
    shapedirs = np.asarray(shapedirs_raw, dtype=np.float32)
    shape_basis = shapedirs[:, :, : args.shape_dims]
    expr_basis = shapedirs[:, :, 300 : 300 + args.expr_dims]

    posedirs = np.reshape(model["posedirs"], [-1, model["posedirs"].shape[-1]]).T.astype(np.float32)
    j_regressor = model["J_regressor"].todense().astype(np.float32)

    with open(masks_path, "rb") as f:
        masks = pickle.load(f, encoding="latin1")
    keep_masks = [
        "face",
        "lips",
        "nose",
        "eye_region",
        "left_eye_region",
        "right_eye_region",
        "left_ear",
        "right_ear",
        "neck",
        "scalp",
        "forehead",
        "boundary",
    ]
    clean_masks = {
        key: np.asarray(masks[key], dtype=np.int32).reshape(-1).tolist()
        for key in keep_masks
        if key in masks
    }

    v_template = np.asarray(model["v_template"], dtype=np.float32)
    faces = np.asarray(model["f"], dtype=np.int32)
    parents = np.asarray(model["kintree_table"][0], dtype=np.int32)
    parents[0] = -1

    payload = {
        "source": {
            "model": str(model_path.resolve()),
            "masks": str(masks_path.resolve()),
            "note": "FLAME2023 browser payload for local exploration only.",
        },
        "dims": {
            "vertices": int(v_template.shape[0]),
            "faces": int(faces.shape[0]),
            "joints": int(j_regressor.shape[0]),
            "shape": int(shape_basis.shape[-1]),
            "expression": int(expr_basis.shape[-1]),
            "pose_basis": int(posedirs.shape[0]),
        },
        "v_template": to_list(v_template),
        "faces": to_list(faces, decimals=None),
        "shape_basis": to_list(shape_basis),
        "expr_basis": to_list(expr_basis),
        "posedirs": to_list(posedirs),
        "j_regressor": to_list(j_regressor),
        "parents": parents.tolist(),
        "lbs_weights": to_list(np.asarray(model["weights"], dtype=np.float32)),
        "masks": clean_masks,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    size_mb = out_path.stat().st_size / 1024 / 1024
    print(f"wrote {out_path} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()

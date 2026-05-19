# Parametric Model Browser

This viewer is for learning SMPL-X, SUPR, and MANO-style parametric mesh models.

It uses the same learning pattern as the FLAME viewer:

- start from a neutral template mesh
- add low-dimensional shape PCA offsets
- add optional expression PCA offsets for SMPL-X-like assets
- inspect articulation through pose sliders
- switch between shaded mesh, wire topology, semantic regions, and joint skeleton

The `smplx_data.json` and `mano_data.json` files are browser payloads exported from local official model files. The licensed model files stay under `models/` and are ignored by git.

## Preview

![SMPL-X browser demo](../assets/animations/smplx-browser-demo.gif)

![SUPR browser demo](../assets/animations/supr-browser-demo.gif)

![MANO browser demo](../assets/animations/mano-browser-demo.gif)

## Run Demo

```bash
python -m http.server 8768 -d viewers/parametric-models/public
```

Open:

```text
http://127.0.0.1:8768/?data=smplx_data.json
http://127.0.0.1:8768/?data=supr_data.json
http://127.0.0.1:8768/?data=mano_data.json
```

## Export Official Models

Put downloaded model files under:

```text
models/SMPLX/
models/SUPR/
models/MANO/
```

For SUPR, use `models/SUPR/supr_neutral.npy` by default. The SUPR download can also include a Julia-oriented `SUPR_neutral.npz`; this exporter can read NPZ archives, but the `.npy` model is the direct match for the official PyTorch loader and keeps the local basis layout used here.

Example commands:

```bash
source .venv/bin/activate

python viewers/parametric-models/export_parametric_model_data.py \
  --kind smplx \
  --model models/SMPLX/SMPLX_NEUTRAL.npz \
  --shape-dims 20 \
  --expr-dims 10 \
  --out viewers/parametric-models/public/smplx_local.json

python viewers/parametric-models/export_parametric_model_data.py \
  --kind mano \
  --model models/MANO/MANO_RIGHT.pkl \
  --shape-dims 10 \
  --out viewers/parametric-models/public/mano_local.json

python viewers/parametric-models/export_parametric_model_data.py \
  --kind supr \
  --model models/SUPR/supr_neutral.npy \
  --shape-dims 10 \
  --expr-dims 10 \
  --out viewers/parametric-models/public/supr_local.json
```

Then open:

```text
http://127.0.0.1:8768/?data=smplx_local.json
http://127.0.0.1:8768/?data=supr_local.json
http://127.0.0.1:8768/?data=mano_local.json
```

`*_local.json` is ignored by git because official model exports are license-bound.

## What To Learn

For SMPL-X:

1. Use `Regions` to understand torso, limbs, head, hands, and feet.
2. Use `Joints` to see the skeleton that drives body articulation.
3. Adjust the first shape sliders to see height, width, limb length, and body thickness.
4. In SMPL-X-style assets, adjust expression and hand groups separately from the body pose.

For SUPR:

1. Compare it directly with SMPL-X in `Study` mode. The mesh topology is compatible, but SUPR exposes 75 joints instead of the 55-joint SMPL-X-style payload used here.
2. Use `Joints` to inspect the additional toe chains. Each foot has 10 toe joints in the browser payload, grouped as five base/tip pairs.
3. Use `Regions` to separate torso, limbs, hands, feet, and toes before moving sliders.
4. Adjust `Left Foot Toes` or `Right Foot Toes` after resetting pose. This is the main visual difference from the SMPL-X view.

For MANO:

1. Use `Regions` to separate palm, wrist, thumb, index, middle, ring, and pinky.
2. Use `Joints` to see the kinematic chain of each finger.
3. Adjust `Shape PCA` before pose to understand identity-level hand variation.
4. Then isolate one finger group at a time to understand MCP/PIP/DIP-style articulation.

The browser pose deformation is an intuitive approximation, not a replacement for the official model's exact LBS/pose-corrective implementation.

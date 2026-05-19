# GaussianAvatars Browser

This viewer is for inspecting the structure of a trained GaussianAvatar asset.

It takes:

```text
point_cloud.ply
flame_param.npz
models/FLAME2023/flame2023.pkl
```

and exports:

```text
viewers/gaussian-avatars/public/gaussian_avatar_data.json
```

The current implementation focuses on lightweight mechanism-level visualization:

- FLAME face-bound Gaussian position and preview color
- opacity and scale heatmaps
- simple WebGL point-cloud preview
- FLAME surface mesh and triangle wireframe
- `Appearance`, `Structure`, and `Motion` presets for separating appearance, topology, and motion inspection
- one-click `Reset view` for the default appearance setup
- FLAME face binding ids
- per-face binding counts
- precomputed FLAME mesh motion sampled from the official `flame_param.npz` timestep sequence
- FLAME motion-summary curves for expression, jaw, eyes, neck, head rotation, and translation

It is not a replacement for the official CUDA Gaussian renderer. The goal is to make the rigging and asset structure easy to inspect in the browser with minimal runtime complexity.

Run the lightweight viewer with:

```bash
python -m http.server 8767 -d viewers/gaussian-avatars/public
```

The viewer loads `gaussian_avatar_data.json` once. Dragging `timestep` or pressing `Play` advances the same FLAME parameter sequence used by GaussianAvatars' `select_mesh_by_timestep()`. The FLAME mesh is animated from precomputed vertices, and the Gaussian point layer is repositioned from local face-bound coordinates so all point-color modes stay aligned with the moving base. It does not run the official per-frame Gaussian covariance update or CUDA rasterizer.

Important coordinate detail: GaussianAvatars stores `x/y/z` in the local coordinate frame of each bound FLAME face. The browser payload therefore applies the same essential placement used by the model code:

```text
world_xyz = face_orientation[binding] @ local_xyz * face_scale[binding] + face_center[binding]
```

The exporter also mirrors GaussianAvatars' `add_teeth=True` FLAME extension, so the demo asset maps all `89,021` Gaussians across `10,144` bound FLAME faces.

Use `--raw-local` only to debug the original PLY values; it will not look like a face for a bound GaussianAvatar model.

Rendering difference from the official local viewer:

- The official viewer uses the CUDA Gaussian rasterizer with anisotropic Gaussian scale/rotation, opacity compositing, SH colors, and the official camera.
- This browser viewer deliberately uses a simple WebGL point-cloud preview. It is suitable for understanding binding, color, scale, opacity, and approximate sequence motion, but not for judging final rendering quality.

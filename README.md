# 3D Viewers

Lightweight browser-based viewers for 3D vision and digital-human research.

Chinese documentation: [README.zh-CN.md](README.zh-CN.md)

## Repository Layout

```text
viewers/
  flame/
```

## Environment

Use Python 3.12.

```bash
cd /Users/zhangjinyang/code/cosmicrealm/3d-viewers
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

The browser UI is a static web app. It loads Three.js from a CDN, so the first page load needs network access to the Three.js package.

## FLAME

### Preview

![FLAME Browser regions screenshot](assets/screenshots/flame-browser.png)

![FLAME Browser demo](assets/animations/flame-browser-demo.gif)

### Files

```text
viewers/flame/
  export_flame_data.py
  public/
    index.html
    main.js
    styles.css
```

### Controls

- `Pose`: `head x/y/z`, `neck x/y/z`, `jaw x/y/z`, `eye L x/y/z`, `eye R x/y/z`, `trans x/y/z`
- `Shape PCA`: 300 identity/shape principal components by default
- `Expression PCA`: 100 expression principal components by default
- `Solid / Wire / Regions`: shaded mesh, topology wireframe, and semantic FLAME regions

### Model Files

Download the FLAME model from the official release site. Login, registration, or approval may be required by the model provider.

Put the files here:

```text
models/FLAME2023/flame2023.pkl
models/FLAME2023/FLAME_masks.pkl
```

If your model files use different names or paths, pass them explicitly with `--model` and `--masks`.

### Export Browser Data

```bash
source .venv/bin/activate
python viewers/flame/export_flame_data.py
```

By default, the script reads:

```text
models/FLAME2023/flame2023.pkl
models/FLAME2023/FLAME_masks.pkl
```

and writes:

```text
viewers/flame/public/flame_data.json
```

Custom paths:

```bash
python viewers/flame/export_flame_data.py \
  --model /path/to/flame2023.pkl \
  --masks /path/to/FLAME_masks.pkl \
  --out viewers/flame/public/flame_data.json
```

### Run

```bash
source .venv/bin/activate
python -m http.server 8765 -d viewers/flame/public
```

Open:

```text
http://127.0.0.1:8765
```

Capture URLs:

```text
http://127.0.0.1:8765/?mode=regions
http://127.0.0.1:8765/?demo=1
```

`?mode=regions` gives a stable semantic-region view for screenshots. `?demo=1` cycles through `Solid`, `Wire`, and `Regions` while animating a few shape, expression, and pose controls.

### Learning Order

1. Start with `Regions` to understand FLAME's face, lips, eye region, ears, neck, scalp, and boundary masks.
2. Open `Shape PCA` and adjust only the first 10 sliders to see identity-level changes such as face width, cranium, chin, and neck base.
3. Open `Expression PCA` and adjust the first 10 to 20 sliders to see local expression changes around the mouth, eyes, and nasolabial area.
4. Return to `Pose` and isolate `jaw`, `eye L/R`, and `neck` to separate articulation from expression.

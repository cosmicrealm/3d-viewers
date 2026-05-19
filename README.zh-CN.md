# 3D Viewers

这个仓库收集面向 3D 视觉和数字人学习的轻量浏览器可视化工具。

英文默认文档见：[README.md](README.md)

## 项目定位

这个仓库不是训练框架，也不是官方 renderer 的复刻，而是一个基于浏览器的 3D 模型学习和演示集合。它的目标是在真正使用这些模型做 fitting、training、rendering 或 avatar pipeline 之前，先把模型结构、可控参数、拓扑、骨架、绑定关系和运动方式直观看清楚。

建议每个 viewer 都按四个层次来学习：

1. 全局认识：先看整体对象、坐标方向、拓扑、骨架或绑定结构，以及它依赖哪些原始模型文件。
2. 局部认识：一次只看一组控制量，比如 shape PCA、expression PCA、关节、手指、Gaussian opacity 或 face binding。
3. 运动认识：通过 pose 或 timestep 动起来，区分哪些参数直接改变几何，哪些只是浏览器里的近似运动预览。
4. 工程认识：把浏览器里看到的内容，对回导出的 JSON 字段和 `models/` 下面的原始模型文件。

## 仓库结构

```text
viewers/
  flame/
  parametric-models/
  gaussian-avatars/
```

## 运行环境

使用 Python 3.12。

```bash
cd 3d-viewers
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

浏览器 UI 是静态网页。前端使用 Three.js CDN，第一次打开页面需要能访问 Three.js package。

## FLAME

### 预览

![FLAME Browser 演示动图](assets/animations/flame-browser-demo.gif)

### 文件

```text
viewers/flame/
  export_flame_data.py
  public/
    index.html
    main.js
    styles.css
```

### 可控参数

- `Pose`：`head x/y/z`、`neck x/y/z`、`jaw x/y/z`、`eye L x/y/z`、`eye R x/y/z`、`trans x/y/z`
- `Shape PCA`：默认 300 个 shape 主成分
- `Expression PCA`：默认 100 个 expression 主成分
- `Solid / Wire / Regions`：实体、线框、语义区域三种查看方式

### 模型文件

FLAME 模型需要从官方发布站点下载，模型提供方可能要求登录、注册或认证。

把文件放到：

```text
models/FLAME2023/flame2023.pkl
models/FLAME2023/FLAME_masks.pkl
```

如果你的文件名或路径不同，可以在导出时使用 `--model` 和 `--masks` 指定。

### 导出浏览器数据

```bash
source .venv/bin/activate
python viewers/flame/export_flame_data.py
```

默认会读取：

```text
models/FLAME2023/flame2023.pkl
models/FLAME2023/FLAME_masks.pkl
```

并生成：

```text
viewers/flame/public/flame_data.json
```

如果模型在其他目录：

```bash
python viewers/flame/export_flame_data.py \
  --model /path/to/flame2023.pkl \
  --masks /path/to/FLAME_masks.pkl \
  --out viewers/flame/public/flame_data.json
```

### 运行

```bash
source .venv/bin/activate
python -m http.server 8765 -d viewers/flame/public
```

然后打开：

```text
http://127.0.0.1:8765
```

用于录制素材的 URL：

```text
http://127.0.0.1:8765/?mode=regions
http://127.0.0.1:8765/?demo=1
```

`?mode=regions` 用于稳定截取语义区域模式图片。`?demo=1` 会自动在 `Solid`、`Wire`、`Regions` 三种模式之间循环，同时轻微驱动 shape、expression 和 pose 参数。

### 参数理解顺序

1. 先看 `Solid`，建立全局认识：FLAME 是一个固定拓扑的头部和脖颈 mesh。
2. 切到 `Wire`，理解参数变化不会改变三角连接关系，而是在同一个拓扑上移动顶点。
3. 切到 `Regions`，理解 face、lips、eye region、ears、neck、scalp、boundary 等语义区域。
4. 展开 `Shape PCA`，只调前 10 个维度，观察身份、脸宽、颅顶、下巴、脖颈基座这些整体形状变化。
5. 展开 `Expression PCA`，只调前 10 到 20 个维度，观察嘴、眼、面颊、鼻唇沟附近的局部形变。
6. 回到 `Pose`，单独调 `jaw`、`eye L/R`、`neck`。这些是 articulated pose 控制，而 expression PCA 是学习出来的形变空间。

## 参数化人体、足部和手模型

这个 viewer 覆盖 SMPL-X 风格的整身人体模型、带脚趾关节的 SUPR 整身人体模型，以及 MANO 风格的手模型。它用于理解参数化 mesh 模型作为“可控资产”的结构：template mesh、shape space、pose joints、skinning weights，以及可选的 expression 控制。

### 预览

![SMPL-X 浏览器演示动图](assets/animations/smplx-browser-demo.gif)

![SUPR 浏览器演示动图](assets/animations/supr-browser-demo.gif)

![MANO 浏览器演示动图](assets/animations/mano-browser-demo.gif)

### 文件

```text
viewers/parametric-models/
  export_parametric_model_data.py
  public/
    index.html
    main.js
    styles.css
    smplx_data.json
    supr_data.json
    mano_data.json
```

JSON 是从本地模型文件导出的浏览器 payload。官方模型文件放在 `models/` 下，并且已经被 git ignore。

### 模型文件

官方模型需要单独下载，模型提供方可能要求登录、注册或认证。

推荐放在：

```text
models/SMPLX/
models/SUPR/
models/MANO/
```

SUPR 官方下载里可能会同时看到 `models` 和 `juliamodels`。当前本地的 `models/SUPR/supr_neutral.npy` 是 Python dict 风格的模型文件，官方 PyTorch loader 直接读取这一种；`models/SUPR/SUPR_neutral.npz` 风格文件是 NPZ archive，更适合 Julia 侧加载。这个仓库默认用 `.npy`，因为它保留了更完整的本地 basis 结构，Python 导出脚本处理起来也更直接。

### 运行 Demo

```bash
python -m http.server 8768 -d viewers/parametric-models/public
```

然后打开：

```text
http://127.0.0.1:8768/?data=smplx_data.json
http://127.0.0.1:8768/?data=supr_data.json
http://127.0.0.1:8768/?data=mano_data.json
```

### 导出真实本地 Payload

```bash
source .venv/bin/activate
python viewers/parametric-models/export_parametric_model_data.py \
  --kind smplx \
  --model models/SMPLX/SMPLX_NEUTRAL.npz \
  --out viewers/parametric-models/public/smplx_local.json

python viewers/parametric-models/export_parametric_model_data.py \
  --kind mano \
  --model models/MANO/MANO_RIGHT.pkl \
  --out viewers/parametric-models/public/mano_local.json

python viewers/parametric-models/export_parametric_model_data.py \
  --kind supr \
  --model models/SUPR/supr_neutral.npy \
  --out viewers/parametric-models/public/supr_local.json
```

然后打开 `?data=smplx_local.json`、`?data=supr_local.json` 或 `?data=mano_local.json`。官方模型导出的本地 JSON 已经被 git ignore。

### 可控视图

- `Solid / Wire / Regions / Joints`：实体、拓扑、语义区域、骨架。
- `Pose`：按身体、手指或脚趾分组的姿态控制。
- `Shape PCA`：身份级形状变化。
- `Expression PCA`：只有加载的资产带 expression 维度时才显示，例如 SMPL-X 风格 payload。

### 参数理解顺序

1. 先看 `Study`：把 mesh 和 skeleton 放在一起看。第一个核心概念是 SMPL-X、SUPR、MANO 都是固定拓扑 mesh，由低维参数驱动。
2. 切到 `Mesh` 和 `Wire`：先看表面，再看三角拓扑。模型运动时不会产生更多细节，而是在同一批 vertices 上做 deformation。
3. 切到 `Joints`：把 pose slider 和真实 joint center、bone chain 对上。SMPL-X 里重点比较 torso、limbs、head、face extras、hands；SUPR 里额外看 20 个 toe articulation joints；MANO 里重点比较 wrist、thumb、index、middle、ring、pinky。
4. 每次只调 `Pose` 的一个 subgroup。用较大的单独数值去理解关节：shoulder 和 elbow 的区别，wrist 和 fingers 的区别，jaw 和 head 的区别，finger base 和 fingertip 的区别。
5. reset pose 之后再看 `Shape PCA`。Shape 主要改变身份、比例、体型或手掌厚度，需要和 pose 分开理解。
6. 对 SMPL-X 和 SUPR，单独比较 `Expression PCA`、`jaw` 和 `head`。Expression 会改变脸部表面形变，jaw/head 则是 articulated pose。
7. 用 `Regions` 当语义地图。它不是完整训练逻辑，但能帮助定位某个参数主要影响身体或手的哪个区域。

导出细节见：[docs/parametric-models-browser.md](docs/parametric-models-browser.md)。

## GaussianAvatars

### 预览

![GaussianAvatars 浏览器演示动图](assets/animations/gaussian-browser-demo.gif)

这个浏览器 demo 是一个简化学习版，适合用来理解 FLAME binding、Gaussian 属性和 motion playback；它不等同于官方 CUDA/OpenGL GaussianAvatars renderer，也不保证和真实 GPU rasterization 的画质对齐。应该把它当作理解 avatar 表示结构的学习工具，而不是最终画质 benchmark。

### 文件

```text
viewers/gaussian-avatars/
  export_gaussian_avatar_data.py
  public/
    index.html
    main.js
    styles.css
```

### 输入和输出

输入：

```text
point_cloud.ply
flame_param.npz
models/FLAME2023/flame2023.pkl
```

PLY 里是优化后的 3D Gaussians：局部 face-bound 位置、SH 颜色系数、透明度、尺度、旋转，以及 FLAME face binding。NPZ 里是 FLAME motion sequence：表情、头部旋转、脖子、下颌、眼睛、平移和 offset。FLAME 模型用于重建 face center、orientation 和 scale，把绑定在面片局部坐标里的 Gaussians 放回 avatar 空间。

导出的浏览器数据：

```text
viewers/gaussian-avatars/public/gaussian_avatar_data.json
```

这个 payload 只保留理解结构需要的信息：经过 FLAME 绑定变换后的点位置、预览 RGB、opacity、scale、binding id、每个 face 绑定的 Gaussian 数量、FLAME surface mesh、从官方 `flame_param.npz` timestep sequence 预计算出来的 FLAME mesh motion，以及 motion 曲线摘要。浏览器使用简单的 WebGL point-cloud preview 叠加会运动的 FLAME mesh；它有意不复刻 CUDA Gaussian rasterizer、动态 covariance projection 或视角相关 SH appearance。

### 导出浏览器数据

```bash
source .venv/bin/activate
python viewers/gaussian-avatars/export_gaussian_avatar_data.py
```

默认输入路径指向本地 GaussianAvatars checkout 里的 demo 资产：

```text
third_party/GaussianAvatars/media/306/point_cloud.ply
third_party/GaussianAvatars/media/306/flame_param.npz
```

如果换成其他 avatar：

```bash
python viewers/gaussian-avatars/export_gaussian_avatar_data.py \
  --point-path /path/to/point_cloud.ply \
  --flame-param /path/to/flame_param.npz \
  --flame-model models/FLAME2023/flame2023.pkl \
  --out viewers/gaussian-avatars/public/gaussian_avatar_data.json
```

只在调试时使用 `--raw-local`。它会跳过 FLAME face-binding 变换，直接显示 PLY 里的局部坐标；对于绑定式 GaussianAvatar，这通常会看起来像一团紧凑的局部点云。

### 运行

```bash
python -m http.server 8767 -d viewers/gaussian-avatars/public
```

然后打开：

```text
http://127.0.0.1:8767
```

这个 viewer 只加载一次 `gaussian_avatar_data.json`，然后显示轻量 WebGL 点云、可选 FLAME mesh 和 wireframe。`timestep` 和 `Play` 推进的是官方 local viewer 使用的同一组 FLAME 参数序列。mesh 来自预计算的 FLAME 顶点动画；Gaussian 点层会从局部 face-bound 坐标重新放置，所以 RGB、Binding、Opacity、Scale 视图会和运动中的 FLAME base 对齐。

### 可控视图

- `RGB`：显示从 GaussianAvatar PLY 导出的预览颜色。
- `Binding`：按绑定的 FLAME face 给每个 Gaussian 上色。
- `Opacity`：按激活后的透明度显示热力图。
- `Scale`：按 Gaussian 平均尺度显示热力图。
- `Appearance / Structure / Motion`：在基础外观视图、绑定/拓扑视图和 motion preview 视图之间切换。
- `splats / FLAME mesh / wire`：分别控制 Gaussian 点层、FLAME 表面和三角拓扑线框。
- `splat size`：浏览器预览中的屏幕空间点大小。
- `mesh opacity`：控制点云下方 FLAME 表面的不透明度。
- `Reset view`：恢复默认 `Appearance` 视图。
- `timestep`：查看导出的 FLAME 参数序列中的某一帧。
- `Play`：连续推进 motion preview。
- `metric`：在 expression、jaw、eyes、neck、head rotation、translation 曲线之间切换。

### 参数理解顺序

1. 先看 `Appearance` + `RGB`：建立全局认识，把它理解成围绕 FLAME-driven head 优化出来的一层 Gaussian cloud。
2. 打开和关闭 `FLAME mesh`、`wire`：FLAME mesh 是可控的基础表面，Gaussians 是贴在它周围的 appearance layer。
3. 切到 `Binding`：理解每个 Gaussian 都绑定到某个 FLAME face 上，所以运动来自被驱动的 FLAME surface，而不是每个点自由漂浮。
4. 切到 `Opacity`：观察哪些 Gaussians 更可能主导可见性。高 opacity 的点通常对最终外观影响更大。
5. 切到 `Scale`：观察哪些区域的 Gaussian 尺度更大。这里是结构视图，不是照片级 splat renderer。
6. 点击 `Play` 或拖动 `timestep`：把 `flame_param.npz` 和可见运动联系起来。动画 mesh 展示 expression、jaw、eyes、neck、head rotation 和 translation 如何驱动 FLAME base；Gaussian 点层展示围绕这个 base 学出来的 appearance layer。
7. 谨慎比较浏览器输出和官方 GPU rendering。这个 viewer 只是轻量浏览器学习工具。

# 3D Viewers

这个仓库收集面向 3D 视觉和数字人学习的轻量可视化工具。

英文默认文档见：[README.md](README.md)

## 仓库结构

```text
viewers/
  flame/
```

## 运行环境

使用 Python 3.12。

```bash
cd /Users/zhangjinyang/code/cosmicrealm/3d-viewers
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

浏览器 UI 是静态网页。前端使用 Three.js CDN，第一次打开页面需要能访问 Three.js package。

## FLAME

### 预览

![FLAME Browser Regions 截图](assets/screenshots/flame-browser.png)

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

1. 先打开 `Regions`，理解 FLAME 的 face、lips、eye region、ears、neck、scalp、boundary 等语义区域。
2. 展开 `Shape PCA`，只调前 10 个维度，观察身份、脸宽、颅顶、下巴、脖颈基座的整体形变。
3. 展开 `Expression PCA`，只调前 10 到 20 个维度，观察嘴、眼、鼻唇沟附近的局部变化。
4. 回到 `Pose`，单独调 `jaw`、`eye L/R`、`neck`，把它和 expression 的区别分开。

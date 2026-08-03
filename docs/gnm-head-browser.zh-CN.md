# GNM Head 浏览器模块

这个模块实现的是 Google 当前公开的 **GNM Head v3.0**，不是未发布的完整
人体 GNM。浏览器直接执行完整的 17,821 顶点头部模型，包括 253 维身份、
383 维表情、4 个关节的 LBS、眼球、牙齿与牙龈、舌头、20 个面部区域和
68 个 barycentric landmarks。

## 核心计算

身份参数 `β` 和表情参数 `ψ` 先在线性空间中生成 bind pose：

```text
V_bind(β, ψ) = V_template + Σ_i β_i S_i + Σ_k ψ_k E_k
J_bind(β) = J_template + Σ_i β_i J_i
```

四个关节的 axis-angle 经过 Rodrigues 公式和前向运动学，再执行线性混合
蒙皮：

```text
v_world = Σ_j w_j [R_world,j v_bind + J_world,j − R_world,j J_bind,j]
```

GNM v3.0 的 pose-correctives regressor 全零。导出器会严格检查这一点，
所以浏览器没有忽略任何非零的姿态形变项。

两个大体积 basis 采用逐分量对称 int8 量化；template、关节 identity basis、
skinning weights、landmark weights 与变换仍为 float32。固定导出的采样最大
误差为 `0.253145 mm`，平均误差为 `0.028881 mm`。

## 资产来源

原始模型复用了远程 OralGS 已有文件，没有重新下载：

```text
/vepfs-d-data/q-xbyd/cv/users/zhangjinyang/code/local/OralGS/
  data/raw/source_archives/gnm_head-050df97.npz
```

| 资产 | 字节数 | SHA256 |
| --- | ---: | --- |
| 原始 `gnm_head.npz` | 53,305,389 | `37fd7fc3e61cf4d50d513dd13cb963898c604065b6055a1adc0b354fd71030df` |
| `gnm_head_web.bin` | 34,938,752 | `653c8490a8e89141323a3044d8d8353b9510dd72008c5d9eeadf8cd595d044f0` |
| `gnm_samplers_web.bin` | 2,731,824 | `827fc7850022cbc62d4401c6f6782b876c4dfa48f2a6f446d9644b0ba2b8122b` |

GNM 固定 commit 为 `050df97c77e6d8d7e9a9bd65ebfc34aec22382ab`；语义
采样器来自 `xrblocks/assets-gnm` commit
`8480138a42ae746a2f7c9808a51ef23af7648653`。两者都是 Apache-2.0，
详细 attribution 见 `viewers/gnm-head/THIRD_PARTY_NOTICES.md`。

## 导出与运行

```bash
python viewers/gnm-head/export_gnm_web.py \
  --model models/GNM/gnm_head.npz \
  --landmarks viewers/gnm-head/data/head_sparse_68.txt \
  --out viewers/gnm-head/public/assets/gnm_head_web.bin \
  --source-commit 050df97c77e6d8d7e9a9bd65ebfc34aec22382ab

python -m http.server 8769 -d viewers/gnm-head/public
```

- 普通入口：`http://127.0.0.1:8769/`
- 固定 Anatomy 截图：`http://127.0.0.1:8769/?mode=anatomy`
- 连续特征演示：`http://127.0.0.1:8769/?demo=1`

### 连续特征循环

这段 16 秒循环沿用 FLAME viewer 直接驱动参数的思路，但换成 GNM 的局部分组
和内部解剖结构：

1. `eyes`：左右眼区前两个分量与左右眼球 joint yaw、pupils 分量协同变化；
2. `lower-face`：下半脸主分量连续起落，同时切到 `Face Regions` 标出作用范围；
3. `teeth`：lower-face 组合打开嘴部，两个 teeth identity 分量连续变化，上下
   齿列和牙龈保持可见；
4. `tongue`：在张口状态下驱动 `tongue_mean` 与 `tongue_000` 向前伸展，最后
   精确回到 neutral。

`demo-timeline.js` 单独保存无依赖的阶段和参数映射。每一段使用在边界处归零的
sine-squared envelope，因此切换观察材质时几何不会跳变；循环完全确定，不调用
随机 sampler。`window.__gnmViewerDebug` 在演示时额外提供 `demo`、`demoPhase`
和归一化 `demoProgress`，用于浏览器验收。

## 控件

- `Sample`：按发布模型的 gender × ethnicity 条件采样身份，20 类表情采样、
  随机混合和 neutral reset。
- `Identity`：真实 `head / eyes / teeth` 分组；每组默认只创建前 10 个 slider，
  其余按需展开。
- `Expression`：真实 `left_eye_region / right_eye_region / lower_face_region /
  tongue / pupils` 分组。
- `Pose`：neck、head、左右眼四关节 axis-angle，以及 XYZ translation。
- `Inspect`：`Solid / Quad Wire / Anatomy / Face Regions / Skeleton /
  Landmarks`，并可独立隐藏六个解剖部件。
- `Demo`：眼睛、下半脸、牙齿和舌头参数的确定性连续曲线，并配合小幅相机
  偏航表现内部深度。

身份 sampler 只反映官方发布数据中的二元 gender 和四个宽泛 ethnicity 条件，
不能代表完整的人群身份空间；页面已明确展示这一限制。

## 与 FLAME 的关键区别

| 项目 | GNM Head v3.0 | 当前 FLAME viewer |
| --- | --- | --- |
| 几何范围 | 完整头部及眼球、牙齿/牙龈、舌头 | 头颈外表面 |
| 顶点 | 17,821 | 5,023 |
| 基础拓扑 | 17,662 quads | triangles |
| 身份 / 表情 | 253 / 383 | 300 / 100 |
| 关节 | neck、head、左右眼 | neck、head、jaw、左右眼 |
| 下颌运动 | lower-face expression，没有 jaw joint | 独立 jaw joint |
| 语义采样 | 官方 identity/expression decoder | 当前仓库未提供 |
| 浏览器资产 | tracked int8 GNMW | 本地生成 JSON |

GNM 更适合学习稠密的内部面部解剖和发布的语义参数分布；FLAME 更适合理解
显式 jaw joint，并连接现有数字人 pipeline。

## 建议学习顺序

1. 用 `Solid` 建立完整头部与脖颈的整体认识。
2. 用 `Quad Wire` 看真实 quad 边，确认参数只移动顶点、不改变连接关系。
3. 用 `Anatomy` 和部件开关依次检查眼球、牙齿/牙龈和舌头。
4. 用 `Face Regions` 把局部表情 basis 对应到 20 个面部区域。
5. 依次单独调 head、eyes、teeth identity 组。
6. 分别调眼区、lower face、tongue 和 pupils expression 组。
7. 用 `Skeleton` 独立旋转 head 与眼球，并注意 GNM 没有 jaw joint。
8. 最后用 `Landmarks` 和语义采样检查组合形变下的绑定稳定性。

## 验证

```bash
python tests/test_gnm_web_export.py
python tests/test_gnm_viewer_contract.py
node --test tests/gnm_demo_timeline.test.mjs tests/gnm_model.test.mjs tests/gnm_real_asset.test.mjs
```

真实资产测试使用远程固定版本的官方 `gnm.shape.gnm_pytorch` CPU 前向生成
参考点，覆盖 neutral、identity-only、expression-only 和 identity + expression +
pose。浏览器验收还覆盖六种模式、部件开关、语义采样、姿态与 reset、demo、
移动端布局、加载状态和 console error。

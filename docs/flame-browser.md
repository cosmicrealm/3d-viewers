# FLAME Browser 说明

FLAME Browser 是一个静态网页工具，用来直观看 FLAME 头部模型的可控参数。它不是完整训练框架，而是一个帮助理解模型参数空间的浏览器：

- `Shape PCA`：身份/头型相关的主成分，当前导出 300 维。
- `Expression PCA`：表情相关的主成分，当前导出 100 维。
- `Pose`：头、脖子、下颌、左右眼和整体平移的直观控制。
- `Solid / Wire / Regions`：分别查看光滑网格、拓扑线框和 FLAME 语义区域。

## 为什么不提交模型文件

FLAME 官方模型需要在官网注册并接受许可协议后下载，不能直接放进公开 GitHub 仓库。`flame_data.json` 是从 FLAME `.pkl` 导出的浏览器数据，也属于模型派生数据，并且体积较大，所以同样不提交。

## 推荐目录

```text
models/FLAME2023/
  flame2023.pkl
  FLAME_masks.pkl
```

如果你把模型放在其他位置，运行导出脚本时显式传入 `--model` 和 `--masks` 即可。

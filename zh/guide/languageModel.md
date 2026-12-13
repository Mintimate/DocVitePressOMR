---
layout: doc
title: 设置语言模型
aside: true
---

# 设置语言模型
实际上，Rime 是自带一个语言模型的，也就是平时我们所说的“[八股文](https://github.com/lotem/rime-octagram-data)”，也就是在词典设置时候，可以选择的配置参数：
```yaml
---
name: rime_mint                  # 注意name和文件名一致
version: "2024.02.11"
sort: by_weight
use_preset_vocabulary: false     # 是否启用预设的“八股文”模型
# 此处为 输入法所用到的词库，既补充拓展词库的地方
# 雾凇拼音词库，由Github Robot自动更新
import_tables:
  - dicts/custom_simple          # 自定义
  - dicts/rime_ice.8105          # 白霜拼音 常用字集合
  - dicts/rime_ice.41448         # 白霜拼音 完整字集合
  - dicts/rime_ice.base          # 白霜拼音 基础词库
  - dicts/rime_ice.ext           # 白霜拼音 扩展词库
  - dicts/other_kaomoji          # 颜文字表情（按`VV`呼出)
  - dicts/rime_ice.others        # 雾凇拼音 others词库（用于自动纠错）
  # 20240608 Emoji完全交友OpenCC，不再使用字典作为补充
  # - dicts/other_emoji            # Emoji(仅仅作为补充，实际使用一般是OpenCC生效)
...
```

但是，rime 自带的“八股文”，实际上也是 Lite 版本：[https://github.com/rime/rime-essay](https://github.com/rime/rime-essay)。所以，实际的效果有限，好在我们可以自定义语言模型。

这里推荐大家可以使用 [万象拼音模型](https://github.com/amzxyz/RIME-LMDG)。

## 使用效果
首先，我们看看没有安装万象拼音模型的效果：

如果我们想输入：`渐渐地就不在意了`，对应码字 `jian jian de jiu bu zai yi le`。如果没有万象拼音模型，可能会出现：

![没有万象拼音模型](/image/guide/noLMDG.webp)

> （「不/在意/了」被理解成了「不再/一乐」）

使用了万象拼音模型后，效果如下：

![有万象拼音模型](/image/guide/withLMDG.webp)

也就是对于句子和词组的识别更加准确。

## 安装万象模型

安装万象拼音模型，需要下载对应的文件，然后将其放入 Rime 的配置目录内。首先打开[万象拼音模型的 Github 仓库发布地址](https://github.com/amzxyz/RIME-LMDG/releases)，下载最新的版本：

![下载万象拼音模型](/image/guide/downloadLMDG.webp)

::: info 镜像加速信息

如果你无法访问 GitHub，或者下载过慢；那么可以使用薄荷提供的镜像下载（感谢 [CNB](https://cnb.cool) 提供的算力和存储支持；自动同步最新版本 万象模型 : 
- [万象模型「wanxiang-lts-zh-hans.gram」（镜像自 GitHub Release）](https://cnb.cool/Mintimate/rime/oh-my-rime/-/releases/download/latest/wanxiang-lts-zh-hans.gram)

:::

之后，移动配置文件到 Rime 的配置目录内，比如 macOS 鼠须管的配置目录：`$HOME/Library/Rime/`：

![移动配置文件](/image/guide/moveLMDG.webp)

这里，我们下载的语言模型文件是：`wanxiang-lts-zh-hans.gram`，所以我们如果要在`薄荷全拼（rime_mint）`中使用，可以在`rime_mint.custom.yaml`中添加：

::: info 参数说明
自 **2026-05-21** 起，grammar 参数已更新。由万象作者基于实际语料标注和调试后，更新了 collocation_penalty、non_collocation_penalty、rear_penalty 三个参数，以获得更佳的句子与文字正确率。
:::

```yaml
patch:
  # 语言模型
  "grammar/language": wanxiang-lts-zh-hans
  "grammar/collocation_max_length": 8
  "grammar/collocation_min_length": 2
  "grammar/collocation_penalty": -16
  "grammar/non_collocation_penalty": -8
  "grammar/weak_collocation_penalty": -100
  "grammar/rear_penalty": -20

  # translator 内加载
  "translator/contextual_suggestions": true
  "translator/max_homophones": 7
  "translator/max_homographs": 7
```

最后，重新部署即可。

如果你想直接修改 `rime_mint.schema.yaml`，可以直接这样修改：

![修改配置文件](/image/guide/modifySchemaWithLMDG.webp)

## 如何确认语言模型已生效

重新部署后，切换到配置了模型的薄荷拼音方案，在中文模式下输入 `/mx`。如果看到 `〔语言模型已生效 · wanxiang-lts-zh-hans.gram〕`，说明自检时模型参与了造句。按 `Esc` 退出查询。

只有输入 `/mx` 时，`model_status` 才会比较几组短句的语法评分，检查模型能否参与造句。自检不读写用户词典。修改配置或更换模型文件后，请重新部署再查。

| 提示 | 如何处理 |
| --- | --- |
| 未配置语言模型 | 检查当前方案的 `.custom.yaml`。薄荷全拼用 `rime_mint.custom.yaml`，小鹤双拼用 `double_pinyin_flypy.custom.yaml`。 |
| 模型文件缺失或不可读 | 核对提示中的文件名和 Rime 用户目录里的文件名。`grammar/language` 应填写文件名去掉 `.gram` 后的部分。 |
| 模型文件格式异常 | 重新下载模型，确认拿到的是 `.gram` 文件。 |
| 模型未确认，请检查 Octagram | 检查 Octagram 插件和 Rime 日志。自检短句也可能没有命中模型，仅凭这条提示无法断定加载失败。 |
| 当前环境无法验证语言模型 | 当前环境可能缺少自检所需的 Lua 接口，请查看 Rime 日志确认加载结果。 |

在 Fedora 上，可以用 `rpm -q librime-octagram` 检查[独立的 Octagram 软件包](https://packages.fedoraproject.org/pkgs/librime/librime-octagram/)。如果尚未安装，可执行 `sudo dnf install librime-octagram`，然后重启输入法并重新部署。

## 使用建议
建议喜欢打长句的小伙伴，可以加载万象拼音模型，这样对于长句的识别更加准确。

## 参考
- [V2ex -- 感觉 Rime 的分词和搭配很成问题啊](https://www.v2ex.com/t/1097614)
- [Emacs China -- 为rime的输入方案启用语言模型](https://emacs-china.org/t/rime/28508)
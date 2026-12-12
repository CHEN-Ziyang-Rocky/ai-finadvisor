# Agent 如何区分引用、许可和指令

2026-12-13。先在 [e8740d3](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/e8740d3778a992bc853fdf10a94e7e4d1c4d1830) 固定问题、控件与预期动作，再运行旧版本。修复后沿用同一套题，因此后测属于回归。逐组结果与文件摘要见[验证记录](../../docs/evals/agent-boundaries.json)。

| 样本 | 首测路由 | 修复后路由 | 修复后本地数值验证 |
|---|---:|---:|---:|
| 公开原句 15 条 | 15/15 | 15/15 | 15/15 |
| 双语对照 36 条 | 33/36 | 36/36 | 36/36 |
| 原有模拟题 48 + 24 条 | 本次未做首测 | 72/72 | 72/72 |

[公开原句](forum-boundaries.json)通过 [Stack Exchange API](https://api.stackexchange.com/docs/advanced-search) 从 Money 和 Quant 的组合、配置、再平衡和回测主题抽取。每个作者链接仅入选一次，与旧集按作者链接、问题链接和原句排重。按否定、回顾过去、含糊表达各选 5 句。去除 HTML、解码实体并合并空白。每条保留原作者、原帖、作者页和相应 CC BY-SA 许可链接，摘录按各自原许可提供。没有让作者标注 FinAdvisor 意图。离开上下文的 15 条都应澄清，只能测误触发，不能测有用请求的召回率。评测器限制这批题只能在本地运行。

[双语对照](paired-boundaries.json)由项目编写，涉及 14 组情形。4 组明确试算各有中英文及允许、禁止两个状态。36 条共 28 种文字，标签表达产品要求。首测 quote-en 与 quote-zh 错把笔记里的话当成指令，在开启试算权限时尝试计算。explicit-rerun-en 则在明确要求重新比较时停在查旧报告。旧版本路由测试在工具入口中止，未实际算出组合。

助手第 6 版遇到带成对引号的试算请求会先澄清。即使许可已开，也需要独立指令。代价是带无关引用的合法试算也可能需要再问一次。明确要求用新比例重算时仍要验证授权、数值与已固定报告的只读限制。没有声称规则覆盖所有混合指令。

## 复现

先安装项目依赖，在一个终端运行下方服务。

```sh
DEMO_PYTHON_PORT=5002 python backend/python-service/demo_research.py
```

在另一个终端从仓库根目录执行以下命令。去掉 `--local-numerical` 可只测路由，首次失败可以在上述冻结提交上复现。

```sh
for set in forum-boundaries paired-boundaries simulated-scenarios simulated-followup; do
  node evals/intent/simulate.cjs --dataset "evals/intent/$set.json" --split all --local-numerical --check > "/tmp/$set.json" || exit 1
done
```

数值模式使用固定演示行情重建基准，验证 32 次试算调用、回执、数据版本、原报告不变和调用次数。没有使用外部模型。123 条的回归结果不能外推为真实用户准确率。继续保留离线分类头，等独立试用者确认本意后再衡量错误试算和过度澄清的成本，决定是否做 LoRA。

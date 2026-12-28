# FinAdvisor 三分钟面试演示

**开场**　“如果苹果跌了 20%，我的组合会损失多少？降低单股上限，又要付出什么代价？我做了一个能把每个答案追溯到计算记录或原始文件的组合体检工具。”

## 现场操作

用新访客会话打开 [公开演示](https://finance.imrocky.com/)。全程使用[固定样例](../backend/demo/example.json)，无需账户、上传文件或调用付费模型。

| 时间 | 点击 | 讲解要点 |
|---|---|---|
| 0:00–0:35 | **View sample report → Explain my risk → Stress test a stock** | 七只候选股中有五只实际持仓。AAPL 占约 41.3%。假设其余价格不变，AAPL 下跌 20% 对组合的直接影响约为 −8.27%。这一步可以手算核对。 |
| 0:35–1:15 | **Compare a 35% cap**，看 **Saved strategy** 与 **Trial** | 上限从 50% 降至 35%。同一段 24 个月滚动回测中，月末最大回撤从 −16.14% 缩小到 −15.27%，年化增长也从 25.21% 降到 24.69%。预览保留原报告，只有点 **Save as new version** 才更新当前配置。演示时跳过保存。 |
| 1:15–1:50 | **Simulate both → Simulate both portfolios** | 保留默认十年期，比较两组权重在三种情景下的表现。展示今天购买力口径的目标、达标路径占比和中途回撤。默认按三个月一段重抽历史收益，模拟 500 条路径。换目标或假设，结果就可能变化。 |
| 1:50–2:25 | 侧栏 **Research Assistant → Search financial sources → Amazon vs. Alphabet** | 请面试官在 SEC 年报核对 FY2025 营业利润。单位为百万美元，Amazon 为 79,975，Alphabet 为 129,039。再问 `Tesla FY2030 revenue in USD millions?`，展示资料不足时如何处理。 |
| 2:25–3:00 | 展开 **Recorded demo · DeepSeek and local workflow → Decline a trial** | 这是另一份样例的历史回放。即使已允许试算，用户明确要求暂停时，两条路径都只查看报告。切到 **Request a trial**，展示两条路径生成相同的试算回执，以及各自耗时与模型调用次数。 |

## AI 岗位可替换的 35 秒演示

把最后一段换成[历史事件研究](https://finance.imrocky.com/evaluation#events)，不需要登录或调用付费模型。

1. 打开 [NVIDIA 20 日案例](https://finance.imrocky.com/evaluation#events/0001045810-25-000082/20)，展开 **Compare horizons and market sensitivity**。说明同一时间段，直接减去大盘得到 +10.56 个百分点，按历史市场敏感度计算的每日异常收益累计为 −3.86%。两个数字使用不同参照与累积方式，无法把涨跌全部归因于公告。
2. 点 **See the AI accuracy check**，再点 **Inspect the META disagreement**。我先固定参考标签，模型只看到公司和短句。28 条中有 27 条一致，管理层的正面描述被模型判为信息不足。实际有 11 条模型判正面，下一交易日跑赢大盘的只有 4 条。
3. 如果追问怎么发现评测本身的问题，展开 **Why the $1 million difference at Alphabet?**。模型读出的值与公告一致，但年报减去九个月累计值多出 100 万美元。原来 41/42 的得分保留，另列公告核验结果，并提供三份来源。

[逐题输入与复现说明](../evals/events/study/README.md)中记录了样本选择、窗口计算、单份标注局限与后续批次。简历可以写做了有真实证据的模型评测和历史事件研究，避免把语气一致率写成预测股价的准确率。

## 也可以用 40 秒展示事件风险助手

1. 从[英伟达出口限制试算](https://finance.imrocky.com/tools/assistant?event=nvda-export)开始。**1D** 下有三个先例。选择 [H20 原公告](https://finance.imrocky.com/tools/assistant?event=0001045810-25-000082)，只有两个更早的先例。选取过程只看公司、事件、时间与窗口完整性，不能偷看涨跌来选案例。
2. 展开第一张案例的 **How each holding contributed**。示例里英伟达约占 14.80%，首个完整交易日跌 6.87%，贡献约 −1.02 个百分点。同期整组重放为 −3.77%。点击 **Test -6.87% on NVDA alone**，解释只动一只股票的假设。改选下跌 10% 时约为 −1.48%，可与已有 MCP 单股试算交叉核对。
3. 如果面试官追问为什么用规则，展示 [Meta 的多事项公告](https://finance.imrocky.com/tools/assistant?event=0001628280-26-066700) 和 [两轮模型分歧及修复记录](../evals/events/risk/README.md)。模型可以提示两段公开材料有哪些可比性问题。计算、引用、时间约束和已核对的风险提示由代码控制。无需把用户持仓发给模型。

## 用 40 秒说清检索与模型的区别

1. 打开[苹果补充公告](https://finance.imrocky.com/events#history/0001140361-26-035325)，沿 Filing timeline 回到 4 月原件。说明系统按 SEC 受理编号增量保存，9 月披露的薪酬信息不会提前写入 4 月的比较。
2. 打开[匹配评测](https://finance.imrocky.com/evaluation#matching)。过去按时间截断，亚马逊同一轮融资的欧元公告挤掉了美元公告。点 Replay AMZN 展示按币种排序、再合并融资批次后的第一条。原题找回 26/28→28/28。换成外部公司并加上未参与排序的浮息条件，前三命中 24/33→32/33。说明为什么还保留百事漏选。
3. 点 AI review。新旧提示词对 84 对外部案例都答对 70 对。新版把证据不足识别从 13/22 提高到 21/22，同时多了 5 次不必要的弃答。点 Regressed 查看原件，说明为何暂缓替换。原七家公司 81/84 是另一批题的二分类成绩，可在 Original benchmark 查看。新题按公司隔离，仍是项目内部标签。

如果被问到样本偏差，展开 **AI decisions by issuer**。8 对正文只指向附件的样本都来自 Verizon。删去这家公司的全部 12 对后，原版得分为 64/72，候选为 60/72。这个事后检查说明下一批要补哪些样本。预先约定的上线标准仍以完整评测为准。

可用于英文简历的表述

- Improved top-three retrieval from 24/33 to 32/33 eligible bond queries on held-out issuers using a currency-first ranker and a stricter rate-type evaluation. Compared DeepSeek prompts on 84 separate SEC filing pairs and retained the original after measuring excess abstentions.

## 面试追问

**怎样防止回测偷看未来？** 每月用此前 60 个月重新估计权重，再用下月真实收益评分。两种策略都按交易金额计 10 个基点成本。今天选定股票池仍有选择偏差，短期结果无法证明长期优势。[试算记录](../tools/research-mcp/example-trial.json)

**为什么保留本地流程？** 服务端限制可用工具，核对授权、参数和证据，数值由计算服务生成。修复后，24 个合成问题各重复三次，两种模式均通过 72/72 次回归检查。历史 p95 耗时为本地 0.734 秒、DeepSeek 5.069 秒。该组题已用于调试，不能推算真实用户准确率。[评测过程与失败案例](../evals/intent/SIMULATION-RESULTS.zh-CN.md)

**为什么没上微调模型？** [意图分类实验](evals/phase5-intent.json)冻结多语言 E5，只训练分类头。24 道挑战题中答对数从 10 增至 16，但把用户意图误判成要求试算的次数从 2 增至 5。因此暂缓上线。检索另测，[45 个有答案问题的目标来源均进入前三，12 个无关问题均拒答](../evals/retrieval/PRODUCT-CHECKS.md)。

**简历里的家庭模型预测什么？** 用美联储 SCF 中选定风险资产占所选金融资产的比例做行为代理，无法直接测量心理承受力。它与助手的提问意图分类是两个独立任务。

- [现用 Extra Trees](../backend/python-service/risk_pipeline.metrics.json) 在 2022 年按家庭分组，避免同一家庭的多份插补记录跨集合。留出 900 户，MAE 为 0.1927，即平均绝对误差约 19.27 个百分点，训练均值基线为 0.2991。[重新下载公开数据重训](PRODUCT-FINAL-PLAN.zh-CN.md)得到 0.1937，两个版本都约为 19 个百分点。请注明版本。
- [独立跨年实验](evals/scf-time-validation.json) 用 2019 年数据按家庭做五折选型，选出直方图梯度提升模型。冻结后在 2022 年评估，MAE 为 0.1805，有 1,088 条原始预测超出 0–1。两次评估均未加调查权重，切分方式不同，不能直接宣称提升。线上仍用 Extra Trees。

## 英文简历备选

**Software Engineer**

- Built a portfolio risk dashboard with React, Express, Flask and MySQL, separating read-only previews from saved versions and linking reports to reproducible calculation IDs.
- Implemented constrained portfolio optimization with SciPy SLSQP and a 24-month walk-forward comparison with trading costs. Added Playwright checks for previews, explicit saves and stale results.

**AI Engineer**

- Integrated DeepSeek function calling with permission checks and evidence validation. Benchmarked local and model-assisted workflows on 24 synthetic prompts over three runs, tracking unintended actions, latency and API usage.
- Trained an Extra Trees regressor on Federal Reserve SCF data to estimate observed risky-asset share, achieving approximately 0.19 MAE versus a 0.30 mean baseline on 900 held-out households.

**现场备查**　[浏览器验收脚本](../evals/product/journey.cjs) · [检索测试命令](../evals/retrieval/PRODUCT-CHECKS.md) · [四个只读 MCP 工具](../tools/research-mcp/README.md) · [三个 Skills 的本地插件](../tools/finadvisor-plugin/README.md)

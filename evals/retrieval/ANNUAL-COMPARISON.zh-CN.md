# 两家公司、两个财年的年报比较

[比较页](https://finance.imrocky.com/filings?compare) · [研究助手](https://finance.imrocky.com/tools/assistant#financial-sources) · [冻结题集](annual-pairs.json) · [提取器](../../tools/research-desk/annual_facts.py) · [计算器](../../backend/assistant/library/annual.js)

## 用法

在比较页选择两家不同的公司、一个指标和一对相邻财年。也可以在研究助手的 Search financial sources 中输入 “Compare Apple and Microsoft revenue FY2024 and FY2025” 或“苹果和微软2024和2025财年营收分别是多少？”。英文年报是证据来源。中文入口只处理有限的公司、年份和指标表达，未训练中文全文模型。

浏览器在本地运行计算。研究助手与打包的 MCP 工具 search_research_library 复用同一实现。明确的两公司两年请求由规则解析并直接执行。即使允许模型选择证据，这条路径仍不调用模型。旧的单公司、单年和季报查数保留独立的文库范围。

## 口径与拒答

- [年报数据](../../backend/assistant/library/annual.json)取自八份选定的 SEC 10-K。AAPL、MSFT、COST 提供 FY2024–2026，AMZN、GOOGL、META、NVDA、TSLA 提供 FY2023–2025。年报可能收录前两个财年的比较列，不表示拥有各年度的独立报告或最新修订。
- 仅接受合并报表的营收或营业利润，单位为百万美元。Costco 营收包含会员费。按 Inline XBRL 上下文核对币种、量级、日期和分部维度。筛选包含净利润及每股收益的合并报表。每份必须提取三个连续年度、每年两项金额。超出已知结构、出现重复或负号等未支持格式时停止构建。
- 完整回答需要四个金额。每项带公司、起止日、报表版本、标签及 SEC 单元格链接。缺少共同年份时清空旧结果，用户自己确认可用年份。风险链接指向来源报告的 Item 1A，未自动生成风险归因。
- 金额变化等于期末减期初。增长率为变化额除以期初，期初为零或负值时不显示比例。两家增长率之差按未舍入的数值计算并以百分点显示。各公司财年起止日可能不同。

## 2026-12-19 复核

[题集提交 a2b2736](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/a2b2736) 在新增计算流程之前固定。项目自编功能回归题用于验证原先三条候选的上限和新流程的覆盖情况。旧流程用原始检索器和 LangGraph 复跑。新流程逐项核对四个数据键、日期、金额、来源、单位和计算结果。

| 验收项 | 原流程 | 新流程 |
|---|---:|---:|
| 能完整返回四个金额的比较题 | 0/12 | 12/12 |
| 缺年份、币种不符、分部、预测等题正确拒答 | 16/16 | 16/16 |

这些问题参与开发，不能用来估计独立用户的准确率。额外遍历 164 种有序有效配置，包含左右交换。将新下载的八份 10-K 与快照比对，八份 HTML 的完整文件哈希均不同。按结构重新提取的 48 个金额、日期、概念和单元格定位与快照一致。其中 28 个金额可与已有的人工整理文库交叉核对。其余 20 个没有第二套人工标签。只读核对不更新任何基准。

## 复现

在项目根目录安装后端及 MCP 的锁定依赖后运行以下命令。

```sh
node evals/retrieval/annual-check.cjs
node --test backend/tests/annual.test.js
npm test --prefix tools/research-mcp
```

按照 [SEC 检索实验](sec/README.md)准备工作目录 raw 下的年报 HTML 和 Python 环境，使用 lxml 6.2.1。下列命令中 WORK 指工作目录。第一条对重新下载的文件执行只读比对，打印哈希变化，任何提取字段变化都会报错。第二条只适用于保存的原始字节快照，强制检查原始 SHA-256。

```sh
python tools/research-desk/annual_facts.py "$WORK" --audit
python tools/research-desk/annual_facts.py "$WORK" --check
```

无参数生成模式同样强制检查原始哈希。前端在 start、test、build 前复制公开的计算器和快照。插件 0.4.0 的打包测试启动隔离的 MCP 进程，桌面端旧版不会自行升级。

# 每周行情与月度计算

2026-12-12 · [查看本周行情](https://finance.imrocky.com/demo#weekly) · [公开数据状态](https://finance.imrocky.com/api/assets)

## 数据从哪里来

[Yash 发布的 S&P 500 每日数据](https://www.kaggle.com/datasets/yash16jr/s-and-p500-daily-update-dataset)可以通过 Kaggle 公开下载接口获取，不用付费或填写 API 密钥。下载器先核对[数据集元数据](https://www.kaggle.com/api/v1/datasets/view/yash16jr/s-and-p500-daily-update-dataset)，要求公开、编号 6459880、路径匹配、版本为正整数、许可字段为 CC0: Public Domain。随后按该版本下载，保存来源、压缩包和输出 CSV 的 SHA-256。

采用发布者标明的 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) 作为公开使用依据。CC0 只涉及发布者有权放弃的权利，不能为第三方权利背书。上游没有完整披露行情供应链或分红、拆股处理。本站提供基于 Close 的研究结果和周涨跌幅，不宣称获得交易所授权或提供经验证的总回报。免费社区数据没有持续可用承诺。旧 Yahoo 自动下载仍受单独许可检查约束，本次没有开启。

## 更新和使用

- 已有应用任务每天检查一次。按纽约日期，周六起取上一个周五及以前的完整交易日。遇[纽交所常规休市日](https://www.nyse.com/markets/hours-calendars)退回前一交易日。临时停市缺数据时等待复核。错过更新会在下次任务重试。周和月均已更新时跳过网络与重启。
- 若月末早于下一个周五，月初补一次刚结束的月份。周涨跌取相邻两周最后交易日收盘比值减一。月度模型只使用完整月度收益。首页实时读取最新发布版本，免登录的组合演示使用固定的 2026 年 9 月案例，登录后使用新月度数据。
- 以本周来源全量重建，禁止把历史调整方式不同的数据拼接。原股票 ID 保留，名称变更沿用已核实映射。新股票缺少行业分类就标为 Unknown。退出覆盖的列留空，旧报告保留原回执。重新出现的停用代码先审核身份，避免代码复用。
- 校验结构、文件大小、日期、数量、价格、成交量、历史重叠收益相关性、七只核心股票、末日覆盖及至少 450 个可计算标的。成交量为零不当成有效收盘价。缺月不前向填充。未核实的大幅跳变暂停相应股票，核心股票异常则整版暂停。
- 写入前备份，单独重启 FinAdvisor 计算服务并复核实际加载版本与日期。重启或核对失败恢复原始 CSV 与元数据。迁移前版本单独保留，后续开放数据备份按周轮转四个槽位。原始行情文件不进 Git。

## 首次验证记录

|检查项|结果|
|---|---|
|来源版本|685，2010-01-04 至 2026-12-11，共 4,262 个交易日|
|输入压缩包 SHA-256|3992fab9908eed57de48ccec0412e7df6075eab89bb4657a251bd76c43394d8e|
|服务器候选版本|503 只有新行情，DHR 沿用历史异常停用状态，502 只有周涨跌，493 只满足研究条件|
|历史对照|463 只与服务器原始有效历史完成比对，最近最多 756 个日收益的相关性最低超过 0.9999。重叠相符不能证明未来复权处理正确|
|研究窗口|截至 2026-11-30，默认 60 个月始于 2021-12-31。虚拟配置及三情景模拟均复核该日期|
|校验隔离|1 条历史开高低关系异常，保留收盘价，清空该条开、高、低字段|
|周切换|同一版本分别截至 12 月 4 日和 12 月 11 日连续回放，与直接重建 12 月 11 日的校验值一致。该回放不代表观察了两次实际定时运行|

旧股票池中的以下 25 只暂时不能继续计算。未用零收益填补，也没有把它们的仓位转给其他股票。

`AES BLDR BWA CAG CE CPB CTVA CZR EMN ENPH EPAM FMC KMX KVUE LKQ LW MHK MKTX MOH MTCH PAYC POOL TAP TECH TFX`

## 复查与维护

从项目根目录，在已有参考 CSV 和元数据的环境中运行。当前入口保留按家庭画像、模拟和研究的现有服务配置。

```sh
python scripts/test-python.py
python backend/python-service/open_market.py
```

第二条命令仅验证需要更新的候选版本。首次正式切换使用 `python backend/python-service/open_market.py --activate`。后续沿用 `python backend/python-service/market_refresh.py --activate`，活动 CSV 的来源标记决定使用哪一个下载器。首次切换与例行发布均只在应用主机执行。检查 /api/assets 中的 weekly.through、weekly.version、as_of、freshness、dataset.dataset_id。延迟时保留原版，核对许可、来源字段、交易日和重叠差异，不修改日期绕过校验。

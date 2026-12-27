# 七姐妹事件与持仓风险提醒

## 2026-12-22 · 事件研究与 AI 评测

从 [Event watch](https://finance.imrocky.com/events) 或研究助手的历史研究链接进入 [Event study](https://finance.imrocky.com/evaluation#events)。选择公司、交易日窗口以及财报语气或其他事件类型，点一条公告查看 SEC 原文、时间和超额收益。展开 **Compare horizons and market sensitivity** 可比较四个窗口，点击 **Link to this result** 可分享对应的案例。页面只使用公共历史快照，链接不包含用户数据。

**基准如何计算。** 个股涨跌幅减掉同期美国大盘复合收益，差值用百分点表示。大盘用 [Kenneth French 日因子](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_factors.html)的市场超额收益加回无风险利率。个股使用[社区历史收盘价](WEEKLY-MARKET.zh-CN.md)，分红与复权处理仍有不确定性。盘前披露从上一交易日收盘算起，盘后披露从当日收盘算起。SEC 受理时刻可能晚于消息最初公开的时间。

**第二种比较。** 另以反应日之前第 140 至第 21 个交易日估计个股与市场的线性关系，跳过紧邻披露的 20 个交易日。每一天都用实际收益减去按该关系推算的收益，再把差额相加，得到累计异常收益（CAR）。2025 年 28 份业绩披露中，20 日窗口有 5 份在两种比较下方向相反。同期新闻、重复事项和窗口重叠都会影响结果。

**评测边界。** 英文短句语气和预定位表格上的数字提取分开计分。公司公告可以带有宣传性，单人次参考标注也会有偏差。评测没有测量真实市场情绪，不能直接说明线上新闻全文理解的准确率。详见[可复现说明、来源及反例](../evals/events/study/README.md)。

## 2026-12-20 · 正文与事件研究助手

**入口**　在「Event watch」展开「Read evidence & compare sources」。从持仓页面点「Research with these weights」会暂存本次组合，进入研究助手。直接打开「Research Assistant」后选择「Which company news affects my holdings?」，或在「Ask about my portfolio」中输入 Apple news。选定旧报告或启用上限试算时保持原来的研究流程。

**隐私与状态**　事件研究在浏览器编排公开证据和本人已有权限的组合。已登录或访客工作区通过既有的受保护接口读取最近组合。组合页交接只在前端内存保留一份按用户绑定的权重快照，历史记录仅含临时标识。刷新或切换身份后失效。后台事件服务不知道用户问题或权重。读取公开事件不会发起模型请求。

### 从新闻到证据

1. 标题分类后，仅处理七天内被标记复核的公司新闻。每轮最多四篇，每篇正文需通过 HTTPS 主机与路径、robots、响应大小、发布时间与可见正文检查。隐藏元素、脚本和可疑指令过滤。未能解析的页面不产生正文结论。SEC 和召回记录保留原有边界。
2. 按网站结构提取文章段落，按与标题的共有词、句长、位置和数字特征为句子排序。完整文章只在采集和排序时短暂处理，不在公共接口提供全文。标注的段号指清洗后的顺序。超过长度、过滤不通过或切分失败的句子可能遗漏。每篇保留一条主要证据与最多一条细节。
3. 后台 DeepSeek Flash 仅接收发行人名和从公开文章提取的候选句。限定模型选择证据编号及风险类别。无效编号或额外字段使整批降级为本地提取。固定检查问题依风险类别生成。每日四次预算与原有标题分类共享。应用每小时工作，六小时后复查正文。相同内容复用已有判断。失效或延迟的正文不参加助手当前检索。
4. 如果标题提及合作方，检查 [Micron 官方站点地图](https://investors.micron.com/Sitemap.ashx)、[Zipline 新闻室](https://www.zipline.com/newsroom)或同批公司文章。发布日相差至多三天，需正文存在双方名称及协议动作。对照共同主题、否定词、限定词、金额或年份。用连续 13 词片段的重合识别通稿。规则是初步筛查，可能漏掉其他币种、间接否定及近义改写。单独列示仅有一个来源、文字高度重复、合作方分别表述、需要人工检查四种状态。匹配范围只到协议是否提及，不能确认金额、结果或实际股价方向。
5. 客户端按公司、主题与当前持仓检索证据卡，显示直接敞口。用户选择的单股冲击乘以当前权重，按组合百分点报告。多个匹配时默认显示最近一条。没有映射成功的事件时返回空结果，不生成无来源的答案。

### 实测案例与复现

| 事件 | 旧版 | 新增证据与限制 |
|---|---|---|
| [Apple](https://www.apple.com/newsroom/2026/12/micron-and-apple-expand-partnership-with-american-made-memory/) 和 [Micron](https://investors.micron.com/news/press-release/2026/Micron-and-Apple-Expand-Partnership-with-American-made-Memory/default.aspx) | 只有标题语气 | 提取 Apple 正文 6 段，检测到两份发布的共同文字。按同稿处理。 |
| [Amazon](https://www.aboutamazon.com/news/company-news/amazon-zipline-drone-delivery-agreement) 和 [Zipline](https://www.zipline.com/newsroom/zipline-amazon-sign-agreement-for-drone-delivery-across-the-country) | 只有标题语气 | 提取 Amazon 正文 13 段。两方分别提及配送协议，不能据此认定未来收益。 |

上述为两组真实回放，无法估计总体准确率。测试命令包括 python3 -m unittest discover -s evals/events、node --test backend/tests/event-briefs.test.js 和 CI=true npm test --prefix frontend -- --watchAll=false --runInBand EventResearch。可在公开 /api/events 查看 brief.source、lead、detail、peer、check、checked 和 model。model 为空表示本地提取。旧标题模式的调用限制和日程由本节更新。

## 2026-12-19 · 初版交付范围

首页选择 Event watch 查看[公开动态](https://finance.imrocky.com/events)。在首页填权重并做风险体检，或打开已有组合，在体检下方查看对应公司。站内提示自动匹配页面中的组合，包括临时组合和试算组合。仅在当前标签页记录已读 ID。没有推送、交易、后台跟踪用户持仓或自动调仓。

### 证据与时效

| 来源 | 当前范围 | 时间口径 |
|---|---|---|
| [SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) | 七家公司的 8-K、10-Q、10-K 及 /A 修订，近 45 天 | EDGAR 接收时间。只读取元数据和项目编号。按[8-K 表格](https://www.sec.gov/files/form8-k.pdf)标示主题，5.02 还可能涉及薪酬。|
| [Apple](https://www.apple.com/newsroom/rss-feed.rss)、[Microsoft](https://news.microsoft.com/source/feed/)、[Amazon](https://www.aboutamazon.com/rss/feed.rss)、[Google](https://blog.google/rss/)、[Meta](https://about.fb.com/news/feed/)、[NVIDIA](https://nvidianews.nvidia.com/rss.xml) | 各取官方订阅中近 14 天最新至多 4 条合规标题和链接。企业自行发布，可能有宣传倾向。没有转载正文。| 使用发布或订阅更新时间。短订阅列表会提前移出旧条目。|
| [NHTSA](https://www.nhtsa.gov/nhtsa-datasets-and-apis) | Tesla 美国 Model 3 与 Model Y 的当前年份款，近 45 天。按召回编号合并。Tesla 新闻页无法稳定获取。| 召回报告接收日，仅精确到日。|

服务启动后检查一次，再以一小时为间隔。无手动触发收费接口。15 个来源逐一获取，禁用重定向，限制响应大小和超时，SEC 请求间隔至少 350 毫秒。外链校验只允许指定 HTTPS 域名，隐藏跟踪参数。某一路失败则保留上次有效记录，标记延迟并停止该路的复核提醒。三小时没有刷新也停止提醒。页面打开时每五分钟检查快照。源端本身延迟、缺失、过期或撤回仍可能发生。相同链接与发行人去重，修订申报使用独立链接。公告、公司报道之间可能重复。

### 数据源状态

#### Tesla 召回文件

选择 Tesla 或全部公司，保留全部事件或召回筛选，在 **Tesla recalls** 展开两款车型的 NHTSA 文件。实时接口延迟时自动展开。只覆盖当前年份在美国销售的 Model 3 和 Model Y 车型记录。按车型与召回编号去重，同一次召回可以涉及两款车。45 天从文件发布日期起向前计算。若窗口内无匹配，页面仅列最近一条较早记录，供点击查证。

文件取自 [NHTSA 官方下载](https://www.nhtsa.gov/nhtsa-datasets-and-apis#recalls)，显示机构的文件更新时间。采用数据字典中第 16 项 RCDATE，接口使用 ReportReceivedDate。这两个日期可能不同。文件只供核对，不能提高实时来源可用率、重置实时成功时间、生成提醒或参与 AI 情绪判断。

后台优先检查实时来源。文件发布超过 25 小时后可再次获取，两次尝试至少间隔 6 小时。整轮重试用满、时间不足、机构要求退避时不会下载。旧文件自发布起满 48 小时或车型年份改变就不再展示。只暂存压缩包，逐行校验后在现有事件缓存保留所需的公开编号和日期，无需新增数据库或计划任务。

[事件页](https://finance.imrocky.com/events)会在数据覆盖率下方直接显示最多两个延迟来源及上次成功时间。展开 **Sources, alert rules & limits** 可看全部来源。持仓页只列出所持公司的来源。对失败的来源，旧记录只供查阅。缺少近期记录也可能是采集延迟。

| 页面提示 | 怎样理解 |
| --- | --- |
| Recovered on retry | 本轮首次请求失败，第二次返回的数据通过了校验。 |
| Request timed out / Download interrupted | 请求超时、连接中断，或实际收到的字节少于声明长度。失败不会抹掉上一次成功的记录。 |
| Source rate limit / Source requested a pause | 来源限流或要求等待，本轮不重试该来源。 |
| Data failed validation | 响应未通过校验。下轮重新检查，不把异常内容当作公告。 |
| No successful check yet / Snapshot is over three hours old | 尚无成功记录，或上次成功已满三小时。两者都暂停该来源的提醒。 |

正常每轮检查 15 路。仅超时、连接中断或暂时性服务错误可重试，通常等待两秒。排在最后的两路 [NHTSA 召回接口](https://www.nhtsa.gov/nhtsa-datasets-and-apis#recalls)曾出现短间隔连续超时。所以这两路超时且本轮用时不超过 70 秒时，改为等待 15 秒再试。每个地址最多重试一次，整轮最多额外两次，执行已满 100 秒时停止追加请求。采集进程的时限为 115 秒。模型配额保持不变。若有时间余量，另轮查一份 8-K 或 8-K/A 的正文。全文轮查失败不构成撤回证据。

`GET /api/events` 的 `sources[]` 用 `ok` 表示当前可用性、`success` 表示上次成功时刻（UTC 毫秒）。`retry` 是触发本轮重试的原因，`issue` 是仍不可用的原因。无对应情况则为 `null`。接口只公开预定义状态，旧缓存中缺少的失败原因显示为 `unavailable`。原始异常、响应正文和请求头不会作为错误信息展示。

### 如何解读

- 七日内且对应来源可用的 SEC 披露和召回均进入复核列表。公司新闻须通过 DeepSeek Flash 的重要性分类。未覆盖的标题仍可查看。提示表示值得检查，不说明事件必然重大。
- 选择七日内未处理的新闻及召回标题，优先协议、财报、召回等关键词并轮换发行人。只发序号、股票代码和公开标题。沿用现有输入过滤，模型无工具权限，严格验证序号、主题、语气和布尔值。没有合法输出则不显示判断。前端按主题提供固定核对问题。模型标签并未经过独立准确率校准。
- AI 描述的是标题可能引起的投资者情绪。它没有读取用户信息、SEC 正文、社交情绪、实际成交或外部一致预期。价格方向和幅度由用户手选。若 Apple 占 20%，假设它跌 5% 且其余不动，则组合变动为 0.20 × (−5%) = −1 个百分点。不同事件不可直接相加。
- 已读键为公开事件 ID 和首次观测时间，标题变更会重新提示。不同组合共用本标签页已读状态。GOOG 和 GOOGL 按同一发行人合并，假设两类股份等幅变动。未覆盖的股票单独列出。

### 维护

仅适用于当前单 API 进程。缓存和后台独立配额保存在未纳入版本管理的 backend/data/events-cache.json。每轮标题分类和正文证据选择各最多调用一次，每批分别至多六条标题和四篇文章，两者合计每个 UTC 日最多四次。仅当已配置 DeepSeek Flash 时运行。先保存次数再发送，失败也计数。此公共批处理独立于登录用户用量。保留缓存文件以免重置计数，多进程部署前迁移到共享配额和任务锁。检查 GET /api/events 的 status、sources、checked 和 events，模型不可用时不影响来源链接。旧版本回滚需同步还原应用与前端，缓存可保留。

本地复核可执行 python3 -m unittest discover -s evals/events、node --test backend/tests/events.test.js、CI=true npm test --prefix frontend -- --watchAll=false --runInBand EventWatch。直接运行 python3 backend/events/collect.py 只采集公开记录。离线演示服务器仅返回明确标记为不可用的示例，不调用模型。

---

## 历史原型 · 七股事件研究 · 2026-11-26

建议放在组合页和研究助手之后，作为用户检查已持有股票风险的入口。首版目标是及时看到可能改变投资假设的事件，并知道哪些事实仍在更新。预测市场下跌或指导自动调仓需要不同的数据、评估及权限。

## 用户看到什么

| 问题 | 呈现与方法 |
|---|---|
| 我的七只股票发生了什么？ | 为 AAPL、MSFT、AMZN、GOOGL、META、NVDA、TSLA 建立发行人映射。展示事件发生日、公司首次公开时间（可核实才填）、SEC 接收时间、系统首次发现和最近核对时间。|
| 哪些值得优先看？ | 按管理层变动、业绩与指引、监管、重大合同和产品风险分类，同时结合是否持有、直接权重、来源等级排序。5.02 事项也可能是薪酬调整，需要读取正文验证。|
| 十条报道是十次新事件吗？ | 用 accession 去除同一申报，按主体、人物、动作与日期聚类转载。保留来源链、修正和相反证据；新进展单独入时间线。未经证实的报道称为待核实。|
| 它可能怎样传导？ | 带出处的摘要列事实、管理层说法、可能渠道和反向解释。例：关键人物变动可能影响执行预期；过渡安排、继任者和同行走势会改变判断。|
| 文字语气、价格反应分别怎样？ | 英文金融分类器打文字标签，显示输入句与模型版本。量化层独立展示同一窗口的股票、指数与行业基准回报。若没有价格源或正确的交易窗口则显示缺数据。|
| 我的组合有多敏感？ | 使用事件前已知的权重和明示假设。举例，假设 NVDA 占 15%，单股下跌 10%，其余不动，直接一阶影响为组合的 −1.5%。另外展示行业联动压力情形，注明相关性假设。|
| 可否主动提醒？ | 后续支持用户订阅特定类别和重要性，区分首次、重大更新和撤回。记录来源延迟、投递、去重和静默设置，避免重复推送。|

## 证据与上线顺序

1. **已验证数据入口。** 运行七家 SEC 公开接口，保存逐公司读取状态。数据覆盖指定申报。下一步接公司投资者关系公告，监测断流、延迟与修订。媒体文章另核对许可、引用策略和转载来源。[SEC API](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) · [样本记录](evals/phase5-seven-issuer-filings.json)
2. **已验证文字和价格信号有区别。** 11 月 12 日公布的 SEC 文件记载董事会于 11 月 11 日接受辞任；11 月 23 日公司宣布复任并说明调查继续。两条人工核实的英文摘要均被 FinBERT 标为中性。复任当日相对标普 500 的简单涨幅差约为 +26.8 个百分点。此次仅回放既有事件，价格来自有出处的收盘报道。公司公告前指数期货已经显示反弹迹象。[辞任文件](https://www.sec.gov/Archives/edgar/data/1045810/000104581026000082/nvda-20261111.htm) · [复任公告](https://investor.nvidia.com/news/press-release-details/2026/NVIDIA-Board-Reinstates-Jensen-Huang-as-President-CEO-and-Board-Director/default.aspx) · [当日市场背景](https://apnews.com/article/wall-street-stocks-dow-nasdaq-fcdf1bad36b4f81c90cbb0f33a2c5704) · [复现与行情出处](../evals/events/README.md)
3. **上线前先试运行。** 用新增事件前瞻记录发现时间，人工盲标是否重大、与哪个发行人相关、摘要事实及更正。逐类别统计漏报、重复警报、错误归属、缺失证据与发现延迟分布。优先做站内只读清单；确认通知质量后再开放订阅。语气模型和媒体再分发权需适配公开站点用途。
4. **价格影响研究单独验收。** 接入可用于公开展示的复权日线，若承诺盘中反应则需要相应授权和时戳。按交易所交易日、提前收盘和时区对齐；盘后事件用下一交易时段。预先固定 1、3、5 个交易日窗口与市场、行业基线，使用事前估计的市场模型做异常收益对照。标注同窗财报、宏观数据及其他新闻，按时间留出验证。评估方向预测须与简单基线比较，报告校准、误报和交易成本。七只股票、少量治理事件不足以单独支撑概率产品。
5. **第五阶段继续独立验证。** 新增事件问题属于已有历史研究助手的范围外请求。在真实用户表达上的分类、事件证据核对、投资组合敞口工具应分别评估。[意图评测](../evals/intent/README.md)

## 截至当时的事件回放

英伟达两次管理层变动使用同一个历史时间截点复核。2026-11-23 13:57:53 UTC，按 SEC 接收时间仅能看到辞任文件；下一秒可见复任文件。按本系统首次发现时间，两份文件在 11 月 26 日抓取时才进入记录。因此当前证据只支持回顾披露时间线，无法证明平台当时提前发过提醒。带时间截点的视图隐藏事后取得的收盘收益。未指定截点的完整复盘继续展示市场对照。[六个实测截点](evals/phase5-nvda-asof.json)

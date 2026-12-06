# FinAdvisor AI 验收与演示

## 可复现的工作流

```mermaid
flowchart LR
  U[用户选择任务、证据范围和参数] --> A[网站会话和权限检查]
  A --> B[固定流程或受限规划器]
  B --> C[金融工具或公开文库]
  B --> D[DeepSeek 适配器]
  D --> Q[预留调用额度并记录用量]
  C --> E[核对回执、事实或出处]
  D --> E
  E --> F[返回带证据的结果或提示不足]
  P[本地 Plugin 与 Skill] --> M[只读 MCP]
  M --> C
  K[研究审阅命令批处理] --> C
  K --> D
```

站内模型请求由网关接入额度与用量记录。研究命令是独立、由操作者发起的公开样例流程，自己的 JSON 报告带有用量。MCP 示范只读公开组合和文库。

## 三分钟面试演示

币种拒答这一幕需使用本轮候选版本或本地研究命令。上线状态见路线图首页。

| 时间 | 页面或工具 | 演示动作与证据 |
|---|---|---|
| 0:00–0:50 | 公开 Demo → Portfolio | 载入七姐妹，计算组合，点回撤旁的 Explain，给出报告编号和评估月份。 |
| 0:50–1:35 | Research Assistant | 勾选试算并设置 35% 上限，执行固定流程。展示原组合、对照结果和可下载回执。再问“上周试的是哪一个上限”，看助手如何要求定位旧记录。 |
| 1:35–2:05 | Simulator | 打开已计算的组合，展示三种假设下的终值与回撤，指出目标金额和期限。 |
| 2:05–2:35 | Research library | 查苹果 FY2026 营收，打开原公告。再问同一数字的港币金额，展示缺证据时的处理。 |
| 2:35–3:00 | Codex / GitHub | 给出同一份公开组合的 MCP 回执，展示 16 道固定证据题、真实模型用量和一个已修复的币种错误。 |

[公开 Demo](https://finance.imrocky.com/demo) · [计算助手评测](../evals/assistant/README.md) · [文库逐题结果](evals/phase2-citations-live.json)

## 本轮桌面运行时验证

Codex CLI 0.174.0-alpha.17 从临时本地 marketplace 安装插件。旧版兼容清单里的 MCP 进程未能启动。新版使用 portable Agent Plugins 清单，MCP 请求成功。单次只读会话读取了 `review-portfolio-evidence`，随后完成三次 MCP 调用：

| 操作 | 验证结果 |
|---|---|
| 公开始例组合 | 最大持仓 41.3%，附完整计算编号 `91ac20a926c5420ec6d8a9b61565986a1f65037bdcc5ac774beee09b4c4644a6`。 |
| Apple FY2026 consolidated revenue | 返回 USD 478,834 million，附 SEC 原始报表、章节、行名和财年。 |
| Tesla FY2030 revenue | 工具返回 `insufficient`，没有证据条目。 |

这是一次 Codex 本地执行器验收。桌面 GUI 安装体验和 Skill 自动触发覆盖率还需要单独测量。三分钟脚本用于现场演示，本轮未录制视频。

[插件使用说明](../tools/finadvisor-plugin/README.md)

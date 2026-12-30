# Rocky Finance · FinAdvisor

**[Try the portfolio health check](https://finance.imrocky.com/)** · [Product and model card](docs/PRODUCT-FINAL-PLAN.zh-CN.md) · [Interview walkthrough](docs/INTERVIEW-DEMO.zh-CN.md) · [AI roadmap](docs/AI-UPGRADE-ROADMAP.zh-CN.md)

How much does a single stock matter to a portfolio? This React, Express and Flask application explains risk, compares a proposed change with the original allocation and links results to the calculations behind them.

Edit seven stock weights on the home page and choose **Check portfolio risk** for a temporary review. Sign in for persistent saves and a wider universe. [Explore SEC filings](https://finance.imrocky.com/filings) without signing in. Five topics use precomputed hybrid retrieval and reranking. Free text uses browser BM25. See the [section retrieval benchmark](evals/retrieval/sec/README.md).

[Compare annual results](https://finance.imrocky.com/filings?compare) for two companies over consecutive fiscal years. Each amount links to its SEC fact. The browser, assistant and packaged MCP connector share the same calculation. See [coverage, limits and evaluation](evals/retrieval/ANNUAL-COMPARISON.zh-CN.md).

[Stress-test the sample portfolio against a past announcement](https://finance.imrocky.com/tools/assistant?event=nvda-export). The event-driven risk agent matches the same issuer and disclosure type across 168 reviewed SEC filings. Compare a one-stock shock with a replay of all covered stocks and download a calculation record. Signed-in users can ask the model to flag differences using public summaries. [Matching rules, model disagreements and reproduction](evals/events/risk/README.md)

[Explore 72 SEC disclosures](https://finance.imrocky.com/evaluation#events) and compare close-to-close excess returns with a market model. Open the [NVIDIA example](https://finance.imrocky.com/evaluation#events/0001045810-25-000082/20) or [inspect a model disagreement](https://finance.imrocky.com/evaluation#events/0001326801-25-000050/1). The [historical study](evals/events/study/README.md) includes independent calculations, primary sources and a later-period check on extracted financial values.

[Follow new SEC filings and amendments](https://finance.imrocky.com/events#history) from seven issuers. Open [an Apple supplement](https://finance.imrocky.com/events#history/0001140361-26-035325) to trace the original or [inspect an NVIDIA registration withdrawal request](https://finance.imrocky.com/events#history/0001012870-00-005325). [Filing review policy](evals/events/continuous/README.md)

[Compare bond issues](https://finance.imrocky.com/evaluation#matching/terms) or inspect [Alphabet's euro notes](https://finance.imrocky.com/tools/assistant?event=0001193125-26-449835&sessions=5). Among 40 queries on new issuers, 32 had an earlier issue meeting the terms test. Ranking by rate type, priority and original term after currencies raised first hits from 22 to 32 on those 32 queries. The seven-company catalog kept the same ordering. [Inspect 60 paired DeepSeek decisions](https://finance.imrocky.com/evaluation#matching/evidence) to see why the candidate prompt caught more missing evidence but missed four comparable pairs. [Source correction, frozen tests and reproduction](evals/events/terms/README.md)

[Check Tesla's quarterly figures](https://finance.imrocky.com/tools/assistant?event=0001628280-26-064366&sessions=5) against SEC exhibits or [inspect the 54-pair test](https://finance.imrocky.com/evaluation#matching/exhibits). A local check pauses comparisons when a release notice does not say what happened. On this targeted sample it increased agreement with project labels from 34 to 52 out of 54. The separate experiment with attachment summaries still missed a dividend comparison. [Results, limitations and offline replay](evals/events/exhibits/README.md)

[Try the SEC wording check](https://finance.imrocky.com/evaluation#matching/actions) or [verify Alphabet's dividend schedule](https://finance.imrocky.com/tools/assistant?event=0001652044-25-000040&sessions=5). The assistant distinguishes a proposed payment, a board decision and a cancellation. It can flag a doubtful historical comparison for review. On 128 separately reserved filings, agreement with the project's labels for both statement status and dividend action rose from 88 to 97. The revision recognized fewer definite statements. [All four panels, failures and replay](evals/events/actions/README.md)

[Inspect the earlier nine unnecessary pauses](https://finance.imrocky.com/evaluation#matching/subjects) on 35 companies. All nine are now resolved as regression cases. On two further samples, unnecessary pauses fell from 38 to 17 and from 31 to 20. These tests used local rules and project labels. [Earlier study](evals/events/subjects/README.md)

## Three-minute walkthrough

1. In a new guest tab, choose **View sample report**. Five of seven selected stocks have positive weights. Click **Explain my risk**, then **Stress test a stock**. See why an isolated 20% decline in Apple would cost this sample portfolio about 8.27%.
2. Choose **Compare a 35% cap**. Compare growth, volatility, drawdown and turnover on the same historical months. The preview leaves the saved version untouched.
3. Choose **Simulate both**. Compare goal attainment, downside paths and drawdowns under three assumptions. Download the calculation record or print the report.
4. In **Research Assistant**, inspect an SEC source and open **Recorded demo** to compare the local workflow against historical DeepSeek runs. Guest sessions never use paid inference.

![Portfolio analysis](docs/demo-screenshots/health-check.png)

The [weekly market board](https://finance.imrocky.com/demo#weekly) shows published close-to-close changes, with [source and coverage notes](docs/WEEKLY-MARKET.zh-CN.md). The demo uses a frozen September 2026 sample. Signed-in research has a separate data cutoff displayed alongside results. Market access and refresh restrictions are documented in [data setup](docs/DATA-SETUP.md). The optional household model estimates observed risky-asset share. Reported metrics describe historical data, assumptions or test cases. No trades are submitted.

## Run the guest workspace locally

Use Node 24 and Python 3.12. No database, account, provider credentials or external datasets are required for the walkthrough. The optional survey profile prediction requires a separately trained model. The local demo server only implements guest endpoints.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-core.txt
npm ci --prefix backend
npm ci --prefix frontend
npm run build --prefix frontend
node scripts/local-demo.cjs python
```

Open [the local demo](http://127.0.0.1:5179/demo). In another terminal with Chrome installed, run `npm ci --prefix evals/product` followed by `npm test --prefix evals/product`. The [recording script](evals/product/record-demo.cjs) also needs Playwright’s FFmpeg component and a system FFmpeg encoder.

## Architecture

```mermaid
flowchart LR
  UI[React / Charts] --> Gateway[Express / Authentication]
  Gateway --> DB[(MySQL)]
  Gateway --> Python[Flask numerical service]
  Python --> Risk[ExtraTrees profile model]
  Python --> Research[SciPy optimization / Simulation]
```

The browser handles forms and visualizations; Express owns authentication and account data; Flask performs inference and numerical calculations. The Python service is internal and should listen on loopback. Optional legacy news/chat integrations are disabled by default and require external modules and service credentials that are not included here.

## Full account setup

Requires Node.js 24, Python 3.12 or 3.13, MySQL 8 and local HTTPS certificates.

### 1. Dependencies and data

```sh
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements-core.txt
npm ci --prefix backend
npm ci --prefix frontend
```

Prepare the mandatory training and market inputs using [DATA-SETUP.md](docs/DATA-SETUP.md), then train locally:

```sh
python backend/python-service/train_risk_model.py
```

The training workbook, large historical market CSV, generated market exports and pickle model are excluded from Git. A fresh clone needs these data preparation steps before starting Flask. Never load an untrusted pickle model.

### 2. Database and environment

Copy `backend/.env.example` to `backend/.env`. Configure a separate local MySQL database, a random `JWT_SECRET`, and a 32-byte `STORE_ENCRYPTION_KEY` encoded as 64 hexadecimal characters. Keep `ENABLE_AI_EXTENSIONS=0` for the core application.

Create your own database and user, then initialize only that database:

```sh
cd backend
npm run db:init
cd ..
```

This initializer creates tables, rather than providing a complete migration system. Never point it at another project's database.

### 3. Local signing keys and HTTPS

Generate a new local signing pair with the included helper. It refuses to overwrite an existing private key:

```sh
node scripts/generate-keys.cjs
```

Using a locally trusted certificate tool such as [mkcert](https://github.com/FiloSottile/mkcert), create development certificates at `backend/ssl/key.pem` and `backend/ssl/cert.pem`, then copy your local certificate and key to `frontend/ssl/`. The development frontend script expects those paths. Certificates and private keys are local runtime files and must stay out of Git.

### 4. Start the services

Run each in a separate terminal from the repository root:

```sh
.venv/bin/python backend/python-service/app.py
```

```sh
npm start --prefix backend
```

```sh
npm start --prefix frontend
```

Open `https://localhost:3000`. Express listens on local port 5001 and Flask on 5002. The Python `/health` endpoint reports model readiness; the application also requires valid market data before Python startup.

## Verification

```sh
npm test --prefix backend
.venv/bin/python scripts/test-python.py
CI=true npm test --prefix frontend -- --watchAll=false --runInBand
npm run build --prefix frontend
```

Core tests use substitute data or services where documented. Running commands successfully does not validate external AI integrations or live payment/financial services. Publication checks are recorded separately from earlier development and model-evaluation reports.

## Included and excluded

The repository includes application source, dependency lockfiles, numerical and security tests, training code, architecture notes and safe environment templates. It starts with a clean publication history. Credentials, certificate/key files, databases, personal reports, notebooks with outputs, large datasets, generated models, runtime news caches and production infrastructure are excluded.

- [2026-10-28 模型审查、三情景修复与数据边界](docs/MODEL-AUDIT-2026-10-28.zh-CN.md)

- [2026-10-29 线上登录接口地址修复与浏览器验收](docs/LOGIN-ROUTING-FIX-2026-10-29.zh-CN.md)

- [2026-10-29 完整历史 CSV、免费来源、质量记录及每周更新](docs/FULL-HISTORY-UPDATE-2026-10-29.zh-CN.md)

## Hosted workspace

The application opens at [Rocky Finance](https://finance.imrocky.com/). Older `/demo` links redirect to the home page. Normal login remains available. See [demo setup, limits, tests and rollout](docs/ONE-CLICK-DEMO.md).

Public registration is available through `/signup` and has a visible Register button.

### Evidence-based research assistant

[Compare DeepSeek Flash and V4 Pro](https://finance.imrocky.com/evaluation#models) · [Replay the recorded evaluation](evals/models/README.md)

Inspect two rounds of live evidence selection, tool use and read-only agent planning. The dashboard includes missed refusals, response times, cache-aware estimates and a separate numerical tool check.

[AI safety evaluation](https://finance.imrocky.com/evaluation#safety) · [Reproduce the before/after comparison](evals/safety/README.md)

The offline suite replays 24 targeted checks for instruction conflicts, tool permissions, privacy and document integrity. Seven normal requests check that the safeguards still allow ordinary research.

[Evaluation dashboard](https://finance.imrocky.com/evaluation) · [Reproduce English evidence checks](evals/retrieval/RELIABILITY.md) · [Run an agent trace](https://finance.imrocky.com/evaluation#runs)

Inspect 89 English regression questions, 16 follow-up probes, 13 injected faults and historical model usage. The private timeline shows step timings, server latency and estimated model cost for the current workspace.

The assistant supports saved reports, permission-scoped trials, clarification and cited research. A signed-in user can opt into a configured DeepSeek integration. The numerical services own the calculations. The [retrieval checks](evals/retrieval/PRODUCT-CHECKS.md) and [recorded agent evaluation](evals/intent/SIMULATION-RESULTS.zh-CN.md) distinguish authored regressions from independent user evidence. Run `node backend/assistant/evaluate.cjs` to verify local contracts.

Developers can package [three Skills](tools/finadvisor-plugin/README.md) with a [four-tool, read-only MCP server](tools/research-mcp/README.md) for public examples. The [filing archive](evals/events/README.md) matches a dated SEC sample with holdings. It does not deliver real-time alerts.

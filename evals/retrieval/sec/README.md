# SEC 财报章节检索对照 · 2026-12-13

[在线体验](https://finance.imrocky.com/filings) · [冻结题集](questions.json) · [逐题前三名、模型校验值与汇总](../../../docs/evals/sec-search.json)

## 范围与结果

用户先指定报告，再查找最相关的章节。按[已审核的来源](../../../backend/assistant/library/filings.json)去重，解析 8 份 10-K 和 2 份 10-Q 主文档，涉及 8 家公司。按目录锚点切出 206 个 Item，10-Q 区分 Part I 和 Part II。遍历正文、内联 XBRL 可见文字、表格和单元格，保留表格行边界并以竖线分隔单元格。共 792 个 HTML 表格和 9,115 行，含排版表格。把封面和目录单独保存，正文按章节内文本块打包，每段最多 110 个空白分隔词，过长的行也会拆分。5,649 段参与检索。外链附件、图片 OCR、XBRL 单位和脚注关系重建均在范围外。对未知目录结构直接报错。

题集在首次评分前提交于 7cc1f50。40 道自编英文定位题各指定一个目标章节。开发集 2 份报告 8 题，留出集 8 份报告 32 题。两组报告文件不同，存在同公司、相似模板。没有测试跨报告选股、无答案拒答、独立用户问法、中文语义或金额准确率。旧版按结构化单元格查数，没有同任务的全文排名，故标题检索为新建基线。

| 方法 | 开发集首位 | 留出集首位 | 留出集前三 | 留出集 MRR@3 |
|---|---:|---:|---:|---:|
| 目录标题 BM25 | 6/8 | 24/32 | 24/32 | .7500 |
| 正文 BM25 | 7/8 | 26/32 | 30/32 | .8698 |
| E5 向量 | 7/8 | 27/32 | 32/32 | .9115 |
| BM25 + E5，RRF 融合 | 8/8 | 27/32 | 31/32 | .9062 |
| 融合 + MiniLM 重排 | 8/8 | 28/32 | 31/32 | .9219 |

前三名按 Item 去重。MRR@3 取正确章节名次倒数的均值，前三以外记零。正文 BM25 使用小写英文词和停用词，k1=1.2，b=0.75。向量取 [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) 查询和段落的带掩码均值，归一化后点积。每路最多取 50 段，融合分数为各路 1/(60+名次) 之和。[MS MARCO MiniLM](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L-6-v2) 给融合前 12 个问题与段落对打分，按得分重排。两模型用同一台 CPU 做量化推理，最多 256 tokens，长段可能截断。比较的是定位质量，未控制各方案的计算开销。

与正文 BM25 相比，重排最终改对四题、改错两题。英伟达网络威胁治理从 1A 提至 1C，亚马逊信息安全治理从 1C 跌到第 10 项，特斯拉经营报表从第 8 项变成第 7 项。单用 E5 的前三覆盖最好。样本量小，不能据此断定哪种算法在实际用户中最优。

## 产品选择

每份报告的五个主题离线运行融合与重排，网站仅加载排序结果和原文锚点。主题问法另见 publish.py，评测没有直接给这 50 个按钮打分。自由输入在浏览器中检索该报告的正文词频索引，支持有限中英术语映射。页面保留完整目录。只发布派生索引与链接，无模型下载、在线推理或账户要求。查数继续走研究助手已核实的单元格与口径检查。章节命中不能作为某一金额的证据。

## 复现

在仓库根目录使用 Bash 和 Python 3.13。遵守 [SEC 数据访问要求](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)，下载器串行访问，仅请求缺失文件并间隔一秒。也可预先将原文件放到工作目录的 raw 下，省去 --fetch。使用新目录避免混用不同模型的缓存。

```bash
set -eu
work=$(mktemp -d)
src=evals/retrieval/sec
python3.13 -m venv "$work/venv"
py="$work/venv/bin/python"
"$py" -m pip install -r "$src/requirements.txt"
"$py" tools/research-desk/parse_sec.py "$work" --fetch
for spec in 'e5 Xenova/multilingual-e5-small 761b726dd34fb83930e26aab4e9ac3899aa1fa78' 'rank Xenova/ms-marco-MiniLM-L-6-v2 a09144355adeed5f58c8ed011d209bf8ee5a1fec'; do
  set -- $spec
  mkdir -p "$work/$1"
  for f in tokenizer.json onnx/model_quantized.onnx; do
    curl -fsSL --retry 2 "https://huggingface.co/$2/resolve/$3/$f" -o "$work/$1/${f##*/}"
  done
done
"$py" "$src/encode.py" "$work"
"$py" "$src/compare.py" "$work"
"$py" "$src/check.py" "$work"
```

check.py 对照原文与模型 SHA-256、向量维度和范数、网页词频索引、题集分割与逐题结果。若量化平台造成差异，先检查工作目录的 benchmark.json 与基准文件，不自动更新基准。重新发布时另行运行 `"$py" "$src/publish.py" "$work"`，审核生成的 catalog.json 和 frontend/public/sec。前端测试比较浏览器与离线 BM25 的全部 40 道题。

# Public evidence review desk

Use the batch review desk when preparing a repeatable set of public filing and methodology questions outside the FinAdvisor website. It shares the website's source scope, citation checks and provider adapter. A batch contains 1–25 questions up to 500 characters each. Keep the input to public topics.

```sh
node tools/research-desk/review.cjs public-questions.json
node tools/research-desk/review.cjs public-questions.json --live
```

The input is a JSON array of question strings. The default workflow returns local matches without a model. For live use, have the operator provide the normal provider configuration in the environment. A candidate-rich question can make one paid request. An empty set of candidates makes zero model requests. If the provider is unavailable or fails, the report labels the local matches and records attempted call usage. An explicit insufficient-evidence outcome from the model stays insufficient. The output includes passage IDs, URLs, token usage by question and batch totals. These operator-controlled runs are outside the authenticated site's quotas.

Replay the frozen comparison, date and currency checks from the repository root with `node evals/retrieval/citation-check.cjs` or add `--live` with the real provider configured. In the 16-case release run, all cases matched their expected scope and citations. Six supported cases used the model, and ten unsupported cases ended locally. This is a developer-authored regression for the two supported filing sources.

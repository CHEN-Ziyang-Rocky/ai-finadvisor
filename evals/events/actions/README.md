# Can we compare the events described by two filings?

[Try the wording examples and inspect the decisions](https://finance.imrocky.com/evaluation#matching/actions) · [Check a dividend schedule against Item 8.01](https://finance.imrocky.com/tools/assistant?event=0001652044-25-000040&sessions=5)

A filing can identify a subject while denying the action or making it conditional. [Ross Stores](https://www.sec.gov/Archives/edgar/data/745732/000074573220000075/rost-20201015.htm) discusses multiple tender offers. [TJX](https://www.sec.gov/Archives/edgar/data/109198/000115752320001518/a52330457ex99_1.htm) described a proposed dividend restart that required board approval. [Dime](https://www.sec.gov/Archives/edgar/data/1005409/000114036121000710/brhc10018759_ex99-1.htm) described a dividend it would not declare. The action under discussion and the strength of the statement are assessed separately.

## Can the assistant start a review?

We tested English 8-K Item 7.01 or 8.01 openings, up to 120 words each. A pause is unnecessary if an identifiable subject is present. The prior comparator is the [shipped subject rule](../../../backend/events/risk/subject.js). The [revision](../../../backend/events/risk/semantics.js) recognizes plural and compound descriptions, including tender offers, and checks vague notices even without explicit exhibit references.

| Panel | Correct, previous → revised | Unnecessary pauses among identifiable subjects | Gaps paused by both | Unreadable |
| --- | ---: | ---: | ---: | ---: |
| [Known regression cases](../subjects/README.md) | 26 → 35 of 35 | 9 → 0 of 31 | 4/4 | 0 |
| A, new issuers | 30 → 51 of 68 | 38 → 17 of 65 | 3/3 | 0 |
| C, additional new issuers | 63 → 74 of 96 | 31 → 20 of 71 | 23/23 | 2 |

Panel A had too few genuine gaps to meet the minimum of four. We reserved C before scoring A. C includes two missing headings counted as errors for both rules, [Business First Bancshares](https://www.sec.gov/Archives/edgar/data/1624322/000143774919014638/0001437749-19-014638-index.htm) and [YRC Worldwide](https://www.sec.gov/Archives/edgar/data/716006/000156459020056297/0001564590-20-056297-index.htm). Of 94 readable sections, 74 were classified correctly. Excluding three related iHeart filings still gives 60 → 71 correct out of 93. No known decision regressed in these three panels. Keep the denominators separate.

## What did the issuer say?

Read the first sentence containing the retrieval phrase, with at most 45 words before and 60 after it. The reader sees the resulting text only. A statement can be reported, negated, tentative or unclear. A reported fact may be a decision or schedule. It cannot establish receipt of funds. Joint agreement requires both the correct status and the correct action, including no dividend when applicable.

The old product did not classify these fields. The keyword comparator is a frozen first-cue reference. On B (79 other issuers), the [first rule](../../../backend/events/risk/semantics.js) improved joint agreement from 45 to 55 and dividend actions from 31 to 45 of 53. Status agreement fell from 65 to 58 of 79, below the 75% minimum. Both approaches asserted one of 33 denials or tentative statements. We withheld this rule, preserved [the failure](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/f903f3209f915fa3f845e4acd3cf0ee13354383c) and used B to develop the [revised reader](../../../backend/events/risk/statement.js).

**D used 128 other issuers.** We tested all three readers on exactly the same 56 primary 8-Ks, two amendments and 70 exhibits. All documents were verified.

| Measure | Keyword | First rule | Revised |
| --- | ---: | ---: | ---: |
| Both fields correct | 68/128 | 88/128 | 97/128 |
| Status | 94/128 | 97/128 | 106/128 |
| Dividend action on passages discussing dividends | 56/91 | 72/91 | 77/91 |
| Denials or tentative statements read as asserted facts | 0/41 | 0/41 | 0/41 |
| Reported status identified | 60/67 | 59/67 | 55/67 |
| Negated status identified | 19/19 | 17/19 | 19/19 |
| Tentative status identified | 15/22 | 16/22 | 20/22 |
| Unclear status identified | 0/20 | 5/20 | 12/20 |
| Both fields after removing repeated excerpts | 66/126 | 86/126 | 95/126 |

Compared with the first reader, 15 cases improved, six regressed and 31 still had at least one error. Compared with keywords, 37 improved and eight regressed. Open **New wording test → Show cases → New errors** for the six regressions. The action breakdown includes sparse categories such as cancellation (2/3 correct) and cases with several actions (1/2). Zero observed unsafe upgrades also occurred with the keyword reference. This sample cannot establish zero risk.

## What ships

- The subject check screens summaries before an optional model review. The [local wording check](../../../backend/events/risk/reading.js) can only lower a positive model comparison to unclear or different scope. It retains the original model judgment. A planned upload of slides after a completed event is ignored only at this integration step. The study scores use the locked readers without that exception. The checks do not reorder events, change weights or alter the return calculation.
- A local caution can appear in the comparison and downloaded evidence without using a model. The six browser examples are illustrative. They do not count toward the scores. The [separate dividend extractor](distributions.py) verifies the class, amount and schedule of three Alphabet disclosures. It does not confirm payment or imply that every issuer's disclosures can be parsed.
- Earlier controls still hold back all 36 exhibit gaps and 14 shortened cases and leave 94 clear pairs available. Replays preserve 54 archived model comparisons and 676 portfolio plans. No new model training or inference was used for this evaluation. Automatic attachment judgments remain off.

## Sample boundaries and audit trail

Four panels cover 371 distinct SEC registrant numbers after excluding 145 previous ones. Different registrants can describe the same event. Phrase selection deliberately favors difficult wording, including 99.1 exhibits. The protocols record unsuccessful searches and retained first-page results. Company separation cannot establish how often a user will encounter an error. The application operates on reviewed summaries. These tests cover SEC passages, without scoring model answers, stock reactions or investment outcomes.

1. [Reserve A and B](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/029ed85de86d1b931ee47ec5f0774323879a6723) under the [initial protocol](PROTOCOL.md), then [lock extraction and both readers](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/355274c084884593e3913e068c473bddd5e58470).
2. [Record judgments and reserve C](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/181791c6c77b3eac8d86f977a4571a0f8e936696) under the [replication protocol](REPLICATION.md), then [lock C judgments](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/4c115e0530eeb38fca7310647706412b55e69775).
3. After the first status failure, [lock the revision and D](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/b3caf7bdac8746dd5c2cd6a10623d0bc712f5220) under the [confirmation protocol](CONFIRMATION.md), then [record D judgments](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/4893e26d653c27bfc221ad6b0114ef1f70bd7a9b) before comparing readers.

Project labels were assigned by the coding assistant from shuffled passages without classifier outputs or search groups. Independent human review is still outstanding. Text may itself identify companies. The project stores accession links, short evidence notes, digests and decisions. Full source documents remain in a local cache.

## Reproduce

From the repository root, check the frozen inputs, recorded predictions, gates and dashboards offline.

```sh
node evals/events/actions/run.cjs --check
node evals/events/actions/confirmation.cjs --check
node --test backend/tests/event-actions.test.js
python3 -B -m unittest discover -s evals/events -p 'test_actions.py'
```

For the source-level replay, follow the [SEC fair access guidance](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data). Use three distinct cache directories. The online option retrieves missing public documents. Omit it on subsequent offline runs. A mismatch requires investigating the document edition or metadata before regenerating any result.

```sh
mkdir -p /tmp/finadvisor-notices /tmp/finadvisor-previous /tmp/finadvisor-catalog
python3 -B evals/events/actions/recheck_all.py /tmp/finadvisor-notices /tmp/finadvisor-previous /tmp/finadvisor-catalog --online
```

The source replay checks the selected SEC indexes and files, extracts text, reruns the readers and checks the dashboard against both recordings. The original search pages are optional for the replay. To audit selection separately, run [select_sources.py](select_sources.py) and [replication.py](replication.py) with the first directory and `--online`, and [confirmation.py](confirmation.py) with that directory and `--search --online`. Search results can change. Keep the original reservations and evaluate any new rule on different issuers.

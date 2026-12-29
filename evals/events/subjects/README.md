# When does a disclosure name a subject?

[Explore all 35 decisions](https://finance.imrocky.com/evaluation#matching/subjects) · [Protocol](PROTOCOL.md) · [Earlier AI comparison](../exhibits/README.md)

A press release can name a specific subject even if it describes a proposal, a denial or several different actions. A reference to Exhibit 99.1 alone tells us very little. The assistant checks both public summaries before optional AI review. A pause keeps a pair visible as unclear and excludes it from that request. The existing ordering, provider, consent and portfolio calculations stay unchanged.

## What changed

The revised [English check](../../../backend/events/risk/subject.js) recognizes more specific topics and pauses certain short, vague statements. It passed the [criteria set in advance](PROTOCOL.md#rule-and-decision-criteria). This is a deterministic check. It cannot establish whether an announced action took place or two events have the same impact.

| Held-out 8-K fragments | Previous | Current |
| --- | ---: | ---: |
| Correct decision, either direction | 15/35 | 26/35 |
| Unnecessary pause on a stated subject | 20/31 | 9/31 |
| Of which, one subject | 13/19 | 6/19 |
| Of which, multiple subjects | 7/12 | 3/12 |
| Missing subject caught | 4/4 | 4/4 |

Eleven decisions improved and none regressed against the project labels. All nine remaining errors are unnecessary pauses. [Humana](https://www.sec.gov/Archives/edgar/data/49071/000004907126000070/hum-20261116.htm) refers to one cash tender offer. [Broadcom](https://www.sec.gov/Archives/edgar/data/1730168/000119312526275077/d149683d8k.htm) refers to several offers. The first wording passes and the plural still fails. [Beeline](https://www.sec.gov/Archives/edgar/data/1534708/000149315226047706/form8-k.htm) points to a release without naming the subject. A later attachment could change what a reviewer knows.

## Boundaries

- [Selection and protocol](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/050812817f0c0af096d5bd0a066f297cbd339afd) preceded [the rule and extraction lock](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/9d3a29fd0f7b7486cafbd1bf3776ae2d34060da4). We then read the new excerpts and [committed the judgments](https://github.com/CHEN-Ziyang-Rocky/ai-finadvisor/commit/160ba092675f2f96af2cdf36e45a6e6eee0a0efa) before scoring. Each issuer appears once. We check the SEC company number against the development set and previous screens. The page shows names on filing covers because tickers can change. For example, the [June 2025 cover](https://www.sec.gov/Archives/edgar/data/1625297/000162529725000035/a8-k05302025.htm) identifies Indivior.
- Two of six [EDGAR](https://www.sec.gov/edgar/search/) phrase queries failed. We retained all 35 reserved filings from the other four, one per company. Input is the first 120 words or fewer of Item 7.01 or 8.01 including the heading. A subject may appear later. The check sees no labels, explanations or attachments. A true value in [recorded.json](recorded.json) means a pause. The interface paraphrases project judgments and links to the SEC.
- This small targeted sample has only four unresolved fragments. It tests transfer to filing prose. The live assistant uses reviewed summaries. No new model calls, independent human labels, estimates of live accuracy or return forecasts are involved. Do not optimize the rule against these 35 examples.
- Development used [36 separate summaries](development.json). Unnecessary pauses there fell from 19/29 to 0/29. Missing subjects caught rose from 6/7 to 7/7. On the earlier 84 and 60 pairs, the revised rule paused 36/36 exhibit-only cases, 0/94 clear pairs and 14/14 deliberately shortened cases, previously 5/14. We had seen those examples. Separate constructed controls cover negations and multiple subjects. Natural negations and vague notices without exhibit markers need another sample.
- Offline verification compares all 54 previous model pairs with their original request digests and recorded answers. It also checks 676 plans across four windows on 168 filings plus one example. Automatic interpretation of attachments remains disabled.

## Reproduce

Run from the repository root. The first commands need no network, SEC files or paid API.

```sh
node evals/events/subjects/run.cjs --check
node --test backend/tests/event-subjects.test.js backend/tests/event-exhibits.test.js
python3 -B -m unittest discover -s evals/events -p 'test_subjects.py'
```

For a full replay against public documents, use two separate local cache directories. The second directory holds the development filings. Follow [SEC fair access guidance](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data). The online flag fetches missing public files only. Omit it for offline verification. Keep the original editions if an SEC index or document changes. A digest mismatch requires investigation.

```sh
mkdir -p /tmp/finance-subjects /tmp/finance-exhibits
python3 -B evals/events/subjects/recheck.py /tmp/finance-subjects /tmp/finance-exhibits --online
```

The verifier checks the submission, filing body and excerpt against the stored digests, extracts the historical registrant and reruns both checks. It compares the results byte for byte with the recording. Use `node evals/events/subjects/run.cjs --build` to regenerate the dashboard from a verified recording. Source text stays in the local cache.

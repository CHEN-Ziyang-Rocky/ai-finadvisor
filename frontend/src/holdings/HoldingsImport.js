import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  Paper,
  TextField,
} from "@mui/material";
import { fetchAvailableAssets } from "../api";
import { demoToken } from "../utils/demo";
import { parsePage, parsePages, reviewHoldings, exportCsv } from "./review";

const emptyRow = () => ({
  ticker: "",
  qty: "",
  price: "",
  value: "",
  line: null,
  needsReview: true,
});
async function readPage(file, number, signal, language) {
  const runtime = "/static/holdings-v1/reader.js?layout=4";
  const { readHoldingsPage } = await import(
    /* webpackIgnore: true */ runtime
  );
  return readHoldingsPage(file, number, signal, language);
}
function sourceOnly(page) {
  return {
    method: page.method,
    pages: page.pages,
    pageNumber: page.pageNumber,
    lines: page.lines,
  };
}
export default function HoldingsImport({ onUse }) {
  const [file, setFile] = useState(null),
    [page, setPage] = useState(null),
    [draft, setDraft] = useState(null);
  const [eligible, setEligible] = useState(null),
    [focus, setFocus] = useState(null),
    [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [sources, setSources] = useState([]),
    [combined, setCombined] = useState(false),
    [range, setRange] = useState({ first: "1", last: "2" }),
    [progress, setProgress] = useState(""),
    [language, setLanguage] = useState("eng");
  const job = useRef(null),
    picker = useRef(null);
  useEffect(() => () => job.current?.abort(), []);
  function clear() {
    job.current?.abort();
    job.current = null;
    setFile(null);
    setPage(null);
    setDraft(null);
    setSources([]);
    setCombined(false);
    setFocus(null);
    setConfirmed(false);
    setBusy(false);
    setProgress("");
    setError("");
    if (picker.current) picker.current.value = "";
  }
  async function read(selected, number = 1) {
    job.current?.abort();
    const controller = new AbortController();
    job.current = controller;
    setFile(selected);
    setBusy(true);
    setProgress("Reading the page locally…");
    setPage(null);
    setDraft(null);
    setSources([]);
    setCombined(false);
    setError("");
    setConfirmed(false);
    setFocus(null);
    try {
      const [data, catalog] = await Promise.all([
        readPage(selected, number, controller.signal, language),
        fetchAvailableAssets(),
      ]);
      if (controller.signal.aborted) return;
      const approved = new Set(
        (catalog.catalog || []).filter((a) => a.eligible).map((a) => a.ticker),
      );
      if (!approved.size)
        throw Error("Eligible stock list is unavailable. Please try again.");
      setEligible(approved);
      setPage(data);
      setSources([sourceOnly(data)]);
      setRange({ first: String(number), last: String(Math.min(number + 1, data.pages)) });
      setDraft(parsePage(data.lines));
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e.message || "Could not read this file.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const first = Number(range.first),
    last = Number(range.last);
  const validRange = Number.isInteger(first) && Number.isInteger(last) &&
    first >= 1 && last > first && last <= page?.pages;
  const rangeChanged = combined &&
    (first !== sources[0]?.pageNumber || last !== sources.at(-1)?.pageNumber);
  function changeRange(key, value) {
    setConfirmed(false);
    setRange({ ...range, [key]: value });
  }
  async function readRange() {
    if (!validRange || busy) return;
    job.current?.abort();
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    setError("");
    setDraft(null);
    setCombined(false);
    setSources([sourceOnly(page)]);
    setConfirmed(false);
    setFocus(null);
    try {
      const selected = [];
      let firstPreview;
      for (let number = first; number <= last; number++) {
        setProgress(`Reading page ${number} of selected range ${first}–${last} locally…`);
        const data = await readPage(file, number, controller.signal, language);
        if (controller.signal.aborted) return;
        if (!firstPreview) firstPreview = data;
        selected.push(sourceOnly(data));
      }
      const result = parsePages(selected);
      if (controller.signal.aborted) return;
      setSources(selected);
      setPage(firstPreview);
      setDraft(result);
      setCombined(true);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e.message || "Could not review the selected pages.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function showSource(number, line = null) {
    if (busy) return;
    if (number === page.pageNumber) {
      setFocus(line);
      return;
    }
    job.current?.abort();
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    setProgress(`Reading source page ${number} locally…`);
    setError("");
    try {
      const data = await readPage(file, number, controller.signal, language);
      if (controller.signal.aborted) return;
      // Preserve the text and coordinates used for the draft, including OCR output.
      const captured = sources.find((source) => source.pageNumber === number);
      if (!captured) throw Error("This source page is outside the reviewed range.");
      setPage({ ...captured, preview: data.preview });
      setFocus(line);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e.message || "Could not open the source page.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function edit(patch) {
    setConfirmed(false);
    setDraft({ ...draft, ...patch });
  }
  function editRow(i, key, value) {
    edit({
      rows: draft.rows.map((r, j) => (i === j ? { ...r, [key]: value } : r)),
    });
  }
  let verified = null,
    issue = "";
  if (draft)
    try {
      verified = reviewHoldings(draft, eligible, demoToken() ? 7 : 10);
    } catch (e) {
      issue = e.message;
    }
  function download() {
    const url = URL.createObjectURL(
      new Blob([exportCsv(verified)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "reviewed-holdings.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const box = page?.lines[focus]?.box;
  return (
    <Paper component="section" className="research-card" sx={{ my: 2 }}>
      <h2>Import holdings</h2>
      <p>
        Choose a USD stock table with English or Chinese headers, such as Ticker,
        Quantity, Price, Market Value, 证券代码、数量、单价或市值. Statements can
        have a combined name and ticker, two header lines or labelled tax lots.
        You can review consecutive PDF pages together. The file is processed in this tab.
      </p>
      <p>
        <a href="/examples/holdings-sample.png" download>
          Download a fictional sample statement (PNG)
        </a>
      </p>
      <label style={{ display: "block", marginBottom: 12 }}>
        Recognition language{" "}
        <select
          value={language}
          disabled={busy || Boolean(file)}
          onChange={(e) => setLanguage(e.target.value)}
        >
          <option value="eng">English</option>
          <option value="chi_sim">简体中文</option>
          <option value="chi_tra">繁體中文</option>
        </select>
      </label>
      <p>Choose the language before opening a screenshot or scanned PDF. Discard the file to change it.</p>
      <input
        ref={picker}
        type="file"
        aria-label="Holdings statement"
        accept=".png,.jpg,.jpeg,.pdf"
        onChange={(e) => {
          if (e.target.files[0]) read(e.target.files[0]);
        }}
      />
      {(file || busy) && <Button onClick={clear}>Discard file</Button>}
      {busy && <p role="status">{progress}</p>}
      {error && <Alert severity="error">{error}</Alert>}
      {page && (
        <>
          <p>
            {page.method} · Page {page.pageNumber} of {page.pages}
          </p>
          {page.pages > 1 && (
            <>
              <label>
                {combined ? "Preview page" : "Statement page"}{" "}
                <select
                  disabled={busy}
                  value={page.pageNumber}
                  onChange={(e) => combined
                    ? showSource(Number(e.target.value))
                    : read(file, Number(e.target.value))}
                >
                  {(combined ? sources.map((source) => source.pageNumber)
                    : Array.from({ length: page.pages }, (_, i) => i + 1)).map((number) => (
                    <option key={number} value={number}>{number}</option>
                  ))}
                </select>
              </label>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", margin: "16px 0" }}>
                <TextField
                  label="First holdings page"
                  type="number"
                  size="small"
                  value={range.first}
                  disabled={busy}
                  inputProps={{ min: 1, max: page.pages, step: 1 }}
                  onChange={(e) => changeRange("first", e.target.value)}
                />
                <TextField
                  label="Last holdings page"
                  type="number"
                  size="small"
                  value={range.last}
                  disabled={busy}
                  inputProps={{ min: 1, max: page.pages, step: 1 }}
                  onChange={(e) => changeRange("last", e.target.value)}
                />
                <Button variant="outlined" disabled={busy || !validRange} onClick={readRange}>
                  Review selected pages
                </Button>
                {(combined || !draft) && <Button disabled={busy} onClick={() => read(file, page.pageNumber)}>
                  Return to single-page review
                </Button>}
              </div>
              <p>
                Select the stock-table pages in order, ending with one stock-only subtotal.
                Check that the range includes every holding covered by that subtotal.
              </p>
            </>
          )}
          {combined && <p>{draft?.rows.length || 0} stock rows from pages {sources[0]?.pageNumber}–{sources.at(-1)?.pageNumber}.</p>}
          {rangeChanged && <Alert severity="info">Review the selected range before using these holdings.</Alert>}
          <div style={{ position: "relative", maxWidth: 800 }}>
            <img
              src={page.preview}
              alt="Original holdings page for verification"
              style={{ display: "block", width: "100%" }}
            />
            {box && (
              <div
                style={{
                  position: "absolute",
                  left: box[0] * 100 + "%",
                  top: box[1] * 100 + "%",
                  width: (box[2] - box[0]) * 100 + "%",
                  height: (box[3] - box[1]) * 100 + "%",
                  outline: "2px solid #078484",
                  pointerEvents: "none",
                }}
              />
            )}
          </div>
        </>
      )}
      {draft && page && (
        <>
          {draft.manualLayout && (
            <Alert severity="info">
              This page needs manual column review. Select a source line below
              to add a holding. Enter the statement date, currency and the
              printed market-value subtotal for the same stock holdings. Pages
              with short positions cannot be simulated as a long-only portfolio.
            </Alert>
          )}
          <details key={page.pageNumber}>
            <summary>Recognized source text</summary>
            <ol style={{ paddingLeft: 32 }}>
              {page.lines.map((l, i) => (
                <li key={i} style={{ overflowWrap: "anywhere" }}>
                  {l.text}{" "}
                  <Button
                    size="small"
                    disabled={
                      busy || draft.rows.length >= 50 ||
                      draft.rows.some((r) => (r.sources || [r]).some((source) =>
                        source.line === i && (source.pageNumber ?? sources[0]?.pageNumber) === page.pageNumber))
                    }
                    onClick={() => {
                      edit({ rows: [...draft.rows, { ...emptyRow(), line: i, pageNumber: page.pageNumber }] });
                      setFocus(i);
                    }}
                    aria-label={"Add holding from line " + (i + 1)}
                  >
                    Use line {i + 1}
                  </Button>
                </li>
              ))}
            </ol>
          </details>
          <p>
            Check every stock row against its source page. Exclude cash from the
            holdings subtotal. Blank market values are calculated from quantity
            × price.
          </p>
          <div
            style={{
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
              margin: "16px 0",
            }}
          >
            {Object.entries({
              date: "Statement date",
              currency: "Currency",
              total: "Source holdings subtotal (USD)",
            }).map(([key, label]) => (
              <TextField
                size="small"
                key={key}
                label={label}
                disabled={busy}
                type={key === "date" ? "date" : "text"}
                InputLabelProps={{ shrink: true }}
                value={draft[key]}
                onChange={(e) => edit({ [key]: e.target.value })}
              />
            ))}
          </div>
          {draft.rows.map((r, i) => {
            const sourceNumber = r.pageNumber ?? sources[0]?.pageNumber;
            const source = sources.find((item) => item.pageNumber === sourceNumber);
            return (
              <div
                key={i}
                style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}
                onFocus={() => setFocus(sourceNumber === page.pageNumber ? r.line : null)}
              >
                {Object.entries({
                  ticker: "Ticker",
                  qty: "Quantity",
                  price: "Price (USD)",
                  value: "Market value (USD)",
                }).map(([key, label]) => (
                  <TextField
                    key={key}
                    size="small"
                    sx={{ width: 150 }}
                    label={label + " · " + (i + 1)}
                    value={r[key]}
                    disabled={busy}
                    onChange={(e) => editRow(i, key, e.target.value)}
                  />
                ))}
                {r.line !== null && r.needsReview && (
                  <small style={{ flexBasis: "100%" }}>
                    {combined && `Page ${sourceNumber} · `}Source line {r.line + 1} · {source?.lines[r.line]?.text}
                  </small>
                )}
                {r.line !== null && !r.sources && (
                  <Button disabled={busy} onClick={() => showSource(sourceNumber, r.line)}>
                    {r.needsReview ? "Check source" : "Source"} · {combined && `page ${sourceNumber}, `}line {r.line + 1}
                  </Button>
                )}
                {r.lotCount > 0 && (
                  <details style={{ flexBasis: "100%" }}>
                    <summary>{r.lotCount} tax {r.lotCount === 1 ? "lot" : "lots"} consolidated</summary>
                    {r.sources.map((item) => {
                      const number = item.pageNumber ?? sourceNumber;
                      const label = item.kind === "summary" ? "Position summary"
                        : `Tax lot ${r.sources.filter(ref => ref.kind !== "summary").indexOf(item) + 1}`;
                      return (
                        <Button key={number + ":" + item.line} disabled={busy} onClick={() => showSource(number, item.line)}>
                          {label} · {combined && `page ${number}, `}line {item.line + 1}
                        </Button>
                      );
                    })}
                  </details>
                )}
                <Button
                  disabled={busy}
                  onClick={() => edit({ rows: draft.rows.filter((_, j) => j !== i) })}
                >
                  Remove row {i + 1}
                </Button>
              </div>
            );
          })}
          <Button
            disabled={busy || draft.rows.length >= 50}
            onClick={() => edit({ rows: [...draft.rows, { ...emptyRow(), pageNumber: page.pageNumber }] })}
          >
            Add missing row
          </Button>
          {issue && <Alert severity="warning">{issue}</Alert>}
          {verified && (
            <p>
              {verified.tickers
                .map((t, i) => t + " " + (100 * verified.weights[i]).toFixed(2) + "%")
                .join(" · ")}
            </p>
          )}
          <FormControlLabel
            control={
              <Checkbox
                checked={confirmed}
                disabled={busy || rangeChanged || !verified}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
            }
            label="I checked every holding, currency, date and subtotal against the source."
          />
          <div>
            <Button
              disabled={busy || rangeChanged || !confirmed || !verified}
              variant="contained"
              onClick={() => {
                onUse(verified);
                clear();
              }}
            >
              Use reviewed holdings
            </Button>
            <Button disabled={busy || rangeChanged || !confirmed || !verified} onClick={download}>
              Export reviewed CSV
            </Button>
          </div>
        </>
      )}
    </Paper>
  );
}

import React, { useId, useState } from "react";
import {
  Alert, Box, Button, Chip, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, Typography,
} from "@mui/material";

const rowStatuses = {
  eligible: { label: "Can import", color: "success" },
  excluded: { label: "Excluded", color: "default" },
  review: { label: "Needs review", color: "warning" },
};
const sideLabels = { long: "Long", short: "Short" };
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const filterLabel = {
  display: "flex", flexDirection: "column", gap: 0.5, minWidth: 136,
  color: "text.secondary", fontSize: "0.875rem",
};
const filterInput = {
  bgcolor: "background.paper", color: "text.primary", font: "inherit",
  border: 1, borderColor: "divider", borderRadius: 1, p: 1,
};

function SourceButton({ source, subject, busy, onSource }) {
  if (!Number.isInteger(source.line) || source.line < 0) return null;
  const location = [
    source.pageNumber ? `page ${source.pageNumber}` : "",
    `line ${source.line + 1}`,
  ].filter(Boolean).join(", ");
  return (
    <Button
      size="small"
      disabled={busy}
      aria-label={`Source for ${subject} · ${location}`}
      onClick={() => onSource(source.pageNumber, source.line)}
    >
      {location}
    </Button>
  );
}

export default function PositionFilterPanel({ inventory, busy, onSource }) {
  const heading = useId();
  const [currency, setCurrency] = useState("all");
  const [side, setSide] = useState("all");
  const { rows, reason, reconciliation } = inventory;
  const currencies = [...new Set(rows.map((row) => row.currency || "unknown"))].sort();
  const visibleRows = rows.filter((row) => (currency === "all" || currency === (row.currency || "unknown")) &&
    (side === "all" || side === (row.side || "unknown")));
  const eligibleCount = rows.filter((row) => row.status === "eligible").length;
  const byNet = reconciliation?.kind === "net";

  return (
    <Box
      component="section"
      aria-labelledby={heading}
      sx={{ my: 2, p: { xs: 1.5, sm: 2 }, border: 1, borderColor: "divider", borderRadius: 1 }}
    >
      <Typography component="h3" variant="h6" id={heading}>Position eligibility</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
        Filters change this view only. Only verified USD long positions enter the simulator.
      </Typography>
      <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", my: 1.5 }}>
        <Box component="label" sx={filterLabel}>
          Currency
          <Box
            component="select"
            aria-label="Position currency filter"
            sx={filterInput}
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
          >
            <option value="all">All currencies</option>
            {currencies.map((item) => (
              <option key={item} value={item}>{item === "unknown" ? "Unknown" : item}</option>
            ))}
          </Box>
        </Box>
        <Box component="label" sx={filterLabel}>
          Position side
          <Box
            component="select"
            aria-label="Position side filter"
            sx={filterInput}
            value={side}
            onChange={(event) => setSide(event.target.value)}
          >
            <option value="all">All sides</option>
            <option value="long">Long</option>
            <option value="short">Short</option>
            {rows.some((row) => !row.side) && <option value="unknown">Unknown</option>}
          </Box>
        </Box>
      </Box>
      <Typography variant="body2" role="status" sx={{ my: 1 }}>
        {visibleRows.length} of {rows.length} rows shown. {eligibleCount} of {rows.length} rows can import.
      </Typography>
      {visibleRows.length ? (
        <TableContainer sx={{ width: "100%", overflowX: "auto" }}>
          <Table size="small" aria-label="Position eligibility" sx={{ minWidth: 590 }}>
            <TableHead>
              <TableRow>
                <TableCell>Holding</TableCell>
                <TableCell>Import status</TableCell>
                <TableCell>Currency</TableCell>
                <TableCell>Side</TableCell>
                <TableCell align="right">Quantity</TableCell>
                <TableCell align="right">Market value</TableCell>
                <TableCell>Source</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {visibleRows.map((row) => {
                const status = rowStatuses[row.status] ?? rowStatuses.review;
                const ticker = row.ticker || "Unreadable ticker";
                return (
                  <TableRow key={`${row.pageNumber ?? ""}:${row.line}`}>
                    <TableCell component="th" scope="row" sx={{ fontWeight: 600 }}>{ticker}</TableCell>
                    <TableCell sx={{ minWidth: 130 }}>
                      <Chip size="small" variant="outlined" label={status.label} color={status.color} />
                      {row.reason && (
                        <Typography display="block" variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
                          {row.reason}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>{row.currency || "Unknown"}</TableCell>
                    <TableCell>{sideLabels[row.side] || "Unknown"}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>{row.qty || "—"}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>{row.value || "—"}</TableCell>
                    <TableCell>
                      <SourceButton source={row} subject={ticker} busy={busy} onSource={onSource} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      ) : (
        <Typography variant="body2" color="text.secondary" sx={{ my: 2 }}>
          No positions match these filters.
        </Typography>
      )}
      {reason && <Alert severity="warning" sx={{ mt: 1.5 }}>{reason}</Alert>}
      {reconciliation && (
        <Box sx={{ pt: 1.5, mt: 1.5, borderTop: 1, borderColor: "divider" }}>
          <Typography variant="subtitle2">USD subtotal reconciliation</Typography>
          <Box component="dl" sx={{
            display: "grid", gridTemplateColumns: "minmax(0, max-content) auto", justifyContent: "start",
            gap: "4px 16px", my: 0.5, fontSize: "0.875rem", "& dd": { m: 0, textAlign: "right" },
          }}>
            <dt>{byNet ? "Printed USD net subtotal" : "Printed USD long subtotal"}</dt>
            <dd>{usd.format(reconciliation.printedTotal)}</dd>
            {byNet && (
              <>
                <dt>USD short value added back</dt>
                <dd>{usd.format(reconciliation.shortValue)}</dd>
              </>
            )}
            <dt>USD long subtotal for import</dt>
            <dd><strong>{usd.format(reconciliation.longValue)}</strong></dd>
          </Box>
          <SourceButton source={reconciliation} subject="USD subtotal" busy={busy} onSource={onSource} />
        </Box>
      )}
    </Box>
  );
}

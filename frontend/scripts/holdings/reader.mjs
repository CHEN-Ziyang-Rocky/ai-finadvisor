// Browser entry point. All file data and OCR output live inside this tab.
const base = new URL("./", import.meta.url).href;
const maxPixels = 8_000_000;
function checkDimensions(width, height) {
  if (
    !(
      width > 0 &&
      height > 0 &&
      width * height <= maxPixels &&
      Math.max(width, height) <= 6500
    )
  ) {
    throw Error(
      "Crop the image to the holdings table (up to 8 megapixels and 6500 pixels per side).",
    );
  }
}
function jpegDimensions(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 2;
  while (pos + 9 < bytes.length) {
    if (bytes[pos++] !== 255) break;
    while (bytes[pos] === 255) pos++;
    const marker = bytes[pos++];
    if ([0xc0, 0xc1, 0xc2].includes(marker))
      return [view.getUint16(pos + 5), view.getUint16(pos + 3)];
    const size = view.getUint16(pos);
    if (size < 2) break;
    pos += size;
  }
  throw Error("The JPEG header could not be read.");
}

// Only an explicit table header can select the quantity and the two market fields.
// In particular, an average cost or converted value is not a market-price check.
const quantityColumns = [
  ["symbol", /^(?:ticker|symbol|stock symbol|股票代[码碼]|[证證]券代[码碼])$/iu],
  ["quantity", /^(?:qty|quantity|shares|持[仓倉][数數]量|持有[数數]量|股[数數]|[数數]量)$/iu],
  ["price", /^(?:price(?: per unit)?|unit price|last price|clos(?:e|ing) price|market price|收[盘盤]价|收[盘盤]價|市[价價]|单价|單價|[现現][价價])$/iu],
  ["value", /^(?:value|(?:ending )?market value|position value|持[仓倉]市值|股票市值|[证證]券市值|市值)$/iu],
  ["other", /^(?:description|company name|security name|security description|sector|industry|asset class|currency|cost basis|total cost basis|average cost|cost price|base currency value|base value|unrealized (?:gain\/loss|p&l)|level of detail|lot id|lot number|date acquired|[证證]券名称|股票名称|[币幣][种種]|成本|[仓倉]位|未[实實][现現]盈[亏虧])$/iu],
];
const quantityRoles = ["symbol", "quantity", "price", "value"];
function quantityHeader(words) {
  const positions = [];
  let cursor = 0;
  while (cursor < words.length) {
    let length = Math.min(4, words.length - cursor);
    let field;
    for (; length > 0 && !field; length--) {
      const label = words.slice(cursor, cursor + length).map(word => word.text).join(" ").normalize("NFKC")
        .replace(/\(\s*(?:USD|\$)\s*\)/giu, "").trim().replace(/\s+/g, " ");
      field = quantityColumns.find(([, pattern]) => pattern.test(label) || pattern.test(label.replace(/\s+/g, "")))?.[0];
    }
    if (!field) return null;
    positions.push({ field, x: words[cursor].x });
    cursor += length + 1;
  }
  if (!quantityRoles.every(field => positions.filter(column => column.field === field).length === 1))
    return null;
  if (positions.some(({ x }, index) => !Number.isFinite(x) || (index && x <= positions[index - 1].x)))
    return null;
  return positions;
}

function numericToken(text, dollar = false) {
  let value = text.normalize("NFKC").trim();
  if (dollar) value = value.replace(/^\$\s*/, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,8})?$/u.test(value)) return NaN;
  const number = Number(value.replace(/,/g, ""));
  return number > 0 && number <= 1e12 ? number : NaN;
}

function quantityCheck(words, columns) {
  const cells = {};
  for (const [index, { field, x }] of columns.entries()) {
    if (!quantityRoles.includes(field)) continue;
    const width = Math.min(x - (columns[index - 1]?.x ?? -Infinity), (columns[index + 1]?.x ?? Infinity) - x);
    const matches = words.filter(word => Math.abs(word.x - x) < width * 0.42);
    if (matches.length !== 1) return null;
    cells[field] = matches[0];
  }
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(cells.symbol.text) || /^(?:CASH|USD|TOTAL)$/u.test(cells.symbol.text))
    return null;
  const qty = numericToken(cells.quantity.text);
  const price = numericToken(cells.price.text, true);
  const value = numericToken(cells.value.text, true);
  if (![qty, price, value].every(Number.isFinite) || Math.abs(qty * price - value) <= 0.0100001)
    return null;
  return { word: cells.quantity, price, value };
}

function quantityCrop(canvas, lines, index, word, scale) {
  const { box, words } = lines[index];
  const position = words.indexOf(word);
  const height = (box[3] - box[1]) * canvas.height;
  const left = Math.floor(Math.max(0, (words[position - 1]?.endX ?? 0) * canvas.width + 1, word.x * canvas.width - height * 0.5));
  const right = Math.ceil(Math.min(canvas.width, (words[position + 1]?.x ?? 1) * canvas.width - 1, word.endX * canvas.width + height * 0.85));
  const top = Math.floor(Math.max(0, (lines[index - 1]?.box[3] ?? 0) * canvas.height, box[1] * canvas.height - height * 0.23));
  const bottom = Math.ceil(Math.min(canvas.height, (lines[index + 1]?.box[1] ?? 1) * canvas.height, box[3] * canvas.height + height * 0.23));
  const width = right - left, depth = bottom - top;
  if (width < 3 || depth < 3 || width * depth * scale ** 2 > 500_000) return null;
  const border = 16;
  const crop = document.createElement("canvas");
  crop.width = width * scale + 2 * border;
  crop.height = depth * scale + 2 * border;
  const ctx = crop.getContext("2d", { alpha: false });
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, crop.width, crop.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, left, top, width, depth, border, border, width * scale, depth * scale);
  return crop;
}

async function recheckQuantities(canvas, lines, worker, deadline) {
  const checks = [];
  let columns = null;
  for (const [index, line] of lines.entries()) {
    const heading = quantityHeader(line.words);
    if (heading) columns = heading;
    else if (/^\s*(?:(?:stocks?\s+)?(?:sub)?total\b|cash\b|bonds?\b|(?:stock|cash|option|bond) positions\b)/iu.test(line.text)) columns = null;
    else if (columns) {
      const check = quantityCheck(line.words, columns);
      if (check) checks.push({ index, ...check });
      if (checks.length === 8) break;
    }
  }
  if (!checks.length) return;
  await Promise.race([worker.setParameters({
    tessedit_pageseg_mode: "7",
    // Preserve visible signs and parentheses so a non-positive crop is rejected, never stripped.
    tessedit_char_whitelist: "0123456789,.()-−+$",
    user_defined_dpi: "300",
  }), deadline]);
  for (const { index, word, price, value } of checks) {
    let corrected = "";
    for (const scale of [2, 4]) {
      const crop = quantityCrop(canvas, lines, index, word, scale);
      if (!crop) { corrected = ""; break; }
      const { data } = await Promise.race([worker.recognize(crop, {}, { text: true }), deadline]);
      const read = data.text.trim();
      if (data.confidence < 75 || !Number.isFinite(numericToken(read)) ||
        Math.abs(numericToken(read) * price - value) > 0.0100001 ||
        (corrected && numericToken(corrected) !== numericToken(read))) {
        corrected = "";
        break;
      }
      corrected = read;
    }
    if (!corrected) continue;
    const original = word.text;
    const line = lines[index];
    word.text = corrected;
    line.text = line.words.map(({ text }) => text).join(" ");
    line.quantityCorrection = { original, corrected };
  }
}

async function recognize(canvas, signal, languages) {
  const { default: ocr } = await import("./ocr.js");
  signal?.throwIfAborted();
  let worker,
    expired = false,
    timer,
    abort,
    failWorker;
  const deadline = new Promise((_, reject) => {
    failWorker = () =>
      reject(Error("The recognition engine could not read this page."));
    abort = () => reject(Error("Recognition cancelled."));
    signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(
      () => reject(Error("Recognition timed out. Try a smaller crop.")),
      45000,
    );
  });
  try {
    const ready = ocr
      .createWorker(languages, 1, {
        workerPath: base + "ocr-worker.js",
        corePath: base + "core.js",
        langPath: base,
        workerBlobURL: false,
        cacheMethod: "none",
        errorHandler: failWorker,
      })
      .then(async (instance) => {
        if (expired) {
          await instance.terminate();
          return;
        }
        worker = instance;
      });
    await Promise.race([ready, deadline]);
    await Promise.race([
      worker.setParameters({
        tessedit_pageseg_mode: "6",
        preserve_interword_spaces: "1",
      }),
      deadline,
    ]);
    const { data } = await Promise.race([
      worker.recognize(canvas, {}, { blocks: true, text: true }),
      deadline,
    ]);
    const lines = (data.blocks || []).flatMap((b) =>
      b.paragraphs.flatMap((p) =>
        p.lines.map((line) => ({
          text: line.text.trim(),
          confidence: line.confidence,
          words: line.words.map((w) => ({
            text: w.text.trim(),
            x: w.bbox.x0 / canvas.width,
            endX: w.bbox.x1 / canvas.width,
          })),
          box: [
            line.bbox.x0 / canvas.width,
            line.bbox.y0 / canvas.height,
            line.bbox.x1 / canvas.width,
            line.bbox.y1 / canvas.height,
          ],
        })),
      ),
    );
    try {
      await recheckQuantities(canvas, lines, worker, deadline);
    } catch {
      // A slow or unavailable crop pass can leave the original cells for manual review.
      signal?.throwIfAborted();
    }
    return lines;
  } finally {
    expired = true;
    clearTimeout(timer);
    if (abort) signal?.removeEventListener("abort", abort);
    await worker?.terminate();
  }
}
function pdfLines(items, viewport) {
  const groups = [];
  for (const item of items) {
    if (!item.str?.trim()) continue;
    const x = item.transform[4],
      y = item.transform[5];
    const [x0, bottom] = viewport.convertToViewportPoint(x, y);
    const [right, top] = viewport.convertToViewportPoint(
      x + item.width,
      y + item.height,
    );
    const group = groups.find(
      (g) =>
        Math.abs(g.y - bottom) <= Math.max(2, Math.abs(bottom - top) * 0.3),
    );
    const word = { x0, right, top, bottom, text: item.str.trim() };
    if (group) group.words.push(word);
    else groups.push({ y: bottom, words: [word] });
  }
  return groups
    .sort((a, b) => a.y - b.y)
    .map(({ words }) => ({
      text: words
        .sort((a, b) => a.x0 - b.x0)
        .map((w) => w.text)
        .join(" "),
      words: words.map((w) => ({
        text: w.text,
        x: w.x0 / viewport.width,
        endX: w.right / viewport.width,
      })),
      confidence: null,
      box: [
        Math.min(...words.map((w) => w.x0)) / viewport.width,
        Math.min(...words.map((w) => w.top)) / viewport.height,
        Math.max(...words.map((w) => w.right)) / viewport.width,
        Math.max(...words.map((w) => w.bottom)) / viewport.height,
      ],
    }));
}
export async function readHoldingsPage(file, pageNumber = 1, signal, language = "eng", { includePreview = true } = {}) {
  const languages = { eng: "eng", chi_sim: "chi_sim+eng", chi_tra: "chi_tra+eng" };
  if (!Object.hasOwn(languages, language))
    throw Error("Choose English, Simplified Chinese or Traditional Chinese for recognition.");
  if (!file?.size || file.size > 8 * 1024 * 1024)
    throw Error("Choose a PDF, PNG or JPEG up to 8 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  let lines = [],
    pages = 1,
    method = "Image OCR";
  if (new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-") {
    const pdf = await import("./pdf.js");
    pdf.GlobalWorkerOptions.workerSrc = base + "pdf-worker.js";
    const loading = pdf.getDocument({
      data: bytes,
      isEvalSupported: false,
      maxImageSize: maxPixels,
      useSystemFonts: true,
      useWasm: false,
      disableFontFace: true,
      stopAtErrors: true,
    });
    const passwordRequired = new Promise((_, reject) => {
      loading.onPassword = () =>
        reject(
          Error("Unlock the PDF locally or choose a screenshot of the table."),
        );
    });
    try {
      const doc = await Promise.race([loading.promise, passwordRequired]);
      pages = doc.numPages;
      if (pages > 32 || pageNumber < 1 || pageNumber > pages)
        throw Error("Choose one valid page from a PDF of at most 32 pages.");
      const page = await doc.getPage(pageNumber);
      const size = page.getViewport({ scale: 1 });
      let viewport = page.getViewport({
        scale: Math.min(2, 2000 / Math.max(size.width, size.height)),
      });
      const content = await page.getTextContent();
      if (content.items.length > 4000)
        throw Error("This page is too dense. Crop the table as an image.");
      lines = pdfLines(content.items, viewport);
      const needsOcr = lines.length < 3 ||
        !lines.some((l) =>
          /ticker|symbol|security|description|quantity|shares|market\s+value|代\s*[码碼]|[证證]\s*券|股\s*票|[数數]\s*量|市\s*值|\b[A-Z][A-Z0-9.-]{0,9}\b\s+\d[\d,]*(?:\.\d+)?\b/i.test(l.text),
        );
      if (needsOcr && language !== "eng") {
        viewport = page.getViewport({ scale: Math.min(3, 2800 / Math.max(size.width, size.height)) });
      }
      signal?.throwIfAborted();
      if (needsOcr || includePreview) {
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      }
      method = needsOcr ? "Scanned page OCR" : "PDF text";
      if (needsOcr) lines = await recognize(canvas, signal, languages[language]);
    } finally {
      await loading.destroy();
    }
  } else {
    const png =
      bytes.length >= 24 &&
      [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
    if (!png && !(bytes[0] === 255 && bytes[1] === 216))
      throw Error("Supported files are PDF, PNG and JPEG.");
    const v = new DataView(bytes.buffer);
    checkDimensions(
      ...(png ? [v.getUint32(16), v.getUint32(20)] : jpegDimensions(bytes)),
    );
    const bitmap = await createImageBitmap(file);
    try {
      checkDimensions(bitmap.width, bitmap.height);
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }
    lines = await recognize(canvas, signal, languages[language]);
  }
  signal?.throwIfAborted();
  return {
    method,
    pages,
    pageNumber,
    lines,
    preview: includePreview ? canvas.toDataURL("image/png") : null,
  };
}

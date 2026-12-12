// Serve pinned OCR/PDF assets from the application origin, on demand.
const fs = require("node:fs");
const path = require("node:path");
const frontend = path.resolve(__dirname, "..");
const out = path.join(
  frontend,
  process.argv[2] === "public" ? "public" : "build",
  "static",
  "holdings-v1",
);
fs.mkdirSync(out, { recursive: true });
const files = {
  "pdfjs-dist/build/pdf.min.mjs": "pdf.js",
  "pdfjs-dist/build/pdf.worker.min.mjs": "pdf-worker.js",
  "tesseract.js/dist/tesseract.esm.min.js": "ocr.js",
  "tesseract.js/dist/worker.min.js": "ocr-worker.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js": "core.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz":
    "eng.traineddata.gz",
  "@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz":
    "chi_sim.traineddata.gz",
  "@tesseract.js-data/chi_tra/4.0.0_best_int/chi_tra.traineddata.gz":
    "chi_tra.traineddata.gz",
  "pdfjs-dist/LICENSE": "PDF-LICENSE.txt",
  "tesseract.js/LICENSE.md": "OCR-LICENSE.txt",
  "tesseract.js-core/LICENSE": "CORE-LICENSE.txt",
  "tesseract.js/dist/tesseract.min.js.LICENSE.txt": "OCR-NOTICES.txt",
  "tesseract.js/dist/worker.min.js.LICENSE.txt": "WORKER-NOTICES.txt",
};
for (const [source, name] of Object.entries(files))
  fs.copyFileSync(
    path.join(frontend, "node_modules", source),
    path.join(out, name),
  );
fs.copyFileSync(
  path.join(__dirname, "holdings/reader.mjs"),
  path.join(out, "reader.js"),
);

// Language packages contain no license files. Preserve their published metadata
// and provide the Apache-2.0 terms used by the upstream traineddata repository.
const languageNotices = [
  "Tesseract language data models from @tesseract.js-data packages.",
  "Upstream repository license https://github.com/naptha/tessdata/blob/gh-pages/LICENSE",
  "The Apache-2.0 terms are included in LANGUAGE-DATA-LICENSE.txt.",
  "Published package metadata follows. Files are copied without modification.",
];
for (const language of ["eng", "chi_sim", "chi_tra"]) {
  const metadata = JSON.parse(fs.readFileSync(
    path.join(frontend, "node_modules", "@tesseract.js-data", language, "package.json"),
    "utf8",
  ));
  languageNotices.push(JSON.stringify({
    name: metadata.name,
    version: metadata.version,
    author: metadata.author,
    contributors: metadata.contributors,
    packageLicense: metadata.license,
    repository: metadata.repository,
    modelPath: "4.0.0_best_int/" + language + ".traineddata.gz",
  }, null, 2));
}
fs.writeFileSync(path.join(out, "LANGUAGE-DATA-NOTICES.txt"), languageNotices.join("\n\n") + "\n");
fs.copyFileSync(
  path.join(frontend, "node_modules", "tesseract.js", "LICENSE.md"),
  path.join(out, "LANGUAGE-DATA-LICENSE.txt"),
);

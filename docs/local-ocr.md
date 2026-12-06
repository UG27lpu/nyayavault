# Optional, offline text extraction

`server/src/services/extraction.ts` uses this order:

1. Supplied sidecar transcript (`sidecar-transcript`). No measured recognition score is available: confidence is **0**, and human review is required.
2. UTF-8 text/JSON (`native-text`). No external tools are needed.
3. PDF text layer via optional `pdftotext`, including compressed content/font maps. If unavailable or unsuccessful, the existing limited literal `Tj` extraction remains a dependency-free fallback, explicitly labeled and requiring review.
4. Local Tesseract for raster images, or `pdftoppm` followed by Tesseract for image-only PDFs.

There is no hosted OCR, network access, package runner, or model download in this pipeline. Install the native tools and desired Tesseract language data **separately** in an OCR-enabled deployment. Text-only deployments need none of them. Tool/model failures yield empty derived text (or the PDF literal fallback), zero recognition confidence, and a human-review flag; they do not invent transcripts.

## Language configuration

- `PRAMANA_OCR_LANGUAGES`: Tesseract codes, default `eng+hin`. For example `eng`, `hin`, or `eng+hin`; `en`, `hi`, and `mixed` are accepted aliases. `extract` also accepts a fourth argument `{ languages: 'eng+hin' }`.
- Install models in Tesseract's normal local data directory, or use Tesseract's standard `TESSDATA_PREFIX` environment variable. Availability is checked with `tesseract --list-langs` using a bounded, shell-free process.
- `PRAMANA_OCR_HINDI_MODEL`: optional path to a **local** `hin.traineddata.gz`. When Hindi is requested but not installed, this gzip can supplement system English in a private temporary tessdata directory. In this development checkout the default candidate is `references/nyayavault/models/tesseract/hin.traineddata.gz`. Missing/corrupt files are harmless; installed languages remain usable. An explicit Hindi-only request with no usable Hindi model produces no OCR text.
- The reported engine lists the languages actually supplied to Tesseract, not just those requested. The result's language is detected from the extracted text.

No traineddata or ONNX binaries are vendored by this change. The reference model stays in its existing reference location with its upstream licensing; deployments distributing model files must retain their upstream model licenses/notices.

## Safety and limitations

- No shell interpolation: fixed executable names and separate `execFile` arguments; language codes are validated. Raster signatures are checked before OCR rather than accepting text image-path lists.
- Binary inputs: at most **25 MiB**. Derived text: at most **1 MiB**. Each child has bounded stdout/stderr and a **15-second** hard-kill timeout within a **60-second** command budget per extraction. `{ timeoutMs }` may lower this budget.
- At most **two** local extractions run simultaneously; excess work returns a review-required busy result rather than creating an unbounded queue.
- PDFs: first **10 pages** at most, rendered within **2400 × 2400** pixels per page. PDF OCR engines explicitly report this page bound; PDF text reaching the page bound requires review. A PDF with extractable text takes the text-layer path, so mixed scanned/text PDFs may still need manual transcription of image-only pages.
- Raster images: PNG, JPEG, TIFF, BMP, and WebP signatures are accepted; actual format support depends on the local Tesseract/Leptonica build. Multipage images process only the **first frame**, as the engine label states.
- Temporary inputs, rendered pages, and expanded models are private to one extraction and removed in `finally`, including after command failure, timeout, or output overflow. Originals are unchanged.
- OCR scores come from Tesseract TSV word confidences, normalized to 0–1. They are not calibrated legal/evidentiary confidence. **All OCR results require human verification**, even with high scores. There is no handwriting-specialized model or claim of reliable handwritten Devanagari recognition.

Run `npm run typecheck` and `npm test`. Tests cover optional dependencies, priority/fallback behavior, language selection and local gzip staging, bounded processes/pages/output, and cleanup. A real image/image-only-PDF smoke test runs when Tesseract, Poppler, and English data are installed, otherwise it skips.

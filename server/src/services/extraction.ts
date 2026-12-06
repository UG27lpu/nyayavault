import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { all, run, now } from '../db/index.ts';
import { embed, toBlob, DIMS, MODEL_ID, tokenize } from './embeddings.ts';
import { id } from '../core/ids.ts';

/**
 * Text extraction and derived metadata.
 *
 * Everything this module produces is written to a derived namespace
 * (`derived_text`, `embeddings`, `entities`) and is marked machine-generated with
 * a confidence score and a human-verification state. It never touches the sealed
 * original. AI output is an index and a proposal - never evidence.
 */

export type ExtractionResult = {
  text: string;
  language: string;
  engine: string;
  confidence: number;
  needsHumanVerification: boolean;
};

const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_PAGES = 10;
const MAX_TIME_MS = 60_000;
const unzip = promisify(gunzip);
let activeExtractions = 0;

export type ExtractionOptions = {
  /** Tesseract codes (e.g. eng+hin), or en/hi/mixed. Defaults to PRAMANA_OCR_LANGUAGES or eng+hin. */
  languages?: string;
  /** May lower, but never raise, the one-minute local processing budget. */
  timeoutMs?: number;
};

function result(text: string, engine: string, confidence: number, review: boolean): ExtractionResult {
  const bytes = Buffer.from(text);
  const truncated = bytes.length > MAX_TEXT_BYTES;
  const bounded = truncated ? bytes.subarray(0, MAX_TEXT_BYTES).toString('utf8').replace(/\uFFFD$/, '') : text;
  return {
    text: bounded,
    language: bounded ? detectLanguage(bounded) : 'unknown',
    engine: engine + (truncated ? ' (output-limited)' : ''),
    confidence: bounded ? confidence : 0,
    needsHumanVerification: review || truncated || !bounded,
  };
}

/** Only raster signatures: Tesseract must never interpret an uploaded text file as an image-path list. */
function isRaster(buffer: Buffer): boolean {
  return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    || buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
    || ['II*\0', 'MM\0*', 'BM'].some((magic) => buffer.subarray(0, magic.length).toString('latin1') === magic)
    || (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP');
}

/** Tesseract TSV word scores are recognition estimates, not evidentiary certainty. */
function parseTsv(tsv: string): { text: string; confidence: number } {
  const lines: string[] = [];
  let previousLine = '';
  let weightedScore = 0;
  let weight = 0;
  for (const row of tsv.split('\n')) {
    const cells = row.replace(/\r$/, '').split('\t');
    const score = Number(cells[10]);
    const word = cells.slice(11).join('\t').trim();
    if (cells[0] !== '5' || !word || !Number.isFinite(score) || score < 0 || score > 100) continue;
    const line = cells.slice(1, 5).join(':');
    if (line !== previousLine) lines.push(word);
    else lines[lines.length - 1] += ` ${word}`;
    previousLine = line;
    weightedScore += score * word.length;
    weight += word.length;
  }
  return { text: lines.join('\n'), confidence: weight ? weightedScore / weight / 100 : 0 };
}

export function detectLanguage(text: string): string {
  const devanagariCount = (text.match(/[ऀ-ॿ]/g) ?? []).length;
  const latinCount = (text.match(/[A-Za-z]/g) ?? []).length;
  if (devanagariCount > latinCount) return 'hi';
  if (devanagariCount > 0 && latinCount > 0) return 'mixed';
  return 'en';
}

/**
 * Offline, optional command-line tools only. Transcripts/native text take priority;
 * PDF text layers precede raster OCR. No downloads, shell, or hosted services.
 * OCR (including high-scoring printed text) always requires human verification.
 */
export async function extract(
  buffer: Buffer, mimeType: string, sidecarText?: string, options: ExtractionOptions = {},
): Promise<ExtractionResult> {
  if (sidecarText?.trim()) return result(sidecarText, 'sidecar-transcript', 0, true);
  if (mimeType.startsWith('text/') || mimeType === 'application/json') {
    return result(buffer.subarray(0, MAX_TEXT_BYTES + 4).toString('utf8'), 'native-text', 1, buffer.length > MAX_TEXT_BYTES);
  }
  const pdf = mimeType === 'application/pdf';
  if (!pdf && (!mimeType.startsWith('image/') || !isRaster(buffer))) return result('', 'none (unsupported format)', 0, true);
  if (buffer.length > MAX_INPUT_BYTES) return result('', 'none (input limit)', 0, true);

  // Preserve the old dependency-free literal PDF extraction as a fallback, not a
  // claim to decode compressed streams, font maps, or a complete document.
  const runs: string[] = [];
  if (pdf) {
    let length = 0;
    for (const match of buffer.toString('latin1').matchAll(/\((?:\\.|[^\\()])*\)\s*Tj/g)) {
      const text = match[0].slice(1, match[0].lastIndexOf(')')).replace(/\\([()\\])/g, '$1');
      runs.push(text);
      length += Buffer.byteLength(text) + 1;
      if (length > MAX_TEXT_BYTES) break;
    }
  }
  const fallback = result(runs.join(' ').trim(), 'pdf-text-layer (literal fallback)', 0.6, true);
  if (activeExtractions >= 2) return fallback.text ? fallback : result('', 'none (local OCR busy)', 0, true);
  activeExtractions++;
  let directory: string | undefined;
  const budget = options.timeoutMs;
  const deadline = Date.now() + (budget !== undefined && Number.isFinite(budget) ? Math.max(1, Math.min(budget, MAX_TIME_MS)) : MAX_TIME_MS);
  const command = (file: string, args: string[], maxBuffer = 4 * MAX_TEXT_BYTES, stdin?: Buffer): Promise<Buffer> => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return Promise.reject(new Error('Local extraction time limit'));
    return new Promise((resolveOutput, reject) => {
      const child = execFile(file, args, {
        shell: false, timeout: Math.min(15_000, remaining), killSignal: 'SIGKILL',
        maxBuffer, encoding: 'buffer', windowsHide: true,
        env: { ...process.env, LC_ALL: 'C', OMP_THREAD_LIMIT: '1' },
      }, (error, stdout) => error ? reject(error) : resolveOutput(stdout));
      // stdin forces image decoding instead of Tesseract's filename-list mode.
      // EPIPE is expected if a decoder exits before consuming a malformed image.
      child.stdin?.on('error', () => {});
      child.stdin?.end(stdin);
    });
  };
  let engine = 'none';
  try {
    directory = await mkdtemp(join(tmpdir(), 'pramana-ocr-'));
    const input = join(directory, pdf ? 'input.pdf' : 'input.img');
    await writeFile(input, buffer, { mode: 0o600 });
    if (pdf) {
      try {
        const text = (await command('pdftotext', ['-f', '1', '-l', String(MAX_PAGES), '-enc', 'UTF-8', input, '-'], MAX_TEXT_BYTES)).toString('utf8');
        if (text.trim()) return result(text.trim(), 'pdf-text-layer (pdftotext)', 0.9, text.trim().length <= 40 || (text.match(/\f/g) ?? []).length >= MAX_PAGES);
      } catch { /* Optional tool, malformed PDF, or bounded output: try the existing fallback/OCR. */ }
      if (fallback.text) return fallback;
    }

    const requested = options.languages ?? process.env.PRAMANA_OCR_LANGUAGES ?? 'eng+hin';
    const languageSpec = ({ en: 'eng', hi: 'hin', mixed: 'eng+hin' } as Record<string, string>)[requested] ?? requested;
    if (!/^[a-z][a-z0-9_]*(?:\+[a-z][a-z0-9_]*){0,7}$/.test(languageSpec) || languageSpec.length > 128) {
      return result('', 'none (invalid OCR languages)', 0, true);
    }
    const listing = (await command('tesseract', ['--list-langs'], 64 * 1024)).toString('utf8');
    const installed = new Set(listing.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^[a-z][a-z0-9_]*$/.test(line)));
    const languages = [...new Set(languageSpec.split('+'))].filter((language) => installed.has(language));
    const tessdataArgs: string[] = [];

    // A developer's existing local Hindi gzip may supplement system tessdata.
    // Nothing is vendored/downloaded; absent/corrupt models leave installed
    // languages usable. Deployments can instead install hin in TESSDATA_PREFIX.
    if (languageSpec.split('+').includes('hin') && !installed.has('hin')) {
      const model = process.env.PRAMANA_OCR_HINDI_MODEL
        ?? fileURLToPath(new URL('../../../references/nyayavault/models/tesseract/hin.traineddata.gz', import.meta.url));
      const systemData = listing.match(/List of available languages in "(.+)"/u)?.[1];
      try {
        if (!systemData || (await stat(model)).size > 8 * MAX_TEXT_BYTES) throw new Error('No bounded local model');
        const data = await unzip(await readFile(model), { maxOutputLength: 16 * MAX_TEXT_BYTES });
        const tessdata = join(directory, 'tessdata');
        // mkdtemp supplies a private directory for this extraction's models.
        await mkdir(tessdata);
        for (const language of languages) await symlink(resolve(systemData, `${language}.traineddata`), join(tessdata, `${language}.traineddata`));
        await writeFile(join(tessdata, 'hin.traineddata'), data, { mode: 0o600 });
        tessdataArgs.push('--tessdata-dir', tessdata);
        languages.push('hin');
      } catch { /* Hindi is optional; never fabricate Hindi recognition. */ }
    }
    if (!languages.length) return result('', 'none (requested OCR models unavailable)', 0, true);
    engine = `tesseract (${languages.join('+')}${pdf ? `; PDF up to ${MAX_PAGES} pages` : '; first image frame'})`;

    let images = [input];
    if (pdf) {
      await command('pdftoppm', ['-f', '1', '-l', String(MAX_PAGES), '-r', '200', '-scale-to', '2400', '-gray', input, join(directory, 'page')], 64 * 1024);
      images = (await readdir(directory)).filter((name) => /^page-\d+\.pgm$/.test(name))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(0, MAX_PAGES).map((name) => join(directory!, name));
    }
    const pages: string[] = [];
    let score = 0;
    let weight = 0;
    let totalBytes = 0;
    for (const image of images) {
      if ((await stat(image)).size > MAX_INPUT_BYTES) throw new Error('Raster size limit');
      // stdout TSV avoids unbounded output files. Page-number also bounds TIFFs
      // to their first frame. Explicit config avoids relying on a system tsv file.
      const tsv = await command('tesseract', ['stdin', 'stdout', ...tessdataArgs, '-l', languages.join('+'), '--psm', '3', '-c', 'stream_filelist=0', '-c', 'tessedit_page_number=0', '-c', 'tessedit_create_tsv=1'], 4 * MAX_TEXT_BYTES, await readFile(image));
      const page = parseTsv(tsv.toString('utf8'));
      pages.push(page.text);
      score += page.confidence * page.text.length;
      weight += page.text.length;
      totalBytes += Buffer.byteLength(page.text) + 2;
      if (totalBytes > MAX_TEXT_BYTES) break;
    }
    return result(pages.join('\n\n').trim(), engine, weight ? score / weight : 0, true);
  } catch (error) {
    const unavailable = (error as NodeJS.ErrnoException).code === 'ENOENT';
    return fallback.text ? fallback : result('', `${engine} (${unavailable ? 'local tool unavailable' : 'local extraction failed or limited'})`, 0, true);
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true });
    } finally {
      activeExtractions--;
    }
  }
}

export function indexDocument(documentId: string, caseId: string, title: string, result: ExtractionResult): void {
  run(
    `INSERT OR REPLACE INTO derived_text (document_id, text, language, engine, confidence, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    documentId, result.text, result.language, result.engine, result.confidence, now(),
  );
  run('DELETE FROM document_text WHERE document_id = ?', documentId);
  run(
    'INSERT INTO document_text (document_id, case_id, title, body) VALUES (?, ?, ?, ?)',
    documentId, caseId, title, result.text,
  );
  const vector = embed(`${title}\n${result.text}`);
  run(
    'INSERT OR REPLACE INTO embeddings (document_id, dims, vector, model) VALUES (?, ?, ?, ?)',
    documentId, DIMS, toBlob(vector), MODEL_ID,
  );
}

// ---------------------------------------------------------------- entities --

const PATTERNS: { type: string; pattern: RegExp; confidence: number }[] = [
  { type: 'phone', pattern: /\b(?:\+?91[-\s]?)?[6-9]\d{9}\b/g, confidence: 0.95 },
  { type: 'vehicle', pattern: /\b[A-Z]{2}[-\s]?\d{1,2}[-\s]?[A-Z]{1,2}[-\s]?\d{4}\b/g, confidence: 0.9 },
  { type: 'account', pattern: /\b\d{11,18}\b/g, confidence: 0.7 },
  { type: 'statute', pattern: /\b(?:BNS|BNSS|BSA|IPC|CrPC|POCSO|IT Act)\s*(?:§|section|sec\.?)?\s*\d+[A-Z]?\b/gi, confidence: 0.92 },
  { type: 'aadhaar', pattern: /\b\d{4}\s?\d{4}\s?\d{4}\b/g, confidence: 0.6 },
  { type: 'email', pattern: /[\w.+-]+@[\w-]+\.[\w.]+/g, confidence: 0.95 },
];

export function extractEntities(documentId: string, caseId: string, text: string): number {
  let count = 0;
  for (const { type, pattern, confidence } of PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const value = match[0].trim();
      const normalised = value.replace(/[\s-]/g, '').toUpperCase();
      run(
        `INSERT INTO entities (id, case_id, document_id, type, value, normalised, confidence, verified, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        id('ENT'), caseId, documentId, type, value, normalised, confidence, now(),
      );
      count++;
    }
  }
  return count;
}

/**
 * Cross-case link analysis: the same phone number, vehicle or account appearing
 * in otherwise unconnected FIRs. For NCRB specifically this is the high-value
 * capability, because national pattern detection is their mandate.
 */
export function crossCaseLinks(minCases = 2) {
  return all<{ type: string; normalised: string; case_count: number; cases: string; documents: string }>(
    `SELECT e.type, e.normalised,
            COUNT(DISTINCT e.case_id) AS case_count,
            GROUP_CONCAT(DISTINCT e.case_id) AS cases,
            GROUP_CONCAT(DISTINCT e.document_id) AS documents
     FROM entities e
     WHERE e.type IN ('phone','vehicle','account','email')
     GROUP BY e.type, e.normalised
     HAVING case_count >= ?
     ORDER BY case_count DESC, e.type`,
    minCases,
  );
}

export { tokenize };

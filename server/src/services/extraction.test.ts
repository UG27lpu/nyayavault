import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import PDFDocument from 'pdfkit';
import { extract } from './extraction.ts';

const execute = promisify(execFile);
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const tsv = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n'
  + '5\t1\t1\t1\t1\t1\t0\t0\t10\t10\t90\tCASE\n'
  + '5\t1\t1\t1\t1\t2\t0\t0\t10\t10\t60\t26190\n'
  + '5\t1\t1\t1\t2\t1\t0\t0\t10\t10\t-1\tignored\n';

// Executable test doubles exercise the real execFile boundary (no shell),
// including ENOENT, maxBuffer, SIGKILL, argument separation and cleanup.
const tool = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const input = name === 'tesseract' && args[0] === 'stdin' ? fs.readFileSync(0).toString('utf8') : undefined;
fs.appendFileSync(process.env.OCR_TEST_LOG, JSON.stringify({name,args,input}) + '\\n');
if (name === 'pdftotext') {
  if (process.env.OCR_TEST_PDF_TEXT) process.stdout.write(process.env.OCR_TEST_PDF_TEXT);
  else process.exitCode = 1;
} else if (name === 'pdftoppm') {
  const limit = Number(args[args.indexOf('-l') + 1]);
  for (let i = 1; i <= Math.min(limit, Number(process.env.OCR_TEST_PAGES || 2)); i++)
    fs.writeFileSync(args.at(-1) + '-' + i + '.pgm', 'P5\\n1 1\\n255\\nX' + i);
} else if (args[0] === '--list-langs') {
  process.stdout.write('List of available languages in "' + process.env.OCR_TEST_DATA + '/" (1):\\neng\\n');
} else if (process.env.OCR_TEST_MODE === 'timeout') {
  setTimeout(() => {}, 30000);
} else if (process.env.OCR_TEST_MODE === 'overflow') {
  process.stdout.write('X'.repeat(5 * 1024 * 1024));
} else if (process.env.OCR_TEST_MODE === 'failure') {
  process.exitCode = 1;
} else {
  if (args.includes('--tessdata-dir')) {
    const dir = args[args.indexOf('--tessdata-dir') + 1];
    fs.accessSync(path.join(dir, 'eng.traineddata'));
    fs.accessSync(path.join(dir, 'hin.traineddata'));
  }
  process.stdout.write(process.env.OCR_TEST_TSV.repeat(Number(process.env.OCR_TEST_REPEAT || 1)));
}
`;

async function withTools(
  names: string[], body: (root: string, log: () => Promise<{ name: string; args: string[]; input?: string }[]>) => Promise<void>,
  env: Record<string, string> = {},
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'pramana extraction-test-'));
  const saved = { ...process.env };
  try {
    await mkdir(join(root, 'bin'));
    await mkdir(join(root, 'temp'));
    await mkdir(join(root, 'data'));
    await writeFile(join(root, 'data', 'eng.traineddata'), 'fixture');
    for (const name of names) await writeFile(join(root, 'bin', name), tool, { mode: 0o700 });
    Object.assign(process.env, {
      PATH: join(root, 'bin'), TMPDIR: join(root, 'temp'),
      PRAMANA_OCR_LANGUAGES: 'eng+hin', PRAMANA_OCR_HINDI_MODEL: join(root, 'absent.gz'),
      OCR_TEST_LOG: join(root, 'log'), OCR_TEST_DATA: join(root, 'data'), OCR_TEST_TSV: tsv,
      ...env,
    });
    await body(root, async () => {
      try { return (await readFile(join(root, 'log'), 'utf8')).trim().split('\n').filter(Boolean).map((row) => JSON.parse(row)); }
      catch { return []; }
    });
    assert.deepEqual(await readdir(join(root, 'temp')), [], 'private extraction directories must be removed');
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    await rm(root, { recursive: true, force: true });
  }
}

describe('local extraction', { concurrency: false }, () => {
  test('sidecar and native text need no OCR dependency; transcripts are not claimed as OCR', async () => {
    await withTools([], async (_root, log) => {
      const transcript = await extract(png, 'image/png', 'गवाह राम');
      assert.equal(transcript.engine, 'sidecar-transcript');
      assert.equal(transcript.language, 'hi');
      assert.equal(transcript.confidence, 0, 'a transcript has no measured OCR confidence');
      assert.equal(transcript.needsHumanVerification, true);
      const native = await extract(Buffer.from('Case 26190'), 'text/plain');
      assert.equal(native.engine, 'native-text');
      assert.equal(native.text, 'Case 26190');
      assert.equal(native.needsHumanVerification, false);
      assert.equal((await extract(Buffer.from('{}'), 'application/json')).engine, 'native-text');
      assert.deepEqual(await log(), []);
    });
  });

  test('optional tools absent: preserve literal PDF fallback, otherwise request human review', async () => {
    await withTools([], async () => {
      const pdf = await extract(Buffer.from('%PDF-1.4\n(An existing text run) Tj'), 'application/pdf');
      assert.equal(pdf.text, 'An existing text run');
      assert.equal(pdf.engine, 'pdf-text-layer (literal fallback)');
      assert.equal(pdf.needsHumanVerification, true);
      for (const [data, mime] of [[png, 'image/png'], [Buffer.from('%PDF-1.4'), 'application/pdf']] as const) {
        const result = await extract(data, mime);
        assert.equal(result.text, '');
        assert.match(result.engine, /unavailable/);
        assert.equal(result.confidence, 0);
        assert.equal(result.needsHumanVerification, true);
      }
    });
  });

  test('real PDF text tool takes priority over literal fallback and OCR', async () => {
    const text = 'Born digital PDF text, including compressed streams and font decoding.';
    await withTools(['pdftotext', 'tesseract', 'pdftoppm'], async (_root, log) => {
      const result = await extract(Buffer.from('(Incomplete fallback) Tj'), 'application/pdf');
      assert.equal(result.text, text);
      assert.equal(result.engine, 'pdf-text-layer (pdftotext)');
      assert.equal(result.needsHumanVerification, false);
      assert.deepEqual((await log()).map((entry) => entry.name), ['pdftotext']);
    }, { OCR_TEST_PDF_TEXT: text + '\f' });
  });

  test('image OCR uses available languages, TSV confidence, and first-frame limit', async () => {
    await withTools(['tesseract'], async (_root, log) => {
      const result = await extract(png, 'image/png');
      assert.equal(result.text, 'CASE 26190');
      assert.equal(result.engine, 'tesseract (eng; first image frame)');
      assert.ok(Math.abs(result.confidence - (90 * 4 + 60 * 5) / 9 / 100) < 0.00001);
      assert.equal(result.needsHumanVerification, true);
      const ocr = (await log()).at(-1)!;
      assert.equal(ocr.args[ocr.args.indexOf('-l') + 1], 'eng');
      assert.equal(ocr.args[0], 'stdin', 'untrusted uploads must not become image-path lists');
      assert.ok(ocr.args.includes('stream_filelist=0'));
      assert.ok(ocr.args.includes('tessedit_page_number=0'));
      assert.ok(ocr.args.includes('tessedit_create_tsv=1'));
    });
  });

  test('scanned PDFs render at most ten bounded pages, in page order', async () => {
    await withTools(['pdftotext', 'tesseract', 'pdftoppm'], async (_root, log) => {
      const result = await extract(Buffer.from('%PDF-1.4 scanned'), 'application/pdf');
      assert.equal(result.text.split('\n\n').length, 10);
      assert.match(result.engine, /tesseract.*PDF up to 10 pages/);
      assert.equal(result.needsHumanVerification, true);
      const calls = await log();
      const render = calls.find((entry) => entry.name === 'pdftoppm')!;
      assert.equal(render.args[render.args.indexOf('-l') + 1], '10');
      assert.equal(render.args[render.args.indexOf('-scale-to') + 1], '2400');
      const pages = calls.filter((entry) => entry.name === 'tesseract' && entry.args[0] !== '--list-langs');
      assert.equal(pages.length, 10);
      assert.match(pages[1]!.input!, /X2$/);
      assert.match(pages[9]!.input!, /X10$/);
    }, { OCR_TEST_PAGES: '20' });
  });

  test('PDF rasterizer is optional and page-limited text layers request review', async () => {
    await withTools(['tesseract'], async () => {
      const result = await extract(Buffer.from('%PDF scanned'), 'application/pdf');
      assert.equal(result.text, '');
      assert.match(result.engine, /local tool unavailable/);
      assert.equal(result.needsHumanVerification, true);
    });
    await withTools(['pdftotext'], async () => {
      const result = await extract(Buffer.from('%PDF long'), 'application/pdf');
      assert.equal(result.needsHumanVerification, true);
      assert.equal(result.engine, 'pdf-text-layer (pdftotext)');
    }, { OCR_TEST_PDF_TEXT: ('A long page of native PDF text with more than forty characters.\f').repeat(10) });
  });

  test('successful but excessive OCR text is capped and explicitly labeled', async () => {
    await withTools(['tesseract'], async () => {
      const result = await extract(png, 'image/png');
      assert.ok(Buffer.byteLength(result.text) <= 1024 * 1024);
      assert.match(result.engine, /output-limited/);
      assert.equal(result.needsHumanVerification, true);
    }, { OCR_TEST_TSV: '5\t1\t1\t1\t1\t1\t0\t0\t0\t0\t95\t' + 'क'.repeat(1000) + '\n', OCR_TEST_REPEAT: '400' });
  });

  test('local compressed Hindi model supplements installed English without vendoring or downloads', async () => {
    await withTools(['tesseract'], async (root, log) => {
      const model = join(root, 'hin.traineddata.gz');
      await writeFile(model, gzipSync('local Hindi fixture'));
      process.env.PRAMANA_OCR_HINDI_MODEL = model;
      const result = await extract(png, 'image/png', undefined, { languages: 'mixed' });
      assert.match(result.engine, /tesseract \(eng\+hin/);
      assert.ok((await log()).at(-1)!.args.includes('--tessdata-dir'));
    });
  });

  test('missing requested models, malformed TSV, or corrupt Hindi model never invent confidence', async () => {
    await withTools(['tesseract'], async (root) => {
      const missing = await extract(png, 'image/png', undefined, { languages: 'hi' });
      assert.match(missing.engine, /models unavailable/);
      await writeFile(join(root, 'broken.gz'), 'not gzip');
      process.env.PRAMANA_OCR_HINDI_MODEL = join(root, 'broken.gz');
      process.env.OCR_TEST_TSV = '5\t1\t1\t1\t1\t1\t0\t0\t0\t0\tNaN\tfiction\n';
      const result = await extract(png, 'image/png');
      assert.equal(result.text, '');
      assert.equal(result.confidence, 0);
      assert.equal(result.needsHumanVerification, true);
      assert.match(result.engine, /tesseract \(eng;/);
    });
  });

  test('rejects language injection, unsupported image path lists, and oversized inputs', async () => {
    await withTools(['tesseract'], async (_root, log) => {
      const result = await extract(png, 'image/png', undefined, { languages: 'eng; touch /tmp/injected' });
      assert.match(result.engine, /invalid OCR languages/);
      assert.equal((await extract(Buffer.from('/etc/passwd'), 'image/png')).text, '');
      assert.match((await extract(Buffer.alloc(26 * 1024 * 1024), 'application/pdf')).engine, /input limit/);
      const text = await extract(Buffer.alloc(2 * 1024 * 1024, 'a'), 'text/plain');
      assert.ok(Buffer.byteLength(text.text) <= 1024 * 1024);
      assert.equal(text.needsHumanVerification, true);
      assert.deepEqual(await log(), []);
    });
  });

  for (const mode of ['failure', 'overflow', 'timeout']) {
    test(`cleans up and requests review after child ${mode}`, async () => {
      await withTools(['tesseract'], async () => {
        const result = await extract(png, 'image/png', undefined, { timeoutMs: mode === 'timeout' ? 700 : undefined });
        assert.equal(result.text, '');
        assert.equal(result.confidence, 0);
        assert.equal(result.needsHumanVerification, true);
        assert.match(result.engine, /failed or limited/);
      }, { OCR_TEST_MODE: mode });
    });
  }
});

function makePdf(render: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    render(doc);
    doc.end();
  });
}

test('integration: installed local tools recognize an image and an image-only PDF', async (t) => {
  try {
    const { stdout } = await execute('tesseract', ['--list-langs'], { timeout: 3000, maxBuffer: 65536 });
    assert.match(stdout, /\beng\b/);
    await execute('pdftoppm', ['-v'], { timeout: 3000, maxBuffer: 65536 });
    await execute('pdftotext', ['-v'], { timeout: 3000, maxBuffer: 65536 });
  } catch {
    t.skip('optional local Tesseract/Poppler tools or English model not installed');
    return;
  }
  const root = await mkdtemp(join(tmpdir(), 'pramana-real-ocr-test-'));
  try {
    const original = await makePdf((doc) => doc.fontSize(30).text('PRAMANA CASE 26190', 60, 100));
    const native = await extract(original, 'application/pdf');
    assert.match(native.text, /PRAMANA CASE 26190/);
    assert.equal(native.engine, 'pdf-text-layer (pdftotext)');
    const source = join(root, 'source.pdf');
    await writeFile(source, original);
    await execute('pdftoppm', ['-f', '1', '-l', '1', '-singlefile', '-r', '160', '-scale-to', '1800', '-png', source, join(root, 'image')], { timeout: 15000, maxBuffer: 65536 });
    const image = await readFile(join(root, 'image.png'));
    // Also exercises the real reference Hindi gzip when it is locally available.
    const imageResult = await extract(image, 'image/png', undefined, { languages: 'eng+hin' });
    assert.match(imageResult.text, /PRAMANA CASE 26190/);
    assert.match(imageResult.engine, /^tesseract \(eng(?:\+hin)?;/);
    assert.ok(imageResult.confidence > 0.5);
    assert.equal(imageResult.needsHumanVerification, true);
    const scan = await makePdf((doc) => doc.image(image, 0, 0, { width: 595 }));
    const scanned = await extract(scan, 'application/pdf', undefined, { languages: 'eng' });
    assert.match(scanned.text, /PRAMANA CASE 26190/);
    assert.match(scanned.engine, /^tesseract.*PDF/);
    assert.ok(scanned.confidence > 0.5);
    assert.equal(scanned.needsHumanVerification, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

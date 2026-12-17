# OfficeForge Suite

A unified web platform and desktop app: an Excel 365-style spreadsheet studio, a PDF editor and
converter suite, and a public website with an OS-aware download portal.

**Designed and built by Arpit Mishra · [arpitmishra.online](https://arpitmishra.online)**

## Build status

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Monorepo, `runtimeBridge.ts`, landing page, workspace shell, `/download` portal | Done |
| 2 | Spreadsheet Studio | Done |
| 3 | Visual PDF editor, organizer, forms, signatures, redaction | Done |
| 4 | Converter backend, client engines, OCR | Done |
| 5 | Tauri v2 packaging, sidecar, release pipeline | Written; the sidecar is tested, the installers have not been built yet |

## Directory layout

```
officeforge-suite/
├── package.json                  npm workspaces root
├── apps/
│   ├── web/                      shared React UI (website + workspace; also the desktop UI)
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   ├── public/
│   │   │   ├── releases.json     installer manifest read by /download
│   │   │   ├── favicon.svg
│   │   │   └── _redirects        SPA fallback for static hosts
│   │   └── src/
│   │       ├── main.tsx          entry and routes (BrowserRouter online, HashRouter on desktop)
│   │       ├── index.css         Tailwind v4 theme tokens and component utilities
│   │       ├── config/
│   │       │   ├── brand.ts      product name, version, author and website
│   │       │   └── tools.ts      module and tool catalogue, file-type routing
│   │       ├── services/
│   │       │   ├── runtimeBridge.ts   Browser Mode vs Desktop Mode abstraction
│   │       │   └── releases.ts        manifest loader, installer picker, SHA-256
│   │       ├── lib/
│   │       │   ├── detectOS.ts   OS and CPU detection
│   │       │   └── format.ts
│   │       ├── store/useAppStore.ts   Zustand: theme, sidebar, open files
│   │       ├── components/       common.tsx, FileDrop.tsx, ModeComparison.tsx
│   │       ├── pages/
│   │           ├── Landing.tsx
│   │           ├── Download.tsx
│   │       │   └── workspace/    WorkspaceLayout.tsx, WorkspacePages.tsx
│   │       └── modules/spreadsheet/   Phase 2
│   │           ├── SpreadsheetStudio.tsx  page: file bar, ribbon, grid
│   │           ├── univer.ts          engine setup (Univer presets), SPARKLINE function
│   │           ├── Ribbon.tsx         Home, Insert, Page Layout, Formulas, Data, Review, View
│   │           ├── Dialogs.tsx        pivot builder, chart, data tools, PDF export
│   │           ├── ChartFloat.tsx     ECharts charts floating on the grid
│   │           ├── pivot.ts           pivot engine (group, aggregate, filter)
│   │           ├── datatools.ts       remove duplicates, text to columns, Flash Fill, regex replace, Goal Seek
│   │           ├── io.ts              .xlsx / .csv / .tsv / .json import and export model
│   │           ├── exporters.ts       save as xlsx, csv, tsv, json, html, pdf
│   │           ├── batch.ts           merge, split, compare engines
│   │           └── BatchTools.tsx     batch utilities page
│   │       └── modules/pdf/           Phase 3
│   │           ├── PdfStudio.tsx      page: file bar, tools, page navigator, form panel
│   │           ├── AnnotationLayer.tsx  Fabric.js canvas over the rendered page
│   │           ├── PdfDialogs.tsx     split, watermark, numbering, crop, metadata, protect, signature, stamp, fields
│   │           └── engine.ts          PDF.js rendering, pdf-lib export and page operations, QPDF encryption
│   │       └── modules/convert/       Phase 4
│   │           ├── ConvertStudio.tsx  converter and OCR tools, Compare two PDFs
│   │           └── deviceTools.ts     conversions that run on the device
│   └── desktop/                  Tauri v2 shell
│       └── src-tauri/
│           ├── tauri.conf.json   window, bundle targets, sidecar, updater
│           ├── capabilities/default.json   permissions for the window
│           ├── src/lib.rs        plugins, starts and stops the conversion engine
│           ├── icons/            app icons (regenerate with `npx tauri icon icons/icon.png`)
│           └── binaries/         the built conversion engine goes here
├── services/
│   └── converter-api/            FastAPI conversion engine
│       ├── app/main.py           LibreOffice, PyMuPDF, pdfplumber, Tesseract, QPDF endpoints
│       ├── sidecar.py            desktop entry point (127.0.0.1 only)
│       ├── requirements.txt
│       └── Dockerfile            for hosting the engine online
├── scripts/
│   ├── build-engine.mjs          PyInstaller build of the sidecar
│   └── make-releases-json.mjs    download manifest from a GitHub release
└── .github/workflows/
    └── release-desktop.yml       builds installers on version tags and updates releases.json
```

## Run it

Requires Node.js 20.19 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check, then build to apps/web/dist
npm run preview    # serve the production build
```

Routes: `/` landing, `/download` download portal, `/app` workspace, `/app/m/spreadsheet` Spreadsheet Studio,
`/app/m/spreadsheet/batch` merge / split / compare, `/app/m/pdf` PDF Studio, `/app/m/convert` converters, `/app/m/ocr` OCR, `/app/m/:module` other module pages, `/app/about` author and
runtime details.

## Spreadsheet Studio (Phase 2)

Built on Univer (grid, formula engine, conditional formatting, data validation, filter, sort, comments,
notes, hyperlinks, images, range protection) with an OfficeForge ribbon and these additions:

- Pivot tables: drag fields into Rows, Columns, Values and Filters; Sum, Count, Average, Min, Max; dates
  grouped by month, quarter or year; numbers grouped into ranges. The result is written to a new sheet.
- Charts: column, bar, line, area, pie, donut, scatter, waterfall and combo, with optional trendlines.
  They float on the grid and redraw when the source cells change.
- `=SPARKLINE(range)` for in-cell trends.
- Remove duplicates, text to columns, Flash Fill, regex find and replace, Goal Seek.
- Open and save `.xlsx` (values, formulas, fonts, fills, borders, alignment, number formats, merges,
  column widths, row heights, frozen panes, tab colours), `.csv`, `.tsv`, `.json`; export `.html` and `.pdf`.
- Batch: merge workbooks, split a workbook into one file per sheet, compare two sheets with a highlighted report.

Known limits in this phase:

- `.xls` and `.ods` open through the conversion engine that arrives in Phase 4.
- Charts and pivot definitions are not written into `.xlsx` files (pivot results are, as plain cells).
- Slicers and split-window view are not implemented.
- PDF export uses the built-in PDF fonts, so text outside Latin-1 (for example Hindi or Arabic) does not render.

## PDF Studio (Phase 3)

- Page navigator: drag to reorder, multi-select, rotate one or all, duplicate, delete, insert blank pages
  or another PDF, extract selected pages. Opening several files, or using Merge PDFs, combines them.
- Editing: click a line of existing text to replace it (whiteout plus a matched text block), add text
  boxes, whiteout areas, insert, move and resize images.
- Markup: highlight, underline, strikethrough, squiggly, sticky notes, callouts, freehand pen, eraser,
  rectangles, ellipses, lines, arrows and a measuring tool (mm and inches).
- Forms: fill existing AcroForm fields; create text fields, checkboxes, radio buttons and dropdowns;
  optional flatten on save.
- Signatures (draw, type or upload a PNG; reusable, stored in the browser only) and stamps with an
  optional date and time.
- Redaction: pages with redaction boxes are saved as images, so the covered text and image data is gone.
- Document tools: split (ranges, every N pages, bookmarks, maximum size), watermark (text or image,
  opacity, rotation, tiling), page numbers, header and footer, Bates numbering, crop margins, metadata
  view / edit / scrub, AES-256 password protection, and opening password-protected files.

Known limits in this phase:

- Annotations are saved as an image layer on top of the page, so added text is not selectable in the result.
- Replaced text is matched to a serif, sans-serif or monospace font, not the document's exact font.
- Interactive form fields are flattened when pages are reordered, removed or merged from several files.
- Images can be moved and resized but not cropped. The view shows one page at a time.
- Compress, OCR, PDF/A, repair and Compare two PDFs arrive with Phase 4.

## Converters and OCR (Phase 4)

Tools marked "On this device" need nothing else: images to PDF, PDF to images, PDF to text or HTML,
Compare two PDFs. The rest call the conversion engine: Office, HTML, Markdown and text to PDF; PDF to
Word, Excel tables, PowerPoint and PDF/A; compress (three levels with before and after sizes); repair;
OCR to searchable PDF, text or Excel in any installed Tesseract language. The Spreadsheet Studio uses the
engine to open `.xls` and `.ods`.

Run the engine for development (needs Python 3.11+, LibreOffice and Tesseract installed):

```bash
pip install -r services/converter-api/requirements.txt
npm run engine:dev          # http://127.0.0.1:8000, proxied by the dev server as /api
```

Host it online with the Dockerfile, then build the website with `VITE_API_URL` set to its address:

```bash
docker build -t officeforge-engine services/converter-api
docker run -d -p 8000:8000 -e OFFICEFORGE_ORIGINS=https://office.arpitmishra.online officeforge-engine
```

Known limits: PDF to Word places text in positioned frames rather than flowing paragraphs; Compare looks
at text only, so image-only changes are not detected; PyMuPDF is AGPL-licensed, which matters if the
engine is offered to others as a closed-source service.

## Desktop app (Phase 5)

```bash
pip install -r services/converter-api/requirements.txt pyinstaller
npm run desktop:dev      # opens the app window against the dev server
npm run desktop:build    # builds the engine sidecar, then the installer for this OS
```

Prerequisites: Rust (rustup.rs) and, on Windows, the Microsoft C++ Build Tools and WebView2 (preinstalled
on Windows 10 and 11). Installers land in `apps/desktop/src-tauri/target/release/bundle/`.

In the desktop app the engine runs locally. Office conversions need LibreOffice installed on the
computer and OCR needs Tesseract; everything else, including the spreadsheet and PDF editors, works
without them. The step-by-step guide is at `/setup` on the website and under Add-ons in the app, where
it also shows which of the two were found.

The website is built without a hosted engine by default, so engine tools appear there as "Desktop app"
and link to the download page. Set `VITE_API_URL` at build time only if you host the engine yourself.

### Releases

1. Create the GitHub repository and push this folder.
2. Add the repository secret `TAURI_SIGNING_PRIVATE_KEY` with the contents of `officeforge-update.key`
   (kept out of git). Its public half is already in `tauri.conf.json`.
3. Tag a version: `git tag v0.1.0 && git push origin v0.1.0`.

The workflow builds the Windows `.exe` and `.msi`, macOS `.dmg` (Apple Silicon) and Linux
`.AppImage` and `.deb`, publishes them to GitHub Releases with `latest.json` for the auto-updater, then
regenerates `apps/web/public/releases.json`. The `/download` page also asks GitHub for the latest release
directly, so new installers appear without redeploying the site.

Security notes: the desktop engine listens on 127.0.0.1 only and requires a random token that the
shell creates at every launch, so other programs and web pages cannot use it. Both the website and the
desktop window run under a content security policy that forbids inline and remote scripts.

The installers are not code-signed. Windows SmartScreen and macOS Gatekeeper will warn on first run
until signing certificates are added to the workflow.

## How the two runtimes work

`src/services/runtimeBridge.ts` is the only file that knows which runtime is active. It detects
Tauri (`window.__TAURI_INTERNALS__`) or an Electron preload (`window.electronAPI`) and exposes one API:

| Call | Browser Mode | Desktop Mode |
| --- | --- | --- |
| `openFiles()` | file input | native dialog, read from disk |
| `saveFile()` | File System Access API, download fallback | native save dialog |
| `pickFolder()` | returns `null` | native folder dialog, returns every file in it |
| `openExternal()` | new tab | default browser |
| `info.conversionEndpoint` | `VITE_API_URL` or `/api` | local sidecar on `127.0.0.1:47600` |
| `info.capabilities.maxFileSizeBytes` | 100 MB | unlimited |

## Release manifest

`/download` reads `apps/web/public/releases.json`. An installer is treated as published once it has
both `size` and `sha256`; until then its button is disabled and the table shows "Pending". The Phase 5
pipeline rewrites this file on each version tag.

Before the first release, set `repo` and the asset URLs in `releases.json` to your GitHub repository.
They currently point at `arpit1998mishra/officeforge-suite`.

## Publish to office.arpitmishra.online

OfficeForge is its own Cloudflare Pages project (`officeforge`), separate from the main website, in the
same way as the other apps under arpitmishra.online.

```powershell
npx wrangler login   # once per computer
npm run deploy       # builds, then uploads apps/web/dist
```

The first deploy creates the Pages project. Then, once, in the Cloudflare dashboard open the `officeforge`
project, choose Custom domains and add `office.arpitmishra.online`.

## Hosting elsewhere

The site is a single-page app, so the server must return `index.html` for unknown paths.
`public/_redirects` covers Netlify and Cloudflare Pages. For nginx:

```nginx
location / { try_files $uri /index.html; }
```

## Author credit

The name and website live in `apps/web/src/config/brand.ts` and appear in the landing hero, the site
footer, the workspace status bar and the About page, plus `package.json`, the HTML `<meta name="author">`
and each source file header.

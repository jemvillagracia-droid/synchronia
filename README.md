# SYNCHRONIA

**The Academic Ascension System** · *Synchronize. Evolve. Transcend.*

A faculty credentials and academic advancement system for Philippine higher-education faculty: teaching, research,
extension, the professional portfolio, the curriculum vitae and the **DBM-CHED faculty position reclassification**
requirements in one place, with every document export checked before it is saved. SYNCHRONIA is a Windows desktop
application for a single owner. It works offline; nothing leaves the computer unless you link Google Drive.

**Areas (sidebar)**

| Group | Area | What it holds |
|---|---|---|
| Command Center | Central Nexus | The day at a glance: 12-hour clock, deadlines, calendar, activity, MAGI status panels, Gestalt Insight (quick notes), Capture (screenshots) |
| | Academic Calendar | Your dates with Philippine and Australian holidays; imports a school calendar from Word, PDF, text or a photo |
| | System Timer | Full-screen focus timer with warnings, a looping battle-march alarm and recharge breaks |
| | Idea Moodboard | Boards of notes, links and pictures |
| Research and Extension | Research Development | Projects by stage, milestones, literature review, instruments and validation, ethics, manuscripts and publications |
| | Extension and Engagement | Extension projects, participants and training hours, with a narrative report for each |
| Professional Development | Professional Portfolio | Profile, timeline and every credential category, with evidence and verification; PDS Section VII by year |
| | DBM-CHED Joint Circular (JC) No. 03, s. 2022 (Credentials Tracker) | DBM-CHED JC No. 3 (Enhanced IG JC No. 01, s. 2026, Annex A): one table of every requirement with ticks, documents, claimed records and points, saved in cycles |
| | Curriculum Vitae Studio | CVs drawn from the portfolio, including a DBM-CHED reclassification CV in KRA order |
| Intelligence | Reports and Analytics | Counts and reports traceable to the records they come from |
| | Knowledge and References | Library of references, Google Drive linking, search everything |
| System | Settings | Appearance, notifications and alarm sound, paper size, institution and letterhead, backups |
| System | System Check | Looks over the database, storage, backups, search and this window for problems, with one-click safe repairs |

Release notes for every version are in [`docs/releases`](docs/releases) and on the
[Releases page](https://github.com/jemvillagracia-droid/synchronia/releases).

## Installing on Windows

Run **`SYNCHRONIA-Setup-<version>.exe`**. It installs per user (no administrator rights needed) and adds Start-menu and
desktop shortcuts. SYNCHRONIA opens straight into your workspace; there is no sign-in.

**Portable copy:** `SYNCHRONIA-<version>-portable.zip` runs without installing. Unzip it to a folder you can write to
(not Program Files) and start `SYNCHRONIA.exe`. It keeps everything (records, backups, settings) in a `SYNCHRONIA Data`
folder beside the program, so the whole folder can be carried on a USB drive; the `portable.txt` file in it is what
switches this on. To move from the installed version, use Settings › Data & recovery to save a backup copy and import
it into the portable copy (or the other way round).

Your data lives in `%APPDATA%\SYNCHRONIA\data` (Settings › Application › *Show in Explorer*). Back up that folder: it
holds `synchronia.db` and `secret.key`, the key that decrypts licence numbers. Uninstalling does not delete it.
Settings › Data & recovery also exports every record as JSON.

### Backups and recovery

Every change is written to disk before the app reports it saved (SQLite WAL with full synchronisation). Editors save
automatically and ask before closing with unsaved changes. A verified snapshot of the database is taken at startup,
every six hours, before any update and before any restore, kept in `data\backups` (the 15 most recent automatic
snapshots are kept; manual ones are never pruned). Settings › Data & recovery lists them, checks database integrity
and restores a snapshot on the next start, after verifying it.

### Intelligence: analytics and reports

Intelligence counts only what is recorded. Choose a period (school year June–May, calendar year, last 12 months, all,
or custom dates), the sections (A Academic, B Research, C Extension, D Portfolio) and whether to
include self-reported records. Every figure opens to the records it was counted from. Reports — annual academic
accomplishment, faculty development, research productivity, extension, professional development, portfolio summary
and custom — are produced as Word, PDF or spreadsheet; each line cites a numbered source record, and
each record is marked as evidenced, confirmed, self-reported or prepared in SYNCHRONIA. Records without a date are
listed as left out of a dated period, never guessed.

### Credentials Tracker (DBM-CHED faculty position reclassification)

Built on DBM-CHED Joint Circular No. 01, s. 2026 (Enhanced Implementing Guidelines of JC No. 3, s. 2022), Annex A:
the four Key Result Areas (Instruction, Research, Extension, Professional Development), their criteria and maximum
points, and all 86 requirements with the documents each one needs.

- **Claims.** Portfolio records are suggested under the requirement they match (*Claim all* takes them in one step);
  anything without a record, such as SET/SEF ratings, can be claimed with a note.
- **One table.** Every requirement is a row, grouped by KRA and criterion. Tick it when you have it, and tick its
  documents as you collect them. Mark it N/A when it does not apply, and add a note.
- **Records under each requirement.** *Records* opens the portfolio records claimed under it, with the required
  documents as checkbox columns. Tick a box when the document is secured; right-click it (or press P, M or N) for
  pending, missing or not applicable. *Documents to secure next* lists what is still to do.
- **Cycles.** *Save cycle and start the next* keeps a complete, read-only copy of the tracker, then resets only what
  you choose: ticks, document statuses, claims, notes or N/A marks. Portfolio records are never deleted. *Past cycles*
  opens and exports every saved cycle.
- **Planned goals.** Degrees in progress, exams and books are kept apart from earned points and shown as what they will
  add when completed.
- **Import and export.** An Excel credentials tracker imports as records, claims and document statuses. The tracker
  exports to Excel, Word or PDF in one file: each requirement's tick, documents, records claimed, estimate and note,
  with points per KRA. A saved cycle exports the same way.
- Points are **estimates** from your own claims; the evaluation committees decide what is credited.

CV Studio's **DBM-CHED reclassification CV** orders its sections by KRA, and its quality check confirms that every KRA
is represented and that the CV stays within Annex K's five-page limit.

### System Timer

A full-screen focus timer that scales with the window: presets or custom minutes, warnings at 5 and 1 minute, and a
system-down alert when time runs out, wherever you are in the app (with a Windows notification when SYNCHRONIA is in
the background). The alarm is **"Operation Sortie"**, an original battle march written for SYNCHRONIA and rendered to
lossless files so it loops without a seam; it plays until you recharge, restart, silence or dismiss (and stops by
itself after 5 minutes). Settings › Notifications chooses the march or simple beeps and the volume; *Test sound* on the
timer page checks the computer's audio.

### Knowledge and References, Google Drive and the timeline

Your documents stay where they are; SYNCHRONIA keeps **references** to them (never copies), and never stores the same
file twice. *Knowledge and References › Library* lists every reference and the records it supports.

Google Drive is optional. To connect it, create your own OAuth client once (Google Cloud Console › enable the Drive
API › OAuth consent screen › Credentials › OAuth client ID › *Desktop app*), paste the client ID and secret under
*Knowledge and References › Google Drive*, and choose *Connect*. Google asks you to allow **read-only access to file
details**; SYNCHRONIA can then search your Drive by name and link files as evidence, but cannot open, download, upload,
change or delete anything. *Disconnect* revokes the access.

*Professional Portfolio › Professional Timeline* shows your career in order from your records, marking entries you
recorded long after the event. *Search everything* (or Ctrl K) also searches inside syllabi, meeting notes and notes.

### Moving or keeping your data

*Settings › Data & recovery › Complete archive* downloads everything in open formats (JSON, CSV, your generated
documents, photographs and letterhead) with checksums. Any backup can be saved elsewhere with *Save a copy*, and a
backup from another computer can be brought in with *Import a backup file* (it is verified first). See
`docs/SECURITY.md` for how the app is protected and tested.

### Institution, letterhead and syllabi

Settings › Institution holds the vision, mission, goals, college and default signatories, and imports the official
letterhead from your office's blank Word template (the header and footer banners are copied; the template itself is
not bundled with the app). Syllabi export in the University outcomes-based format on 8.5 × 13 landscape. (The
Academic Workspace, with its courses and syllabus editor, is hidden for now. Saved courses and syllabi are kept, still
feed the CV, and open from search.)

### Calendar (Philippine and Australian)

The calendar (top bar, or *Open calendar* on the Central Nexus) shows your deadlines, meetings, classes and
assessments, trainings and talks, licence expiries and development goals in a
month view, with a day agenda. *Import school calendar* reads your school's academic calendar from Word, PDF, text or
a photo (read offline) and shows every date for review before saving. Holidays can be shown for the **Philippines** (regular, special non-working and special
working days under RA 9492 as amended, including Holy Week and National Heroes Day) and **Australia** (national days
plus the state or territory you choose, with substitute days when a holiday falls on a weekend). Islamic holidays
(Eid'l Fitr, Eid'l Adha) and some others are fixed each year by proclamation; SYNCHRONIA marks them as *estimates* and
lets you set the proclaimed date, hide a day, or add your own. The week can start on Sunday or Monday.

### Importing an existing CV

Portfolio › *Import from existing CV* reads a PDF or Word (.docx) CV and shows everything it found before anything is
saved: education, employment, licences, trainings and talks, memberships, awards and publications, plus your name and
contact details. You tick what to import, correct anything read wrongly, and see the CV lines each item came from.
Items already in your portfolio are flagged and unticked. Dates keep the precision the CV gives (a year stays a year).
Imported records are marked **self-reported** until you confirm them or attach evidence. Sections such as references
and skills are listed as not imported, with their text, so nothing disappears silently.

### Dates you only partly remember

Historical fields (education, employment, appointments, trainings, awards, memberships, publications and similar)
accept an exact date, a month (`2019-06`) or a year (`2019`). SYNCHRONIA never invents a day or month: CVs and the
timeline print what you entered ("Jun 2019", "2019"), and analytics count a partial date as the whole span it covers.

### CV Studio additions

- **Academic and Professional Portfolio CV**: a comprehensive CV type that includes every section.
- **Resource speakership and invited talks** has its own section, separate from trainings attended.
- **Wording suggestions** (rule-based, not AI): the quality checklist flags weak phrasing such as "responsible for
  managing" or "helped with" and suggests a direct past-tense form; *Apply* changes the CV text (or, if the CV uses the
  portfolio wording, the portfolio record, with version history). Nothing is changed without your click. SYNCHRONIA has
  no AI writing review built in.

### Every export is checked before it is saved

Every generated document (CVs, syllabi, reports, the credentials tracker, the PDS L&D list, Intelligence reports) is opened again with an
independent reader before SYNCHRONIA says it was saved: Word files must open and be editable, PDFs must open with
selectable text and a page count, workbooks must open, and none may contain rendering artefacts such as "undefined",
"NaN" or "[object Object]". The confirmation shows what was verified (for example "Verified: opens, 3 pages, 1,204
words, text selectable"). A document that fails is not saved, and the message says which check failed.

### How access is protected without a sign-in

The desktop app starts its data service on `127.0.0.1` (never the network) and creates a new random access key at
every launch. Only the app's own window receives that key, as an HttpOnly, SameSite=Strict cookie. Requests without it
are refused. Requests addressed to any host name other than localhost are refused, which blocks DNS-rebinding.
Writes also need a custom header, which blocks cross-site requests. Developer tools and the menu bar are disabled in
the installed app.

## Building

Requires **Node.js 22.13+**.

```bash
npm install
```

```bash
npm test
```

```bash
npm start
```

`npm start` builds the interface and opens the desktop app. To produce the Windows installer in `release/`:

```bash
npm run dist:win
```

On Linux, building the Windows installer additionally needs Wine with 32-bit support (`wine64` and `wine32:i386`).
For development with hot reload (API, Vite and Electron together):

```bash
npm run dev
```

## Architecture

```
desktop/                Electron shell: starts the data service, window, native file picker / open-file bridge
server/                 Node 22 + Express 5, node:sqlite (runs inside the desktop app)
  migrations/           Versioned SQL; 001_foundation.sql holds the full Section XI schema
  src/resources.js      Registry describing every record type (fields, validation, search, module)
  src/repo.js           Generic data layer: validation, ownership, soft delete, audit, search indexing
  src/nexus.js          Central Nexus aggregation, notifications, global search, quick capture
  src/auth.js           Single-owner access: per-launch key, loopback host guard, CSRF guard
  src/server.js         Starts the service (used by the desktop shell)
  src/academic/         Academic Workspace: courses, syllabi, outcomes, TOS, rubrics, reports (DOCX)
  src/cv/               CV Studio: sections, composition/versioning, HTML/PDF and DOCX renderers,
                        text extraction, ATS analyzer, photograph pipeline, routes
  src/portfolio/        PDS L&D, CV import, Credentials Tracker (jc.js: Annex A catalogue; jcimport.js)
  src/research/         Research Development workspace and exports
  src/calendar/         Calendar feed, holidays, school-calendar import (with offline OCR)
  src/app.js            HTTP API + static client
  test/                 API tests (node:test)
web/                    React 18 + TypeScript + Vite
  src/styles/           Design tokens and application styles
  src/components/       Shell (sidebar, top bar, context panel), Gestalt Insight (quick capture), screen Capture, search palette, record drawer
  src/pages/            Central Nexus, module pages, professional profile, Credentials Tracker, timer, settings
scripts/alarm/          The timer's original music (march, calls, "Standby"); renders web/public/sounds/
scripts/e2e/            End-to-end suites that drive the real desktop app
```

**Data principles built into the foundation**

- *One source of truth.* CV entries reference portfolio rows (`source_type`, `source_id`) rather than copying them.
- *Nothing is presented as verified without proof.* Every portfolio-type record carries
  `verification` (`self_reported` → `user_confirmed` → `evidence_verified`). The server refuses `evidence_verified`
  unless supporting evidence is actually linked.
- *Event date ≠ record date.* Event dates (`start_date`, `event_date`, …) are separate from `created_at`, so
  retrospective entries keep the right history.
- *Recoverable.* Deletes go to a recycle bin. Every change is written to `audit_logs` with before/after values,
  which serves as version history.
- *Duplicate prevention.* Partial unique indexes on education, licences, trainings, courses and DOIs.
- *Sensitive fields encrypted.* Licence registration numbers are stored AES-256-GCM encrypted and shown masked.
- *Google Drive is the document repository.* `external_file_references` + `evidence_links` store references, not files.

## API overview

All endpoints are under `/api`, require the launch access key, and require the header `X-Synchronia: 1` on writes.

| Endpoint | Purpose |
|---|---|
| `GET /nexus` | All Central Nexus widget data, computed from stored records |
| `GET /search?q=` | Full-text search across every record type (SQLite FTS5) |
| `POST /capture` | Gestalt Insight (quick capture): task, activity, idea, research note, accomplishment |
| `GET /notifications` | Overdue / due-soon tasks, draft CVs and expiring licences |
| `GET/PUT /profile` | Professional profile |
| `GET/PUT /preferences` | Widget layout, panels, theme, paper size, notifications and alarm sound |
| `GET/POST /records/:type` | List / create any registered record type |
| `GET/PATCH/DELETE /records/:type/:id` | Read / update / move to recycle bin |
| `POST /records/:type/:id/restore` | Restore from recycle bin |
| `GET /records/:type/:id/history` | Version history |
| `GET /schema` | Field definitions (and recommended fields) for every record type |
| `GET /portfolio/summary` | Per-category counts, evidence, confirmation, completeness, attention list |
| `GET/POST /records/:type/:id/evidence` | List / link evidence (Google Drive link, web link, file on this PC, or an existing reference) |
| `DELETE /records/:type/:id/evidence/:linkId` | Unlink evidence; with none left, "evidence verified" falls back to self-reported |
| `GET /records/:type/:id/secret/:field` | Reveal an encrypted field (audited) |
| `GET/POST /cv`, `GET/PATCH/DELETE /cv/:id` | CV profiles |
| `/cv/:id/sections…`, `/cv/:id/entries/:eid`, `POST /cv/:id/sync` | Sections, entries, portfolio synchronisation |
| `GET /cv/:id/preview.pdf?mode=visual\|ats`, `GET /cv/:id/analysis` | Live PDF; ATS report, quality checklist and extracted text |
| `POST /cv/:id/finalize`, `POST /cv/:id/versions` | Approve and freeze; new draft version |
| `POST /cv/:id/exports`, `GET /cv/exports/:id/download` | DOCX / PDF / ATS exports and history |
| `GET/POST /images`, `PUT /images/:id/optimized`, `GET /images/:id/file` | Photograph library (raw uploads ≤ 100 MB) |
| `GET /academic/overview`, `GET /academic/courses/:id`, `PUT /academic/courses/:id/alignments` | Academic Workspace |
| `/academic/syllabi/:id`, `/academic/tos/:id`, `/academic/rubrics/:id` (+ `/export`) | Structured syllabus, TOS and rubric editors and Word exports |
| `POST /academic/reports/teaching`, `POST /academic/extension/:id/report`, `GET /academic/reports` | Accomplishment and narrative reports |
| `GET /portfolio/jc`, `POST/PUT/DELETE /portfolio/jc/claims…` | Credentials Tracker: requirements, claims, document statuses, planned goals |
| `GET /portfolio/jc/cycles`, `POST /portfolio/jc/cycles`, `GET/DELETE /portfolio/jc/cycles/:id`, `PUT /portfolio/jc/cycles/current` | Credentials Tracker cycles: save a full copy, reset what is chosen, view and delete saved cycles |
| `POST /portfolio/jc/export`, `POST /portfolio/jc/import/read`, `POST /portfolio/jc/import` | Tracker export (Excel, Word, PDF) and Excel tracker import |
| `GET /portfolio/ld`, `POST /portfolio/ld/export` | PDS Section VII (L&D attended) by year |
| `GET /recycle-bin`, `GET /audit`, `GET /export` | Recovery, audit trail, full JSON export |

See [`docs/DEVELOPMENT_CHECKLIST.md`](docs/DEVELOPMENT_CHECKLIST.md) for phase status and verified workflows.

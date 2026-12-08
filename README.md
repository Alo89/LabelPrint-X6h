# LabelPrint X6h

Android v0.3.12 - offline editor for X6h BLE thermal label printer.

- 83 monochrome vector cliparts, 16 frame styles, 12 line styles.
- Persistent selection and drag; tap list to lock, unlock to select on canvas.
- Independent gap/continuous drafts and templates. Continuous preview uses tiles and grows as content moves down.
- Semicolon-separated variable columns, 1-based; missing values are empty.
- Public GitHub Releases updater: checks every six hours at launch (manual check anytime), no login or token. Downloads the APK over HTTPS and checks package, version, signature and available SHA-256 digest.
- Set repository Actions secret LABELPRINT_KEYSTORE_B64 (base64 of persistent PKCS12 key, alias labelprint, store/key password labelprint-keystore). Build release APK and publish it to GitHub Releases from main. Increase versionName and versionCode for each published update. Without secret builds a debug APK for manual testing only and never publishes it.
- Android checks package, version and signer before opening the system installer. First transition from an ephemeral debug signing key may need reinstall; future stable-signed upgrades preserve data.
- Real printer, Android update and sensor tests still required.

Diagnostic mode: A1 single forward feed up to 1000 mm; experimental A0 reverse up to 10 mm; CRC-checked A3 query, 200 ms polling target, bounded incremental gap search. A3 bit meanings and A0 support require hardware validation; no automatic use in normal printing.

Optical calibration: A3 byte 2 displayed in hex and decimal; median samples label/gap; automatic threshold; search rising then falling edge, adjustable signed offset; start/end marks and measured final eject feed. Optical alignment remains an explicit diagnostic test, not automatic series alignment. Launcher icon added.

Automated optical scan (0.125–1 mm steps, 10–200 mm travel) displays sampled HEX/DEC signal, threshold, edge positions and median full-run lengths; incomplete edge runs excluded. Proposals require explicit apply. Exit calibration prints only eight A2 rows with two lines, default BE 00, no A1/A0. Actual motor motion must be verified on hardware.

Repeat current preview (1–100 copies) independently of TXT series, preserving variable record and number. Gap plus correction between copies in both media modes; only effective final eject after last copy. Manual retract uses A0 with exactly the same calibrated or manual end-feed distance and scale. The paper tab displays the effective end-feed distance; editing overrides calibration.

0.3.0: project library, per-project text records and paper settings, global printer settings, image import and monochrome clipart rotation, system variables, idle A3 paper indicator.

0.3.2: independent experimental BD movement speed settings (reverse 32, forward 16), restore density-derived print speed after each manual or production feed. Optical scan timings unchanged.

0.3.3: paired movement controls, paper icon and text, actual saved-project canvas previews (long rolls show first 768 rows), 20 filled monochrome cliparts, sketch editor and quick rotation. Print area is 384 dots (nominal 48 mm).

0.3.4: 89 approved generated monochrome raster cliparts, 96 × 96 pixels, five main categories plus legacy icons. Embedded PNG atlases, offline. Short paper indicator OK / Brak / ?.

0.3.5: Gray16 experimental CF/LZO literal streams, 16-level test, ordered dithering, numbered records and copy preview, serial start, QR and Code128. Protocol reference: https://parzivail.github.io/ble-thermal-printer/ . Printer compatibility and physical scan quality require device testing.

0.3.6: landscape editor and tiled rotated raster, universal element rotation, EAN-13/EAN-8 and Code128 captions, automatic BLE discovery, configurable compatible printer name prefixes, per-device movement settings. MX01/other devices require physical testing; Gray16 restricted to X6h. 384-dot raster retained.

0.3.7: automatic idle A3 limited to X6h; MX01 and unverified devices stay quiet and show unknown paper status. Printing takes priority over idle diagnostics and waits only for an in-flight BLE write, not a status reply. Separate Android diagnostic/print reservations preserve serialized writes and X6h manual diagnostics. Existing editor, projects, cliparts, barcodes, Gray16 and calibration retained. [MX01 / Fun Print protocol review](docs/MX01-protocol.md) explains the V5G/V5X ambiguity and remaining hardware validation. Run regression tests with `node tests/editor.cjs`.

0.3.8: dark theme by default with a persistent light/dark switch, consistent touch targets and SVG insert tools. The editor keeps a live paper preview above an independently scrollable inspector on phones, and beside it on wider/shorter screens. Copies, serial numbers and retract controls remain available in an expandable section. Proportional width/height editing, 10% scale buttons and a draggable corner handle scale objects (including rotated ones); text and barcode captions scale with their boxes. Unlock the proportion checkbox for independent dimensions. Existing projects and printer settings are retained. The white print raster is independent of the UI theme.

Each project also keeps a lifetime copy counter. Insert `{wydrukowano}` in text, a variable field, QR or barcode to print the next project copy number: a project with 12 completed copies prints 13, 14, 15 in the next three-copy job. The counter is saved once each complete label has been transmitted, including in an interrupted series; duplicate progress callbacks do not add copies twice. Diagnostic patterns, paper movements and previews do not increment it. Duplicating a project starts an independent counter at zero. This tracks fully transmitted labels: the printer does not acknowledge physical completion, so paper/transport failures can still require manual verification.

UI reference review: [Phomemo Print Master guide](https://help.phomemo.com/portal/en/kb/articles/how-to-use-print-masetr) and [niimblue](https://github.com/MultiMote/niimblue). The resulting layout uses compact object tools, a persistent canvas and contextual editing controls, without adding external assets or dependencies.

Validation: `node tests/editor.cjs`, `node tests/native.cjs` (JDK 17) and `node tests/ui.cjs` (Chrome; set `CHROME_BIN` if needed). The browser suite checks mobile, desktop, landscape and reduced-height layouts, resize handles, ratio unlock, live long-roll selection and theme persistence. GitHub Actions runs all suites, builds a signed release APK and verifies its signature. Physical printing and Android keyboard/device behavior still require device testing.

0.3.9: live barcode/QR guidance in object properties, plus a persistent status strip above the scrolling inspector. Requirements match the current generator: Code 128 B supports 1–60 printable ASCII characters (the available object width is a further limit), EAN-13 accepts 12 digits plus an automatic checksum or 13 validated digits, EAN-8 accepts 7 or 8 digits, and QR accepts 1–104 UTF-8 bytes. The panel shows resolved variable text, byte/character count, exact minimum dimensions for that content and caption, and checksum corrections. Narrow bars get a wider-size suggestion; margins remain part of the object. These minimums allow generation and do not guarantee scan performance on every physical print. Batch validation identifies the failing record, and placement errors explain how to move the code inside the print area. Existing valid encoding and print packets are unchanged.

0.3.10: separate Project and Print tabs. Project contains the enlarged paper viewport, zoom/pan/full-preview tools, insert tools and object properties. Continuous paper keeps a readable scale regardless of roll length; the landscape viewport no longer shrinks the paper to fit a short panel. Relative view zoom (50–400%) is saved with each project and does not change the print raster. Print contains all production buttons, both copy counts, tone/dithering/Gray16, density, record selection and advanced counter/retract settings. Production printing stays on Print; diagnostics retain their own visible stop/progress controls. Other status messages appear as temporary notices rather than consuming a permanent editor footer.

Use the padlock beside the object list to lock or unlock the selected object's position. Locked objects show a padlock and amber selection border. Canvas movement/resizing and geometry controls are disabled until unlocked; text content remains editable. The lock is saved with the object in the project. Real Chrome tests exercise locked/unlocked pointer movement, persistence, large continuous-paper viewports, length-independent scale, zoom/full view, and print-tab separation. Existing copy counters, barcode guidance and BLE scheduling tests remain enabled.

0.3.11: focused phone editor. Connection controls, project navigation tabs and the large application header are hidden during design. A 48 px editor bar provides Back, Add and an on-demand project menu. Insert tools are in the Add popover; object selection/lock controls sit above an independently scrollable property pane. The pane reserves enough room for actual editable fields rather than merely remaining nonzero in height. Barcode/QR details are expandable. Selecting an object restores properties from full preview, and full preview also has a plainly labelled return button.

Mobile layout verification now uses touch-enabled Chrome emulation at 320/360/390 CSS px (including 320x568, 360x640 and 360x800), high-density screenshots, touch selection and real input events. Tests require the text input and geometry inputs to be fully inside the visible inspector. A focused-input/viewport-resize scenario checks keyboard space handling with Visual Viewport resize events. These are emulated browser tests, not a physical Android keyboard/device test. Phone screenshots are retained as a separate GitHub Actions artifact for review. Existing printing, BLE, counters, barcode and lock suites remain enabled.

0.3.12: the fixed-label preview panel follows the label's aspect ratio instead of reserving an unnecessarily tall empty canvas. Short labels return vertical space to properties. Tall and rotated labels stay bounded so the inspector remains usable; continuous paper and full preview retain their existing layouts. This changes only the viewport, not media dimensions or print output. Browser tests check 3–150 mm labels, portrait/landscape, the small gap around the rendered label, extra inspector space for short labels, and switching back to continuous paper.

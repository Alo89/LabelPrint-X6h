# LabelPrint X6h

Android v0.3.7 - offline editor for X6h BLE thermal label printer.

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

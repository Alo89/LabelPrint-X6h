# MX01 / Fun Print review for 0.3.7

The advertised name **MX01 does not uniquely identify a wire protocol**.
Fun Print is not a single protocol specification. No capture from the user's
MX01 or physical MX01 test was available for this review.

Primary implementation examined: [TiMini-Print model catalogue](https://github.com/Dejniel/TiMini-Print/blob/master/timiniprint/data/printer_models.json).
Both MX01 entries identify `com.fun.mxw` (Fun Print) as an origin:

| MX01 detection | Family | Wire format and difference from LabelPrint |
| --- | --- | --- |
| MX01 in `yt01_v5g` | V5G | `51 78`, AE01, A2 raster; additional job setup/status conventions |
| MX01 with manufacturer-data suffix `59`, length 5 or 7, in `v5x` | V5X | `22 21` control packets and a separate raster channel AE03 |

The `59` and length rules belong to that catalogue's detector. They are evidence
of ambiguity, not a universal hardware identification rule adopted by LabelPrint.

References:

- [V5G job implementation](https://github.com/Dejniel/TiMini-Print/blob/master/timiniprint/protocol/families/v5g.py): A2 rows with LSB-first bits; additional F2 density, A6 lattice envelopes and different setup. A3 statuses are decoded as known values, not the full X6h optical bit interpretation.
- [V5X implementation](https://github.com/Dejniel/TiMini-Print/blob/master/timiniprint/protocol/families/v5x.py).
- [Independent Fun Print / MXW01 implementation](https://github.com/eraldonio/funprint): `22 21` control framing, AE01 control and AE03 data. MXW01 must not be equated to every MX01.

## Behavior in this release

- Keep the existing experimental 384-dot `51 78` path for MX01 and other discovered devices. Shared AE30/AE01/AE02 UUIDs alone do not prove print compatibility. Full V5G/V5X support is **not claimed**.
- Automatically request A3 only for the existing X6h profile (`X6h`, or X6h followed by a separator and device suffix). Unknown, MX01 and YT01 devices get no idle A3 traffic. An unknown device name does not default to X6h.
- Keep manual diagnostics, including A3, optical calibration, movement and raw logging. X6h status bit meanings remain hypotheses as previously documented. Unverified devices show `?` in the paper indicator even if a manual A3 response is received.
- A production transfer reserves the editor immediately and cancels an idle status response wait. It waits only for an already-started diagnostic write to settle, then sends without requiring an A3 reply. Explicit diagnostic operations still own the UI until finished or stopped.
- Android keeps a separate diagnostic flag. Its single worker serializes GATT writes, accepts printing during a diagnostic, and skips a queued diagnostic if a print has been reserved. Diagnostic completion cannot clear the print reservation. Transport failures still disconnect rather than silently continuing after an uncertain GATT write.
- Gray16 remains restricted as before; no speculative alternate-protocol commands are sent.

## Validation and remaining hardware check

`node tests/editor.cjs` covers all previous regression cases and exercises the
real editor with delayed BLE callbacks: profile allowlist, manual MX01 reads,
printing while A3 is pending, late replies, polling restart, cancellation and
disconnect. GitHub Actions compiles the Android APK and verifies its signature.

To identify the user's MX01 variant, record its manufacturer advertisement,
GATT characteristics and an Android Bluetooth HCI snoop capture of one short
successful Fun Print job. Compare the preamble (`51 78` versus `22 21`) and raster
channel (AE01 versus AE03). A physical print and paper movement test remain
necessary; software regression tests cannot confirm the device's firmware.

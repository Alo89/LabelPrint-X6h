# LabelPrint X6h

Android v0.2.1 – offline editor for X6h BLE thermal label printer.

- 83 monochrome vector cliparts, 16 frame styles, 12 line styles.
- Persistent selection and drag; tap list to lock, unlock to select on canvas.
- Independent gap/continuous drafts and templates. Continuous preview uses tiles and grows as content moves down.
- Semicolon-separated variable columns, 1-based; missing values are empty.
- Public GitHub Releases updater: checks every six hours at launch (manual check anytime), no login or token. Downloads the APK over HTTPS and checks package, version, signature and available SHA-256 digest.
- Set repository Actions secret LABELPRINT_KEYSTORE_B64 (base64 of persistent PKCS12 key, alias labelprint, store/key password labelprint-keystore). Build release APK and publish it to GitHub Releases from main. Increase versionName and versionCode for each published update. Without secret builds a debug APK for manual testing only and never publishes it.
- Android checks package, version and signer before opening the system installer. First transition from an ephemeral debug signing key may need reinstall; future stable-signed upgrades preserve data.
- Real printer, Android update and sensor tests still required.

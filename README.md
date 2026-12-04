# LabelPrint X6h

Android v0.2.0 – offline editor for X6h BLE thermal label printer.

- 83 monochrome vector cliparts, 16 frame styles, 12 line styles.
- Persistent selection and drag; tap list to lock, unlock to select on canvas.
- Independent gap/continuous drafts and templates. Continuous preview uses tiles and grows as content moves down.
- Semicolon-separated variable columns, 1-based; missing values are empty.
- Private GitHub Actions updater: optional fine-grained PAT, Actions read-only; encrypted locally by Android Keystore. Never embed a PAT in source or send it in chat.
- Set repository Actions secret LABELPRINT_KEYSTORE_B64 (base64 of persistent PKCS12 key, alias labelprint, store/key password labelprint-keystore). Build release APK and name artifact with -signed suffix. Without secret builds debug APK for manual testing only.
- Android checks package, version and signer before opening the system installer. First transition from an ephemeral debug signing key may need reinstall; future stable-signed upgrades preserve data.
- Real printer, Android update and sensor tests still required.

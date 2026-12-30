# PDF Studio

Run the following commands from the application directory (`pdf-studio/` inside the repository) with a current Node 22 or 24 release.

```sh
npm ci
npm run dev
```

## Working with encrypted files

Only open documents you have permission to modify. Confirm access when prompted. If the document requires a password, enter it in the dialog. Cancelling leaves other documents and pending edits intact.

PDF.js can preview some encrypted documents with an empty password. The original bytes still contain encrypted strings and streams that pdf-lib cannot export. Both workspaces check for encryption at import, use qpdf WebAssembly in a disposable browser worker when needed, and validate the resulting file with PDF.js and pdf-lib. The worker, fonts and other PDF resources are served locally under the GitHub Pages base path. PDF Studio sends no document contents or passwords to a server.

- **Exports are unencrypted.** Keep the source file if you need its protection or original digital signatures.
- Organize & Combine copies the selected PDF pages in their displayed order. Document-level features such as bookmarks and interactive form behavior may change during a merge.
- Edit PDF rewrites isolated text objects using supported WinAnsi standard fonts. Other encodings and complex layouts stay read-only. Original data can remain in the file. Never use this feature for redaction.
- Unsupported security handlers, failed decryption and inconsistent page counts block import. Large documents may exceed browser memory. A worker that fails to respond within two minutes is stopped.

## Regression checks

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

To use an existing Chromium installation, skip the browser install and run `CHROMIUM_PATH=/path/to/chromium npm run test:browser`. The suite serves the production build on loopback under `/pdf-studio/`, so rebuild after changes.

Tests generate synthetic documents in memory, including RC4-40, RC4-128 and AES-256 files. Browser tests reopen downloads, check page order, dimensions, vector paths and selectable text, and reject requests outside the local app. Synthetic downloads are saved in the ignored `test-results/` directory. Keep personal files out of the test suite.

## Workspace controls

Use **Try a sample PDF** to explore either workspace. The three-page example is created in the browser. Switching workspaces keeps the open document, page order and pending edits in memory until you clear them or leave the page.

- In **Organize & Combine**, drag a page or use the arrows beneath its thumbnail to change the export order. On touch screens, press and hold before dragging. Choose **Arrange PDF** to review the numbered deck and enable export. **Rearrange** returns to the organizer.
- In **Edit PDF**, choose a thumbnail and double-click or tap a text area. **Text list** offers a larger button for each fragment on the selected page. Press Enter to apply, Shift + Enter for a new line, or Escape to cancel. Use Ctrl + Z and Ctrl + Shift + Z to undo and redo. Reset the preview zoom by pressing its percentage.
- The browser suite includes keyboard navigation, touch gestures, viewport checks and automated axe scans. Manual assistive technology testing remains useful, especially for dense or unusually structured documents.

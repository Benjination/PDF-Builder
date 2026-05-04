# PDFBuilder

PDFBuilder is a local-first web app scaffold for creating reusable document templates from uploaded files (`.docx`, `.pdf`, `.txt`).

## What This Scaffold Includes
- Plain `HTML + CSS + JavaScript` frontend shell (no framework)
- Firebase config placeholders for Auth, Storage, and Firestore
- Shell scripts for local setup, local run, and GitHub Pages prep
- V1 feature definition in `docs/v1-feature-list.md`

## Quick Start

### 1) Run setup
```bash
./scripts/setup.sh
```

### 2) Configure environment
Edit `src/config.js` and fill Firebase values.

```bash
nano src/config.js
```

### 3) Run local dev server
```bash
./scripts/dev.sh
```

## GitHub Pages Deployment
No build step is required for this static stack.

1. Push your repository to GitHub.
2. In GitHub repo settings, enable Pages and choose "GitHub Actions" as the source.
3. The workflow in `.github/workflows/deploy-gh-pages.yml` will deploy automatically on push to `main`.

## Firebase Setup
Create a Firebase project and enable:
- Authentication (Email/Password)
- Cloud Firestore
- Cloud Storage

Then add web app credentials to `src/config.js`.

## Optional Scripts
- `./scripts/build.sh`: validates static shell files exist.
- `./scripts/deploy-gh-pages.sh`: prints pre-deploy checks and reminders.

## Suggested Next Build Steps
1. Add upload UI and file metadata persistence.
2. Add document viewer + text selection abstraction per file type.
3. Implement variable tagging and template save/load.
4. Add fill form + export pipeline.
5. Add billing gate for templates after first free template.

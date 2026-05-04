# PDFBuilder V1 Feature List

## Product Goal
Enable users to upload a document, convert repeated text into named variables, save as a reusable template, and later fill variables to produce final documents quickly.

## V1 In Scope

### 1) Auth and Accounts
- Sign up, sign in, sign out with Firebase Authentication (email/password).
- Password reset flow.
- Basic account profile (display name, email).

### 2) Upload and File Intake
- Accept file uploads: `.docx`, `.pdf`, `.txt`.
- Validate max file size and mime type.
- Store source file in Firebase Storage.
- Save file metadata in Firestore.

### 3) Template Creation Workflow
- Open uploaded file in a viewer.
- User highlights text spans.
- Prompt fields:
  - Variable name (required)
  - "Use highlighted text as sample for future use?" (yes/no)
  - If no, optional custom sample value field
- Replace selected text with token format `<VariableName>` in template representation.
- Allow adding/editing/removing variables.
- Save template definition.

### 4) Template Fill Workflow
- Load saved template.
- Auto-generate a form with all variable names.
- Populate document with user-provided values.
- Live preview panel (first page / text preview for V1).

### 5) Export / Output
- Copy-ready plain text output.
- Export `.txt`.
- Export `.pdf`.
- Export `.docx` (best effort, if source is docx first).

### 6) Pricing and Limits
- Free usage: first template/document free.
- Paid plan required for second template onward.
- Stripe integration can be added in V1.1; in V1, use a manual feature gate toggle in Firestore if needed.

### 7) Admin / Safety Basics
- Firestore and Storage security rules by user id.
- Upload abuse protections (size, extension, auth checks).
- Basic logging for upload, template save, and export actions.

## V1 Non-Goals (Out of Scope)
- OCR-heavy scanned PDF editing with high accuracy.
- Pixel-perfect PDF structural editing for all edge cases.
- Team collaboration / multi-user editing.
- Full WYSIWYG rich editor parity for every source format.
- API access for third-party integrations.

## Known Technical Limitations
- PDF internals may split text into fragments, making exact replacement difficult.
- Exact font matching in generated PDF can fail when fonts are unavailable.
- Complex Word docs (text boxes, footnotes, tracked changes, advanced tables) may not round-trip perfectly.
- Images are preserved when possible, but text inside images is not directly editable without OCR.
- Layout reflow can occur when replacement values are much longer than source tokens.

## Acceptance Criteria for V1
- User can sign in, upload one of the supported formats, mark variables, and save template.
- User can reopen template, fill variables, and export at least one final format reliably (`.pdf` or `.txt`).
- First template is free; additional template creation is gated.
- All documents are private to the authenticated owner.

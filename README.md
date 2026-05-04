# PDF-Builder

PDF-Builder is a web app for turning a DOCX document into a reusable fillable template.

## What The Website Does Today

- Upload a `.docx` file and open it in the template viewer.
- Highlight text and assign variable names.
- Reuse one variable name across different text (for example, `James` and `Jim` can both map to `name`).
- Save templates to your account and open them later.
- Fill variables in a dedicated form and preview merged text.
- Lock variable values in the fill form so they stay fixed until unlocked.
- Download a completed DOCX.

## Current Limits

- DOCX-only workflow (no PDF or TXT upload).
- Formatting-preserving download depends on linked original DOCX bytes for that template.
- If original DOCX bytes are missing, the app may ask for a one-time source DOCX re-link before full-fidelity download.
- Free account plan currently supports only one saved template.

## Output Fidelity Notes

- Best results come from templates that are linked to their original DOCX source.
- Numbering/list text in preview is approximated for readability.
- If full-fidelity XML replacement cannot run, a simplified fallback download may be used.

## Intended Use

PDF-Builder is meant for repetitive legal/business letters and similar form-style documents where the structure stays the same but names, dates, addresses, and other fields change.

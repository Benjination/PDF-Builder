import "./config.js";
import { initializeFirebase } from "./lib/firebase.js";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const capabilityChecklist = [
  "Upload TXT, PDF, or DOCX files",
  "Highlight sections and convert them to reusable variables",
  "Save templates and fill values later in seconds",
  "Export output as copy-ready text, PDF, or DOCX"
];

const warningContent = {
  good: {
    level: "good",
    message: "Ready."
  },
  warn: {
    level: "warn",
    message: "Please review this warning before continuing."
  },
  docx: {
    level: "good",
    message:
      "Best formatting fidelity: DOCX is the recommended input for preserving structure, fonts, and layout."
  },
  pdf: {
    level: "warn",
    message:
      "PDF limitation: some PDFs split text into fragments, so replacement can affect spacing or exact layout. If possible, use DOCX for best results."
  },
  txt: {
    level: "warn",
    message:
      "TXT limitation: plain text does not include visual formatting, fonts, tables, or images."
  },
  paste: {
    level: "warn",
    message:
      "Pasted text is treated as plain text and may not preserve original styles. For highest fidelity, upload DOCX."
  },
  error: {
    level: "error",
    message: "Unable to process this input."
  },
  invalid: {
    level: "error",
    message:
      "Unsupported file type. Please upload only .txt, .pdf, or .docx files."
  }
};

const firebase = initializeFirebase();
const allowedExtensions = ["txt", "pdf", "docx"];
const DRAFT_STORAGE_KEY = "pdfbuilder:draft-v1";
const PRO_TEMPLATE_LIMIT = 200;

let selectedFile = null;
let sourceText = "";
let variables = [];
let pendingConflict = null;
let authUser = null;
let membershipPlan = "guest";
let pendingSaveAfterAuth = false;
let authMode = "signin";
let sourceType = "paste";
let sourceLabel = "Pasted Text";

const app = document.getElementById("app");

app.innerHTML = `
  <section class="hero">
    <p class="eyebrow">PDF-Builder</p>
    <h1>Turn Repetitive Documents Into Fast Fillable Templates</h1>
    <p>
      Upload a document or paste text, mark variables once, and reuse your template whenever you need a finished copy.
    </p>
  </section>

  <section class="list-card">
    <h2>Core Capabilities</h2>
    <ul>
      ${capabilityChecklist.map((item) => `<li>${item}</li>`).join("")}
    </ul>
  </section>

  <section class="input-card">
    <h2>Start A New Template</h2>

    <div class="action-row">
      <button class="upload-btn" id="uploadTrigger" type="button">Upload File</button>
      <input id="fileInput" type="file" accept=".txt,.pdf,.docx" hidden />
      <span class="file-label" id="fileLabel">No file selected</span>
    </div>

    <label class="paste-label" for="pasteText">Or paste text</label>
    <textarea
      id="pasteText"
      placeholder="Paste contract language, notes, or letter text here..."
      rows="7"
    ></textarea>

    <div class="warning-box" id="warningBox" data-level="good">
      Uploading DOCX is recommended for best formatting fidelity.
    </div>

    <div class="action-row start-row">
      <button class="start-btn" id="startWorkBtn" type="button" disabled>Start Work</button>
      <span class="helper-text" id="startHint">Select a file or paste text to continue.</span>
    </div>
  </section>

  <section class="status-card">
    <h2>Backend Status</h2>
    <p>${firebase.status}</p>
    <p class="account-status" id="accountStatus">Account: Not signed in</p>
    <div class="action-row">
      <button type="button" class="upload-btn" id="authActionBtn">Create Account / Sign In</button>
    </div>
  </section>

  <section class="viewer-card hidden" id="viewerCard">
    <div class="viewer-header">
      <h2>Template Viewer</h2>
      <span class="source-badge" id="sourceBadge">Source</span>
    </div>
    <p class="viewer-help">
      Highlight text below to create a variable. Overlapping variables are not allowed.
    </p>
    <div class="viewer-surface" id="viewerSurface"></div>

    <div class="variables-panel">
      <h3>Variables</h3>
      <ul id="variablesList" class="variables-list"></ul>
    </div>

    <div class="save-panel">
      <label for="templateNameInput">Template Name</label>
      <input id="templateNameInput" type="text" placeholder="Example: Client Intake Letter" />
      <div class="action-row">
        <button type="button" class="start-btn" id="saveTemplateBtn">Save Template</button>
        <span class="helper-text" id="saveHint">First saved template requires account creation/sign-in.</span>
      </div>
    </div>
  </section>

  <div class="modal hidden" id="overlapModal" role="dialog" aria-modal="true" aria-labelledby="overlapTitle">
    <div class="modal-panel">
      <h3 id="overlapTitle">Overlapping Variable Selection</h3>
      <p>
        Your new selection overlaps an existing variable. You can keep the first selection or replace it with the second selection, but not both.
      </p>
      <div class="modal-actions">
        <button type="button" class="modal-btn modal-btn-secondary" id="keepFirstBtn">Use First Selection</button>
        <button type="button" class="modal-btn" id="useSecondBtn">Use Second Selection</button>
      </div>
    </div>
  </div>

  <div class="modal hidden" id="authModal" role="dialog" aria-modal="true" aria-labelledby="authTitle">
    <div class="modal-panel">
      <h3 id="authTitle">Create Account / Sign In</h3>
      <p class="modal-copy">
        Your draft stays saved while you create an account so no template work is lost.
      </p>
      <label for="authEmail">Email</label>
      <input id="authEmail" type="email" autocomplete="email" />
      <label for="authPassword">Password</label>
      <input id="authPassword" type="password" autocomplete="current-password" />
      <p class="helper-text" id="authMessage">Use your account to save templates.</p>
      <div class="modal-actions">
        <button type="button" class="modal-btn" id="authSubmitBtn">Sign In</button>
        <button type="button" class="modal-btn modal-btn-secondary" id="toggleAuthModeBtn">Switch To Create Account</button>
        <button type="button" class="modal-btn modal-btn-secondary" id="closeAuthModalBtn">Cancel</button>
      </div>
    </div>
  </div>

  <div class="modal hidden" id="upgradeModal" role="dialog" aria-modal="true" aria-labelledby="upgradeTitle">
    <div class="modal-panel">
      <h3 id="upgradeTitle">Upgrade Required For Multiple Saved Templates</h3>
      <p class="modal-copy">
        Free accounts can save one template. Upgrade membership to save additional templates.
      </p>
      <div class="modal-actions">
        <button type="button" class="modal-btn modal-btn-secondary" id="closeUpgradeBtn">Close</button>
      </div>
    </div>
  </div>

  <section class="note-card">
    <h2>Accepted File Types</h2>
    <p>
      PDF-Builder currently accepts <strong>.txt</strong>, <strong>.pdf</strong>, and <strong>.docx</strong>.
    </p>
  </section>
`;

const uploadTrigger = document.getElementById("uploadTrigger");
const fileInput = document.getElementById("fileInput");
const fileLabel = document.getElementById("fileLabel");
const pasteText = document.getElementById("pasteText");
const warningBox = document.getElementById("warningBox");
const startWorkBtn = document.getElementById("startWorkBtn");
const startHint = document.getElementById("startHint");
const viewerCard = document.getElementById("viewerCard");
const viewerSurface = document.getElementById("viewerSurface");
const variablesList = document.getElementById("variablesList");
const sourceBadge = document.getElementById("sourceBadge");
const overlapModal = document.getElementById("overlapModal");
const keepFirstBtn = document.getElementById("keepFirstBtn");
const useSecondBtn = document.getElementById("useSecondBtn");
const templateNameInput = document.getElementById("templateNameInput");
const saveTemplateBtn = document.getElementById("saveTemplateBtn");
const saveHint = document.getElementById("saveHint");
const accountStatus = document.getElementById("accountStatus");
const authActionBtn = document.getElementById("authActionBtn");
const authModal = document.getElementById("authModal");
const authEmail = document.getElementById("authEmail");
const authPassword = document.getElementById("authPassword");
const authMessage = document.getElementById("authMessage");
const authSubmitBtn = document.getElementById("authSubmitBtn");
const toggleAuthModeBtn = document.getElementById("toggleAuthModeBtn");
const closeAuthModalBtn = document.getElementById("closeAuthModalBtn");
const upgradeModal = document.getElementById("upgradeModal");
const closeUpgradeBtn = document.getElementById("closeUpgradeBtn");

function setWarning(type) {
  const entry = warningContent[type] || warningContent.invalid;
  warningBox.dataset.level = entry.level;
  warningBox.textContent = entry.message;
}

function persistDraft() {
  if (!sourceText) {
    return;
  }

  const payload = {
    sourceText,
    variables,
    sourceType,
    sourceLabel,
    templateName: templateNameInput.value.trim(),
    savedAt: Date.now()
  };

  localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
}

function restoreDraftIfAvailable() {
  const raw = localStorage.getItem(DRAFT_STORAGE_KEY);

  if (!raw) {
    return;
  }

  try {
    const draft = JSON.parse(raw);

    if (!draft.sourceText) {
      return;
    }

    sourceText = draft.sourceText;
    variables = Array.isArray(draft.variables) ? draft.variables : [];
    sourceType = draft.sourceType || "paste";
    sourceLabel = draft.sourceLabel || "Recovered Draft";
    templateNameInput.value = draft.templateName || "";

    viewerCard.classList.remove("hidden");
    sourceBadge.textContent = sourceLabel;
    renderViewer();
    renderVariablesList();
    setWarning("warn");
    warningBox.textContent = "Recovered unsaved draft from your last session.";
  } catch {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  }
}

function updateAccountUi() {
  if (!authUser) {
    accountStatus.textContent = "Account: Not signed in";
    authActionBtn.textContent = "Create Account / Sign In";
    saveHint.textContent = "First saved template requires account creation/sign-in.";
    return;
  }

  const planLabel = membershipPlan === "pro" ? "Paid" : "Free";
  accountStatus.textContent = `Account: ${authUser.email} (${planLabel} plan)`;
  authActionBtn.textContent = "Sign Out";
  saveHint.textContent =
    membershipPlan === "pro"
      ? "Paid membership active. You can save multiple templates."
      : "Free membership active. You can save one template.";
}

function openAuthModal() {
  authMessage.textContent = "Use your account to save templates.";
  authModal.classList.remove("hidden");
}

function closeAuthModal() {
  authModal.classList.add("hidden");
}

function setAuthMode(mode) {
  authMode = mode;
  authSubmitBtn.textContent = mode === "signin" ? "Sign In" : "Create Account";
  toggleAuthModeBtn.textContent =
    mode === "signin" ? "Switch To Create Account" : "Switch To Sign In";
}

async function ensureUserProfile(user) {
  const userRef = doc(firebase.db, "users", user.uid);
  const snapshot = await getDoc(userRef);

  if (!snapshot.exists()) {
    await setDoc(
      userRef,
      {
        email: user.email || "",
        membershipPlan: "free",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    membershipPlan = "free";
    return;
  }

  const data = snapshot.data();
  membershipPlan = data.membershipPlan || "free";
}

async function getUserTemplateCount(uid) {
  const templateQuery = query(
    collection(firebase.db, "templates"),
    where("ownerUid", "==", uid)
  );
  const templateDocs = await getDocs(templateQuery);
  return templateDocs.size;
}

function setStartState() {
  const hasPaste = pasteText.value.trim().length > 0;
  const hasFile = Boolean(selectedFile);
  const enabled = hasPaste || hasFile;

  startWorkBtn.disabled = !enabled;
  startHint.textContent = enabled
    ? "Ready to open the template viewer."
    : "Select a file or paste text to continue.";
}

function getExtension(fileName) {
  const parts = fileName.toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() : "";
}

function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function renderViewer() {
  if (!sourceText) {
    viewerSurface.textContent = "No source text available yet.";
    return;
  }

  const sorted = [...variables].sort((a, b) => a.start - b.start);
  let cursor = 0;
  let html = "";

  for (const variable of sorted) {
    if (cursor < variable.start) {
      html += `<span data-source-start="${cursor}" data-source-end="${variable.start}">${escapeHtml(
        sourceText.slice(cursor, variable.start)
      )}</span>`;
    }

    html += `<span class="variable-token" data-id="${variable.id}" data-source-start="${variable.start}" data-source-end="${variable.end}">${escapeHtml(
      `<${variable.name}>`
    )}</span>`;
    cursor = variable.end;
  }

  if (cursor < sourceText.length) {
    html += `<span data-source-start="${cursor}" data-source-end="${sourceText.length}">${escapeHtml(
      sourceText.slice(cursor)
    )}</span>`;
  }

  viewerSurface.innerHTML = html;
  persistDraft();
}

function renderVariablesList() {
  if (variables.length === 0) {
    variablesList.innerHTML = "<li class=\"empty-row\">No variables created yet.</li>";
    persistDraft();
    return;
  }

  const sorted = [...variables].sort((a, b) => a.start - b.start);
  variablesList.innerHTML = sorted
    .map((item) => {
      const sample = item.sampleValue
        ? `Sample: ${escapeHtml(item.sampleValue)}`
        : "Sample: (blank)";
      return `<li class="variable-row"><strong>&lt;${escapeHtml(
        item.name
      )}&gt;</strong><span>${sample}</span></li>`;
    })
    .join("");
  persistDraft();
}

function findSourceSpan(node, container) {
  let current = node;

  while (current && current !== container) {
    if (
      current.nodeType === Node.ELEMENT_NODE &&
      current.hasAttribute("data-source-start")
    ) {
      return current;
    }
    current = current.parentNode;
  }

  return null;
}

function getSourceOffset(container, node, offset) {
  const span = findSourceSpan(node, container);

  if (!span) {
    return null;
  }

  const start = Number(span.getAttribute("data-source-start"));
  const end = Number(span.getAttribute("data-source-end"));
  const sourceLength = end - start;
  const textNode = node.nodeType === Node.TEXT_NODE ? node : span.firstChild;
  const textLength = (textNode?.textContent || "").length || 1;

  if (span.classList.contains("variable-token")) {
    const ratio = Math.max(0, Math.min(1, offset / textLength));
    return start + Math.round(ratio * sourceLength);
  }

  return start + Math.min(offset, sourceLength);
}

function getSelectionOffsets(container) {
  const selection = window.getSelection();

  if (!selection || selection.rangeCount === 0) {
    return null;
  }

  const range = selection.getRangeAt(0);

  if (range.collapsed) {
    return null;
  }

  if (
    !container.contains(range.startContainer) ||
    !container.contains(range.endContainer)
  ) {
    return null;
  }

  const start = getSourceOffset(container, range.startContainer, range.startOffset);
  const end = getSourceOffset(container, range.endContainer, range.endOffset);

  if (start === null || end === null) {
    return null;
  }

  return { start: Math.min(start, end), end: Math.max(start, end) };
}

function clearSelection() {
  const selection = window.getSelection();
  if (selection) {
    selection.removeAllRanges();
  }
}

function getOverlappingVariables(start, end) {
  return variables.filter((item) => !(end <= item.start || start >= item.end));
}

function createVariableFromRange(start, end) {
  const selectedText = sourceText.slice(start, end);

  if (!selectedText.trim()) {
    setWarning("warn");
    warningBox.textContent =
      "Please select text with visible characters to create a variable.";
    clearSelection();
    return;
  }

  const variableName = window.prompt("Variable name:");

  if (!variableName || !variableName.trim()) {
    clearSelection();
    return;
  }

  const cleanName = variableName.trim().replace(/\s+/g, "_");
  const useSelectionAsSample = window.confirm(
    "Would you like to use this text as a sample for future use?"
  );

  let sampleValue = "";

  if (useSelectionAsSample) {
    sampleValue = selectedText;
  } else {
    sampleValue = window.prompt("Enter a sample value (optional):", "") || "";
  }

  variables.push({
    id: crypto.randomUUID(),
    name: cleanName,
    start,
    end,
    sampleValue
  });

  renderViewer();
  renderVariablesList();
  clearSelection();
}

async function extractTextFromFile(file) {
  const extension = getExtension(file.name);

  if (extension === "txt") {
    return file.text();
  }

  if (extension === "docx") {
    try {
      const mammoth = await import("https://cdn.jsdelivr.net/npm/mammoth@1.9.0/+esm");
      const result = await mammoth.extractRawText({
        arrayBuffer: await file.arrayBuffer()
      });
      return result.value || "";
    } catch {
      throw new Error("DOCX preview failed. Paste text as a fallback and continue.");
    }
  }

  if (extension === "pdf") {
    try {
      const pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.5.136/+esm");
      pdfjs.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.5.136/build/pdf.worker.min.mjs";

      const data = new Uint8Array(await file.arrayBuffer());
      const pdfDoc = await pdfjs.getDocument({ data }).promise;
      const pages = [];

      for (let i = 1; i <= pdfDoc.numPages; i += 1) {
        const page = await pdfDoc.getPage(i);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map((item) => item.str).join(" ");
        pages.push(pageText);
      }

      return pages.join("\n\n");
    } catch {
      throw new Error("PDF preview failed. Paste text as a fallback and continue.");
    }
  }

  throw new Error("Unsupported file type.");
}

function openViewer(text, label, type) {
  sourceText = text;
  variables = [];
  sourceType = type;
  sourceLabel = label;
  sourceBadge.textContent = label;
  viewerCard.classList.remove("hidden");

  renderViewer();
  renderVariablesList();
  setWarning("good");
  warningBox.textContent =
    "Highlight text in the viewer to create variables. Overlaps are blocked by design.";
}

function handleViewerSelection() {
  const offsets = getSelectionOffsets(viewerSurface);

  if (!offsets || offsets.start === offsets.end) {
    return;
  }

  const overlaps = getOverlappingVariables(offsets.start, offsets.end);

  if (overlaps.length > 0) {
    pendingConflict = { ...offsets };
    overlapModal.classList.remove("hidden");
    return;
  }

  createVariableFromRange(offsets.start, offsets.end);
}

function resetConflictState() {
  pendingConflict = null;
  overlapModal.classList.add("hidden");
  clearSelection();
}

async function saveTemplate() {
  if (!sourceText || variables.length === 0) {
    setWarning("warn");
    warningBox.textContent = "Add at least one variable before saving your template.";
    return;
  }

  if (!firebase.auth || !firebase.db) {
    setWarning("error");
    warningBox.textContent =
      "Firebase is not configured yet. Add config values to src/config.js before saving templates.";
    return;
  }

  if (!authUser) {
    pendingSaveAfterAuth = true;
    persistDraft();
    openAuthModal();
    return;
  }

  saveTemplateBtn.disabled = true;
  saveHint.textContent = "Saving template...";

  try {
    await ensureUserProfile(authUser);
    updateAccountUi();

    const templateCount = await getUserTemplateCount(authUser.uid);
    const planLimit = membershipPlan === "pro" ? PRO_TEMPLATE_LIMIT : 1;

    if (templateCount >= planLimit) {
      if (membershipPlan === "free") {
        upgradeModal.classList.remove("hidden");
      } else {
        setWarning("warn");
        warningBox.textContent =
          "You reached the current reasonable template cap. Contact support for higher limits.";
      }
      saveHint.textContent = "Template not saved due to plan limits.";
      return;
    }

    const templateName =
      templateNameInput.value.trim() ||
      `Template ${new Date().toISOString().slice(0, 10)}`;

    await addDoc(collection(firebase.db, "templates"), {
      ownerUid: authUser.uid,
      templateName,
      sourceType,
      sourceLabel,
      sourceText,
      variables,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    pendingSaveAfterAuth = false;
    setWarning("good");
    warningBox.textContent = "Template saved successfully.";
    saveHint.textContent = "Template saved.";
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    setWarning("error");
    warningBox.textContent =
      "Failed to save template. Check Firestore rules and account connectivity.";
    saveHint.textContent = "Save failed.";
  } finally {
    saveTemplateBtn.disabled = false;
  }
}

uploadTrigger.addEventListener("click", () => {
  fileInput.click();
});

fileInput.addEventListener("change", (event) => {
  const file = event.target.files?.[0];

  if (!file) {
    fileLabel.textContent = "No file selected";
    selectedFile = null;
    setStartState();
    return;
  }

  const extension = getExtension(file.name);
  const isAllowed = allowedExtensions.includes(extension);

  if (!isAllowed) {
    fileInput.value = "";
    fileLabel.textContent = "No file selected";
    selectedFile = null;
    setWarning("invalid");
    setStartState();
    return;
  }

  selectedFile = file;
  sourceType = extension;
  sourceLabel = `File: ${file.name}`;
  fileLabel.textContent = file.name;
  pasteText.value = "";
  setWarning(extension);
  setStartState();
});

pasteText.addEventListener("input", () => {
  const hasText = pasteText.value.trim().length > 0;

  if (hasText) {
    selectedFile = null;
    sourceType = "paste";
    sourceLabel = "Pasted Text";
    fileInput.value = "";
    fileLabel.textContent = "No file selected";
    setWarning("paste");
    setStartState();
    return;
  }

  setWarning("docx");
  setStartState();
});

startWorkBtn.addEventListener("click", async () => {
  const pasted = pasteText.value.trim();

  if (pasted) {
    openViewer(pasted, "Pasted Text", "paste");
    return;
  }

  if (!selectedFile) {
    return;
  }

  startWorkBtn.disabled = true;
  startHint.textContent = "Extracting text...";

  try {
    const extracted = (await extractTextFromFile(selectedFile)).trim();

    if (!extracted) {
      throw new Error("No text could be extracted from this file.");
    }

    openViewer(
      extracted,
      `File: ${selectedFile.name}`,
      getExtension(selectedFile.name)
    );
  } catch (error) {
    setWarning("error");
    warningBox.textContent = error.message;
  } finally {
    startWorkBtn.disabled = false;
    setStartState();
  }
});

viewerSurface.addEventListener("mouseup", handleViewerSelection);
viewerSurface.addEventListener("touchend", handleViewerSelection);

keepFirstBtn.addEventListener("click", () => {
  setWarning("warn");
  warningBox.textContent =
    "Kept first selection. The new overlapping selection was discarded.";
  resetConflictState();
});

useSecondBtn.addEventListener("click", () => {
  if (!pendingConflict) {
    resetConflictState();
    return;
  }

  const { start, end } = pendingConflict;
  const overlaps = getOverlappingVariables(start, end);
  const overlapIds = new Set(overlaps.map((item) => item.id));
  variables = variables.filter((item) => !overlapIds.has(item.id));
  resetConflictState();
  createVariableFromRange(start, end);
});

templateNameInput.addEventListener("input", persistDraft);
saveTemplateBtn.addEventListener("click", saveTemplate);

authActionBtn.addEventListener("click", async () => {
  if (!firebase.auth) {
    setWarning("error");
    warningBox.textContent = "Configure Firebase auth in src/config.js first.";
    return;
  }

  if (authUser) {
    await signOut(firebase.auth);
    return;
  }

  persistDraft();
  openAuthModal();
});

toggleAuthModeBtn.addEventListener("click", () => {
  setAuthMode(authMode === "signin" ? "signup" : "signin");
});

closeAuthModalBtn.addEventListener("click", closeAuthModal);

authSubmitBtn.addEventListener("click", async () => {
  if (!firebase.auth || !firebase.db) {
    authMessage.textContent = "Firebase is not configured for authentication.";
    return;
  }

  const email = authEmail.value.trim();
  const password = authPassword.value;

  if (!email || !password) {
    authMessage.textContent = "Email and password are required.";
    return;
  }

  authSubmitBtn.disabled = true;
  authMessage.textContent =
    authMode === "signin" ? "Signing in..." : "Creating account...";
  persistDraft();

  try {
    if (authMode === "signin") {
      await signInWithEmailAndPassword(firebase.auth, email, password);
    } else {
      await createUserWithEmailAndPassword(firebase.auth, email, password);
    }

    authPassword.value = "";
    closeAuthModal();

    if (pendingSaveAfterAuth) {
      await saveTemplate();
    }
  } catch {
    authMessage.textContent =
      authMode === "signin"
        ? "Sign-in failed. Check credentials and try again."
        : "Account creation failed. Try a stronger password or different email.";
  } finally {
    authSubmitBtn.disabled = false;
  }
});

closeUpgradeBtn.addEventListener("click", () => {
  upgradeModal.classList.add("hidden");
});

if (firebase.auth && firebase.db) {
  onAuthStateChanged(firebase.auth, async (user) => {
    authUser = user;

    if (authUser) {
      await ensureUserProfile(authUser);
    } else {
      membershipPlan = "guest";
    }

    updateAccountUi();
  });
} else {
  updateAccountUi();
}

setAuthMode("signin");
restoreDraftIfAvailable();
window.addEventListener("beforeunload", persistDraft);
setStartState();

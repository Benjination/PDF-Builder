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
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

const capabilityChecklist = [
  "Upload DOCX files only",
  "Highlight sections and convert them to reusable variables",
  "Save templates and fill values later in seconds",
  "Export completed templates as DOCX"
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
    message: "Unsupported file type. Please upload only .docx files."
  }
};

const firebase = initializeFirebase();
const allowedExtensions = ["docx"];
const DRAFT_STORAGE_KEY = "pdfbuilder:draft-v1";
const PRO_TEMPLATE_LIMIT = 200;

let selectedFile = null;
let sourceDocxBuffer = null;
let sourceText = "";
let variables = [];
let pendingConflict = null;
let authUser = null;
let membershipPlan = "guest";
let pendingSaveAfterAuth = false;
let authMode = "signin";
let sourceType = "paste";
let sourceLabel = "Pasted Text";
let currentTemplateId = null;
let templateLockedValues = {};
let savedTemplates = [];
let fillTemplate = null;
let pendingRestoreDraft = null;
let pendingProjectOpen = null;
let lastSavedProjectState = null;

const app = document.getElementById("app");

app.innerHTML = `
  <section class="hero">
    <p class="eyebrow">PDF-Builder</p>
    <h1>Turn Repetitive Documents Into Fast Fillable Templates</h1>
    <p>
      Upload a DOCX document, mark variables once, and reuse your template whenever you need a finished copy.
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
      <button class="upload-btn" id="uploadTrigger" type="button">Upload DOCX</button>
      <input id="fileInput" type="file" accept=".docx" hidden />
      <span class="file-label" id="fileLabel">No DOCX selected</span>
    </div>

    <div class="privacy-notice">
      <strong>Privacy Notice:</strong> Documents uploaded to this site are not saved until you explicitly save a template. You are responsible for removing any sensitive or confidential information before saving. We will not share information you save, but we are not responsible for sensitive information contained in saved template text.
    </div>

    <div class="warning-box" id="warningBox" data-level="good">
      Uploading DOCX is recommended for best formatting fidelity.
    </div>

    <div class="action-row start-row">
      <button class="start-btn" id="startWorkBtn" type="button" disabled>Start Work</button>
      <span class="helper-text" id="startHint">Select a DOCX file to continue.</span>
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

  <section class="list-card hidden" id="restoreDraftCard">
    <h2>Unsaved Project Found</h2>
    <p class="helper-text" id="restoreDraftHint">
      A previous project is available to restore.
    </p>
    <div class="action-row">
      <button type="button" class="start-btn" id="restoreDraftBtn">Restore Project</button>
      <button type="button" class="upload-btn" id="discardDraftBtn">Discard Draft</button>
    </div>
  </section>

  <section class="list-card hidden" id="savedTemplatesCard">
    <div class="viewer-header">
      <h2>Saved Templates</h2>
      <button type="button" class="upload-btn" id="refreshTemplatesBtn">Refresh</button>
    </div>
    <p class="helper-text" id="savedTemplatesHint">Sign in to load your saved templates.</p>
    <ul class="saved-templates-list" id="savedTemplatesList"></ul>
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
        <button type="button" class="upload-btn hidden" id="useCurrentTemplateBtn">Use Template</button>
        <span class="helper-text" id="saveHint">First saved template requires account creation/sign-in.</span>
      </div>
    </div>
  </section>

  <section class="viewer-card hidden" id="fillTemplateCard">
    <div class="viewer-header">
      <h2>Use Template</h2>
      <span class="source-badge" id="fillTemplateBadge">Template</span>
    </div>
    <p class="viewer-help">
      Fill in the variables below, preview the merged document, then download as DOCX.
    </p>
    <p class="helper-text fill-docx-status" id="fillDocxStatus" data-level="good"></p>
    <div class="fill-form" id="fillForm"></div>
    <div class="save-panel">
      <label for="filledPreview">Merged Preview</label>
      <textarea id="filledPreview" rows="10" readonly></textarea>
      <div class="action-row">
        <button type="button" class="start-btn" id="downloadDocxBtn">Download DOCX</button>
        <button type="button" class="modal-btn modal-btn-secondary" id="closeFillTemplateBtn">Close</button>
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
      PDF-Builder currently accepts <strong>.docx</strong> files only.
    </p>
  </section>

  <footer class="privacy-footer">
    <h2>Privacy Statement</h2>
    <p>
      PDF-Builder is a document templating tool. When you upload a DOCX file, that content is processed locally in your browser and is <strong>not transmitted or stored</strong> until you choose to save a template.
    </p>
    <p>
      <strong>What we store:</strong> When you save a template, the template name and the text content — including any variable placeholders you have defined — are saved to your account in our database. We do not sell, share, or disclose your saved template content to third parties.
    </p>
    <p>
      <strong>Your responsibility:</strong> You are solely responsible for ensuring that any DOCX document you upload does not contain sensitive personal, financial, legal, or confidential information that you do not wish to store. Before saving a template, review its contents and remove or replace any such information with a variable placeholder.
    </p>
    <p>
      <strong>No liability for sensitive content:</strong> While we take reasonable measures to secure stored data, PDF-Builder is not responsible for any sensitive information contained within templates you choose to save. By saving a template, you confirm that you have reviewed its contents and accept responsibility for the information it contains.
    </p>
    <p>
      <strong>Account data:</strong> Your email address is used solely for authentication. We do not use it for marketing or share it with third parties.
    </p>
    <p class="privacy-footer-note">
      For questions or data deletion requests, contact us at the address listed on our GitHub page.
    </p>
  </footer>
`;

const uploadTrigger = document.getElementById("uploadTrigger");
const fileInput = document.getElementById("fileInput");
const fileLabel = document.getElementById("fileLabel");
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
const useCurrentTemplateBtn = document.getElementById("useCurrentTemplateBtn");
const saveHint = document.getElementById("saveHint");
const accountStatus = document.getElementById("accountStatus");
const authActionBtn = document.getElementById("authActionBtn");
const restoreDraftCard = document.getElementById("restoreDraftCard");
const restoreDraftHint = document.getElementById("restoreDraftHint");
const restoreDraftBtn = document.getElementById("restoreDraftBtn");
const discardDraftBtn = document.getElementById("discardDraftBtn");
const savedTemplatesCard = document.getElementById("savedTemplatesCard");
const savedTemplatesHint = document.getElementById("savedTemplatesHint");
const savedTemplatesList = document.getElementById("savedTemplatesList");
const refreshTemplatesBtn = document.getElementById("refreshTemplatesBtn");
const authModal = document.getElementById("authModal");
const authEmail = document.getElementById("authEmail");
const authPassword = document.getElementById("authPassword");
const authMessage = document.getElementById("authMessage");
const authSubmitBtn = document.getElementById("authSubmitBtn");
const toggleAuthModeBtn = document.getElementById("toggleAuthModeBtn");
const closeAuthModalBtn = document.getElementById("closeAuthModalBtn");
const upgradeModal = document.getElementById("upgradeModal");
const closeUpgradeBtn = document.getElementById("closeUpgradeBtn");
const fillTemplateCard = document.getElementById("fillTemplateCard");
const fillTemplateBadge = document.getElementById("fillTemplateBadge");
const fillDocxStatus = document.getElementById("fillDocxStatus");
const fillForm = document.getElementById("fillForm");
const filledPreview = document.getElementById("filledPreview");
const downloadDocxBtn = document.getElementById("downloadDocxBtn");
const closeFillTemplateBtn = document.getElementById("closeFillTemplateBtn");

function setWarning(type) {
  const entry = warningContent[type] || warningContent.invalid;
  warningBox.dataset.level = entry.level;
  warningBox.textContent = entry.message;
}

function serializeProjectState() {
  return JSON.stringify({
    currentTemplateId,
    sourceText,
    variables,
    templateLockedValues,
    sourceType,
    sourceLabel,
    templateName: templateNameInput.value.trim()
  });
}

function hasOpenProject() {
  return Boolean(sourceText);
}

function isProjectDirty() {
  return hasOpenProject() && serializeProjectState() !== lastSavedProjectState;
}

function clearPendingDraftPrompt() {
  pendingRestoreDraft = null;
  restoreDraftCard.classList.add("hidden");
}

function showPendingDraftPrompt(draft) {
  pendingRestoreDraft = draft;
  restoreDraftHint.textContent =
    draft.templateName || draft.sourceLabel
      ? `Restore "${draft.templateName || draft.sourceLabel}" from your last session.`
      : "A previous project is available to restore.";
  restoreDraftCard.classList.remove("hidden");
}

function clearCurrentProject() {
  sourceText = "";
  variables = [];
  templateLockedValues = {};
  sourceType = "paste";
  sourceLabel = "Pasted Text";
  currentTemplateId = null;
  lastSavedProjectState = null;
  pendingConflict = null;
  selectedFile = null;
  sourceDocxBuffer = null;
  fileInput.value = "";
  fileLabel.textContent = "No DOCX selected";
  templateNameInput.value = "";
  viewerCard.classList.add("hidden");
  closeFillTemplate();
  useCurrentTemplateBtn.classList.add("hidden");
  localStorage.removeItem(DRAFT_STORAGE_KEY);
  setStartState();
}

function persistDraft() {
  if (!hasOpenProject() || !isProjectDirty()) {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    return;
  }

  const payload = {
    sourceText,
    variables,
    templateLockedValues,
    sourceType,
    sourceLabel,
    currentTemplateId,
    lastSavedProjectState,
    templateName: templateNameInput.value.trim(),
    sourceDocxBase64: sourceDocxBuffer ? arrayBufferToBase64(sourceDocxBuffer) : null,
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

    showPendingDraftPrompt(draft);
  } catch {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  }
}

function executePendingProjectOpen() {
  if (!pendingProjectOpen) {
    return;
  }

  const nextProject = pendingProjectOpen;
  pendingProjectOpen = null;

  if (nextProject.mode === "fill-current") {
    viewerCard.classList.add("hidden");
    openFillTemplate({
      id: currentTemplateId,
      templateName: templateNameInput.value.trim() || "Current Template",
      sourceText,
      sourceType,
      sourceLabel,
      variables,
      lockedValues: templateLockedValues,
      fromCurrentProject: true
    });
    return;
  }

  clearCurrentProject();

  if (nextProject.mode === "viewer") {
    openViewer(nextProject.text, nextProject.label, nextProject.type, nextProject.options);
    return;
  }

  if (nextProject.mode === "fill") {
    openFillTemplate(nextProject.template);
  }
}

async function confirmProjectSwitch(nextProject) {
  if (!hasOpenProject() || !isProjectDirty()) {
    pendingProjectOpen = nextProject;
    executePendingProjectOpen();
    return;
  }

  const shouldSaveFirst = window.confirm(
    "You have unsaved changes in the current document. Save this project before opening another document?"
  );

  pendingProjectOpen = nextProject;

  if (!shouldSaveFirst) {
    executePendingProjectOpen();
    return;
  }

  const saved = await saveTemplate();

  if (saved) {
    executePendingProjectOpen();
  }
}

function updateAccountUi() {
  if (!authUser) {
    accountStatus.textContent = "Account: Not signed in";
    authActionBtn.textContent = "Create Account / Sign In";
    saveHint.textContent = "First saved template requires account creation/sign-in.";
    savedTemplatesCard.classList.add("hidden");
    return;
  }

  const planLabel = membershipPlan === "pro" ? "Paid" : "Free";
  accountStatus.textContent = `Account: ${authUser.email} (${planLabel} plan)`;
  authActionBtn.textContent = "Sign Out";
  saveHint.textContent =
    membershipPlan === "pro"
      ? "Paid membership active. You can save multiple templates."
      : "Free membership active. You can save one template.";
  savedTemplatesCard.classList.remove("hidden");
}

function getCurrentDateLabel() {
  return new Date().toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

function getGroupedVariables(variableList) {
  const grouped = new Map();
  const sorted = [...variableList].sort((a, b) => a.start - b.start);

  for (const item of sorted) {
    const existing = grouped.get(item.name);

    if (existing) {
      existing.count += 1;
      continue;
    }

    grouped.set(item.name, {
      name: item.name,
      count: 1,
      useCurrentDate: Boolean(item.useCurrentDate)
    });
  }

  return [...grouped.values()];
}

function renderSavedTemplates() {
  if (!authUser) {
    savedTemplatesHint.textContent = "Sign in to load your saved templates.";
    savedTemplatesList.innerHTML = "";
    return;
  }

  if (savedTemplates.length === 0) {
    savedTemplatesHint.textContent = "No saved templates yet.";
    savedTemplatesList.innerHTML = "";
    return;
  }

  savedTemplatesHint.textContent =
    "Open a saved template to edit it or fill and download it.";
  savedTemplatesList.innerHTML = savedTemplates
    .map((template) => {
      const variableCount = getGroupedVariables(template.variables || []).length;
      const updatedLabel = template.updatedAt
        ? new Date(template.updatedAt).toLocaleString()
        : "Unknown";

      return `<li class="saved-template-row">
        <div>
          <strong>${escapeHtml(template.templateName || "Untitled Template")}</strong>
          <div class="saved-template-meta">${variableCount} variable${
            variableCount === 1 ? "" : "s"
          } | Last updated: ${escapeHtml(updatedLabel)}</div>
        </div>
        <div class="saved-template-actions">
          <button type="button" class="upload-btn" data-template-action="edit" data-template-id="${template.id}">Edit</button>
          <button type="button" class="start-btn" data-template-action="use" data-template-id="${template.id}">Use</button>
          <button type="button" class="modal-btn modal-btn-secondary" data-template-action="delete" data-template-id="${template.id}">Delete</button>
        </div>
      </li>`;
    })
    .join("");
}

async function loadSavedTemplates() {
  if (!firebase.db || !authUser) {
    savedTemplates = [];
    renderSavedTemplates();
    return;
  }

  savedTemplatesHint.textContent = "Loading saved templates...";

  try {
    const templateQuery = query(
      collection(firebase.db, "templates"),
      where("ownerUid", "==", authUser.uid)
    );
    const snapshot = await getDocs(templateQuery);

    savedTemplates = snapshot.docs
      .map((item) => {
        const data = item.data();
        return {
          id: item.id,
          ...data,
          updatedAt: data.updatedAt?.toDate?.()?.toISOString() || null,
          createdAt: data.createdAt?.toDate?.()?.toISOString() || null
        };
      })
      .sort((left, right) => {
        const leftTime = left.updatedAt ? Date.parse(left.updatedAt) : 0;
        const rightTime = right.updatedAt ? Date.parse(right.updatedAt) : 0;
        return rightTime - leftTime;
      });

    renderSavedTemplates();
  } catch {
    savedTemplatesHint.textContent = "Failed to load saved templates.";
    savedTemplatesList.innerHTML = "";
  }
}

function buildMergedText(template, valuesByName) {
  const sorted = [...(template.variables || [])].sort((a, b) => b.start - a.start);
  let output = template.sourceText || "";

  for (const variable of sorted) {
    const value = valuesByName[variable.name] ?? "";
    output = `${output.slice(0, variable.start)}${value}${output.slice(variable.end)}`;
  }

  return output;
}

function syncFilledPreview() {
  if (!fillTemplate) {
    filledPreview.value = "";
    return;
  }

  const valuesByName = Object.fromEntries(
    getGroupedVariables(fillTemplate.variables || []).map((item) => {
      const field = fillForm.querySelector(`[data-fill-name="${CSS.escape(item.name)}"]`);
      return [item.name, field?.value || ""];
    })
  );

  filledPreview.value = buildMergedText(fillTemplate, valuesByName);
}

function getLockedValuesByNameFromForm() {
  const lockedValues = {};
  const lockButtons = fillForm.querySelectorAll("button[data-fill-lock-name]");

  for (const lockButton of lockButtons) {
    if (lockButton.getAttribute("aria-pressed") !== "true") {
      continue;
    }

    const name = lockButton.getAttribute("data-fill-lock-name") || "";
    const field = fillForm.querySelector(`[data-fill-name="${CSS.escape(name)}"]`);

    if (!field) {
      continue;
    }

    lockedValues[name] = field.value || "";
  }

  return lockedValues;
}

function updateFillTemplateLockedValues() {
  if (!fillTemplate) {
    return;
  }

  fillTemplate.lockedValues = getLockedValuesByNameFromForm();

  if (fillTemplate.fromCurrentProject || fillTemplate.id === currentTemplateId) {
    templateLockedValues = { ...fillTemplate.lockedValues };
    persistDraft();
  }

  if (fillTemplate.id) {
    savedTemplates = savedTemplates.map((item) =>
      item.id === fillTemplate.id
        ? { ...item, lockedValues: { ...fillTemplate.lockedValues } }
        : item
    );
  }
}

async function persistFillTemplateLockedValues() {
  if (!fillTemplate?.id || !firebase.db || !authUser) {
    return;
  }

  try {
    await setDoc(
      doc(firebase.db, "templates", fillTemplate.id),
      {
        lockedValues: fillTemplate.lockedValues || {},
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch {
    // Lock persistence is optional convenience; ignore write failures.
  }
}

function handleFillFormChange(event) {
  const lockButton = event.target.closest("button[data-fill-lock-name]");

  if (!lockButton) {
    return;
  }

  const lockName = lockButton.getAttribute("data-fill-lock-name");

  if (!lockName || !fillTemplate) {
    return;
  }

  const field = fillForm.querySelector(`[data-fill-name="${CSS.escape(lockName)}"]`);

  if (!field) {
    return;
  }

  const currentlyLocked = lockButton.getAttribute("aria-pressed") === "true";
  const nextLocked = !currentlyLocked;

  if (nextLocked && !field.value) {
    const grouped = getGroupedVariables(fillTemplate.variables || []);
    const variable = grouped.find((item) => item.name === lockName);

    if (variable?.useCurrentDate) {
      field.value = getCurrentDateLabel();
    }
  }

  lockButton.setAttribute("aria-pressed", String(nextLocked));
  lockButton.textContent = nextLocked ? "Locked" : "Lock";
  lockButton.classList.toggle("is-locked", nextLocked);
  field.disabled = nextLocked;
  updateFillTemplateLockedValues();
  syncFilledPreview();
  persistFillTemplateLockedValues();
}

function openFillTemplate(template) {
  fillTemplate = template;
  fillTemplate.lockedValues = { ...(template.lockedValues || {}) };

  if (template.sourceDocxBase64) {
    sourceDocxBuffer = base64ToArrayBuffer(template.sourceDocxBase64);
  } else {
    sourceDocxBuffer = null;
  }

  fillTemplateBadge.textContent = template.templateName || "Template";
  viewerCard.classList.add("hidden");
  const grouped = getGroupedVariables(template.variables || []);

  fillForm.innerHTML = grouped
    .map((item) => {
      const lockedValue = fillTemplate.lockedValues[item.name];
      const isLocked = Object.prototype.hasOwnProperty.call(
        fillTemplate.lockedValues,
        item.name
      );
      const defaultValue =
        isLocked && typeof lockedValue === "string"
          ? lockedValue
          : item.useCurrentDate
            ? getCurrentDateLabel()
            : "";

      return `<div class="fill-field">
        <span>${escapeHtml(item.name)}${item.useCurrentDate ? " (current date available)" : ""}</span>
        <div class="fill-input-row">
          <input
            type="text"
            data-fill-name="${escapeAttribute(item.name)}"
            value="${escapeAttribute(defaultValue)}"
            placeholder="Enter a value"
            ${isLocked ? "disabled" : ""} />
          <button
            type="button"
            class="fill-lock-btn${isLocked ? " is-locked" : ""}"
            data-fill-lock-name="${escapeAttribute(item.name)}"
            aria-pressed="${isLocked ? "true" : "false"}">
            ${isLocked ? "Locked" : "Lock"}
          </button>
        </div>
      </div>`;
    })
    .join("");

  if (grouped.length === 0) {
    fillForm.innerHTML = '<p class="helper-text">This template has no variables to fill.</p>';
  }

  fillTemplateCard.classList.remove("hidden");
  syncFilledPreview();

  const expectedFileName = getTemplateSourceFileName(template);
  const hasOriginalDocx = Boolean(sourceDocxBuffer || template.sourceDocxBase64);
  if (!hasOriginalDocx) {
    const canAutoLinkFromCurrentUpload = Boolean(
      selectedFile && expectedFileName && selectedFile.name === expectedFileName
    );

    if (canAutoLinkFromCurrentUpload) {
      setFillDocxStatus(
        "good",
        `Original DOCX not linked yet. Current upload matches (${expectedFileName}) and will auto-link on download.`
      );
    } else {
      setFillDocxStatus(
        "warn",
        expectedFileName
          ? `Original DOCX is not linked. Click Download and select ${expectedFileName} once.`
          : "Original DOCX is not linked. Click Download and select the source DOCX once."
      );
    }

    setWarning("warn");
    warningBox.textContent =
      "Opened template, but original DOCX bytes were not found. Download will use simplified formatting unless you re-open and re-save from the original DOCX file.";
    return;
  }

  setFillDocxStatus(
    "good",
    expectedFileName
      ? `Linked source DOCX ready: ${expectedFileName}`
      : "Linked source DOCX ready for formatting-preserving download."
  );

  setWarning("good");
  warningBox.textContent = `Opened ${template.templateName || "template"} for filling.`;
}

function closeFillTemplate() {
  fillTemplate = null;
  fillTemplateCard.classList.add("hidden");
  fillForm.innerHTML = "";
  setFillDocxStatus("good", "");
  filledPreview.value = "";
}

function downloadBlob(fileName, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function sanitizeFileName(name) {
  return (name || "template")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-zA-Z0-9-_]/g, "")
    .toLowerCase();
}

function setFillDocxStatus(level, message) {
  fillDocxStatus.dataset.level = level;
  fillDocxStatus.textContent = message;
}

function getTemplateSourceFileName(template) {
  const label = (template?.sourceLabel || "").trim();

  if (!label.toLowerCase().startsWith("file:")) {
    return "";
  }

  return label.slice(5).trim();
}

function promptForDocxBufferFromUser() {
  return new Promise((resolve) => {
    const picker = document.createElement("input");
    picker.type = "file";
    picker.accept = ".docx";
    picker.style.position = "fixed";
    picker.style.left = "-9999px";
    document.body.appendChild(picker);

    picker.addEventListener(
      "change",
      async () => {
        const file = picker.files?.[0];

        if (!file) {
          picker.remove();
          resolve(null);
          return;
        }

        try {
          if (getExtension(file.name || "") !== "docx") {
            picker.remove();
            resolve(null);
            return;
          }

          const buffer = await file.arrayBuffer();
          picker.remove();
          resolve(buffer);
        } catch {
          picker.remove();
          resolve(null);
        }
      },
      { once: true }
    );

    picker.click();
  });
}

function normalizeDocTextForComparison(text) {
  return (text || "").replace(/\r\n/g, "\n").trimEnd();
}

function shouldUseListPrefixOffsets(sourceTextForOffsets, docXmlString) {
  const expected = normalizeDocTextForComparison(sourceTextForOffsets);

  if (!expected) {
    return false;
  }

  const withPrefixes = normalizeDocTextForComparison(
    extractTextFromDocXml(docXmlString, { includeListPrefixes: true })
  );

  if (withPrefixes === expected) {
    return true;
  }

  const withoutPrefixes = normalizeDocTextForComparison(
    extractTextFromDocXml(docXmlString, { includeListPrefixes: false })
  );

  if (withoutPrefixes === expected) {
    return false;
  }

  // Conservative fallback for older templates: avoid artificial list-prefix offsets.
  return false;
}

async function downloadUsingOriginalDocxBuffer(
  buffer,
  templateName,
  replacements,
  sourceTextForOffsets
) {
  const { default: JSZip } = await import(
    "https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm"
  );
  const zip = await JSZip.loadAsync(buffer);
  const docXmlFile = zip.file("word/document.xml");

  if (!docXmlFile) {
    throw new Error("Invalid DOCX package: missing word/document.xml.");
  }

  const docXmlString = await docXmlFile.async("string");
  const useListPrefixOffsets = shouldUseListPrefixOffsets(
    sourceTextForOffsets,
    docXmlString
  );
  const filledXml = substituteVariablesInDocXml(docXmlString, replacements, {
    includeListPrefixes: useListPrefixOffsets
  });
  zip.file("word/document.xml", filledXml);

  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  });

  downloadBlob(`${sanitizeFileName(templateName)}.docx`, blob);
}

async function downloadSimplifiedDocx(templateName, mergedText) {
  const docx = await import("https://cdn.jsdelivr.net/npm/docx@8.5.0/+esm");
  const blocks = (mergedText || "").split(/\n{2,}/);
  const paragraphs = blocks.length
    ? blocks.map(
        (block) =>
          new docx.Paragraph({
            children: block.split("\n").map(
              (line, index, lines) =>
                new docx.TextRun({
                  text: line,
                  break: index < lines.length - 1 ? 1 : 0
                })
            )
          })
      )
    : [new docx.Paragraph("")];

  const documentFile = new docx.Document({
    sections: [{ children: paragraphs }]
  });
  const blob = await docx.Packer.toBlob(documentFile);
  downloadBlob(`${sanitizeFileName(templateName)}.docx`, blob);
}

async function downloadFilledDocx() {
  if (!fillTemplate) {
    return;
  }

  updateFillTemplateLockedValues();
  persistFillTemplateLockedValues();

  const grouped = getGroupedVariables(fillTemplate.variables || []);
  const valuesByName = Object.fromEntries(
    grouped.map((item) => {
      const field = fillForm.querySelector(`[data-fill-name="${CSS.escape(item.name)}"]`);
      return [item.name, field?.value || ""];
    })
  );

  const replacements = (fillTemplate.variables || []).map((v) => ({
    start: v.start,
    end: v.end,
    value: valuesByName[v.name] ?? ""
  }));

  // Prefer format-preserving XML substitution when a buffer is available.
  let buffer = fillTemplate.sourceDocxBase64
    ? base64ToArrayBuffer(fillTemplate.sourceDocxBase64)
    : sourceDocxBuffer;

  if (!buffer) {
    const expectedFileName = getTemplateSourceFileName(fillTemplate);

    if (selectedFile && expectedFileName && selectedFile.name === expectedFileName) {
      try {
        const selectedBuffer = await selectedFile.arrayBuffer();
        buffer = selectedBuffer;
        sourceDocxBuffer = selectedBuffer;
        fillTemplate.sourceDocxBase64 = arrayBufferToBase64(selectedBuffer);
        setFillDocxStatus("good", `Linked source DOCX ready: ${expectedFileName}`);

        if (fillTemplate.id && firebase.db && authUser) {
          try {
            await setDoc(
              doc(firebase.db, "templates", fillTemplate.id),
              {
                sourceDocxBase64: fillTemplate.sourceDocxBase64,
                updatedAt: serverTimestamp()
              },
              { merge: true }
            );
          } catch {
            // Continue download even if byte backfill write fails.
          }
        }
      } catch {
        // Fall through to manual picker recovery
      }
    }
  }

  if (!buffer) {
    setWarning("warn");
    warningBox.textContent = "Select the original DOCX to preserve formatting for this template.";

    const selectedBuffer = await promptForDocxBufferFromUser();

    if (selectedBuffer) {
      buffer = selectedBuffer;
      sourceDocxBuffer = selectedBuffer;
      fillTemplate.sourceDocxBase64 = arrayBufferToBase64(selectedBuffer);
      const linkedFileName = getTemplateSourceFileName(fillTemplate) || "selected DOCX";
      setFillDocxStatus("good", `Linked source DOCX ready: ${linkedFileName}`);

      if (fillTemplate.id && firebase.db && authUser) {
        try {
          await setDoc(
            doc(firebase.db, "templates", fillTemplate.id),
            {
              sourceDocxBase64: fillTemplate.sourceDocxBase64,
              updatedAt: serverTimestamp()
            },
            { merge: true }
          );
        } catch {
          // Continue download even if byte backfill write fails.
        }
      }
    }
  }

  if (buffer) {
    try {
      await downloadUsingOriginalDocxBuffer(
        buffer,
        fillTemplate.templateName,
        replacements,
        fillTemplate.sourceText || sourceText || ""
      );
      setWarning("good");
      warningBox.textContent = "Downloaded DOCX with original formatting.";
      return;
    } catch (error) {
      setFillDocxStatus(
        "warn",
        "Linked DOCX could not be processed for full-fidelity replacement. Re-link and try again."
      );
      setWarning("error");
      warningBox.textContent =
        `Could not preserve DOCX formatting for this download: ${error.message || "unknown error"}`;
      return;
    }
  }

  const proceedWithSimplified = window.confirm(
    "Original DOCX bytes are unavailable for this template.\n\nTo preserve formatting, click Cancel and re-open/save from the original DOCX first.\n\nClick OK to download a simplified DOCX now."
  );

  if (!proceedWithSimplified) {
    setWarning("warn");
    warningBox.textContent =
      "Download cancelled to avoid formatting loss. Re-open and save from the original DOCX first.";
    return;
  }

  await downloadSimplifiedDocx(fillTemplate.templateName, filledPreview.value || "");
  setFillDocxStatus(
    "warn",
    "Downloaded simplified DOCX. Link the source DOCX to restore full-fidelity downloads."
  );
  setWarning("warn");
  warningBox.textContent =
    "Downloaded simplified DOCX. For full formatting fidelity, re-open and save from the original DOCX before downloading.";
}

function openSavedTemplate(templateId, mode) {
  const template = savedTemplates.find((item) => item.id === templateId);

  if (!template) {
    setWarning("error");
    warningBox.textContent = "Saved template could not be found.";
    return;
  }

  if (mode === "edit") {
    confirmProjectSwitch({
      mode: "viewer",
      text: template.sourceText || "",
      label: template.sourceLabel || template.templateName || "Saved Template",
      type: template.sourceType || "paste",
      options: {
        variables: template.variables || [],
        templateId: template.id,
        templateName: template.templateName || "",
        lockedValues: template.lockedValues || {},
        markClean: true,
        notice: `Loaded ${template.templateName || "saved template"} for editing.`,
        sourceDocxBase64: template.sourceDocxBase64 || null
      }
    });
    return;
  }

  confirmProjectSwitch({
    mode: "fill",
    template
  });
}

async function deleteSavedTemplate(templateId) {
  if (!firebase.db || !authUser) {
    setWarning("error");
    warningBox.textContent = "Sign in to delete saved templates.";
    return;
  }

  const template = savedTemplates.find((item) => item.id === templateId);

  if (!template) {
    setWarning("error");
    warningBox.textContent = "Saved template could not be found.";
    return;
  }

  const confirmed = window.confirm(
    `Delete \"${template.templateName || "Untitled Template"}\"? This cannot be undone.`
  );

  if (!confirmed) {
    return;
  }

  try {
    await deleteDoc(doc(firebase.db, "templates", templateId));

    if (currentTemplateId === templateId) {
      currentTemplateId = null;
      lastSavedProjectState = null;
    }

    if (fillTemplate?.id === templateId) {
      closeFillTemplate();
    }

    savedTemplates = savedTemplates.filter((item) => item.id !== templateId);
    renderSavedTemplates();
    setWarning("good");
    warningBox.textContent = "Template deleted.";
  } catch {
    setWarning("error");
    warningBox.textContent = "Failed to delete template. Please try again.";
  }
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
  const hasFile = Boolean(selectedFile);

  startWorkBtn.disabled = !hasFile;
  startHint.textContent = hasFile
    ? "Ready to open the template viewer."
    : "Select a DOCX file to continue.";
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

function escapeAttribute(text) {
  return escapeHtml(String(text))
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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
  const grouped = new Map();

  for (const item of sorted) {
    const existing = grouped.get(item.name);

    if (existing) {
      existing.count += 1;
      continue;
    }

    grouped.set(item.name, {
      name: item.name,
      count: 1,
      useCurrentDate: Boolean(item.useCurrentDate)
    });
  }

  variablesList.innerHTML = [...grouped.values()]
    .map((item) => {
      const details = [`Occurrences: ${item.count}`];

      if (item.useCurrentDate) {
        details.push("Uses current date");
      }

      return `<li class="variable-row"><strong>&lt;${escapeHtml(
        item.name
      )}&gt;</strong><span>${details.join(" | ")}</span></li>`;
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

function removeVariableByName(name) {
  const removedCount = variables.filter((item) => item.name === name).length;

  if (removedCount === 0) {
    return;
  }

  variables = variables.filter((item) => item.name !== name);
  useCurrentTemplateBtn.classList.toggle("hidden", variables.length === 0);
  renderViewer();
  renderVariablesList();
  setWarning("good");
  warningBox.textContent =
    removedCount === 1
      ? `Removed <${name}>.`
      : `Removed <${name}> from ${removedCount} occurrences.`;
}

function normalizeVariableName(name) {
  return name.trim().replace(/\s+/g, "_");
}

function hasVariableName(name) {
  return variables.some((item) => item.name.toLowerCase() === name.toLowerCase());
}

function shouldOfferCurrentDateByName(name) {
  return name.trim().toLowerCase() === "date";
}

function findExactTextOccurrences(text) {
  const matches = [];
  let searchFrom = 0;

  while (searchFrom < sourceText.length) {
    const start = sourceText.indexOf(text, searchFrom);

    if (start === -1) {
      break;
    }

    matches.push({ start, end: start + text.length });
    searchFrom = start + text.length;
  }

  return matches;
}

function addVariableOccurrences(ranges, options) {
  const groupId = crypto.randomUUID();

  for (const range of ranges) {
    variables.push({
      id: crypto.randomUUID(),
      groupId,
      name: options.name,
      start: range.start,
      end: range.end,
      useCurrentDate: options.useCurrentDate
    });
  }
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

  const cleanName = normalizeVariableName(variableName);

  // --- Merge into existing variable ---
  if (hasVariableName(cleanName)) {
    const existing = variables.find(
      (v) => v.name.toLowerCase() === cleanName.toLowerCase()
    );
    const shouldMerge = window.confirm(
      `The variable <${cleanName}> already exists.\n\nAdd "${selectedText}" as another occurrence of <${cleanName}>? In the filled document, "${selectedText}" will be replaced by whatever value you enter for <${cleanName}>.`
    );

    if (!shouldMerge) {
      clearSelection();
      return;
    }

    variables.push({
      id: crypto.randomUUID(),
      groupId: existing?.groupId || crypto.randomUUID(),
      name: cleanName,
      start,
      end,
      useCurrentDate: existing?.useCurrentDate || false
    });

    useCurrentTemplateBtn.classList.remove("hidden");
    renderViewer();
    renderVariablesList();
    setWarning("good");
    warningBox.textContent = `Added "${selectedText}" as another occurrence of <${cleanName}>.`;
    clearSelection();
    return;
  }

  // --- New variable ---
  const exactMatches = findExactTextOccurrences(selectedText);
  const occurrenceCount = exactMatches.length;
  const shouldReplaceAll =
    occurrenceCount > 1 &&
    window.confirm(
      `This exact text appears ${occurrenceCount} times. Replace all exact instances with <${cleanName}>?`
    );
  const useCurrentDate =
    shouldOfferCurrentDateByName(cleanName) &&
    window.confirm("Variable name is <date>. Always use the current date for this variable?");

  const targetRanges = shouldReplaceAll ? exactMatches : [{ start, end }];
  const availableRanges = targetRanges.filter((range) => {
    if (range.start === start && range.end === end) {
      return true;
    }

    return getOverlappingVariables(range.start, range.end).length === 0;
  });

  addVariableOccurrences(availableRanges, {
    name: cleanName,
    useCurrentDate
  });

  useCurrentTemplateBtn.classList.remove("hidden");

  renderViewer();
  renderVariablesList();
  setWarning("good");

  if (shouldReplaceAll) {
    const skippedCount = targetRanges.length - availableRanges.length;
    warningBox.textContent =
      skippedCount > 0
        ? `Created <${cleanName}> for ${availableRanges.length} exact matches. ${skippedCount} matching occurrence(s) were skipped because they overlap existing variables.`
        : `Created <${cleanName}> for all ${availableRanges.length} exact matches.`;
  } else if (useCurrentDate) {
    warningBox.textContent = `Created <${cleanName}>. This variable will always use the current date.`;
  } else {
    warningBox.textContent = `Created <${cleanName}>.`;
  }

  clearSelection();
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 8192;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary);
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes.buffer;
}

// Extract plain text from word/document.xml, paragraphs separated by \n.
// Walk order must exactly match substituteVariablesInDocXml so offsets line up.
function extractTextFromDocXml(xmlString, options = {}) {
  const includeListPrefixes = options.includeListPrefixes ?? true;
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlString, "application/xml");
  const nsW = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const body = xmlDoc.getElementsByTagNameNS(nsW, "body")[0];

  if (!body) {
    return "";
  }

  const parts = [];
  const listCounters = new Map();

  function getAttributeValue(element, localName) {
    return (
      element?.getAttributeNS(nsW, localName) ||
      element?.getAttribute(`w:${localName}`) ||
      ""
    );
  }

  function getParagraphPrefix(paraEl) {
    const pPr = [...paraEl.childNodes].find(
      (child) => child.nodeType === Node.ELEMENT_NODE && child.localName === "pPr"
    );

    if (!pPr) {
      return "";
    }

    const numPr = [...pPr.childNodes].find(
      (child) => child.nodeType === Node.ELEMENT_NODE && child.localName === "numPr"
    );

    if (!numPr) {
      return "";
    }

    const numIdEl = [...numPr.childNodes].find(
      (child) => child.nodeType === Node.ELEMENT_NODE && child.localName === "numId"
    );
    const ilvlEl = [...numPr.childNodes].find(
      (child) => child.nodeType === Node.ELEMENT_NODE && child.localName === "ilvl"
    );
    const numId = getAttributeValue(numIdEl, "val") || "0";
    const ilvl = Number(getAttributeValue(ilvlEl, "val") || "0");

    if (Number.isNaN(ilvl)) {
      return "";
    }

    const key = `${numId}:${ilvl}`;
    const next = (listCounters.get(key) || 0) + 1;
    listCounters.set(key, next);

    return `${"  ".repeat(Math.max(0, ilvl))}${next}. `;
  }

  function getRunText(runEl) {
    let text = "";

    for (const child of runEl.childNodes) {
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }

      const ln = child.localName;

      if (ln === "t") {
        text += child.textContent;
      } else if (ln === "br") {
        text += "\n";
      } else if (ln === "tab") {
        text += "\t";
      }
    }

    return text;
  }

  function walkParagraph(paraEl) {
    let text = includeListPrefixes ? getParagraphPrefix(paraEl) : "";

    for (const child of paraEl.childNodes) {
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }

      const ln = child.localName;

      if (ln === "r") {
        text += getRunText(child);
      } else if (ln === "hyperlink" || ln === "ins") {
        for (const hChild of child.childNodes) {
          if (hChild.nodeType === Node.ELEMENT_NODE && hChild.localName === "r") {
            text += getRunText(hChild);
          }
        }
      }
    }

    parts.push(text);
  }

  function walkBlock(el) {
    for (const child of el.childNodes) {
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }

      const ln = child.localName;

      if (ln === "p") {
        walkParagraph(child);
      } else if (ln === "tbl") {
        const rows = child.getElementsByTagNameNS(nsW, "tr");

        for (const row of rows) {
          const cells = row.getElementsByTagNameNS(nsW, "tc");

          for (const cell of cells) {
            walkBlock(cell);
          }
        }
      } else if (ln === "sdt") {
        const sdtContent = child.getElementsByTagNameNS(nsW, "sdtContent")[0];

        if (sdtContent) {
          walkBlock(sdtContent);
        }
      }
    }
  }

  walkBlock(body);

  return parts.join("\n").replace(/\n+$/, "");
}

// Substitute filled values into word/document.xml XML string.
// replacements: [{start, end, value}] using the same character offsets as extractTextFromDocXml.
function substituteVariablesInDocXml(xmlString, replacements, options = {}) {
  const includeListPrefixes = options.includeListPrefixes ?? true;
  if (!replacements.length) {
    return xmlString;
  }

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlString, "application/xml");
  const nsW = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const body = xmlDoc.getElementsByTagNameNS(nsW, "body")[0];

  if (!body) {
    return xmlString;
  }

  // Collect all <w:t> nodes with their absolute character positions.
  // Walk order must exactly match extractTextFromDocXml.
  const tNodes = [];
  const listCounters = new Map();
  let offset = 0;

  function getAttributeValue(element, localName) {
    return (
      element?.getAttributeNS(nsW, localName) ||
      element?.getAttribute(`w:${localName}`) ||
      ""
    );
  }

  function getParagraphPrefix(paraEl) {
    const pPr = [...paraEl.childNodes].find(
      (child) => child.nodeType === Node.ELEMENT_NODE && child.localName === "pPr"
    );

    if (!pPr) {
      return "";
    }

    const numPr = [...pPr.childNodes].find(
      (child) => child.nodeType === Node.ELEMENT_NODE && child.localName === "numPr"
    );

    if (!numPr) {
      return "";
    }

    const numIdEl = [...numPr.childNodes].find(
      (child) => child.nodeType === Node.ELEMENT_NODE && child.localName === "numId"
    );
    const ilvlEl = [...numPr.childNodes].find(
      (child) => child.nodeType === Node.ELEMENT_NODE && child.localName === "ilvl"
    );
    const numId = getAttributeValue(numIdEl, "val") || "0";
    const ilvl = Number(getAttributeValue(ilvlEl, "val") || "0");

    if (Number.isNaN(ilvl)) {
      return "";
    }

    const key = `${numId}:${ilvl}`;
    const next = (listCounters.get(key) || 0) + 1;
    listCounters.set(key, next);

    return `${"  ".repeat(Math.max(0, ilvl))}${next}. `;
  }

  function collectRun(runEl) {
    for (const child of runEl.childNodes) {
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }

      const ln = child.localName;

      if (ln === "t") {
        const len = child.textContent.length;
        tNodes.push({ el: child, start: offset, end: offset + len });
        offset += len;
      } else if (ln === "br" || ln === "tab") {
        offset += 1;
      }
    }
  }

  function collectParagraph(paraEl) {
    if (includeListPrefixes) {
      offset += getParagraphPrefix(paraEl).length;
    }

    for (const child of paraEl.childNodes) {
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }

      const ln = child.localName;

      if (ln === "r") {
        collectRun(child);
      } else if (ln === "hyperlink" || ln === "ins") {
        for (const hChild of child.childNodes) {
          if (hChild.nodeType === Node.ELEMENT_NODE && hChild.localName === "r") {
            collectRun(hChild);
          }
        }
      }
    }

    offset += 1; // paragraph newline separator
  }

  function collectBlock(el) {
    for (const child of el.childNodes) {
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }

      const ln = child.localName;

      if (ln === "p") {
        collectParagraph(child);
      } else if (ln === "tbl") {
        const rows = child.getElementsByTagNameNS(nsW, "tr");

        for (const row of rows) {
          const cells = row.getElementsByTagNameNS(nsW, "tc");

          for (const cell of cells) {
            collectBlock(cell);
          }
        }
      } else if (ln === "sdt") {
        const sdtContent = child.getElementsByTagNameNS(nsW, "sdtContent")[0];

        if (sdtContent) {
          collectBlock(sdtContent);
        }
      }
    }
  }

  collectBlock(body);

  // Apply replacements in descending order so earlier offsets remain valid.
  const sorted = [...replacements].sort((a, b) => b.start - a.start);

  for (const repl of sorted) {
    const { start, end, value } = repl;
    const overlapping = tNodes.filter((tn) => tn.start < end && tn.end > start);

    if (!overlapping.length) {
      continue;
    }

    const first = overlapping[0];
    const last = overlapping[overlapping.length - 1];

    // Text to keep before the variable in the first node
    const prefix = first.el.textContent.slice(0, Math.max(0, start - first.start));
    // Text to keep after the variable in the last node
    const suffix = last.el.textContent.slice(Math.max(0, end - last.start));

    const newFirstText = prefix + value;
    first.el.textContent = newFirstText;

    if (newFirstText.startsWith(" ") || newFirstText.endsWith(" ")) {
      first.el.setAttributeNS(
        "http://www.w3.org/XML/1998/namespace",
        "xml:space",
        "preserve"
      );
    }

    // Clear intermediate nodes when the variable spanned multiple w:t elements
    for (let i = 1; i < overlapping.length - 1; i++) {
      overlapping[i].el.textContent = "";
    }

    if (overlapping.length > 1) {
      last.el.textContent = suffix;

      if (suffix.startsWith(" ") || suffix.endsWith(" ")) {
        last.el.setAttributeNS(
          "http://www.w3.org/XML/1998/namespace",
          "xml:space",
          "preserve"
        );
      }
    }
  }

  return new XMLSerializer().serializeToString(xmlDoc);
}

async function extractTextFromFile(file) {
  const extension = getExtension(file.name);

  if (extension !== "docx") {
    throw new Error("Unsupported file type. Please upload a DOCX file.");
  }

  try {
    const buffer = await file.arrayBuffer();
    const { default: JSZip } = await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm");
    const zip = await JSZip.loadAsync(buffer);
    const docXmlFile = zip.file("word/document.xml");

    if (!docXmlFile) {
      throw new Error("Invalid DOCX file: missing document.xml.");
    }

    const docXmlString = await docXmlFile.async("string");
    const text = extractTextFromDocXml(docXmlString);
    sourceDocxBuffer = buffer;
    return text;
  } catch (error) {
    throw new Error(error.message || "DOCX preview failed. Please try a different DOCX file.");
  }
}

function openViewer(text, label, type, options = {}) {
  sourceText = text;
  variables = options.variables ? [...options.variables] : [];
  templateLockedValues = { ...(options.lockedValues || {}) };
  sourceType = type;
  sourceLabel = label;
  currentTemplateId = options.templateId || null;

  if (options.sourceDocxBase64) {
    sourceDocxBuffer = base64ToArrayBuffer(options.sourceDocxBase64);
  } else {
    sourceDocxBuffer = null;
  }

  sourceBadge.textContent = label;
  templateNameInput.value = options.templateName || "";
  viewerCard.classList.remove("hidden");
  useCurrentTemplateBtn.classList.toggle("hidden", variables.length === 0);
  closeFillTemplate();
  lastSavedProjectState = options.markClean ? serializeProjectState() : null;

  renderViewer();
  renderVariablesList();
  setWarning("good");
  warningBox.textContent =
    options.notice ||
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

function handleVariableContextMenu(event) {
  const variableToken = event.target.closest(".variable-token");

  if (!variableToken) {
    return;
  }

  event.preventDefault();

  const variableId = variableToken.getAttribute("data-id");
  const variable = variables.find((item) => item.id === variableId);

  if (!variable) {
    return;
  }

  const occurrenceCount = variables.filter((item) => item.name === variable.name).length;
  const shouldRemove = window.confirm(
    occurrenceCount > 1
      ? `Remove <${variable.name}> and restore all ${occurrenceCount} occurrences?`
      : `Remove <${variable.name}> and restore the original text?`
  );

  if (!shouldRemove) {
    return;
  }

  removeVariableByName(variable.name);
  clearSelection();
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
    return false;
  }

  if (!firebase.auth || !firebase.db) {
    setWarning("error");
    warningBox.textContent =
      "Firebase is not configured yet. Add config values to src/config.js before saving templates.";
    return false;
  }

  if (!authUser) {
    pendingSaveAfterAuth = true;
    persistDraft();
    openAuthModal();
    return false;
  }

  saveTemplateBtn.disabled = true;
  saveHint.textContent = "Saving template...";

  try {
    await ensureUserProfile(authUser);
    updateAccountUi();

    const templateCount = await getUserTemplateCount(authUser.uid);
    const planLimit = membershipPlan === "pro" ? PRO_TEMPLATE_LIMIT : 1;

    if (!currentTemplateId && templateCount >= planLimit) {
      if (membershipPlan === "free") {
        upgradeModal.classList.remove("hidden");
      } else {
        setWarning("warn");
        warningBox.textContent =
          "You reached the current reasonable template cap. Contact support for higher limits.";
      }
      saveHint.textContent = "Template not saved due to plan limits.";
      return false;
    }

    const templateName =
      templateNameInput.value.trim() ||
      `Template ${new Date().toISOString().slice(0, 10)}`;

    if (currentTemplateId) {
      await setDoc(
        doc(firebase.db, "templates", currentTemplateId),
        {
          ownerUid: authUser.uid,
          templateName,
          sourceType,
          sourceLabel,
          sourceText,
          variables,
          lockedValues: templateLockedValues,
          sourceDocxBase64: sourceDocxBuffer ? arrayBufferToBase64(sourceDocxBuffer) : null,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
    } else {
      const newTemplate = await addDoc(collection(firebase.db, "templates"), {
        ownerUid: authUser.uid,
        templateName,
        sourceType,
        sourceLabel,
        sourceText,
        variables,
        lockedValues: templateLockedValues,
        sourceDocxBase64: sourceDocxBuffer ? arrayBufferToBase64(sourceDocxBuffer) : null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      currentTemplateId = newTemplate.id;
    }

    pendingSaveAfterAuth = false;
    lastSavedProjectState = serializeProjectState();
    setWarning("good");
    warningBox.textContent = "Template saved successfully.";
    saveHint.textContent = "Template saved.";
    localStorage.removeItem(DRAFT_STORAGE_KEY);
    await loadSavedTemplates();
    return true;
  } catch {
    setWarning("error");
    warningBox.textContent =
      "Failed to save template. Check Firestore rules and account connectivity.";
    saveHint.textContent = "Save failed.";
    return false;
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
  setWarning(extension);
  setStartState();
});

startWorkBtn.addEventListener("click", async () => {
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

    await confirmProjectSwitch({
      mode: "viewer",
      text: extracted,
      label: `File: ${selectedFile.name}`,
      type: getExtension(selectedFile.name),
      options: {}
    });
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
viewerSurface.addEventListener("contextmenu", handleVariableContextMenu);
fillForm.addEventListener("input", syncFilledPreview);
fillForm.addEventListener("click", handleFillFormChange);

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
useCurrentTemplateBtn.addEventListener("click", () => {
  if (!sourceText || variables.length === 0) {
    return;
  }

  pendingProjectOpen = { mode: "fill-current" };

  saveTemplate().then((saved) => {
    if (saved && pendingProjectOpen) {
      executePendingProjectOpen();
      return;
    }

    if (!saved && !pendingSaveAfterAuth) {
      pendingProjectOpen = null;
    }
  });
});
refreshTemplatesBtn.addEventListener("click", loadSavedTemplates);
savedTemplatesList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-template-id]");

  if (!button) {
    return;
  }

  const templateId = button.getAttribute("data-template-id");
  const action = button.getAttribute("data-template-action");

  if (action === "delete") {
    deleteSavedTemplate(templateId);
    return;
  }

  openSavedTemplate(templateId, action);
});
downloadDocxBtn.addEventListener("click", downloadFilledDocx);
closeFillTemplateBtn.addEventListener("click", closeFillTemplate);
restoreDraftBtn.addEventListener("click", () => {
  if (!pendingRestoreDraft) {
    return;
  }

  const draft = pendingRestoreDraft;
  clearPendingDraftPrompt();

  if (draft.sourceDocxBase64) {
    sourceDocxBuffer = base64ToArrayBuffer(draft.sourceDocxBase64);
  }

  openViewer(
    draft.sourceText,
    draft.sourceLabel || "Recovered Draft",
    draft.sourceType || "paste",
    {
      variables: Array.isArray(draft.variables) ? draft.variables : [],
      templateId: draft.currentTemplateId || null,
      templateName: draft.templateName || "",
      lockedValues: draft.templateLockedValues || {},
      notice: "Restored unsaved project from your last session."
    }
  );
  lastSavedProjectState = draft.lastSavedProjectState || null;
});
discardDraftBtn.addEventListener("click", () => {
  localStorage.removeItem(DRAFT_STORAGE_KEY);
  clearPendingDraftPrompt();
});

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

closeAuthModalBtn.addEventListener("click", () => {
  pendingSaveAfterAuth = false;
  pendingProjectOpen = null;
  closeAuthModal();
});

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
      const saved = await saveTemplate();

      if (saved && pendingProjectOpen) {
        executePendingProjectOpen();
      }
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
      await loadSavedTemplates();
    } else {
      membershipPlan = "guest";
      savedTemplates = [];
      renderSavedTemplates();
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

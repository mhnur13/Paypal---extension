const fileInput = document.getElementById("fileInput");
const emailsArea = document.getElementById("emailsArea");
const copyEmailsBtn = document.getElementById("copyEmailsBtn");
const clearEmailsBtn = document.getElementById("clearEmailsBtn");
const undoEmailsBtn = document.getElementById("undoEmailsBtn");
const startIndexInput = document.getElementById("startIndexInput");
const batchSizeInput = document.getElementById("batchSizeInput");
const delayInput = document.getElementById("delayInput");
const startBtn = document.getElementById("startBtn");
const pauseBtn = document.getElementById("pauseBtn");
const resetBtn = document.getElementById("resetBtn");
const statusBox = document.getElementById("statusBox");

const zoomOutBtn = document.getElementById("zoomOutBtn");
const zoomInBtn = document.getElementById("zoomInBtn");
const zoomLabel = document.getElementById("zoomLabel");

const totalCountEl = document.getElementById("totalCount");
const doneCountEl = document.getElementById("doneCount");
const deletedCountEl = document.getElementById("deletedCount");
const leftCountEl = document.getElementById("leftCount");

const MIN_ZOOM = 40;
const MAX_ZOOM = 140;
const ZOOM_STEP = 10;

function applyPanelZoom(percent) {
  const clamped = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, Number(percent) || 100),
  );
  document.documentElement.style.zoom = `${clamped}%`;
  document.body.classList.toggle("compact-zoom", clamped <= 75);
  if (zoomLabel) {
    zoomLabel.textContent = `${clamped}%`;
  }
  return clamped;
}

async function setAndSaveZoom(percent) {
  const clamped = applyPanelZoom(percent);
  await chrome.storage.local.set({ panelZoom: clamped });
}

if (zoomOutBtn && zoomInBtn && zoomLabel) {
  zoomOutBtn.addEventListener("click", async () => {
    const { panelZoom } = await chrome.storage.local.get(["panelZoom"]);
    await setAndSaveZoom((Number(panelZoom) || 100) - ZOOM_STEP);
  });

  zoomInBtn.addEventListener("click", async () => {
    const { panelZoom } = await chrome.storage.local.get(["panelZoom"]);
    await setAndSaveZoom((Number(panelZoom) || 100) + ZOOM_STEP);
  });

  zoomLabel.addEventListener("click", async () => {
    await setAndSaveZoom(100);
  });

  window.addEventListener(
    "wheel",
    async (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const { panelZoom } = await chrome.storage.local.get(["panelZoom"]);
      const current = Number(panelZoom) || 100;
      await setAndSaveZoom(
        e.deltaY < 0 ? current + ZOOM_STEP : current - ZOOM_STEP,
      );
    },
    { passive: false },
  );

  chrome.storage.local.get(["panelZoom"], ({ panelZoom }) => {
    applyPanelZoom(panelZoom || 100);
  });
}

if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {});
}

function parseEmails(text) {
  return (text || "")
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

function updateUndoState(backup) {
  const hasBackup = Boolean(backup && typeof backup.rawText === "string");
  undoEmailsBtn.disabled = !hasBackup;
}

function updateCountdownUI(data) {
  const remainingEmails = Array.isArray(data.emails)
    ? data.emails
    : parseEmails(emailsArea.value);
  const removedEmails = Array.isArray(data.removedEmails)
    ? data.removedEmails
    : [];
  const deletedCount = removedEmails.length;
  const remaining = remainingEmails.length;
  const uploadedTotal =
    typeof data.uploadedTotal === "number"
      ? Math.max(data.uploadedTotal, remaining + deletedCount)
      : remaining + deletedCount;

  const doneCount = Math.max(Number(data.sentCount) || 0, deletedCount);

  totalCountEl.textContent = String(uploadedTotal);
  doneCountEl.textContent = String(doneCount);
  deletedCountEl.textContent = String(deletedCount);
  leftCountEl.textContent = String(remaining);
  updateUndoState(data.backupEmails);

  const stateText = data.isRunning ? "Running" : "Stopped";
  const logText = data.lastLog || "Idle";
  statusBox.textContent = `${stateText} | Deleted: ${deletedCount} | Left: ${remaining} — ${logText}`;
}

async function loadSavedState() {
  const data = await chrome.storage.local.get([
    "emails",
    "rawText",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "batchSize",
    "delayMs",
    "isRunning",
    "lastLog",
  ]);

  if (typeof data.rawText === "string") {
    emailsArea.value = data.rawText;
  } else if (Array.isArray(data.emails)) {
    emailsArea.value = data.emails.join("\n");
  }

  if (typeof data.currentIndex === "number") {
    startIndexInput.value = String(data.currentIndex);
  }
  if (typeof data.batchSize === "number") {
    batchSizeInput.value = String(data.batchSize);
  }
  if (typeof data.delayMs === "number") {
    delayInput.value = String(data.delayMs);
  }

  updateCountdownUI(data);
}

let copyResetTimer = null;

async function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }

  const prevStart = emailsArea.selectionStart;
  const prevEnd = emailsArea.selectionEnd;
  emailsArea.focus();
  emailsArea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  emailsArea.setSelectionRange(prevStart, prevEnd);
  return ok;
}

if (copyEmailsBtn) {
  copyEmailsBtn.addEventListener("click", async () => {
    const parsed = parseEmails(emailsArea.value);
    const textToCopy =
      parsed.length > 0 ? parsed.join("\n") : emailsArea.value.trim();

    if (!textToCopy) {
      statusBox.textContent = "কপি করার মতো কোনো ইমেইল নেই।";
      return;
    }

    const copied = await copyTextToClipboard(textToCopy);
    if (!copied) {
      statusBox.textContent = "ক্লিপবোর্ডে কপি করা যায়নি।";
      return;
    }

    const count =
      parsed.length > 0 ? parsed.length : textToCopy.split(/\r?\n/).length;
    copyEmailsBtn.textContent = "Copied!";
    statusBox.textContent = `Copied ${count} emails to clipboard.`;

    clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      copyEmailsBtn.textContent = "Copy Emails";
    }, 1500);
  });
}

clearEmailsBtn.addEventListener("click", async () => {
  const current = await chrome.storage.local.get([
    "rawText",
    "emails",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "currentIndex",
    "batchSentCount",
  ]);

  const currentText = emailsArea.value;
  const currentEmails = Array.isArray(current.emails)
    ? current.emails
    : parseEmails(currentText);
  const currentRemoved = Array.isArray(current.removedEmails)
    ? current.removedEmails
    : [];

  if (!currentText.trim() && currentEmails.length === 0) {
    statusBox.textContent = "মুছে ফেলার মতো কোনো ইমেইল নেই।";
    return;
  }

  const backupEmails = {
    rawText:
      typeof current.rawText === "string" ? current.rawText : currentText,
    emails: currentEmails,
    removedEmails: currentRemoved,
    uploadedTotal:
      typeof current.uploadedTotal === "number"
        ? current.uploadedTotal
        : currentEmails.length + currentRemoved.length,
    sentCount: Number(current.sentCount) || 0,
    currentIndex: Number(current.currentIndex) || 0,
    batchSentCount: Number(current.batchSentCount) || 0,
  };

  emailsArea.value = "";
  fileInput.value = "";
  startIndexInput.value = "0";

  await chrome.storage.local.set({
    backupEmails,
    rawText: "",
    emails: [],
    removedEmails: [],
    uploadedTotal: 0,
    sentCount: 0,
    currentIndex: 0,
    batchSentCount: 0,
    isRunning: false,
    pendingRelogin: false,
    pausedByUser: true,
    lastLog: `Cleared ${currentEmails.length} emails (Undo available)`,
  });

  const updated = await chrome.storage.local.get([
    "emails",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "isRunning",
    "lastLog",
  ]);
  updateCountdownUI(updated);
});

undoEmailsBtn.addEventListener("click", async () => {
  const data = await chrome.storage.local.get(["backupEmails"]);
  const backup = data.backupEmails;
  if (!backup || typeof backup.rawText !== "string") {
    statusBox.textContent = "Undo করার মতো কোনো ব্যাকআপ নেই।";
    return;
  }

  const restoredEmails = Array.isArray(backup.emails)
    ? backup.emails
    : parseEmails(backup.rawText);
  const restoredRemoved = Array.isArray(backup.removedEmails)
    ? backup.removedEmails
    : [];
  const restoredIndex = Number(backup.currentIndex) || 0;

  emailsArea.value = backup.rawText;
  startIndexInput.value = String(restoredIndex);

  await chrome.storage.local.set({
    rawText: backup.rawText,
    emails: restoredEmails,
    removedEmails: restoredRemoved,
    uploadedTotal:
      typeof backup.uploadedTotal === "number"
        ? backup.uploadedTotal
        : restoredEmails.length + restoredRemoved.length,
    sentCount: Number(backup.sentCount) || restoredRemoved.length,
    currentIndex: restoredIndex,
    batchSentCount: Number(backup.batchSentCount) || 0,
    backupEmails: null,
    isRunning: false,
    pausedByUser: true,
    lastLog: `Restored ${restoredEmails.length} emails`,
  });

  const updated = await chrome.storage.local.get([
    "emails",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "isRunning",
    "lastLog",
  ]);
  updateCountdownUI(updated);
});

fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith(".txt") && !lowerName.endsWith(".csv")) {
    statusBox.textContent =
      "শুধু .txt অথবা .csv ফাইল আপলোড করুন (.xlsx সাপোর্ট করে না)।";
    fileInput.value = "";
    return;
  }

  const prev = await chrome.storage.local.get([
    "rawText",
    "emails",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "currentIndex",
    "batchSentCount",
  ]);

  const text = await file.text();
  emailsArea.value = text;
  const emails = parseEmails(text);

  const nextStorage = {
    rawText: text,
    emails,
    removedEmails: [],
    uploadedTotal: emails.length,
    sentCount: 0,
    currentIndex: 0,
    batchSentCount: 0,
    pausedByUser: false,
    lastLog: `Loaded ${emails.length} emails from ${file.name}`,
  };

  if (typeof prev.rawText === "string" && prev.rawText.trim()) {
    const prevRemoved = Array.isArray(prev.removedEmails)
      ? prev.removedEmails
      : [];
    nextStorage.backupEmails = {
      rawText: prev.rawText,
      emails: Array.isArray(prev.emails)
        ? prev.emails
        : parseEmails(prev.rawText),
      removedEmails: prevRemoved,
      uploadedTotal:
        typeof prev.uploadedTotal === "number"
          ? prev.uploadedTotal
          : (prev.emails?.length || 0) + prevRemoved.length,
      sentCount: Number(prev.sentCount) || 0,
      currentIndex: Number(prev.currentIndex) || 0,
      batchSentCount: Number(prev.batchSentCount) || 0,
    };
  }

  await chrome.storage.local.set(nextStorage);

  startIndexInput.value = "0";
  const updated = await chrome.storage.local.get([
    "emails",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "isRunning",
    "lastLog",
  ]);
  updateCountdownUI(updated);
});

emailsArea.addEventListener("input", async () => {
  const text = emailsArea.value;
  const emails = parseEmails(text);
  const cur = await chrome.storage.local.get([
    "removedEmails",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "isRunning",
    "lastLog",
  ]);
  const removedCount = Array.isArray(cur.removedEmails)
    ? cur.removedEmails.length
    : 0;
  const uploadedTotal = emails.length + removedCount;
  await chrome.storage.local.set({ rawText: text, emails, uploadedTotal });
  updateCountdownUI({ ...cur, emails, uploadedTotal });
});

async function getActivePayPalTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return (
    tabs.find((t) => t.id && (t.url || "").includes("paypal.com")) || tabs[0]
  );
}

startBtn.addEventListener("click", async () => {
  const text = emailsArea.value;
  const emails = parseEmails(text);
  if (emails.length === 0) {
    statusBox.textContent = "কোনো বৈধ ইমেইল পাওয়া যায়নি। লিস্ট চেক করুন।";
    return;
  }

  const prev = await chrome.storage.local.get([
    "removedEmails",
    "uploadedTotal",
    "sentCount",
  ]);
  const removedEmails = Array.isArray(prev.removedEmails)
    ? prev.removedEmails
    : [];
  const startIdx = Math.max(
    0,
    Math.min(Number(startIndexInput.value) || 0, emails.length - 1),
  );
  const batchSize = Math.max(1, Number(batchSizeInput.value) || 4);
  const delayMs = Math.max(200, Number(delayInput.value) || 1200);

  await chrome.storage.local.set({
    rawText: text,
    emails,
    removedEmails,
    uploadedTotal:
      typeof prev.uploadedTotal === "number"
        ? Math.max(prev.uploadedTotal, emails.length + removedEmails.length)
        : emails.length + removedEmails.length,
    sentCount: Number(prev.sentCount) || removedEmails.length,
    currentIndex: startIdx,
    batchSize,
    batchSentCount: 0,
    delayMs,
    pendingRelogin: false,
    pausedByUser: false,
    isRunning: true,
    lastLog: `Starting from #${startIdx + 1}...`,
  });

  const tab = await getActivePayPalTab();
  if (!tab?.id) {
    statusBox.textContent = "PayPal ট্যাব খুঁজে পাওয়া যায়নি।";
    return;
  }

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content.js"],
  });

  chrome.tabs.sendMessage(tab.id, { type: "RUN_INVITE_LOOP" }, () => {
    void chrome.runtime.lastError;
  });

  const updated = await chrome.storage.local.get([
    "emails",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "isRunning",
    "lastLog",
  ]);
  updateCountdownUI(updated);
});

pauseBtn.addEventListener("click", async () => {
  await chrome.storage.local.set({
    isRunning: false,
    pendingRelogin: false,
    pausedByUser: true,
    lastLog: "Paused by user",
  });
  const updated = await chrome.storage.local.get([
    "emails",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "isRunning",
    "lastLog",
  ]);
  updateCountdownUI(updated);
});

resetBtn.addEventListener("click", async () => {
  startIndexInput.value = "0";
  await chrome.storage.local.set({
    isRunning: false,
    pendingRelogin: false,
    pausedByUser: false,
    currentIndex: 0,
    batchSentCount: 0,
    lastLog: "Reset to index 0",
  });
  const updated = await chrome.storage.local.get([
    "emails",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "isRunning",
    "lastLog",
  ]);
  updateCountdownUI(updated);
});

chrome.storage.onChanged.addListener(async () => {
  const data = await chrome.storage.local.get([
    "emails",
    "rawText",
    "removedEmails",
    "uploadedTotal",
    "sentCount",
    "backupEmails",
    "currentIndex",
    "isRunning",
    "lastLog",
  ]);
  if (typeof data.rawText === "string" && emailsArea.value !== data.rawText) {
    emailsArea.value = data.rawText;
  }
  if (typeof data.currentIndex === "number" && !data.isRunning) {
    startIndexInput.value = String(data.currentIndex);
  }
  updateCountdownUI(data);
});

loadSavedState();

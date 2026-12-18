const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const USERS_PAGE_URL = "https://www.paypal.com/businessmanage/users/";
const ERROR_RELOAD_KEY = "paypal_inviter_err_reload_v1";
const ERROR_RELOAD_MAX = 3;
const ERROR_RELOAD_COOLDOWN_MS = 6000;

function setNativeInputValue(el, value) {
  el.focus();
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  )?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function findElementByText(texts) {
  const els = Array.from(
    document.querySelectorAll(
      "a, button, [role='button'], div, span, p, input[type='submit']",
    ),
  );
  for (const t of texts) {
    const lower = t.trim().toLowerCase();
    for (const el of els) {
      if (el.disabled) continue;
      const text = (el.innerText || el.textContent || el.value || "")
        .trim()
        .toLowerCase();
      if (!text.includes(lower)) continue;

      if (text.length > 350 && !lower.includes("review and update")) continue;

      const clickable =
        el.closest("a, button, [role='button']") ||
        (lower.includes("review and update") ? el : null);

      if (clickable) {
        const rect = clickable.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) {
          return clickable;
        }
      }
    }
  }
  return null;
}

function hasRequestErrorBanner() {
  const text = (document.body?.innerText || "").toLowerCase();
  return (
    text.includes("we're unable to process this request") ||
    text.includes("we’re unable to process this request") ||
    text.includes("please try again later")
  );
}

let errorReloadBusy = false;

async function triggerErrorBannerReload(
  reason = "Request error banner detected",
) {
  if (errorReloadBusy) return;
  errorReloadBusy = true;

  try {
    const now = Date.now();
    let tracker = { count: 0, lastAt: 0 };
    try {
      const raw = sessionStorage.getItem(ERROR_RELOAD_KEY);
      if (raw) tracker = JSON.parse(raw) || tracker;
    } catch {}

    if (now - (tracker.lastAt || 0) < ERROR_RELOAD_COOLDOWN_MS) {
      return;
    }

    if ((tracker.count || 0) >= ERROR_RELOAD_MAX) {
      await chrome.storage.local.set({
        isRunning: false,
        pausedByUser: true,
        lastLog: `${reason}. Auto-reload limit (${ERROR_RELOAD_MAX}) reached.`,
      });
      return;
    }

    const nextTracker = { count: (tracker.count || 0) + 1, lastAt: now };
    try {
      sessionStorage.setItem(ERROR_RELOAD_KEY, JSON.stringify(nextTracker));
    } catch {}

    const state = await chrome.storage.local.get(["emails", "currentIndex"]);
    const hasEmails = Array.isArray(state.emails) && state.emails.length > 0;

    await chrome.storage.local.set({
      pendingRelogin: false,
      pausedByUser: false,
      isRunning: hasEmails,
      lastLog: `${reason}. Reloading Users page (${nextTracker.count}/${ERROR_RELOAD_MAX})...`,
    });

    await sleep(600);
    window.location.reload();
  } finally {
    setTimeout(() => {
      errorReloadBusy = false;
    }, 2000);
  }
}

async function waitFor(fn, timeoutMs = 10000, intervalMs = 250) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (hasRequestErrorBanner()) {
      throw new Error("Unable to process request banner");
    }
    const res = fn();
    if (res) return res;
    await sleep(intervalMs);
  }
  return null;
}

function hasAddUserButton() {
  return Boolean(findElementByText(["Add user"]));
}

function isUsersPageNow() {
  return (
    window.location.href.includes("businessmanage/users") || hasAddUserButton()
  );
}

function waitForAddUserButton(timeoutMs = 15000) {
  if (hasAddUserButton()) return Promise.resolve(true);

  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      observer.disconnect();
      resolve(val);
    };

    const observer = new MutationObserver(() => {
      if (hasAddUserButton()) finish(true);
    });

    observer.observe(document.documentElement || document.body, {
      childList: true,
      subtree: true,
    });

    const timer = setTimeout(() => finish(hasAddUserButton()), timeoutMs);
  });
}

async function dispatchRealClick(el) {
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "instant" });
  const rect = el.getBoundingClientRect();
  const clientX = rect.left + rect.width / 2;
  const clientY = rect.top + rect.height / 2;

  const opts = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX,
    clientY,
    button: 0,
  };

  el.dispatchEvent(new PointerEvent("pointerdown", opts));
  el.dispatchEvent(new MouseEvent("mousedown", opts));
  el.dispatchEvent(new PointerEvent("pointerup", opts));
  el.dispatchEvent(new MouseEvent("mouseup", opts));
  el.click();
}

async function openDeveloperModalIfNeeded() {
  const emailInput = document.querySelector(
    "input[type='email'], input[name*='email' i], input[id*='email' i]",
  );
  if (emailInput) return true;

  const devRadio = document.querySelector(
    "#selectionType_developer, input[type='radio'][value='developer'], input[name='userType'][value='developer']",
  );
  const devLabel =
    document.querySelector("label[for='selectionType_developer']") ||
    devRadio?.closest("label") ||
    document.querySelector(".select-user-type-card");

  if (!devRadio && !devLabel) {
    const addUserBtn = findElementByText(["Add user"]);
    if (addUserBtn) {
      await dispatchRealClick(addUserBtn);
      await sleep(700);
    }
  }

  const radioEl = await waitFor(
    () =>
      document.querySelector(
        "#selectionType_developer, input[type='radio'][value='developer'], input[name='userType'][value='developer']",
      ),
    5000,
  );
  const labelEl =
    document.querySelector("label[for='selectionType_developer']") ||
    radioEl?.closest("label") ||
    document.querySelector(".select-user-type-card");

  if (!radioEl && !labelEl) {
    throw new Error("Developer option not found");
  }

  if (labelEl) {
    await dispatchRealClick(labelEl);
    await sleep(250);
  }

  if (radioEl && !radioEl.checked) {
    await dispatchRealClick(radioEl);
    const nativeCheckedSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "checked",
    )?.set;
    if (!radioEl.checked && nativeCheckedSetter) {
      nativeCheckedSetter.call(radioEl, true);
      radioEl.dispatchEvent(new Event("input", { bubbles: true }));
      radioEl.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await sleep(300);
  }

  const continueBtn = findElementByText(["Continue"]);
  if (continueBtn) {
    await dispatchRealClick(continueBtn);
    await sleep(800);
  }

  return Boolean(
    await waitFor(
      () =>
        document.querySelector(
          "input[type='email'], input[name*='email' i], input[id*='email' i]",
        ),
      6000,
    ),
  );
}

async function processOneEmail(email, delayMs) {
  if (hasRequestErrorBanner()) {
    throw new Error("Unable to process request banner");
  }

  const ready = await openDeveloperModalIfNeeded();
  if (!ready) throw new Error("Invite modal / email input not found");

  const emailInput = await waitFor(
    () =>
      document.querySelector(
        "input[type='email'], input[name*='email' i], input[id*='email' i]",
      ),
    5000,
  );
  if (!emailInput) throw new Error("Email field missing");

  setNativeInputValue(emailInput, email);
  await sleep(delayMs);

  const checkbox = document.querySelector("input[type='checkbox']");
  if (checkbox && !checkbox.checked) {
    checkbox.click();
    await sleep(300);
  }

  const inviteBtn = findElementByText(["Invite"]);
  if (!inviteBtn) throw new Error("Invite button not found");
  inviteBtn.click();

  const doneBtn = await waitFor(() => findElementByText(["Done"]), 15000);
  if (!doneBtn)
    throw new Error("Done button did not appear (possible spin/limit)");

  await sleep(delayMs);
  doneBtn.click();
  await sleep(delayMs);
}

let reloginBusy = false;
let autoResumedThisPage = false;

async function startLoopOnUsersPage(state) {
  if (autoResumedThisPage || loopActive) return;
  if (state.pausedByUser) return;

  const emails = Array.isArray(state.emails) ? state.emails : [];
  if (emails.length === 0) return;

  const rawIdx = Number(state.currentIndex) || 0;
  const idx = rawIdx >= emails.length ? 0 : rawIdx;

  autoResumedThisPage = true;
  await chrome.storage.local.set({
    currentIndex: idx,
    pendingRelogin: false,
    pausedByUser: false,
    batchSentCount: 0,
    isRunning: true,
    lastLog: `Add User detected. Auto-starting from #${idx + 1}...`,
  });
  await sleep(500);
  runLoop();
}

async function handleAutoLoginAndResume() {
  if (reloginBusy) return;
  reloginBusy = true;

  try {
    await sleep(1000);
    if (hasRequestErrorBanner() && isUsersPageNow()) {
      await triggerErrorBannerReload("Error banner on Users page");
      return;
    }

    const state = await chrome.storage.local.get([
      "emails",
      "currentIndex",
      "pendingRelogin",
      "isRunning",
      "pausedByUser",
    ]);
    const hasRemainingEmails =
      Array.isArray(state.emails) && state.emails.length > 0;

    if (isUsersPageNow() && hasRemainingEmails && !state.pausedByUser) {
      const appeared = await waitForAddUserButton(12000);
      if (appeared) {
        await startLoopOnUsersPage(state);
        return;
      }
    }

    const url = window.location.href;
    const bodyText = (document.body?.innerText || "").toLowerCase();

    const hasEmailInput = document.querySelector(
      "input[name='login_email'], input#email",
    );
    const hasPassInput = document.querySelector(
      "input[name='login_password'], input#password",
    );

    const isLoggedInDashboard =
      bodyText.includes("available balance") ||
      bodyText.includes("review and update your users now") ||
      bodyText.includes("manage money") ||
      url.includes("/myaccount") ||
      url.includes("/business") ||
      url.includes("/businessmanage");

    if (
      !isLoggedInDashboard &&
      !url.includes("/signin") &&
      !url.includes("/auth") &&
      !url.includes("businessmanage/users") &&
      !hasEmailInput &&
      !hasPassInput &&
      url.includes("paypal.com")
    ) {
      await chrome.storage.local.set({
        pendingRelogin: true,
        lastLog: "Opening PayPal Log In page...",
      });
      const loginBtn = findElementByText(["Log In", "Log in"]);
      if (loginBtn) {
        await dispatchRealClick(loginBtn);
        await sleep(1500);
      }
      if (
        !window.location.href.includes("/signin") &&
        !document.querySelector("input[name='login_email'], input#email")
      ) {
        window.location.href = "https://www.paypal.com/signin";
      }
      return;
    }

    const emailField = await waitFor(
      () => document.querySelector("input[name='login_email'], input#email"),
      2500,
    );
    const nextBtn = document.querySelector("button#btnNext");

    if (emailField && nextBtn && nextBtn.offsetParent !== null) {
      emailField.focus();
      await dispatchRealClick(emailField);

      const filledEmail = await waitFor(() => {
        if (emailField.value && emailField.value.trim().length > 0) return true;
        try {
          if (emailField.matches(":-webkit-autofill")) return true;
        } catch {}
        return false;
      }, 4500);

      if (filledEmail) {
        await chrome.storage.local.set({
          pendingRelogin: true,
          lastLog: "Submitting saved email...",
        });
        await sleep(400);
        await dispatchRealClick(nextBtn);
        await sleep(1800);
      }
    }

    const passField = await waitFor(
      () =>
        document.querySelector("input[name='login_password'], input#password"),
      3000,
    );
    const loginSubmitBtn = document.querySelector("button#btnLogin");

    if (passField && loginSubmitBtn && loginSubmitBtn.offsetParent !== null) {
      passField.focus();
      await dispatchRealClick(passField);

      const filledPass = await waitFor(() => {
        if (passField.value && passField.value.length > 0) return true;
        try {
          if (passField.matches(":-webkit-autofill")) return true;
        } catch {}
        return false;
      }, 4500);

      if (filledPass) {
        await chrome.storage.local.set({
          pendingRelogin: true,
          lastLog: "Submitting saved password. Complete 2FA if asked...",
        });
        await sleep(400);
        await dispatchRealClick(loginSubmitBtn);
        return;
      } else {
        await chrome.storage.local.set({
          pendingRelogin: true,
          lastLog:
            "Click saved password popup & Log In; will auto-resume after 2FA.",
        });
        return;
      }
    }

    if (
      !isLoggedInDashboard &&
      (bodyText.includes("security check") ||
        bodyText.includes("security prompt") ||
        bodyText.includes("get a code") ||
        bodyText.includes("enter a code") ||
        url.includes("/signin") ||
        url.includes("/auth"))
    ) {
      await chrome.storage.local.set({
        pendingRelogin: true,
        lastLog:
          "Complete 2FA/security check if shown, will auto-open Users & resume after login.",
      });
      return;
    }

    if (!isUsersPageNow()) {
      const reviewBanner = await waitFor(
        () =>
          findElementByText([
            "review and update your users now",
            "review and update your users",
            "manage users",
          ]),
        4000,
      );

      if (reviewBanner) {
        await chrome.storage.local.set({
          pendingRelogin: true,
          lastLog: "Clicking 'Review and update your users now'...",
        });
        await dispatchRealClick(reviewBanner);
        const appeared = await waitForAddUserButton(12000);
        if (appeared && hasRemainingEmails && !state.pausedByUser) {
          await startLoopOnUsersPage(state);
          return;
        }
      }

      if (url.includes("paypal.com")) {
        await chrome.storage.local.set({
          pendingRelogin: true,
          lastLog: "Opening businessmanage/users...",
        });
        window.location.href = USERS_PAGE_URL;
        return;
      }
    }

    if (isUsersPageNow()) {
      const appeared = await waitForAddUserButton(15000);
      if (appeared && hasRemainingEmails && !state.pausedByUser) {
        await startLoopOnUsersPage(state);
      }
    }
  } finally {
    reloginBusy = false;
  }
}

let loopActive = false;

async function runLoop() {
  if (loopActive) return;
  loopActive = true;

  try {
    while (true) {
      const data = await chrome.storage.local.get([
        "emails",
        "currentIndex",
        "delayMs",
        "isRunning",
        "batchSize",
        "batchSentCount",
      ]);
      if (!data.isRunning) break;

      const emails = data.emails || [];
      const idx = data.currentIndex || 0;
      const delayMs = data.delayMs || 1200;
      const batchSize = Number(data.batchSize) || 4;
      let batchSent = Number(data.batchSentCount) || 0;

      if (idx >= emails.length) {
        await chrome.storage.local.set({
          isRunning: false,
          batchSentCount: 0,
          lastLog: "Completed all emails!",
        });
        break;
      }

      const currentEmail = emails[idx];
      await chrome.storage.local.set({ lastLog: `Sending: ${currentEmail}` });

      try {
        await processOneEmail(currentEmail, delayMs);

        const remainingEmails = emails.filter((_, i) => i !== idx);
        const prevState = await chrome.storage.local.get([
          "removedEmails",
          "sentCount",
        ]);
        const removedEmails = Array.isArray(prevState.removedEmails)
          ? [...prevState.removedEmails, currentEmail]
          : [currentEmail];
        const sentCount = (Number(prevState.sentCount) || 0) + 1;
        const nextIdx = Math.min(idx, remainingEmails.length);

        batchSent += 1;

        if (
          batchSize > 0 &&
          batchSent >= batchSize &&
          remainingEmails.length > 0
        ) {
          await chrome.storage.local.set({
            emails: remainingEmails,
            rawText: remainingEmails.join("\n"),
            removedEmails,
            sentCount,
            currentIndex: 0,
            batchSentCount: 0,
            isRunning: false,
            pendingRelogin: true,
            pausedByUser: false,
            lastLog: `Deleted ${currentEmail} (${removedEmails.length} total). Logging out...`,
          });
          window.location.href = "https://www.paypal.com/signout";
          break;
        }

        await chrome.storage.local.set({
          emails: remainingEmails,
          rawText: remainingEmails.join("\n"),
          removedEmails,
          sentCount,
          currentIndex: nextIdx,
          batchSentCount: batchSent,
          lastLog: `Removed #${removedEmails.length}: ${currentEmail}`,
        });
      } catch (err) {
        if (hasRequestErrorBanner() && isUsersPageNow()) {
          await triggerErrorBannerReload("Error banner during invite");
          break;
        }
        await chrome.storage.local.set({
          isRunning: false,
          lastLog: `Paused at #${idx + 1} (${err.message})`,
        });
        break;
      }
    }
  } finally {
    loopActive = false;
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "RUN_INVITE_LOOP") {
    autoResumedThisPage = false;
    runLoop();
  }
});

// Add User বাটন পেজে দেখা মাত্রই (Paused না থাকলে) অটো-স্টার্ট করার ওয়াচার
const addUserWatcher = new MutationObserver(() => {
  if (hasRequestErrorBanner() && isUsersPageNow()) {
    triggerErrorBannerReload("Error banner detected");
    return;
  }
  if (autoResumedThisPage || loopActive || !hasAddUserButton()) return;
  chrome.storage.local.get(
    ["emails", "currentIndex", "pendingRelogin", "isRunning", "pausedByUser"],
    (d) => {
      const hasEmails = Array.isArray(d.emails) && d.emails.length > 0;
      if (hasEmails && !d.pausedByUser) {
        startLoopOnUsersPage(d);
      }
    },
  );
});

addUserWatcher.observe(document.documentElement || document.body, {
  childList: true,
  subtree: true,
});

// ব্যানার রেন্ডার হয়েও DOM মিউটেশন মিস করলে ফলব্যাক চেক
setInterval(() => {
  if (hasRequestErrorBanner() && isUsersPageNow()) {
    triggerErrorBannerReload("Error banner detected");
  }
}, 2500);

chrome.storage.local.get(
  ["isRunning", "pendingRelogin", "emails", "currentIndex", "pausedByUser"],
  (d) => {
    if (hasRequestErrorBanner() && isUsersPageNow()) {
      triggerErrorBannerReload("Error banner on load");
      return;
    }

    const hasRemaining = Array.isArray(d.emails) && d.emails.length > 0;

    if (d.pendingRelogin) {
      setTimeout(handleAutoLoginAndResume, 900);
    } else if (hasRemaining && !d.pausedByUser && isUsersPageNow()) {
      setTimeout(async () => {
        const appeared = await waitForAddUserButton(12000);
        if (appeared) {
          await startLoopOnUsersPage(d);
        }
      }, 700);
    } else if (d.isRunning) {
      setTimeout(runLoop, 1000);
    }
  },
);

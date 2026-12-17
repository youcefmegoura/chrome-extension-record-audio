// Persistent state. Nothing is kept in service worker variables, because the
// worker is suspended after about 30 seconds of inactivity.

const HEAR_KEY = 'hear';
const TRIM_KEY = 'trim';
const AUTO_STOP_SECONDS_KEY = 'autoStopSeconds';
const DEFAULT_AUTO_STOP_SECONDS = 60 * 60;
const CLOSE_TAB_KEY = 'closeTab';
const RECORDED_TAB_KEY = 'recordedTabId';
const SAVE_KEYS = ['saving', 'downloadId', 'tabToClose'];
const LAST_ERROR_KEY = 'lastError';

/** Whether the user wants to hear the tab while it is recorded. */
export const hearPreference = {
  async get() {
    const { [HEAR_KEY]: hear = false } = await chrome.storage.local.get(HEAR_KEY);
    return hear;
  },
  set(hear) {
    return chrome.storage.local.set({ [HEAR_KEY]: hear });
  },
};

/** Whether the silence at both ends of a recording is trimmed when saving. */
export const trimPreference = {
  async get() {
    const { [TRIM_KEY]: trim = true } = await chrome.storage.local.get(TRIM_KEY);
    return trim;
  },
  set(trim) {
    return chrome.storage.local.set({ [TRIM_KEY]: trim });
  },
};

/** The duration the user last chose for the automatic stop, in seconds. */
export const autoStopPreference = {
  async get() {
    const { [AUTO_STOP_SECONDS_KEY]: seconds = DEFAULT_AUTO_STOP_SECONDS } =
      await chrome.storage.local.get(AUTO_STOP_SECONDS_KEY);
    return seconds;
  },
  set(seconds) {
    return chrome.storage.local.set({ [AUTO_STOP_SECONDS_KEY]: seconds });
  },
};

/** Whether the recorded tab is closed after an automatic stop. */
export const closeTabPreference = {
  async get() {
    const { [CLOSE_TAB_KEY]: closeTab = false } =
      await chrome.storage.local.get(CLOSE_TAB_KEY);
    return closeTab;
  },
  set(closeTab) {
    return chrome.storage.local.set({ [CLOSE_TAB_KEY]: closeTab });
  },
};

/**
 * The id of the tab being recorded, or null. Tab ids are only meaningful
 * within one browser session, like this storage area.
 */
export const recordedTab = {
  async get() {
    const { [RECORDED_TAB_KEY]: tabId = null } =
      await chrome.storage.session.get(RECORDED_TAB_KEY);
    return tabId;
  },
  set(tabId) {
    return chrome.storage.session.set({ [RECORDED_TAB_KEY]: tabId });
  },
  clear() {
    return chrome.storage.session.remove(RECORDED_TAB_KEY);
  },
};

/**
 * Progress of saving a finished recording; cleared when the browser exits.
 * `tabToClose` is the id of the tab to close once the recording is saved, or
 * null.
 */
export const saveSession = {
  async get() {
    const { saving = false, downloadId = null, tabToClose = null } =
      await chrome.storage.session.get(SAVE_KEYS);
    return { saving, downloadId, tabToClose };
  },
  begin() {
    return chrome.storage.session.set({ saving: true });
  },
  setDownloadId(downloadId) {
    return chrome.storage.session.set({ downloadId });
  },
  setTabToClose(tabToClose) {
    return chrome.storage.session.set({ tabToClose });
  },
  clear() {
    return chrome.storage.session.remove(SAVE_KEYS);
  },
};

/**
 * The last failure. It is stored rather than only sent to the popup, because
 * a recording can fail while the popup is closed; cleared when the browser
 * exits.
 */
export const lastError = {
  async get() {
    const { [LAST_ERROR_KEY]: message = null } =
      await chrome.storage.session.get(LAST_ERROR_KEY);
    return message;
  },
  set(message) {
    return chrome.storage.session.set({ [LAST_ERROR_KEY]: message });
  },
  clear() {
    return chrome.storage.session.remove(LAST_ERROR_KEY);
  },
};

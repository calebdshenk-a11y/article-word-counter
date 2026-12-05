const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const { JSDOM } = require("jsdom");

const workerScript = readFileSync(join(__dirname, "../serviceWorker.js"), "utf8");
const contentScript = readFileSync(join(__dirname, "../contentScript.js"), "utf8");

function createBrowser(badges = new Map()) {
  const listeners = {};
  const event = name => ({ addListener: fn => { listeners[name] = fn; } });
  const setBadgeProperty = property => async ({ tabId, ...details }) => {
    badges.set(tabId, { ...badges.get(tabId), [property]: details[property] });
  };
  const chrome = {
    action: {
      setBadgeText: setBadgeProperty("text"),
      getBadgeText: async ({ tabId }) => badges.get(tabId)?.text || "",
      setTitle: setBadgeProperty("title"),
      setBadgeBackgroundColor: async () => {},
      setBadgeTextColor: async () => {}
    },
    runtime: { onMessage: event("message") },
    tabs: {
      onUpdated: event("updated"),
      onActivated: event("activated"),
      onRemoved: event("removed")
    }
  };
  runInNewContext(workerScript, { chrome });
  return {
    badges,
    listeners,
    send(message, tabId = 1) {
      return new Promise(resolve => {
        listeners.message(message, { tab: { id: tabId } }, resolve);
      });
    },
    activate(tabId) {
      // Chrome chooses the tab-specific badge even without an activation listener.
      return listeners.activated?.({ tabId });
    },
    load(tabId, sameDocument) {
      // Chromium resets the action only when a different document commits.
      if (!sameDocument) badges.delete(tabId);
      listeners.updated?.(tabId, { status: "loading" });
      listeners.updated?.(tabId, { status: "complete" });
    }
  };
}

async function waitFor(check, description) {
  const deadline = Date.now() + 3000;
  while (!check()) {
    assert.ok(Date.now() < deadline, description);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

function loadArticle(t, browser, html) {
  const dom = new JSDOM(html, {
    url: "https://www.newyorker.com/magazine/example",
    runScripts: "outside-only"
  });
  dom.window.chrome = {
    runtime: {
      onMessage: { addListener: () => {}, removeListener: () => {} },
      sendMessage: message => browser.send(message)
    }
  };
  dom.window.eval(contentScript);
  t.after(() => {
    dom.window.__articleWordCounterCleanup__();
    dom.window.close();
  });
  return dom.window;
}

test("count badges fit compact counts and rounding boundaries", async () => {
  const browser = createBrowser();
  for (const [words, expected] of [
    [1, "1"], [760, "760"], [999, "999"], [1000, "1.0k"],
    [3400, "3.4k"], [3449, "3.4k"], [3450, "3.5k"],
    [4050, "4.1k"], [4150, "4.2k"],
    [9949, "9.9k"], [9950, "10k"], [9999, "10k"],
    [10000, "10k"], [10499, "10k"], [10500, "11k"], [12000, "12k"]
  ]) {
    await browser.send({ type: "CLEAR_TAB_PROGRESS", totalWords: words });
    assert.equal(browser.badges.get(1).text, expected, `${words} words`);
    assert.equal(browser.badges.get(1).title, `${words.toLocaleString("en-US")} words in this article`);
  }
  for (const words of [null, 0, -1, NaN, Infinity, "3400"]) {
    await browser.send({ type: "CLEAR_TAB_PROGRESS", totalWords: words });
    assert.equal(browser.badges.get(1).text, "");
  }
});

test("progress includes the percent sign and counts stay isolated across tabs and worker restarts", async () => {
  let browser = createBrowser();
  await browser.send({ type: "CLEAR_TAB_PROGRESS", totalWords: 3400 });
  await browser.send({ type: "CLEAR_TAB_PROGRESS", totalWords: 12000 }, 2);
  for (const percent of [0, 7, 39, 100]) {
    await browser.send({ type: "SET_TAB_PROGRESS", progress: {
      percent, totalWords: 3400, wordsRead: Math.round(34 * percent),
      remainingWords: 3400 - Math.round(34 * percent)
    } });
    assert.equal(browser.badges.get(1).text, `${percent}%`);
  }
  assert.equal(browser.badges.get(2).text, "12k");
  assert.equal((await browser.send({ type: "GET_TAB_PROGRESS" })).progress.percent, 100);
  await browser.send({ type: "CLEAR_TAB_PROGRESS", totalWords: 3400 });
  assert.equal((await browser.send({ type: "GET_TAB_PROGRESS" })).progress, null);
  browser = createBrowser(browser.badges);
  await browser.activate(1);
  assert.equal(browser.badges.get(1).text, "3.4k");
  await browser.activate(2);
  assert.equal(browser.badges.get(2).text, "12k");
  browser.load(1, false);
  assert.equal(browser.badges.has(1), false);
  assert.equal(browser.badges.get(2).text, "12k");
});

test("scrolling and saving scroll position leave the count and selected-word progress intact", async t => {
  const browser = createBrowser();
  const window = loadArticle(t, browser, `<article><p>${"word ".repeat(829)}</p></article>`);
  await waitFor(() => browser.badges.get(1)?.text === "829", "initial count");
  const countBadge = browser.badges.get(1);
  for (let i = 0; i < 4; i++) {
    window.document.dispatchEvent(new window.KeyboardEvent("keyup", { key: "ArrowDown" }));
    window.history.replaceState({ scroll: i * 40 }, "", window.location.href);
    browser.load(1, true);
    assert.equal(browser.badges.get(1), countBadge, "same-document loading must not touch the badge");
  }
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(browser.badges.get(1), countBadge, "no delayed rewrite after releasing ArrowDown");

  const firstWord = window.document.createRange();
  firstWord.setStart(window.document.querySelector("p").firstChild, 0);
  firstWord.setEnd(firstWord.startContainer, 4);
  window.getSelection().addRange(firstWord);
  await waitFor(() => browser.badges.get(1)?.text === "0%", "selectionchange publishes progress");
  browser.load(1, true);
  assert.equal((await browser.send({ type: "GET_TAB_PROGRESS" })).progress.wordsRead, 1);
  browser.load(1, false);
  assert.equal((await browser.send({ type: "GET_TAB_PROGRESS" })).progress, null);
});

test("returning to a cached article republishes its count", async t => {
  const browser = createBrowser();
  const window = loadArticle(t, browser, `<article><p>${"word ".repeat(829)}</p></article>`);
  await waitFor(() => browser.badges.get(1)?.text === "829", "initial count");
  browser.load(1, false);
  window.dispatchEvent(new window.PageTransitionEvent("pageshow", { persisted: true }));
  await waitFor(() => browser.badges.get(1)?.text === "829", "restored count");
});

test("opening an article sets its badge without a popup, selecting shows progress, clearing restores count", async t => {
  const browser = createBrowser();
  const window = loadArticle(t, browser, `<article><p>${"word ".repeat(1700)}</p>
    <p id="last">${"word ".repeat(1700).trim()}</p></article>`);
  await waitFor(() => browser.badges.get(1)?.text === "3.4k", "automatic count on page load");
  const text = window.document.querySelector("#last").firstChild;
  const range = window.document.createRange();
  range.setStart(text, text.length - 4);
  range.setEnd(text, text.length);
  window.getSelection().addRange(range);
  window.document.querySelector("#last").dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true }));
  await waitFor(() => browser.badges.get(1)?.text === "100%", "selected-word percentage badge");
  window.getSelection().removeAllRanges();
  await waitFor(() => browser.badges.get(1)?.text === "3.4k", "count restored after deselection");
});

test("late-loaded and updated article text automatically refreshes the badge", async t => {
  const browser = createBrowser();
  const window = loadArticle(t, browser, "<main><article></article></main>");
  await waitFor(() => browser.badges.has(1), "initial empty-page analysis completes");
  assert.equal(browser.badges.get(1).text, "");
  window.document.querySelector("article").innerHTML = `<p>${"word ".repeat(1700)}</p><p>${"word ".repeat(1700)}</p>`;
  await waitFor(() => browser.badges.get(1).text === "3.4k", "late article content is counted");
  window.document.querySelector("p").firstChild.textContent = "word ".repeat(1800);
  await waitFor(() => browser.badges.get(1).text === "3.5k", "changed article text is recounted");
});

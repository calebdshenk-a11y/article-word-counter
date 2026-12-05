# Article Word Counter (Browser Extension)

A lightweight Chrome/Edge extension that estimates the word count of the **main article body** on the current page and lets you **double-click any word** in the article to update the toolbar badge with your reading progress.

It tries to ignore:

- site headers and footers
- sidebars and navigation
- ad/promo blocks
- related/recommended sections

## Highlights

- estimates the main article word count instead of counting the whole page
- lets you double-click a word in the article to track exactly how far through the piece you are
- automatically shows the article word count in the toolbar badge (`760`, `3.4k`, `11k`)
- switches the badge to reading progress with a percent sign (`7%`, `39%`, `100%`) while a word is selected
- shows percent done, time left, and words remaining in the popup

## Install in Chrome

This extension is not currently in the Chrome Web Store, so you install it manually from GitHub. No coding is required.

1. Click the green **Code** button on this GitHub page.
2. Click **Download ZIP**.
3. Unzip the downloaded file.
4. Open Chrome and go to `chrome://extensions`.
5. Turn on **Developer mode** in the top right.
6. Click **Load unpacked**.
7. Select the unzipped extension folder.

## Updates

The popup checks the `manifest.json` version on GitHub `main`. When that version is newer than the installed extension, it shows a **New version** notice with a **Download update** link.

For this to work, each update must bump the `"version"` field in `manifest.json` before it lands on `main`.

## Why this is accurate

The content script does not count the whole page. It:

1. Scores page sections by text quality and structure.
2. Picks the most article-like container.
3. Filters out boilerplate nodes and high-link-density blocks (common in nav/related lists).
4. Counts words using `Intl.Segmenter` when available for better tokenization.

## Use

1. Open any article page.
   - the toolbar badge automatically shows its word count: whole words below 1,000, tenths of a thousand below 10,000, and whole thousands from 10,000 onward
2. Double-click any single word in the article body whenever you want to mark your place.
   - the toolbar badge updates to show your reading progress for that tab, including `%`
   - clear the selection to return to the article word count
3. Click the extension icon.
4. The popup shows:
   - article word count (rounded to nearest hundred; hover for exact count)
   - estimated reading time using your selected reading mode
   - extraction confidence
   - selected-word progress details (percent done, time left, words remaining)
5. On first open, confirm or customize your reading presets.
   - default presets are `Skim 325 WPM`, `Normal 250 WPM`, and `Deep 200 WPM`
   - after you save them once, the extension will keep using your presets until you change them
6. Click **Refresh Count** after page updates.
7. Click **Set Presets** any time you want to change your saved skim, normal, and deep speeds.
8. Use the **Skim**, **Normal**, and **Deep** buttons to switch the current article's time estimates.
9. Open the extension popup to see the matching time-left and remaining-word details for the selected word.

## Troubleshooting

- If you changed local files, click **Reload** on the extension card in `chrome://extensions`.
- The extension cannot run on restricted tabs like `chrome://` pages or the Chrome Web Store.

## Development checks

Run `npm ci` and `npm test` to check article extraction and reading progress. These development dependencies are not needed to load the extension in Chrome.

## What's new

- **1.0.6:** Fixed a flashing toolbar badge on pages such as 7Sage that save your place as you scroll. The count stays visible during down-arrow scrolling, and selecting a word still shows reading progress.

- **1.0.5:** Article word counts now appear automatically in the toolbar badge, including on pages that load article text after opening. Counts use compact labels such as `3.4k` and `11k`. Selected-word progress now includes the `%` sign; clearing the selection restores the count.

- **1.0.4:** Fixed low word counts on Online Library of Liberty essays, including editor-formatted paragraphs, quotations, and bullet points. Reading progress now follows the full essay.

- **1.0.3:** Added word counts and selected-word reading progress for archive.ph and archive.today snapshots, including archived articles whose paragraphs were converted to generic containers.
- **1.0.2:** Fixed severely low word counts on Rolling Stone articles whose visible text is inside the publisher's `pmc-paywall` wrapper. Ads, related stories, and subscription prompts are still excluded.

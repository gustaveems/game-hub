Build a Chrome extension called "Game Hub": a personal library of browser games that I can launch from a new-tab page. It ships with a starter list (the attached starter-games.json, ~54 games) and lets me add my own games.

## Constraints
- Chrome Manifest V3. No frameworks and no build step: vanilla HTML, CSS, and ES modules loaded from the extension's own files. No remote code, no eval, no CDN scripts.
- Loads as an unpacked extension from this folder. No npm install needed.
- Readable, small modules. Comment only where the logic is non-obvious.

## Files
- manifest.json: MV3, chrome_url_overrides.newtab -> newtab.html, action (popup), options_page, permissions ["storage", "tabs"], host_permissions ["<all_urls>"] (used only to fetch page metadata when adding a game), icons 16/48/128 (generate simple PNGs).
- newtab.html / newtab.js / newtab.css: main library UI.
- popup.html / popup.js: "Add this tab as a game" button, pre-filling the current tab's title and URL.
- options.html / options.js: import/export JSON, reset to starter list, storage usage.
- lib/storage.js: all chrome.storage.local access, with schemaVersion and a migration hook.
- lib/metadata.js: fetch a URL and extract <title>, og:title, og:description, og:image. Resolve relative image URLs. 5-second timeout, fail gracefully.
- lib/embed.js: checks X-Frame-Options and frame-ancestors to decide whether embedding is likely to work.
- lib/bulk.js: parses pasted text into games (see "Bulk paste").
- data/starter-games.json: copy the attached file as is. Each entry has title, url, description, tags. Generate id, launchMode "tab", favorite false, addedAt, lastPlayedAt null, playCount 0 at first load.
- README.md: load instructions, how to add games, known limitations, and a 10-minute numbered test checklist.

## Data model (one object per game)
{ id (uuid), title, url (http/https only), description, thumbnail (og:image URL or null), tags: string[], launchMode: "tab" | "embed" (default "tab"), favorite: boolean, addedAt: ISO, lastPlayedAt: ISO | null, playCount: number }
Store under key "games" plus "schemaVersion": 1.

## New-tab page
- Grid of cards: thumbnail (or a colored placeholder with the title's initials), title, tags, favorite star. Show a "daily" badge for entries tagged daily.
- Search box filtering by title, description, and tag as I type.
- Filter chips: All, Favorites, Recently Played (top 10), "Not played yet", plus one chip per tag.
- Sort: Title, Recently Added, Most Played.
- "Surprise me" button that opens a random game I have not played today.
- Clicking a card launches by launchMode and updates lastPlayedAt and playCount.
  - "tab": open in a new tab.
  - "embed": full-window overlay with an iframe, Esc to close, an always-visible "Open in tab" button, and a fallback message if framing is blocked.
- Card menu: Edit, Delete (confirm), Toggle favorite, Switch launch mode.
- "+ Add game" modal: URL field that fetches metadata on blur/paste and pre-fills title, description, and thumbnail (all editable). Reject non-http(s) URLs. Warn on duplicates (normalized URL: lowercase host, strip trailing slash, tracking params, and ?ref=). Comma-separated tags with suggestions from existing tags.
- Keyboard: "/" focuses search, "n" opens Add, Esc closes modals.
- Empty state with "Add your first game" and "Restore starter games".

## Bulk paste (the copy/paste tool)
- A "Paste games" button next to "+ Add game" opens a large textarea.
- Accept any mix of: one URL per line, "Title - URL", "Title, URL", markdown links [Title](URL), or a pasted JSON array of game objects.
- Show a preview table before saving: parsed title, URL, status (new / duplicate / invalid). Let me untick rows and set tags for all rows at once.
- For rows without a title, fetch metadata in the background (limit to 4 concurrent requests) and fill in titles as they arrive.
- "Add N games" saves only the ticked, valid, non-duplicate rows and reports how many were added or skipped.
- Also a "Copy library as text" button that copies "Title - URL" lines for the current filter to the clipboard, so I can share lists.

## Embedding
Before using embed mode, check X-Frame-Options and the frame-ancestors CSP. If framing is forbidden, show the fallback without loading the iframe. Note in the README that this check cannot be fully reliable from an extension.

## Look and feel
Dark-first with a light theme following prefers-color-scheme; colors as CSS variables on :root; system font stack; responsive from 360px up; respect prefers-reduced-motion.

## Quality bar
- No console errors on load. An empty library must not break anything.
- A corrupted storage value falls back to the starter list with a console warning.
- All changes persist across browser restarts.
- Import rejects files that fail schema validation and reports skipped entries.

## Done means
1. Loads at chrome://extensions with no errors.
2. New tab shows the starter games.
3. Adding a game from a URL fetches metadata.
4. Bulk paste works for all five input formats, with the preview.
5. Both launch modes work, with the embed fallback for a site that blocks framing.
6. Favorites, tags, search, sort, edit, delete, and "Surprise me" work and persist.
7. Import/export round-trips.

At the end, list anything you could not test in a real browser and anything you were unsure about. Do not commit or push.

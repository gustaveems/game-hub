# Game Hub

A Chrome extension that turns your new tab into a launcher for daily trivia and browser games. It ships with 178 games and lets you add your own. It stores only links, so every game opens on its own site.

## Load it

1. Open `chrome://extensions` and switch on **Developer mode**.
2. Click **Load unpacked** and pick this folder.
3. Open a new tab.

After editing code, click the reload icon on the extension's card. If you ever lose the icons, run `python3 make_icons.py`.

## Features

- Search, filter chips (All, Favorites, Recently played, Not played yet, and every tag), and sort by title, newest, or most played.
- **Add game**: paste a URL and the page title, description and thumbnail are filled in for you. Duplicates are detected even when the URL differs by `www`, a trailing slash, `?ref=` or `utm_` params.
- **Paste games**: paste many at once as URLs, `Title - URL`, `Title, URL`, markdown links, or a JSON array. You get a preview with new, duplicate and invalid rows before anything is saved.
- **Copy list** puts the games you are viewing on the clipboard as `Title - URL` lines.
- **Surprise me** opens a random game you have not played today. Daily games show "played today" after you launch them.
- The toolbar popup adds the page you are on.
- Settings page: export, import (merge or replace), reset to starter list.
- Keyboard: `/` search, `n` add game, `Esc` closes the embed overlay.

## Launch modes

- **Tab** (default) always works.
- **Embed** shows the game in an overlay. Many sites forbid framing, so the extension reads `X-Frame-Options` and `frame-ancestors` first and tells you to use a tab when they block it. That check is best effort: some sites block framing with JavaScript, and a blank frame means you should use "Open in tab".

## Known limits

- `<all_urls>` host access is used only to read page titles and images when you add a game. If you publish to the Chrome Web Store, expect reviewers to ask about it.
- The starter URLs came from a directory site in October 2026. Games move or shut down, so a dead link is possible. Edit or delete it from the card's menu.
- Thumbnails load in the background on first open, and are skipped for sites that do not expose an `og:image`.

## Test checklist (about 10 minutes)

1. Load the extension. There should be no errors on the `chrome://extensions` card.
2. Open a new tab. The starter games appear and the count reads "119 of 178 games".
3. Type "music" in search. Only music games remain. Clear it.
4. Click a tag chip, then **Favorites**. Star one game and confirm it appears under Favorites.
5. Click a game. It opens in a new tab. Reopen a new tab and check it shows under **Recently played**.
6. Click **+ Add game**, paste `https://example.com`, tab out. The title fills in. Save, then add it again and confirm the duplicate warning.
7. Click **Paste games** and paste a mix of the five formats. Confirm the preview marks duplicates and invalid rows, then add.
8. Click **Copy list**, paste into a text editor, and confirm `Title - URL` lines.
9. Card menu: Edit, switch to embed mode, launch it, and confirm the overlay or the fallback message. Press Esc.
10. Delete a game. Close Chrome fully, reopen, and confirm everything persisted.
11. Settings: export, delete a game, import the file (merge), and confirm it comes back.
12. On any website, click the toolbar icon and add that page.

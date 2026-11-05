# Game Hub

A Chrome extension that gives you a daily routine and a library of trivia and browser games. It stores links only, so every game opens on its own site.

## Load it

1. Open `chrome://extensions` and switch on **Developer mode**.
2. Click **Load unpacked** and pick this folder.
3. Open a new tab.

After changing code, click the reload icon on the extension's card.

## Using it

- **Today** shows the games you've starred, with a done button, progress, and streaks.
- **Library** has every game, with search, filters, and sorting.
- **Done** is something you mark yourself. Opening a game doesn't count as finishing it.
- **Daily reset** is set per game (your midnight or UTC) in the Edit dialog. Starter games default to your midnight.
- **Add game**, **Paste games**, and the toolbar icon add games. Deleting shows an Undo button.
- **Settings** cover the new tab page, preview images, export and import, link checks, and a backup in your Chrome profile.
- Keyboard: `/` search, `n` add game. In a card's menu, use the arrow keys and Esc.

## Privacy and permissions

Game Hub contacts no game site until you open a game or turn on a feature that needs to, such as preview images, link checks, or Fetch details. Site access is optional and requested at that moment.

## Development

```bash
npm install
npm run check
npm run preview
```

`npm run check` runs the linter and tests. `npm run preview` serves the pages at `http://localhost:8765/newtab.html` with fake Chrome APIs. `npm run check-links` tests the starter URLs, and `npm run icons` rebuilds the icons.

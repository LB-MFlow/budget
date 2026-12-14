# Budget

A phone-first monthly budget tracker. Every Apple Pay payment opens the app ready to sort into an envelope (Groceries, Transport…), and the home screen shows what's left this month.

- Live app: https://lb-mflow.github.io/budget/
- No accounts, no server: data stays on each user's phone (localStorage). Settings › Export makes a backup.
- iPhone hook: a Shortcuts "Transaction" automation opens `https://lb-mflow.github.io/budget/?amount=<Amount>&merchant=<Merchant>`.
  Optional `&category=<name>` saves straight into that envelope.

Files: `index.html` (the whole app), `sw.js` (offline cache), `manifest.webmanifest` + icons (home screen).

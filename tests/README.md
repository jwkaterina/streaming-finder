# Tests

`run.js` checks that no title is lost by a filter or an API limit, against mocked APIs (`mock.js`).
Serve the app folder on port 8765 (`python3 -m http.server 8765`), then `node tests/run.js` (needs Playwright).

`live.js` runs the Netflix Germany + Ukrainian + 2026 search against the real APIs: `K=<your RapidAPI key> node tests/live.js`.

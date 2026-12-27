# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running

- `npm start` — Node server at http://localhost:5000 (static files + `/ws`).
- `npm test` — `node --test` (no dependencies). The bot-strength tests take ~20 s.
- `docker compose up --build` — same server in a container on port 5000 (external `proxy` network).

## Architecture

No build step, no npm dependencies. Structure mirrors the two-player siwi.li games (tic-tac-toe, connect-four, who-is-it), generalised to four seats.

- **`public/js/schieber.js`** — pure logic, imported by both the browser and the server: `newGame(starter, rng, opts)`, `applyMove`, `nextHand`, `outcome` (winning team), `turnOf`, `viewFor`, `aiMove(game, seat, level, rng)`, plus `legalFor`, `trickWinner`, `findWeis`, `sortHand`. Cards are ints 0–35 (`suit = c / 9`, `rank = c % 9`: 6 7 8 9 10 U O K A); modes 0–3 = trump suit (Eicheln, Schellen, Rosen, Schilten), 4 Obenabe, 5 Undenufe. Seats 0–3 in play order (counter-clockwise), teams `seat % 2`.
- Game phases: `trump → play → scored` per hand (`nextHand` deals the next one), `over` once a team reaches the target. Moves: `{ trump: 0..5 }`, `{ push: true }`, `{ card, weis? }` – `weis` is an array of indices into the seat's `viewFor().weisOptions`, accepted only with the seat's first card.
- **`public/js/cards.js`** — card faces as HTML + inline SVG (own drawings in the traditional style: suit symbols, banner, court figures with two-tone costumes per suit, Ass with ribbon/vine), sized by the `--w`/`--cw` CSS variables.
- **`public/js/online.js`** — WebSocket client: reconnect with backoff, seat token in localStorage (rejoin from menu) + sessionStorage (per tab), `?room=CODE` invite links.
- **`public/js/main.js`** — all UI. `vm()` turns either the local game or the latest server snapshot into one view model that `render()` draws; the table is drawn relative to "my" seat (bottom; right, top = partner, left). The hand can be reordered by dragging (pointer events; a drag swallows the following click); order and Weis ticks are keyed per hand (`handKey`).
- **`public/js/tutorial.js`** — animated "How to play" modal shared by the siwi.li games (copied, keep in sync; its CSS block sits near the end of `styles.css`). **`howto.js`** holds this game's pages.
- **`public/js/i18n.js`** — English/German UI shared by the siwi.li games (copied, keep in sync): English text is the key, `t('…', vars)` looks it up in **`public/js/de.js`** (this game's German strings, Swiss spelling, no ß). On import it picks the language (`?lang=` from the landing page → localStorage `lang` → browser language) and translates the static page: text nodes, `title`/`placeholder`/`aria-label`, and `[data-i18n]` innerHTML (`data-i18n-skip` opts out); `#langToggle` switches and reloads. `tests/i18n.test.mjs` fails when a `t()` literal, page text or server message has no German entry; strings looked up at runtime go in `de.js` `dynamic`.
- **`server/rooms.js`** — `Room`: 4 seats (human or bot), host, phases `wait → play → over`, games won per team across rematches, server-side bot timers (`schedule()`), 4-char room codes.
- **`server/server.js`** — HTTP + WebSocket, quick-match table, idle room cleanup. `server/ws.js` is copied from games-landingpage.

**Key design decisions:**
- Weisen is the player's choice: `findWeis` lists the options (`weisAvail`), the player declares a subset with the first card (bots declare everything), `weisCall` makes the best declared value public at once; declared melds are revealed and compared when the first trick completes. Stöck is scored when the second of trump König/Ober is played. Scores are checked after each of these and at hand end, so a game can end mid-hand.
- A finished trick stays on the table (`trick.length === 4`) until the winner leads the next card — no extra timers needed for display.
- The bots only ever see `viewFor(game, seat)`. Hard = Monte-Carlo: for each legal card, sample deals of the unseen cards consistent with observed voids, play out with the Normal policy, pick the best average.
- Online the server is authoritative. Client → server: `create {name, length, level}` / `quick` / `join` / `move {m}` (incl. `{next: true}` to confirm the hand summary) / `start` / `config {length, level}` / `seat {to}` / `rematch` / `leave`. Server → client: `room`, full `state` snapshots, `error`. `state.wins` is ordered *my team first*.
- Bots move only while at least one human is connected; the next hand starts once every connected human confirmed; leaving mid-game turns the seat into a bot.
- localStorage keys: `sch-settings` (level, length, name, aiStarter), `sch-game` (vs-computer save), `sch-stats`, `sch-online` (room code + seat token), `sch-order` (manual hand order for the current hand), `dark`, `lang`.

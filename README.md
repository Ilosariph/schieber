# Schieber

Schieber, the Swiss Jass classic with Swiss-German cards: play with three computer partners or online with friends, empty seats filled by bots.

A small Node server (no npm dependencies) serves `public/` and runs online tables over a WebSocket at `/ws`. Games against the computer run entirely client-side.

## Features

- **Swiss cards** (Eicheln, Schellen, Rosen, Schilten; 6 – Ass) in the traditional colours, with figures on Under/Ober/König and ornamented Ass cards – all inline SVG, no images.
- **Full Schieber rules**: trump suit, Obenabe or Undenufe; *schieben* (push the choice to your partner); follow suit, trump in any time, no undertrumping, the Puur never has to be played; last trick +5, Match 257; Weis (sequences, four of a kind – you tick which melds to declare before your first card, best team only) and Stöck.
- **Two game lengths**: to 1000 with everything ×1, or to 2500 with Schellen/Schilten ×2 and Obenabe/Undenufe ×3.
- **vs Computer**: you and a bot partner against two bots, Easy / Normal / Hard, record per level, auto-saved to `localStorage`.
  - Easy plays random legal cards, Normal plays heuristics with card counting, Hard runs Monte-Carlo playouts over deals consistent with what it has seen.
- **Online table** for up to four players: create a table and share the 4-letter code or invite link, or *Quick match*. The host picks length and bot level, players can switch seats to choose partners, and *Start* fills empty seats with bots. Late joiners take over a bot seat, a player who leaves is replaced by a bot, a disconnected player's turns are played by a bot after 15 s. Reloading rejoins the same seat.
- Drag cards sideways to rearrange your hand (*sort* restores the default order).
- Score sheet (*Tafel*), hand summaries, animated how-to-play, light/dark theme, keyboard: `1`–`9` play a card, `?` help.
- English and German (Swiss spelling): follows the browser language, with an EN/DE toggle in the top bar.

## Run

```sh
docker compose up -d --build   # port 5000 (expects the external `proxy` network)
npm start                      # → http://localhost:5000 (Node >= 20)
```

The reverse proxy in front must forward WebSocket upgrades for `/ws`.

| Env | Default | |
| --- | --- | --- |
| `PORT` | `5000` | HTTP + WebSocket port |
| `MAX_CLIENTS` | `300` | Max concurrent WebSocket connections |
| `MAX_ROOMS` | `500` | Max open tables |
| `BOT_DELAY` / `TRICK_DELAY` | `750` / `1400` | Bot pacing in ms (after a full trick the longer one) |
| `OFFLINE_GRACE` | `15000` | ms before a bot plays for a disconnected player |

## Test

```sh
npm test                       # rules, scoring, bot strength, rooms and end-to-end WebSocket tests (node --test, no deps)
```

## Layout

| Path | Purpose |
| --- | --- |
| `public/js/schieber.js` | Pure rules, scoring, Weis/Stöck and the bots (shared with the server) |
| `public/js/cards.js` | Swiss card faces and suit symbols as SVG |
| `public/js/online.js` | WebSocket client: connect, reconnect, seat tokens, invite links |
| `public/js/main.js` | Menu, lobby, table and game flow |
| `public/js/tutorial.js`, `howto.js` | Animated how-to-play (shared module + this game's pages) |
| `public/js/i18n.js`, `public/js/de.js` | English/German UI: shared translation helper + this game's German strings |
| `server/rooms.js` | Online table state, seats, bots, validation |
| `server/server.js` | Static file server, WebSocket message handling, room cleanup |
| `server/ws.js` | Minimal WebSocket implementation |
| `Dockerfile`, `docker-compose.yml` | Container image and compose file |

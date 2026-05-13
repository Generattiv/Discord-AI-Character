# Generattiv Character Bot — Self-host Starter

A minimal, production-ready Discord bot that acts as any
[Generattiv](https://generattiv.art) character. You bring the Discord bot
token, we provide the AI. Run it on your own server, your laptop, or any
Node-friendly host (Railway, Fly.io, Render, fly.io, plain VPS, etc.).

```
                   ┌────────────────┐                  ┌──────────────────┐
   Discord  ←───→  │   Your bot     │  ←── API key ──→ │  generattiv.art  │
                   │ (this template)│                  │  /api/v1/chat    │
                   └────────────────┘                  └──────────────────┘
```

Your server speaks to Discord with the bot token. It speaks to Generattiv
with an **API key** (`gnv_…`) — Generattiv never sees your Discord token.
Credits for every reply are deducted from the API key owner's account.

## Why self-host instead of Generattiv-hosted?

| | Generattiv-hosted (Duo plan) | Self-host (any plan) |
|---|---|---|
| Setup time | 2 min (paste token in panel) | 10 min (this README) |
| Infra you run | Nothing — we run it | You run a Node process |
| Cost | Duo subscription | Per-message AI inference only |
| Customization | None — we control the code | Full — fork this repo |
| Discord token storage | On Generattiv (AES-256-GCM) | On your server, never sent to us |

## Prerequisites

- **Node 18 or newer** (`node --version`)
- A **Discord bot token** from the [Developer Portal](https://discord.com/developers/applications) — *New Application* → *Bot* → *Reset Token*
- A **Generattiv API key** — generate one at [generattiv.art/settings/discord-bots](https://generattiv.art/settings/discord-bots) under "Self-host"
- The **numeric character ID** for whichever Generattiv character your bot should act as

## Quick start (5 minutes)

```bash
# 1. Clone (or download the ZIP)
git clone https://github.com/Generattiv/Discord-AI-Character.git
cd Discord-AI-Character

# 2. Install deps
npm install

# 3. Configure
cp .env.example .env
$EDITOR .env       # fill in DISCORD_TOKEN, GENERATTIV_API_KEY, CHARACTER_ID

# 4. Run
npm start
```

You should see:

```
[bot] online as YourBot#1234
```

Now invite the bot to a Discord server (Developer Portal → OAuth2 → URL
Generator → check **bot** + **applications.commands** scopes → permissions:
*Send Messages*, *Embed Links*, *Read Message History*) and either DM it or
@-mention it. It'll reply as the character you picked.

## Configuration

Every option is set via environment variables (in `.env` for local
development, or your hosting provider's env config in production). The
**only required** vars are the top three.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DISCORD_TOKEN` | ✅ | — | Your Discord bot token from the Developer Portal |
| `GENERATTIV_API_KEY` | ✅ | — | Your API key from generattiv.art, starts with `gnv_` |
| `CHARACTER_ID` | ✅ | — | Numeric ID of the Generattiv character to act as |
| `CHARACTER_NAME` | optional | *(empty)* | Bot activates when this name is typed in chat. Skip if you only want @-mention triggering. |
| `OTHER_CHARACTER_NAMES` | optional | *(empty)* | Comma-separated sibling character names. When typed, this bot yields the channel to the other character. |
| `IDLE_DEACTIVATE_SEC` | optional | `30` | Seconds of user silence before the bot drops the channel |
| `COOLDOWN_MS` | optional | `2500` | Per-user reply cooldown |
| `HISTORY_LIMIT` | optional | `20` | How many recent messages to include as context |
| `GENERATTIV_API_BASE` | optional | `https://generattiv.art` | API host — only change for local testing |

## How the bot behaves

**Triggers** (any one wakes the bot in a guild channel):
1. **DM** — the bot always replies in DMs.
2. **@-mention** — `@YourBot what's up?` triggers a reply.
3. **Name-mention** (only if `CHARACTER_NAME` is set) — `Hey Ari, what's up?` triggers Ari.

**Booth mode** (DM-like continuity in a guild channel):
- After the first trigger from a user, the bot "claims" the channel for that user.
- Every subsequent message from that user → automatic reply (no need to @-mention again).
- After `IDLE_DEACTIVATE_SEC` of user silence, the bot drops the claim. To re-engage, mention/name the bot again.

**Sibling character yielding** (only if `OTHER_CHARACTER_NAMES` is set):
- If the user types one of the sibling names instead of yours, this bot drops the channel so the sibling can take over.
- Useful when multiple character bots share a server.

**Per-user cooldown** — 2.5 s by default. Prevents flooding the chat API if a single user spams.

## Discord application setup

When you create your Discord app:

1. **Bot tab** → *Reset Token* → copy and paste into `.env`.
2. **Bot tab** → make sure the bot has *Send Messages*, *Read Message History*, *Use Slash Commands* (optional).
3. **OAuth2 → URL Generator** → tick scopes `bot` + `applications.commands` → tick permissions:
   - Send Messages
   - Send Messages in Threads
   - Embed Links
   - Attach Files
   - Read Message History
   - Use External Emojis
   - Add Reactions
4. Copy the generated URL → open it as a server admin → authorize.

> **You do NOT need to enable Message Content Intent.**
> Discord automatically grants message content for DMs and @-mentions, which
> are the only triggers this bot uses. Skipping this saves you a portal
> toggle and avoids the "intent verification" hassle at scale.

## Deploying

### Bare metal / VPS with pm2

```bash
npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
pm2 startup     # enable autorestart on boot
```

Logs: `pm2 logs character-bot`

### Docker

```bash
docker build -t Discord-AI-Character .
docker run -d --restart unless-stopped \
  -e DISCORD_TOKEN=… \
  -e GENERATTIV_API_KEY=… \
  -e CHARACTER_ID=1 \
  -e CHARACTER_NAME=Ari \
  --name riya-bot \
  Discord-AI-Character
```

### Railway / Render / Fly.io / etc.

These hosts auto-detect Node projects from `package.json`:

1. Connect your fork to the host.
2. Set the env vars (`DISCORD_TOKEN`, `GENERATTIV_API_KEY`, `CHARACTER_ID`) in their dashboard.
3. Deploy.

The bot is a long-lived process (it holds a Discord gateway connection), so
use a "background worker" / "always-on service" / "web service" plan, not a
serverless-function plan.

## Costs

- **Discord** — free.
- **Generattiv inference** — billed per message against the API key owner's Generattiv account. Pricing at [generattiv.art/pricing](https://generattiv.art/pricing).
- **Your hosting** — varies. The bot uses ~80 MB RAM idle and almost no CPU between messages. A `$5/month` VPS or a free-tier Railway hobby plan is enough for hundreds of users.

## How chat works under the hood

When a user messages the bot:

1. The bot collects the message + the last 20 messages of history for that (channel, user) pair.
2. POSTs to `https://generattiv.art/api/v1/chat`:
   ```json
   {
     "character_id": 5,
     "message": "hi",
     "history": [{"role": "user", "content": "..."}, ...],
     "user_name": "John",
     "external_user_id": "discord:1234..."
   }
   ```
3. Generattiv runs the character's prompt through the LLM, deducts credits from your account, and returns:
   ```json
   { "reply": "...", "character_name": "Riya", "bot_avatar_url": "https://..." }
   ```
4. The bot sends the reply to Discord.

If the API returns an error (out of credits, invalid key, rate limited, etc.) the bot posts a contextual fallback message instead of crashing.

## Customization

This is your code — fork it and change anything. Common tweaks:

- **Different intents** — `src/bot.js` lists Discord intents. Enable
  `GatewayIntentBits.MessageContent` if you want to respond to *every*
  channel message instead of mention-only. Requires enabling Message
  Content Intent in the Developer Portal first.
- **Different reply style** — strip the `slice(0, 1990)` truncation,
  enable embeds, add buttons, attach images, etc.
- **Slash commands** — `discord.js` supports them; the template doesn't
  ship any but it's a 20-line add.
- **Persistence** — add `fs.writeFileSync` calls in `appendHistory` /
  `setActive` to persist state across restarts.
- **Multiple characters in one bot** — point at different `character_id`s
  per channel or per user, depending on context.

## Troubleshooting

**Bot logs `Used disallowed intents` on startup**
You're requesting `MessageContent` without enabling it in the Developer
Portal. Either remove the intent from the `Client({ intents: [...] })` call
in `src/bot.js`, or toggle *Message Content Intent* on in the Bot tab.

**Bot is online but doesn't reply**
- Check that the bot has access to the channel (server permissions).
- Check the logs — message events arriving but `cleanContent` empty means
  the user mentioned only the bot with no other text. The bot treats those
  as "Hi!" by default.
- Verify `GENERATTIV_API_KEY` is set and starts with `gnv_`. Run the
  diagnostic curl in this README's first section.

**API returns 401 `key_revoked`**
Generate a new API key at
[generattiv.art/settings/discord-bots](https://generattiv.art/settings/discord-bots),
update `.env`, restart.

**API returns 402 `insufficient_credits`**
Top up at [generattiv.art/billing](https://generattiv.art/billing).

**Bot replies feel laggy**
Reduce `HISTORY_LIMIT` (less context per call = faster LLM response). The
runner-hosted bots use 20; you can drop to 10 for snappier replies.

## Testing the API directly

You can test the Generattiv chat API without running the bot at all:

```bash
curl -X POST https://generattiv.art/api/v1/chat \
  -H "Authorization: Bearer gnv_…YOUR_KEY…" \
  -H "Content-Type: application/json" \
  -d '{
    "character_id": 1,
    "message": "hey",
    "user_name": "tester",
    "history": []
  }'
```

If you get a `{"reply": "..."}` back, the API is healthy and your key works.

## License

MIT — see [LICENSE](./LICENSE). You can fork, modify, and self-distribute
freely. The Generattiv API itself has its own [Terms of Service](https://generattiv.art/privacy).

## Support

- Bug in the template? [Open an issue](https://github.com/Generattiv/Discord-AI-Character/issues)
- Account / billing / API key questions? Email or panel chat at [generattiv.art](https://generattiv.art).
- Discord community? *(add link here once you have one)*

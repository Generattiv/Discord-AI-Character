/**
 * Single-character Discord bot — talks to the Generattiv chat API.
 *
 * Behavior:
 *  - Replies to DMs.
 *  - Replies to @-mentions in any channel it can see.
 *  - When CHARACTER_NAME is set: replies whenever the user types that name
 *    in a channel (case-insensitive whole word). Activates that channel
 *    for the user — subsequent messages from the same user in the same
 *    channel get a reply for IDLE_DEACTIVATE_SEC of conversation continuity.
 *  - When the user names OTHER_CHARACTER_NAMES (a sibling character): yields
 *    the channel so the other bot can take over.
 *
 * Discord MessageContent intent is NOT requested — Discord auto-grants
 * message content for DMs and @-mentions (which are this bot's only
 * triggers if you don't set CHARACTER_NAME). Setting CHARACTER_NAME still
 * works for guild messages because the channel-message text comes through
 * for those.
 */

const {
  Client,
  GatewayIntentBits,
  Partials,
  Events,
} = require('discord.js');
const chatService = require('./chatService');

// ─── Config ────────────────────────────────────────────────────────────────
const HISTORY_LIMIT      = parseInt(process.env.HISTORY_LIMIT || '20', 10);
const COOLDOWN_MS        = parseInt(process.env.COOLDOWN_MS   || '2500', 10);
const IDLE_DEACTIVATE_MS = parseInt(process.env.IDLE_DEACTIVATE_SEC || '30', 10) * 1000;
const MIN_THINKING_MS    = 700;          // visible "typing" floor

const OWN_NAME = (process.env.CHARACTER_NAME || '').trim();
const OTHER_NAMES = (process.env.OTHER_CHARACTER_NAMES || '')
  .split(',').map((s) => s.trim()).filter(Boolean);

// ─── In-memory state ───────────────────────────────────────────────────────
// channelId → userId who currently owns the channel (booth-mode).
const activeChannels = new Map();
const idleTimers     = new Map();
// `${channelId}:${userId}` → { history: [{role, content}], lastAt }
const sessions       = new Map();
// userId → ts of last reply (per-user cooldown).
const lastReply      = new Map();

function sessionKey(channelId, userId) { return `${channelId}:${userId}`; }
function getSession(channelId, userId) {
  const key = sessionKey(channelId, userId);
  const existing = sessions.get(key);
  if (existing) return existing;
  const fresh = { history: [], lastAt: Date.now() };
  sessions.set(key, fresh);
  return fresh;
}
function appendHistory(session, role, content) {
  session.history.push({ role, content });
  if (session.history.length > HISTORY_LIMIT) {
    session.history.splice(0, session.history.length - HISTORY_LIMIT);
  }
  session.lastAt = Date.now();
}

function setActive(channelId, userId) { activeChannels.set(channelId, userId); }
function delActive(channelId)         { activeChannels.delete(channelId); }
function clearIdle(channelId) {
  const t = idleTimers.get(channelId);
  if (t) { clearTimeout(t); idleTimers.delete(channelId); }
}
function scheduleIdle(channelId, userId) {
  clearIdle(channelId);
  const handle = setTimeout(() => {
    if (activeChannels.get(channelId) === userId) delActive(channelId);
    idleTimers.delete(channelId);
  }, IDLE_DEACTIVATE_MS);
  if (handle.unref) handle.unref();
  idleTimers.set(channelId, handle);
}

function matchesName(content, name) {
  if (!content || !name) return false;
  return new RegExp(`(^|[^\\w])${name}(?![\\w])`, 'i').test(content);
}
// Returns 'self', 'other', or null based on which exact character name was named.
function classifyNameMention(content) {
  if (!content || (!OWN_NAME && OTHER_NAMES.length === 0)) return null;
  const allNames = OWN_NAME ? [OWN_NAME, ...OTHER_NAMES] : OTHER_NAMES;
  const found = allNames.filter((n) => matchesName(content, n));
  if (found.length !== 1) return null;
  return found[0].toLowerCase() === OWN_NAME.toLowerCase() ? 'self' : 'other';
}

function stripBotMention(content, botId) {
  return content.replace(new RegExp(`<@!?${botId}>`, 'g'), '').trim();
}

// ─── Discord client ────────────────────────────────────────────────────────
function makeClient() {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.DirectMessages,
      // No GatewayIntentBits.MessageContent — Discord auto-grants content
      // for DMs + @-mentions, which are the only triggers we use. Letting
      // users skip this means they don't have to flip the privileged-intent
      // toggle in the Developer Portal for their bot.
    ],
    partials: [Partials.Channel, Partials.Message],
  });
}

async function handleMessage(client, message) {
  if (message.author.bot) return;
  if (!message.content || !message.content.trim()) return;

  const isDM       = !message.guild;
  const isMention  = message.guild && message.mentions.users.has(client.user.id);

  // Cross-character routing for guilds.
  if (message.guild) {
    const cls = classifyNameMention(message.content);
    if (cls === 'self' || isMention) {
      setActive(message.channel.id, message.author.id);
    } else if (cls === 'other') {
      delActive(message.channel.id);
      return;
    }
  }

  const isActiveBooth = message.guild
    && activeChannels.get(message.channel.id) === message.author.id;
  const isNameCalled  = message.guild && OWN_NAME && matchesName(message.content, OWN_NAME);

  if (!isDM && !isMention && !isNameCalled && !isActiveBooth) return;

  if (message.guild) clearIdle(message.channel.id);

  // Per-user cooldown.
  const userId = message.author.id;
  const last = lastReply.get(userId) || 0;
  if (Date.now() - last < COOLDOWN_MS) return;
  lastReply.set(userId, Date.now());

  let cleanContent = isMention
    ? stripBotMention(message.content, client.user.id)
    : message.content.trim();
  // Mention-only / name-only first message → greet.
  if (!cleanContent) {
    if (isMention || isNameCalled) cleanContent = 'Hi!';
    else return;
  }

  const displayName = message.member?.displayName
    || message.author.globalName
    || message.author.username;
  const session = getSession(message.channel.id, userId);

  // Typing indicator while we wait for the API.
  let typingInterval;
  const typingStartedAt = Date.now();
  if (message.channel?.sendTyping) {
    try {
      await message.channel.sendTyping();
      typingInterval = setInterval(
        () => message.channel.sendTyping().catch(() => {}),
        8000,
      );
    } catch {}
  }
  const settleTyping = async () => {
    const elapsed = Date.now() - typingStartedAt;
    if (elapsed < MIN_THINKING_MS) await new Promise((r) => setTimeout(r, MIN_THINKING_MS - elapsed));
  };

  try {
    appendHistory(session, 'user', cleanContent);
    const result = await chatService.sendMessage(session.history, cleanContent, displayName, userId);
    appendHistory(session, 'assistant', result.reply);

    const reply = (result.reply || '...').slice(0, 1990);
    await settleTyping();
    if (isDM) {
      await message.channel.send({ content: reply });
    } else {
      await message.reply({ content: reply, allowedMentions: { repliedUser: false } });
      scheduleIdle(message.channel.id, userId);
    }
  } catch (err) {
    const cls = err.classification;
    console.error('[bot] reply failed', { err: err.message, classification: cls, status: err.response?.status });
    try {
      await settleTyping();
      let fallback;
      if (cls === 'insufficient_credits') {
        fallback = '*(I want to chat but my Generattiv account is out of credits — the bot operator needs to top up.)*';
      } else if (cls === 'auth_required') {
        fallback = '*(My API key is invalid or revoked — bot operator needs to fix it.)*';
      } else if (cls === 'rate_limited') {
        fallback = '*(Too many messages too fast — give me a moment.)*';
      } else {
        fallback = '*(Quiet for a moment — try again in a sec.)*';
      }
      await (isDM
        ? message.channel.send({ content: fallback })
        : message.reply({ content: fallback, allowedMentions: { repliedUser: false } }));
    } catch {}
  } finally {
    if (typingInterval) clearInterval(typingInterval);
  }
}

async function start() {
  const token = process.env.DISCORD_TOKEN;
  if (!token) {
    console.error('DISCORD_TOKEN missing — set it in .env');
    process.exit(1);
  }

  const client = makeClient();

  client.once(Events.ClientReady, (c) => {
    console.log(`[bot] online as ${c.user.tag}`);
    if (OWN_NAME)        console.log(`[bot] character name: "${OWN_NAME}" (typing it will activate the bot)`);
    if (OTHER_NAMES.length) console.log(`[bot] will yield to: ${OTHER_NAMES.join(', ')}`);
  });

  client.on(Events.MessageCreate, (m) => {
    handleMessage(client, m).catch((err) => console.error('[bot] handler error:', err.message));
  });

  await client.login(token);
}

module.exports = { start };

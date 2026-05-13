/**
 * chatService — wraps the Generattiv public chat API.
 *
 *   POST https://generattiv.art/api/v1/chat
 *   Authorization: Bearer gnv_…
 *
 * Authenticates with the dev's API key. Credits are deducted from the API-
 * key owner's Generattiv account (not from end users chatting on Discord),
 * so the bot operator pays for what their bot generates.
 *
 * Returns:
 *   {
 *     reply: string,
 *     character_name: string,
 *     bot_avatar_url: string | null,
 *     ...
 *   }
 *
 * Throws an Error with a `classification` field for common cases:
 *   - 'insufficient_credits'  → operator's account is out of credits
 *   - 'auth_required'         → API key invalid or revoked
 *   - 'rate_limited'          → too many requests
 *   - 'upstream_error'        → generattiv.art is having a bad day
 */

const axios = require('axios');

const API_BASE = process.env.GENERATTIV_API_BASE || 'https://generattiv.art';
const API_KEY  = process.env.GENERATTIV_API_KEY || '';
const CHARACTER_ID = parseInt(process.env.CHARACTER_ID || '0', 10);

if (!API_KEY)      throw new Error('GENERATTIV_API_KEY is required (set in .env)');
if (!CHARACTER_ID) throw new Error('CHARACTER_ID is required (set in .env)');
if (!API_KEY.startsWith('gnv_')) {
  console.warn('[chatService] GENERATTIV_API_KEY does not start with "gnv_" — is it pasted correctly?');
}

const client = axios.create({
  baseURL: API_BASE,
  timeout: 60000,
  headers: {
    'Authorization': `Bearer ${API_KEY}`,
    'Content-Type': 'application/json',
  },
});

function classifyError(err) {
  const status = err?.response?.status;
  const code   = err?.response?.data?.error;
  if (code === 'insufficient_credits' || status === 402) return 'insufficient_credits';
  if (code === 'unauthorized' || code === 'key_revoked' || status === 401) return 'auth_required';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'upstream_error';
  return null;
}

/**
 * The Generattiv chat API rewrites stage directions like `*looks up*` to
 * underlined-then-colon (`__looks up__:`) for cleaner Discord rendering;
 * the API does that server-side. We don't need to re-style here.
 */
async function sendMessage(history, userMessage, displayName, discordUserId) {
  const payload = {
    character_id:    CHARACTER_ID,
    message:         userMessage,
    user_name:       displayName || '',
    history:         (history || []).slice(-20).map((h) => ({ role: h.role, content: h.content })),
    external_user_id: discordUserId ? `discord:${discordUserId}` : undefined,
  };

  try {
    const { data } = await client.post('/api/v1/chat', payload);
    return {
      reply:          data?.reply || data?.message || '...',
      character_name: data?.character_name || null,
      bot_avatar_url: data?.bot_avatar_url || null,
    };
  } catch (err) {
    err.classification = classifyError(err);
    throw err;
  }
}

module.exports = { sendMessage };

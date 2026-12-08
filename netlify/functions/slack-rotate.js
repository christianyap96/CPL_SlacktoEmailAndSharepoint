/**
 * slack-rotate.js — Netlify serverless function
 *
 * Exchanges a Slack refresh token for a new access + refresh token pair.
 * Uses SLACK_CLIENT_ID and SLACK_CLIENT_SECRET from Netlify env vars —
 * credentials never leave the server or appear in the DT workflow JSON.
 *
 * Called by the DT workflow's rotate_token JS task each week before
 * fetching Slack List items.
 *
 * POST /.netlify/functions/slack-rotate
 * Body: { "refresh_token": "xoxe-1-..." }
 *
 * Response 200: { "access_token": "xoxe.xoxp-1-...", "refresh_token": "xoxe-1-..." }
 * Response 400: { "error": "slack_error_code" }
 */
exports.handler = async (event) => {
  // Only allow POST
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'method_not_allowed' }) };
  }

  let refresh_token;
  try {
    ({ refresh_token } = JSON.parse(event.body || '{}'));
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: 'invalid_json' }) };
  }

  if (!refresh_token || typeof refresh_token !== 'string') {
    return { statusCode: 400, body: JSON.stringify({ error: 'missing_refresh_token' }) };
  }

  const clientId     = process.env.SLACK_CLIENT_ID;
  const clientSecret = process.env.SLACK_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    console.error('Missing SLACK_CLIENT_ID or SLACK_CLIENT_SECRET env vars');
    return { statusCode: 500, body: JSON.stringify({ error: 'server_misconfigured' }) };
  }

  const params = new URLSearchParams({
    client_id:     clientId,
    client_secret: clientSecret,
    grant_type:    'refresh_token',
    refresh_token
  });

  let slackRes, slackData;
  try {
    slackRes  = await fetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    });
    slackData = await slackRes.json();
  } catch (e) {
    console.error('Slack API fetch failed:', e);
    return { statusCode: 502, body: JSON.stringify({ error: 'upstream_error', detail: e.message }) };
  }

  if (!slackData.ok) {
    console.error('Slack token rotation error:', slackData.error);
    return { statusCode: 400, body: JSON.stringify({ error: slackData.error }) };
  }

  // User token rotation: tokens are under authed_user; bot tokens are at top level
  const newAccessToken  = slackData.authed_user?.access_token  ?? slackData.access_token;
  const newRefreshToken = slackData.authed_user?.refresh_token ?? slackData.refresh_token;

  if (!newAccessToken) {
    console.error('No access_token in Slack response:', JSON.stringify(slackData).substring(0, 300));
    return { statusCode: 500, body: JSON.stringify({ error: 'no_access_token_in_response' }) };
  }

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      access_token:  newAccessToken,
      refresh_token: newRefreshToken ?? null
    })
  };
};

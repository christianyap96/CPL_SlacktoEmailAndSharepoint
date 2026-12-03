// Proxies Slack API calls from the browser to avoid CORS restrictions.
// The browser sends: POST /.netlify/functions/slack-proxy
// Body: { method: "slackLists.items.list", token: "xoxp-...", params: { list_id: "..." } }

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch (e) {
    return { statusCode: 400, body: 'Invalid JSON' };
  }

  const { method, token, params } = body;

  if (!method || !token) {
    return { statusCode: 400, body: 'Missing method or token' };
  }

  // Allowlist of permitted Slack methods
  const ALLOWED = ['slackLists.items.list', 'slackLists.list', 'slackLists.info'];
  if (!ALLOWED.includes(method)) {
    return { statusCode: 403, body: 'Method not allowed: ' + method };
  }

  // Token must be a user token
  if (!token.startsWith('xoxp-') && !token.startsWith('xoxe.xoxp-')) {
    return { statusCode: 403, body: 'Only user tokens (xoxp-) are permitted' };
  }

  try {
    const resp = await fetch('https://slack.com/api/' + method, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(params || {}),
    });

    const data = await resp.json();

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': process.env.SITE_URL || '*',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
      body: JSON.stringify(data),
    };
  } catch (err) {
    return { statusCode: 502, body: JSON.stringify({ ok: false, error: err.message }) };
  }
};

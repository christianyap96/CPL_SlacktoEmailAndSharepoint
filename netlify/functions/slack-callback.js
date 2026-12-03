// Netlify Function: slack-callback.js
// Exchanges the Slack OAuth code for a user token.
// Set these in Netlify dashboard → Site Settings → Environment Variables:
//   SLACK_CLIENT_ID     — api.slack.com/apps → your app → Basic Information
//   SLACK_CLIENT_SECRET — same page (never commit this)
//   SITE_URL            — e.g. https://your-site.netlify.app

exports.handler = async (event) => {
  const { code, error } = event.queryStringParameters || {};

  if (error) return redirect(`/?auth_error=${encodeURIComponent(error)}`);
  if (!code)  return redirect('/?auth_error=missing_code');

  try {
    const params = new URLSearchParams({
      client_id:     process.env.SLACK_CLIENT_ID,
      client_secret: process.env.SLACK_CLIENT_SECRET,
      code,
      redirect_uri:  `${process.env.SITE_URL}/.netlify/functions/slack-callback`,
    });

    const resp = await fetch('https://slack.com/api/oauth.v2.access', {
      method:  'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:    params.toString(),
    });

    const data = await resp.json();
    if (!data.ok) return redirect(`/?auth_error=${encodeURIComponent(data.error)}`);

    // User token is in authed_user.access_token for user-scoped OAuth flows
    const token        = data.authed_user?.access_token || '';
    const refreshToken = data.authed_user?.refresh_token || '';
    const uid          = data.authed_user?.id || '';

    // Return via URL fragment (#) — fragments are never sent to servers
    return redirect(`/#token=${encodeURIComponent(token)}&refresh=${encodeURIComponent(refreshToken)}&uid=${uid}`);
  } catch (err) {
    return redirect(`/?auth_error=${encodeURIComponent(err.message)}`);
  }
};

function redirect(loc) {
  return { statusCode: 302, headers: { Location: loc }, body: '' };
}

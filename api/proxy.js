// Vercel serverless proxy. Keeps the Google Apps Script endpoint out of browser code.
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }
  const gasUrl = process.env.GAS_WEB_APP_URL;
  if (!gasUrl || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(gasUrl)) {
    return res.status(500).json({ ok: false, error: 'GAS_WEB_APP_URL is missing or invalid in Vercel environment variables.' });
  }
  try {
    const upstream = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(req.body || {})
    });
    const text = await upstream.text();
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error('Google Apps Script did not return JSON. Confirm the Web App deployment is accessible to anyone.'); }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(upstream.ok ? 200 : upstream.status).json(data);
  } catch (error) {
    return res.status(502).json({ ok: false, error: error.message || 'Could not reach Google Apps Script.' });
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).setHeader('Allow', 'POST').end();
  const key = process.env.ZHIPU_API_KEY;
  if (!key) return res.status(503).json({ error: '服务端尚未设置 ZHIPU_API_KEY' });

  try {
    const upstream = await fetch('https://open.bigmodel.cn/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(req.body),
    });
    return res.status(upstream.status).json(await upstream.json());
  } catch {
    return res.status(502).json({ error: '模型服务暂时不可用' });
  }
}

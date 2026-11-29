export default function handler(req: any, res: any): void {
  res.setHeader('Cache-Control', 'no-store');
  const gate = process.env.MEMORY_TOKEN;
  if (!gate) {
    res.status(503).json({ error: 'Passcode not configured on the server' });
    return;
  }
  if (req.headers['x-jarvis-key'] !== gate) {
    res.status(401).json({ error: 'Passcode required' });
    return;
  }
  res.status(200).json({ ok: true });
}

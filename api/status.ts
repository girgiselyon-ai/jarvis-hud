/** Tells the HUD whether the server holds a Gemini key. Never returns the key. */
export default function handler(_req: unknown, res: any): void {
  res.status(200).json({
    configured: Boolean(process.env.API_KEY),
    liveModel: process.env.LIVE_MODEL ?? null,
  });
}

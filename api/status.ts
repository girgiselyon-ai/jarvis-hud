/** Tells the HUD whether the server holds a Gemini key. Never returns the key. */
export default function handler(_req: unknown, res: any): void {
  res.status(200).json({
    configured: Boolean(process.env.GROQ_API_KEY ?? process.env.API_KEY),
    provider: 'groq',
    model: process.env.GROQ_MODEL ?? 'llama-3.3-70b-versatile',
  });
}

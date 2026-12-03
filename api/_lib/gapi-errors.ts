/** Turns Google's "API not enabled in the Cloud project" error into a plain, actionable sentence.
 *  The project number is the digits at the start of the OAuth client id (not a secret). */
export const GAPI_SERVICES: Record<string, string> = {
  'sheets.googleapis.com': 'Google Sheets API',
  'docs.googleapis.com': 'Google Docs API',
  'tasks.googleapis.com': 'Google Tasks API',
  'analyticsdata.googleapis.com': 'Google Analytics Data API',
  'analyticsadmin.googleapis.com': 'Google Analytics Admin API',
  'youtube.googleapis.com': 'YouTube Data API v3',
  'gmail.googleapis.com': 'Gmail API',
  'calendar-json.googleapis.com': 'Google Calendar API',
};

export function gapiFailText(label: string, j: any, status: number, service: string): string {
  const msg = String(j?.error?.message ?? '');
  const details: any[] = Array.isArray(j?.error?.details) ? j.error.details : [];
  const disabled = status === 403 && (details.some((d) => d?.reason === 'SERVICE_DISABLED') || /has not been used in project|is disabled|API has not been enabled/i.test(msg));
  if (disabled) {
    const proj = (String(process.env.GOOGLE_CLIENT_ID ?? '').match(/^(\d{6,})-/) ?? [])[1];
    const name = GAPI_SERVICES[service] ?? service;
    const link = `https://console.cloud.google.com/apis/library/${service}${proj ? `?project=${proj}` : ''}`;
    return `API_NOT_ENABLED: the ${name} is switched off in the Google Cloud project${proj ? ` (project number ${proj})` : ''}. One-time fix: open ${link} and press ENABLE, wait a minute, then ask again. Nothing was changed.`;
  }
  return `${label} said ${status}${msg ? `: ${msg.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`;
}

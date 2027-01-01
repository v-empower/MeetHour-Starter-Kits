// Loads the Meet Hour External API script ({scriptUrl}?apiKey=...) once and gives its MeetHourExternalAPI class.
import type { Join } from './kit';

/** The parts of the Meet Hour External API the kit uses. */
export interface MeetHourApi {
  on(event: string, listener: (...args: unknown[]) => void): void;
  dispose(): void;
}
export type MeetHourExternalAPI = new (domain: string, options: Record<string, unknown>) => MeetHourApi;

declare global {
  interface Window { MeetHourExternalAPI?: MeetHourExternalAPI }
}

let loading: Promise<MeetHourExternalAPI> | null = null;

export function loadExternalApi(join: Join): Promise<MeetHourExternalAPI> {
  if (window.MeetHourExternalAPI) return Promise.resolve(window.MeetHourExternalAPI);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.async = true;
      script.src = `${join.scriptUrl}${join.scriptUrl.includes('?') ? '&' : '?'}apiKey=${encodeURIComponent(join.apiKey || '')}`;
      script.onload = () => (window.MeetHourExternalAPI ? resolve(window.MeetHourExternalAPI) : reject(new Error('The Meet Hour meeting script did not start.')));
      script.onerror = () => {
        loading = null;
        script.remove();
        reject(new Error(`The Meet Hour meeting script could not be loaded (${join.scriptUrl}).`));
      };
      document.head.appendChild(script);
    });
  }
  return loading;
}

export const FLOW_HOME = 'https://flow.google.com/';

const PROJECT_PATH = /^https:\/\/flow\.google\.com\/project\/([0-9a-f-]{36})/;

export function projectUrl(projectId: string): string {
  return `${FLOW_HOME}project/${projectId}`;
}

export function projectIdFromUrl(url: string): string | null {
  return PROJECT_PATH.exec(url)?.[1] ?? null;
}

export function isFlowUrl(url: string): boolean {
  return url.startsWith(FLOW_HOME);
}

export function isSignInUrl(url: string): boolean {
  return url.startsWith('https://accounts.google.com/');
}

import { parseArgs } from 'node:util';

export interface WorkerOptions {
  profileDir: string;
  show: boolean;
}

export function readWorkerOptions(argv: string[]): WorkerOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      profile: { type: 'string' },
      show: { type: 'boolean', default: false },
    },
    strict: true,
  });
  if (!values.profile) {
    throw new Error('Missing required --profile <dir> argument');
  }
  return { profileDir: values.profile, show: values.show };
}

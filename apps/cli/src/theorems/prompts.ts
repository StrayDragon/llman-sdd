export interface PromptChoice<T extends string> {
  name: string;
  value: T;
}

export interface InputOptions {
  default?: string;
  validate?: (value: string) => true | string;
}

export interface SelectOptions<T extends string> {
  default?: T;
}

export interface ConfirmOptions {
  default?: boolean;
}

export interface EditorOptions {
  default?: string;
}

export interface TheoremPromptPort {
  input(message: string, options?: InputOptions): Promise<string>;
  select<T extends string>(
    message: string,
    choices: readonly PromptChoice<T>[],
    options?: SelectOptions<T>,
  ): Promise<T>;
  confirm(message: string, options?: ConfirmOptions): Promise<boolean>;
  editor(message: string, options?: EditorOptions): Promise<string>;
}

export class PromptAborted extends Error {
  constructor() {
    super('prompt aborted by human');
    this.name = 'PromptAborted';
  }
}

/** True when the thrown value is a prompt interruption rather than a bug. */
export function isPromptAborted(error: unknown): boolean {
  if (error instanceof PromptAborted) return true;
  if (typeof error !== 'object' || error === null) return false;
  return 'name' in error && (error as { name: unknown }).name === 'ExitPromptError';
}

async function guarded<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (isPromptAborted(error)) throw new PromptAborted();
    throw error;
  }
}

export async function makeInquirerPromptPort(): Promise<TheoremPromptPort> {
  const { input, select, confirm, editor } = await import('@inquirer/prompts');
  return {
    input: (message, options = {}) =>
      guarded(
        input({
          message,
          ...(options.default === undefined ? {} : { default: options.default }),
          ...(options.validate === undefined ? {} : { validate: options.validate }),
        }),
      ),
    select: (async (message: string, choices: readonly PromptChoice<string>[], options = {}) =>
      guarded(
        select({
          message,
          choices: [...choices],
          ...(options.default === undefined ? {} : { default: options.default }),
        }),
      )) as TheoremPromptPort['select'],
    confirm: (message, options = {}) => guarded(confirm({ message, ...options })),
    editor: (message, options = {}) => guarded(editor({ message, ...options })),
  };
}

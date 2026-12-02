// Human prompt port for the interactive theorem write commands (validation r190).
//
// One narrow interface sits between the wizard and whichever prompt library is
// in use, so every interactive path can be driven by a scripted fake in unit
// tests without a terminal. The real implementation is the only place that
// imports @inquirer/prompts; nothing below it knows the library exists.

export interface PromptChoice<T extends string> {
  name: string;
  value: T;
}

export interface InputOptions {
  default?: string;
  // Returns an error string to reject the entry, or true when it is valid.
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

// The four interactions every write command needs. Implementations MUST throw
// PromptAborted when the human interrupts the prompt (Ctrl+C).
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

// The human interrupted the prompt; every caller funnels this into a clean
// cancelled exit that leaves the original file untouched.
export class PromptAborted extends Error {
  constructor() {
    super('prompt aborted by human');
    this.name = 'PromptAborted';
  }
}

// True when the thrown value is a prompt interruption rather than a bug.
export function isPromptAborted(error: unknown): boolean {
  if (error instanceof PromptAborted) return true;
  if (typeof error !== 'object' || error === null) return false;
  return 'name' in error && (error as { name: unknown }).name === 'ExitPromptError';
}

// Wrap one inquirer call so Ctrl+C becomes PromptAborted.
async function guarded<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (isPromptAborted(error)) throw new PromptAborted();
    throw error;
  }
}

// The real terminal implementation (@inquirer/prompts).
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
    // The generic only exists to give callers a typed result; inquirer itself is
    // untyped at this seam, so the value is widened here and narrowed by callers.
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

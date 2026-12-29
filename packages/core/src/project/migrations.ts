/**
 * Per-version migration registry (project migrate, migrate-prompt-per-version):
 * each release declares its own migration items, and a range query `(from, to]`
 * aggregates every registered version in between. Prompt bodies are English
 * per the house language convention (CLI output language) and are meant to be
 * handed to any agent verbatim — steps are executable commands, checks are
 * user-verifiable assertions. Pure: no IO, no clock.
 */
import { compareSemver as compareVersions } from '../util/semver.ts';

export { compareVersions };

export interface MigrationItem {
  title: string;
  /** Agent-executable commands, in order. */
  steps: readonly string[];
  /** Post-conditions the user (or the agent) can verify. */
  checks: readonly string[];
}

export interface MigrationDoc {
  /** Release version this migration set belongs to, `x.y.z`. */
  version: string;
  items: readonly MigrationItem[];
}

export const MIGRATIONS: readonly MigrationDoc[] = [
  {
    version: '0.8.0',
    items: [
      {
        title: 'Governance metadata retirement (`# reviewed-through:` stamp & `# scope:` header)',
        steps: [
          'Delete leftover `# scope:`, `# reviewed-through:`, and `# capability:` header comment lines under `llmanspec/specs/**` by hand. The one-shot command was removed and has no alias.',
          'Run `llman-sdd init --update` to refresh the managed AGENTS blocks and agent skills.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          'No `# scope:` / `# reviewed-through:` header lines remain under `llmanspec/specs/**`.',
          '`llman-sdd review` signal kinds are exactly unbound / locked / validate (no `stale`).',
          '`llman-sdd validate --specs --json` output carries no `staleness` key.',
          'A subsequent `llman-sdd` invocation prints no version-drift NOTE.',
        ],
      },
    ],
  },
  {
    version: '0.9.0',
    items: [
      {
        title: 'Retire `# capability:` header; assign spec ids from paths (r101)',
        steps: [
          'Delete leftover `# capability:` (and any remaining `# scope:` / `# reviewed-through:`) lines under `llmanspec/specs/**` by hand. The one-shot command was removed and has no alias.',
          'Ensure each `功能:` / `Feature:` title equals the assigned spec id (`llman-sdd list --specs` for ids).',
          'Run `llman-sdd init --update` to refresh managed skills and feature-contract guidance.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          'No `# capability:` lines remain under `llmanspec/specs/**`.',
          'Each spec file `功能:` title matches `llman-sdd show <spec-id>` id.',
          '`llman-sdd list --specs` reports stable ids for flat and directory layouts.',
        ],
      },
      {
        title: '`specs.check_transitions` removed — transition validation is tag-scoped',
        steps: [
          'Delete `specs.check_transitions` from `llmanspec/config.yaml` (any leftover value is stripped at load with a WARNING).',
          'Tag example tables that merely look like transition tables with `@no-transitions` on the scenario outline.',
          'Tag real transition tables whose column names miss the sniff aliases with `@transitions` to force validation.',
          'Run `llman-sdd spec transitions` for the authoritative aliases, tags and E1–E4 gates.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          '`llmanspec/config.yaml` carries no `specs.check_transitions` key and loading prints no strip WARNING.',
          'Untagged example tables hitting at least two of the from/event/to alias families pass E1–E4.',
        ],
      },
      {
        title: 'init locale precedence chain and per-workspace `--update` sweep',
        steps: [
          'Add an explicit `locale:` key to `llmanspec/config.yaml` (e.g. `locale: zh-Hans`) to pin the rendering language and silence the missing-key WARNING.',
          'Run `llman-sdd init --update` from any instance root — it refreshes managed blocks of every discovered root in the workspace (skills stay repo-root only).',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          '`llmanspec/config.yaml` carries an explicit `locale:` key; `init --update` prints no locale WARNING.',
          'Managed AGENTS.md blocks render in the configured locale across every workspace instance.',
        ],
      },
    ],
  },
  {
    version: '0.10.0',
    items: [
      {
        title:
          'Templates go zh-Hans single-track: the `en` tree is gone and unknown locales normalize to `zh-Hans`',
        steps: [
          'Optionally pin `locale: zh-Hans` in `llmanspec/config.yaml` — `en` and any unknown value now render Chinese.',
          'Run `llman-sdd init --update` and commit the refreshed managed AGENTS blocks and `.agents/skills/**`.',
          'Re-run `llman-sdd spec new <name>` where a skeleton dialect matters — it now emits `# language: zh-CN`.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          'No English-rendered managed block or skill remains after `init --update`.',
          '`llman-sdd spec new <name>` emits `# language: zh-CN`.',
          'A missing template resource makes `init` fail instead of silently skipping.',
        ],
      },
      {
        title:
          'Close-out gate tightened: a change whose contract is unchanged can no longer be closed out',
        steps: [
          'For a change that touches the contract, land and commit your `llmanspec/specs/**` edits on the bound branch before closing out.',
          'Set `needs_specs_change: false` in `proposal.md` frontmatter only when the change genuinely needs no contract edit.',
          'Keep `tasks.md` fully checked whenever the file exists.',
          'Run `llman-sdd change archive <id>` — the gate runs before any merge and writes nothing on failure.',
        ],
        checks: [
          '`llman-sdd change archive <id>` on a spec-unlanded change fails with zero writes.',
          'A change that landed its specs, or declared `needs_specs_change: false`, still closes out cleanly.',
        ],
      },
      {
        title:
          'Usage errors now exit 2 (bare parent groups, missing arguments, invalid enum values)',
        steps: [
          'Update scripts that keyed on exit code 1 for missing arguments or invalid enum values — those now exit 2.',
          'Expect bare invocation of the five pure parent groups (`change`, `spec`, `project`, `archive`, `index`) to print a usage error and exit 2; `config` keeps its overview action.',
          'Root bare invocation (`llman-sdd`) still exits 0, but help now goes to stdout.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          '`llman-sdd change` exits 2 and `llman-sdd` exits 0 with help on stdout.',
          '`llman-sdd list --sort bogus` exits 2 (previously 1); domain errors still exit 1.',
        ],
      },
      {
        title:
          'Read-only commands resolve the nearest instance root (`--directory` on every command)',
        steps: [
          'Note that `list`, `show`, `graph`, `review`, `config`, `index` and `context` now start from `--directory <path>` (default cwd) and walk up to the nearest instance root.',
          'Re-check scripts that invoked read-only commands from a subdirectory — they no longer return empty results or leak `ENOENT`.',
          'Use `--directory <path>` on any command to pin the root explicitly.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          'From a subdirectory, `llman-sdd list` and `llman-sdd config` match the repo-root output.',
          'With no instance root above, the error is `no llmanspec root at or above <path>` (never `ENOENT`).',
          'A single-root repo keeps byte-identical output.',
        ],
      },
      {
        title:
          '`--backend` normalization: empty values, case and the `page-index` alias are accepted',
        steps: [
          'No action required — an empty `--backend`, an empty `LLMAN_SDD_INDEX_BACKEND`, `PAGEINDEX`, `page-index` and padded values now all select the pageindex backend.',
          'Keep using `index rebuild --backend` / `context --backend` unchanged.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          '`llman-sdd index rebuild --backend page-index` and an empty `--backend` succeed (previously exit 1).',
          'A legacy `rag/` directory never satisfies pageindex freshness.',
        ],
      },
    ],
  },
  {
    version: '0.11.0',
    items: [
      {
        title: 'Frozen cards normalized to single-document YAML (no `---` fences)',
        steps: [
          'Run `llman-sdd project migrate frozen-cards-unfence --dry-run` to preview the legacy fenced cards.',
          'Run `llman-sdd project migrate frozen-cards-unfence` to rewrite them as fence-free single-document YAML (idempotent).',
          'Drop any `check-yaml` exemption you added for `llmanspec/changes/archive/*.yaml` — stock pre-commit accepts the cards as-is.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          'No `llmanspec/changes/archive/<YYYY-MM-DD>-<id>.yaml` card opens with a bare `---` line.',
          'The stock `check-yaml` hook (no `--allow-multiple-documents`, no exclude) passes on the archive directory.',
          '`llman-sdd graph --scope archived` shows the same frozen nodes and dependency edges as before.',
        ],
      },
      {
        title: 'Index and context commands removed',
        steps: [
          'Stop calling `llman-sdd index` and `llman-sdd context`. Both are unknown commands and have no aliases.',
          'Unset `LLMAN_SDD_INDEX_BACKEND`, `LLMAN_SDD_INDEX_CHAT_MODEL`, `LLMAN_SDD_INDEX_CHAT_API_HOST`, `LLMAN_SDD_INDEX_CHAT_API_KEY`, `LLMAN_SDD_INDEX_OPENAI_API_HOST`, and `LLMAN_SDD_INDEX_OPENAI_API_KEY` if you exported them.',
          'Locate specs with `llman-sdd list --specs` and read the `.feature` files.',
          'Leave `llmanspec/.context/pageindex/` in place if you want; nothing reads it. Delete that directory yourself when you no longer need it.',
          'The version stamp moved to `llmanspec/.sdd-state.json`. An existing `llmanspec/.context/sdd-state.json` is still read until the next `llman-sdd init --update`, which writes only the new path and does not delete the old file.',
          'Run `llman-sdd init --update` so installed skills stop mentioning index and context.',
        ],
        checks: [
          '`llman-sdd index` and `llman-sdd context` exit 2 as unknown commands.',
          '`llmanspec/.sdd-state.json` exists after `init --update` and contains `cli_version`.',
          'If `llmanspec/.context/sdd-state.json` was present, it is still on disk after the update.',
        ],
      },
      {
        title: 'Command surface: one close-out, one bind, top-level cold backup',
        steps: [
          'Replace `llman-sdd change finalize` with `llman-sdd change archive`. There is no alias. Close-out now also requires a clean tree and refuses `--force`.',
          'Replace `llman-sdd archive freeze` with `llman-sdd freeze`, and `llman-sdd archive thaw` with `llman-sdd thaw`. Flags are unchanged.',
          'Replace `llman-sdd change attach` with `llman-sdd change start`. On the default branch it creates `sdd/<id>`; on another local branch it binds the current checkout. `--force` rebinds.',
          'Replace `llman-sdd spec skeleton` with `llman-sdd spec new`.',
          'Stop calling `spec migrate-native`, `project migrate strip-legacy-headers`, `project migrate --kind`, and `--version-expr`. Those commands and flags are gone and have no aliases. Keep `project migrate prompt` and `project migrate frozen-cards-unfence`.',
          'Run `llman-sdd init --update` so installed skills name the new commands.',
        ],
        checks: [
          '`llman-sdd change finalize`, `llman-sdd change attach`, `llman-sdd spec skeleton`, and `llman-sdd archive` exit 2 as unknown commands.',
          '`llman-sdd change archive --help` lists `--no-check`, `--no-commit`, and `--dry-run`, and does not list `--force`.',
          '`llman-sdd freeze --help` and `llman-sdd thaw --help` succeed.',
        ],
      },
      {
        title: 'Skill discovery no longer uses extra_skills or a root AGENTS.md block',
        steps: [
          'Remove `extra_skills` from `llmanspec/config.yaml` if present. Leftover keys are ignored.',
          'Run `llman-sdd init --update`. It writes every built-in `llman-sdd-*` skill, leaves unprefixed custom skills, and strips an existing `LLMANSPEC` marker block from the repository-root `AGENTS.md` while keeping text outside the markers. It does not create a root `AGENTS.md` when none exists. `llmanspec/AGENTS.md` stays managed.',
          'Run `llman-sdd init --check`. Installed `llman-sdd-*` skills must share this CLI major and minor. On mismatch, run `llman-sdd init --update` again.',
        ],
        checks: [
          '`llman-sdd init --check` exits 0.',
          'The repository-root `AGENTS.md` has no `LLMANSPEC` markers. `llmanspec/AGENTS.md` still has its managed block.',
        ],
      },
      {
        title: 'Binary build defines use the DEV_BUILD prefix',
        steps: [
          'If a custom build script defines `process.env.LLMAN_SDD_VERSION`, `process.env.LLMAN_SDD_EMBEDDED_TEMPLATES`, or `process.env.LLMAN_SDD_EMBEDDED_7ZZ_WASM_B64`, rename those keys to `process.env.LLMAN_SDD_DEV_BUILD_VERSION`, `process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_TEMPLATES`, and `process.env.LLMAN_SDD_DEV_BUILD_EMBEDDED_7ZZ_WASM_B64`. The source literal must match the define key exactly.',
          'Leave `LLMAN_SDD_HARNESS_ACTIVE` unchanged. It is a runtime nested-run guard, not a compile define.',
        ],
        checks: [
          'A rebuilt binary reports this release from `llman-sdd --version`.',
          '`llman-sdd init` from that binary still renders skills, and `freeze` / `thaw` still round-trip.',
        ],
      },
    ],
  },
  {
    version: '0.12.0',
    items: [
      {
        title: 'Graph DSL: whitelist English tags, zh-Hans-only columns, and 0-step outlines',
        steps: [
          'Rewrite every graph Examples table under `llmanspec/specs/**`. Put exactly one whitelist tag on the scenario: `@state` (state machine), `@flow` (flowchart), `@nodes` (node attributes), or `@decision_table` (decision table). Untagged tables are no longer extracted.',
          'Use zh-Hans headers only: `@state` → `当前 | 触发 | 目标` (optional `条件 | 动作 | 执行方 | 边类型 | 元信息`); `@flow` → `当前步骤 | 分支 | 下一步` (optional `条件 | 动作 | 执行方 | 边类型 | 元信息 | 验证`); `@nodes` → `节点` plus optional `类型 | 引用 | 执行方 | 人类说明 | 完成标准`. Delete Given/When/Then placeholder steps on dialect outlines.',
          'Remove `@transitions` / `@states` / `@no-transitions` / `@ignore` / `@decision`. Replace `from/event/to/guard`, `初始状态/事件/目标状态/守卫`, `状态/子机/网关`, and remove the legacy `落地锚点` (`bind`) column on `@nodes`. Nest pointer column is `引用` with `@req:rN` or `@req:rN#<scene>`.',
          'Run `llman-sdd spec transitions`, `llman-sdd validate --specs --strict`, and `llman-sdd studio validate --specs`.',
        ],
        checks: [
          'No `@transitions`, `@states`, `@no-transitions`, `@ignore`, or `落地锚点` remain under `llmanspec/specs/**`.',
          '`llman-sdd spec transitions` prints `@flow @state @nodes @decision_table` and `当前` / `触发` / `目标`, and does not list `from` as a legal alias.',
          '`llman-sdd validate --specs --strict` and `llman-sdd studio validate --specs` exit 0.',
        ],
      },
      {
        title: '5 orthogonal domain skills and managed `llmanspec/AGENTS.md` block',
        steps: [
          'Run `llman-sdd init --update`. It atomically replaces legacy `llman-sdd-*` skills with the 5 orthogonal hubs (`llman-sdd-specs`, `llman-sdd-studio`, `llman-sdd-change`, `llman-sdd-review`, `llman-sdd-autopilot`), preserves custom non-`llman-sdd-` skills, and refreshes `llmanspec/AGENTS.md`.',
          'Optionally configure `review.handoff_mode` (`ask` default | `inline` | `file`) and `review.handoff_file` in `llmanspec/config.yaml` for single-session independent-reviewer handoffs.',
          'Run `llman-sdd init --check` to confirm skill and CLI minor-version parity.',
        ],
        checks: [
          '`.agents/skills/` contains the 5 `llman-sdd-*` hubs (with `playbooks/` and `references/`) and zero obsolete `llman-sdd-explore`/`propose`/`apply`/`verify`/`archive` directories.',
          'All non-`llman-sdd-` custom skills remain untouched.',
          '`llman-sdd init --check` exits 0.',
        ],
      },
      {
        title: 'Unified requirement coordinates (`@llmanspec:req:rN[#<scene>]` and `machineKey`)',
        steps: [
          'Replace any legacy `@llmanspec:machine:<key>` or bare `@llmanspec:rN` source comments with `@llmanspec:req:rN`, `@llmanspec:req:rN#<scene>`, or `@llmanspec:req:rN#"<scene with spaces>"`.',
          'Note `machineKey` in Studio now uses `rN#<scene>` (or `draft:<capability>#<scene>`). If stale local `.llman-sdd/studio/states/*.json` drafts use old 3-segment keys and have no pending edits, prune them with `llman-sdd studio state prune --all`.',
          'Run `llman-sdd studio validate --specs` and `llman-sdd validate --specs --strict`.',
        ],
        checks: [
          'No `@llmanspec:machine:` or bare `@llmanspec:rN` source comments remain.',
          '`llman-sdd studio validate --specs` exits 0.',
        ],
      },
      {
        title: 'Verification gates and `.uncomment.toml` idempotent protection',
        steps: [
          'Note `llman-sdd validate --check` now automatically runs `llman-sdd theorem check` alongside `specs.check_command` (and optional `specs.check_dangling_bdd_command`).',
          'Optionally set `specs.check_dangling_bdd_command` in `llmanspec/config.yaml` to enforce unused-step checks during `validate --check` and `change archive`.',
          'If the repository already has `.uncomment.toml` (or `.uncommentrc.toml` / `uncomment.toml`), `llman-sdd init --update` idempotently adds `@llmanspec:` and `LLMANSPEC:` to `[global].preserve_patterns` and excludes `llmanspec/**`, `.llman-sdd/**`, and `.agents/skills/llman-sdd-*/**`.',
        ],
        checks: [
          '`llman-sdd validate --check` exits 0.',
          'If `.uncomment.toml` is present, running `uncomment --check .` preserves `@llmanspec:` anchors and `LLMANSPEC:` markers.',
        ],
      },
      {
        title:
          'Human Theorems: single-file YAML replaces Markdown + lock manifest (0.12-dev early adopters only; v0.11.0 repos without `llmanspec/theorems/*.md` skip this)',
        steps: [
          'Check whether `llmanspec/theorems/*.md` or `.theorems.lock.json` exists. If absent (standard v0.11.0 repositories), skip this item completely.',
          'If `llmanspec/theorems/*.md` exists, a human MUST run `llman-sdd theorem migrate` and `llman-sdd theorem lock` interactively in a TTY (agents must never modify or migrate theorems non-interactively).',
          'Run `llman-sdd theorem check --strict` — it must exit 0 with `S2_LOCKED_STRONG`.',
        ],
        checks: [
          '`llmanspec/theorems/**` contains only `.yaml` files; no `*.md` and no `.theorems.lock.json` remain.',
          '`llman-sdd theorem list --json` lists every migrated theorem with `severity`, `status`, `scope`, and `verify`.',
          '`llman-sdd theorem check --strict` exits 0.',
        ],
      },
    ],
  },
  {
    version: '0.13.0',
    items: [
      {
        title: 'Version stamp retired — skill frontmatter is the only version source',
        steps: [
          'Delete `llmanspec/.sdd-state.json` and `llmanspec/.context/sdd-state.json` by hand; keep the `llmanspec/.context/` directory for other derived caches.',
          'This supersedes the 0.11.0 version-stamp step: neither path is read or written any more, so an old stamp left on disk is harmless (a cumulative prompt from 0.10.0 may still list the 0.11.0 expectation; this step overrides it).',
          'Run `llman-sdd init --update` to refresh managed blocks and the skill surface.',
          'Sub-root instances keep sharing the repo-root skill surface; run `llman-sdd init --skills` only if you deliberately want a sub-root surface.',
          'Run `llman-sdd init --check` — it must exit 0.',
        ],
        checks: [
          'Neither `llmanspec/.sdd-state.json` nor `llmanspec/.context/sdd-state.json` exists.',
          '`llman-sdd init --check` exits 0.',
          'Each skill `metadata.version` major.minor matches the CLI major.minor.',
          'Subsequent commands print no version NOTE and no skill-surface WARNING.',
        ],
      },
      {
        title: 'Managed subdirectory `AGENTS.md`, `changes_deferred/`, and project glossary',
        steps: [
          'Run `llman-sdd init --update`. It writes a managed `AGENTS.md` into each existing `llmanspec/` subdirectory (`specs/`, `changes/`, `changes_deferred/`, `glossary/`, `theorems/`) and refreshes the root managed block.',
          'If the repository parks postponed changes in a custom directory (for example `llmanspec/delay/`), move each change directory as-is into `llmanspec/changes_deferred/<id>/` with `git mv`. Do not edit the original documents; reasons and merges are handled when the change is restored.',
          'To restore a deferred change, move it back to `llmanspec/changes/<id>/`, then run `llman-sdd validate <id>` and `llman-sdd change start <id>`.',
          'Optionally run `llman-sdd glossary init`, add `llmanspec/glossary/*.yaml` (terms with `not` boundaries), and run `llman-sdd glossary check`.',
          'If `llmanspec/changes_deferred/` or `llmanspec/glossary/` was newly created above, run `llman-sdd init --update` again so their managed `AGENTS.md` is written (these directories are only injected when they exist).',
        ],
        checks: [
          '`llman-sdd init --check` exits 0.',
          'No deferred change directory remains outside `llmanspec/changes_deferred/`.',
          'If glossary files exist, `llman-sdd glossary check` exits 0.',
        ],
      },
      {
        title: 'Change lifecycle: `changes/archive/` and `freeze`/`thaw` retired, stacked branches',
        steps: [
          'Stop using `llman-sdd freeze`, `llman-sdd thaw`, `llman-sdd project migrate frozen-cards-unfence`, and `llman-sdd graph --scope archived|all`; they are removed in 0.13.0 (this supersedes the 0.11.0 steps in cumulative prompts). Park postponed work in `llmanspec/changes_deferred/` instead.',
          '`llman-sdd change archive <id>` now merges the change branch (default `squash` keeps the branch unless `--delete-branch`; `ff` deletes it unless `--keep-branch`), deletes the change directory (history lives in git), prunes downstream `depends_on`/`blocks` references, and restacks dependents automatically (`--no-restack` to skip); a conflict rolls back atomically. Remove any existing `llmanspec/changes/archive/` directory after confirming it is in git history.',
          '`llman-sdd change start <id>` forks stacked branches from the declared `depends_on` base automatically; use `llman-sdd change restack <id> --onto <base>` to rebase manually.',
        ],
        checks: [
          'No `llmanspec/changes/archive/` directory remains.',
          '`llman-sdd list` shows only active changes.',
          '`llman-sdd validate --strict` exits 0.',
        ],
      },
      {
        title: 'Behavior changes in `validate`, `show`, `graph`, and `studio open --no-open`',
        steps: [
          '`llman-sdd validate <change-id> --check` now also runs the project `specs.check_command` (and `specs.check_dangling_bdd_command`) unless `needs_specs_change: false`; `llman-sdd validate --check` also runs `glossary check` and theorem `verify` commands unless `LLMAN_SDD_HARNESS_ACTIVE=1`. Expect longer runs in CI.',
          '`design.md` and `tasks.md` are optional and `proposal.md` is free-form: `show <id>` no longer requires `## Why` / `## What Changes`. Remove any scripts that relied on those gates.',
          '`llman-sdd theorem list` now prints a compact index by default; pass `--full` in scripts that read `statement`, `rationale`, `verify`, or `lockStrength`.',
          'Standalone GitHub Release binaries are retired; install via `npm i -g @llman-sdd/cli` (requires `Bun >= 1.4.0` on PATH).',
          '`llman-sdd graph --output human` renders a terminal box diagram; the default output stays Mermaid.',
          '`llman-sdd studio open --no-open` (without `--foreground`) now starts the Hub detached, prints the Studio URL, and exits 0. Interactive `studio open` and `studio serve` stay in the foreground. Update agent scripts that used a trailing `&`.',
          'Studio writes under `.llman-sdd/` auto-create `.llman-sdd/.gitignore` (`*`); remove any manual ignore entry only if desired.',
          'Replace skill/prompt references to `llman-sdd-propose` / `llman-sdd-apply` with `llman-sdd-specs` / `llman-sdd-change`, then run `llman-sdd init --update`.',
        ],
        checks: [
          '`llman-sdd validate --strict` and `llman-sdd validate --check` exit 0 locally.',
          'Agent scripts calling `studio open --no-open` no longer background the command manually.',
          '`llman-sdd init --check` exits 0.',
        ],
      },
    ],
  },
  {
    version: '0.13.1',
    items: [
      {
        title: 'Studio CLI: `studio open` retired, `studio serve [--open]` is the only entry',
        steps: [
          'Replace `llman-sdd studio open` and `llman-sdd studio open --no-open` in scripts, docs, and prompts with `llman-sdd studio serve` (foreground; add `--open` to launch the browser). The detached auto-start and the `--no-open`/`--foreground` flags no longer exist.',
          'If an agent script relied on `studio open --no-open` printing the workspace URL and exiting 0, ask the human to run `llman-sdd studio serve --open` and pass the `<base>` URL to the agent instead; agents must not start the Hub themselves.',
          'If you mounted a second worktree on a running Hub via `studio open --directory <path>`, that path is gone: run `llman-sdd studio stop`, then start `llman-sdd studio serve` from the worktree you want to inspect.',
          'Run `llman-sdd init --update` to refresh managed AGENTS blocks and agent skills.',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          'No `studio open` invocation remains in project scripts, CI, or docs (historical change proposals are exempt).',
          '`llman-sdd studio serve --help` lists `--open` and no longer lists `--no-open` or `--foreground`.',
          'A second `llman-sdd studio serve` while a Hub is running exits 1 with the running URL and a `studio stop` hint.',
          '`llman-sdd init --check` exits 0.',
        ],
      },
    ],
  },
  {
    version: '0.13.2',
    items: [
      {
        title: 'macOS theorem locks: `chflags` commands no longer pass `--`',
        steps: [
          'No manual edit is required: `llman-sdd theorem lock`/`unlock` and `--print-commands` now emit `sudo chflags schg <file>` / `sudo chflags noschg <file>` without `--`, which macOS `chflags` rejects. Re-run `llman-sdd theorem lock` and confirm the reported status matches the real flags.',
        ],
        checks: [
          'On macOS, `llman-sdd theorem lock --print-commands` prints no `chflags ... --` line.',
        ],
      },
      {
        title:
          'Zero-theorem projects pass `theorem check --strict`; opt in with `--require-theorems`',
        steps: [
          '`llman-sdd theorem check --strict` now treats a missing or empty `llmanspec/theorems/` as a healthy zero-theorem state instead of failing; it only requires at least one active theorem when the directory holds theorem files.',
          'Replace `llman-sdd theorem check --strict` with `llman-sdd theorem check --require-theorems` in scripts and CI that must enforce a non-empty theorem set.',
          'Run `llman-sdd init --update` to refresh managed AGENTS blocks and agent skills.',
        ],
        checks: [
          '`llman-sdd theorem check --strict` exits 0 in a project without `llmanspec/theorems/`.',
          '`llman-sdd theorem check --require-theorems` exits non-zero in the same project and names the missing directory.',
          '`llman-sdd init --check` exits 0.',
        ],
      },
    ],
  },
  {
    version: '0.14.0',
    items: [
      {
        title:
          'Human-readable CLI output is now Chinese (Breaking); consume JSON/TOON in automation',
        steps: [
          'Update scripts and CI that grep the human-readable CLI text (for example `OK spec/`, `FAIL spec/`, `Totals:`) to use `--output json` or `--output toon`; JSON/TOON keys, status codes, log prefixes, and `--help` remain English.',
          'Keep `--output human` for people; do not depend on its wording or language.',
          'Run `llman-sdd init --update` to refresh managed AGENTS blocks and the 5 `llman-sdd-*` skills (including the new `llman-sdd-specs/references/graph-hygiene.md` reference).',
          'Run `llman-sdd validate --all --strict` — it must pass.',
        ],
        checks: [
          'No project script or CI step parses English human-readable output from `llman-sdd`.',
          '`llman-sdd validate --all --strict` exits 0.',
        ],
      },
      {
        title: 'Spec-check attestation reuse, `--force-check`, and `--defer-spec-check`',
        steps: [
          '`validate --check` and `change archive` now reuse a local read-only Git workspace attestation in `.llman-sdd/attestations.json` (auto-written under `.llman-sdd/.gitignore`); add generated paths to `specs.attestation_ignore` in `llmanspec/config.yaml` when needed.',
          'Confirm CI does not pass `--defer-spec-check` — it is local-only and exits 2 in CI; use `--force-check` to force a full spec-check rerun and refresh the attestation.',
          'Run `llman-sdd validate --check` — it must pass.',
        ],
        checks: [
          '`llman-sdd validate --check --force-check` exits 0 and refreshes `.llman-sdd/attestations.json`.',
          'Passing `--defer-spec-check` in CI exits 2.',
        ],
      },
      {
        title: 'Workspace-wide `@llmanspec:req:` anchor validation and anchor helpers',
        steps: [
          'Optionally set `specs.anchors.enabled: true` in `llmanspec/config.yaml` (plus optional `specs.anchors.roots` and `specs.anchors.ignore`) to include workspace anchor validation in `validate --check`; it stays off by default.',
          'Run `llman-sdd validate --anchors` (default WARNING, exit 0) and fix `malformed` / `missing_req` / `missing_scene` diagnostics; use `llman-sdd validate --anchors --strict` when the gate must fail.',
          'Emit anchors with `llman-sdd spec add-scenario <capability> <req> <scenario> --emit-anchor`, or inject one idempotently with `llman-sdd spec anchor add <req> [--scene <title>] --file <path>`.',
          'After scenario renames, run `llman-sdd spec anchor sync --since <ref> --dry-run`, then rerun without `--dry-run`; pass `--map <old=new>` for ambiguous pairing.',
        ],
        checks: [
          '`llman-sdd validate --anchors` reports no malformed, missing-req, or missing-scene anchors after migration.',
          '`llman-sdd validate --anchors --strict` exits 0.',
        ],
      },
      {
        title: 'Built-in glossary, `@req` soft anchors, and deferred-change graph checks',
        steps: [
          'Run `llman-sdd glossary list --include-builtin` to inspect built-in terms; project entries in `llmanspec/glossary/` remain authoritative, and `llman-sdd glossary check` now warns on dangling `@req:rN` soft anchors.',
          'If the project keeps `llmanspec/changes_deferred/`, use `llman-sdd graph --scope active|deferred|all` and run `llman-sdd graph --scope all --check` to detect dependency cycles.',
        ],
        checks: [
          '`llman-sdd glossary check` exits 0 or reports only intentional warnings.',
          '`llman-sdd graph --scope all --check` exits 0.',
        ],
      },
      {
        title: 'Studio workbench updates need no migration',
        steps: [
          'Restart the Studio Hub and refresh the browser to load the new graph interaction bundle; TextFold collapse and card-level three-state switching were removed in favor of graph tabs and Alt-click adjacency focus.',
        ],
        checks: ['`llman-sdd studio validate --specs` exits 0 where specs exist.'],
      },
    ],
  },
  {
    version: '0.15.0',
    items: [
      {
        title: 'Studio global single-instance hub and workspace registry',
        steps: [
          'Stop any per-workspace Hub (`llman-sdd studio stop`) and restart once with `llman-sdd studio serve --open`; the hub now serves every workspace from one process and persists recent workspaces in `~/.llman-sdd/studio-workspaces.json`.',
          'When a live hub already exists, `serve --open` prints the routed deep link (workspace page or global home for non-workspace directories) and exits 0 instead of starting a second hub; run `llman-sdd studio stop` to recycle it.',
          'Re-open previously used workspaces once so they repopulate the recent-workspace registry and project-target enumeration.',
        ],
        checks: [
          '`llman-sdd studio serve --open` from a second directory reuses the live hub and routes correctly.',
          '`llman-sdd studio validate --specs` exits 0 where specs exist.',
        ],
      },
      {
        title: 'Managed guidance self-judges acceptance gates from config; idempotent init',
        steps: [
          'Run `llman-sdd init --update` to refresh the managed blocks and skills: acceptance-gate guidance now reads the `specs:` segment of `llmanspec/config.yaml` and self-judges whether `--check` harness evidence is required.',
          'Optionally configure `specs.check_command` / `specs.check_dangling_bdd_command`; with neither configured, `validate --all --strict` (plus `--anchors` when enabled) is the gate evidence.',
          'Re-running `llman-sdd init --update` on an unchanged tree must be a no-op (idempotent managed blocks).',
        ],
        checks: [
          '`llman-sdd validate --all --strict` exits 0.',
          'A second `llman-sdd init --update` leaves the working tree unchanged.',
        ],
      },
      {
        title: 'Optional module switches (`modules` config) and root AGENTS.md pointer block',
        steps: [
          'Optionally disable unused surfaces in `llmanspec/config.yaml` with a `modules:` section (`specs` / `changes` / `glossary` / `theorems`, each boolean); undeclared surfaces default to enabled, so existing projects need no change. Setting `modules.specs: false` ignores the `specs.*` segment (harness, anchors) and disables the whole `studio` command group.',
          'Run `llman-sdd init --update`: it creates directories and managed AGENTS blocks only for enabled surfaces, installs only the derived skill candidates, and writes a slim pointer block (enabled-module list) into the instance-root `AGENTS.md` while keeping the full managed block solely in `llmanspec/AGENTS.md`.',
          'Aggregate `validate` entry points skip disabled surfaces and report them in `surfaces` / `skipped`; explicit reads still inspect on-disk files with a NOTE, and writes to a disabled surface fail with guidance to enable it in `modules`.',
        ],
        checks: [
          '`llman-sdd config` overview lists the resolved optional-module switches.',
          '`llman-sdd validate --all --strict` passes; disabled surfaces appear in `skipped` rather than failing.',
          '`llman-sdd init --check` passes against the derived skill candidate set.',
        ],
      },
    ],
  },
  {
    version: '0.15.1',
    items: [
      {
        title:
          'Refresh managed guidance blocks and skills (`modules:` pruning fixes and unified gate unit)',
        steps: [
          'Run `llman-sdd init --update` to refresh managed `AGENTS.md` blocks and the 5 `llman-sdd-*` skills with the fixed 16-combination `modules:` rendering, shared gate-evidence unit, and updated command guidance (`spec anchor add/sync`, `studio state list`, `studio mcp --print-config`, `graph --check`/`--scope all`, `project dedupe-req-ids`).',
          'Re-run `llman-sdd init --update` on the clean tree to verify idempotence (zero extra diff).',
          'Run `llman-sdd init --check` and `llman-sdd validate --all --strict` — both must pass.',
        ],
        checks: [
          '`llman-sdd init --check` exits 0.',
          'A second `llman-sdd init --update` produces no diff.',
          '`llman-sdd validate --all --strict` exits 0.',
        ],
      },
      {
        title:
          'CLI stderr `[WARNING]` / `[NOTE]` messages are now Chinese; consume JSON/TOON in automation',
        steps: [
          'Audit scripts or CI jobs that grep English stderr `[WARNING]` or `[NOTE]` text from `llman-sdd` (legacy `bdd:` / `check_transitions` notices, skill-version drift, dirty default-branch specs, missing `locale`, read-only subdirs, `uncomment` patching, or Studio static-asset/MCP notices) and switch them to `--output json` or `--output toon` (status codes, JSON/TOON keys, and `[WARNING]`/`[NOTE]` prefixes remain English).',
          'No action is needed if your automation already reads exit codes or JSON/TOON output.',
        ],
        checks: [
          'No project script or CI step depends on English wording inside `llman-sdd` stderr `[WARNING]` / `[NOTE]` lines.',
          '`llman-sdd validate --all --strict` exits 0.',
        ],
      },
    ],
  },
];

const VERSION_RE = /^\d+\.\d+\.\d+$/u;
const EXPR_RE = /^\d+\.\d+\.\d+->\d+\.\d+\.\d+$/u;

export function isValidVersion(version: string): boolean {
  return VERSION_RE.test(version);
}

/** Versions `(from, to]` that carry registered migrations, ascending. */
export function resolveMigrations(from: string, to: string): MigrationDoc[] {
  return MIGRATIONS.filter(
    (d) => compareVersions(d.version, from) > 0 && compareVersions(d.version, to) <= 0,
  ).toSorted((a, b) => compareVersions(a.version, b.version));
}

/** Parse a deprecated `'<from>-><to>'` expression; null when malformed. */
export function parseVersionExpr(expr: string): { from: string; to: string } | null {
  if (!EXPR_RE.test(expr)) return null;
  const [from, to] = expr.split('->') as [string, string];
  return { from, to };
}

export function knownMigrationVersions(): string[] {
  return MIGRATIONS.map((d) => d.version);
}

/** Agent-facing playbook for a range — deterministic, English. */
export function migrationPrompt(from: string, to: string): string {
  const docs = resolveMigrations(from, to);
  if (docs.length === 0) {
    return `No documented migrations for ${from} -> ${to}.\n`;
  }
  const sections = docs.map((doc) => {
    const items = doc.items.map((item) => {
      const steps = item.steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
      const checks = item.checks.map((c) => `- [ ] ${c}`).join('\n');
      return [
        `### ${item.title}`,
        '',
        '#### Steps',
        '',
        steps,
        '',
        '#### Verification checklist',
        '',
        checks,
        '',
      ].join('\n');
    });
    return [`## ${doc.version}`, '', items.join('\n')].join('\n');
  });
  return [`# Migration playbook: ${from} -> ${to}`, '', sections.join('\n---\n\n'), ''].join('\n');
}

/** Lines appended to the bare `project migrate` overview. */
export function migrationOverviewLines(): string[] {
  const versions = knownMigrationVersions()
    .map((v) => `  - ${v}`)
    .join('\n');
  return [
    '',
    'Versioned migration playbooks (agent-readable, via `project migrate prompt`):',
    versions,
    'Usage: llman-sdd project migrate prompt --from-version <from> --to-version <to>',
  ];
}

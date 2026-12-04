/**
 * Workhub's tools for agents (Settings → Agents → Workhub tools): how an agent learns to reach the
 * control endpoint. Two ways, which can be used together:
 *
 * - **MCP**: Workhub's MCP server (`workhub-mcp.mjs`, with the bridge scripts) handed to every
 *   session that reaches the endpoint (`workhubMcpLaunch`), and optionally installed in Claude
 *   Code's user settings for sessions outside Workhub (`claude mcp add-json`).
 * - **Skills**: the `workhub-*` skills copied into each Claude config folder's `skills/`, and into
 *   the skills folder of the other agents that read the same `SKILL.md` format (Codex, OpenCode,
 *   Gemini CLI, Kiro). Each copy carries a `.workhub-skill` marker, so only copies Workhub made are
 *   updated or removed.
 *
 * The user can keep a version of a shipped skill's text (`ownSkillsDir/<name>/SKILL.md`); it is the
 * text that gets installed, and Workhub's updates never replace it.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { McpServerLaunch, Probe, WorkhubConfig } from '@workhub/core'
import type { SkillState } from '../shared/agent-tools-api'
import type { AgentToolsStatus, SaveSkillResult, SkillText } from '../shared/api'
import { claudeAccounts, claudeConfigDirOf, claudeLaunchDir } from './claude-accounts'
import type { IpcRegistrar } from './ipc-guard'

export const WORKHUB_MCP_SCRIPT = 'workhub-mcp.mjs'
/** The name of Workhub's server in a session and in Claude Code's settings. */
export const WORKHUB_MCP_NAME = 'workhub'
const MARKER = '.workhub-skill'
const SKILL_NAME = /^workhub-[a-z0-9-]{1,60}$/
/** The longest skill text the user can save. */
export const SKILL_TEXT_LIMIT = 200_000

/**
 * Workhub's MCP server for a session, from the session's environment: nothing when the session
 * does not reach the endpoint (a reviewer, or no endpoint listens).
 */
export function workhubMcpLaunch(env: Record<string, string>, where: { node: string; script: string }): McpServerLaunch[] {
  const session = env['WORKHUB_SESSION'] ?? ''
  if (!session || (!env['WORKHUB_SOCKET'] && !env['WORKHUB_URL'])) return []
  const pass = ['WORKHUB_SESSION', 'WORKHUB_SESSION_TOKEN', 'WORKHUB_SOCKET', 'WORKHUB_URL', 'WORKHUB_TOKEN'] as const
  return [
    {
      name: WORKHUB_MCP_NAME,
      command: where.node,
      args: [where.script],
      env: { ELECTRON_RUN_AS_NODE: '1', ...Object.fromEntries(pass.filter((k) => env[k]).map((k) => [k, env[k]!])) }
    }
  ]
}

/** The skills Workhub ships: folder name and SKILL.md text, from `<dir>/<name>/SKILL.md`. */
export function bundledSkills(dir: string): { name: string; text: string }[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && SKILL_NAME.test(d.name) && existsSync(join(dir, d.name, 'SKILL.md')))
    .map((d) => ({ name: d.name, text: readFileSync(join(dir, d.name, 'SKILL.md'), 'utf8') }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** A shipped skill as it is installed: the user's text when there is one, and Workhub's own either way. */
export interface EffectiveSkill {
  name: string
  text: string
  /** Workhub's text. */
  bundled: string
  /** The user has a version of this skill. */
  edited: boolean
}

/** The bundled skills, each with the user's text when `<ownDir>/<name>/SKILL.md` exists (a version of a skill Workhub no longer ships is ignored). */
export function effectiveSkills(bundledDir: string, ownDir: string): EffectiveSkill[] {
  return bundledSkills(bundledDir).map((s) => {
    const file = join(ownDir, s.name, 'SKILL.md')
    const own = existsSync(file) ? readFileSync(file, 'utf8') : null
    return { name: s.name, text: own ?? s.text, bundled: s.text, edited: own !== null }
  })
}

const FRONTMATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/

/** A frontmatter has a description with something in it: on its line, or on the indented lines under it (a block or a folded value). */
function hasDescription(fields: string): boolean {
  const lines = fields.split('\n')
  const at = lines.findIndex((l) => /^description:/.test(l))
  if (at < 0) return false
  const inline = lines[at]!.slice('description:'.length).trim()
  if (inline && !/^[>|][+-]?\d*$/.test(inline)) return inline.replace(/^(["'])(.*)\1$/, '$2').trim() !== ''
  for (const l of lines.slice(at + 1)) {
    if (/^\S/.test(l)) break
    if (l.trim() !== '') return true
  }
  return false
}

/**
 * The text to keep for a skill, or the reason it is refused: Unix line ends, trailing whitespace
 * trimmed and one final newline; a frontmatter with a `description` that says something (agents
 * find a skill by it); and one `name:`, set to the skill's folder name, which is how agents load it.
 */
export function prepareSkillText(name: string, raw: string): { ok: true; text: string } | { ok: false; reason: 'empty' | 'tooLong' | 'noFrontmatter' } {
  const body = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (!body) return { ok: false, reason: 'empty' }
  if (body.length > SKILL_TEXT_LIMIT) return { ok: false, reason: 'tooLong' }
  const m = FRONTMATTER.exec(body)
  if (!m || !hasDescription(m[1]!)) return { ok: false, reason: 'noFrontmatter' }
  // Every `name:` the user typed goes: one key, with the folder's name.
  const fields = [`name: ${name}`, ...m[1]!.split('\n').filter((l) => !/^name:/.test(l))].join('\n')
  return { ok: true, text: `---\n${fields}\n---${body.slice(m[0].replace(/\n$/, '').length)}\n` }
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

/** One skill in one skills folder: missing, Workhub's copy (current or outdated), or the user's own (left alone). */
export function skillState(skillsDir: string, skill: { name: string; text: string }): SkillState {
  const folder = join(skillsDir, skill.name)
  const file = join(folder, 'SKILL.md')
  if (!existsSync(file)) return 'missing'
  if (!existsSync(join(folder, MARKER))) return 'own'
  return readFileSync(file, 'utf8') === skill.text ? 'current' : 'outdated'
}

/** Copies every skill into a skills folder (new ones and Workhub's outdated copies; never the user's own). */
export function installSkills(skillsDir: string, skills: readonly { name: string; text: string }[]): string[] {
  const written: string[] = []
  for (const s of skills) {
    const state = skillState(skillsDir, s)
    if (state === 'current' || state === 'own') continue
    const folder = join(skillsDir, s.name)
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'SKILL.md'), s.text)
    writeFileSync(join(folder, MARKER), `Installed by Workhub (${hash(s.text)}). Workhub updates and removes this folder; edit a copy under another name.\n`)
    written.push(s.name)
  }
  return written
}

/** Removes Workhub's copies of the skills from a skills folder (only folders with the marker). */
export function removeSkills(skillsDir: string, skills: readonly { name: string }[]): string[] {
  const removed: string[] = []
  for (const s of skills) {
    const folder = join(skillsDir, s.name)
    if (!existsSync(join(folder, MARKER))) continue
    rmSync(folder, { recursive: true, force: true })
    removed.push(s.name)
  }
  return removed
}

/**
 * The other agents that read `SKILL.md` skills from a folder of their own. Only agents whose home
 * folder exists are offered: the agent has run on this computer.
 */
export const SKILL_AGENTS: readonly { agentId: string; name: string; home: (home: string, env: NodeJS.ProcessEnv) => string }[] = [
  { agentId: 'codex', name: 'Codex', home: (home, env) => env['CODEX_HOME'] || join(home, '.codex') },
  { agentId: 'opencode', name: 'OpenCode', home: (home, env) => join(env['XDG_CONFIG_HOME'] || join(home, '.config'), 'opencode') },
  { agentId: 'gemini', name: 'Gemini CLI', home: (home) => join(home, '.gemini') },
  { agentId: 'kiro', name: 'Kiro', home: (home) => join(home, '.kiro') }
]

/** The skills folders of the other agents installed here, as install targets (`agent:<id>`). */
export function agentSkillFolders(home: string, env: NodeJS.ProcessEnv, exists: (path: string) => boolean = existsSync): { id: string; agentId: string; name: string; dir: string }[] {
  return SKILL_AGENTS.map((a) => ({ agentId: a.agentId, name: a.name, root: resolve(a.home(home, env)) }))
    .filter((a) => exists(a.root))
    .map((a) => ({ id: `agent:${a.agentId}`, agentId: a.agentId, name: a.name, dir: join(a.root, 'skills') }))
}

/** The bundled skills named in `only` (all when it is absent); an unknown name is refused. */
export function pickSkills<T extends { name: string }>(skills: readonly T[], only?: readonly string[]): T[] {
  if (!only) return [...skills]
  const unknown = only.filter((n) => !skills.some((s) => s.name === n))
  if (unknown.length) throw new Error(`unknown skill: ${unknown.join(', ')}`)
  return skills.filter((s) => only.includes(s.name))
}

/** The `claude mcp add-json` value of Workhub's server for agents outside Workhub (its socket named in the args). */
export function globalMcpJson(where: { node: string; script: string; socket: string }): string {
  return JSON.stringify({ type: 'stdio', command: where.node, args: [where.script, '--socket', where.socket], env: { ELECTRON_RUN_AS_NODE: '1' } })
}

export interface AgentToolsDeps {
  config: () => Promise<WorkhubConfig>
  home: string
  /** Folder with the `workhub-*` skill folders (the repo's `skills/`, `<resources>/skills` when packaged). */
  skillsDir: string
  /** Folder in the app's data with the user's versions of skills: `<name>/SKILL.md`. */
  ownSkillsDir: string
  node: string
  /** Path of `workhub-mcp.mjs`. */
  script: string
  /** The endpoint's socket, null while none listens or on Windows (a token per launch cannot be installed). */
  socket: () => string | null
  /** Runs `claude` with an environment (the setup runner). */
  run: (command: string, args: string[], options: { env?: NodeJS.ProcessEnv }) => Promise<Probe>
  /** The environment `claude` runs in (PATH with the bundled Claude Code). */
  env: () => NodeJS.ProcessEnv
}

/** The Claude config folders, each with a label for the UI (empty: the default folder). */
/** `named` is the folder `claude` is started with, null for the default account (nothing named, as a session does). */
async function folders(deps: AgentToolsDeps): Promise<{ id: string; name: string; dir: string; named: string | null }[]> {
  const config = await deps.config()
  const seen = new Set<string>()
  return claudeAccounts(config, deps.home)
    .map((ref) => {
      const account = config.accounts.find((a) => a.id === ref.accountId) ?? null
      const launch = claudeLaunchDir(config, account)
      return { id: ref.accountId ?? 'default', name: ref.name, dir: resolve(claudeConfigDirOf(config, account, deps.home)), named: launch.kind === 'named' ? launch.dir : null }
    })
    .filter((f) => (seen.has(f.dir) ? false : (seen.add(f.dir), true)))
}

export class AgentToolsService {
  constructor(private readonly deps: AgentToolsDeps) {}

  /** The default account names no folder: Claude Code then reads the sign-in and settings its sessions read. */
  private envFor(named: string | null): NodeJS.ProcessEnv {
    return named ? { ...this.deps.env(), CLAUDE_CONFIG_DIR: named } : this.deps.env()
  }

  /** The shipped skills with the user's versions applied. */
  private skills(): EffectiveSkill[] {
    return effectiveSkills(this.deps.skillsDir, this.deps.ownSkillsDir)
  }

  async status(): Promise<AgentToolsStatus> {
    const skills = this.skills()
    const list = await folders(this.deps)
    const socket = this.deps.socket()
    const accounts = await Promise.all(
      list.map(async (f) => {
        const mcp = socket ? await this.deps.run('claude', ['mcp', 'get', WORKHUB_MCP_NAME], { env: this.envFor(f.named) }) : null
        return {
          id: f.id,
          name: f.name,
          dir: f.dir,
          skills: Object.fromEntries(skills.map((s) => [s.name, skillState(join(f.dir, 'skills'), s)])),
          globalMcp: mcp === null ? ('unavailable' as const) : mcp.result === 'ok' ? ('installed' as const) : mcp.result === 'notFound' ? ('noClaude' as const) : ('missing' as const)
        }
      })
    )
    const agents = agentSkillFolders(this.deps.home, this.deps.env()).map((a) => ({
      id: a.id,
      agentId: a.agentId,
      name: a.name,
      dir: a.dir,
      skills: Object.fromEntries(skills.map((s) => [s.name, skillState(a.dir, s)]))
    }))
    return { skills: skills.map((s) => s.name), edited: skills.filter((s) => s.edited).map((s) => s.name), accounts, agents, globalMcpAvailable: socket !== null }
  }

  /** How many Claude folders have every skill (Workhub's current copy or the user's own), and how many an older copy. */
  async skillsSummary(): Promise<{ installed: number; outdated: number; total: number }> {
    const skills = this.skills()
    const list = await folders(this.deps)
    const states = list.map((f) => skills.map((s) => skillState(join(f.dir, 'skills'), s)))
    return {
      total: list.length,
      installed: states.filter((st) => st.every((s) => s === 'current' || s === 'own')).length,
      outdated: states.filter((st) => st.includes('outdated')).length
    }
  }

  /** The skills folder of a target: a Claude account id, or `agent:<id>` for another agent. */
  private async skillsDirOf(targetId: string): Promise<string> {
    if (targetId.startsWith('agent:')) {
      const a = agentSkillFolders(this.deps.home, this.deps.env()).find((x) => x.id === targetId)
      if (!a) throw new Error('unknown agent')
      return a.dir
    }
    const f = (await folders(this.deps)).find((x) => x.id === targetId)
    if (!f) throw new Error('unknown account')
    return join(f.dir, 'skills')
  }

  /** Copies the skills (those named in `only`, or all) into the target's skills folder. */
  async installSkills(targetId: string, only?: readonly string[]): Promise<string[]> {
    return installSkills(await this.skillsDirOf(targetId), pickSkills(this.skills(), only))
  }

  async removeSkills(targetId: string, only?: readonly string[]): Promise<string[]> {
    return removeSkills(await this.skillsDirOf(targetId), pickSkills(this.skills(), only))
  }

  /** The text installed for a skill, Workhub's own, and whether the user has a version. */
  skillText(name: string): SkillText {
    const s = this.skills().find((x) => x.name === name)
    if (!s) throw new Error('unknown skill')
    return { name: s.name, text: s.text, bundled: s.bundled, edited: s.edited }
  }

  /** Keeps the user's version of a skill (none when it equals Workhub's) and updates Workhub's installed copies. */
  async saveSkill(name: string, text: string): Promise<SaveSkillResult> {
    const skill = this.skills().find((x) => x.name === name)
    if (!skill) return { ok: false, reason: 'unknown' }
    const prepared = prepareSkillText(name, text)
    if (!prepared.ok) return prepared
    if (prepared.text === skill.bundled) rmSync(join(this.deps.ownSkillsDir, name), { recursive: true, force: true })
    else {
      mkdirSync(join(this.deps.ownSkillsDir, name), { recursive: true })
      writeFileSync(join(this.deps.ownSkillsDir, name, 'SKILL.md'), prepared.text)
    }
    return { ok: true, updated: await this.refreshCopies(name) }
  }

  /** Drops the user's version of a skill and puts Workhub's text back in the copies Workhub installed. */
  async restoreSkill(name: string): Promise<{ ok: true; updated: string[] } | { ok: false; reason: 'unknown' }> {
    if (!this.skills().some((x) => x.name === name)) return { ok: false, reason: 'unknown' }
    rmSync(join(this.deps.ownSkillsDir, name), { recursive: true, force: true })
    return { ok: true, updated: await this.refreshCopies(name) }
  }

  /** Rewrites Workhub's copies of one skill that differ from the effective text; returns the target ids. Missing and own folders are left alone. */
  private async refreshCopies(name: string): Promise<string[]> {
    const skill = this.skills().find((x) => x.name === name)
    if (!skill) return []
    const targets = [
      ...(await folders(this.deps)).map((f) => ({ id: f.id, dir: join(f.dir, 'skills') })),
      ...agentSkillFolders(this.deps.home, this.deps.env()).map((a) => ({ id: a.id, dir: a.dir }))
    ]
    const updated: string[] = []
    for (const t of targets) {
      if (skillState(t.dir, skill) !== 'outdated') continue
      installSkills(t.dir, [skill])
      updated.push(t.id)
    }
    return updated
  }

  /** Adds (or replaces) Workhub's server in the account's Claude Code user settings. */
  async installGlobalMcp(accountId: string): Promise<{ ok: boolean; output: string }> {
    const f = (await folders(this.deps)).find((x) => x.id === accountId)
    const socket = this.deps.socket()
    if (!f || !socket) return { ok: false, output: !f ? 'unknown account' : 'the endpoint is not a socket here' }
    const env = this.envFor(f.named)
    await this.deps.run('claude', ['mcp', 'remove', WORKHUB_MCP_NAME, '--scope', 'user'], { env })
    const r = await this.deps.run('claude', ['mcp', 'add-json', WORKHUB_MCP_NAME, globalMcpJson({ node: this.deps.node, script: this.deps.script, socket }), '--scope', 'user'], { env })
    return { ok: r.result === 'ok', output: r.output }
  }

  async removeGlobalMcp(accountId: string): Promise<{ ok: boolean; output: string }> {
    const f = (await folders(this.deps)).find((x) => x.id === accountId)
    if (!f) return { ok: false, output: 'unknown account' }
    const r = await this.deps.run('claude', ['mcp', 'remove', WORKHUB_MCP_NAME, '--scope', 'user'], { env: this.envFor(f.named) })
    return { ok: r.result === 'ok', output: r.output }
  }
}

const accountArg = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[\w.:-]{1,200}$/.test(v)) throw new Error('bad account')
  return v
}

const skillsArg = (v: unknown): string[] | undefined => {
  if (v === undefined || v === null) return undefined
  if (!Array.isArray(v) || v.length > 50 || !v.every((n) => typeof n === 'string' && SKILL_NAME.test(n))) throw new Error('bad skills')
  return v as string[]
}

const skillNameArg = (v: unknown): string => {
  if (typeof v !== 'string' || !SKILL_NAME.test(v)) throw new Error('bad skill')
  return v
}

const skillTextArg = (v: unknown): string => {
  if (typeof v !== 'string' || v.length > SKILL_TEXT_LIMIT * 5) throw new Error('bad text')
  return v
}

export function registerAgentToolsIpc(ipc: IpcRegistrar, service: AgentToolsService): void {
  ipc.handle('agentTools:status', () => service.status())
  ipc.handle('agentTools:installSkills', (_e, id: unknown, skills: unknown) => service.installSkills(accountArg(id), skillsArg(skills)))
  ipc.handle('agentTools:removeSkills', (_e, id: unknown, skills: unknown) => service.removeSkills(accountArg(id), skillsArg(skills)))
  ipc.handle('agentTools:skillText', (_e, name: unknown) => service.skillText(skillNameArg(name)))
  ipc.handle('agentTools:saveSkill', (_e, name: unknown, text: unknown) => service.saveSkill(skillNameArg(name), skillTextArg(text)))
  ipc.handle('agentTools:restoreSkill', (_e, name: unknown) => service.restoreSkill(skillNameArg(name)))
  ipc.handle('agentTools:installGlobalMcp', (_e, id: unknown) => service.installGlobalMcp(accountArg(id)))
  ipc.handle('agentTools:removeGlobalMcp', (_e, id: unknown) => service.removeGlobalMcp(accountArg(id)))
}

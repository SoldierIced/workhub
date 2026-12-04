import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyConfig } from '@workhub/core'
import { afterEach, describe, expect, it } from 'vitest'
import { AgentToolsService, SKILL_TEXT_LIMIT, effectiveSkills, installSkills, prepareSkillText, registerAgentToolsIpc, skillState } from '../src/main/agent-tools'
import type { IpcRegistrar } from '../src/main/ipc-guard'
import { EditSkillBody, EditSkillFooter, type SaveFailure } from '../src/renderer/screens/settings/EditSkillDialog'
import { SkillsList } from '../src/renderer/screens/settings/AgentToolsGroup'

const dirs: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'wh-tools-edit-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const PLAN = '---\nname: workhub-plan\ndescription: Read the plan.\n---\n\nShipped text.\n'

/** A service with one shipped skill, a Claude folder and a Gemini folder. */
function setup() {
  const home = tmp()
  mkdirSync(join(home, '.gemini'))
  const shipped = join(tmp(), 'skills')
  const own = join(tmp(), 'skills-own')
  for (const name of ['workhub-plan', 'workhub-board']) {
    mkdirSync(join(shipped, name), { recursive: true })
    writeFileSync(join(shipped, name, 'SKILL.md'), name === 'workhub-plan' ? PLAN : `---\nname: ${name}\ndescription: Boards.\n---\n`)
  }
  const service = new AgentToolsService({
    config: async () => emptyConfig(),
    home,
    skillsDir: shipped,
    ownSkillsDir: own,
    node: '/app/Workhub',
    script: '/x.mjs',
    socket: () => null,
    run: async () => ({ result: 'failed', output: '' }),
    env: () => ({})
  })
  const claudeSkills = join(home, '.claude', 'skills')
  const geminiSkills = join(home, '.gemini', 'skills')
  return { service, shipped, own, claudeSkills, geminiSkills }
}

const mine = '---\ndescription: Read the plan, my way.\n---\nTeam rules.'

describe('the skills that get installed', () => {
  it('are the shipped ones, with the user’s text where a version exists', () => {
    const { shipped, own } = setup()
    mkdirSync(join(own, 'workhub-plan'), { recursive: true })
    writeFileSync(join(own, 'workhub-plan', 'SKILL.md'), 'custom')
    // A version of a skill Workhub does not ship (any more) is ignored.
    mkdirSync(join(own, 'workhub-gone'), { recursive: true })
    writeFileSync(join(own, 'workhub-gone', 'SKILL.md'), 'old')
    const skills = effectiveSkills(shipped, own)
    expect(skills.map((s) => [s.name, s.edited, s.text === s.bundled])).toEqual([
      ['workhub-board', false, true],
      ['workhub-plan', true, false]
    ])
    expect(skills[1]!.text).toBe('custom')
    expect(skills[1]!.bundled).toBe(PLAN)
    expect(effectiveSkills(shipped, join(own, 'nowhere')).every((s) => !s.edited)).toBe(true)
  })

  it('read as outdated in a copy of an older text', () => {
    const dir = join(tmp(), 'skills')
    const old = { name: 'workhub-plan', text: 'previous' }
    installSkills(dir, [old])
    expect(skillState(dir, { name: 'workhub-plan', text: PLAN })).toBe('outdated')
    expect(skillState(dir, old)).toBe('current')
  })
})

describe('the text a skill can be saved with', () => {
  it('refuses empty text, too long text and text without a described frontmatter', () => {
    const fail = (t: string) => prepareSkillText('workhub-plan', t)
    expect(fail(' \n\t ')).toEqual({ ok: false, reason: 'empty' })
    expect(fail(`---\ndescription: x\n---\n${'a'.repeat(SKILL_TEXT_LIMIT)}`)).toEqual({ ok: false, reason: 'tooLong' })
    expect(fail('Just text')).toEqual({ ok: false, reason: 'noFrontmatter' })
    expect(fail('---\nname: workhub-plan\n---\nBody')).toEqual({ ok: false, reason: 'noFrontmatter' })
    expect(fail('---\ndescription:\n---\nBody')).toEqual({ ok: false, reason: 'noFrontmatter' })
    expect(fail('---\ndescription: x\nBody without a closing line')).toEqual({ ok: false, reason: 'noFrontmatter' })
  })

  it('ends with one newline and carries the skill’s name whatever was typed', () => {
    expect(prepareSkillText('workhub-plan', '---\nname: other\ndescription: d\n---\nBody  \n\n\n')).toEqual({ ok: true, text: '---\nname: workhub-plan\ndescription: d\n---\nBody\n' })
    expect(prepareSkillText('workhub-plan', mine)).toEqual({ ok: true, text: '---\nname: workhub-plan\ndescription: Read the plan, my way.\n---\nTeam rules.\n' })
    expect(prepareSkillText('workhub-plan', '---\r\nname: x\r\ndescription: d\r\n---\r\nBody')).toMatchObject({ ok: true })
  })
})

describe('saving and restoring a skill', () => {
  it('refuses with the reason and keeps nothing', async () => {
    const { service, own } = setup()
    expect(await service.saveSkill('workhub-plan', '')).toEqual({ ok: false, reason: 'empty' })
    expect(await service.saveSkill('workhub-plan', 'x'.repeat(SKILL_TEXT_LIMIT + 1))).toEqual({ ok: false, reason: 'tooLong' })
    expect(await service.saveSkill('workhub-plan', 'no frontmatter')).toEqual({ ok: false, reason: 'noFrontmatter' })
    expect(await service.saveSkill('workhub-nope', mine)).toEqual({ ok: false, reason: 'unknown' })
    expect(await service.restoreSkill('workhub-nope')).toEqual({ ok: false, reason: 'unknown' })
    expect(existsSync(own)).toBe(false)
    expect(() => service.skillText('workhub-nope')).toThrow(/unknown skill/)
  })

  it('keeps the version, updates only Workhub’s copies and says where', async () => {
    const { service, own, claudeSkills, geminiSkills } = setup()
    await service.installSkills('default', ['workhub-plan'])
    await service.installSkills('agent:gemini', ['workhub-plan'])
    const saved = await service.saveSkill('workhub-plan', mine)
    expect(saved).toEqual({ ok: true, updated: ['default', 'agent:gemini'] })
    const text = '---\nname: workhub-plan\ndescription: Read the plan, my way.\n---\nTeam rules.\n'
    expect(readFileSync(join(own, 'workhub-plan', 'SKILL.md'), 'utf8')).toBe(text)
    expect(readFileSync(join(claudeSkills, 'workhub-plan', 'SKILL.md'), 'utf8')).toBe(text)
    expect(readFileSync(join(geminiSkills, 'workhub-plan', 'SKILL.md'), 'utf8')).toBe(text)
    expect(service.skillText('workhub-plan')).toEqual({ name: 'workhub-plan', text, bundled: PLAN, edited: true })
    const status = await service.status()
    expect(status.edited).toEqual(['workhub-plan'])
    expect(status.accounts[0]!.skills).toEqual({ 'workhub-board': 'missing', 'workhub-plan': 'current' })
    expect(await service.skillsSummary()).toEqual({ total: 1, installed: 0, outdated: 0 })
  })

  it('leaves a missing copy and the user’s own folder alone', async () => {
    const { service, claudeSkills, geminiSkills } = setup()
    mkdirSync(join(geminiSkills, 'workhub-plan'), { recursive: true })
    writeFileSync(join(geminiSkills, 'workhub-plan', 'SKILL.md'), 'their own')
    expect(await service.saveSkill('workhub-plan', mine)).toEqual({ ok: true, updated: [] })
    expect(existsSync(join(claudeSkills, 'workhub-plan'))).toBe(false)
    expect(readFileSync(join(geminiSkills, 'workhub-plan', 'SKILL.md'), 'utf8')).toBe('their own')
  })

  it('does not keep a text equal to Workhub’s, and drops the version it replaces', async () => {
    const { service, own, claudeSkills } = setup()
    await service.installSkills('default', ['workhub-plan'])
    await service.saveSkill('workhub-plan', mine)
    expect(existsSync(join(own, 'workhub-plan'))).toBe(true)
    const back = await service.saveSkill('workhub-plan', PLAN)
    expect(back).toEqual({ ok: true, updated: ['default'] })
    expect(existsSync(join(own, 'workhub-plan'))).toBe(false)
    expect(readFileSync(join(claudeSkills, 'workhub-plan', 'SKILL.md'), 'utf8')).toBe(PLAN)
    expect((await service.status()).edited).toEqual([])
  })

  it('restores Workhub’s text in the installed copies, and the skill can be edited again', async () => {
    const { service, own, claudeSkills } = setup()
    await service.installSkills('default', ['workhub-plan'])
    await service.saveSkill('workhub-plan', mine)
    expect(await service.restoreSkill('workhub-plan')).toEqual({ ok: true, updated: ['default'] })
    expect(existsSync(join(own, 'workhub-plan'))).toBe(false)
    expect(readFileSync(join(claudeSkills, 'workhub-plan', 'SKILL.md'), 'utf8')).toBe(PLAN)
    expect(service.skillText('workhub-plan').edited).toBe(false)
    expect(await service.saveSkill('workhub-plan', mine)).toEqual({ ok: true, updated: ['default'] })
  })

  it('shows an installed copy of the previous text as outdated, and Update brings the user’s text', async () => {
    const { service, own, claudeSkills } = setup()
    await service.installSkills('default', ['workhub-plan'])
    // The version appears while no copy is refreshed (written by hand): the installed copy is older.
    mkdirSync(join(own, 'workhub-plan'), { recursive: true })
    writeFileSync(join(own, 'workhub-plan', 'SKILL.md'), mine)
    expect((await service.status()).accounts[0]!.skills['workhub-plan']).toBe('outdated')
    expect(await service.skillsSummary()).toEqual({ total: 1, installed: 0, outdated: 1 })
    expect(await service.installSkills('default')).toContain('workhub-plan')
    expect(readFileSync(join(claudeSkills, 'workhub-plan', 'SKILL.md'), 'utf8')).toBe(mine)
    expect(await service.removeSkills('default', ['workhub-plan'])).toEqual(['workhub-plan'])
  })
})

describe('the IPC channels for the skill editor', () => {
  const handlers = (service: AgentToolsService) => {
    const map = new Map<string, (...args: unknown[]) => unknown>()
    const ipc: IpcRegistrar = { handle: (c, fn) => void map.set(c, fn as (...args: unknown[]) => unknown), on: () => undefined }
    registerAgentToolsIpc(ipc, service)
    return (channel: string, ...args: unknown[]) => map.get(channel)!({}, ...args)
  }

  it('check the name and the text before the service sees them', async () => {
    const { service } = setup()
    const call = handlers(service)
    for (const channel of ['agentTools:skillText', 'agentTools:saveSkill', 'agentTools:restoreSkill']) {
      for (const bad of [undefined, 3, 'plan', 'workhub-Plan', '../workhub-plan', 'workhub-']) {
        expect(() => call(channel, bad, mine)).toThrow('bad skill')
      }
    }
    expect(() => call('agentTools:saveSkill', 'workhub-plan', 42)).toThrow('bad text')
    expect(() => call('agentTools:saveSkill', 'workhub-plan', 'x'.repeat(SKILL_TEXT_LIMIT * 5 + 1))).toThrow('bad text')
    // A well-formed name that is not shipped reaches the service, which says so.
    await expect(call('agentTools:saveSkill', 'workhub-nope', mine)).resolves.toEqual({ ok: false, reason: 'unknown' })
    expect(() => call('agentTools:skillText', 'workhub-nope')).toThrow(/unknown skill/)
    await expect(call('agentTools:saveSkill', 'workhub-plan', mine)).resolves.toEqual({ ok: true, updated: [] })
    expect((call('agentTools:skillText', 'workhub-plan') as { edited: boolean }).edited).toBe(true)
    await expect(call('agentTools:restoreSkill', 'workhub-plan')).resolves.toEqual({ ok: true, updated: [] })
  })
})

describe('the skill editor', () => {
  const footer = (over: Partial<Parameters<typeof EditSkillFooter>[0]> = {}) =>
    renderToStaticMarkup(createElement(EditSkillFooter, { edited: false, changed: false, busy: false, failure: null, onSave: () => undefined, onRestore: () => undefined, onCancel: () => undefined, ...over }))

  const saveButton = (html: string) => /<button[^>]*data-testid="edit-skill-save"[^>]*>/.exec(html)![0]

  it('labels the textarea and shows the text and the help line', () => {
    const html = renderToStaticMarkup(createElement(EditSkillBody, { skill: 'workhub-plan', text: 'Some <text>', loading: false, onText: () => undefined }))
    expect(html).toMatch(/<label[^>]*for="([^"]+)"[^>]*>Text of the workhub-plan skill<\/label>/)
    const id = /<label[^>]*for="([^"]+)"/.exec(html)![1]
    expect(html).toContain(`id="${id}"`)
    expect(html).toContain('font-mono')
    expect(html).toContain('Some &lt;text&gt;')
    expect(html).toContain('frontmatter')
    expect(html).toContain('Saving updates the copies Workhub installed')
  })

  it('says it is loading before the text arrives', () => {
    expect(renderToStaticMarkup(createElement(EditSkillBody, { skill: 'workhub-plan', text: '', loading: true, onText: () => undefined }))).toContain('Loading the skill')
  })

  it('disables Save until the text changes and offers Restore only on an edited skill', () => {
    const plain = footer()
    expect(saveButton(plain)).toContain(' disabled=""')
    expect(plain).not.toContain('edit-skill-restore')
    expect(plain).not.toContain('edit-skill-error')
    const changed = footer({ changed: true })
    expect(saveButton(changed)).not.toContain(' disabled=""')
    expect(saveButton(footer({ changed: true, busy: true }))).toContain(' disabled=""')
    const edited = footer({ edited: true, changed: true })
    expect(edited).toContain('edit-skill-restore')
    expect(edited).toContain('Restore Workhub’s text')
    expect(edited).toContain('Cancel')
  })

  it('says why a save was refused, one message per reason', () => {
    const messages: Record<SaveFailure, string> = {
      empty: 'The text is empty.',
      tooLong: '200,000 characters',
      noFrontmatter: 'description: line',
      unknown: 'does not ship this skill'
    }
    for (const [reason, text] of Object.entries(messages)) {
      const html = footer({ changed: true, failure: reason as SaveFailure })
      expect(html).toContain('role="alert"')
      expect(html).toContain(text)
    }
  })

  it('marks the edited skills in the list, each with an Edit action', () => {
    const html = renderToStaticMarkup(createElement(SkillsList, { skills: ['workhub-board', 'workhub-plan'], edited: ['workhub-plan'], onEdit: () => undefined }))
    expect(html.match(/>Edited</g)).toHaveLength(1)
    expect(html.indexOf('workhub-plan')).toBeLessThan(html.indexOf('>Edited<'))
    expect(html).toContain('aria-label="Edit workhub-board"')
    expect(html).toContain('aria-label="Edit workhub-plan"')
    expect(renderToStaticMarkup(createElement(SkillsList, { skills: [], edited: [], onEdit: () => undefined }))).toBe('')
  })
})

describe('the text kept for an edited skill, at its edges', () => {
  const NAME = 'workhub-metrics'
  const text = (frontmatter: string, body = 'Body.') => `---\n${frontmatter}\n---\n\n${body}\n`

  it('takes a description written on the lines under its key, and refuses one that says nothing', () => {
    expect(prepareSkillText(NAME, text('name: x\ndescription: >\n  Reads the numbers of a flow.\n  Trigger: add a metric.')).ok).toBe(true)
    expect(prepareSkillText(NAME, text('name: x\ndescription:\n  Reads the numbers of a flow.')).ok).toBe(true)
    for (const empty of ['description: ""', "description: ''", 'description: >', 'description: |', 'description:', 'description: >\nlicense: MIT']) {
      expect(prepareSkillText(NAME, text(`name: x\n${empty}`)), empty).toEqual({ ok: false, reason: 'noFrontmatter' })
    }
  })

  it('keeps one name, the folder name, whatever was typed, and never touches a name in the body', () => {
    const out = prepareSkillText(NAME, text('name: mine\ndescription: Does things.\nname: again', 'name: not a key'))
    if (!out.ok) throw new Error(out.reason)
    expect(out.text).toBe('---\nname: workhub-metrics\ndescription: Does things.\n---\n\nname: not a key\n')
  })

  it('writes Unix line ends whatever the editor gave', () => {
    const out = prepareSkillText(NAME, '---\r\nname: x\r\ndescription: Does things.\r\n---\r\n\r\nBody.\r\n')
    if (!out.ok) throw new Error(out.reason)
    expect(out.text).toBe('---\nname: workhub-metrics\ndescription: Does things.\n---\n\nBody.\n')
    expect(out.text).not.toContain('\r')
  })
})

import { describe, expect, it } from 'vitest'
import { APP_TOKEN_NAMES, appTokens, appXtermTheme, CHART_MARK_CONTRAST, chartTokens, contrast, findTerminalTheme, isDarkTheme, mix, searchTerminalThemes, TERMINAL_THEMES, terminalFontStack, xtermTheme } from '../src/renderer/lib/terminalThemes'
import { resolveAppearance } from '../src/renderer/lib/appearance'

describe('terminal themes', () => {
  it('bundle the Workhub 1 catalog with complete palettes', () => {
    expect(TERMINAL_THEMES.length).toBeGreaterThan(400)
    for (const th of TERMINAL_THEMES) {
      expect(th.background).toMatch(/^#[0-9a-f]{6}$/)
      expect(th.foreground).toMatch(/^#[0-9a-f]{6}$/)
      expect(th.palette).toHaveLength(16)
    }
    expect(new Set(TERMINAL_THEMES.map((th) => th.name)).size).toBe(TERMINAL_THEMES.length)
  })

  it('find by exact name and search case-insensitively', () => {
    expect(findTerminalTheme('Catppuccin Mocha')?.background).toBe('#1e1e2e')
    expect(findTerminalTheme('')).toBeUndefined()
    expect(searchTerminalThemes('CATPPUCCIN').map((th) => th.name)).toContain('Catppuccin Latte')
    expect(searchTerminalThemes('').length).toBe(TERMINAL_THEMES.length)
  })

  it('tell dark from light and map the ANSI palette to xterm', () => {
    const latte = findTerminalTheme('Catppuccin Latte')!
    const mocha = findTerminalTheme('Catppuccin Mocha')!
    expect(isDarkTheme(latte)).toBe(false)
    expect(isDarkTheme(mocha)).toBe(true)
    const x = xtermTheme(mocha)
    expect(x.background).toBe(mocha.background)
    expect(x.red).toBe(mocha.palette[1])
    expect(x.brightWhite).toBe(mocha.palette[15])
  })

  it('derive readable app tokens from a theme', () => {
    for (const name of ['Catppuccin Mocha', 'Catppuccin Latte', 'Solarized Light', 'Dracula']) {
      const th = findTerminalTheme(name)
      if (!th) continue
      const tokens = appTokens(th)
      expect(tokens['--wh-bg']).toBe(th.background)
      expect(contrast(tokens['--wh-accent']!, th.background)).toBeGreaterThanOrEqual(3)
      expect(contrast(tokens['--wh-text']!, th.background)).toBeGreaterThan(3)
    }
  })

  it('derive chart colors that read on every bundled theme', () => {
    for (const th of TERMINAL_THEMES) {
      const tokens = appTokens(th)
      const surface = tokens['--wh-surface']!
      const marks = [...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `--wh-series-${n}`), '--wh-series-other', ...[1, 2, 3, 4, 5].map((n) => `--wh-ramp-${n}`)]
      for (const name of marks) expect(contrast(tokens[name]!, surface), `${th.name} ${name}`).toBeGreaterThanOrEqual(CHART_MARK_CONTRAST - 0.01)
      // The text drawn on a series is the one of black and white that reads better on it.
      for (let n = 1; n <= 8; n++) expect(contrast(tokens[`--wh-series-ink-${n}`]!, tokens[`--wh-series-${n}`]!), `${th.name} ink ${n}`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(tokens['--wh-chart-tip-text']!, tokens['--wh-chart-tip']!), `${th.name} tip`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('take the series from the theme when its hues are apart, and keep the own series when they are not', () => {
    const dracula = findTerminalTheme('Dracula')!
    const themed = chartTokens(dracula)
    // Dracula's blue is its ANSI blue, not the app's.
    expect(themed['--wh-series-1']).not.toBe('#3987e5')
    const gray = { name: 'gray', background: '#101010', foreground: '#e0e0e0', cursor: '', selection: '', palette: Array<string>(16).fill('#808080') }
    expect(chartTokens(gray)['--wh-series-2']).toBe('#d95926')
    // Turning "use the theme across the app" off clears the chart tokens too.
    for (const name of Object.keys(themed)) expect(APP_TOKEN_NAMES).toContain(name)
  })

  it('mix colors and build a font stack', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(terminalFontStack('', 'monospace')).toBe('monospace')
    expect(terminalFontStack('Fira Code', 'monospace')).toBe('"Fira Code", monospace')
  })

  it('let a theme that colors the app decide light or dark', () => {
    expect(resolveAppearance({ theme: 'dark', themeApp: true, terminalTheme: 'Catppuccin Latte' }, true)).toBe('light')
    expect(resolveAppearance({ theme: 'dark', themeApp: false, terminalTheme: 'Catppuccin Latte' }, true)).toBe('dark')
    expect(resolveAppearance({ theme: 'system', themeApp: true, terminalTheme: '' }, false)).toBe('light')
  })
})

describe('terminal colors without a terminal theme', () => {
  it("takes the app's tokens and selects with the accent at 30 %, visible on light and dark", () => {
    expect(appXtermTheme({ background: '#f5f6f8', foreground: '#14171c', accent: '#0d9488' })).toEqual({
      background: '#f5f6f8',
      foreground: '#14171c',
      cursor: '#0d9488',
      selectionBackground: '#0d94884d'
    })
  })
})

describe('terminal theme selection', () => {
  it('is written as #rrggbbaa, which xterm reads (it ignores rgb(r g b / a))', () => {
    const th = findTerminalTheme(TERMINAL_THEMES[0]!.name)!
    expect(xtermTheme(th).selectionBackground).toMatch(/^#[0-9a-f]{8}$/)
  })
})

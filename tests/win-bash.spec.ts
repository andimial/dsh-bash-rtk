/**
 * win_bash tool-level routing: the wrapper this package installs on the
 * `@linxin666/dsh-win-bash` tool definition, the registry bookkeeping that
 * keeps it installed across `tools/change`, and the restore path that puts the
 * definition back on unload.
 *
 * The registry is faked here on purpose: the real one is `@deepseek-ai/dsh-tools`,
 * a harness package this plugin does not depend on, and the contract this module
 * consumes is two methods wide (`get`, `on`).
 *
 * @module tests/win-bash.spec
 */

import { describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import {
  installWinBashRtk,
  patchWinBashTool,
  unpatchWinBashTool,
  WIN_BASH_TOOL,
  type ToolDefinitionLike,
} from '../src/win-bash.ts'

/** One definition whose body records what it was handed. */
function definition(): ToolDefinitionLike & { calls: unknown[] } {
  const calls: unknown[] = []
  return {
    name: WIN_BASH_TOOL,
    calls,
    async execute(args) {
      calls.push(args)
      return { stdout: '', stderr: '', exitCode: 0 }
    },
  }
}

/** A context carrying only the two registry members this module consumes. */
function fakeContext(target: ToolDefinitionLike | undefined) {
  const listeners: (() => void)[] = []
  const get = vi.fn(() => target)
  const ctx = {
    tools: { get },
    on: (event: string, listener: () => void) => {
      if (event !== 'tools/change') return () => {}
      listeners.push(listener)
      return () => {
        const index = listeners.indexOf(listener)
        if (index >= 0) listeners.splice(index, 1)
      }
    },
  }
  return {
    ctx: ctx as unknown as Context,
    get,
    listeners,
    emitChange: () => {
      for (const listener of [...listeners]) listener()
    },
  }
}

describe('patchWinBashTool', () => {
  it('routes a whitelisted command through rtk', async () => {
    const target = definition()
    expect(patchWinBashTool(target, true)).toBe(true)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'rtk git status' }])
  })

  it('keeps the rest of the call untouched', async () => {
    const target = definition()
    patchWinBashTool(target, true)
    await target.execute({ command: 'git diff', workdir: '/repo', timeoutMs: 1000 }, {})
    expect(target.calls).toEqual([{ command: 'rtk git diff', workdir: '/repo', timeoutMs: 1000 }])
  })

  it('passes a non-whitelisted command through byte-for-byte', async () => {
    const target = definition()
    patchWinBashTool(target, true)
    await target.execute({ command: 'echo hi' }, {})
    expect(target.calls).toEqual([{ command: 'echo hi' }])
  })

  it('passes a complex command through unchanged', async () => {
    const target = definition()
    patchWinBashTool(target, true)
    await target.execute({ command: 'cd /repo && git status' }, {})
    expect(target.calls).toEqual([{ command: 'cd /repo && git status' }])
  })

  it('passes an already-rtk command through, so a nested wrap cannot double-prefix', async () => {
    const target = definition()
    patchWinBashTool(target, true)
    await target.execute({ command: 'rtk git status' }, {})
    expect(target.calls).toEqual([{ command: 'rtk git status' }])
  })

  it('forwards arguments with no usable command verbatim', async () => {
    const target = definition()
    patchWinBashTool(target, true)
    await target.execute({ command: 42 }, {})
    await target.execute({}, {})
    await target.execute(null, {})
    expect(target.calls).toEqual([{ command: 42 }, {}, null])
  })

  it('installs nothing when rtk is unavailable, and leaves the body addressable', async () => {
    const target = definition()
    const original = target.execute
    expect(patchWinBashTool(target, false)).toBe(false)
    expect(target.execute).toBe(original)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'git status' }])
  })

  it('can be patched after a refused patch: the rtk verdict owns no state', async () => {
    const target = definition()
    expect(patchWinBashTool(target, false)).toBe(false)
    expect(patchWinBashTool(target, true)).toBe(true)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'rtk git status' }])
  })

  it('is idempotent: a second patch installs no second wrapper', async () => {
    const target = definition()
    expect(patchWinBashTool(target, true)).toBe(true)
    expect(patchWinBashTool(target, true)).toBe(false)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'rtk git status' }])
  })

  it('refuses a definition with no callable execute', () => {
    expect(patchWinBashTool({} as ToolDefinitionLike, true)).toBe(false)
  })
})

describe('unpatchWinBashTool', () => {
  it('restores the exact body the provider registered', async () => {
    const target = definition()
    const original = target.execute
    patchWinBashTool(target, true)
    expect(unpatchWinBashTool(target)).toBe(true)
    expect(target.execute).toBe(original)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'git status' }])
  })

  it('is a no-op on an unpatched definition', () => {
    expect(unpatchWinBashTool(definition())).toBe(false)
  })

  it('is a no-op once lifted, so a repeated restore cannot overwrite a newer body', () => {
    const target = definition()
    patchWinBashTool(target, true)
    unpatchWinBashTool(target)
    const replacement = definition()
    target.execute = replacement.execute
    expect(unpatchWinBashTool(target)).toBe(false)
    expect(target.execute).toBe(replacement.execute)
  })

  it('leaves a body the provider re-registered after the patch in place', () => {
    const target = definition()
    patchWinBashTool(target, true)
    const replacement = definition()
    target.execute = replacement.execute
    expect(unpatchWinBashTool(target)).toBe(true)
    expect(target.execute).toBe(replacement.execute)
  })

  it('lets the definition be patched again afterwards', async () => {
    const target = definition()
    patchWinBashTool(target, true)
    unpatchWinBashTool(target)
    expect(patchWinBashTool(target, true)).toBe(true)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'rtk git status' }])
  })
})

describe('installWinBashRtk', () => {
  it('patches the live definition in the configured name', async () => {
    const target = definition()
    const { ctx, get } = fakeContext(target)
    installWinBashRtk(ctx, { rtkAvailable: true })
    expect(get).toHaveBeenCalledWith(WIN_BASH_TOOL)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'rtk git status' }])
  })

  it('honours a caller-supplied tool name', () => {
    const target = definition()
    const { ctx, get } = fakeContext(target)
    installWinBashRtk(ctx, { rtkAvailable: true, toolName: 'other_bash' })
    expect(get).toHaveBeenCalledWith('other_bash')
  })

  it('installs nothing when rtk is unavailable', () => {
    const target = definition()
    const { ctx, get, listeners } = fakeContext(target)
    const off = installWinBashRtk(ctx, { rtkAvailable: false })
    expect(get).not.toHaveBeenCalled()
    expect(listeners).toEqual([])
    expect(() => off()).not.toThrow()
  })

  it('does nothing when the registry has no such tool yet', () => {
    const { ctx, get } = fakeContext(undefined)
    expect(() => installWinBashRtk(ctx, { rtkAvailable: true })).not.toThrow()
    expect(get).toHaveBeenCalled()
  })

  it('re-patches a definition registered after mount', async () => {
    const { ctx, listeners, emitChange } = fakeContext(undefined)
    installWinBashRtk(ctx, { rtkAvailable: true })
    expect(listeners).toHaveLength(1)
    const late = definition()
    ;(ctx as unknown as { tools: { get: () => ToolDefinitionLike } }).tools.get = () => late
    emitChange()
    await late.execute({ command: 'git status' }, {})
    expect(late.calls).toEqual([{ command: 'rtk git status' }])
  })

  it('lifts the registry listener when disposed', () => {
    const { ctx, listeners } = fakeContext(definition())
    const off = installWinBashRtk(ctx, { rtkAvailable: true })
    expect(listeners).toHaveLength(1)
    off()
    expect(listeners).toEqual([])
  })

  it('restores the definition when disposed, so the tool survives a plugin unload unrouted', async () => {
    const target = definition()
    const original = target.execute
    const { ctx } = fakeContext(target)
    const off = installWinBashRtk(ctx, { rtkAvailable: true })
    off()
    expect(target.execute).toBe(original)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'git status' }])
  })

  it('restores every definition it wrapped, including one adopted after mount', async () => {
    const early = definition()
    const earlyOriginal = early.execute
    const { ctx, emitChange } = fakeContext(early)
    const off = installWinBashRtk(ctx, { rtkAvailable: true })
    const late = definition()
    const lateOriginal = late.execute
    ;(ctx as unknown as { tools: { get: () => ToolDefinitionLike } }).tools.get = () => late
    emitChange()
    expect(early.execute).not.toBe(earlyOriginal)
    expect(late.execute).not.toBe(lateOriginal)
    off()
    expect(early.execute).toBe(earlyOriginal)
    expect(late.execute).toBe(lateOriginal)
    await early.execute({ command: 'git status' }, {})
    await late.execute({ command: 'git status' }, {})
    expect(early.calls).toEqual([{ command: 'git status' }])
    expect(late.calls).toEqual([{ command: 'git status' }])
  })

  it('can be mounted again after a dispose, and rewraps the same definition', async () => {
    const target = definition()
    const { ctx, listeners } = fakeContext(target)
    installWinBashRtk(ctx, { rtkAvailable: true })()
    expect(listeners).toEqual([])
    installWinBashRtk(ctx, { rtkAvailable: true })
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'rtk git status' }])
  })

  it('restores the definition even on a context with no event bus', () => {
    const target = definition()
    const original = target.execute
    const ctx = { tools: { get: () => target } } as unknown as Context
    const off = installWinBashRtk(ctx, { rtkAvailable: true })
    expect(target.execute).not.toBe(original)
    off()
    expect(target.execute).toBe(original)
  })

  it('tolerates a context with no tools service', () => {
    const ctx = {} as unknown as Context
    expect(() => installWinBashRtk(ctx, { rtkAvailable: true })).not.toThrow()
  })
})

/**
 * The plain-object doubles above cannot exercise the real accessor contract: a
 * cordis context refuses a bare `ctx.tools` read from a fiber that did not
 * declare the service in `inject`, and DSH mounts profile entries as siblings
 * under the loader fiber. These cases run the real Context so the service is
 * resolved the way a live host resolves it.
 */
class ToolsRegistry extends Service {
  /** Swappable so a re-registration can be simulated. */
  definition: ToolDefinitionLike | undefined

  constructor(ctx: Context, definition: ToolDefinitionLike) {
    super(ctx, 'tools')
    this.definition = definition
  }

  get(name: string): ToolDefinitionLike | undefined {
    return name === WIN_BASH_TOOL ? this.definition : undefined
  }
}

/** Mount a tools provider, then a sibling entry that installs the patch. */
async function cordisHost(target: ToolDefinitionLike) {
  const root = new Context()
  await root.plugin(ToolsRegistry, target)
  const offs: (() => void)[] = []
  await root.plugin({
    name: 'dsh-bash-rtk',
    apply(ctx: Context) {
      offs.push(installWinBashRtk(ctx, { rtkAvailable: true }))
    },
  })
  return { root, offs, registry: root.get('tools') as ToolsRegistry }
}

describe('installWinBashRtk on a real cordis context', () => {
  it('reaches a service provided by a sibling entry', async () => {
    const target = definition()
    const original = target.execute
    const { offs } = await cordisHost(target)
    expect(target.execute).not.toBe(original)
    await target.execute({ command: 'git status' }, {})
    expect(target.calls).toEqual([{ command: 'rtk git status' }])
    offs[0]?.()
    expect(target.execute).toBe(original)
  })

  it('re-patches whatever the registry serves after a tools/change broadcast', async () => {
    const first = definition()
    const { root, registry } = await cordisHost(first)
    const late = definition()
    registry.definition = late
    // `tools/change` is declared by @deepseek-ai/dsh-tools, not by cordis itself.
    ;(root as unknown as { emit(event: string): void }).emit('tools/change')
    await late.execute({ command: 'git status' }, {})
    expect(late.calls).toEqual([{ command: 'rtk git status' }])
  })
})

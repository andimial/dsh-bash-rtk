import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import type { SandboxMode } from '@deepseek-ai/dsh-sandbox'
import { RtkSandboxBashExecutor } from '../src/index.ts'
import { sandboxHarness } from './support/sandbox-harness.ts'

async function setup(config: { mode?: SandboxMode } = {}) {
  const { ctx, calls } = await sandboxHarness(config)
  await ctx.plugin(RtkSandboxBashExecutor, { graceMs: 200, rtkAvailable: true })
  const bash = ctx.shell as RtkSandboxBashExecutor
  return { ctx, bash, calls }
}

/** Run one resolved spec to completion: dsh >=0.2 replaced `run()` with `execute()` + `result()`. */
async function run(bash: RtkSandboxBashExecutor, command: string) {
  const execution = await bash.execute(bash.resolve({ command }))
  return await execution.result()
}

describe('RtkSandboxBashExecutor', () => {
  it('registers as ctx.shell', async () => {
    const { bash } = await setup()
    expect(bash).toBeInstanceOf(RtkSandboxBashExecutor)
  })

  it('routes eligible commands before the sandbox confines them', async () => {
    const { bash, calls } = await setup({ mode: 'read-only' })
    await run(bash, 'git status')
    expect(calls).toEqual([{
      argv: ['bash', '-c', 'rtk git status'],
      policy: { mode: 'read-only', workspaceRoot: resolve(process.cwd()) },
    }])
  })

  it('keeps routing full-access runs on every host', async () => {
    const { bash } = await setup({ mode: 'danger-full-access' })
    expect(bash.resolve({ command: 'git status' }).command).toBe('rtk git status')
  })

  it('leaves complex commands unchanged before confinement', async () => {
    const { bash, calls } = await setup({ mode: 'read-only' })
    await run(bash, 'git status; echo done')
    expect(calls[0]?.argv).toEqual(['bash', '-c', 'git status; echo done'])
  })

  it('leaves non-whitelisted commands unchanged before confinement', async () => {
    const { bash, calls } = await setup({ mode: 'read-only' })
    await run(bash, 'ls -la')
    expect(calls[0]?.argv).toEqual(['bash', '-c', 'ls -la'])
  })

  it('stamps sandbox facts on the result', async () => {
    const { bash } = await setup({ mode: 'read-only' })
    const result = await run(bash, 'echo hi')
    expect(result.sandbox).toEqual({ mode: 'read-only', denied: false, enforcement: 'full' })
  })
})

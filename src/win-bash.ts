/**
 * win_bash tool-level routing, for the `@linxin666/dsh-win-bash` provider.
 *
 * win_bash drives its own persistent bash process through `ctx.subprocess`, so
 * its commands never cross `ctx.shell.resolve()` — the seam the executors in
 * ./index.ts rewrite. The registered tool definition is the only reachable
 * seam: the registry stores that object by reference (`ToolsService.get()`
 * hands back the very definition `register()` inserted), so this module swaps
 * `execute` for a wrapper that rewrites `args.command` and then calls the
 * original body.
 *
 * Everything else stays the original tool's: schema, output contract,
 * workdir/timeout/background handling, and every refusal path. The wrap happens
 * on the model's command BEFORE the tool prefixes its own `cd … &&`, so the
 * three gates judge the source the caller wrote. A command they do not admit
 * passes through byte-for-byte.
 *
 * The patch records the original `execute` and is reversible: unloading the
 * plugin puts the definition back exactly as its provider registered it. It is
 * also re-applied on `tools/change`, because a plugin reload inserts a fresh
 * definition object.
 *
 * @module @deeptrial/dsh-bash-rtk/win-bash
 */

import type { Context } from '@deepseek-ai/cordis'
import { wrapWithRtk } from './wrap.ts'
import { probeRtk } from './rtk.ts'

/** The tool this module patches; the provider's own constant, replicated here. */
export const WIN_BASH_TOOL = 'win_bash'

/** The part of a registered tool definition this module needs. */
export interface ToolDefinitionLike {
  readonly name?: string
  execute: (args: unknown, exec: unknown) => Promise<unknown>
}

/** The part of the tools registry this module needs. */
export interface ToolRegistryLike {
  get(name: string): ToolDefinitionLike | undefined
  on?(event: string, listener: () => void): () => void
}

/** One live patch: what to put back, and the wrapper to compare against. */
interface PatchRecord {
  readonly original: ToolDefinitionLike['execute']
  readonly wrapper: ToolDefinitionLike['execute']
}

/**
 * Live patches, keyed by the definition object they replaced. A weak key is
 * what makes an unregistered definition collectable: no entry outlives the
 * object it instruments.
 */
const PATCHES = new WeakMap<ToolDefinitionLike, PatchRecord>()

/** What one install run accepts. */
export interface WinBashOptions {
  /** rtk availability; defaults to the same process probe the executors use. */
  readonly rtkAvailable?: boolean
  /** Tool name to patch; defaults to {@link WIN_BASH_TOOL}. */
  readonly toolName?: string
}

/**
 * Read one service from a cordis context.
 *
 * A bare property read (`ctx.tools`) is NOT how cordis resolves a service: the
 * context proxy answers it only along the declaring fiber's ancestor chain and
 * otherwise throws `cannot get property "tools" without inject`. DSH mounts
 * every profile entry under the loader fiber, so a service provided by one entry
 * is a *sibling* to the others and unreachable that way. `ctx.get()` is the
 * accessor that crosses to a sibling, and it answers undefined — never throws —
 * for a service nobody provides.
 *
 * The property fallback stays for plain-object contexts (spec doubles, hosts
 * that hand the service over directly).
 * @param ctx - the context to read.
 * @param name - the service name.
 * @returns the service, or undefined when it is not available.
 */
function readService<T>(ctx: Context, name: string): T | undefined {
  const get = (ctx as unknown as { get?: (service: string) => unknown }).get
  if (typeof get === 'function') {
    try {
      return get.call(ctx, name) as T | undefined
    } catch {
      return undefined
    }
  }
  try {
    return (ctx as unknown as Record<string, T>)[name]
  } catch {
    return undefined
  }
}

/**
 * Replace one win_bash definition's `execute` with an rtk-rewriting wrapper.
 *
 * The wrapper forwards everything it was given except `command`, which goes
 * through the same {@link wrapWithRtk} policy the executors use — one policy,
 * one set of tests, no second copy of the three gates.
 * @param definition - the registered definition to patch in place.
 * @param rtkAvailable - whether the `rtk` binary resolved on PATH.
 * @returns true when this call installed the wrapper. False means nothing was
 * replaced: the definition is already patched, carries no callable `execute`,
 * or rtk is absent — in which case the tool must keep its shipped behavior.
 */
export function patchWinBashTool(definition: ToolDefinitionLike, rtkAvailable: boolean): boolean {
  if (!rtkAvailable) return false
  if (typeof definition?.execute !== 'function') return false
  if (PATCHES.has(definition)) return false
  const original = definition.execute
  const wrapper: ToolDefinitionLike['execute'] = async (args, exec) => {
    if (args !== null && typeof args === 'object' && !Array.isArray(args)) {
      const { command } = args as { command?: unknown }
      if (typeof command === 'string') {
        const wrapped = wrapWithRtk(command, true, 'bash')
        if (wrapped !== command) args = { ...(args as Record<string, unknown>), command: wrapped }
      }
    }
    return original.call(definition, args, exec)
  }
  definition.execute = wrapper
  PATCHES.set(definition, { original, wrapper })
  return true
}

/**
 * Put one definition's `execute` back the way its provider registered it.
 *
 * The record is dropped first, so a throwing assignment cannot leave the map
 * claiming a patch that is no longer installed. The write happens only when the
 * wrapper is still the live `execute`: a provider that re-registered the tool
 * already owns the current body, and overwriting it would discard their work.
 * @param definition - the definition to restore.
 * @returns true when a live patch was lifted.
 */
export function unpatchWinBashTool(definition: ToolDefinitionLike): boolean {
  const record = PATCHES.get(definition)
  if (record === undefined) return false
  PATCHES.delete(definition)
  if (definition.execute === record.wrapper) definition.execute = record.original
  return true
}

/**
 * Patch the live win_bash definition and keep it patched across registry
 * changes. Nothing happens when rtk is absent: the tool then behaves exactly as
 * its provider shipped it.
 * @param ctx - the context carrying the tools registry.
 * @param options - the rtk verdict and the tool name to patch.
 * @returns the disposer that lifts the registry listener AND restores every
 * definition this run patched.
 */
export function installWinBashRtk(ctx: Context, options: WinBashOptions = {}): () => void {
  const rtkAvailable = options.rtkAvailable ?? probeRtk()
  if (!rtkAvailable) return () => {}
  const toolName = options.toolName ?? WIN_BASH_TOOL
  /** Every definition this run wrapped, so the disposer can restore all of them. */
  const patched = new Set<ToolDefinitionLike>()
  const patch = (): void => {
    const tools = readService<ToolRegistryLike>(ctx, 'tools')
    if (typeof tools?.get !== 'function') return
    const definition = tools.get(toolName)
    if (definition === undefined) return
    if (patchWinBashTool(definition, true)) patched.add(definition)
  }
  const restore = (): void => {
    for (const definition of patched) unpatchWinBashTool(definition)
    patched.clear()
  }
  patch()
  const on = (ctx as unknown as { on?: (event: string, listener: () => void) => () => void }).on
  if (typeof on !== 'function') return restore
  const off = on.call(ctx, 'tools/change', patch)
  return () => {
    if (typeof off === 'function') off()
    restore()
  }
}

export default installWinBashRtk

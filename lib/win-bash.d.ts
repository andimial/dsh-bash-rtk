import { Context } from "@deepseek-ai/cordis";
//#region src/win-bash.d.ts
/** The tool this module patches; the provider's own constant, replicated here. */
declare const WIN_BASH_TOOL = "win_bash";
/** The part of a registered tool definition this module needs. */
interface ToolDefinitionLike {
  readonly name?: string;
  execute: (args: unknown, exec: unknown) => Promise<unknown>;
}
/** The part of the tools registry this module needs. */
interface ToolRegistryLike {
  get(name: string): ToolDefinitionLike | undefined;
  on?(event: string, listener: () => void): () => void;
}
/** What one install run accepts. */
interface WinBashOptions {
  /** rtk availability; defaults to the same process probe the executors use. */
  readonly rtkAvailable?: boolean;
  /** Tool name to patch; defaults to {@link WIN_BASH_TOOL}. */
  readonly toolName?: string;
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
declare function patchWinBashTool(definition: ToolDefinitionLike, rtkAvailable: boolean): boolean;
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
declare function unpatchWinBashTool(definition: ToolDefinitionLike): boolean;
/**
 * Patch the live win_bash definition and keep it patched across registry
 * changes. Nothing happens when rtk is absent: the tool then behaves exactly as
 * its provider shipped it.
 * @param ctx - the context carrying the tools registry.
 * @param options - the rtk verdict and the tool name to patch.
 * @returns the disposer that lifts the registry listener AND restores every
 * definition this run patched.
 */
declare function installWinBashRtk(ctx: Context, options?: WinBashOptions): () => void;
//#endregion
export { ToolDefinitionLike, ToolRegistryLike, WIN_BASH_TOOL, WinBashOptions, installWinBashRtk as default, installWinBashRtk, patchWinBashTool, unpatchWinBashTool };
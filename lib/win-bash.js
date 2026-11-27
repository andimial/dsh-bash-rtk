import { wrapWithRtk } from "./wrap.js";
import { t as probeRtk } from "./rtk-MOPO1A7J.js";
//#region src/win-bash.ts
/** The tool this module patches; the provider's own constant, replicated here. */
const WIN_BASH_TOOL = "win_bash";
/**
* Live patches, keyed by the definition object they replaced. A weak key is
* what makes an unregistered definition collectable: no entry outlives the
* object it instruments.
*/
const PATCHES = /* @__PURE__ */ new WeakMap();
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
function readService(ctx, name) {
	const get = ctx.get;
	if (typeof get === "function") try {
		return get.call(ctx, name);
	} catch {
		return;
	}
	try {
		return ctx[name];
	} catch {
		return;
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
function patchWinBashTool(definition, rtkAvailable) {
	if (!rtkAvailable) return false;
	if (typeof definition?.execute !== "function") return false;
	if (PATCHES.has(definition)) return false;
	const original = definition.execute;
	const wrapper = async (args, exec) => {
		if (args !== null && typeof args === "object" && !Array.isArray(args)) {
			const { command } = args;
			if (typeof command === "string") {
				const wrapped = wrapWithRtk(command, true, "bash");
				if (wrapped !== command) args = {
					...args,
					command: wrapped
				};
			}
		}
		return original.call(definition, args, exec);
	};
	definition.execute = wrapper;
	PATCHES.set(definition, {
		original,
		wrapper
	});
	return true;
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
function unpatchWinBashTool(definition) {
	const record = PATCHES.get(definition);
	if (record === void 0) return false;
	PATCHES.delete(definition);
	if (definition.execute === record.wrapper) definition.execute = record.original;
	return true;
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
function installWinBashRtk(ctx, options = {}) {
	if (!(options.rtkAvailable ?? probeRtk())) return () => {};
	const toolName = options.toolName ?? "win_bash";
	/** Every definition this run wrapped, so the disposer can restore all of them. */
	const patched = /* @__PURE__ */ new Set();
	const patch = () => {
		const tools = readService(ctx, "tools");
		if (typeof tools?.get !== "function") return;
		const definition = tools.get(toolName);
		if (definition === void 0) return;
		if (patchWinBashTool(definition, true)) patched.add(definition);
	};
	const restore = () => {
		for (const definition of patched) unpatchWinBashTool(definition);
		patched.clear();
	};
	patch();
	const on = ctx.on;
	if (typeof on !== "function") return restore;
	const off = on.call(ctx, "tools/change", patch);
	return () => {
		if (typeof off === "function") off();
		restore();
	};
}
//#endregion
export { WIN_BASH_TOOL, installWinBashRtk as default, installWinBashRtk, patchWinBashTool, unpatchWinBashTool };

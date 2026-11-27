# win_bash 走工具定义缝，而不是第二个执行器

`win_bash`（`@linxin666/dsh-win-bash`）在自己的持久 bash 进程里跑命令，进程由它 `ctx.subprocess.spawn()` 起、命令经 `buildFrame()` 直接写进 PTY stdin。它**不经过** `ctx.shell.resolve()`，而那是本包两个执行器唯一的改写点（见 [ADR 0001](0001-pwsh-via-resolve-rewrite.md)）。结果：同一份 profile 里，`pwsh` 工具的 `git status` 是 rtk 压缩形态，`win_bash` 的 `git status` 是原生形态。本文记下补上这条链的选缝理由。

## Decision

把改写点从执行器层移到**工具定义层**：装配时取已注册的 `win_bash` 定义，把它的 `execute` 换成一层先改写 `args.command` 再调原体的包装。

```ts
const definition = ctx.tools.get('win_bash')
patchWinBashTool(definition, rtkAvailable)
```

四条约束：

1. **复用同一条策略。** 包装只调 `wrapWithRtk(command, rtkAvailable, 'bash')`（`src/wrap.ts`），不复制三道关卡。政策只有一份，测试也只有一份。
2. **判定发生在 `win_bash` 拼 `cd … &&` 之前。** 包装改的是模型写的源码；工具随后把 `args.workdir` 拼成 `cd '…' && <命令>` 是它自己的事。若顺序反过来，每条带 workdir 的调用都会被复杂度关卡判成 `&&` 而透传。
3. **幂等 + 跟随重注册。** 幂等判定与还原记录共用同一张模块级 `WeakMap`（`PATCHES`）：命中即返回，重复包装无从发生。同时监听 `tools/change`，因为插件重载会插入一个**新的**定义对象，旧补丁随之失效。
4. **rtk 缺席即不装，卸载即还原本体。** `probeRtk()` 为假时连监听都不注册，工具行为与它的提供方发版时逐字节相同，也不写任何标记。装配后每个被包装的定义连同**替换前的 `execute` 引用**一起记进模块级 `WeakMap`；disposer 先摘监听，再把记过的定义逐个还原。还原只在 `execute` 仍是本包那层包装时执行 —— 定义若已被提供方重注册，当前 body 归它所有，覆盖会丢掉它的实现。

## 为什么是这条缝

已注册定义是本包唯一能拿到、且能改输入的对象：

- `ToolsService.get(name)` 返回 `view(scope).visible.get(name)` —— 就是 `register()` 时 `layer.tools.insert(name, { definition, … })` 存进去的**同一个引用**。
- `ToolRegistration.definition` 是 `readonly` 字段，但 `ToolDefinition.execute` 是普通方法；对象本身没有被 `freeze`。
- 官方三个执行期钩子都改不了输入（见下节），所以不是「更好的做法被我们绕过了」，而是它们明确不提供这个能力。

## Considered Options

- **让 `@linxin666/dsh-win-bash` 改走 `ctx.shell.resolve()`**（拒绝，越界）：这才是架构上正确的缝，但改动落在别人的包里，本包无法交付；且 win_bash 需要的正是「持久进程 + 精确 stdout/exit code」，`resolve()` 的服务位一旦被本包执行器占住，两者会争同一个槽（ADR 0002 的单服务位）。
- **`tools/pre-execute`**（拒绝，规范排除）：契约原文 —— *Input rewriting is excluded because arguments are already logged and presented.*
- **`tools/execute`**（拒绝，规范排除）：契约原文 —— *wrappers may change only `exec.signal`, while call identity remains immutable.*
- **`tools/post-execute`**（拒绝，层次不对）：它能 `accept` 替换结果内容，但 rtk 要在**执行前**把命令换成 `rtk …`；执行后再改，子进程已经按原命令跑完，输出来自原生 git，压不了。
- **往持久 bash 里塞 `git() { rtk git "$@"; }` 之类 shim**（拒绝）：实测可行（`buildFrame` 用 `. /dev/stdin <<'MARKER'`，shell 函数跨调用存活），但要在 bash 里重写三道关卡，逻辑双份、必然漂移；而且没有任何自动注入通道 —— `BASH_ENV` 为空，shim 只能靠模型自己先调一次 `win_bash` 定义，进程重建即失效。

## Consequences

- **这是未承诺的扩展点。** `dsh-tools` 的文档没有承诺 `get()` 返回可变引用。上游若改成返回快照或 `freeze` 定义，补丁会静默失效 —— 表现是 win_bash 回到原生输出，不会报错。
- **改的是共享对象，但可逆。** 同进程里任何拿到该定义的消费者都会看到被包装的 `execute`。卸载插件（GUI 禁用、热重载）会把每个记过的定义还原成注册时的 `execute`，`rtkAvailable: false` 则根本不装；两条路径都不需要重启宿主。唯一不可逆的情形是补丁装好之后提供方自己重注册了该工具——那时旧定义对象已经不在注册表里，新对象由提供方的下一次 `register()` 决定是否再次被本包接管（`tools/change` 会重打）。
- **服务只能经 `ctx.get()` 取。** cordis 的 context proxy 只沿声明了 `inject` 的 fiber 祖先链回答 `ctx.tools`；DSH 把 profile 的各 entry 挂在 loader fiber 下互为**兄弟**，直读会抛 `cannot get property "tools" without inject`。早期实现用 `try { ctx['tools'] } catch` 把它吞成 `undefined`，补丁因此在真宿主从不安装，而普通对象假 ctx 的单测全绿。现在统一走 `ctx.get('tools')`：它跨兄弟 fiber 解析，服务不存在时答 `undefined` 而不抛。`tests/win-bash.spec.ts` 末尾两条真 cordis 用例守着这条契约。
- **重载靠事件而非轮询。** `tools/change` 是 `emit` 型广播，注册表每次增删都会打一次，代价是一次 `get()` 加一次 `WeakMap` 命中。
- **幂等是模块内的，不是对象上的。** `PATCHES` 是模块级 `WeakMap`，定义对象上不写任何标记。同一进程里若存在两份包实例（两个 profile 各装一份），它们对同一个 `win_bash` 定义会各打一层包装，彼此看不见。这一情形下不会重复前缀 —— 内层包装看到的 `rtk …` 首 token 不在白名单，原样透传 —— 但这份安全来自白名单，不来自幂等判定，改动白名单时不要当它是冗余保护。
- **依赖工具名与参数名。** 写死 `win_bash` 与 `args.command`。提供方改名或换参数结构时，补丁会跳过（`command` 不是字符串就原样转发），不报错。
- 与 [ADR 0004](0004-confined-win32-routing-restored.md) 无关：`win_bash` 自带「非 danger-full-access 一律拒绝」的前置检查，本包碰不到它的受限路径。

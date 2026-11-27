# 管道豁免：单 `|` 可包装，破坏性下游除外

0.2.x 的复杂度关卡把 `|` 与 `& ; < > \` $` 一并拒绝，理由是「包装会改变实际运行内容」。这条对管道过于保守：`git log --oneline | head -20` 这类命令占 agent 日常调用的大头，而改写只替换首个可执行文件，管道符及其后每一段逐字节不变。本文记下放宽的边界、代价，以及它与 [ADR 0004](0004-confined-win32-routing-restored.md) 的关系。

## Decision

`|` 不再进入两套元字符集。改写只给首个可执行文件加前缀：

- `git log -1 --stat | head -20` → `rtk git log -1 --stat | head -20`
- `git status | Select-Object -First 5` → `rtk git status | Select-Object -First 5`

三个例外仍然透传：

1. **`||`** —— 条件列表。改写后左侧是另一个进程、退出码不同，右侧是否执行随之改变。
2. **管道喂给字节级消费者** —— `xargs`、`tee`、`patch`、解释器（`sh`/`bash`/`pwsh`/`node`/`python`…）、`Set-Content`/`Out-File` 等，以及 `git apply`/`am`/`hash-object`/`checkout-index`。这些下游从流里取**操作对象**而非读文本，拿到 rtk 的有损输出会改错树、删错文件。名单见 `src/wrap.ts` 的 `DESTRUCTIVE_SEGMENT` 与 `DESTRUCTIVE_GIT_SUBCOMMAND`。
3. **写在命令里的重定向** —— `>` 把结果落盘，而该文件比这次运行活得更久。

## 与 ADR 0004 的关系

0004 把不变量定为「改写无条件、失败可见」。本文不改变「无条件」，但**缩窄了失败可见的范围**：win32 受限运行（`read-only` / `workspace-write`）里 rtk 以 `拒绝访问 (os error 5)` 失败时，裸命令把它作为非零退出码抛给调用方；而 `rtk git log | head` 的退出码来自最后一段，整条命令回 exit 0、stdout 为空，失败只留在 stderr 的错误串里。

这是 0004 已知代价的延伸，不是推翻：非管道命令在受限运行下的行为完全未变。

## Considered Options

- **保持旧行为（`|` 一律透传）**（已取代）：安全，但把 agent 最高频的管道用法排除在收益之外，并让「插件生效了吗」极难验证 —— 必须记着「用裸单命令」这条纪律。
- **`|` 全放行，不加破坏性下游判定**（拒绝）：`git diff | git apply`、`find … | xargs rm` 会拿压缩文本改树、删文件，退出码还看不出来。省 token 不能以静默破坏工作树为代价。
- **按「下游是不是过滤器」白名单放行**（拒绝，YAGNI）：过滤器名单随用户脚本无限增长；反向的破坏性名单短、稳定、失败模式明确。

## Consequences

- `src/wrap.ts` 的 `SHARED_METACHARACTER` 去掉 `|`；`isComplex()` 增两条判据：`||` 与破坏性下游。
- 管道后缀拿到 rtk 的压缩文本而非工具原始输出 —— 这是变换的既定目的；README 里原先「零语义改动」的措辞随之删去。
- 受限 Windows 运行下管道命令的失败降级为仅 stderr 可见（见上节），属不会修的环境代价。
- 上游若让 rtk 保留原始输出（例如类似 `--raw` 的开关），破坏性下游名单可以删掉，改为按下游需要放行。

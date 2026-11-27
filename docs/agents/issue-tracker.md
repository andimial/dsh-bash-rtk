# Issue tracker: GitHub

本仓库的 issue 与 spec 都是 GitHub issue（`andimial/dsh-bash-rtk`）。全部操作走 `gh` CLI。

## 约定

- **建 issue**：`gh issue create --title "..." --body "..."`。多行正文用 heredoc。
- **读 issue**：`gh issue view <number> --json number,title,body,labels,comments`。
- **列 issue**：`gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`，配合需要的 `--label` / `--state` 过滤。
- **把 issue 变成父 issue 的子 issue**：`gh issue create --parent <parent> ...`，或事后 `gh issue edit <parent> --add-sub-issue <child>`（`gh` 2.94+）。旧版 `gh`：`gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`（用 database id，见下面 **阻塞**）。子 issue 不可用时，在子 issue 正文顶部写 `Part of #<parent>`。
- **阻塞**：GitHub 原生 issue 依赖，这是规范且 UI 可见的表示。加边：`gh issue create --blocked-by <n>,<n> ...` 或 `gh issue edit <child> --add-blocked-by <blocker>`（`gh` 2.94+）。旧版 `gh`：`gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`，其中 `<blocker-db-id>` 是阻塞方的数值 **database id**（`gh api repos/<owner>/<repo>/issues/<n> --jq .id`，不是 `#number`，也不是 `node_id`）。依赖功能不可用处，退化为子 issue 正文顶部的 `Blocked by: #<n>, #<n>` 行。所有阻塞方关闭后，票才解阻。
- **数未关闭的阻塞方**：`gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by`（只算未关闭的；0 表示可开工）。`gh issue view <n> --json blockedBy` 也会列出已关闭的阻塞方，需要过滤：`--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`。
- **评论**：`gh issue comment <number> --body "..."`。
- **加 / 摘标签**：`gh issue edit <number> --add-label "..."` / `--remove-label "..."`。
- **关闭**：先 `gh issue comment <number> --body "..."` 说明，再 `gh issue close <number>`。对已关闭的 issue，`gh issue close --comment` 会丢掉评论但仍退出 0。

仓库从 `git remote -v` 推断；在 clone 目录里运行时 `gh` 自动处理。

只往用户自己的仓库开 issue。绝不要开到 `mattpocock/skills`（这些技能的上游仓库），除非用户拥有它。在 fork 里 `gh` 可能默认指向上游父仓库，所以每次会话第一次 `gh issue create` 之前，用 `gh repo view --json nameWithOwner` 核对目标，不是用户自己的仓库就先跟用户确认。

## Pull requests as a triage surface

**PRs as a request surface: no.** _（若本仓库把外部 PR 当作功能请求，改成 `yes`；`/triage` 会读这个开关。）_

置为 `yes` 后，PR 与 issue 走同一套标签和状态，命令换成 `gh pr` 对应版：

- **读 PR**：`gh pr view <number>`，再 `gh pr view <number> --comments`（非 TTY 下 `--comments` 只打印评论、不打正文），diff 用 `gh pr diff <number>`。
- **列待 triage 的外部 PR**：`gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`。
- **评论 / 打标签 / 关闭**：`gh pr comment`、`gh pr edit --add-label`/`--remove-label`、`gh pr close`。

GitHub 的 issue 与 PR 共用一个编号空间，裸 `#42` 可能是任一种：先 `gh pr view 42`，失败再退到 `gh issue view 42`。

## 技能说「publish to the issue tracker」时

建一个 GitHub issue。

## 技能说「fetch the relevant ticket」时

按上面 **读 issue** 做。

## Wayfinding operations

`/wayfinder` 用。**map** 是一个 issue，**child** issue 是它的票。

- **Map**：单个 issue，打 `wayfinder:map` 标签，正文装 Notes / Decisions-so-far / Fog。`gh issue create --label wayfinder:map`。
- **Child ticket**：作为 GitHub 子 issue 挂到 map 上（见 **把 issue 变成父 issue 的子 issue**）。子 issue 不可用处，把 child 加进 map 正文的任务列表，并在 child 正文顶部写 `Part of #<map>`。标签：`wayfinder:<type>`（`research`/`prototype`/`grilling`/`task`）。被认领后指派给驱动的开发。
- **阻塞**：见 **约定** 里的 **阻塞**。
- **Frontier 查询**：列 map 的未关闭 children（`gh issue list --state open`，范围限于 map 的子 issue / 任务列表），丢掉有未关闭阻塞方（见 **数未关闭的阻塞方**，或 `Blocked by` 行里列了未关闭的 issue）或有指派人的；按 map 顺序取第一个。
- **认领**：`gh issue edit <n> --add-assignee @me`，会话的第一次写操作。
- **了结**：`gh issue comment <n> --body "<answer>"`，然后 `gh issue close <n>`，再把上下文指针（结论摘要 + 链接）追加到 map 的 Decisions-so-far。

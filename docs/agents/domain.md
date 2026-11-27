# Domain Docs

工程技能探索本仓库代码时，怎么读这里的域文档。

## 布局：single-context

本仓库是 **single-context**：一个仓库共用一套用语，根目录一份 `GLOSSARY.md`；架构决定放 `docs/adr/`。没有 `GLOSSARY-MAP.md`，也没有各子项目自己的 `GLOSSARY.md`——它们只在第一次真正写下词条时才建，不预先铺设。

## 探索之前先读这些

- 仓库根目录的 **`GLOSSARY.md`**。
- **`docs/adr/`**：读涉及你即将动手那块区域的 ADR。single-context 仓库没有 `src/<context>/docs/adr/` 这种按上下文分层的 ADR。

这些文件不存在时，**静默继续**。不要提示缺失，也不要提议先建它们。`/domain-modeling` 技能（经 `/grill-with-docs` 与 `/improve-codebase-architecture` 抵达）会在词条或决定真正落地时按需创建。

## 文件结构

```
/
├── GLOSSARY.md
├── docs/
│   ├── adr/
│   │   ├── 0001-pwsh-via-resolve-rewrite.md
│   │   └── 0002-auto-assembler-single-entry.md
│   └── agents/            ← 本套技能的配置（issue tracker / 标签 / 域文档）
└── src/
```

## 用 glossary 的词汇

输出里要给某个领域概念命名时（issue 标题、重构提案、假设、测试名），用 `GLOSSARY.md` 里定义的词。不要漂移到 glossary 明确标注 _Avoid_ 的同义词。

需要的概念 glossary 里还没有，这是个信号：要么你在发明项目不用的说法（重新考虑），要么确实有缺口（记下来交给 `/domain-modeling`）。

## 标出 ADR 冲突

输出与已有 ADR 矛盾时，明确指出来，不要静默覆盖：

> _与 ADR-0007（event-sourced orders）矛盾，但值得重开，因为……_

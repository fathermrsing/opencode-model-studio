# OpenCode Model Studio

OpenCode V2 Desktop 原生 GUI 插件，用于在设置页中可视化维护 `~/.config/opencode/opencode.jsonc` 中的模型、Provider、密钥引用与历史备份。

## 核心功能

- **无损编辑 JSONC**：基于 `jsonc-parser` 精准修改节点，保留原有注释与排版，保存前自动在 `~/.config/opencode/backups/` 生成时间戳快照（默认保留最近 30 份）。
- **全局默认设置**：快捷切换主模型 (`model`)、小模型 (`small_model`)、默认 Agent (`default_agent`)，支持一键应用到当前会话。
- **Provider & Model 可视化管理**：
  - 支持增删改 Provider（`npm` 适配器预设、`baseURL`、`headers`、`useResponsesApi`、`setCacheKey`、`store`、`reasoningEffort` 等）
  - 支持增删改模型（Context/Output 上限预设、`modalities` 多模态、`variants` 预设、模型级 `options`）
  - 支持从上游 `/v1/models` 自动探测并批量导入模型（密钥仅在服务端内存使用）
- **密钥文件安全管理**：管理 `~/.config/opencode/secrets/` 下的 `{file:...}` 引用文件，新建/覆盖自动设置 `chmod 600`，前端永不回显明文。
- **备份与一键回滚**：可视化预览历史快照并支持一键恢复（恢复前自动先备份当前配置）。

## 在其他电脑安装

### 方式一：直接从 GitHub 加载（推荐）

在 `~/.config/opencode/opencode.jsonc` 中加入：

```jsonc
{
  "plugins": [
    "github:fathermrsing/opencode-model-studio#main"
  ]
}
```

> 若仓库为私有，请确保目标电脑已配置好 GitHub 凭据（如 `gh auth login` 或 SSH Key）。

### 方式二：克隆到本地插件目录

```bash
mkdir -p ~/.config/opencode/plugins
git clone https://github.com/fathermrsing/opencode-model-studio.git ~/.config/opencode/plugins/model-studio
cd ~/.config/opencode/plugins/model-studio
bun install
```

并在 `~/.config/opencode/opencode.jsonc` 中加入：

```jsonc
{
  "plugins": [
    "./plugins/model-studio"
  ]
}
```

> 首次安装完成后，重启 OpenCode 后台服务（`opencode service restart`）或重启应用即可生效。

## 打开方式

- **设置页面**：`Settings → 模型配置 (Model Studio)`
- **命令面板**：`Cmd+K` 搜索 `模型配置` / `Model Studio`
- **Slash 命令**：会话输入框输入 `/model-studio`

## 本地开发

```bash
bun install
bun run typecheck
bun run build
```

构建产物位于 `dist/gui-experimental.cjs`（已提交至仓库，方便其他机器免构建直接使用）。

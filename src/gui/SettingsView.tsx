import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import type { ConfigSnapshot, ModelConfigItem, ProviderConfigItem, SecretFileItem } from "../rpc"
import {
  createApi,
  errorMessage,
  formatBytes,
  formatTime,
  formatTokens,
} from "./api"
import { BackupsDialog } from "./BackupsDialog"
import type { definition } from "./definition"
import { ModelDialog } from "./ModelDialog"
import { ProbeModelsDialog } from "./ProbeModelsDialog"
import { ProviderDialog } from "./ProviderDialog"
import { SecretDialog } from "./SecretDialog"

type ActiveTab = "providers" | "secrets" | "raw"

export function SettingsView(props: { target?: string }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const api = createApi(ctx)

  const [snapshot, setSnapshot] = createSignal<ConfigSnapshot | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | null>(null)
  const [tab, setTab] = createSignal<ActiveTab>(
    props.target === "secrets" ? "secrets" : "providers",
  )

  const [search, setSearch] = createSignal("")
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>({})

  // Global defaults form state
  const [draftModel, setDraftModel] = createSignal("")
  const [draftSmallModel, setDraftSmallModel] = createSignal("")
  const [draftAgent, setDraftAgent] = createSignal("")
  const [savingDefaults, setSavingDefaults] = createSignal(false)

  const syncDrafts = (snap: ConfigSnapshot) => {
    setDraftModel(snap.model)
    setDraftSmallModel(snap.smallModel)
    setDraftAgent(snap.defaultAgent)
    setExpanded((prev) => {
      if (Object.keys(prev).length > 0) return prev
      const init: Record<string, boolean> = {}
      for (const p of snap.providers) init[p.id] = true
      return init
    })
  }

  const applySnapshot = (snap: ConfigSnapshot) => {
    setSnapshot(snap)
    syncDrafts(snap)
  }

  const refresh = async (silent = false) => {
    if (!silent) setLoading(true)
    setError(null)
    try {
      const snap = await api.getState()
      applySnapshot(snap)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void refresh()
    const off = api.onChanged(() => {
      void refresh(true)
    })
    onCleanup(off)
  })

  const allModelRefs = createMemo(() => {
    const snap = snapshot()
    if (!snap) return [] as Array<{ value: string; label: string }>
    const list: Array<{ value: string; label: string }> = []
    for (const p of snap.providers) {
      for (const m of p.models) {
        const ref = `${p.id}/${m.id}`
        list.push({ value: ref, label: `${ref} — ${m.name}` })
      }
    }
    return list
  })

  const modelSelectOptions = createMemo(() => {
    const base = allModelRefs()
    const curr = draftModel().trim()
    if (curr && !base.some((x) => x.value === curr)) {
      return [{ value: curr, label: `${curr} (自定义/内置)` }, ...base]
    }
    return base
  })

  const smallModelSelectOptions = createMemo(() => {
    const base = [{ value: "", label: "（不设置）" }, ...allModelRefs()]
    const curr = draftSmallModel().trim()
    if (curr && !base.some((x) => x.value === curr)) {
      return [base[0], { value: curr, label: `${curr} (自定义/内置)` }, ...allModelRefs()]
    }
    return base
  })

  const defaultsDirty = createMemo(() => {
    const snap = snapshot()
    if (!snap) return false
    return (
      draftModel().trim() !== snap.model ||
      draftSmallModel().trim() !== snap.smallModel ||
      draftAgent().trim() !== snap.defaultAgent
    )
  })

  const saveDefaults = async () => {
    setSavingDefaults(true)
    try {
      const snap = await api.updateDefaults({
        model: draftModel().trim(),
        smallModel: draftSmallModel().trim() || null,
        defaultAgent: draftAgent().trim(),
      })
      applySnapshot(snap)
      ctx.toast.show({ variant: "success", title: ctx.t("toast.saved") })
    } catch (err) {
      ctx.toast.show({
        variant: "error",
        title: "保存失败",
        description: errorMessage(err),
      })
    } finally {
      setSavingDefaults(false)
    }
  }

  const quickSetDefaultModel = async (
    field: "model" | "smallModel",
    fullRef: string,
  ) => {
    try {
      const snap = await api.updateDefaults(
        field === "model" ? { model: fullRef } : { smallModel: fullRef },
      )
      applySnapshot(snap)
      ctx.toast.show({
        variant: "success",
        title: field === "model" ? "已设为主模型" : "已设为小模型",
        description: fullRef,
      })
    } catch (err) {
      ctx.toast.show({
        variant: "error",
        title: "设置失败",
        description: errorMessage(err),
      })
    }
  }

  const applyToActiveSession = (fullRef: string) => {
    const idx = fullRef.indexOf("/")
    if (idx <= 0) {
      ctx.toast.show({ variant: "error", title: ctx.t("toast.sessionModelFailed") })
      return
    }
    const providerID = fullRef.slice(0, idx)
    const modelID = fullRef.slice(idx + 1)
    const composer = ctx.screen.current()?.composer
    if (composer && composer.setModel({ providerID, modelID })) {
      ctx.toast.show({
        variant: "success",
        title: ctx.t("toast.sessionModelApplied"),
        description: fullRef,
      })
    } else {
      ctx.toast.show({
        variant: "default",
        title: ctx.t("toast.sessionModelFailed"),
        description: fullRef,
      })
    }
  }

  const filteredProviders = createMemo(() => {
    const snap = snapshot()
    if (!snap) return [] as ProviderConfigItem[]
    const q = search().trim().toLowerCase()
    if (!q) return snap.providers
    return snap.providers
      .map((p) => {
        const provMatch =
          p.id.toLowerCase().includes(q) ||
          p.baseURL.toLowerCase().includes(q) ||
          p.npm.toLowerCase().includes(q)
        if (provMatch) return p
        const matchedModels = p.models.filter(
          (m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q),
        )
        if (matchedModels.length > 0) return { ...p, models: matchedModels }
        return null
      })
      .filter((x): x is ProviderConfigItem => x !== null)
  })

  const totalModelsCount = createMemo(() => {
    const snap = snapshot()
    if (!snap) return 0
    return snap.providers.reduce((sum, p) => sum + p.models.length, 0)
  })

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }))
  }

  const setAllExpanded = (val: boolean) => {
    const snap = snapshot()
    if (!snap) return
    const next: Record<string, boolean> = {}
    for (const p of snap.providers) next[p.id] = val
    setExpanded(next)
  }

  const openProviderDialog = (existing?: ProviderConfigItem) => {
    const snap = snapshot()
    ctx.dialogs.open((dlg) => (
      <ProviderDialog
        ctx={ctx}
        existing={existing}
        secrets={snap?.secrets ?? []}
        onSaved={applySnapshot}
        onClose={dlg.close}
      />
    ))
  }

  const confirmDeleteProvider = async (provider: ProviderConfigItem) => {
    const ok = await ctx.dialogs.confirm({
      title: `删除 Provider「${provider.id}」？`,
      description: `将移除该 Provider 及其下的 ${provider.models.length} 个模型配置（删除前会自动备份 opencode.jsonc）。`,
      confirm: "确认删除",
      cancel: "取消",
      danger: true,
    })
    if (!ok) return
    try {
      const snap = await api.deleteProvider(provider.id)
      applySnapshot(snap)
      ctx.toast.show({
        variant: "success",
        title: `已删除 Provider：${provider.id}`,
      })
    } catch (err) {
      ctx.toast.show({
        variant: "error",
        title: "删除失败",
        description: errorMessage(err),
      })
    }
  }

  const openModelDialog = (providerId: string, existing?: ModelConfigItem) => {
    ctx.dialogs.open((dlg) => (
      <ModelDialog
        ctx={ctx}
        providerId={providerId}
        existing={existing}
        onSaved={applySnapshot}
        onClose={dlg.close}
      />
    ))
  }

  const confirmDeleteModel = async (providerId: string, model: ModelConfigItem) => {
    const ok = await ctx.dialogs.confirm({
      title: `删除模型「${model.id}」？`,
      description: `从 Provider "${providerId}" 中移除该模型（删除前会自动备份）。`,
      confirm: "确认删除",
      cancel: "取消",
      danger: true,
    })
    if (!ok) return
    try {
      const snap = await api.deleteModel(providerId, model.id)
      applySnapshot(snap)
      ctx.toast.show({
        variant: "success",
        title: `已删除模型：${providerId}/${model.id}`,
      })
    } catch (err) {
      ctx.toast.show({
        variant: "error",
        title: "删除失败",
        description: errorMessage(err),
      })
    }
  }

  const openProbeDialog = (provider: ProviderConfigItem) => {
    ctx.dialogs.open((dlg) => (
      <ProbeModelsDialog
        ctx={ctx}
        provider={provider}
        onImported={applySnapshot}
        onClose={dlg.close}
      />
    ))
  }

  const openSecretDialog = (existing?: SecretFileItem) => {
    ctx.dialogs.open((dlg) => (
      <SecretDialog
        ctx={ctx}
        existing={existing}
        onSaved={(snap) => applySnapshot(snap)}
        onClose={dlg.close}
      />
    ))
  }

  const confirmDeleteSecret = async (sec: SecretFileItem) => {
    if (sec.usedBy.length > 0) {
      await ctx.dialogs.alert({
        title: "无法删除正在使用的密钥",
        description: `密钥 ${sec.name} 正被以下 Provider 引用：${sec.usedBy.join(", ")}。请先解除绑定后再删除。`,
      })
      return
    }
    const ok = await ctx.dialogs.confirm({
      title: `删除密钥文件「${sec.name}」？`,
      description: `将永久删除 ${sec.path}。`,
      confirm: "确认删除",
      cancel: "取消",
      danger: true,
    })
    if (!ok) return
    try {
      const snap = await api.deleteSecret(sec.name)
      applySnapshot(snap)
      ctx.toast.show({ variant: "success", title: ctx.t("toast.secretDeleted") })
    } catch (err) {
      ctx.toast.show({
        variant: "error",
        title: "删除密钥失败",
        description: errorMessage(err),
      })
    }
  }

  const openBackupsDialog = () => {
    const snap = snapshot()
    ctx.dialogs.open((dlg) => (
      <BackupsDialog
        ctx={ctx}
        backups={snap?.backups ?? []}
        onRestored={applySnapshot}
        onClose={dlg.close}
      />
    ))
  }

  const revealConfig = async () => {
    const p = snapshot()?.configPath
    if (!p) return
    if (ctx.desktop) {
      const ok = await ctx.desktop.reveal(p)
      if (ok) return
    }
    await ctx.system.copy(p)
    ctx.toast.show({ variant: "success", title: ctx.t("toast.copied"), description: p })
  }

  const launchConfigExternally = async () => {
    const p = snapshot()?.configPath
    if (!p || !ctx.desktop) return
    await ctx.desktop.launch(p)
  }

  const copyText = async (text: string) => {
    await ctx.system.copy(text)
    ctx.toast.show({ variant: "success", title: ctx.t("toast.copied") })
  }

  return (
    <ui.SettingsLayout
      title={ctx.t("page.title")}
      description={ctx.t("page.description")}
      actions={
        <div class="ms-row-actions">
          <ui.Button
            size="small"
            variant="ghost"
            icon="refresh"
            busy={loading()}
            onClick={() => void refresh()}
          >
            {ctx.t("action.refresh")}
          </ui.Button>
          <ui.Button size="small" variant="neutral" icon="clock" onClick={openBackupsDialog}>
            {ctx.t("action.backups")} ({snapshot()?.backups.length ?? 0})
          </ui.Button>
          <ui.Button size="small" variant="ghost" icon="folder" onClick={() => void revealConfig()}>
            Finder
          </ui.Button>
        </div>
      }
    >
      <div class="ms-root">
        <Show when={error()}>
          {(msg) => <div class="ms-error-banner">读取配置失败：{msg()}</div>}
        </Show>

        <Show when={snapshot()?.parseErrors.length}>
          <div class="ms-error-banner">
            JSONC 解析告警：{snapshot()!.parseErrors.join("；")}
          </div>
        </Show>

        <Show
          when={snapshot()}
          fallback={
            <div class="ms-empty">
              <ui.Loader size="normal" />
              <div style={{ "margin-top": "8px" }}>正在加载 opencode.jsonc ...</div>
            </div>
          }
        >
          {(snap) => (
            <>
              <div class="ms-meta-bar">
                <span class="ms-meta-path" title={snap().configPath}>
                  {snap().configPath}
                </span>
                <div class="ms-row-actions">
                  <span class="ms-badge">{snap().providers.length} Providers</span>
                  <span class="ms-badge">{totalModelsCount()} Models</span>
                  <span class="ms-badge">{snap().secrets.length} Secrets</span>
                </div>
              </div>

              <div class="ms-toolbar">
                <div class="ms-tabs">
                  <button
                    type="button"
                    class="ms-tab"
                    data-active={tab() === "providers"}
                    onClick={() => setTab("providers")}
                  >
                    <ui.Icon name="models" size="small" />
                    <span>{ctx.t("tab.providers")}</span>
                  </button>
                  <button
                    type="button"
                    class="ms-tab"
                    data-active={tab() === "secrets"}
                    onClick={() => setTab("secrets")}
                  >
                    <ui.Icon name="lock" size="small" />
                    <span>
                      {ctx.t("tab.secrets")} ({snap().secrets.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    class="ms-tab"
                    data-active={tab() === "raw"}
                    onClick={() => setTab("raw")}
                  >
                    <ui.Icon name="code" size="small" />
                    <span>{ctx.t("tab.raw")}</span>
                  </button>
                </div>

                <Show when={tab() === "providers"}>
                  <ui.Button
                    size="small"
                    variant="contrast"
                    icon="plus"
                    onClick={() => openProviderDialog()}
                  >
                    {ctx.t("action.addProvider")}
                  </ui.Button>
                </Show>

                <Show when={tab() === "secrets"}>
                  <ui.Button
                    size="small"
                    variant="contrast"
                    icon="plus"
                    onClick={() => openSecretDialog()}
                  >
                    {ctx.t("action.addSecret")}
                  </ui.Button>
                </Show>

                <Show when={tab() === "raw"}>
                  <div class="ms-row-actions">
                    <ui.Button
                      size="small"
                      variant="ghost"
                      icon="copy"
                      onClick={() => void copyText(snap().rawJsonc)}
                    >
                      {ctx.t("action.copy")}
                    </ui.Button>
                    <Show when={ctx.desktop}>
                      <ui.Button
                        size="small"
                        variant="neutral"
                        icon="open-file"
                        onClick={() => void launchConfigExternally()}
                      >
                        {ctx.t("action.openEditor")}
                      </ui.Button>
                    </Show>
                  </div>
                </Show>
              </div>

              {/* TAB 1: PROVIDERS & MODELS */}
              <Show when={tab() === "providers"}>
                <ui.SettingsSection
                  title={ctx.t("section.defaults")}
                  footer={
                    <div class="ms-toolbar" style={{ "margin-top": "8px" }}>
                      <span class="ms-field-hint">
                        修改后点击保存会自动备份 opencode.jsonc 并触发热重载（无需重启 OpenCode）
                      </span>
                      <div class="ms-row-actions">
                        <Show when={draftModel().trim()}>
                          <ui.Button
                            size="small"
                            variant="ghost"
                            onClick={() => applyToActiveSession(draftModel().trim())}
                          >
                            {ctx.t("defaults.applySession")}
                          </ui.Button>
                        </Show>
                        <ui.Button
                          size="small"
                          variant="contrast"
                          disabled={!defaultsDirty()}
                          busy={savingDefaults()}
                          onClick={() => void saveDefaults()}
                        >
                          保存全局设置
                        </ui.Button>
                      </div>
                    </div>
                  }
                >
                  <ui.SettingsRow
                    id="defaults"
                    title={ctx.t("defaults.model")}
                    description={ctx.t("defaults.modelDesc")}
                  >
                    <div class="ms-defaults-control">
                      <ui.Select
                        label={ctx.t("defaults.model")}
                        options={modelSelectOptions()}
                        value={draftModel()}
                        onChange={setDraftModel}
                        placeholder="选择主模型"
                      />
                    </div>
                  </ui.SettingsRow>

                  <ui.SettingsRow
                    id="small-model"
                    title={ctx.t("defaults.smallModel")}
                    description={ctx.t("defaults.smallModelDesc")}
                  >
                    <div class="ms-defaults-control">
                      <ui.Select
                        label={ctx.t("defaults.smallModel")}
                        options={smallModelSelectOptions()}
                        value={draftSmallModel()}
                        onChange={setDraftSmallModel}
                        placeholder="选择小模型"
                      />
                    </div>
                  </ui.SettingsRow>

                  <ui.SettingsRow
                    id="default-agent"
                    title={ctx.t("defaults.defaultAgent")}
                    description={ctx.t("defaults.defaultAgentDesc")}
                  >
                    <div class="ms-defaults-control">
                      <ui.TextInput
                        label={ctx.t("defaults.defaultAgent")}
                        value={draftAgent()}
                        onInput={setDraftAgent}
                        placeholder="build"
                      />
                    </div>
                  </ui.SettingsRow>
                </ui.SettingsSection>

                <div id="providers" class="ms-root">
                  <div class="ms-toolbar">
                    <div style={{ flex: "1", "min-width": "220px" }}>
                      <ui.TextInput
                        label="搜索 Provider 或模型"
                        type="search"
                        value={search()}
                        onInput={setSearch}
                        placeholder="搜索 Provider ID、Base URL 或模型名称..."
                      />
                    </div>
                    <div class="ms-row-actions">
                      <ui.Button size="small" variant="ghost" onClick={() => setAllExpanded(true)}>
                        全部展开
                      </ui.Button>
                      <ui.Button size="small" variant="ghost" onClick={() => setAllExpanded(false)}>
                        全部折叠
                      </ui.Button>
                    </div>
                  </div>

                  <Show
                    when={filteredProviders().length > 0}
                    fallback={
                      <div class="ms-empty">
                        没有匹配的自定义 Provider，可点击右上角「新增 Provider」添加。
                      </div>
                    }
                  >
                    <div class="ms-provider-list">
                      <For each={filteredProviders()}>
                        {(provider) => {
                          const isOpen = () => expanded()[provider.id] ?? true
                          const extraKeys = () => Object.entries(provider.extraOptions)
                          const headerEntries = () => Object.entries(provider.headers)

                          return (
                            <div class="ms-card">
                              <div
                                class="ms-card-header"
                                onClick={() => toggleExpand(provider.id)}
                              >
                                <ui.Icon
                                  name={isOpen() ? "chevron-down" : "chevron-right"}
                                  size="small"
                                />
                                <div class="ms-card-title-group">
                                  <div class="ms-card-title-row">
                                    <span class="ms-provider-id">{provider.id}</span>
                                    <Show when={provider.npm}>
                                      <span class="ms-badge">{provider.npm}</span>
                                    </Show>
                                    <span class="ms-badge">{provider.models.length} 模型</span>
                                    <Show when={provider.apiKeySource === "file"}>
                                      <span
                                        class={
                                          provider.apiKeyFileExists === false
                                            ? "ms-badge ms-badge-danger"
                                            : "ms-badge ms-badge-small"
                                        }
                                      >
                                        {provider.apiKeyFileExists === false
                                          ? "密钥文件缺失"
                                          : "密钥文件已绑定"}
                                      </span>
                                    </Show>
                                    <Show when={provider.apiKeySource === "inline"}>
                                      <span class="ms-badge ms-badge-warn">明文密钥（建议迁入 secrets）</span>
                                    </Show>
                                  </div>
                                  <div class="ms-card-sub">
                                    <span>{provider.baseURL || "(无 baseURL)"}</span>
                                    <Show when={provider.apiKeyMasked}>
                                      <span>· {provider.apiKeyMasked}</span>
                                    </Show>
                                  </div>
                                </div>

                                <div
                                  class="ms-row-actions"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <ui.Tooltip value="探测上游 /v1/models 并批量导入">
                                    <ui.Button
                                      size="small"
                                      variant="ghost"
                                      icon="magnifying-glass"
                                      onClick={() => openProbeDialog(provider)}
                                    >
                                      探测模型
                                    </ui.Button>
                                  </ui.Tooltip>
                                  <ui.Button
                                    size="small"
                                    variant="neutral"
                                    icon="plus"
                                    onClick={() => openModelDialog(provider.id)}
                                  >
                                    模型
                                  </ui.Button>
                                  <ui.Tooltip value="编辑 Provider">
                                    <ui.IconButton
                                      icon="edit"
                                      label="编辑 Provider"
                                      variant="ghost-muted"
                                      size="small"
                                      onClick={() => openProviderDialog(provider)}
                                    />
                                  </ui.Tooltip>
                                  <ui.Tooltip value="删除 Provider">
                                    <ui.IconButton
                                      icon="trash"
                                      label="删除 Provider"
                                      variant="ghost-muted"
                                      size="small"
                                      onClick={() => void confirmDeleteProvider(provider)}
                                    />
                                  </ui.Tooltip>
                                </div>
                              </div>

                              <Show when={isOpen()}>
                                <div class="ms-card-body">
                                  <Show when={headerEntries().length > 0 || extraKeys().length > 0}>
                                    <div class="ms-provider-props">
                                      <For each={headerEntries()}>
                                        {([hk, hv]) => (
                                          <span class="ms-badge ms-mono">
                                            header: {hk}={hv}
                                          </span>
                                        )}
                                      </For>
                                      <For each={extraKeys()}>
                                        {([ok, ov]) => (
                                          <span class="ms-badge ms-mono">
                                            {ok}: {typeof ov === "string" ? ov : JSON.stringify(ov)}
                                          </span>
                                        )}
                                      </For>
                                    </div>
                                  </Show>

                                  <Show
                                    when={provider.models.length > 0}
                                    fallback={
                                      <div class="ms-empty">
                                        该 Provider 下暂无模型，可点击「+ 模型」或「探测模型」添加。
                                      </div>
                                    }
                                  >
                                    <div class="ms-model-table">
                                      <For each={provider.models}>
                                        {(m) => {
                                          const fullRef = `${provider.id}/${m.id}`
                                          const isPrimary = () => snap().model === fullRef
                                          const isSmall = () => snap().smallModel === fullRef
                                          const variantCount = () =>
                                            m.variants ? Object.keys(m.variants).length : 0

                                          return (
                                            <div class="ms-model-row">
                                              <div class="ms-model-main">
                                                <div class="ms-model-id-line">
                                                  <span class="ms-model-id">{m.id}</span>
                                                  <Show when={isPrimary()}>
                                                    <span class="ms-badge ms-badge-primary">
                                                      当前主模型
                                                    </span>
                                                  </Show>
                                                  <Show when={isSmall()}>
                                                    <span class="ms-badge ms-badge-small">
                                                      当前小模型
                                                    </span>
                                                  </Show>
                                                  <Show when={m.modalities?.input.includes("image")}>
                                                    <span class="ms-badge">Vision</span>
                                                  </Show>
                                                  <Show when={variantCount() > 0}>
                                                    <span class="ms-badge">
                                                      {variantCount()} variants
                                                    </span>
                                                  </Show>
                                                  <Show when={m.options && Object.keys(m.options).length > 0}>
                                                    <span class="ms-badge ms-mono">
                                                      options
                                                    </span>
                                                  </Show>
                                                </div>
                                                <div class="ms-model-name">{m.name}</div>
                                              </div>

                                              <div class="ms-model-limits">
                                                ctx {formatTokens(m.contextLimit)} / out{" "}
                                                {formatTokens(m.outputLimit)}
                                              </div>

                                              <div class="ms-row-actions">
                                                <Show when={!isPrimary()}>
                                                  <ui.Button
                                                    size="small"
                                                    variant="ghost"
                                                    onClick={() =>
                                                      void quickSetDefaultModel("model", fullRef)
                                                    }
                                                  >
                                                    设为主模型
                                                  </ui.Button>
                                                </Show>
                                                <Show when={!isSmall()}>
                                                  <ui.Button
                                                    size="small"
                                                    variant="ghost-muted"
                                                    onClick={() =>
                                                      void quickSetDefaultModel(
                                                        "smallModel",
                                                        fullRef,
                                                      )
                                                    }
                                                  >
                                                    设为小模型
                                                  </ui.Button>
                                                </Show>
                                                <ui.Tooltip value="编辑模型">
                                                  <ui.IconButton
                                                    icon="edit"
                                                    label="编辑模型"
                                                    variant="ghost-muted"
                                                    size="small"
                                                    onClick={() =>
                                                      openModelDialog(provider.id, m)
                                                    }
                                                  />
                                                </ui.Tooltip>
                                                <ui.Tooltip value="删除模型">
                                                  <ui.IconButton
                                                    icon="trash"
                                                    label="删除模型"
                                                    variant="ghost-muted"
                                                    size="small"
                                                    onClick={() =>
                                                      void confirmDeleteModel(provider.id, m)
                                                    }
                                                  />
                                                </ui.Tooltip>
                                              </div>
                                            </div>
                                          )
                                        }}
                                      </For>
                                    </div>
                                  </Show>
                                </div>
                              </Show>
                            </div>
                          )
                        }}
                      </For>
                    </div>
                  </Show>
                </div>
              </Show>

              {/* TAB 2: SECRETS */}
              <Show when={tab() === "secrets"}>
                <ui.SettingsSection
                  title={`密钥文件目录：${snap().secretsDir}`}
                  footer={
                    <span class="ms-field-hint">
                      所有密钥文件均保持权限 600 且在界面中永不展示明文；在 Provider 中通过{" "}
                      {`{file:~/.config/opencode/secrets/xxx.txt}`} 引用。
                    </span>
                  }
                >
                  <Show
                    when={snap().secrets.length > 0}
                    fallback={
                      <div class="ms-empty">
                        secrets/ 目录为空，点击右上角「新建密钥文件」创建。
                      </div>
                    }
                  >
                    <For each={snap().secrets}>
                      {(sec) => (
                        <ui.SettingsRow
                          id={`secret-${sec.name}`}
                          title={
                            <div class="ms-card-title-row">
                              <span class="ms-mono">{sec.name}</span>
                              <span
                                class={
                                  sec.mode === "600"
                                    ? "ms-badge ms-badge-small"
                                    : "ms-badge ms-badge-warn"
                                }
                              >
                                chmod {sec.mode}
                              </span>
                              <Show
                                when={sec.usedBy.length > 0}
                                fallback={<span class="ms-badge">未被引用</span>}
                              >
                                <For each={sec.usedBy}>
                                  {(pid) => (
                                    <span class="ms-badge ms-badge-primary">{pid}</span>
                                  )}
                                </For>
                              </Show>
                            </div>
                          }
                          description={
                            <span class="ms-mono">
                              {sec.maskedPreview} · {formatBytes(sec.size)} · 更新于{" "}
                              {formatTime(sec.mtime)}
                            </span>
                          }
                        >
                          <div class="ms-row-actions">
                            <ui.Tooltip value="复制 {file:...} 引用表达式">
                              <ui.IconButton
                                icon="copy"
                                label="复制引用"
                                variant="ghost-muted"
                                size="small"
                                onClick={() => void copyText(sec.ref)}
                              />
                            </ui.Tooltip>
                            <ui.Button
                              size="small"
                              variant="neutral"
                              onClick={() => openSecretDialog(sec)}
                            >
                              更新密钥
                            </ui.Button>
                            <ui.IconButton
                              icon="trash"
                              label="删除密钥"
                              variant="ghost-muted"
                              size="small"
                              onClick={() => void confirmDeleteSecret(sec)}
                            />
                          </div>
                        </ui.SettingsRow>
                      )}
                    </For>
                  </Show>
                </ui.SettingsSection>
              </Show>

              {/* TAB 3: RAW JSONC */}
              <Show when={tab() === "raw"}>
                <div class="ms-code-wrap">
                  <ui.Code content={snap().rawJsonc} language="jsonc" />
                </div>
              </Show>
            </>
          )}
        </Show>
      </div>
    </ui.SettingsLayout>
  )
}

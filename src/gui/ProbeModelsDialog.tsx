import { createMemo, createSignal, For, onMount, Show } from "solid-js"
import type { ConfigSnapshot, ProbeModelsResult, ProviderConfigItem } from "../rpc"
import { createApi, errorMessage, type PluginCtx } from "./api"

interface ProbeModelsDialogProps {
  ctx: PluginCtx
  provider: ProviderConfigItem
  onImported: (snapshot: ConfigSnapshot) => void
  onClose: () => void
}

export function ProbeModelsDialog(props: ProbeModelsDialogProps) {
  const ui = props.ctx.ui
  const api = createApi(props.ctx)

  const [authMode, setAuthMode] = createSignal<"auto" | "bearer" | "x-api-key">("auto")
  const [loading, setLoading] = createSignal(false)
  const [importing, setImporting] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  const [result, setResult] = createSignal<ProbeModelsResult | null>(null)

  const [query, setQuery] = createSignal("")
  const [onlyNew, setOnlyNew] = createSignal(true)
  const [selected, setSelected] = createSignal<Set<string>>(new Set())

  const [defaultContext, setDefaultContext] = createSignal("200000")
  const [defaultOutput, setDefaultOutput] = createSignal("64000")
  const [nameSuffix, setNameSuffix] = createSignal(` (${props.provider.id})`)

  const runProbe = async () => {
    setError(null)
    setLoading(true)
    try {
      const res = await api.probeModels(props.provider.id, authMode())
      setResult(res)
      setSelected(new Set<string>())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void runProbe()
  })

  const filtered = createMemo(() => {
    const models = result()?.models ?? []
    const q = query().trim().toLowerCase()
    return models.filter((m) => {
      if (onlyNew() && m.configured) return false
      if (!q) return true
      return m.id.toLowerCase().includes(q) || m.ownedBy.toLowerCase().includes(q)
    })
  })

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllFiltered = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const m of filtered()) {
        if (!m.configured) next.add(m.id)
      }
      return next
    })
  }

  const clearSelection = () => setSelected(new Set<string>())

  const doImport = async () => {
    const ids = Array.from(selected())
    if (ids.length === 0) return
    const ctxNum = Number(defaultContext()) || 200000
    const outNum = Number(defaultOutput()) || 64000
    const suffix = nameSuffix()

    setImporting(true)
    setError(null)
    try {
      const snapshot = await api.batchAddModels({
        providerId: props.provider.id,
        models: ids.map((id) => ({
          id,
          name: suffix ? `${id}${suffix}` : id,
          contextLimit: ctxNum,
          outputLimit: outNum,
        })),
      })
      props.ctx.toast.show({
        variant: "success",
        title: `已导入 ${ids.length} 个模型`,
        description: `Provider: ${props.provider.id}`,
      })
      props.onImported(snapshot)
      props.onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setImporting(false)
    }
  }

  return (
    <ui.Dialog
      title={`探测上游模型：${props.provider.id}`}
      description={`从 ${props.provider.baseURL || "(未配置 baseURL)"} 拉取 /v1/models（密钥仅在服务端内存使用）`}
      size="large"
      footer={
        <div class="ms-dialog-footer">
          <span class="ms-field-hint" style={{ "margin-right": "auto" }}>
            已选 {selected().size} 个待导入模型
          </span>
          <ui.Button variant="ghost" onClick={props.onClose} disabled={importing()}>
            取消
          </ui.Button>
          <ui.Button
            variant="contrast"
            onClick={() => void doImport()}
            disabled={selected().size === 0 || loading()}
            busy={importing()}
          >
            批量导入 ({selected().size})
          </ui.Button>
        </div>
      }
    >
      <div class="ms-dialog-body">
        <div class="ms-toolbar">
          <div class="ms-row-actions">
            <ui.Select
              label="认证方式"
              value={authMode()}
              onChange={(v) => setAuthMode(v as "auto" | "bearer" | "x-api-key")}
              options={[
                { value: "auto", label: "认证：自动 (Bearer → x-api-key)" },
                { value: "bearer", label: "认证：Authorization: Bearer" },
                { value: "x-api-key", label: "认证：x-api-key" },
              ]}
            />
            <ui.Button
              size="small"
              variant="neutral"
              icon="refresh"
              busy={loading()}
              onClick={() => void runProbe()}
            >
              重新拉取
            </ui.Button>
          </div>
          <ui.Switch label="仅看未配置" checked={onlyNew()} onChange={setOnlyNew} />
        </div>

        <Show when={error()}>
          {(msg) => <div class="ms-error-banner">{msg()}</div>}
        </Show>

        <Show when={result()}>
          {(res) => (
            <div class="ms-field-hint ms-mono">
              端点：{res().url} · 方式：{res().authUsed} · 共返回 {res().models.length} 个模型
            </div>
          )}
        </Show>

        <div class="ms-toolbar">
          <div style={{ flex: "1", "min-width": "200px" }}>
            <ui.TextInput
              label="搜索模型"
              type="search"
              value={query()}
              onInput={setQuery}
              placeholder="按模型 ID 或 owned_by 筛选..."
            />
          </div>
          <div class="ms-row-actions">
            <ui.Button size="small" variant="ghost" onClick={selectAllFiltered}>
              全选当前未配置
            </ui.Button>
            <ui.Button size="small" variant="ghost" onClick={clearSelection}>
              清空勾选
            </ui.Button>
          </div>
        </div>

        <Show
          when={!loading()}
          fallback={
            <div class="ms-empty">
              <ui.Loader size="normal" />
              <div style={{ "margin-top": "8px" }}>正在请求上游 /v1/models ...</div>
            </div>
          }
        >
          <div class="ms-probe-list">
            <Show
              when={filtered().length > 0}
              fallback={<div class="ms-empty">没有匹配的上游模型</div>}
            >
              <For each={filtered()}>
                {(item) => {
                  const isChecked = () => selected().has(item.id)
                  return (
                    <div
                      class="ms-probe-item"
                      onClick={() => {
                        if (!item.configured) toggle(item.id)
                      }}
                    >
                      <div class="ms-model-id-line">
                        <input
                          type="checkbox"
                          checked={item.configured || isChecked()}
                          disabled={item.configured}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggle(item.id)}
                        />
                        <span class="ms-model-id">{item.id}</span>
                        <Show when={item.ownedBy}>
                          <span class="ms-badge">{item.ownedBy}</span>
                        </Show>
                      </div>
                      <Show when={item.configured}>
                        <span class="ms-badge ms-badge-small">已配置</span>
                      </Show>
                    </div>
                  )
                }}
              </For>
            </Show>
          </div>
        </Show>

        <div class="ms-grid-2">
          <div class="ms-field">
            <span class="ms-field-hint">导入默认 Context 上限</span>
            <ui.TextInput
              label="默认 Context"
              value={defaultContext()}
              onInput={setDefaultContext}
            />
          </div>
          <div class="ms-field">
            <span class="ms-field-hint">导入默认 Output 上限</span>
            <ui.TextInput
              label="默认 Output"
              value={defaultOutput()}
              onInput={setDefaultOutput}
            />
          </div>
        </div>

        <div class="ms-field">
          <span class="ms-field-hint">显示名称后缀（例如 " (AnyRouter)"，留空则不加后缀）</span>
          <ui.TextInput
            label="显示名称后缀"
            value={nameSuffix()}
            onInput={setNameSuffix}
          />
        </div>
      </div>
    </ui.Dialog>
  )
}

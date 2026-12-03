import { createSignal, For, Show } from "solid-js"
import type { ConfigSnapshot, ProviderConfigItem, SecretFileItem } from "../rpc"
import { createApi, errorMessage, type PluginCtx } from "./api"
import { SecretDialog } from "./SecretDialog"

const NPM_PRESETS = [
  { value: "@ai-sdk/anthropic", label: "@ai-sdk/anthropic (/v1/messages)" },
  { value: "@ai-sdk/openai", label: "@ai-sdk/openai (/v1/responses 或 /chat/completions)" },
  { value: "@ai-sdk/openai-compatible", label: "@ai-sdk/openai-compatible (通用 OpenAI 兼容)" },
  { value: "@ai-sdk/google", label: "@ai-sdk/google (Gemini 原生)" },
]

const REASONING_EFFORT_OPTIONS = [
  { value: "", label: "不设置" },
  { value: "none", label: "none" },
  { value: "minimal", label: "minimal" },
  { value: "low", label: "low" },
  { value: "medium", label: "medium" },
  { value: "high", label: "high" },
  { value: "xhigh", label: "xhigh" },
]

const REASONING_SUMMARY_OPTIONS = [
  { value: "", label: "不设置" },
  { value: "auto", label: "auto" },
  { value: "concise", label: "concise" },
  { value: "detailed", label: "detailed" },
]

const VERBOSITY_OPTIONS = [
  { value: "", label: "不设置" },
  { value: "low", label: "low" },
  { value: "medium", label: "medium" },
  { value: "high", label: "high" },
]

interface HeaderRow {
  key: string
  value: string
}

interface ProviderDialogProps {
  ctx: PluginCtx
  existing?: ProviderConfigItem
  secrets: SecretFileItem[]
  onSaved: (snapshot: ConfigSnapshot) => void
  onClose: () => void
}

const MANAGED_OPTION_KEYS = new Set([
  "useResponsesApi",
  "setCacheKey",
  "store",
  "reasoningEffort",
  "reasoningSummary",
  "textVerbosity",
])

export function ProviderDialog(props: ProviderDialogProps) {
  const ui = props.ctx.ui
  const api = createApi(props.ctx)

  const initialExtra = props.existing?.extraOptions ?? {}
  const initialCustomJsonObj: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(initialExtra)) {
    if (!MANAGED_OPTION_KEYS.has(k)) initialCustomJsonObj[k] = v
  }

  const [id, setId] = createSignal(props.existing?.id ?? "")
  const [npm, setNpm] = createSignal(props.existing?.npm ?? "@ai-sdk/openai-compatible")
  const [baseURL, setBaseURL] = createSignal(props.existing?.baseURL ?? "")
  const [apiKey, setApiKey] = createSignal(props.existing?.apiKey ?? "")
  const [secretsList, setSecretsList] = createSignal<SecretFileItem[]>(props.secrets)

  const [headers, setHeaders] = createSignal<HeaderRow[]>(
    Object.entries(props.existing?.headers ?? {}).map(([key, value]) => ({ key, value })),
  )

  const [useResponsesApi, setUseResponsesApi] = createSignal<boolean>(
    initialExtra.useResponsesApi === true,
  )
  const [setCacheKey, setSetCacheKey] = createSignal<boolean>(initialExtra.setCacheKey === true)
  const [storeMode, setStoreMode] = createSignal<"" | "true" | "false">(
    typeof initialExtra.store === "boolean" ? String(initialExtra.store) as "true" | "false" : "",
  )
  const [reasoningEffort, setReasoningEffort] = createSignal<string>(
    typeof initialExtra.reasoningEffort === "string" ? initialExtra.reasoningEffort : "",
  )
  const [reasoningSummary, setReasoningSummary] = createSignal<string>(
    typeof initialExtra.reasoningSummary === "string" ? initialExtra.reasoningSummary : "",
  )
  const [textVerbosity, setTextVerbosity] = createSignal<string>(
    typeof initialExtra.textVerbosity === "string" ? initialExtra.textVerbosity : "",
  )
  const [customOptionsText, setCustomOptionsText] = createSignal<string>(
    Object.keys(initialCustomJsonObj).length > 0
      ? JSON.stringify(initialCustomJsonObj, null, 2)
      : "",
  )

  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  const addHeader = (key = "", value = "") => {
    setHeaders((prev) => [...prev, { key, value }])
  }

  const updateHeader = (index: number, patch: Partial<HeaderRow>) => {
    setHeaders((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  }

  const removeHeader = (index: number) => {
    setHeaders((prev) => prev.filter((_, idx) => idx !== index))
  }

  const openCreateSecret = () => {
    props.ctx.dialogs.open((dlg) => (
      <SecretDialog
        ctx={props.ctx}
        onSaved={(snap, createdRef) => {
          setSecretsList(snap.secrets)
          setApiKey(createdRef)
          props.onSaved(snap)
        }}
        onClose={dlg.close}
      />
    ))
  }

  const submit = async () => {
    setError(null)
    const cleanId = id().trim()
    if (!cleanId) {
      setError("请填写 Provider ID（例如 anyrouter）")
      return
    }

    let extraOptions: Record<string, unknown> = {}
    const customRaw = customOptionsText().trim()
    if (customRaw) {
      try {
        const parsed = JSON.parse(customRaw) as unknown
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          setError("附加 Options 必须是 JSON 对象")
          return
        }
        extraOptions = { ...(parsed as Record<string, unknown>) }
      } catch (err) {
        setError(`附加 Options JSON 解析失败：${errorMessage(err)}`)
        return
      }
    }

    if (useResponsesApi()) extraOptions.useResponsesApi = true
    if (setCacheKey()) extraOptions.setCacheKey = true
    if (storeMode() === "true") extraOptions.store = true
    if (storeMode() === "false") extraOptions.store = false
    if (reasoningEffort()) extraOptions.reasoningEffort = reasoningEffort()
    if (reasoningSummary()) extraOptions.reasoningSummary = reasoningSummary()
    if (textVerbosity()) extraOptions.textVerbosity = textVerbosity()

    const headersMap: Record<string, string> = {}
    for (const row of headers()) {
      const k = row.key.trim()
      if (k) headersMap[k] = row.value
    }

    setSaving(true)
    try {
      const snapshot = await api.saveProvider({
        originalId: props.existing?.id,
        id: cleanId,
        npm: npm().trim(),
        baseURL: baseURL().trim(),
        apiKey: apiKey().trim(),
        headers: headersMap,
        extraOptions,
      })
      props.ctx.toast.show({
        variant: "success",
        title: props.ctx.t("toast.saved"),
        description: `Provider: ${cleanId}`,
      })
      props.onSaved(snapshot)
      props.onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <ui.Dialog
      title={props.existing ? `编辑 Provider：${props.existing.id}` : "新增 Provider"}
      description="仅按需修改发生变化的字段，保留 opencode.jsonc 内的原有注释"
      size="large"
      footer={
        <div class="ms-dialog-footer">
          <ui.Button variant="ghost" onClick={props.onClose} disabled={saving()}>
            取消
          </ui.Button>
          <ui.Button variant="contrast" onClick={() => void submit()} busy={saving()}>
            保存 Provider
          </ui.Button>
        </div>
      }
    >
      <div class="ms-dialog-body">
        <Show when={error()}>
          {(msg) => <div class="ms-error-banner">{msg()}</div>}
        </Show>

        <div class="ms-grid-2">
          <div class="ms-field">
            <div class="ms-field-label">
              <span>Provider ID</span>
              <span class="ms-field-hint">用于 provider/model 引用</span>
            </div>
            <ui.TextInput
              label="Provider ID"
              value={id()}
              onInput={setId}
              placeholder="例如 anyrouter-codex"
              autofocus={!props.existing}
            />
          </div>

          <div class="ms-field">
            <div class="ms-field-label">
              <span>SDK 适配器 (npm)</span>
            </div>
            <ui.TextInput
              label="SDK 适配器"
              value={npm()}
              onInput={setNpm}
              placeholder="@ai-sdk/anthropic"
            />
          </div>
        </div>

        <div class="ms-preset-row">
          <span class="ms-field-hint">快捷预设：</span>
          <For each={NPM_PRESETS}>
            {(preset) => (
              <button
                type="button"
                class="ms-chip"
                data-selected={npm() === preset.value}
                onClick={() => setNpm(preset.value)}
              >
                {preset.value}
              </button>
            )}
          </For>
        </div>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>Base URL</span>
            <span class="ms-field-hint">例如 https://anyrouter.top/v1</span>
          </div>
          <ui.TextInput
            label="Base URL"
            type="url"
            value={baseURL()}
            onInput={setBaseURL}
            placeholder="https://api.example.com/v1"
          />
        </div>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>API Key（推荐使用 {`{file:...}`} 密钥引用）</span>
            <ui.Button size="small" variant="ghost" icon="plus" onClick={openCreateSecret}>
              新建密钥文件
            </ui.Button>
          </div>
          <ui.TextInput
            label="API Key"
            value={apiKey()}
            onInput={setApiKey}
            placeholder="{file:~/.config/opencode/secrets/anyrouter-key.txt}"
          />
          <Show when={secretsList().length > 0}>
            <div class="ms-preset-row">
              <span class="ms-field-hint">绑定已有密钥：</span>
              <For each={secretsList()}>
                {(sec) => (
                  <button
                    type="button"
                    class="ms-chip ms-mono"
                    data-selected={apiKey() === sec.ref}
                    onClick={() => setApiKey(sec.ref)}
                  >
                    {sec.name}
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>自定义请求头 (options.headers)</span>
            <div class="ms-row-actions">
              <button
                type="button"
                class="ms-chip"
                onClick={() => addHeader("anthropic-beta", "context-1m-2025-08-07")}
              >
                + 1M Beta 头
              </button>
              <ui.Button size="small" variant="ghost" icon="plus" onClick={() => addHeader()}>
                添加 Header
              </ui.Button>
            </div>
          </div>
          <For each={headers()}>
            {(row, idx) => (
              <div class="ms-kv-row">
                <ui.TextInput
                  label="Header 键"
                  value={row.key}
                  onInput={(v) => updateHeader(idx(), { key: v })}
                  placeholder="Header Name"
                />
                <ui.TextInput
                  label="Header 值"
                  value={row.value}
                  onInput={(v) => updateHeader(idx(), { value: v })}
                  placeholder="Header Value"
                />
                <ui.IconButton
                  icon="trash"
                  label="删除 Header"
                  variant="ghost-muted"
                  onClick={() => removeHeader(idx())}
                />
              </div>
            )}
          </For>
        </div>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>常用通道选项 (options)</span>
          </div>
          <div class="ms-grid-2">
            <ui.Switch
              label="useResponsesApi (Codex /v1/responses)"
              checked={useResponsesApi()}
              onChange={setUseResponsesApi}
            />
            <ui.Switch
              label="setCacheKey (Anthropic 缓存键)"
              checked={setCacheKey()}
              onChange={setSetCacheKey}
            />
          </div>
          <div class="ms-grid-2">
            <div class="ms-field">
              <span class="ms-field-hint">reasoningEffort</span>
              <ui.Select
                label="reasoningEffort"
                options={REASONING_EFFORT_OPTIONS}
                value={reasoningEffort()}
                onChange={setReasoningEffort}
              />
            </div>
            <div class="ms-field">
              <span class="ms-field-hint">reasoningSummary</span>
              <ui.Select
                label="reasoningSummary"
                options={REASONING_SUMMARY_OPTIONS}
                value={reasoningSummary()}
                onChange={setReasoningSummary}
              />
            </div>
          </div>
          <div class="ms-grid-2">
            <div class="ms-field">
              <span class="ms-field-hint">textVerbosity</span>
              <ui.Select
                label="textVerbosity"
                options={VERBOSITY_OPTIONS}
                value={textVerbosity()}
                onChange={setTextVerbosity}
              />
            </div>
            <div class="ms-field">
              <span class="ms-field-hint">store (OpenAI Responses 存储)</span>
              <ui.Select
                label="store"
                options={[
                  { value: "", label: "不设置" },
                  { value: "false", label: "false（禁用存储）" },
                  { value: "true", label: "true" },
                ]}
                value={storeMode()}
                onChange={(v) => setStoreMode(v as "" | "true" | "false")}
              />
            </div>
          </div>
        </div>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>其他附加 options (JSON，可选)</span>
            <span class="ms-field-hint">例如 {`{"include": ["reasoning.encrypted_content"]}`}</span>
          </div>
          <textarea
            class="ms-textarea"
            value={customOptionsText()}
            onInput={(e) => setCustomOptionsText(e.currentTarget.value)}
            placeholder='{"include": ["reasoning.encrypted_content"]}'
          />
        </div>
      </div>
    </ui.Dialog>
  )
}

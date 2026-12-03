import { createSignal, For, Show } from "solid-js"
import type { ConfigSnapshot, ModelConfigItem } from "../rpc"
import { createApi, errorMessage, type PluginCtx } from "./api"

const CONTEXT_PRESETS = [
  { label: "200K", value: 200000 },
  { label: "256K", value: 256000 },
  { label: "272K", value: 272000 },
  { label: "400K", value: 400000 },
  { label: "1M", value: 1000000 },
  { label: "1.05M", value: 1050000 },
]

const OUTPUT_PRESETS = [
  { label: "8K", value: 8192 },
  { label: "32K", value: 32768 },
  { label: "64K", value: 64000 },
  { label: "128K", value: 128000 },
]

const INPUT_MODALITIES = ["text", "image", "audio", "video", "pdf"]
const OUTPUT_MODALITIES = ["text", "image", "audio"]

const CODEX_VARIANTS_PRESET = {
  none: { reasoningEffort: "none", reasoningSummary: "auto", textVerbosity: "medium" },
  low: { reasoningEffort: "low", reasoningSummary: "auto", textVerbosity: "medium" },
  medium: { reasoningEffort: "medium", reasoningSummary: "auto", textVerbosity: "medium" },
  high: { reasoningEffort: "high", reasoningSummary: "detailed", textVerbosity: "medium" },
  xhigh: { reasoningEffort: "xhigh", reasoningSummary: "detailed", textVerbosity: "medium" },
}

interface ModelDialogProps {
  ctx: PluginCtx
  providerId: string
  existing?: ModelConfigItem
  onSaved: (snapshot: ConfigSnapshot) => void
  onClose: () => void
}

export function ModelDialog(props: ModelDialogProps) {
  const ui = props.ctx.ui
  const api = createApi(props.ctx)

  const [id, setId] = createSignal(props.existing?.id ?? "")
  const [name, setName] = createSignal(props.existing?.name ?? "")
  const [contextStr, setContextStr] = createSignal(
    props.existing?.contextLimit ? String(props.existing.contextLimit) : "200000",
  )
  const [outputStr, setOutputStr] = createSignal(
    props.existing?.outputLimit ? String(props.existing.outputLimit) : "64000",
  )
  const [inputMods, setInputMods] = createSignal<string[]>(
    props.existing?.modalities?.input ?? [],
  )
  const [outputMods, setOutputMods] = createSignal<string[]>(
    props.existing?.modalities?.output ?? [],
  )
  const [variantsText, setVariantsText] = createSignal(
    props.existing?.variants ? JSON.stringify(props.existing.variants, null, 2) : "",
  )
  const [optionsText, setOptionsText] = createSignal(
    props.existing?.options ? JSON.stringify(props.existing.options, null, 2) : "",
  )
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  const toggleMod = (list: () => string[], setList: (v: string[]) => void, mod: string) => {
    const curr = list()
    if (curr.includes(mod)) {
      setList(curr.filter((x) => x !== mod))
    } else {
      setList([...curr, mod])
    }
  }

  const submit = async () => {
    setError(null)
    const cleanId = id().trim()
    if (!cleanId) {
      setError("请填写 Model ID")
      return
    }

    const parsedContext = contextStr().trim() ? Number(contextStr().trim()) : null
    const parsedOutput = outputStr().trim() ? Number(outputStr().trim()) : null
    if (parsedContext !== null && (!Number.isFinite(parsedContext) || parsedContext <= 0)) {
      setError("Context 上限必须是正整数")
      return
    }
    if (parsedOutput !== null && (!Number.isFinite(parsedOutput) || parsedOutput <= 0)) {
      setError("Output 上限必须是正整数")
      return
    }

    let variants: Record<string, Record<string, unknown>> | null = null
    if (variantsText().trim()) {
      try {
        const v = JSON.parse(variantsText().trim()) as unknown
        if (typeof v !== "object" || v === null || Array.isArray(v)) {
          setError("variants 必须是 JSON 对象")
          return
        }
        variants = v as Record<string, Record<string, unknown>>
      } catch (err) {
        setError(`variants JSON 解析失败：${errorMessage(err)}`)
        return
      }
    }

    let options: Record<string, unknown> | null = null
    if (optionsText().trim()) {
      try {
        const o = JSON.parse(optionsText().trim()) as unknown
        if (typeof o !== "object" || o === null || Array.isArray(o)) {
          setError("model options 必须是 JSON 对象")
          return
        }
        options = o as Record<string, unknown>
      } catch (err) {
        setError(`model options JSON 解析失败：${errorMessage(err)}`)
        return
      }
    }

    const modalities =
      inputMods().length > 0 || outputMods().length > 0
        ? { input: inputMods(), output: outputMods() }
        : null

    setSaving(true)
    try {
      const snapshot = await api.saveModel({
        providerId: props.providerId,
        originalId: props.existing?.id,
        id: cleanId,
        name: name().trim() || cleanId,
        contextLimit: parsedContext,
        outputLimit: parsedOutput,
        modalities,
        variants,
        options,
      })
      props.ctx.toast.show({
        variant: "success",
        title: props.ctx.t("toast.saved"),
        description: `${props.providerId}/${cleanId}`,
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
      title={
        props.existing
          ? `编辑模型：${props.providerId}/${props.existing.id}`
          : `向 ${props.providerId} 新增模型`
      }
      size="large"
      footer={
        <div class="ms-dialog-footer">
          <ui.Button variant="ghost" onClick={props.onClose} disabled={saving()}>
            取消
          </ui.Button>
          <ui.Button variant="contrast" onClick={() => void submit()} busy={saving()}>
            保存模型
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
              <span>Model ID（上游接口识别的 ID）</span>
            </div>
            <ui.TextInput
              label="Model ID"
              value={id()}
              onInput={setId}
              placeholder="例如 gemini-4-neon-cc-format"
              autofocus={!props.existing}
            />
          </div>

          <div class="ms-field">
            <div class="ms-field-label">
              <span>显示名称 (name)</span>
            </div>
            <ui.TextInput
              label="显示名称"
              value={name()}
              onInput={setName}
              placeholder="留空默认与 Model ID 一致"
            />
          </div>
        </div>

        <div class="ms-grid-2">
          <div class="ms-field">
            <div class="ms-field-label">
              <span>上下文上限 (limit.context)</span>
            </div>
            <ui.TextInput
              label="Context Limit"
              value={contextStr()}
              onInput={setContextStr}
              placeholder="200000"
            />
            <div class="ms-preset-row">
              <For each={CONTEXT_PRESETS}>
                {(p) => (
                  <button
                    type="button"
                    class="ms-chip"
                    data-selected={contextStr() === String(p.value)}
                    onClick={() => setContextStr(String(p.value))}
                  >
                    {p.label}
                  </button>
                )}
              </For>
            </div>
          </div>

          <div class="ms-field">
            <div class="ms-field-label">
              <span>最大输出 (limit.output)</span>
            </div>
            <ui.TextInput
              label="Output Limit"
              value={outputStr()}
              onInput={setOutputStr}
              placeholder="64000"
            />
            <div class="ms-preset-row">
              <For each={OUTPUT_PRESETS}>
                {(p) => (
                  <button
                    type="button"
                    class="ms-chip"
                    data-selected={outputStr() === String(p.value)}
                    onClick={() => setOutputStr(String(p.value))}
                  >
                    {p.label}
                  </button>
                )}
              </For>
            </div>
          </div>
        </div>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>多模态能力 (modalities，可选)</span>
          </div>
          <div class="ms-preset-row">
            <span class="ms-field-hint">输入：</span>
            <For each={INPUT_MODALITIES}>
              {(mod) => (
                <button
                  type="button"
                  class="ms-chip"
                  data-selected={inputMods().includes(mod)}
                  onClick={() => toggleMod(inputMods, setInputMods, mod)}
                >
                  {mod}
                </button>
              )}
            </For>
          </div>
          <div class="ms-preset-row">
            <span class="ms-field-hint">输出：</span>
            <For each={OUTPUT_MODALITIES}>
              {(mod) => (
                <button
                  type="button"
                  class="ms-chip"
                  data-selected={outputMods().includes(mod)}
                  onClick={() => toggleMod(outputMods, setOutputMods, mod)}
                >
                  {mod}
                </button>
              )}
            </For>
          </div>
        </div>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>Reasoning Variants (variants，JSON 可选)</span>
            <div class="ms-row-actions">
              <button
                type="button"
                class="ms-chip"
                onClick={() => setVariantsText(JSON.stringify(CODEX_VARIANTS_PRESET, null, 2))}
              >
                填入 Codex 5 档预设
              </button>
              <Show when={variantsText().trim()}>
                <button type="button" class="ms-chip" onClick={() => setVariantsText("")}>
                  清空
                </button>
              </Show>
            </div>
          </div>
          <textarea
            class="ms-textarea"
            value={variantsText()}
            onInput={(e) => setVariantsText(e.currentTarget.value)}
            placeholder='{"high": {"reasoningEffort": "high", "reasoningSummary": "detailed"}}'
          />
        </div>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>模型级选项 (options，JSON 可选)</span>
            <button
              type="button"
              class="ms-chip"
              onClick={() => setOptionsText(JSON.stringify({ useResponsesApi: true }, null, 2))}
            >
              + useResponsesApi
            </button>
          </div>
          <textarea
            class="ms-textarea"
            style={{ "min-height": "58px" }}
            value={optionsText()}
            onInput={(e) => setOptionsText(e.currentTarget.value)}
            placeholder='{"useResponsesApi": true}'
          />
        </div>
      </div>
    </ui.Dialog>
  )
}

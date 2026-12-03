import { createSignal, Show } from "solid-js"
import type { ConfigSnapshot, SecretFileItem } from "../rpc"
import { createApi, errorMessage, type PluginCtx } from "./api"

interface SecretDialogProps {
  ctx: PluginCtx
  existing?: SecretFileItem
  onSaved: (snapshot: ConfigSnapshot, createdRef: string) => void
  onClose: () => void
}

export function SecretDialog(props: SecretDialogProps) {
  const ui = props.ctx.ui
  const api = createApi(props.ctx)

  const [name, setName] = createSignal(props.existing?.name ?? "custom-api-key.txt")
  const [value, setValue] = createSignal("")
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  const submit = async () => {
    setError(null)
    const cleanName = name().trim()
    const cleanVal = value().trim()
    if (!cleanName) {
      setError("请输入密钥文件名（例如 my-provider-key.txt）")
      return
    }
    if (!cleanVal) {
      setError("请输入密钥内容")
      return
    }
    setSaving(true)
    try {
      const snapshot = await api.saveSecret(cleanName, cleanVal)
      props.ctx.toast.show({
        variant: "success",
        title: props.ctx.t("toast.secretSaved"),
        description: `~/.config/opencode/secrets/${cleanName}`,
      })
      props.onSaved(snapshot, `{file:~/.config/opencode/secrets/${cleanName}}`)
      props.onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <ui.Dialog
      title={props.existing ? `更新密钥：${props.existing.name}` : "新建密钥文件"}
      description="写入 ~/.config/opencode/secrets/ 并自动设置权限为 600（仅当前用户可读，不会在界面回显明文）"
      size="fit"
      footer={
        <div class="ms-dialog-footer">
          <ui.Button variant="ghost" onClick={props.onClose} disabled={saving()}>
            取消
          </ui.Button>
          <ui.Button variant="contrast" onClick={() => void submit()} busy={saving()}>
            保存密钥
          </ui.Button>
        </div>
      }
    >
      <div class="ms-dialog-body">
        <Show when={error()}>
          {(msg) => <div class="ms-error-banner">{msg()}</div>}
        </Show>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>文件名</span>
            <span class="ms-field-hint">仅允许字母、数字、.、_、-</span>
          </div>
          <ui.TextInput
            label="文件名"
            value={name()}
            onInput={setName}
            disabled={Boolean(props.existing)}
            placeholder="例如 anyrouter-key.txt"
          />
        </div>

        <Show when={props.existing}>
          {(item) => (
            <div class="ms-field-hint ms-mono">
              当前状态：{item().maskedPreview} · 权限 {item().mode}
            </div>
          )}
        </Show>

        <div class="ms-field">
          <div class="ms-field-label">
            <span>{props.existing ? "新密钥内容（覆盖旧值）" : "密钥内容"}</span>
          </div>
          <ui.TextInput
            label="密钥内容"
            type="password"
            value={value()}
            onInput={setValue}
            onSubmit={() => void submit()}
            placeholder="sk-..."
            autofocus
          />
        </div>

        <div class="ms-field-hint ms-mono">
          配置引用：{`{file:~/.config/opencode/secrets/${name().trim() || "your-key.txt"}}`}
        </div>
      </div>
    </ui.Dialog>
  )
}

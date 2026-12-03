import { createEffect, createSignal, For, Show } from "solid-js"
import type { BackupFileItem, ConfigSnapshot } from "../rpc"
import { createApi, errorMessage, formatBytes, formatTime, type PluginCtx } from "./api"

interface BackupsDialogProps {
  ctx: PluginCtx
  backups: BackupFileItem[]
  onRestored: (snapshot: ConfigSnapshot) => void
  onClose: () => void
}

export function BackupsDialog(props: BackupsDialogProps) {
  const ui = props.ctx.ui
  const api = createApi(props.ctx)

  const [list, setList] = createSignal<BackupFileItem[]>(props.backups)
  const [activeName, setActiveName] = createSignal<string>(props.backups[0]?.name ?? "")
  const [preview, setPreview] = createSignal<string>("")
  const [loadingPreview, setLoadingPreview] = createSignal(false)
  const [restoring, setRestoring] = createSignal(false)
  const [creating, setCreating] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  const loadContent = async (name: string) => {
    if (!name) {
      setPreview("")
      return
    }
    setLoadingPreview(true)
    setError(null)
    try {
      const res = await api.getBackupContent(name)
      setPreview(res.content)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoadingPreview(false)
    }
  }

  createEffect(() => {
    void loadContent(activeName())
  })

  const createSnapshot = async () => {
    setCreating(true)
    setError(null)
    try {
      const snap = await api.createBackup("manual")
      setList(snap.backups)
      if (snap.backups[0]) setActiveName(snap.backups[0].name)
      props.onRestored(snap)
      props.ctx.toast.show({
        variant: "success",
        title: props.ctx.t("toast.backupCreated"),
      })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setCreating(false)
    }
  }

  const doRestore = async () => {
    const target = activeName()
    if (!target) return
    const ok = await props.ctx.dialogs.confirm({
      title: "确认恢复历史备份？",
      description: `将使用 ${target} 覆盖当前 opencode.jsonc（恢复前会自动先备份当前版本）。`,
      confirm: "确认恢复",
      cancel: "取消",
      danger: true,
    })
    if (!ok) return

    setRestoring(true)
    setError(null)
    try {
      const snap = await api.restoreBackup(target)
      props.ctx.toast.show({
        variant: "success",
        title: props.ctx.t("toast.restored"),
        description: target,
      })
      props.onRestored(snap)
      props.onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setRestoring(false)
    }
  }

  return (
    <ui.Dialog
      title="配置备份与一键回滚"
      description="每次保存均会在 ~/.config/opencode/backups/ 自动生成快照（最多保留最近 30 份）"
      size="x-large"
      footer={
        <div class="ms-dialog-footer">
          <div style={{ "margin-right": "auto" }}>
            <ui.Button
              variant="neutral"
              icon="plus"
              onClick={() => void createSnapshot()}
              busy={creating()}
            >
              立即创建手动快照
            </ui.Button>
          </div>
          <ui.Button variant="ghost" onClick={props.onClose} disabled={restoring()}>
            关闭
          </ui.Button>
          <ui.Button
            variant="danger"
            icon="arrow-undo-down"
            disabled={!activeName() || loadingPreview()}
            busy={restoring()}
            onClick={() => void doRestore()}
          >
            恢复所选备份
          </ui.Button>
        </div>
      }
    >
      <div class="ms-dialog-body">
        <Show when={error()}>
          {(msg) => <div class="ms-error-banner">{msg()}</div>}
        </Show>

        <Show
          when={list().length > 0}
          fallback={<div class="ms-empty">暂无历史备份，点击左下角可立即创建一份快照。</div>}
        >
          <div class="ms-backup-split">
            <div class="ms-backup-list">
              <For each={list()}>
                {(item) => (
                  <button
                    type="button"
                    class="ms-backup-item"
                    data-active={activeName() === item.name}
                    onClick={() => setActiveName(item.name)}
                  >
                    <span class="ms-mono" style={{ "font-size": "11.5px", "word-break": "break-all" }}>
                      {item.name}
                    </span>
                    <span class="ms-field-hint">
                      {formatTime(item.mtime)} · {formatBytes(item.size)}
                    </span>
                  </button>
                )}
              </For>
            </div>

            <div class="ms-backup-preview">
              <Show
                when={!loadingPreview()}
                fallback={
                  <div class="ms-empty">
                    <ui.Loader size="normal" />
                  </div>
                }
              >
                <ui.Code content={preview()} language="jsonc" />
              </Show>
            </div>
          </div>
        </Show>
      </div>
    </ui.Dialog>
  )
}

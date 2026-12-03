import type { SetupContext } from "@opencode/plugin/gui"
import {
  ModelStudioRpc,
  type BatchAddModelsInput,
  type ConfigSnapshot,
  type ProbeModelsResult,
  type SaveModelInput,
  type SaveProviderInput,
  type UpdateDefaultsInput,
} from "../rpc"
import type { definition } from "./definition"

export type PluginCtx = SetupContext<typeof definition>

export function createApi(ctx: PluginCtx) {
  const rpc = () => ctx.client.rpc(ModelStudioRpc)

  return {
    getState: async (): Promise<ConfigSnapshot> => {
      return (await rpc().getState({})) as unknown as ConfigSnapshot
    },
    updateDefaults: async (input: UpdateDefaultsInput): Promise<ConfigSnapshot> => {
      return (await rpc().updateDefaults(
        input as unknown as Record<string, unknown>,
      )) as unknown as ConfigSnapshot
    },
    saveProvider: async (input: SaveProviderInput): Promise<ConfigSnapshot> => {
      return (await rpc().saveProvider(
        input as unknown as Record<string, unknown>,
      )) as unknown as ConfigSnapshot
    },
    deleteProvider: async (id: string): Promise<ConfigSnapshot> => {
      return (await rpc().deleteProvider({ id })) as unknown as ConfigSnapshot
    },
    saveModel: async (input: SaveModelInput): Promise<ConfigSnapshot> => {
      return (await rpc().saveModel(
        input as unknown as Record<string, unknown>,
      )) as unknown as ConfigSnapshot
    },
    deleteModel: async (providerId: string, modelId: string): Promise<ConfigSnapshot> => {
      return (await rpc().deleteModel({ providerId, modelId })) as unknown as ConfigSnapshot
    },
    probeModels: async (
      providerId: string,
      authMode: "auto" | "bearer" | "x-api-key" = "auto",
    ): Promise<ProbeModelsResult> => {
      return (await rpc().probeModels({ providerId, authMode })) as unknown as ProbeModelsResult
    },
    batchAddModels: async (input: BatchAddModelsInput): Promise<ConfigSnapshot> => {
      return (await rpc().batchAddModels(
        input as unknown as Record<string, unknown>,
      )) as unknown as ConfigSnapshot
    },
    saveSecret: async (name: string, value: string): Promise<ConfigSnapshot> => {
      return (await rpc().saveSecret({ name, value })) as unknown as ConfigSnapshot
    },
    deleteSecret: async (name: string): Promise<ConfigSnapshot> => {
      return (await rpc().deleteSecret({ name })) as unknown as ConfigSnapshot
    },
    createBackup: async (label?: string): Promise<ConfigSnapshot> => {
      return (await rpc().createBackup({ label })) as unknown as ConfigSnapshot
    },
    getBackupContent: async (name: string): Promise<{ name: string; content: string }> => {
      return (await rpc().getBackupContent({ name })) as unknown as {
        name: string
        content: string
      }
    },
    restoreBackup: async (name: string): Promise<ConfigSnapshot> => {
      return (await rpc().restoreBackup({ name })) as unknown as ConfigSnapshot
    },
    onChanged: (handler: () => void) => {
      return rpc().events.on("changed", () => handler())
    },
  }
}

export function formatTokens(n: number | null | undefined): string {
  if (!n || !Number.isFinite(n)) return "-"
  if (n >= 1_000_000) {
    const m = n / 1_000_000
    return `${Number.isInteger(m) ? m : m.toFixed(2).replace(/\.?0+$/, "")}M`
  }
  if (n >= 1_000) {
    const k = n / 1_000
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace(/\.0$/, "")}K`
  }
  return String(n)
}

export function formatTime(ms: number): string {
  const d = new Date(ms)
  const pad = (x: number) => String(x).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message)
  }
  return String(err)
}

import { Plugin } from "@opencode/plugin"
import {
  batchAddModels,
  createManualBackup,
  deleteModel,
  deleteProvider,
  deleteSecretFile,
  getBackupContent,
  probeProviderModels,
  readConfigSnapshot,
  restoreBackupFile,
  saveModel,
  saveProvider,
  saveSecretFile,
  updateDefaults,
} from "./config-service.js"
import {
  ModelStudioRpc,
  type BatchAddModelsInput,
  type SaveModelInput,
  type SaveProviderInput,
  type UpdateDefaultsInput,
} from "./rpc.js"

export default Plugin.define({
  id: "model-studio",
  async setup(ctx) {
    const registration = await ctx.rpc.register(ModelStudioRpc, {
      getState: async () => {
        return (await readConfigSnapshot()) as unknown as Record<string, unknown>
      },
      updateDefaults: async (input) => {
        const snapshot = await updateDefaults(input as unknown as UpdateDefaultsInput)
        await registration.events.emit("changed", {
          reason: "updateDefaults",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      saveProvider: async (input) => {
        const snapshot = await saveProvider(input as unknown as SaveProviderInput)
        await registration.events.emit("changed", {
          reason: "saveProvider",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      deleteProvider: async (input) => {
        const { id } = input as { id: string }
        const snapshot = await deleteProvider(id)
        await registration.events.emit("changed", {
          reason: "deleteProvider",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      saveModel: async (input) => {
        const snapshot = await saveModel(input as unknown as SaveModelInput)
        await registration.events.emit("changed", {
          reason: "saveModel",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      deleteModel: async (input) => {
        const { providerId, modelId } = input as { providerId: string; modelId: string }
        const snapshot = await deleteModel(providerId, modelId)
        await registration.events.emit("changed", {
          reason: "deleteModel",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      probeModels: async (input, context) => {
        const { providerId, authMode } = input as {
          providerId: string
          authMode?: "auto" | "bearer" | "x-api-key"
        }
        const result = await probeProviderModels(
          providerId,
          authMode ?? "auto",
          context.signal,
        )
        return result as unknown as Record<string, unknown>
      },
      batchAddModels: async (input) => {
        const snapshot = await batchAddModels(input as unknown as BatchAddModelsInput)
        await registration.events.emit("changed", {
          reason: "batchAddModels",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      saveSecret: async (input) => {
        const { name, value } = input as { name: string; value: string }
        const snapshot = await saveSecretFile(name, value)
        await registration.events.emit("changed", {
          reason: "saveSecret",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      deleteSecret: async (input) => {
        const { name } = input as { name: string }
        const snapshot = await deleteSecretFile(name)
        await registration.events.emit("changed", {
          reason: "deleteSecret",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      createBackup: async (input) => {
        const { label } = (input ?? {}) as { label?: string }
        const snapshot = await createManualBackup(label)
        await registration.events.emit("changed", {
          reason: "createBackup",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
      getBackupContent: async (input) => {
        const { name } = input as { name: string }
        return await getBackupContent(name)
      },
      restoreBackup: async (input) => {
        const { name } = input as { name: string }
        const snapshot = await restoreBackupFile(name)
        await registration.events.emit("changed", {
          reason: "restoreBackup",
          timestamp: Date.now(),
        })
        return snapshot as unknown as Record<string, unknown>
      },
    })

    return async () => {
      await registration.dispose()
    }
  },
})

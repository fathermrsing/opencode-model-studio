import { Rpc } from "@opencode/plugin/rpc"

export interface ModelModalities {
  input: string[]
  output: string[]
}

export interface ModelConfigItem {
  id: string
  name: string
  contextLimit: number | null
  outputLimit: number | null
  modalities: ModelModalities | null
  variants: Record<string, Record<string, unknown>> | null
  options: Record<string, unknown> | null
}

export interface ProviderConfigItem {
  id: string
  npm: string
  baseURL: string
  apiKey: string
  apiKeyMasked: string
  apiKeySource: "file" | "env" | "inline" | "empty"
  apiKeyFileExists: boolean | null
  headers: Record<string, string>
  extraOptions: Record<string, unknown>
  models: ModelConfigItem[]
}

export interface SecretFileItem {
  name: string
  ref: string
  path: string
  size: number
  mode: string
  mtime: number
  maskedPreview: string
  usedBy: string[]
}

export interface BackupFileItem {
  name: string
  path: string
  size: number
  mtime: number
}

export interface ConfigSnapshot {
  configPath: string
  secretsDir: string
  backupsDir: string
  providerKey: "provider" | "providers"
  model: string
  smallModel: string
  defaultAgent: string
  providers: ProviderConfigItem[]
  secrets: SecretFileItem[]
  backups: BackupFileItem[]
  rawJsonc: string
  parseErrors: string[]
}

export interface ProbedModelItem {
  id: string
  ownedBy: string
  configured: boolean
}

export interface ProbeModelsResult {
  url: string
  authUsed: string
  models: ProbedModelItem[]
}

export interface UpdateDefaultsInput {
  model?: string
  smallModel?: string | null
  defaultAgent?: string
}

export interface SaveProviderInput {
  originalId?: string
  id: string
  npm: string
  baseURL: string
  apiKey: string
  headers: Record<string, string>
  extraOptions: Record<string, unknown>
}

export interface SaveModelInput {
  providerId: string
  originalId?: string
  id: string
  name: string
  contextLimit?: number | null
  outputLimit?: number | null
  modalities?: ModelModalities | null
  variants?: Record<string, Record<string, unknown>> | null
  options?: Record<string, unknown> | null
}

export interface BatchAddModelsInput {
  providerId: string
  models: Array<{
    id: string
    name: string
    contextLimit: number
    outputLimit: number
  }>
}

const anyObjectSchema = {
  type: "object",
  additionalProperties: true,
} as const

export const ModelStudioRpc = Rpc.define({
  id: "model-studio",
  methods: {
    getState: {
      input: { type: "object", additionalProperties: false },
      output: anyObjectSchema,
    },
    updateDefaults: {
      input: anyObjectSchema,
      output: anyObjectSchema,
    },
    saveProvider: {
      input: anyObjectSchema,
      output: anyObjectSchema,
    },
    deleteProvider: {
      input: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
      output: anyObjectSchema,
    },
    saveModel: {
      input: anyObjectSchema,
      output: anyObjectSchema,
    },
    deleteModel: {
      input: {
        type: "object",
        properties: {
          providerId: { type: "string" },
          modelId: { type: "string" },
        },
        required: ["providerId", "modelId"],
        additionalProperties: false,
      },
      output: anyObjectSchema,
    },
    probeModels: {
      input: {
        type: "object",
        properties: {
          providerId: { type: "string" },
          authMode: { type: "string" },
        },
        required: ["providerId"],
        additionalProperties: false,
      },
      output: anyObjectSchema,
    },
    batchAddModels: {
      input: anyObjectSchema,
      output: anyObjectSchema,
    },
    saveSecret: {
      input: {
        type: "object",
        properties: {
          name: { type: "string" },
          value: { type: "string" },
        },
        required: ["name", "value"],
        additionalProperties: false,
      },
      output: anyObjectSchema,
    },
    deleteSecret: {
      input: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: false,
      },
      output: anyObjectSchema,
    },
    createBackup: {
      input: anyObjectSchema,
      output: anyObjectSchema,
    },
    getBackupContent: {
      input: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          name: { type: "string" },
          content: { type: "string" },
        },
        required: ["name", "content"],
        additionalProperties: false,
      },
    },
    restoreBackup: {
      input: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: false,
      },
      output: anyObjectSchema,
    },
  },
  events: {
    changed: {
      schema: {
        type: "object",
        properties: {
          reason: { type: "string" },
          timestamp: { type: "number" },
        },
        required: ["reason", "timestamp"],
        additionalProperties: false,
      },
    },
  },
})

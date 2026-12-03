import { chmod, mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, join, resolve } from "node:path"
import {
  applyEdits,
  modify,
  parse as parseJsonc,
  printParseErrorCode,
  type FormattingOptions,
  type JSONPath,
  type ParseError,
} from "jsonc-parser"
import type {
  BackupFileItem,
  BatchAddModelsInput,
  ConfigSnapshot,
  ModelConfigItem,
  ProbeModelsResult,
  ProviderConfigItem,
  SaveModelInput,
  SaveProviderInput,
  SecretFileItem,
  UpdateDefaultsInput,
} from "./rpc.js"

const FORMATTING: FormattingOptions = {
  insertSpaces: true,
  tabSize: 2,
  eol: "\n",
}

const MAX_AUTO_BACKUPS = 30

export function getConfigDir(): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim()
  if (xdg) return join(xdg, "opencode")
  return join(homedir(), ".config", "opencode")
}

export async function resolveConfigPath(): Promise<string> {
  const dir = getConfigDir()
  const jsonc = join(dir, "opencode.jsonc")
  try {
    await stat(jsonc)
    return jsonc
  } catch {
    return join(dir, "opencode.json")
  }
}

export function getSecretsDir(): string {
  return join(getConfigDir(), "secrets")
}

export function getBackupsDir(): string {
  return join(getConfigDir(), "backups")
}

export function expandTilde(input: string): string {
  if (input === "~") return homedir()
  if (input.startsWith("~/")) return join(homedir(), input.slice(2))
  return input
}

function maskSecret(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return "(empty)"
  if (trimmed.length <= 8) return `${"•".repeat(trimmed.length)} (${trimmed.length})`
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)} (${trimmed.length})`
}

function classifyApiKey(apiKey: string): {
  source: "file" | "env" | "inline" | "empty"
  masked: string
  filePath?: string
  envName?: string
} {
  const trimmed = apiKey.trim()
  if (!trimmed) return { source: "empty", masked: "" }
  const fileMatch = /^\{file:(.+)\}$/.exec(trimmed)
  if (fileMatch) {
    return { source: "file", masked: trimmed, filePath: expandTilde(fileMatch[1].trim()) }
  }
  const envMatch = /^\{env:(.+)\}$/.exec(trimmed)
  if (envMatch) {
    return { source: "env", masked: trimmed, envName: envMatch[1].trim() }
  }
  return { source: "inline", masked: maskSecret(trimmed) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function formatTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function applyJsoncPatch(text: string, path: JSONPath, value: unknown): string {
  const edits = modify(text, path, value, { formattingOptions: FORMATTING })
  return applyEdits(text, edits)
}

function validateSafeFileName(name: string, label: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error(`${label} cannot be empty`)
  if (trimmed.includes("/") || trimmed.includes("\\") || trimmed.includes("..") || trimmed.startsWith(".")) {
    throw new Error(`Invalid ${label}: "${trimmed}"`)
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(trimmed)) {
    throw new Error(`Invalid characters in ${label}: "${trimmed}"`)
  }
  return trimmed
}

function maskInlineKeysInPreview(raw: string): string {
  return raw.replace(
    /("apiKey"\s*:\s*")([^"]+)(")/g,
    (full, prefix: string, val: string, suffix: string) => {
      if (val.startsWith("{file:") || val.startsWith("{env:")) return full
      return `${prefix}${maskSecret(val)}${suffix}`
    },
  )
}

async function createBackupInternal(configPath: string, suffix?: string): Promise<BackupFileItem> {
  const backupsDir = getBackupsDir()
  await mkdir(backupsDir, { recursive: true })
  const baseName = basename(configPath)
  const cleanSuffix = suffix ? `.${suffix.replace(/[^a-zA-Z0-9_-]/g, "-")}` : ""
  const stamp = formatTimestamp()
  let backupName = `${baseName}.${stamp}${cleanSuffix}`
  let backupPath = join(backupsDir, backupName)
  let seq = 1
  while (await fileExists(backupPath)) {
    backupName = `${baseName}.${stamp}-${seq}${cleanSuffix}`
    backupPath = join(backupsDir, backupName)
    seq += 1
  }
  const content = await readFile(configPath, "utf8")
  await writeFile(backupPath, content, { encoding: "utf8", mode: 0o600 })

  // Prune old auto backups for this config file (keep newest MAX_AUTO_BACKUPS)
  try {
    const entries = await readdir(backupsDir)
    const matching = entries.filter((f) => f.startsWith(`${baseName}.`))
    if (matching.length > MAX_AUTO_BACKUPS) {
      const stats = await Promise.all(
        matching.map(async (f) => {
          const p = join(backupsDir, f)
          const st = await stat(p)
          return { name: f, path: p, mtime: st.mtimeMs }
        }),
      )
      stats.sort((a, b) => b.mtime - a.mtime)
      const toRemove = stats.slice(MAX_AUTO_BACKUPS)
      await Promise.all(toRemove.map((item) => unlink(item.path).catch(() => {})))
    }
  } catch {
    // non-fatal
  }

  const st = await stat(backupPath)
  return { name: backupName, path: backupPath, size: st.size, mtime: st.mtimeMs }
}

async function listSecrets(providers: ProviderConfigItem[]): Promise<SecretFileItem[]> {
  const dir = getSecretsDir()
  try {
    const entries = await readdir(dir)
    const items: SecretFileItem[] = []
    for (const entry of entries) {
      if (entry.startsWith(".") || entry === "index.json") continue
      const fullPath = join(dir, entry)
      const st = await stat(fullPath).catch(() => null)
      if (!st || !st.isFile()) continue
      const raw = await readFile(fullPath, "utf8").catch(() => "")
      const ref = `{file:~/.config/opencode/secrets/${entry}}`
      const resolvedFull = resolve(fullPath)
      const usedBy = providers
        .filter((p) => {
          const cls = classifyApiKey(p.apiKey)
          return cls.source === "file" && cls.filePath && resolve(cls.filePath) === resolvedFull
        })
        .map((p) => p.id)

      items.push({
        name: entry,
        ref,
        path: fullPath,
        size: st.size,
        mode: (st.mode & 0o777).toString(8).padStart(3, "0"),
        mtime: st.mtimeMs,
        maskedPreview: maskSecret(raw),
        usedBy,
      })
    }
    items.sort((a, b) => a.name.localeCompare(b.name))
    return items
  } catch {
    return []
  }
}

async function listBackups(configPath: string): Promise<BackupFileItem[]> {
  const dir = getBackupsDir()
  const baseName = basename(configPath)
  try {
    const entries = await readdir(dir)
    const items: BackupFileItem[] = []
    for (const entry of entries) {
      if (entry.startsWith(".")) continue
      if (!entry.startsWith(`${baseName}.`) && !entry.startsWith("opencode.json")) continue
      const fullPath = join(dir, entry)
      const st = await stat(fullPath).catch(() => null)
      if (!st || !st.isFile()) continue
      items.push({
        name: entry,
        path: fullPath,
        size: st.size,
        mtime: st.mtimeMs,
      })
    }
    items.sort((a, b) => b.mtime - a.mtime)
    return items
  } catch {
    return []
  }
}

function detectProviderKey(root: Record<string, unknown>): "provider" | "providers" {
  if ("provider" in root) return "provider"
  if ("providers" in root) return "providers"
  return "provider"
}

export async function readConfigSnapshot(): Promise<ConfigSnapshot> {
  const configPath = await resolveConfigPath()
  let raw = "{}\n"
  try {
    raw = await readFile(configPath, "utf8")
  } catch {
    raw = "{\n  \"$schema\": \"https://opencode.ai/config.json\"\n}\n"
  }

  const errors: ParseError[] = []
  const parsed = parseJsonc(raw, errors, { allowTrailingComma: true })
  const parseErrors = errors.map(
    (err) => `${printParseErrorCode(err.error)} at offset ${err.offset}`,
  )
  const root: Record<string, unknown> = isRecord(parsed) ? parsed : {}
  const providerKey = detectProviderKey(root)
  const rawProviders = isRecord(root[providerKey]) ? (root[providerKey] as Record<string, unknown>) : {}

  const providers: ProviderConfigItem[] = []
  for (const [providerId, provVal] of Object.entries(rawProviders)) {
    if (!isRecord(provVal)) continue
    const options = isRecord(provVal.options) ? (provVal.options as Record<string, unknown>) : {}
    const apiKey = asString(options.apiKey)
    const keyInfo = classifyApiKey(apiKey)
    const apiKeyFileExists =
      keyInfo.source === "file" && keyInfo.filePath ? await fileExists(keyInfo.filePath) : null
    const baseURL = asString(options.baseURL)
    const rawHeaders = isRecord(options.headers) ? (options.headers as Record<string, unknown>) : {}
    const headers: Record<string, string> = {}
    for (const [hk, hv] of Object.entries(rawHeaders)) {
      if (typeof hv === "string") headers[hk] = hv
    }

    const extraOptions: Record<string, unknown> = {}
    for (const [ok, ov] of Object.entries(options)) {
      if (ok === "apiKey" || ok === "baseURL" || ok === "headers") continue
      extraOptions[ok] = ov
    }

    const rawModels = isRecord(provVal.models) ? (provVal.models as Record<string, unknown>) : {}
    const models: ModelConfigItem[] = []
    for (const [modelId, modelVal] of Object.entries(rawModels)) {
      if (!isRecord(modelVal)) continue
      const limit = isRecord(modelVal.limit) ? modelVal.limit : {}
      const rawModalities = isRecord(modelVal.modalities) ? modelVal.modalities : null
      const modalities = rawModalities
        ? {
            input: Array.isArray(rawModalities.input)
              ? rawModalities.input.filter((x): x is string => typeof x === "string")
              : [],
            output: Array.isArray(rawModalities.output)
              ? rawModalities.output.filter((x): x is string => typeof x === "string")
              : [],
          }
        : null
      const variants = isRecord(modelVal.variants)
        ? (modelVal.variants as Record<string, Record<string, unknown>>)
        : null
      const modelOptions = isRecord(modelVal.options)
        ? (modelVal.options as Record<string, unknown>)
        : null

      models.push({
        id: modelId,
        name: asString(modelVal.name, modelId),
        contextLimit: asFiniteNumber(limit.context),
        outputLimit: asFiniteNumber(limit.output),
        modalities,
        variants,
        options: modelOptions,
      })
    }

    providers.push({
      id: providerId,
      npm: asString(provVal.npm),
      baseURL,
      apiKey,
      apiKeyMasked: keyInfo.masked,
      apiKeySource: keyInfo.source,
      apiKeyFileExists,
      headers,
      extraOptions,
      models,
    })
  }

  const [secrets, backups] = await Promise.all([listSecrets(providers), listBackups(configPath)])

  return {
    configPath,
    secretsDir: getSecretsDir(),
    backupsDir: getBackupsDir(),
    providerKey,
    model: asString(root.model),
    smallModel: asString(root.small_model),
    defaultAgent: asString(root.default_agent),
    providers,
    secrets,
    backups,
    rawJsonc: maskInlineKeysInPreview(raw),
    parseErrors,
  }
}

async function editConfigFile(mutator: (raw: string, root: Record<string, unknown>, providerKey: "provider" | "providers") => string): Promise<ConfigSnapshot> {
  const configPath = await resolveConfigPath()
  const raw = await readFile(configPath, "utf8")
  const parsed = parseJsonc(raw, [], { allowTrailingComma: true })
  const root: Record<string, unknown> = isRecord(parsed) ? parsed : {}
  const providerKey = detectProviderKey(root)

  const next = mutator(raw, root, providerKey)
  if (next !== raw) {
    // Validate resulting JSONC before committing
    const checkErrors: ParseError[] = []
    parseJsonc(next, checkErrors, { allowTrailingComma: true })
    if (checkErrors.length > 0) {
      throw new Error(`Refused to write invalid JSONC: ${printParseErrorCode(checkErrors[0].error)}`)
    }
    await createBackupInternal(configPath)
    await writeFile(configPath, next, "utf8")
  }
  return readConfigSnapshot()
}

export async function updateDefaults(input: UpdateDefaultsInput): Promise<ConfigSnapshot> {
  return editConfigFile((raw) => {
    let text = raw
    if (input.model !== undefined) {
      const val = input.model.trim()
      text = applyJsoncPatch(text, ["model"], val ? val : undefined)
    }
    if (input.smallModel !== undefined) {
      const val = input.smallModel?.trim() ?? ""
      text = applyJsoncPatch(text, ["small_model"], val ? val : undefined)
    }
    if (input.defaultAgent !== undefined) {
      const val = input.defaultAgent.trim()
      text = applyJsoncPatch(text, ["default_agent"], val ? val : undefined)
    }
    return text
  })
}

export async function saveProvider(input: SaveProviderInput): Promise<ConfigSnapshot> {
  const id = input.id.trim()
  if (!id) throw new Error("Provider ID is required")
  const originalId = input.originalId?.trim() || undefined

  return editConfigFile((raw, root, providerKey) => {
    let text = raw
    const existingProviders = isRecord(root[providerKey])
      ? (root[providerKey] as Record<string, unknown>)
      : {}

    const isRename = Boolean(originalId && originalId !== id)
    if (!originalId && id in existingProviders) {
      throw new Error(`Provider "${id}" already exists`)
    }
    if (isRename && id in existingProviders) {
      throw new Error(`Target provider ID "${id}" already exists`)
    }

    const buildOptionsObject = (): Record<string, unknown> => {
      const opts: Record<string, unknown> = {}
      if (input.apiKey.trim()) opts.apiKey = input.apiKey.trim()
      if (input.baseURL.trim()) opts.baseURL = input.baseURL.trim()
      const cleanHeaders: Record<string, string> = {}
      for (const [k, v] of Object.entries(input.headers ?? {})) {
        const kk = k.trim()
        if (kk) cleanHeaders[kk] = v
      }
      if (Object.keys(cleanHeaders).length > 0) opts.headers = cleanHeaders
      for (const [k, v] of Object.entries(input.extraOptions ?? {})) {
        if (k === "apiKey" || k === "baseURL" || k === "headers") continue
        if (v !== undefined) opts[k] = v
      }
      return opts
    }

    if (!originalId || isRename) {
      const existingObj = isRename && originalId && isRecord(existingProviders[originalId])
        ? (existingProviders[originalId] as Record<string, unknown>)
        : {}
      const modelsObj = isRecord(existingObj.models) ? existingObj.models : {}
      const newProvider: Record<string, unknown> = {}
      if (input.npm.trim()) newProvider.npm = input.npm.trim()
      newProvider.options = buildOptionsObject()
      newProvider.models = modelsObj

      text = applyJsoncPatch(text, [providerKey, id], newProvider)
      if (isRename && originalId) {
        text = applyJsoncPatch(text, [providerKey, originalId], undefined)
        // Update default model references if they pointed to the renamed provider
        const currentModel = asString(root.model)
        if (currentModel.startsWith(`${originalId}/`)) {
          text = applyJsoncPatch(text, ["model"], `${id}/${currentModel.slice(originalId.length + 1)}`)
        }
        const currentSmall = asString(root.small_model)
        if (currentSmall.startsWith(`${originalId}/`)) {
          text = applyJsoncPatch(
            text,
            ["small_model"],
            `${id}/${currentSmall.slice(originalId.length + 1)}`,
          )
        }
      }
      return text
    }

    // In-place granular edits preserve all comments inside provider & models
    const existingProv = isRecord(existingProviders[id])
      ? (existingProviders[id] as Record<string, unknown>)
      : {}
    const existingOpts = isRecord(existingProv.options)
      ? (existingProv.options as Record<string, unknown>)
      : {}

    if (input.npm.trim()) {
      text = applyJsoncPatch(text, [providerKey, id, "npm"], input.npm.trim())
    } else if ("npm" in existingProv) {
      text = applyJsoncPatch(text, [providerKey, id, "npm"], undefined)
    }

    const nextOpts = buildOptionsObject()
    // Remove deleted option keys
    for (const prevKey of Object.keys(existingOpts)) {
      if (!(prevKey in nextOpts)) {
        text = applyJsoncPatch(text, [providerKey, id, "options", prevKey], undefined)
      }
    }
    // Apply updated/new option keys
    for (const [k, v] of Object.entries(nextOpts)) {
      text = applyJsoncPatch(text, [providerKey, id, "options", k], v)
    }

    return text
  })
}

export async function deleteProvider(id: string): Promise<ConfigSnapshot> {
  const trimmed = id.trim()
  if (!trimmed) throw new Error("Provider ID is required")
  return editConfigFile((raw, _root, providerKey) => {
    return applyJsoncPatch(raw, [providerKey, trimmed], undefined)
  })
}

export async function saveModel(input: SaveModelInput): Promise<ConfigSnapshot> {
  const providerId = input.providerId.trim()
  const modelId = input.id.trim()
  const originalId = input.originalId?.trim() || undefined
  if (!providerId) throw new Error("Provider ID is required")
  if (!modelId) throw new Error("Model ID is required")

  return editConfigFile((raw, root, providerKey) => {
    let text = raw
    const existingProviders = isRecord(root[providerKey])
      ? (root[providerKey] as Record<string, unknown>)
      : {}
    const prov = isRecord(existingProviders[providerId])
      ? (existingProviders[providerId] as Record<string, unknown>)
      : null
    if (!prov) throw new Error(`Provider "${providerId}" not found`)

    const existingModels = isRecord(prov.models) ? (prov.models as Record<string, unknown>) : {}
    const isRename = Boolean(originalId && originalId !== modelId)
    if (!originalId && modelId in existingModels) {
      throw new Error(`Model "${modelId}" already exists under "${providerId}"`)
    }
    if (isRename && modelId in existingModels) {
      throw new Error(`Target model ID "${modelId}" already exists under "${providerId}"`)
    }

    const modelObj: Record<string, unknown> = {
      name: input.name.trim() || modelId,
    }

    const limit: Record<string, number> = {}
    if (typeof input.contextLimit === "number" && input.contextLimit > 0) {
      limit.context = Math.round(input.contextLimit)
    }
    if (typeof input.outputLimit === "number" && input.outputLimit > 0) {
      limit.output = Math.round(input.outputLimit)
    }
    if (Object.keys(limit).length > 0) modelObj.limit = limit

    if (
      input.modalities &&
      (input.modalities.input.length > 0 || input.modalities.output.length > 0)
    ) {
      modelObj.modalities = {
        input: input.modalities.input,
        output: input.modalities.output,
      }
    }

    if (input.variants && Object.keys(input.variants).length > 0) {
      modelObj.variants = input.variants
    }

    if (input.options && Object.keys(input.options).length > 0) {
      modelObj.options = input.options
    }

    text = applyJsoncPatch(text, [providerKey, providerId, "models", modelId], modelObj)

    if (isRename && originalId) {
      text = applyJsoncPatch(text, [providerKey, providerId, "models", originalId], undefined)
      const oldFull = `${providerId}/${originalId}`
      const newFull = `${providerId}/${modelId}`
      if (asString(root.model) === oldFull) {
        text = applyJsoncPatch(text, ["model"], newFull)
      }
      if (asString(root.small_model) === oldFull) {
        text = applyJsoncPatch(text, ["small_model"], newFull)
      }
    }

    return text
  })
}

export async function deleteModel(providerId: string, modelId: string): Promise<ConfigSnapshot> {
  return editConfigFile((raw, _root, providerKey) => {
    return applyJsoncPatch(raw, [providerKey, providerId, "models", modelId], undefined)
  })
}

export async function batchAddModels(input: BatchAddModelsInput): Promise<ConfigSnapshot> {
  const providerId = input.providerId.trim()
  if (!providerId) throw new Error("Provider ID is required")
  if (!Array.isArray(input.models) || input.models.length === 0) {
    return readConfigSnapshot()
  }

  return editConfigFile((raw, root, providerKey) => {
    let text = raw
    const existingProviders = isRecord(root[providerKey])
      ? (root[providerKey] as Record<string, unknown>)
      : {}
    if (!isRecord(existingProviders[providerId])) {
      throw new Error(`Provider "${providerId}" not found`)
    }

    for (const item of input.models) {
      const id = item.id.trim()
      if (!id) continue
      const modelObj: Record<string, unknown> = {
        name: item.name.trim() || id,
      }
      const limit: Record<string, number> = {}
      if (item.contextLimit > 0) limit.context = Math.round(item.contextLimit)
      if (item.outputLimit > 0) limit.output = Math.round(item.outputLimit)
      if (Object.keys(limit).length > 0) modelObj.limit = limit
      text = applyJsoncPatch(text, [providerKey, providerId, "models", id], modelObj)
    }

    return text
  })
}

async function resolveApiKeyValue(apiKeyExpr: string): Promise<string> {
  const cls = classifyApiKey(apiKeyExpr)
  if (cls.source === "empty") return ""
  if (cls.source === "inline") return apiKeyExpr.trim()
  if (cls.source === "env" && cls.envName) return process.env[cls.envName]?.trim() ?? ""
  if (cls.source === "file" && cls.filePath) {
    const content = await readFile(cls.filePath, "utf8")
    return content.trim()
  }
  return ""
}

function buildModelsUrls(baseURL: string): string[] {
  const clean = baseURL.trim().replace(/\/+$/, "")
  if (!clean) return []
  if (clean.endsWith("/models")) return [clean]
  if (clean.endsWith("/v1")) return [`${clean}/models`]
  return [`${clean}/v1/models`, `${clean}/models`]
}

export async function probeProviderModels(
  providerId: string,
  authMode: "auto" | "bearer" | "x-api-key" = "auto",
  signal?: AbortSignal,
): Promise<ProbeModelsResult> {
  const snapshot = await readConfigSnapshot()
  const provider = snapshot.providers.find((p) => p.id === providerId)
  if (!provider) throw new Error(`Provider "${providerId}" not found`)
  if (!provider.baseURL) throw new Error(`Provider "${providerId}" has no baseURL configured`)

  const secret = await resolveApiKeyValue(provider.apiKey)
  const urls = buildModelsUrls(provider.baseURL)
  if (urls.length === 0) throw new Error(`Invalid baseURL: ${provider.baseURL}`)

  const authStrategies: Array<{ label: string; headers: Record<string, string> }> = []
  if (authMode === "bearer" || authMode === "auto") {
    authStrategies.push({
      label: "Authorization: Bearer",
      headers: secret ? { Authorization: `Bearer ${secret}` } : {},
    })
  }
  if (authMode === "x-api-key" || (authMode === "auto" && secret)) {
    authStrategies.push({
      label: "x-api-key",
      headers: secret ? { "x-api-key": secret, "anthropic-version": "2023-06-01" } : {},
    })
  }

  let lastError = "Failed to fetch models"
  const configuredIds = new Set(provider.models.map((m) => m.id))

  for (const url of urls) {
    for (const strategy of authStrategies) {
      try {
        const res = await fetch(url, {
          method: "GET",
          headers: {
            Accept: "application/json",
            ...provider.headers,
            ...strategy.headers,
          },
          signal,
        })
        if (!res.ok) {
          const errBody = await res.text().catch(() => "")
          lastError = `HTTP ${res.status} (${strategy.label}): ${errBody.slice(0, 180)}`
          continue
        }
        const json = (await res.json()) as unknown
        let list: unknown[] = []
        if (isRecord(json) && Array.isArray(json.data)) {
          list = json.data
        } else if (isRecord(json) && Array.isArray(json.models)) {
          list = json.models
        } else if (Array.isArray(json)) {
          list = json
        } else {
          lastError = `Unexpected JSON response from ${url}`
          continue
        }

        const models = list
          .map((item) => {
            if (typeof item === "string") {
              return { id: item, ownedBy: "", configured: configuredIds.has(item) }
            }
            if (!isRecord(item)) return null
            const id = asString(item.id) || asString(item.name)
            if (!id) return null
            const ownedBy = asString(item.owned_by) || asString(item.provider)
            return { id, ownedBy, configured: configuredIds.has(id) }
          })
          .filter((x): x is { id: string; ownedBy: string; configured: boolean } => x !== null)
          .sort((a, b) => a.id.localeCompare(b.id))

        return { url, authUsed: strategy.label, models }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err)
      }
    }
  }

  throw new Error(lastError)
}

export async function saveSecretFile(name: string, value: string): Promise<ConfigSnapshot> {
  const safeName = validateSafeFileName(name, "secret filename")
  const trimmedValue = value.trim()
  if (!trimmedValue) throw new Error("Secret value cannot be empty")
  const dir = getSecretsDir()
  await mkdir(dir, { recursive: true })
  const target = join(dir, safeName)
  await writeFile(target, trimmedValue, { encoding: "utf8", mode: 0o600 })
  await chmod(target, 0o600)
  return readConfigSnapshot()
}

export async function deleteSecretFile(name: string): Promise<ConfigSnapshot> {
  const safeName = validateSafeFileName(name, "secret filename")
  const snapshot = await readConfigSnapshot()
  const item = snapshot.secrets.find((s) => s.name === safeName)
  if (!item) throw new Error(`Secret file "${safeName}" not found`)
  if (item.usedBy.length > 0) {
    throw new Error(`Secret "${safeName}" is still used by: ${item.usedBy.join(", ")}`)
  }
  await unlink(item.path)
  return readConfigSnapshot()
}

export async function createManualBackup(label?: string): Promise<ConfigSnapshot> {
  const configPath = await resolveConfigPath()
  await createBackupInternal(configPath, label || "manual")
  return readConfigSnapshot()
}

export async function getBackupContent(name: string): Promise<{ name: string; content: string }> {
  const safeName = validateSafeFileName(name, "backup filename")
  const fullPath = join(getBackupsDir(), safeName)
  const raw = await readFile(fullPath, "utf8")
  return { name: safeName, content: maskInlineKeysInPreview(raw) }
}

export async function restoreBackupFile(name: string): Promise<ConfigSnapshot> {
  const safeName = validateSafeFileName(name, "backup filename")
  const backupPath = join(getBackupsDir(), safeName)
  const configPath = await resolveConfigPath()
  const content = await readFile(backupPath, "utf8")
  await createBackupInternal(configPath, "before-restore")
  await writeFile(configPath, content, "utf8")
  return readConfigSnapshot()
}

import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { basename, extname, join, relative } from 'path'
import type { BackendBuildFlavor, BackendBuildMode, Template, TemplatePricing } from '../shared/types'
import { readBackendBuildMode } from './backendBuildMetadata'

export interface ModelEntry {
  name: string
  path: string
  size: number
  folder: string
}

export interface BackendEntry {
  name: string
  displayName: string
  flavor: BackendBuildFlavor
  buildMode: BackendBuildMode | null
  path: string
  hasCommands: boolean
  exe: string | null
}

export function listModelsFromDirectory(modelsDir: string): ModelEntry[] {
  if (!existsSync(modelsDir)) return []

  const exts = ['.gguf', '.bin', '.ggml']
  const results: ModelEntry[] = []
  const scan = (dir: string) => {
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) scan(join(dir, entry.name))
        else if (exts.includes(extname(entry.name).toLowerCase()) && !entry.name.endsWith('.tmp') && !entry.name.toLowerCase().includes('mmproj')) {
          const filePath = join(dir, entry.name)
          const relativeFolder = relative(modelsDir, dir).replace(/\\/g, '/')
          results.push({
            name: entry.name,
            path: filePath,
            size: statSync(filePath).size,
            folder: relativeFolder || 'Root'
          })
        }
      }
    } catch {}
  }

  scan(modelsDir)
  return results
}

export function findBackendExecutable(dir: string, depth = 0): string | null {
  if (depth > 3) return null

  try {
    const files = readdirSync(dir, { withFileTypes: true })
    const names = process.platform === 'win32'
      ? ['llama-server.exe', 'llama-server', 'main.exe', 'main', 'server.exe', 'server']
      : ['llama-server', 'main', 'server']

    for (const file of files) {
      if (!file.isDirectory() && names.includes(file.name.toLowerCase())) return file.name
    }

    for (const file of files) {
      if (file.isDirectory()) {
        const nested = findBackendExecutable(join(dir, file.name), depth + 1)
        if (nested) return join(file.name, nested)
      }
    }
  } catch {}

  return null
}

function getBackendFlavor(name: string): BackendBuildFlavor {
  if (/-vulkan-rpc$/i.test(name)) return 'vulkan-rpc'
  if (/-cuda-rpc$/i.test(name)) return 'cuda-rpc'
  if (/-cpu-rpc$/i.test(name)) return 'cpu-rpc'
  if (/-vulkan$/i.test(name)) return 'vulkan'
  if (/-cpu$/i.test(name)) return 'cpu'
  return 'cuda'
}

function getBackendBaseName(name: string): string {
  return name.replace(/-(vulkan-rpc|cuda-rpc|cpu-rpc|vulkan|cpu)$/i, '')
}

function getBackendDisplayName(basePath: string, fallbackName: string): string {
  const versionFile = join(basePath, 'llama-version.cmake')
  const flavor = getBackendFlavor(fallbackName)
  const fallbackLabel = `${getBackendBaseName(fallbackName)} · ${flavor.toUpperCase()}`

  try {
    if (!existsSync(versionFile)) return fallbackLabel

    const content = readFileSync(versionFile, 'utf-8')
    const match = content.match(/set\(PACKAGE_VERSION\s+"\d+\.\d+\.(\d+)"\)/)
    if (!match) return fallbackLabel

    return `b${match[1]} · ${flavor.toUpperCase()}`
  } catch {
    return fallbackLabel
  }
}

export function parseBuildNumber(value: string): number {
  const match = value.match(/(\d{3,6})/)
  return match ? parseInt(match[1], 10) : 0
}

export function listTemplatesFromDirectory(templatesDir: string): Template[] {
  if (!existsSync(templatesDir)) return []

  return readdirSync(templatesDir)
    .filter((fileName) => fileName.endsWith('.json'))
    .map((fileName) => {
      try {
        const parsed = JSON.parse(readFileSync(join(templatesDir, fileName), 'utf-8')) as Record<string, unknown>
        return normalizeTemplateRecord(parsed, { fileName, idFallback: basename(fileName, '.json') })
      } catch {
        return null
      }
    })
    .filter((template): template is Template => Boolean(template))
}

function normalizeTemplatePricing(value: unknown): TemplatePricing | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  const candidate = value as Record<string, unknown>
  const input = candidate.inputCostPerMillion
  const cache = candidate.cacheCostPerMillion
  const output = candidate.outputCostPerMillion
  if (
    typeof input !== 'number' || !Number.isFinite(input) || input < 0 ||
    typeof cache !== 'number' || !Number.isFinite(cache) || cache < 0 ||
    typeof output !== 'number' || !Number.isFinite(output) || output < 0
  ) {
    return undefined
  }
  return {
    inputCostPerMillion: input,
    cacheCostPerMillion: cache,
    outputCostPerMillion: output
  }
}

export function normalizeTemplateRecord(
  template: Record<string, unknown>,
  options: { fileName?: string; idFallback?: string } = {}
): Template {
  const id = typeof template.id === 'string' && template.id.trim()
    ? template.id.trim()
    : (options.idFallback || Date.now().toString())
  const name = typeof template.name === 'string' && template.name.trim()
    ? template.name.trim()
    : 'Untitled Template'
  const description = typeof template.description === 'string' && template.description.trim()
    ? template.description
    : undefined
  const backendVersion = typeof template.backendVersion === 'string' && template.backendVersion.trim()
    ? template.backendVersion.trim()
    : undefined
  const modelPath = typeof template.modelPath === 'string' && template.modelPath.trim()
    ? template.modelPath.trim()
    : undefined
  const args = template.args && typeof template.args === 'object' && !Array.isArray(template.args)
    ? template.args as Template['args']
    : {}
  const createdAt = typeof template.createdAt === 'string' && template.createdAt.trim()
    ? template.createdAt
    : new Date().toISOString()
  const updatedAt = typeof template.updatedAt === 'string' && template.updatedAt.trim()
    ? template.updatedAt
    : createdAt
  const pricing = normalizeTemplatePricing(template.pricing)

  return {
    id,
    name,
    ...(description ? { description } : {}),
    ...(backendVersion ? { backendVersion } : {}),
    ...(modelPath ? { modelPath } : {}),
    serverPort: typeof template.serverPort === 'number' && Number.isInteger(template.serverPort)
      ? template.serverPort
      : 8080,
    args,
    launchMode: template.launchMode === 'api' ? 'api' : 'chat',
    createdAt,
    updatedAt,
    ...(pricing ? { pricing } : {}),
    ...(options.fileName ? { _file: options.fileName } : {})
  }
}

export function listBackendsFromDirectory(backendDir: string): BackendEntry[] {
  if (!existsSync(backendDir)) return []

  const backends = readdirSync(backendDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const basePath = join(backendDir, entry.name)
      const commandsPath = join(basePath, 'commands.json')
      const exe = findBackendExecutable(basePath)
      const flavor = getBackendFlavor(entry.name)

      return {
        name: entry.name,
        displayName: getBackendDisplayName(basePath, entry.name),
        flavor,
        buildMode: readBackendBuildMode(basePath, flavor),
        path: basePath,
        hasCommands: existsSync(commandsPath),
        exe
      }
    })
    .filter((backend) => backend.exe !== null)

  backends.sort((left, right) => {
    return parseBuildNumber(right.displayName) - parseBuildNumber(left.displayName)
  })

  return backends
}

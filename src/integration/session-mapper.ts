/**
 * Map OpenCode session IDs to claude-mem session IDs
 */

import { Logger } from './utils/logger.js'

export class SessionMapper {
  private mapping: Map<string, number> = new Map()
  private logger: Logger = new Logger('SESSION_MAPPER')

  /**
   * Map OpenCode session ID to claude-mem session ID
   */
  mapOpenCodeToClaudeMem(openCodeSessionId: string, claudeMemSessionId: number): void {
    this.mapping.set(openCodeSessionId, claudeMemSessionId)
    this.logger.debug(`Mapped ${openCodeSessionId} -> ${claudeMemSessionId}`)
  }

  /**
   * Get claude-mem session ID for OpenCode session
   */
  getClaudeMemSessionId(openCodeSessionId: string): number | undefined {
    return this.mapping.get(openCodeSessionId)
  }

  /**
   * Get OpenCode session ID for claude-mem session
   */
  getOpenCodeSessionId(claudeMemSessionId: number): string | undefined {
    for (const [openCodeId, claudeMemId] of this.mapping.entries()) {
      if (claudeMemId === claudeMemSessionId) {
        return openCodeId
      }
    }
    return undefined
  }

  /**
   * Remove session mapping
   */
  unmapSession(openCodeSessionId: string): void {
    this.mapping.delete(openCodeSessionId)
    this.logger.debug(`Unmapped ${openCodeSessionId}`)
  }

  /**
   * Get all mappings
   */
  getAllMappings(): Map<string, number> {
    return new Map(this.mapping)
  }

  /**
   * Check if session is mapped
   */
  hasSession(openCodeSessionId: string): boolean {
    return this.mapping.has(openCodeSessionId)
  }

  /**
   * Get number of mappings
   */
  size(): number {
    return this.mapping.size
  }

  /**
   * Clear all mappings
   */
  clear(): void {
    this.mapping.clear()
    this.logger.debug('Cleared all mappings')
  }
}

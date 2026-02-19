/**
 * Subscribe to OpenCode Bus events and bridge to claude-mem
 * Adapted to use real OpenCode APIs (with fallback for testing)
 */

import { WorkerClient } from './worker-client.js'
import { SessionMapper } from './session-mapper.js'
import { ProjectNameExtractor } from './utils/project-name.js'
import { PrivacyTagStripper } from './utils/privacy.js'
import { Logger } from './utils/logger.js'

const moduleLogger = new Logger('EVENT_LISTENERS')

let Bus: any = null
let Session: any = null
let MessageV2: any = null

try {
  const busModule = await import('@/bus')
  Bus = busModule.Bus
  const sessionModule = await import('@/session')
  Session = sessionModule.Session
  MessageV2 = sessionModule.MessageV2
} catch (error) {
  moduleLogger.debug('OpenCode APIs not available - running in standalone mode')
}

export class EventListeners {
  private workerClient: WorkerClient
  private sessionMapper: SessionMapper
  private projectNameExtractor: ProjectNameExtractor
  private privacyStripper: PrivacyTagStripper
  private logger: Logger
  private promptNumberTracker: Map<string, number> = new Map()
  private usingBusSubscriptions: boolean = false
  private processedToolParts: Set<string> = new Set()

  constructor(workerClient: WorkerClient) {
    this.workerClient = workerClient
    this.sessionMapper = new SessionMapper()
    this.projectNameExtractor = new ProjectNameExtractor()
    this.privacyStripper = new PrivacyTagStripper()
    this.logger = new Logger('EVENT_LISTENERS')
  }

  /**
   * Subscribe to all relevant OpenCode events using real Bus API
   */
  async initialize(): Promise<void> {
    if (!Bus || !Session || !MessageV2) {
      this.logger.debug('OpenCode APIs not available - event listeners will be initialized via manual calls')
      return
    }

    this.logger.debug('Initializing OpenCode event listeners')

    Bus.subscribe(Session.Event.Created, this.handleSessionCreated.bind(this))
    Bus.subscribe(MessageV2.Event.PartUpdated, this.handleMessagePartUpdated.bind(this))
    Bus.subscribe(Session.Event.Updated, this.handleSessionUpdated.bind(this))

    this.usingBusSubscriptions = true

    this.logger.debug('Subscribed to OpenCode Bus events')
  }

  /**
   * Whether listeners are wired directly to OpenCode Bus
   */
  isUsingBusSubscriptions(): boolean {
    return this.usingBusSubscriptions
  }

  /**
   * Handle plugin event payloads when Bus imports are unavailable
   */
  async handleEvent(event: any): Promise<void> {
    const eventType = event?.type

    if (!eventType) {
      return
    }

    if (eventType === 'session.created') {
      await this.handleSessionCreated(event)
      return
    }

    if (eventType === 'message.part.updated') {
      await this.handleMessagePartUpdated(event)
      return
    }

    if (eventType === 'session.updated') {
      await this.handleSessionUpdated(event)
    }
  }

  /**
   * Handle session creation - initialize claude-mem session
   * Uses real Session.Info from OpenCode
   */
  private async handleSessionCreated(event: any): Promise<void> {
    const info = event?.properties?.info ?? event?.info
    if (!info?.id || !info?.directory) {
      return
    }

    const project = this.projectNameExtractor.extract(info.directory)
    const openCodeSessionId = info.id
    const title = info.title || 'New session'

    this.logger.debug(`Session created: ${openCodeSessionId}`)

    try {
      const response = await this.workerClient.initSession({
        contentSessionId: openCodeSessionId,
        project,
        prompt: title
      })

      if (response.skipped) {
        this.logger.debug(`Session marked as private: ${openCodeSessionId}`)
        this.logger.debug(`Reason: ${response.reason}`)
        return
      }

      this.sessionMapper.mapOpenCodeToClaudeMem(
        openCodeSessionId,
        response.sessionDbId
      )

      this.promptNumberTracker.set(openCodeSessionId, response.promptNumber)

      this.logger.debug(`Mapped ${openCodeSessionId} -> ${response.sessionDbId}`)
      this.logger.debug(`Project: ${project}, Prompt #${response.promptNumber}`)
    } catch (error) {
      this.logger.error(`Failed to initialize session ${openCodeSessionId}`, error)
    }
  }

  /**
   * Handle message part updates - capture tool usage
   * Uses real MessageV2.Part from OpenCode
   */
  private async handleMessagePartUpdated(event: any): Promise<void> {
    const part = event?.properties?.part ?? event?.part
    if (!part) {
      return
    }

    let toolName: string | undefined
    let toolArgs: any = {}
    let toolResult: string = ''
    let sessionId: string | undefined
    let cwd: string = process.cwd()

    if (part.type === 'tool_call') {
      toolName = part.name
      toolArgs = part.args
      const toolResultRaw = part.result ?? ''
      toolResult = typeof toolResultRaw === 'string'
        ? toolResultRaw
        : JSON.stringify(toolResultRaw)
      sessionId = part.sessionID || part.sessionId
      cwd = part.cwd || process.cwd()
    } else if (part.type === 'tool') {
      const status = part.state?.status
      if (status !== 'completed' && status !== 'error') {
        return
      }

      const dedupeKey = `${part.id}:${status}`
      if (this.processedToolParts.has(dedupeKey)) {
        return
      }
      this.processedToolParts.add(dedupeKey)
      if (this.processedToolParts.size > 5000) {
        this.processedToolParts.clear()
      }

      toolName = part.tool
      toolArgs = part.state?.input ?? {}
      toolResult = status === 'completed'
        ? String(part.state?.output ?? '')
        : String(part.state?.error ?? '')
      sessionId = part.sessionID || part.sessionId

      const metadataCwd = part.metadata?.cwd
      if (typeof metadataCwd === 'string' && metadataCwd) {
        cwd = metadataCwd
      }
    } else {
      return
    }

    if (!sessionId || !toolName) {
      return
    }

    const claudeMemSessionId = this.sessionMapper.getClaudeMemSessionId(sessionId)
    if (!claudeMemSessionId) {
      this.logger.debug(`No claude-mem session for: ${sessionId}`)
      return
    }

    this.logger.debug(`Tool usage: ${sessionId} - ${toolName}`)

    try {
      const strippedArgs = this.privacyStripper.stripFromJson(toolArgs)
      const strippedResult = this.privacyStripper.stripFromText(toolResult)

      await this.workerClient.addObservation({
        contentSessionId: sessionId,
        tool_name: toolName,
        tool_input: strippedArgs,
        tool_response: strippedResult,
        cwd,
        timestamp: Date.now()
      })

      this.logger.debug(`Added observation: ${claudeMemSessionId} - ${toolName}`)
    } catch (error) {
      this.logger.error('Failed to add observation', error)
    }
  }

  /**
   * Handle session updates - check for completion
   * Uses real Session.Info from OpenCode
   */
  private async handleSessionUpdated(event: any): Promise<void> {
    const info = event?.properties?.info ?? event?.info
    if (!info?.id) {
      return
    }

    if (!info?.time?.archived) {
      return
    }

    const openCodeSessionId = info.id
    this.logger.debug(`Session archived: ${openCodeSessionId}`)

    const claudeMemSessionId = this.sessionMapper.getClaudeMemSessionId(openCodeSessionId)
    if (!claudeMemSessionId) {
      this.logger.debug(`No claude-mem session for: ${openCodeSessionId}`)
      return
    }

    try {
      await this.workerClient.completeSession(claudeMemSessionId)
      this.logger.debug(`Completed session: ${claudeMemSessionId}`)

      this.sessionMapper.unmapSession(openCodeSessionId)
      this.promptNumberTracker.delete(openCodeSessionId)
    } catch (error) {
      this.logger.error('Failed to complete session', error)
    }
  }

  /**
   * Get current prompt number for a session
   */
  getPromptNumber(sessionId: string): number {
    return this.promptNumberTracker.get(sessionId) ?? 1
  }

  /**
   * Increment prompt number for a session
   */
  incrementPromptNumber(sessionId: string): void {
    const current = this.promptNumberTracker.get(sessionId) ?? 1
    this.promptNumberTracker.set(sessionId, current + 1)
  }
}

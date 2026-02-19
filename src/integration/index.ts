/**
 * Main entry point for claude-mem OpenCode integration
 * Initializes worker client, event listeners, and context injection
 */

import { WorkerClient } from './worker-client.js'
import { EventListeners } from './event-listeners.js'
import { ContextInjector } from './context-injector.js'
import { ProjectNameExtractor } from './utils/project-name.js'
import { Logger } from './utils/logger.js'

export class ClaudeMemIntegration {
  private workerClient: WorkerClient
  private eventListeners: EventListeners
  private contextInjector: ContextInjector
  private projectNameExtractor: ProjectNameExtractor
  private logger: Logger
  private initialized: boolean = false
  private memoryAvailable: boolean = false

  constructor(workerUrl: string = 'http://localhost:37777') {
    this.workerClient = new WorkerClient(workerUrl)
    this.eventListeners = new EventListeners(this.workerClient)
    this.contextInjector = new ContextInjector(this.workerClient)
    this.projectNameExtractor = new ProjectNameExtractor()
    this.logger = new Logger('CLAUDE_MEM')
  }

  /**
   * Initialize integration
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      this.logger.debug('Integration already initialized')
      return
    }

    try {
      this.logger.debug('Initializing claude-mem integration')
      this.logger.debug(`Worker port: ${this.workerClient.getPort() || '37777'}`)

      const ready = await this.workerClient.waitForReady(30000)

      if (!ready) {
        throw new Error('Worker service not ready after 30s. Is worker running?')
      }

      this.logger.debug('Worker service is ready')

      await this.eventListeners.initialize()
      
      this.initialized = true
      this.memoryAvailable = true
      this.logger.debug('Integration initialized successfully')
      this.logger.debug(`Project: ${this.projectNameExtractor.getCurrentProject()}`)
    } catch (error) {
      this.logger.error('Initialization failed', error)
      this.logger.warn('Continuing anyway, but expect potential issues')
      this.memoryAvailable = false
    }
  }

  /**
   * Get integration status
   */
  async getStatus(): Promise<{
    initialized: boolean
    workerReady: boolean
    workerUrl: string
    currentProject: string
  }> {
    const workerReady = this.memoryAvailable && 
                        (await this.workerClient.healthCheck())

    return {
      initialized: this.initialized,
      workerReady,
      currentProject: this.projectNameExtractor.getCurrentProject(),
      workerUrl: this.workerClient.getWorkerUrl()
    }
  }

  /**
   * Forward plugin events to listeners when Bus API is unavailable
   */
  async handlePluginEvent(event: any): Promise<void> {
    if (!this.memoryAvailable) {
      return
    }

    if (this.eventListeners.isUsingBusSubscriptions()) {
      return
    }

    await this.eventListeners.handleEvent(event)
  }

  /**
   * Get project context
   */
  async getProjectContext(project?: string): Promise<string | null> {
    if (!this.memoryAvailable) {
      this.logger.warn('Memory features are not available')
      return null
    }

    const projectToUse = project || this.projectNameExtractor.getCurrentProject()
    return this.contextInjector.injectContext(projectToUse)
  }

  /**
   * Search memories
   */
  async searchMemory(query: string, options?: {
    limit?: number
    type?: 'all' | 'code' | 'file' | 'web' | 'bash'
    project?: string
  }): Promise<any> {
    if (!this.memoryAvailable) {
      this.logger.warn('Memory features are not available')
      throw new Error('Memory features not available')
    }

    return this.workerClient.search(query, options)
  }

  /**
   * Shutdown integration
   */
  async shutdown(): Promise<void> {
    this.logger.info('Shutting down integration')
    this.initialized = false
    this.memoryAvailable = false
  }

  /**
   * Get worker client (for advanced usage)
   */
  getWorkerClient(): WorkerClient {
    return this.workerClient
  }

  /**
   * Get event listeners (for advanced usage)
   */
  getEventListeners(): EventListeners {
    return this.eventListeners
  }

  /**
   * Get context injector (for advanced usage)
   */
  getContextInjector(): ContextInjector {
    return this.contextInjector
  }

  /**
   * Check if memory features are available
   */
  isMemoryAvailable(): boolean {
    return this.memoryAvailable
  }
}

// Create singleton instance for convenience
const defaultInstance = new ClaudeMemIntegration()

// Export the class as default, and the singleton as a named export
export default ClaudeMemIntegration
export { defaultInstance }

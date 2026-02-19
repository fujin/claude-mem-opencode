import { ClaudeMemIntegration } from './integration/index.js'
import { Logger } from './integration/utils/logger.js'

export default async function plugin(input: {
  client: any
  project: any
  directory: string
  worktree: string
  serverUrl: URL
  $: any
}) {
  const logger = new Logger('CLAUDE_MEM_OPENCODE')
  logger.debug('Plugin loaded')

  const integration = new ClaudeMemIntegration()

  try {
    await integration.initialize()
    logger.debug('Integration initialized')
  } catch (error) {
    logger.error('Initialization failed', error)
  }

  return {
    event: async ({ event }: { event: any }) => {
      await integration.handlePluginEvent(event)
    }
  }
}

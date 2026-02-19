import { createRequire } from "node:module";
var __require = /* @__PURE__ */ createRequire(import.meta.url);

// src/integration/utils/logger.ts
var LogLevel;
((LogLevel2) => {
  LogLevel2[LogLevel2["DEBUG"] = 0] = "DEBUG";
  LogLevel2[LogLevel2["INFO"] = 1] = "INFO";
  LogLevel2[LogLevel2["WARN"] = 2] = "WARN";
  LogLevel2[LogLevel2["ERROR"] = 3] = "ERROR";
})(LogLevel ||= {});
function parseLogLevel(level) {
  switch (level.toUpperCase()) {
    case "DEBUG":
      return 0 /* DEBUG */;
    case "INFO":
      return 1 /* INFO */;
    case "WARN":
      return 2 /* WARN */;
    case "ERROR":
      return 3 /* ERROR */;
    default:
      return 3 /* ERROR */;
  }
}
function resolveDefaultLogLevel() {
  const configured = process.env.CLAUDE_MEM_OPENCODE_LOG_LEVEL;
  if (configured) {
    return parseLogLevel(configured);
  }
  const debug = process.env.CLAUDE_MEM_OPENCODE_DEBUG;
  if (debug === "1" || debug === "true") {
    return 0 /* DEBUG */;
  }
  return 3 /* ERROR */;
}

class Logger {
  context;
  minLevel;
  constructor(context, minLevel) {
    this.context = context;
    this.minLevel = minLevel ?? resolveDefaultLogLevel();
  }
  shouldLog(level) {
    return level >= this.minLevel;
  }
  debug(message, ...args) {
    if (this.shouldLog(0 /* DEBUG */)) {
      console.log(`[${this.context}] [DEBUG] ${message}`, ...args);
    }
  }
  info(message, ...args) {
    if (this.shouldLog(1 /* INFO */)) {
      console.log(`[${this.context}] [INFO] ${message}`, ...args);
    }
  }
  warn(message, ...args) {
    if (this.shouldLog(2 /* WARN */)) {
      console.warn(`[${this.context}] [WARN] ${message}`, ...args);
    }
  }
  error(message, ...args) {
    if (this.shouldLog(3 /* ERROR */)) {
      console.error(`[${this.context}] [ERROR] ${message}`, ...args);
    }
  }
}

// src/integration/worker-client.ts
class WorkerClient {
  baseUrl;
  timeout = 30000;
  logger = new Logger("WORKER_CLIENT");
  constructor(portOrUrl = 37777) {
    if (typeof portOrUrl === "string") {
      this.baseUrl = portOrUrl;
    } else {
      this.baseUrl = `http://127.0.0.1:${portOrUrl}`;
    }
  }
  getPort() {
    const match = this.baseUrl.match(/:(\d+)$/);
    return match ? parseInt(match[1]) : 37777;
  }
  getWorkerUrl() {
    return this.baseUrl;
  }
  async checkHealth() {
    try {
      const response = await fetch(`${this.baseUrl}/api/health`, {
        signal: AbortSignal.timeout(5000)
      });
      const data = await response.json();
      return data;
    } catch (error) {
      this.logger.debug("Health check failed", error);
      return { status: "error", version: "unknown" };
    }
  }
  async healthCheck() {
    const result = await this.checkHealth();
    return result.status === "ok" || result.status === undefined;
  }
  async waitForReady(timeoutMs = 30000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ready = await this.readinessCheck();
      if (ready)
        return true;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return false;
  }
  async readinessCheck() {
    try {
      const response = await fetch(`${this.baseUrl}/api/readiness`);
      return response.ok;
    } catch {
      return false;
    }
  }
  async initSession(request) {
    const response = await fetch(`${this.baseUrl}/api/sessions/init`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(this.timeout)
    });
    if (!response.ok) {
      throw new Error(`Session init failed: ${response.status} ${response.statusText}`);
    }
    return response.json();
  }
  async addObservation(request) {
    const payload = {
      contentSessionId: request.contentSessionId,
      tool_name: request.tool_name ?? request.toolName,
      tool_input: request.tool_input ?? request.toolInput,
      tool_response: request.tool_response ?? request.toolOutput,
      cwd: request.cwd
    };
    if (!payload.contentSessionId) {
      throw new Error("Observation add failed: missing contentSessionId");
    }
    const response = await fetch(`${this.baseUrl}/api/sessions/observations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(this.timeout)
    });
    if (!response.ok) {
      throw new Error(`Observation add failed: ${response.status} ${response.statusText}`);
    }
  }
  async completeSession(sessionDbId) {
    const response = await fetch(`${this.baseUrl}/sessions/${sessionDbId}/complete`, {
      method: "POST",
      signal: AbortSignal.timeout(this.timeout)
    });
    if (!response.ok) {
      throw new Error(`Session complete failed: ${response.status} ${response.statusText}`);
    }
  }
  async getProjectContext(project) {
    const url = `${this.baseUrl}/api/context/inject?project=${encodeURIComponent(project)}`;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(this.timeout)
    });
    if (!response.ok) {
      throw new Error(`Context fetch failed: ${response.status} ${response.statusText}`);
    }
    return response.text();
  }
  async search(query, options) {
    const params = new URLSearchParams({
      query,
      limit: String(options?.limit ?? 10),
      format: "json"
    });
    if (options?.type && options.type !== "all") {
      params.append("obs_type", options.type);
    }
    if (options?.project)
      params.append("project", options.project);
    const response = await fetch(`${this.baseUrl}/api/search?${params}`, {
      signal: AbortSignal.timeout(this.timeout)
    });
    if (!response.ok) {
      throw new Error(`Search failed: ${response.status} ${response.statusText}`);
    }
    return response.json();
  }
  async searchMemories(params) {
    return this.search(params.query, {
      type: params.type,
      limit: params.limit
    });
  }
  async getObservations(ids) {
    const response = await fetch(`${this.baseUrl}/api/observations/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
      signal: AbortSignal.timeout(this.timeout)
    });
    if (!response.ok) {
      throw new Error(`Get observations failed: ${response.status} ${response.statusText}`);
    }
    return response.json();
  }
  async getTimeline(sessionDbId, observationId, window = 5) {
    const response = await fetch(`${this.baseUrl}/api/timeline?session=${sessionDbId}&observation=${observationId}&window=${window}`, {
      signal: AbortSignal.timeout(this.timeout)
    });
    if (!response.ok) {
      throw new Error(`Timeline fetch failed: ${response.status} ${response.statusText}`);
    }
    return response.json();
  }
}

// src/integration/session-mapper.ts
class SessionMapper {
  mapping = new Map;
  logger = new Logger("SESSION_MAPPER");
  mapOpenCodeToClaudeMem(openCodeSessionId, claudeMemSessionId) {
    this.mapping.set(openCodeSessionId, claudeMemSessionId);
    this.logger.debug(`Mapped ${openCodeSessionId} -> ${claudeMemSessionId}`);
  }
  getClaudeMemSessionId(openCodeSessionId) {
    return this.mapping.get(openCodeSessionId);
  }
  getOpenCodeSessionId(claudeMemSessionId) {
    for (const [openCodeId, claudeMemId] of this.mapping.entries()) {
      if (claudeMemId === claudeMemSessionId) {
        return openCodeId;
      }
    }
    return;
  }
  unmapSession(openCodeSessionId) {
    this.mapping.delete(openCodeSessionId);
    this.logger.debug(`Unmapped ${openCodeSessionId}`);
  }
  getAllMappings() {
    return new Map(this.mapping);
  }
  hasSession(openCodeSessionId) {
    return this.mapping.has(openCodeSessionId);
  }
  size() {
    return this.mapping.size;
  }
  clear() {
    this.mapping.clear();
    this.logger.debug("Cleared all mappings");
  }
}

// src/integration/utils/project-name.ts
import path from "path";

class ProjectNameExtractor {
  extract(directory) {
    const baseName = path.basename(directory);
    if (baseName.startsWith(".")) {
      const parent = path.dirname(directory);
      return path.basename(parent);
    }
    return baseName;
  }
  getCurrentProject() {
    return this.extract(process.cwd());
  }
}

// src/integration/utils/privacy.ts
class PrivacyTagStripper {
  PRIVATE_TAG_REGEX = /<private>[\s\S]*?<\/private>/gi;
  CONTEXT_TAG_REGEX = /<claude-mem-context>[\s\S]*?<\/claude-mem-context>/gi;
  stripFromText(text) {
    if (!text)
      return text;
    return text.replace(this.PRIVATE_TAG_REGEX, "[private content removed]").replace(this.CONTEXT_TAG_REGEX, "[system context removed]");
  }
  stripFromJson(obj) {
    if (typeof obj === "string") {
      return this.stripFromText(obj);
    }
    if (Array.isArray(obj)) {
      return obj.map((item) => this.stripFromJson(item));
    }
    if (obj !== null && typeof obj === "object") {
      const result = {};
      for (const [key, value] of Object.entries(obj)) {
        result[key] = this.stripFromJson(value);
      }
      return result;
    }
    return obj;
  }
  isFullyPrivate(text) {
    const stripped = this.stripFromText(text);
    return stripped.trim().length === 0;
  }
  hasPrivacyTags(text) {
    return this.PRIVATE_TAG_REGEX.test(text) || this.CONTEXT_TAG_REGEX.test(text);
  }
  countPrivacyTags(text) {
    const privateMatches = text.match(this.PRIVATE_TAG_REGEX);
    const contextMatches = text.match(this.CONTEXT_TAG_REGEX);
    return {
      private: privateMatches ? privateMatches.length : 0,
      context: contextMatches ? contextMatches.length : 0
    };
  }
}

// src/integration/event-listeners.ts
var moduleLogger = new Logger("EVENT_LISTENERS");
var Bus = null;
var Session = null;
var MessageV2 = null;
try {
  const busModule = await import("@/bus");
  Bus = busModule.Bus;
  const sessionModule = await import("@/session");
  Session = sessionModule.Session;
  MessageV2 = sessionModule.MessageV2;
} catch (error) {
  moduleLogger.debug("OpenCode APIs not available - running in standalone mode");
}

class EventListeners {
  workerClient;
  sessionMapper;
  projectNameExtractor;
  privacyStripper;
  logger;
  promptNumberTracker = new Map;
  usingBusSubscriptions = false;
  processedToolParts = new Set;
  constructor(workerClient) {
    this.workerClient = workerClient;
    this.sessionMapper = new SessionMapper;
    this.projectNameExtractor = new ProjectNameExtractor;
    this.privacyStripper = new PrivacyTagStripper;
    this.logger = new Logger("EVENT_LISTENERS");
  }
  async initialize() {
    if (!Bus || !Session || !MessageV2) {
      this.logger.debug("OpenCode APIs not available - event listeners will be initialized via manual calls");
      return;
    }
    this.logger.debug("Initializing OpenCode event listeners");
    Bus.subscribe(Session.Event.Created, this.handleSessionCreated.bind(this));
    Bus.subscribe(MessageV2.Event.PartUpdated, this.handleMessagePartUpdated.bind(this));
    Bus.subscribe(Session.Event.Updated, this.handleSessionUpdated.bind(this));
    this.usingBusSubscriptions = true;
    this.logger.debug("Subscribed to OpenCode Bus events");
  }
  isUsingBusSubscriptions() {
    return this.usingBusSubscriptions;
  }
  async handleEvent(event) {
    const eventType = event?.type;
    if (!eventType) {
      return;
    }
    if (eventType === "session.created") {
      await this.handleSessionCreated(event);
      return;
    }
    if (eventType === "message.part.updated") {
      await this.handleMessagePartUpdated(event);
      return;
    }
    if (eventType === "session.updated") {
      await this.handleSessionUpdated(event);
    }
  }
  async handleSessionCreated(event) {
    const info = event?.properties?.info ?? event?.info;
    if (!info?.id || !info?.directory) {
      return;
    }
    const project = this.projectNameExtractor.extract(info.directory);
    const openCodeSessionId = info.id;
    const title = info.title || "New session";
    this.logger.debug(`Session created: ${openCodeSessionId}`);
    try {
      const response = await this.workerClient.initSession({
        contentSessionId: openCodeSessionId,
        project,
        prompt: title
      });
      if (response.skipped) {
        this.logger.debug(`Session marked as private: ${openCodeSessionId}`);
        this.logger.debug(`Reason: ${response.reason}`);
        return;
      }
      this.sessionMapper.mapOpenCodeToClaudeMem(openCodeSessionId, response.sessionDbId);
      this.promptNumberTracker.set(openCodeSessionId, response.promptNumber);
      this.logger.debug(`Mapped ${openCodeSessionId} -> ${response.sessionDbId}`);
      this.logger.debug(`Project: ${project}, Prompt #${response.promptNumber}`);
    } catch (error) {
      this.logger.error(`Failed to initialize session ${openCodeSessionId}`, error);
    }
  }
  async handleMessagePartUpdated(event) {
    const part = event?.properties?.part ?? event?.part;
    if (!part) {
      return;
    }
    let toolName;
    let toolArgs = {};
    let toolResult = "";
    let sessionId;
    let cwd = process.cwd();
    if (part.type === "tool_call") {
      toolName = part.name;
      toolArgs = part.args;
      const toolResultRaw = part.result ?? "";
      toolResult = typeof toolResultRaw === "string" ? toolResultRaw : JSON.stringify(toolResultRaw);
      sessionId = part.sessionID || part.sessionId;
      cwd = part.cwd || process.cwd();
    } else if (part.type === "tool") {
      const status = part.state?.status;
      if (status !== "completed" && status !== "error") {
        return;
      }
      const dedupeKey = `${part.id}:${status}`;
      if (this.processedToolParts.has(dedupeKey)) {
        return;
      }
      this.processedToolParts.add(dedupeKey);
      if (this.processedToolParts.size > 5000) {
        this.processedToolParts.clear();
      }
      toolName = part.tool;
      toolArgs = part.state?.input ?? {};
      toolResult = status === "completed" ? String(part.state?.output ?? "") : String(part.state?.error ?? "");
      sessionId = part.sessionID || part.sessionId;
      const metadataCwd = part.metadata?.cwd;
      if (typeof metadataCwd === "string" && metadataCwd) {
        cwd = metadataCwd;
      }
    } else {
      return;
    }
    if (!sessionId || !toolName) {
      return;
    }
    const claudeMemSessionId = this.sessionMapper.getClaudeMemSessionId(sessionId);
    if (!claudeMemSessionId) {
      this.logger.debug(`No claude-mem session for: ${sessionId}`);
      return;
    }
    this.logger.debug(`Tool usage: ${sessionId} - ${toolName}`);
    try {
      const strippedArgs = this.privacyStripper.stripFromJson(toolArgs);
      const strippedResult = this.privacyStripper.stripFromText(toolResult);
      await this.workerClient.addObservation({
        contentSessionId: sessionId,
        tool_name: toolName,
        tool_input: strippedArgs,
        tool_response: strippedResult,
        cwd,
        timestamp: Date.now()
      });
      this.logger.debug(`Added observation: ${claudeMemSessionId} - ${toolName}`);
    } catch (error) {
      this.logger.error("Failed to add observation", error);
    }
  }
  async handleSessionUpdated(event) {
    const info = event?.properties?.info ?? event?.info;
    if (!info?.id) {
      return;
    }
    if (!info?.time?.archived) {
      return;
    }
    const openCodeSessionId = info.id;
    this.logger.debug(`Session archived: ${openCodeSessionId}`);
    const claudeMemSessionId = this.sessionMapper.getClaudeMemSessionId(openCodeSessionId);
    if (!claudeMemSessionId) {
      this.logger.debug(`No claude-mem session for: ${openCodeSessionId}`);
      return;
    }
    try {
      await this.workerClient.completeSession(claudeMemSessionId);
      this.logger.debug(`Completed session: ${claudeMemSessionId}`);
      this.sessionMapper.unmapSession(openCodeSessionId);
      this.promptNumberTracker.delete(openCodeSessionId);
    } catch (error) {
      this.logger.error("Failed to complete session", error);
    }
  }
  getPromptNumber(sessionId) {
    return this.promptNumberTracker.get(sessionId) ?? 1;
  }
  incrementPromptNumber(sessionId) {
    const current = this.promptNumberTracker.get(sessionId) ?? 1;
    this.promptNumberTracker.set(sessionId, current + 1);
  }
}

// src/integration/context-injector.ts
class ContextInjector {
  workerClient;
  projectNameExtractor;
  logger;
  constructor(workerClient) {
    this.workerClient = workerClient;
    this.projectNameExtractor = new ProjectNameExtractor;
    this.logger = new Logger("CONTEXT_INJECTOR");
  }
  async injectContext(project) {
    try {
      const context = await this.workerClient.getProjectContext(project);
      if (!context || !context.trim()) {
        this.logger.debug(`No memory context available for project: ${project}`);
        return "";
      }
      this.logger.debug(`Injected memory context for project: ${project} (${context.length} chars)`);
      return context;
    } catch (error) {
      this.logger.warn(`Failed to inject memory context for project: ${project}`, error);
      return "";
    }
  }
  async getSystemPromptAddition(project) {
    const context = await this.injectContext(project);
    if (!context)
      return "";
    return `
## Relevant Context from Past Sessions

${context}

---
`;
  }
}

// src/integration/index.ts
class ClaudeMemIntegration {
  workerClient;
  eventListeners;
  contextInjector;
  projectNameExtractor;
  logger;
  initialized = false;
  memoryAvailable = false;
  constructor(workerUrl = "http://localhost:37777") {
    this.workerClient = new WorkerClient(workerUrl);
    this.eventListeners = new EventListeners(this.workerClient);
    this.contextInjector = new ContextInjector(this.workerClient);
    this.projectNameExtractor = new ProjectNameExtractor;
    this.logger = new Logger("CLAUDE_MEM");
  }
  async initialize() {
    if (this.initialized) {
      this.logger.debug("Integration already initialized");
      return;
    }
    try {
      this.logger.debug("Initializing claude-mem integration");
      this.logger.debug(`Worker port: ${this.workerClient.getPort() || "37777"}`);
      const ready = await this.workerClient.waitForReady(30000);
      if (!ready) {
        throw new Error("Worker service not ready after 30s. Is worker running?");
      }
      this.logger.debug("Worker service is ready");
      await this.eventListeners.initialize();
      this.initialized = true;
      this.memoryAvailable = true;
      this.logger.debug("Integration initialized successfully");
      this.logger.debug(`Project: ${this.projectNameExtractor.getCurrentProject()}`);
    } catch (error) {
      this.logger.error("Initialization failed", error);
      this.logger.warn("Continuing anyway, but expect potential issues");
      this.memoryAvailable = false;
    }
  }
  async getStatus() {
    const workerReady = this.memoryAvailable && await this.workerClient.healthCheck();
    return {
      initialized: this.initialized,
      workerReady,
      currentProject: this.projectNameExtractor.getCurrentProject(),
      workerUrl: this.workerClient.getWorkerUrl()
    };
  }
  async handlePluginEvent(event) {
    if (!this.memoryAvailable) {
      return;
    }
    if (this.eventListeners.isUsingBusSubscriptions()) {
      return;
    }
    await this.eventListeners.handleEvent(event);
  }
  async getProjectContext(project) {
    if (!this.memoryAvailable) {
      this.logger.warn("Memory features are not available");
      return null;
    }
    const projectToUse = project || this.projectNameExtractor.getCurrentProject();
    return this.contextInjector.injectContext(projectToUse);
  }
  async searchMemory(query, options) {
    if (!this.memoryAvailable) {
      this.logger.warn("Memory features are not available");
      throw new Error("Memory features not available");
    }
    return this.workerClient.search(query, options);
  }
  async shutdown() {
    this.logger.info("Shutting down integration");
    this.initialized = false;
    this.memoryAvailable = false;
  }
  getWorkerClient() {
    return this.workerClient;
  }
  getEventListeners() {
    return this.eventListeners;
  }
  getContextInjector() {
    return this.contextInjector;
  }
  isMemoryAvailable() {
    return this.memoryAvailable;
  }
}
var defaultInstance = new ClaudeMemIntegration;
var integration_default = ClaudeMemIntegration;
export {
  defaultInstance,
  integration_default as default,
  WorkerClient,
  SessionMapper,
  ProjectNameExtractor,
  PrivacyTagStripper,
  Logger,
  LogLevel,
  EventListeners,
  ContextInjector,
  ClaudeMemIntegration
};

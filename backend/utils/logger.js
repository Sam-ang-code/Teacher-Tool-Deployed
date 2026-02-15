import pino from "pino";

const logger = pino({
    level: process.env.LOG_LEVEL || "info",
    // Cloud Run captures stdout/stderr → Cloud Logging parses JSON automatically
    ...(process.env.NODE_ENV === "production"
        ? {
            // Structured JSON for Cloud Logging
            formatters: {
                level(label) {
                    // Cloud Logging severity mapping
                    const severityMap = {
                        trace: "DEBUG",
                        debug: "DEBUG",
                        info: "INFO",
                        warn: "WARNING",
                        error: "ERROR",
                        fatal: "CRITICAL",
                    };
                    return { severity: severityMap[label] || "DEFAULT", level: label };
                },
            },
            // Use Cloud Logging's timestamp format
            timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
        }
        : {
            // Pretty print for local development
            transport: {
                target: "pino/file",
                options: { destination: 1 }, // stdout
            },
        }),
});

/**
 * Log a security event (failed login, unauthorized access, etc.)
 * These are always logged at 'warn' level for easy filtering.
 */
export function securityEvent(event, details = {}) {
    logger.warn({ securityEvent: event, ...details }, `SECURITY: ${event}`);
}

export default logger;

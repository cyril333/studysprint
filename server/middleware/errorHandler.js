// ============================================================
// StudySprint - Global Error & Not Found Handlers
// ============================================================

/**
 * Custom operational HTTP error class for predictable JSON error responses.
 */
class AppError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/**
 * Handles unknown /api/* routes with consistent JSON 404 response.
 */
function apiNotFoundHandler(req, res) {
  res.status(404).json({
    status: 404,
    error: 'Not Found',
    message: `API endpoint ${req.method} ${req.originalUrl} does not exist.`,
    timestamp: new Date().toISOString()
  });
}

/**
 * Global Express error-handling middleware (@RestControllerAdvice equivalent).
 * Ensures consistent JSON error payloads and prevents stack trace leaks.
 */
function globalErrorHandler(err, req, res, next) {
  // Handle malformed JSON request bodies
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      status: 400,
      error: 'Bad Request',
      message: 'Malformed JSON payload.',
      timestamp: new Date().toISOString()
    });
  }

  // Handle Multer upload errors (e.g., file too large)
  if (err && err.name === 'MulterError') {
    const msg = err.code === 'LIMIT_FILE_SIZE'
      ? 'Uploaded file exceeds the 15MB size limit.'
      : `File upload error: ${err.message}`;
    return res.status(400).json({
      status: 400,
      error: 'Bad Request',
      message: msg,
      timestamp: new Date().toISOString()
    });
  }

  // Handle SQLite constraint errors
  if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return res.status(409).json({
      status: 409,
      error: 'Conflict',
      message: 'A record with this unique value already exists.',
      timestamp: new Date().toISOString()
    });
  }

  const status = err.status || err.statusCode || 500;
  const errorNames = {
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    409: 'Conflict',
    429: 'Too Many Requests',
    500: 'Internal Server Error'
  };

  // Log full error internally on backend, never expose stack to client
  if (status >= 500) {
    console.error(`[API Error ${status}] ${req.method} ${req.originalUrl}:`, err.message);
  }

  const payload = {
    status,
    error: errorNames[status] || 'Error',
    message: status >= 500 ? 'An unexpected server error occurred. Please try again later.' : err.message,
    timestamp: new Date().toISOString()
  };

  if (err.details) {
    payload.details = err.details;
  }

  res.status(status).json(payload);
}

module.exports = { AppError, apiNotFoundHandler, globalErrorHandler };

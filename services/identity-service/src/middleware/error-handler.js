import { ZodError } from 'zod';

export function notFound(req, _res, next) {
  const error = new Error(`Route not found: ${req.method} ${req.path}`);
  error.status = 404;
  error.code = 'NOT_FOUND';
  next(error);
}

export function errorHandler(config) {
  return (error, req, res, _next) => {
    const validation = error instanceof ZodError;
    const isJsonSyntax = error instanceof SyntaxError && error.type === 'entity.parse.failed';
    const isPayloadTooLarge = error?.type === 'entity.too.large';

    let status = validation ? 400 : (error.status || 500);
    let code = validation ? 'VALIDATION_ERROR' : (error.code || 'INTERNAL_ERROR');
    let message = validation
      ? 'Dữ liệu đầu vào không hợp lệ'
      : (status === 500 ? 'Lỗi máy chủ nội bộ' : error.message);

    if (isJsonSyntax) {
      status = 400;
      code = 'INVALID_JSON';
      message = 'Nội dung JSON không hợp lệ';
    } else if (isPayloadTooLarge) {
      status = 413;
      code = 'PAYLOAD_TOO_LARGE';
      message = 'Dữ liệu gửi lên vượt quá giới hạn cho phép';
    }

    const body = {
      error: {
        code,
        message
      },
      request_id: req.requestId
    };
    if (validation) {
      body.error.details = error.issues.map(({ path, message: issueMessage }) => ({
        path: path.join('.'),
        message: issueMessage
      }));
    } else if (error.details && status < 500) {
      body.error.details = error.details;
    }

    if (status >= 500) {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        service: config.serviceName,
        request_id: req.requestId,
        level: 'error',
        code,
        message: error.message,
        ...(config.nodeEnv === 'production' ? {} : { stack: error.stack })
      }));
    }
    res.status(status).json(body);
  };
}

import { RequestWithContext } from '../decorators/tenant-context.decorator';
import { RequestClientMeta } from '../../modules/auth/services/auth.service';

export function extractRequestClientMeta(req: RequestWithContext): RequestClientMeta {
  return {
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
    requestId: req.correlationId,
  };
}

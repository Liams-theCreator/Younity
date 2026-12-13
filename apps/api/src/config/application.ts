import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
} from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Environment } from './environment.js';
import type { Request, Response, NextFunction } from 'express';
import { httpRequests, httpRequestDuration } from '../monitoring/http-metrics.js';

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
}

export function configureApplication(
  app: INestApplication,
  environment: Environment,
): void {
  app.setGlobalPrefix('api');

  app.use((req: Request, res: Response, next: NextFunction) => {
    const path = req.path.toLowerCase().replace(/\/$/, '');
    if ((path === '/api' || path.startsWith('/api/')) &&
      path !== '/api/metrics' &&
      path !== '/api/health') {
      const stopTimer = httpRequestDuration.startTimer();
      res.once('finish', () => {
        const status = { status_code: String(res.statusCode) };
        httpRequests.inc(status);
        stopTimer(status);
      });
    }

    next();
  });

  // Only Caddy is publicly exposed; trust its single proxy hop for client IPs.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  app.enableCors({
    origin: environment.corsOrigins,
    exposedHeaders: ['X-Session-Remaining', 'X-Session-Extensions'],
    credentials: true,
  });

  // Handle JSON parse failures before Express errors reach Nest's exception mapper.
  (app as NestExpressApplication).useBodyParser('json');
  app.use((error: unknown, _req: Request, _res: Response, next: NextFunction) => {
    if (error instanceof SyntaxError && 'type' in error && error.type === 'entity.parse.failed') {
      next(new BadRequestException('Malformed JSON'));
      return;
    }
    next(error);
  });

  app.useGlobalPipes(createValidationPipe());

  const config = new DocumentBuilder()
    .setTitle('Younity API')
    .setDescription('Campus events and opportunities API')
    .setVersion('0.1.0')
    .addCookieAuth('access_token')
    .addApiKey({
      type: 'apiKey', in: 'header', name: 'X-API-Key',
      description: 'From apps/api, issue with `npm run draft-key -- issue <organizer-uuid>`. Send the returned secret in this header. Revoke by ID with `npm run draft-key -- revoke <key-uuid>`.',
    }, 'draftKey')
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('api/docs', app, document);
}

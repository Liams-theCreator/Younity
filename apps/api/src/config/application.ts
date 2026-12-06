import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
} from '@nestjs/swagger';
import type { Environment } from './environment.js';
import { countRequest } from '../monitoring/metrics.controller.js';
import { Request, Response, NextFunction } from 'express';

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
    if (req.path.startsWith('/api/') &&
      req.path !== '/api/metrics' &&
      req.path !== '/api/health') {
      res.once('finish', countRequest);
    }

    next();
  });

  // Only Caddy is publicly exposed; trust its single proxy hop for client IPs.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  app.enableCors({
    origin: environment.corsOrigins,
    credentials: true,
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

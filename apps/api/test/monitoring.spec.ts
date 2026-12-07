import { Controller, Get, InternalServerErrorException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApplication } from '../src/config/application.js';
import { MetricsController } from '../src/monitoring/metrics.controller.js';
import { metricsRegistry } from '../src/monitoring/http-metrics.js';

@Controller()
class TestController {
  @Get()
  ok() {
    return 'ok';
  }

  @Get('health')
  health() {
    return 'ok';
  }

  @Get('test-failure')
  fail() {
    throw new InternalServerErrorException();
  }
}

describe('API metrics', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [TestController, MetricsController],
    }).compile();
    app = module.createNestApplication();
    configureApplication(app, {
      nodeEnv: 'test',
      port: 3000,
      databaseUrl: '',
      corsOrigins: [],
    });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    metricsRegistry.resetMetrics();
  });

  it('records the final status and duration for each completed API request', async () => {
    const server = request(app.getHttpServer());
    await server.get('/api').expect(200);
    await server.get('/api/missing?example=private').expect(404);
    await server.get('/api/test-failure').expect(500);
    await server.get('/api/health/').expect(200);
    await server.get('/api/metrics/').expect(200);
    const { text } = await server.get('/api/metrics').expect(200);

    for (const status of [200, 404, 500]) {
      expect(text).toContain(`younity_http_requests_total{status_code="${status}"} 1\n`);
      expect(text).toContain(`younity_http_request_duration_seconds_count{status_code="${status}"} 1\n`);
    }
    expect(text).not.toMatch(/private|test-failure/);
  });
});

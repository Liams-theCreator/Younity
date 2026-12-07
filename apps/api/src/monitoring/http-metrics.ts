import { Counter, Histogram, Registry } from 'prom-client';

export const metricsRegistry = new Registry();

export const httpRequests = new Counter({
  name: 'younity_http_requests_total',
  help: 'Number of completed Younity API requests by HTTP status code',
  labelNames: ['status_code'],
  registers: [metricsRegistry],
});

export const httpRequestDuration = new Histogram({
  name: 'younity_http_request_duration_seconds',
  help: 'Duration of completed Younity API requests in seconds',
  labelNames: ['status_code'],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [metricsRegistry],
});

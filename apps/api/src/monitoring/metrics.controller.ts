import { Controller, Get, Header } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

let requestCount = 0;

export function countRequest() {
  requestCount += 1;
}

@ApiExcludeController()
@Controller('metrics')
export class MetricsController {
  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  getMetrics() {
    return `# TYPE younity_http_requests_total counter\nyounity_http_requests_total ${requestCount}\n`;
  }
}

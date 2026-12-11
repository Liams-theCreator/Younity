import { Catch, HttpStatus, UnauthorizedException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';

@Catch(UnauthorizedException)
export class SessionProbeFilter implements ExceptionFilter<UnauthorizedException> {
  catch(_exception: UnauthorizedException, host: ArgumentsHost): void {
    host.switchToHttp().getResponse<Response>()
      .setHeader('Cache-Control', 'no-store')
      .status(HttpStatus.NO_CONTENT)
      .end();
  }
}

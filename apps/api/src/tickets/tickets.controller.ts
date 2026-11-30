import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Body,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProduces,
  ApiProperty,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { TicketsService } from './tickets.service.js';

export class CheckInDto {
  @ApiProperty({ description: 'Ticket credential read from the admission QR.' })
  @IsString()
  @Length(1, 256)
  ticketToken!: string;
}

class AttendanceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  bookingId!: string;

  @ApiProperty({ format: 'uuid' })
  eventId!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  checkedInAt!: string;
}

class CheckInResultDto {
  @ApiProperty({ enum: ['CHECKED_IN', 'ALREADY_CHECKED_IN'] })
  result!: string;

  @ApiProperty({ type: AttendanceDto })
  attendance!: AttendanceDto;
}

@ApiTags('Tickets and check-in')
@ApiCookieAuth()
@ApiBadRequestResponse({ description: 'Invalid request or ticket.' })
@ApiUnauthorizedResponse({ description: 'Missing or expired session.' })
@ApiForbiddenResponse({ description: 'Account cannot access this operation.' })
@ApiNotFoundResponse({
  description: 'Resource missing or outside the account’s ownership.',
})
@ApiConflictResponse({ description: 'Booking or event is ineligible.' })
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get('student/bookings/:bookingId/ticket')
  @Roles('STUDENT')
  @Header('Cache-Control', 'private, no-store')
  @Header('Access-Control-Expose-Headers', 'Content-Disposition')
  @ApiProduces('application/pdf')
  @ApiOkResponse({
    schema: { type: 'string', format: 'binary' },
    headers: {
      'Content-Disposition': { schema: { type: 'string' } },
      'Cache-Control': {
        schema: { type: 'string', example: 'private, no-store' },
      },
    },
  })
  async download(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ) {
    const pdf = await this.tickets.download(user, bookingId);
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `attachment; filename="younity-ticket-${bookingId}.pdf"`,
    });
  }

  @Post('organizer/events/:eventId/check-ins')
  @Roles('ORGANIZER')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: CheckInResultDto })
  checkIn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() body: CheckInDto,
  ) {
    return this.tickets.checkIn(user.id, eventId, body.ticketToken);
  }
}

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type.js';
import { UserRole } from '../generated/prisma/enums.js';
import { RemoveEventDto } from './dto/remove-event.dto.js';
import { AdminEventModerationService } from './admin-event-moderation.service.js';

@ApiTags('Admin event moderation')
@ApiCookieAuth()
@ApiUnauthorizedResponse({
  description: 'A valid admin session cookie is required.',
})
@ApiForbiddenResponse({
  description: 'An active, email-verified ADMIN account is required.',
})
@Controller('admin/events')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminEventModerationController {
  constructor(private readonly moderation: AdminEventModerationService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'List events for administrator moderation' })
  @ApiOkResponse({
    description:
      'Array of event summary records; removed events have status REMOVED.',
  })
  list() {
    return this.moderation.list();
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read one event and whether it can be removed' })
  @ApiNotFoundResponse({ description: 'Event not found.' })
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.moderation.detail(id);
  }

  @Post(':id/removal')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Remove an event and notify its organizer',
    description:
      'Requires a nonblank reason of at most 1000 characters. Persists the removal timestamp, actor, and reason before attempting email. The response includes emailDelivery SENT or FAILED; an email failure does not undo removal.',
  })
  @ApiOkResponse({
    description: 'Updated event detail and organizer email delivery status.',
  })
  @ApiBadRequestResponse({
    description: 'Invalid event UUID or removal reason.',
  })
  @ApiNotFoundResponse({ description: 'Event not found.' })
  @ApiConflictResponse({ description: 'Event has already been removed.' })
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: RemoveEventDto,
  ) {
    return this.moderation.remove(id, admin.id, dto.reason);
  }
}

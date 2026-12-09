import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { CreateOrganizerEventDto } from '../organizer-events/dto/create-organizer-event.dto.js';
import { OrganizerEventsService } from '../organizer-events/organizer-events.service.js';
import {
  ApiKeyGuard,
  DraftOrganizer,
  DRAFT_KEY_LIMIT,
} from './api-key.guard.js';

const input = {
  title: 'Campus open day',
  description: 'Meet the organizers',
  format: 'IN_PERSON',
  startDate: '2030-03-09T10:00:00.000Z',
  endDate: '2030-03-09T11:00:00.000Z',
  registrationMode: 'EXTERNAL',
  location: 'Main hall',
};
const summary = {
  id: 'd6737460-f579-4662-a665-c6bd1ef7bf62',
  title: input.title,
  startDate: input.startDate,
  updatedAt: '2030-02-01T12:00:00.000Z',
  format: input.format,
  location: input.location,
  imageUrl: null,
};
const draft = {
  ...input,
  ...summary,
  status: 'DRAFT',
  categoryIds: [],
  createdAt: summary.updatedAt,
  organizationId: '9d72638d-fa18-43af-bdbe-5a854c3cb2d8',
  createdById: 'f2ced638-5a3c-4338-9dd4-e17dc10468d1',
  registrationDeadline: null,
  externalRegistrationUrl: null,
  capacity: null,
  onlineUrl: null,
  removedAt: null,
  removedById: null,
  removalReason: null,
};
const draftBody = {
  schema: { $ref: getSchemaPath(CreateOrganizerEventDto) },
  examples: { draft: { summary: 'Editable draft fields', value: input } },
};
const draftId = {
  name: 'id',
  schema: { type: 'string', format: 'uuid', example: summary.id },
};
const notFound = {
  description: 'No accessible event with this ID in the requested scope.',
  example: { statusCode: 404, error: 'Not Found', message: 'Event not found' },
};
const invalidBody = {
  description:
    'Invalid editable fields, dates or categories. Server-managed fields are rejected.',
  example: {
    statusCode: 400,
    error: 'Bad Request',
    message: ['property status should not exist'],
  },
};

@ApiTags('Public event drafts')
@ApiExtraModels(CreateOrganizerEventDto)
@ApiSecurity('draftKey')
@ApiUnauthorizedResponse({
  description: 'Missing, invalid or revoked X-API-Key.',
  example: {
    statusCode: 401,
    error: 'Unauthorized',
    message: 'Invalid API key',
  },
})
@ApiForbiddenResponse({
  description:
    'The key owner must be active, email verified and own one approved organization.',
  example: {
    statusCode: 403,
    error: 'Forbidden',
    message: 'Organizer access required',
  },
})
@ApiTooManyRequestsResponse({
  description: `A verified key can make ${DRAFT_KEY_LIMIT} requests across these routes in a 60-second window starting with its first request. Retry after 60 seconds.`,
  example: { statusCode: 429, message: 'Draft API rate limit exceeded' },
  headers: {
    'Retry-After': {
      schema: { type: 'integer', example: 60 },
      description: 'Seconds to wait.',
    },
  },
})
@Controller('v1/event-drafts')
@UseGuards(ApiKeyGuard)
export class EventDraftsController {
  constructor(private readonly events: OrganizerEventsService) {}

  @Get()
  @ApiOperation({
    summary: 'List your drafts, most recently updated first',
    description:
      "Send your issued key over HTTPS.\n\n```sh\ncurl 'https://localhost:8443/api/v1/event-drafts' -H 'X-API-Key: <YOUR_API_KEY>'\n```",
  })
  @ApiOkResponse({
    description: 'Dashboard draft summaries.',
    example: { drafts: [summary] },
  })
  list(@DraftOrganizer() owner: string) {
    return this.events.listDrafts(owner);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read an owned draft' })
  @ApiParam(draftId)
  @ApiOkResponse({
    description: 'Stored draft and category IDs.',
    example: draft,
  })
  @ApiBadRequestResponse({ description: 'Invalid draft UUID.' })
  @ApiNotFoundResponse(notFound)
  read(
    @DraftOrganizer() owner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.events.findDraft(owner, id);
  }

  @Post()
  @ApiOperation({
    summary: 'Create a draft for review in the organizer dashboard',
    description: 'Online and external registration links may be omitted or left blank. Add applicable links before publishing from the organizer dashboard.',
  })
  @ApiBody(draftBody)
  @ApiCreatedResponse({ description: 'Persisted draft.', example: draft })
  @ApiBadRequestResponse(invalidBody)
  create(
    @DraftOrganizer() owner: string,
    @Body() body: CreateOrganizerEventDto,
  ) {
    return this.events.create(owner, body);
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Replace all editable draft fields',
    description:
      'Supply all required creation fields. Omitted nullable fields become null. Omitted categoryIds clears all category links.',
  })
  @ApiParam(draftId)
  @ApiBody(draftBody)
  @ApiOkResponse({ description: 'Complete replacement draft.', example: draft })
  @ApiBadRequestResponse({
    description: invalidBody.description + ' The ID must be a UUID.',
  })
  @ApiNotFoundResponse(notFound)
  @ApiConflictResponse({
    description:
      'The event changed during replacement. Reload before retrying.',
  })
  replace(
    @DraftOrganizer() owner: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateOrganizerEventDto,
  ) {
    return this.events.replaceDraft(owner, id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an owned draft and its category links' })
  @ApiParam(draftId)
  @ApiNoContentResponse({ description: 'Draft deleted. Empty response body.' })
  @ApiBadRequestResponse({ description: 'Invalid draft UUID.' })
  @ApiNotFoundResponse(notFound)
  @ApiConflictResponse({ description: 'Only drafts can be deleted.' })
  delete(
    @DraftOrganizer() owner: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.events.deleteDraft(owner, id);
  }
}

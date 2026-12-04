import { Module } from '@nestjs/common';
import { OrganizerEventsModule } from '../organizer-events/organizer-events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { EventDraftsController } from './event-drafts.controller.js';

@Module({
  imports: [PrismaModule, OrganizerEventsModule],
  controllers: [EventDraftsController],
  providers: [ApiKeyGuard],
})
export class PublicApiModule {}

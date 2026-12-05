import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrganizerDraftKeysController } from './organizer-draft-keys.controller.js';
import { OrganizerEventsModule } from '../organizer-events/organizer-events.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { EventDraftsController } from './event-drafts.controller.js';

@Module({
  imports: [AuthModule, PrismaModule, OrganizerEventsModule],
  controllers: [OrganizerDraftKeysController, EventDraftsController],
  providers: [ApiKeyGuard],
})
export class PublicApiModule {}

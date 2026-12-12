import { NotificationsModule } from '../notifications/notifications.module.js';
import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { PrismaModule } from '../prisma/prisma.module.js';
import { StudentSocialController } from './student-social.controller.js';
import { StudentSocialService } from './student-social.service.js';
import { StudentPresenceService } from './student-presence.service.js';
import { StudentPreferencesController } from './student-preferences.controller.js';
import { StudentPreferencesService } from './student-preferences.service.js';
import { StudentProfileController } from './student-profile.controller.js';
import { StudentProfileService } from './student-profile.service.js';

@Module({
  imports: [
    PrismaModule,
    NotificationsModule,
    PassportModule.register({
      defaultStrategy: 'jwt',
      session: false,
    }),
  ],
  controllers: [StudentPreferencesController, StudentProfileController, StudentSocialController],
  providers: [StudentPreferencesService, StudentProfileService, StudentSocialService, StudentPresenceService],
})
export class StudentModule {}

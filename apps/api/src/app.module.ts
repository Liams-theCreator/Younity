import { AdminApplicationsModule } from './admin-applications/admin-applications.module.js';
import { AdminEventModerationModule } from './admin-event-moderation/admin-event-moderation.module.js';
import { EventImagesModule } from './event-images/event-images.module.js';
import { OrganizerDashboardModule } from './organizer-dashboard/organizer-dashboard.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HealthController } from './health.controller.js';
import { CategoriesController } from './categories.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { validateEnvironment } from './config/environment.js';
import { AuthModule } from './auth/auth.module.js';
import { StudentModule } from './student/student.module.js';
import { OrganizerApplicationsModule } from './organizer-applications/organizer-applications.module.js';
import { AdminModule } from './admin/admin.module.js';
import { EventsModule } from './events/events.module.js';
import { OrganizerEventsModule } from './organizer-events/organizer-events.module.js';
import { PublicApiModule } from './public-api/public-api.module.js';
import { TicketsModule } from './tickets/tickets.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { MetricsController } from './monitoring/metrics.controller.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';

@Module({
  imports: [
    AdminApplicationsModule,
    AdminEventModerationModule,
    EventImagesModule,
    OrganizerDashboardModule,
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnvironment,
    }),
    PrismaModule,
    AuthModule,
    StudentModule,
    OrganizerApplicationsModule,
    AdminModule,
    OrganizerEventsModule,
    PublicApiModule,
    EventsModule,
    BookingsModule,
    TicketsModule,
    NotificationsModule,
    RealtimeModule,
  ],
  controllers: [
    AppController,
    HealthController,
    CategoriesController,
    MetricsController,
  ],
  providers: [
    AppService,
  ],
})
export class AppModule { }

import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { Module } from '@nestjs/common';
import { EventImagesController } from './event-images.controller.js';
import { EventImagesService } from './event-images.service.js';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [EventImagesController],
  providers: [EventImagesService],
  exports: [EventImagesService],
})
export class EventImagesModule {}

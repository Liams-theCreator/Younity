import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { NotificationDelivery } from './notifications.types.js';

type DeliveryListener = (delivery: NotificationDelivery) => void;

@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);

  private readonly emitter = new EventEmitter();

  publish(deliveries: readonly NotificationDelivery[]): void {
    for (const delivery of deliveries) {
      this.emitter.emit('notification.created', delivery);
    }
  }

  subscribe(listener: DeliveryListener): () => void {
    const handler = (delivery: NotificationDelivery) => {
      try {
        listener(delivery);
      } catch (error) {
        this.logger.error(
          'Notification delivery failed',
          error instanceof Error ? error.stack : String(error),
        );
      }
    };

    this.emitter.on('notification.created', handler);

    return () => {
      this.emitter.off('notification.created', handler);
    };
  }
}

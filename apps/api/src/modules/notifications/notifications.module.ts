import { Global, Module } from '@nestjs/common';
import { NotificationJobs } from './notification-jobs.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

/** Global, like the activity log: any module may send a notification. */
@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationJobs],
  exports: [NotificationsService, NotificationJobs],
})
export class NotificationsModule {}

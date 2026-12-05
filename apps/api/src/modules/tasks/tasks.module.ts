import { Module } from '@nestjs/common';
import { TasksController } from './tasks.controller.js';
import { TaskDetailsService } from './task-details.service.js';
import { TasksService } from './tasks.service.js';

@Module({
  controllers: [TasksController],
  providers: [TasksService, TaskDetailsService],
  exports: [TasksService],
})
export class TasksModule {}

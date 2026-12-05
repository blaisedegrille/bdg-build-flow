import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  ActivityLogEntry,
  ItemResponse,
  ListResponse,
  Note,
  PhaseTemplate,
  Project,
  ProjectMember,
  ProjectPhase,
  ProjectStatusChange,
  ProjectSummary,
} from '@buildflow/contracts';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';
import {
  AuthenticatedOnly,
  CurrentAuthUser,
  RequirePermissions,
} from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectAccessPolicy } from '../access-control/project-access.policy.js';
import { ActivityLogService } from '../activity-log/activity-log.service.js';
import { CreateNoteDto, NotesService, UpdateNoteDto } from '../notes/notes.service.js';
import {
  AddProjectMemberDto,
  ChangeProjectStatusDto,
  CreatePhaseDto,
  CreateProjectDto,
  ProjectQueryDto,
  ReorderPhasesDto,
  UpdatePhaseDto,
  UpdateProjectDto,
} from './projects.dto.js';
import { ProjectsService } from './projects.service.js';

const all = <T>(data: T[]): ListResponse<T> => ({
  data,
  meta: { page: 1, pageSize: data.length, total: data.length },
});

/**
 * Projects. The route permission is the first gate; ProjectAccessPolicy then limits
 * `assigned`-scope users to their own projects.
 */
@ApiTags('projects')
@ApiBearerAuth()
@Controller()
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly access: ProjectAccessPolicy,
    private readonly notes: NotesService,
    private readonly activity: ActivityLogService,
  ) {}

  @Get('projects')
  @RequirePermissions('projects.read')
  list(
    @Query() query: ProjectQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<ProjectSummary>> {
    return this.projects.list(user, query);
  }

  @Get('projects/:id')
  @RequirePermissions('projects.read')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Project>> {
    return { data: await this.projects.get(user, id) };
  }

  @Post('projects')
  @RequirePermissions('projects.create')
  async create(@Body() body: CreateProjectDto): Promise<ItemResponse<Project>> {
    // The creator gets the project back even if their scope would not list it.
    return { data: await this.projects.create(body) };
  }

  @Patch('projects/:id')
  @RequirePermissions('projects.update')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateProjectDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Project>> {
    return { data: await this.projects.update(user, id, body) };
  }

  @Post('projects/:id/status')
  @RequirePermissions('projects.update')
  @HttpCode(HttpStatus.OK)
  async changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChangeProjectStatusDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Project>> {
    return { data: await this.projects.changeStatus(user, id, body) };
  }

  @Get('projects/:id/status-history')
  @RequirePermissions('projects.read')
  async statusHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<ProjectStatusChange>> {
    return all(await this.projects.statusHistory(user, id));
  }

  @Delete('projects/:id')
  @RequirePermissions('projects.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<void> {
    await this.projects.remove(user, id);
  }

  // ---------------------------------------------------------------- members

  @Post('projects/:id/members')
  @RequirePermissions('projects.update')
  async addMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddProjectMemberDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<ProjectMember>> {
    return all(await this.projects.addMember(user, id, body));
  }

  @Delete('projects/:id/members/:employeeId')
  @RequirePermissions('projects.update')
  async removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('employeeId', ParseUUIDPipe) employeeId: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<ProjectMember>> {
    return all(await this.projects.removeMember(user, id, employeeId));
  }

  // ---------------------------------------------------------------- phases

  @Get('phase-templates')
  @AuthenticatedOnly()
  async phaseTemplates(): Promise<ListResponse<PhaseTemplate>> {
    return all(await this.projects.phaseTemplates());
  }

  @Get('projects/:id/phases')
  @RequirePermissions('projects.read')
  async phases(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<ProjectPhase>> {
    return all(await this.projects.phases(user, id));
  }

  @Post('projects/:id/phases')
  @RequirePermissions('projects.update')
  async createPhase(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreatePhaseDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<ProjectPhase>> {
    return { data: await this.projects.createPhase(user, id, body) };
  }

  @Put('projects/:id/phases/order')
  @RequirePermissions('projects.update')
  async reorderPhases(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReorderPhasesDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<ProjectPhase>> {
    return all(await this.projects.reorderPhases(user, id, body));
  }

  @Patch('projects/:id/phases/:phaseId')
  @RequirePermissions('projects.update')
  async updatePhase(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('phaseId', ParseUUIDPipe) phaseId: string,
    @Body() body: UpdatePhaseDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<ProjectPhase>> {
    return { data: await this.projects.updatePhase(user, id, phaseId, body) };
  }

  @Delete('projects/:id/phases/:phaseId')
  @RequirePermissions('projects.update')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removePhase(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('phaseId', ParseUUIDPipe) phaseId: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<void> {
    await this.projects.removePhase(user, id, phaseId);
  }

  // ---------------------------------------------------------------- notes and activity

  /** Everyone who can see the project can read and add notes (site workers included). */
  @Get('projects/:id/notes')
  @RequirePermissions('projects.read')
  async listNotes(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<Note>> {
    await this.access.assertCanAccess(user, id, 'projects.read');
    return all(await this.notes.list('project', id));
  }

  @Post('projects/:id/notes')
  @RequirePermissions('projects.read')
  async createNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateNoteDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Note>> {
    await this.access.assertCanAccess(user, id, 'projects.read');
    return { data: await this.notes.create('project', id, body) };
  }

  @Patch('projects/:id/notes/:noteId')
  @RequirePermissions('projects.read')
  async updateNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @Body() body: UpdateNoteDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<Note>> {
    await this.access.assertCanAccess(user, id, 'projects.read');
    const canModerate = await this.access.can(user, id, 'projects.update');
    return { data: await this.notes.update('project', id, noteId, body, canModerate) };
  }

  @Delete('projects/:id/notes/:noteId')
  @RequirePermissions('projects.read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<void> {
    await this.access.assertCanAccess(user, id, 'projects.read');
    const canModerate = await this.access.can(user, id, 'projects.update');
    await this.notes.remove('project', id, noteId, canModerate);
  }

  /** The project's own history, for everyone who can see the project. */
  @Get('projects/:id/activity')
  @RequirePermissions('projects.read')
  async activityLog(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PageQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<ActivityLogEntry>> {
    await this.access.assertCanAccess(user, id, 'projects.read');
    return this.activity.list({
      page: query.page,
      pageSize: query.pageSize,
      ...(query.sort ? { sort: query.sort } : {}),
      projectId: id,
    });
  }
}

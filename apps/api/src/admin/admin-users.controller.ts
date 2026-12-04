import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { UserRole } from '../generated/prisma/enums.js';
import { AdminUsersService } from './admin-users.service.js';
import {
  AdminUserNamesDto,
  AdminUserRoleDto,
  AdminUsersQuery,
} from './dto/admin-user.dto.js';

@ApiTags('Admin users')
@ApiCookieAuth()
@Controller('admin/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: AdminUsersQuery) {
    return this.users.list(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  edit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminUserNamesDto) {
    return this.users.edit(id, dto);
  }

  @Patch(':id/role')
  @Header('Cache-Control', 'no-store')
  changeRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminUserRoleDto,
  ) {
    return this.users.changeRole(id, dto);
  }

  @Patch(':id/deactivation')
  @Header('Cache-Control', 'no-store')
  deactivate(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.deactivate(id);
  }

  @Patch(':id/reactivation')
  @Header('Cache-Control', 'no-store')
  reactivate(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.reactivate(id);
  }

  @Delete(':id')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.remove(id);
  }
}

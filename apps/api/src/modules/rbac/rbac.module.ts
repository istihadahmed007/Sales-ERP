import { Global, Module } from '@nestjs/common';
import { InvitationsController } from './controllers/invitations.controller';
import { RbacController } from './controllers/rbac.controller';
import { PermissionsGuard } from './guards/permissions.guard';
import { InvitationsService } from './services/invitations.service';
import { RbacService } from './services/rbac.service';

@Global()
@Module({
  controllers: [RbacController, InvitationsController],
  providers: [RbacService, InvitationsService, PermissionsGuard],
  exports: [RbacService, InvitationsService, PermissionsGuard],
})
export class RbacModule {}

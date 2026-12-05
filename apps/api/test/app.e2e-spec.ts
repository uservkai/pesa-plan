import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { setupSwagger } from '../src/config/swagger.config';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Platform Foundation & Phase 2 Auth/Groups (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const ownerEmail = `e2e-owner-${suffix}@example.com`;
  const memberEmail = `e2e-member-${suffix}@example.com`;
  const password = 'E2eStrongPassword123!';

  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    setupSwagger(app);
    await app.init();

    prisma = app.get(PrismaService);
  }, 30000);

  afterAll(async () => {
    try {
      if (createdGroupIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.groupInvitation.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.membershipRequest.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.groupMembership.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.group.deleteMany({ where: { id: { in: createdGroupIds } } });
      }
      if (createdUserIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { actorUserId: { in: createdUserIds } } });
        await prisma.userSession.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }
    } finally {
      await app.close();
    }
  }, 30000);

  it('GET /api/v1/health returns readiness payload', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health').expect(200);

    expect(response.body).toEqual(
      expect.objectContaining({
        service: 'pesa-plan-api',
        version: '0.1.0',
        defaultCurrency: 'KES',
        timezone: 'Africa/Nairobi',
      }),
    );
  });

  it('GET /api/docs-json exposes OpenAPI specification', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(response.body.paths).toHaveProperty('/api/v1/health');
    expect(response.body.paths).toHaveProperty('/api/v1/auth/login');
    expect(response.body.paths).toHaveProperty('/api/v1/groups');
  });

  it('executes full Phase 2 auth, group, invitation, RBAC, isolation, and logout flow', async () => {
    const ownerAgent = request.agent(app.getHttpServer());
    const memberAgent = request.agent(app.getHttpServer());

    // 1. Protected endpoint rejects unauthenticated request
    await request(app.getHttpServer()).get('/api/v1/users/me').expect(401);

    // 2. Register owner & member
    const ownerReg = await ownerAgent
      .post('/api/v1/auth/register')
      .send({ fullName: 'E2E Owner', email: ownerEmail, password })
      .expect(201);
    createdUserIds.push(ownerReg.body.user.id);
    expect(ownerReg.body.user.passwordHash).toBeUndefined();

    const memberReg = await memberAgent
      .post('/api/v1/auth/register')
      .send({ fullName: 'E2E Member', email: memberEmail, password })
      .expect(201);
    createdUserIds.push(memberReg.body.user.id);

    // 3. Invalid login rejected
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: ownerEmail, password: 'WrongPassword123!' })
      .expect(401);

    // 4. Refresh token rotation via httpOnly cookie
    const refreshRes = await ownerAgent.post('/api/v1/auth/refresh').send({}).expect(200);
    const ownerToken: string = refreshRes.body.accessToken;
    expect(ownerToken).toBeTruthy();

    // 5. Create group as owner
    const groupRes = await ownerAgent
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `E2E Group ${suffix}`, category: 'Welfare', currency: 'KES' })
      .expect(201);
    const groupId: string = groupRes.body.id;
    createdGroupIds.push(groupId);
    expect(groupRes.body.currentUserRole.code).toBe('OWNER');

    // 6. Cross-group / non-member isolation: member cannot view group before joining
    const memberToken: string = memberReg.body.accessToken;
    await memberAgent
      .get(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    // 7. Invite member and accept
    const invRes = await ownerAgent
      .post(`/api/v1/groups/${groupId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: memberEmail, roleCode: 'MEMBER' })
      .expect(201);

    await memberAgent
      .post(`/api/v1/invitations/${invRes.body.id}/accept`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    // 8. Member can now view group, but cannot change roles (403)
    await memberAgent
      .get(`/api/v1/groups/${groupId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    const membersRes = await ownerAgent
      .get(`/api/v1/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const ownerMembership = membersRes.body.find(
      (m: { userId: string }) => m.userId === ownerReg.body.user.id,
    );
    const memberMembership = membersRes.body.find(
      (m: { userId: string }) => m.userId === memberReg.body.user.id,
    );

    await memberAgent
      .patch(`/api/v1/groups/${groupId}/members/${memberMembership.id}/role`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ roleCode: 'TREASURER' })
      .expect(403);

    // 9. Owner assigns TREASURER role to member
    const roleRes = await ownerAgent
      .patch(`/api/v1/groups/${groupId}/members/${memberMembership.id}/role`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleCode: 'TREASURER' })
      .expect(200);
    expect(roleRes.body.role.code).toBe('TREASURER');

    // 10. Last-owner protection: owner cannot demote self or leave while last owner
    await ownerAgent
      .patch(`/api/v1/groups/${groupId}/members/${ownerMembership.id}/role`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleCode: 'MEMBER' })
      .expect(400);

    await ownerAgent
      .post(`/api/v1/groups/${groupId}/leave`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);

    // 11. Logout invalidates session and access token immediately
    await ownerAgent
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    await ownerAgent
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(401);
  }, 120000);
});

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Phase 6 Group Account Visibility & Official Positions (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const ownerEmail = `p6-owner-${suffix}@example.com`;
  const memberEmail = `p6-member-${suffix}@example.com`;
  const outsiderEmail = `p6-outsider-${suffix}@example.com`;
  const password = 'P6StrongPassword123!';

  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];

  let ownerToken = '';
  let memberToken = '';
  let outsiderToken = '';
  let groupAId = '';
  let account1Id = '';
  let account2Id = '';
  let ownerMembershipId = '';
  let memberMembershipId = '';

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
    await app.init();

    prisma = app.get(PrismaService);
  }, 60000);

  afterAll(async () => {
    try {
      if (createdGroupIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.notification.deleteMany({ where: { groupId: { in: createdGroupIds } } });
        await prisma.transactionReference.deleteMany({
          where: { transaction: { financialAccount: { groupId: { in: createdGroupIds } } } },
        });
        await prisma.journalLine.deleteMany({
          where: { journalEntry: { financialAccount: { groupId: { in: createdGroupIds } } } },
        });
        await prisma.journalEntry.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.financialTransaction.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.ledgerAccount.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.accountMembership.deleteMany({
          where: { financialAccount: { groupId: { in: createdGroupIds } } },
        });
        await prisma.financialAccount.deleteMany({ where: { groupId: { in: createdGroupIds } } });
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
  }, 120000);

  it('registers owner, member, and outsider, and creates Group A with Account 1', async () => {
    const ownerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'Group Owner', email: ownerEmail, password })
      .expect(201);
    ownerToken = ownerRes.body.accessToken;
    createdUserIds.push(ownerRes.body.user.id);

    const memberRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'Invited Member', email: memberEmail, password })
      .expect(201);
    memberToken = memberRes.body.accessToken;
    createdUserIds.push(memberRes.body.user.id);

    const outsiderRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'Outsider User', email: outsiderEmail, password })
      .expect(201);
    outsiderToken = outsiderRes.body.accessToken;
    createdUserIds.push(outsiderRes.body.user.id);

    const grpRes = await request(app.getHttpServer())
      .post('/api/v1/groups')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `P6 Visibility Group ${suffix}`, currency: 'KES' })
      .expect(201);
    groupAId = grpRes.body.id;
    createdGroupIds.push(groupAId);

    const acct1Res = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupAId}/accounts`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Group Harambee Account', accountType: 'FUNDRAISING', currency: 'KES' })
      .expect(201);
    account1Id = acct1Res.body.id;
  }, 120000);

  it('allows invited member who accepts invitation to see existing and newly created group accounts, while enforcing role permissions and outsider isolation', async () => {
    const invRes = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupAId}/invitations`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ email: memberEmail, roleCode: 'MEMBER' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/invitations/${invRes.body.id}/accept`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    // Member retrieves group successfully
    const groupGet = await request(app.getHttpServer())
      .get(`/api/v1/groups/${groupAId}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(groupGet.body.id).toBe(groupAId);

    // Member sees Account 1 without manual per-account addition
    const list1 = await request(app.getHttpServer())
      .get(`/api/v1/groups/${groupAId}/accounts`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(list1.body.map((a: { id: string }) => a.id)).toContain(account1Id);

    // Newly created Account 2 is also visible to the member
    const acct2Res = await request(app.getHttpServer())
      .post(`/api/v1/groups/${groupAId}/accounts`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Group Share Pool', accountType: 'SHARE_SAVINGS', currency: 'KES' })
      .expect(201);
    account2Id = acct2Res.body.id;

    const list2 = await request(app.getHttpServer())
      .get(`/api/v1/groups/${groupAId}/accounts`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);
    expect(list2.body.map((a: { id: string }) => a.id)).toEqual(
      expect.arrayContaining([account1Id, account2Id]),
    );

    // Member can open Account 1 details, but cannot modify settings (MEMBER lacks MANAGE_ACCOUNT_SETTINGS)
    await request(app.getHttpServer())
      .get(`/api/v1/accounts/${account1Id}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/accounts/${account1Id}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ name: 'Unauthorized Rename' })
      .expect(403);

    // Outsider is denied access to Group A and Account 1
    await request(app.getHttpServer())
      .get(`/api/v1/groups/${groupAId}/accounts`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/accounts/${account1Id}`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(403);
  }, 120000);

  it('allows owner to hold official positions without losing ownership, blocks unauthorized position changes, and revokes access when member is removed', async () => {
    const membersRes = await request(app.getHttpServer())
      .get(`/api/v1/groups/${groupAId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const ownerMember = membersRes.body.find((m: { role: { code: string } }) => m.role.code === 'OWNER');
    const regularMember = membersRes.body.find((m: { role: { code: string } }) => m.role.code === 'MEMBER');
    ownerMembershipId = ownerMember.id;
    memberMembershipId = regularMember.id;

    // Owner takes CHAIRPERSON, then TREASURER, then clears position while remaining OWNER
    for (const pos of ['CHAIRPERSON', 'TREASURER', 'SECRETARY']) {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/groups/${groupAId}/members/${ownerMembershipId}/position`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ officialPosition: pos })
        .expect(200);
      expect(res.body.officialPosition).toBe(pos);
      expect(res.body.isOwner).toBe(true);
      expect(res.body.role.code).toBe('OWNER');
    }

    const cleared = await request(app.getHttpServer())
      .patch(`/api/v1/groups/${groupAId}/members/${ownerMembershipId}/position`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ officialPosition: null })
      .expect(200);
    expect(cleared.body.officialPosition).toBeNull();
    expect(cleared.body.isOwner).toBe(true);
    expect(cleared.body.role.code).toBe('OWNER');

    // Unauthorized user cannot change official positions
    await request(app.getHttpServer())
      .patch(`/api/v1/groups/${groupAId}/members/${memberMembershipId}/position`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ officialPosition: 'TREASURER' })
      .expect(403);

    // Owner removes member -> member immediately loses access to Group A and Account 1
    await request(app.getHttpServer())
      .delete(`/api/v1/groups/${groupAId}/members/${memberMembershipId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/accounts/${account1Id}`)
      .set('Authorization', `Bearer ${memberToken}`)
      .expect(403);

    // Owner still has full access
    await request(app.getHttpServer())
      .get(`/api/v1/accounts/${account1Id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
  }, 120000);
});

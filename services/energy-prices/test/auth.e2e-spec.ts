import type { INestApplication } from '@nestjs/common';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp, seedDemoUser, type TestApp } from './e2e-helpers.js';

describe('auth (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp(new Date('2026-12-02T10:00:00Z'));
    app = t.app;
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await prisma.user.deleteMany();
  });

  it('register returns 201 with token and user', async () => {
    const res = await http()
      .post('/api/auth/register')
      .send({ email: ' New@Example.com ', password: 'password123' });
    expect(res.status).toBe(201);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({
      email: 'new@example.com',
      isDemo: false,
    });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('duplicate email returns 409', async () => {
    const body = { email: 'dup@example.com', password: 'password123' };
    await http().post('/api/auth/register').send(body).expect(201);
    await http()
      .post('/api/auth/register')
      .send({ ...body, email: 'DUP@example.com' })
      .expect(409);
  });

  it('rejects invalid credentials payloads with 400', async () => {
    await http()
      .post('/api/auth/register')
      .send({ email: 'nope', password: 'password123' })
      .expect(400);
    await http()
      .post('/api/auth/register')
      .send({ email: 'a@example.com', password: 'short' })
      .expect(400);
  });

  it('login works with correct password and fails with 401 otherwise', async () => {
    await http()
      .post('/api/auth/register')
      .send({ email: 'l@example.com', password: 'password123' });
    const ok = await http()
      .post('/api/auth/login')
      .send({ email: 'L@example.com', password: 'password123' });
    expect(ok.status).toBe(201);
    expect(ok.body.accessToken).toEqual(expect.any(String));
    const wrong = await http()
      .post('/api/auth/login')
      .send({ email: 'l@example.com', password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    const unknown = await http()
      .post('/api/auth/login')
      .send({ email: 'x@example.com', password: 'password123' });
    expect(unknown.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it('/demo returns 503 when demo user is not seeded', async () => {
    const res = await http().post('/api/auth/demo');
    expect(res.status).toBe(503);
    expect(res.body.message).toBe('Demo account not available');
  });

  it('/demo logs in the seeded demo user and /me reports isDemo', async () => {
    await seedDemoUser(prisma);
    const res = await http().post('/api/auth/demo');
    expect(res.status).toBe(201);
    const me = await http()
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      email: 'demo@energy.local',
      isDemo: true,
    });
  });

  it('/me without token returns 401', async () => {
    await http().get('/api/auth/me').expect(401);
    await http()
      .get('/api/auth/me')
      .set('Authorization', 'Bearer garbage')
      .expect(401);
  });

  it('/me returns 401 when the user was deleted', async () => {
    const reg = await http()
      .post('/api/auth/register')
      .send({ email: 'gone@example.com', password: 'password123' });
    await prisma.user.deleteMany();
    await http()
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reg.body.accessToken}`)
      .expect(401);
  });

  it('stores a bcrypt hash, not the password', async () => {
    await http()
      .post('/api/auth/register')
      .send({ email: 'h@example.com', password: 'password123' });
    const u = await prisma.user.findUniqueOrThrow({
      where: { email: 'h@example.com' },
    });
    expect(u.passwordHash).not.toBe('password123');
    expect(await bcrypt.compare('password123', u.passwordHash)).toBe(true);
  });

  it('public routes stay open, ingestion requires a token', async () => {
    await http().get('/api/prices/today').expect(200);
    await http().get('/api/health').expect(200);
    await http().post('/api/ingestion/run').expect(401);
    await http().get('/api/ingestion/runs').expect(401);
  });
});

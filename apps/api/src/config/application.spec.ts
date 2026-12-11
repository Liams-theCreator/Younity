import { Body, Controller, Post, UnauthorizedException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { IsEmail } from 'class-validator';
import { configureApplication, createValidationPipe } from './application.js';

class Input {
  @IsEmail()
  email!: string;
}
const metadata = { type: 'body' as const, metatype: Input };

describe('global request validation', () => {
  it('transforms valid input into the declared DTO', async () => {
    const result = await createValidationPipe().transform(
      { email: 'student@example.com' },
      metadata,
    );
    expect(result).toBeInstanceOf(Input);
  });
  it('rejects invalid input', async () => {
    await expect(
      createValidationPipe().transform({ email: 'invalid' }, metadata),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('rejects unexpected fields', async () => {
    await expect(
      createValidationPipe().transform(
        { email: 'student@example.com', role: 'ADMIN' },
        metadata,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

@Controller('input')
class InputController {
  @Post()
  submit(@Body() _input: Input) {
    throw new UnauthorizedException('Invalid credentials');
  }
}

describe('API error responses', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [InputController],
    }).compile();
    app = module.createNestApplication();
    configureApplication(app, {
      nodeEnv: 'test',
      port: 3000,
      databaseUrl: '',
      corsOrigins: [],
    });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns a generic 400 for malformed JSON without exposing parser details or input', async () => {
    await request(app.getHttpServer())
      .post('/api/input')
      .type('json')
      .send('{"email": "private@example.com", broken}')
      .expect(400, { statusCode: 400, message: 'Malformed JSON', error: 'Bad Request' });
  });

  it('preserves the validation message array', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/input')
      .send({ email: 'invalid', role: 'ADMIN' })
      .expect(400);

    expect(response.body).toEqual({
      statusCode: 400,
      message: expect.arrayContaining(['email must be an email', 'property role should not exist']),
      error: 'Bad Request',
    });
  });

  it('preserves the authentication status and message after parsing valid JSON', async () => {
    await request(app.getHttpServer())
      .post('/api/input')
      .send({ email: 'student@example.com' })
      .expect(401, { statusCode: 401, message: 'Invalid credentials', error: 'Unauthorized' });
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { EmailVerificationController } from './email-verification.controller.js';
import { EmailVerificationService } from './email-verification.service.js';

describe('EmailVerificationController', () => {
  let controller: EmailVerificationController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EmailVerificationController],
      providers: [
        { provide: ConfigService, useValue: {} },
        { provide: EmailVerificationService, useValue: { verifyEmail: vi.fn().mockResolvedValue({ message: 'Email verified successfully.' }) } },
      ],
    }).compile();

    controller = module.get<EmailVerificationController>(EmailVerificationController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('passes the code to the verification service', async () => {
    await expect(controller.verifyEmail({ email: 'student@example.test', code: '084217' }, {} as Request, {} as Response)).resolves.toEqual({ message: 'Email verified successfully.' });
  });
});

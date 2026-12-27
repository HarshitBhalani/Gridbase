import type { ServerSettings } from '@gridbase/shared';
import { Controller, Get, Inject } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { FilesService } from '../files/files.service.js';

/** Lets the web app leave out what this server is not set up for. */
@Controller('settings')
export class SettingsController {
  constructor(
    private readonly files: FilesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  @AllowAnonymous()
  get(): ServerSettings {
    return { maxFileBytes: this.files.maxBytes, passwordReset: this.env.passwordReset };
  }
}

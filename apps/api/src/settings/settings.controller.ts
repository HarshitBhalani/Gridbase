import type { ServerSettings } from '@gridbase/shared';
import { Controller, Get } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { FilesService } from '../files/files.service.js';

/** Lets the web app leave out what this server is not set up for. */
@Controller('settings')
export class SettingsController {
  constructor(private readonly files: FilesService) {}

  @Get()
  @AllowAnonymous()
  get(): ServerSettings {
    return { maxFileBytes: this.files.maxBytes };
  }
}

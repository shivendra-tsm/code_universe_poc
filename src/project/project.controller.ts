import { Controller, Post, Body, Res } from '@nestjs/common';
import { ProjectBuilderService } from '../builder/project-builder.service';
import  type { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';

@Controller('query')
export class ProjectController {
  constructor(private readonly builder: ProjectBuilderService) {}

  @Post()
  async generate(@Body() body: any, @Res() res: Response) {
    const result = await this.builder.buildFromPrompt(body);
    const zipPath = result.zipPath;
    if (zipPath && fs.existsSync(zipPath)) {
      res.setHeader('Content-Disposition', `attachment; filename=${path.basename(zipPath)}`);
      res.sendFile(zipPath);
      return;
    }
    res.json({ ok: true, plan: result.plan, zipPath: result.zipPath });
  }
}

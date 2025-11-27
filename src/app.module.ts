import { Module } from '@nestjs/common';
import { McpModule } from './mcp/mcp.module';
import { GithubMcpService } from './github-mcp/github-mcp.service';
import { NvidiaModule } from './nvidia/nvidia.module';
import { ProjectBuilderService } from './builder/project-builder.service';
import { ZipService } from './generation/zip.service';
import { ProjectController } from './project/project.controller';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal:true,
    }),
    McpModule, NvidiaModule

  ],
  controllers: [ProjectController],
  providers: [GithubMcpService, ProjectBuilderService, ZipService]
})
export class AppModule {}

import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

@Injectable()
export class McpClient implements OnModuleInit {
    private readonly logger = new Logger(McpClient.name);

    private mcp: Client;
    private transport: StdioClientTransport;
    public tools: any[] = [];

    constructor() {
        this.mcp = new Client({
            name: 'nest-mcp-client',
            version: '1.0.0',
        });
    }

    async onModuleInit() {
        await this.connectToGithubMCP();
    }

    

    private async connectToGithubMCP() {
        this.logger.log('Connecting to GitHub MCP server…');

        this.transport = new StdioClientTransport({
            command: 'npx',
            args: [
                '@modelcontextprotocol/server-github',
                '--config',
            ],
            env: {
                GITHUB_PERSONAL_ACCESS_TOKEN: process.env.GITHUB_TOKEN!,
            },
        });

        await this.mcp.connect(this.transport);

        const toolsResponse = await this.mcp.listTools();
        this.tools = toolsResponse.tools;

        this.logger.log(`Connected to GitHub MCP. Tools and Schemas:`);

        for (const tool of this.tools) {
            this.logger.log(`\n🔧 Tool: ${tool.name}`);
        }

    }

 


    async callTool(name: string, args: any): Promise<any> {
        this.logger.log(`Calling MCP tool: ${name} with args ${args}`);
        console.log(args);

        try {
            const response = await this.mcp.callTool({
                name,
                arguments: args,
            });

            console.log("response", response);
            return response;
        } catch (err) {
            this.logger.error(`MCP tool call failed: ${name} → ${err}`);
            throw err;
        }
    }
}

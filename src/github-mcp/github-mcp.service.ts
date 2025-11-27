import { Injectable, Logger } from '@nestjs/common';
import { McpClient } from '../mcp/mcp.client';
import { response } from 'express';

@Injectable()
export class GithubMcpService {
    private readonly logger = new Logger(GithubMcpService.name);

    constructor(private readonly mcp: McpClient) { }

  

    async searchAllFiles(keyword: string, language: string = "") {
        this.logger.log(`MCP: search_code for keyword=${keyword}, language=${language}`);

        const res = await this.mcp.callTool("search_code", {
            q: `"${keyword}" language:${language} user:ShivendraSinghChandel0 filename:${keyword}`,
        });

        if (!res || !Array.isArray(res.content) || !res.content.length) {
            this.logger.warn("No content from search_code.");
            return [];
        }

        let json: any;
        try {
            json = JSON.parse(res.content[0].text);
        } catch (err) {
            this.logger.error(`Failed to parse MCP response: ${err}`);
            return [];
        }

        if (!json.items || !Array.isArray(json.items)) {
            this.logger.warn("No items found in MCP response.");
            return [];
        }


        const sortedItems = json.items
            .filter((item: any) => item.path && item.repository?.name)
            .sort((a: any, b: any) => (b.score || 0) - (a.score || 0));


            const topFiles = sortedItems.slice(0, 4).map((item: any) => ({
            path: item.path,
            repo: item.repository.name,
        }));

        this.logger.log(`Found ${topFiles.length} top-scored files for keyword="${keyword}"`);

        return topFiles;
    }



    async fetchFilesByPaths(files: { path: string; repo: string; owner?: string }[]) {
        const map: Record<string, string> = {};

        for (const file of files) {
            try {
                const owner = file.owner || 'ShivendraSinghChandel0'; // default owner
                const content = await this.getFile(owner, file.repo, file.path);
                map[file.path] = content;
            } catch (err) {
                this.logger.warn(`fetchFilesByPaths: failed for ${file.path} in repo ${file.repo}: ${err?.message}`);
                map[file.path] = "";
            }
        }

        return map;
    }



    async getFile(owner: string, repo: string, path: string, ref = "main") {
        this.logger.log(`MCP: get_file_contents ${owner}/${repo}/${path}`);

        const r = await this.mcp.callTool("get_file_contents", {
            owner,
            repo,
            path,
            ref,
        });

        if (typeof r === "string") return r;

        if (r?.content && r.encoding === "base64") {
            return Buffer.from(r.content, "base64").toString("utf-8");
        }

        return r?.text || r?.raw || r?.data || "";
    }

   

    async getAllFilesFromPrompt(prompt: any) {
        const frontendFiles: Record<string, string> = {};
        const backendFiles: Record<string, string> = {};

        if (prompt.frontend?.framework && Array.isArray(prompt.modules)) {
            for (const module of prompt.modules) {
                const keyword = module.name;
                const language = prompt.frontend.language || "";

                this.logger.log(`Fetching frontend files for module: ${keyword} (${language})`);


                const topFiles = await this.searchAllFiles(keyword, language);


                const files = await this.fetchFilesByPaths(topFiles);

                Object.assign(frontendFiles, files);
            }
        }


        if (prompt.backend?.framework && Array.isArray(prompt.modules)) {
            for (const module of prompt.modules) {
                const keyword = module.name;
                const language = prompt.backend.language || "";

                this.logger.log(`Fetching backend files for module: ${keyword} (${language})`);

                const topFiles = await this.searchAllFiles(keyword, language);
                const files = await this.fetchFilesByPaths(topFiles);

                Object.assign(backendFiles, files);
            }
        }

        this.logger.log(`Total frontend files: ${Object.keys(frontendFiles).length}`);
        this.logger.log(`Total backend files: ${Object.keys(backendFiles).length}`);

        return { frontendFiles, backendFiles };
    }


}
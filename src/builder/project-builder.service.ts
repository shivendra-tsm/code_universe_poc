import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { GithubMcpService } from '../github-mcp/github-mcp.service';
import { NvidiaService } from '../nvidia/nvidia.service';
import { ZipService } from '../generation/zip.service';


@Injectable()
export class ProjectBuilderService {
  private readonly logger = new Logger(ProjectBuilderService.name);
  private readonly MODEL_NAME = 'deepseek-ai/deepseek-v3.1';

  constructor(
    private readonly github: GithubMcpService,
    private readonly nvidia: NvidiaService,
    private readonly zipper: ZipService
  ) { }

  async buildFromPrompt(body: any) {
    const { prompt } = body;

    if (!prompt?.frontend?.framework) {
      throw new Error('Frontend framework is required');
    }

    const tmpRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), prompt?.projectName || 'project')
    );
    this.logger.log(`Workspace: ${tmpRoot}`);

    try {
      const { frontendFiles, backendFiles } = await this.github.getAllFilesFromPrompt(prompt);
      const frontendPaths = Object.keys(frontendFiles);
      console.log("frontendpaths", frontendPaths)
      const backendPaths = Object.keys(backendFiles);
      console.log("backendPath", backendPaths);

      this.logger.log(
        `Fetched ${frontendPaths.length} frontend and ${backendPaths.length} backend files for reference`
      );

      

      const planPrompt = this.buildStructurePrompt(prompt);
      const planResp = await this.nvidia.askForProjectPlan(planPrompt, this.MODEL_NAME);

      const planText = planResp.choices[0]?.message?.content || '';
      if (!planText) throw new Error('No content from AI');

      const plan = this.parsePlan(planText);

      console.log("AI PLAN:", plan);

      

      const projectDir = path.join(tmpRoot, plan.projectName || 'generated-app');
      await fs.mkdir(projectDir, { recursive: true });

      if (plan.folderStructure?.frontend) {
        const feRoot = path.join(projectDir, plan.folderStructure.frontend.root);
        await fs.mkdir(feRoot, { recursive: true });
        console.log(plan.folderStructure.frontend.structure);

        await this.createStructure(
          feRoot,
          plan.folderStructure.frontend.structure
        );
      }



      if (plan.folderStructure?.backend) {
        const beRoot = path.join(projectDir, plan.folderStructure.backend.root);
        await fs.mkdir(beRoot, { recursive: true });

        await this.createStructure(
          beRoot,
          plan.folderStructure.backend.structure
        );
      }

      


      let frontendFilesToGenerate: string[] = [];
      let backendFilesToGenerate: string[] = [];

      if (plan.folderStructure?.frontend) {
        const feRoot = plan.folderStructure.frontend.root;
        frontendFilesToGenerate =
          this.extractFiles(plan.folderStructure.frontend.structure, feRoot);

        await this.generateFilesWithReferences(
          'frontend',
          frontendFilesToGenerate,
          projectDir,
          prompt,
          frontendFiles
        );
      }



      if (plan.folderStructure?.backend) {
        const beRoot = plan.folderStructure.backend.root;
        backendFilesToGenerate =
          this.extractFiles(plan.folderStructure.backend.structure, beRoot);

        await this.generateFilesWithReferences(
          'backend',
          backendFilesToGenerate,
          projectDir,
          prompt,
          backendFiles
        );
      }

  
      

      const zipPath = path.join(tmpRoot, `${path.basename(projectDir)}.zip`);
      await this.zipper.zipFolder(projectDir, zipPath);

      return {
        zipPath,
        projectDir,
        workspace: tmpRoot,
        plan,
        stats: {
          frontendFiles: frontendPaths.length,
          backendFiles: backendPaths.length,
          generatedFrontend: plan.frontendGenerate?.length || 0,
          generatedBackend: plan.backendGenerate?.length || 0
        }
      };
    } catch (error) {
      try {
        await fs.rm(tmpRoot, { recursive: true, force: true });
      } catch { }
      throw error;
    }
  }

  createStructure = async (basePath: string, structure: any) => {
    for (const entryName of Object.keys(structure)) {
      const node = structure[entryName];
      const absPath = path.join(basePath, entryName);

      if (node.folderOrFile === 'folder') {
        await fs.mkdir(absPath, { recursive: true });

        if (node.children) {
          await this.createStructure(absPath, node.children);
        }
      }

      if (node.folderOrFile === 'file') {
        await fs.writeFile(absPath, '', 'utf8');
      }
    }
  };

  private extractFiles(structure: any, prefix = ''): string[] {
    let files: string[] = [];


    if (structure.folderOrFile === "folder" && structure.children) {
      structure = structure.children;
    }

    for (const name of Object.keys(structure)) {
      const node = structure[name];
      const fullPath = path.join(prefix, name);


      if (node === 'file') {
        files.push(fullPath.replace(/\\/g, '/'));
      }


      else if (node.folderOrFile === 'file') {
        files.push(fullPath.replace(/\\/g, '/'));
      }

      else if (node.folderOrFile === 'folder' && node.children) {
        files.push(...this.extractFiles(node.children, fullPath));
      }

      else if (typeof node === 'object' && node !== null) {
        files.push(...this.extractFiles(node, fullPath));
      }
    }

    console.log("extracted files", files);
    return files;
  }



  private async generateFilesWithReferences(
    area: 'frontend' | 'backend',
    filesToGenerate: string[],
    projectDir: string,
    userPrompt: any,
    referenceFiles: Record<string, string>
  ) {
    console.log("generating files with ai")
    const createdFiles: Record<string, string> = {};
    for (const filePath of filesToGenerate) {
      const outPath = path.join(projectDir, filePath);

      const combinedReferences = `
          STATIC REFERENCE FILES:
          ${Object.entries(referenceFiles)
          .map(([p, c]) => `FILE: ${p}\n${c}`)
          .join("\n\n------------\n\n") || "// None"}

          ALREADY CREATED FILES:
          ${Object.entries(createdFiles)
          .map(([p, c]) => `FILE: ${p}\n${c}`)
          .join("\n\n------------\n\n") || "// None"}
    `;

      const prompt = `
        You are an expert ${area} code generator.

        PRIMARY OBJECTIVE  
        Generate the complete and correct content for the file:
        "${filePath}"

        This file MUST be generated strictly according to the **USER REQUIREMENTS**.
        User requirements have the highest priority.

        USER REQUIREMENTS (Highest Priority)
        ${JSON.stringify(userPrompt, null, 2)}

        REFERENCE FILE (Optional Guidance Only)
        Use the following reference *only if* it helps structure or improves code quality.
        Do NOT copy irrelevant logic. Do NOT override user requirements.

        ${combinedReferences}
              
        RULES:
        1. Follow user requirements strictly.
        2. Use reference only as secondary guidance.
        3. Keep file content consistent with folder structure.
        4. Write production-quality, clean, organized code.
        5. Analyze imports from filePath do not include wrong imports.
        6. If generating index.html first see the framework used from filePath then generate accordingly with javascript enable
              
          OUTPUT FORMAT — VERY STRICT  
        You MUST obey these rules:
              
          -Do NOT return JSON.  
          -Do NOT return an object like { filePath: "...", fileContent: "..." }.  
          -Do NOT return keys such as "content", "fileContent", "filePath".  
          -Do NOT return arrays.  
          -Do NOT return markdown or backticks.  
          -Do NOT add explanations, comments, or metadata.  
          -Do NOT wrap the output in quotes.
              
          -ONLY return the raw code that belongs inside the file.  
          -The response MUST be pure code exactly as it should appear in "${filePath}".  
              
              
        Now, output the FULL and FINAL file content. 
        Return ONLY the code — nothing else.
        `;



      const aiResp = await this.nvidia.generateFilesFromAI(prompt, this.MODEL_NAME);
      const content = this.cleanAIContent(aiResp);
      console.log("content", content);

      await fs.writeFile(outPath, content, 'utf8');
      this.logger.log(`Generated ${area} file: ${filePath}`);
      createdFiles[filePath] = content;
    }
  }



  private cleanAIContent(raw: string): string {
    if (!raw) return "";

    let content = raw.trim();

    content = content.replace(/```[\s\S]*?```/g, (match) => {
      return match.replace(/```[a-zA-Z]*/g, "").replace(/```/g, "");
    }).trim();

    if (
      (content.startsWith('"') && content.endsWith('"')) ||
      (content.startsWith("'") && content.endsWith("'"))
    ) {
      content = content.slice(1, -1);
    }

    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === "object" && parsed.content) {
        content = parsed.content;
      }
    } catch (_) {
    }

    return content.trim();
  }



  private buildStructurePrompt(promptJson : any) {
     return `
        You are an expert software architect.
        ###Instruction 
        Based on the user prompt generate the industry level folder structure.
        Folder structure will contain users asked modules, reusable components that can be used in those modules
        Folder strcture will contain biolerplate files that require to run the given frameworks in user prompt.
        Files for given css and utilities in user prompt

        ###context
        ${JSON.stringify(promptJson,null,2)}

        ###Input 
        Provide a complete folder based on  the user prompt following the instruction 

        ###output 
        Provide the output  in this format

        Return ONLY valid JSON:
         {
               "projectName": "string (required)",
               "projectType": "frontend | backend | fullstack",
               "description": "string (optional)",
                
               "folderStructure": {
                 "frontend": {
                   "root": "string (root folder name)",
                   "structure": {
                     "folderOrFile": "file | folder",
                     "children": { ...nested }
                   }
                 },
                 "backend": {
                   "root": "string (root folder name)",
                   "structure": {
                     "folderOrFile": "file | folder",
                     "children": { ...nested }
                   }
                 }
               },
                
               "runnable": true,
               "instructions": [
                 "step-by-step setup instructions",
                 "commands to install dependencies",
                 "commands to run frontend and backend"
               ]
             }
        **NO EXAMPLES, NO COMMENTS, NO BACKTICKS.**
        Only real structure required for the user’s project.
     `
  }

  
  // private buildStructurePrompt(promptJson: any) {
  //   return `
  //     You are an expert software architect. Based on the following project requirements, generate a **minimal, production-ready folder structure** that includes ONLY:
        
  //     1. Files explicitly requested by the user.
  //     2. The minimum essential files required for the selected frontend or backend framework to run.
        
  //     Do NOT add any extra folders or files unless:
  //     - The framework cannot run without them.
  //     - The user explicitly mentioned them.
        
  //     PROJECT REQUIREMENTS (JSON):
  //     ${JSON.stringify(promptJson, null, 2)}
        
  //     ===============================================================
  //     STRICT GENERATION RULES
  //     ===============================================================
        
  //     1. **NO BLOAT**  
  //        - Do NOT generate large or generic folder structures.
  //        - Do NOT generate extra utilities (redux, zustand, react-query, services, helpers, hooks, assets, tests).
  //        - ONLY generate what the user needs + reusable components that will be used + the minimal boot files required by the framework.
        
  //     2. **FRAMEWORK-SPECIFIC MINIMAL SETUP**  
  //        Automatically include only the **required minimum** for the framework:
        
  //        Examples:
  //        - **React (Vite or CRA)** → index.html, main.(js|tsx), App.(js|tsx), src directory only if needed.
  //        - **Next.js** → app/ or pages/, layout.tsx, page.tsx (ONLY essential).
  //        - **Vue** → main.js, App.vue, index.html.
  //        - **Angular** → main.ts, app.module.ts, app.component files (minimal).
  //        - **Express** → server.js, routes folder only if user asks.
  //        - **NestJS** → main.ts, app.module.ts, minimal module/controllers only if needed.
        
  //        No extra files unless the user requirement explicitly demands them.
        
  //     3. **CSS / Styling Libraries**  
  //        Include Tailwind, SCSS, Bootstrap, or others ONLY if user asked.  
  //        Must generate minimum required config files (e.g., tailwind.config.js).
        
  //     4. **State Management / Utilities**  
  //        ONLY include Redux / RTK / React Query / Zustand / etc. IF:
  //        - The user explicitly requests it.
        
  //     5. **User-Driven Components**  
  //        For components, pages, screens, utilities:  
  //        **Only generate the files the user explicitly described.  
  //        Do NOT auto-create placeholders or empty folders.**
        
  //     6. **Conditional Generation**
  //        - If promptJson.frontend → ONLY output "folderStructure.frontend".
  //        - If promptJson.backend → ONLY output "folderStructure.backend".
        
  //     7. **Output Format**
  //        Return ONLY valid JSON:
  //         {
  //               "projectName": "string (required)",
  //               "projectType": "frontend | backend | fullstack",
  //               "description": "string (optional)",
                
  //               "folderStructure": {
  //                 "frontend": {
  //                   "root": "string (root folder name)",
  //                   "structure": {
  //                     "folderOrFile": "file | folder",
  //                     "children": { ...nested }
  //                   }
  //                 },
  //                 "backend": {
  //                   "root": "string (root folder name)",
  //                   "structure": {
  //                     "folderOrFile": "file | folder",
  //                     "children": { ...nested }
  //                   }
  //                 }
  //               },
                
  //               "runnable": true,
  //               "instructions": [
  //                 "step-by-step setup instructions",
  //                 "commands to install dependencies",
  //                 "commands to run frontend and backend"
  //               ]
  //             }
        
  //     8. **NO EXAMPLES, NO COMMENTS, NO BACKTICKS.**  
  //        Only real structure required for the user’s project.
        
  //     ===============================================================
  //     MINIMAL STRUCTURE REQUIREMENTS BY FRAMEWORK
  //     ===============================================================
        
  //     For reference:
        
  //     React:
  //       - index.html
  //       - src/main.(js|tsx)
  //       - src/App.(js|tsx)
  //       - index.css
  //       - package.json
  //       - ONLY user-requested components
        
  //     Next.js:
  //       - app/layout.tsx
  //       - app/page.tsx
  //       - app/global.css
  //       - package.json
  //       - ONLY user-requested routes/pages
        
  //     Vue:
  //       - index.html
  //       - src/main.js
  //       - src/App.vue
  //       - package.json
        
  //     Angular:
  //       - main.ts
  //       - app/app.module.ts
  //       - app/app.component.(ts|html|css)
  //       - package.json
        
  //     Express:
  //       - server.js or app.js
  //       - routes only if user requested
  //       - package.json
        
  //     NestJS:
  //       - src/main.ts
  //       - src/app.module.ts
  //       - package.json
  //       - extra modules ONLY if user requested
        
  //     ===============================================================
  //     Your output MUST be strictly valid JSON.
  //     `;
  // }

  // private buildStructurePrompt(promptJson: any) {
  //   return `
  //       You are an expert software architect. Based on the following project requirements, generate a **complete, industry-level folder structure** for a production-ready application:

  //       PROJECT REQUIREMENTS (JSON):
  //       ${JSON.stringify(promptJson, null, 2)}
  //       CONDITIONAL GENERATION:
  //          - If promptJson.frontend:
  //               → ONLY generate "folderStructure.frontend".
  //          - If promptJson.backend:
  //               → ONLY generate "folderStructure.backend".

  //       Your output MUST be only valid JSON with the following schema:

  //       {
  //         "projectName": "string (required)",
  //         "projectType": "frontend | backend | fullstack",
  //         "description": "string (optional)",

  //         "folderStructure": {
  //           "frontend": {
  //             "root": "string (root folder name)",
  //             "structure": {
  //               "folderOrFile": "file | folder",
  //               "children": { ...nested }
  //             }
  //           },
  //           "backend": {
  //             "root": "string (root folder name)",
  //             "structure": {
  //               "folderOrFile": "file | folder",
  //               "children": { ...nested }
  //             }
  //           }
  //         },

  //         "runnable": true,
  //         "instructions": [
  //           "step-by-step setup instructions",
  //           "commands to install dependencies",
  //           "commands to run frontend and backend"
  //         ]
  //       }

  //       IMPORTANT INCLUSION RULE:
  //       --------------------------------------------------------
  //       If the prompt or project requirements contain EXAMPLE FILES or EXAMPLE STRUCTURES, 
  //       treat them ONLY as reference for formatting. 
  //       You MUST NOT include any example file or folder unless it is explicitly required in this project.

  //       Only generate:
  //       - folders required by the specified frontend/backend framework
  //       - files essential for running the project
  //       - optional files only when explicitly stated in promptJson

  //       Never copy example folder names or example components.
  //       Never include irrelevant example files.
  //       --------------------------------------------------------


  //       STRICT RULES:
  //       ----------------------------------------------------------------
  //       1. You must generate a **realistic, production-level folder structure**, following industry best practices.
  //          index.html must not be inside public folder it should in parent folder

  //       2. CONDITIONAL GENERATION:
  //          - If promptJson.frontend:
  //               → ONLY generate "folderStructure.frontend".
  //          - If promptJson.backend:
  //               → ONLY generate "folderStructure.backend".

  //       3. The folder structure include required files based on framework or library and user requirement:
  //       For example
  //          For Frontend: index.html in the parent folder not in public, main.js/tsx, App.js/tsx, pages, routes, components, hooks, utils, store, layout files, etc.
  //          For Backend: server.ts/js, app.ts/js, controllers, services, models, routes, middleware, config, utils, database connection.

  //       4. Include files based on framework:
  //          - React → src/components, hooks, context, assets, services, store
  //          - Next.js → app/, layout.tsx, page.tsx, lib, api routes, components
  //          - Express/Nest → modules, controllers, dto, services, interceptors, middleware, config

  //       5. Include environment files: .env.sample, proper config files.

  //       6. Folder structure must be fully runnable with correct entry files.

  //       7. Output MUST be strictly valid JSON, without backticks or extra text.
  //     `;
  // }


  private parsePlan(planText: string) {
    try {
      return JSON.parse(planText);
    } catch (err) {
      const match = planText.match(/\{[\s\S]*\}/);
      if (match) return JSON.parse(match[0]);
      throw new Error('Unable to parse plan JSON');
    }
  }
}
